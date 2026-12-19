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
  buildCategoryColorMap,
  buildSceneGraph,
  extractDebugSceneSnapshot,
  obbsOverlap,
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

function assertGeometryInvariants(
  snap: DebugSceneSnapshot,
  label: string,
  expectedTrackHeaders: readonly string[] = []
): void {
  const { content } = snap.regions;

  // 1. Zero overlapping visible tip labels (exact 2D SAT OBB check handles both horizontal & circular rotated text)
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
        obbsOverlap(a.obb, b.obb, -1e-3),
        `${label}: overlapping visible tip labels "${a.text}" and "${b.text}"`
      ).toBe(false);
    }
  }

  // 1b. Zero overlapping or clipped track headers, and 100% of enabled headers present
  for (let i = 0; i < snap.trackHeaderBoxes.length; i++) {
    const a = snap.trackHeaderBoxes[i]!;
    expect(a.bbox.minX, `${label}: track header "${a.text}" clipped left`).toBeGreaterThanOrEqual(
      content.minX - 0.5
    );
    expect(a.bbox.maxX, `${label}: track header "${a.text}" clipped right`).toBeLessThanOrEqual(
      content.maxX + 0.5
    );
    expect(a.bbox.minY, `${label}: track header "${a.text}" clipped top`).toBeGreaterThanOrEqual(
      content.minY - 0.5
    );
    expect(a.bbox.maxY, `${label}: track header "${a.text}" clipped bottom`).toBeLessThanOrEqual(
      content.maxY + 0.5
    );
    for (let j = i + 1; j < snap.trackHeaderBoxes.length; j++) {
      const b = snap.trackHeaderBoxes[j]!;
      expect(
        obbsOverlap(a.obb, b.obb, -1e-3),
        `${label}: overlapping track headers "${a.text}" and "${b.text}"`
      ).toBe(false);
    }
    if (snap.regions.genomeMap) {
      const gm = snap.regions.genomeMap;
      const gmCorners = [
        [gm.minX, gm.minY],
        [gm.maxX, gm.minY],
        [gm.maxX, gm.maxY],
        [gm.minX, gm.maxY],
      ] as const;
      expect(
        obbsOverlap(a.obb, gmCorners, -1e-3),
        `${label}: track header "${a.text}" overlaps genome-map header`
      ).toBe(false);
    }
  }
  for (const hdr of expectedTrackHeaders) {
    expect(
      snap.visibleTrackHeaderTexts,
      `${label}: missing enabled track header "${hdr}"`
    ).toContain(hdr);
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
  heightPt: number,
  requiredTrackHeaders: readonly string[] = []
): void {
  const pdfPath = resolve(TMP_OUT_DIR, `${name}.pdf`);
  const metaPath = resolve(TMP_OUT_DIR, `${name}.expected.json`);
  writeFileSync(pdfPath, pdfBytes);
  writeFileSync(
    metaPath,
    JSON.stringify({ expectedTexts, requiredTrackHeaders, widthPt, heightPt }, null, 2),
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
    missingTrackHeaders: string[];
    fonts: Array<{ name: string; emb: string; type: string }>;
    errors: string[];
  };
  expect(report.passed, `PDF audit failed for ${name}: ${report.errors.join('; ')}`).toBe(true);
  expect(report.imageXObjectCount).toBe(0);
  expect(report.missingTextCount).toBe(0);
  expect(report.missingTrackHeaders).toEqual([]);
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
  it('assigns distinct adjacent categorical palettes up to 12 categories and alert styling to binary tracks', () => {
    const cats12 = Array.from({ length: 12 }, (_, i) => `Cat_${i + 1}`);
    const pal0 = buildCategoryColorMap(cats12, undefined, 0, 'host');
    const pal1 = buildCategoryColorMap(cats12, undefined, 1, 'location');
    const pal2 = buildCategoryColorMap(cats12, undefined, 2, 'clade');

    // Zero duplicate colors within a 12-category track
    expect(new Set(Object.values(pal0)).size).toBe(12);
    expect(new Set(Object.values(pal1)).size).toBe(12);
    expect(new Set(Object.values(pal2)).size).toBe(12);

    // Adjacent palettes do not recycle the exact same lead colors
    expect(pal0['Cat_1']).not.toBe(pal1['Cat_1']);
    expect(pal1['Cat_1']).not.toBe(pal2['Cat_1']);

    // Binary alert tracks get quiet neutral negative + high-contrast positive
    const alertMap = buildCategoryColorMap(['no', 'yes'], undefined, 0, 'clock_outlier');
    expect(alertMap['no']).toBe('#F1F5F9');
    expect(alertMap['yes']).toBe('#DC2626');
  });

  it('exports beast_mcc_80 (85 mm, 174 mm, and 174 mm autoFitHeight 80/80 tips) passing all audits', async () => {
    const tree = parseNexus(readFixture('beast_mcc_80.nexus'));
    const meta = parseMetadataTable(readFixture('beast_mcc_80.tsv'), tree);
    const dates = resolveTipDates(tree, meta);
    const tracks: VphyTrackConfig[] = [
      { column: 'host', visible: true, kind: 'categorical' },
      { column: 'location', visible: true, kind: 'categorical' },
      { column: 'ct_value', visible: true, kind: 'continuous', palette: 'YlGnBu' },
      { column: 'clock_outlier', visible: true, kind: 'categorical' },
    ];
    const expectedHeaders = ['host', 'location', 'ct_value', 'clock_outlier'];

    const cases: Array<{ name: string; preset: 'single-column' | 'double-column'; autoFitHeight: boolean }> = [
      { name: 'beast_mcc_80_single-column', preset: 'single-column', autoFitHeight: false },
      { name: 'beast_mcc_80_double-column', preset: 'double-column', autoFitHeight: false },
      { name: 'beast_mcc_80_double-column_autofit', preset: 'double-column', autoFitHeight: true },
    ];

    for (const c of cases) {
      const scene = buildSceneGraph({
        tree,
        metadata: meta,
        layoutMode: 'time-scaled',
        journalPreset: c.preset,
        autoFitHeight: c.autoFitHeight,
        showTipLeaderLines: true,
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
      expect(snap.visibleAxisTexts.length).toBeGreaterThanOrEqual(3);
      if (c.autoFitHeight) {
        expect(snap.visibleTipLabelTexts.length).toBe(80);
      } else {
        expect(snap.visibleTipLabelTexts.length).toBeGreaterThan(15);
      }
      // Explicit node support legend entries must appear whenever node supports are enabled
      expect(snap.visibleLegendTexts).toContain('Posterior:');
      expect(snap.visibleLegendTexts.some((t) => t.includes('0.95'))).toBe(true);
      expect(snap.visibleLegendTexts.some((t) => t.includes('0.70'))).toBe(true);

      assertGeometryInvariants(snap, c.name, expectedHeaders);

      // Verify spatial index hit-testing works on tip positions
      const spatial = new SceneSpatialIndex(scene);
      const firstTip = scene.tipRows[0]!;
      const hit = spatial.hitTestPoint(firstTip.x, firstTip.y, 4);
      expect(hit).not.toBeNull();

      // Export SVG & PDF
      const svg = exportSceneToSvg(scene);
      assertLayeredSvg(svg, c.name);
      writeFileSync(resolve(TMP_OUT_DIR, `${c.name}.svg`), svg, 'utf-8');

      const pdfBytes = await exportSceneToPdf(scene, { title: c.name });
      runPdfAudit(
        pdfBytes,
        c.name,
        [
          ...scene.visibleTipLabelTexts,
          ...scene.visibleAxisTexts,
          ...scene.visibleTrackHeaderTexts,
          ...scene.visibleLegendTexts,
        ],
        scene.widthPt,
        scene.heightPt,
        expectedHeaders
      );
    }
  });

  it('exports outbreak_5000 (5,000 tips + all 6 uncullable metadata track headers) under 174 mm preset', async () => {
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
    const expectedHeaders = ['lineage', 'region', 'host_setting', 'ct_value', 'divergence', 'coverage_pct'];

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
    assertGeometryInvariants(snap, 'outbreak_5000', expectedHeaders);

    const svg = exportSceneToSvg(scene);
    assertLayeredSvg(svg, 'outbreak_5000');

    const pdfBytes = await exportSceneToPdf(scene, { title: 'outbreak_5000' });
    runPdfAudit(
      pdfBytes,
      'outbreak_5000',
      [
        ...scene.visibleTipLabelTexts,
        ...scene.visibleAxisTexts,
        ...scene.visibleTrackHeaderTexts,
        ...scene.visibleLegendTexts,
      ],
      scene.widthPt,
      scene.heightPt,
      expectedHeaders
    );
  });

  it('exports polytomy_edge (rectangular & dense circular) preserving special-char quoted labels', async () => {
    const tree = parseNewick(readFixture('polytomy_edge.nwk'));

    for (const cfg of [
      { layoutMode: 'rectangular' as const, preset: 'single-column' as const, minLabels: 15 },
      { layoutMode: 'circular' as const, preset: 'double-column' as const, minLabels: 15 },
    ]) {
      const scene = buildSceneGraph({
        tree,
        layoutMode: cfg.layoutMode,
        journalPreset: cfg.preset,
        showTipLabels: true,
        showNodeSupports: true,
        showScaleBar: true,
      });

      const snap = extractDebugSceneSnapshot(scene);
      expect(snap.visibleTipLabelTexts.length).toBeGreaterThanOrEqual(cfg.minLabels);
      assertGeometryInvariants(snap, `polytomy_edge_${cfg.layoutMode}_${cfg.preset}`);

      const svg = exportSceneToSvg(scene);
      assertLayeredSvg(svg, `polytomy_edge_${cfg.layoutMode}`);

      const pdfBytes = await exportSceneToPdf(scene, { title: `polytomy_edge_${cfg.layoutMode}` });
      runPdfAudit(
        pdfBytes,
        `polytomy_edge_${cfg.layoutMode}`,
        [
          ...scene.visibleTipLabelTexts,
          ...scene.visibleAxisTexts,
          ...scene.visibleLegendTexts,
        ],
        scene.widthPt,
        scene.heightPt
      );
    }
  });

  it('exports recomb_viral_30kb (tree + 4 metadata tracks + SNP/AA highlighter + GFF3 ORFs + recomb)', async () => {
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
      { column: 'location', visible: true, kind: 'categorical' },
      { column: 'recombinant', visible: true, kind: 'categorical' },
    ];
    const expectedHeaders = ['clade', 'host', 'location', 'recombinant'];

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
    assertGeometryInvariants(snap, 'recomb_viral_30kb', expectedHeaders);

    const svg = exportSceneToSvg(scene);
    assertLayeredSvg(svg, 'recomb_viral_30kb');
    writeFileSync(resolve(TMP_OUT_DIR, 'recomb_viral_30kb.svg'), svg, 'utf-8');

    const pdfBytes = await exportSceneToPdf(scene, { title: 'recomb_viral_30kb' });
    runPdfAudit(
      pdfBytes,
      'recomb_viral_30kb',
      [
        ...scene.visibleTipLabelTexts,
        ...scene.visibleAxisTexts,
        ...scene.visibleTrackHeaderTexts,
        ...scene.visibleLegendTexts,
      ],
      scene.widthPt,
      scene.heightPt,
      expectedHeaders
    );
  });
});
