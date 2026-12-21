/**
 * Headless print-unit (pt/mm) phylogenetic & viral genome layout engine.
 * Emits a single immutable SceneGraph shared verbatim by Canvas 2D, PDFKit, and SVG 1.1.
 */

import {
  formatCollapsedCladeLabel,
  getChildren,
  getPostorderIndices,
  getSubtreeTips,
  reconstructBranchTraitStates,
  resolveNodeSupport,
  safeBranchLength,
  supportTypeDisplayLabel,
  translateCodon,
  type AlignmentData,
  type BracketGroupingRule,
  type BranchColorMode,
  type BranchGeometryStyle,
  type BranchUnit,
  type ContinuousPaletteName,
  type EditorialPaletteId,
  type GenomeFeature,
  type MetadataColumn,
  type MetadataTable,
  type PhyloTree,
  type RecombinationInterval,
  type ResolvedSupportScale,
  type SupportLabelDisplay,
  type SupportType,
  type TipAlignment,
  type TipFontSizePreset,
  type TipLabelMode,
  type TipNodeShapeKind,
  type VphyTrackConfig,
} from '@viralphy/core';
import { fitTextToWidth, measureTextPt } from './fonts.js';
import {
  BINARY_NEGATIVE_FILL,
  buildCategoryColorMap,
  CONTINUOUS_PALETTES,
  getEditorialPalette,
  isBinaryFlagColumn,
  JOURNAL_PRESETS,
  NA_CELL_FILL,
  NA_CELL_STROKE,
  sampleContinuousPalette,
} from './palettes.js';
import { buildCategoryShapeMap, makeTipShapePrimitive } from './shapes.js';
import {
  MM_TO_PT,
  PT_TO_MM,
  SCENE_LAYER_NAMES,
  type BBox,
  type BracketSummary,
  type CladeBracketSpan,
  type DebugSceneSnapshot,
  type DebugTextBox,
  type FontWeight,
  type LayoutInput,
  type LegendOverflowItem,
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

const INK_TITLE = '#0F172A';
const INK_PRIMARY = '#1E293B';
const INK_SECONDARY = '#475569';
const INK_MUTED = '#64748B';
const DIM_BRANCH_COLOR = '#CBD5E1';
const DIM_TEXT_COLOR = '#94A3B8';
const GRID_COLOR = '#E2E8F0';
const LEADER_COLOR = '#CBD5E1';
const AXIS_COLOR = '#64748B';
const SELECT_COLOR = '#D55E00';
const HIGHLIGHT_COLOR = '#E69F00';
const RECOMB_COLOR = '#DC2626';
const RECOMB_BG = '#FEE2E2';
const STRONG_SUPPORT_THRESHOLD = 0.95;

export function resolveTipFontPt(
  preset: TipFontSizePreset,
  baseFontPt: number,
  minRowBandH: number
): number {
  switch (preset) {
    case 'xs':
      return 4.5;
    case 's':
      return 5.5;
    case 'm':
      return 7.0;
    case 'l':
      return 9.0;
    case 'auto':
    default:
      return Math.max(
        4.6,
        Math.min(baseFontPt, minRowBandH * 0.78 > 4.6 ? Math.min(baseFontPt, minRowBandH * 0.78) : baseFontPt)
      );
  }
}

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

export interface BracketGroupingResult {
  readonly brackets: CladeBracketSpan[];
  readonly coveredTips: number;
  readonly totalTips: number;
  readonly totalMatchingBrackets: number;
  readonly minSize: number;
}

/**
 * Default minimum clade/run size for bracket grouping:
 * >= 3 tips (or ~2% of tips, capped at 25 so massive admixed trees still surface genuine monophyletic subclades).
 */
export function defaultBracketMinSize(totalTips: number): number {
  if (totalTips < 10) return Math.max(2, Math.min(3, totalTips));
  return Math.min(25, Math.max(3, Math.floor(totalTips * 0.02)));
}

/**
 * Honest phylogenetic bracket rule: groups ONLY maximal monophyletic internal nodes
 * whose descendants ALL share the exact same non-null trait value and whose tip count >= minSize.
 * Membership and counts are strictly invariant under tree ladderization.
 */
export function computeMonophyleticCladeBrackets(
  tree: PhyloTree,
  displayedRows: readonly {
    readonly nodeIndex: number;
    readonly isCollapsedClade: boolean;
    readonly descendantTipNames: readonly string[];
    readonly collapsedTipCount: number;
  }[],
  getTipTrait: (tipName: string) => string | null,
  minSize?: number
): BracketGroupingResult {
  const n = tree.nodeCount;
  const totalTips = displayedRows.reduce((acc, r) => acc + r.collapsedTipCount, 0);
  const effectiveMin = Math.max(2, minSize ?? defaultBracketMinSize(totalTips));
  if (displayedRows.length === 0 || totalTips === 0) {
    return { brackets: [], coveredTips: 0, totalTips, totalMatchingBrackets: 0, minSize: effectiveMin };
  }

  const rowOfNode = new Int32Array(n).fill(-1);
  for (let r = 0; r < displayedRows.length; r++) {
    rowOfNode[displayedRows[r]!.nodeIndex] = r;
  }

  const visibleMask = new Uint8Array(n);
  const stack: number[] = [tree.rootIndex];
  const visiblePost: number[] = [];
  while (stack.length > 0) {
    const u = stack.pop()!;
    visibleMask[u] = 1;
    visiblePost.push(u);
    if (rowOfNode[u] !== -1) continue;
    for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
      stack.push(c);
    }
  }
  visiblePost.reverse();

  const monoTrait: Array<string | null> = new Array(n).fill(null);
  const monoCount = new Int32Array(n);
  const minRow = new Int32Array(n).fill(0x7fffffff);
  const maxRow = new Int32Array(n).fill(-1);

  for (let i = 0; i < visiblePost.length; i++) {
    const u = visiblePost[i]!;
    const rIdx = rowOfNode[u]!;
    if (rIdx !== -1) {
      const row = displayedRows[rIdx]!;
      let shared: string | null = null;
      let uniform = row.descendantTipNames.length > 0;
      for (let k = 0; k < row.descendantTipNames.length; k++) {
        const raw = getTipTrait(row.descendantTipNames[k]!);
        const val = raw !== null && raw !== undefined ? raw.trim() : '';
        if (!val) {
          uniform = false;
          break;
        }
        if (shared === null) {
          shared = val;
        } else if (shared !== val) {
          uniform = false;
          break;
        }
      }
      if (uniform && shared !== null) {
        monoTrait[u] = shared;
        monoCount[u] = row.collapsedTipCount;
      }
      minRow[u] = rIdx;
      maxRow[u] = rIdx;
    } else {
      let shared: string | null = null;
      let uniform = true;
      let sumCnt = 0;
      let lo = 0x7fffffff;
      let hi = -1;
      let childSeen = 0;
      for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
        if (!visibleMask[c]) continue;
        childSeen++;
        if (minRow[c]! < lo) lo = minRow[c]!;
        if (maxRow[c]! > hi) hi = maxRow[c]!;
        const ct = monoTrait[c] ?? null;
        if (ct === null) {
          uniform = false;
        } else if (shared === null) {
          shared = ct;
          sumCnt += monoCount[c]!;
        } else if (shared === ct) {
          sumCnt += monoCount[c]!;
        } else {
          uniform = false;
        }
      }
      minRow[u] = lo;
      maxRow[u] = hi;
      if (childSeen > 0 && uniform && shared !== null) {
        monoTrait[u] = shared;
        monoCount[u] = sumCnt;
      }
    }
  }

  const brackets: CladeBracketSpan[] = [];
  for (let i = 0; i < visiblePost.length; i++) {
    const u = visiblePost[i]!;
    const trait = monoTrait[u] ?? null;
    if (trait === null) continue;
    const cnt = monoCount[u]!;
    if (cnt < effectiveMin) continue;
    const p = tree.parent[u]!;
    if (p !== -1 && (monoTrait[p] ?? null) === trait) continue;
    if (minRow[u]! > maxRow[u]!) continue;
    brackets.push({
      label: trait,
      count: cnt,
      startRow: minRow[u]!,
      endRow: maxRow[u]!,
      displayText: `${trait} (n=${cnt.toLocaleString('en-US')})`,
      nodeIndex: u,
    });
  }

  brackets.sort((a, b) => a.startRow - b.startRow || a.endRow - b.endRow);
  const coveredTips = brackets.reduce((acc, b) => acc + b.count, 0);
  return {
    brackets,
    coveredTips,
    totalTips,
    totalMatchingBrackets: brackets.length,
    minSize: effectiveMin,
  };
}

/**
 * Explicit adjacent-row bracket rule: groups strictly contiguous visible rows sharing
 * the exact same non-null trait value whose summed tip count >= minSize.
 */
export function computeContiguousRunBrackets(
  rowValues: readonly (string | null | undefined)[],
  rowTipCounts?: readonly number[],
  minSize?: number
): BracketGroupingResult {
  const rowCount = rowValues.length;
  const counts = rowTipCounts ?? rowValues.map(() => 1);
  const totalTips = counts.reduce((acc, c) => acc + c, 0);
  const effectiveMin = Math.max(2, minSize ?? defaultBracketMinSize(totalTips));
  if (rowCount === 0 || totalTips === 0) {
    return { brackets: [], coveredTips: 0, totalTips, totalMatchingBrackets: 0, minSize: effectiveMin };
  }

  const norm = rowValues.map((v) => (v !== null && v !== undefined ? String(v).trim() : ''));
  const brackets: CladeBracketSpan[] = [];
  let r = 0;
  while (r < rowCount) {
    const val = norm[r]!;
    if (!val) {
      r++;
      continue;
    }
    let e = r;
    let tipSum = counts[r] ?? 1;
    while (e + 1 < rowCount && norm[e + 1] === val) {
      e++;
      tipSum += counts[e] ?? 1;
    }
    if (tipSum >= effectiveMin) {
      brackets.push({
        label: val,
        count: tipSum,
        startRow: r,
        endRow: e,
        displayText: `${val} (n=${tipSum.toLocaleString('en-US')})`,
      });
    }
    r = e + 1;
  }

  const coveredTips = brackets.reduce((acc, b) => acc + b.count, 0);
  return {
    brackets,
    coveredTips,
    totalTips,
    totalMatchingBrackets: brackets.length,
    minSize: effectiveMin,
  };
}

/**
 * Convenience wrapper for strict contiguous runs.
 */
export function computeCladeBrackets(
  rowValues: readonly (string | null | undefined)[],
  minFraction = 0.02
): CladeBracketSpan[] {
  const total = rowValues.length;
  if (total === 0) return [];
  const minCount = total < 10 ? 2 : Math.max(2, Math.ceil(total * minFraction));
  return computeContiguousRunBrackets(rowValues, undefined, minCount).brackets;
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
    if (step >= 0.01) return val.toFixed(2);
    return val.toFixed(3);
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
  readonly descendantTipIndices: readonly number[];
  readonly descendantTipNames: readonly string[];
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

type LegendSymbolKind =
  | 'rect'
  | 'circle-filled'
  | 'circle-open'
  | 'hpd-bar'
  | 'shape-circle'
  | 'shape-diamond'
  | 'shape-triangle'
  | 'shape-square'
  | 'shape-inverted-triangle'
  | 'shape-pentagon';

interface LegendItemSpec {
  readonly label: string;
  readonly color: string;
  readonly symbol?: LegendSymbolKind;
}

interface LegendBlock {
  readonly title: string;
  readonly column?: string;
  readonly kind: 'categorical' | 'continuous' | 'symbol' | 'note';
  readonly items?: readonly LegendItemSpec[];
  readonly palette?: ContinuousPaletteName;
  readonly minLabel?: string;
  readonly maxLabel?: string;
  readonly noteText?: string;
}

function shapeSymbolToKind(sym: LegendSymbolKind): TipNodeShapeKind | null {
  switch (sym) {
    case 'shape-circle':
      return 'circle';
    case 'shape-diamond':
      return 'diamond';
    case 'shape-triangle':
      return 'triangle';
    case 'shape-square':
      return 'square';
    case 'shape-inverted-triangle':
      return 'inverted-triangle';
    case 'shape-pentagon':
      return 'pentagon';
    default:
      return null;
  }
}

function layoutLegends(
  blocks: readonly LegendBlock[],
  leftPt: number,
  maxWidthPt: number,
  fontSizePt: number,
  expandRows = false
): {
  heightPt: number;
  overflow: LegendOverflowItem[];
  emitAtTopY: (topY: number) => { nodes: SceneNode[]; texts: string[] };
} {
  if (blocks.length === 0) {
    return { heightPt: 0, overflow: [], emitAtTopY: () => ({ nodes: [], texts: [] }) };
  }

  // Strict editorial typographic ladder: legend titles & labels 5.5 pt (scaled slightly on narrow 85 mm)
  const titleFont = Math.max(5.0, Math.min(5.6, fontSizePt * 0.92));
  const itemFont = Math.max(4.9, Math.min(5.5, fontSizePt * 0.88));
  const rowHeight = itemFont * 1.48 + 2.4;
  const swatchSize = Math.max(3.8, itemFont * 0.78);
  const gapItem = 5.5;
  const gapGroup = 9.5;

  interface PlacedItem {
    relX: number;
    relRow: number;
    kind: 'title' | 'swatch' | 'gradient' | 'note';
    text: string;
    color?: string;
    symbol?: LegendSymbolKind;
    palette?: ContinuousPaletteName;
    minLabel?: string;
    maxLabel?: string;
    gradWidth?: number;
  }

  const placed: PlacedItem[] = [];
  const overflowItems: LegendOverflowItem[] = [];
  let cursorX = 0;
  let row = 0;
  const maxRows = expandRows ? 24 : 5;
  const maxShowPerBlock = expandRows ? Number.POSITIVE_INFINITY : 12;

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const blk = blocks[bIdx]!;
    if (row >= maxRows) {
      const total = blk.items ? blk.items.length : 1;
      overflowItems.push({
        title: blk.title,
        column: blk.column,
        totalItems: total,
        shownItems: 0,
        hiddenItems: total,
        reason: 'row-cap',
      });
      continue;
    }

    const titleText = `${blk.title}:`;
    const titleW = measureTextPt(titleText, titleFont, 'bold').width;

    // Estimate first item width (or full group width for compact <=2-item keys like Support:) to avoid orphans
    let firstItemW = 24;
    if (blk.kind === 'continuous') {
      firstItemW =
        measureTextPt(blk.minLabel ?? '0', itemFont, 'normal').width +
        34 +
        measureTextPt(blk.maxLabel ?? '1', itemFont, 'normal').width +
        8;
    } else if (blk.kind === 'note') {
      firstItemW = Math.min(maxWidthPt - titleW - 6, measureTextPt(blk.noteText ?? '', itemFont, 'normal').width);
    } else if (blk.items && blk.items.length > 0) {
      if (blk.items.length <= 2) {
        let groupItemsW = 0;
        for (let k = 0; k < blk.items.length; k++) {
          const it = blk.items[k]!;
          const symW = it.symbol === 'hpd-bar' ? swatchSize * 1.8 : swatchSize;
          groupItemsW += symW + 2.5 + measureTextPt(it.label, itemFont, 'normal').width;
          if (k > 0) groupItemsW += gapItem;
        }
        firstItemW = titleW + 4 + groupItemsW <= maxWidthPt ? groupItemsW : swatchSize + 2.5 + measureTextPt(blk.items[0]!.label, itemFont, 'normal').width;
      } else {
        firstItemW = swatchSize + 2.5 + measureTextPt(blk.items[0]!.label, itemFont, 'normal').width;
      }
    }

    if (cursorX > 0 && cursorX + titleW + 4 + firstItemW > maxWidthPt) {
      row++;
      cursorX = 0;
      if (row >= maxRows) {
        const total = blk.items ? blk.items.length : 1;
        overflowItems.push({
          title: blk.title,
          column: blk.column,
          totalItems: total,
          shownItems: 0,
          hiddenItems: total,
          reason: 'row-cap',
        });
        continue;
      }
    }

    placed.push({ relX: cursorX, relRow: row, kind: 'title', text: titleText });
    cursorX += titleW + 3.5;

    if (blk.kind === 'note') {
      const fitted = fitTextToWidth(blk.noteText ?? '', Math.max(24, maxWidthPt - cursorX), itemFont, 'normal');
      if (fitted.text) {
        placed.push({
          relX: cursorX,
          relRow: row,
          kind: 'note',
          text: fitted.text,
        });
        cursorX += fitted.metrics.width + gapGroup;
      }
    } else if (blk.kind === 'continuous') {
      const minW = measureTextPt(blk.minLabel ?? '0', itemFont, 'normal').width;
      const maxW = measureTextPt(blk.maxLabel ?? '1', itemFont, 'normal').width;
      const gradW = Math.min(42, Math.max(22, maxWidthPt * 0.11));
      const totalW = minW + 3 + gradW + 3 + maxW;
      if (cursorX + totalW > maxWidthPt && cursorX > 0) {
        row++;
        cursorX = 0;
        if (row >= maxRows) {
          overflowItems.push({
            title: blk.title,
            column: blk.column,
            totalItems: 1,
            shownItems: 0,
            hiddenItems: 1,
            reason: 'row-cap',
          });
          continue;
        }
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
      const visibleItems = blk.items.slice(0, maxShowPerBlock);
      let shownCount = 0;
      let hitRowCap = false;

      for (const item of visibleItems) {
        const fitted = fitTextToWidth(item.label, Math.max(24, maxWidthPt * 0.3), itemFont, 'normal');
        const symW = item.symbol === 'hpd-bar' ? swatchSize * 1.8 : swatchSize;
        const w = symW + 2.5 + fitted.metrics.width;
        if (cursorX > 0 && cursorX + w > maxWidthPt) {
          row++;
          cursorX = 0;
          if (row >= maxRows) {
            hitRowCap = true;
            break;
          }
        }
        placed.push({
          relX: cursorX,
          relRow: row,
          kind: 'swatch',
          text: fitted.text,
          color: item.color,
          symbol: item.symbol ?? 'rect',
        });
        shownCount++;
        cursorX += w + gapItem;
      }

      const hiddenCount = blk.items.length - shownCount;
      if (hiddenCount > 0) {
        overflowItems.push({
          title: blk.title,
          column: blk.column,
          totalItems: blk.items.length,
          shownItems: shownCount,
          hiddenItems: hiddenCount,
          reason: hitRowCap ? 'row-cap' : 'item-cap',
        });
        if (row < maxRows) {
          const moreTxt = `+${hiddenCount} more`;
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
      }
      cursorX += gapGroup - gapItem;
    }
  }

  const maxPlacedRow = placed.reduce((acc, p) => (p.relRow > acc ? p.relRow : acc), 0);
  const totalRows = Math.min(maxRows, maxPlacedRow + 1);
  const padY = 4;
  const heightPt = totalRows * rowHeight + padY * 2;

  return {
    heightPt,
    overflow: overflowItems,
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
              INK_TITLE,
              'start',
              { role: 'legend-item' }
            )
          );
          texts.push(p.text);
        } else if (p.kind === 'note') {
          const yBase = rowCenterY + (metricsItem.ascent - metricsItem.descent) * 0.36;
          nodes.push(
            makeTextNode(
              `legend-note-${idx++}`,
              p.text,
              x,
              yBase,
              itemFont,
              'normal',
              INK_SECONDARY,
              'start',
              { role: 'legend-item' }
            )
          );
          texts.push(p.text);
        } else if (p.kind === 'swatch') {
          const sym = p.symbol ?? 'rect';
          let symW = swatchSize;
          const tipShape = shapeSymbolToKind(sym);

          if (tipShape !== null) {
            const r = swatchSize * 0.48;
            const cx = x + r + 0.3;
            nodes.push(
              makeTipShapePrimitive({
                id: `legend-shape-${idx}`,
                shape: tipShape,
                cx,
                cy: rowCenterY,
                r,
                fill: p.color ?? INK_SECONDARY,
                stroke: '#FFFFFF',
                strokeWidth: 0.35,
                meta: { role: 'legend-item' },
              })
            );
            symW = r * 2 + 0.6;
          } else if (sym === 'circle-filled' || sym === 'circle-open') {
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
              fill: p.color ?? '#6A9EC0',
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
            INK_SECONDARY,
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
              INK_SECONDARY,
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

  const paletteId: EditorialPaletteId = input.palette ?? 'nature-editorial';
  const palSpec = getEditorialPalette(paletteId);
  const ntColors = palSpec.ntColors;
  const hpdColor = palSpec.hpdColor;
  const tipAlignment: TipAlignment = input.tipAlignment ?? 'aligned';
  const tipFontSize: TipFontSizePreset = input.tipFontSize ?? 'auto';
  const branchGeometry: BranchGeometryStyle =
    input.layoutMode === 'circular' ? 'orthogonal' : (input.branchGeometry ?? 'orthogonal');
  const branchColorMode: BranchColorMode = input.branchColorMode ?? 'clade-consensus';
  const supportLabelDisplay: SupportLabelDisplay = input.supportLabelDisplay ?? 'off';
  const showCladeWashes = Boolean(input.showCladeWashes);

  const scaleFactor = Math.max(0.85, Math.min(1.25, widthMm / 174));
  const baseFontPt = input.journalPreset === 'custom' ? 6.0 * scaleFactor : preset.baseFontSizePt;
  const axisFontPt = 5.5;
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
  let hasAuspiceNumDates = false;
  let maxBeastHeight = 0;
  for (let u = 0; u < n; u++) {
    const ann = tree.annotations[u];
    const h = ann?.height;
    if (h !== undefined && Number.isFinite(h)) {
      hasBeastHeights = true;
      if (h > maxBeastHeight) maxBeastHeight = h;
    }
    if (ann?.numDate !== undefined && Number.isFinite(ann.numDate)) {
      hasAuspiceNumDates = true;
    }
  }

  const effectiveBranchUnit: BranchUnit = input.branchUnit ?? tree.branchUnit ?? 'unknown';
  const effectiveSupportType: SupportType = input.supportType ?? tree.defaultSupportType ?? 'support';
  const effectiveSupportScale: ResolvedSupportScale =
    !input.supportScale || input.supportScale === 'auto'
      ? tree.defaultSupportScale ?? '0-1'
      : input.supportScale;

  let isCalendarAxis = false;
  let calendarRefMaxDate =
    input.calendarAnchor !== undefined && input.calendarAnchor !== null && Number.isFinite(input.calendarAnchor)
      ? input.calendarAnchor
      : tree.calendarAnchor ?? tree.maxTipDate ?? Number.NaN;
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
  } else if (
    input.layoutMode === 'time-scaled' &&
    effectiveBranchUnit === 'years' &&
    (hasBeastHeights || hasAuspiceNumDates || Number.isFinite(calendarRefMaxDate))
  ) {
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
          descendantTipIndices: [u],
          descendantTipNames: [tipName],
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
        const subTipNames: string[] = new Array(subTips.length);
        for (let k = 0; k < subTips.length; k++) {
          const tid = subTips[k]!;
          subTipNames[k] = tree.names[tid] ?? `tip_${tid}`;
          if (rawX[tid]! < minSubX) minSubX = rawX[tid]!;
          if (rawX[tid]! > maxSubX) maxSubX = rawX[tid]!;
        }
        const rowIdx = displayedRows.length;
        nodeRowIndex[u] = rowIdx;
        const firstTip = subTipNames[0] ?? '';
        const cladeLabel = formatCollapsedCladeLabel(tree.names[u] ?? '', subTips.length);
        displayedRows.push({
          nodeIndex: u,
          isCollapsedClade: true,
          collapsedTipCount: subTips.length,
          descendantTipIndices: subTips,
          descendantTipNames: subTipNames,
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

  // Pre-scan visible internal node supports under the active dataset SupportType & SupportScale
  let visibleStrongSupportCount = 0;
  let visibleModerateSupportCount = 0;
  if (
    showNodeSupports &&
    effectiveSupportType !== 'node-id' &&
    rowCount <= 1500 &&
    input.layoutMode !== 'circular'
  ) {
    for (let u = 0; u < n; u++) {
      if (!visibleNodeMask[u] || tree.isTip[u] || u === tree.rootIndex) continue;
      const resolved = resolveNodeSupport(tree, u, effectiveSupportType, effectiveSupportScale);
      if (resolved.normalized01 === null || resolved.normalized01 < supportThreshold) continue;
      if (resolved.normalized01 >= STRONG_SUPPORT_THRESHOLD) visibleStrongSupportCount++;
      else visibleModerateSupportCount++;
    }
  }

  // 3. Resolve metadata tracks with curated editorial palettes & binary alert styling
  // Strict typographic ladder: Track headers 5.5 pt regular #475569
  const TRACK_HEADER_ROT_DEG = -58;
  const headerRad = (Math.abs(TRACK_HEADER_ROT_DEG) * Math.PI) / 180;
  const sinHdr = Math.sin(headerRad);
  const cosHdr = Math.cos(headerRad);
  const trackHeaderFontPt = 5.5;
  const trackHeaderLineH = measureTextPt('Ag', trackHeaderFontPt, 'normal').lineHeight;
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
          colMeta.name,
          paletteId
        );
        if (!isBin) catPaletteIdx++;
      }

      resolvedTracks.push({
        config: cfg,
        columnMeta: colMeta,
        widthPt: rawWidths[i]! * shrink,
        isBinary: isBin,
        categoryColors,
        palette: cfg.palette ?? input.defaultContinuousPalette ?? palSpec.defaultContinuous,
      });
    }
  }

  // Resolve Focus + Context ("Spotlight Mode") focal subset and connecting ancestral paths
  const spotlightSpec = input.spotlight ?? null;
  let spotlightActive = false;
  let spotlightNote = '';
  const spotlightTipSet = new Set<number>();
  const spotlightBranchSet = new Set<number>();

  if (spotlightSpec && spotlightSpec.mode === 'metadata' && spotlightSpec.column && spotlightSpec.values && spotlightSpec.values.length > 0) {
    const col = spotlightSpec.column;
    const valSet = new Set(spotlightSpec.values);
    for (let i = 0; i < tree.tipIndices.length; i++) {
      const u = tree.tipIndices[i]!;
      const tipName = tree.names[u] ?? '';
      const mv = metaTable?.rowsByTipName[tipName]?.[col];
      const av = tree.annotations[u]?.traits[col];
      const raw = mv !== null && mv !== undefined ? String(mv) : typeof av === 'string' ? av : '';
      if (raw && valSet.has(raw)) {
        spotlightTipSet.add(u);
      }
    }
    spotlightActive = true;
    const valList = spotlightSpec.values.length <= 2
      ? spotlightSpec.values.join(', ')
      : `${spotlightSpec.values.slice(0, 2).join(', ')} +${spotlightSpec.values.length - 2}`;
    spotlightNote = `${valList} · background dimmed`;
  } else if (spotlightSpec && spotlightSpec.mode === 'selection') {
    if (input.spotlightTipIds) {
      for (const u of input.spotlightTipIds) spotlightTipSet.add(u);
    }
    for (const u of searchMatchedTips) spotlightTipSet.add(u);
    for (const u of pinnedFocalTips) spotlightTipSet.add(u);
    for (const u of highlightedTips) spotlightTipSet.add(u);
    if (input.selectedNodeId !== undefined && input.selectedNodeId !== null && input.selectedNodeId >= 0 && input.selectedNodeId < n) {
      if (tree.isTip[input.selectedNodeId]) {
        spotlightTipSet.add(input.selectedNodeId);
      } else {
        for (const tid of getSubtreeTips(tree, input.selectedNodeId)) {
          spotlightTipSet.add(tid);
        }
      }
    }
    if (spotlightTipSet.size > 0) {
      spotlightActive = true;
      spotlightNote = `Active selection (${spotlightTipSet.size}) · background dimmed`;
    }
  }

  if (spotlightActive) {
    for (const u of spotlightTipSet) {
      let cur = u;
      while (cur !== -1 && !spotlightBranchSet.has(cur)) {
        spotlightBranchSet.add(cur);
        cur = tree.parent[cur]!;
      }
    }
    for (const row of displayedRows) {
      if (row.isCollapsedClade && row.descendantTipIndices.some((id) => spotlightTipSet.has(id))) {
        let cur = row.nodeIndex;
        while (cur !== -1 && !spotlightBranchSet.has(cur)) {
          spotlightBranchSet.add(cur);
          cur = tree.parent[cur]!;
        }
      }
    }
  }

  const isSpotlightRow = (row: DisplayedRow): boolean => {
    if (!spotlightActive) return true;
    if (!row.isCollapsedClade) return spotlightTipSet.has(row.nodeIndex);
    return row.descendantTipIndices.some((id) => spotlightTipSet.has(id));
  };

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
        : requestedTipLabelMode === 'focal' || (spotlightActive && requestedTipLabelMode === 'auto')
          ? 'focal'
          : 'all';
  } else if (requestedTipLabelMode === 'auto') {
    if (spotlightActive && spotlightTipSet.size > 0) {
      resolvedTipLabelMode = 'focal';
    } else if (rowCount <= 150 || Boolean(input.autoFitHeight)) {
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
    tipAlignment === 'aligned' &&
    (input.showTipLeaderLines ??
      (resolvedTipLabelMode === 'all' &&
        (input.layoutMode === 'rectangular' || input.layoutMode === 'time-scaled')));

  // Helper testing whether a displayed row is a focal tip (for Focal Callouts & Spotlight modes)
  const isFocalRow = (row: DisplayedRow): boolean => {
    if (spotlightActive && requestedTipLabelMode === 'auto') {
      return isSpotlightRow(row);
    }
    const u = row.nodeIndex;
    if (
      searchMatchedTips.has(u) ||
      highlightedTips.has(u) ||
      pinnedFocalTips.has(u) ||
      input.selectedNodeId === u ||
      (spotlightActive && isSpotlightRow(row))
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
      const fitted = fitTextToWidth(tr.config.column, 52, trackHeaderFontPt, 'normal');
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

  // Resolve branch coloring map & internal-branch trait states (Clade Consensus vs Fitch Ancestral)
  let branchColorCol: string | null = input.colorBranchesBy ?? null;
  let branchCategoryColors: Record<string, string> | null = null;
  let branchTraitStates: readonly (string | null)[] | null = null;
  if (branchColorCol) {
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
        branchCategoryColors = buildCategoryColorMap(
          Array.from(uniq).sort(),
          undefined,
          0,
          branchColorCol,
          paletteId
        );
      } else {
        branchColorCol = null;
      }
    }
    if (branchColorCol) {
      branchTraitStates = reconstructBranchTraitStates(tree, branchColorCol, metaTable, branchColorMode);
    }
  }

  // Resolve Tip-Node Colour & Shape mappings (Zero-Track Storytelling)
  let tipColorCol: string | null = input.tipNodeColorBy ?? null;
  let tipColorKind: 'categorical' | 'continuous' | null = null;
  let tipCategoryColors: Record<string, string> | null = null;
  let tipContinuousMeta: { min: number; max: number; palette: ContinuousPaletteName } | null = null;

  if (tipColorCol && metaTable) {
    const colMeta = metaTable.columns.find((c) => c.name === tipColorCol);
    if (colMeta && colMeta.kind === 'categorical') {
      tipColorKind = 'categorical';
      const matchingTrack = resolvedTracks.find((t) => t.config.column === tipColorCol);
      if (matchingTrack?.categoryColors) {
        tipCategoryColors = matchingTrack.categoryColors;
      } else if (branchColorCol === tipColorCol && branchCategoryColors) {
        tipCategoryColors = branchCategoryColors;
      } else {
        tipCategoryColors = buildCategoryColorMap(
          colMeta.uniqueValues ?? [],
          undefined,
          0,
          colMeta.name,
          paletteId
        );
      }
    } else if (colMeta && colMeta.kind === 'continuous') {
      tipColorKind = 'continuous';
      const matchingTrack = resolvedTracks.find((t) => t.config.column === tipColorCol);
      tipContinuousMeta = {
        min: colMeta.min ?? 0,
        max: colMeta.max ?? 1,
        palette: matchingTrack?.palette ?? input.defaultContinuousPalette ?? palSpec.defaultContinuous,
      };
    } else {
      tipColorCol = null;
    }
  } else {
    tipColorCol = null;
  }

  let tipShapeCol: string | null = input.tipNodeShapeBy ?? null;
  let tipShapeMap: Record<string, TipNodeShapeKind> | null = null;
  if (tipShapeCol && metaTable) {
    const colMeta = metaTable.columns.find((c) => c.name === tipShapeCol);
    if (colMeta && colMeta.kind === 'categorical' && (colMeta.uniqueValues?.length ?? 0) > 0 && (colMeta.uniqueValues?.length ?? 0) <= 6) {
      tipShapeMap = buildCategoryShapeMap(colMeta.uniqueValues!);
    } else {
      tipShapeCol = null;
    }
  } else {
    tipShapeCol = null;
  }

  const hasTipMarkers = tipColorCol !== null || tipShapeCol !== null;

  // Build legend blocks BEFORE finalizing page height so legends NEVER overlap tree or tracks!
  const legendBlocks: LegendBlock[] = [];
  const legendColumnsAdded = new Set<string>();

  const fmtBound = (v: number): string => {
    if (Number.isInteger(v)) return String(v);
    const av = Math.abs(v);
    if (av < 0.01) return v.toFixed(4);
    if (av < 0.1) return v.toFixed(3);
    if (av < 10) return v.toFixed(2);
    return v.toFixed(1);
  };

  if (showLegends) {
    if (spotlightActive && spotlightNote) {
      legendBlocks.push({
        title: 'Spotlight',
        kind: 'note',
        noteText: spotlightNote,
      });
    }
    if (branchColorCol && branchCategoryColors && !resolvedTracks.some((t) => t.config.column === branchColorCol)) {
      legendBlocks.push({
        title: branchColorCol,
        column: branchColorCol,
        kind: 'categorical',
        items: Object.entries(branchCategoryColors).map(([label, color]) => ({
          label,
          color,
          symbol: tipColorCol === branchColorCol ? 'circle-filled' : 'rect',
        })),
      });
      legendColumnsAdded.add(branchColorCol);
    }
    if (tipColorCol && !legendColumnsAdded.has(tipColorCol) && !resolvedTracks.some((t) => t.config.column === tipColorCol)) {
      if (tipColorKind === 'categorical' && tipCategoryColors) {
        legendBlocks.push({
          title: tipColorCol,
          column: tipColorCol,
          kind: 'categorical',
          items: Object.entries(tipCategoryColors).map(([label, color]) => ({
            label,
            color,
            symbol: 'circle-filled',
          })),
        });
        legendColumnsAdded.add(tipColorCol);
      } else if (tipColorKind === 'continuous' && tipContinuousMeta) {
        legendBlocks.push({
          title: tipColorCol,
          column: tipColorCol,
          kind: 'continuous',
          palette: tipContinuousMeta.palette,
          minLabel: fmtBound(tipContinuousMeta.min),
          maxLabel: fmtBound(tipContinuousMeta.max),
        });
        legendColumnsAdded.add(tipColorCol);
      }
    }
    if (tipShapeCol && tipShapeMap) {
      legendBlocks.push({
        title: `${tipShapeCol} (shape)`,
        column: tipShapeCol,
        kind: 'symbol',
        items: Object.entries(tipShapeMap).map(([label, shape]) => ({
          label,
          color: INK_SECONDARY,
          symbol: `shape-${shape}` as LegendSymbolKind,
        })),
      });
    }
    for (const tr of resolvedTracks) {
      if (tr.config.hideLegend) continue;
      if (tr.config.kind === 'categorical' && tr.categoryColors) {
        legendBlocks.push({
          title: tr.config.column,
          column: tr.config.column,
          kind: 'categorical',
          items: Object.entries(tr.categoryColors).map(([label, color]) => ({ label, color })),
        });
      } else if (tr.config.kind === 'continuous') {
        const mn = tr.columnMeta.min ?? 0;
        const mx = tr.columnMeta.max ?? 1;
        legendBlocks.push({
          title: tr.config.column,
          column: tr.config.column,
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
                { label: 'Non-syn', color: palSpec.aaNonSyn },
                { label: 'Syn', color: palSpec.aaSyn },
                { label: 'Gap', color: ntColors['-'] ?? '#94A3B8' },
              ]
            : [
                { label: 'A', color: ntColors['A']! },
                { label: 'C', color: ntColors['C']! },
                { label: 'G', color: ntColors['G']! },
                { label: 'T', color: ntColors['T']! },
                { label: 'Gap', color: ntColors['-']! },
              ],
      });
    }
    if (
      showNodeSupports &&
      effectiveSupportType !== 'node-id' &&
      (visibleStrongSupportCount > 0 || visibleModerateSupportCount > 0)
    ) {
      const supItems: LegendItemSpec[] = [];
      const isPctScale = effectiveSupportScale === '0-100';
      const suffix = effectiveSupportType === 'bootstrap' && isPctScale ? '%' : '';
      const strongLbl = isPctScale ? `≥95${suffix}` : '≥0.95';
      const modLbl = isPctScale
        ? `${Math.round(supportThreshold * 100)}–95${suffix}`
        : `${supportThreshold.toFixed(2)}–0.95`;
      if (visibleStrongSupportCount > 0) {
        supItems.push({ label: strongLbl, color: INK_PRIMARY, symbol: 'circle-filled' });
      }
      if (visibleModerateSupportCount > 0) {
        supItems.push({ label: modLbl, color: INK_PRIMARY, symbol: 'circle-open' });
      }
      legendBlocks.push({
        title: supportTypeDisplayLabel(effectiveSupportType),
        kind: 'symbol',
        items: supItems,
      });
    }
    if (showHpdBars && hasBeastHeights && input.layoutMode !== 'circular') {
      legendBlocks.push({
        title: 'Node',
        kind: 'symbol',
        items: [{ label: '95% HPD', color: hpdColor, symbol: 'hpd-bar' }],
      });
    }
    if (showRecombination && showSnpTrack) {
      legendBlocks.push({
        title: 'Recomb',
        kind: 'symbol',
        items: [{ label: 'Breakpoint', color: RECOMB_COLOR }],
      });
    }
    const hasActiveSelections =
      (input.selectedNodeId !== undefined && input.selectedNodeId !== null) ||
      highlightedTips.size > 0 ||
      searchMatchedTips.size > 0;
    if (input.showSelectionLegend && hasActiveSelections) {
      legendBlocks.push({
        title: 'Highlight',
        kind: 'symbol',
        items: [{ label: 'Selected / Outliers', color: SELECT_COLOR, symbol: 'circle-filled' }],
      });
    }
  }

  const legendPlan = layoutLegends(
    legendBlocks,
    marginsPt.left,
    contentW,
    baseFontPt,
    Boolean(input.expandLegendRows)
  );
  const legendReserveH = legendPlan.heightPt > 0 ? legendPlan.heightPt + 6 : 0;

  const axisBandH = showScaleBar || isCalendarAxis ? Math.max(14, axisFontPt * 2.5) : 4;
  const bracketCaptionReserveH =
    input.showBracketCaption &&
    input.layoutMode !== 'circular' &&
    resolvedTipLabelMode === 'clade-brackets' &&
    bracketColumnName !== null
      ? Math.max(9.5, axisFontPt + 3.5)
      : 0;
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
    const autoFitFontPt = resolveTipFontPt(tipFontSize, baseFontPt, 20);
    const labelLineH = measureTextPt('Ag', autoFitFontPt, 'normal').lineHeight;
    const minRowHeightPt = Math.ceil((labelLineH + 1.8) * 10) / 10;
    const neededPlotH = rowCount * minRowHeightPt;
    const neededTotalPt =
      finalMarginsPt.top +
      headerBandH +
      neededPlotH +
      axisBandH +
      bracketCaptionReserveH +
      legendReserveH +
      finalMarginsPt.bottom;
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
  const plotBottom = Math.max(
    plotTop + 24,
    contentBox.maxY - legendReserveH - bracketCaptionReserveH - axisBandH
  );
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

  // Helper resolving tip-node marker fill & shape for a single terminal tip
  const resolveTipMarkerStyle = (u: number, tipName: string): { fill: string; shape: TipNodeShapeKind } => {
    let fill = palSpec.accent;
    if (tipColorCol && metaTable) {
      const rawVal = metaTable.rowsByTipName[tipName]?.[tipColorCol];
      if (rawVal === null || rawVal === undefined || rawVal === '') {
        fill = NA_CELL_FILL;
      } else if (tipColorKind === 'categorical' && tipCategoryColors) {
        fill = tipCategoryColors[String(rawVal)] ?? NA_CELL_FILL;
      } else if (tipColorKind === 'continuous' && tipContinuousMeta && typeof rawVal === 'number' && Number.isFinite(rawVal)) {
        const span = Math.max(1e-12, tipContinuousMeta.max - tipContinuousMeta.min);
        fill = sampleContinuousPalette(tipContinuousMeta.palette, (rawVal - tipContinuousMeta.min) / span);
      } else {
        fill = NA_CELL_FILL;
      }
    } else if (branchColorCol && branchCategoryColors && branchTraitStates) {
      const st = branchTraitStates[u];
      if (st && branchCategoryColors[st]) {
        fill = branchCategoryColors[st]!;
      }
    }

    let shape: TipNodeShapeKind = 'circle';
    if (tipShapeCol && tipShapeMap && metaTable) {
      const rawVal = metaTable.rowsByTipName[tipName]?.[tipShapeCol];
      if (rawVal !== null && rawVal !== undefined && rawVal !== '') {
        shape = tipShapeMap[String(rawVal)] ?? 'circle';
      }
    }
    return { fill, shape };
  };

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
    const tipFontPt =
      tipFontSize === 'auto'
        ? Math.max(4.6, baseFontPt * 0.9)
        : resolveTipFontPt(tipFontSize, baseFontPt, 20);
    const labelRingReserve = showCircularLabels ? Math.min(maxAllowedRadius * 0.42, Math.max(30, tipFontPt * 9.5)) : 4;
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

    const getCircularBranchColor = (nodeIdx: number): string => {
      if (spotlightActive && !spotlightBranchSet.has(nodeIdx)) return DIM_BRANCH_COLOR;
      if (input.selectedNodeId === nodeIdx) return SELECT_COLOR;
      if (highlightedTips.has(nodeIdx)) return HIGHLIGHT_COLOR;
      if (branchColorCol && branchCategoryColors && branchTraitStates) {
        const st = branchTraitStates[nodeIdx];
        if (st && branchCategoryColors[st]) return branchCategoryColors[st]!;
      }
      return spotlightActive ? palSpec.accent : INK_PRIMARY;
    };

    const emitCircularBranches = (focalPass: boolean) => {
      for (let u = 0; u < n; u++) {
        if (!visibleNodeMask[u]) continue;
        const isFocalNode = !spotlightActive || spotlightBranchSet.has(u);
        if (spotlightActive && isFocalNode !== focalPass) continue;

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
          const sw =
            spotlightActive && !isFocalNode
              ? Math.min(0.35, Math.max(0.18, effectiveBranchStroke * 0.6))
              : isSel
                ? Math.max(1.2, effectiveBranchStroke * 1.9)
                : spotlightActive
                  ? Math.max(0.85, effectiveBranchStroke * 1.35)
                  : effectiveBranchStroke;
          layerMap.branches.push({
            kind: 'line',
            id: `rad-branch-${u}`,
            x1,
            y1,
            x2,
            y2,
            stroke: getCircularBranchColor(u),
            strokeWidth: sw,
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
                stroke: getCircularBranchColor(u),
                strokeWidth:
                  spotlightActive && !isFocalNode
                    ? Math.min(0.35, Math.max(0.18, effectiveBranchStroke * 0.6))
                    : effectiveBranchStroke,
                lineCap: 'round',
                bbox: makeBBox(cx - rArc, cy - rArc, cx + rArc, cy + rArc),
                meta: { role: 'branch', nodeIndex: u, interactive: true },
              });
            }
          }
        }
      }
    };

    if (spotlightActive) {
      emitCircularBranches(false);
      emitCircularBranches(true);
    } else {
      emitCircularBranches(true);
    }

    if (hasTipMarkers) {
      const markerR = Math.max(1.8, Math.min(2.7, widthMm <= 95 ? 2.1 : 2.4));
      for (const pass of spotlightActive ? [false, true] : [true]) {
        for (let r = 0; r < displayedRows.length; r++) {
          const row = displayedRows[r]!;
          if (row.isCollapsedClade) continue;
          const inFocus = isSpotlightRow(row);
          if (spotlightActive && inFocus !== pass) continue;
          const ang = nodeAngle[row.nodeIndex]!;
          const rad = nodeRadius[row.nodeIndex]!;
          const tx = cx + rad * Math.cos(ang);
          const ty = cy + rad * Math.sin(ang);
          const style = resolveTipMarkerStyle(row.nodeIndex, row.tipName);
          layerMap.branches.push(
            makeTipShapePrimitive({
              id: `tip-marker-${row.nodeIndex}`,
              shape: style.shape,
              cx: tx,
              cy: ty,
              r: spotlightActive && !inFocus ? markerR * 0.78 : markerR,
              fill: spotlightActive && !inFocus ? DIM_BRANCH_COLOR : style.fill,
              stroke: '#FFFFFF',
              strokeWidth: 0.45,
              opacity: spotlightActive && !inFocus ? 0.6 : 1,
              meta: { role: 'tip-marker', nodeIndex: row.nodeIndex, tipName: row.tipName, interactive: true },
            })
          );
        }
      }
    }

    // Outer-ring aligned radial tip labels with exact 2D OBB SAT collision testing!
    const placedLabelObbs: Array<readonly [Point2D, Point2D, Point2D, Point2D]> = [];
    const labelMetric = measureTextPt('Ag', tipFontPt, 'normal');
    const radialOrder = displayedRows.map((_, i) => i);
    radialOrder.sort((ia, ib) => {
      const aPri = isFocalRow(displayedRows[ia]!) ? 0 : 1;
      const bPri = isFocalRow(displayedRows[ib]!) ? 0 : 1;
      return aPri - bPri || ia - ib;
    });

    let circularFocalCandidates = 0;
    const visibleFlags = new Uint8Array(displayedRows.length);
    if (showCircularLabels) {
      const pageBounds = makeBBox(0, 0, widthPt, heightPt);
      for (const idx of radialOrder) {
        const row = displayedRows[idx]!;
        const focal = isFocalRow(row);
        if (resolvedTipLabelMode === 'focal') {
          if (!focal) continue;
          circularFocalCandidates++;
        }
        const ang = nodeAngle[row.nodeIndex]!;
        const rTip = nodeRadius[row.nodeIndex]!;
        const rAlign = treeRadius;
        const rLabel = rAlign + 3.0;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        const isLeftHalf = cosA < 0;
        const rotDeg = isLeftHalf ? (ang * 180) / Math.PI + 180 : (ang * 180) / Math.PI;
        const anchor: TextAnchor = isLeftHalf ? 'end' : 'start';

        const perpOffset = (labelMetric.ascent - labelMetric.descent) * 0.36;
        const perpSign = isLeftHalf ? -1 : 1;
        const lx = cx + rLabel * cosA - perpSign * perpOffset * sinA;
        const ly = cy + rLabel * sinA + perpSign * perpOffset * cosA;

        const maxAvailW = Math.max(16, labelRingReserve - 4);
        const fitted = fitTextToWidth(row.label, maxAvailW, tipFontPt, 'normal');
        if (!fitted.text) continue;

        const isHi = focal;
        const labelColor =
          spotlightActive && !isSpotlightRow(row)
            ? DIM_TEXT_COLOR
            : isHi && !spotlightActive
              ? SELECT_COLOR
              : INK_PRIMARY;
        const tNode = makeTextNode(
          `tip-label-${row.nodeIndex}`,
          fitted.text,
          lx,
          ly,
          tipFontPt,
          isHi ? 'bold' : 'normal',
          labelColor,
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
        isCollapsedClade: row.isCollapsedClade,
        collapsedTipCount: row.collapsedTipCount,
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
      palette: paletteId,
      tipAlignment,
      tipFontSize,
      effectiveTipFontPt: tipFontPt,
      branchGeometry,
      branchColorMode,
      spotlightActive,
      spotlightCount: spotlightTipSet.size,
      journalPreset: input.journalPreset,
      resolvedTipLabelMode,
      effectiveBranchStrokePt: effectiveBranchStroke,
      effectiveBranchUnit,
      effectiveSupportType,
      effectiveSupportScale,
      bracketSummary: null,
      legendOverflow: legendPlan.overflow,
      layers,
      tipRows,
      trackRows,
      regions: {
        page: makeBBox(0, 0, widthPt, heightPt),
        content: contentBox,
        tree: treeBox,
        tipLabels: treeBox,
        brackets: null,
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
        totalFocalCandidates: circularFocalCandidates,
        collapsedClades: collapsedCladeCount,
        primitiveCount,
      },
    };
  }

  // =========================================================================
  // RECTANGULAR / CLADOGRAM / TIME-SCALED LAYOUT BRANCH
  // =========================================================================
  // Unified visible row layout model: exact [rowTop, rowBottom], center y, and [visTop, visBot]
  // driving tree branches/collapsed wedges, metadata strips, brackets/labels, AND SNP/AA track!
  const rowHeight = plotH / rowCount;
  const rowTop = new Float64Array(displayedRows.length);
  const rowBottom = new Float64Array(displayedRows.length);
  const rowCenter = new Float64Array(displayedRows.length);
  const rowBandH = new Float64Array(displayedRows.length);
  const visTop = new Float64Array(displayedRows.length);
  const visBot = new Float64Array(displayedRows.length);
  const visH = new Float64Array(displayedRows.length);

  if (collapsedCladeCount === 0) {
    const uniformVisH = rowHeight >= 5.0 ? rowHeight - 0.45 : rowHeight;
    for (let r = 0; r < displayedRows.length; r++) {
      const tY = plotTop + r * rowHeight;
      const bY = plotTop + (r + 1) * rowHeight;
      const cY = plotTop + (r + 0.5) * rowHeight;
      rowTop[r] = tY;
      rowBottom[r] = bY;
      rowCenter[r] = cY;
      rowBandH[r] = rowHeight;
      visH[r] = uniformVisH;
      visTop[r] = cY - uniformVisH * 0.5;
      visBot[r] = cY + uniformVisH * 0.5;
    }
  } else {
    const weights = new Float64Array(displayedRows.length);
    let weightSum = 0;
    for (let r = 0; r < displayedRows.length; r++) {
      const row = displayedRows[r]!;
      const w = row.isCollapsedClade
        ? Math.min(5.0, Math.max(1.5, Math.log2(row.collapsedTipCount + 1) * 0.72))
        : 1.0;
      weights[r] = w;
      weightSum += w;
    }
    let curBandY = plotTop;
    for (let r = 0; r < displayedRows.length; r++) {
      const row = displayedRows[r]!;
      const bandH = (weights[r]! / Math.max(1e-9, weightSum)) * plotH;
      const tY = curBandY;
      const bY = curBandY + bandH;
      const cY = curBandY + bandH * 0.5;
      curBandY = bY;
      rowTop[r] = tY;
      rowBottom[r] = bY;
      rowCenter[r] = cY;
      rowBandH[r] = bandH;

      const pad = bandH >= 5.0 ? Math.min(2.2, bandH * 0.08) : 0;
      let vh: number;
      if (row.isCollapsedClade) {
        vh = Math.min(bandH, Math.max(Math.min(bandH, 4.4), Math.min(bandH - pad * 2, 72)));
      } else if (bandH > 24) {
        vh = Math.min(bandH - pad * 2, 18);
      } else {
        vh = bandH >= 5.0 ? bandH - 0.45 : bandH;
      }
      visH[r] = Math.max(0.5, vh);
      visTop[r] = cY - visH[r]! * 0.5;
      visBot[r] = cY + visH[r]! * 0.5;
    }
  }

  let minRowBandH = rowHeight;
  for (let r = 0; r < rowBandH.length; r++) {
    if (rowBandH[r]! < minRowBandH) minRowBandH = rowBandH[r]!;
  }
  const tipFontPt = resolveTipFontPt(tipFontSize, baseFontPt, minRowBandH);

  // Tip-node marker radius (2.2–3.0 pt on standard figures, scaling gently on dense 500+ tip trees)
  const tipMarkerR = hasTipMarkers
    ? rowCount > 600
      ? Math.max(1.25, Math.min(2.0, minRowBandH * 0.45))
      : widthMm <= 95
        ? 2.2
        : widthMm >= 250
          ? 2.8
          : 2.4
    : 0;
  const tipMarkerClearance = hasTipMarkers ? tipMarkerR * 1.18 + 1.2 : 0;

  // Precompute honest Clade Brackets (Monophyletic Clades vs Contiguous Runs) or Focal rows
  let cladeBrackets: CladeBracketSpan[] = [];
  let bracketSummary: BracketSummary | null = null;
  const bracketRule: BracketGroupingRule = input.bracketRule ?? 'monophyletic';
  const bracketNameFontPt = widthMm <= 95 ? 6.4 : 7.2;
  const bracketCountFontPt = widthMm <= 95 ? 4.8 : 5.2;
  const bracketTickW = 2.2;
  const bracketTextGap = 3.2;
  let bracketGap = 0;
  let bracketW = 0;

  let bracketColorMap: Record<string, string> | null = null;
  if (resolvedTipLabelMode === 'clade-brackets' && bracketColumnName && metaTable) {
    const colKey = bracketColumnName;
    const matchingBrkTrack = resolvedTracks.find((t) => t.config.column === colKey);
    if (matchingBrkTrack?.categoryColors) {
      bracketColorMap = matchingBrkTrack.categoryColors;
    } else if (branchColorCol === colKey && branchCategoryColors) {
      bracketColorMap = branchCategoryColors;
    } else if (tipColorCol === colKey && tipCategoryColors) {
      bracketColorMap = tipCategoryColors;
    } else {
      const bColMeta = metaTable.columns.find((c) => c.name === colKey);
      if (bColMeta?.uniqueValues) {
        bracketColorMap = buildCategoryColorMap(bColMeta.uniqueValues, undefined, 0, colKey, paletteId);
      }
    }

    const getTipTrait = (tipName: string): string | null => {
      const rec = metaTable.rowsByTipName[tipName];
      const raw = rec ? rec[colKey] : null;
      return raw !== null && raw !== undefined ? String(raw) : null;
    };

    const grouped: BracketGroupingResult =
      bracketRule === 'monophyletic'
        ? computeMonophyleticCladeBrackets(tree, displayedRows, getTipTrait, input.bracketMinSize ?? undefined)
        : computeContiguousRunBrackets(
            displayedRows.map((row) => {
              if (!row.isCollapsedClade) return getTipTrait(row.tipName);
              let shared: string | null = null;
              for (let k = 0; k < row.descendantTipNames.length; k++) {
                const v = getTipTrait(row.descendantTipNames[k]!);
                if (!v) return null;
                if (shared === null) shared = v;
                else if (shared !== v) return null;
              }
              return shared;
            }),
            displayedRows.map((row) => row.collapsedTipCount),
            input.bracketMinSize ?? undefined
          );

    const brkLineH = measureTextPt('Ag', bracketNameFontPt, 'bold').lineHeight + 1.6;
    const maxRenderableBrackets = Math.max(1, Math.floor(plotH / Math.max(5.5, brkLineH)));
    if (grouped.brackets.length <= maxRenderableBrackets) {
      cladeBrackets = grouped.brackets;
    } else {
      cladeBrackets = [...grouped.brackets]
        .sort((a, b) => b.count - a.count || a.startRow - b.startRow)
        .slice(0, maxRenderableBrackets)
        .sort((a, b) => a.startRow - b.startRow || a.endRow - b.endRow);
    }

    const coveredDisplayed = cladeBrackets.reduce((acc, b) => acc + b.count, 0);
    const unitWord =
      bracketRule === 'monophyletic'
        ? cladeBrackets.length === 1
          ? 'monophyletic clade'
          : 'monophyletic clades'
        : cladeBrackets.length === 1
          ? 'contiguous run'
          : 'contiguous runs';
    const captionText = `${cladeBrackets.length} ${unitWord} · ${coveredDisplayed.toLocaleString('en-US')}/${grouped.totalTips.toLocaleString('en-US')} tips covered (min size ${grouped.minSize})`;

    bracketSummary = {
      rule: bracketRule,
      column: colKey,
      bracketCount: cladeBrackets.length,
      totalMatchingBrackets: grouped.totalMatchingBrackets,
      coveredTips: coveredDisplayed,
      totalTips: grouped.totalTips,
      minSize: grouped.minSize,
      captionText,
    };

    if (cladeBrackets.length > 0) {
      let maxBrkTxtW = 0;
      for (const brk of cladeBrackets) {
        const nameW = measureTextPt(brk.label, bracketNameFontPt, 'bold').width;
        const cntStr = `(n=${brk.count.toLocaleString('en-US')})`;
        const cntW = measureTextPt(cntStr, bracketCountFontPt, 'normal').width;
        const totalW = nameW + 2.0 + cntW;
        if (totalW > maxBrkTxtW) maxBrkTxtW = totalW;
      }
      bracketGap = 5.0;
      bracketW = Math.min(contentW * 0.25, bracketTickW + bracketTextGap + maxBrkTxtW + 2.5);
    }
  }

  let focalRowIndices: number[] = [];
  let totalFocalCandidates = 0;
  let focalFontPt =
    tipFontSize !== 'auto'
      ? Math.max(4.5, Math.min(7.5, tipFontPt))
      : Math.max(4.7, Math.min(baseFontPt * 0.94, 6.0));
  if (resolvedTipLabelMode === 'focal') {
    const allFocal: number[] = [];
    for (let r = 0; r < displayedRows.length; r++) {
      if (isFocalRow(displayedRows[r]!)) allFocal.push(r);
    }
    totalFocalCandidates = allFocal.length;
    // Cap focal callouts to fit cleanly vertically within plotH
    const minSlotH = measureTextPt('Ag', Math.min(focalFontPt, 4.8), 'bold').lineHeight + 1.3;
    const maxSlots = Math.max(1, Math.min(60, Math.floor(plotH / Math.max(4, minSlotH))));
    if (allFocal.length <= maxSlots) {
      focalRowIndices = allFocal;
    } else {
      // Evenly stratified representatives if query/spotlight matches many tips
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
      const row = displayedRows[i]!;
      const weight: FontWeight = row.isCollapsedClade || isFocalRow(row) ? 'bold' : 'normal';
      const w = measureTextPt(row.label, tipFontPt, weight).width;
      if (w > maxMeasuredTipW) maxMeasuredTipW = w;
    }
    const maxLabelShare =
      widthMm <= 95 && (showSnpTrack || resolvedTracks.length > 0)
        ? 0.31
        : showSnpTrack || resolvedTracks.length > 0
          ? 0.35
          : 0.42;
    labelW = Math.min(
      Math.max(30, maxMeasuredTipW + tipMarkerClearance + 2.5),
      remainingForTreeAndLabels * maxLabelShare
    );
    labelGap = 2.8 + (tipAlignment === 'aligned' ? tipMarkerClearance : 0);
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
    labelGap = 13.5 + (hasTipMarkers ? tipMarkerR : 0); // crisp callout elbow corridor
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
  const bracketsRegion = bracketW > 0 ? makeBBox(bracketMinX, plotTop, bracketMaxX, plotBottom) : null;
  const tipLabelsRegion =
    bracketsRegion !== null
      ? bracketsRegion
      : tipAlignment === 'at-tips' && resolvedTipLabelMode === 'all'
        ? makeBBox(treeMinX, plotTop, labelMaxX, plotBottom)
        : makeBBox(labelMinX, plotTop, labelMaxX, plotBottom);
  const metadataRegion = resolvedTracks.length > 0 ? makeBBox(metaMinX, plotTop, metaMaxX, plotBottom) : null;
  const snpRegion = showSnpTrack ? makeBBox(snpMinX, plotTop, snpMaxX, plotBottom) : null;
  const genomeMapRegion =
    showGenomeMap && snpRegion ? makeBBox(snpMinX, contentBox.minY, snpMaxX, plotTop - 3) : null;

  // Optional subtle full-width clade background washes (8% tint, zero harsh outlines, strictly in background layer)
  if (showCladeWashes && resolvedTipLabelMode === 'clade-brackets' && cladeBrackets.length > 0) {
    const washRightX = Math.max(treeMaxX, bracketAnchorLeftX);
    for (let i = 0; i < cladeBrackets.length; i++) {
      const brk = cladeBrackets[i]!;
      const y1 = rowTop[brk.startRow]!;
      const y2 = rowBottom[brk.endRow]!;
      const washColor = bracketColorMap?.[brk.label] ?? palSpec.accent;
      layerMap.background.push({
        kind: 'rect',
        id: `clade-wash-${i}`,
        x: treeMinX,
        y: y1,
        width: Math.max(1, washRightX - treeMinX),
        height: Math.max(1, y2 - y1),
        fill: washColor,
        opacity: 0.08,
        bbox: makeBBox(treeMinX, y1, washRightX, y2),
        meta: { role: 'clade-wash', column: bracketColumnName ?? undefined, value: brk.label },
      });
    }
  }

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
  const innerPadX = hasTipMarkers ? Math.max(1.5, tipMarkerR + 0.5) : 1.0;
  const usableTreeW = Math.max(10, treeW - innerPadX * 2);
  const mapX = (val: number): number => treeMinX + innerPadX + ((val - xDomainMin) / xSpan) * usableTreeW;

  // 5. Compute exact node (x, y) coordinates (rows locked to unified visible rowCenter[r]!)
  const nodeX = new Float64Array(n);
  const nodeY = new Float64Array(n);

  for (let r = 0; r < displayedRows.length; r++) {
    const row = displayedRows[r]!;
    nodeX[row.nodeIndex] = mapX(rawX[row.nodeIndex]!);
    nodeY[row.nodeIndex] = rowCenter[r]!;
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
      strokeWidth: 0.55,
      bbox: makeBBox(treeMinX, axisY, treeMaxX, axisY),
      meta: { role: 'axis-line' },
    });

    let lastTickLabelMaxX = -Infinity;
    const emittedTickLabels = new Set<string>();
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
      if (!emittedTickLabels.has(labelStr)) {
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
          emittedTickLabels.add(labelStr);
          lastTickLabelMaxX = tNode.bbox.maxX;
        }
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
      strokeWidth: 0.75,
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
      strokeWidth: 0.65,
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
      strokeWidth: 0.65,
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

  // Optional bracket coverage caption rendered cleanly between axis and legend
  if (input.showBracketCaption && bracketSummary && bracketCaptionReserveH > 0) {
    const capFontPt = Math.max(4.5, axisFontPt * 0.92);
    const fullCaption = `Brackets (${bracketSummary.column}): ${bracketSummary.captionText}`;
    const fittedCap = fitTextToWidth(fullCaption, contentW, capFontPt, 'normal');
    if (fittedCap.text) {
      const capY = contentBox.maxY - legendReserveH - 2.2;
      const capNode = makeTextNode(
        'bracket-caption',
        fittedCap.text,
        contentBox.minX,
        capY,
        capFontPt,
        'normal',
        INK_MUTED,
        'start',
        { role: 'axis-label' }
      );
      if (capNode.bbox.maxY <= contentBox.maxY) {
        layerMap['grid-and-axes'].push(capNode);
        visibleAxisTexts.push(fittedCap.text);
      }
    }
  }

  // 7. Layer: hpd-bars
  if (showHpdBars && hpdRawRange.size > 0) {
    const barH = Math.max(1.4, Math.min(3.2, minRowBandH * 0.42));
    for (const [u, [loRaw, hiRaw]] of hpdRawRange.entries()) {
      if (!visibleNodeMask[u] || tree.isTip[u]) continue;
      const inFocus = !spotlightActive || spotlightBranchSet.has(u);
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
        fill: inFocus ? hpdColor : DIM_BRANCH_COLOR,
        opacity: inFocus ? 0.5 : 0.25,
        bbox: makeBBox(x1, y, x1 + w, y + barH),
        meta: { role: 'hpd-bar', nodeIndex: u, interactive: true },
      });
    }
  }

  const getBranchColor = (nodeIdx: number): string => {
    if (spotlightActive && !spotlightBranchSet.has(nodeIdx)) return DIM_BRANCH_COLOR;
    if (input.selectedNodeId === nodeIdx) return SELECT_COLOR;
    if (highlightedTips.has(nodeIdx)) return HIGHLIGHT_COLOR;
    if (branchColorCol && branchCategoryColors && branchTraitStates) {
      const st = branchTraitStates[nodeIdx];
      if (st && branchCategoryColors[st]) {
        return branchCategoryColors[st]!;
      }
    }
    return spotlightActive ? palSpec.accent : INK_PRIMARY;
  };

  // 8. Layer: branches (Orthogonal / Curved Bezier / Slanted) + two-pass Spotlight layering + collapsed wedges
  const emitBranchesPass = (focalPass: boolean) => {
    for (let u = 0; u < n; u++) {
      if (!visibleNodeMask[u]) continue;
      const isFocalNode = !spotlightActive || spotlightBranchSet.has(u);
      if (spotlightActive && isFocalNode !== focalPass) continue;

      const ux = nodeX[u]!;
      const uy = nodeY[u]!;
      const p = tree.parent[u]!;
      const dimmed = spotlightActive && !isFocalNode;
      const dimStroke = Math.min(0.35, Math.max(0.18, effectiveBranchStroke * 0.6));

      if (p !== -1 && visibleNodeMask[p]) {
        const px = nodeX[p]!;
        const py = nodeY[p]!;
        const stroke = getBranchColor(u);
        const isAccented = input.selectedNodeId === u || highlightedTips.has(u) || pinnedFocalTips.has(u);
        const sw = dimmed
          ? dimStroke
          : isAccented
            ? Math.max(0.85, effectiveBranchStroke * 2.2)
            : spotlightActive
              ? Math.max(0.85, effectiveBranchStroke * 1.35)
              : effectiveBranchStroke;

        if (branchGeometry === 'curved') {
          const dx = ux - px;
          const dy = uy - py;
          const bendX = dx > 0 ? Math.min(dx * 0.48, Math.max(2.5, Math.abs(dy) * 0.55)) : 0;
          const c1x = px + bendX * 0.15;
          const c1y = py + dy * 0.72;
          const c2x = px + bendX;
          const c2y = uy;
          const d = `M ${px.toFixed(3)} ${py.toFixed(3)} C ${c1x.toFixed(3)} ${c1y.toFixed(3)} ${c2x.toFixed(3)} ${c2y.toFixed(3)} ${ux.toFixed(3)} ${uy.toFixed(3)}`;
          layerMap.branches.push({
            kind: 'path',
            id: `branch-c-${u}`,
            d,
            cubicCurve: [px, py, c1x, c1y, c2x, c2y, ux, uy],
            stroke,
            strokeWidth: sw,
            lineCap: 'round',
            bbox: makeBBox(
              Math.min(px, c1x, c2x, ux),
              Math.min(py, c1y, c2y, uy),
              Math.max(px, c1x, c2x, ux),
              Math.max(py, c1y, c2y, uy)
            ),
            meta: { role: 'branch', nodeIndex: u, interactive: true },
          });
        } else if (branchGeometry === 'slanted') {
          layerMap.branches.push({
            kind: 'line',
            id: `branch-s-${u}`,
            x1: px,
            y1: py,
            x2: ux,
            y2: uy,
            stroke,
            strokeWidth: sw,
            lineCap: 'round',
            bbox: makeBBox(px, py, ux, uy),
            meta: { role: 'branch', nodeIndex: u, interactive: true },
          });
        } else {
          layerMap.branches.push({
            kind: 'line',
            id: `branch-h-${u}`,
            x1: px,
            y1: uy,
            x2: ux,
            y2: uy,
            stroke,
            strokeWidth: sw,
            lineCap: 'round',
            bbox: makeBBox(px, uy, ux, uy),
            meta: { role: 'branch', nodeIndex: u, interactive: true },
          });
        }
      }

      if (branchGeometry === 'orthogonal' && !tree.isTip[u] && !collapsedSet.has(u)) {
        if (spotlightActive) {
          // Split vertical connector into dimmed full span (pass 0) and focal child span (pass 1)
          let minCy = Infinity;
          let maxCy = -Infinity;
          for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
            if (!visibleNodeMask[c]) continue;
            if (focalPass && !spotlightBranchSet.has(c)) continue;
            const cy = nodeY[c]!;
            if (cy < minCy) minCy = cy;
            if (cy > maxCy) maxCy = cy;
          }
          if (focalPass && Number.isFinite(minCy)) {
            if (uy < minCy) minCy = uy;
            if (uy > maxCy) maxCy = uy;
          }
          if (Number.isFinite(minCy) && maxCy > minCy) {
            layerMap.branches.push({
              kind: 'line',
              id: focalPass ? `branch-vf-${u}` : `branch-v-${u}`,
              x1: ux,
              y1: minCy,
              x2: ux,
              y2: maxCy,
              stroke: focalPass ? getBranchColor(u) : DIM_BRANCH_COLOR,
              strokeWidth: focalPass
                ? Math.max(0.85, effectiveBranchStroke * 1.35)
                : dimStroke,
              lineCap: 'round',
              bbox: makeBBox(ux, minCy, ux, maxCy),
              meta: { role: 'branch', nodeIndex: u, interactive: true },
            });
          }
        } else {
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
    }
  };

  if (spotlightActive) {
    // Draw dimmed vertical bars for focal internal nodes as well so background stays seamlessly connected
    for (let u = 0; u < n; u++) {
      if (!visibleNodeMask[u] || tree.isTip[u] || collapsedSet.has(u) || branchGeometry !== 'orthogonal') continue;
      if (!spotlightBranchSet.has(u)) continue;
      let minCy = Infinity;
      let maxCy = -Infinity;
      for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
        if (!visibleNodeMask[c]) continue;
        const cy = nodeY[c]!;
        if (cy < minCy) minCy = cy;
        if (cy > maxCy) maxCy = cy;
      }
      if (Number.isFinite(minCy) && maxCy > minCy) {
        const ux = nodeX[u]!;
        layerMap.branches.push({
          kind: 'line',
          id: `branch-vdim-${u}`,
          x1: ux,
          y1: minCy,
          x2: ux,
          y2: maxCy,
          stroke: DIM_BRANCH_COLOR,
          strokeWidth: Math.min(0.35, Math.max(0.18, effectiveBranchStroke * 0.6)),
          lineCap: 'round',
          bbox: makeBBox(ux, minCy, ux, maxCy),
          meta: { role: 'branch', nodeIndex: u, interactive: true },
        });
      }
    }
    emitBranchesPass(false);
    emitBranchesPass(true);
  } else {
    emitBranchesPass(true);
  }

  // Tufte refined collapsed clade wedges: subtle #EEF2F6 fill + crisp 0.5 pt edge stroke
  for (let r = 0; r < displayedRows.length; r++) {
    const row = displayedRows[r]!;
    if (!row.isCollapsedClade) continue;
    const u = row.nodeIndex;
    const ux = nodeX[u]!;
    const uy = rowCenter[r]!;
    const rightX = Math.max(ux + 8, Math.min(treeMaxX, mapX(row.collapsedMaxXRaw)));
    const yTopWedge = visTop[r]!;
    const yBotWedge = visBot[r]!;
    const d = `M ${ux.toFixed(3)} ${uy.toFixed(3)} L ${rightX.toFixed(3)} ${yTopWedge.toFixed(3)} L ${rightX.toFixed(3)} ${yBotWedge.toFixed(3)} Z`;
    const inFocus = isSpotlightRow(row);
    const fill = input.selectedNodeId === u ? '#FFEDD5' : inFocus ? '#EEF2F6' : '#F8FAFC';
    const stroke = input.selectedNodeId === u ? SELECT_COLOR : inFocus ? INK_MUTED : DIM_BRANCH_COLOR;
    layerMap.branches.push({
      kind: 'path',
      id: `collapsed-clade-${u}`,
      d,
      fill,
      stroke,
      strokeWidth: 0.5,
      lineJoin: 'round',
      bbox: makeBBox(ux, yTopWedge, rightX, yBotWedge),
      meta: { role: 'collapsed-clade', nodeIndex: u, interactive: true },
    });
  }

  // Tip-Node Colour & Shape vector markers (2.2–2.8 pt + crisp 0.45 pt white halo stroke)
  if (hasTipMarkers) {
    for (const pass of spotlightActive ? [false, true] : [true]) {
      for (let r = 0; r < displayedRows.length; r++) {
        const row = displayedRows[r]!;
        if (row.isCollapsedClade) continue;
        const inFocus = isSpotlightRow(row);
        if (spotlightActive && inFocus !== pass) continue;
        const u = row.nodeIndex;
        const tx = nodeX[u]!;
        const ty = rowCenter[r]!;
        const style = resolveTipMarkerStyle(u, row.tipName);
        const rad = spotlightActive
          ? inFocus
            ? tipMarkerR * 1.08
            : tipMarkerR * 0.75
          : tipMarkerR;
        layerMap.branches.push(
          makeTipShapePrimitive({
            id: `tip-marker-${u}`,
            shape: style.shape,
            cx: tx,
            cy: ty,
            r: rad,
            fill: spotlightActive && !inFocus ? DIM_BRANCH_COLOR : style.fill,
            stroke: '#FFFFFF',
            strokeWidth: 0.45,
            opacity: spotlightActive && !inFocus ? 0.6 : 1,
            meta: {
              role: 'tip-marker',
              nodeIndex: u,
              tipName: row.tipName,
              column: tipColorCol ?? tipShapeCol ?? undefined,
              interactive: true,
            },
          })
        );
      }
    }
  }

  const focalIndexSet = new Set(focalRowIndices);
  for (let r = 0; r < displayedRows.length; r++) {
    const row = displayedRows[r]!;
    const u = row.nodeIndex;
    const isTransientHi = highlightedTips.has(u) || searchMatchedTips.has(u) || pinnedFocalTips.has(u);
    const isExplicitFocalDot = resolvedTipLabelMode === 'focal' && focalIndexSet.has(r) && !spotlightActive;
    if (isTransientHi || isExplicitFocalDot) {
      const tx = nodeX[u]!;
      const ty = nodeY[u]!;
      const rad = isExplicitFocalDot ? 1.55 : Math.max(1.4, Math.min(2.6, minRowBandH * 0.35));
      layerMap.branches.push({
        kind: 'circle',
        id: `tip-highlight-${u}`,
        cx: tx,
        cy: ty,
        r: rad,
        fill: highlightedTips.has(u) || pinnedFocalTips.has(u) || isExplicitFocalDot ? SELECT_COLOR : HIGHLIGHT_COLOR,
        stroke: '#FFFFFF',
        strokeWidth: 0.35,
        bbox: makeBBox(tx - rad, ty - rad, tx + rad, ty + rad),
        meta: { role: 'branch', nodeIndex: u, tipName: row.tipName, interactive: true },
      });
    }
  }

  // 9. Layer: node-supports (respects SupportType, SupportScale, SupportLabelDisplay; strict 4.5 pt #64748B numerals)
  if (showNodeSupports && effectiveSupportType !== 'node-id' && rowCount <= 1500) {
    const placedSupportBoxes: BBox[] = [];
    const supFontPt = 4.5;
    const dotR = Math.max(1.0, Math.min(1.9, minRowBandH * 0.25));
    const showSupportText = supportLabelDisplay === 'thresholded' && rowCount <= 80;

    for (let u = 0; u < n; u++) {
      if (!visibleNodeMask[u] || tree.isTip[u] || u === tree.rootIndex) continue;
      const resolved = resolveNodeSupport(tree, u, effectiveSupportType, effectiveSupportScale);
      if (resolved.normalized01 === null || resolved.normalized01 < supportThreshold) continue;

      const ux = nodeX[u]!;
      const uy = nodeY[u]!;
      const isStrong = resolved.normalized01 >= STRONG_SUPPORT_THRESHOLD;
      const inFocus = !spotlightActive || spotlightBranchSet.has(u);

      layerMap['node-supports'].push({
        kind: 'circle',
        id: `support-dot-${u}`,
        cx: ux,
        cy: uy,
        r: dotR,
        fill: isStrong ? (inFocus ? INK_PRIMARY : DIM_BRANCH_COLOR) : '#FFFFFF',
        stroke: inFocus ? INK_PRIMARY : DIM_BRANCH_COLOR,
        strokeWidth: 0.5,
        opacity: inFocus ? 1 : 0.45,
        bbox: makeBBox(ux - dotR, uy - dotR, ux + dotR, uy + dotR),
        meta: { role: 'node-support', nodeIndex: u, value: resolved.normalized01, interactive: true },
      });

      if (showSupportText && inFocus && resolved.displayShort) {
        const lx = ux - dotR - 1.5;
        const ly = uy - 1.2;
        const tNode = makeTextNode(
          `support-txt-${u}`,
          resolved.displayShort,
          lx,
          ly,
          supFontPt,
          'normal',
          INK_MUTED,
          'end',
          { role: 'node-support', nodeIndex: u, value: resolved.normalized01 }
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

  // 10. Layer: tip-labels (Mode-aware: 'all' [Aligned | At Tips] | 'focal' | 'clade-brackets' | 'off')
  const tipLabelVisible = new Uint8Array(displayedRows.length);

  if (resolvedTipLabelMode === 'all' && labelW > 8) {
    const sampleM = measureTextPt('Ag', tipFontPt, 'normal');
    const baselineOffset = (sampleM.ascent - sampleM.descent) * 0.36;
    const minVerticalGap =
      tipFontSize === 'xs' ? 0.18 : tipFontSize === 's' ? 0.28 : 0.45;
    const placedYIntervals: Array<[number, number]> = [];
    const placedLabelBBoxes: BBox[] = [];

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
      const yCenter = rowCenter[r]!;
      const yBase = yCenter + baselineOffset;
      const inFocus = isSpotlightRow(row);
      const isPriority = isFocalRow(row);
      const weight: FontWeight =
        (isPriority && !spotlightActive) || (spotlightActive && inFocus) || row.isCollapsedClade
          ? 'bold'
          : 'normal';

      const tipEndX = row.isCollapsedClade
        ? Math.max(nodeX[row.nodeIndex]! + 8, Math.min(treeMaxX, mapX(row.collapsedMaxXRaw)))
        : nodeX[row.nodeIndex]!;

      const textStartX =
        tipAlignment === 'at-tips'
          ? tipEndX + (row.isCollapsedClade ? 3.2 : tipMarkerClearance + 2.8)
          : labelMinX;
      const maxAvailW =
        tipAlignment === 'at-tips'
          ? Math.max(8, labelMaxX - textStartX - 0.8)
          : labelW - 0.8;

      const fitted = fitTextToWidth(row.label, maxAvailW, tipFontPt, weight);
      if (!fitted.text) return;

      const yMin = yBase - fitted.metrics.ascent;
      const yMax = yBase + fitted.metrics.descent;
      if (yMin < contentBox.minY || yMax > contentBox.maxY) return;

      const candBox = makeBBox(textStartX, yMin, textStartX + fitted.metrics.width, yMax);
      if (candBox.maxX > contentBox.maxX + 0.05) return;

      if (tipAlignment === 'at-tips') {
        for (let i = 0; i < placedLabelBBoxes.length; i++) {
          if (boxesOverlap(candBox, placedLabelBBoxes[i]!, minVerticalGap)) return;
        }
        placedLabelBBoxes.push(candBox);
      } else {
        if (!canPlaceInterval(yMin, yMax)) return;
        placedYIntervals.push([yMin, yMax]);
      }

      tipLabelVisible[r] = 1;
      const textFill =
        spotlightActive && !inFocus
          ? DIM_TEXT_COLOR
          : isPriority && !spotlightActive
            ? SELECT_COLOR
            : row.isCollapsedClade
              ? INK_SECONDARY
              : INK_PRIMARY;

      const tNode = makeTextNode(
        `tip-label-${row.nodeIndex}`,
        fitted.text,
        textStartX,
        yBase,
        tipFontPt,
        weight,
        textFill,
        'start',
        { role: 'tip-label', nodeIndex: row.nodeIndex, tipName: row.tipName, interactive: true }
      );
      layerMap['tip-labels'].push(tNode);
      visibleTipLabelTexts.push(fitted.text);

      // Optional hairline dashed leader connector from tip endpoint to aligned tip label (Aligned mode only)
      if (tipAlignment === 'aligned' && showTipLeaderLines && rowCount <= 350) {
        const leaderStart = tipEndX + (row.isCollapsedClade ? 1.4 : tipMarkerClearance + 1.0);
        if (labelMinX - leaderStart > 2.4) {
          layerMap['grid-and-axes'].push({
            kind: 'line',
            id: `leader-${row.nodeIndex}`,
            x1: leaderStart,
            y1: yCenter,
            x2: labelMinX - 1.5,
            y2: yCenter,
            stroke: LEADER_COLOR,
            strokeWidth: 0.3,
            dash: [1.5, 1.8],
            opacity: spotlightActive && !inFocus ? 0.3 : 1,
            bbox: makeBBox(leaderStart, yCenter, labelMinX - 1.5, yCenter),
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

    // Walk every row cleanly (XS/S font presets pack maximum non-overlapping labels!)
    const rowStride = displayedRows.length > 1500
      ? Math.max(1, Math.floor((sampleM.lineHeight + minVerticalGap) / Math.max(1e-6, minRowBandH)))
      : 1;
    for (let r = 0; r < displayedRows.length; r += rowStride) {
      if (tipLabelVisible[r]) continue;
      tryPlaceRow(r);
    }
  } else if (resolvedTipLabelMode === 'focal' && focalRowIndices.length > 0 && labelW > 8) {
    // Focal Callouts & Spotlight auto-label mode: deterministic 1D PAV non-overlap repulsion + crisp hairline elbows
    const focalMetric = measureTextPt('Ag', focalFontPt, 'bold');
    const baselineOffset = (focalMetric.ascent - focalMetric.descent) * 0.36;
    const minSpacing = focalMetric.lineHeight + 1.3;
    const halfH = focalMetric.lineHeight * 0.55;
    const anchors = focalRowIndices.map((r) => rowCenter[r]!);
    const resolvedYs = resolveCalloutPositions(
      anchors,
      minSpacing,
      plotTop + halfH,
      Math.max(plotTop + halfH, plotBottom - halfH)
    );

    const knee1X = treeMaxX + 2.0 + (hasTipMarkers ? tipMarkerR * 0.6 : 0);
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
      const startX = Math.min(knee1X, tipEndX + (hasTipMarkers ? tipMarkerClearance + 0.6 : 1.8));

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
        INK_TITLE,
        'start',
        { role: 'tip-label', nodeIndex: row.nodeIndex, tipName: row.tipName, interactive: true }
      );
      layerMap['tip-labels'].push(tNode);
      visibleTipLabelTexts.push(fitted.text);
    }
  } else if (resolvedTipLabelMode === 'clade-brackets' && cladeBrackets.length > 0 && bracketW > 8) {
    // Dedicated non-overlapping right-hand editorial bracket lane:
    // thin vertical rule + clean typographic clade/run title (#0F172A bold) + muted count subtext (#64748B regular)
    const brkMetric = measureTextPt('Ag', bracketNameFontPt, 'bold');
    const baselineOffset = (brkMetric.ascent - brkMetric.descent) * 0.36;
    const minSpacing = brkMetric.lineHeight + 1.6;
    const halfH = brkMetric.lineHeight * 0.55;
    const rawCenters = cladeBrackets.map((b) => 0.5 * (rowTop[b.startRow]! + rowBottom[b.endRow]!));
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
      const rawTop = rowTop[brk.startRow]!;
      const rawBot = rowBottom[brk.endRow]!;
      const spanH = rawBot - rawTop;
      const pad = Math.min(1.6, spanH * 0.06);
      const y1 = rawTop + pad;
      const y2 = Math.max(y1 + 1.0, rawBot - pad);

      const ruleColor = bracketColorMap?.[brk.label] ?? INK_SECONDARY;
      // Clean editorial vertical bar with delicate inward ticks (zero ghost overlays!)
      const brkD = `M ${(spineX - bracketTickW).toFixed(3)} ${y1.toFixed(3)} L ${spineX.toFixed(3)} ${y1.toFixed(3)} L ${spineX.toFixed(3)} ${y2.toFixed(3)} L ${(spineX - bracketTickW).toFixed(3)} ${y2.toFixed(3)}`;
      layerMap['tip-labels'].push({
        kind: 'path',
        id: `clade-bracket-${i}`,
        d: brkD,
        stroke: ruleColor,
        strokeWidth: 0.75,
        lineCap: 'butt',
        lineJoin: 'miter',
        bbox: makeBBox(spineX - bracketTickW, y1, spineX, y2),
        meta: { role: 'clade-bracket', column: bracketColumnName ?? undefined, value: brk.label },
      });

      const countStr = `(n=${brk.count.toLocaleString('en-US')})`;
      const countMetrics = measureTextPt(countStr, bracketCountFontPt, 'normal');
      const countGap = 2.0;
      const availNameW = maxBrkTxtW - countMetrics.width - countGap;
      const labelY = labelYs[i]!;
      const yBase = labelY + baselineOffset;

      if (availNameW >= 10) {
        const fittedName = fitTextToWidth(brk.label, availNameW, bracketNameFontPt, 'bold');
        if (!fittedName.text) continue;
        const nameNode = makeTextNode(
          `clade-bracket-lbl-${i}`,
          fittedName.text,
          textX,
          yBase,
          bracketNameFontPt,
          'bold',
          INK_TITLE,
          'start',
          { role: 'clade-bracket', column: bracketColumnName ?? undefined, value: brk.label }
        );
        const cntNode = makeTextNode(
          `clade-bracket-cnt-${i}`,
          countStr,
          textX + nameNode.measuredWidth + countGap,
          yBase,
          bracketCountFontPt,
          'normal',
          INK_MUTED,
          'start',
          { role: 'clade-bracket', column: bracketColumnName ?? undefined, value: brk.label }
        );
        layerMap['tip-labels'].push(nameNode, cntNode);
        visibleTipLabelTexts.push(fittedName.text, countStr);
        visibleCladeBracketTexts.push(`${fittedName.text} ${countStr}`);
      } else {
        const fitted = fitTextToWidth(brk.displayText, maxBrkTxtW, bracketNameFontPt, 'bold');
        if (!fitted.text) continue;
        const tNode = makeTextNode(
          `clade-bracket-lbl-${i}`,
          fitted.text,
          textX,
          yBase,
          bracketNameFontPt,
          'bold',
          INK_TITLE,
          'start',
          { role: 'clade-bracket', column: bracketColumnName ?? undefined, value: brk.label }
        );
        layerMap['tip-labels'].push(tNode);
        visibleTipLabelTexts.push(fitted.text);
        visibleCladeBracketTexts.push(fitted.text);
      }
    }
  }

  for (let r = 0; r < displayedRows.length; r++) {
    const row = displayedRows[r]!;
    tipRows.push({
      nodeIndex: row.nodeIndex,
      tipName: row.tipName,
      x: nodeX[row.nodeIndex]!,
      y: rowCenter[r]!,
      yTop: visTop[r]!,
      yBottom: visBot[r]!,
      rowHeight: rowBandH[r]!,
      labelVisible: tipLabelVisible[r] === 1,
      isCollapsedClade: row.isCollapsedClade,
      collapsedTipCount: row.collapsedTipCount,
    });
  }

  // 11. Layer: metadata-tracks (100% uncullable 5.5 pt -58 deg headers + unified [visTop, visBot] collapsed clade rendering!)
  if (resolvedTracks.length > 0 && metaTable && metadataRegion) {
    const rawBinSize =
      collapsedCladeCount === 0 && rowHeight < 0.45 ? Math.ceil(2.1 / Math.max(1e-6, rowHeight)) : 1;
    const binSize = rawBinSize > 1 ? (rawBinSize % 2 === 0 ? rawBinSize + 1 : rawBinSize) : 1;

    let curX = metaMinX;

    for (let tIdx = 0; tIdx < resolvedTracks.length; tIdx++) {
      const tr = resolvedTracks[tIdx]!;
      const colName = tr.config.column;
      const colW = tr.widthPt;
      const hdrSpec = preparedTrackHeaders[tIdx]!;

      // ALWAYS emit enabled track header (zero culling!) in strict 5.5 pt regular #475569
      if (hdrSpec.text) {
        const hdrX = curX + colW * 0.5;
        const hdrY = plotTop - 3.5;
        const hdrNode = makeTextNode(
          `track-hdr-${tIdx}`,
          hdrSpec.text,
          hdrX,
          hdrY,
          trackHeaderFontPt,
          'normal',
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
          const yCenter = rowCenter[r]!;
          const cellY = visTop[r]!;
          const cellH = visH[r]!;
          const cellOpacity = spotlightActive && !isSpotlightRow(row) ? 0.22 : undefined;

          if (row.isCollapsedClade) {
            if (tr.config.kind === 'categorical' && tr.categoryColors) {
              // Vertical proportion stack strictly bounded to collapsed clade's [visTop[r], visBot[r]]
              const counts = new Map<string, number>();
              let naCount = 0;
              const totalTips = Math.max(1, row.descendantTipNames.length);
              for (let k = 0; k < row.descendantTipNames.length; k++) {
                const rv = metaTable.rowsByTipName[row.descendantTipNames[k]!]?.[colName];
                if (rv !== null && rv !== undefined && rv !== '') {
                  const key = String(rv);
                  counts.set(key, (counts.get(key) ?? 0) + 1);
                } else {
                  naCount++;
                }
              }
              const entries = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
              if (naCount > 0) entries.push(['__NA__', naCount]);

              // Always paint NA neutral grey (#F1F5F9) base so missing fractions NEVER show pure white #FFFFFF
              layerMap['metadata-tracks'].push({
                kind: 'rect',
                id: `track-${tIdx}-${r}-na-base`,
                x: curX,
                y: cellY,
                width: colW,
                height: cellH,
                fill: NA_CELL_FILL,
                opacity: cellOpacity,
                bbox: makeBBox(curX, cellY, curX + colW, cellY + cellH),
                meta: {
                  role: 'track-cell',
                  nodeIndex: row.nodeIndex,
                  tipName: row.tipName,
                  column: colName,
                  value: null,
                  interactive: entries.length === 0,
                },
              });

              if (entries.length > 0) {
                let segY = cellY;
                const cellEndY = cellY + cellH;
                for (let eIdx = 0; eIdx < entries.length; eIdx++) {
                  const [catKey, cnt] = entries[eIdx]!;
                  const isLast = eIdx === entries.length - 1;
                  const segH = isLast
                    ? Math.max(0.2, cellEndY - segY)
                    : Math.max(0.2, Math.min(cellEndY - segY, (cnt / totalTips) * cellH));
                  if (segY >= cellEndY - 1e-6) break;
                  const segFill = catKey === '__NA__' ? NA_CELL_FILL : tr.categoryColors[catKey] ?? NA_CELL_FILL;
                  layerMap['metadata-tracks'].push({
                    kind: 'rect',
                    id: `track-${tIdx}-${r}-seg-${eIdx}`,
                    x: curX,
                    y: segY,
                    width: colW,
                    height: segH,
                    fill: segFill,
                    opacity: cellOpacity,
                    bbox: makeBBox(curX, segY, curX + colW, segY + segH),
                    meta: {
                      role: 'track-cell',
                      nodeIndex: row.nodeIndex,
                      tipName: row.tipName,
                      column: colName,
                      value: catKey === '__NA__' ? null : `${catKey} (${cnt}/${totalTips})`,
                      interactive: true,
                    },
                  });
                  segY += segH;
                }
              }

              // Refined subtle collapsed-band outline matching collapsed clade wedge bounds
              layerMap['metadata-tracks'].push({
                kind: 'rect',
                id: `track-${tIdx}-${r}-clade-outline`,
                x: curX,
                y: cellY,
                width: colW,
                height: cellH,
                stroke: '#94A3B8',
                strokeWidth: 0.4,
                opacity: cellOpacity,
                bbox: makeBBox(curX, cellY, curX + colW, cellY + cellH),
                meta: { role: 'track-cell', nodeIndex: row.nodeIndex, column: colName, interactive: false },
              });
            } else if (tr.config.kind === 'continuous') {
              // Exact clade median fill strictly bounded to collapsed clade's [visTop[r], visBot[r]]
              const vals: number[] = [];
              for (let k = 0; k < row.descendantTipNames.length; k++) {
                const rv = metaTable.rowsByTipName[row.descendantTipNames[k]!]?.[colName];
                if (typeof rv === 'number' && Number.isFinite(rv)) vals.push(rv);
              }
              vals.sort((a, b) => a - b);
              let median: number | null = null;
              if (vals.length > 0) {
                const mid = vals.length >> 1;
                median = vals.length % 2 === 1 ? vals[mid]! : 0.5 * (vals[mid - 1]! + vals[mid]!);
              }
              const fill =
                median !== null
                  ? sampleContinuousPalette(tr.palette, (median - cMin) / cSpan)
                  : NA_CELL_FILL;
              layerMap['metadata-tracks'].push({
                kind: 'rect',
                id: `track-${tIdx}-${r}`,
                x: curX,
                y: cellY,
                width: colW,
                height: cellH,
                fill,
                stroke: '#94A3B8',
                strokeWidth: 0.4,
                opacity: cellOpacity,
                bbox: makeBBox(curX, cellY, curX + colW, cellY + cellH),
                meta: {
                  role: 'track-cell',
                  nodeIndex: row.nodeIndex,
                  tipName: row.tipName,
                  column: colName,
                  value: median !== null ? Number(median.toFixed(2)) : null,
                  interactive: true,
                },
              });
            }

            trackRows.push({
              column: colName,
              nodeIndex: row.nodeIndex,
              tipName: row.tipName,
              x: curX,
              y: cellY,
              width: colW,
              height: cellH,
              centerY: yCenter,
            });
            continue;
          }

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
            stroke: collapsedCladeCount > 0 && (tr.config.kind === 'continuous' || tr.isBinary) ? '#CBD5E1' : undefined,
            strokeWidth: collapsedCladeCount > 0 && (tr.config.kind === 'continuous' || tr.isBinary) ? 0.35 : undefined,
            opacity: cellOpacity,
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
            centerY: yCenter,
          });
        }
      } else {
        let pendingRect: {
          r0: number;
          yTop: number;
          binH: number;
          fill: string;
          opacity?: number;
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
            opacity: pendingRect.opacity,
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
          let binHasFocus = !spotlightActive;

          if (spotlightActive) {
            for (let r = r0; r <= rEnd; r++) {
              if (isSpotlightRow(displayedRows[r]!)) {
                binHasFocus = true;
                break;
              }
            }
          }
          const binOpacity = binHasFocus ? undefined : 0.22;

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

          if (pendingRect && pendingRect.fill === fill && pendingRect.opacity === binOpacity) {
            pendingRect.binH += binH;
          } else {
            flushPendingBin();
            pendingRect = {
              r0,
              yTop,
              binH,
              fill,
              opacity: binOpacity,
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

      // Crisp subtle hairline border around light continuous heatmaps AND quiet-ground binary flag columns when uncollapsed
      if (collapsedCladeCount === 0 && (tr.config.kind === 'continuous' || tr.isBinary)) {
        layerMap['metadata-tracks'].push({
          kind: 'rect',
          id: `track-frame-${tIdx}`,
          x: curX,
          y: plotTop,
          width: colW,
          height: plotH,
          stroke: '#E2E8F0',
          strokeWidth: 0.35,
          bbox: makeBBox(curX, plotTop, curX + colW, plotBottom),
          meta: { role: 'track-header', column: colName },
        });
      }

      curX += colW + trackGap;
    }
  }

  // 12. Layer: snp-highlighter + harmonized flat genome-map (Tufte data-ink cleanup!)
  if (showSnpTrack && input.alignment && snpRegion) {
    const aln: AlignmentData = input.alignment;
    const rawWin = input.genomeWindow ?? [1, aln.length];
    const winStart1 = Math.max(1, Math.min(aln.length, Math.floor(rawWin[0])));
    const winEnd1 = Math.max(winStart1, Math.min(aln.length, Math.floor(rawWin[1])));
    const winLen = Math.max(1, winEnd1 - winStart1 + 1);
    const mapGenomeX = (pos1: number): number =>
      snpMinX + ((pos1 - winStart1) / Math.max(1, winLen)) * snpW;

    // Tighten SNP background vertically to exact active visible row span, with ZERO decorative outer bounding box!
    const snpSpanTop = displayedRows.length > 0 ? visTop[0]! : plotTop;
    const snpSpanBot = displayedRows.length > 0 ? visBot[displayedRows.length - 1]! : plotBottom;
    const snpSpanH = Math.max(1, snpSpanBot - snpSpanTop);

    if (collapsedCladeCount === 0) {
      layerMap['snp-highlighter'].push({
        kind: 'rect',
        id: 'snp-bg',
        x: snpMinX,
        y: snpSpanTop,
        width: snpW,
        height: snpSpanH,
        fill: '#F8FAFC',
        bbox: makeBBox(snpMinX, snpSpanTop, snpMaxX, snpSpanBot),
        meta: { role: 'snp-cell' },
      });
    } else {
      // Sparse collapsed layout: subtle per-row active bands only (eliminates empty pale rectangle stretching below tree!)
      for (let r = 0; r < displayedRows.length; r++) {
        if (displayedRows[r]!.isCollapsedClade) continue;
        const ry = visTop[r]!;
        const rh = visH[r]!;
        layerMap['snp-highlighter'].push({
          kind: 'rect',
          id: `snp-row-bg-${r}`,
          x: snpMinX,
          y: ry,
          width: snpW,
          height: rh,
          fill: '#F8FAFC',
          bbox: makeBBox(snpMinX, ry, snpMaxX, ry + rh),
          meta: { role: 'snp-cell', nodeIndex: displayedRows[r]!.nodeIndex },
        });
      }
    }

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
            y: snpSpanTop,
            width: rx2 - rx1,
            height: snpSpanH,
            fill: RECOMB_BG,
            opacity: 0.42,
            bbox: makeBBox(rx1, snpSpanTop, rx2, snpSpanBot),
            meta: { role: 'recomb-bar', featureId: rec.id },
          });
        }
      }
    }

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

    const analyzeCladeSite = (
      seqIndices: readonly number[],
      site0: number
    ): { majorityCode: number; isPolymorphic: boolean; minorColor: string } => {
      let cA = 0;
      let cC = 0;
      let cG = 0;
      let cT = 0;
      let cGap = 0;
      for (let i = 0; i < seqIndices.length; i++) {
        const code = aln.sequences[seqIndices[i]! * aln.length + site0]!;
        if (code === 65) cA++;
        else if (code === 67) cC++;
        else if (code === 71) cG++;
        else if (code === 84) cT++;
        else if (code === 45) cGap++;
      }
      const counts: Array<[number, number, string]> = [
        [cA, 65, ntColors['A']!],
        [cC, 67, ntColors['C']!],
        [cG, 71, ntColors['G']!],
        [cT, 84, ntColors['T']!],
      ];
      counts.sort((a, b) => b[0] - a[0]);
      const bestNt = counts[0]![0];
      const secondNt = counts[1]![0];
      const totalCalled = cA + cC + cG + cT;
      const isPolymorphic = totalCalled >= 2 && secondNt > 0 && secondNt / totalCalled >= 0.05;
      if (bestNt > 0) {
        return {
          majorityCode: counts[0]![1],
          isPolymorphic,
          minorColor: counts[1]![2],
        };
      }
      if (cGap > 0) return { majorityCode: 45, isPolymorphic: false, minorColor: ntColors['-']! };
      return { majorityCode: 78, isPolymorphic: false, minorColor: ntColors['N']! };
    };

    for (let r = 0; r < displayedRows.length; r++) {
      const row = displayedRows[r]!;
      const yCenter = rowCenter[r]!;
      const cellY = visTop[r]!;
      const rowCellH = visH[r]!;
      const snpRowOpacity = spotlightActive && !isSpotlightRow(row) ? 0.2 : undefined;
      const showBaseGlyphs = isZoomedBaseView && baseCellW >= 4.2 && rowCellH >= 5.2;
      const glyphFontPt = Math.min(baseFontPt * 0.85, baseCellW * 0.72, rowCellH * 0.72);

      if (row.isCollapsedClade) {
        // Refined collapsed-clade band locked strictly to [visTop[r], visBot[r]] (subtle fill + hairline edge)
        layerMap['snp-highlighter'].push({
          kind: 'rect',
          id: `snp-clade-band-${r}`,
          x: snpMinX,
          y: cellY,
          width: snpW,
          height: rowCellH,
          fill: '#EEF2F6',
          stroke: '#CBD5E1',
          strokeWidth: 0.4,
          opacity: snpRowOpacity,
          bbox: makeBBox(snpMinX, cellY, snpMaxX, cellY + rowCellH),
          meta: { role: 'snp-cell', nodeIndex: row.nodeIndex, tipName: row.tipName, interactive: true },
        });

        const cladeSeqIndices: number[] = [];
        for (let i = 0; i < row.descendantTipNames.length; i++) {
          const si = aln.nameToIndex[row.descendantTipNames[i]!];
          if (si !== undefined) cladeSeqIndices.push(si);
        }

        const insetPad = rowCellH > 4 ? 0.5 : 0;
        const innerY = cellY + insetPad;
        const innerH = Math.max(0.5, rowCellH - insetPad * 2);
        let cladeDiffCount = 0;
        const polySites: Array<{ s0: number; color: string }> = [];

        if (cladeSeqIndices.length > 0) {
          for (let k = 0; k < sitesToRender.length; k++) {
            const s0 = sitesToRender[k]!;
            const info = analyzeCladeSite(cladeSeqIndices, s0);
            const baseCode = info.majorityCode;
            const consCode = aln.consensus[s0]!;
            if (!isZoomedBaseView && baseCode === consCode) {
              if (info.isPolymorphic) polySites.push({ s0, color: info.minorColor });
              continue;
            }

            const baseChar = String.fromCharCode(baseCode);
            const isDiff = baseCode !== consCode;
            if (isDiff) cladeDiffCount++;
            let fill = '#E2E8F0';
            if (isDiff) {
              if (baseChar === '-') {
                fill = ntColors['-']!;
              } else if (baseChar !== 'A' && baseChar !== 'C' && baseChar !== 'G' && baseChar !== 'T') {
                fill = ntColors['N']!;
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
                    const cladeCodon =
                      String.fromCharCode(analyzeCladeSite(cladeSeqIndices, cStart).majorityCode) +
                      String.fromCharCode(analyzeCladeSite(cladeSeqIndices, cStart + 1).majorityCode) +
                      String.fromCharCode(analyzeCladeSite(cladeSeqIndices, cStart + 2).majorityCode);
                    if (/^[ACGT]{3}$/.test(refCodon) && /^[ACGT]{3}$/.test(cladeCodon)) {
                      const isNonSyn = translateCodon(refCodon) !== translateCodon(cladeCodon);
                      fill = isNonSyn ? palSpec.aaNonSyn : palSpec.aaSyn;
                    } else {
                      fill = ntColors['-']!;
                    }
                  } else {
                    fill = ntColors[baseChar] ?? '#64748B';
                  }
                } else {
                  fill = '#94A3B8';
                }
              } else {
                fill = ntColors[baseChar] ?? '#94A3B8';
              }
            }

            const rawXPos = mapGenomeX(s0 + 1);
            const cx = Math.min(snpMaxX - tickW, Math.max(snpMinX, rawXPos));

            layerMap['snp-highlighter'].push({
              kind: 'rect',
              id: `snp-${r}-${s0}`,
              x: cx,
              y: innerY,
              width: tickW,
              height: innerH,
              fill,
              opacity: snpRowOpacity,
              bbox: makeBBox(cx, innerY, cx + tickW, innerY + innerH),
              meta: {
                role: 'snp-cell',
                nodeIndex: row.nodeIndex,
                tipName: row.tipName,
                genomeSite: s0 + 1,
                value: `${baseChar} (clade consensus)`,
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

        // Never leave a collapsed clade band as an empty blank rectangle:
        // render subtle polymorphic site rug ticks + crisp centered muted caption ("N sequences collapsed")
        if (cladeDiffCount === 0) {
          if (polySites.length > 0 && rowCellH >= 5) {
            const rugH = Math.min(2.6, rowCellH * 0.14);
            const rugY = cellY + rowCellH - rugH - 0.5;
            for (let pIdx = 0; pIdx < polySites.length; pIdx++) {
              const ps = polySites[pIdx]!;
              const cx = Math.min(snpMaxX - tickW, Math.max(snpMinX, mapGenomeX(ps.s0 + 1)));
              layerMap['snp-highlighter'].push({
                kind: 'rect',
                id: `snp-poly-${r}-${ps.s0}`,
                x: cx,
                y: rugY,
                width: tickW,
                height: rugH,
                fill: ps.color,
                opacity: snpRowOpacity !== undefined ? snpRowOpacity * 0.6 : 0.55,
                bbox: makeBBox(cx, rugY, cx + tickW, rugY + rugH),
                meta: { role: 'snp-cell', nodeIndex: row.nodeIndex, genomeSite: ps.s0 + 1, value: 'polymorphic' },
              });
            }
          }

          if (rowCellH >= 9) {
            const capText = `${row.collapsedTipCount.toLocaleString('en-US')} sequences collapsed`;
            const capFontPt = 5.5;
            const fittedCap = fitTextToWidth(capText, snpW - 8, capFontPt, 'normal');
            if (fittedCap.text) {
              const cm = fittedCap.metrics;
              layerMap['snp-highlighter'].push(
                makeTextNode(
                  `snp-clade-caption-${r}`,
                  fittedCap.text,
                  snpMinX + snpW / 2,
                  yCenter + (cm.ascent - cm.descent) * 0.36,
                  capFontPt,
                  'normal',
                  INK_SECONDARY,
                  'middle',
                  { role: 'snp-cell', nodeIndex: row.nodeIndex, value: fittedCap.text }
                )
              );
            }
          }
        }
        continue;
      }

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
          opacity: snpRowOpacity,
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
            fill = ntColors['-']!;
          } else if (baseChar !== 'A' && baseChar !== 'C' && baseChar !== 'G' && baseChar !== 'T') {
            fill = ntColors['N']!;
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
                  fill = isNonSyn ? palSpec.aaNonSyn : palSpec.aaSyn;
                } else {
                  fill = ntColors['-']!;
                }
              } else {
                fill = ntColors[baseChar] ?? '#64748B';
              }
            } else {
              fill = '#94A3B8';
            }
          } else {
            fill = ntColors[baseChar] ?? '#94A3B8';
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
          opacity: snpRowOpacity,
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
      const lm = measureTextPt(lbl, axisFontPt, 'normal');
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
        axisFontPt,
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
      // Harmonized flat publication genome schematic: 0.6 pt #64748B central backbone + flat low-chroma blocks (rx <= 1 pt)
      const orfTop = plotTop - (showRecombination ? 36 : 22);
      const orfH = showRecombination ? 12 : 14;
      const orfMid = orfTop + orfH / 2;

      layerMap['genome-map'].push({
        kind: 'line',
        id: 'genome-backbone',
        x1: snpMinX,
        y1: orfMid,
        x2: snpMaxX,
        y2: orfMid,
        stroke: INK_MUTED,
        strokeWidth: 0.6,
        bbox: makeBBox(snpMinX, orfMid, snpMaxX, orfMid),
        meta: { role: 'genome-orf' },
      });

      const placedOrfLabelBoxes: BBox[] = [];
      const orfFontPt = 5.5;
      const features = input.features ?? [];
      let prevEndCoord = -1;
      let laneFlip = false;

      for (let i = 0; i < features.length; i++) {
        const f = features[i]!;
        if (f.end < winStart1 || f.start > winEnd1) continue;
        const x1 = Math.max(snpMinX, mapGenomeX(Math.max(winStart1, f.start)));
        const x2 = Math.min(snpMaxX, mapGenomeX(Math.min(winEnd1, f.end) + 1));
        const w = Math.max(1.2, x2 - x1);

        // Stagger vertically ONLY when consecutive ORFs genuinely overlap in genome coordinates
        const overlapsPrev = prevEndCoord >= 0 && f.start <= prevEndCoord;
        if (overlapsPrev) laneFlip = !laneFlip;
        else laneFlip = false;
        prevEndCoord = Math.max(prevEndCoord, f.end);

        const boxH = overlapsPrev ? orfH - 3.0 : orfH - 2.0;
        const yOff = overlapsPrev ? (laneFlip ? orfTop + 2.8 : orfTop) : orfMid - boxH / 2;

        layerMap['genome-map'].push({
          kind: 'rect',
          id: `orf-box-${i}`,
          x: x1,
          y: yOff,
          width: w,
          height: boxH,
          rx: 0.8,
          fill: palSpec.orfFills[i % palSpec.orfFills.length]!,
          stroke: palSpec.orfStroke,
          strokeWidth: 0.4,
          bbox: makeBBox(x1, yOff, x1 + w, yOff + boxH),
          meta: { role: 'genome-orf', featureId: f.id, value: f.name, interactive: true },
        });

        const om = measureTextPt(f.name, orfFontPt, 'normal');
        if (om.width + 2.0 <= w) {
          const lbl = makeTextNode(
            `orf-lbl-${i}`,
            f.name,
            x1 + w / 2,
            yOff + boxH / 2 + (om.ascent - om.descent) * 0.36,
            orfFontPt,
            'normal',
            INK_PRIMARY,
            'middle',
            { role: 'genome-orf', featureId: f.id, value: f.name, interactive: true }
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
        const recFontPt = 4.8;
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
            rx: 0.8,
            fill: '#FCA5A5',
            stroke: RECOMB_COLOR,
            strokeWidth: 0.45,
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
      const hdrFontPt = 5.5;
      const hdrText = snpMode === 'aa' ? 'Amino Acid / Codon Track' : 'SNP Highlighter';
      const fitted = fitTextToWidth(hdrText, snpW, hdrFontPt, 'normal');
      if (fitted.text) {
        layerMap['genome-map'].push(
          makeTextNode(
            'snp-hdr',
            fitted.text,
            snpMinX + snpW / 2,
            plotTop - 3.5,
            hdrFontPt,
            'normal',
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
    palette: paletteId,
    tipAlignment,
    tipFontSize,
    effectiveTipFontPt: tipFontPt,
    branchGeometry,
    branchColorMode,
    spotlightActive,
    spotlightCount: spotlightTipSet.size,
    journalPreset: input.journalPreset,
    resolvedTipLabelMode,
    effectiveBranchStrokePt: effectiveBranchStroke,
    effectiveBranchUnit,
    effectiveSupportType,
    effectiveSupportScale,
    bracketSummary,
    legendOverflow: legendPlan.overflow,
    layers,
    tipRows,
    trackRows,
    regions: {
      page: makeBBox(0, 0, widthPt, heightPt),
      content: contentBox,
      tree: treeRegion,
      tipLabels: tipLabelsRegion,
      brackets: bracketsRegion,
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
      totalFocalCandidates,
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
  const bracketBoxes: Array<{ id: string; kind: SceneNode['kind']; bbox: BBox }> = [];
  const tipMarkerBoxes: Array<{ id: string; nodeIndex?: number; bbox: BBox }> = [];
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
      if (node.meta?.role === 'clade-bracket') {
        bracketBoxes.push({
          id: node.id,
          kind: node.kind,
          bbox: node.bbox,
        });
      }
      if (node.meta?.role === 'tip-marker') {
        tipMarkerBoxes.push({
          id: node.id,
          nodeIndex: node.meta.nodeIndex,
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
    palette: scene.palette,
    tipAlignment: scene.tipAlignment,
    tipFontSize: scene.tipFontSize,
    effectiveTipFontPt: scene.effectiveTipFontPt,
    branchGeometry: scene.branchGeometry,
    branchColorMode: scene.branchColorMode,
    spotlightActive: scene.spotlightActive,
    spotlightCount: scene.spotlightCount,
    totalFocalCandidates: scene.stats.totalFocalCandidates,
    resolvedTipLabelMode: scene.resolvedTipLabelMode,
    effectiveBranchStrokePt: scene.effectiveBranchStrokePt,
    effectiveBranchUnit: scene.effectiveBranchUnit,
    effectiveSupportType: scene.effectiveSupportType,
    effectiveSupportScale: scene.effectiveSupportScale,
    bracketSummary: scene.bracketSummary,
    legendOverflow: scene.legendOverflow,
    regions: scene.regions,
    tipLabelBoxes,
    trackHeaderBoxes,
    bracketBoxes,
    tipMarkerBoxes,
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
