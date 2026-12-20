/**
 * Headless print-unit (pt/mm) phylogenetic & viral genome layout engine.
 * Emits a single immutable SceneGraph shared verbatim by Canvas 2D, PDFKit, and SVG 1.1.
 */

import {
  getChildren,
  getPostorderIndices,
  getSubtreeTips,
  safeBranchLength,
  translateCodon,
  type AlignmentData,
  type ContinuousPaletteName,
  type GenomeFeature,
  type MetadataColumn,
  type MetadataTable,
  type PhyloTree,
  type RecombinationInterval,
  type TipLabelMode,
  type VphyTrackConfig,
} from '@viralphy/core';
import { fitTextToWidth, measureTextPt } from './fonts.js';
import {
  BINARY_NEGATIVE_FILL,
  buildCategoryColorMap,
  CONTINUOUS_PALETTES,
  isBinaryFlagColumn,
  JOURNAL_PRESETS,
  NA_CELL_FILL,
  NA_CELL_STROKE,
  NT_COLORS,
  ORF_FILLS,
  ORF_STROKES,
  sampleContinuousPalette,
} from './palettes.js';
import {
  MM_TO_PT,
  PT_TO_MM,
  SCENE_LAYER_NAMES,
  type BBox,
  type CladeBracketSpan,
  type DebugSceneSnapshot,
  type DebugTextBox,
  type FontWeight,
  type LayoutInput,
  type Point2D,
  type ResolvedTipLabelMode,
  type SceneGraph,
  type SceneLayer,
  type SceneLayerName,
  type SceneMetadataTag,
  type SceneNode,
  type SceneText,
  type TextAnchor,
  type TipRowCoordinate,
  type TrackRowGeometry,
} from './types.js';

const INK_PRIMARY = '#1E293B';
const INK_SECONDARY = '#475569';
const INK_MUTED = '#64748B';
const GRID_COLOR = '#E2E8F0';
const LEADER_COLOR = '#CBD5E1';
const AXIS_COLOR = '#64748B';
const HPD_COLOR = '#56B4E9';
const SELECT_COLOR = '#D55E00';
const HIGHLIGHT_COLOR = '#E69F00';
const RECOMB_COLOR = '#DC2626';
const RECOMB_BG = '#FEE2E2';
const STRONG_SUPPORT_THRESHOLD = 0.95;

function makeBBox(minX: number, minY: number, maxX: number, maxY: number): BBox {
  return {
    minX: Math.min(minX, maxX),
    minY: Math.min(minY, maxY),
    maxX: Math.max(minX, maxX),
    maxY: Math.max(minY, maxY),
  };
}

export function boxesOverlap(a: BBox, b: BBox, pad = 0): boolean {
  return (
    a.minX - pad < b.maxX &&
    a.maxX + pad > b.minX &&
    a.minY - pad < b.maxY &&
    a.maxY + pad > b.minY
  );
}

/**
 * Compute exact 4 corners of the Oriented Bounding Box (OBB) of a SceneText primitive.
 */
export function computeTextObb(t: Pick<SceneText, 'x' | 'y' | 'xStart' | 'measuredWidth' | 'ascent' | 'descent' | 'rotationDeg'>): readonly [Point2D, Point2D, Point2D, Point2D] {
  const lx0 = t.xStart - t.x;
  const lx1 = lx0 + t.measuredWidth;
  const ly0 = -t.ascent;
  const ly1 = t.descent;
  if (!t.rotationDeg || Math.abs(t.rotationDeg) <= 1e-4) {
    return [
      [t.x + lx0, t.y + ly0],
      [t.x + lx1, t.y + ly0],
      [t.x + lx1, t.y + ly1],
      [t.x + lx0, t.y + ly1],
    ];
  }
  const rad = (t.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rot = (lx: number, ly: number): Point2D => [
    t.x + lx * cos - ly * sin,
    t.y + lx * sin + ly * cos,
  ];
  return [rot(lx0, ly0), rot(lx1, ly0), rot(lx1, ly1), rot(lx0, ly1)];
}

/**
 * Check whether ALL 4 rotated corners of an OBB lie inside a rectangular page/content box.
 */
export function isObbInsideRect(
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

/**
 * Smoothly scale default branch stroke width down with tip density on fixed-height pages:
 * preserves 0.55–0.70 pt for <= 200 tips, tapering cleanly to ~0.16 pt at 5,000 tips.
 */
export function computeAutoBranchStrokePt(
  baseStrokePt: number,
  rowCount: number,
  autoFitHeight = false
): number {
  if (autoFitHeight || rowCount <= 200) {
    return Number(baseStrokePt.toFixed(3));
  }
  const t = Math.max(
    0,
    Math.min(1, (Math.log10(rowCount) - Math.log10(200)) / (Math.log10(5000) - Math.log10(200)))
  );
  const targetDensePt = 0.16;
  return Number(Math.max(0.14, baseStrokePt * (1 - t) + targetDensePt * t).toFixed(3));
}

/**
 * Deterministic O(K) 1D vertical non-overlap repulsion via Pool Adjacent Violators (PAV).
 * Guarantees y[i+1] - y[i] >= minSpacing and y[i] in [minY, maxY] while minimizing
 * sum((y[i] - anchors[i])^2) and preserving vertical tip order.
 */
export function resolveCalloutPositions(
  anchors: readonly number[],
  minSpacing: number,
  minY: number,
  maxY: number
): number[] {
  const k = anchors.length;
  if (k === 0) return [];
  if (k === 1) {
    return [Math.max(minY, Math.min(maxY, anchors[0]!))];
  }
  const availSpan = Math.max(0, maxY - minY);
  if ((k - 1) * minSpacing >= availSpan) {
    const step = availSpan / (k - 1);
    return Array.from({ length: k }, (_, i) => minY + i * step);
  }

  const lower = minY;
  const upper = maxY - (k - 1) * minSpacing;
  const blocks: Array<{ sum: number; count: number; start: number; end: number }> = [];

  for (let i = 0; i < k; i++) {
    const z = anchors[i]! - i * minSpacing;
    blocks.push({ sum: z, count: 1, start: i, end: i });
    while (blocks.length >= 2) {
      const last = blocks[blocks.length - 1]!;
      const prev = blocks[blocks.length - 2]!;
      if (prev.sum / prev.count > last.sum / last.count) {
        prev.sum += last.sum;
        prev.count += last.count;
        prev.end = last.end;
        blocks.pop();
      } else {
        break;
      }
    }
  }

  const out = new Array<number>(k);
  for (const blk of blocks) {
    const w = Math.max(lower, Math.min(upper, blk.sum / blk.count));
    for (let i = blk.start; i <= blk.end; i++) {
      out[i] = w + i * minSpacing;
    }
  }
  return out;
}

/**
 * Group contiguous vertical runs (or majority-smoothed major clade blocks >= minFraction of tips)
 * for a categorical metadata column to drive publication Clade Brackets.
 */
export function computeCladeBrackets(
  rowValues: readonly (string | null | undefined)[],
  minFraction = 0.02
): CladeBracketSpan[] {
  const total = rowValues.length;
  if (total === 0) return [];
  const minCount = total < 10 ? 1 : Math.max(2, Math.ceil(total * minFraction));

  // Normalize values
  const norm = rowValues.map((v) => (v !== null && v !== undefined ? String(v).trim() : ''));

  // Pass 1: Strict contiguous runs (exact for pure monophyletic clades)
  const strictRuns: Array<{ label: string; startRow: number; endRow: number; count: number }> = [];
  let r = 0;
  while (r < total) {
    const val = norm[r]!;
    if (!val) {
      r++;
      continue;
    }
    let e = r;
    while (e + 1 < total && norm[e + 1] === val) e++;
    const cnt = e - r + 1;
    if (cnt >= minCount) {
      strictRuns.push({ label: val, startRow: r, endRow: e, count: cnt });
    }
    r = e + 1;
  }

  const strictCovered = strictRuns.reduce((acc, run) => acc + run.count, 0);
  if (strictRuns.length > 0 && strictCovered / total >= 0.5) {
    return strictRuns.map((run) => ({
      label: run.label,
      count: run.count,
      startRow: run.startRow,
      endRow: run.endRow,
      displayText: `${run.label} (n=${run.count.toLocaleString('en-US')})`,
    }));
  }

  // Pass 2: Majority-binned major clade segmentation (robust to scattered homoplasy/admixture noise)
  const binSize = Math.max(2, Math.min(25, Math.floor(total / 80)));
  const binSpans: Array<{ label: string; startRow: number; endRow: number }> = [];
  for (let start = 0; start < total; start += binSize) {
    const end = Math.min(total - 1, start + binSize - 1);
    const counts = new Map<string, number>();
    for (let i = start; i <= end; i++) {
      const v = norm[i]!;
      if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    let bestLabel = '';
    let bestCnt = 0;
    for (const [lbl, cnt] of counts.entries()) {
      if (cnt > bestCnt) {
        bestCnt = cnt;
        bestLabel = lbl;
      }
    }
    if (!bestLabel) continue;
    const prev = binSpans[binSpans.length - 1];
    if (prev && prev.label === bestLabel) {
      prev.endRow = end;
    } else {
      binSpans.push({ label: bestLabel, startRow: start, endRow: end });
    }
  }

  const out: CladeBracketSpan[] = [];
  for (const sp of binSpans) {
    let s = sp.startRow;
    let e = sp.endRow;
    while (s <= e && norm[s] !== sp.label) s++;
    while (e >= s && norm[e] !== sp.label) e--;
    if (s > e) continue;

    let matchCount = 0;
    for (let i = s; i <= e; i++) {
      if (norm[i] === sp.label) matchCount++;
    }
    const spanLen = e - s + 1;
    if (matchCount >= minCount && matchCount / spanLen >= 0.5) {
      out.push({
        label: sp.label,
        count: matchCount,
        startRow: s,
        endRow: e,
        displayText: `${sp.label} (n=${matchCount.toLocaleString('en-US')})`,
      });
    }
  }
  return out;
}

/**
 * Exact 2D Separating Axis Theorem (SAT) overlap test for two convex 4-corner OBBs.
 * Positive `pad` inflates separation margin; negative `pad` (e.g. -1e-3) allows hairline touch.
 */
export function obbsOverlap(
  a: readonly [Point2D, Point2D, Point2D, Point2D],
  b: readonly [Point2D, Point2D, Point2D, Point2D],
  pad = 0
): boolean {
  const polys = [a, b];
  for (let p = 0; p < 2; p++) {
    const poly = polys[p]!;
    for (let i = 0; i < 2; i++) {
      const p1 = poly[i]!;
      const p2 = poly[i + 1]!;
      const ex = p2[0] - p1[0];
      const ey = p2[1] - p1[1];
      const len = Math.hypot(ex, ey);
      if (len < 1e-9) continue;
      // Unit normal axis
      const nx = -ey / len;
      const ny = ex / len;

      let minA = Infinity;
      let maxA = -Infinity;
      for (let k = 0; k < 4; k++) {
        const proj = a[k]![0] * nx + a[k]![1] * ny;
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }

      let minB = Infinity;
      let maxB = -Infinity;
      for (let k = 0; k < 4; k++) {
        const proj = b[k]![0] * nx + b[k]![1] * ny;
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }

      if (maxA + pad <= minB || maxB + pad <= minA) {
        return false;
      }
    }
  }
  return true;
}

function makeTextNode(
  id: string,
  text: string,
  x: number,
  yBaseline: number,
  fontSize: number,
  fontWeight: FontWeight,
  fill: string,
  textAnchor: TextAnchor,
  meta?: SceneMetadataTag,
  rotationDeg?: number
): SceneText {
  const m = measureTextPt(text, fontSize, fontWeight);
  const xStart =
    textAnchor === 'start' ? x : textAnchor === 'middle' ? x - m.width / 2 : x - m.width;

  const corners = computeTextObb({
    x,
    y: yBaseline,
    xStart,
    measuredWidth: m.width,
    ascent: m.ascent,
    descent: m.descent,
    rotationDeg,
  });
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [gx, gy] of corners) {
    if (gx < minX) minX = gx;
    if (gy < minY) minY = gy;
    if (gx > maxX) maxX = gx;
    if (gy > maxY) maxY = gy;
  }

  return {
    kind: 'text',
    id,
    text,
    x,
    y: yBaseline,
    xStart,
    measuredWidth: m.width,
    ascent: m.ascent,
    descent: m.descent,
    fontSize,
    fontFamily: 'Liberation Sans',
    fontWeight,
    fill,
    textAnchor,
    rotationDeg,
    bbox: { minX, minY, maxX, maxY },
    meta,
  };
}

function niceStep(range: number, targetTicks: number): number {
  if (range <= 0 || !Number.isFinite(range)) return 1;
  const rough = range / Math.max(1, targetTicks);
  const exp = Math.floor(Math.log10(rough));
  const frac = rough / Math.pow(10, exp);
  let niceFrac = 1;
  if (frac <= 1.2) niceFrac = 1;
  else if (frac <= 2.5) niceFrac = 2;
  else if (frac <= 6) niceFrac = 5;
  else niceFrac = 10;
  return niceFrac * Math.pow(10, exp);
}

function formatAxisTick(val: number, step: number, isYear: boolean): string {
  if (isYear) {
    if (step >= 1) return String(Math.round(val));
    if (step >= 0.1) return val.toFixed(1);
    return val.toFixed(2);
  }
  if (Math.abs(val) < 1e-12) return '0';
  if (step >= 1) return String(Math.round(val));
  const decimals = Math.min(5, Math.max(1, -Math.floor(Math.log10(step))));
  return Number(val.toFixed(decimals)).toString();
}

function formatGenomeCoord(pos: number, windowLen: number): string {
  if (windowLen >= 4000) {
    if (pos === 0) return '0 kb';
    const kb = pos / 1000;
    return Number.isInteger(kb) ? `${kb} kb` : `${kb.toFixed(1)} kb`;
  }
  return `${Math.round(pos)} bp`;
}

interface DisplayedRow {
  readonly nodeIndex: number;
  readonly isCollapsedClade: boolean;
  readonly collapsedTipCount: number;
  readonly label: string;
  readonly tipName: string;
  readonly collapsedMaxXRaw: number;
  readonly collapsedMinXRaw: number;
}

interface ResolvedTrack {
  readonly config: VphyTrackConfig;
  readonly columnMeta: MetadataColumn;
  readonly widthPt: number;
  readonly isBinary: boolean;
  readonly categoryColors?: Record<string, string>;
  readonly palette: ContinuousPaletteName;
}

interface LegendItemSpec {
  readonly label: string;
  readonly color: string;
  readonly symbol?: 'rect' | 'circle-filled' | 'circle-open' | 'hpd-bar';
}

interface LegendBlock {
  readonly title: string;
  readonly kind: 'categorical' | 'continuous' | 'symbol';
  readonly items?: readonly LegendItemSpec[];
  readonly palette?: ContinuousPaletteName;
  readonly minLabel?: string;
  readonly maxLabel?: string;
}

function layoutLegends(
  blocks: readonly LegendBlock[],
  leftPt: number,
  maxWidthPt: number,
  fontSizePt: number
): {
  heightPt: number;
  emitAtTopY: (topY: number) => { nodes: SceneNode[]; texts: string[] };
} {
  if (blocks.length === 0) {
    return { heightPt: 0, emitAtTopY: () => ({ nodes: [], texts: [] }) };
  }

  const titleFont = Math.max(4.8, fontSizePt * 0.9);
  const itemFont = Math.max(4.6, fontSizePt * 0.84);
  const rowHeight = itemFont * 1.45 + 2.4;
  const swatchSize = Math.max(3.6, itemFont * 0.76);
  const gapItem = 5.5;
  const gapGroup = 9.5;

  interface PlacedItem {
    relX: number;
    relRow: number;
    kind: 'title' | 'swatch' | 'gradient';
    text: string;
    color?: string;
    symbol?: 'rect' | 'circle-filled' | 'circle-open' | 'hpd-bar';
    palette?: ContinuousPaletteName;
    minLabel?: string;
    maxLabel?: string;
    gradWidth?: number;
  }

  const placed: PlacedItem[] = [];
  let cursorX = 0;
  let row = 0;
  const maxRows = 5;

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const blk = blocks[bIdx]!;
    if (row >= maxRows) break;

    const titleText = `${blk.title}:`;
    const titleW = measureTextPt(titleText, titleFont, 'bold').width;

    // Estimate first item width to avoid orphaned title at end of line
    let firstItemW = 24;
    if (blk.kind === 'continuous') {
      firstItemW =
        measureTextPt(blk.minLabel ?? '0', itemFont, 'normal').width +
        34 +
        measureTextPt(blk.maxLabel ?? '1', itemFont, 'normal').width +
        8;
    } else if (blk.items && blk.items.length > 0) {
      firstItemW = swatchSize + 2.5 + measureTextPt(blk.items[0]!.label, itemFont, 'normal').width;
    }

    if (cursorX > 0 && cursorX + titleW + 4 + firstItemW > maxWidthPt) {
      row++;
      cursorX = 0;
      if (row >= maxRows) break;
    }

    placed.push({ relX: cursorX, relRow: row, kind: 'title', text: titleText });
    cursorX += titleW + 3.5;

    if (blk.kind === 'continuous') {
      const minW = measureTextPt(blk.minLabel ?? '0', itemFont, 'normal').width;
      const maxW = measureTextPt(blk.maxLabel ?? '1', itemFont, 'normal').width;
      const gradW = Math.min(42, Math.max(22, maxWidthPt * 0.11));
      const totalW = minW + 3 + gradW + 3 + maxW;
      if (cursorX + totalW > maxWidthPt && cursorX > 0) {
        row++;
        cursorX = 0;
        if (row >= maxRows) break;
      }
      placed.push({
        relX: cursorX,
        relRow: row,
        kind: 'gradient',
        text: blk.title,
        palette: blk.palette ?? 'Blues',
        minLabel: blk.minLabel ?? '0',
        maxLabel: blk.maxLabel ?? '1',
        gradWidth: gradW,
      });
      cursorX += totalW + gapGroup;
    } else if (blk.items) {
      const maxShow = 12;
      const visibleItems = blk.items.slice(0, maxShow);
      const overflow = blk.items.length - visibleItems.length;

      for (const item of visibleItems) {
        const fitted = fitTextToWidth(item.label, Math.max(24, maxWidthPt * 0.3), itemFont, 'normal');
        const symW = item.symbol === 'hpd-bar' ? swatchSize * 1.8 : swatchSize;
        const w = symW + 2.5 + fitted.metrics.width;
        if (cursorX > 0 && cursorX + w > maxWidthPt) {
          row++;
          cursorX = 0;
          if (row >= maxRows) break;
        }
        placed.push({
          relX: cursorX,
          relRow: row,
          kind: 'swatch',
          text: fitted.text,
          color: item.color,
          symbol: item.symbol ?? 'rect',
        });
        cursorX += w + gapItem;
      }

      if (overflow > 0 && row < maxRows) {
        const moreTxt = `+${overflow} more`;
        const w = swatchSize + 2.5 + measureTextPt(moreTxt, itemFont, 'normal').width;
        if (cursorX + w <= maxWidthPt) {
          placed.push({
            relX: cursorX,
            relRow: row,
            kind: 'swatch',
            text: moreTxt,
            color: NA_CELL_FILL,
            symbol: 'rect',
          });
          cursorX += w + gapItem;
        }
      }
      cursorX += gapGroup - gapItem;
    }
  }

  const totalRows = Math.min(maxRows, row + 1);
  const padY = 4;
  const heightPt = totalRows * rowHeight + padY * 2;

  return {
    heightPt,
    emitAtTopY(topY: number): { nodes: SceneNode[]; texts: string[] } {
      const nodes: SceneNode[] = [];
      const texts: string[] = [];

      nodes.push({
        kind: 'line',
        id: 'legend-divider',
        x1: leftPt,
        y1: topY,
        x2: leftPt + maxWidthPt,
        y2: topY,
        stroke: '#E2E8F0',
        strokeWidth: 0.45,
        bbox: makeBBox(leftPt, topY, leftPt + maxWidthPt, topY),
        meta: { role: 'legend-box' },
      });

      const metricsItem = measureTextPt('Ag', itemFont, 'normal');
      const metricsTitle = measureTextPt('Ag', titleFont, 'bold');

      let idx = 0;
      for (const p of placed) {
        if (p.relRow >= maxRows) continue;
        const x = leftPt + p.relX;
        const rowCenterY = topY + padY + (p.relRow + 0.5) * rowHeight;

        if (p.kind === 'title') {
          const yBase = rowCenterY + (metricsTitle.ascent - metricsTitle.descent) * 0.36;
          nodes.push(
            makeTextNode(
              `legend-title-${idx++}`,
              p.text,
              x,
              yBase,
              titleFont,
              'bold',
              INK_PRIMARY,
              'start',
              { role: 'legend-item' }
            )
          );
          texts.push(p.text);
        } else if (p.kind === 'swatch') {
          const sym = p.symbol ?? 'rect';
          let symW = swatchSize;

          if (sym === 'circle-filled' || sym === 'circle-open') {
            const r = swatchSize * 0.46;
            const cx = x + r + 0.3;
            nodes.push({
              kind: 'circle',
              id: `legend-swatch-${idx}`,
              cx,
              cy: rowCenterY,
              r,
              fill: sym === 'circle-filled' ? (p.color ?? INK_PRIMARY) : '#FFFFFF',
              stroke: p.color ?? INK_PRIMARY,
              strokeWidth: 0.6,
              bbox: makeBBox(cx - r, rowCenterY - r, cx + r, rowCenterY + r),
              meta: { role: 'legend-item' },
            });
            symW = r * 2 + 0.6;
          } else if (sym === 'hpd-bar') {
            const bw = swatchSize * 1.8;
            const bh = Math.max(1.8, swatchSize * 0.52);
            const sy = rowCenterY - bh / 2;
            nodes.push({
              kind: 'rect',
              id: `legend-swatch-${idx}`,
              x,
              y: sy,
              width: bw,
              height: bh,
              rx: bh / 2,
              fill: p.color ?? HPD_COLOR,
              opacity: 0.62,
              bbox: makeBBox(x, sy, x + bw, sy + bh),
              meta: { role: 'legend-item' },
            });
            symW = bw;
          } else {
            const sy = rowCenterY - swatchSize / 2;
            const isLightSwatch = p.color === NA_CELL_FILL || p.color === BINARY_NEGATIVE_FILL;
            nodes.push({
              kind: 'rect',
              id: `legend-swatch-${idx}`,
              x,
              y: sy,
              width: swatchSize,
              height: swatchSize,
              rx: 0.8,
              fill: p.color ?? '#94A3B8',
              stroke: isLightSwatch ? NA_CELL_STROKE : undefined,
              strokeWidth: isLightSwatch ? 0.4 : undefined,
              bbox: makeBBox(x, sy, x + swatchSize, sy + swatchSize),
              meta: { role: 'legend-item' },
            });
          }

          const yBase = rowCenterY + (metricsItem.ascent - metricsItem.descent) * 0.36;
          nodes.push(
            makeTextNode(
              `legend-label-${idx++}`,
              p.text,
              x + symW + 2.5,
              yBase,
              itemFont,
              'normal',
              INK_SECONDARY,
              'start',
              { role: 'legend-item' }
            )
          );
          if (p.text) texts.push(p.text);
        } else if (p.kind === 'gradient') {
          const minText = p.minLabel ?? '0';
          const maxText = p.maxLabel ?? '1';
          const yBase = rowCenterY + (metricsItem.ascent - metricsItem.descent) * 0.36;
          const minNode = makeTextNode(
            `legend-gmin-${idx}`,
            minText,
            x,
            yBase,
            itemFont,
            'normal',
            INK_MUTED,
            'start',
            { role: 'legend-item' }
          );
          nodes.push(minNode);
          texts.push(minText);

          const gx = x + minNode.measuredWidth + 3;
          const gw = p.gradWidth ?? 32;
          const gh = swatchSize * 0.95;
          const gy = rowCenterY - gh / 2;
          const stops = CONTINUOUS_PALETTES[p.palette ?? 'Blues'];
          const segW = gw / stops.length;
          for (let s = 0; s < stops.length; s++) {
            const sx = gx + s * segW;
            nodes.push({
              kind: 'rect',
              id: `legend-gstop-${idx}-${s}`,
              x: sx,
              y: gy,
              width: segW + 0.1,
              height: gh,
              fill: stops[s]!,
              bbox: makeBBox(sx, gy, sx + segW, gy + gh),
              meta: { role: 'legend-item' },
            });
          }
          nodes.push({
            kind: 'rect',
            id: `legend-gborder-${idx}`,
            x: gx,
            y: gy,
            width: gw,
            height: gh,
            stroke: '#CBD5E1',
            strokeWidth: 0.35,
            bbox: makeBBox(gx, gy, gx + gw, gy + gh),
            meta: { role: 'legend-item' },
          });
          nodes.push(
            makeTextNode(
              `legend-gmax-${idx++}`,
              maxText,
              gx + gw + 3,
              yBase,
              itemFont,
              'normal',
              INK_MUTED,
              'start',
              { role: 'legend-item' }
            )
          );
          texts.push(maxText);
        }
      }
      return { nodes, texts };
    },
  };
}

export function buildSceneGraph(input: LayoutInput): SceneGraph {
  const { tree } = input;
  const preset = JOURNAL_PRESETS[input.journalPreset] ?? JOURNAL_PRESETS['double-column'];
  const widthMm = input.widthMm ?? preset.widthMm;
  const baseHeightMm = input.heightMm ?? preset.heightMm;
  const widthPt = widthMm * MM_TO_PT;
  const baseHeightPt = baseHeightMm * MM_TO_PT;

  const scaleFactor = Math.max(0.85, Math.min(1.25, widthMm / 174));
  const baseFontPt = input.journalPreset === 'custom' ? 6.5 * scaleFactor : preset.baseFontSizePt;
  const axisFontPt = input.journalPreset === 'custom' ? 6.2 * scaleFactor : preset.axisFontSizePt;
  const branchStrokePt = input.journalPreset === 'custom' ? 0.65 * scaleFactor : preset.branchStrokePt;

  // Compact publication page margins reclaiming dead horizontal margin space (especially at 85 mm)
  const marginsPt = {
    top: Math.max(6, Math.min(11, widthPt * 0.02)),
    right: Math.max(6, Math.min(11, widthPt * 0.018)),
    bottom: Math.max(6, Math.min(11, widthPt * 0.02)),
    left: Math.max(6, Math.min(11, widthPt * 0.018)),
  };

  const contentW = Math.max(40, widthPt - marginsPt.left - marginsPt.right);

  const layerMap: Record<SceneLayerName, SceneNode[]> = {
    background: [],
    'grid-and-axes': [],
    'hpd-bars': [],
    branches: [],
    'node-supports': [],
    'tip-labels': [],
    'metadata-tracks': [],
    'snp-highlighter': [],
    'genome-map': [],
    legends: [],
  };

  const collapsedSet = input.collapsedNodeIds ?? new Set<number>();
  const requestedTipLabelMode: TipLabelMode =
    input.tipLabelMode ?? (input.showTipLabels === false ? 'off' : 'auto');
  const showHpdBars = input.showHpdBars ?? true;
  const showNodeSupports = input.showNodeSupports ?? true;
  const supportThreshold = input.supportThreshold ?? 0.7;
  const showScaleBar = input.showScaleBar ?? true;
  const showLegends = input.showLegends ?? true;
  const showSnpTrack = Boolean(input.showSnpTrack && input.alignment && input.layoutMode !== 'circular');
  const showGenomeMap = Boolean(
    input.showGenomeMap &&
      showSnpTrack &&
      ((input.features && input.features.length > 0) || (input.recombination && input.recombination.length > 0))
  );
  const showRecombination = Boolean(input.showRecombination && input.recombination && input.recombination.length > 0);
  const highlightedTips = input.highlightedTipIds ?? new Set<number>();
  const searchMatchedTips = input.searchMatchedTipIds ?? new Set<number>();
  const pinnedFocalTips = input.focalTipIds ?? new Set<number>();
  const focalCategoryFilter = input.focalCategoryFilter ?? null;

  // 1. Resolve raw x-coordinates per node (distance from root, cladogram depth, or calendar year)
  const n = tree.nodeCount;
  const rawX = new Float64Array(n);
  const post = getPostorderIndices(tree);
  const maxDepthFromNode = new Float64Array(n);

  let hasBeastHeights = false;
  let maxBeastHeight = 0;
  for (let u = 0; u < n; u++) {
    const h = tree.annotations[u]?.height;
    if (h !== undefined && Number.isFinite(h)) {
      hasBeastHeights = true;
      if (h > maxBeastHeight) maxBeastHeight = h;
    }
  }

  let isCalendarAxis = false;
  let calendarRefMaxDate = tree.maxTipDate ?? Number.NaN;
  if (!Number.isFinite(calendarRefMaxDate) && input.dateByTipName) {
    let mx = -Infinity;
    for (const d of Object.values(input.dateByTipName)) {
      if (Number.isFinite(d) && d > mx) mx = d;
    }
    if (Number.isFinite(mx)) calendarRefMaxDate = mx;
  }

  const rootDist = new Float64Array(n);
  {
    const stack: number[] = [tree.rootIndex];
    while (stack.length > 0) {
      const u = stack.pop()!;
      const du = rootDist[u]!;
      for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
        rootDist[c] = du + safeBranchLength(tree, c);
        stack.push(c);
      }
    }
  }

  let maxRootDist = 0;
  for (let u = 0; u < n; u++) {
    if (rootDist[u]! > maxRootDist) maxRootDist = rootDist[u]!;
  }

  if (input.layoutMode === 'cladogram') {
    for (let i = 0; i < n; i++) {
      const u = post[i]!;
      if (tree.isTip[u]) {
        maxDepthFromNode[u] = 0;
      } else {
        let md = 0;
        for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
          if (maxDepthFromNode[c]! + 1 > md) md = maxDepthFromNode[c]! + 1;
        }
        maxDepthFromNode[u] = md;
      }
    }
    const rootDepth = Math.max(1, maxDepthFromNode[tree.rootIndex]!);
    for (let u = 0; u < n; u++) {
      rawX[u] = rootDepth - maxDepthFromNode[u]!;
    }
  } else if (input.layoutMode === 'time-scaled' && (hasBeastHeights || Number.isFinite(calendarRefMaxDate))) {
    isCalendarAxis = true;
    const refDate = Number.isFinite(calendarRefMaxDate) ? calendarRefMaxDate : maxRootDist;
    for (let u = 0; u < n; u++) {
      const ann = tree.annotations[u];
      if (ann?.numDate !== undefined && Number.isFinite(ann.numDate)) {
        rawX[u] = ann.numDate;
      } else if (ann?.height !== undefined && Number.isFinite(ann.height)) {
        rawX[u] = refDate - ann.height;
      } else {
        rawX[u] = refDate - (maxRootDist - rootDist[u]!);
      }
    }
  } else {
    for (let u = 0; u < n; u++) {
      rawX[u] = rootDist[u]!;
    }
  }

  // 2. Collect visible displayed rows & collapsed clade spans via iterative preorder walk
  const visibleNodeMask = new Uint8Array(n);
  const displayedRows: DisplayedRow[] = [];
  const nodeRowIndex = new Int32Array(n).fill(-1);
  let collapsedCladeCount = 0;

  {
    const stack: number[] = [tree.rootIndex];
    while (stack.length > 0) {
      const u = stack.pop()!;
      visibleNodeMask[u] = 1;
      if (tree.isTip[u]) {
        const rowIdx = displayedRows.length;
        nodeRowIndex[u] = rowIdx;
        const tipName = tree.names[u] ?? `tip_${u}`;
        displayedRows.push({
          nodeIndex: u,
          isCollapsedClade: false,
          collapsedTipCount: 1,
          label: tipName,
          tipName,
          collapsedMinXRaw: rawX[u]!,
          collapsedMaxXRaw: rawX[u]!,
        });
      } else if (u !== tree.rootIndex && collapsedSet.has(u)) {
        collapsedCladeCount++;
        const subTips = getSubtreeTips(tree, u);
        let minSubX = rawX[u]!;
        let maxSubX = rawX[u]!;
        for (const tid of subTips) {
          if (rawX[tid]! < minSubX) minSubX = rawX[tid]!;
          if (rawX[tid]! > maxSubX) maxSubX = rawX[tid]!;
        }
        const rowIdx = displayedRows.length;
        nodeRowIndex[u] = rowIdx;
        const firstTip = tree.names[subTips[0]!] ?? '';
        const cladeLabel = tree.names[u]
          ? `${tree.names[u]} (${subTips.length} tips)`
          : `Clade ${u} (${subTips.length} tips)`;
        displayedRows.push({
          nodeIndex: u,
          isCollapsedClade: true,
          collapsedTipCount: subTips.length,
          label: cladeLabel,
          tipName: firstTip,
          collapsedMinXRaw: minSubX,
          collapsedMaxXRaw: maxSubX,
        });
      } else {
        const ch = getChildren(tree, u);
        for (let k = ch.length - 1; k >= 0; k--) {
          stack.push(ch[k]!);
        }
      }
    }
  }

  const rowCount = Math.max(1, displayedRows.length);

  // Density-aware branch stroke width (explicit override [0.10..1.50] or Auto smooth scaling down to ~0.16 pt at 5,000 tips)
  const effectiveBranchStroke =
    input.branchStrokePt !== undefined && input.branchStrokePt !== null && Number.isFinite(input.branchStrokePt)
      ? Math.max(0.1, Math.min(1.5, input.branchStrokePt))
      : computeAutoBranchStrokePt(branchStrokePt, rowCount, Boolean(input.autoFitHeight));

  // Pre-scan visible internal node supports so the legend accurately explains filled vs open support circles
  let hasPosteriorSupports = false;
  let hasBootstrapSupports = false;
  let visibleStrongSupportCount = 0;
  let visibleModerateSupportCount = 0;
  if (showNodeSupports && rowCount <= 1500 && input.layoutMode !== 'circular') {
    for (let u = 0; u < n; u++) {
      if (!visibleNodeMask[u] || tree.isTip[u] || u === tree.rootIndex) continue;
      const ann = tree.annotations[u];
      if (!ann) continue;
      let normSup: number | null = null;
      if (ann.posterior !== undefined && Number.isFinite(ann.posterior)) {
        normSup = ann.posterior;
        hasPosteriorSupports = true;
      } else if (ann.bootstrap !== undefined && Number.isFinite(ann.bootstrap)) {
        normSup = ann.bootstrap > 1 ? ann.bootstrap / 100 : ann.bootstrap;
        hasBootstrapSupports = true;
      }
      if (normSup === null || normSup < supportThreshold) continue;
      if (normSup >= STRONG_SUPPORT_THRESHOLD) visibleStrongSupportCount++;
      else visibleModerateSupportCount++;
    }
  }

  // 3. Resolve metadata tracks with distinct adjacent categorical palettes & binary alert styling
  const TRACK_HEADER_ROT_DEG = -58;
  const headerRad = (Math.abs(TRACK_HEADER_ROT_DEG) * Math.PI) / 180;
  const sinHdr = Math.sin(headerRad);
  const cosHdr = Math.cos(headerRad);
  const trackHeaderFontPt = Math.max(4.5, Math.min(baseFontPt * 0.78, 5.6));
  const trackHeaderLineH = measureTextPt('Ag', trackHeaderFontPt, 'bold').lineHeight;
  // Center-to-center pitch ensuring adjacent -58 deg headers never touch visually
  const minTrackPitchPt = trackHeaderLineH / sinHdr + 1.0;

  const resolvedTracks: ResolvedTrack[] = [];
  const metaTable = input.metadata ?? null;
  let trackGap = 2.4;

  if (metaTable && input.layoutMode !== 'circular') {
    const requestedTracks = input.tracks ?? [];
    const colByName = new Map<string, MetadataColumn>();
    for (const col of metaTable.columns) colByName.set(col.name, col);

    const activeConfigs: VphyTrackConfig[] =
      requestedTracks.length > 0
        ? requestedTracks.filter((t) => t.visible && colByName.has(t.column))
        : [];

    const maxMetaTotalW = contentW * 0.30;
    const rawWidths = activeConfigs.map((cfg) => {
      const colMeta = colByName.get(cfg.column)!;
      const bin = cfg.kind === 'categorical' && isBinaryFlagColumn(colMeta.name, colMeta.uniqueValues);
      if (cfg.kind === 'continuous') {
        return Math.max(6.8, Math.min(12.5, contentW * 0.034));
      }
      if (bin) {
        return Math.max(6.2, Math.min(9.5, contentW * 0.024));
      }
      return Math.max(6.5, Math.min(10.5, contentW * 0.027));
    });

    // Enforce minimum pitch so 100% of angled -58 deg track headers sit cleanly without overlap
    const minColW = Math.max(5.5, minTrackPitchPt - trackGap);
    for (let i = 0; i < rawWidths.length; i++) {
      if (rawWidths[i]! < minColW) rawWidths[i] = minColW;
    }

    const totalRaw = rawWidths.reduce((a, b) => a + b, 0) + Math.max(0, activeConfigs.length - 1) * trackGap;
    let shrink = 1;
    if (totalRaw > maxMetaTotalW && totalRaw > 0) {
      shrink = Math.max(minColW / Math.max(...rawWidths, minColW), maxMetaTotalW / totalRaw);
    }

    let catPaletteIdx = 0;
    for (let i = 0; i < activeConfigs.length; i++) {
      const cfg = activeConfigs[i]!;
      const colMeta = colByName.get(cfg.column)!;
      const isBin = cfg.kind === 'categorical' && isBinaryFlagColumn(colMeta.name, colMeta.uniqueValues);
      let categoryColors: Record<string, string> | undefined;
      if (cfg.kind === 'categorical') {
        categoryColors = buildCategoryColorMap(
          colMeta.uniqueValues ?? [],
          cfg.categoryColors,
          catPaletteIdx,
          colMeta.name
        );
        if (!isBin) catPaletteIdx++;
      }

      resolvedTracks.push({
        config: cfg,
        columnMeta: colMeta,
        widthPt: rawWidths[i]! * shrink,
        isBinary: isBin,
        categoryColors,
        palette: cfg.palette ?? input.defaultContinuousPalette ?? 'Blues',
      });
    }
  }

  // Resolve Clade Bracket categorical column & effective TipLabelMode
  let bracketColumnName: string | null = null;
  if (metaTable && input.layoutMode !== 'circular') {
    if (
      input.bracketColumn &&
      metaTable.columns.some((c) => c.name === input.bracketColumn && c.kind === 'categorical')
    ) {
      bracketColumnName = input.bracketColumn;
    } else {
      const firstEnabledNonBinary = resolvedTracks.find(
        (t) => t.config.kind === 'categorical' && !t.isBinary
      );
      const firstEnabledCat = resolvedTracks.find((t) => t.config.kind === 'categorical');
      const firstMetaCat = metaTable.columns.find((c) => c.kind === 'categorical');
      bracketColumnName =
        firstEnabledNonBinary?.config.column ??
        firstEnabledCat?.config.column ??
        firstMetaCat?.name ??
        null;
    }
  }

  let resolvedTipLabelMode: ResolvedTipLabelMode;
  if (input.layoutMode === 'circular') {
    resolvedTipLabelMode =
      requestedTipLabelMode === 'off'
        ? 'off'
        : requestedTipLabelMode === 'focal'
          ? 'focal'
          : 'all';
  } else if (requestedTipLabelMode === 'auto') {
    if (rowCount <= 150 || Boolean(input.autoFitHeight)) {
      resolvedTipLabelMode = 'all';
    } else if (bracketColumnName !== null) {
      resolvedTipLabelMode = 'clade-brackets';
    } else {
      resolvedTipLabelMode = 'off';
    }
  } else if (requestedTipLabelMode === 'clade-brackets') {
    resolvedTipLabelMode = bracketColumnName !== null ? 'clade-brackets' : 'off';
  } else {
    resolvedTipLabelMode = requestedTipLabelMode;
  }

  const showTipLeaderLines =
    input.showTipLeaderLines ??
    (resolvedTipLabelMode === 'all' &&
      (input.layoutMode === 'rectangular' || input.layoutMode === 'time-scaled'));

  // Helper testing whether a displayed row is a focal tip (for Focal Callouts mode)
  const isFocalRow = (row: DisplayedRow): boolean => {
    const u = row.nodeIndex;
    if (
      searchMatchedTips.has(u) ||
      highlightedTips.has(u) ||
      pinnedFocalTips.has(u) ||
      input.selectedNodeId === u
    ) {
      return true;
    }
    if (focalCategoryFilter && metaTable) {
      const rec = metaTable.rowsByTipName[row.tipName];
      const raw = rec ? rec[focalCategoryFilter.column] : null;
      if (raw !== null && raw !== undefined && String(raw) === focalCategoryFilter.value) {
        return true;
      }
    }
    return false;
  };

  // Pre-measure every enabled track header so we reserve exact top margin & right overhang (NEVER cull headers!)
  const preparedTrackHeaders: Array<{ text: string; width: number; ascent: number; descent: number }> = [];
  let maxHeaderAdvancePt = 0;
  let metaRightOverhangPt = 0;

  if (resolvedTracks.length > 0) {
    for (let i = 0; i < resolvedTracks.length; i++) {
      const tr = resolvedTracks[i]!;
      // Allow full column name up to 52 pt (covers clock_outlier, host_setting, coverage_pct, recombinant verbatim)
      const fitted = fitTextToWidth(tr.config.column, 52, trackHeaderFontPt, 'bold');
      preparedTrackHeaders.push({
        text: fitted.text,
        width: fitted.metrics.width,
        ascent: fitted.metrics.ascent,
        descent: fitted.metrics.descent,
      });
      if (fitted.metrics.width > maxHeaderAdvancePt) maxHeaderAdvancePt = fitted.metrics.width;
    }

    // Compute exact horizontal overhang for the rightmost leaning -58 deg headers
    let distFromRightEnd = 0;
    for (let i = resolvedTracks.length - 1; i >= 0; i--) {
      const colW = resolvedTracks[i]!.widthPt;
      const hdr = preparedTrackHeaders[i]!;
      const anchorToRightEdge = distFromRightEnd + colW * 0.5;
      const reachRight = hdr.width * cosHdr + hdr.descent * sinHdr;
      const overhang = reachRight - anchorToRightEdge + 2.0;
      if (overhang > metaRightOverhangPt) metaRightOverhangPt = overhang;
      distFromRightEnd += colW + trackGap;
    }
  }

  // Resolve branch coloring map (optional trait/column)
  let branchColorCol: string | null = input.colorBranchesBy ?? null;
  let branchCategoryColors: Record<string, string> | null = null;
  if (branchColorCol) {
    // Reuse matching track's color map if that column is already shown as a track!
    const matchingTrack = resolvedTracks.find((t) => t.config.column === branchColorCol);
    if (matchingTrack?.categoryColors) {
      branchCategoryColors = matchingTrack.categoryColors;
    } else {
      const uniq = new Set<string>();
      for (let u = 0; u < n; u++) {
        const tv = tree.annotations[u]?.traits[branchColorCol];
        if (typeof tv === 'string' && tv) uniq.add(tv);
      }
      if (metaTable) {
        const col = metaTable.columns.find((c) => c.name === branchColorCol);
        if (col?.uniqueValues) {
          for (const v of col.uniqueValues) uniq.add(v);
        }
      }
      if (uniq.size > 0) {
        branchCategoryColors = buildCategoryColorMap(Array.from(uniq).sort(), undefined, 0, branchColorCol);
      } else {
        branchColorCol = null;
      }
    }
  }

  // Build legend blocks BEFORE finalizing page height so legends NEVER overlap tree or tracks!
  const legendBlocks: LegendBlock[] = [];
  if (showLegends) {
    if (branchColorCol && branchCategoryColors && !resolvedTracks.some((t) => t.config.column === branchColorCol)) {
      legendBlocks.push({
        title: branchColorCol,
        kind: 'categorical',
        items: Object.entries(branchCategoryColors).map(([label, color]) => ({ label, color })),
      });
    }
    for (const tr of resolvedTracks) {
      if (tr.config.kind === 'categorical' && tr.categoryColors) {
        legendBlocks.push({
          title: tr.config.column,
          kind: 'categorical',
          items: Object.entries(tr.categoryColors).map(([label, color]) => ({ label, color })),
        });
      } else if (tr.config.kind === 'continuous') {
        const mn = tr.columnMeta.min ?? 0;
        const mx = tr.columnMeta.max ?? 1;
        const fmtBound = (v: number): string => {
          if (Number.isInteger(v)) return String(v);
          const av = Math.abs(v);
          if (av < 0.01) return v.toFixed(4);
          if (av < 0.1) return v.toFixed(3);
          if (av < 10) return v.toFixed(2);
          return v.toFixed(1);
        };
        legendBlocks.push({
          title: tr.config.column,
          kind: 'continuous',
          palette: tr.palette,
          minLabel: fmtBound(mn),
          maxLabel: fmtBound(mx),
        });
      }
    }
    if (showSnpTrack) {
      legendBlocks.push({
        title: input.snpTrackMode === 'aa' ? 'AA / NT' : 'SNPs',
        kind: 'symbol',
        items:
          input.snpTrackMode === 'aa'
            ? [
                { label: 'Non-syn', color: '#D55E00' },
                { label: 'Syn', color: '#56B4E9' },
                { label: 'Gap', color: '#94A3B8' },
              ]
            : [
                { label: 'A', color: NT_COLORS['A']! },
                { label: 'C', color: NT_COLORS['C']! },
                { label: 'G', color: NT_COLORS['G']! },
                { label: 'T', color: NT_COLORS['T']! },
                { label: 'Gap', color: NT_COLORS['-']! },
              ],
      });
    }
    if (showNodeSupports && (visibleStrongSupportCount > 0 || visibleModerateSupportCount > 0)) {
      const supItems: LegendItemSpec[] = [];
      const isBootstrapOnly = !hasPosteriorSupports && hasBootstrapSupports;
      const strongLbl = isBootstrapOnly ? '≥95%' : '≥0.95';
      const modLbl = isBootstrapOnly
        ? `${Math.round(supportThreshold * 100)}–95%`
        : `${supportThreshold.toFixed(2)}–0.95`;
      if (visibleStrongSupportCount > 0) {
        supItems.push({ label: strongLbl, color: INK_PRIMARY, symbol: 'circle-filled' });
      }
      if (visibleModerateSupportCount > 0) {
        supItems.push({ label: modLbl, color: INK_PRIMARY, symbol: 'circle-open' });
      }
      legendBlocks.push({
        title: isBootstrapOnly ? 'Bootstrap' : 'Posterior',
        kind: 'symbol',
        items: supItems,
      });
    }
    if (showHpdBars && hasBeastHeights && input.layoutMode !== 'circular') {
      legendBlocks.push({
        title: 'Node',
        kind: 'symbol',
        items: [{ label: '95% HPD', color: HPD_COLOR, symbol: 'hpd-bar' }],
      });
    }
    if (showRecombination && showSnpTrack) {
      legendBlocks.push({
        title: 'Recomb',
        kind: 'symbol',
        items: [{ label: 'Breakpoint', color: RECOMB_COLOR }],
      });
    }
  }

  const legendPlan = layoutLegends(legendBlocks, marginsPt.left, contentW, baseFontPt);
  const legendReserveH = legendPlan.heightPt > 0 ? legendPlan.heightPt + 6 : 0;

  const axisBandH = showScaleBar || isCalendarAxis ? Math.max(14, axisFontPt * 2.5) : 4;
  // Guaranteed rotated-header top reserve: maxHeaderAdvancePt * sin(angle) + headerFontSizePt + 6
  const trackHeaderReserveH =
    resolvedTracks.length > 0 ? Math.ceil(maxHeaderAdvancePt * sinHdr + trackHeaderFontPt + 6) : 0;
  const genomeHeaderReserveH = showGenomeMap
    ? showRecombination
      ? 42
      : 30
    : showSnpTrack
      ? Math.max(14, baseFontPt * 2.2)
      : 0;
  const headerBandH = Math.max(2, trackHeaderReserveH, genomeHeaderReserveH);
  // Ensure comfortable top page breathing room when angled track headers are enabled
  const finalMarginsPt = {
    ...marginsPt,
    top: resolvedTracks.length > 0 ? Math.max(marginsPt.top, 8) : marginsPt.top,
  };

  // Auto-Fit Page Height ("Show All Tips") dynamically expands figure height for <= 350 tip trees
  let heightPt = baseHeightPt;
  let heightMm = baseHeightMm;
  if (input.autoFitHeight && input.layoutMode !== 'circular' && rowCount <= 350) {
    const labelLineH = measureTextPt('Ag', baseFontPt, 'normal').lineHeight;
    const minRowHeightPt = Math.ceil((labelLineH + 1.8) * 10) / 10;
    const neededPlotH = rowCount * minRowHeightPt;
    const neededTotalPt =
      finalMarginsPt.top + headerBandH + neededPlotH + axisBandH + legendReserveH + finalMarginsPt.bottom;
    if (neededTotalPt > heightPt) {
      heightPt = neededTotalPt;
      heightMm = Number((heightPt * PT_TO_MM).toFixed(2));
    }
  }

  const contentBox: BBox = {
    minX: finalMarginsPt.left,
    minY: finalMarginsPt.top,
    maxX: widthPt - finalMarginsPt.right,
    maxY: heightPt - finalMarginsPt.bottom,
  };

  // Layer 0: Crisp white publication background matching final (possibly auto-fitted) page height
  layerMap.background.push({
    kind: 'rect',
    id: 'page-background',
    x: 0,
    y: 0,
    width: widthPt,
    height: heightPt,
    fill: '#FFFFFF',
    bbox: makeBBox(0, 0, widthPt, heightPt),
    meta: { role: 'background' },
  });

  const plotTop = contentBox.minY + headerBandH;
  const legendTop = contentBox.maxY - legendPlan.heightPt;
  const plotBottom = Math.max(plotTop + 24, contentBox.maxY - legendReserveH - axisBandH);
  const plotH = plotBottom - plotTop;

  const legendBox: BBox | null =
    legendPlan.heightPt > 0
      ? makeBBox(contentBox.minX, legendTop, contentBox.maxX, contentBox.maxY)
      : null;

  const visibleLegendTexts: string[] = [];
  if (legendBox) {
    const emittedLegend = legendPlan.emitAtTopY(legendTop);
    layerMap.legends.push(...emittedLegend.nodes);
    visibleLegendTexts.push(...emittedLegend.texts);
  }

  const tipRows: TipRowCoordinate[] = [];
  const trackRows: TrackRowGeometry[] = [];
  const visibleTipLabelTexts: string[] = [];
  const visibleCladeBracketTexts: string[] = [];
  const visibleAxisTexts: string[] = [];
  const visibleTrackHeaderTexts: string[] = [];

  // =========================================================================
  // CIRCULAR / RADIAL LAYOUT BRANCH (outer-aligned labels + OBB collision test)
  // =========================================================================
  if (input.layoutMode === 'circular') {
    const showCircularLabels = resolvedTipLabelMode === 'all' || resolvedTipLabelMode === 'focal';
    const cx = contentBox.minX + contentW / 2;
    const cy = plotTop + plotH / 2;
    const maxAllowedRadius = Math.min(contentW, plotH) / 2 - 4;
    const labelRingReserve = showCircularLabels ? Math.min(maxAllowedRadius * 0.42, Math.max(30, baseFontPt * 9.5)) : 4;
    const treeRadius = Math.max(22, maxAllowedRadius - labelRingReserve);

    let maxR = 0;
    for (let u = 0; u < n; u++) {
      if (visibleNodeMask[u] && rawX[u]! > maxR) maxR = rawX[u]!;
    }
    if (maxR <= 1e-12) maxR = 1;

    const nodeAngle = new Float64Array(n);
    const nodeRadius = new Float64Array(n);
    const angularSpan = Math.PI * 1.94;
    const startAngle = -Math.PI * 0.97;

    for (let r = 0; r < displayedRows.length; r++) {
      const row = displayedRows[r]!;
      const ang = startAngle + ((r + 0.5) / rowCount) * angularSpan;
      nodeAngle[row.nodeIndex] = ang;
      nodeRadius[row.nodeIndex] = (rawX[row.nodeIndex]! / maxR) * treeRadius;
    }

    for (let i = 0; i < n; i++) {
      const u = post[i]!;
      if (!visibleNodeMask[u] || nodeRowIndex[u] !== -1) continue;
      let minA = Infinity;
      let maxA = -Infinity;
      for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
        if (!visibleNodeMask[c]) continue;
        const a = nodeAngle[c]!;
        if (a < minA) minA = a;
        if (a > maxA) maxA = a;
      }
      nodeAngle[u] = Number.isFinite(minA) ? 0.5 * (minA + maxA) : 0;
      nodeRadius[u] = (rawX[u]! / maxR) * treeRadius;
    }

    for (let u = 0; u < n; u++) {
      if (!visibleNodeMask[u]) continue;
      const p = tree.parent[u]!;
      if (p !== -1 && visibleNodeMask[p]) {
        const ang = nodeAngle[u]!;
        const r0 = nodeRadius[p]!;
        const r1 = nodeRadius[u]!;
        const x1 = cx + r0 * Math.cos(ang);
        const y1 = cy + r0 * Math.sin(ang);
        const x2 = cx + r1 * Math.cos(ang);
        const y2 = cy + r1 * Math.sin(ang);
        const isSel = input.selectedNodeId === u;
        layerMap.branches.push({
          kind: 'line',
          id: `rad-branch-${u}`,
          x1,
          y1,
          x2,
          y2,
          stroke: isSel ? SELECT_COLOR : INK_PRIMARY,
          strokeWidth: isSel ? Math.max(1.2, effectiveBranchStroke * 1.9) : effectiveBranchStroke,
          lineCap: 'round',
          bbox: makeBBox(x1, y1, x2, y2),
          meta: { role: 'branch', nodeIndex: u, interactive: true },
        });
      }

      if (!tree.isTip[u] && !collapsedSet.has(u)) {
        const rArc = nodeRadius[u]!;
        if (rArc > 0.5) {
          let minA = Infinity;
          let maxA = -Infinity;
          for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
            if (!visibleNodeMask[c]) continue;
            const a = nodeAngle[c]!;
            if (a < minA) minA = a;
            if (a > maxA) maxA = a;
          }
          if (Number.isFinite(minA) && maxA - minA > 1e-4) {
            const ax1 = cx + rArc * Math.cos(minA);
            const ay1 = cy + rArc * Math.sin(minA);
            const ax2 = cx + rArc * Math.cos(maxA);
            const ay2 = cy + rArc * Math.sin(maxA);
            const largeArc = maxA - minA > Math.PI ? 1 : 0;
            const d = `M ${ax1.toFixed(3)} ${ay1.toFixed(3)} A ${rArc.toFixed(3)} ${rArc.toFixed(3)} 0 ${largeArc} 1 ${ax2.toFixed(3)} ${ay2.toFixed(3)}`;
            layerMap.branches.push({
              kind: 'path',
              id: `arc-clade-${u}`,
              d,
              stroke: INK_PRIMARY,
              strokeWidth: effectiveBranchStroke,
              lineCap: 'round',
              bbox: makeBBox(cx - rArc, cy - rArc, cx + rArc, cy + rArc),
              meta: { role: 'branch', nodeIndex: u, interactive: true },
            });
          }
        }
      }
    }

    // Outer-ring aligned radial tip labels with exact 2D OBB SAT collision testing!
    const placedLabelObbs: Array<readonly [Point2D, Point2D, Point2D, Point2D]> = [];
    const tipFontPt = Math.max(4.6, baseFontPt * 0.88);
    const labelMetric = measureTextPt('Ag', tipFontPt, 'normal');
    const radialOrder = displayedRows.map((_, i) => i);
    radialOrder.sort((ia, ib) => {
      const aPri = isFocalRow(displayedRows[ia]!) ? 0 : 1;
      const bPri = isFocalRow(displayedRows[ib]!) ? 0 : 1;
      return aPri - bPri || ia - ib;
    });

    const visibleFlags = new Uint8Array(displayedRows.length);
    if (showCircularLabels) {
      const pageBounds = makeBBox(0, 0, widthPt, heightPt);
      for (const idx of radialOrder) {
        const row = displayedRows[idx]!;
        if (resolvedTipLabelMode === 'focal' && !isFocalRow(row)) continue;
        const ang = nodeAngle[row.nodeIndex]!;
        const rTip = nodeRadius[row.nodeIndex]!;
        // Align labels along outer perimeter so zero-length/polytomy tips fan out cleanly without piling at center
        const rAlign = treeRadius;
        const rLabel = rAlign + 3.0;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        const isLeftHalf = cosA < 0;
        const rotDeg = isLeftHalf ? (ang * 180) / Math.PI + 180 : (ang * 180) / Math.PI;
        const anchor: TextAnchor = isLeftHalf ? 'end' : 'start';

        // Optically center label vertically on the radial ray
        const perpOffset = (labelMetric.ascent - labelMetric.descent) * 0.36;
        const perpSign = isLeftHalf ? -1 : 1;
        const lx = cx + rLabel * cosA - perpSign * perpOffset * sinA;
        const ly = cy + rLabel * sinA + perpSign * perpOffset * cosA;

        // Compute exact radial clearance to contentBox boundary along the ray
        const maxAvailW = Math.max(16, labelRingReserve - 4);
        const fitted = fitTextToWidth(row.label, maxAvailW, tipFontPt, 'normal');
        if (!fitted.text) continue;

        const isHi = isFocalRow(row);
        const tNode = makeTextNode(
          `tip-label-${row.nodeIndex}`,
          fitted.text,
          lx,
          ly,
          tipFontPt,
          isHi ? 'bold' : 'normal',
          isHi ? SELECT_COLOR : INK_PRIMARY,
          anchor,
          { role: 'tip-label', nodeIndex: row.nodeIndex, tipName: row.tipName, interactive: true },
          rotDeg
        );

        const obb = computeTextObb(tNode);
        const inside =
          isObbInsideRect(obb, pageBounds, 0) &&
          isObbInsideRect(obb, makeBBox(contentBox.minX, plotTop, contentBox.maxX, plotBottom), 0);
        if (!inside) continue;

        let collides = false;
        for (let k = 0; k < placedLabelObbs.length; k++) {
          if (obbsOverlap(obb, placedLabelObbs[k]!, 0.45)) {
            collides = true;
            break;
          }
        }
        if (collides) continue;

        placedLabelObbs.push(obb);
        visibleFlags[idx] = 1;
        layerMap['tip-labels'].push(tNode);
        visibleTipLabelTexts.push(fitted.text);

        // Subtle dashed radial extension guide from short/zero-length tip out to outer label perimeter
        if (rAlign - rTip > 2.5) {
          const gx1 = cx + (rTip + 1.0) * cosA;
          const gy1 = cy + (rTip + 1.0) * sinA;
          const gx2 = cx + (rAlign - 0.5) * cosA;
          const gy2 = cy + (rAlign - 0.5) * sinA;
          layerMap['grid-and-axes'].push({
            kind: 'line',
            id: `rad-leader-${row.nodeIndex}`,
            x1: gx1,
            y1: gy1,
            x2: gx2,
            y2: gy2,
            stroke: LEADER_COLOR,
            strokeWidth: 0.3,
            dash: [1.4, 1.8],
            bbox: makeBBox(gx1, gy1, gx2, gy2),
            meta: { role: 'axis-line' },
          });
        }
      }
    }

    for (let r = 0; r < displayedRows.length; r++) {
      const row = displayedRows[r]!;
      const ang = nodeAngle[row.nodeIndex]!;
      const rad = nodeRadius[row.nodeIndex]!;
      tipRows.push({
        nodeIndex: row.nodeIndex,
        tipName: row.tipName,
        x: cx + rad * Math.cos(ang),
        y: cy + rad * Math.sin(ang),
        angleRad: ang,
        rowHeight: (angularSpan * treeRadius) / rowCount,
        labelVisible: visibleFlags[r] === 1,
      });
    }

    if (showScaleBar && maxR > 0) {
      const barVal = niceStep(maxR * 0.28, 1);
      const barLen = Math.min(contentW * 0.25, Math.max(16, (barVal / maxR) * treeRadius));
      const actualVal = (barLen / treeRadius) * maxR;
      const sx1 = contentBox.minX + 4;
      const sx2 = sx1 + barLen;
      const sy = plotBottom + 5;
      layerMap['grid-and-axes'].push({
        kind: 'line',
        id: 'scale-bar-line',
        x1: sx1,
        y1: sy,
        x2: sx2,
        y2: sy,
        stroke: INK_PRIMARY,
        strokeWidth: 0.9,
        bbox: makeBBox(sx1, sy, sx2, sy),
        meta: { role: 'scale-bar' },
      });
      const sbText = formatAxisTick(actualVal, barVal, false);
      const sbNode = makeTextNode(
        'scale-bar-label',
        sbText,
        (sx1 + sx2) / 2,
        sy + axisFontPt + 2.5,
        axisFontPt,
        'normal',
        INK_SECONDARY,
        'middle',
        { role: 'axis-label' }
      );
      layerMap['grid-and-axes'].push(sbNode);
      visibleAxisTexts.push(sbText);
    }

    const treeBox = makeBBox(cx - maxAllowedRadius, cy - maxAllowedRadius, cx + maxAllowedRadius, cy + maxAllowedRadius);
    const layers: SceneLayer[] = SCENE_LAYER_NAMES.map((name) => ({ name, nodes: layerMap[name] }));
    const primitiveCount = layers.reduce((acc, l) => acc + l.nodes.length, 0);

    return {
      version: '1.0.0',
      widthPt,
      heightPt,
      widthMm,
      heightMm,
      marginsPt: finalMarginsPt,
      layoutMode: input.layoutMode,
      journalPreset: input.journalPreset,
      resolvedTipLabelMode,
      effectiveBranchStrokePt: effectiveBranchStroke,
      layers,
      tipRows,
      trackRows,
      regions: {
        page: makeBBox(0, 0, widthPt, heightPt),
        content: contentBox,
        tree: treeBox,
        tipLabels: treeBox,
        metadataTracks: null,
        snpHighlighter: null,
        genomeMap: null,
        legend: legendBox,
      },
      visibleTipLabelTexts,
      visibleCladeBracketTexts,
      visibleAxisTexts,
      visibleTrackHeaderTexts,
      visibleLegendTexts,
      stats: {
        totalNodes: n,
        renderedTips: displayedRows.length,
        visibleTipLabels: visibleTipLabelTexts.length,
        collapsedClades: collapsedCladeCount,
        primitiveCount,
      },
    };
  }

  // =========================================================================
  // RECTANGULAR / CLADOGRAM / TIME-SCALED LAYOUT BRANCH
  // =========================================================================
  const rowHeight = plotH / rowCount;
  const tipFontPt = Math.max(
    4.6,
    Math.min(baseFontPt, rowHeight * 0.78 > 4.6 ? Math.min(baseFontPt, rowHeight * 0.78) : baseFontPt)
  );

  // Precompute Clade Brackets or Focal rows so horizontal corridor space is budgeted accurately
  let cladeBrackets: CladeBracketSpan[] = [];
  const bracketFontPt = Math.max(5.0, Math.min(baseFontPt * 0.92, 6.6));
  const bracketTickW = 3.0;
  const bracketTextGap = 3.0;
  let bracketGap = 0;
  let bracketW = 0;

  if (resolvedTipLabelMode === 'clade-brackets' && bracketColumnName && metaTable) {
    const colVals = displayedRows.map((row) => {
      const rec = metaTable.rowsByTipName[row.tipName];
      const raw = rec ? rec[bracketColumnName!] : null;
      return raw !== null && raw !== undefined ? String(raw) : null;
    });
    cladeBrackets = computeCladeBrackets(colVals, 0.02);
    if (cladeBrackets.length > 0) {
      let maxBrkTxtW = 0;
      for (const brk of cladeBrackets) {
        const w = measureTextPt(brk.displayText, bracketFontPt, 'bold').width;
        if (w > maxBrkTxtW) maxBrkTxtW = w;
      }
      bracketGap = 4.0;
      bracketW = Math.min(contentW * 0.24, bracketTickW + bracketTextGap + maxBrkTxtW + 2.0);
    }
  }

  let focalRowIndices: number[] = [];
  let focalFontPt = Math.max(4.7, Math.min(baseFontPt * 0.92, 6.2));
  if (resolvedTipLabelMode === 'focal') {
    const allFocal: number[] = [];
    for (let r = 0; r < displayedRows.length; r++) {
      if (isFocalRow(displayedRows[r]!)) allFocal.push(r);
    }
    // Cap focal callouts to fit cleanly vertically within plotH
    const minSlotH = measureTextPt('Ag', 4.6, 'bold').lineHeight + 1.4;
    const maxSlots = Math.max(1, Math.min(60, Math.floor(plotH / Math.max(4, minSlotH))));
    if (allFocal.length <= maxSlots) {
      focalRowIndices = allFocal;
    } else {
      // Evenly stratified representatives if regex matches hundreds of tips
      for (let k = 0; k < maxSlots; k++) {
        const pick = Math.floor((k * (allFocal.length - 1)) / Math.max(1, maxSlots - 1));
        focalRowIndices.push(allFocal[pick]!);
      }
    }
  }

  // Right-edge overhang: when clade brackets sit right of tracks (no SNP track), angled track headers lean cleanly above brackets
  const pageRightOverhangPt = showSnpTrack
    ? 0
    : Math.max(0, metaRightOverhangPt - (bracketW > 0 ? bracketGap + bracketW : 0));
  const usableHorizontalW = Math.max(40, contentW - pageRightOverhangPt - bracketW - bracketGap);

  const snpW = showSnpTrack
    ? Math.max(48, Math.min(185, usableHorizontalW * (resolvedTracks.length > 0 ? 0.27 : 0.34)))
    : 0;
  const snpGap = showSnpTrack
    ? resolvedTracks.length > 0
      ? Math.max(5.0, metaRightOverhangPt + 3.0)
      : 5.0
    : 0;

  const metaW =
    resolvedTracks.length > 0
      ? resolvedTracks.reduce((a, t) => a + t.widthPt, 0) + Math.max(0, resolvedTracks.length - 1) * trackGap
      : 0;
  const metaGap = resolvedTracks.length > 0 ? 3.5 : 0;

  const remainingForTreeAndLabels = Math.max(40, usableHorizontalW - snpW - snpGap - metaW - metaGap);
  let labelW = 0;
  let labelGap = 0;

  if (resolvedTipLabelMode === 'all') {
    let maxMeasuredTipW = 0;
    const stride = Math.max(1, Math.floor(displayedRows.length / 160));
    for (let i = 0; i < displayedRows.length; i += stride) {
      const w = measureTextPt(displayedRows[i]!.label, tipFontPt, 'normal').width;
      if (w > maxMeasuredTipW) maxMeasuredTipW = w;
    }
    const maxLabelShare =
      widthMm <= 95 && (showSnpTrack || resolvedTracks.length > 0)
        ? 0.31
        : showSnpTrack || resolvedTracks.length > 0
          ? 0.35
          : 0.42;
    labelW = Math.min(Math.max(30, maxMeasuredTipW + 2.0), remainingForTreeAndLabels * maxLabelShare);
    labelGap = 2.8;
  } else if (resolvedTipLabelMode === 'focal' && focalRowIndices.length > 0) {
    // Allow slightly tighter font (down to 4.5 pt) so long GISAID focal accessions render 100% verbatim without ellipsis
    const maxFocalShare = showSnpTrack ? 0.42 : 0.48;
    const maxAllowedFocalW = remainingForTreeAndLabels * maxFocalShare;
    const measureMaxFocalW = (pt: number): number => {
      let mx = 0;
      for (const r of focalRowIndices) {
        const w = measureTextPt(displayedRows[r]!.label, pt, 'bold').width;
        if (w > mx) mx = w;
      }
      return mx;
    };
    let maxFocalW = measureMaxFocalW(focalFontPt);
    if (maxFocalW + 2.0 > maxAllowedFocalW) {
      const ratio = (maxAllowedFocalW - 2.0) / Math.max(1, maxFocalW);
      focalFontPt = Math.max(4.5, Number((focalFontPt * ratio).toFixed(2)));
      maxFocalW = measureMaxFocalW(focalFontPt);
    }
    labelW = Math.min(Math.max(34, maxFocalW + 2.5), maxAllowedFocalW);
    labelGap = 13.5; // crisp callout elbow corridor
  }
  // In 'clade-brackets' and 'off' (or 'focal' with 0 focal tips), labelW = 0 & labelGap = 0 -> 100% reclaimed!

  const treeW = Math.max(36, remainingForTreeAndLabels - labelW - labelGap);

  const treeMinX = contentBox.minX;
  const treeMaxX = treeMinX + treeW;
  const labelMinX = treeMaxX + labelGap;
  const labelMaxX = labelMinX + labelW;
  const metaMinX = labelMaxX + (resolvedTracks.length > 0 ? metaGap : 0);
  const metaMaxX = metaMinX + metaW;
  const snpMinX = (resolvedTracks.length > 0 ? metaMaxX : labelMaxX) + (showSnpTrack ? snpGap : 0);
  const snpMaxX = snpMinX + snpW;
  const bracketAnchorLeftX = showSnpTrack
    ? snpMaxX
    : resolvedTracks.length > 0
      ? metaMaxX
      : labelMaxX;
  const bracketMinX = bracketAnchorLeftX + bracketGap;
  const bracketMaxX = bracketMinX + bracketW;

  const treeRegion = makeBBox(treeMinX, plotTop, treeMaxX, plotBottom);
  const tipLabelsRegion =
    bracketW > 0
      ? makeBBox(bracketMinX, plotTop, bracketMaxX, plotBottom)
      : makeBBox(labelMinX, plotTop, labelMaxX, plotBottom);
  const metadataRegion = resolvedTracks.length > 0 ? makeBBox(metaMinX, plotTop, metaMaxX, plotBottom) : null;
  const snpRegion = showSnpTrack ? makeBBox(snpMinX, plotTop, snpMaxX, plotBottom) : null;
  const genomeMapRegion =
    showGenomeMap && snpRegion ? makeBBox(snpMinX, contentBox.minY, snpMaxX, plotTop - 3) : null;

  // 4. Compute X domain INCLUDING all visible HPD intervals so zero HPD bars EVER clip outside margins!
  let xDomainMin = Infinity;
  let xDomainMax = -Infinity;
  const hpdRawRange = new Map<number, [number, number]>();
  const refDateForHpd = Number.isFinite(calendarRefMaxDate) ? calendarRefMaxDate : maxRootDist;

  for (let u = 0; u < n; u++) {
    if (!visibleNodeMask[u]) continue;
    const xVal = rawX[u]!;
    if (xVal < xDomainMin) xDomainMin = xVal;
    if (xVal > xDomainMax) xDomainMax = xVal;

    if (showHpdBars && input.layoutMode !== 'cladogram') {
      const hpd = tree.annotations[u]?.height95Hpd;
      if (hpd) {
        let loX: number;
        let hiX: number;
        if (isCalendarAxis) {
          loX = refDateForHpd - hpd[1];
          hiX = refDateForHpd - hpd[0];
        } else {
          const nodeHeight = tree.annotations[u]?.height;
          if (nodeHeight !== undefined && Number.isFinite(nodeHeight)) {
            loX = xVal - (hpd[1] - nodeHeight);
            hiX = xVal + (nodeHeight - hpd[0]);
          } else {
            loX = Math.max(0, maxRootDist - hpd[1]);
            hiX = Math.max(0, maxRootDist - hpd[0]);
          }
        }
        if (loX > hiX) [loX, hiX] = [hiX, loX];
        hpdRawRange.set(u, [loX, hiX]);
        if (loX < xDomainMin) xDomainMin = loX;
        if (hiX > xDomainMax) xDomainMax = hiX;
      }
    }
  }

  for (const row of displayedRows) {
    if (row.isCollapsedClade) {
      if (row.collapsedMaxXRaw > xDomainMax) xDomainMax = row.collapsedMaxXRaw;
      if (row.collapsedMinXRaw < xDomainMin) xDomainMin = row.collapsedMinXRaw;
    }
  }

  if (!Number.isFinite(xDomainMin) || !Number.isFinite(xDomainMax)) {
    xDomainMin = 0;
    xDomainMax = 1;
  }
  if (xDomainMax - xDomainMin < 1e-12) {
    xDomainMax = xDomainMin + 1;
  }

  const xSpan = xDomainMax - xDomainMin;
  const innerPadX = 1.0;
  const usableTreeW = Math.max(10, treeW - innerPadX * 2);
  const mapX = (val: number): number => treeMinX + innerPadX + ((val - xDomainMin) / xSpan) * usableTreeW;

  // 5. Compute exact node (x, y) coordinates (rows locked to exact center y_r!)
  const nodeX = new Float64Array(n);
  const nodeY = new Float64Array(n);

  for (let r = 0; r < displayedRows.length; r++) {
    const row = displayedRows[r]!;
    nodeX[row.nodeIndex] = mapX(rawX[row.nodeIndex]!);
    nodeY[row.nodeIndex] = plotTop + (r + 0.5) * rowHeight;
  }

  for (let i = 0; i < n; i++) {
    const u = post[i]!;
    if (!visibleNodeMask[u] || nodeRowIndex[u] !== -1) continue;
    nodeX[u] = mapX(rawX[u]!);
    let minY = Infinity;
    let maxY = -Infinity;
    for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
      if (!visibleNodeMask[c]) continue;
      const cy = nodeY[c]!;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
    }
    nodeY[u] = Number.isFinite(minY) ? 0.5 * (minY + maxY) : plotTop + plotH / 2;
  }

  // 6. Layer: grid-and-axes
  if (isCalendarAxis) {
    const targetTicks = Math.max(3, Math.min(7, Math.floor(treeW / 38)));
    const step = niceStep(xSpan, targetTicks);
    const firstTick = Math.ceil((xDomainMin - 1e-9) / step) * step;
    const axisY = plotBottom + 3;

    layerMap['grid-and-axes'].push({
      kind: 'line',
      id: 'time-axis-line',
      x1: treeMinX,
      y1: axisY,
      x2: treeMaxX,
      y2: axisY,
      stroke: AXIS_COLOR,
      strokeWidth: 0.6,
      bbox: makeBBox(treeMinX, axisY, treeMaxX, axisY),
      meta: { role: 'axis-line' },
    });

    let lastTickLabelMaxX = -Infinity;
    let tickIdx = 0;
    for (let t = firstTick; t <= xDomainMax + step * 1e-6; t += step) {
      const tx = mapX(t);
      if (tx < treeMinX - 0.1 || tx > treeMaxX + 0.1) continue;

      layerMap['grid-and-axes'].push({
        kind: 'line',
        id: `time-grid-${tickIdx}`,
        x1: tx,
        y1: plotTop,
        x2: tx,
        y2: plotBottom,
        stroke: GRID_COLOR,
        strokeWidth: 0.4,
        dash: [2, 2],
        bbox: makeBBox(tx, plotTop, tx, plotBottom),
        meta: { role: 'axis-line' },
      });

      layerMap['grid-and-axes'].push({
        kind: 'line',
        id: `time-tick-${tickIdx}`,
        x1: tx,
        y1: axisY,
        x2: tx,
        y2: axisY + 2.5,
        stroke: AXIS_COLOR,
        strokeWidth: 0.55,
        bbox: makeBBox(tx, axisY, tx, axisY + 2.5),
        meta: { role: 'axis-line' },
      });

      const labelStr = formatAxisTick(t, step, true);
      const lblMetrics = measureTextPt(labelStr, axisFontPt, 'normal');
      let anchor: TextAnchor = 'middle';
      let lx = tx;
      if (tx - lblMetrics.width / 2 < contentBox.minX) {
        anchor = 'start';
        lx = contentBox.minX;
      } else if (tx + lblMetrics.width / 2 > treeMaxX) {
        anchor = 'end';
        lx = treeMaxX;
      }

      const tNode = makeTextNode(
        `time-label-${tickIdx}`,
        labelStr,
        lx,
        axisY + 2.5 + lblMetrics.ascent + 1.2,
        axisFontPt,
        'normal',
        INK_SECONDARY,
        anchor,
        { role: 'axis-label' }
      );

      if (tNode.bbox.minX >= lastTickLabelMaxX + 3 && tNode.bbox.maxY <= contentBox.maxY) {
        layerMap['grid-and-axes'].push(tNode);
        visibleAxisTexts.push(labelStr);
        lastTickLabelMaxX = tNode.bbox.maxX;
      }
      tickIdx++;
    }
  } else if (showScaleBar && input.layoutMode !== 'cladogram') {
    const stepVal = niceStep(xSpan * 0.25, 1);
    const barPx = Math.max(18, Math.min(treeW * 0.35, (stepVal / xSpan) * usableTreeW));
    const exactVal = (barPx / usableTreeW) * xSpan;
    const displayVal = Math.abs(exactVal - stepVal) / Math.max(1e-12, stepVal) < 0.05 ? stepVal : exactVal;

    const sx1 = treeMinX + innerPadX;
    const sx2 = sx1 + barPx;
    const sy = plotBottom + 5;
    layerMap['grid-and-axes'].push({
      kind: 'line',
      id: 'scale-bar-line',
      x1: sx1,
      y1: sy,
      x2: sx2,
      y2: sy,
      stroke: INK_PRIMARY,
      strokeWidth: 0.85,
      bbox: makeBBox(sx1, sy, sx2, sy),
      meta: { role: 'scale-bar' },
    });
    layerMap['grid-and-axes'].push({
      kind: 'line',
      id: 'scale-bar-cap-l',
      x1: sx1,
      y1: sy - 1.8,
      x2: sx1,
      y2: sy + 1.8,
      stroke: INK_PRIMARY,
      strokeWidth: 0.7,
      bbox: makeBBox(sx1, sy - 1.8, sx1, sy + 1.8),
      meta: { role: 'scale-bar' },
    });
    layerMap['grid-and-axes'].push({
      kind: 'line',
      id: 'scale-bar-cap-r',
      x1: sx2,
      y1: sy - 1.8,
      x2: sx2,
      y2: sy + 1.8,
      stroke: INK_PRIMARY,
      strokeWidth: 0.7,
      bbox: makeBBox(sx2, sy - 1.8, sx2, sy + 1.8),
      meta: { role: 'scale-bar' },
    });

    const sbText = formatAxisTick(displayVal, stepVal, false);
    const lblM = measureTextPt(sbText, axisFontPt, 'normal');
    const sbNode = makeTextNode(
      'scale-bar-label',
      sbText,
      (sx1 + sx2) / 2,
      sy + lblM.ascent + 2.2,
      axisFontPt,
      'normal',
      INK_SECONDARY,
      'middle',
      { role: 'axis-label' }
    );
    layerMap['grid-and-axes'].push(sbNode);
    visibleAxisTexts.push(sbText);
  }

  // 7. Layer: hpd-bars
  if (showHpdBars && hpdRawRange.size > 0) {
    const barH = Math.max(1.4, Math.min(3.2, rowHeight * 0.42));
    for (const [u, [loRaw, hiRaw]] of hpdRawRange.entries()) {
      if (!visibleNodeMask[u] || tree.isTip[u]) continue;
      const x1 = Math.max(treeMinX, Math.min(treeMaxX, mapX(loRaw)));
      const x2 = Math.max(treeMinX, Math.min(treeMaxX, mapX(hiRaw)));
      const w = Math.max(0.8, x2 - x1);
      const y = nodeY[u]! - barH / 2;
      layerMap['hpd-bars'].push({
        kind: 'rect',
        id: `hpd-bar-${u}`,
        x: x1,
        y,
        width: w,
        height: barH,
        rx: barH / 2,
        fill: HPD_COLOR,
        opacity: 0.48,
        bbox: makeBBox(x1, y, x1 + w, y + barH),
        meta: { role: 'hpd-bar', nodeIndex: u, interactive: true },
      });
    }
  }

  const getBranchColor = (nodeIdx: number): string => {
    if (input.selectedNodeId === nodeIdx) return SELECT_COLOR;
    if (highlightedTips.has(nodeIdx)) return HIGHLIGHT_COLOR;
    if (branchColorCol && branchCategoryColors) {
      const tv = tree.annotations[nodeIdx]?.traits[branchColorCol];
      if (typeof tv === 'string' && branchCategoryColors[tv]) {
        return branchCategoryColors[tv]!;
      }
      if (tree.isTip[nodeIdx] && metaTable) {
        const mv = metaTable.rowsByTipName[tree.names[nodeIdx] ?? '']?.[branchColorCol];
        if (typeof mv === 'string' && branchCategoryColors[mv]) {
          return branchCategoryColors[mv]!;
        }
      }
    }
    return INK_PRIMARY;
  };

  // 8. Layer: branches + collapsed clade triangles (using density-aware or user-configured effectiveBranchStroke)
  for (let u = 0; u < n; u++) {
    if (!visibleNodeMask[u]) continue;
    const ux = nodeX[u]!;
    const uy = nodeY[u]!;
    const p = tree.parent[u]!;

    if (p !== -1 && visibleNodeMask[p]) {
      const px = nodeX[p]!;
      const stroke = getBranchColor(u);
      const isAccented = input.selectedNodeId === u || highlightedTips.has(u) || pinnedFocalTips.has(u);
      layerMap.branches.push({
        kind: 'line',
        id: `branch-h-${u}`,
        x1: px,
        y1: uy,
        x2: ux,
        y2: uy,
        stroke,
        strokeWidth: isAccented ? Math.max(0.85, effectiveBranchStroke * 2.2) : effectiveBranchStroke,
        lineCap: 'round',
        bbox: makeBBox(px, uy, ux, uy),
        meta: { role: 'branch', nodeIndex: u, interactive: true },
      });
    }

    if (!tree.isTip[u] && !collapsedSet.has(u)) {
      let minCy = Infinity;
      let maxCy = -Infinity;
      for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
        if (!visibleNodeMask[c]) continue;
        const cy = nodeY[c]!;
        if (cy < minCy) minCy = cy;
        if (cy > maxCy) maxCy = cy;
      }
      if (Number.isFinite(minCy) && maxCy > minCy) {
        const stroke = getBranchColor(u);
        layerMap.branches.push({
          kind: 'line',
          id: `branch-v-${u}`,
          x1: ux,
          y1: minCy,
          x2: ux,
          y2: maxCy,
          stroke,
          strokeWidth: input.selectedNodeId === u ? Math.max(0.85, effectiveBranchStroke * 2.2) : effectiveBranchStroke,
          lineCap: 'round',
          bbox: makeBBox(ux, minCy, ux, maxCy),
          meta: { role: 'branch', nodeIndex: u, interactive: true },
        });
      }
    }
  }

  for (let r = 0; r < displayedRows.length; r++) {
    const row = displayedRows[r]!;
    if (!row.isCollapsedClade) continue;
    const u = row.nodeIndex;
    const ux = nodeX[u]!;
    const uy = nodeY[u]!;
    const rightX = Math.max(ux + 8, Math.min(treeMaxX, mapX(row.collapsedMaxXRaw)));
    const halfH = Math.max(2.2, Math.min(10, rowHeight * 0.42));
    const d = `M ${ux.toFixed(3)} ${uy.toFixed(3)} L ${rightX.toFixed(3)} ${(uy - halfH).toFixed(3)} L ${rightX.toFixed(3)} ${(uy + halfH).toFixed(3)} Z`;
    const fill = input.selectedNodeId === u ? '#FFEDD5' : '#E2E8F0';
    const stroke = input.selectedNodeId === u ? SELECT_COLOR : INK_SECONDARY;
    layerMap.branches.push({
      kind: 'path',
      id: `collapsed-clade-${u}`,
      d,
      fill,
      stroke,
      strokeWidth: 0.7,
      lineJoin: 'round',
      bbox: makeBBox(ux, uy - halfH, rightX, uy + halfH),
      meta: { role: 'collapsed-clade', nodeIndex: u, interactive: true },
    });
  }

  const focalIndexSet = new Set(focalRowIndices);
  for (let r = 0; r < displayedRows.length; r++) {
    const row = displayedRows[r]!;
    const u = row.nodeIndex;
    const isFocalDot = resolvedTipLabelMode === 'focal' && focalIndexSet.has(r);
    if (highlightedTips.has(u) || searchMatchedTips.has(u) || pinnedFocalTips.has(u) || isFocalDot) {
      const tx = nodeX[u]!;
      const ty = nodeY[u]!;
      const rad = isFocalDot ? 1.55 : Math.max(1.4, Math.min(2.6, rowHeight * 0.35));
      layerMap.branches.push({
        kind: 'circle',
        id: `tip-highlight-${u}`,
        cx: tx,
        cy: ty,
        r: rad,
        fill: highlightedTips.has(u) || pinnedFocalTips.has(u) || isFocalDot ? SELECT_COLOR : HIGHLIGHT_COLOR,
        stroke: '#FFFFFF',
        strokeWidth: 0.35,
        bbox: makeBBox(tx - rad, ty - rad, tx + rad, ty + rad),
        meta: { role: 'branch', nodeIndex: u, tipName: row.tipName, interactive: true },
      });
    }
  }

  // 9. Layer: node-supports (unified thresholds matching legend: >=0.95 filled, [threshold, 0.95) open)
  if (showNodeSupports && rowCount <= 1500) {
    const placedSupportBoxes: BBox[] = [];
    const supFontPt = Math.max(4.4, baseFontPt * 0.74);
    const dotR = Math.max(1.0, Math.min(2.0, rowHeight * 0.25));
    const showSupportText = rowCount <= 60;

    for (let u = 0; u < n; u++) {
      if (!visibleNodeMask[u] || tree.isTip[u] || u === tree.rootIndex) continue;
      const ann = tree.annotations[u];
      if (!ann) continue;
      let normSup: number | null = null;
      let displayStr = '';
      if (ann.posterior !== undefined && Number.isFinite(ann.posterior)) {
        normSup = ann.posterior;
        displayStr = ann.posterior.toFixed(2);
      } else if (ann.bootstrap !== undefined && Number.isFinite(ann.bootstrap)) {
        normSup = ann.bootstrap > 1 ? ann.bootstrap / 100 : ann.bootstrap;
        displayStr = ann.bootstrap > 1 ? String(Math.round(ann.bootstrap)) : ann.bootstrap.toFixed(2);
      }
      if (normSup === null || normSup < supportThreshold) continue;

      const ux = nodeX[u]!;
      const uy = nodeY[u]!;
      const isStrong = normSup >= STRONG_SUPPORT_THRESHOLD;

      layerMap['node-supports'].push({
        kind: 'circle',
        id: `support-dot-${u}`,
        cx: ux,
        cy: uy,
        r: dotR,
        fill: isStrong ? INK_PRIMARY : '#FFFFFF',
        stroke: INK_PRIMARY,
        strokeWidth: 0.55,
        bbox: makeBBox(ux - dotR, uy - dotR, ux + dotR, uy + dotR),
        meta: { role: 'node-support', nodeIndex: u, value: normSup, interactive: true },
      });

      if (showSupportText) {
        const lx = ux - dotR - 1.5;
        const ly = uy - 1.2;
        const tNode = makeTextNode(
          `support-txt-${u}`,
          displayStr,
          lx,
          ly,
          supFontPt,
          'normal',
          INK_MUTED,
          'end',
          { role: 'node-support', nodeIndex: u, value: normSup }
        );
        const inside =
          tNode.bbox.minX >= treeMinX &&
          tNode.bbox.maxX <= treeMaxX &&
          tNode.bbox.minY >= plotTop &&
          tNode.bbox.maxY <= plotBottom;
        if (inside && !placedSupportBoxes.some((b) => boxesOverlap(tNode.bbox, b, 0.8))) {
          placedSupportBoxes.push(tNode.bbox);
          layerMap['node-supports'].push(tNode);
        }
      }
    }
  }

  // 10. Layer: tip-labels (Mode-aware: 'all' | 'focal' | 'clade-brackets' | 'off')
  const tipLabelVisible = new Uint8Array(displayedRows.length);

  if (resolvedTipLabelMode === 'all' && labelW > 8) {
    const sampleM = measureTextPt('Ag', tipFontPt, 'normal');
    const baselineOffset = (sampleM.ascent - sampleM.descent) * 0.36;
    const minVerticalGap = 0.55;
    const placedYIntervals: Array<[number, number]> = [];

    const canPlaceInterval = (yMin: number, yMax: number): boolean => {
      if (yMin < contentBox.minY || yMax > contentBox.maxY) return false;
      for (let i = 0; i < placedYIntervals.length; i++) {
        const iv = placedYIntervals[i]!;
        if (yMin - minVerticalGap < iv[1] && yMax + minVerticalGap > iv[0]) {
          return false;
        }
      }
      return true;
    };

    const tryPlaceRow = (r: number): void => {
      const row = displayedRows[r]!;
      const yCenter = plotTop + (r + 0.5) * rowHeight;
      const yBase = yCenter + baselineOffset;
      const isPriority = isFocalRow(row);
      const weight: FontWeight = isPriority || row.isCollapsedClade ? 'bold' : 'normal';
      const fitted = fitTextToWidth(row.label, labelW - 0.8, tipFontPt, weight);
      if (!fitted.text) return;

      const yMin = yBase - fitted.metrics.ascent;
      const yMax = yBase + fitted.metrics.descent;
      if (!canPlaceInterval(yMin, yMax)) return;

      placedYIntervals.push([yMin, yMax]);
      tipLabelVisible[r] = 1;

      const tNode = makeTextNode(
        `tip-label-${row.nodeIndex}`,
        fitted.text,
        labelMinX,
        yBase,
        tipFontPt,
        weight,
        isPriority ? SELECT_COLOR : row.isCollapsedClade ? INK_SECONDARY : INK_PRIMARY,
        'start',
        { role: 'tip-label', nodeIndex: row.nodeIndex, tipName: row.tipName, interactive: true }
      );
      layerMap['tip-labels'].push(tNode);
      visibleTipLabelTexts.push(fitted.text);

      // Optional hairline dashed leader connector from tip endpoint to aligned tip label
      if (showTipLeaderLines && rowCount <= 350) {
        const tipEndX = row.isCollapsedClade
          ? Math.max(nodeX[row.nodeIndex]! + 8, Math.min(treeMaxX, mapX(row.collapsedMaxXRaw)))
          : nodeX[row.nodeIndex]!;
        if (labelMinX - tipEndX > 3.0) {
          layerMap['grid-and-axes'].push({
            kind: 'line',
            id: `leader-${row.nodeIndex}`,
            x1: tipEndX + 1.2,
            y1: yCenter,
            x2: labelMinX - 1.5,
            y2: yCenter,
            stroke: LEADER_COLOR,
            strokeWidth: 0.3,
            dash: [1.5, 1.8],
            bbox: makeBBox(tipEndX + 1.2, yCenter, labelMinX - 1.5, yCenter),
            meta: { role: 'axis-line' },
          });
        }
      }
    };

    for (let r = 0; r < displayedRows.length; r++) {
      const row = displayedRows[r]!;
      if (row.isCollapsedClade || isFocalRow(row)) {
        tryPlaceRow(r);
      }
    }

    const minRowSpacing = Math.max(1, Math.floor((sampleM.lineHeight + minVerticalGap) / Math.max(1e-6, rowHeight)));
    for (let r = 0; r < displayedRows.length; r += minRowSpacing > 2 ? minRowSpacing : 1) {
      if (tipLabelVisible[r]) continue;
      tryPlaceRow(r);
    }
  } else if (resolvedTipLabelMode === 'focal' && focalRowIndices.length > 0 && labelW > 8) {
    // Focal Callouts mode: deterministic 1D PAV non-overlap repulsion + crisp hairline elbow callouts
    const focalMetric = measureTextPt('Ag', focalFontPt, 'bold');
    const baselineOffset = (focalMetric.ascent - focalMetric.descent) * 0.36;
    const minSpacing = focalMetric.lineHeight + 1.4;
    const halfH = focalMetric.lineHeight * 0.55;
    const anchors = focalRowIndices.map((r) => plotTop + (r + 0.5) * rowHeight);
    const resolvedYs = resolveCalloutPositions(
      anchors,
      minSpacing,
      plotTop + halfH,
      Math.max(plotTop + halfH, plotBottom - halfH)
    );

    const knee1X = treeMaxX + 2.0;
    const knee2X = labelMinX - 3.5;
    const labelEndX = labelMinX - 1.2;

    for (let k = 0; k < focalRowIndices.length; k++) {
      const r = focalRowIndices[k]!;
      const row = displayedRows[r]!;
      const tipY = anchors[k]!;
      const labelY = resolvedYs[k]!;
      const yBase = labelY + baselineOffset;
      const fitted = fitTextToWidth(row.label, labelW - 0.5, focalFontPt, 'bold');
      if (!fitted.text) continue;

      tipLabelVisible[r] = 1;
      const tipEndX = row.isCollapsedClade
        ? Math.max(nodeX[row.nodeIndex]! + 8, Math.min(treeMaxX, mapX(row.collapsedMaxXRaw)))
        : nodeX[row.nodeIndex]!;
      const startX = Math.min(knee1X, tipEndX + 1.8);

      // Crisp 3-segment hairline elbow/angled callout connector (0.35 pt, #64748B)
      const elbowD =
        Math.abs(labelY - tipY) < 0.35
          ? `M ${startX.toFixed(3)} ${tipY.toFixed(3)} L ${labelEndX.toFixed(3)} ${tipY.toFixed(3)}`
          : `M ${startX.toFixed(3)} ${tipY.toFixed(3)} L ${knee1X.toFixed(3)} ${tipY.toFixed(3)} L ${knee2X.toFixed(3)} ${labelY.toFixed(3)} L ${labelEndX.toFixed(3)} ${labelY.toFixed(3)}`;
      layerMap['grid-and-axes'].push({
        kind: 'path',
        id: `focal-callout-${row.nodeIndex}`,
        d: elbowD,
        stroke: INK_MUTED,
        strokeWidth: 0.35,
        lineCap: 'round',
        lineJoin: 'round',
        bbox: makeBBox(startX, Math.min(tipY, labelY), labelEndX, Math.max(tipY, labelY)),
        meta: { role: 'callout-line', nodeIndex: row.nodeIndex },
      });

      const tNode = makeTextNode(
        `tip-label-${row.nodeIndex}`,
        fitted.text,
        labelMinX,
        yBase,
        focalFontPt,
        'bold',
        INK_PRIMARY,
        'start',
        { role: 'tip-label', nodeIndex: row.nodeIndex, tipName: row.tipName, interactive: true }
      );
      layerMap['tip-labels'].push(tNode);
      visibleTipLabelTexts.push(fitted.text);
    }
  } else if (resolvedTipLabelMode === 'clade-brackets' && cladeBrackets.length > 0 && bracketW > 8) {
    // Clade Brackets mode: crisp vertical brackets (0.6 pt, #475569) + bold centered clade names & counts
    const brkMetric = measureTextPt('Ag', bracketFontPt, 'bold');
    const baselineOffset = (brkMetric.ascent - brkMetric.descent) * 0.36;
    const minSpacing = brkMetric.lineHeight + 1.5;
    const halfH = brkMetric.lineHeight * 0.55;
    const rawCenters = cladeBrackets.map(
      (b) => plotTop + ((b.startRow + b.endRow + 1) * 0.5) * rowHeight
    );
    const labelYs = resolveCalloutPositions(
      rawCenters,
      minSpacing,
      plotTop + halfH,
      Math.max(plotTop + halfH, plotBottom - halfH)
    );

    const spineX = bracketMinX + bracketTickW;
    const textX = spineX + bracketTextGap;
    const maxBrkTxtW = Math.max(12, bracketMaxX - textX);

    for (let i = 0; i < cladeBrackets.length; i++) {
      const brk = cladeBrackets[i]!;
      const rawTop = plotTop + brk.startRow * rowHeight;
      const rawBot = plotTop + (brk.endRow + 1) * rowHeight;
      const spanH = rawBot - rawTop;
      const pad = Math.min(1.6, spanH * 0.06);
      const y1 = rawTop + pad;
      const y2 = Math.max(y1 + 1.0, rawBot - pad);

      // Bracket path: inward top serif -> vertical spine -> inward bottom serif
      const brkD = `M ${(spineX - bracketTickW).toFixed(3)} ${y1.toFixed(3)} L ${spineX.toFixed(3)} ${y1.toFixed(3)} L ${spineX.toFixed(3)} ${y2.toFixed(3)} L ${(spineX - bracketTickW).toFixed(3)} ${y2.toFixed(3)}`;
      layerMap['tip-labels'].push({
        kind: 'path',
        id: `clade-bracket-${i}`,
        d: brkD,
        stroke: INK_SECONDARY,
        strokeWidth: 0.6,
        lineCap: 'square',
        lineJoin: 'miter',
        bbox: makeBBox(spineX - bracketTickW, y1, spineX, y2),
        meta: { role: 'clade-bracket', column: bracketColumnName ?? undefined, value: brk.label },
      });

      const fitted = fitTextToWidth(brk.displayText, maxBrkTxtW, bracketFontPt, 'bold');
      if (!fitted.text) continue;
      const labelY = labelYs[i]!;
      const tNode = makeTextNode(
        `clade-bracket-lbl-${i}`,
        fitted.text,
        textX,
        labelY + baselineOffset,
        bracketFontPt,
        'bold',
        INK_PRIMARY,
        'start',
        { role: 'clade-bracket', column: bracketColumnName ?? undefined, value: brk.label }
      );
      layerMap['tip-labels'].push(tNode);
      visibleTipLabelTexts.push(fitted.text);
      visibleCladeBracketTexts.push(fitted.text);
    }
  }

  for (let r = 0; r < displayedRows.length; r++) {
    const row = displayedRows[r]!;
    const yCenter = plotTop + (r + 0.5) * rowHeight;
    tipRows.push({
      nodeIndex: row.nodeIndex,
      tipName: row.tipName,
      x: nodeX[row.nodeIndex]!,
      y: yCenter,
      rowHeight,
      labelVisible: tipLabelVisible[r] === 1,
    });
  }

  // 11. Layer: metadata-tracks (100% uncullable -58 deg headers + distinct palettes + binary flag styling!)
  if (resolvedTracks.length > 0 && metaTable && metadataRegion) {
    const cellH = rowHeight >= 5.0 ? rowHeight - 0.45 : rowHeight;
    const rawBinSize = rowHeight < 0.45 ? Math.ceil(2.1 / Math.max(1e-6, rowHeight)) : 1;
    const binSize = rawBinSize > 1 ? (rawBinSize % 2 === 0 ? rawBinSize + 1 : rawBinSize) : 1;

    let curX = metaMinX;

    for (let tIdx = 0; tIdx < resolvedTracks.length; tIdx++) {
      const tr = resolvedTracks[tIdx]!;
      const colName = tr.config.column;
      const colW = tr.widthPt;
      const hdrSpec = preparedTrackHeaders[tIdx]!;

      // ALWAYS emit enabled track header (zero culling!) anchored cleanly above strip center at -58 deg
      if (hdrSpec.text) {
        const hdrX = curX + colW * 0.5;
        const hdrY = plotTop - 3.5;
        const hdrNode = makeTextNode(
          `track-hdr-${tIdx}`,
          hdrSpec.text,
          hdrX,
          hdrY,
          trackHeaderFontPt,
          'bold',
          INK_SECONDARY,
          'start',
          { role: 'track-header', column: colName },
          TRACK_HEADER_ROT_DEG
        );
        layerMap['metadata-tracks'].push(hdrNode);
        visibleTrackHeaderTexts.push(hdrSpec.text);
      }

      const cMin = tr.columnMeta.min ?? 0;
      const cMax = tr.columnMeta.max ?? 1;
      const cSpan = Math.max(1e-12, cMax - cMin);

      if (binSize === 1) {
        for (let r = 0; r < displayedRows.length; r++) {
          const row = displayedRows[r]!;
          const yCenter = plotTop + (r + 0.5) * rowHeight;
          const cellY = yCenter - cellH / 2;
          const rec = metaTable.rowsByTipName[row.tipName];
          const rawVal = rec ? rec[colName] : null;

          let fill = NA_CELL_FILL;
          if (rawVal !== null && rawVal !== undefined && rawVal !== '') {
            if (tr.config.kind === 'categorical' && tr.categoryColors) {
              fill = tr.categoryColors[String(rawVal)] ?? NA_CELL_FILL;
            } else if (tr.config.kind === 'continuous' && typeof rawVal === 'number' && Number.isFinite(rawVal)) {
              fill = sampleContinuousPalette(tr.palette, (rawVal - cMin) / cSpan);
            }
          }

          layerMap['metadata-tracks'].push({
            kind: 'rect',
            id: `track-${tIdx}-${r}`,
            x: curX,
            y: cellY,
            width: colW,
            height: cellH,
            fill,
            bbox: makeBBox(curX, cellY, curX + colW, cellY + cellH),
            meta: {
              role: 'track-cell',
              nodeIndex: row.nodeIndex,
              tipName: row.tipName,
              column: colName,
              value: rawVal ?? null,
              interactive: rowCount <= 1000,
            },
          });

          trackRows.push({
            column: colName,
            nodeIndex: row.nodeIndex,
            tipName: row.tipName,
            x: curX,
            y: cellY,
            width: colW,
            height: cellH,
            centerY: cellY + cellH / 2,
          });
        }
      } else {
        let pendingRect: {
          r0: number;
          yTop: number;
          binH: number;
          fill: string;
          midNodeIndex: number;
          midTipName: string;
        } | null = null;

        const flushPendingBin = () => {
          if (!pendingRect) return;
          layerMap['metadata-tracks'].push({
            kind: 'rect',
            id: `track-${tIdx}-b${pendingRect.r0}`,
            x: curX,
            y: pendingRect.yTop,
            width: colW,
            height: pendingRect.binH,
            fill: pendingRect.fill,
            bbox: makeBBox(curX, pendingRect.yTop, curX + colW, pendingRect.yTop + pendingRect.binH),
            meta: {
              role: 'track-cell',
              nodeIndex: pendingRect.midNodeIndex,
              tipName: pendingRect.midTipName,
              column: colName,
              interactive: false,
            },
          });
          pendingRect = null;
        };

        for (let r0 = 0; r0 < displayedRows.length; r0 += binSize) {
          const remaining = displayedRows.length - r0;
          const count = remaining >= binSize ? binSize : remaining % 2 === 1 ? remaining : Math.max(1, remaining - 1);
          const rEnd = r0 + count - 1;
          const midIdx = r0 + ((count - 1) >> 1);
          const midRow = displayedRows[midIdx]!;

          const yTop = plotTop + r0 * rowHeight;
          const binH = count * rowHeight;
          let fill = NA_CELL_FILL;

          if (tr.config.kind === 'categorical' && tr.categoryColors) {
            const counts = new Map<string, number>();
            let bestKey: string | null = null;
            let bestCnt = 0;
            for (let r = r0; r <= rEnd; r++) {
              const v = metaTable.rowsByTipName[displayedRows[r]!.tipName]?.[colName];
              if (v !== null && v !== undefined && v !== '') {
                const k = String(v);
                const c = (counts.get(k) ?? 0) + 1;
                counts.set(k, c);
                if (c > bestCnt) {
                  bestCnt = c;
                  bestKey = k;
                }
              }
            }
            if (bestKey !== null) fill = tr.categoryColors[bestKey] ?? NA_CELL_FILL;
          } else if (tr.config.kind === 'continuous') {
            let sum = 0;
            let valid = 0;
            for (let r = r0; r <= rEnd; r++) {
              const v = metaTable.rowsByTipName[displayedRows[r]!.tipName]?.[colName];
              if (typeof v === 'number' && Number.isFinite(v)) {
                sum += v;
                valid++;
              }
            }
            if (valid > 0) {
              fill = sampleContinuousPalette(tr.palette, (sum / valid - cMin) / cSpan);
            }
          }

          if (pendingRect && pendingRect.fill === fill) {
            pendingRect.binH += binH;
          } else {
            flushPendingBin();
            pendingRect = {
              r0,
              yTop,
              binH,
              fill,
              midNodeIndex: midRow.nodeIndex,
              midTipName: midRow.tipName,
            };
          }

          trackRows.push({
            column: colName,
            nodeIndex: midRow.nodeIndex,
            tipName: midRow.tipName,
            x: curX,
            y: yTop,
            width: colW,
            height: binH,
            centerY: yTop + binH / 2,
          });
        }
        flushPendingBin();
      }

      // Crisp subtle border around light continuous heatmaps AND quiet-ground binary flag columns
      if (tr.config.kind === 'continuous' || tr.isBinary) {
        layerMap['metadata-tracks'].push({
          kind: 'rect',
          id: `track-frame-${tIdx}`,
          x: curX,
          y: plotTop,
          width: colW,
          height: plotH,
          stroke: '#CBD5E1',
          strokeWidth: 0.4,
          bbox: makeBBox(curX, plotTop, curX + colW, plotBottom),
          meta: { role: 'track-header', column: colName },
        });
      }

      curX += colW + trackGap;
    }
  }

  // 12. Layer: snp-highlighter + genome-map
  if (showSnpTrack && input.alignment && snpRegion) {
    const aln: AlignmentData = input.alignment;
    const rawWin = input.genomeWindow ?? [1, aln.length];
    const winStart1 = Math.max(1, Math.min(aln.length, Math.floor(rawWin[0])));
    const winEnd1 = Math.max(winStart1, Math.min(aln.length, Math.floor(rawWin[1])));
    const winLen = Math.max(1, winEnd1 - winStart1 + 1);
    const mapGenomeX = (pos1: number): number =>
      snpMinX + ((pos1 - winStart1) / Math.max(1, winLen)) * snpW;

    layerMap['snp-highlighter'].push({
      kind: 'rect',
      id: 'snp-bg',
      x: snpMinX,
      y: plotTop,
      width: snpW,
      height: plotH,
      fill: '#F8FAFC',
      stroke: '#CBD5E1',
      strokeWidth: 0.4,
      bbox: makeBBox(snpMinX, plotTop, snpMaxX, plotBottom),
      meta: { role: 'snp-cell' },
    });

    if (showRecombination && input.recombination) {
      for (let i = 0; i < input.recombination.length; i++) {
        const rec = input.recombination[i]!;
        if (rec.end < winStart1 || rec.start > winEnd1) continue;
        const rx1 = Math.max(snpMinX, mapGenomeX(Math.max(winStart1, rec.start)));
        const rx2 = Math.min(snpMaxX, mapGenomeX(Math.min(winEnd1, rec.end) + 1));
        if (rx2 - rx1 > 0.5) {
          layerMap['snp-highlighter'].push({
            kind: 'rect',
            id: `snp-recomb-band-${i}`,
            x: rx1,
            y: plotTop,
            width: rx2 - rx1,
            height: plotH,
            fill: RECOMB_BG,
            opacity: 0.45,
            bbox: makeBBox(rx1, plotTop, rx2, plotBottom),
            meta: { role: 'recomb-bar', featureId: rec.id },
          });
        }
      }
    }

    const rowCellH = rowHeight >= 5.0 ? rowHeight - 0.45 : rowHeight;
    const cdsList = (input.features ?? []).filter((f) => f.type.toUpperCase() === 'CDS' || f.type.toUpperCase() === 'ORF');
    const isZoomedBaseView = winLen <= 120;
    const snpMode = input.snpTrackMode ?? 'nt';

    const sitesToRender: number[] = [];
    if (isZoomedBaseView) {
      for (let p1 = winStart1; p1 <= winEnd1; p1++) sitesToRender.push(p1 - 1);
    } else {
      for (let i = 0; i < aln.variableSites.length; i++) {
        const s0 = aln.variableSites[i]!;
        const s1 = s0 + 1;
        if (s1 >= winStart1 && s1 <= winEnd1) sitesToRender.push(s0);
      }
    }

    const baseCellW = snpW / winLen;
    const tickW = isZoomedBaseView ? Math.max(0.8, baseCellW - 0.15) : Math.max(0.75, Math.min(2.0, baseCellW * 1.4));
    const showBaseGlyphs = isZoomedBaseView && baseCellW >= 4.2 && rowCellH >= 5.2;
    const glyphFontPt = Math.min(baseFontPt * 0.85, baseCellW * 0.72, rowCellH * 0.72);

    const siteToCds = new Map<number, GenomeFeature>();
    if (snpMode === 'aa' && cdsList.length > 0) {
      for (const s0 of sitesToRender) {
        const s1 = s0 + 1;
        for (const f of cdsList) {
          if (s1 >= f.start && s1 <= f.end) {
            siteToCds.set(s0, f);
            break;
          }
        }
      }
    }

    for (let r = 0; r < displayedRows.length; r++) {
      const row = displayedRows[r]!;
      const yCenter = plotTop + (r + 0.5) * rowHeight;
      const cellY = yCenter - rowCellH / 2;

      if (rowCount <= 120) {
        layerMap['snp-highlighter'].push({
          kind: 'line',
          id: `snp-lane-${r}`,
          x1: snpMinX,
          y1: yCenter,
          x2: snpMaxX,
          y2: yCenter,
          stroke: '#E2E8F0',
          strokeWidth: 0.25,
          bbox: makeBBox(snpMinX, yCenter, snpMaxX, yCenter),
          meta: { role: 'snp-cell', nodeIndex: row.nodeIndex },
        });
      }

      const seqIdx = aln.nameToIndex[row.tipName];
      if (seqIdx === undefined) continue;
      const seqOffset = seqIdx * aln.length;

      for (let k = 0; k < sitesToRender.length; k++) {
        const s0 = sitesToRender[k]!;
        const baseCode = aln.sequences[seqOffset + s0]!;
        const consCode = aln.consensus[s0]!;

        if (!isZoomedBaseView && baseCode === consCode) continue;

        const baseChar = String.fromCharCode(baseCode);
        const isDiff = baseCode !== consCode;
        let fill = '#F1F5F9';

        if (isDiff) {
          if (baseChar === '-') {
            fill = NT_COLORS['-']!;
          } else if (baseChar !== 'A' && baseChar !== 'C' && baseChar !== 'G' && baseChar !== 'T') {
            fill = NT_COLORS['N']!;
          } else if (snpMode === 'aa') {
            const cds = siteToCds.get(s0);
            if (cds) {
              const start0 = cds.start - 1 + cds.phase;
              const rel = s0 - start0;
              const cStart = start0 + Math.floor(rel / 3) * 3;
              if (rel >= 0 && cStart + 2 < aln.length) {
                const refCodon =
                  String.fromCharCode(aln.consensus[cStart]!) +
                  String.fromCharCode(aln.consensus[cStart + 1]!) +
                  String.fromCharCode(aln.consensus[cStart + 2]!);
                const tipCodon =
                  String.fromCharCode(aln.sequences[seqOffset + cStart]!) +
                  String.fromCharCode(aln.sequences[seqOffset + cStart + 1]!) +
                  String.fromCharCode(aln.sequences[seqOffset + cStart + 2]!);
                if (/^[ACGT]{3}$/.test(refCodon) && /^[ACGT]{3}$/.test(tipCodon)) {
                  const isNonSyn = translateCodon(refCodon) !== translateCodon(tipCodon);
                  fill = isNonSyn ? '#D55E00' : '#56B4E9';
                } else {
                  fill = NT_COLORS['-']!;
                }
              } else {
                fill = NT_COLORS[baseChar] ?? '#64748B';
              }
            } else {
              fill = '#94A3B8';
            }
          } else {
            fill = NT_COLORS[baseChar] ?? '#94A3B8';
          }
        }

        const rawXPos = mapGenomeX(s0 + 1);
        const cx = Math.min(snpMaxX - tickW, Math.max(snpMinX, rawXPos));

        layerMap['snp-highlighter'].push({
          kind: 'rect',
          id: `snp-${r}-${s0}`,
          x: cx,
          y: cellY,
          width: tickW,
          height: rowCellH,
          fill,
          bbox: makeBBox(cx, cellY, cx + tickW, cellY + rowCellH),
          meta: {
            role: 'snp-cell',
            nodeIndex: row.nodeIndex,
            tipName: row.tipName,
            genomeSite: s0 + 1,
            value: baseChar,
          },
        });

        if (showBaseGlyphs) {
          const gm = measureTextPt(baseChar, glyphFontPt, 'bold');
          layerMap['snp-highlighter'].push(
            makeTextNode(
              `snp-glyph-${r}-${s0}`,
              baseChar,
              cx + tickW / 2,
              yCenter + (gm.ascent - gm.descent) * 0.36,
              glyphFontPt,
              'bold',
              isDiff ? '#FFFFFF' : INK_MUTED,
              'middle',
              { role: 'snp-cell', nodeIndex: row.nodeIndex, genomeSite: s0 + 1 }
            )
          );
        }
      }
    }

    // Genome coordinate axis beneath SNP highlighter
    const gAxisY = plotBottom + 3;
    layerMap['grid-and-axes'].push({
      kind: 'line',
      id: 'genome-axis-line',
      x1: snpMinX,
      y1: gAxisY,
      x2: snpMaxX,
      y2: gAxisY,
      stroke: AXIS_COLOR,
      strokeWidth: 0.55,
      bbox: makeBBox(snpMinX, gAxisY, snpMaxX, gAxisY),
      meta: { role: 'axis-line' },
    });
    const gTicks = Math.max(2, Math.min(5, Math.floor(snpW / 32)));
    const gStep = niceStep(winLen, gTicks);
    const gFirst = Math.ceil(winStart1 / gStep) * gStep;
    let lastGenomeLblMaxX = -Infinity;
    let gTickIdx = 0;
    for (let pos = gFirst; pos <= winEnd1; pos += gStep) {
      const gx = mapGenomeX(pos);
      if (gx < snpMinX || gx > snpMaxX) continue;
      layerMap['grid-and-axes'].push({
        kind: 'line',
        id: `genome-tick-${gTickIdx}`,
        x1: gx,
        y1: gAxisY,
        x2: gx,
        y2: gAxisY + 2.2,
        stroke: AXIS_COLOR,
        strokeWidth: 0.5,
        bbox: makeBBox(gx, gAxisY, gx, gAxisY + 2.2),
        meta: { role: 'axis-line' },
      });
      const lbl = formatGenomeCoord(pos, winLen);
      const lm = measureTextPt(lbl, axisFontPt * 0.92, 'normal');
      let anchor: TextAnchor = 'middle';
      let lx = gx;
      if (gx - lm.width / 2 < snpMinX) {
        anchor = 'start';
        lx = snpMinX;
      } else if (gx + lm.width / 2 > snpMaxX) {
        anchor = 'end';
        lx = snpMaxX;
      }
      const gNode = makeTextNode(
        `genome-axis-lbl-${gTickIdx++}`,
        lbl,
        lx,
        gAxisY + 2.2 + lm.ascent + 1.0,
        axisFontPt * 0.92,
        'normal',
        INK_SECONDARY,
        anchor,
        { role: 'axis-label' }
      );
      if (gNode.bbox.minX >= lastGenomeLblMaxX + 3 && gNode.bbox.maxY <= contentBox.maxY) {
        layerMap['grid-and-axes'].push(gNode);
        visibleAxisTexts.push(lbl);
        lastGenomeLblMaxX = gNode.bbox.maxX;
      }
    }

    if (showGenomeMap && genomeMapRegion) {
      const orfTop = plotTop - (showRecombination ? 36 : 24);
      const orfH = showRecombination ? 13 : 16;
      const orfMid = orfTop + orfH / 2;

      layerMap['genome-map'].push({
        kind: 'line',
        id: 'genome-backbone',
        x1: snpMinX,
        y1: orfMid,
        x2: snpMaxX,
        y2: orfMid,
        stroke: '#94A3B8',
        strokeWidth: 0.6,
        bbox: makeBBox(snpMinX, orfMid, snpMaxX, orfMid),
        meta: { role: 'genome-orf' },
      });

      const placedOrfLabelBoxes: BBox[] = [];
      const orfFontPt = Math.max(4.4, Math.min(5.8, baseFontPt * 0.82));
      const features = input.features ?? [];

      for (let i = 0; i < features.length; i++) {
        const f = features[i]!;
        if (f.end < winStart1 || f.start > winEnd1) continue;
        const x1 = Math.max(snpMinX, mapGenomeX(Math.max(winStart1, f.start)));
        const x2 = Math.min(snpMaxX, mapGenomeX(Math.min(winEnd1, f.end) + 1));
        const w = Math.max(1.2, x2 - x1);
        const yOff = i % 2 === 0 ? orfTop : orfTop + 2.5;
        const boxH = orfH - 2.5;

        layerMap['genome-map'].push({
          kind: 'rect',
          id: `orf-box-${i}`,
          x: x1,
          y: yOff,
          width: w,
          height: boxH,
          rx: 1.4,
          fill: ORF_FILLS[i % ORF_FILLS.length]!,
          stroke: ORF_STROKES[i % ORF_STROKES.length]!,
          strokeWidth: 0.45,
          bbox: makeBBox(x1, yOff, x1 + w, yOff + boxH),
          meta: { role: 'genome-orf', featureId: f.id, value: f.name, interactive: true },
        });

        const om = measureTextPt(f.name, orfFontPt, 'bold');
        if (om.width + 2 <= w) {
          const lbl = makeTextNode(
            `orf-lbl-${i}`,
            f.name,
            x1 + w / 2,
            yOff + boxH / 2 + (om.ascent - om.descent) * 0.36,
            orfFontPt,
            'bold',
            INK_PRIMARY,
            'middle',
            { role: 'genome-orf', featureId: f.id }
          );
          if (!placedOrfLabelBoxes.some((b) => boxesOverlap(b, lbl.bbox, 0.8))) {
            placedOrfLabelBoxes.push(lbl.bbox);
            layerMap['genome-map'].push(lbl);
          }
        }
      }

      if (showRecombination && input.recombination) {
        const recY = orfTop + orfH + 4;
        const recH = 6.5;
        const recFontPt = Math.max(4.3, baseFontPt * 0.76);
        const placedRecLbls: BBox[] = [];

        layerMap['genome-map'].push({
          kind: 'line',
          id: 'recomb-track-axis',
          x1: snpMinX,
          y1: recY + recH / 2,
          x2: snpMaxX,
          y2: recY + recH / 2,
          stroke: '#CBD5E1',
          strokeWidth: 0.45,
          bbox: makeBBox(snpMinX, recY + recH / 2, snpMaxX, recY + recH / 2),
          meta: { role: 'recomb-bar' },
        });

        for (let i = 0; i < input.recombination.length; i++) {
          const rec = input.recombination[i]!;
          if (rec.end < winStart1 || rec.start > winEnd1) continue;
          const x1 = Math.max(snpMinX, mapGenomeX(Math.max(winStart1, rec.start)));
          const x2 = Math.min(snpMaxX, mapGenomeX(Math.min(winEnd1, rec.end) + 1));
          const w = Math.max(2, x2 - x1);

          layerMap['genome-map'].push({
            kind: 'rect',
            id: `recomb-bar-${i}`,
            x: x1,
            y: recY,
            width: w,
            height: recH,
            rx: 1.2,
            fill: '#FCA5A5',
            stroke: RECOMB_COLOR,
            strokeWidth: 0.55,
            bbox: makeBBox(x1, recY, x1 + w, recY + recH),
            meta: { role: 'recomb-bar', featureId: rec.id, value: rec.label ?? rec.id, interactive: true },
          });

          const fullTag = rec.recombinant ? `${rec.recombinant}` : rec.id;
          const fullW = measureTextPt(fullTag, recFontPt, 'bold').width;
          const shortTag = `R${i + 1}`;
          const shortW = measureTextPt(shortTag, recFontPt, 'bold').width;
          const chosenTag = fullW + 2 <= w ? fullTag : shortW + 1.5 <= w ? shortTag : '';
          if (chosenTag) {
            const tm = measureTextPt(chosenTag, recFontPt, 'bold');
            const lbl = makeTextNode(
              `recomb-lbl-${i}`,
              chosenTag,
              x1 + w / 2,
              recY + recH / 2 + (tm.ascent - tm.descent) * 0.36,
              recFontPt,
              'bold',
              '#991B1B',
              'middle',
              { role: 'recomb-bar', featureId: rec.id }
            );
            if (!placedRecLbls.some((b) => boxesOverlap(b, lbl.bbox, 0.6))) {
              placedRecLbls.push(lbl.bbox);
              layerMap['genome-map'].push(lbl);
            }
          }
        }
      }
    } else if (showSnpTrack) {
      const hdrFontPt = Math.max(4.6, baseFontPt * 0.85);
      const hdrText = snpMode === 'aa' ? 'Amino Acid / Codon Track' : 'SNP Highlighter';
      const fitted = fitTextToWidth(hdrText, snpW, hdrFontPt, 'bold');
      if (fitted.text) {
        layerMap['genome-map'].push(
          makeTextNode(
            'snp-hdr',
            fitted.text,
            snpMinX + snpW / 2,
            plotTop - 3.5,
            hdrFontPt,
            'bold',
            INK_SECONDARY,
            'middle',
            { role: 'track-header' }
          )
        );
      }
    }
  }

  const layers: SceneLayer[] = SCENE_LAYER_NAMES.map((name) => ({ name, nodes: layerMap[name] }));
  const primitiveCount = layers.reduce((acc, l) => acc + l.nodes.length, 0);

  return {
    version: '1.0.0',
    widthPt,
    heightPt,
    widthMm,
    heightMm,
    marginsPt: finalMarginsPt,
    layoutMode: input.layoutMode,
    journalPreset: input.journalPreset,
    resolvedTipLabelMode,
    effectiveBranchStrokePt: effectiveBranchStroke,
    layers,
    tipRows,
    trackRows,
    regions: {
      page: makeBBox(0, 0, widthPt, heightPt),
      content: contentBox,
      tree: treeRegion,
      tipLabels: tipLabelsRegion,
      metadataTracks: metadataRegion,
      snpHighlighter: snpRegion,
      genomeMap: genomeMapRegion,
      legend: legendBox,
    },
    visibleTipLabelTexts,
    visibleCladeBracketTexts,
    visibleAxisTexts,
    visibleTrackHeaderTexts,
    visibleLegendTexts,
    stats: {
      totalNodes: n,
      renderedTips: displayedRows.length,
      visibleTipLabels: visibleTipLabelTexts.length,
      collapsedClades: collapsedCladeCount,
      primitiveCount,
    },
  };
}

/**
 * Extract structured geometric bounding-box snapshot (including exact OBB corners for rotated labels)
 * exposed on window.__DEBUG_SCENE__ and asserted in Vitest & Playwright QA gates.
 */
export function extractDebugSceneSnapshot(scene: SceneGraph): DebugSceneSnapshot {
  const tipLabelBoxes: DebugTextBox[] = [];
  const trackHeaderBoxes: DebugTextBox[] = [];
  const hpdBoxes: Array<{ id: string; nodeIndex?: number; bbox: BBox }> = [];
  const legendBoxes: Array<{ id: string; bbox: BBox }> = [];
  const treeAndTrackBoxes: Array<{ id: string; layer: SceneLayerName; bbox: BBox }> = [];

  for (const layer of scene.layers) {
    for (const node of layer.nodes) {
      if (layer.name === 'tip-labels' && node.kind === 'text') {
        tipLabelBoxes.push({
          id: node.id,
          text: node.text,
          nodeIndex: node.meta?.nodeIndex,
          bbox: node.bbox,
          rotationDeg: node.rotationDeg,
          obb: computeTextObb(node),
        });
      } else if (layer.name === 'metadata-tracks' && node.kind === 'text' && node.meta?.role === 'track-header') {
        trackHeaderBoxes.push({
          id: node.id,
          text: node.text,
          column: node.meta.column,
          bbox: node.bbox,
          rotationDeg: node.rotationDeg,
          obb: computeTextObb(node),
        });
      } else if (layer.name === 'hpd-bars') {
        hpdBoxes.push({
          id: node.id,
          nodeIndex: node.meta?.nodeIndex,
          bbox: node.bbox,
        });
      } else if (layer.name === 'legends') {
        legendBoxes.push({
          id: node.id,
          bbox: node.bbox,
        });
      }
      if (
        layer.name === 'branches' ||
        layer.name === 'metadata-tracks' ||
        layer.name === 'snp-highlighter' ||
        layer.name === 'genome-map'
      ) {
        treeAndTrackBoxes.push({
          id: node.id,
          layer: layer.name,
          bbox: node.bbox,
        });
      }
    }
  }

  return {
    widthPt: scene.widthPt,
    heightPt: scene.heightPt,
    widthMm: scene.widthMm,
    heightMm: scene.heightMm,
    journalPreset: scene.journalPreset,
    layoutMode: scene.layoutMode,
    resolvedTipLabelMode: scene.resolvedTipLabelMode,
    effectiveBranchStrokePt: scene.effectiveBranchStrokePt,
    regions: scene.regions,
    tipLabelBoxes,
    trackHeaderBoxes,
    hpdBoxes,
    legendBoxes,
    treeAndTrackBoxes,
    tipRows: scene.tipRows,
    trackRows: scene.trackRows,
    visibleTipLabelTexts: scene.visibleTipLabelTexts,
    visibleCladeBracketTexts: scene.visibleCladeBracketTexts,
    visibleAxisTexts: scene.visibleAxisTexts,
    visibleTrackHeaderTexts: scene.visibleTrackHeaderTexts,
    visibleLegendTexts: scene.visibleLegendTexts,
  };
}
