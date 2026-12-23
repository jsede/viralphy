import { describe, expect, it, beforeAll } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  extractAnnotationMetadata,
  extractSubtree,
  findNodeByDescendantTipIds,
  generateStructuredCaption,
  getJournalProfile,
  ladderizeTree,
  parseFasta,
  parseGff3,
  parseMetadataTable,
  parseNewick,
  parseNexus,
  parseRecombinationTsv,
  reconstructParsimonyMutations,
  resolveTipDates,
  shouldAutoEnableMetadataColumn,
  type RecombinationInterval,
  type VphyTrackConfig,
} from '@viralphy/core';
import {
  buildCategoryColorMap,
  buildSceneGraph,
  buildSeparatePanels,
  buildSourceCategoryColorMap,
  buildSupplementaryAtlas,
  computeAutoBranchStrokePt,
  computeCladeBrackets,
  computeContiguousRunBrackets,
  computeEffectiveBitmapPpi,
  computeFitFeasibility,
  computeMaxRecombinationOverlap,
  computeMonophyleticCladeBrackets,
  computeRecombinationSwimlaneCount,
  computeTextObb,
  estimateEmboCaptionHeightMm,
  evaluateJournalPreflight,
  extractDebugSceneSnapshot,
  extractRecombinationBreakpoints,
  isObbInsideRect,
  obbsOverlap,
  PANEL_B_NODE_OFFSET,
  resolveCalloutPositions,
  SCENE_LAYER_NAMES,
  selectRepresentativeBranchMutations,
  stratifyMutationsAcrossGenome,
  type BBox,
  type DebugSceneSnapshot,
} from '@viralphy/scene-graph';
import {
  CVD_SVG_FE_MATRICES,
  detectProofingColorCollisions,
  SceneSpatialIndex,
  simulateColorVisionRgb,
  simulateHexColor,
} from '@viralphy/renderer-canvas';
import {
  applyHorizontalPredictor,
  buildPublicationFilenames,
  compressTiffLzw,
  computePhysicalPixelDimensions,
  createZipArchive,
  decompressTiffLzw,
  exportSceneToPdf,
  exportSceneToSvg,
  exportSceneToTiff,
  injectPngPhysChunk,
  parseTiff6Header,
  parseZipArchive,
  RasterMemoryLimitError,
  undoHorizontalPredictor,
} from '../index.js';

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
  const pageRect: BBox = { minX: 0, minY: 0, maxX: snap.widthPt, maxY: snap.heightPt };

  // 1. Zero overlapping visible tip/bracket/callout labels (exact 2D SAT OBB check)
  //    and ALL 4 rotated OBB corners strictly inside [0, widthPt] × [0, heightPt] & content margins
  for (let i = 0; i < snap.tipLabelBoxes.length; i++) {
    const a = snap.tipLabelBoxes[i]!;
    expect(
      isObbInsideRect(a.obb, pageRect, 0),
      `${label}: tip label "${a.text}" has rotated OBB corner outside [0, ${snap.widthPt}] × [0, ${snap.heightPt}]`
    ).toBe(true);
    expect(
      isObbInsideRect(a.obb, content, 0.5),
      `${label}: tip label "${a.text}" clipped outside content margins`
    ).toBe(true);

    for (let j = i + 1; j < snap.tipLabelBoxes.length; j++) {
      const b = snap.tipLabelBoxes[j]!;
      expect(
        obbsOverlap(a.obb, b.obb, -1e-3),
        `${label}: overlapping visible tip labels "${a.text}" and "${b.text}"`
      ).toBe(false);
    }
  }

  // 1b. Zero overlapping or clipped track headers (4-corner rotated OBB check), and 100% of enabled headers present
  for (let i = 0; i < snap.trackHeaderBoxes.length; i++) {
    const a = snap.trackHeaderBoxes[i]!;
    expect(
      isObbInsideRect(a.obb, pageRect, 0),
      `${label}: rotated track header "${a.text}" has OBB corner outside [0, ${snap.widthPt}] × [0, ${snap.heightPt}]`
    ).toBe(true);
    expect(
      isObbInsideRect(a.obb, content, 0.5),
      `${label}: rotated track header "${a.text}" clipped outside content margins`
    ).toBe(true);

    for (let j = i + 1; j < snap.trackHeaderBoxes.length; j++) {
      const b = snap.trackHeaderBoxes[j]!;
      expect(
        obbsOverlap(a.obb, b.obb, -1e-3),
        `${label}: overlapping track headers "${a.text}" and "${b.text}"`
      ).toBe(false);
    }
    for (const lbl of snap.tipLabelBoxes) {
      expect(
        obbsOverlap(a.obb, lbl.obb, -1e-3),
        `${label}: track header "${a.text}" overlaps label "${lbl.text}"`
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

  // 5. Dedicated right-hand bracket lane NEVER overlaps tree, metadata tracks, SNP track, or legend
  if (snap.regions.brackets && snap.bracketBoxes.length > 0) {
    const brkRegion = snap.regions.brackets;
    expect(brkRegion.maxX, `${label}: bracket lane escapes content right`).toBeLessThanOrEqual(
      content.maxX + 0.5
    );
    expect(
      boxesOverlapStrict(brkRegion, snap.regions.tree),
      `${label}: bracket lane overlaps tree region`
    ).toBe(false);
    if (snap.regions.metadataTracks) {
      expect(
        boxesOverlapStrict(brkRegion, snap.regions.metadataTracks),
        `${label}: bracket lane overlaps metadata tracks`
      ).toBe(false);
    }
    if (snap.regions.snpHighlighter) {
      expect(
        boxesOverlapStrict(brkRegion, snap.regions.snpHighlighter),
        `${label}: bracket lane overlaps SNP highlighter`
      ).toBe(false);
    }
    if (snap.regions.legend) {
      expect(
        boxesOverlapStrict(brkRegion, snap.regions.legend),
        `${label}: bracket lane overlaps legend`
      ).toBe(false);
    }
    for (const brk of snap.bracketBoxes) {
      expect(
        boxesOverlapStrict(brk.bbox, snap.regions.tree),
        `${label}: bracket item ${brk.id} overlaps tree`
      ).toBe(false);
      if (snap.regions.metadataTracks) {
        expect(
          boxesOverlapStrict(brk.bbox, snap.regions.metadataTracks),
          `${label}: bracket item ${brk.id} overlaps metadata tracks`
        ).toBe(false);
      }
      if (snap.regions.snpHighlighter) {
        expect(
          boxesOverlapStrict(brk.bbox, snap.regions.snpHighlighter),
          `${label}: bracket item ${brk.id} overlaps SNP track`
        ).toBe(false);
      }
    }
  }

  // 6. Inline branch mutation pills: zero overlaps with each other, tip labels, headers, or legend, and inside page
  for (let i = 0; i < snap.mutationPillBoxes.length; i++) {
    const a = snap.mutationPillBoxes[i]!;
    expect(
      isObbInsideRect(a.obb, content, 0.5),
      `${label}: mutation pill "${a.text}" clipped outside content margins`
    ).toBe(true);
    for (let j = i + 1; j < snap.mutationPillBoxes.length; j++) {
      const b = snap.mutationPillBoxes[j]!;
      expect(
        obbsOverlap(a.obb, b.obb, -1e-3),
        `${label}: overlapping mutation pills "${a.text}" and "${b.text}"`
      ).toBe(false);
    }
    for (const lbl of snap.tipLabelBoxes) {
      expect(
        obbsOverlap(a.obb, lbl.obb, -1e-3),
        `${label}: mutation pill "${a.text}" overlaps tip/bracket label "${lbl.text}"`
      ).toBe(false);
    }
    if (snap.regions.legend) {
      expect(
        boxesOverlapStrict(a.bbox, snap.regions.legend),
        `${label}: mutation pill "${a.text}" overlaps legend`
      ).toBe(false);
    }
  }

  // 7. Genome Lollipop Strip labels: zero pairwise overlaps, zero overlap with headers/legend, strictly inside content
  for (let i = 0; i < snap.lollipopLabelBoxes.length; i++) {
    const a = snap.lollipopLabelBoxes[i]!;
    expect(
      isObbInsideRect(a.obb, content, 0.5),
      `${label}: lollipop label "${a.text}" clipped outside content margins`
    ).toBe(true);
    for (let j = i + 1; j < snap.lollipopLabelBoxes.length; j++) {
      const b = snap.lollipopLabelBoxes[j]!;
      expect(
        obbsOverlap(a.obb, b.obb, -1e-3),
        `${label}: overlapping lollipop labels "${a.text}" and "${b.text}"`
      ).toBe(false);
    }
    for (const hdr of snap.trackHeaderBoxes) {
      expect(
        obbsOverlap(a.obb, hdr.obb, -1e-3),
        `${label}: lollipop label "${a.text}" overlaps track header "${hdr.text}"`
      ).toBe(false);
    }
    if (snap.regions.legend) {
      expect(
        boxesOverlapStrict(a.bbox, snap.regions.legend),
        `${label}: lollipop label "${a.text}" overlaps legend`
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
  expect(svg, `${name}: SVG text must emit Arial-first fallback font stack`).toContain(
    `font-family="Arial, 'Liberation Sans', Helvetica, sans-serif"`
  );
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

  it('distinguishes Monophyletic Clades from Contiguous Runs and keeps Monophyletic Clades invariant under ladderization', () => {
    // 1. Strict contiguous runs
    const pureValues = [
      ...Array.from({ length: 10 }, () => 'Clade_A'),
      ...Array.from({ length: 1200 }, () => 'Clade_B'),
      ...Array.from({ length: 15 }, () => 'Clade_C'),
    ];
    const pureBrackets = computeCladeBrackets(pureValues, 0.02);
    expect(pureBrackets).toHaveLength(1);
    expect(pureBrackets[0]?.displayText).toBe('Clade_B (n=1,200)');

    const pureEqual = [
      ...Array.from({ length: 30 }, () => 'Alpha'),
      ...Array.from({ length: 40 }, () => 'Beta'),
      ...Array.from({ length: 30 }, () => 'Gamma'),
    ];
    const eqBrackets = computeCladeBrackets(pureEqual, 0.02);
    expect(eqBrackets.map((b) => b.displayText)).toEqual([
      'Alpha (n=30)',
      'Beta (n=40)',
      'Gamma (n=30)',
    ]);
    expect(eqBrackets[0]).toMatchObject({ startRow: 0, endRow: 29, count: 30 });
    expect(eqBrackets[1]).toMatchObject({ startRow: 30, endRow: 69, count: 40 });
    expect(eqBrackets[2]).toMatchObject({ startRow: 70, endRow: 99, count: 30 });

    // 2. Paraphyletic/adjacent same-trait rows: Monophyletic Clades must NEVER merge unrelated adjacent tips,
    //    and Monophyletic Clades membership/counts MUST be invariant under ladderize up vs down!
    const tree = parseNewick(
      '(((A1:0.01,A2:0.01,A3:0.01):0.02,(B1:0.01,A4:0.01):0.02):0.03,((A5:0.01,A6:0.01):0.02,(C1:0.01,C2:0.01,C3:0.01,C4:0.01):0.02):0.03);'
    );
    const traits: Record<string, string> = {
      A1: 'Red',
      A2: 'Red',
      A3: 'Red',
      B1: 'Blue',
      A4: 'Red',
      A5: 'Red',
      A6: 'Red',
      C1: 'Green',
      C2: 'Green',
      C3: 'Green',
      C4: 'Green',
    };
    const rowsOf = (t: ReturnType<typeof parseNewick>) =>
      Array.from(t.tipIndices).map((u) => ({
        nodeIndex: u,
        isCollapsedClade: false,
        descendantTipNames: [t.names[u]!],
        collapsedTipCount: 1,
      }));

    const treeUp = ladderizeTree(tree, 'up');
    const treeDown = ladderizeTree(tree, 'down');

    const monoUp = computeMonophyleticCladeBrackets(treeUp, rowsOf(treeUp), (n) => traits[n] ?? null, 3);
    const monoDown = computeMonophyleticCladeBrackets(treeDown, rowsOf(treeDown), (n) => traits[n] ?? null, 3);

    // Only true monophyletic clades >= 3 are Red(3: A1..A3) and Green(4: C1..C4).
    // A4 + (A5,A6) are adjacent in some rotations (size 3 contiguous run) but NOT monophyletic!
    const sig = (res: typeof monoUp) =>
      res.brackets.map((b) => `${b.label}:${b.count}`).sort();
    expect(sig(monoUp)).toEqual(['Green:4', 'Red:3']);
    expect(sig(monoDown)).toEqual(sig(monoUp));
    expect(monoUp.coveredTips).toBe(7);
    expect(monoDown.coveredTips).toBe(7);

    // Contiguous Runs on original order sees A4,A5,A6 as a contiguous run of 3 Reds,
    // whereas ladderize('up') puts (B1,A4) next to (A1..A3) or flips order, cleanly changing contiguous runs!
    const origRun = computeContiguousRunBrackets(
      rowsOf(tree).map((r) => traits[r.descendantTipNames[0]!] ?? null),
      undefined,
      3
    );
    expect(origRun.brackets.map((b) => `${b.label}:${b.count}`)).toEqual(['Red:3', 'Red:3', 'Green:4']);
  });

  it('repulses tightly clustered Focal Callout anchors deterministically without overlap or margin escape', () => {
    const anchors = [20.1, 20.15, 20.2, 20.25, 20.3, 150.0, 150.05, 299.8, 299.9];
    const minSpacing = 7.5;
    const minY = 20;
    const maxY = 300;
    const resolved = resolveCalloutPositions(anchors, minSpacing, minY, maxY);

    expect(resolved).toHaveLength(anchors.length);
    for (let i = 0; i < resolved.length; i++) {
      expect(resolved[i]!).toBeGreaterThanOrEqual(minY - 1e-6);
      expect(resolved[i]!).toBeLessThanOrEqual(maxY + 1e-6);
      if (i > 0) {
        expect(resolved[i]! - resolved[i - 1]!).toBeGreaterThanOrEqual(minSpacing - 1e-6);
      }
    }
  });

  it('scales auto branch stroke smoothly for dense trees while preserving <= 200 tip & autoFitHeight defaults', () => {
    expect(computeAutoBranchStrokePt(0.65, 80, false)).toBe(0.65);
    expect(computeAutoBranchStrokePt(0.65, 200, false)).toBe(0.65);
    expect(computeAutoBranchStrokePt(0.65, 5000, true)).toBe(0.65);

    const stroke5k = computeAutoBranchStrokePt(0.65, 5000, false);
    expect(stroke5k).toBeGreaterThanOrEqual(0.14);
    expect(stroke5k).toBeLessThanOrEqual(0.18);
    expect(computeAutoBranchStrokePt(0.65, 1000, false)).toBeGreaterThan(stroke5k);
    expect(computeAutoBranchStrokePt(0.65, 1000, false)).toBeLessThan(0.65);
  });

  it('detects rotated 4-corner OBB clipping outside page bounds and reserves safe top margin for long rotated headers', () => {
    const pageRect: BBox = { minX: 0, minY: 0, maxX: 493, maxY: 354 };
    // A -58° rotated header placed at y = 3 pt must flag top-corner clipping (y < 0)
    const clippedObb = computeTextObb({
      x: 350,
      y: 3,
      xStart: 350,
      measuredWidth: 42,
      ascent: 5,
      descent: 1.4,
      rotationDeg: -58,
    });
    expect(isObbInsideRect(clippedObb, pageRect, 0)).toBe(false);

    // An actual scene with long rotated metadata headers must pass 4-corner page clipping across presets & autoFitHeight
    const tree = parseNewick('(A:0.1,B:0.2,(C:0.15,D:0.12):0.08);');
    const meta = parseMetadataTable(
      `taxon\tsampling_location\tcoverage_percent\tvery_long_epidemiological_header_id\nA\tX\t98.2\tHigh\nB\tY\t94.4\tLow\nC\tX\t99.1\tHigh\nD\tZ\t88.5\tMed\n`,
      tree
    );
    for (const cfg of [
      { preset: 'single-column' as const, autoFitHeight: false },
      { preset: 'double-column' as const, autoFitHeight: false },
      { preset: 'double-column' as const, autoFitHeight: true },
      { preset: 'a4-landscape' as const, autoFitHeight: false },
    ]) {
      const scene = buildSceneGraph({
        tree,
        metadata: meta,
        journalPreset: cfg.preset,
        autoFitHeight: cfg.autoFitHeight,
        layoutMode: 'rectangular',
        tracks: [
          { column: 'sampling_location', visible: true, kind: 'categorical' },
          { column: 'coverage_percent', visible: true, kind: 'continuous', palette: 'Blues' },
          { column: 'very_long_epidemiological_header_id', visible: true, kind: 'categorical' },
        ],
      });
      const snap = extractDebugSceneSnapshot(scene);
      expect(snap.trackHeaderBoxes).toHaveLength(3);
      assertGeometryInvariants(snap, `long_headers_${cfg.preset}_${cfg.autoFitHeight ? 'autofit' : 'fixed'}`, [
        'sampling_location',
        'coverage_percent',
      ]);
    }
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

  it('exports outbreak_5000 in Auto (Clade Brackets), Focal Callouts, and Off modes with density-aware branch stroke', async () => {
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
    const expectedLineages = ['BA.2.86', 'JN.1.1', 'KP.2.3', 'KP.3.1.1', 'XEC.2'];

    // 1. Default Auto mode -> resolves to Clade Brackets on `lineage` + hairline ~0.16 pt branches
    const t0 = performance.now();
    const scene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      tipLabelMode: 'auto',
      showLegends: true,
      tracks,
    });
    const layoutMs = performance.now() - t0;
    expect(layoutMs).toBeLessThan(1000);

    const snap = extractDebugSceneSnapshot(scene);
    expect(snap.tipRows.length).toBe(5000);
    expect(snap.trackRows.length).toBeGreaterThan(500);
    expect(snap.resolvedTipLabelMode).toBe('clade-brackets');
    expect(snap.effectiveBranchStrokePt).toBeGreaterThanOrEqual(0.14);
    expect(snap.effectiveBranchStrokePt).toBeLessThanOrEqual(0.18);
    for (const lin of expectedLineages) {
      expect(
        snap.visibleCladeBracketTexts.some((t) => t.startsWith(`${lin} (n=`)),
        `outbreak_5000: missing clade bracket for ${lin}`
      ).toBe(true);
    }
    assertGeometryInvariants(snap, 'outbreak_5000', expectedHeaders);

    // Compare against legacy 'all' mode to verify horizontal tree width was genuinely reclaimed
    const sceneAll = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      tipLabelMode: 'all',
      showLegends: true,
      tracks,
    });
    const treeWidthAuto = snap.regions.tree.maxX - snap.regions.tree.minX;
    const treeWidthAll = sceneAll.regions.tree.maxX - sceneAll.regions.tree.minX;
    expect(treeWidthAuto).toBeGreaterThan(treeWidthAll + 40);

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

    // 2. Focal Callouts mode with 8 tips (including 3 consecutively adjacent tips S00001..S00003)
    const focalRegex = /S0000[1-3]|S0120[01]|S02500|S03800|S04999/;
    const focalMatched = new Set<number>();
    for (let i = 0; i < tree.nodeCount; i++) {
      if (tree.isTip[i] === 1 && focalRegex.test(tree.names[i] ?? '')) {
        focalMatched.add(i);
      }
    }
    expect(focalMatched.size).toBe(8);

    const focalScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      tipLabelMode: 'focal',
      highlightedTipIds: focalMatched,
      showLegends: true,
      tracks,
    });
    const focalSnap = extractDebugSceneSnapshot(focalScene);
    expect(focalSnap.resolvedTipLabelMode).toBe('focal');
    expect(focalSnap.visibleTipLabelTexts).toHaveLength(8);
    // Every focal tip name must appear 100% verbatim without ellipsis truncation
    for (const lbl of focalSnap.visibleTipLabelTexts) {
      expect(lbl).not.toContain('…');
      expect(lbl).toMatch(focalRegex);
    }
    assertGeometryInvariants(focalSnap, 'outbreak_5000_focal', expectedHeaders);

    const focalPdfBytes = await exportSceneToPdf(focalScene, { title: 'outbreak_5000_focal' });
    runPdfAudit(
      focalPdfBytes,
      'outbreak_5000_focal',
      [
        ...focalScene.visibleTipLabelTexts,
        ...focalScene.visibleAxisTexts,
        ...focalScene.visibleTrackHeaderTexts,
        ...focalScene.visibleLegendTexts,
      ],
      focalScene.widthPt,
      focalScene.heightPt,
      expectedHeaders
    );

    // 3. Off mode gives 100% of raw-label + bracket corridor back to tree & tracks
    const offScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      tipLabelMode: 'off',
      showLegends: true,
      tracks,
    });
    const offSnap = extractDebugSceneSnapshot(offScene);
    expect(offSnap.resolvedTipLabelMode).toBe('off');
    expect(offSnap.visibleTipLabelTexts).toHaveLength(0);
    expect(offSnap.regions.tree.maxX - offSnap.regions.tree.minX).toBeGreaterThan(treeWidthAuto + 35);
    assertGeometryInvariants(offSnap, 'outbreak_5000_off', expectedHeaders);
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

  it('enforces v0.4 Time-Scaled guard, Support semantics, collapsed-clade row sync, legend overflow, and Clean vs Current View on ml_outbreak_205_11orf', async () => {
    const mlDir = resolve(REPO_ROOT, 'qa/fixtures/ml_outbreak_205_11orf');
    const readMl = (f: string) => readFileSync(resolve(mlDir, f), 'utf-8');
    const tree = parseNewick(readMl('tree.nwk'));
    const meta = parseMetadataTable(readMl('metadata.tsv'), tree);
    const aln = parseFasta(readMl('alignment.fasta'));
    const features = parseGff3(readMl('genome.gff3'));
    const dates = resolveTipDates(tree, meta, 'date');

    // 1. Default auto-selected tracks skip high-cardinality `division` (22 unique values) -> 0 overflow!
    const autoTracks: VphyTrackConfig[] = meta.columns
      .filter((c) => c.kind === 'categorical' || c.kind === 'continuous')
      .map((c) => ({
        column: c.name,
        visible: shouldAutoEnableMetadataColumn(c),
        kind: c.kind as 'categorical' | 'continuous',
        palette: c.kind === 'continuous' ? 'Blues' : undefined,
      }));
    expect(autoTracks.find((t) => t.column === 'division')?.visible).toBe(false);
    expect(autoTracks.find((t) => t.column === 'state')?.visible).toBe(true);

    // 2. Time-Scaled guard on ML substitution tree: even if layoutMode='time-scaled' is requested,
    //    effectiveBranchUnit='substitutions' prevents duplicate rounded year ticks!
    const guardedScene = buildSceneGraph({
      tree,
      metadata: meta,
      alignment: aln,
      features,
      layoutMode: 'time-scaled',
      journalPreset: 'double-column',
      tracks: autoTracks,
      showSnpTrack: true,
      showGenomeMap: true,
      showNodeSupports: true,
      showLegends: true,
      dateByTipName: dates,
    });
    expect(guardedScene.effectiveBranchUnit).toBe('substitutions');
    expect(guardedScene.effectiveSupportType).toBe('support');
    expect(guardedScene.effectiveSupportScale).toBe('0-1');
    expect(guardedScene.legendOverflow).toHaveLength(0);
    // Zero duplicate axis ticks
    expect(new Set(guardedScene.visibleAxisTexts).size).toBe(guardedScene.visibleAxisTexts.length);
    // Support legend says "Support:" (NOT "Posterior:")
    expect(guardedScene.visibleLegendTexts).toContain('Support:');
    expect(guardedScene.visibleLegendTexts).not.toContain('Posterior:');

    // 3. Support Type override: SH-aLRT and Node ID (hiding support dots & support legend)
    const shScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      supportType: 'sh-alrt',
      supportScale: '0-1',
      showNodeSupports: true,
      showLegends: true,
      tracks: autoTracks,
    });
    expect(shScene.visibleLegendTexts).toContain('SH-aLRT:');

    const nodeIdScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      supportType: 'node-id',
      showNodeSupports: true,
      showLegends: true,
      tracks: autoTracks,
    });
    const nodeSupLayer = nodeIdScene.layers.find((l) => l.name === 'node-supports')!;
    expect(nodeSupLayer.nodes).toHaveLength(0);
    expect(nodeIdScene.visibleLegendTexts).not.toContain('Support:');
    expect(nodeIdScene.visibleLegendTexts).not.toContain('Posterior:');
    expect(nodeIdScene.visibleLegendTexts).not.toContain('Node ID:');

    // 4. High-cardinality division track manually enabled -> explicit legendOverflow flagged,
    //    then cleared via expandLegendRows:true OR hideLegend:true
    const withDivTracks = autoTracks.map((t) => (t.column === 'division' ? { ...t, visible: true } : t));
    const overflowScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      showLegends: true,
      tracks: withDivTracks,
    });
    expect(overflowScene.legendOverflow.some((o) => o.column === 'division' && o.hiddenItems > 0)).toBe(true);

    const expandedScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      showLegends: true,
      expandLegendRows: true,
      tracks: withDivTracks,
    });
    expect(expandedScene.legendOverflow).toHaveLength(0);

    const omittedKeyScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      showLegends: true,
      tracks: withDivTracks.map((t) => (t.column === 'division' ? { ...t, hideLegend: true } : t)),
    });
    expect(omittedKeyScene.legendOverflow).toHaveLength(0);

    // 5. Current View selection legend key vs Clean Figure omission
    const currentViewScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      showLegends: true,
      tracks: autoTracks,
      highlightedTipIds: new Set([tree.tipIndices[0]!, tree.tipIndices[1]!]),
      showSelectionLegend: true,
    });
    expect(currentViewScene.visibleLegendTexts).toContain('Highlight:');
    expect(currentViewScene.visibleLegendTexts).toContain('Selected / Outliers');

    // 6. Collapsed major 203-tip sister clade (labeled numeric "1" in Newick):
    //    Verify non-numeric naming + unified [yTop, yBottom] sync across wedge, metadata strips & SNP track!
    let majorCladeNode = -1;
    for (let c = tree.firstChild[tree.rootIndex]!; c !== -1; c = tree.nextSibling[c]!) {
      if (!tree.isTip[c] && tree.names[c] === '1') {
        majorCladeNode = c;
        break;
      }
    }
    expect(majorCladeNode).toBeGreaterThan(-1);
    expect(tree.names[majorCladeNode]).toBe('1'); // raw numeric support label in Newick!

    const collapsedScene = buildSceneGraph({
      tree,
      metadata: meta,
      alignment: aln,
      features,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      collapsedNodeIds: new Set([majorCladeNode]),
      showTipLabels: true,
      showSnpTrack: true,
      showGenomeMap: true,
      showNodeSupports: true,
      showLegends: true,
      tracks: autoTracks,
    });

    const collapsedSnap = extractDebugSceneSnapshot(collapsedScene);
    expect(collapsedSnap.tipRows).toHaveLength(3); // 2 outgroup tips + 1 collapsed 203-tip clade
    const collapsedRow = collapsedSnap.tipRows.find((r) => r.isCollapsedClade)!;
    expect(collapsedRow).toBeDefined();
    expect(collapsedRow.collapsedTipCount).toBe(203);
    expect(collapsedRow.yTop).toBeDefined();
    expect(collapsedRow.yBottom).toBeDefined();
    expect(collapsedSnap.visibleTipLabelTexts).toContain('Collapsed clade (203 tips)');
    expect(collapsedSnap.visibleTipLabelTexts.some((t) => /^1\s*\(203/.test(t))).toBe(false);

    // Wedge path bbox matches collapsedRow [yTop, yBottom] strictly
    const wedge = collapsedScene.layers
      .find((l) => l.name === 'branches')!
      .nodes.find((n) => n.id === `collapsed-clade-${majorCladeNode}`)!;
    expect(wedge).toBeDefined();
    expect(Math.abs(wedge.bbox.minY - collapsedRow.yTop!)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(wedge.bbox.maxY - collapsedRow.yBottom!)).toBeLessThanOrEqual(0.01);

    // Metadata tracks have exactly 3 rows per enabled track and collapsed clade bounds match [yTop, yBottom] strictly
    const enabledTrackCols = autoTracks.filter((t) => t.visible).map((t) => t.column);
    for (const col of enabledTrackCols) {
      const colRows = collapsedSnap.trackRows.filter((tr) => tr.column === col);
      expect(colRows).toHaveLength(3);
      const trCollapsed = colRows.find((tr) => tr.nodeIndex === majorCladeNode)!;
      expect(Math.abs(trCollapsed.y - collapsedRow.yTop!)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(trCollapsed.y + trCollapsed.height - collapsedRow.yBottom!)).toBeLessThanOrEqual(0.01);
    }

    // SNP collapsed clade band matches [yTop, yBottom] strictly
    const snpCladeBand = collapsedScene.layers
      .find((l) => l.name === 'snp-highlighter')!
      .nodes.find((n) => n.id.startsWith('snp-clade-band-'))!;
    expect(snpCladeBand).toBeDefined();
    expect(Math.abs(snpCladeBand.bbox.minY - collapsedRow.yTop!)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(snpCladeBand.bbox.maxY - collapsedRow.yBottom!)).toBeLessThanOrEqual(0.01);

    assertGeometryInvariants(collapsedSnap, 'ml_outbreak_205_collapsed', enabledTrackCols);
    const collapsedPdf = await exportSceneToPdf(collapsedScene, { title: 'ml_outbreak_205_collapsed' });
    runPdfAudit(
      collapsedPdf,
      'ml_outbreak_205_collapsed',
      [
        ...collapsedScene.visibleTipLabelTexts,
        ...collapsedScene.visibleAxisTexts,
        ...collapsedScene.visibleTrackHeaderTexts,
        ...collapsedScene.visibleLegendTexts,
      ],
      collapsedScene.widthPt,
      collapsedScene.heightPt,
      enabledTrackCols
    );
  });

  it('v0.5: supports At Tips vs Aligned tip placement and XS/S/M/L font presets with dynamic visibility', () => {
    const tree = parseNexus(readFixture('beast_mcc_80.nexus'));
    const meta = parseMetadataTable(readFixture('beast_mcc_80.tsv'), tree);
    const tracks: VphyTrackConfig[] = [
      { column: 'host', visible: true, kind: 'categorical' },
      { column: 'location', visible: true, kind: 'categorical' },
    ];

    const alignedScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      tipAlignment: 'aligned',
      tipFontSize: 's',
      tracks,
    });
    const atTipsScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      tipAlignment: 'at-tips',
      tipFontSize: 's',
      tracks,
    });

    const alignedSnap = extractDebugSceneSnapshot(alignedScene);
    const atTipsSnap = extractDebugSceneSnapshot(atTipsScene);
    assertGeometryInvariants(alignedSnap, 'v05_aligned_s', ['host', 'location']);
    assertGeometryInvariants(atTipsSnap, 'v05_at_tips_s', ['host', 'location']);

    // Aligned labels all start at one common flush-right column x; At Tips labels track variable terminal x!
    const alignedXs = new Set(alignedSnap.tipLabelBoxes.map((b) => Math.round(b.bbox.minX * 10)));
    const atTipsXs = new Set(atTipsSnap.tipLabelBoxes.map((b) => Math.round(b.bbox.minX * 10)));
    expect(alignedXs.size).toBe(1);
    expect(atTipsXs.size).toBeGreaterThan(5);

    // At Tips labels must never collide with the adjacent metadata track column
    const trackMinX = atTipsSnap.regions.metadataTracks!.minX;
    for (const lbl of atTipsSnap.tipLabelBoxes) {
      expect(lbl.bbox.maxX).toBeLessThanOrEqual(trackMinX + 0.05);
    }

    // XS (4.5 pt) dynamically lowers vertical spacing threshold so strictly more tips fit than M (7.0 pt) or L (9.0 pt)
    const xsScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      tipFontSize: 'xs',
      tracks,
    });
    const mScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      tipFontSize: 'm',
      tracks,
    });
    const lScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      tipFontSize: 'l',
      tracks,
    });

    expect(xsScene.effectiveTipFontPt).toBeCloseTo(4.5, 2);
    expect(mScene.effectiveTipFontPt).toBeCloseTo(7.0, 2);
    expect(lScene.effectiveTipFontPt).toBeCloseTo(9.0, 2);
    expect(xsScene.visibleTipLabelTexts.length).toBeGreaterThan(mScene.visibleTipLabelTexts.length);
    expect(mScene.visibleTipLabelTexts.length).toBeGreaterThan(lScene.visibleTipLabelTexts.length);
    assertGeometryInvariants(extractDebugSceneSnapshot(xsScene), 'v05_font_xs', ['host', 'location']);
    assertGeometryInvariants(extractDebugSceneSnapshot(mScene), 'v05_font_m', ['host', 'location']);
    assertGeometryInvariants(extractDebugSceneSnapshot(lScene), 'v05_font_l', ['host', 'location']);
  });

  it('v0.5: renders Curved Bezier & Slanted branches + Tip Colour/Shape markers with native PDF c curve operators and 0 /Image XObjects', async () => {
    const mlDir = resolve(REPO_ROOT, 'qa/fixtures/ml_outbreak_205_11orf');
    const readMl = (f: string) => readFileSync(resolve(mlDir, f), 'utf-8');
    const tree = parseNewick(readMl('tree.nwk'));
    const meta = parseMetadataTable(readMl('metadata.tsv'), tree);

    // Editorial Minimal configuration: Curved branches + At Tips + Fitch Ancestral + Tip Colour & Shape + 0 side tracks
    const curvedScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      palette: 'nature-editorial',
      branchGeometry: 'curved',
      tipAlignment: 'at-tips',
      branchColorMode: 'fitch-ancestral',
      colorBranchesBy: 'clade',
      tipNodeColorBy: 'clade',
      tipNodeShapeBy: 'host',
      showLegends: true,
      tracks: [],
    });

    const curvedSnap = extractDebugSceneSnapshot(curvedScene);
    assertGeometryInvariants(curvedSnap, 'v05_editorial_minimal_curved');
    expect(curvedSnap.branchGeometry).toBe('curved');
    expect(curvedSnap.tipMarkerBoxes).toHaveLength(205);
    expect(curvedSnap.visibleLegendTexts).toContain('clade:');
    expect(curvedSnap.visibleLegendTexts).toContain('host (shape):');

    const svg = exportSceneToSvg(curvedScene);
    assertLayeredSvg(svg, 'v05_editorial_minimal_curved');
    // Native SVG cubic Bezier 'C' path commands for curved branches
    expect(svg).toMatch(/<path d="M [0-9.\-]+ [0-9.\-]+ C /);
    // Vector tip marker paths (diamonds/triangles/squares)
    expect(svg).toContain('stroke="#FFFFFF"');

    const pdfBytes = await exportSceneToPdf(curvedScene, { title: 'v05_editorial_minimal_curved' });
    runPdfAudit(
      pdfBytes,
      'v05_editorial_minimal_curved',
      [
        ...curvedScene.visibleTipLabelTexts,
        ...curvedScene.visibleAxisTexts,
        ...curvedScene.visibleLegendTexts,
      ],
      curvedScene.widthPt,
      curvedScene.heightPt
    );

    // Inspect decompressed PDF page content stream via pypdf to verify native PDF 'c' Bezier operators!
    const pdfPath = resolve(TMP_OUT_DIR, 'v05_editorial_minimal_curved.pdf');
    const curveCountRaw = execFileSync(
      'python3',
      [
        '-c',
        `import sys, re; from pypdf import PdfReader; r = PdfReader(sys.argv[1]); stream = r.pages[0].get_contents().get_data().decode('latin-1'); print(len(re.findall(r'(?:[0-9.-]+\\s+){6}c\\b', stream)))`,
        pdfPath,
      ],
      { encoding: 'utf-8' }
    ).trim();
    expect(Number(curveCountRaw)).toBeGreaterThan(200);

    // Also verify Slanted branch geometry + non-overlapping bracket lane with 8% clade washes
    const slantedScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      palette: 'monochrome-accent',
      branchGeometry: 'slanted',
      tipLabelMode: 'clade-brackets',
      bracketColumn: 'clade',
      showCladeWashes: true,
      showLegends: true,
      tracks: [{ column: 'clade', visible: true, kind: 'categorical' }],
    });
    const slantedSnap = extractDebugSceneSnapshot(slantedScene);
    assertGeometryInvariants(slantedSnap, 'v05_slanted_brackets', ['clade']);
    expect(slantedSnap.regions.brackets).not.toBeNull();
    expect(slantedSnap.bracketBoxes.length).toBeGreaterThan(0);

    const bgLayer = slantedScene.layers.find((l) => l.name === 'background')!;
    const washes = bgLayer.nodes.filter((n) => n.meta?.role === 'clade-wash');
    expect(washes.length).toBeGreaterThan(0);
    for (const w of washes) {
      expect(w.opacity).toBeLessThanOrEqual(0.1);
      if (w.kind === 'rect') expect(w.stroke).toBeUndefined();
    }
  });

  it('v0.5: enforces Spotlight Mode dimming, focal-only labels, and Clean Figure export preservation', async () => {
    const mlDir = resolve(REPO_ROOT, 'qa/fixtures/ml_outbreak_205_11orf');
    const readMl = (f: string) => readFileSync(resolve(mlDir, f), 'utf-8');
    const tree = parseNewick(readMl('tree.nwk'));
    const meta = parseMetadataTable(readMl('metadata.tsv'), tree);

    const spotlightScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      palette: 'nature-editorial',
      branchGeometry: 'orthogonal',
      branchColorMode: 'fitch-ancestral',
      colorBranchesBy: 'clade',
      tipNodeColorBy: 'clade',
      spotlight: { mode: 'metadata', column: 'clade', values: ['G6'] },
      tipLabelMode: 'auto',
      showLegends: true,
      tracks: [
        { column: 'clade', visible: true, kind: 'categorical' },
        { column: 'host', visible: true, kind: 'categorical' },
      ],
    });

    const snap = extractDebugSceneSnapshot(spotlightScene);
    assertGeometryInvariants(snap, 'v05_spotlight_g6', ['clade', 'host']);
    expect(snap.spotlightActive).toBe(true);
    expect(snap.spotlightCount).toBeGreaterThan(10);
    expect(snap.visibleTipLabelTexts.length).toBeGreaterThan(0);

    // Every visible tip label in Spotlight Auto mode belongs to a spotlighted G6 tip!
    for (const lbl of snap.visibleTipLabelTexts) {
      const cleanName = lbl.replace(/…$/, '');
      const matchingTip = Object.keys(meta.rowsByTipName).find((k) => k.startsWith(cleanName));
      expect(matchingTip).toBeDefined();
      expect(meta.rowsByTipName[matchingTip!]!['clade']).toBe('G6');
    }

    // Background branches dimmed cleanly to #CBD5E1 with stroke <= 0.36 pt
    const branchesLayer = spotlightScene.layers.find((l) => l.name === 'branches')!;
    const dimmedBranches = branchesLayer.nodes.filter(
      (n) => n.kind === 'line' && n.stroke === '#CBD5E1' && n.strokeWidth <= 0.36
    );
    const focalBranches = branchesLayer.nodes.filter(
      (n) => n.kind === 'line' && n.stroke !== '#CBD5E1' && n.strokeWidth >= 0.6
    );
    expect(dimmedBranches.length).toBeGreaterThan(100);
    expect(focalBranches.length).toBeGreaterThan(15);

    // Subtle legend note present
    expect(snap.visibleLegendTexts).toContain('Spotlight:');
    expect(snap.visibleLegendTexts.some((t) => t.includes('G6') && t.includes('background dimmed'))).toBe(true);

    const pdfBytes = await exportSceneToPdf(spotlightScene, { title: 'v05_spotlight_g6' });
    runPdfAudit(
      pdfBytes,
      'v05_spotlight_g6',
      [
        ...spotlightScene.visibleTipLabelTexts,
        ...spotlightScene.visibleAxisTexts,
        ...spotlightScene.visibleTrackHeaderTexts,
        ...spotlightScene.visibleLegendTexts,
      ],
      spotlightScene.widthPt,
      spotlightScene.heightPt,
      ['clade', 'host']
    );
  });

  it('v0.5: renders neutral #F1F5F9 NA fractions in collapsed stacks, collapsed SNP caption, and flat harmonized GFF3 ORF schematic', () => {
    const mlDir = resolve(REPO_ROOT, 'qa/fixtures/ml_outbreak_205_11orf');
    const readMl = (f: string) => readFileSync(resolve(mlDir, f), 'utf-8');
    const tree = parseNewick(readMl('tree.nwk'));
    const aln = parseFasta(readMl('alignment.fasta'));
    const features = parseGff3(readMl('genome.gff3'));

    // Inject explicit NA values into categorical 'host' column for a third of tips so NA fraction is substantial
    const rawMetaLines = readMl('metadata.tsv').trim().split('\n');
    const headerCols = rawMetaLines[0]!.split('\t');
    const hostIdx = headerCols.indexOf('host');
    const modifiedMetaText = [
      rawMetaLines[0]!,
      ...rawMetaLines.slice(1).map((line, i) => {
        const parts = line.split('\t');
        if (i % 3 === 0) parts[hostIdx] = 'NA';
        return parts.join('\t');
      }),
    ].join('\n');
    const metaWithNa = parseMetadataTable(modifiedMetaText, tree);

    let majorCladeNode = -1;
    for (let c = tree.firstChild[tree.rootIndex]!; c !== -1; c = tree.nextSibling[c]!) {
      if (!tree.isTip[c] && tree.names[c] === '1') {
        majorCladeNode = c;
        break;
      }
    }
    expect(majorCladeNode).toBeGreaterThan(-1);

    const collapsedScene = buildSceneGraph({
      tree,
      metadata: metaWithNa,
      alignment: aln,
      features,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      collapsedNodeIds: new Set([majorCladeNode]),
      showSnpTrack: true,
      showGenomeMap: true,
      showLegends: true,
      tracks: [
        { column: 'clade', visible: true, kind: 'categorical' },
        { column: 'host', visible: true, kind: 'categorical' },
      ],
    });

    // 1. Collapsed categorical stack NA base and NA segment use neutral #F1F5F9 (never pure #FFFFFF)
    const metaLayer = collapsedScene.layers.find((l) => l.name === 'metadata-tracks')!;
    const hostStackBase = metaLayer.nodes.find(
      (n) => n.id.endsWith('-na-base') && n.meta?.column === 'host'
    );
    expect(hostStackBase).toBeDefined();
    if (hostStackBase?.kind === 'rect') {
      expect(hostStackBase.fill).toBe('#F1F5F9');
    }
    const hostStackNaSeg = metaLayer.nodes.find(
      (n) => n.id.includes('-seg-') && n.meta?.column === 'host' && n.meta?.value === null
    );
    expect(hostStackNaSeg).toBeDefined();
    if (hostStackNaSeg?.kind === 'rect') {
      expect(hostStackNaSeg.fill).toBe('#F1F5F9');
    }
    const hostCells = metaLayer.nodes.filter(
      (n) => n.kind === 'rect' && n.meta?.column === 'host' && n.fill
    );
    expect(hostCells.every((c) => c.kind === 'rect' && c.fill !== '#FFFFFF')).toBe(true);

    // 2. Collapsed SNP band has no decorative outer box and renders informative caption + polymorphic rug ticks
    const snpLayer = collapsedScene.layers.find((l) => l.name === 'snp-highlighter')!;
    expect(snpLayer.nodes.find((n) => n.id === 'snp-border')).toBeUndefined();
    const collapsedSnpCaption = snpLayer.nodes.find((n) => n.id.startsWith('snp-clade-caption-'));
    expect(collapsedSnpCaption).toBeDefined();
    if (collapsedSnpCaption?.kind === 'text') {
      expect(collapsedSnpCaption.text).toContain('203 sequences collapsed');
    }
    const polyTicks = snpLayer.nodes.filter((n) => n.id.startsWith('snp-poly-'));
    expect(polyTicks.length).toBeGreaterThan(0);

    // 3. Harmonized flat GFF3 genome backbone + flat low-chroma ORF blocks (rx <= 1.0)
    const gmLayer = collapsedScene.layers.find((l) => l.name === 'genome-map')!;
    const backbone = gmLayer.nodes.find((n) => n.id === 'genome-backbone');
    expect(backbone).toBeDefined();
    const orfRects = gmLayer.nodes.filter((n) => n.kind === 'rect' && n.id.startsWith('orf-box-'));
    expect(orfRects.length).toBeGreaterThanOrEqual(11);
    for (const r of orfRects) {
      if (r.kind === 'rect') {
        expect(r.rx ?? 0).toBeLessThanOrEqual(1.0);
        expect(r.stroke).toBe('#94A3B8');
      }
    }
  });

  it('v0.6: Lineage Mutations (Inline Branch Pills + Top & Bottom Genome Lollipop Strip) passes geometry & vector PDF/SVG audits', async () => {
    const mlDir = resolve(REPO_ROOT, 'qa/fixtures/ml_outbreak_205_11orf');
    const readMl = (f: string) => readFileSync(resolve(mlDir, f), 'utf-8');
    const tree = parseNewick(readMl('tree.nwk'));
    const meta = parseMetadataTable(readMl('metadata.tsv'), tree);
    const aln = parseFasta(readMl('alignment.fasta'));
    const features = parseGff3(readMl('genome.gff3'));
    const parsimony = reconstructParsimonyMutations(tree, aln, features);

    for (const lollipopPosition of ['top', 'bottom'] as const) {
      const scene = buildSceneGraph({
        tree,
        metadata: meta,
        alignment: aln,
        features,
        parsimony,
        layoutMode: 'rectangular',
        journalPreset: 'double-column',
        palette: 'nature-editorial',
        branchColorMode: 'fitch-ancestral',
        colorBranchesBy: 'clade',
        tipNodeColorBy: 'clade',
        branchMutationMode: 'major-clades',
        branchMutationFilter: 'nonsyn-aa',
        branchMutationSynapomorphiesOnly: true,
        branchMutationMaxPerBranch: 3,
        genomeTrackMode: 'lollipop-strip',
        lollipopPosition,
        tipLabelMode: 'auto',
        showLegends: true,
        tracks: [],
      });

      const snap = extractDebugSceneSnapshot(scene);
      assertGeometryInvariants(snap, `v06_lineage_mutations_${lollipopPosition}`);
      expect(snap.branchMutationMode).toBe('major-clades');
      expect(snap.genomeTrackMode).toBe('lollipop-strip');
      expect(snap.mutationPillBoxes.length).toBeGreaterThan(0);
      expect(snap.lollipopLabelBoxes.length).toBeGreaterThan(0);
      expect(scene.stats.mutationPillCount).toBeGreaterThan(0);
      expect(scene.stats.lollipopMutationCount).toBeGreaterThan(0);
      expect(scene.regions.snpHighlighter).toBeNull();
      expect(scene.regions.genomeMap).not.toBeNull();

      const svg = exportSceneToSvg(scene);
      assertLayeredSvg(svg, `v06_lineage_mutations_${lollipopPosition}`);
      const pdfBytes = await exportSceneToPdf(scene, { title: `v06_lineage_mutations_${lollipopPosition}` });
      runPdfAudit(
        pdfBytes,
        `v06_lineage_mutations_${lollipopPosition}`,
        [
          ...scene.visibleTipLabelTexts,
          ...scene.visibleAxisTexts,
          ...scene.visibleLegendTexts,
          ...scene.visibleMutationPillTexts,
          ...scene.visibleLollipopTexts,
        ],
        scene.widthPt,
        scene.heightPt
      );
    }
  });

  it('v0.6: Circular layout with Concentric Vector Metadata Rings + complete bottom legend emits pure vector arcs and zero raster images', async () => {
    const mlDir = resolve(REPO_ROOT, 'qa/fixtures/ml_outbreak_205_11orf');
    const readMl = (f: string) => readFileSync(resolve(mlDir, f), 'utf-8');
    const tree = parseNewick(readMl('tree.nwk'));
    const meta = parseMetadataTable(readMl('metadata.tsv'), tree);
    const aln = parseFasta(readMl('alignment.fasta'));
    const features = parseGff3(readMl('genome.gff3'));

    const tracks: VphyTrackConfig[] = [
      { column: 'clade', visible: true, kind: 'categorical' },
      { column: 'host', visible: true, kind: 'categorical' },
      { column: 'ct_value', visible: true, kind: 'continuous', palette: 'Blues' },
    ];

    const scene = buildSceneGraph({
      tree,
      metadata: meta,
      alignment: aln,
      features,
      layoutMode: 'circular',
      journalPreset: 'double-column',
      palette: 'nature-editorial',
      branchColorMode: 'fitch-ancestral',
      colorBranchesBy: 'clade',
      tipNodeColorBy: 'clade',
      genomeTrackMode: 'snp-matrix', // must pause gracefully in Circular without crashing or rendering linear SNP matrix
      showSnpTrack: true,
      showLegends: true,
      tracks,
    });

    const snap = extractDebugSceneSnapshot(scene);
    assertGeometryInvariants(snap, 'v06_circular_concentric_rings', ['clade', 'host', 'ct_value']);
    expect(snap.circularRingCount).toBe(3);
    expect(snap.ringSectorCount).toBeGreaterThan(10);
    expect(snap.genomeTrackMode).toBe('off');
    expect(snap.regions.snpHighlighter).toBeNull();
    expect(snap.regions.metadataTracks).not.toBeNull();
    expect(snap.regions.legend).not.toBeNull();
    expect(snap.visibleLegendTexts.length).toBeGreaterThan(5);

    const svg = exportSceneToSvg(scene);
    assertLayeredSvg(svg, 'v06_circular_concentric_rings');
    // True circular SVG A arc commands emitted for concentric annular rings
    expect(svg).toMatch(/<path d="M [^"]+ A [^"]+ L [^"]+ A [^"]+ Z"/);

    const pdfBytes = await exportSceneToPdf(scene, { title: 'v06_circular_concentric_rings' });
    runPdfAudit(
      pdfBytes,
      'v06_circular_concentric_rings',
      [
        ...scene.visibleTipLabelTexts,
        ...scene.visibleTrackHeaderTexts,
        ...scene.visibleLegendTexts,
      ],
      scene.widthPt,
      scene.heightPt,
      ['clade', 'host', 'ct_value']
    );
  });

  it('v0.6: Support-by-Weight, Numerals Only, Custom Clade Callout Labels + Subtext, and Classic Monograph pass all audits', async () => {
    const mlDir = resolve(REPO_ROOT, 'qa/fixtures/ml_outbreak_205_11orf');
    const readMl = (f: string) => readFileSync(resolve(mlDir, f), 'utf-8');
    const tree = parseNewick(readMl('tree.nwk'));
    const meta = parseMetadataTable(readMl('metadata.tsv'), tree);

    // Find an internal clade with ~15-60 tips for a custom narrative callout label
    let customCladeNode = -1;
    for (let u = 0; u < tree.nodeCount; u++) {
      if (tree.isTip[u] || u === tree.rootIndex) continue;
      let count = 0;
      const st = [u];
      while (st.length > 0) {
        const cur = st.pop()!;
        if (tree.isTip[cur]) count++;
        else for (let c = tree.firstChild[cur]!; c !== -1; c = tree.nextSibling[c]!) st.push(c);
      }
      if (count >= 20 && count <= 60) {
        customCladeNode = u;
        break;
      }
    }
    expect(customCladeNode).toBeGreaterThan(-1);

    const monographScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      palette: 'monochrome-accent',
      branchGeometry: 'orthogonal',
      tipAlignment: 'at-tips',
      tipLabelMode: 'all',
      supportDisplayMode: 'branch-weight',
      showCladeWashes: true,
      showLegends: true,
      customCladeLabels: { [customCladeNode]: '2024–25 Re-emergence Wave' },
      tracks: [],
    });

    const snap = extractDebugSceneSnapshot(monographScene);
    assertGeometryInvariants(snap, 'v06_classic_monograph');
    expect(snap.supportDisplayMode).toBe('branch-weight');

    // Distinct branch weights emitted (0.95 pt high, 0.55 pt mid, 0.32 pt low) and zero support dots
    const branches = monographScene.layers.find((l) => l.name === 'branches')!.nodes;
    const widths = new Set(
      branches.filter((n) => n.kind === 'line').map((n) => Number(n.strokeWidth.toFixed(2)))
    );
    expect(widths.has(0.95)).toBe(true);
    expect(widths.size).toBeGreaterThanOrEqual(2);
    const supLayer = monographScene.layers.find((l) => l.name === 'node-supports')!.nodes;
    expect(supLayer.filter((n) => n.kind === 'circle')).toHaveLength(0);

    // Custom clade callout title + epidemiological subtext present
    expect(snap.visibleCladeBracketTexts.some((t) => t.includes('2024–25 Re-emergence Wave'))).toBe(true);
    expect(snap.visibleCladeBracketTexts.some((t) => t.includes('n = '))).toBe(true);
    expect(snap.cladeWashSummary).toEqual({ source: 'custom', column: null, count: 1 });

    // Without custom clade labels, Classic Monograph auto-washes emit a self-explanatory '<column> (shaded):' legend key
    const autoWashScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      palette: 'monochrome-accent',
      branchGeometry: 'orthogonal',
      tipAlignment: 'at-tips',
      tipLabelMode: 'all',
      supportDisplayMode: 'branch-weight',
      showCladeWashes: true,
      showLegends: true,
      tracks: [],
    });
    const autoWashSnap = extractDebugSceneSnapshot(autoWashScene);
    assertGeometryInvariants(autoWashSnap, 'v06_classic_monograph_autowash');
    expect(autoWashSnap.cladeWashSummary).toMatchObject({
      source: 'auto-monophyletic',
      column: 'clade',
    });
    expect(autoWashSnap.cladeWashSummary!.count).toBeGreaterThanOrEqual(5);
    expect(autoWashSnap.visibleLegendTexts).toContain('clade (shaded):');

    const pdfBytes = await exportSceneToPdf(monographScene, { title: 'v06_classic_monograph' });
    runPdfAudit(
      pdfBytes,
      'v06_classic_monograph',
      [
        ...monographScene.visibleTipLabelTexts,
        ...monographScene.visibleAxisTexts,
        ...monographScene.visibleLegendTexts,
      ],
      monographScene.widthPt,
      monographScene.heightPt
    );

    // Numerals Only mode emits text numerals without dots
    const numeralsScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      supportDisplayMode: 'numerals-only',
      showLegends: true,
    });
    const numNodes = numeralsScene.layers.find((l) => l.name === 'node-supports')!.nodes;
    expect(numNodes.filter((n) => n.kind === 'circle')).toHaveLength(0);
    expect(numNodes.filter((n) => n.kind === 'text').length).toBeGreaterThan(0);
  });

  it('v0.7: IQ-TREE dual support (95/98 numerals + >=80/95% key) and Protein-Only FASTA (pills, AA lollipop strip, biochemical residue matrix) pass all audits', async () => {
    const iqTree = parseNewick(
      '(((Alpha_1:0.015,Alpha_2:0.018)95.4/98:0.032,(Alpha_3:0.012,Alpha_4:0.014)84.2/96:0.025)99.1/100:0.045,((Beta_1:0.020,Beta_2:0.019)76.0/92:0.028,(Outgroup_1:0.024,Outgroup_2:0.022)62.0/58:0.030)88.5/95:0.035);'
    );
    expect(iqTree.defaultSupportType).toBe('sh-alrt-ufboot');

    // Protein-only RdRp alignment (no GFF3 needed!) with clean synapomorphies on Alpha and Beta clades
    const baseSeq =
      'MKDEVLQPFWYRGHNSTCAVILMKDEVLQPFWYRGHNSTCAVILMKDEVLQPFWYRGHNSTCAVILMKDEVLQPFWYRGHNSTCAVIL';
    const mutate = (seq: string, edits: Array<[number, string]>) => {
      const arr = seq.split('');
      for (const [pos1, aa] of edits) arr[pos1 - 1] = aa;
      return arr.join('');
    };
    const fastaLines = [
      `>Alpha_1\n${mutate(baseSeq, [[8, 'L'], [24, 'K'], [52, 'V']])}`,
      `>Alpha_2\n${mutate(baseSeq, [[8, 'L'], [24, 'K'], [52, 'V']])}`,
      `>Alpha_3\n${mutate(baseSeq, [[8, 'L'], [24, 'K'], [60, 'D']])}`,
      `>Alpha_4\n${mutate(baseSeq, [[8, 'L'], [24, 'K'], [60, 'D']])}`,
      `>Beta_1\n${mutate(baseSeq, [[14, 'R'], [38, 'E']])}`,
      `>Beta_2\n${mutate(baseSeq, [[14, 'R'], [38, 'E']])}`,
      `>Outgroup_1\n${baseSeq}`,
      `>Outgroup_2\n${baseSeq}`,
    ].join('\n');
    const aln = parseFasta(fastaLines);
    expect(aln.alphabet).toBe('aa');
    const pars = reconstructParsimonyMutations(iqTree, aln, []);
    expect(pars.totalMutations).toBeGreaterThanOrEqual(4);

    // 1. Dual-support Numerals + Protein Lollipop Strip + Inline AA Mutation Pills
    const lolliScene = buildSceneGraph({
      tree: iqTree,
      alignment: aln,
      parsimony: pars,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      supportDisplayMode: 'numerals-only',
      supportType: 'sh-alrt-ufboot',
      branchMutationMode: 'major-clades',
      branchMutationFilter: 'nonsyn-aa',
      genomeTrackMode: 'lollipop-strip',
      lollipopPosition: 'top',
      showLegends: true,
    });
    const lolliSnap = extractDebugSceneSnapshot(lolliScene);
    assertGeometryInvariants(lolliSnap, 'v07_iqtree_protein_lollipop');
    expect(lolliSnap.effectiveSupportType).toBe('sh-alrt-ufboot');
    const supTexts = lolliScene.layers
      .find((l) => l.name === 'node-supports')!
      .nodes.filter((n) => n.kind === 'text')
      .map((n) => n.text);
    expect(supTexts.some((t) => t === '95.4/98' || t === '99.1/100')).toBe(true);
    expect(lolliSnap.visibleLegendTexts.some((t) => t.includes('SH-aLRT / UFBoot'))).toBe(true);
    expect(lolliSnap.visibleLegendTexts.some((t) => t.includes('≥70/70%'))).toBe(true);
    expect(lolliSnap.visibleMutationPillTexts.length).toBeGreaterThan(0);
    expect(lolliSnap.visibleLollipopTexts.length).toBeGreaterThan(0);
    expect(lolliSnap.visibleAxisTexts).toContain('Protein Substitutions');
    expect(lolliSnap.visibleAxisTexts.some((t) => /\baa\b/.test(t))).toBe(true);

    const lolliPdf = await exportSceneToPdf(lolliScene, { title: 'v07_iqtree_protein_lollipop' });
    runPdfAudit(
      lolliPdf,
      'v07_iqtree_protein_lollipop',
      [
        ...lolliScene.visibleTipLabelTexts,
        ...lolliScene.visibleAxisTexts,
        ...lolliScene.visibleLegendTexts,
        ...lolliScene.visibleMutationPillTexts,
        ...lolliScene.visibleLollipopTexts,
      ],
      lolliScene.widthPt,
      lolliScene.heightPt
    );

    // 2. Protein Biochemical Residue Matrix + Node-Dots dual-support legend (>=80/95%)
    const matrixScene = buildSceneGraph({
      tree: iqTree,
      alignment: aln,
      parsimony: pars,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      supportDisplayMode: 'node-dots',
      supportType: 'sh-alrt-ufboot',
      genomeTrackMode: 'snp-matrix',
      showSnpTrack: true,
      showLegends: true,
    });
    const matrixSnap = extractDebugSceneSnapshot(matrixScene);
    assertGeometryInvariants(matrixSnap, 'v07_protein_residue_matrix');
    expect(matrixSnap.regions.snpHighlighter).not.toBeNull();
    expect(matrixSnap.visibleLegendTexts).toContain('Protein AA:');
    expect(matrixSnap.visibleLegendTexts.some((t) => t.includes('≥80/95%'))).toBe(true);
    expect(matrixSnap.visibleAxisTexts.some((t) => t.includes('aa'))).toBe(true);
  });

  it('v0.7: 27-tip Circular layout with 3 rings displays 100% verbatim (zero ellipsis) tip names and Clustered Lollipops stack across multiple tiers', async () => {
    // A. Realistic 27-tip Wildlife Paramyxovirus circular tree with long names (28–38 chars) + 3 rings
    const tipNames = Array.from(
      { length: 27 },
      (_, i) => `Paramyxo_Pteropus_alecto_QLD_${String(i + 1).padStart(2, '0')}`
    );
    const buildBalanced = (list: string[]): string => {
      if (list.length === 1) return `${list[0]}:${(0.03 + (list[0]!.charCodeAt(list[0]!.length - 1) % 5) * 0.008).toFixed(3)}`;
      const mid = Math.floor(list.length / 2);
      return `(${buildBalanced(list.slice(0, mid))},${buildBalanced(list.slice(mid))})0.96:0.025`;
    };
    const paramyxoTree = parseNewick(`${buildBalanced(tipNames)};`);
    const metaRows = ['taxon\thost_order\tcountry\tgenome_completeness'];
    const hosts = ['Chiroptera', 'Rodentia', 'Carnivora', 'Cetartiodactyla'];
    const countries = ['Australia', 'Malaysia', 'Ghana', 'Brazil'];
    tipNames.forEach((n, i) => {
      metaRows.push(`${n}\t${hosts[i % hosts.length]}\t${countries[i % countries.length]}\t${(92 + (i % 8)).toFixed(1)}`);
    });
    const paramyxoMeta = parseMetadataTable(metaRows.join('\n'), paramyxoTree);

    const circScene = buildSceneGraph({
      tree: paramyxoTree,
      metadata: paramyxoMeta,
      layoutMode: 'circular',
      journalPreset: 'double-column',
      palette: 'nature-editorial',
      colorBranchesBy: 'host_order',
      branchColorMode: 'fitch-ancestral',
      tipNodeColorBy: 'host_order',
      showLegends: true,
      tracks: [
        { column: 'host_order', visible: true, kind: 'categorical' },
        { column: 'country', visible: true, kind: 'categorical' },
        { column: 'genome_completeness', visible: true, kind: 'continuous', palette: 'Blues' },
      ],
    });
    const circSnap = extractDebugSceneSnapshot(circScene);
    assertGeometryInvariants(circSnap, 'v07_circular_paramyxo_verbatim', [
      'host_order',
      'country',
      'genome_completeness',
    ]);
    expect(circSnap.visibleTipLabelTexts).toHaveLength(27);
    expect(
      circSnap.visibleTipLabelTexts.filter((t) => t.includes('…')),
      'Dynamic radial label budget must render all 27 Paramyxo tip labels verbatim without ellipsis truncation'
    ).toHaveLength(0);

    const circPdf = await exportSceneToPdf(circScene, { title: 'v07_circular_paramyxo_verbatim' });
    runPdfAudit(
      circPdf,
      'v07_circular_paramyxo_verbatim',
      [
        ...circScene.visibleTipLabelTexts,
        ...circScene.visibleTrackHeaderTexts,
        ...circScene.visibleLegendTexts,
      ],
      circScene.widthPt,
      circScene.heightPt,
      ['host_order', 'country', 'genome_completeness']
    );

    // B. Dense clustered ORF1a mutations: verify multi-tier vertical stagger & bounded leader drift
    const denseTree = parseNewick(
      '(((S1:0.01,S2:0.01)0.99:0.04,(S3:0.01,S4:0.01)0.99:0.04)0.99:0.05,(R1:0.02,R2:0.02)0.98:0.04);'
    );
    const len = 3000;
    const refArr = Array.from({ length: len }, (_, idx) => ['A', 'C', 'G', 'T'][idx % 4]!);
    const makeSeq = (sites: number[]) => {
      const a = [...refArr];
      for (const s of sites) a[s - 1] = a[s - 1] === 'A' ? 'G' : 'A';
      return a.join('');
    };
    // Pack 9 mutations tightly inside sites 210..450 (all inside a narrow 8% band of ORF1a)
    const clusterA = [211, 241, 271, 301, 331];
    const clusterB = [361, 391, 421, 451];
    const denseFasta = [
      `>S1\n${makeSeq(clusterA)}`,
      `>S2\n${makeSeq(clusterA)}`,
      `>S3\n${makeSeq(clusterB)}`,
      `>S4\n${makeSeq(clusterB)}`,
      `>R1\n${makeSeq([])}`,
      `>R2\n${makeSeq([])}`,
    ].join('\n');
    const denseGff = [
      '##gff-version 3',
      'viral\tref\tCDS\t100\t1500\t.\t+\t0\tID=ORF1a;Name=ORF1a',
      'viral\tref\tCDS\t1550\t2900\t.\t+\t0\tID=S;Name=Spike',
    ].join('\n');
    const denseAln = parseFasta(denseFasta);
    const denseFeats = parseGff3(denseGff);
    const densePars = reconstructParsimonyMutations(denseTree, denseAln, denseFeats);

    const clusterScene = buildSceneGraph({
      tree: denseTree,
      alignment: denseAln,
      features: denseFeats,
      parsimony: densePars,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      branchMutationMode: 'major-clades',
      branchMutationFilter: 'all-nt',
      branchMutationMaxPerBranch: 6,
      genomeTrackMode: 'lollipop-strip',
      lollipopPosition: 'top',
      showLegends: true,
    });
    const clusterSnap = extractDebugSceneSnapshot(clusterScene);
    assertGeometryInvariants(clusterSnap, 'v07_multitier_clustered_lollipops');
    expect(clusterSnap.lollipopLabelBoxes.length).toBeGreaterThanOrEqual(6);

    // Verify labels actually stagger across >= 2 distinct vertical baseline tiers (instead of one jammed horizontal line!)
    const distinctY = new Set(clusterSnap.lollipopLabelBoxes.map((b) => Math.round(b.bbox.minY)));
    expect(distinctY.size).toBeGreaterThanOrEqual(2);

    // Verify horizontal drift from each dot to its label stays tightly bounded (< 48 pt)
    const genomeLayer = clusterScene.layers.find((l) => l.name === 'genome-map')!.nodes;
    const dotXByLabel = new Map<string, number>();
    for (const n of genomeLayer) {
      if (n.kind === 'circle' && n.meta?.role === 'lollipop-dot' && typeof n.meta.value === 'string') {
        dotXByLabel.set(n.meta.value, n.cx);
      }
    }
    for (const lb of clusterSnap.lollipopLabelBoxes) {
      const dotX = dotXByLabel.get(lb.text);
      if (dotX !== undefined) {
        const labelMidX = (lb.bbox.minX + lb.bbox.maxX) / 2;
        expect(Math.abs(labelMidX - dotX), `Excessive horizontal drift for lollipop "${lb.text}"`).toBeLessThan(48);
      }
    }
  });

  it('v0.7: Bundled vector Italic TrueType font, Journal Panel Tag, Long-Branch Break (//), Custom Category Colors, and Track Reorder pass full vector audit', async () => {
    // Include one extreme 15x outgroup branch to trigger explicit Long-Branch Break (//)
    const tree = parseNewick(
      '(((Alpha_01|HostA|2024:0.012,Alpha_02|HostA|2024:0.014)0.98:0.018,(Beta_01|HostB|2024:0.015,Beta_02|HostB|2024:0.011)0.95:0.016)0.99:0.022,Outgroup_Distal|Wildlife|2020:0.420);'
    );
    const meta = parseMetadataTable(
      [
        'taxon\thost\tregion',
        'Alpha_01|HostA|2024\tHuman\tNSW',
        'Alpha_02|HostA|2024\tHuman\tQLD',
        'Beta_01|HostB|2024\tSwine\tVIC',
        'Beta_02|HostB|2024\tSwine\tNSW',
        'Outgroup_Distal|Wildlife|2020\tBat\tNT',
      ].join('\n'),
      tree
    );
    const customHex = '#7C2D12';
    const scene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      panelLabel: 'a',
      compressLongBranches: true,
      tipLabelFormat: {
        delimiter: '|',
        keepTokens: [1],
        replaceUnderscores: true,
        appendColumn: 'region',
        italic: true,
      },
      categoryColorOverrides: {
        host: { Human: customHex },
      },
      colorBranchesBy: 'host',
      showLegends: true,
      tracks: [
        { column: 'region', visible: true, kind: 'categorical' },
        { column: 'host', visible: true, kind: 'categorical' },
      ],
    });
    const snap = extractDebugSceneSnapshot(scene);
    assertGeometryInvariants(snap, 'v07_italic_panel_break_colors', ['region', 'host']);
    expect(snap.panelLabel).toBe('a');
    expect(snap.truncatedBranchCount).toBeGreaterThanOrEqual(1);
    expect(snap.visibleTipLabelTexts).toContain('Alpha 01 (NSW)');
    expect(snap.visibleTipLabelTexts).toContain('Outgroup Distal (NT)');
    expect(snap.visibleLegendTexts.some((t) => t.includes('//'))).toBe(true);

    // Track reorder respected: 'region' appears to the left of 'host'
    const regionHdr = snap.trackHeaderBoxes.find((h) => h.text === 'region')!;
    const hostHdr = snap.trackHeaderBoxes.find((h) => h.text === 'host')!;
    expect(regionHdr.bbox.minX).toBeLessThan(hostHdr.bbox.minX);

    // Custom category color override propagated to metadata cells & SVG
    const svg = exportSceneToSvg(scene);
    assertLayeredSvg(svg, 'v07_italic_panel_break_colors');
    expect(svg).toContain('font-style="italic"');
    expect(svg.toUpperCase()).toContain(customHex);

    // Branch break // glyphs emitted in branches layer
    const branchNodes = scene.layers.find((l) => l.name === 'branches')!.nodes;
    expect(branchNodes.some((n) => n.meta?.role === 'branch-break')).toBe(true);

    // Export PDF and confirm LiberationSans-Italic is embedded + verbatim text + zero raster images
    const pdfBytes = await exportSceneToPdf(scene, { title: 'v07_italic_panel_break_colors' });
    runPdfAudit(
      pdfBytes,
      'v07_italic_panel_break_colors',
      [
        'a',
        ...scene.visibleTipLabelTexts,
        ...scene.visibleAxisTexts,
        ...scene.visibleTrackHeaderTexts,
        ...scene.visibleLegendTexts,
      ],
      scene.widthPt,
      scene.heightPt,
      ['region', 'host']
    );

    const pdfPath = resolve(TMP_OUT_DIR, 'v07_italic_panel_break_colors.pdf');
    const fontsOut = execFileSync('pdffonts', [pdfPath], { encoding: 'utf-8' });
    expect(fontsOut).toMatch(/Italic/i);
  });
});

describe('v0.8 Spotlight Identity, Study Isolates BoldItalic, Journal Preflight Boundaries & Hidden-Data Privacy', () => {
  const FIX_A_DIR = resolve(REPO_ROOT, 'qa/fixtures/v08_spotlight_identity_12');
  const FIX_C_DIR = resolve(REPO_ROOT, 'qa/fixtures/v08_dense_205_stress');

  it('Fixture A: Spotlight Callout-Attached Cells (default) & Full-Context Tracks preserve exact tipId-to-metadata association, duplicate display names, missing shape, Study Isolates BoldItalic, and non-monophyletic Contiguous Runs', async () => {
    const tree = parseNewick(readFileSync(resolve(FIX_A_DIR, 'tree.nwk'), 'utf-8'));
    const meta = parseMetadataTable(readFileSync(resolve(FIX_A_DIR, 'metadata.tsv'), 'utf-8'), tree);
    const tracks: VphyTrackConfig[] = [
      { column: 'state', visible: true, kind: 'categorical' },
      { column: 'shape', visible: true, kind: 'categorical' },
    ];
    const lockedColors = buildSourceCategoryColorMap(
      meta.columns,
      'nature-editorial',
      ['state', 'shape', 'group']
    );

    // 1. Tight vertical height (58 mm) forces focal tip labels T04–T09 to fan vertically!
    const calloutScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 174,
      heightMm: 58,
      spotlight: { mode: 'metadata', column: 'group', values: ['focal'] },
      spotlightTrackLayout: 'callout-cells',
      tipLabelFormat: { displayColumn: 'display' },
      tipNodeShapeBy: 'shape',
      studyIsolates: { mode: 'metadata', column: 'study', values: ['yes'] },
      lockedCategoryColors: lockedColors,
      showLegends: true,
      tracks,
    });
    const calloutSnap = extractDebugSceneSnapshot(calloutScene);
    assertGeometryInvariants(calloutSnap, 'v08_fixA_spotlight_callout_cells', ['state', 'shape']);

    // Verify full-height unaligned metadata strip is omitted and callout cells are emitted on each focal callout!
    expect(calloutSnap.trackRows).toHaveLength(0);
    expect(calloutScene.spotlightCallouts).toHaveLength(6);
    expect(calloutScene.spotlightCallouts.map((c) => c.tipId)).toEqual([
      'T04',
      'T05',
      'T06',
      'T07',
      'T08',
      'T09',
    ]);
    // Confirm labels genuinely fanned (vertical displacement > 0.5 pt on at least some focal tips)
    expect(calloutScene.spotlightCallouts.some((c) => Math.abs(c.labelY - c.sourceY) > 0.5)).toBe(true);
    // Confirm displayed tree order is strictly preserved during collision-avoidance spacing
    for (let i = 1; i < calloutScene.spotlightCallouts.length; i++) {
      expect(calloutScene.spotlightCallouts[i]!.labelY).toBeGreaterThan(
        calloutScene.spotlightCallouts[i - 1]!.labelY
      );
    }

    // Verify EVERY callout cell matches immutable tipId metadata record AND aligns within <= 0.5 pt of labelCenterY!
    const expectedStates: Record<string, string> = {
      T04: 'A',
      T05: 'B',
      T06: 'C',
      T07: 'D',
      T08: 'E',
      T09: 'F',
    };
    const expectedShapes: Record<string, string | null> = {
      T04: 'square',
      T05: 'circle',
      T06: 'square',
      T07: 'circle',
      T08: null, // missing shape!
      T09: 'circle',
    };

    for (const c of calloutScene.spotlightCallouts) {
      expect(c.cells).toHaveLength(2);
      const stateCell = c.cells.find((cl) => cl.column === 'state')!;
      const shapeCell = c.cells.find((cl) => cl.column === 'shape')!;
      expect(stateCell.value).toBe(expectedStates[c.tipId]);
      expect(stateCell.fill).toBe(lockedColors.state![expectedStates[c.tipId]!]);
      expect(Math.abs(stateCell.centerY - c.labelCenterY)).toBeLessThanOrEqual(0.5);

      expect(shapeCell.value).toBe(expectedShapes[c.tipId]);
      expect(Math.abs(shapeCell.centerY - c.labelCenterY)).toBeLessThanOrEqual(0.5);
      if (c.tipId === 'T08') {
        expect(shapeCell.isMissing).toBe(true);
        expect(shapeCell.fill).toBe('#F1F5F9');
        expect(c.tipMarkerMissing).toBe(true);
      } else {
        expect(shapeCell.isMissing).toBe(false);
        expect(shapeCell.fill).toBe(lockedColors.shape![expectedShapes[c.tipId]!]!);
      }
    }

    // Duplicate display name 'Shared' on T06 and T07 MUST keep distinct C/square vs D/circle colours!
    const c6 = calloutScene.spotlightCallouts.find((c) => c.tipId === 'T06')!;
    const c7 = calloutScene.spotlightCallouts.find((c) => c.tipId === 'T07')!;
    expect(c6.displayLabel).toBe('Shared');
    expect(c7.displayLabel).toBe('Shared');
    expect(c6.cells[0]!.fill).not.toBe(c7.cells[0]!.fill);
    expect(c6.cells[1]!.fill).not.toBe(c7.cells[1]!.fill);

    // 'Focal samples' title + track headers emitted cleanly; export SVG & PDF pass full vector audit
    const axisNodes = calloutScene.layers.find((l) => l.name === 'grid-and-axes')!.nodes;
    expect(axisNodes.some((n) => n.kind === 'text' && n.id === 'spotlight-focal-header' && n.text === 'Focal samples')).toBe(true);
    expect(calloutScene.visibleAxisTexts).toContain('Focal samples');
    expect(calloutScene.visibleTrackHeaderTexts).toContain('state');
    expect(calloutScene.visibleTrackHeaderTexts).toContain('shape');

    const calloutSvg = exportSceneToSvg(calloutScene);
    assertLayeredSvg(calloutSvg, 'v08_fixA_spotlight_callout_cells');
    const calloutPdf = await exportSceneToPdf(calloutScene, { title: 'v08_fixA_spotlight_callout_cells' });
    runPdfAudit(
      calloutPdf,
      'v08_fixA_spotlight_callout_cells',
      [
        'Focal samples',
        ...calloutScene.visibleTipLabelTexts,
        ...calloutScene.visibleAxisTexts,
        ...calloutScene.visibleTrackHeaderTexts,
        ...calloutScene.visibleLegendTexts,
      ],
      calloutScene.widthPt,
      calloutScene.heightPt,
      ['state', 'shape']
    );

    // 2. Full-Context Tracks mode: full strips sit adjacent to tree at true sourceY BEFORE outer displaced labels!
    const fullContextScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 174,
      heightMm: 58,
      spotlight: { mode: 'metadata', column: 'group', values: ['focal'] },
      spotlightTrackLayout: 'full-context',
      tipLabelFormat: { displayColumn: 'display' },
      lockedCategoryColors: lockedColors,
      showLegends: true,
      tracks,
    });
    const fullContextSnap = extractDebugSceneSnapshot(fullContextScene);
    assertGeometryInvariants(fullContextSnap, 'v08_fixA_spotlight_full_context', ['state', 'shape']);
    expect(fullContextSnap.trackRows).toHaveLength(24); // 2 tracks × 12 tips
    expect(new Set(fullContextSnap.trackRows.map((r) => r.tipName)).size).toBe(12);
    expect(fullContextSnap.regions.metadataTracks).not.toBeNull();
    // Every displaced focal label MUST sit strictly to the right of the full-context metadata strip!
    const trackRightX = fullContextSnap.regions.metadataTracks!.maxX;
    for (const lb of fullContextSnap.tipLabelBoxes) {
      expect(lb.bbox.minX).toBeGreaterThan(trackRightX);
    }
    const fullCtxPdf = await exportSceneToPdf(fullContextScene, { title: 'v08_fixA_spotlight_full_context' });
    runPdfAudit(
      fullCtxPdf,
      'v08_fixA_spotlight_full_context',
      [
        ...fullContextScene.visibleTipLabelTexts,
        ...fullContextScene.visibleAxisTexts,
        ...fullContextScene.visibleTrackHeaderTexts,
        ...fullContextScene.visibleLegendTexts,
      ],
      fullContextScene.widthPt,
      fullContextScene.heightPt,
      ['state', 'shape']
    );

    // 3. Study Isolates (study = yes) + Italic => 6 BoldItalic labels & 6 Italic labels with genuine embedded BoldItalic TrueType!
    const studyScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      tipLabelMode: 'all',
      tipLabelFormat: { displayColumn: 'display', italic: true, appendColumn: 'state', keepSuffixUpright: true },
      studyIsolates: { mode: 'metadata', column: 'study', values: ['yes'] },
      tipNodeShapeBy: 'shape',
      showLegends: true,
    });
    const studySnap = extractDebugSceneSnapshot(studyScene);
    assertGeometryInvariants(studySnap, 'v08_fixA_study_isolates_bolditalic');
    expect(studyScene.studyIsolateCount).toBe(6);

    const tipLayerNodes = studyScene.layers.find((l) => l.name === 'tip-labels')!.nodes;
    const italicTipIdsBold = new Set<string>();
    const italicTipIdsRegular = new Set<string>();
    const uprightSuffixNodes: string[] = [];
    for (const n of tipLayerNodes) {
      if (n.kind !== 'text' || n.meta?.role !== 'tip-label' || !n.meta.tipName) continue;
      if (n.fontStyle === 'italic' && n.fontWeight === 'bold') italicTipIdsBold.add(n.meta.tipName);
      if (n.fontStyle === 'italic' && n.fontWeight === 'normal') italicTipIdsRegular.add(n.meta.tipName);
      if (n.fontStyle !== 'italic') uprightSuffixNodes.push(n.text);
    }
    expect(italicTipIdsBold.size).toBe(6);
    expect(italicTipIdsRegular.size).toBe(6);
    expect(uprightSuffixNodes.length).toBeGreaterThanOrEqual(6);

    const studySvg = exportSceneToSvg(studyScene);
    expect(studySvg).toContain('font-weight="bold"');
    expect(studySvg).toContain('font-style="italic"');

    const studyPdf = await exportSceneToPdf(studyScene, { title: 'v08_fixA_study_isolates_bolditalic' });
    runPdfAudit(
      studyPdf,
      'v08_fixA_study_isolates_bolditalic',
      [
        ...studyScene.visibleAxisTexts,
        ...studyScene.visibleLegendTexts,
        'Focus-04',
        'Ref-01',
      ],
      studyScene.widthPt,
      studyScene.heightPt
    );
    const studyPdfPath = resolve(TMP_OUT_DIR, 'v08_fixA_study_isolates_bolditalic.pdf');
    const studyFontsOut = execFileSync('pdffonts', [studyPdfPath], { encoding: 'utf-8' });
    expect(studyFontsOut).toMatch(/BoldItalic/i);
    expect(studyFontsOut).toMatch(/Italic/i);

    // 4. Adjacent non-monophyletic T03 + T04 produces a Contiguous Runs bracket (min 2) but NEVER a Monophyletic Clades bracket!
    const borderMeta = parseMetadataTable(
      [
        'taxon\tzone',
        'T01\tNorth',
        'T02\tNorth',
        'T03\tBorder',
        'T04\tBorder',
        'T05\tSouth',
        'T06\tSouth',
        'T07\tSouth',
        'T08\tSouth',
        'T09\tSouth',
        'T10\tEast',
        'T11\tEast',
        'T12\tEast',
      ].join('\n'),
      tree
    );
    const getZone = (tipName: string): string | null => {
      const rec = borderMeta.rowsByTipName[tipName];
      const val = rec?.['zone'];
      return val !== null && val !== undefined && String(val).trim() !== '' ? String(val) : null;
    };
    const displayedRows = Array.from(tree.tipIndices).map((ni) => {
      const name = tree.names[ni]!;
      return {
        nodeIndex: ni,
        isCollapsedClade: false,
        descendantTipNames: [name],
        collapsedTipCount: 1,
      };
    });
    const contig = computeContiguousRunBrackets(
      displayedRows.map((r) => getZone(r.descendantTipNames[0]!)),
      undefined,
      2
    );
    const mono = computeMonophyleticCladeBrackets(tree, displayedRows, getZone, 2);
    expect(contig.brackets.some((b) => b.label === 'Border' && b.count === 2)).toBe(true);
    expect(mono.brackets.some((b) => b.label === 'Border')).toBe(false);
  });

  it('Fixture C (205-tip stress): Fit-Feasibility notice, sequential journal profile switching, strict Preflight boundaries, locked category colours, and zero SENTINEL_EXCLUDED_999 export leakage', async () => {
    const tree = parseNewick(readFileSync(resolve(FIX_C_DIR, 'tree.nwk'), 'utf-8'));
    const meta = parseMetadataTable(readFileSync(resolve(FIX_C_DIR, 'metadata.tsv'), 'utf-8'), tree);
    expect(tree.tipCount).toBe(205);
    const divCol = meta.columns.find((c) => c.name === 'division')!;
    expect(divCol.uniqueValues?.length).toBe(22);

    const lockedColors = buildSourceCategoryColorMap(
      meta.columns,
      'nature-editorial',
      ['clade', 'state', 'host', 'division', 'group']
    );

    // 1. On nature-main (183 × 170 mm, 5 pt tips): Fit-Feasibility explains ~434 mm budget without pruning tips
    const natureScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 183,
      heightMm: 170,
      tipFontPtOverride: 5,
      keyFontPtOverride: 5.5,
      branchStrokePt: 0.55,
      leaderStrokePtOverride: 0.3,
      panelLabel: 'a',
      panelFontPtOverride: 8,
      lockedCategoryColors: lockedColors,
      showLegends: true,
      tracks: [
        { column: 'clade', visible: true, kind: 'categorical' },
        { column: 'state', visible: true, kind: 'categorical' },
      ],
    });
    expect(natureScene.tipRows).toHaveLength(205); // NEVER prunes tips!
    const fit = computeFitFeasibility({
      activeTipCount: 205,
      tipFontPt: 5,
      availableTreeHeightMm: 150,
      layoutMode: 'rectangular',
    });
    expect(fit.feasible).toBe(false);
    expect(Math.round(fit.rowBudgetMm)).toBeGreaterThanOrEqual(430);
    expect(Math.round(fit.rowBudgetMm)).toBeLessThanOrEqual(438);
    expect(fit.message).toContain('205 labels');
    expect(fit.message).toContain('Spotlight Focus');

    // 2. Sequential profile switching: nature-main -> nature-comms -> nature-micro
    const pfNatureMain = evaluateJournalPreflight({
      scene: natureScene,
      profile: getJournalProfile('nature-main'),
      activeTipCount: 205,
      sourceTipCount: 205,
    });
    // 8 pt lowercase panel ID passes Nature while 5 pt ordinary text passes 5-7 pt range!
    expect(pfNatureMain.checks.find((c) => c.id === 'panel-id-rule')?.status).toBe('passed');
    expect(pfNatureMain.checks.find((c) => c.id === 'width-preset')?.status).toBe('passed');
    expect(pfNatureMain.checks.find((c) => c.id === 'stroke-pt')?.status).toBe('passed');

    // Switch to Nature Communications (keeps 0.55 pt branches -> flags < 1.0 pt strokes + Support-by-Weight quick actions!)
    const pfNatureComms = evaluateJournalPreflight({
      scene: natureScene,
      profile: getJournalProfile('nature-comms'),
      activeTipCount: 205,
      sourceTipCount: 205,
      supportDisplayMode: 'branch-weight',
    });
    const ncStroke = pfNatureComms.checks.find((c) => c.id === 'stroke-pt')!;
    expect(ncStroke.status).toBe('advisory');
    expect(ncStroke.quickActions?.map((a) => a.id)).toContain('switch-support-dots');
    expect(ncStroke.quickActions?.map((a) => a.id)).toContain('switch-support-numerals');

    // Switch to Nature Microbiology (keeps 183 mm width -> explicitly flags > 180 mm requirement!)
    const pfNatureMicro = evaluateJournalPreflight({
      scene: natureScene,
      profile: getJournalProfile('nature-micro'),
      activeTipCount: 205,
      sourceTipCount: 205,
    });
    expect(pfNatureMicro.checks.find((c) => c.id === 'width-range')?.status).toBe('failed');
    expect(pfNatureMicro.checks.find((c) => c.id === 'panel-id-rule')).toBeUndefined(); // Does NOT inherit flagship 8 pt rule!

    // 3. Strict numeric boundary matrix
    // 3a. 0.25 pt stroke: passes Nature (>= 0.25) and FAILS BMC (> 0.25); 0.35 pt PASSES BMC!
    const scene025 = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 170,
      heightMm: 150,
      branchStrokePt: 0.25,
      showTipLeaderLines: false,
      tipFontPtOverride: 6.5,
      keyFontPtOverride: 6.5,
    });
    expect(
      evaluateJournalPreflight({ scene: scene025, profile: getJournalProfile('nature-main'), activeTipCount: 205, sourceTipCount: 205 })
        .checks.find((c) => c.id === 'stroke-pt')?.status
    ).toBe('passed');
    expect(
      evaluateJournalPreflight({ scene: scene025, profile: getJournalProfile('bmc'), activeTipCount: 205, sourceTipCount: 205 })
        .checks.find((c) => c.id === 'stroke-pt')?.status
    ).toBe('failed');

    const scene035 = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 170,
      heightMm: 150,
      branchStrokePt: 0.35,
      showTipLeaderLines: false,
      tipFontPtOverride: 6.5,
      keyFontPtOverride: 6.5,
    });
    expect(
      evaluateJournalPreflight({ scene: scene035, profile: getJournalProfile('bmc'), activeTipCount: 205, sourceTipCount: 205 })
        .checks.find((c) => c.id === 'stroke-pt')?.status
    ).toBe('passed');

    // 3b. 8 pt ordinary tip fails Nature (5-7 pt) while 8 pt panel ID passes!
    const scene8ptTip = buildSceneGraph({
      tree: parseNewick('(A:0.1,B:0.1,(C:0.1,D:0.1):0.1);'),
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 183,
      heightMm: 120,
      tipFontPtOverride: 8,
      keyFontPtOverride: 6,
      panelLabel: 'a',
      panelFontPtOverride: 8,
      branchStrokePt: 0.5,
    });
    const pf8ptNature = evaluateJournalPreflight({
      scene: scene8ptTip,
      profile: getJournalProfile('nature-main'),
      activeTipCount: 4,
      sourceTipCount: 4,
    });
    expect(pf8ptNature.checks.find((c) => c.id === 'panel-id-rule')?.status).toBe('passed');
    expect(pf8ptNature.checks.find((c) => c.id === 'ordinary-text-pt')?.status).toBe('failed');

    // 3c. PLOS Pathogens strict text boundary: 7.99 fails, 8.00 passes, 12.00 passes, 12.01 fails + Liberation Sans advisory + working-master delivery!
    const tinyTree = parseNewick('(A:0.1,B:0.1,(C:0.1,D:0.1):0.1);');
    const mkPlosScene = (pt: number) =>
      buildSceneGraph({
        tree: tinyTree,
        layoutMode: 'rectangular',
        journalPreset: 'custom',
        widthMm: 132,
        heightMm: 120,
        tipFontPtOverride: pt,
        keyFontPtOverride: pt,
        showScaleBar: false,
        showLegends: false,
      });
    const pf799 = evaluateJournalPreflight({
      scene: mkPlosScene(7.99),
      profile: getJournalProfile('plos-pathogens'),
      activeTipCount: 4,
      sourceTipCount: 4,
    });
    const pf800 = evaluateJournalPreflight({
      scene: mkPlosScene(8.0),
      profile: getJournalProfile('plos-pathogens'),
      activeTipCount: 4,
      sourceTipCount: 4,
    });
    const pf1200 = evaluateJournalPreflight({
      scene: mkPlosScene(12.0),
      profile: getJournalProfile('plos-pathogens'),
      activeTipCount: 4,
      sourceTipCount: 4,
    });
    const pf1201 = evaluateJournalPreflight({
      scene: mkPlosScene(12.01),
      profile: getJournalProfile('plos-pathogens'),
      activeTipCount: 4,
      sourceTipCount: 4,
    });
    expect(pf799.checks.find((c) => c.id === 'ordinary-text-pt')?.status).toBe('failed');
    expect(pf800.checks.find((c) => c.id === 'ordinary-text-pt')?.status).toBe('passed');
    expect(pf1200.checks.find((c) => c.id === 'ordinary-text-pt')?.status).toBe('passed');
    expect(pf1201.checks.find((c) => c.id === 'ordinary-text-pt')?.status).toBe('failed');
    // PLOS Liberation Sans must be 'advisory' (NEVER 'failed') and v0.9 live LZW TIFF delivery is 'passed'
    expect(pf800.checks.find((c) => c.id === 'font-advisory')?.status).toBe('advisory');
    expect(pf800.checks.find((c) => c.id === 'delivery-policy')?.status).toBe('passed');

    // 3d. ASM Initial Review file size: 17 MB fails (<= 15 MB), 14 MB passes; Revision is working-master
    const pfAsm17 = evaluateJournalPreflight({
      scene: scene035,
      profile: getJournalProfile('asm'),
      stageId: 'initial-review',
      activeTipCount: 205,
      sourceTipCount: 205,
      estimatedPdfBytes: 17 * 1024 * 1024,
    });
    expect(pfAsm17.checks.find((c) => c.id === 'max-file-size-mb')?.status).toBe('failed');
    const pfAsm14 = evaluateJournalPreflight({
      scene: scene035,
      profile: getJournalProfile('asm'),
      stageId: 'initial-review',
      activeTipCount: 205,
      sourceTipCount: 205,
      estimatedPdfBytes: 14 * 1024 * 1024,
    });
    expect(pfAsm14.checks.find((c) => c.id === 'max-file-size-mb')?.status).toBe('passed');
    const pfAsmRev = evaluateJournalPreflight({
      scene: scene035,
      profile: getJournalProfile('asm'),
      stageId: 'revision',
      activeTipCount: 205,
      sourceTipCount: 205,
    });
    expect(pfAsmRev.checks.find((c) => c.id === 'delivery-policy')?.status).toBe('working-master');

    // 4. Hidden-Data Export Privacy & Category Colour Stability across Focus Subtree!
    const focalTipNames = Array.from({ length: 37 }, (_, k) => `S${String(81 + k).padStart(3, '0')}`);
    const focalCladeIdx = findNodeByDescendantTipIds(tree, focalTipNames)!;
    expect(focalCladeIdx).toBeGreaterThan(0);
    const focusedSubtree = extractSubtree(tree, focalCladeIdx);
    expect(focusedSubtree.tipCount).toBe(37);

    const focusedScene = buildSceneGraph({
      tree: focusedSubtree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      lockedCategoryColors: lockedColors,
      expandLegendRows: true,
      showLegends: true,
      tracks: [
        { column: 'clade', visible: true, kind: 'categorical' },
        { column: 'state', visible: true, kind: 'categorical' },
        { column: 'division', visible: true, kind: 'categorical' },
      ],
    });

    // Category colour stability: surviving state cell colours match full-source lockedColors identically!
    const trackLayerNodes = focusedScene.layers.find((l) => l.name === 'metadata-tracks')!.nodes;
    for (const n of trackLayerNodes) {
      if (n.kind === 'rect' && n.meta?.role === 'track-cell' && n.meta.column === 'state' && n.meta.value) {
        const expectedHex = lockedColors.state![String(n.meta.value)];
        expect(n.fill).toBe(expectedHex);
      }
    }

    // Export SVG & PDF and prove SENTINEL_EXCLUDED_999 and SENTINEL_CAT_999 appear ZERO times anywhere!
    const focusedSvg = exportSceneToSvg(focusedScene);
    expect(focusedSvg).not.toContain('SENTINEL_EXCLUDED_999');
    expect(focusedSvg).not.toContain('SENTINEL_CAT_999');

    const focusedPdfBytes = await exportSceneToPdf(focusedScene, { title: 'v08_fixC_focused_privacy' });
    const focusedPdfPath = resolve(TMP_OUT_DIR, 'v08_fixC_focused_privacy.pdf');
    writeFileSync(focusedPdfPath, focusedPdfBytes);
    const extractedPdfText = execFileSync('pdftotext', [focusedPdfPath, '-'], { encoding: 'utf-8' });
    expect(extractedPdfText).not.toContain('SENTINEL_EXCLUDED_999');
    expect(extractedPdfText).not.toContain('SENTINEL_CAT_999');
    expect(extractedPdfText).toContain('S081');
    expect(extractedPdfText).toContain('S117');
  });
});

describe('v0.9 Multi-Panel Overview+Inset, Strip LZW TIFF 6.0, Separate-Panel ZIP, CVD Proofing & 12-Journal Boundary Gates', () => {
  const FIX_C_DIR = resolve(REPO_ROOT, 'qa/fixtures/v08_dense_205_stress');

  it('TIFF 6.0 + LZW encoder: bit-exact round-trip across boundary code sizes, 300/600 DPI RGB & Greyscale verified externally by Python Pillow, memory guardrail & AbortSignal cancellation', async () => {
    // 1. LZW compressor/decompressor boundary lengths (early-change transitions at 511, 1023, 2047, 4095)
    const boundaryLengths = [0, 1, 17, 253, 254, 255, 256, 257, 510, 511, 512, 1022, 1023, 1024, 4094, 4095, 4096, 8192];
    for (const len of boundaryLengths) {
      // Structured ramp + repeating runs + pseudo-random mix
      const src = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        src[i] = i % 11 < 5 ? (i * 37) & 0xff : (i >> 2) & 0xff;
      }
      const compressed = compressTiffLzw(src);
      const decompressed = decompressTiffLzw(compressed, len);
      expect(decompressed.byteLength).toBe(len);
      expect(Buffer.from(decompressed).equals(Buffer.from(src))).toBe(true);
    }

    // Horizontal differencing predictor round-trip (RGB 3 spp and Greyscale 1 spp)
    const rgbRow = new Uint8Array([255, 255, 255, 250, 240, 230, 10, 20, 30, 10, 20, 30]);
    const predRgb = applyHorizontalPredictor(rgbRow, 4, 1, 3);
    expect(Array.from(undoHorizontalPredictor(predRgb, 4, 1, 3))).toEqual(Array.from(rgbRow));

    // 2. Render identical SceneGraph at 300 DPI and 600 DPI in RGB and Greyscale
    const tree = parseNewick('(Alpha:0.12,Beta:0.08,(Gamma:0.05,Delta:0.06):0.09);');
    const scene = buildSceneGraph({
      tree,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 85,
      heightMm: 60,
    });

    // Deterministic synthetic strip rasterizer (opaque #FFFFFF background + crisp dark slate border & colored stripe)
    const makeSyntheticStripRasterizer =
      () =>
      (
        _sc: typeof scene,
        stripY: number,
        stripH: number,
        widthPx: number,
        heightPx: number,
        _dpi: number
      ): Uint8ClampedArray => {
        const rgba = new Uint8ClampedArray(widthPx * stripH * 4);
        rgba.fill(255); // opaque #FFFFFF white canvas
        for (let r = 0; r < stripH; r++) {
          const gy = stripY + r;
          const rowOff = r * widthPx * 4;
          for (let x = 0; x < widthPx; x++) {
            const p = rowOff + x * 4;
            // Draw colored interior bands (leaving corners 100% opaque white!)
            if (gy >= 20 && gy < heightPx - 20 && x >= 20 && x < widthPx - 20) {
              if ((gy % 32) < 4 || (x % 48) < 3) {
                rgba[p] = 30;
                rgba[p + 1] = 41;
                rgba[p + 2] = 59;
                rgba[p + 3] = 255;
              } else if (x > widthPx * 0.4 && x < widthPx * 0.6) {
                rgba[p] = 0;
                rgba[p + 1] = 114;
                rgba[p + 2] = 178; // Okabe-Ito blue
                rgba[p + 3] = 255;
              }
            }
          }
        }
        return rgba;
      };

    const res300Rgb = await exportSceneToTiff(scene, makeSyntheticStripRasterizer(), {
      dpi: 300,
      colorMode: 'rgb',
      compression: 'lzw',
      rowsPerStrip: 128,
    });
    const res600Rgb = await exportSceneToTiff(scene, makeSyntheticStripRasterizer(), {
      dpi: 600,
      colorMode: 'rgb',
      compression: 'lzw',
      rowsPerStrip: 128,
    });
    const res300Grey = await exportSceneToTiff(scene, makeSyntheticStripRasterizer(), {
      dpi: 300,
      colorMode: 'greyscale',
      compression: 'lzw',
      rowsPerStrip: 128,
    });

    // Exact physical pixel bounds: 85 × 60 mm at 300 DPI = 1004 × 709 px; at 600 DPI = 2008 × 1417 px
    expect(res300Rgb.widthPx).toBe(Math.round((85 * 300) / 25.4));
    expect(res300Rgb.heightPx).toBe(Math.round((60 * 300) / 25.4));
    expect(res600Rgb.widthPx).toBe(Math.round((85 * 600) / 25.4));
    expect(res600Rgb.heightPx).toBe(Math.round((60 * 600) / 25.4));
    expect(Math.abs(res600Rgb.widthPx - res300Rgb.widthPx * 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(res600Rgb.heightPx - res300Rgb.heightPx * 2)).toBeLessThanOrEqual(1);

    // Strictly ascending Baseline TIFF 6.0 IFD tags & exact metadata
    const hdr300 = parseTiff6Header(res300Rgb.bytes);
    const hdr600 = parseTiff6Header(res600Rgb.bytes);
    const hdrGrey = parseTiff6Header(res300Grey.bytes);
    for (const h of [hdr300, hdr600, hdrGrey]) {
      for (let i = 1; i < h.tagIds.length; i++) {
        expect(h.tagIds[i]!).toBeGreaterThan(h.tagIds[i - 1]!);
      }
      expect(h.compression).toBe(5); // LZW
      expect(h.resolutionUnit).toBe(2); // inches
      expect(h.orientation).toBe(1);
    }
    expect(hdr300.samplesPerPixel).toBe(3);
    expect(hdr300.photometric).toBe(2); // RGB
    expect(hdr300.xResolution).toEqual([300, 1]);
    expect(hdr600.xResolution).toEqual([600, 1]);
    expect(hdrGrey.samplesPerPixel).toBe(1);
    expect(hdrGrey.photometric).toBe(1); // BlackIsZero

    // External independent decoder proof via Python Pillow!
    const tif300Path = resolve(TMP_OUT_DIR, 'v09_unit_300dpi_rgb.tif');
    const tif600Path = resolve(TMP_OUT_DIR, 'v09_unit_600dpi_rgb.tif');
    const tifGreyPath = resolve(TMP_OUT_DIR, 'v09_unit_300dpi_grey.tif');
    writeFileSync(tif300Path, res300Rgb.bytes);
    writeFileSync(tif600Path, res600Rgb.bytes);
    writeFileSync(tifGreyPath, res300Grey.bytes);

    const pyAudit = execFileSync(
      'python3',
      [
        '-c',
        `
import json, sys
from PIL import Image
out = []
for p in sys.argv[1:]:
    with Image.open(p) as im:
        im.load()
        out.append({
            "format": im.format,
            "mode": im.mode,
            "size": list(im.size),
            "compression": im.info.get("compression"),
            "dpi": [round(float(x), 2) for x in im.info.get("dpi", (0, 0))],
            "corner": im.getpixel((0, 0)),
        })
print(json.dumps(out))
`,
        tif300Path,
        tif600Path,
        tifGreyPath,
      ],
      { encoding: 'utf-8' }
    );
    const decoded = JSON.parse(pyAudit) as Array<{
      format: string;
      mode: string;
      size: [number, number];
      compression: string;
      dpi: [number, number];
      corner: number | [number, number, number];
    }>;
    expect(decoded[0]!.format).toBe('TIFF');
    expect(decoded[0]!.mode).toBe('RGB');
    expect(decoded[0]!.compression).toBe('tiff_lzw');
    expect(decoded[0]!.size).toEqual([res300Rgb.widthPx, res300Rgb.heightPx]);
    expect(decoded[0]!.dpi).toEqual([300, 300]);
    expect(decoded[0]!.corner).toEqual([255, 255, 255]);

    expect(decoded[1]!.mode).toBe('RGB');
    expect(decoded[1]!.compression).toBe('tiff_lzw');
    expect(decoded[1]!.size).toEqual([res600Rgb.widthPx, res600Rgb.heightPx]);
    expect(decoded[1]!.dpi).toEqual([600, 600]);

    expect(decoded[2]!.mode).toBe('L');
    expect(decoded[2]!.compression).toBe('tiff_lzw');
    expect(decoded[2]!.dpi).toEqual([300, 300]);
    expect(decoded[2]!.corner).toBe(255);

    // 3. Upfront memory guardrail throws RasterMemoryLimitError without silently lowering DPI
    await expect(
      exportSceneToTiff(scene, makeSyntheticStripRasterizer(), {
        dpi: 600,
        maxRawBytes: 1024 * 1024, // 1 MiB cap triggers cleanly on 2008x1417 (~10.9 MiB)
      })
    ).rejects.toBeInstanceOf(RasterMemoryLimitError);

    // 4. AbortSignal cancellation aborts cleanly mid-strip
    const abortCtrl = new AbortController();
    let stripsSeen = 0;
    await expect(
      exportSceneToTiff(
        scene,
        (sc, sy, sh, w, h, d) => {
          stripsSeen++;
          if (stripsSeen === 2) abortCtrl.abort();
          return makeSyntheticStripRasterizer()(sc, sy, sh, w, h, d);
        },
        { dpi: 300, rowsPerStrip: 64, signal: abortCtrl.signal }
      )
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(stripsSeen).toBe(2);

    // 5. PNG pHYs DPI metadata chunk verified by Python Pillow
    // Minimal 1×1 white PNG bytes -> inject 300 DPI pHYs -> read back with Pillow
    const minPngHex = execFileSync(
      'python3',
      [
        '-c',
        `import io; from PIL import Image; b=io.BytesIO(); Image.new("RGB",(4,4),(255,255,255)).save(b,"PNG"); print(b.getvalue().hex())`,
      ],
      { encoding: 'utf-8' }
    ).trim();
    const pngWithPhys = injectPngPhysChunk(Uint8Array.from(Buffer.from(minPngHex, 'hex')), 300);
    const pngPhysPath = resolve(TMP_OUT_DIR, 'v09_unit_phys_300dpi.png');
    writeFileSync(pngPhysPath, pngWithPhys);
    const readDpi = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          `import json, sys; from PIL import Image; im=Image.open(sys.argv[1]); print(json.dumps([round(x) for x in im.info.get("dpi",(0,0))]))`,
          pngPhysPath,
        ],
        { encoding: 'utf-8' }
      )
    ) as [number, number];
    expect(readDpi).toEqual([300, 300]);
  });

  it('Overview + Inset composition, shared tipId identity, independent scale bars, scattered-selection honesty, Automatic Inset Suggestion & Supplementary Atlas', async () => {
    const tree = parseNewick(readFileSync(resolve(FIX_C_DIR, 'tree.nwk'), 'utf-8'));
    const meta = parseMetadataTable(readFileSync(resolve(FIX_C_DIR, 'metadata.tsv'), 'utf-8'), tree);
    const lockedColors = buildSourceCategoryColorMap(meta.columns, 'nature-editorial', ['clade', 'state']);
    const focalTipNames = Array.from({ length: 37 }, (_, k) => `S${String(81 + k).padStart(3, '0')}`);

    // 1. Automatic Inset Suggestion triggers cleanly on dense 37-tip focal cluster inside a 205-tip fixed page
    const denseSingleScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 183,
      heightMm: 140,
      lockedCategoryColors: lockedColors,
      spotlight: { mode: 'metadata', column: 'clade', values: ['Focal'] },
      tracks: [
        { column: 'clade', visible: true, kind: 'categorical' },
        { column: 'state', visible: true, kind: 'categorical' },
      ],
    });
    expect(denseSingleScene.insetSuggestion?.suggested).toBe(true);
    expect(denseSingleScene.insetSuggestion!.crowdingRatio).toBeGreaterThanOrEqual(2.0);

    // 2. Monophyletic Overview + Inset (Nature 183 × 170 mm, lowercase 8 pt bold upright panel letters a, b)
    const compositeScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 183,
      heightMm: 170,
      lockedCategoryColors: lockedColors,
      tipFontPtOverride: 5.5,
      keyFontPtOverride: 5.5,
      panelFontPtOverride: 8,
      branchStrokePt: 0.45,
      journalPanelLetterStyle: 'lowercase',
      colorBranchesBy: 'clade',
      tipNodeColorBy: 'state',
      tracks: [
        { column: 'clade', visible: true, kind: 'categorical' },
        { column: 'state', visible: true, kind: 'categorical' },
      ],
      multiPanel: {
        mode: 'overview-inset',
        orientation: 'side-by-side',
        splitRatio: 0.38,
        panelLetterStyle: 'auto',
        insetCladeTipIds: focalTipNames,
        overviewHighlightTipIds: focalTipNames,
        focalLabel: 'λ-Focal',
        insetShowTracks: true,
        insetShowMutations: false,
      },
    });

    expect(compositeScene.multiPanel).not.toBeNull();
    expect(compositeScene.multiPanel!.panelA.label).toBe('a');
    expect(compositeScene.multiPanel!.panelB.label).toBe('b');
    expect(compositeScene.multiPanel!.panelA.tipCount).toBe(205);
    expect(compositeScene.multiPanel!.panelB.tipCount).toBe(37);
    expect(compositeScene.multiPanel!.panelB.isMonophyleticClade).toBe(true);
    expect(compositeScene.multiPanel!.panelB.containsInterveningTips).toBe(false);
    expect(compositeScene.multiPanel!.hasIndependentScaleBars).toBe(true);
    expect(compositeScene.allPanelIdMetrics?.map((p) => p.text)).toEqual(['a', 'b']);

    // Verify Panel B nodeIndex offset avoids tipRows collisions & maintains 0-overlap / 0-clipping geometry invariants!
    const panelBRows = compositeScene.tipRows.filter((r) => r.nodeIndex >= PANEL_B_NODE_OFFSET);
    expect(panelBRows).toHaveLength(37);
    const snapComposite = extractDebugSceneSnapshot(compositeScene);
    assertGeometryInvariants(snapComposite, 'v09_overview_inset_nature_183mm');

    // Verify Panel B metadata track colours match locked source colours 1:1 by tipId
    const trackLayer = compositeScene.layers.find((l) => l.name === 'metadata-tracks')!;
    const panelBCells = trackLayer.nodes.filter(
      (n) => n.kind === 'rect' && n.meta?.panelId === 'B' && n.meta?.column === 'state' && n.meta?.value
    );
    expect(panelBCells.length).toBeGreaterThanOrEqual(30);
    for (const cell of panelBCells) {
      if (cell.kind === 'rect') {
        expect(cell.fill).toBe(lockedColors.state![String(cell.meta!.value)]);
      }
    }

    // Export composite Overview+Inset PDF and audit externally via audit_pdf.py (embedded TTF, 0 /Image XObjects)
    const compPdf = await exportSceneToPdf(compositeScene, { title: 'v09_overview_inset_nature' });
    const compPdfPath = resolve(TMP_OUT_DIR, 'v09_overview_inset_nature.pdf');
    writeFileSync(compPdfPath, compPdf);
    const auditOut = execFileSync('python3', [AUDIT_SCRIPT, compPdfPath], { encoding: 'utf-8' });
    const auditJson = JSON.parse(auditOut);
    expect(auditJson.passed).toBe(true);
    expect(auditJson.imageXObjectCount).toBe(0);
    const compText = execFileSync('pdftotext', [compPdfPath, '-'], { encoding: 'utf-8' });
    expect(compText).toContain('S081');
    expect(compText).toContain('S117');

    // 3. Scattered focal selection (e.g., all NSW tips across multiple clades) NEVER drops intervening tips!
    const nswTips: string[] = [];
    for (const idx of tree.tipIndices) {
      const name = tree.names[idx]!;
      if (meta.rowsByTipName[name]?.state === 'NSW') nswTips.push(name);
    }
    const scatteredScene = buildSceneGraph({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 183,
      heightMm: 170,
      lockedCategoryColors: lockedColors,
      tracks: [{ column: 'state', visible: true, kind: 'categorical' }],
      multiPanel: {
        mode: 'overview-inset',
        orientation: 'stacked',
        splitRatio: 0.4,
        panelLetterStyle: 'uppercase',
        insetCladeTipIds: nswTips,
        overviewHighlightTipIds: nswTips,
        focalLabel: 'NSW isolates',
        insetShowTracks: true,
      },
    });
    expect(scatteredScene.multiPanel!.isScatteredFocal).toBe(true);
    expect(scatteredScene.multiPanel!.overviewHighlightRegionCount).toBeGreaterThanOrEqual(2);
    // Panel B either zooms a pure subclade OR MRCA with intervening tips intact (never fabricated!)
    expect(
      scatteredScene.multiPanel!.panelB.isMonophyleticClade ||
        scatteredScene.multiPanel!.panelB.containsInterveningTips
    ).toBe(true);

    // 4. One-Click Supplementary Atlas renders 100% of 205 tip labels at readable 5.5-6 pt cleanly!
    const atlasScene = buildSupplementaryAtlas({
      tree,
      metadata: meta,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 183,
      heightMm: 140,
      lockedCategoryColors: lockedColors,
      tracks: [{ column: 'state', visible: true, kind: 'categorical' }],
    });
    expect(atlasScene.stats.visibleTipLabels).toBe(205);
    expect(atlasScene.heightMm).toBeGreaterThan(350);
    const atlasPdf = await exportSceneToPdf(atlasScene, { title: 'v09_supplementary_atlas' });
    const atlasPdfPath = resolve(TMP_OUT_DIR, 'v09_supplementary_atlas.pdf');
    writeFileSync(atlasPdfPath, atlasPdf);
    const atlasAudit = JSON.parse(execFileSync('python3', [AUDIT_SCRIPT, atlasPdfPath], { encoding: 'utf-8' }));
    expect(atlasAudit.passed).toBe(true);
    expect(atlasAudit.imageXObjectCount).toBe(0);
  });

  it('J10: Separate panels (.zip) for EID vs Composite PDF for PNAS + clean alphanumeric filenames', async () => {
    const tree = parseNewick(readFileSync(resolve(FIX_C_DIR, 'tree.nwk'), 'utf-8'));
    const meta = parseMetadataTable(readFileSync(resolve(FIX_C_DIR, 'metadata.tsv'), 'utf-8'), tree);
    const focalTipNames = Array.from({ length: 37 }, (_, k) => `S${String(81 + k).padStart(3, '0')}`);

    const baseInput = {
      tree,
      metadata: meta,
      layoutMode: 'rectangular' as const,
      journalPreset: 'custom' as const,
      widthMm: 170,
      heightMm: 150,
      tracks: [{ column: 'state', visible: true, kind: 'categorical' as const }],
      multiPanel: {
        mode: 'overview-inset' as const,
        orientation: 'side-by-side' as const,
        splitRatio: 0.4,
        panelLetterStyle: 'auto' as const,
        insetCladeTipIds: focalTipNames,
        overviewHighlightTipIds: focalTipNames,
        focalLabel: 'λ-Focal',
        insetShowTracks: true,
      },
    };

    // EID separate panels (.zip) with manuscript number & revision suffix
    const eidNames = buildPublicationFilenames({
      formatExt: 'pdf',
      journalProfileId: 'eid',
      packaging: { mode: 'separate-zip', figureNumber: 1, manuscriptId: '26-0123', revisionSuffix: 'R1' },
    });
    expect(eidNames.panelAFilename).toBe('26-0123-Fig1a-R1.pdf');
    expect(eidNames.panelBFilename).toBe('26-0123-Fig1b-R1.pdf');

    // PLOS / JEM strict alphanumeric filenames with zero spaces
    const plosNames = buildPublicationFilenames({
      formatExt: 'tif',
      journalProfileId: 'plos-pathogens',
      packaging: { mode: 'composite', figureNumber: 1, customBasename: 'My Outbreak Fig 1!' },
    });
    expect(plosNames.compositeFilename).toBe('MyOutbreakFig1.tif');
    expect(plosNames.compositeFilename).not.toContain(' ');

    const { panelA, panelB } = buildSeparatePanels(baseInput);
    expect(panelA.stats.renderedTips).toBe(205);
    expect(panelB.stats.renderedTips).toBe(37);
    // Each separate panel carries its own legend/key cleanly
    expect(panelA.regions.legend).not.toBeNull();
    expect(panelB.regions.legend).not.toBeNull();

    const [pdfA, pdfB] = await Promise.all([
      exportSceneToPdf(panelA, { title: 'Panel A' }),
      exportSceneToPdf(panelB, { title: 'Panel B' }),
    ]);
    const zipBytes = createZipArchive([
      { name: 'Fig1a.pdf', data: pdfA },
      { name: 'Fig1b.pdf', data: pdfB },
      { name: 'caption.txt', data: 'Panel A overview (205 tips); Panel B magnified inset (37 tips).' },
      { name: 'manifest.json', data: JSON.stringify({ panels: ['Fig1a.pdf', 'Fig1b.pdf'] }) },
    ]);

    // Verify via internal parser AND external Python zipfile + audit_pdf.py!
    const parsedEntries = parseZipArchive(zipBytes);
    expect(parsedEntries.map((e) => e.name)).toEqual(['Fig1a.pdf', 'Fig1b.pdf', 'caption.txt', 'manifest.json']);
    expect(parsedEntries.every((e) => e.crcValid)).toBe(true);

    const zipPath = resolve(TMP_OUT_DIR, 'v09_j10_eid_separate_panels.zip');
    writeFileSync(zipPath, zipBytes);
    const pyZipVerify = execFileSync(
      'python3',
      [
        '-c',
        `
import json, sys, zipfile, tempfile, subprocess
with zipfile.ZipFile(sys.argv[1], 'r') as zf:
    assert zf.testzip() is None
    names = zf.namelist()
    audits = {}
    with tempfile.TemporaryDirectory() as td:
        for fn in ['Fig1a.pdf', 'Fig1b.pdf']:
            p = f"{td}/{fn}"
            with open(p, 'wb') as out:
                out.write(zf.read(fn))
            r = subprocess.check_output(['python3', sys.argv[2], p], text=True)
            audits[fn] = json.loads(r)["passed"]
    print(json.dumps({"names": names, "audits": audits}))
`,
        zipPath,
        AUDIT_SCRIPT,
      ],
      { encoding: 'utf-8' }
    );
    const pyZipRes = JSON.parse(pyZipVerify);
    expect(pyZipRes.names).toEqual(['Fig1a.pdf', 'Fig1b.pdf', 'caption.txt', 'manifest.json']);
    expect(pyZipRes.audits['Fig1a.pdf']).toBe(true);
    expect(pyZipRes.audits['Fig1b.pdf']).toBe(true);

    // PNAS Composite PDF: single unified file containing both panels
    const pnasComposite = buildSceneGraph({ ...baseInput, widthMm: 178 });
    expect(pnasComposite.multiPanel).not.toBeNull();
    const pnasPdf = await exportSceneToPdf(pnasComposite, { title: 'PNAS Composite' });
    expect(pnasPdf.byteLength).toBeGreaterThan(2000);
  });

  it('Journal Profile boundary gates J03, J04 (Science SC1/SC2), J05 (EMBO caption budget), J06/J18 (PLOS pixel & 10 MB), J08 (Effective PPI) & CVD proofing matrices', () => {
    const tinyTree = parseNewick('(A:0.1,B:0.1,(C:0.1,D:0.1):0.1);');

    // J03: 0.25 pt stroke passes Nature (>= 0.25), fails BMC (> 0.25), and fails/warns JEM (>= 0.5); 0.3 pt leader warns JEM
    const s025 = buildSceneGraph({
      tree: tinyTree,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 170,
      heightMm: 120,
      branchStrokePt: 0.25,
      tipFontPtOverride: 8,
      keyFontPtOverride: 8,
      showTipLeaderLines: false,
    });
    expect(
      evaluateJournalPreflight({ scene: s025, profile: getJournalProfile('nature-main'), activeTipCount: 4, sourceTipCount: 4 })
        .checks.find((c) => c.id === 'stroke-pt')?.status
    ).toBe('passed');
    expect(
      evaluateJournalPreflight({ scene: s025, profile: getJournalProfile('bmc'), activeTipCount: 4, sourceTipCount: 4 })
        .checks.find((c) => c.id === 'stroke-pt')?.status
    ).toBe('failed');
    expect(
      evaluateJournalPreflight({ scene: s025, profile: getJournalProfile('jem'), activeTipCount: 4, sourceTipCount: 4 })
        .checks.find((c) => c.id === 'stroke-pt')?.status
    ).toBe('advisory');

    // JEM 0.3 pt leader triggers stroke warning; 5 pt sample ID fails ordinary text (>= 8 pt); 176 mm sits in metric-imperial gap
    const sJem = buildSceneGraph({
      tree: tinyTree,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 176,
      heightMm: 150,
      branchStrokePt: 0.6,
      tipFontPtOverride: 8,
      keyFontPtOverride: 8,
    });
    const pfJemLeader = evaluateJournalPreflight({
      scene: sJem,
      profile: getJournalProfile('jem'),
      activeTipCount: 4,
      sourceTipCount: 4,
      exportBasename: 'Fig 1 bad',
      measuredOverrides: { leaderStrokeMinPt: 0.3, leaderStrokeMaxPt: 0.3, ordinaryTextMinPt: 5, ordinaryTextMaxPt: 8 },
    });
    expect(pfJemLeader.checks.find((c) => c.id === 'width-range')?.status).toBe('needs-review');
    expect(pfJemLeader.checks.find((c) => c.id === 'stroke-pt')?.status).toBe('advisory');
    expect(pfJemLeader.checks.find((c) => c.id === 'ordinary-text-pt')?.status).toBe('failed');
    expect(pfJemLeader.checks.find((c) => c.id === 'export-basename')?.status).toBe('failed');

    // J04: Science distinguishes SC1 (57/121/184 mm) vs SC2 (90/183 mm), stays needs-review until chosen, warns at 5.5 pt, fails < 5 pt, 10 pt uppercase panel ID passes
    const sSci183 = buildSceneGraph({
      tree: tinyTree,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 183,
      heightMm: 130,
      branchStrokePt: 0.4,
      tipFontPtOverride: 7,
      keyFontPtOverride: 7,
      panelLabel: 'A',
      panelFontPtOverride: 10,
    });
    const pfSciUnselected = evaluateJournalPreflight({
      scene: sSci183,
      profile: getJournalProfile('science'),
      layoutSourceId: null,
      activeTipCount: 4,
      sourceTipCount: 4,
    });
    expect(pfSciUnselected.checks.find((c) => c.id === 'width-preset')?.status).toBe('needs-review');
    expect(pfSciUnselected.checks.find((c) => c.id === 'panel-id-rule')?.status).toBe('passed');

    const pfSciSc2 = evaluateJournalPreflight({
      scene: sSci183,
      profile: getJournalProfile('science'),
      layoutSourceId: 'sc2',
      activeTipCount: 4,
      sourceTipCount: 4,
      measuredOverrides: { ordinaryTextMinPt: 5.5, ordinaryTextMaxPt: 7, hasRedGreenOnly: true },
    });
    expect(pfSciSc2.checks.find((c) => c.id === 'width-preset')?.status).toBe('passed');
    expect(pfSciSc2.checks.find((c) => c.id === 'ordinary-text-pt')?.status).toBe('advisory'); // 5.5 pt warns vs 6-9 pt SC2 target
    expect(pfSciSc2.checks.find((c) => c.id === 'colorblind-red-green')?.status).toBe('advisory');

    const pfSciSc1 = evaluateJournalPreflight({
      scene: sSci183,
      profile: getJournalProfile('science'),
      layoutSourceId: 'sc1',
      activeTipCount: 4,
      sourceTipCount: 4,
      measuredOverrides: { ordinaryTextMinPt: 4.9, ordinaryTextMaxPt: 7, branchStrokeMinPt: 0.25, branchStrokeMaxPt: 0.25 },
    });
    expect(pfSciSc1.checks.find((c) => c.id === 'width-preset')?.status).toBe('advisory'); // 183 mm != 184 mm SC1
    expect(pfSciSc1.checks.find((c) => c.id === 'ordinary-text-pt')?.status).toBe('failed'); // < 5 pt SC1
    expect(pfSciSc1.checks.find((c) => c.id === 'stroke-pt')?.status).toBe('failed'); // < 0.28 pt SC2

    // J05: EMBO caption height estimator — unknown ("Combined height unchecked"), 1 line (7 mm), 5 lines (19 mm) without double-deducting
    expect(estimateEmboCaptionHeightMm({ widthMm: 180 }).known).toBe(false);
    expect(estimateEmboCaptionHeightMm({ widthMm: 180, captionLinesOverride: 1 }).heightMm).toBe(7);
    expect(estimateEmboCaptionHeightMm({ widthMm: 180, captionLinesOverride: 5 }).heightMm).toBe(19);

    const sEmbo220 = buildSceneGraph({
      tree: tinyTree,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 180,
      heightMm: 220,
      branchStrokePt: 0.5,
      tipFontPtOverride: 7.5,
      keyFontPtOverride: 7.5,
    });
    const pfEmboUnknown = evaluateJournalPreflight({
      scene: sEmbo220,
      profile: getJournalProfile('embo'),
      activeTipCount: 4,
      sourceTipCount: 4,
      captionText: null,
    });
    expect(pfEmboUnknown.checks.find((c) => c.id === 'max-height')?.status).toBe('needs-review');
    expect(pfEmboUnknown.checks.find((c) => c.id === 'max-height')?.observed).toContain('Combined height unchecked');

    // 220 mm artwork + 5 lines (19 mm) = 239 mm > 230 mm -> failed!
    const pfEmbo5Lines = evaluateJournalPreflight({
      scene: sEmbo220,
      profile: getJournalProfile('embo'),
      activeTipCount: 4,
      sourceTipCount: 4,
      emboCaptionLinesOverride: 5,
    });
    expect(pfEmbo5Lines.checks.find((c) => c.id === 'max-height')?.status).toBe('failed');

    // 210 mm artwork + 5 lines (19 mm) = 229 mm <= 230 mm -> passed (zero double-deduction!)
    const sEmbo210 = buildSceneGraph({
      tree: tinyTree,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 180,
      heightMm: 210,
      branchStrokePt: 0.5,
      tipFontPtOverride: 7.5,
      keyFontPtOverride: 7.5,
    });
    const pfEmboPass = evaluateJournalPreflight({
      scene: sEmbo210,
      profile: getJournalProfile('embo'),
      activeTipCount: 4,
      sourceTipCount: 4,
      emboCaptionLinesOverride: 5,
    });
    expect(pfEmboPass.checks.find((c) => c.id === 'max-height')?.status).toBe('passed');

    // J06 / J18: PLOS Pathogens 300 & 600 DPI pixel bounds + < 10 MB pass / exact 10 MB review / > 10 MB fail
    const sPlos = buildSceneGraph({
      tree: tinyTree,
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      widthMm: 132,
      heightMm: 145,
      tipFontPtOverride: 8,
      keyFontPtOverride: 8,
    });
    const px300 = computePhysicalPixelDimensions(132, 145, 300);
    const px600 = computePhysicalPixelDimensions(132, 145, 600);
    const pfPlos300Pass = evaluateJournalPreflight({
      scene: sPlos,
      profile: getJournalProfile('plos-pathogens'),
      activeTipCount: 4,
      sourceTipCount: 4,
      exportBasename: 'Fig1.tif',
      rasterExportMetrics: { format: 'tiff', dpi: 300, pixelWidth: px300.widthPx, pixelHeight: px300.heightPx, bytes: 9.2 * 1024 * 1024 },
    });
    expect(pfPlos300Pass.checks.find((c) => c.id === 'raster-pixel-bounds')?.status).toBe('passed');
    expect(pfPlos300Pass.checks.find((c) => c.id === 'max-file-size-mb')?.status).toBe('passed');
    expect(pfPlos300Pass.checks.find((c) => c.id === 'delivery-policy')?.status).toBe('passed');

    const pfPlosExact10 = evaluateJournalPreflight({
      scene: sPlos,
      profile: getJournalProfile('plos-pathogens'),
      activeTipCount: 4,
      sourceTipCount: 4,
      rasterExportMetrics: { format: 'tiff', dpi: 600, pixelWidth: px600.widthPx, pixelHeight: px600.heightPx, bytes: 10 * 1024 * 1024 },
    });
    expect(pfPlosExact10.checks.find((c) => c.id === 'raster-pixel-bounds')?.status).toBe('passed');
    expect(pfPlosExact10.checks.find((c) => c.id === 'max-file-size-mb')?.status).toBe('needs-review');

    const pfPlosOver10 = evaluateJournalPreflight({
      scene: sPlos,
      profile: getJournalProfile('plos-pathogens'),
      activeTipCount: 4,
      sourceTipCount: 4,
      rasterExportMetrics: { format: 'tiff', dpi: 300, pixelWidth: px300.widthPx, pixelHeight: px300.heightPx, bytes: 10.5 * 1024 * 1024 },
    });
    expect(pfPlosOver10.checks.find((c) => c.id === 'max-file-size-mb')?.status).toBe('failed');

    // J08: Effective Placed-Bitmap PPI (900 px at 3 in = 300 ppi; 900 px at 6 in = 150 ppi) & pure vector emits ZERO bitmap warnings
    expect(Math.round(computeEffectiveBitmapPpi(900, 900, 76.2, 76.2).minEffectivePpi)).toBe(300);
    expect(Math.round(computeEffectiveBitmapPpi(900, 900, 152.4, 152.4).minEffectivePpi)).toBe(150);

    const pfPureVector = evaluateJournalPreflight({
      scene: sEmbo210,
      profile: getJournalProfile('embo'),
      activeTipCount: 4,
      sourceTipCount: 4,
      emboCaptionLinesOverride: 2,
    });
    expect(pfPureVector.checks.some((c) => c.id === 'placed-bitmap-ppi' || c.id === 'raster-effective-ppi')).toBe(false);

    const pfLowBitmap = evaluateJournalPreflight({
      scene: sEmbo210,
      profile: getJournalProfile('embo'),
      activeTipCount: 4,
      sourceTipCount: 4,
      placedBitmaps: [{ pixelWidth: 900, pixelHeight: 900, placedWidthMm: 152.4, placedHeightMm: 152.4 }],
    });
    expect(pfLowBitmap.checks.find((c) => c.id === 'placed-bitmap-ppi')?.status).toBe('advisory');

    // CVD & Greyscale Proofing matrix verification
    for (const mode of ['greyscale', 'deuteranopia', 'protanopia', 'tritanopia'] as const) {
      expect(CVD_SVG_FE_MATRICES[mode].split(' ')).toHaveLength(20);
      expect(simulateColorVisionRgb(255, 255, 255, mode)).toEqual([255, 255, 255]);
      expect(simulateColorVisionRgb(0, 0, 0, mode)).toEqual([0, 0, 0]);
    }
    expect(simulateHexColor('#FF0000', 'greyscale')).toMatch(/^#([0-9A-F]{2})\1\1$/);
    // Pure red + pure green collide under Deuteranopia, whereas Okabe-Ito Blue + Orange stay clearly separable
    const redGreenCollisions = detectProofingColorCollisions(
      [
        { label: 'Red', color: '#D03030' },
        { label: 'Green', color: '#309A30' },
      ],
      'deuteranopia',
      45
    );
    expect(redGreenCollisions.length).toBeGreaterThan(0);
    const okabeCollisions = detectProofingColorCollisions(
      [
        { label: 'Blue', color: '#0072B2' },
        { label: 'Orange', color: '#E69F00' },
      ],
      'deuteranopia',
      45
    );
    expect(okabeCollisions).toHaveLength(0);
  });

  it('Dense recombination display modes: Breakpoint Dots & Gaussian Density + Rug in lollipop-strip and snp-matrix pass vector audits', async () => {
    const tree = parseNewick(readFixture('recomb_viral_30kb/tree.nwk'));
    const meta = parseMetadataTable(readFixture('recomb_viral_30kb/metadata.tsv'), tree);
    const aln = parseFasta(readFixture('recomb_viral_30kb/alignment.fasta'));
    const features = parseGff3(readFixture('recomb_viral_30kb/genome.gff3'));
    const parsimony = reconstructParsimonyMutations(tree, aln, features);

    // 16 heavily overlapping synthetic events clustered around 14–15 kb, 21–21.6 kb (Spike 5'), 25.2–25.6 kb (Spike 3'), and 29 kb
    const denseRecomb: RecombinationInterval[] = [
      { id: 'R01', start: 14100, end: 21400, recombinant: 'Syn01' },
      { id: 'R02', start: 14350, end: 25300, recombinant: 'Syn02' },
      { id: 'R03', start: 14600, end: 29200, recombinant: 'Syn03' },
      { id: 'R04', start: 15200, end: 21520, recombinant: 'Syn04' },
      { id: 'R05', start: 17800, end: 25450, recombinant: 'Syn05' },
      { id: 'R06', start: 20600, end: 25200, recombinant: 'Syn06' },
      { id: 'R07', start: 20850, end: 25550, recombinant: 'Syn07' },
      { id: 'R08', start: 21100, end: 28900, recombinant: 'Syn08' },
      { id: 'R09', start: 21250, end: 25380, recombinant: 'Syn09' },
      { id: 'R10', start: 21480, end: 26100, recombinant: 'Syn10' },
      { id: 'R11', start: 21560, end: 25420, recombinant: 'Syn11' },
      { id: 'R12', start: 22900, end: 27900, recombinant: 'Syn12' },
      { id: 'R13', start: 23100, end: 29400, recombinant: 'Syn13' },
      { id: 'R14', start: 24900, end: 28850, recombinant: 'Syn14' },
      { id: 'R15', start: 25310, end: 29150, recombinant: 'Syn15' },
      { id: 'R16', start: 25460, end: 29500, recombinant: 'Syn16' },
    ];

    expect(computeMaxRecombinationOverlap(denseRecomb)).toBeGreaterThanOrEqual(8);
    const bps = extractRecombinationBreakpoints(denseRecomb, 1, aln.length);
    expect(bps).toHaveLength(32);
    // Point-only event (start === end) emits strictly 1 breakpoint (no duplicate)
    expect(extractRecombinationBreakpoints([{ id: 'P1', start: 10000, end: 10000 }], 1, 30000)).toHaveLength(1);

    const tracks: VphyTrackConfig[] = [
      { column: 'clade', visible: true, kind: 'categorical' },
      { column: 'recombinant', visible: true, kind: 'categorical' },
    ];

    // 1. Lollipop Strip + Breakpoint Dots ('breakpoints')
    const dotsScene = buildSceneGraph({
      tree,
      metadata: meta,
      alignment: aln,
      features,
      recombination: denseRecomb,
      parsimony,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 130,
      genomeTrackMode: 'lollipop-strip',
      lollipopPosition: 'top',
      showRecombination: true,
      recombinationStyle: 'breakpoints',
      tracks,
      showLegends: true,
    });
    const dotsGenomeLayer = dotsScene.layers.find((l) => l.name === 'genome-map')!;
    const dotCircles = dotsGenomeLayer.nodes.filter(
      (n) => n.kind === 'circle' && n.id.startsWith('lollipop-recomb-bp-dot-')
    );
    expect(dotCircles).toHaveLength(32);
    assertGeometryInvariants(extractDebugSceneSnapshot(dotsScene), 'dense_recomb_dots', ['clade', 'recombinant']);
    const dotsPdf = await exportSceneToPdf(dotsScene, { title: 'Dense Recomb Breakpoint Dots' });
    const dotsPdfPath = resolve(TMP_OUT_DIR, 'v09_dense_recomb_dots.pdf');
    writeFileSync(dotsPdfPath, dotsPdf);
    const dotsAudit = JSON.parse(execFileSync('python3', [AUDIT_SCRIPT, dotsPdfPath], { encoding: 'utf-8' }));
    expect(dotsAudit.passed).toBe(true);
    expect(dotsAudit.imageXObjectCount).toBe(0);

    // 2. Lollipop Strip + Breakpoint Density Curve + Rug ('density')
    const densScene = buildSceneGraph({
      tree,
      metadata: meta,
      alignment: aln,
      features,
      recombination: denseRecomb,
      parsimony,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 130,
      genomeTrackMode: 'lollipop-strip',
      lollipopPosition: 'top',
      showRecombination: true,
      recombinationStyle: 'density',
      tracks,
      showLegends: true,
    });
    const densGenomeLayer = densScene.layers.find((l) => l.name === 'genome-map')!;
    expect(densGenomeLayer.nodes.some((n) => n.kind === 'path' && n.id === 'lollipop-recomb-dens-area')).toBe(true);
    expect(densGenomeLayer.nodes.some((n) => n.kind === 'path' && n.id === 'lollipop-recomb-dens-curve')).toBe(true);
    expect(
      densGenomeLayer.nodes.filter((n) => n.kind === 'line' && n.id.startsWith('lollipop-recomb-dens-rug-'))
    ).toHaveLength(32);
    // Legend includes mini density curve icon + 'Breakpoint density'
    const legendLayer = densScene.layers.find((l) => l.name === 'legends')!;
    expect(legendLayer.nodes.some((n) => n.id.startsWith('legend-density-fill-'))).toBe(true);
    assertGeometryInvariants(extractDebugSceneSnapshot(densScene), 'dense_recomb_density', ['clade', 'recombinant']);
    const densPdf = await exportSceneToPdf(densScene, { title: 'Dense Recomb Density' });
    const densPdfPath = resolve(TMP_OUT_DIR, 'v09_dense_recomb_density.pdf');
    writeFileSync(densPdfPath, densPdf);
    const densAudit = JSON.parse(execFileSync('python3', [AUDIT_SCRIPT, densPdfPath], { encoding: 'utf-8' }));
    expect(densAudit.passed).toBe(true);
    expect(densAudit.imageXObjectCount).toBe(0);

    // 3. SNP-Matrix mode + Density (vertical dashed breakpoint lines over SNP matrix, zero opaque slab rects)
    const snpDensScene = buildSceneGraph({
      tree,
      metadata: meta,
      alignment: aln,
      features,
      recombination: denseRecomb,
      parsimony,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 130,
      genomeTrackMode: 'snp-matrix',
      showSnpTrack: true,
      showGenomeMap: true,
      showRecombination: true,
      recombinationStyle: 'density',
      tracks,
      showLegends: true,
    });
    const snpLayer = snpDensScene.layers.find((l) => l.name === 'snp-highlighter')!;
    expect(snpLayer.nodes.some((n) => n.id.startsWith('snp-recomb-band-'))).toBe(false);
    expect(snpLayer.nodes.some((n) => n.id.startsWith('snp-recomb-bp-'))).toBe(true);
    assertGeometryInvariants(extractDebugSceneSnapshot(snpDensScene), 'dense_recomb_snp_density', [
      'clade',
      'recombinant',
    ]);

    // 4. Structured captions reflect the chosen recombination encoding cleanly
    const capDots = generateStructuredCaption({
      tipCount: tree.tipCount,
      collapsedCladeCount: 0,
      layoutMode: 'rectangular',
      branchGeometry: 'orthogonal',
      widthMm: 174,
      heightMm: 130,
      branchUnit: 'substitutions',
      supportDisplayMode: 'node-dots',
      supportType: 'bootstrap',
      supportScale: '0-1',
      supportThreshold: 0.7,
      hasHpdBars: false,
      palette: 'nature-editorial',
      visibleTrackColumns: ['clade'],
      branchMutationMode: 'off',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      branchMutationMaxPerBranch: 3,
      genomeTrackMode: 'lollipop-strip',
      hasGff3Features: true,
      recombinationCount: denseRecomb.length,
      recombinationStyle: 'breakpoints',
    });
    expect(capDots.text).toContain('16 events');
    expect(capDots.text).toContain('stacked markers');

    const capDens = generateStructuredCaption({
      tipCount: tree.tipCount,
      collapsedCladeCount: 0,
      layoutMode: 'rectangular',
      branchGeometry: 'orthogonal',
      widthMm: 174,
      heightMm: 130,
      branchUnit: 'substitutions',
      supportDisplayMode: 'node-dots',
      supportType: 'bootstrap',
      supportScale: '0-1',
      supportThreshold: 0.7,
      hasHpdBars: false,
      palette: 'nature-editorial',
      visibleTrackColumns: ['clade'],
      branchMutationMode: 'off',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      branchMutationMaxPerBranch: 3,
      genomeTrackMode: 'lollipop-strip',
      hasGff3Features: true,
      recombinationCount: denseRecomb.length,
      recombinationStyle: 'density',
    });
    expect(capDens.text).toContain('Gaussian kernel profile');
    expect(capDens.text).toContain('rug ticks');
  });

  it('Decoupled Genome Strip (ORFs/Mutations/Recomb), dense SNP stratification/Density/Dots, gene filter, priority-gene pills, short-ORF callouts & recombination swimlanes pass vector audits', async () => {
    const dir = resolve(REPO_ROOT, 'qa/fixtures/generated/recomb_viral_30kb');
    const tree = parseNewick(readFileSync(resolve(dir, 'tree.nwk'), 'utf-8'));
    const meta = parseMetadataTable(readFileSync(resolve(dir, 'metadata.tsv'), 'utf-8'), tree);

    // Build a synthetic 29.9 kb 11-ORF coronavirus GFF3 with narrow accessory ORFs (NS3, E, NS6, NS7a, ORFx, NS7b)
    const gffText = [
      '##gff-version 3',
      'SYN_COV\tsyn\tCDS\t266\t13468\t.\t+\t0\tID=ORF1a;Name=ORF1a',
      'SYN_COV\tsyn\tCDS\t13468\t21555\t.\t+\t0\tID=ORF1b;Name=ORF1b',
      'SYN_COV\tsyn\tCDS\t21563\t25384\t.\t+\t0\tID=S;Name=S',
      'SYN_COV\tsyn\tCDS\t25393\t26220\t.\t+\t0\tID=NS3;Name=NS3',
      'SYN_COV\tsyn\tCDS\t26245\t26472\t.\t+\t0\tID=E;Name=E',
      'SYN_COV\tsyn\tCDS\t26523\t27191\t.\t+\t0\tID=M;Name=M',
      'SYN_COV\tsyn\tCDS\t27202\t27387\t.\t+\t0\tID=NS6;Name=NS6',
      'SYN_COV\tsyn\tCDS\t27394\t27759\t.\t+\t0\tID=NS7a;Name=NS7a',
      'SYN_COV\tsyn\tCDS\t27756\t27887\t.\t+\t0\tID=NS7b;Name=NS7b',
      'SYN_COV\tsyn\tCDS\t27894\t28259\t.\t+\t0\tID=ORFx;Name=ORFx',
      'SYN_COV\tsyn\tCDS\t28274\t29533\t.\t+\t0\tID=N;Name=N',
    ].join('\n');
    const features = parseGff3(gffText);

    // Build a synthetic dense 30 kb FASTA alignment with ~200 clade-defining synapomorphy non-synonymous
    // mutations distributed across ORF1a (80), ORF1b (35), S (45), NS3 (15), M (10), N (15)
    const genomeLen = 29900;
    const baseChars = new Array<string>(genomeLen).fill('A');
    for (let i = 0; i < genomeLen; i++) {
      // Repeating GCA (Ala) codon frame so mutating pos0 G->T changes Ala->Ser (non-synonymous!)
      const mod = i % 3;
      baseChars[i] = mod === 0 ? 'G' : mod === 1 ? 'C' : 'A';
    }
    const tipNames = Array.from(tree.tipIndices, (id) => tree.names[id]!);
    const tipSeqs = new Map<string, string[]>();
    for (const nm of tipNames) tipSeqs.set(nm, [...baseChars]);

    // Pick 3 distinct large internal clades on the tree and inject clade-defining non-synonymous mutations
    const internalClades: number[] = [];
    for (let u = 0; u < tree.nodeCount; u++) {
      if (!tree.isTip[u] && u !== tree.rootIndex) {
        const sub = extractSubtree(tree, u);
        if (sub.tipCount >= 6 && sub.tipCount <= 22) internalClades.push(u);
      }
    }
    expect(internalClades.length).toBeGreaterThanOrEqual(2);
    const targetCladeA = internalClades[0]!;
    const targetCladeB = internalClades[internalClades.length - 1]!;
    const subA = extractSubtree(tree, targetCladeA);
    const subB = extractSubtree(tree, targetCladeB);
    const cladeATips = new Set(Array.from(subA.tipIndices, (i) => subA.names[i]!));
    const cladeBTips = new Set(Array.from(subB.tipIndices, (i) => subB.names[i]!));

    const injectMutSites = (start1: number, end1: number, count: number, tips: Set<string>, altBase: string) => {
      // Align 1-based site to CDS codon position 1 (phase 0: (site - start1) % 3 === 0)
      const totalCodons = Math.floor((end1 - start1) / 3);
      const stepCodons = Math.max(1, Math.floor(totalCodons / (count + 1)));
      for (let k = 1; k <= count; k++) {
        const site1 = start1 + k * stepCodons * 3;
        if (site1 + 2 > end1) break;
        const idx0 = site1 - 1;
        for (const nm of tips) {
          const arr = tipSeqs.get(nm);
          if (arr) arr[idx0] = altBase;
        }
      }
    };

    // Spread 190+ non-synonymous mutations across the entire 30 kb genome (NOT just 5' end!)
    injectMutSites(266, 13468, 75, cladeATips, 'T');   // ORF1a
    injectMutSites(13468, 21555, 35, cladeATips, 'T'); // ORF1b
    injectMutSites(21563, 25384, 42, cladeATips, 'T'); // S (Spike)
    injectMutSites(25393, 26220, 14, cladeBTips, 'C'); // NS3
    injectMutSites(26523, 27191, 10, cladeBTips, 'C'); // M
    injectMutSites(28274, 29533, 18, cladeATips, 'T'); // N

    const fastaText = tipNames.map((nm) => `>${nm}\n${tipSeqs.get(nm)!.join('')}`).join('\n');
    const aln = parseFasta(fastaText);
    const parsimony = reconstructParsimonyMutations(tree, aln, features);

    const overlappingRecomb: RecombinationInterval[] = [
      { id: 'R1', start: 2100, end: 11200, recombinant: 'RecA' },
      { id: 'R2', start: 5400, end: 14800, recombinant: 'RecB' },
      { id: 'R3', start: 9600, end: 18500, recombinant: 'RecC' },
      { id: 'R4', start: 19200, end: 25200, recombinant: 'RecD' },
      { id: 'R5', start: 21400, end: 26800, recombinant: 'RecE' },
      { id: 'R6', start: 22100, end: 28900, recombinant: 'RecF' },
      { id: 'R7', start: 24900, end: 29400, recombinant: 'RecG' },
    ];
    expect(computeRecombinationSwimlaneCount(overlappingRecomb, 1, genomeLen, 450)).toBeGreaterThanOrEqual(3);

    const tracks: VphyTrackConfig[] = meta.columns
      .filter((c) => c.name === 'clade' || c.name === 'recombinant')
      .map((c) => ({ column: c.name, visible: true, kind: 'categorical' as const }));

    // 1. Decoupled strip: ORFs + Recombination (Swimlanes) with Mutations OFF!
    const decoupledScene = buildSceneGraph({
      tree,
      metadata: meta,
      alignment: aln,
      features,
      recombination: overlappingRecomb,
      parsimony,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 135,
      genomeTrackMode: 'off',
      showGenomeMap: true,
      showGenomeMutations: false,
      showRecombination: true,
      recombinationStyle: 'swimlanes',
      lollipopPosition: 'top',
      tracks,
      showLegends: true,
    });
    const decGenome = decoupledScene.layers.find((l) => l.name === 'genome-map')!;
    expect(decoupledScene.stats.lollipopMutationCount).toBe(0);
    expect(decGenome.nodes.some((n) => n.id.startsWith('lollipop-dot-'))).toBe(false);
    expect(decGenome.nodes.some((n) => n.id.startsWith('lollipop-stem-'))).toBe(false);
    expect(decGenome.nodes.some((n) => n.id.startsWith('lollipop-orf-box-'))).toBe(true);
    // Short accessory ORFs get non-overlapping staggered callout labels!
    const calloutLbls = decGenome.nodes.filter((n) => n.kind === 'text' && n.id.startsWith('lollipop-orf-callout-lbl-'));
    expect(calloutLbls.length).toBeGreaterThanOrEqual(3);
    for (let a = 0; a < calloutLbls.length; a++) {
      for (let b = a + 1; b < calloutLbls.length; b++) {
        const ba = calloutLbls[a]!.bbox;
        const bb = calloutLbls[b]!.bbox;
        const overlaps = ba.minX < bb.maxX && ba.maxX > bb.minX && ba.minY < bb.maxY && ba.maxY > bb.minY;
        expect(overlaps).toBe(false);
      }
    }
    // Recombination swimlanes pack onto multiple distinct non-overlapping horizontal lanes
    // with comfortable ~half-ORF bar height (~5.4 pt vs 9.4–11 pt ORF bars) and dedicated Recombination sub-header!
    const laneRects = decGenome.nodes.filter((n) => n.kind === 'rect' && n.id.startsWith('lollipop-recomb-lane-'));
    expect(laneRects.length).toBe(overlappingRecomb.length);
    for (const lr of laneRects) {
      const h = lr.bbox.maxY - lr.bbox.minY;
      expect(h).toBeGreaterThanOrEqual(5.0);
      expect(h).toBeLessThanOrEqual(5.6);
    }
    const decStripTitle = decGenome.nodes.find((n) => n.kind === 'text' && n.id === 'lollipop-strip-title');
    const decStripSub = decGenome.nodes.find((n) => n.kind === 'text' && n.id === 'lollipop-strip-sub');
    expect(decStripTitle?.kind === 'text' ? decStripTitle.text : '').toBe('Genome Map & Recombination');
    expect(decStripSub?.kind === 'text' ? decStripSub.text : '').toContain('11 ORFs');
    expect(decStripSub?.kind === 'text' ? decStripSub.text : '').toContain('7 recomb');
    // No redundant second 'Recombination' sub-header when top header already carries the layer name & count!
    expect(decGenome.nodes.some((n) => n.kind === 'text' && n.id === 'lollipop-recomb-title')).toBe(false);
    expect(decGenome.nodes.some((n) => n.kind === 'text' && n.id === 'lollipop-recomb-sub')).toBe(false);

    const distinctLaneYs = new Set(laneRects.map((r) => Math.round(r.bbox.minY * 10)));
    expect(distinctLaneYs.size).toBeGreaterThanOrEqual(3);
    // No two bars on the same swimlane overlap horizontally!
    for (let a = 0; a < laneRects.length; a++) {
      for (let b = a + 1; b < laneRects.length; b++) {
        const ba = laneRects[a]!.bbox;
        const bb = laneRects[b]!.bbox;
        if (Math.abs(ba.minY - bb.minY) < 0.2) {
          expect(ba.maxX <= bb.minX || bb.maxX <= ba.minX).toBe(true);
        }
      }
    }
    assertGeometryInvariants(extractDebugSceneSnapshot(decoupledScene), 'decoupled_orf_swimlanes', ['clade', 'recombinant']);

    // 2. Dense Mutations — Lollipops mode stratifies evenly across 5', middle, and 3' (NO 5'-end bunching!)
    const stratifiedScene = buildSceneGraph({
      tree,
      metadata: meta,
      alignment: aln,
      features,
      recombination: overlappingRecomb,
      parsimony,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 155,
      genomeTrackMode: 'lollipop-strip',
      showGenomeMap: true,
      showGenomeMutations: true,
      genomeMutationStyle: 'lollipops',
      showRecombination: true,
      recombinationStyle: 'swimlanes',
      branchMutationMode: 'major-clades',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      tracks,
      showLegends: true,
    });
    expect(stratifiedScene.totalQualifyingStripMutations ?? 0).toBeGreaterThanOrEqual(140);
    expect(stratifiedScene.displayedStripMutations).toBe(28);
    expect((stratifiedScene.geneMutationCounts ?? []).map((g) => g.gene)).toEqual(
      expect.arrayContaining(['ORF1a', 'ORF1b', 'S', 'N'])
    );
    const stratGenome = stratifiedScene.layers.find((l) => l.name === 'genome-map')!;
    const stratTitle = stratGenome.nodes.find((n) => n.kind === 'text' && n.id === 'lollipop-strip-title');
    const stratSub = stratGenome.nodes.find((n) => n.kind === 'text' && n.id === 'lollipop-strip-sub');
    expect(stratTitle?.kind === 'text' ? stratTitle.text : '').toBe('Genome Map, Mutations & Recombination');
    expect(stratSub?.kind === 'text' ? stratSub.text : '').toContain('7 recomb');
    expect(stratGenome.nodes.some((n) => n.kind === 'text' && n.id === 'lollipop-recomb-title')).toBe(false);

    const stratSites = stratGenome.nodes
      .filter((n) => n.kind === 'circle' && n.id.startsWith('lollipop-dot-') && n.meta?.genomeSite)
      .map((n) => n.meta!.genomeSite!);
    expect(stratSites.some((s) => s < 10000)).toBe(true);
    expect(stratSites.some((s) => s >= 10000 && s <= 21500)).toBe(true);
    expect(stratSites.some((s) => s > 21500)).toBe(true);
    // Priority-gene sorting on deep branch pills surfaces Spike/N ahead of only 5'-most ORF1a sites!
    const deepBranchMuts = parsimony.branchMutations[targetCladeA] ?? [];
    const repMuts = selectRepresentativeBranchMutations(
      deepBranchMuts.filter((m) => m.aaLabel && !m.isSynonymous).map((m) => ({ mut: m, label: m.aaLabel! })),
      3
    );
    expect(repMuts.some((it) => it.mut.gene === 'S')).toBe(true);
    expect(stratifyMutationsAcrossGenome([], 1, genomeLen, 28)).toEqual([]);

    // 3. Dense Mutations — Full-Genome Density (Histogram + Gaussian KDE + Rug) plots 100% of sites
    const densityScene = buildSceneGraph({
      tree,
      metadata: meta,
      alignment: aln,
      features,
      recombination: overlappingRecomb,
      parsimony,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 155,
      genomeTrackMode: 'lollipop-strip',
      showGenomeMap: true,
      showGenomeMutations: true,
      genomeMutationStyle: 'density',
      showRecombination: true,
      recombinationStyle: 'swimlanes',
      tracks,
      showLegends: true,
    });
    expect(densityScene.displayedStripMutations).toBe(densityScene.totalQualifyingStripMutations);
    const densGenome = densityScene.layers.find((l) => l.name === 'genome-map')!;
    const densTitle = densGenome.nodes.find((n) => n.kind === 'text' && n.id === 'lollipop-strip-title');
    const densSub = densGenome.nodes.find((n) => n.kind === 'text' && n.id === 'lollipop-strip-sub');
    expect(densTitle?.kind === 'text' ? densTitle.text : '').toBe(
      'Genome Map, Mutation Density & Recombination'
    );
    expect(densSub?.kind === 'text' ? densSub.text : '').toContain('7 recomb');
    expect(densGenome.nodes.some((n) => n.kind === 'text' && n.id === 'lollipop-recomb-title')).toBe(false);
    expect(densGenome.nodes.some((n) => n.kind === 'rect' && n.id.startsWith('mut-dens-bin-'))).toBe(true);
    expect(densGenome.nodes.some((n) => n.kind === 'path' && n.id === 'mut-dens-area')).toBe(true);
    expect(densGenome.nodes.some((n) => n.kind === 'path' && n.id === 'mut-dens-curve')).toBe(true);
    expect(densGenome.nodes.some((n) => n.kind === 'line' && n.id.startsWith('mut-dens-rug-'))).toBe(true);
    assertGeometryInvariants(extractDebugSceneSnapshot(densityScene), 'dense_mutations_density_swimlanes', ['clade', 'recombinant']);
    const densPdfBytes = await exportSceneToPdf(densityScene, { title: 'Dense Mutations Density + Swimlanes' });
    const densPdfPath = resolve(TMP_OUT_DIR, 'v09_dense_mutations_density_swimlanes.pdf');
    writeFileSync(densPdfPath, densPdfBytes);
    const densAudit = JSON.parse(execFileSync('python3', [AUDIT_SCRIPT, densPdfPath], { encoding: 'utf-8' }));
    expect(densAudit.passed).toBe(true);
    expect(densAudit.imageXObjectCount).toBe(0);

    // 4. Dense Mutations — Dots beeswarm + Per-Gene Focus Filter ('S') + standalone Recombination-only header check
    const dotsSpikeScene = buildSceneGraph({
      tree,
      metadata: meta,
      alignment: aln,
      features,
      recombination: overlappingRecomb,
      parsimony,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 145,
      genomeTrackMode: 'lollipop-strip',
      showGenomeMap: true,
      showGenomeMutations: true,
      genomeMutationStyle: 'dots',
      mutationGeneFilter: 'S',
      showRecombination: false,
      tracks,
      showLegends: true,
    });
    const dotsGenome = dotsSpikeScene.layers.find((l) => l.name === 'genome-map')!;
    const dotsTitle = dotsGenome.nodes.find((n) => n.kind === 'text' && n.id === 'lollipop-strip-title');
    expect(dotsTitle?.kind === 'text' ? dotsTitle.text : '').toBe('Genome Map & Mutations');
    expect(dotsGenome.nodes.some((n) => n.kind === 'text' && n.id === 'lollipop-recomb-title')).toBe(false);
    const spikeDots = dotsGenome.nodes.filter((n) => n.kind === 'circle' && n.id.startsWith('lollipop-dot-'));
    expect(spikeDots.length).toBeGreaterThanOrEqual(30);
    // Every plotted dot is inside Spike (21563..25384) and geneMutationCounts still preserves all genes!
    expect(spikeDots.every((d) => (d.meta?.genomeSite ?? 0) >= 21563 && (d.meta?.genomeSite ?? 0) <= 25384)).toBe(true);
    expect((dotsSpikeScene.geneMutationCounts ?? []).length).toBeGreaterThanOrEqual(4);
    assertGeometryInvariants(extractDebugSceneSnapshot(dotsSpikeScene), 'dense_mutations_dots_spike', ['clade', 'recombinant']);

    // 5. Recombination-only standalone strip (ORFs OFF, Mutations OFF) has top title 'Recombination' and single detail line
    const recombOnlyScene = buildSceneGraph({
      tree,
      metadata: meta,
      alignment: aln,
      features,
      recombination: overlappingRecomb,
      parsimony,
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 135,
      genomeTrackMode: 'off',
      showGenomeMap: false,
      showGenomeMutations: false,
      showRecombination: true,
      recombinationStyle: 'swimlanes',
      tracks,
      showLegends: true,
    });
    const recOnlyGenome = recombOnlyScene.layers.find((l) => l.name === 'genome-map')!;
    const recOnlyTitle = recOnlyGenome.nodes.find((n) => n.kind === 'text' && n.id === 'lollipop-strip-title');
    const recOnlySub = recOnlyGenome.nodes.find((n) => n.kind === 'text' && n.id === 'lollipop-strip-sub');
    expect(recOnlyTitle?.kind === 'text' ? recOnlyTitle.text : '').toBe('Recombination');
    expect(recOnlySub?.kind === 'text' ? recOnlySub.text : '').toContain('7 recomb events');
    expect(recOnlyGenome.nodes.some((n) => n.kind === 'text' && n.id === 'lollipop-recomb-title')).toBe(false);
    assertGeometryInvariants(extractDebugSceneSnapshot(recombOnlyScene), 'recomb_only_swimlanes', ['clade', 'recombinant']);
  });

  it('supports adaptive swimlane labels (auto/event/donor/off) and donor-parent tree-matched coloring with dashed proxies and clean PDF parity', async () => {
    const fixDir = resolve(FIXTURES_DIR, 'recomb_viral_30kb');
    const tree = parseNewick(readFileSync(resolve(fixDir, 'tree.nwk'), 'utf-8'));
    const tipNames = tree.names.filter((_, i) => tree.isTip[i]);
    const meta = parseMetadataTable(readFileSync(resolve(fixDir, 'metadata.tsv'), 'utf-8'), tree);
    const features = parseGff3(readFileSync(resolve(fixDir, 'genome.gff3'), 'utf-8'));

    // Mirror real-world long compound recombinant headers with narrow 1–4 kb spans + RDP Unknown (proxy) + bare Unknown
    const t0 = tipNames[0]!;
    const t1 = tipNames[1]!;
    const t2 = tipNames[2]!;
    const t3 = tipNames[3]!;
    const t4 = tipNames[4]!;
    const cladeATip = tipNames.find((nm) => meta.rowsByTipName[nm]?.['clade'] === 'Clade_A') ?? t0;
    const cladeBTip = tipNames.find((nm) => meta.rowsByTipName[nm]?.['clade'] === 'Clade_B') ?? t1;
    const cladeCTip = tipNames.find((nm) => meta.rowsByTipName[nm]?.['clade'] === 'Clade_C') ?? t2;

    const realisticRecomb: RecombinationInterval[] = [
      { id: '1', start: 13800, end: 27400, majorParent: cladeATip, minorParent: `SYN_HDR_${cladeCTip}_PV01`, recombinant: `SYN_HDR_${t0}_PV001`, method: 'RDP5', pValue: 1.2e-18 },
      { id: '2', start: 20400, end: 24600, majorParent: cladeATip, minorParent: `SYN_HDR_${cladeBTip}_PV02`, recombinant: `SYN_HDR_${t1}_PV002`, method: '3SEQ', pValue: 2.4e-14 },
      { id: '3', start: 20600, end: 22800, majorParent: cladeBTip, minorParent: `Unknown (${cladeCTip})`, recombinant: `SYN_HDR_${t2}_PV003`, method: 'RDP5', pValue: 4.5e-09 },
      { id: '4', start: 20600, end: 21600, majorParent: cladeATip, minorParent: 'Unknown', recombinant: `SYN_HDR_${t3}_PV004`, method: 'GARD', pValue: 1.8e-06 },
      { id: '5', start: 27400, end: 29800, majorParent: cladeATip, minorParent: 'Clade_C', recombinant: `SYN_HDR_${t4}_PV005`, method: 'RDP5', pValue: 6.1e-11 },
    ];

    const baseOpts = {
      tree,
      metadata: meta,
      features,
      recombination: realisticRecomb,
      layoutMode: 'rectangular' as const,
      journalPreset: 'double-column' as const,
      widthMm: 174,
      heightMm: 145,
      genomeTrackMode: 'off' as const,
      showGenomeMap: true,
      showGenomeMutations: false,
      showRecombination: true,
      recombinationStyle: 'swimlanes' as const,
      colorBranchesBy: 'clade',
      showLegends: true,
    };

    // 1. Auto mode + Donor (minor-parent) coloring: all 5 bars labeled with ZERO overlaps, matched to short tree tip names!
    const donorAutoScene = buildSceneGraph({
      ...baseOpts,
      recombinationLabelMode: 'auto',
      recombinationColorBy: 'minor-parent',
    });
    expect(donorAutoScene.recombinationColorSummary?.resolvedColumn).toBe('clade');
    expect(donorAutoScene.recombinationColorSummary?.matchedCount).toBe(4);
    expect(donorAutoScene.recombinationColorSummary?.proxyCount).toBe(1);
    expect(donorAutoScene.recombinationColorSummary?.unknownCount).toBe(1);

    const gLayer = donorAutoScene.layers.find((l) => l.name === 'genome-map')!;
    const lblNodes = gLayer.nodes.filter((n) => n.kind === 'text' && n.id.startsWith('lollipop-recomb-lane-lbl-'));
    // Every single one of the 5 bars receives a clean non-overlapping label (inside OR open same-lane flank OR compact E#)!
    expect(lblNodes.length).toBe(5);
    const lblTexts = lblNodes.map((n) => (n.kind === 'text' ? n.text : ''));
    // Matched short tree tip IDs appear instead of bloated raw compound FASTA strings!
    expect(lblTexts).toContain(t0);
    expect(lblTexts).toContain(t1);
    expect(lblTexts.some((t) => t.startsWith('SYN_HDR_'))).toBe(false);
    // Zero overlaps among swimlane labels AND within content bounds
    for (let a = 0; a < lblNodes.length; a++) {
      const ba = lblNodes[a]!.bbox;
      expect(ba.minX).toBeGreaterThanOrEqual(donorAutoScene.regions.content.minX - 0.5);
      expect(ba.maxX).toBeLessThanOrEqual(donorAutoScene.regions.content.maxX + 0.5);
      for (let b = a + 1; b < lblNodes.length; b++) {
        const bb = lblNodes[b]!.bbox;
        const overlaps = ba.minX < bb.maxX && ba.maxX > bb.minX && ba.minY < bb.maxY && ba.maxY > bb.minY;
        expect(overlaps).toBe(false);
      }
    }

    // RDP Unknown (Proxy) event #3 (idx 2) renders as a dashed path border!
    const proxyPath = gLayer.nodes.find((n) => n.kind === 'path' && n.id.includes('-lane-') && n.meta?.recombIndex === 2);
    expect(proxyPath?.kind === 'path' && Boolean(proxyPath.dash?.length)).toBe(true);

    // Bare Unknown event #4 (idx 3) renders in honest neutral grey (#F1F5F9 / #94A3B8)!
    const unkRect = gLayer.nodes.find((n) => n.kind === 'rect' && n.meta?.recombIndex === 3);
    expect(unkRect?.kind === 'rect' ? unkRect.fill : '').toBe('#F1F5F9');
    expect(unkRect?.kind === 'rect' ? unkRect.stroke : '').toBe('#94A3B8');

    // Matched donor bar stroke hex matches the tree's exact branch/legend color for Clade_C!
    const donor0Rect = gLayer.nodes.find((n) => n.kind === 'rect' && n.meta?.recombIndex === 0);
    const branchLayer = donorAutoScene.layers.find((l) => l.name === 'branches')!;
    const branchStrokes = new Set(
      branchLayer.nodes
        .filter((n) => n.kind === 'line' || n.kind === 'path')
        .map((n) => (n.kind === 'line' ? n.stroke : n.stroke ?? ''))
    );
    expect(donor0Rect?.kind === 'rect' && branchStrokes.has(donor0Rect.stroke ?? '')).toBe(true);

    // Legend mentions Donor · clade + Unmatched without duplicating the clade swatches
    expect(donorAutoScene.visibleLegendTexts.some((t) => t.includes('Donor') && t.includes('clade'))).toBe(true);
    expect(donorAutoScene.visibleLegendTexts.some((t) => t.includes('Unmatched'))).toBe(true);

    // Export vector PDF and audit 0 /Image XObjects + embedded TTF
    const donorPdfBytes = await exportSceneToPdf(donorAutoScene, { title: 'Donor Colored Swimlanes' });
    const donorPdfPath = resolve(TMP_OUT_DIR, 'v09_donor_colored_swimlanes.pdf');
    writeFileSync(donorPdfPath, donorPdfBytes);
    const donorAudit = JSON.parse(execFileSync('python3', [AUDIT_SCRIPT, donorPdfPath], { encoding: 'utf-8' }));
    expect(donorAudit.passed).toBe(true);
    expect(donorAudit.imageXObjectCount).toBe(0);

    // 2. Event ID mode: uniform crisp E1..E5 badges on every bar
    const eventModeScene = buildSceneGraph({
      ...baseOpts,
      recombinationLabelMode: 'event',
      recombinationColorBy: 'minor-parent',
    });
    const evLbls = eventModeScene.layers
      .find((l) => l.name === 'genome-map')!
      .nodes.filter((n) => n.kind === 'text' && n.id.startsWith('lollipop-recomb-lane-lbl-'))
      .map((n) => (n.kind === 'text' ? n.text : ''));
    expect(evLbls.sort()).toEqual(['E1', 'E2', 'E3', 'E4', 'E5']);

    // 3. Donor label mode: displays resolved donor clades (including ~Clade_C proxy and ? unknown)
    const donorLblScene = buildSceneGraph({
      ...baseOpts,
      recombinationLabelMode: 'donor',
      recombinationColorBy: 'minor-parent',
    });
    const donorLbls = donorLblScene.layers
      .find((l) => l.name === 'genome-map')!
      .nodes.filter((n) => n.kind === 'text' && n.id.startsWith('lollipop-recomb-lane-lbl-'))
      .map((n) => (n.kind === 'text' ? n.text : ''));
    expect(donorLbls).toContain('Clade_C');
    expect(donorLbls).toContain('Clade_B');
    expect(donorLbls).toContain('~Clade_C');
    expect(donorLbls).toContain('?');

    // 4. Off label mode: zero text labels on recombination bars
    const offLblScene = buildSceneGraph({
      ...baseOpts,
      recombinationLabelMode: 'off',
      recombinationColorBy: 'minor-parent',
    });
    const offLbls = offLblScene.layers
      .find((l) => l.name === 'genome-map')!
      .nodes.filter((n) => n.kind === 'text' && n.id.startsWith('lollipop-recomb-lane-lbl-'));
    expect(offLbls.length).toBe(0);
  });
});

