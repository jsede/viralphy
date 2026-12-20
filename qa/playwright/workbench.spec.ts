import { test, expect, type Page } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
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

  expect(tipLabelOverlaps, `${label}: overlapping visible tip labels`).toBe(0);
  expect(trackHeaderOverlaps, `${label}: overlapping track headers`).toBe(0);
  expect(clippedTrackHeaders, `${label}: clipped rotated track headers outside [0, widthPt] × [0, heightPt] or margins`).toBe(0);
  expect(clippedLabels, `${label}: clipped rotated tip/callout/bracket labels outside [0, widthPt] × [0, heightPt] or margins`).toBe(0);
  expect(clippedHpds, `${label}: clipped HPD bars outside margins`).toBe(0);
  expect(maxTrackYErrorPt, `${label}: track row y-alignment error > 0.01 pt`).toBeLessThanOrEqual(0.01);
  expect(legendOverlaps, `${label}: legend overlaps tree/tracks`).toBe(0);

  return {
    tipLabelOverlaps,
    trackHeaderOverlaps,
    clippedTrackHeaders,
    clippedHpds,
    clippedLabels,
    maxTrackYErrorPt,
    legendOverlaps,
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
  const snap = await getDebugScene(page);
  const reqHeaders = opts.requiredTrackHeaders ?? snap.visibleTrackHeaderTexts;
  const geometry = assertGeometryInvariants(snap, slug, reqHeaders);

  // Capture exact 300 DPI Canvas page image matching the PDF framing 1:1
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

  // Hardened v0.2/v0.3 pdftotext expectation: tips/brackets/callouts + axes + ALL enabled track headers + ALL visible legend strings
  const expectedTexts = [
    ...snap.visibleTipLabelTexts,
    ...snap.visibleAxisTexts,
    ...snap.visibleTrackHeaderTexts,
    ...snap.visibleLegendTexts,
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

test.describe('viralphy Milestone 4 & v0.3 Autonomous E2E, Zero-Egress, Perf & Vector QA', () => {
  test('enforces zero network egress, verifies 3 demos + 4 torture fixtures, autofit, perf budget, geometry & real PDF/SVG export', async ({
    page,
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
    // 1. Verify all 3 built-in demos (with UI screenshots, TempEst notice & best-fit, zero stop codons, toast placement)
    // -----------------------------------------------------------------------
    // Demo 1: Outbreak Time-Tree (already loaded at boot)
    const demo1Snap = await getDebugScene(page);
    assertGeometryInvariants(demo1Snap, 'demo_outbreak_beast', ['host', 'region', 'ct_value']);
    // Verify TempEst time-scaled tree notice badge appears cleanly
    const timeNotice = page.locator('[data-testid="tempest-timescaled-notice"]');
    await expect(timeNotice).toBeVisible();
    await expect(timeNotice).toContainText('Time-scaled tree detected');

    // Click 1-click Best-Fit Root (Max R²) on TempEst panel & verify top-right toast does NOT overlap bottom status bar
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
    const r2Text = await page.textContent('[data-testid="tempest-r2"]');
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
    // 3. Fixture 2: outbreak_5000.nwk + outbreak_5000.tsv (Perf Gate + Export)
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

    // Performance Gate: Pan/zoom frame budget (< 16.7 ms median) on 5,000-tip tree
    const canvasBox = await page.locator('[data-testid="tree-canvas"]').boundingBox();
    expect(canvasBox).toBeTruthy();

    const frameStats = await page.evaluate(
      async ({ cx, cy }) => {
        const canvas = document.getElementById('tree-canvas')!;
        const frameDeltas: number[] = [];

        // Warm up interactive cache on first wheel tick
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            clientX: cx,
            clientY: cy,
            deltaY: -100,
            bubbles: true,
            cancelable: true,
          })
        );
        await new Promise<void>((res) => requestAnimationFrame(() => res()));
        await new Promise<void>((res) => requestAnimationFrame(() => res()));

        // Measure 12 wheel zoom frames
        for (let i = 0; i < 12; i++) {
          const t0 = performance.now();
          canvas.dispatchEvent(
            new WheelEvent('wheel', {
              clientX: cx,
              clientY: cy,
              deltaY: i < 6 ? -120 : 120,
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

    // Export 5,000-tip PDF at 174 mm preset in Auto mode (resolves to Clade Brackets on `lineage` + hairline stroke)
    await page.selectOption('[data-testid="journal-preset-select"]', 'double-column');
    await waitForSceneSpec(page, { preset: 'double-column', resolvedTipLabelMode: 'clade-brackets' });
    const outbreakAutoSnap = await getDebugScene(page);
    expect(outbreakAutoSnap.resolvedTipLabelMode).toBe('clade-brackets');
    expect(outbreakAutoSnap.effectiveBranchStrokePt).toBeGreaterThanOrEqual(0.14);
    expect(outbreakAutoSnap.effectiveBranchStrokePt).toBeLessThanOrEqual(0.18);
    expect(outbreakAutoSnap.regions.tree.maxX - outbreakAutoSnap.regions.tree.minX).toBeGreaterThan(250);
    for (const lin of ['BA.2.86', 'JN.1.1', 'KP.2.3', 'KP.3.1.1', 'XEC.2']) {
      expect(
        outbreakAutoSnap.visibleCladeBracketTexts.some((t) => t.startsWith(`${lin} (n=`)),
        `outbreak_5000_174mm: missing clade bracket "${lin}"`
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
