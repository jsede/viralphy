import { describe, expect, it, beforeAll } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  extractAnnotationMetadata,
  parseFasta,
  parseGff3,
  parseMetadataTable,
  parseNewick,
  parseNexus,
  parseRecombinationTsv,
  reconstructParsimonyMutations,
  resolveTipDates,
  type VphyTrackConfig,
} from '@viralphy/core';
import {
  buildSceneGraph,
  extractDebugSceneSnapshot,
  SCENE_LAYER_NAMES,
  type BBox,
  type DebugSceneSnapshot,
} from '@viralphy/scene-graph';
import { SceneSpatialIndex } from '@viralphy/renderer-canvas';
import { exportSceneToPdf, exportSceneToSvg } from '../index.js';

const REPO_ROOT = resolve(process.cwd());
const FIXTURES_DIR = resolve(REPO_ROOT, 'qa/fixtures/generated');
const TMP_OUT_DIR = resolve(REPO_ROOT, 'qa/reports/tmp/gate2');
const AUDIT_SCRIPT = resolve(REPO_ROOT, 'qa/pdf-audit/audit_pdf.py');

function readFixture(relPath: string): string {
  return readFileSync(resolve(FIXTURES_DIR, relPath), 'utf-8');
}

function boxesOverlapStrict(a: BBox, b: BBox): boolean {
  const eps = 1e-3;
  return a.minX + eps < b.maxX && a.maxX - eps > b.minX && a.minY + eps < b.maxY && a.maxY - eps > b.minY;
}

function assertGeometryInvariants(snap: DebugSceneSnapshot, label: string): void {
  const { content } = snap.regions;

  // 1. Zero overlapping visible tip labels
  for (let i = 0; i < snap.tipLabelBoxes.length; i++) {
    const a = snap.tipLabelBoxes[i]!;
    // Zero clipped labels outside canvas margins
    expect(a.bbox.minX, `${label}: tip label "${a.text}" clipped left`).toBeGreaterThanOrEqual(
      content.minX - 0.5
    );
    expect(a.bbox.maxX, `${label}: tip label "${a.text}" clipped right`).toBeLessThanOrEqual(
      content.maxX + 0.5
    );
    expect(a.bbox.minY, `${label}: tip label "${a.text}" clipped top`).toBeGreaterThanOrEqual(
      content.minY - 0.5
    );
    expect(a.bbox.maxY, `${label}: tip label "${a.text}" clipped bottom`).toBeLessThanOrEqual(
      content.maxY + 0.5
    );

    for (let j = i + 1; j < snap.tipLabelBoxes.length; j++) {
      const b = snap.tipLabelBoxes[j]!;
      expect(
        boxesOverlapStrict(a.bbox, b.bbox),
        `${label}: overlapping visible tip labels "${a.text}" and "${b.text}"`
      ).toBe(false);
    }
  }

  // 2. Zero clipped HPD bars outside canvas margins
  for (const hpd of snap.hpdBoxes) {
    expect(hpd.bbox.minX, `${label}: HPD bar ${hpd.id} clipped left`).toBeGreaterThanOrEqual(
      content.minX - 0.1
    );
    expect(hpd.bbox.maxX, `${label}: HPD bar ${hpd.id} clipped right`).toBeLessThanOrEqual(
      content.maxX + 0.1
    );
    expect(hpd.bbox.minY, `${label}: HPD bar ${hpd.id} clipped top`).toBeGreaterThanOrEqual(
      content.minY - 0.1
    );
    expect(hpd.bbox.maxY, `${label}: HPD bar ${hpd.id} clipped bottom`).toBeLessThanOrEqual(
      content.maxY + 0.1
    );
  }

  // 3. Heatmap/strip row y-coordinates match tip y-coordinates within 0.01 pt
  const tipYByNode = new Map<number, number>();
  for (const r of snap.tipRows) tipYByNode.set(r.nodeIndex, r.y);
  for (const tr of snap.trackRows) {
    const tipY = tipYByNode.get(tr.nodeIndex);
    expect(tipY, `${label}: missing tipRow for track node ${tr.nodeIndex}`).toBeDefined();
    expect(Math.abs(tr.centerY - tipY!), `${label}: track ${tr.column} y-misalignment`).toBeLessThanOrEqual(
      0.01
    );
  }

  // 4. Legends NEVER overlap tree branches or tracks
  if (snap.regions.legend) {
    const leg = snap.regions.legend;
    expect(leg.maxX).toBeLessThanOrEqual(content.maxX + 0.5);
    expect(leg.maxY).toBeLessThanOrEqual(content.maxY + 0.5);
    for (const item of snap.treeAndTrackBoxes) {
      expect(
        boxesOverlapStrict(leg, item.bbox),
        `${label}: legend overlaps ${item.layer}/${item.id}`
      ).toBe(false);
    }
  }
}

function runPdfAudit(
  pdfBytes: Uint8Array,
  name: string,
  expectedTexts: readonly string[],
  widthPt: number,
  heightPt: number
): void {
  const pdfPath = resolve(TMP_OUT_DIR, `${name}.pdf`);
  const metaPath = resolve(TMP_OUT_DIR, `${name}.expected.json`);
  writeFileSync(pdfPath, pdfBytes);
  writeFileSync(
    metaPath,
    JSON.stringify({ expectedTexts, widthPt, heightPt }, null, 2),
    'utf-8'
  );

  const stdout = execFileSync(
    'python3',
    [AUDIT_SCRIPT, pdfPath, '--expected-json', metaPath],
    { encoding: 'utf-8' }
  );
  const report = JSON.parse(stdout) as {
    passed: boolean;
    imageXObjectCount: number;
    missingTextCount: number;
    fonts: Array<{ name: string; emb: string; type: string }>;
    errors: string[];
  };
  expect(report.passed, `PDF audit failed for ${name}: ${report.errors.join('; ')}`).toBe(true);
  expect(report.imageXObjectCount).toBe(0);
  expect(report.missingTextCount).toBe(0);
  expect(report.fonts.length).toBeGreaterThan(0);
  expect(report.fonts.every((f) => f.emb === 'yes')).toBe(true);
}

function assertLayeredSvg(svg: string, name: string): void {
  expect(svg.startsWith('<?xml version="1.0"')).toBe(true);
  expect(svg).toContain('<svg ');
  for (const layerName of SCENE_LAYER_NAMES) {
    expect(svg, `${name}: missing SVG layer ${layerName}`).toContain(`id="${layerName}"`);
  }
}

beforeAll(() => {
  if (!existsSync(resolve(FIXTURES_DIR, 'beast_mcc_80.nexus'))) {
    execFileSync('python3', [resolve(REPO_ROOT, 'qa/fixtures/generate_fixtures.py')], {
      stdio: 'inherit',
    });
  }
  mkdirSync(TMP_OUT_DIR, { recursive: true });
});

describe('Gate 2: SceneGraph geometry invariants, rbush spatial index, PDFKit & SVG 1.1 export', () => {
  it('exports beast_mcc_80 (85 mm & 174 mm time-scaled with HPDs, supports & tracks) passing all audits', async () => {
    const tree = parseNexus(readFixture('beast_mcc_80.nexus'));
    const meta = parseMetadataTable(readFixture('beast_mcc_80.tsv'), tree);
    const dates = resolveTipDates(tree, meta);
    const tracks: VphyTrackConfig[] = [
      { column: 'host', visible: true, kind: 'categorical' },
      { column: 'location', visible: true, kind: 'categorical' },
      { column: 'ct_value', visible: true, kind: 'continuous', palette: 'YlGnBu' },
    ];

    for (const preset of ['single-column', 'double-column'] as const) {
      const scene = buildSceneGraph({
        tree,
        metadata: meta,
        layoutMode: 'time-scaled',
        journalPreset: preset,
        showTipLabels: true,
        showHpdBars: true,
        showNodeSupports: true,
        showLegends: true,
        tracks,
        colorBranchesBy: 'host',
        dateByTipName: dates,
      });

      const snap = extractDebugSceneSnapshot(scene);
      expect(snap.hpdBoxes.length).toBeGreaterThan(50);
      expect(snap.visibleTipLabelTexts.length).toBeGreaterThan(15);
      expect(snap.visibleAxisTexts.length).toBeGreaterThanOrEqual(3);
      assertGeometryInvariants(snap, `beast_mcc_80_${preset}`);

      // Verify spatial index hit-testing works on tip positions
      const spatial = new SceneSpatialIndex(scene);
      const firstTip = scene.tipRows[0]!;
      const hit = spatial.hitTestPoint(firstTip.x, firstTip.y, 4);
      expect(hit).not.toBeNull();

      // Export SVG & PDF
      const svg = exportSceneToSvg(scene);
      assertLayeredSvg(svg, `beast_mcc_80_${preset}`);
      writeFileSync(resolve(TMP_OUT_DIR, `beast_mcc_80_${preset}.svg`), svg, 'utf-8');

      const pdfBytes = await exportSceneToPdf(scene, { title: `beast_mcc_80_${preset}` });
      runPdfAudit(
        pdfBytes,
        `beast_mcc_80_${preset}`,
        [...scene.visibleTipLabelTexts, ...scene.visibleAxisTexts],
        scene.widthPt,
        scene.heightPt
      );
    }
  });

  it('exports outbreak_5000 (5,000 tips + 6 metadata tracks) cleanly under 174 mm preset', async () => {
    const tree = parseNewick(readFixture('outbreak_5000.nwk'));
    const meta = parseMetadataTable(readFixture('outbreak_5000.tsv'), tree);
    const tracks: VphyTrackConfig[] = [
      { column: 'lineage', visible: true, kind: 'categorical' },
      { column: 'region', visible: true, kind: 'categorical' },
      { column: 'host_setting', visible: true, kind: 'categorical' },
      { column: 'ct_value', visible: true, kind: 'continuous', palette: 'Blues' },
      { column: 'divergence', visible: true, kind: 'continuous', palette: 'YlGnBu' },
      { column: 'coverage_pct', visible: true, kind: 'continuous', palette: 'ViridisSoft' },
    ];

    const t0 = performance.now();
    const scene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      showTipLabels: true,
      showLegends: true,
      tracks,
    });
    const layoutMs = performance.now() - t0;
    expect(layoutMs).toBeLessThan(1000);

    const snap = extractDebugSceneSnapshot(scene);
    expect(snap.tipRows.length).toBe(5000);
    expect(snap.trackRows.length).toBeGreaterThan(500);
    assertGeometryInvariants(snap, 'outbreak_5000');

    const svg = exportSceneToSvg(scene);
    assertLayeredSvg(svg, 'outbreak_5000');

    const pdfBytes = await exportSceneToPdf(scene, { title: 'outbreak_5000' });
    runPdfAudit(
      pdfBytes,
      'outbreak_5000',
      [...scene.visibleTipLabelTexts, ...scene.visibleAxisTexts],
      scene.widthPt,
      scene.heightPt
    );
  });

  it('exports polytomy_edge (rectangular & circular) preserving special-char quoted labels', async () => {
    const tree = parseNewick(readFixture('polytomy_edge.nwk'));

    for (const layoutMode of ['rectangular', 'circular'] as const) {
      const scene = buildSceneGraph({
        tree,
        layoutMode,
        journalPreset: 'single-column',
        showTipLabels: true,
        showNodeSupports: true,
        showScaleBar: true,
      });

      const snap = extractDebugSceneSnapshot(scene);
      expect(snap.visibleTipLabelTexts.length).toBeGreaterThan(8);
      assertGeometryInvariants(snap, `polytomy_edge_${layoutMode}`);

      const svg = exportSceneToSvg(scene);
      assertLayeredSvg(svg, `polytomy_edge_${layoutMode}`);

      const pdfBytes = await exportSceneToPdf(scene, { title: `polytomy_edge_${layoutMode}` });
      runPdfAudit(
        pdfBytes,
        `polytomy_edge_${layoutMode}`,
        [...scene.visibleTipLabelTexts, ...scene.visibleAxisTexts],
        scene.widthPt,
        scene.heightPt
      );
    }
  });

  it('exports recomb_viral_30kb (tree + metadata + SNP/AA highlighter + GFF3 ORFs + recomb breakpoints)', async () => {
    const tree = parseNewick(readFixture('recomb_viral_30kb/tree.nwk'));
    const meta = parseMetadataTable(readFixture('recomb_viral_30kb/metadata.tsv'), tree);
    const aln = parseFasta(readFixture('recomb_viral_30kb/alignment.fasta'));
    const features = parseGff3(readFixture('recomb_viral_30kb/genome.gff3'));
    const recomb = parseRecombinationTsv(readFixture('recomb_viral_30kb/recombination.tsv'));
    const pars = reconstructParsimonyMutations(tree, aln, features);
    const autoMeta = meta ?? extractAnnotationMetadata(tree);

    const tracks: VphyTrackConfig[] = [
      { column: 'clade', visible: true, kind: 'categorical' },
      { column: 'host', visible: true, kind: 'categorical' },
    ];

    const scene = buildSceneGraph({
      tree,
      metadata: autoMeta,
      alignment: aln,
      features,
      recombination: recomb,
      parsimony: pars,
      layoutMode: 'rectangular',
      journalPreset: 'a4-landscape',
      showTipLabels: true,
      showNodeSupports: true,
      showSnpTrack: true,
      snpTrackMode: 'nt',
      showGenomeMap: true,
      showRecombination: true,
      showLegends: true,
      tracks,
      collapsedNodeIds: new Set<number>(),
    });

    const snap = extractDebugSceneSnapshot(scene);
    expect(snap.regions.genomeMap).not.toBeNull();
    expect(snap.regions.snpHighlighter).not.toBeNull();
    expect(snap.visibleTipLabelTexts.length).toBe(40);
    assertGeometryInvariants(snap, 'recomb_viral_30kb');

    const svg = exportSceneToSvg(scene);
    assertLayeredSvg(svg, 'recomb_viral_30kb');
    writeFileSync(resolve(TMP_OUT_DIR, 'recomb_viral_30kb.svg'), svg, 'utf-8');

    const pdfBytes = await exportSceneToPdf(scene, { title: 'recomb_viral_30kb' });
    runPdfAudit(
      pdfBytes,
      'recomb_viral_30kb',
      [...scene.visibleTipLabelTexts, ...scene.visibleAxisTexts],
      scene.widthPt,
      scene.heightPt
    );
  });
});
