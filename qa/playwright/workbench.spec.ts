import { test, expect, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BBox, DebugSceneSnapshot, Point2D } from '@viralphy/scene-graph';

const REPO_ROOT = resolve(process.cwd());
const FIXTURES_DIR = resolve(REPO_ROOT, 'qa/fixtures/generated');
const OUT_DIR = resolve(REPO_ROOT, 'qa/reports/tmp/e2e');

function boxesOverlapStrict(a: BBox, b: BBox): boolean {
  const eps = 1e-3;
  return a.minX + eps < b.maxX && a.maxX - eps > b.minX && a.minY + eps < b.maxY && a.maxY - eps > b.minY;
}

function obbsOverlapStrict(
  a: readonly [Point2D, Point2D, Point2D, Point2D],
  b: readonly [Point2D, Point2D, Point2D, Point2D]
): boolean {
  const eps = 1e-3;
  const polys = [a, b];
  for (let p = 0; p < 2; p++) {
    const poly = polys[p]!;
    for (let i = 0; i < 4; i++) {
      const p1 = poly[i]!;
      const p2 = poly[(i + 1) % 4]!;
      const ax = -(p2[1] - p1[1]);
      const ay = p2[0] - p1[0];
      const len = Math.hypot(ax, ay);
      if (len < 1e-9) continue;
      const nx = ax / len;
      const ny = ay / len;

      let minA = Infinity;
      let maxA = -Infinity;
      for (const pt of a) {
        const proj = pt[0] * nx + pt[1] * ny;
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }
      let minB = Infinity;
      let maxB = -Infinity;
      for (const pt of b) {
        const proj = pt[0] * nx + pt[1] * ny;
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }
      if (maxA - eps <= minB || maxB - eps <= minA) return false;
    }
  }
  return true;
}

function isObbInsideRect(
  obb: readonly [Point2D, Point2D, Point2D, Point2D],
  rect: BBox,
  tolerance = 0
): boolean {
  for (let i = 0; i < 4; i++) {
    const pt = obb[i]!;
    if (
      pt[0] < rect.minX - tolerance ||
      pt[0] > rect.maxX + tolerance ||
      pt[1] < rect.minY - tolerance ||
      pt[1] > rect.maxY + tolerance
    ) {
      return false;
    }
  }
  return true;
}

function assertGeometryInvariants(
  snap: DebugSceneSnapshot,
  label: string,
  requiredTrackHeaders: readonly string[] = []
): {
  tipLabelOverlaps: number;
  trackHeaderOverlaps: number;
  clippedTrackHeaders: number;
  clippedHpds: number;
  clippedLabels: number;
  maxTrackYErrorPt: number;
  legendOverlaps: number;
  mutationPillOverlaps: number;
  clippedMutationPills: number;
  lollipopOverlaps: number;
  clippedLollipops: number;
} {
  const { content } = snap.regions;
  const pageRect: BBox = { minX: 0, minY: 0, maxX: snap.widthPt, maxY: snap.heightPt };
  let tipLabelOverlaps = 0;
  let trackHeaderOverlaps = 0;
  let clippedTrackHeaders = 0;
  let clippedLabels = 0;
  let clippedHpds = 0;
  let maxTrackYErrorPt = 0;
  let legendOverlaps = 0;
  let mutationPillOverlaps = 0;
  let clippedMutationPills = 0;
  let lollipopOverlaps = 0;
  let clippedLollipops = 0;

  // 1. Zero overlapping visible tip/bracket/callout labels (exact OBB SAT)
  //    & ALL 4 rotated OBB corners strictly inside [0, widthPt] × [0, heightPt] + content margins
  for (let i = 0; i < snap.tipLabelBoxes.length; i++) {
    const a = snap.tipLabelBoxes[i]!;
    if (!isObbInsideRect(a.obb, pageRect, 0) || !isObbInsideRect(a.obb, content, 0.5)) {
      clippedLabels++;
    }
    for (let j = i + 1; j < snap.tipLabelBoxes.length; j++) {
      const b = snap.tipLabelBoxes[j]!;
      if (obbsOverlapStrict(a.obb, b.obb)) {
        tipLabelOverlaps++;
      }
    }
  }

  // 1b. Zero overlapping or clipped track headers (4-corner rotated OBB check), and 100% of enabled track headers present
  for (let i = 0; i < snap.trackHeaderBoxes.length; i++) {
    const a = snap.trackHeaderBoxes[i]!;
    if (!isObbInsideRect(a.obb, pageRect, 0) || !isObbInsideRect(a.obb, content, 0.5)) {
      clippedTrackHeaders++;
    }
    for (let j = i + 1; j < snap.trackHeaderBoxes.length; j++) {
      const b = snap.trackHeaderBoxes[j]!;
      if (obbsOverlapStrict(a.obb, b.obb)) {
        trackHeaderOverlaps++;
      }
    }
    for (const lbl of snap.tipLabelBoxes) {
      if (obbsOverlapStrict(a.obb, lbl.obb)) {
        trackHeaderOverlaps++;
      }
    }
    if (snap.regions.genomeMap) {
      const gm = snap.regions.genomeMap;
      const gmCorners: readonly [Point2D, Point2D, Point2D, Point2D] = [
        [gm.minX, gm.minY],
        [gm.maxX, gm.minY],
        [gm.maxX, gm.maxY],
        [gm.minX, gm.maxY],
      ];
      if (obbsOverlapStrict(a.obb, gmCorners)) {
        trackHeaderOverlaps++;
      }
    }
  }
  for (const hdr of requiredTrackHeaders) {
    expect(
      snap.visibleTrackHeaderTexts,
      `${label}: missing enabled track header "${hdr}"`
    ).toContain(hdr);
  }

  // 2. Zero clipped HPD bars outside canvas margins
  for (const hpd of snap.hpdBoxes) {
    if (
      hpd.bbox.minX < content.minX - 0.1 ||
      hpd.bbox.maxX > content.maxX + 0.1 ||
      hpd.bbox.minY < content.minY - 0.1 ||
      hpd.bbox.maxY > content.maxY + 0.1
    ) {
      clippedHpds++;
    }
  }

  // 3. Heatmap/strip row y-coordinates match tip y-coordinates within 0.01 pt
  const tipYByNode = new Map<number, number>();
  for (const r of snap.tipRows) tipYByNode.set(r.nodeIndex, r.y);
  for (const tr of snap.trackRows) {
    const ty = tipYByNode.get(tr.nodeIndex);
    expect(ty, `${label}: missing tipRow for track node ${tr.nodeIndex}`).toBeDefined();
    const err = Math.abs(tr.centerY - ty!);
    if (err > maxTrackYErrorPt) maxTrackYErrorPt = err;
  }

  // 4. Legends never overlap tree branches or tracks
  if (snap.regions.legend) {
    const leg = snap.regions.legend;
    for (const item of snap.treeAndTrackBoxes) {
      if (boxesOverlapStrict(leg, item.bbox)) {
        legendOverlaps++;
      }
    }
  }

  // 5. Dedicated right-hand bracket lane never overlaps tree, metadata tracks, SNP track, or legend
  let bracketOverlaps = 0;
  if (snap.regions.brackets && snap.bracketBoxes.length > 0) {
    const brkRegion = snap.regions.brackets;
    if (boxesOverlapStrict(brkRegion, snap.regions.tree)) bracketOverlaps++;
    if (snap.regions.metadataTracks && boxesOverlapStrict(brkRegion, snap.regions.metadataTracks)) {
      bracketOverlaps++;
    }
    if (snap.regions.snpHighlighter && boxesOverlapStrict(brkRegion, snap.regions.snpHighlighter)) {
      bracketOverlaps++;
    }
    if (snap.regions.legend && boxesOverlapStrict(brkRegion, snap.regions.legend)) {
      bracketOverlaps++;
    }
    for (const brk of snap.bracketBoxes) {
      if (boxesOverlapStrict(brk.bbox, snap.regions.tree)) bracketOverlaps++;
      if (snap.regions.metadataTracks && boxesOverlapStrict(brk.bbox, snap.regions.metadataTracks)) {
        bracketOverlaps++;
      }
      if (snap.regions.snpHighlighter && boxesOverlapStrict(brk.bbox, snap.regions.snpHighlighter)) {
        bracketOverlaps++;
      }
    }
  }

  // 6. Inline branch mutation pills: zero pairwise overlaps, zero tip/legend collisions, inside page margins
  for (let i = 0; i < snap.mutationPillBoxes.length; i++) {
    const a = snap.mutationPillBoxes[i]!;
    if (!isObbInsideRect(a.obb, pageRect, 0) || !isObbInsideRect(a.obb, content, 0.5)) {
      clippedMutationPills++;
    }
    for (let j = i + 1; j < snap.mutationPillBoxes.length; j++) {
      if (obbsOverlapStrict(a.obb, snap.mutationPillBoxes[j]!.obb)) {
        mutationPillOverlaps++;
      }
    }
    for (const lbl of snap.tipLabelBoxes) {
      if (obbsOverlapStrict(a.obb, lbl.obb)) {
        mutationPillOverlaps++;
      }
    }
    if (snap.regions.legend && boxesOverlapStrict(a.bbox, snap.regions.legend)) {
      mutationPillOverlaps++;
    }
  }

  // 7. Genome lollipop strip labels: zero pairwise overlaps, zero header/legend collisions, inside page margins
  for (let i = 0; i < snap.lollipopLabelBoxes.length; i++) {
    const a = snap.lollipopLabelBoxes[i]!;
    if (!isObbInsideRect(a.obb, pageRect, 0) || !isObbInsideRect(a.obb, content, 0.5)) {
      clippedLollipops++;
    }
    for (let j = i + 1; j < snap.lollipopLabelBoxes.length; j++) {
      if (obbsOverlapStrict(a.obb, snap.lollipopLabelBoxes[j]!.obb)) {
        lollipopOverlaps++;
      }
    }
    for (const hdr of snap.trackHeaderBoxes) {
      if (obbsOverlapStrict(a.obb, hdr.obb)) {
        lollipopOverlaps++;
      }
    }
    if (snap.regions.legend && boxesOverlapStrict(a.bbox, snap.regions.legend)) {
      lollipopOverlaps++;
    }
  }

  expect(tipLabelOverlaps, `${label}: overlapping visible tip labels`).toBe(0);
  expect(trackHeaderOverlaps, `${label}: overlapping track headers`).toBe(0);
  expect(clippedTrackHeaders, `${label}: clipped rotated track headers outside [0, widthPt] × [0, heightPt] or margins`).toBe(0);
  expect(clippedLabels, `${label}: clipped rotated tip/callout/bracket labels outside [0, widthPt] × [0, heightPt] or margins`).toBe(0);
  expect(clippedHpds, `${label}: clipped HPD bars outside margins`).toBe(0);
  expect(maxTrackYErrorPt, `${label}: track row y-alignment error > 0.01 pt`).toBeLessThanOrEqual(0.01);
  expect(legendOverlaps, `${label}: legend overlaps tree/tracks`).toBe(0);
  expect(bracketOverlaps, `${label}: clade bracket lane overlaps tree/tracks/legend`).toBe(0);
  expect(mutationPillOverlaps, `${label}: overlapping branch mutation pills`).toBe(0);
  expect(clippedMutationPills, `${label}: clipped branch mutation pills`).toBe(0);
  expect(lollipopOverlaps, `${label}: overlapping genome lollipop labels`).toBe(0);
  expect(clippedLollipops, `${label}: clipped genome lollipop labels`).toBe(0);

  return {
    tipLabelOverlaps,
    trackHeaderOverlaps,
    clippedTrackHeaders,
    clippedHpds,
    clippedLabels,
    maxTrackYErrorPt,
    legendOverlaps,
    mutationPillOverlaps,
    clippedMutationPills,
    lollipopOverlaps,
    clippedLollipops,
  };
}

async function waitForIdle(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      document.querySelector('.busy-bar') === null &&
      Boolean((window as unknown as { __DEBUG_SCENE__?: unknown }).__DEBUG_SCENE__),
    { timeout: 30_000 }
  );
  await page.waitForTimeout(120);
}

async function waitForTipCount(page: Page, expectedTips: number): Promise<void> {
  await page.waitForFunction(
    (n) => {
      const qa = (window as unknown as {
        __VIRALPHY_QA__?: { getStateSummary: () => { tipCount: number } };
      }).__VIRALPHY_QA__;
      return document.querySelector('.busy-bar') === null && qa?.getStateSummary().tipCount === n;
    },
    expectedTips,
    { timeout: 30_000 }
  );
  await page.waitForTimeout(120);
}

async function waitForSceneSpec(
  page: Page,
  expected: {
    preset?: string;
    layout?: string;
    resolvedTipLabelMode?: string;
    minVisibleLabels?: number;
    exactVisibleLabels?: number;
    minHeightMm?: number;
  }
): Promise<void> {
  await page.waitForFunction(
    (exp) => {
      const sc = (window as unknown as { __DEBUG_SCENE__?: DebugSceneSnapshot }).__DEBUG_SCENE__;
      if (!sc || document.querySelector('.busy-bar') !== null) return false;
      if (exp.preset && sc.journalPreset !== exp.preset) return false;
      if (exp.layout && sc.layoutMode !== exp.layout) return false;
      if (exp.resolvedTipLabelMode && sc.resolvedTipLabelMode !== exp.resolvedTipLabelMode) {
        return false;
      }
      if (exp.minVisibleLabels !== undefined && sc.visibleTipLabelTexts.length < exp.minVisibleLabels) {
        return false;
      }
      if (exp.exactVisibleLabels !== undefined && sc.visibleTipLabelTexts.length !== exp.exactVisibleLabels) {
        return false;
      }
      if (exp.minHeightMm !== undefined && sc.heightMm < exp.minHeightMm) {
        return false;
      }
      return true;
    },
    expected,
    { timeout: 20_000 }
  );
  await page.waitForTimeout(120);
}

async function getDebugScene(page: Page): Promise<DebugSceneSnapshot> {
  const snap = await page.evaluate(
    () => (window as unknown as { __DEBUG_SCENE__: DebugSceneSnapshot }).__DEBUG_SCENE__
  );
  expect(snap).toBeTruthy();
  return snap;
}

async function getExportDebugScene(page: Page): Promise<DebugSceneSnapshot> {
  const snap = await page.evaluate(() => {
    const qa = (window as unknown as {
      __VIRALPHY_QA__: { getExportSceneSnapshot: () => DebugSceneSnapshot | null };
    }).__VIRALPHY_QA__;
    return qa.getExportSceneSnapshot();
  });
  expect(snap).toBeTruthy();
  return snap!;
}

async function captureAndExportPdf(
  page: Page,
  slug: string,
  opts: { exportSvg?: boolean; requiredTrackHeaders?: readonly string[] } = {}
): Promise<{
  slug: string;
  geometry: ReturnType<typeof assertGeometryInvariants>;
  widthMm: number;
  heightMm: number;
  layoutMode: string;
  resolvedTipLabelMode: string;
  effectiveBranchStrokePt: number;
  treeWidthPt: number;
  visibleTipLabels: number;
  visibleCladeBrackets: number;
  visibleAxisLabels: number;
  visibleTrackHeaders: number;
  visibleLegendTexts: number;
}> {
  await waitForIdle(page);
  const snap = await getExportDebugScene(page);
  const reqHeaders = opts.requiredTrackHeaders ?? snap.visibleTrackHeaderTexts;
  const geometry = assertGeometryInvariants(snap, slug, reqHeaders);

  // Capture exact 300 DPI Canvas page image matching the exported PDF framing 1:1
  const dataUrl = await page.evaluate(() => {
    const qa = (window as unknown as {
      __VIRALPHY_QA__: { renderExactPageDataUrl: (dpi?: number) => string | null };
    }).__VIRALPHY_QA__;
    return qa.renderExactPageDataUrl(300);
  });
  expect(dataUrl).toBeTruthy();
  const base64 = dataUrl!.replace(/^data:image\/png;base64,/, '');
  writeFileSync(resolve(OUT_DIR, `${slug}.canvas.png`), Buffer.from(base64, 'base64'));

  // Trigger real UI Export PDF download
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 45_000 }),
    page.click('[data-testid="btn-export-pdf"]'),
  ]);
  const pdfDest = resolve(OUT_DIR, `${slug}.pdf`);
  await download.saveAs(pdfDest);
  expect(existsSync(pdfDest)).toBe(true);

  // Optionally trigger real UI Export SVG download for inspectable vector proof artifacts
  if (opts.exportSvg) {
    await page.click('[data-testid="btn-export-more"]');
    const [svgDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      page.click('[data-testid="btn-export-svg"]'),
    ]);
    const svgDest = resolve(OUT_DIR, `${slug}.svg`);
    await svgDownload.saveAs(svgDest);
    expect(existsSync(svgDest)).toBe(true);
  }

  // Hardened pdftotext expectation: tips/brackets/callouts + axes + ALL enabled track headers + ALL visible legend strings + mutation pills + lollipop labels
  const expectedTexts = [
    ...snap.visibleTipLabelTexts,
    ...snap.visibleAxisTexts,
    ...snap.visibleTrackHeaderTexts,
    ...snap.visibleLegendTexts,
    ...snap.visibleMutationPillTexts,
    ...snap.visibleLollipopTexts,
  ];
  const treeWidthPt = Number((snap.regions.tree.maxX - snap.regions.tree.minX).toFixed(2));
  const expectedMeta = {
    slug,
    expectedTexts,
    requiredTrackHeaders: [...reqHeaders],
    widthPt: snap.widthPt,
    heightPt: snap.heightPt,
    widthMm: snap.widthMm,
    heightMm: snap.heightMm,
    layoutMode: snap.layoutMode,
    journalPreset: snap.journalPreset,
    resolvedTipLabelMode: snap.resolvedTipLabelMode,
    effectiveBranchStrokePt: snap.effectiveBranchStrokePt,
    treeWidthPt,
  };
  writeFileSync(resolve(OUT_DIR, `${slug}.expected.json`), JSON.stringify(expectedMeta, null, 2), 'utf-8');

  return {
    slug,
    geometry,
    widthMm: snap.widthMm,
    heightMm: snap.heightMm,
    layoutMode: snap.layoutMode,
    resolvedTipLabelMode: snap.resolvedTipLabelMode,
    effectiveBranchStrokePt: snap.effectiveBranchStrokePt,
    treeWidthPt,
    visibleTipLabels: snap.visibleTipLabelTexts.length,
    visibleCladeBrackets: snap.visibleCladeBracketTexts.length,
    visibleAxisLabels: snap.visibleAxisTexts.length,
    visibleTrackHeaders: snap.visibleTrackHeaderTexts.length,
    visibleLegendTexts: snap.visibleLegendTexts.length,
  };
}

test.describe('viralphy Milestone 4 & v0.6 Figure Studio Autonomous E2E, Zero-Egress, Perf & Vector QA', () => {
  test('enforces zero network egress, verifies 3 demos + 5 torture/regression fixtures, v0.6 studio modes, fresh-context .vphy parity, autofit, perf budget, geometry & real PDF/SVG export', async ({
    page,
    browser,
  }) => {
    mkdirSync(OUT_DIR, { recursive: true });

    const externalRequests: string[] = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('request', (req) => {
      const url = req.url();
      const allowed =
        url.startsWith('http://127.0.0.1:4173') ||
        url.startsWith('http://localhost:4173') ||
        url.startsWith('data:') ||
        url.startsWith('blob:');
      if (!allowed) {
        externalRequests.push(`${req.method()} ${url}`);
      }
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    // Boot built production app and wait for bundled Liberation Sans + initial Outbreak demo
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.workbench-root[data-fonts-ready="true"]', { timeout: 20_000 });
    await waitForIdle(page);

    const exportRecords: Array<Awaited<ReturnType<typeof captureAndExportPdf>>> = [];

    // -----------------------------------------------------------------------
    // 1. Verify all 3 built-in demos (with UI screenshots, Time-Scaled calendar ticks, Temporal notice & best-fit, zero stop codons, toast placement)
    // -----------------------------------------------------------------------
    // Demo 1: Outbreak Time-Tree (already loaded at boot)
    const demo1Snap = await getDebugScene(page);
    assertGeometryInvariants(demo1Snap, 'demo_outbreak_beast', ['host', 'region', 'ct_value']);
    await expect(page.locator('[data-testid="layout-time-scaled"]')).toBeEnabled();
    await expect(page.locator('[data-testid="preset-lineage-mutations"]')).toBeDisabled();
    await expect(page.locator('[data-testid="toggle-hpd-bars"]')).toBeEnabled();
    await expect(page.locator('[data-testid="toggle-hpd-bars"]')).toBeChecked();
    expect(demo1Snap.effectiveBranchUnit).toBe('years');
    // Distinct, ordered calendar year ticks (2020-2024), zero duplicates
    expect(new Set(demo1Snap.visibleAxisTexts).size).toBe(demo1Snap.visibleAxisTexts.length);
    const demo1Years = demo1Snap.visibleAxisTexts.map(Number).filter((v) => Number.isFinite(v));
    expect(demo1Years.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < demo1Years.length; i++) {
      expect(demo1Years[i]!).toBeGreaterThan(demo1Years[i - 1]!);
    }

    // Verify Temporal time-scaled tree notice badge and explicit yr/yr unit appear cleanly
    const timeNotice = page.locator('[data-testid="temporal-timescaled-notice"]');
    await expect(timeNotice).toBeVisible();
    await expect(timeNotice).toContainText('Time-scaled tree detected');
    await expect(page.locator('[data-testid="temporal-rate"]')).toContainText('yr/yr');

    // Click 1-click Best-Fit Root (Max R²) on Temporal panel & verify top-right toast does NOT overlap bottom status bar
    await page.click('[data-testid="btn-best-fit-r2"]');
    await waitForIdle(page);
    const toastEl = page.locator('[data-testid="toast-banner"]');
    if (await toastEl.isVisible()) {
      const toastBox = await toastEl.boundingBox();
      const statusBox = await page.locator('.viewport-meta-pill').boundingBox();
      const controlsBox = await page.locator('.viewport-controls').boundingBox();
      if (toastBox && statusBox) {
        expect(toastBox.y + toastBox.height).toBeLessThan(statusBox.y);
      }
      if (toastBox && controlsBox) {
        expect(toastBox.y + toastBox.height).toBeLessThan(controlsBox.y);
      }
    }
    await page.screenshot({ path: resolve(OUT_DIR, 'ui_demo_outbreak.png') });
    const r2Text = await page.textContent('[data-testid="temporal-r2"]');
    expect(Number(r2Text)).toBeGreaterThan(0.5);

    // Demo 2: Wildlife Paramyxovirus Discovery
    await page.click('[data-testid="demo-wildlife-paramyxo"]');
    await waitForIdle(page);
    const demo2Snap = await getDebugScene(page);
    assertGeometryInvariants(demo2Snap, 'demo_wildlife_paramyxo', ['genus', 'host_order', 'aa_identity_pct']);

    // Demo 3: Recombinant Viral Genome (FASTA + GFF3 + Recomb + Fitch mutations)
    await page.click('[data-testid="demo-recomb-viral"]');
    await waitForIdle(page);
    const demo3Snap = await getDebugScene(page);
    assertGeometryInvariants(demo3Snap, 'demo_recomb_viral', ['clade', 'host', 'recombinant']);
    // Assert zero premature stop codons ('*') appear in Clade Inspector mutations
    const inspectorText = (await page.locator('[data-testid="clade-inspector"]').textContent()) ?? '';
    expect(inspectorText).not.toContain('*');
    await page.screenshot({ path: resolve(OUT_DIR, 'ui_demo_recomb.png') });

    // Test hot-reloadable metadata preserves existing tracks & layout
    const hotMetaPath = resolve(OUT_DIR, 'hot_reload_meta.tsv');
    writeFileSync(
      hotMetaPath,
      [
        'taxon\tclade\thost\tregion\tseverity_score',
        'CoV_Clade_A_01\tClade_A\tHuman\tNSW\t4.2',
        'CoV_Recomb_X_01\tRecomb_X\tHuman\tVIC\t8.9',
        'CoV_Clade_B_01\tClade_B\tBat\tQLD\t2.1',
        'CoV_Clade_C_01\tClade_C\tSwine\tWA\t6.5',
      ].join('\n'),
      'utf-8'
    );
    await page.setInputFiles('[data-testid="file-input"]', hotMetaPath);
    await waitForIdle(page);
    const afterHotReload = await page.evaluate(
      () =>
        (
          window as unknown as {
            __VIRALPHY_QA__: { getStateSummary: () => { tipCount: number; hasAlignment: boolean } };
          }
        ).__VIRALPHY_QA__.getStateSummary()
    );
    expect(afterHotReload.tipCount).toBe(24);
    expect(afterHotReload.hasAlignment).toBe(true);

    // -----------------------------------------------------------------------
    // 2. Fixture 1: beast_mcc_80.nexus + beast_mcc_80.tsv (174 mm, 174 mm autofit 80/80 tips, & 85 mm)
    // -----------------------------------------------------------------------
    const beastHeaders = ['host', 'location', 'ct_value', 'clock_outlier'];
    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(FIXTURES_DIR, 'beast_mcc_80.nexus'),
      resolve(FIXTURES_DIR, 'beast_mcc_80.tsv'),
    ]);
    await waitForTipCount(page, 80);

    // 174 mm double-column fixed height preset
    await page.selectOption('[data-testid="journal-preset-select"]', 'double-column');
    await waitForSceneSpec(page, { preset: 'double-column' });
    exportRecords.push(
      await captureAndExportPdf(page, 'beast_mcc_80_174mm', { requiredTrackHeaders: beastHeaders })
    );

    // 174 mm double-column Auto-Fit Height (Show All Tips -> 80/80 tips, PDF + SVG proofs)
    await page.check('[data-testid="toggle-autofit-height"]');
    await waitForSceneSpec(page, { preset: 'double-column', minVisibleLabels: 80, minHeightMm: 160 });
    const autofitSnap = await getDebugScene(page);
    expect(autofitSnap.visibleTipLabelTexts.length).toBe(80);
    expect(autofitSnap.visibleLegendTexts).toContain('Posterior:');
    exportRecords.push(
      await captureAndExportPdf(page, 'beast_mcc_80_174mm_autofit', {
        exportSvg: true,
        requiredTrackHeaders: beastHeaders,
      })
    );
    await page.uncheck('[data-testid="toggle-autofit-height"]');
    await waitForIdle(page);

    // 85 mm single-column preset
    await page.selectOption('[data-testid="journal-preset-select"]', 'single-column');
    await waitForSceneSpec(page, { preset: 'single-column' });
    exportRecords.push(
      await captureAndExportPdf(page, 'beast_mcc_80_85mm', { requiredTrackHeaders: beastHeaders })
    );

    // -----------------------------------------------------------------------
    // 3. Fixture 2: outbreak_5000.nwk + outbreak_5000.tsv (Perf Gate + Honest Monophyletic Brackets + Focal Callouts)
    // -----------------------------------------------------------------------
    const outbreakHeaders = ['lineage', 'region', 'host_setting', 'ct_value', 'divergence', 'coverage_pct'];
    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(FIXTURES_DIR, 'outbreak_5000.nwk'),
      resolve(FIXTURES_DIR, 'outbreak_5000.tsv'),
    ]);
    await waitForTipCount(page, 5000);

    const parseStats5000 = await page.evaluate(() => {
      const qa = (window as unknown as {
        __VIRALPHY_QA__: {
          getMetrics: () => { lastWorkerParseMs: number; lastLayoutMs: number };
          getStateSummary: () => { tipCount: number };
        };
      }).__VIRALPHY_QA__;
      return { metrics: qa.getMetrics(), summary: qa.getStateSummary() };
    });
    expect(parseStats5000.summary.tipCount).toBe(5000);
    // Performance Gate: Web Worker parse time < 1.5 s (1500 ms)
    expect(parseStats5000.metrics.lastWorkerParseMs).toBeLessThan(1500);

    // Performance Gate: Pan/scroll/Ctrl+Wheel zoom frame budget (< 16.7 ms median) on 5,000-tip tree
    const canvasBox = await page.locator('[data-testid="tree-canvas"]').boundingBox();
    expect(canvasBox).toBeTruthy();

    const frameStats = await page.evaluate(
      async ({ cx, cy }) => {
        const canvas = document.getElementById('tree-canvas')!;
        const frameDeltas: number[] = [];

        // Warm up interactive cache on first Ctrl+Wheel zoom tick
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            clientX: cx,
            clientY: cy,
            deltaY: -100,
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          })
        );
        await new Promise<void>((res) => requestAnimationFrame(() => res()));
        await new Promise<void>((res) => requestAnimationFrame(() => res()));

        // Measure 12 Ctrl+Wheel zoom & Wheel/Shift+Wheel scroll frames
        for (let i = 0; i < 12; i++) {
          const t0 = performance.now();
          canvas.dispatchEvent(
            new WheelEvent('wheel', {
              clientX: cx,
              clientY: cy,
              deltaY: i < 6 ? -100 : 100,
              ctrlKey: i < 8,
              shiftKey: i >= 10,
              bubbles: true,
              cancelable: true,
            })
          );
          await new Promise<void>((res) => requestAnimationFrame(() => res()));
          frameDeltas.push(performance.now() - t0);
        }

        // Measure 12 continuous pan drag frames
        canvas.dispatchEvent(
          new PointerEvent('pointerdown', {
            clientX: cx,
            clientY: cy,
            button: 0,
            pointerId: 1,
            bubbles: true,
          })
        );
        for (let i = 1; i <= 12; i++) {
          const t0 = performance.now();
          canvas.dispatchEvent(
            new PointerEvent('pointermove', {
              clientX: cx + i * 14,
              clientY: cy + i * 6,
              button: 0,
              pointerId: 1,
              bubbles: true,
            })
          );
          await new Promise<void>((res) => requestAnimationFrame(() => res()));
          frameDeltas.push(performance.now() - t0);
        }
        canvas.dispatchEvent(
          new PointerEvent('pointerup', {
            clientX: cx + 168,
            clientY: cy + 72,
            button: 0,
            pointerId: 1,
            bubbles: true,
          })
        );

        const sorted = [...frameDeltas].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)]!;
        const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]!;
        return { medianMs: median, p95Ms: p95, samples: frameDeltas };
      },
      { cx: canvasBox!.x + canvasBox!.width / 2, cy: canvasBox!.y + canvasBox!.height / 2 }
    );

    expect(frameStats.medianMs).toBeLessThan(16.7);

    // Export 5,000-tip PDF at 174 mm preset in Auto mode (resolves to Monophyletic Clade Brackets on `lineage` + hairline stroke)
    await page.selectOption('[data-testid="journal-preset-select"]', 'double-column');
    await waitForSceneSpec(page, { preset: 'double-column', resolvedTipLabelMode: 'clade-brackets' });
    const outbreakAutoSnap = await getDebugScene(page);
    expect(outbreakAutoSnap.resolvedTipLabelMode).toBe('clade-brackets');
    expect(outbreakAutoSnap.bracketSummary?.rule).toBe('monophyletic');
    expect(outbreakAutoSnap.effectiveBranchStrokePt).toBeGreaterThanOrEqual(0.14);
    expect(outbreakAutoSnap.effectiveBranchStrokePt).toBeLessThanOrEqual(0.18);
    expect(outbreakAutoSnap.regions.tree.maxX - outbreakAutoSnap.regions.tree.minX).toBeGreaterThan(250);
    for (const lin of ['BA.2.86', 'JN.1.1', 'KP.2.3', 'KP.3.1.1', 'XEC.2']) {
      expect(
        outbreakAutoSnap.visibleCladeBracketTexts.some((t) => t.startsWith(`${lin} (n=`)),
        `outbreak_5000_174mm: missing monophyletic clade bracket "${lin}"`
      ).toBe(true);
    }
    exportRecords.push(
      await captureAndExportPdf(page, 'outbreak_5000_174mm', { requiredTrackHeaders: outbreakHeaders })
    );

    // Switch to Focal Callouts mode with 8 specific tips (including tightly clustered S00001..S00003)
    const focalRegexStr = 'S0000[1-3]|S0120[01]|S02500|S03800|S04999';
    await page.selectOption('[data-testid="tip-label-mode-select"]', 'focal');
    await page.fill('[data-testid="search-tips-input"]', focalRegexStr);
    await waitForSceneSpec(page, {
      preset: 'double-column',
      resolvedTipLabelMode: 'focal',
      exactVisibleLabels: 8,
    });
    const outbreakFocalSnap = await getDebugScene(page);
    expect(outbreakFocalSnap.resolvedTipLabelMode).toBe('focal');
    expect(outbreakFocalSnap.visibleTipLabelTexts).toHaveLength(8);
    for (const lbl of outbreakFocalSnap.visibleTipLabelTexts) {
      expect(lbl).not.toContain('…');
      expect(lbl).toMatch(new RegExp(focalRegexStr));
    }
    await page.screenshot({ path: resolve(OUT_DIR, 'ui_outbreak_5000_focal.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'outbreak_5000_focal_174mm', { requiredTrackHeaders: outbreakHeaders })
    );

    // Clear search and restore Auto tip-label mode before loading Fixture 3
    await page.fill('[data-testid="search-tips-input"]', '');
    await page.selectOption('[data-testid="tip-label-mode-select"]', 'auto');
    await waitForIdle(page);

    // -----------------------------------------------------------------------
    // 4. Fixture 3: polytomy_edge.nwk (85 mm rectangular & 174 mm circular)
    // -----------------------------------------------------------------------
    await page.setInputFiles('[data-testid="file-input"]', resolve(FIXTURES_DIR, 'polytomy_edge.nwk'));
    await waitForTipCount(page, 17);
    await page.selectOption('[data-testid="journal-preset-select"]', 'single-column');
    await waitForSceneSpec(page, { preset: 'single-column' });
    exportRecords.push(await captureAndExportPdf(page, 'polytomy_edge_85mm'));

    await page.click('[data-testid="layout-circular"]');
    await page.selectOption('[data-testid="journal-preset-select"]', 'double-column');
    await waitForSceneSpec(page, { layout: 'circular', preset: 'double-column' });
    const circRecord = await captureAndExportPdf(page, 'polytomy_edge_circular_174mm');
    expect(circRecord.visibleTipLabels).toBeGreaterThanOrEqual(15);
    exportRecords.push(circRecord);

    // -----------------------------------------------------------------------
    // 5. Fixture 4: recomb_viral_30kb (all 5 files: tree, 30kb FASTA, GFF3, recomb, metadata)
    // -----------------------------------------------------------------------
    const recombHeaders = ['clade', 'host', 'location', 'recombinant'];
    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(FIXTURES_DIR, 'recomb_viral_30kb/tree.nwk'),
      resolve(FIXTURES_DIR, 'recomb_viral_30kb/metadata.tsv'),
      resolve(FIXTURES_DIR, 'recomb_viral_30kb/alignment.fasta'),
      resolve(FIXTURES_DIR, 'recomb_viral_30kb/genome.gff3'),
      resolve(FIXTURES_DIR, 'recomb_viral_30kb/recombination.tsv'),
    ]);
    await waitForTipCount(page, 40);

    // A4 Landscape full multi-track figure (PDF + SVG proofs)
    await page.selectOption('[data-testid="journal-preset-select"]', 'a4-landscape');
    await waitForSceneSpec(page, { preset: 'a4-landscape' });
    await page.screenshot({ path: resolve(OUT_DIR, 'ui_fixture_recomb30kb.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'recomb_viral_30kb_a4', {
        exportSvg: true,
        requiredTrackHeaders: recombHeaders,
      })
    );

    // 174 mm double-column figure
    await page.selectOption('[data-testid="journal-preset-select"]', 'double-column');
    await waitForSceneSpec(page, { preset: 'double-column' });
    exportRecords.push(
      await captureAndExportPdf(page, 'recomb_viral_30kb_174mm', {
        requiredTrackHeaders: recombHeaders,
      })
    );

    // -----------------------------------------------------------------------
    // 6. Fixture 5 (v0.4 Regression): synthetic ml_outbreak_205_11orf
    // -----------------------------------------------------------------------
    const ML_DIR = resolve(REPO_ROOT, 'qa/fixtures/ml_outbreak_205_11orf');
    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(ML_DIR, 'tree.nwk'),
      resolve(ML_DIR, 'metadata.tsv'),
      resolve(ML_DIR, 'alignment.fasta'),
      resolve(ML_DIR, 'genome.gff3'),
    ]);
    await waitForTipCount(page, 205);

    // 6a. Time-Scaled button disabled on ML substitution tree with exact tooltip
    const timeScaledBtn = page.locator('[data-testid="layout-time-scaled"]');
    await expect(timeScaledBtn).toBeDisabled();
    const tsTitle = (await timeScaledBtn.getAttribute('title')) ?? '';
    expect(tsTitle).toContain('substitutions/site');

    // 6b. High-cardinality division (22) auto-skipped; unique counts shown; zero default legend overflow!
    await expect(page.locator('[data-testid="track-row-division"]')).toContainText('22');
    await expect(page.locator('[data-testid="track-toggle-division"]')).not.toBeChecked();
    await expect(page.locator('[data-testid="track-row-state"]')).toContainText('5');
    await expect(page.locator('[data-testid="track-toggle-state"]')).toBeChecked();

    const mlSnapDefault = await getDebugScene(page);
    expect(mlSnapDefault.effectiveBranchUnit).toBe('substitutions');
    expect(mlSnapDefault.effectiveSupportType).toBe('support');
    expect(mlSnapDefault.legendOverflow).toHaveLength(0);
    expect(mlSnapDefault.visibleLegendTexts).toContain('Support:');
    expect(mlSnapDefault.visibleLegendTexts).not.toContain('Posterior:');

    // 6c. All 11 GFF3 ORFs reachable + universal Full / ◀ / ▶ / − / + genome zoom buttons
    const expectedOrfs = ['C', 'prM', 'E', 'NS1', 'NS2A', 'NS2B', 'NS3', 'NS4A', '2K', 'NS4B', 'NS5'];
    for (const orf of expectedOrfs) {
      await expect(page.locator(`[data-testid="orf-btn-${orf}"]`)).toBeVisible();
    }
    await expect(page.locator('[data-testid="genome-full"]')).toHaveText('Full');
    await expect(page.locator('[data-testid="genome-zoom-out"]')).toHaveText('−');
    await expect(page.locator('[data-testid="genome-zoom-in"]')).toHaveText('+');

    // Verify DEMO DATASETS accordion auto-collapsed after user upload while import diagnostics stay pinned
    const demoToggle = page.locator('[data-testid="demo-accordion-toggle"]');
    await expect(demoToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(demoToggle).toContainText('DEMO DATASETS (3) ▸');
    await expect(page.locator('[data-testid="demo-accordion-body"]')).toHaveCount(0);
    const importDiag = page.locator('[data-testid="import-diagnostics-bar"]');
    await expect(importDiag).toBeVisible();
    await expect(importDiag).toContainText('205/205 matched');
    await expect(importDiag).toContainText('zero-len');

    // Verify invalid regex syntax error vs valid zero-hit query + floating Clear selection pill + Esc reset
    await page.fill('[data-testid="search-tips-input"]', 'SYN_G6_');
    await waitForIdle(page);
    const validMatchCount = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { searchMatchCount: number } } })
        .__VIRALPHY_QA__.getStateSummary().searchMatchCount
    );
    expect(validMatchCount).toBeGreaterThan(5);
    await expect(page.locator('[data-testid="btn-clear-selection"]')).toBeVisible();

    await page.fill('[data-testid="search-tips-input"]', '[');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="search-regex-error"]')).toBeVisible();
    await expect(page.locator('[data-testid="search-status-badge"]')).toHaveText('Invalid regex');
    const retainedMatchCount = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { searchMatchCount: number } } })
        .__VIRALPHY_QA__.getStateSummary().searchMatchCount
    );
    expect(retainedMatchCount).toBe(validMatchCount);

    await page.fill('[data-testid="search-tips-input"]', 'ZZZ_NONEXISTENT_TAXON');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="search-regex-error"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="search-status-badge"]')).toHaveText('0 hits');

    await page.fill('[data-testid="search-tips-input"]', 'SYN_G6_');
    await waitForIdle(page);
    await page.click('[data-testid="btn-clear-selection"]');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="btn-clear-selection"]')).toHaveCount(0);

    // Verify Esc clears active node selection too
    await page.evaluate(() => {
      (window as unknown as { __VIRALPHY_QA__: { selectNode: (nid: number | null, open?: boolean) => void } })
        .__VIRALPHY_QA__.selectNode(1, false);
    });
    await waitForIdle(page);
    await expect(page.locator('[data-testid="btn-clear-selection"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="btn-clear-selection"]')).toHaveCount(0);

    await page.click('[data-testid="orf-btn-NS5"]');
    await waitForIdle(page);
    const winAfterOrf = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { genomeWindow: [number, number] | null } } })
        .__VIRALPHY_QA__.getStateSummary().genomeWindow
    );
    expect(winAfterOrf).toEqual([7645, 10359]);
    await page.click('[data-testid="genome-zoom-in"]');
    await waitForIdle(page);
    const winZoomIn = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { genomeWindow: [number, number] | null } } })
        .__VIRALPHY_QA__.getStateSummary().genomeWindow
    );
    expect(winZoomIn![1] - winZoomIn![0]).toBeLessThan(winAfterOrf![1] - winAfterOrf![0]);
    await page.click('[data-testid="genome-pan-left"]');
    await waitForIdle(page);
    const winPannedLeft = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { genomeWindow: [number, number] | null } } })
        .__VIRALPHY_QA__.getStateSummary().genomeWindow
    );
    expect(winPannedLeft![0]).toBeLessThan(winZoomIn![0]);
    await page.click('[data-testid="genome-zoom-out"]');
    await waitForIdle(page);
    await page.click('[data-testid="genome-full"]');
    await waitForIdle(page);

    // 6d. Autapomorphy (terminal tip) vs Synapomorphy (internal branch) badges in Clade Inspector
    // Find a terminal tip with a unique mutation and an internal clade with a synapomorphy via QA helper
    const mlNodePicks = await page.evaluate(() => {
      const qa = (window as unknown as {
        __VIRALPHY_QA__: { selectNode: (nid: number | null, open?: boolean) => void };
      }).__VIRALPHY_QA__;
      const sc = (window as unknown as { __DEBUG_SCENE__: DebugSceneSnapshot }).__DEBUG_SCENE__;
      // First tip row (SYN_OUT_001) and major sister clade node (root's internal child)
      return { firstTipNode: sc.tipRows[0]?.nodeIndex ?? -1, hasQa: Boolean(qa) };
    });
    expect(mlNodePicks.hasQa).toBe(true);
    // Walk through tips until we find one with an Autapomorphy badge, and an internal node with Synapomorphy badge
    const foundBadges = await page.evaluate(async () => {
      const qa = (window as unknown as {
        __VIRALPHY_QA__: { selectNode: (nid: number | null, open?: boolean) => void };
      }).__VIRALPHY_QA__;
      const sc = (window as unknown as { __DEBUG_SCENE__: DebugSceneSnapshot }).__DEBUG_SCENE__;
      let sawAutap = false;
      let sawAutapWithoutSynap = false;
      for (let i = 0; i < Math.min(40, sc.tipRows.length); i++) {
        qa.selectNode(sc.tipRows[i]!.nodeIndex, true);
        await new Promise((r) => setTimeout(r, 20));
        const autaps = document.querySelectorAll('[data-testid="mut-badge-autapomorphy"]').length;
        const synaps = document.querySelectorAll('[data-testid="mut-badge-synapomorphy"]').length;
        if (autaps > 0) {
          sawAutap = true;
          if (synaps === 0) sawAutapWithoutSynap = true;
          break;
        }
      }
      let sawSynapInternal = false;
      for (let nid = 1; nid < 30; nid++) {
        if (sc.tipRows.some((r) => r.nodeIndex === nid)) continue;
        qa.selectNode(nid, true);
        await new Promise((r) => setTimeout(r, 20));
        if (document.querySelectorAll('[data-testid="mut-badge-synapomorphy"]').length > 0) {
          sawSynapInternal = true;
          break;
        }
      }
      qa.selectNode(null, false);
      return { sawAutap, sawAutapWithoutSynap, sawSynapInternal };
    });
    expect(foundBadges.sawAutap).toBe(true);
    expect(foundBadges.sawAutapWithoutSynap).toBe(true);
    expect(foundBadges.sawSynapInternal).toBe(true);

    // 6e. Open Temporal, verify explicit subs/site/yr unit on ML tree, select outliers -> orange highlights active in workspace,
    //     Clean Figure export (default) omits orange selections while Current View adds Selected / Outliers legend key!
    await page.selectOption('[data-testid="journal-preset-select"]', 'double-column');
    await waitForSceneSpec(page, { preset: 'double-column' });
    await page.click('[data-testid="btn-toggle-temporal"]');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="temporal-timescaled-notice"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="temporal-rate"]')).toContainText('subs/site/yr');
    await page.click('[data-testid="btn-select-outliers"]');
    await waitForIdle(page);

    const mlWithOutliersState = await page.evaluate(() =>
      (window as unknown as {
        __VIRALPHY_QA__: {
          getStateSummary: () => { highlightedCount: number; exportIncludeSelections: boolean };
          getExportSceneSnapshot: () => DebugSceneSnapshot | null;
        };
      }).__VIRALPHY_QA__
    );
    expect(mlWithOutliersState).toBeTruthy();
    const outlierExportCheck = await page.evaluate(() => {
      const qa = (window as unknown as {
        __VIRALPHY_QA__: {
          getStateSummary: () => { highlightedCount: number; exportIncludeSelections: boolean };
          getExportSceneSnapshot: () => DebugSceneSnapshot | null;
        };
      }).__VIRALPHY_QA__;
      const interactive = (window as unknown as { __DEBUG_SCENE__: DebugSceneSnapshot }).__DEBUG_SCENE__;
      const cleanExport = qa.getExportSceneSnapshot()!;
      const interactiveHighlights = interactive.treeAndTrackBoxes.filter((b) =>
        b.id.startsWith('tip-highlight-')
      ).length;
      const cleanExportHighlights = cleanExport.treeAndTrackBoxes.filter((b) =>
        b.id.startsWith('tip-highlight-')
      ).length;
      return {
        summary: qa.getStateSummary(),
        interactiveHighlights,
        cleanExportHighlights,
        cleanLegendTexts: cleanExport.visibleLegendTexts,
      };
    });
    expect(outlierExportCheck.summary.highlightedCount).toBeGreaterThan(0);
    expect(outlierExportCheck.summary.exportIncludeSelections).toBe(false);
    expect(outlierExportCheck.interactiveHighlights).toBeGreaterThan(0);
    expect(outlierExportCheck.cleanExportHighlights).toBe(0);
    expect(outlierExportCheck.cleanLegendTexts).not.toContain('Selected / Outliers');

    // Export Clean Figure PDF at 174 mm (while Temporal orange outliers remain active in workspace!)
    const mlDefaultHeaders = ['clade', 'state', 'host', 'ct_value'];
    exportRecords.push(
      await captureAndExportPdf(page, 'ml_outbreak_205_11orf_174mm', {
        requiredTrackHeaders: mlDefaultHeaders,
      })
    );

    // Toggle Current View in Export Popover -> verify Selected / Outliers legend appears, then restore Clean Figure
    await page.click('[data-testid="btn-export-more"]');
    await expect(page.locator('[data-testid="export-summary"]')).toBeVisible();
    await page.check('[data-testid="toggle-export-current-view"]');
    await waitForIdle(page);
    const currentViewExportSnap = await getExportDebugScene(page);
    expect(currentViewExportSnap.visibleLegendTexts).toContain('Selected / Outliers');
    await page.uncheck('[data-testid="toggle-export-current-view"]');
    await page.click('[data-testid="btn-export-more"]');
    await page.click('[data-testid="btn-toggle-temporal"]'); // close Temporal panel
    await page.click('[data-testid="btn-clear-selection"]');
    await waitForIdle(page);

    // 6f. Collapse the 203-tip major clade (labeled "1" in Newick) -> verify non-numeric naming,
    //     unified [yTop, yBottom] row alignment across tree/tracks/SNP, UI screenshot, and PDF + SVG export!
    const majorCladeId = await page.evaluate(() => {
      const sc = (window as unknown as { __DEBUG_SCENE__: DebugSceneSnapshot }).__DEBUG_SCENE__;
      const tipSet = new Set(sc.tipRows.map((r) => r.nodeIndex));
      const qa = (window as unknown as {
        __VIRALPHY_QA__: { toggleCollapseNode: (id: number) => void };
      }).__VIRALPHY_QA__;
      for (let cand = 1; cand < 10; cand++) {
        if (tipSet.has(cand)) continue;
        qa.toggleCollapseNode(cand);
        const after = (window as unknown as { __DEBUG_SCENE__: DebugSceneSnapshot }).__DEBUG_SCENE__;
        if (after.tipRows.length === 3) return cand;
        qa.toggleCollapseNode(cand); // undo
      }
      return -1;
    });
    expect(majorCladeId).toBeGreaterThan(0);
    await waitForIdle(page);

    const mlCollapsedSnap = await getDebugScene(page);
    expect(mlCollapsedSnap.tipRows).toHaveLength(3);
    expect(mlCollapsedSnap.visibleTipLabelTexts).toContain('Collapsed clade (203 tips)');
    expect(mlCollapsedSnap.visibleTipLabelTexts.some((t) => /^1\s*\(203/.test(t))).toBe(false);
    const collapsedRow = mlCollapsedSnap.tipRows.find((r) => r.isCollapsedClade)!;
    expect(collapsedRow.collapsedTipCount).toBe(203);
    for (const col of mlDefaultHeaders) {
      const colRows = mlCollapsedSnap.trackRows.filter((tr) => tr.column === col);
      expect(colRows).toHaveLength(3);
      const trC = colRows.find((tr) => tr.nodeIndex === majorCladeId)!;
      expect(Math.abs(trC.y - collapsedRow.yTop!)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(trC.y + trC.height - collapsedRow.yBottom!)).toBeLessThanOrEqual(0.01);
    }
    await page.screenshot({ path: resolve(OUT_DIR, 'ui_ml_205_collapsed.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'ml_outbreak_205_11orf_collapsed_174mm', {
        exportSvg: true,
        requiredTrackHeaders: mlDefaultHeaders,
      })
    );

    // 6g. Expand all clades & enable Auto-Fit Height -> verify viewport auto-switches to Fit Width
    //     while export page width stays 174 mm!
    await page.click('[data-testid="btn-expand-all"]');
    await waitForIdle(page);
    await page.check('[data-testid="toggle-autofit-height"]');
    await waitForSceneSpec(page, { preset: 'double-column', minHeightMm: 450 });
    const fitWidthCheck = await page.evaluate(() => {
      const qa = (window as unknown as {
        __VIRALPHY_QA__: { getStateSummary: () => { viewportFitMode: string } };
      }).__VIRALPHY_QA__;
      const sc = (window as unknown as { __DEBUG_SCENE__: DebugSceneSnapshot }).__DEBUG_SCENE__;
      return { viewportFitMode: qa.getStateSummary().viewportFitMode, widthMm: sc.widthMm, heightMm: sc.heightMm };
    });
    expect(fitWidthCheck.viewportFitMode).toBe('fit-width');
    expect(Math.round(fitWidthCheck.widthMm)).toBe(174);
    expect(fitWidthCheck.heightMm).toBeGreaterThan(450);

    // 6h. Support Type propagation (SH-aLRT & Node ID) and Bracket Rule switching (Monophyletic vs Contiguous Runs)
    await page.uncheck('[data-testid="toggle-autofit-height"]');
    await waitForIdle(page);
    await page.selectOption('[data-testid="support-type-select"]', 'sh-alrt');
    await waitForIdle(page);
    const shSnap = await getDebugScene(page);
    expect(shSnap.visibleLegendTexts).toContain('SH-aLRT:');

    await page.selectOption('[data-testid="support-type-select"]', 'node-id');
    await waitForIdle(page);
    const nodeIdSnap = await getDebugScene(page);
    expect(nodeIdSnap.visibleLegendTexts).not.toContain('SH-aLRT:');
    expect(nodeIdSnap.visibleLegendTexts).not.toContain('Support:');
    await page.selectOption('[data-testid="support-type-select"]', 'support');
    await waitForIdle(page);

    await page.selectOption('[data-testid="bracket-rule-select"]', 'contiguous-runs');
    await waitForIdle(page);
    const contigSummary = (await page.locator('[data-testid="bracket-summary"]').textContent()) ?? '';
    expect(contigSummary).toContain('contiguous run');
    await page.selectOption('[data-testid="bracket-rule-select"]', 'monophyletic');
    await waitForIdle(page);
    const monoSummary = (await page.locator('[data-testid="bracket-summary"]').textContent()) ?? '';
    expect(monoSummary).toContain('monophyletic clade');

    // 6i. Reversible Legend Expansion toggle (Show all categories <-> Compact legend)
    await page.check('[data-testid="track-toggle-division"]');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="sidebar-legend-overflow"]')).toBeVisible();
    const legToggle = page.locator('[data-testid="btn-toggle-legend-expand"]');
    await expect(legToggle).toHaveText('Show all categories');
    await legToggle.click();
    await waitForIdle(page);
    await expect(legToggle).toHaveText('Compact legend');
    const expandedOvCount = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { legendOverflowCount: number } } })
        .__VIRALPHY_QA__.getStateSummary().legendOverflowCount
    );
    expect(expandedOvCount).toBe(0);
    await legToggle.click();
    await waitForIdle(page);
    await expect(legToggle).toHaveText('Show all categories');
    await page.uncheck('[data-testid="track-toggle-division"]');
    await waitForIdle(page);

    // 6j. v0.5 Editorial Minimal Preset (Curved branches + At Tips + Tip Colour/Shape + zero side heatmaps)
    //     + Top-bar Save .vphy download & full round-trip restore!
    await page.click('[data-testid="preset-editorial-minimal"]');
    await waitForIdle(page);
    const edMinSnap = await getDebugScene(page);
    expect(edMinSnap.branchGeometry).toBe('curved');
    expect(edMinSnap.tipAlignment).toBe('at-tips');
    expect(edMinSnap.palette).toBe('nature-editorial');
    expect(edMinSnap.tipMarkerBoxes).toHaveLength(205);
    expect(edMinSnap.regions.metadataTracks).toBeNull();
    expect(edMinSnap.visibleLegendTexts).toContain('clade:');
    expect(edMinSnap.visibleLegendTexts).toContain('state (shape):');
    await page.screenshot({ path: resolve(OUT_DIR, 'ui_ml_205_editorial_minimal.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'ml_outbreak_205_editorial_minimal_174mm', {
        exportSvg: true,
        requiredTrackHeaders: [],
      })
    );

    // Trigger top-bar Save .vphy button right beside Export PDF, switch away, then re-load .vphy!
    const saveVphyBtn = page.locator('[data-testid="btn-save-vphy"]');
    await expect(saveVphyBtn).toBeVisible();
    const [vphyDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      saveVphyBtn.click(),
    ]);
    const vphyPath = resolve(OUT_DIR, 'ml_editorial_minimal_roundtrip.vphy');
    await vphyDownload.saveAs(vphyPath);
    expect(existsSync(vphyPath)).toBe(true);

    // Switch to Spotlight Focus preset (highlights focal clade G6 while dimming background)
    await page.click('[data-testid="preset-spotlight-focus"]');
    await waitForIdle(page);
    const spotSnap = await getDebugScene(page);
    expect(spotSnap.spotlightActive).toBe(true);
    expect(spotSnap.spotlightCount).toBeGreaterThan(10);
    expect(spotSnap.visibleTipLabelTexts.length).toBeGreaterThan(0);
    expect(spotSnap.visibleLegendTexts).toContain('Spotlight:');
    await page.screenshot({ path: resolve(OUT_DIR, 'ui_ml_205_spotlight_focus.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'ml_outbreak_205_spotlight_focus_174mm', {
        exportSvg: true,
        requiredTrackHeaders: ['clade', 'state'],
      })
    );

    // Re-upload the saved .vphy and confirm Editorial Minimal v0.5 settings restore verbatim!
    await page.setInputFiles('[data-testid="file-input"]', vphyPath);
    await page.waitForFunction(
      () => {
        const qa = (
          window as unknown as {
            __VIRALPHY_QA__?: { getStateSummary: () => { editorialPreset: string; tipCount: number } };
          }
        ).__VIRALPHY_QA__;
        return (
          document.querySelector('.busy-bar') === null &&
          qa?.getStateSummary().tipCount === 205 &&
          qa?.getStateSummary().editorialPreset === 'editorial-minimal'
        );
      },
      { timeout: 30_000 }
    );
    await waitForIdle(page);
    const restoredSummary = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: {
            getStateSummary: () => {
              editorialPreset: string;
              palette: string;
              branchGeometry: string;
              tipAlignment: string;
              branchColorMode: string;
              spotlightActive: boolean;
            };
          };
        }
      ).__VIRALPHY_QA__.getStateSummary()
    );
    expect(restoredSummary.editorialPreset).toBe('editorial-minimal');
    expect(restoredSummary.palette).toBe('nature-editorial');
    expect(restoredSummary.branchGeometry).toBe('curved');
    expect(restoredSummary.tipAlignment).toBe('at-tips');
    expect(restoredSummary.branchColorMode).toBe('fitch-ancestral');
    expect(restoredSummary.spotlightActive).toBe(false);

    // Restore Surveillance Matrix preset and verify clean switch back
    await page.click('[data-testid="preset-surveillance-matrix"]');
    await waitForIdle(page);
    const matrixSnap = await getDebugScene(page);
    expect(matrixSnap.branchGeometry).toBe('orthogonal');
    expect(matrixSnap.tipAlignment).toBe('aligned');
    expect(matrixSnap.regions.snpHighlighter).not.toBeNull();

    // -----------------------------------------------------------------------
    // 6k. v0.6 Lineage Mutations Preset (Inline Branch Mutation Pills + Top & Bottom Genome Lollipop Strip)
    // -----------------------------------------------------------------------
    await page.click('[data-testid="preset-lineage-mutations"]');
    await waitForIdle(page);
    const linMutSnap = await getDebugScene(page);
    expect(linMutSnap.branchMutationMode).toBe('major-clades');
    expect(linMutSnap.genomeTrackMode).toBe('lollipop-strip');
    expect(linMutSnap.regions.metadataTracks).toBeNull();
    expect(linMutSnap.regions.snpHighlighter).toBeNull();
    expect(linMutSnap.regions.genomeMap).not.toBeNull();
    expect(linMutSnap.mutationPillBoxes.length).toBeGreaterThan(0);
    expect(linMutSnap.lollipopLabelBoxes.length).toBeGreaterThan(0);
    await page.screenshot({ path: resolve(OUT_DIR, 'ui_ml_205_lineage_mutations.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'ml_outbreak_205_lineage_mutations_174mm', {
        exportSvg: true,
        requiredTrackHeaders: [],
      })
    );

    // Verify Bottom Lollipop Anchor placement & zero overlaps, then return to Top
    await page.click('[data-testid="lollipop-pos-bottom"]');
    await waitForIdle(page);
    const linMutBottomSnap = await getDebugScene(page);
    expect(linMutBottomSnap.lollipopLabelBoxes.length).toBeGreaterThan(0);
    assertGeometryInvariants(linMutBottomSnap, 'ml_outbreak_205_lineage_mutations_bottom', []);
    await page.click('[data-testid="lollipop-pos-top"]');
    await waitForIdle(page);

    // -----------------------------------------------------------------------
    // 6l. v0.6 Self-Explanatory Classic Monograph Clade Shading + Support Cutoff + Pin Branch Mutations
    //     + Editable Custom Clade Label + Classic Monograph (Support-by-Weight) + .vphy capture
    // -----------------------------------------------------------------------
    // First apply Classic Monograph with NO custom clade labels: verify transparent auto-wash legend, Shade By picker,
    // Branch Width 'By Support' readout, disabled HPD checkbox (ML tree has no HPD), and live Support Cutoff control!
    await page.click('[data-testid="preset-classic-monograph"]');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="toggle-hpd-bars"]')).toBeDisabled();
    await expect(page.locator('[data-testid="branch-width-readout"]')).toHaveText('By Support');
    await expect(page.locator('[data-testid="branch-width-slider"]')).toBeDisabled();
    await expect(page.locator('[data-testid="leader-lines-at-tips-hint"]')).toHaveText('Not used with At Tips alignment');
    await expect(page.locator('[data-testid="clade-wash-options"]')).toBeVisible();
    await expect(page.locator('[data-testid="clade-wash-column-select"]')).toBeVisible();
    await expect(page.locator('[data-testid="clade-wash-summary"]')).toContainText('monophyletic clades by clade');
    const autoWashMonoSnap = await getDebugScene(page);
    expect(autoWashMonoSnap.visibleLegendTexts).toContain('clade (shaded):');

    // Verify Support Cutoff selector dynamically updates legend thresholds (0.70 -> 0.80 -> 0.70)
    await page.selectOption('[data-testid="support-threshold-select"]', '0.8');
    await waitForIdle(page);
    expect((await getDebugScene(page)).visibleLegendTexts).toContain('<0.80');
    await page.selectOption('[data-testid="support-threshold-select"]', '0.7');
    await waitForIdle(page);

    const pinnedBranchNodeId = await page.evaluate(async () => {
      const qa = (window as unknown as {
        __VIRALPHY_QA__: { selectNode: (nid: number | null, open?: boolean) => void };
      }).__VIRALPHY_QA__;
      const sc = (window as unknown as { __DEBUG_SCENE__: DebugSceneSnapshot }).__DEBUG_SCENE__;
      const tipSet = new Set(sc.tipRows.map((r) => r.nodeIndex));
      let fallback = -1;
      for (let nid = 1; nid < 120; nid++) {
        if (tipSet.has(nid)) continue;
        qa.selectNode(nid, true);
        await new Promise((r) => setTimeout(r, 15));
        const subtext = document.querySelector('[data-testid="clade-subtext-preview"]')?.textContent ?? '';
        const m = subtext.match(/n = (\d+)/);
        const sz = m ? Number(m[1]) : 0;
        if (sz >= 15 && sz <= 80) {
          if (fallback < 0) fallback = nid;
          const synaps = document.querySelectorAll('[data-testid="mut-badge-synapomorphy"]').length;
          if (synaps > 0) return nid;
        }
      }
      return fallback;
    });
    expect(pinnedBranchNodeId).toBeGreaterThan(0);
    await waitForIdle(page);

    await page.click('[data-testid="btn-pin-branch-mutations"]');
    await expect(page.locator('[data-testid="btn-pin-branch-mutations"]')).toContainText('Pinned on Figure');
    await page.fill('[data-testid="input-custom-clade-label"]', '2024–25 Re-emergence Wave');
    const subtextPreview = (await page.locator('[data-testid="clade-subtext-preview"]').textContent()) ?? '';
    expect(subtextPreview).toMatch(/Subtext:\s*n = \d+\s*·/);

    // Close inspector before rendering Classic Monograph proof & verify Custom Clade chips + updated wash summary
    await page.evaluate(() => {
      (window as unknown as { __VIRALPHY_QA__: { selectNode: (nid: number | null, open?: boolean) => void } })
        .__VIRALPHY_QA__.selectNode(null, false);
    });
    await page.click('[data-testid="preset-classic-monograph"]');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="custom-clade-chips"]')).toContainText('2024–25 Re-emergence Wave');
    await expect(page.locator('[data-testid="clade-wash-summary"]')).toContainText('Shading 1 custom clade callout');
    const monoSnap = await getDebugScene(page);
    expect(monoSnap.supportDisplayMode).toBe('branch-weight');
    expect(monoSnap.palette).toBe('monochrome-accent');
    expect(monoSnap.branchGeometry).toBe('orthogonal');
    expect(monoSnap.tipAlignment).toBe('at-tips');
    expect(monoSnap.visibleLegendTexts).toContain('≥0.95');
    expect(monoSnap.visibleLegendTexts).toContain('<0.70');
    expect(
      monoSnap.visibleCladeBracketTexts.some(
        (t) => t.startsWith('2024–25 Re-emergence Wave') && /n = \d+/.test(t)
      ),
      `Expected custom clade bracket with subtext, got: ${JSON.stringify(monoSnap.visibleCladeBracketTexts)}`
    ).toBe(true);
    await page.screenshot({ path: resolve(OUT_DIR, 'ui_ml_205_classic_monograph.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'ml_outbreak_205_classic_monograph_174mm', {
        exportSvg: true,
        requiredTrackHeaders: [],
      })
    );

    // Enable Pinned Branches mutations + v0.7 Panel Tag & Vector Italics alongside Classic Monograph + Custom Clade Label & save .vphy for fresh-context SSIM >= 0.99 check
    await page.selectOption('[data-testid="branch-mutation-mode-select"]', 'pinned');
    await page.fill('[data-testid="input-panel-label"]', 'a');
    await page.click('[data-testid="label-format-toggle"]');
    await page.check('[data-testid="toggle-label-underscores"]');
    await page.check('[data-testid="toggle-label-italic"]');
    await waitForIdle(page);
    const beforeVphyUrl = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: { renderExactPageDataUrl: (dpi?: number) => string | null };
        }
      ).__VIRALPHY_QA__.renderExactPageDataUrl(300)
    );
    expect(beforeVphyUrl).toBeTruthy();
    writeFileSync(
      resolve(OUT_DIR, 'vphy_roundtrip_before.png'),
      Buffer.from(beforeVphyUrl!.replace(/^data:image\/png;base64,/, ''), 'base64')
    );

    const [v06VphyDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      page.click('[data-testid="btn-save-vphy"]'),
    ]);
    const v06VphyPath = resolve(OUT_DIR, 'ml_v06_studio_roundtrip.vphy');
    await v06VphyDownload.saveAs(v06VphyPath);
    expect(existsSync(v06VphyPath)).toBe(true);

    // Clear panel tag & label format before subsequent v0.6 Surveillance/Circular sections
    await page.click('[data-testid="btn-clear-panel-label"]');
    await page.click('[data-testid="btn-reset-label-format"]');
    await page.click('[data-testid="label-format-toggle"]');
    await waitForIdle(page);

    // -----------------------------------------------------------------------
    // 6m. v0.6 Circular Layout with Concentric Vector Metadata Rings + Bottom Legend + SNP Pause & Auto-Restore
    // -----------------------------------------------------------------------
    await page.click('[data-testid="preset-surveillance-matrix"]');
    await waitForIdle(page);
    expect((await getDebugScene(page)).regions.snpHighlighter).not.toBeNull();

    await page.click('[data-testid="layout-circular"]');
    await waitForSceneSpec(page, { layout: 'circular' });
    const circRingsSnap = await getDebugScene(page);
    expect(circRingsSnap.circularRingCount).toBeGreaterThanOrEqual(3);
    expect(circRingsSnap.ringSectorCount).toBeGreaterThan(100);
    expect(circRingsSnap.regions.legend).not.toBeNull();
    expect(circRingsSnap.visibleLegendTexts.length).toBeGreaterThan(0);

    await expect(page.locator('[data-testid="circular-snp-paused-notice"]')).toBeVisible();
    await expect(page.locator('[data-testid="circular-snp-paused-notice"]')).toContainText(
      'Linear SNP matrix paused in Circular view — restored when returning to Rectangular'
    );
    await expect(page.locator('[data-testid="viewport-label-readout"]')).toContainText('labels shown');

    await page.screenshot({ path: resolve(OUT_DIR, 'ui_ml_205_circular_rings.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'ml_outbreak_205_circular_rings_174mm', {
        exportSvg: true,
        requiredTrackHeaders: mlDefaultHeaders,
      })
    );

    // Returning to Rectangular automatically restores SNP matrix without user re-toggling
    await page.click('[data-testid="layout-rectangular"]');
    await waitForSceneSpec(page, { layout: 'rectangular' });
    expect((await getDebugScene(page)).regions.snpHighlighter).not.toBeNull();
    await expect(page.locator('[data-testid="circular-snp-paused-notice"]')).toHaveCount(0);

    // -----------------------------------------------------------------------
    // 6n. v0.6 Audit Ergonomics (Ladderize ↓/↑, Inspect | Reroot, Undo Reroot, Tip Leader Hint,
    //     Copy Caption, Export Newick/NEXUS, & 100% Local Privacy Provenance Popover)
    // -----------------------------------------------------------------------
    await expect(page.locator('[data-testid="btn-ladderize-down"]')).toContainText('Ladderize ↓');
    await expect(page.locator('[data-testid="btn-ladderize-up"]')).toContainText('Ladderize ↑');
    await expect(page.locator('[data-testid="click-mode-inspect"]')).toContainText('Inspect');
    await expect(page.locator('[data-testid="click-mode-reroot"]')).toContainText('Reroot');
    await expect(page.locator('[data-testid="btn-undo-reroot"]')).toBeDisabled();

    await page.click('[data-testid="btn-midpoint-root"]');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="btn-undo-reroot"]')).toBeEnabled();
    const afterMidRootDepth = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { rootHistoryDepth: number } } })
        .__VIRALPHY_QA__.getStateSummary().rootHistoryDepth
    );
    expect(afterMidRootDepth).toBe(1);

    await page.click('[data-testid="btn-undo-reroot"]');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="btn-undo-reroot"]')).toBeDisabled();
    const afterUndoDepth = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { rootHistoryDepth: number } } })
        .__VIRALPHY_QA__.getStateSummary().rootHistoryDepth
    );
    expect(afterUndoDepth).toBe(0);

    // Tip Leader Lines muted hint in Focal Callouts mode
    await page.selectOption('[data-testid="tip-label-mode-select"]', 'focal');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="leader-lines-hint"]')).toHaveText('Always on for Focal Callouts');
    await page.selectOption('[data-testid="tip-label-mode-select"]', 'auto');
    await waitForIdle(page);

    // Copy Caption + Export Newick & BEAST NEXUS downloads
    await page.click('[data-testid="btn-export-more"]');
    await page.click('[data-testid="btn-copy-caption"]');
    const generatedCaption = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getGeneratedCaption: () => string } })
        .__VIRALPHY_QA__.getGeneratedCaption()
    );
    expect(generatedCaption).toContain('205 tips');
    expect(generatedCaption).toContain('substitutions per site');
    expect(generatedCaption).toContain('Nature Editorial');

    const [nwkDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      page.click('[data-testid="btn-export-newick"]'),
    ]);
    const nwkOutPath = resolve(OUT_DIR, 'ml_outbreak_205_export.nwk');
    await nwkDownload.saveAs(nwkOutPath);
    const nwkText = readFileSync(nwkOutPath, 'utf-8').trim();
    expect(nwkText.endsWith(';')).toBe(true);
    expect(nwkText).toContain('SYN_OUT_001');

    await page.click('[data-testid="btn-export-more"]');
    const [nexDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      page.click('[data-testid="btn-export-nexus"]'),
    ]);
    const nexOutPath = resolve(OUT_DIR, 'ml_outbreak_205_export.nexus');
    await nexDownload.saveAs(nexOutPath);
    const nexText = readFileSync(nexOutPath, 'utf-8');
    expect(nexText.startsWith('#NEXUS')).toBe(true);
    expect(nexText).toContain('SYN_OUT_001');

    // Clickable 100% Local Privacy & Provenance Popover
    await page.click('[data-testid="btn-privacy-badge"]');
    const privacyPopover = page.locator('[data-testid="privacy-popover"]');
    await expect(privacyPopover).toBeVisible();
    await expect(privacyPopover).toContainText("connect-src 'none'");
    await expect(privacyPopover).toContainText('Zero browser persistence');
    await expect(privacyPopover).toContainText('.vphy');
    const embedToggle = page.locator('[data-testid="toggle-vphy-embed-data"]');
    await expect(embedToggle).toBeChecked();
    await embedToggle.uncheck();
    await expect(embedToggle).not.toBeChecked();
    await embedToggle.check();
    await expect(embedToggle).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(privacyPopover).toHaveCount(0);

    // -----------------------------------------------------------------------
    // 6o. Dirty Metadata Import Diagnostics & Multi-Load Zero-Bleed Resilience
    // -----------------------------------------------------------------------
    const origMetaLines = readFileSync(resolve(ML_DIR, 'metadata.tsv'), 'utf-8').trimEnd().split('\n');
    const dirtyLines = [origMetaLines[0]!];
    for (let i = 1; i < origMetaLines.length; i++) {
      const line = origMetaLines[i]!;
      if (i === 1) {
        // Trailing spaces + duplicate tip row
        dirtyLines.push(`${line}   `);
        dirtyLines.push(line);
      } else if (i === 2) {
        // Rename tip ID slightly so 1 tree tip becomes unmatched with edit distance 1 suggestion
        dirtyLines.push(line.replace(/^([^\t]+)/, '$1x'));
      } else {
        dirtyLines.push(line);
      }
    }
    const dirtyMetaPath = resolve(OUT_DIR, 'dirty_ml_metadata.tsv');
    writeFileSync(dirtyMetaPath, dirtyLines.join('\n') + '\n', 'utf-8');
    await page.setInputFiles('[data-testid="file-input"]', dirtyMetaPath);
    await waitForIdle(page);

    await expect(page.locator('[data-testid="diag-duplicate-metadata"]')).toBeVisible();
    await expect(page.locator('[data-testid="diag-unmatched-tips"]')).toBeVisible();
    const dirtyDiag = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: {
            getStateSummary: () => { duplicateMetadataCount: number; unmatchedTipCount: number };
          };
        }
      ).__VIRALPHY_QA__.getStateSummary()
    );
    expect(dirtyDiag.duplicateMetadataCount).toBe(1);
    expect(dirtyDiag.unmatchedTipCount).toBe(1);

    // Load a completely different dataset (beast_mcc_80) over styled ml_outbreak_205 -> verify ZERO state bleed!
    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(FIXTURES_DIR, 'beast_mcc_80.nexus'),
      resolve(FIXTURES_DIR, 'beast_mcc_80.tsv'),
    ]);
    await waitForTipCount(page, 80);
    const postReloadSummary = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: {
            getStateSummary: () => {
              pinnedMutationNodeIds: number[];
              customCladeLabels: Record<number, string>;
              collapsedNodeIds: number[];
              spotlightActive: boolean;
              hasAlignment: boolean;
              rootHistoryDepth: number;
              duplicateMetadataCount: number;
            };
          };
        }
      ).__VIRALPHY_QA__.getStateSummary()
    );
    expect(postReloadSummary.pinnedMutationNodeIds).toEqual([]);
    expect(postReloadSummary.customCladeLabels).toEqual({});
    expect(postReloadSummary.collapsedNodeIds).toEqual([]);
    expect(postReloadSummary.spotlightActive).toBe(false);
    expect(postReloadSummary.hasAlignment).toBe(false);
    expect(postReloadSummary.rootHistoryDepth).toBe(0);
    expect(postReloadSummary.duplicateMetadataCount).toBe(0);

    // -----------------------------------------------------------------------
    // 6p. True Fresh-Browser-Context .vphy Round-Trip Parity (SSIM >= 0.99 verified in compare_ssim.py)
    // -----------------------------------------------------------------------
    const freshCtx = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      deviceScaleFactor: 2,
      acceptDownloads: true,
    });
    const freshPage = await freshCtx.newPage();
    freshPage.on('request', (req) => {
      const url = req.url();
      const allowed =
        url.startsWith('http://127.0.0.1:4173') ||
        url.startsWith('http://localhost:4173') ||
        url.startsWith('data:') ||
        url.startsWith('blob:');
      if (!allowed) externalRequests.push(`[freshCtx] ${req.method()} ${url}`);
    });
    freshPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[freshCtx] ${msg.text()}`);
    });
    freshPage.on('pageerror', (err) => {
      pageErrors.push(`[freshCtx] ${err.message}`);
    });

    await freshPage.goto('/', { waitUntil: 'networkidle' });
    await freshPage.waitForSelector('.workbench-root[data-fonts-ready="true"]', { timeout: 20_000 });
    await waitForIdle(freshPage);
    await freshPage.setInputFiles('[data-testid="file-input"]', v06VphyPath);
    await freshPage.waitForFunction(
      () => {
        const qa = (
          window as unknown as {
            __VIRALPHY_QA__?: {
              getStateSummary: () => { tipCount: number; supportDisplayMode: string };
            };
          }
        ).__VIRALPHY_QA__;
        return (
          document.querySelector('.busy-bar') === null &&
          qa?.getStateSummary().tipCount === 205 &&
          qa?.getStateSummary().supportDisplayMode === 'branch-weight'
        );
      },
      { timeout: 30_000 }
    );
    await waitForIdle(freshPage);

    const freshState = await freshPage.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: {
            getStateSummary: () => {
              supportDisplayMode: string;
              branchMutationMode: string;
              pinnedMutationNodeIds: number[];
              customCladeLabels: Record<number, string>;
              palette: string;
              panelLabel: string | null;
              tipLabelItalic: boolean;
            };
            renderExactPageDataUrl: (dpi?: number) => string | null;
          };
        }
      ).__VIRALPHY_QA__;
      return {
        summary: qa.getStateSummary(),
        dataUrl: qa.renderExactPageDataUrl(300),
      };
    });
    expect(freshState.summary.supportDisplayMode).toBe('branch-weight');
    expect(freshState.summary.branchMutationMode).toBe('pinned');
    expect(freshState.summary.pinnedMutationNodeIds).toEqual([pinnedBranchNodeId]);
    expect(Object.values(freshState.summary.customCladeLabels)).toContain('2024–25 Re-emergence Wave');
    expect(freshState.summary.palette).toBe('monochrome-accent');
    expect(freshState.summary.panelLabel).toBe('a');
    expect(freshState.summary.tipLabelItalic).toBe(true);
    expect(freshState.dataUrl).toBeTruthy();
    writeFileSync(
      resolve(OUT_DIR, 'vphy_roundtrip_after.png'),
      Buffer.from(freshState.dataUrl!.replace(/^data:image\/png;base64,/, ''), 'base64')
    );
    await freshCtx.close();

    // -----------------------------------------------------------------------
    // 7. v0.7 Virology Workbench E2E & Publication Proof Suite
    // -----------------------------------------------------------------------
    // 7a. Wildlife Paramyxo Circular layout: 100% verbatim tip names (0 ellipsis), ring reorder & custom category color
    await page.click('[data-testid="demo-accordion-toggle"]');
    await page.click('[data-testid="demo-wildlife-paramyxo"]');
    await waitForTipCount(page, 27);
    await page.click('[data-testid="layout-circular"]');
    await waitForSceneSpec(page, { layout: 'circular' });

    const paramyxoCircSnap = await getDebugScene(page);
    expect(paramyxoCircSnap.visibleTipLabelTexts).toHaveLength(27);
    expect(
      paramyxoCircSnap.visibleTipLabelTexts.filter((t) => t.includes('…')),
      `Expected 0 truncated tip labels in 27-tip Paramyxo Circular layout, got: ${JSON.stringify(paramyxoCircSnap.visibleTipLabelTexts.filter((t) => t.includes('…')))}`
    ).toHaveLength(0);

    // Reorder a metadata ring and apply a custom category color override
    const trackOrderBefore = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { trackOrder: string[] } } })
        .__VIRALPHY_QA__.getStateSummary().trackOrder
    );
    if (trackOrderBefore.length >= 2) {
      const secondCol = trackOrderBefore[1]!;
      await page.click(`[data-testid="track-up-${secondCol}"]`);
      await waitForIdle(page);
      const trackOrderAfter = await page.evaluate(() =>
        (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { trackOrder: string[] } } })
          .__VIRALPHY_QA__.getStateSummary().trackOrder
      );
      expect(trackOrderAfter[0]).toBe(secondCol);
      // Restore order for clean proof
      await page.click(`[data-testid="track-down-${secondCol}"]`);
      await waitForIdle(page);
    }

    await page.click('[data-testid="track-colors-host_order"]');
    await expect(page.locator('[data-testid="color-override-panel-host_order"]')).toBeVisible();
    await page.click('[data-testid="swatch-host_order-C85A32"]');
    await waitForIdle(page);
    await page.click('[data-testid="reset-colors-host_order"]');
    await waitForIdle(page);
    await page.click('[data-testid="track-colors-host_order"]');

    exportRecords.push(
      await captureAndExportPdf(page, 'demo2_wildlife_paramyxo_circular_v07_174mm', {
        exportSvg: true,
        requiredTrackHeaders: ['genus', 'host_order', 'aa_identity_pct'],
      })
    );

    // 7b. Recombinant Viral Genome: Multi-tier clustered ORF1a lollipop strip + Reference Numbering
    await page.click('[data-testid="demo-recomb-viral"]');
    await waitForTipCount(page, 24);
    await page.click('[data-testid="preset-lineage-mutations"]');
    await waitForIdle(page);

    const recombLolliSnap = await getDebugScene(page);
    expect(recombLolliSnap.genomeTrackMode).toBe('lollipop-strip');
    expect(recombLolliSnap.lollipopLabelBoxes.length).toBeGreaterThanOrEqual(4);
    const lolliTiers = new Set(recombLolliSnap.lollipopLabelBoxes.map((b) => Math.round(b.bbox.minY)));
    expect(lolliTiers.size).toBeGreaterThanOrEqual(2);

    // Switch Site Numbering to a reference tip and verify caption discloses reference numbering
    const firstRefOption = await page.evaluate(() => {
      const sel = document.querySelector('[data-testid="select-reference-tip"]') as HTMLSelectElement | null;
      return sel && sel.options.length > 1 ? sel.options[1]!.value : '';
    });
    expect(firstRefOption).toBeTruthy();
    await page.selectOption('[data-testid="select-reference-tip"]', firstRefOption);
    await waitForIdle(page);
    const refCaption = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getGeneratedCaption: () => string } })
        .__VIRALPHY_QA__.getGeneratedCaption()
    );
    expect(refCaption).toContain(firstRefOption);
    await page.selectOption('[data-testid="select-reference-tip"]', '');
    await waitForIdle(page);

    exportRecords.push(
      await captureAndExportPdf(page, 'demo3_recomb_multitier_lollipops_174mm', {
        exportSvg: true,
        requiredTrackHeaders: [],
      })
    );

    // 7c. Non-Destructive Focus Subtree ("Panel B") + Return to Full Tree + Temporal Prune Outliers + Unified Undo
    await page.click('[data-testid="demo-outbreak-beast"]');
    await waitForTipCount(page, 28);
    await expect(page.locator('[data-testid="temporal-panel"]')).toBeVisible();
    await expect(page.locator('[data-testid="btn-prune-outliers"]')).toBeVisible();

    await page.click('[data-testid="btn-prune-outliers"]');
    await waitForIdle(page);
    const afterPruneTips = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { tipCount: number; rootHistoryDepth: number } } })
        .__VIRALPHY_QA__.getStateSummary()
    );
    expect(afterPruneTips.tipCount).toBeLessThan(28);
    expect(afterPruneTips.rootHistoryDepth).toBe(1);

    // 1-click Unified Undo restores all 28 tips cleanly
    await page.click('[data-testid="btn-undo-reroot"]');
    await waitForTipCount(page, 28);

    // Select an internal clade -> Focus Subtree -> verify floating banner & caption -> Return to Full Tree
    const internalForSubtree = await page.evaluate(() => {
      const sc = (window as unknown as { __DEBUG_SCENE__: DebugSceneSnapshot }).__DEBUG_SCENE__;
      const tipSet = new Set(sc.tipRows.map((r) => r.nodeIndex));
      for (let nid = 1; nid < 40; nid++) {
        if (!tipSet.has(nid)) return nid;
      }
      return -1;
    });
    expect(internalForSubtree).toBeGreaterThan(0);
    await page.evaluate((nid) => {
      (window as unknown as { __VIRALPHY_QA__: { selectNode: (id: number | null, open?: boolean) => void } })
        .__VIRALPHY_QA__.selectNode(nid, true);
    }, internalForSubtree);
    await expect(page.locator('[data-testid="btn-extract-subtree"]')).toBeVisible();
    await page.click('[data-testid="btn-extract-subtree"]');
    await waitForIdle(page);

    await expect(page.locator('[data-testid="subtree-banner"]')).toBeVisible();
    const subState = await page.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: {
            getStateSummary: () => { tipCount: number; isSubtreeView: boolean; fullTreeTipCount: number | null };
            getGeneratedCaption: () => string;
          };
        }
      ).__VIRALPHY_QA__;
      return { summary: qa.getStateSummary(), caption: qa.getGeneratedCaption() };
    });
    expect(subState.summary.isSubtreeView).toBe(true);
    expect(subState.summary.fullTreeTipCount).toBe(28);
    expect(subState.summary.tipCount).toBeLessThan(28);
    expect(subState.summary.tipCount).toBeGreaterThanOrEqual(2);
    expect(subState.caption).toContain('from a 28-tip phylogeny');

    await page.click('[data-testid="btn-return-full-tree"]');
    await waitForTipCount(page, 28);
    await expect(page.locator('[data-testid="subtree-banner"]')).toHaveCount(0);

    // 7d. IQ-TREE Dual Support (.treefile) + Protein-Only (.faa) + Vector Italics + Pipe Split + Panel Tag 'a' + Long-Branch Break (//)
    const iqTreeFile = resolve(OUT_DIR, 'iqtree_rdrp.treefile');
    const iqProtFile = resolve(OUT_DIR, 'iqtree_rdrp.faa');
    const iqMetaFile = resolve(OUT_DIR, 'iqtree_rdrp.tsv');
    writeFileSync(
      iqTreeFile,
      '(((Alpha_VIC_01|EPI_101|2024:0.014,Alpha_NSW_02|EPI_102|2024:0.016)95.4/98:0.028,(Alpha_QLD_03|EPI_103|2024:0.013,Alpha_SA_04|EPI_104|2024:0.015)84.2/96:0.022)99.1/100:0.036,((Beta_WA_05|EPI_105|2024:0.019,Beta_NT_06|EPI_106|2024:0.018)76.0/92:0.024,(Beta_TAS_07|EPI_107|2024:0.015,Beta_ACT_08|EPI_108|2024:0.017)62.0/58:0.020)88.5/95:0.032,Outgroup_Bat_09|EPI_000|2019:0.420);\n',
      'utf-8'
    );
    const protBase =
      'MKDEVLQPFWYRGHNSTCAVILMKDEVLQPFWYRGHNSTCAVILMKDEVLQPFWYRGHNSTCAVILMKDEVLQPFWYRGHNSTCAVIL';
    const mutProt = (edits: Array<[number, string]>) => {
      const a = protBase.split('');
      for (const [p, aa] of edits) a[p - 1] = aa;
      return a.join('');
    };
    writeFileSync(
      iqProtFile,
      [
        `>Alpha_VIC_01|EPI_101|2024\n${mutProt([[8, 'L'], [24, 'K'], [52, 'V']])}`,
        `>Alpha_NSW_02|EPI_102|2024\n${mutProt([[8, 'L'], [24, 'K'], [52, 'V']])}`,
        `>Alpha_QLD_03|EPI_103|2024\n${mutProt([[8, 'L'], [24, 'K'], [60, 'D']])}`,
        `>Alpha_SA_04|EPI_104|2024\n${mutProt([[8, 'L'], [24, 'K'], [60, 'D']])}`,
        `>Beta_WA_05|EPI_105|2024\n${mutProt([[14, 'R'], [38, 'E']])}`,
        `>Beta_NT_06|EPI_106|2024\n${mutProt([[14, 'R'], [38, 'E']])}`,
        `>Beta_TAS_07|EPI_107|2024\n${mutProt([[14, 'R'], [71, 'I']])}`,
        `>Beta_ACT_08|EPI_108|2024\n${mutProt([[14, 'R'], [71, 'I']])}`,
        `>Outgroup_Bat_09|EPI_000|2019\n${protBase}`,
      ].join('\n') + '\n',
      'utf-8'
    );
    writeFileSync(
      iqMetaFile,
      [
        'taxon\tclade\thost',
        'Alpha_VIC_01|EPI_101|2024\tAlpha\tHuman',
        'Alpha_NSW_02|EPI_102|2024\tAlpha\tHuman',
        'Alpha_QLD_03|EPI_103|2024\tAlpha\tHuman',
        'Alpha_SA_04|EPI_104|2024\tAlpha\tHuman',
        'Beta_WA_05|EPI_105|2024\tBeta\tSwine',
        'Beta_NT_06|EPI_106|2024\tBeta\tSwine',
        'Beta_TAS_07|EPI_107|2024\tBeta\tSwine',
        'Beta_ACT_08|EPI_108|2024\tBeta\tSwine',
        'Outgroup_Bat_09|EPI_000|2019\tOutgroup\tBat',
      ].join('\n') + '\n',
      'utf-8'
    );

    await page.setInputFiles('[data-testid="file-input"]', [iqTreeFile, iqProtFile, iqMetaFile]);
    await waitForTipCount(page, 9);

    await expect(page.locator('[data-testid="protein-alphabet-badge"]')).toBeVisible();
    await expect(page.locator('[data-testid="dual-support-hint"]')).toBeVisible();

    await page.selectOption('[data-testid="journal-preset-select"]', 'double-column');
    await page.selectOption('[data-testid="support-display-select"]', 'numerals-only');
    await page.selectOption('[data-testid="branch-mutation-mode-select"]', 'major-clades');
    await page.selectOption('[data-testid="genome-track-mode-select"]', 'lollipop-strip');
    await page.check('[data-testid="toggle-compress-long-branches"]');
    await page.fill('[data-testid="input-panel-label"]', 'a');
    await page.click('[data-testid="label-format-toggle"]');
    await page.check('[data-testid="toggle-label-underscores"]');
    await page.check('[data-testid="toggle-label-italic"]');
    await page.selectOption('[data-testid="select-label-delimiter"]', '|');
    await waitForIdle(page);

    await expect(page.locator('[data-testid="long-branch-readout"]')).toContainText('Broken 1 extreme outlier branch');
    await expect(page.locator('[data-testid="label-format-preview"]')).toContainText('Alpha VIC 01');

    const v07Summary = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: {
            getStateSummary: () => {
              supportType: string;
              alignmentAlphabet: string | null;
              truncatedBranchCount: number;
              panelLabel: string | null;
              tipLabelItalic: boolean;
            };
          };
        }
      ).__VIRALPHY_QA__.getStateSummary()
    );
    expect(v07Summary.supportType).toBe('sh-alrt-ufboot');
    expect(v07Summary.alignmentAlphabet).toBe('aa');
    expect(v07Summary.truncatedBranchCount).toBe(1);
    expect(v07Summary.panelLabel).toBe('a');
    expect(v07Summary.tipLabelItalic).toBe(true);

    await page.screenshot({ path: resolve(OUT_DIR, 'ui_v07_iqtree_protein_workbench.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'v07_iqtree_protein_panel_a_174mm', {
        exportSvg: true,
        requiredTrackHeaders: ['clade', 'host'],
      })
    );

    // -----------------------------------------------------------------------
    // 8. v0.8 Integrity, Focused .vphy v2 Round-Trip, Scoped Counts, Study Isolates & Journal Profiles
    // -----------------------------------------------------------------------
    const FIX_V08_A = resolve(REPO_ROOT, 'qa/fixtures/v08_spotlight_identity_12');
    const FIX_V08_C = resolve(REPO_ROOT, 'qa/fixtures/v08_dense_205_stress');

    // 8a. Fixture A: Spotlight Callout-Attached Cells (default) vs Full-Context Tracks & Study Isolates BoldItalic
    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(FIX_V08_A, 'tree.nwk'),
      resolve(FIX_V08_A, 'metadata.tsv'),
    ]);
    await waitForTipCount(page, 12);

    await page.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: {
            updateViewState: (patch: Record<string, unknown>) => void;
          };
        }
      ).__VIRALPHY_QA__;
      qa.updateViewState({
        journalPreset: 'custom',
        widthMm: 174,
        heightMm: 58,
        tipLabelFormat: { displayColumn: 'display' },
        spotlight: { mode: 'metadata', column: 'group', values: ['focal'] },
        spotlightTrackLayout: 'callout-cells',
        tipNodeShapeBy: 'shape',
        tracks: [
          { column: 'state', visible: true, kind: 'categorical' },
          { column: 'shape', visible: true, kind: 'categorical' },
        ],
      });
    });
    await waitForIdle(page);

    const v08CalloutSnap = await getDebugScene(page);
    expect(v08CalloutSnap.spotlightActive).toBe(true);
    expect(v08CalloutSnap.spotlightTrackLayout).toBe('callout-cells');
    expect(v08CalloutSnap.trackRows).toHaveLength(0);
    expect(v08CalloutSnap.spotlightCallouts).toHaveLength(6);
    expect(v08CalloutSnap.spotlightCallouts.map((c) => c.tipId)).toEqual([
      'T04',
      'T05',
      'T06',
      'T07',
      'T08',
      'T09',
    ]);
    // Duplicate 'Shared' on T06/T07 MUST keep distinct tipId-matched state/shape cells; T08 shape missing; all cells aligned <= 0.5 pt
    const c6 = v08CalloutSnap.spotlightCallouts.find((c) => c.tipId === 'T06')!;
    const c7 = v08CalloutSnap.spotlightCallouts.find((c) => c.tipId === 'T07')!;
    const c8 = v08CalloutSnap.spotlightCallouts.find((c) => c.tipId === 'T08')!;
    expect(c6.displayLabel).toBe('Shared');
    expect(c7.displayLabel).toBe('Shared');
    expect(c6.cells[0]!.fill).not.toBe(c7.cells[0]!.fill);
    expect(c8.cells.find((cl) => cl.column === 'shape')?.isMissing).toBe(true);
    for (const c of v08CalloutSnap.spotlightCallouts) {
      for (const cell of c.cells) {
        expect(Math.abs(cell.centerY - c.labelCenterY)).toBeLessThanOrEqual(0.5);
      }
    }
    await page.screenshot({ path: resolve(OUT_DIR, 'ui_v08_spotlight_callout_cells.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'v08_spotlight_identity_callout_cells', {
        exportSvg: true,
        requiredTrackHeaders: ['state', 'shape'],
      })
    );

    // Toggle to Full context tracks: strips sit immediately adjacent to tree BEFORE displaced outer labels
    await page.click('[data-testid="spotlight-layout-full-context"]');
    await waitForIdle(page);
    const v08FullCtxSnap = await getDebugScene(page);
    expect(v08FullCtxSnap.spotlightTrackLayout).toBe('full-context');
    expect(v08FullCtxSnap.trackRows).toHaveLength(24);
    expect(new Set(v08FullCtxSnap.trackRows.map((r) => r.tipName)).size).toBe(12);
    expect(v08FullCtxSnap.regions.metadataTracks).not.toBeNull();
    const fullCtxTrackMaxX = v08FullCtxSnap.regions.metadataTracks!.maxX;
    for (const lb of v08FullCtxSnap.tipLabelBoxes) {
      expect(lb.bbox.minX).toBeGreaterThan(fullCtxTrackMaxX);
    }
    exportRecords.push(
      await captureAndExportPdf(page, 'v08_spotlight_identity_full_context', {
        exportSvg: true,
        requiredTrackHeaders: ['state', 'shape'],
      })
    );

    // Study Isolates preset + explicit study=yes + Italic + Keep suffix upright => BoldItalic embedded TrueType!
    await page.click('[data-testid="preset-study-isolates"]');
    await page.selectOption('[data-testid="select-study-isolates-mode"]', 'metadata');
    await page.selectOption('[data-testid="select-study-isolates-column"]', 'study');
    await page.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: { updateViewState: (patch: Record<string, unknown>) => void };
        }
      ).__VIRALPHY_QA__;
      qa.updateViewState({
        journalPreset: 'double-column',
        widthMm: 174,
        heightMm: 110,
        studyIsolates: { mode: 'metadata', column: 'study', values: ['yes'] },
        tipLabelFormat: { displayColumn: 'display', italic: true, appendColumn: 'state', keepSuffixUpright: true },
      });
    });
    await waitForIdle(page);
    await expect(page.locator('[data-testid="study-isolates-count"]')).toContainText('6 bold study isolates');
    exportRecords.push(
      await captureAndExportPdf(page, 'v08_study_isolates_bold_italic', {
        exportSvg: true,
        requiredTrackHeaders: [],
      })
    );

    // 8b. Fixture A: Focus T06-T09 -> verify 4/4 matched -> Data-Scope Disclosure & Style Template -> Fresh-Context Cold Reload (SSIM >= 0.999) + Return to Full Tree -> Drop T08 -> 3/4 matched!
    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(FIX_V08_A, 'tree.nwk'),
      resolve(FIX_V08_A, 'metadata.tsv'),
    ]);
    await waitForTipCount(page, 12);

    // Locate clade node for {T06, T07, T08, T09} and extract focused subtree
    const clade69Id = await page.evaluate(() => {
      const sc = (window as unknown as { __DEBUG_SCENE__: DebugSceneSnapshot }).__DEBUG_SCENE__;
      const tipSet = new Set(sc.tipRows.map((r) => r.nodeIndex));
      const t05Idx = sc.tipRows.find((r) => r.tipName === 'T05')!.nodeIndex;
      const t06Idx = sc.tipRows.find((r) => r.tipName === 'T06')!.nodeIndex;
      // In preorder for (((T01,T02),T03),(((T04,T05),((T06,T07),(T08,T09))),(T10,(T11,T12)))),
      // the first internal node right after T05 before T06 is the clade root of ((T06,T07),(T08,T09))!
      for (let nid = t05Idx + 1; nid < t06Idx; nid++) {
        if (!tipSet.has(nid)) return nid;
      }
      return -1;
    });
    expect(clade69Id).toBeGreaterThan(0);
    await page.evaluate(async (nid) => {
      await (
        window as unknown as {
          __VIRALPHY_QA__: { extractCladeSubtree: (id: number) => Promise<void> };
        }
      ).__VIRALPHY_QA__.extractCladeSubtree(nid);
    }, clade69Id);
    await waitForTipCount(page, 4);
    await waitForIdle(page);

    // Scoped counts MUST read 4/4 matched + secondary source line 12/12!
    await expect(page.locator('[data-testid="active-matched-badge"]')).toContainText('4/4 matched');
    await expect(page.locator('[data-testid="source-scope-subline"]')).toContainText('12/12 source tips matched');
    await expect(page.locator('[data-testid="metadata-matched-count"]')).toHaveText('4/4');

    const v08SubBeforeUrl = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: { renderExactPageDataUrl: (dpi?: number) => string | null };
        }
      ).__VIRALPHY_QA__.renderExactPageDataUrl(300)
    );
    expect(v08SubBeforeUrl).toBeTruthy();
    writeFileSync(
      resolve(OUT_DIR, 'vphy_v08_subtree_before.png'),
      Buffer.from(v08SubBeforeUrl!.replace(/^data:image\/png;base64,/, ''), 'base64')
    );

    // Clicking Save .vphy from a focused view MUST open the Data-Scope Disclosure popover!
    await page.click('[data-testid="btn-save-vphy"]');
    await expect(page.locator('[data-testid="vphy-scope-disclosure"]')).toBeVisible();
    await expect(page.locator('[data-testid="vphy-scope-disclosure"]')).toContainText('4');
    await expect(page.locator('[data-testid="vphy-scope-disclosure"]')).toContainText('12');

    // Verify Style Template Only strips all raw sequences, topology, and identifying tip IDs
    const [tplDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      page.click('[data-testid="btn-vphy-style-template"]'),
    ]);
    const tplPath = resolve(OUT_DIR, 'v08_style_template.vphy');
    await tplDownload.saveAs(tplPath);
    const tplRaw = readFileSync(tplPath, 'utf-8');
    expect(tplRaw).toContain('"mode": "style-template"');
    expect(tplRaw).not.toContain('T06');
    expect(tplRaw).not.toContain('T08');
    expect(tplRaw).not.toContain('"embeddedData"');

    // Now confirm Save Full Bundle (.vphy v2)
    await page.click('[data-testid="btn-save-vphy"]');
    await expect(page.locator('[data-testid="vphy-scope-disclosure"]')).toBeVisible();
    const [v08SubVphyDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      page.click('[data-testid="btn-vphy-confirm-full"]'),
    ]);
    const v08SubVphyPath = resolve(OUT_DIR, 'v08_focused_subtree.vphy');
    await v08SubVphyDownload.saveAs(v08SubVphyPath);

    // Cold-reload v08_focused_subtree.vphy in a fresh browser context -> verify identical 4 tips, order, SSIM >= 0.999, & Return to Full Tree!
    const freshV08Ctx = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      deviceScaleFactor: 2,
      acceptDownloads: true,
    });
    const freshV08Page = await freshV08Ctx.newPage();
    freshV08Page.on('request', (req) => {
      const url = req.url();
      const allowed =
        url.startsWith('http://127.0.0.1:4173') ||
        url.startsWith('http://localhost:4173') ||
        url.startsWith('data:') ||
        url.startsWith('blob:');
      if (!allowed) externalRequests.push(`[freshV08Ctx] ${req.method()} ${url}`);
    });
    freshV08Page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[freshV08Ctx] ${msg.text()}`);
    });
    freshV08Page.on('pageerror', (err) => {
      pageErrors.push(`[freshV08Ctx] ${err.message}`);
    });

    await freshV08Page.goto('/', { waitUntil: 'networkidle' });
    await freshV08Page.waitForSelector('.workbench-root[data-fonts-ready="true"]', { timeout: 20_000 });
    await waitForIdle(freshV08Page);
    await freshV08Page.setInputFiles('[data-testid="file-input"]', v08SubVphyPath);
    await waitForTipCount(freshV08Page, 4);
    await waitForIdle(freshV08Page);

    const restoredSubSnap = await getDebugScene(freshV08Page);
    expect(restoredSubSnap.tipRows.map((r) => r.tipName)).toEqual(['T06', 'T07', 'T08', 'T09']);
    await expect(freshV08Page.locator('[data-testid="active-matched-badge"]')).toContainText('4/4 matched');
    await expect(freshV08Page.locator('[data-testid="subtree-banner"]')).toBeVisible();

    const v08SubAfterUrl = await freshV08Page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: { renderExactPageDataUrl: (dpi?: number) => string | null };
        }
      ).__VIRALPHY_QA__.renderExactPageDataUrl(300)
    );
    expect(v08SubAfterUrl).toBeTruthy();
    writeFileSync(
      resolve(OUT_DIR, 'vphy_v08_subtree_after.png'),
      Buffer.from(v08SubAfterUrl!.replace(/^data:image\/png;base64,/, ''), 'base64')
    );

    // Return to Full Tree MUST still restore all 12 source tips after cold reload!
    await freshV08Page.click('[data-testid="btn-return-full-tree"]');
    await waitForTipCount(freshV08Page, 12);
    await expect(freshV08Page.locator('[data-testid="subtree-banner"]')).toHaveCount(0);
    await freshV08Ctx.close();

    // Hot-reload Fixture A metadata with T08 dropped while focused on T06..T09 -> active badge MUST read 3/4 matched!
    const metaDropT08Path = resolve(OUT_DIR, 'fixA_drop_T08.tsv');
    const origFixAMeta = readFileSync(resolve(FIX_V08_A, 'metadata.tsv'), 'utf-8');
    writeFileSync(
      metaDropT08Path,
      origFixAMeta
        .split('\n')
        .filter((l) => !l.startsWith('T08\t'))
        .join('\n'),
      'utf-8'
    );
    await page.setInputFiles('[data-testid="file-input"]', metaDropT08Path);
    await waitForIdle(page);
    await expect(page.locator('[data-testid="active-matched-badge"]')).toContainText('3/4 matched');
    await expect(page.locator('[data-testid="metadata-matched-count"]')).toHaveText('3/4');

    // 8c. Fixture C (205-tip stress): Journal Profile Switching, Fit-Feasibility, Preflight & Zero SENTINEL_EXCLUDED_999 Export Leakage
    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(FIX_V08_C, 'tree.nwk'),
      resolve(FIX_V08_C, 'metadata.tsv'),
    ]);
    await waitForTipCount(page, 205);

    const colorsBeforeJournal = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: { getSourceCategoryColors: () => Record<string, Record<string, string>> };
        }
      ).__VIRALPHY_QA__.getSourceCategoryColors()
    );

    // Select Nature (Main Figure) -> compact preview appears -> Apply suggested sizes
    await page.selectOption('[data-testid="select-journal-profile"]', 'nature-main');
    await expect(page.locator('[data-testid="journal-preview-popover"]')).toBeVisible();
    await expect(page.locator('[data-testid="link-journal-guide"]')).toHaveAttribute('href', /nature\.com/);
    await page.click('[data-testid="btn-journal-apply-sizes"]');
    await waitForIdle(page);

    // Open Export popover -> Fit-Feasibility advisory + Preflight checklist + Copy Alt Text
    await page.click('[data-testid="btn-export-more"]');
    await expect(page.locator('[data-testid="fit-feasibility-advisory"]')).toBeVisible();
    await expect(page.locator('[data-testid="fit-feasibility-advisory"]')).toContainText('205 labels');
    await expect(page.locator('[data-testid="preflight-panel"]')).toBeVisible();
    await expect(page.locator('[data-testid="preflight-checklist"]')).toBeVisible();
    await page.click('[data-testid="btn-copy-alt-text"]');
    await page.click('[data-testid="btn-export-more"]');

    // Switch nature-main -> nature-comms (Keep settings) -> stroke < 1 pt advisory without mutating tips/colours
    await page.selectOption('[data-testid="select-journal-profile"]', 'nature-comms');
    await expect(page.locator('[data-testid="journal-preview-popover"]')).toBeVisible();
    await page.click('[data-testid="btn-journal-keep-settings"]');
    await waitForIdle(page);
    const commsCheck = await page.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: {
            getPreflightReport: () => { checks: Array<{ id: string; status: string }> } | null;
            getStateSummary: () => { tipCount: number };
            getSourceCategoryColors: () => Record<string, Record<string, string>>;
          };
        }
      ).__VIRALPHY_QA__;
      return {
        tipCount: qa.getStateSummary().tipCount,
        strokeStatus: qa.getPreflightReport()?.checks.find((c) => c.id === 'stroke-pt')?.status,
        colors: qa.getSourceCategoryColors(),
      };
    });
    expect(commsCheck.tipCount).toBe(205);
    expect(commsCheck.strokeStatus).toBe('advisory');
    expect(commsCheck.colors).toEqual(colorsBeforeJournal);

    // Switch nature-comms -> nature-micro (Keep settings) -> flags 183 mm > 180 mm width requirement!
    await page.selectOption('[data-testid="select-journal-profile"]', 'nature-micro');
    await expect(page.locator('[data-testid="journal-preview-popover"]')).toBeVisible();
    await page.click('[data-testid="btn-journal-keep-settings"]');
    await waitForIdle(page);
    const microWidthStatus = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: {
            getPreflightReport: () => { checks: Array<{ id: string; status: string }> } | null;
          };
        }
      ).__VIRALPHY_QA__
        .getPreflightReport()
        ?.checks.find((c) => c.id === 'width-range')?.status
    );
    expect(microWidthStatus).toBe('failed');

    // Return to Generic cleanly
    await page.selectOption('[data-testid="select-journal-profile"]', 'generic');
    await waitForIdle(page);

    // Focus the 37-tip focal clade (excluding SENTINEL_EXCLUDED_999) and export Clean Figure PDF + SVG
    const focal37NodeId = await page.evaluate(() => {
      const sc = (window as unknown as { __DEBUG_SCENE__: DebugSceneSnapshot }).__DEBUG_SCENE__;
      const tipSet = new Set(sc.tipRows.map((r) => r.nodeIndex));
      const s080Idx = sc.tipRows.find((r) => r.tipName === 'S080')!.nodeIndex;
      const s081Idx = sc.tipRows.find((r) => r.tipName === 'S081')!.nodeIndex;
      // Right after S080 in preorder sits the parent clade of S081..S117 (and possibly its grandparent); pick internal node right before S081's left chain
      const candidates: number[] = [];
      for (let nid = s080Idx + 1; nid < s081Idx; nid++) {
        if (!tipSet.has(nid)) candidates.push(nid);
      }
      // The clade containing strictly S081..S117 is the second internal node if grandparent wraps (focal, (gamma, delta)),
      // verify by checking S118 index boundary cleanly — simplest: extract candidate with 37 tips via Tree!
      return candidates;
    });
    let extracted37 = false;
    for (const cand of focal37NodeId) {
      await page.evaluate(async (nid) => {
        await (
          window as unknown as {
            __VIRALPHY_QA__: { extractCladeSubtree: (id: number) => Promise<void> };
          }
        ).__VIRALPHY_QA__.extractCladeSubtree(nid);
      }, cand);
      await waitForIdle(page);
      const tc = await page.evaluate(() =>
        (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { tipCount: number } } })
          .__VIRALPHY_QA__.getStateSummary().tipCount
      );
      if (tc === 37) {
        extracted37 = true;
        break;
      }
      await page.click('[data-testid="btn-return-full-tree"]');
      await waitForTipCount(page, 205);
    }
    expect(extracted37).toBe(true);

    // Export Clean Figure PDF + SVG and assert SENTINEL_EXCLUDED_999 & SENTINEL_CAT_999 appear ZERO times in SVG!
    exportRecords.push(
      await captureAndExportPdf(page, 'v08_focused_subtree_clean', {
        exportSvg: true,
        requiredTrackHeaders: ['clade', 'state'],
      })
    );
    const cleanSvgContent = readFileSync(resolve(OUT_DIR, 'v08_focused_subtree_clean.svg'), 'utf-8');
    expect(cleanSvgContent).not.toContain('SENTINEL_EXCLUDED_999');
    expect(cleanSvgContent).not.toContain('SENTINEL_CAT_999');

    // -----------------------------------------------------------------------
    // 9. v0.9 Multi-Panel Overview+Inset, Strip LZW TIFF 6.0, Separate-Panel .zip,
    //    CVD Proofing, 12-Title Journal UI, Supplementary Atlas & True Offline Proof
    // -----------------------------------------------------------------------
    const EXTRA_OUT_DIR = resolve(OUT_DIR, 'extra');
    const OFFLINE_OUT_DIR = resolve(OUT_DIR, 'offline');
    mkdirSync(EXTRA_OUT_DIR, { recursive: true });
    mkdirSync(OFFLINE_OUT_DIR, { recursive: true });

    // 9a. Automatic Inset Suggestion -> Composite Overview + Inset (183 × 170 mm Nature layout on 205-tip stress)
    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(FIX_V08_C, 'tree.nwk'),
      resolve(FIX_V08_C, 'metadata.tsv'),
    ]);
    await waitForTipCount(page, 205);

    await page.selectOption('[data-testid="select-journal-profile"]', 'nature-main');
    await expect(page.locator('[data-testid="journal-preview-popover"]')).toBeVisible();
    await page.click('[data-testid="btn-journal-apply-sizes"]');
    await waitForIdle(page);

    // Enable Spotlight on the dense 37-tip focal clade -> Automatic Inset Suggestion pill MUST appear!
    await page.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: { updateViewState: (patch: Record<string, unknown>) => void };
        }
      ).__VIRALPHY_QA__;
      qa.updateViewState({
        journalPreset: 'custom',
        widthMm: 183,
        heightMm: 140,
        spotlight: { mode: 'metadata', column: 'clade', values: ['Focal'] },
        tracks: [
          { column: 'clade', visible: true, kind: 'categorical' },
          { column: 'state', visible: true, kind: 'categorical' },
        ],
      });
    });
    await waitForIdle(page);

    await expect(page.locator('[data-testid="inset-suggestion-pill"]')).toBeVisible();
    await page.click('[data-testid="btn-accept-inset-suggestion"]');
    await waitForIdle(page);

    // Configure exact 183 × 170 mm Nature Overview + Inset proof with lowercase bold upright 'a, b'
    await page.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: {
            updateViewState: (patch: Record<string, unknown>) => void;
            updateMultiPanel: (patch: Record<string, unknown>) => void;
          };
        }
      ).__VIRALPHY_QA__;
      qa.updateViewState({
        journalPreset: 'custom',
        widthMm: 183,
        heightMm: 170,
        spotlight: { mode: 'off', column: null, values: [] },
        tracks: [
          { column: 'clade', visible: true, kind: 'categorical' },
          { column: 'state', visible: true, kind: 'categorical' },
        ],
      });
      qa.updateMultiPanel({
        orientation: 'side-by-side',
        splitRatio: 0.38,
        panelLetterStyle: 'lowercase',
        focalLabel: 'λ-Focal',
        insetShowTracks: true,
        insetShowMutations: false,
      });
    });
    await waitForIdle(page);

    const mpState = await page.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: {
            getStateSummary: () => {
              multiPanelActive: boolean;
              multiPanelOrientation: string | null;
              multiPanelPanelBTips: number;
              multiPanelIndependentScales: boolean;
            };
            getGeneratedCaption: () => string;
          };
        }
      ).__VIRALPHY_QA__;
      return { summary: qa.getStateSummary(), caption: qa.getGeneratedCaption() };
    });
    expect(mpState.summary.multiPanelActive).toBe(true);
    expect(mpState.summary.multiPanelOrientation).toBe('side-by-side');
    expect(mpState.summary.multiPanelPanelBTips).toBe(37);
    expect(mpState.summary.multiPanelIndependentScales).toBe(true);
    expect(mpState.caption).toContain('Panel a');
    expect(mpState.caption).toContain('Panel b');
    expect(mpState.caption).toContain('independent scale bar');

    await page.screenshot({ path: resolve(OUT_DIR, 'ui_v09_overview_inset_nature.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'v09_overview_inset_nature_183mm', {
        exportSvg: true,
        requiredTrackHeaders: ['clade', 'state'],
      })
    );

    // Cold-reload .vphy v2 multi-panel round-trip (SSIM >= 0.999 verified in compare_ssim.py)
    const v09MpBeforeUrl = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: { renderExactPageDataUrl: (dpi?: number) => string | null };
        }
      ).__VIRALPHY_QA__.renderExactPageDataUrl(300)
    );
    expect(v09MpBeforeUrl).toBeTruthy();
    writeFileSync(
      resolve(OUT_DIR, 'vphy_v09_multipanel_before.png'),
      Buffer.from(v09MpBeforeUrl!.replace(/^data:image\/png;base64,/, ''), 'base64')
    );

    const [v09VphyDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      page.click('[data-testid="btn-save-vphy"]'),
    ]);
    const v09VphyPath = resolve(OUT_DIR, 'v09_overview_inset.vphy');
    await v09VphyDownload.saveAs(v09VphyPath);

    const freshV09Ctx = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      deviceScaleFactor: 2,
      acceptDownloads: true,
    });
    const freshV09Page = await freshV09Ctx.newPage();
    freshV09Page.on('request', (req) => {
      const url = req.url();
      const allowed =
        url.startsWith('http://127.0.0.1:4173') ||
        url.startsWith('http://localhost:4173') ||
        url.startsWith('data:') ||
        url.startsWith('blob:');
      if (!allowed) externalRequests.push(`[freshV09Ctx] ${req.method()} ${url}`);
    });
    freshV09Page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[freshV09Ctx] ${msg.text()}`);
    });
    freshV09Page.on('pageerror', (err) => {
      pageErrors.push(`[freshV09Ctx] ${err.message}`);
    });
    await freshV09Page.goto('/', { waitUntil: 'networkidle' });
    await freshV09Page.waitForSelector('.workbench-root[data-fonts-ready="true"]', { timeout: 20_000 });
    await waitForIdle(freshV09Page);
    await freshV09Page.setInputFiles('[data-testid="file-input"]', v09VphyPath);
    await waitForTipCount(freshV09Page, 205);
    await waitForIdle(freshV09Page);

    const restoredMpState = await freshV09Page.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: {
            getStateSummary: () => {
              multiPanelActive: boolean;
              multiPanelPanelBTips: number;
              multiPanelIndependentScales: boolean;
            };
            getGeneratedCaption: () => string;
          };
        }
      ).__VIRALPHY_QA__;
      return { summary: qa.getStateSummary(), caption: qa.getGeneratedCaption() };
    });
    expect(restoredMpState.summary.multiPanelActive).toBe(true);
    expect(restoredMpState.summary.multiPanelPanelBTips).toBe(37);
    expect(restoredMpState.summary.multiPanelIndependentScales).toBe(true);
    expect(restoredMpState.caption).toBe(mpState.caption);

    const v09MpAfterUrl = await freshV09Page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: { renderExactPageDataUrl: (dpi?: number) => string | null };
        }
      ).__VIRALPHY_QA__.renderExactPageDataUrl(300)
    );
    expect(v09MpAfterUrl).toBeTruthy();
    writeFileSync(
      resolve(OUT_DIR, 'vphy_v09_multipanel_after.png'),
      Buffer.from(v09MpAfterUrl!.replace(/^data:image\/png;base64,/, ''), 'base64')
    );
    await freshV09Ctx.close();

    // 9b. J10: EID Separate-Panels .zip Export (auto-suggested packaging for EID)
    await page.selectOption('[data-testid="select-journal-profile"]', 'eid');
    await expect(page.locator('[data-testid="journal-preview-popover"]')).toBeVisible();
    await page.click('[data-testid="btn-journal-keep-settings"]');
    await waitForIdle(page);

    const eidPkgMode = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { packagingMode: string } } })
        .__VIRALPHY_QA__.getStateSummary().packagingMode
    );
    expect(eidPkgMode).toBe('separate-zip');

    const [eidZipDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.click('[data-testid="btn-export-pdf"]'),
    ]);
    expect(eidZipDownload.suggestedFilename()).toMatch(/\.zip$/);
    const eidZipPath = resolve(OUT_DIR, 'v09_eid_separate_panels.zip');
    await eidZipDownload.saveAs(eidZipPath);
    expect(existsSync(eidZipPath)).toBe(true);

    // 9c. Real Browser Strip-Based Lossless LZW TIFF (300 DPI RGB, 300 DPI Greyscale, 600 DPI RGB)
    //     + J19 Vector-vs-TIFF Visual Parity on PLOS Pathogens
    await page.evaluate(() => {
      (window as unknown as { __VIRALPHY_QA__: { disableOverviewInset: () => void } })
        .__VIRALPHY_QA__.disableOverviewInset();
    });
    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(FIX_V08_A, 'tree.nwk'),
      resolve(FIX_V08_A, 'metadata.tsv'),
    ]);
    await waitForTipCount(page, 12);

    await page.selectOption('[data-testid="select-journal-profile"]', 'plos-pathogens');
    await expect(page.locator('[data-testid="journal-preview-popover"]')).toBeVisible();
    await page.click('[data-testid="btn-journal-apply-sizes"]');
    await waitForIdle(page);

    await page.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: {
            updateViewState: (patch: Record<string, unknown>) => void;
            setExportPackaging: (patch: Record<string, unknown>) => void;
          };
        }
      ).__VIRALPHY_QA__;
      qa.updateViewState({
        journalPreset: 'custom',
        widthMm: 132,
        heightMm: 110,
        tipFontPtOverride: 8,
        keyFontPtOverride: 8,
        tipNodeColorBy: 'state',
        tipNodeShapeBy: 'shape',
        tracks: [
          { column: 'state', visible: true, kind: 'categorical' },
          { column: 'shape', visible: true, kind: 'categorical' },
        ],
      });
      qa.setExportPackaging({ mode: 'composite', figureNumber: 1 });
    });
    await waitForIdle(page);

    // Export matching vector PDF + SVG + 300 DPI Canvas PNG for direct J19 PDF-vs-TIFF SSIM >= 0.95 parity
    exportRecords.push(
      await captureAndExportPdf(page, 'v09_plos_300dpi_rgb', {
        exportSvg: true,
        requiredTrackHeaders: ['state', 'shape'],
      })
    );

    // Open Export popover and trigger real browser strip-based LZW TIFF downloads!
    await page.click('[data-testid="btn-export-more"]');
    await expect(page.locator('[data-testid="tiff-export-section"]')).toBeVisible();
    await page.click('[data-testid="tiff-dpi-300"]');
    await page.click('[data-testid="tiff-mode-rgb"]');
    const [tiff300RgbDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 45_000 }),
      page.click('[data-testid="btn-export-tiff"]'),
    ]);
    // Verify clean alphanumeric basename with no spaces for PLOS (e.g., Fig1.tif)
    expect(tiff300RgbDl.suggestedFilename()).toMatch(/^[A-Za-z0-9_.-]+\.tif$/);
    expect(tiff300RgbDl.suggestedFilename()).not.toContain(' ');
    await tiff300RgbDl.saveAs(resolve(OUT_DIR, 'v09_plos_300dpi_rgb.tif'));
    await waitForIdle(page);

    const plosPreflight = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: {
            getPreflightReport: () => { checks: Array<{ id: string; status: string }> } | null;
          };
        }
      ).__VIRALPHY_QA__.getPreflightReport()
    );
    expect(plosPreflight?.checks.find((c) => c.id === 'delivery-policy')?.status).toBe('passed');
    expect(plosPreflight?.checks.find((c) => c.id === 'raster-pixel-bounds')?.status).toBe('passed');
    expect(plosPreflight?.checks.find((c) => c.id === 'max-file-size-mb')?.status).toBe('passed');

    // 300 DPI 8-bit Greyscale LZW TIFF
    await page.click('[data-testid="tiff-mode-greyscale"]');
    const [tiff300GreyDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 45_000 }),
      page.click('[data-testid="btn-export-tiff"]'),
    ]);
    await tiff300GreyDl.saveAs(resolve(OUT_DIR, 'v09_plos_300dpi_grey.tif'));
    await waitForIdle(page);

    // 600 DPI 8-bit RGB LZW TIFF (strip-based low-memory render)
    await page.click('[data-testid="tiff-dpi-600"]');
    await page.click('[data-testid="tiff-mode-rgb"]');
    const [tiff600RgbDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.click('[data-testid="btn-export-tiff"]'),
    ]);
    await tiff600RgbDl.saveAs(resolve(OUT_DIR, 'v09_plos_600dpi_rgb.tif'));
    await waitForIdle(page);

    // Close export popover
    await page.click('[data-testid="btn-export-more"]');

    // 9d. Colour-Vision / Greyscale Proofing + Science SC1/SC2 + EMBO Caption Budget + Supplementary Atlas
    await page.selectOption('[data-testid="select-proofing-mode"]', 'deuteranopia');
    await expect(page.locator('[data-testid="proofing-active-banner"]')).toBeVisible();
    const canvasFilterDeut = await page
      .locator('[data-testid="tree-canvas"]')
      .evaluate((el) => (el as HTMLElement).style.filter);
    expect(canvasFilterDeut).toContain('viralphy-proofing-deuteranopia');

    await page.selectOption('[data-testid="select-proofing-mode"]', 'greyscale');
    await expect(page.locator('[data-testid="proofing-active-banner"]')).toContainText('Greyscale');
    await page.click('[data-testid="btn-proofing-exit"]');
    await expect(page.locator('[data-testid="proofing-active-banner"]')).toHaveCount(0);

    // Science dual layout source: unresolved until user explicitly selects SC1 or SC2
    await page.selectOption('[data-testid="select-journal-profile"]', 'science');
    await expect(page.locator('[data-testid="journal-preview-popover"]')).toBeVisible();
    await page.click('[data-testid="btn-journal-keep-settings"]');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="select-journal-layout-source"]')).toBeVisible();
    const sciBefore = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: {
            getPreflightReport: () => { checks: Array<{ id: string; status: string }> } | null;
          };
        }
      ).__VIRALPHY_QA__
        .getPreflightReport()
        ?.checks.find((c) => c.id === 'width-preset')?.status
    );
    expect(sciBefore).toBe('needs-review');

    await page.selectOption('[data-testid="select-journal-layout-source"]', 'sc2');
    await waitForIdle(page);
    const sciAfter = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: {
            getPreflightReport: () => { checks: Array<{ id: string; status: string }> } | null;
          };
        }
      ).__VIRALPHY_QA__
        .getPreflightReport()
        ?.checks.find((c) => c.id === 'width-preset')?.status
    );
    expect(sciAfter).toBe('passed');

    // EMBO Journal + caption line budget + One-Click Supplementary Atlas (without mutating main figure size!)
    await page.selectOption('[data-testid="select-journal-profile"]', 'embo');
    await expect(page.locator('[data-testid="journal-preview-popover"]')).toBeVisible();
    await page.click('[data-testid="btn-journal-apply-sizes"]');
    await waitForIdle(page);

    const dimsBeforeAtlas = await getDebugScene(page);
    await page.click('[data-testid="btn-export-more"]');
    await expect(page.locator('[data-testid="input-embo-caption-lines"]')).toBeVisible();
    await page.fill('[data-testid="input-embo-caption-lines"]', '5');
    await waitForIdle(page);

    const [atlasDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.click('[data-testid="btn-export-supplementary-atlas"]'),
    ]);
    await atlasDownload.saveAs(resolve(EXTRA_OUT_DIR, 'v09_supplementary_atlas.pdf'));
    await waitForIdle(page);
    const dimsAfterAtlas = await getDebugScene(page);
    expect(dimsAfterAtlas.widthMm).toBe(dimsBeforeAtlas.widthMm);
    expect(dimsAfterAtlas.heightMm).toBe(dimsBeforeAtlas.heightMm);

    // 9e. True Offline Execution Proof (context.setOffline(true) after initial load)
    const offlineCtx = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      deviceScaleFactor: 2,
      acceptDownloads: true,
    });
    const offlinePage = await offlineCtx.newPage();
    const offlineFailedRequests: string[] = [];
    const offlineExternalRequests: string[] = [];
    const offlineConsoleErrors: string[] = [];
    const offlinePageErrors: string[] = [];

    offlinePage.on('requestfailed', (req) => {
      offlineFailedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
    });
    offlinePage.on('request', (req) => {
      const url = req.url();
      const allowed =
        url.startsWith('http://127.0.0.1:4173') ||
        url.startsWith('http://localhost:4173') ||
        url.startsWith('data:') ||
        url.startsWith('blob:');
      if (!allowed) offlineExternalRequests.push(`${req.method()} ${url}`);
    });
    offlinePage.on('console', (msg) => {
      if (msg.type() === 'error') offlineConsoleErrors.push(msg.text());
    });
    offlinePage.on('pageerror', (err) => {
      offlinePageErrors.push(err.message);
    });

    await offlinePage.goto('/', { waitUntil: 'networkidle' });
    await offlinePage.waitForSelector('.workbench-root[data-fonts-ready="true"]', { timeout: 20_000 });
    await waitForIdle(offlinePage);

    // Cut network completely! Every subsequent operation MUST execute 100% locally.
    await offlineCtx.setOffline(true);

    // Offline multi-file import
    await offlinePage.setInputFiles('[data-testid="file-input"]', [
      resolve(FIX_V08_A, 'tree.nwk'),
      resolve(FIX_V08_A, 'metadata.tsv'),
    ]);
    await waitForTipCount(offlinePage, 12);

    // Offline Overview + Inset
    await offlinePage.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: {
            enableOverviewInset: (opts?: Record<string, unknown>) => void;
            updateViewState: (patch: Record<string, unknown>) => void;
          };
        }
      ).__VIRALPHY_QA__;
      qa.updateViewState({
        journalPreset: 'custom',
        widthMm: 174,
        heightMm: 100,
        tracks: [{ column: 'state', visible: true, kind: 'categorical' }],
      });
      qa.enableOverviewInset({
        cladeTipIds: ['T06', 'T07', 'T08', 'T09'],
        focalLabel: 'Focal',
        orientation: 'side-by-side',
      });
    });
    await waitForIdle(offlinePage);

    // Offline .vphy save & reload
    const [offVphyDl] = await Promise.all([
      offlinePage.waitForEvent('download', { timeout: 20_000 }),
      offlinePage.click('[data-testid="btn-save-vphy"]'),
    ]);
    const offVphyPath = resolve(OFFLINE_OUT_DIR, 'offline_roundtrip.vphy');
    await offVphyDl.saveAs(offVphyPath);
    await offlinePage.setInputFiles('[data-testid="file-input"]', offVphyPath);
    await waitForTipCount(offlinePage, 12);
    await waitForIdle(offlinePage);

    const offRestoredMp = await offlinePage.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getStateSummary: () => { multiPanelActive: boolean } } })
        .__VIRALPHY_QA__.getStateSummary().multiPanelActive
    );
    expect(offRestoredMp).toBe(true);

    // Offline Composite PDF export
    const [offPdfDl] = await Promise.all([
      offlinePage.waitForEvent('download', { timeout: 30_000 }),
      offlinePage.click('[data-testid="btn-export-pdf"]'),
    ]);
    const offPdfPath = resolve(OFFLINE_OUT_DIR, 'offline_composite.pdf');
    await offPdfDl.saveAs(offPdfPath);
    expect(readFileSync(offPdfPath).subarray(0, 4).toString('ascii')).toBe('%PDF');

    // Offline 300 DPI LZW TIFF export
    await offlinePage.click('[data-testid="btn-export-more"]');
    const [offTiffDl] = await Promise.all([
      offlinePage.waitForEvent('download', { timeout: 45_000 }),
      offlinePage.click('[data-testid="btn-export-tiff"]'),
    ]);
    const offTiffPath = resolve(OFFLINE_OUT_DIR, 'offline_300dpi.tif');
    await offTiffDl.saveAs(offTiffPath);
    const offTiffHdr = readFileSync(offTiffPath).subarray(0, 4);
    expect(offTiffHdr[0]).toBe(0x49); // 'I'
    expect(offTiffHdr[1]).toBe(0x49); // 'I'
    expect(offTiffHdr[2]).toBe(42);
    expect(offTiffHdr[3]).toBe(0);

    // Offline Separate-Panels .zip export
    await offlinePage.click('[data-testid="pkg-separate-zip"]');
    const [offZipDl] = await Promise.all([
      offlinePage.waitForEvent('download', { timeout: 30_000 }),
      offlinePage.click('[data-testid="btn-export-pdf"]'),
    ]);
    const offZipPath = resolve(OFFLINE_OUT_DIR, 'offline_separate_panels.zip');
    await offZipDl.saveAs(offZipPath);
    const offZipHdr = readFileSync(offZipPath).subarray(0, 4);
    expect(offZipHdr[0]).toBe(0x50); // 'P'
    expect(offZipHdr[1]).toBe(0x4b); // 'K'
    expect(offZipHdr[2]).toBe(0x03);
    expect(offZipHdr[3]).toBe(0x04);

    expect(offlineFailedRequests, `Offline failed requests: ${offlineFailedRequests.join(', ')}`).toEqual([]);
    expect(offlineExternalRequests, `Offline external requests: ${offlineExternalRequests.join(', ')}`).toEqual([]);
    expect(offlineConsoleErrors, `Offline console errors: ${offlineConsoleErrors.join('; ')}`).toEqual([]);
    expect(offlinePageErrors, `Offline page errors: ${offlinePageErrors.join('; ')}`).toEqual([]);
    await offlineCtx.close();

    // 9f. Dense Overlapping Recombination Display Modes (Regions -> Dots -> Density) on synthetic 30kb viral fixture
    const denseRecombTsv = resolve(OUT_DIR, 'synthetic_dense_recomb_16.tsv');
    writeFileSync(
      denseRecombTsv,
      [
        'id\tstart\tend\tmajor_parent\tminor_parent\trecombinant\tpvalue\tmethod',
        'R01\t14100\t21400\tClade_A\tClade_C\tSynRec_01\t1.2e-18\tRDP5',
        'R02\t14350\t25300\tClade_A\tClade_B\tSynRec_02\t2.4e-16\tRDP5',
        'R03\t14600\t29200\tClade_B\tClade_C\tSynRec_03\t5.1e-15\tGARD',
        'R04\t15200\t21520\tClade_A\tUnknown (Clade_C)\tSynRec_04\t8.8e-12\tRDP5',
        'R05\t17800\t25450\tClade_A\tClade_B\tSynRec_05\t3.1e-11\tRDP5',
        'R06\t20600\t25200\tClade_C\tClade_A\tSynRec_06\t4.7e-10\tGARD',
        'R07\t20850\t25550\tClade_A\tClade_C\tSynRec_07\t9.2e-10\tRDP5',
        'R08\t21100\t28900\tClade_B\tUnknown\tSynRec_08\t1.5e-08\tRDP5',
        'R09\t21250\t25380\tClade_A\tClade_C\tSynRec_09\t2.2e-08\tRDP5',
        'R10\t21480\t26100\tClade_A\tClade_B\tSynRec_10\t3.9e-08\tRDP5',
        'R11\t21560\t25420\tClade_B\tClade_C\tSynRec_11\t6.4e-08\tGARD',
        'R12\t22900\t27900\tClade_A\tClade_C\tSynRec_12\t1.1e-07\tRDP5',
        'R13\t23100\t29400\tClade_C\tClade_B\tSynRec_13\t2.8e-07\tRDP5',
        'R14\t24900\t28850\tClade_A\tClade_C\tSynRec_14\t4.5e-07\tRDP5',
        'R15\t25310\t29150\tClade_B\tClade_A\tSynRec_15\t7.3e-07\tRDP5',
        'R16\t25460\t29500\tClade_A\tClade_B\tSynRec_16\t9.6e-07\tGARD',
      ].join('\n') + '\n',
      'utf-8'
    );
    await page.selectOption('[data-testid="select-journal-profile"]', 'generic');
    await waitForIdle(page);
    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(FIXTURES_DIR, 'recomb_viral_30kb/tree.nwk'),
      resolve(FIXTURES_DIR, 'recomb_viral_30kb/metadata.tsv'),
      resolve(FIXTURES_DIR, 'recomb_viral_30kb/alignment.fasta'),
      resolve(FIXTURES_DIR, 'recomb_viral_30kb/genome.gff3'),
      denseRecombTsv,
    ]);
    await waitForTipCount(page, 40);
    await page.evaluate(() => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: { updateViewState: (patch: Record<string, unknown>) => void };
        }
      ).__VIRALPHY_QA__;
      qa.updateViewState({
        journalPreset: 'double-column',
        widthMm: 174,
        heightMm: 130,
        genomeTrackMode: 'lollipop-strip',
        lollipopPosition: 'top',
        showRecombination: true,
        recombinationStyle: 'intervals',
      });
    });
    await waitForIdle(page);

    // Dense overlap hint MUST appear automatically in Regions mode!
    await expect(page.locator('[data-testid="recomb-overlap-hint"]')).toBeVisible();

    // Switch to Breakpoint Dots mode via real UI button
    await page.click('[data-testid="recomb-style-breakpoints"]');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="recomb-overlap-hint"]')).toHaveCount(0);
    const bpCaption = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getGeneratedCaption: () => string } })
        .__VIRALPHY_QA__.getGeneratedCaption()
    );
    expect(bpCaption).toContain('stacked markers');
    exportRecords.push(
      await captureAndExportPdf(page, 'v09_recomb_breakpoints_dots_174mm', {
        exportSvg: true,
        requiredTrackHeaders: ['clade', 'host', 'location', 'recombinant'],
      })
    );

    // Switch to Breakpoint Density Curve + Rug mode via real UI button
    await page.click('[data-testid="recomb-style-density"]');
    await waitForIdle(page);
    const densCaption = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getGeneratedCaption: () => string } })
        .__VIRALPHY_QA__.getGeneratedCaption()
    );
    expect(densCaption).toContain('Gaussian kernel profile');
    await page.screenshot({ path: resolve(OUT_DIR, 'ui_v09_recomb_density.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'v09_recomb_breakpoint_density_174mm', {
        exportSvg: true,
        requiredTrackHeaders: ['clade', 'host', 'location', 'recombinant'],
      })
    );

    // -----------------------------------------------------------------------
    // 9g. v0.9 Decoupled Genome Tracks, Dense SNP Density/Dots/Stratification,
    //     Clickable Gene-Summary Chips, Recombination Swimlanes, Short-ORF
    //     Callouts, Coordinate Auto-Detection & Outgroup-Crop Polarization Warning
    // -----------------------------------------------------------------------
    const recombOrigMetaLines = readFileSync(resolve(FIXTURES_DIR, 'recomb_viral_30kb/metadata.tsv'), 'utf-8')
      .trim()
      .split(/\r?\n/);
    const synthMetaWithCoordsPath = resolve(OUT_DIR, 'extra/synthetic_coords_meta.tsv');
    const coordRows: string[] = [`${recombOrigMetaLines[0]}\tcoordinates\tlatitude\tlongitude`];
    const tipNames40: string[] = [];
    const cladeATipSet = new Set<string>();
    const cladeBTipSet = new Set<string>();
    for (let i = 1; i < recombOrigMetaLines.length; i++) {
      const cols = recombOrigMetaLines[i]!.split('\t');
      const tName = cols[0]!;
      const clade = cols[1]!;
      tipNames40.push(tName);
      if (clade === 'Clade_A') cladeATipSet.add(tName);
      if (clade === 'Clade_B') cladeBTipSet.add(tName);
      const lat = -(16 + (i % 22) * 0.95);
      const lon = 144 + (i % 11) * 0.85;
      const dms = `${Math.abs(lat).toFixed(2)}°S, ${lon.toFixed(2)}°E`;
      coordRows.push(`${recombOrigMetaLines[i]}\t${dms}\t${lat.toFixed(3)}\t${lon.toFixed(3)}`);
    }
    writeFileSync(synthMetaWithCoordsPath, coordRows.join('\n') + '\n', 'utf-8');

    const synth11OrfGffPath = resolve(OUT_DIR, 'extra/synthetic_11orf_cov.gff3');
    writeFileSync(
      synth11OrfGffPath,
      [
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
      ].join('\n') + '\n',
      'utf-8'
    );

    // Deterministic synthetic 29.9 kb alignment with ~165 clade-defining non-synonymous mutations across 6 genes
    const synthGenomeLen = 29900;
    const baseGenome = new Array<string>(synthGenomeLen);
    for (let i = 0; i < synthGenomeLen; i++) {
      const mod = i % 3;
      baseGenome[i] = mod === 0 ? 'G' : mod === 1 ? 'C' : 'A';
    }
    const seqMap = new Map<string, string[]>();
    for (const nm of tipNames40) seqMap.set(nm, [...baseGenome]);
    const injectSynMuts = (start1: number, end1: number, count: number, tips: Set<string>, alt: string) => {
      const totalCodons = Math.floor((end1 - start1) / 3);
      const stepCodons = Math.max(1, Math.floor(totalCodons / (count + 1)));
      for (let k = 1; k <= count; k++) {
        const site1 = start1 + k * stepCodons * 3;
        if (site1 + 2 > end1) break;
        for (const nm of tips) {
          const arr = seqMap.get(nm);
          if (arr) arr[site1 - 1] = alt;
        }
      }
    };
    injectSynMuts(266, 13468, 65, cladeATipSet, 'T');   // ORF1a
    injectSynMuts(13468, 21555, 30, cladeATipSet, 'T'); // ORF1b
    injectSynMuts(21563, 25384, 38, cladeATipSet, 'T'); // S
    injectSynMuts(25393, 26220, 12, cladeBTipSet, 'C'); // NS3
    injectSynMuts(26523, 27191, 9, cladeBTipSet, 'C');  // M
    injectSynMuts(28274, 29533, 14, cladeATipSet, 'T'); // N
    const synthDenseFastaPath = resolve(OUT_DIR, 'extra/synthetic_dense_11orf.fasta');
    writeFileSync(
      synthDenseFastaPath,
      tipNames40.map((nm) => `>${nm}\n${seqMap.get(nm)!.join('')}`).join('\n') + '\n',
      'utf-8'
    );

    await page.setInputFiles('[data-testid="file-input"]', [
      resolve(FIXTURES_DIR, 'recomb_viral_30kb/tree.nwk'),
      synthMetaWithCoordsPath,
      synthDenseFastaPath,
      synth11OrfGffPath,
      denseRecombTsv,
    ]);
    await waitForTipCount(page, 40);

    // 1. Automatic lat/lon coordinate column detection: coord badges visible & auto-disabled by default!
    await expect(page.locator('[data-testid="track-coord-badge-coordinates"]')).toBeVisible();
    await expect(page.locator('[data-testid="track-coord-badge-latitude"]')).toBeVisible();
    await expect(page.locator('[data-testid="track-coord-badge-longitude"]')).toBeVisible();
    await expect(page.locator('[data-testid="track-toggle-coordinates"]')).not.toBeChecked();
    await expect(page.locator('[data-testid="track-toggle-latitude"]')).not.toBeChecked();
    await expect(page.locator('[data-testid="track-toggle-longitude"]')).not.toBeChecked();
    await expect(page.locator('[data-testid="track-toggle-clade"]')).toBeChecked();

    // 2. Switch to Genome Strip -> verify dense mutation hint, gene-summary chips, Density + Swimlanes!
    await page.selectOption('[data-testid="genome-track-mode-select"]', 'lollipop-strip');
    await waitForIdle(page);
    await page.evaluate(() => {
      (
        window as unknown as {
          __VIRALPHY_QA__: { updateViewState: (patch: Record<string, unknown>) => void };
        }
      ).__VIRALPHY_QA__.updateViewState({
        journalPreset: 'double-column',
        widthMm: 174,
        heightMm: 155,
        lollipopPosition: 'top',
        showGenomeMap: true,
        showGenomeMutations: true,
        showRecombination: true,
        recombinationStyle: 'intervals',
      });
    });
    await waitForIdle(page);

    await expect(page.locator('[data-testid="mut-dense-hint"]')).toBeVisible();
    await expect(page.locator('[data-testid="gene-filter-chips"]')).toBeVisible();
    await expect(page.locator('[data-testid="gene-filter-chip-S"]')).toBeVisible();

    // Switch Mutation View -> Density and Recomb View -> Lanes (swimlanes) via real UI buttons
    await page.click('[data-testid="mut-style-density"]');
    await waitForIdle(page);
    await page.click('[data-testid="recomb-style-swimlanes"]');
    await waitForIdle(page);

    const densSwimSummary = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: {
            getStateSummary: () => {
              genomeMutationStyle: string;
              recombinationStyle: string;
              totalQualifyingStripMutations: number;
              displayedStripMutations: number;
              geneMutationCounts: Array<{ gene: string; count: number }>;
            };
          };
        }
      ).__VIRALPHY_QA__.getStateSummary()
    );
    expect(densSwimSummary.genomeMutationStyle).toBe('density');
    expect(densSwimSummary.recombinationStyle).toBe('swimlanes');
    expect(densSwimSummary.totalQualifyingStripMutations).toBeGreaterThanOrEqual(120);
    expect(densSwimSummary.displayedStripMutations).toBe(densSwimSummary.totalQualifyingStripMutations);
    expect(densSwimSummary.geneMutationCounts.map((g) => g.gene)).toEqual(
      expect.arrayContaining(['ORF1a', 'ORF1b', 'S', 'N'])
    );
    const densAxisTexts = await page.evaluate(() =>
      ((window as unknown as { __DEBUG_SCENE__?: { visibleAxisTexts?: string[] } }).__DEBUG_SCENE__?.visibleAxisTexts ?? [])
    );
    expect(densAxisTexts).toContain('Genome Map, Mutation Density & Recombination');
    // No redundant second 'Recombination' sub-header when stacked!
    expect(densAxisTexts).not.toContain('Recombination');
    expect(densAxisTexts.some((t) => t.includes('12/16 recomb'))).toBe(true);

    await page.screenshot({ path: resolve(OUT_DIR, 'ui_v09_mutations_density_swimlanes.png') });
    exportRecords.push(
      await captureAndExportPdf(page, 'v09_mutations_density_recomb_swimlanes_174mm', {
        exportSvg: true,
        requiredTrackHeaders: ['clade', 'host', 'location', 'recombinant'],
      })
    );

    // 2b. Colour branches by clade + colour Recombination swimlanes by Donor (minor parent) + exercise label modes!
    await page.selectOption('[data-testid="color-branches-select"]', 'clade');
    await waitForIdle(page);
    await page.selectOption('[data-testid="recomb-color-by"]', 'minor-parent');
    await waitForIdle(page);
    await expect(page.locator('[data-testid="recomb-color-column"]')).toBeVisible();
    await expect(page.locator('[data-testid="recomb-color-summary"]')).toContainText(
      'Matched 15/16 donors → clade (1 proxy dashed) · 1 unmatched grey'
    );

    // Switch label mode -> Event ID, then Donor, then Auto (smart fit)
    await page.selectOption('[data-testid="recomb-label-mode"]', 'event');
    await waitForIdle(page);
    await page.selectOption('[data-testid="recomb-label-mode"]', 'donor');
    await waitForIdle(page);
    await page.selectOption('[data-testid="recomb-label-mode"]', 'auto');
    await waitForIdle(page);

    const donorCaption = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getGeneratedCaption: () => string } })
        .__VIRALPHY_QA__.getGeneratedCaption()
    );
    expect(donorCaption).toContain('coloured by minor (donor) parent clade matching the phylogeny');

    // Export donor-colored swimlane proof (300 DPI PDF + SVG audit!)
    exportRecords.push(
      await captureAndExportPdf(page, 'v09_recomb_donor_colored_lanes_174mm', {
        exportSvg: true,
        requiredTrackHeaders: ['clade', 'host', 'location', 'recombinant'],
      })
    );

    // Verify rich interactive hover bubble appears when hovering a recombination swimlane bar
    const recombBarScreenPt = await page.evaluate(() => {
      const sc = (
        window as unknown as {
          __DEBUG_SCENE__?: {
            widthPt: number;
            heightPt: number;
            treeAndTrackBoxes?: Array<{ id: string; bbox: { minX: number; minY: number; maxX: number; maxY: number } }>;
          };
        }
      ).__DEBUG_SCENE__;
      const canvas = document.querySelector('canvas');
      if (!sc || !canvas || !sc.treeAndTrackBoxes) return null;
      const bar = sc.treeAndTrackBoxes.find((b) => b.id.startsWith('lollipop-recomb-lane-0-'));
      if (!bar) return null;
      const rect = canvas.getBoundingClientRect();
      const pad = 24;
      const scale = Math.min((rect.width - pad * 2) / sc.widthPt, (rect.height - pad * 2) / sc.heightPt);
      const offsetX = (rect.width - sc.widthPt * scale) / 2;
      const offsetY = (rect.height - sc.heightPt * scale) / 2;
      const cx = (bar.bbox.minX + bar.bbox.maxX) / 2;
      const cy = (bar.bbox.minY + bar.bbox.maxY) / 2;
      return { x: rect.left + offsetX + cx * scale, y: rect.top + offsetY + cy * scale };
    });
    if (recombBarScreenPt) {
      await page.mouse.move(recombBarScreenPt.x, recombBarScreenPt.y);
      await expect(page.locator('[data-testid="hover-tooltip"]')).toBeVisible({ timeout: 4000 });
      const tipText = await page.locator('[data-testid="hover-tooltip"]').innerText();
      expect(tipText).toContain('Region:');
      expect(tipText).toContain('Donor (minor):');
      expect(tipText).toContain('Major parent:');
      await page.mouse.move(5, 5);
    }

    // 3. Click gene-summary chip 'S' -> verify filter & caption, then reset to 'All'
    await page.click('[data-testid="gene-filter-chip-S"]');
    await waitForIdle(page);
    const spikeCap = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getGeneratedCaption: () => string } })
        .__VIRALPHY_QA__.getGeneratedCaption()
    );
    expect(spikeCap).toContain('within S');
    await page.click('[data-testid="gene-filter-chip-all"]');
    await waitForIdle(page);

    // 4. Independent decoupled toggle: uncheck Mutations/SNPs while keeping ORFs + Recombination ON!
    await page.uncheck('[data-testid="toggle-show-genome-mutations"]');
    await waitForIdle(page);
    const decoupledState = await page.evaluate(() =>
      (
        window as unknown as {
          __VIRALPHY_QA__: {
            getStateSummary: () => {
              showGenomeMap: boolean;
              showGenomeMutations: boolean;
              showRecombination: boolean;
              displayedStripMutations: number;
            };
          };
        }
      ).__VIRALPHY_QA__.getStateSummary()
    );
    expect(decoupledState.showGenomeMutations).toBe(false);
    expect(decoupledState.showGenomeMap).toBe(true);
    expect(decoupledState.showRecombination).toBe(true);
    expect(decoupledState.displayedStripMutations).toBe(0);
    exportRecords.push(
      await captureAndExportPdf(page, 'v09_decoupled_orfs_recomb_only_174mm', {
        exportSvg: true,
        requiredTrackHeaders: ['clade', 'host', 'location', 'recombinant'],
      })
    );

    // 5. Live outgroup-crop ancestral-state warning on Subtree Focus
    await page.check('[data-testid="toggle-show-genome-mutations"]');
    await waitForIdle(page);
    await page.evaluate(async () => {
      const qa = (
        window as unknown as {
          __VIRALPHY_QA__: {
            updateViewState: (p: Record<string, unknown>) => void;
            extractCladeSubtree: (nodeId: number) => Promise<void>;
          };
        }
      ).__VIRALPHY_QA__;
      qa.updateViewState({ showCladeInspector: true });
      await qa.extractCladeSubtree(1);
    });
    await waitForIdle(page);
    await expect(page.locator('[data-testid="crop-ancestral-warning"]')).toBeVisible();
    await expect(page.locator('[data-testid="inspector-crop-warning"]')).toBeVisible();
    const cropCap = await page.evaluate(() =>
      (window as unknown as { __VIRALPHY_QA__: { getGeneratedCaption: () => string } })
        .__VIRALPHY_QA__.getGeneratedCaption()
    );
    expect(cropCap).toContain('without cropped context lineages');
    await page.click('[data-testid="btn-return-full-tree"]');
    await waitForTipCount(page, 40);
    await expect(page.locator('[data-testid="crop-ancestral-warning"]')).toHaveCount(0);

    // -----------------------------------------------------------------------
    // Final strict Zero-Egress & Zero-Error Assertions
    // -----------------------------------------------------------------------
    expect(externalRequests, `Unexpected external network requests: ${externalRequests.join(', ')}`).toEqual([]);
    expect(consoleErrors, `Console errors observed: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors: ${pageErrors.join('; ')}`).toEqual([]);

    const summary = {
      zeroNetworkEgress: externalRequests.length === 0,
      externalRequestCount: externalRequests.length,
      consoleErrorCount: consoleErrors.length,
      pageErrorCount: pageErrors.length,
      v09OfflinePassed:
        offlineFailedRequests.length === 0 &&
        offlineExternalRequests.length === 0 &&
        offlineConsoleErrors.length === 0 &&
        offlinePageErrors.length === 0,
      v09TiffFiles: [
        'v09_plos_300dpi_rgb.tif',
        'v09_plos_300dpi_grey.tif',
        'v09_plos_600dpi_rgb.tif',
      ],
      v09ZipFiles: ['v09_eid_separate_panels.zip'],
      benchmark5000Tips: {
        workerParseMs: Number(parseStats5000.metrics.lastWorkerParseMs.toFixed(2)),
        layoutMs: Number(parseStats5000.metrics.lastLayoutMs.toFixed(2)),
        panZoomMedianFrameMs: Number(frameStats.medianMs.toFixed(2)),
        panZoomP95FrameMs: Number(frameStats.p95Ms.toFixed(2)),
      },
      exports: exportRecords,
    };

    writeFileSync(resolve(OUT_DIR, 'e2e_metrics.json'), JSON.stringify(summary, null, 2), 'utf-8');
  });
});
