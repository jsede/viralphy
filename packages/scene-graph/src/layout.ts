/**
 * Headless print-unit (pt/mm) phylogenetic & viral genome layout engine.
 * Emits a single immutable SceneGraph shared verbatim by Canvas 2D, PDFKit, and SVG 1.1.
 */

import {
  evaluateSupportTier,
  formatCladeEpidemiologicalSubtext,
  formatCollapsedCladeLabel,
  formatTipDisplayLabel,
  formatTipDisplaySpans,
  getChildren,
  getPostorderIndices,
  getSubtreeTips,
  reconstructBranchTraitStates,
  resolveNodeSupport,
  resolveRecombinationEvents,
  safeBranchLength,
  supportTypeDisplayLabel,
  translateCodon,
  type AlignmentData,
  type BracketGroupingRule,
  type BranchColorMode,
  type BranchGeometryStyle,
  type BranchMutationCalloutMode,
  type BranchMutationFilterMode,
  type BranchUnit,
  type ContinuousPaletteName,
  type EditorialPaletteId,
  type GenomeFeature,
  type GenomeMutationDisplayStyle,
  type GenomeTrackMode,
  type LollipopPosition,
  type MetadataColumn,
  type MetadataTable,
  type PhyloTree,
  type RecombinationColorBy,
  type RecombinationDisplayStyle,
  type RecombinationInterval,
  type RecombinationLabelMode,
  type ResolvedSupportScale,
  type SpotlightTrackLayout,
  type SupportDisplayMode,
  type SupportLabelDisplay,
  type SupportType,
  type TipAlignment,
  type TipFontSizePreset,
  type TipLabelMode,
  type TipNodeShapeKind,
  type VphyTrackConfig,
} from '@viralphy/core';
import {
  buildAnnularSectorPathD,
  buildCircularArcPathD,
  computeAnnularSectorBBox,
  computeArcBBox,
} from './arcs.js';
import { fitTextToWidth, measureTextPt } from './fonts.js';
import {
  appendOrfTrackNodes,
  appendRecombinationTrackNodes,
  computeGeneMutationCounts,
  computeRecombinationSwimlaneCount,
  estimateGenomeStripHeight,
  estimateShortOrfCalloutHeightPt,
  extractRecombinationBreakpoints,
  getRecombinationBandHeightPt,
  layoutBranchMutationPills,
  layoutGenomeLollipopStrip,
  selectQualifyingBranchMutations,
  type BranchSegmentObstacle,
  type DisplayedMutationRecord,
  type RecombinationEventVisualStyle,
} from './mutations.js';
import {
  AA_BIOCHEM_COLORS,
  AA_BIOCHEM_LEGEND_ITEMS,
  BINARY_NEGATIVE_FILL,
  buildCategoryColorMap,
  CONTINUOUS_PALETTES,
  darkenHexForText,
  getEditorialPalette,
  isBinaryFlagColumn,
  JOURNAL_PRESETS,
  mixHexWithWhite,
  NA_CELL_FILL,
  NA_CELL_STROKE,
  sampleContinuousPalette,
} from './palettes.js';
import {
  buildOverviewInsetCompositeScene,
  buildSeparatePanelScenes,
  buildSupplementaryAtlasScene,
  pickDefaultInsetClade,
  type LegendOnlyOutput,
  type SeparatePanelScenesResult,
} from './multipanel.js';
import { computeFitFeasibility } from './preflight.js';
import { buildCategoryShapeMap, makeTipShapePrimitive } from './shapes.js';
import {
  MM_TO_PT,
  PT_TO_MM,
  SCENE_LAYER_NAMES,
  type AnnularSectorSpec,
  type BBox,
  type BracketSummary,
  type CircularArcSpec,
  type CladeBracketSpan,
  type CladeWashSummary,
  type DebugSceneSnapshot,
  type DebugTextBox,
  type FontStyle,
  type FontWeight,
  type InsetSuggestionReport,
  type LayoutInput,
  type LegendOverflowItem,
  type PanelIdMetrics,
  type Point2D,
  type RecombinationColorSummary,
  type ResolvedTipLabelMode,
  type SceneGraph,
  type SceneLayer,
  type SceneLayerName,
  type SceneMetadataTag,
  type SceneNode,
  type SceneStrokeClass,
  type SceneText,
  type SceneTextSemanticRole,
  type SpotlightCalloutCell,
  type SpotlightCalloutRecord,
  type StrokeClassWidthSummary,
  type TextAnchor,
  type TextRoleSizeSummary,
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
  rotationDeg?: number,
  fontStyle: FontStyle = 'normal'
): SceneText {
  // All 4 Liberation Sans faces (Regular, Bold, Italic, BoldItalic) are vendored identically across fontkit, Canvas 2D, SVG, and PDFKit.
  const effectiveWeight: FontWeight = fontWeight;
  const m = measureTextPt(text, fontSize, effectiveWeight, fontStyle);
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
    fontFamily: 'Arial',
    fontWeight: effectiveWeight,
    fontStyle: fontStyle === 'italic' ? 'italic' : undefined,
    fill,
    textAnchor,
    rotationDeg,
    bbox: { minX, minY, maxX, maxY },
    meta,
  };
}

function classifyTextSemanticRole(node: SceneText): SceneTextSemanticRole {
  const role = node.meta?.role;
  if (role === 'panel-label') return 'panelId';
  if (role === 'tip-label') return 'tip';
  if (role === 'legend-item' || role === 'legend-box') return 'key';
  if (role === 'track-header') return 'trackHeader';
  if (role === 'node-support') return 'support';
  if (role === 'clade-bracket' || role === 'mutation-pill' || role === 'lollipop-label') {
    return 'annotation';
  }
  return 'axis';
}

export function computeSceneTelemetry(
  layers: readonly SceneLayer[],
  widthPt: number,
  heightPt: number
): {
  textRoleSizes: TextRoleSizeSummary[];
  strokeClassWidths: StrokeClassWidthSummary[];
  panelIdMetrics: PanelIdMetrics | null;
  allPanelIdMetrics: PanelIdMetrics[];
  inkBoundsPt: BBox;
} {
  const roleMap = new Map<
    SceneTextSemanticRole,
    { minPt: number; maxPt: number; count: number; rotatedCount: number }
  >();
  const strokeMap = new Map<SceneStrokeClass, { minPt: number; maxPt: number; count: number }>();
  let panelIdMetrics: PanelIdMetrics | null = null;
  const allPanelIdMetrics: PanelIdMetrics[] = [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const recordStroke = (sc: SceneStrokeClass, sw: number) => {
    if (!Number.isFinite(sw) || sw <= 0) return;
    const prev = strokeMap.get(sc);
    if (!prev) {
      strokeMap.set(sc, { minPt: sw, maxPt: sw, count: 1 });
    } else {
      if (sw < prev.minPt) prev.minPt = sw;
      if (sw > prev.maxPt) prev.maxPt = sw;
      prev.count += 1;
    }
  };

  const visit = (node: SceneNode, layerName: SceneLayerName): void => {
    if (node.kind === 'group') {
      for (const ch of node.children) visit(ch, layerName);
      return;
    }
    if (node.meta?.role !== 'background') {
      if (node.bbox.minX < minX) minX = node.bbox.minX;
      if (node.bbox.minY < minY) minY = node.bbox.minY;
      if (node.bbox.maxX > maxX) maxX = node.bbox.maxX;
      if (node.bbox.maxY > maxY) maxY = node.bbox.maxY;
    }
    if (node.kind === 'text') {
      const role = classifyTextSemanticRole(node);
      const isRotated = Boolean(node.rotationDeg && Math.abs(node.rotationDeg) > 0.5);
      const prev = roleMap.get(role);
      if (!prev) {
        roleMap.set(role, {
          minPt: node.fontSize,
          maxPt: node.fontSize,
          count: 1,
          rotatedCount: isRotated ? 1 : 0,
        });
      } else {
        if (node.fontSize < prev.minPt) prev.minPt = node.fontSize;
        if (node.fontSize > prev.maxPt) prev.maxPt = node.fontSize;
        prev.count += 1;
        if (isRotated) prev.rotatedCount += 1;
      }
      if (role === 'panelId') {
        const trimmed = node.text.trim();
        const metric: PanelIdMetrics = {
          text: trimmed,
          fontSizePt: node.fontSize,
          fontWeight: node.fontWeight,
          fontStyle: node.fontStyle ?? 'normal',
          isLowercase: trimmed.length > 0 && trimmed === trimmed.toLowerCase() && /[a-z]/.test(trimmed),
          isUppercase: trimmed.length > 0 && trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed),
        };
        if (!panelIdMetrics) panelIdMetrics = metric;
        allPanelIdMetrics.push(metric);
      }
    } else if (node.kind === 'line' || (node.kind === 'path' && node.stroke && node.strokeWidth)) {
      const sw = node.strokeWidth;
      if (sw !== undefined && Number.isFinite(sw) && sw > 0) {
        let sc: SceneStrokeClass = 'other';
        if (node.meta?.role === 'branch') sc = 'branch';
        else if (node.meta?.role === 'callout-line' || node.id.startsWith('leader-')) sc = 'leader';
        else if (node.meta?.role === 'axis-line' || node.meta?.role === 'scale-bar') sc = 'axis';
        else if (node.meta?.role === 'clade-bracket') sc = 'bracket';
        else if (layerName === 'legends' || node.meta?.role === 'legend-box' || node.meta?.role === 'legend-item') {
          sc = 'key-border';
        }
        recordStroke(sc, sw);
      }
    } else if (node.kind === 'rect' && node.stroke && node.strokeWidth) {
      if (layerName === 'legends' || node.meta?.role === 'legend-box' || node.meta?.role === 'legend-item') {
        recordStroke('key-border', node.strokeWidth);
      }
    }
  };

  for (const layer of layers) {
    for (const node of layer.nodes) visit(node, layer.name);
  }

  const inkBoundsPt: BBox = Number.isFinite(minX)
    ? { minX, minY, maxX, maxY }
    : { minX: 0, minY: 0, maxX: widthPt, maxY: heightPt };

  return {
    textRoleSizes: Array.from(roleMap.entries()).map(([role, stats]) => ({
      role,
      ...stats,
    })),
    strokeClassWidths: Array.from(strokeMap.entries()).map(([strokeClass, stats]) => ({
      strokeClass,
      ...stats,
    })),
    panelIdMetrics,
    allPanelIdMetrics,
    inkBoundsPt,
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

function formatGenomeCoord(pos: number, windowLen: number, isProtein = false): string {
  if (isProtein) {
    return `${Math.round(pos)} aa`;
  }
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
  readonly subtext?: string;
  readonly hasCustomLabel?: boolean;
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
  | 'density-curve'
  | 'line-thick'
  | 'line-mid'
  | 'line-thin'
  | 'shape-circle'
  | 'shape-diamond'
  | 'shape-triangle'
  | 'shape-square'
  | 'shape-inverted-triangle'
  | 'shape-pentagon';

function isWideLegendSymbol(sym?: LegendSymbolKind): boolean {
  return (
    sym === 'hpd-bar' ||
    sym === 'density-curve' ||
    sym === 'line-thick' ||
    sym === 'line-mid' ||
    sym === 'line-thin'
  );
}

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
  expandRows = false,
  keyFontPtOverride?: number | null
): {
  heightPt: number;
  overflow: LegendOverflowItem[];
  emitAtTopY: (topY: number) => { nodes: SceneNode[]; texts: string[] };
} {
  if (blocks.length === 0) {
    return { heightPt: 0, overflow: [], emitAtTopY: () => ({ nodes: [], texts: [] }) };
  }

  // Strict editorial typographic ladder: legend titles & labels 5.5 pt (or exact journal keyFontPtOverride)
  const hasKeyOverride =
    keyFontPtOverride !== undefined && keyFontPtOverride !== null && Number.isFinite(keyFontPtOverride) && keyFontPtOverride > 0;
  const titleFont = hasKeyOverride ? keyFontPtOverride : Math.max(5.0, Math.min(5.6, fontSizePt * 0.92));
  const itemFont = hasKeyOverride ? keyFontPtOverride : Math.max(4.9, Math.min(5.5, fontSizePt * 0.88));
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
      if (blk.items.length <= 3) {
        let groupItemsW = 0;
        for (let k = 0; k < blk.items.length; k++) {
          const it = blk.items[k]!;
          const symW = isWideLegendSymbol(it.symbol) ? swatchSize * 1.85 : swatchSize;
          groupItemsW += symW + 2.5 + measureTextPt(it.label, itemFont, 'normal').width;
          if (k > 0) groupItemsW += gapItem;
        }
        const firstSymW = isWideLegendSymbol(blk.items[0]!.symbol) ? swatchSize * 1.85 : swatchSize;
        firstItemW = titleW + 4 + groupItemsW <= maxWidthPt ? groupItemsW : firstSymW + 2.5 + measureTextPt(blk.items[0]!.label, itemFont, 'normal').width;
      } else {
        const firstSymW = isWideLegendSymbol(blk.items[0]!.symbol) ? swatchSize * 1.85 : swatchSize;
        firstItemW = firstSymW + 2.5 + measureTextPt(blk.items[0]!.label, itemFont, 'normal').width;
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
        const symW = isWideLegendSymbol(item.symbol) ? swatchSize * 1.85 : swatchSize;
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
            const bw = swatchSize * 1.85;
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
          } else if (sym === 'density-curve') {
            const dw = swatchSize * 1.85;
            const dh = Math.max(3.6, swatchSize * 0.92);
            const yBot = rowCenterY + dh / 2;
            const yTop = rowCenterY - dh / 2;
            const col = p.color ?? RECOMB_COLOR;
            const fmt = (n: number) => n.toFixed(2);
            const curvePts = [
              [x, yBot],
              [x + dw * 0.22, yBot - dh * 0.22],
              [x + dw * 0.42, yTop + dh * 0.12],
              [x + dw * 0.58, yBot - dh * 0.48],
              [x + dw * 0.76, yTop + dh * 0.28],
              [x + dw, yBot],
            ] as const;
            const topD = curvePts.map(([px, py], k) => `${k === 0 ? 'M' : 'L'} ${fmt(px)} ${fmt(py)}`).join(' ');
            const areaD = `${topD} Z`;
            const db = makeBBox(x, yTop, x + dw, yBot);
            nodes.push({
              kind: 'path',
              id: `legend-density-fill-${idx}`,
              d: areaD,
              fill: col,
              opacity: 0.24,
              bbox: db,
              meta: { role: 'legend-item' },
            });
            nodes.push({
              kind: 'path',
              id: `legend-density-line-${idx}`,
              d: topD,
              stroke: col,
              strokeWidth: 0.75,
              lineJoin: 'round',
              lineCap: 'round',
              bbox: db,
              meta: { role: 'legend-item' },
            });
            symW = dw;
          } else if (sym === 'line-thick' || sym === 'line-mid' || sym === 'line-thin') {
            const lw = swatchSize * 1.85;
            const strokeW = sym === 'line-thick' ? 0.95 : sym === 'line-mid' ? 0.55 : 0.32;
            nodes.push({
              kind: 'line',
              id: `legend-line-${idx}`,
              x1: x,
              y1: rowCenterY,
              x2: x + lw,
              y2: rowCenterY,
              stroke: p.color ?? INK_PRIMARY,
              strokeWidth: strokeW,
              lineCap: 'round',
              bbox: makeBBox(x, rowCenterY - strokeW / 2, x + lw, rowCenterY + strokeW / 2),
              meta: { role: 'legend-item' },
            });
            symW = lw;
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

export function buildSeparatePanels(input: LayoutInput): SeparatePanelScenesResult {
  return buildSeparatePanelScenes(input, (i) => buildSinglePanelSceneGraph(i));
}

export function buildSupplementaryAtlas(input: LayoutInput): SceneGraph {
  return buildSupplementaryAtlasScene(input, (i) => buildSinglePanelSceneGraph(i));
}

export function buildSceneGraph(input: LayoutInput): SceneGraph {
  if (input.multiPanel?.mode === 'overview-inset' && input.tree.tipCount >= 2) {
    return buildOverviewInsetCompositeScene(
      input,
      (i) => buildSinglePanelSceneGraph(i),
      (i) => {
        const cap: { out?: LegendOnlyOutput } = {};
        buildSinglePanelSceneGraph(i, cap);
        return cap.out!;
      },
      computeSceneTelemetry
    );
  }
  return buildSinglePanelSceneGraph(input);
}

function buildSinglePanelSceneGraph(
  input: LayoutInput,
  legendOnlyCapture?: { out?: LegendOnlyOutput }
): SceneGraph {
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
  const tipFontPtOverride =
    input.tipFontPtOverride !== undefined &&
    input.tipFontPtOverride !== null &&
    Number.isFinite(input.tipFontPtOverride) &&
    input.tipFontPtOverride > 0
      ? input.tipFontPtOverride
      : null;
  const keyFontPtOverride =
    input.keyFontPtOverride !== undefined &&
    input.keyFontPtOverride !== null &&
    Number.isFinite(input.keyFontPtOverride) &&
    input.keyFontPtOverride > 0
      ? input.keyFontPtOverride
      : null;
  const panelFontPtOverride =
    input.panelFontPtOverride !== undefined &&
    input.panelFontPtOverride !== null &&
    Number.isFinite(input.panelFontPtOverride) &&
    input.panelFontPtOverride > 0
      ? input.panelFontPtOverride
      : null;
  const leaderStrokePtOverride =
    input.leaderStrokePtOverride !== undefined &&
    input.leaderStrokePtOverride !== null &&
    Number.isFinite(input.leaderStrokePtOverride) &&
    input.leaderStrokePtOverride > 0
      ? input.leaderStrokePtOverride
      : null;
  const horizontalTrackHeaders = Boolean(input.horizontalTrackHeaders);
  const spotlightTrackLayout: SpotlightTrackLayout = input.spotlightTrackLayout ?? 'callout-cells';
  const tipLabelFormat = input.tipLabelFormat ?? null;
  const tipItalic = Boolean(tipLabelFormat?.italic);
  const tipFontStyle: FontStyle = tipItalic ? 'italic' : 'normal';
  const lockedCategoryColors = input.lockedCategoryColors ?? {};
  const categoryColorOverrides = input.categoryColorOverrides ?? {};
  const panelLabelRaw = (input.panelLabel ?? '').trim();
  const panelLabel: string | null = panelLabelRaw ? panelLabelRaw.slice(0, 6) : null;
  const compressLongBranches = Boolean(input.compressLongBranches);
  const isProteinAlignment = input.alignment?.alphabet === 'aa';

  // Merge full-source locked colors beneath track config & explicit user overrides so focus/prune never recolours categories
  const getColumnColorOverrides = (
    colName: string,
    extra?: Readonly<Record<string, string>>
  ): Record<string, string> | undefined => {
    const lockedCol = lockedCategoryColors[colName];
    const userCol = categoryColorOverrides[colName];
    if (!lockedCol && !extra && !userCol) return undefined;
    return { ...(lockedCol ?? {}), ...(extra ?? {}), ...(userCol ?? {}) };
  };

  // Explicit Study Isolates resolution (NEVER auto-inferred from year, country, or transient search)
  const studyIsolatesCfg = input.studyIsolates ?? null;
  const studyIsolatesEnabled = Boolean(studyIsolatesCfg && studyIsolatesCfg.mode !== 'off');
  const studyIsolateTipIds = new Set<string>();
  if (studyIsolatesCfg && studyIsolatesCfg.mode === 'metadata' && studyIsolatesCfg.column && studyIsolatesCfg.values?.length) {
    const col = studyIsolatesCfg.column;
    const valSet = new Set(studyIsolatesCfg.values);
    for (let i = 0; i < tree.tipIndices.length; i++) {
      const u = tree.tipIndices[i]!;
      const tipName = tree.names[u] ?? '';
      const mv = input.metadata?.rowsByTipName[tipName]?.[col];
      const av = tree.annotations[u]?.traits[col];
      const raw = mv !== null && mv !== undefined ? String(mv).trim() : typeof av === 'string' ? av.trim() : '';
      if (raw && valSet.has(raw)) {
        studyIsolateTipIds.add(tipName);
      }
    }
  } else if (studyIsolatesCfg && studyIsolatesCfg.mode === 'pinned' && studyIsolatesCfg.tipIds?.length) {
    const activeNames = new Set<string>();
    for (let i = 0; i < tree.tipIndices.length; i++) {
      activeNames.add(tree.names[tree.tipIndices[i]!] ?? '');
    }
    for (const id of studyIsolatesCfg.tipIds) {
      if (activeNames.has(id)) studyIsolateTipIds.add(id);
    }
  }
  const studyIsolateCount = studyIsolateTipIds.size;

  // Active-tree metadata values per column so exported legends NEVER leak values from excluded/unfocused tips
  const activeValuesByColumn = new Map<string, Set<string>>();
  if (input.metadata) {
    for (const col of input.metadata.columns) {
      if (col.kind !== 'categorical') continue;
      const present = new Set<string>();
      for (let i = 0; i < tree.tipIndices.length; i++) {
        const tipName = tree.names[tree.tipIndices[i]!] ?? '';
        const raw = input.metadata.rowsByTipName[tipName]?.[col.name];
        if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
          present.add(String(raw).trim());
        }
      }
      activeValuesByColumn.set(col.name, present);
    }
  }
  const filterLegendEntriesToActiveTree = <T extends { readonly label: string }>(
    colName: string,
    entries: readonly T[]
  ): T[] => {
    const present = activeValuesByColumn.get(colName);
    if (!present || present.size === 0) return [...entries];
    const filtered = entries.filter((e) => present.has(e.label));
    return filtered.length > 0 ? filtered : [...entries];
  };

  let hasMissingRenderedValues = false;
  let scaleBarLengthValue: number | null = null;
  const spotlightCallouts: SpotlightCalloutRecord[] = [];

  // Mixed-span horizontal tip label emitter supporting Regular, Bold, Italic, BoldItalic, and keepSuffixUpright
  const buildTipLabelNodes = (params: {
    idPrefix: string;
    tipName: string;
    fallbackLabel: string;
    isCollapsedClade: boolean;
    x: number;
    yBase: number;
    maxWidth: number;
    fontSize: number;
    weight: FontWeight;
    fill: string;
    nodeIndex: number;
  }): { nodes: SceneText[]; fullText: string; totalWidth: number; bbox: BBox } | null => {
    const spans = params.isCollapsedClade
      ? [{ text: params.fallbackLabel, italic: false }]
      : formatTipDisplaySpans(params.tipName, tipLabelFormat, input.metadata ?? null);

    // Single-span fast path (exact 1:1 parity with single SceneText primitive)
    if (spans.length <= 1) {
      const sp = spans[0] ?? { text: params.fallbackLabel, italic: false };
      const st: FontStyle = sp.italic ? 'italic' : 'normal';
      const fitted = fitTextToWidth(sp.text, params.maxWidth, params.fontSize, params.weight, st);
      if (!fitted.text) return null;
      const tNode = makeTextNode(
        params.idPrefix,
        fitted.text,
        params.x,
        params.yBase,
        params.fontSize,
        params.weight,
        params.fill,
        'start',
        { role: 'tip-label', nodeIndex: params.nodeIndex, tipName: params.tipName, interactive: true },
        undefined,
        st
      );
      return {
        nodes: [tNode],
        fullText: fitted.text,
        totalWidth: tNode.measuredWidth,
        bbox: tNode.bbox,
      };
    }

    // Multi-span path (e.g., italic species/isolate name + upright accession/ID suffix)
    const nodes: SceneText[] = [];
    let curX = params.x;
    let remainingW = params.maxWidth;
    let combinedText = '';
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (let sIdx = 0; sIdx < spans.length; sIdx++) {
      if (remainingW <= 2) break;
      const sp = spans[sIdx]!;
      const st: FontStyle = sp.italic ? 'italic' : 'normal';
      const fitted = fitTextToWidth(sp.text, remainingW, params.fontSize, params.weight, st);
      if (!fitted.text) break;
      const tNode = makeTextNode(
        sIdx === 0 ? params.idPrefix : `${params.idPrefix}-s${sIdx}`,
        fitted.text,
        curX,
        params.yBase,
        params.fontSize,
        params.weight,
        params.fill,
        'start',
        { role: 'tip-label', nodeIndex: params.nodeIndex, tipName: params.tipName, interactive: true },
        undefined,
        st
      );
      nodes.push(tNode);
      combinedText += fitted.text;
      curX += tNode.measuredWidth;
      remainingW -= tNode.measuredWidth;
      if (tNode.bbox.minX < minX) minX = tNode.bbox.minX;
      if (tNode.bbox.minY < minY) minY = tNode.bbox.minY;
      if (tNode.bbox.maxX > maxX) maxX = tNode.bbox.maxX;
      if (tNode.bbox.maxY > maxY) maxY = tNode.bbox.maxY;
      if (fitted.text !== sp.text) break;
    }

    if (nodes.length === 0) return null;
    return {
      nodes,
      fullText: combinedText,
      totalWidth: curX - params.x,
      bbox: { minX, minY, maxX, maxY },
    };
  };

  const branchGeometry: BranchGeometryStyle =
    input.layoutMode === 'circular' ? 'orthogonal' : (input.branchGeometry ?? 'orthogonal');
  const branchColorMode: BranchColorMode = input.branchColorMode ?? 'clade-consensus';
  const supportLabelDisplay: SupportLabelDisplay = input.supportLabelDisplay ?? 'off';
  const showCladeWashes = Boolean(input.showCladeWashes);

  const scaleFactor = Math.max(0.85, Math.min(1.25, widthMm / 174));
  const baseFontPt = input.journalPreset === 'custom' ? 6.0 * scaleFactor : preset.baseFontSizePt;
  const axisFontPt = keyFontPtOverride ?? 5.5;
  const branchStrokePt = input.journalPreset === 'custom' ? 0.65 * scaleFactor : preset.branchStrokePt;

  // Compact publication page margins reclaiming dead horizontal margin space (especially at 85 mm)
  const marginsPt = input.customMarginsPt
    ? { ...input.customMarginsPt }
    : {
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
  const customCladeLabels = input.customCladeLabels ?? {};
  const requestedTipLabelMode: TipLabelMode =
    input.tipLabelMode ?? (input.showTipLabels === false ? 'off' : 'auto');
  const showHpdBars = input.showHpdBars ?? true;
  const supportDisplayMode: SupportDisplayMode =
    input.supportDisplayMode ?? (input.showNodeSupports === false ? 'off' : 'node-dots');
  const showNodeSupports = supportDisplayMode !== 'off';
  const supportThreshold = input.supportThreshold ?? 0.7;
  const showScaleBar = input.showScaleBar ?? true;
  const showLegends = input.showLegends ?? true;

  const rawGenomeTrackMode: GenomeTrackMode =
    input.genomeTrackMode ?? (input.showSnpTrack ? 'snp-matrix' : 'off');
  const effectiveGenomeTrackMode: GenomeTrackMode =
    input.layoutMode === 'circular' ? 'off' : rawGenomeTrackMode;
  const hasGff3Features = Boolean(input.features && input.features.length > 0);
  const showSnpTrack = Boolean(
    effectiveGenomeTrackMode === 'snp-matrix' && input.alignment && input.layoutMode !== 'circular'
  );
  const genomeMutationStyle: GenomeMutationDisplayStyle = input.genomeMutationStyle ?? 'lollipops';
  const mutationGeneFilter: string | null = input.mutationGeneFilter?.trim() || null;

  const lollipopPosition: LollipopPosition = input.lollipopPosition ?? 'top';

  const branchMutationMode: BranchMutationCalloutMode =
    input.layoutMode === 'circular' ? 'off' : (input.branchMutationMode ?? 'off');
  const branchMutationFilter: BranchMutationFilterMode =
    input.branchMutationFilter ?? (isProteinAlignment || hasGff3Features ? 'nonsyn-aa' : 'all-nt');
  const branchMutationSynapomorphiesOnly = input.branchMutationSynapomorphiesOnly ?? true;
  const branchMutationMaxPerBranch = Math.max(
    1,
    Math.min(6, Math.round(input.branchMutationMaxPerBranch ?? 3))
  );
  const pinnedMutationNodeIds = input.pinnedMutationNodeIds ?? new Set<number>();

  const showRecombination = Boolean(
    !isProteinAlignment &&
      input.layoutMode !== 'circular' &&
      input.showRecombination &&
      input.recombination &&
      input.recombination.length > 0
  );
  const recombinationStyle: RecombinationDisplayStyle = input.recombinationStyle ?? 'intervals';
  const recombinationLabelMode: RecombinationLabelMode = input.recombinationLabelMode ?? 'auto';
  const recombinationColorBy: RecombinationColorBy = input.recombinationColorBy ?? 'fixed';
  const requestedRecombColorCol =
    input.recombinationColorColumn && input.recombinationColorColumn.trim()
      ? input.recombinationColorColumn.trim()
      : null;

  // Decoupled horizontal Genome Strip layers:
  // Users can independently toggle GFF3 Gene Map, Genome Mutations/SNPs, and Recombination
  // in any combination without forcing them together.
  const requestedStripMutations =
    input.showGenomeMutations !== undefined
      ? Boolean(input.showGenomeMutations)
      : effectiveGenomeTrackMode === 'lollipop-strip';
  const requestedStripOrfs =
    input.showGenomeMap !== undefined
      ? Boolean(input.showGenomeMap)
      : effectiveGenomeTrackMode === 'lollipop-strip';

  const showStripMutations = Boolean(
    input.layoutMode !== 'circular' &&
      !showSnpTrack &&
      requestedStripMutations &&
      (input.alignment || input.parsimony)
  );
  const showStripOrfs = Boolean(
    input.layoutMode !== 'circular' &&
      !showSnpTrack &&
      requestedStripOrfs &&
      (hasGff3Features || (isProteinAlignment && showStripMutations))
  );
  const showStripRecomb = Boolean(
    input.layoutMode !== 'circular' && !showSnpTrack && showRecombination
  );
  const showGenomeStrip = showStripMutations || showStripOrfs || showStripRecomb;

  // SNP-Matrix top header schematic (shown above SNP matrix when ORFs or Recombination enabled)
  const showGenomeMap = Boolean(
    showSnpTrack &&
      !isProteinAlignment &&
      ((input.showGenomeMap && hasGff3Features) || showRecombination)
  );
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
    effectiveSupportType === 'sh-alrt-ufboot'
      ? '0-100'
      : !input.supportScale || input.supportScale === 'auto'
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

  // Optional explicit long-branch axis break (//) on rectangular / time-scaled phylograms.
  // Never activates unless explicitly toggled on; preserves ingroup scale cleanly and flags every broken edge.
  const truncatedBranches = new Map<number, { origLen: number; shownLen: number }>();
  const nodeRawXShift = new Float64Array(n);
  if (
    compressLongBranches &&
    (input.layoutMode === 'rectangular' || input.layoutMode === 'time-scaled')
  ) {
    const posLengths: number[] = [];
    for (let u = 0; u < n; u++) {
      if (u === tree.rootIndex) continue;
      const p = tree.parent[u]!;
      if (p < 0) continue;
      const edgeSpan = Math.max(0, rawX[u]! - rawX[p]!);
      if (edgeSpan > 1e-12) posLengths.push(edgeSpan);
    }
    if (posLengths.length >= 4) {
      posLengths.sort((a, b) => a - b);
      const qAt = (q: number) => posLengths[Math.min(posLengths.length - 1, Math.floor(q * (posLengths.length - 1)))]!;
      const p25 = qAt(0.25);
      const p50 = qAt(0.5);
      const p75 = qAt(0.75);
      const p95 = qAt(0.95);
      const maxEdge = posLengths[posLengths.length - 1]!;
      const iqr = Math.max(0, p75 - p25);
      const outlierThresh = Math.max(p95 * 2.8, p50 + Math.max(iqr * 6.0, p95 * 1.5));

      if (p95 > 1e-12 && maxEdge > outlierThresh && maxEdge / p95 >= 2.8) {
        const capLen = Math.max(outlierThresh * 0.85, p95 * 2.2);
        const origRawX = rawX.slice();
        const stack: number[] = [tree.rootIndex];
        while (stack.length > 0) {
          const u = stack.pop()!;
          for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
            const origEdge = Math.max(0, origRawX[c]! - origRawX[u]!);
            if (origEdge > outlierThresh) {
              const shownEdge =
                capLen + Math.log1p((origEdge - capLen) / Math.max(1e-12, capLen)) * (capLen * 0.16);
              truncatedBranches.set(c, { origLen: origEdge, shownLen: shownEdge });
              rawX[c] = rawX[u]! + shownEdge;
            } else {
              rawX[c] = rawX[u]! + origEdge;
            }
            nodeRawXShift[c] = rawX[c]! - origRawX[c]!;
            stack.push(c);
          }
        }
      }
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
        const displayLabel = formatTipDisplayLabel(tipName, tipLabelFormat, input.metadata ?? null);
        displayedRows.push({
          nodeIndex: u,
          isCollapsedClade: false,
          collapsedTipCount: 1,
          descendantTipIndices: [u],
          descendantTipNames: [tipName],
          label: displayLabel,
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
        const customLbl = (customCladeLabels[u] ?? '').trim();
        const cladeLabel = customLbl || formatCollapsedCladeLabel(tree.names[u] ?? '', subTips.length);
        const subtext = customLbl
          ? formatCladeEpidemiologicalSubtext(subTipNames, input.metadata ?? null)
          : undefined;
        displayedRows.push({
          nodeIndex: u,
          isCollapsedClade: true,
          collapsedTipCount: subTips.length,
          descendantTipIndices: subTips,
          descendantTipNames: subTipNames,
          label: cladeLabel,
          subtext,
          hasCustomLabel: Boolean(customLbl),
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

  // Helper computing Support-by-Weight stroke width when supportDisplayMode === 'branch-weight'
  const getBranchSupportWeight = (u: number, fallbackStroke: number): number => {
    if (supportDisplayMode !== 'branch-weight' || effectiveSupportType === 'node-id') {
      return fallbackStroke;
    }
    const densityScale = rowCount > 500 ? Math.max(0.42, fallbackStroke / 0.65) : 1.0;
    if (tree.isTip[u] || u === tree.rootIndex) {
      return Number((0.52 * densityScale).toFixed(3));
    }
    const resolved = resolveNodeSupport(tree, u, effectiveSupportType, effectiveSupportScale);
    const tier = evaluateSupportTier(resolved, supportThreshold);
    if (tier === 'strong') {
      return Number((0.95 * densityScale).toFixed(3));
    }
    if (tier === 'moderate') {
      return Number((0.55 * densityScale).toFixed(3));
    }
    return Number((0.32 * densityScale).toFixed(3));
  };

  // Pre-scan visible internal node supports under the active dataset SupportType & SupportScale
  let visibleStrongSupportCount = 0;
  let visibleModerateSupportCount = 0;
  let visibleLowSupportCount = 0;
  if (
    showNodeSupports &&
    effectiveSupportType !== 'node-id' &&
    rowCount <= 1500
  ) {
    for (let u = 0; u < n; u++) {
      if (!visibleNodeMask[u] || tree.isTip[u] || u === tree.rootIndex) continue;
      const resolved = resolveNodeSupport(tree, u, effectiveSupportType, effectiveSupportScale);
      const tier = evaluateSupportTier(resolved, supportThreshold);
      if (tier === 'strong') visibleStrongSupportCount++;
      else if (tier === 'moderate') visibleModerateSupportCount++;
      else visibleLowSupportCount++;
    }
  }

  // 3. Resolve metadata tracks with curated editorial palettes & binary alert styling
  //    Enabled in BOTH rectangular/time-scaled/cladogram AND circular (concentric rings) modes!
  // Strict typographic ladder: Track headers 5.5 pt regular #475569 (or journal keyFontPtOverride)
  const TRACK_HEADER_ROT_DEG = horizontalTrackHeaders ? 0 : -58;
  const headerRad = (Math.abs(TRACK_HEADER_ROT_DEG) * Math.PI) / 180;
  const sinHdr = horizontalTrackHeaders ? 0 : Math.sin(headerRad);
  const cosHdr = horizontalTrackHeaders ? 1 : Math.cos(headerRad);
  const trackHeaderFontPt = keyFontPtOverride ?? 5.5;
  const trackHeaderLineH = measureTextPt('Ag', trackHeaderFontPt, 'normal').lineHeight;
  // Center-to-center pitch ensuring adjacent headers never touch visually
  const minTrackPitchPt = horizontalTrackHeaders ? 8.5 : trackHeaderLineH / sinHdr + 1.0;

  const resolvedTracks: ResolvedTrack[] = [];
  const metaTable = input.metadata ?? null;
  let trackGap = 2.4;

  if (metaTable) {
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
          getColumnColorOverrides(colMeta.name, cfg.categoryColors),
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

  // Resolve Clade Bracket & Clade Shading categorical column & effective TipLabelMode
  let bracketColumnName: string | null = null;
  if (metaTable && input.layoutMode !== 'circular') {
    if (
      input.bracketColumn &&
      metaTable.columns.some((c) => c.name === input.bracketColumn && c.kind === 'categorical')
    ) {
      bracketColumnName = input.bracketColumn;
    } else {
      const CLADE_COL_RE = /clade|lineage|subclade|genotype|subtype|genus|serotype|group/i;
      const preferredEnabled = resolvedTracks.find(
        (t) => t.config.kind === 'categorical' && !t.isBinary && CLADE_COL_RE.test(t.config.column)
      );
      const preferredMeta = metaTable.columns.find(
        (c) => c.kind === 'categorical' && !isBinaryFlagColumn(c.name, c.uniqueValues ?? []) && CLADE_COL_RE.test(c.name)
      );
      const firstEnabledNonBinary = resolvedTracks.find(
        (t) => t.config.kind === 'categorical' && !t.isBinary
      );
      const firstEnabledCat = resolvedTracks.find((t) => t.config.kind === 'categorical');
      const firstMetaCat = metaTable.columns.find((c) => c.kind === 'categorical');
      bracketColumnName =
        preferredEnabled?.config.column ??
        preferredMeta?.name ??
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

    // Compute exact horizontal overhang for rightmost track headers
    let distFromRightEnd = 0;
    for (let i = resolvedTracks.length - 1; i >= 0; i--) {
      const colW = resolvedTracks[i]!.widthPt;
      const hdr = preparedTrackHeaders[i]!;
      const anchorToRightEdge = distFromRightEnd + colW * 0.5;
      const reachRight = horizontalTrackHeaders
        ? hdr.width * 0.5
        : hdr.width * cosHdr + hdr.descent * sinHdr;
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
          getColumnColorOverrides(branchColorCol),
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
          getColumnColorOverrides(colMeta.name),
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

  // Resolve recombination event display labels & donor/recombinant/major-parent category colors
  // reusing the EXACT category color map of the phylogeny so box hues match tree branches/tracks 1:1.
  let recombColorCol: string | null = null;
  let recombCategoryColors: Record<string, string> | null = null;
  let recombVisualStyles: RecombinationEventVisualStyle[] | undefined;
  let recombinationColorSummary: RecombinationColorSummary | null = null;
  const recombMatchedCategories = new Set<string>();

  if (showRecombination && input.recombination && input.recombination.length > 0) {
    const needCategoryLookup =
      recombinationColorBy !== 'fixed' || recombinationLabelMode === 'donor';

    if (needCategoryLookup) {
      const firstCatTrack = resolvedTracks.find(
        (t) => t.config.kind === 'categorical' && t.categoryColors
      );
      const autoCol =
        branchColorCol ??
        (tipColorKind === 'categorical' ? tipColorCol : null) ??
        (showCladeWashes && bracketColumnName ? bracketColumnName : null) ??
        firstCatTrack?.config.column ??
        null;
      const candidateCol = requestedRecombColorCol ?? autoCol;

      if (candidateCol) {
        if (branchColorCol === candidateCol && branchCategoryColors) {
          recombColorCol = candidateCol;
          recombCategoryColors = branchCategoryColors;
        } else if (tipColorCol === candidateCol && tipCategoryColors) {
          recombColorCol = candidateCol;
          recombCategoryColors = tipCategoryColors;
        } else {
          const matchingTrack = resolvedTracks.find(
            (t) => t.config.column === candidateCol && t.categoryColors
          );
          if (matchingTrack?.categoryColors) {
            recombColorCol = candidateCol;
            recombCategoryColors = matchingTrack.categoryColors;
          } else {
            const uniq = new Set<string>();
            if (metaTable) {
              const colMeta = metaTable.columns.find((c) => c.name === candidateCol);
              if (colMeta?.uniqueValues) {
                for (const v of colMeta.uniqueValues) uniq.add(v);
              }
            }
            for (let u = 0; u < n; u++) {
              const tv = tree.annotations[u]?.traits[candidateCol];
              if (typeof tv === 'string' && tv.trim()) uniq.add(tv.trim());
            }
            if (uniq.size > 0) {
              recombColorCol = candidateCol;
              recombCategoryColors = buildCategoryColorMap(
                Array.from(uniq).sort(),
                getColumnColorOverrides(candidateCol),
                0,
                candidateCol,
                paletteId
              );
            }
          }
        }
      }
    }

    const displayLabelByTipId = new Map<string, string>();
    for (let u = 0; u < n; u++) {
      if (!tree.isTip[u]) continue;
      const rawName = tree.names[u];
      if (!rawName) continue;
      displayLabelByTipId.set(
        rawName,
        formatTipDisplayLabel(rawName, tipLabelFormat, metaTable)
      );
    }
    if (metaTable) {
      for (const rawTipId of Object.keys(metaTable.rowsByTipName)) {
        if (!displayLabelByTipId.has(rawTipId)) {
          displayLabelByTipId.set(
            rawTipId,
            formatTipDisplayLabel(rawTipId, tipLabelFormat, metaTable)
          );
        }
      }
    }

    const batch = resolveRecombinationEvents(input.recombination, recombinationColorBy, {
      tree,
      metadata: metaTable,
      column: recombColorCol,
      validCategories: recombCategoryColors ? Object.keys(recombCategoryColors) : undefined,
      displayLabelByTipId,
    });

    const useCategoryPalette =
      recombinationColorBy !== 'fixed' && recombColorCol !== null && recombCategoryColors !== null;

    recombVisualStyles = batch.events.map((ev) => {
      const donorM = ev.minorParentMatch;
      const donorLabel = donorM.category
        ? `${donorM.isProxyUnknown ? '~' : ''}${donorM.category}`
        : donorM.matchedTipDisplay
          ? `${donorM.isProxyUnknown ? '~' : ''}${donorM.matchedTipDisplay}`
          : donorM.status === 'unknown'
            ? '?'
            : donorM.cleaned || '?';

      if (!useCategoryPalette || !recombCategoryColors) {
        return {
          fill: '#FCA5A5',
          stroke: RECOMB_COLOR,
          textColor: '#991B1B',
          dotFill: RECOMB_COLOR,
          stemStroke: '#FCA5A5',
          rugStroke: '#B91C1C',
          strokeWidth: 0.45,
          isProxyUnknown: false,
          compactId: ev.compactId,
          recombinantLabel: ev.recombinantDisplay,
          donorLabel,
          resolvedCategory: null,
        };
      }

      const activeM = ev.activeColorMatch;
      const cat = activeM?.category ?? null;
      const baseHex = cat ? recombCategoryColors[cat] ?? null : null;
      if (cat && baseHex) {
        recombMatchedCategories.add(cat);
        return {
          fill: mixHexWithWhite(baseHex, 0.3),
          stroke: baseHex,
          textColor: darkenHexForText(baseHex, 0.44),
          dotFill: baseHex,
          stemStroke: mixHexWithWhite(baseHex, 0.5),
          rugStroke: baseHex,
          strokeWidth: 0.55,
          isProxyUnknown: Boolean(activeM?.isProxyUnknown),
          compactId: ev.compactId,
          recombinantLabel: ev.recombinantDisplay,
          donorLabel,
          resolvedCategory: cat,
        };
      }

      // Honest neutral slate for unknown / unmatched / ambiguous parent references
      return {
        fill: '#F1F5F9',
        stroke: '#94A3B8',
        textColor: '#475569',
        dotFill: '#94A3B8',
        stemStroke: '#CBD5E1',
        rugStroke: '#94A3B8',
        strokeWidth: 0.45,
        isProxyUnknown: false,
        compactId: ev.compactId,
        recombinantLabel: ev.recombinantDisplay,
        donorLabel,
        resolvedCategory: null,
      };
    });

    recombinationColorSummary = {
      colorBy: recombinationColorBy,
      resolvedColumn: recombColorCol,
      matchedCount: batch.matchedCount,
      proxyCount: batch.proxyCount,
      unknownCount: batch.unknownCount,
      ambiguousCount: batch.ambiguousCount,
      unmatchedCount: batch.unmatchedCount,
      totalCount: batch.totalCount,
    };
  }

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
    if (studyIsolateCount > 0) {
      legendBlocks.push({
        title: 'Isolates',
        kind: 'note',
        noteText: `Bold = study isolate (n=${studyIsolateCount}); regular = reference`,
      });
    }
    if (branchColorCol && branchCategoryColors && !resolvedTracks.some((t) => t.config.column === branchColorCol)) {
      legendBlocks.push({
        title: branchColorCol,
        column: branchColorCol,
        kind: 'categorical',
        items: filterLegendEntriesToActiveTree(
          branchColorCol,
          Object.entries(branchCategoryColors).map(([label, color]) => ({
            label,
            color,
            symbol: (tipColorCol === branchColorCol ? 'circle-filled' : 'rect') as LegendSymbolKind,
          }))
        ),
      });
      legendColumnsAdded.add(branchColorCol);
    }
    if (tipColorCol && !legendColumnsAdded.has(tipColorCol) && !resolvedTracks.some((t) => t.config.column === tipColorCol)) {
      if (tipColorKind === 'categorical' && tipCategoryColors) {
        legendBlocks.push({
          title: tipColorCol,
          column: tipColorCol,
          kind: 'categorical',
          items: filterLegendEntriesToActiveTree(
            tipColorCol,
            Object.entries(tipCategoryColors).map(([label, color]) => ({
              label,
              color,
              symbol: 'circle-filled' as LegendSymbolKind,
            }))
          ),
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
        items: filterLegendEntriesToActiveTree(
          tipShapeCol,
          Object.entries(tipShapeMap).map(([label, shape]) => ({
            label,
            color: INK_SECONDARY,
            symbol: `shape-${shape}` as LegendSymbolKind,
          }))
        ),
      });
    }
    for (const tr of resolvedTracks) {
      if (tr.config.hideLegend) continue;
      if (tr.config.kind === 'categorical' && tr.categoryColors) {
        legendBlocks.push({
          title: tr.config.column,
          column: tr.config.column,
          kind: 'categorical',
          items: filterLegendEntriesToActiveTree(
            tr.config.column,
            Object.entries(tr.categoryColors).map(([label, color]) => ({ label, color }))
          ),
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
      legendColumnsAdded.add(tr.config.column);
    }

    // If Clade Shading (8% Wash) is active outside Clade Brackets mode with no custom clade labels,
    // precompute monophyletic wash spans and emit a clear '<column> (shaded)' legend key so
    // shaded background blocks are never unexplained on the figure.
    const hasCustomUncollapsedCladeLabels = Object.entries(customCladeLabels).some(([k, v]) => {
      const nid = Number(k);
      return (
        Boolean((v ?? '').trim()) &&
        Number.isInteger(nid) &&
        nid >= 0 &&
        nid < n &&
        !tree.isTip[nid] &&
        nid !== tree.rootIndex &&
        Boolean(visibleNodeMask[nid]) &&
        !collapsedSet.has(nid)
      );
    });
    if (
      showCladeWashes &&
      input.layoutMode !== 'circular' &&
      resolvedTipLabelMode !== 'clade-brackets' &&
      !hasCustomUncollapsedCladeLabels &&
      bracketColumnName &&
      metaTable &&
      !legendColumnsAdded.has(bracketColumnName)
    ) {
      const colKey = bracketColumnName;
      const washColMeta = metaTable.columns.find((c) => c.name === colKey);
      const getTipTrait = (tipName: string): string | null => {
        const rec = metaTable.rowsByTipName[tipName];
        const raw = rec ? rec[colKey] : null;
        return raw !== null && raw !== undefined ? String(raw) : null;
      };
      const washSpansPreview = computeMonophyleticCladeBrackets(
        tree,
        displayedRows,
        getTipTrait,
        input.bracketMinSize ?? undefined
      ).brackets;
      if (washSpansPreview.length > 0 && washColMeta?.uniqueValues) {
        const washPaletteMap = buildCategoryColorMap(
          washColMeta.uniqueValues,
          getColumnColorOverrides(colKey),
          0,
          colKey,
          paletteId
        );
        const seenLabels = new Set<string>();
        const shadedItems: LegendItemSpec[] = [];
        for (const sp of washSpansPreview) {
          if (seenLabels.has(sp.label)) continue;
          seenLabels.add(sp.label);
          shadedItems.push({
            label: sp.label,
            color: sp.color ?? washPaletteMap[sp.label] ?? palSpec.accent,
          });
        }
        if (shadedItems.length > 0) {
          legendBlocks.push({
            title: `${colKey} (shaded)`,
            column: colKey,
            kind: 'categorical',
            items: shadedItems,
          });
          legendColumnsAdded.add(colKey);
        }
      }
    }

    if (showSnpTrack) {
      if (isProteinAlignment) {
        legendBlocks.push({
          title: 'Protein AA',
          kind: 'symbol',
          items: AA_BIOCHEM_LEGEND_ITEMS.map((it) => ({ label: it.label, color: it.color })),
        });
      } else {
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
    }
    if (
      showNodeSupports &&
      effectiveSupportType !== 'node-id' &&
      (visibleStrongSupportCount > 0 || visibleModerateSupportCount > 0 || (supportDisplayMode === 'branch-weight' && visibleLowSupportCount > 0))
    ) {
      const isDual = effectiveSupportType === 'sh-alrt-ufboot';
      const isPctScale = effectiveSupportScale === '0-100';
      const suffix = effectiveSupportType === 'bootstrap' && isPctScale ? '%' : '';
      const tPct = Math.round(supportThreshold * 100);
      const strongLbl = isDual ? '≥80/95%' : isPctScale ? `≥95${suffix}` : '≥0.95';
      const modLbl = isDual
        ? `≥${tPct}/${tPct}%`
        : isPctScale
          ? `${tPct}–95${suffix}`
          : `${supportThreshold.toFixed(2)}–0.95`;
      const lowLbl = isDual
        ? `<${tPct}/${tPct}%`
        : isPctScale
          ? `<${tPct}${suffix}`
          : `<${supportThreshold.toFixed(2)}`;

      if (supportDisplayMode === 'branch-weight') {
        legendBlocks.push({
          title: supportTypeDisplayLabel(effectiveSupportType),
          kind: 'symbol',
          items: [
            { label: strongLbl, color: INK_PRIMARY, symbol: 'line-thick' },
            { label: modLbl, color: INK_PRIMARY, symbol: 'line-mid' },
            { label: lowLbl, color: INK_PRIMARY, symbol: 'line-thin' },
          ],
        });
      } else if (supportDisplayMode === 'numerals-only') {
        legendBlocks.push({
          title: supportTypeDisplayLabel(effectiveSupportType),
          kind: 'note',
          noteText: isDual
            ? `Node numerals ≥${tPct}/${tPct}%`
            : `Node numerals ≥${isPctScale ? `${tPct}${suffix}` : supportThreshold.toFixed(2)}`,
        });
      } else {
        const supItems: LegendItemSpec[] = [];
        if (visibleStrongSupportCount > 0) {
          supItems.push({ label: strongLbl, color: INK_PRIMARY, symbol: 'circle-filled' });
        }
        if (visibleModerateSupportCount > 0) {
          supItems.push({ label: modLbl, color: INK_PRIMARY, symbol: 'circle-open' });
        }
        if (supItems.length > 0) {
          legendBlocks.push({
            title: supportTypeDisplayLabel(effectiveSupportType),
            kind: 'symbol',
            items: supItems,
          });
        }
      }
    }
    if (truncatedBranches.size > 0) {
      legendBlocks.push({
        title: 'Scale',
        kind: 'note',
        noteText: `// truncated long branch${truncatedBranches.size > 1 ? `es (×${truncatedBranches.size})` : ''}`,
      });
    }
    if (showHpdBars && hasBeastHeights && input.layoutMode !== 'circular') {
      legendBlocks.push({
        title: 'Node',
        kind: 'symbol',
        items: [{ label: '95% HPD', color: hpdColor, symbol: 'hpd-bar' }],
      });
    }
    if (showRecombination && (showSnpTrack || showStripRecomb)) {
      if (
        recombinationColorBy !== 'fixed' &&
        recombColorCol &&
        recombCategoryColors &&
        recombinationColorSummary
      ) {
        // Ensure the category palette key appears in the legend (and includes any cropped-outgroup donor categories!)
        if (!legendColumnsAdded.has(recombColorCol)) {
          const allItems = Object.entries(recombCategoryColors).map(([label, color]) => ({
            label,
            color,
          }));
          const activeFiltered = filterLegendEntriesToActiveTree(recombColorCol, allItems);
          const included = new Set(activeFiltered.map((it) => it.label));
          const mergedItems = [...activeFiltered];
          for (const it of allItems) {
            if (!included.has(it.label) && recombMatchedCategories.has(it.label)) {
              mergedItems.push(it);
              included.add(it.label);
            }
          }
          if (mergedItems.length > 0) {
            legendBlocks.push({
              title: recombColorCol,
              column: recombColorCol,
              kind: 'categorical',
              items: mergedItems,
            });
            legendColumnsAdded.add(recombColorCol);
          }
        } else if (recombMatchedCategories.size > 0) {
          const existingIdx = legendBlocks.findIndex(
            (b) => b.kind === 'categorical' && b.column === recombColorCol && b.items
          );
          if (existingIdx >= 0) {
            const existing = legendBlocks[existingIdx]!;
            const have = new Set((existing.items ?? []).map((it) => it.label));
            const extras: LegendItemSpec[] = [];
            for (const [label, color] of Object.entries(recombCategoryColors)) {
              if (recombMatchedCategories.has(label) && !have.has(label)) {
                extras.push({ label, color });
              }
            }
            if (extras.length > 0) {
              legendBlocks[existingIdx] = {
                ...existing,
                items: [...(existing.items ?? []), ...extras],
              };
            }
          }
        }

        const roleLabel =
          recombinationColorBy === 'minor-parent'
            ? 'Donor'
            : recombinationColorBy === 'recombinant'
              ? 'Recombinant'
              : 'Major parent';
        const hasUnmatched =
          recombinationColorSummary.matchedCount < recombinationColorSummary.totalCount;
        const proxyNote =
          recombinationColorSummary.proxyCount > 0 ? ', dashed = proxy' : '';

        if (recombinationStyle === 'density') {
          legendBlocks.push({
            title: 'Recomb',
            kind: 'symbol',
            items: [
              {
                label: `Breakpoint density (rug = ${roleLabel}: ${recombColorCol})`,
                color: RECOMB_COLOR,
                symbol: 'density-curve',
              },
            ],
          });
        } else if (hasUnmatched) {
          legendBlocks.push({
            title: `Recomb (${roleLabel} · ${recombColorCol}${proxyNote})`,
            kind: 'symbol',
            items: [{ label: 'Unmatched', color: '#CBD5E1' }],
          });
        } else {
          legendBlocks.push({
            title: 'Recomb',
            kind: 'note',
            noteText: `${roleLabel} (${recombColorCol}${proxyNote})`,
          });
        }
      } else {
        const recombLegendItem: LegendItemSpec =
          recombinationStyle === 'density'
            ? { label: 'Breakpoint density', color: RECOMB_COLOR, symbol: 'density-curve' }
            : recombinationStyle === 'breakpoints'
              ? { label: 'Breakpoint', color: RECOMB_COLOR, symbol: 'circle-filled' }
              : recombinationStyle === 'swimlanes'
                ? { label: 'Event lanes', color: RECOMB_COLOR }
                : { label: 'Breakpoint', color: RECOMB_COLOR };
        legendBlocks.push({
          title: 'Recomb',
          kind: 'symbol',
          items: [recombLegendItem],
        });
      }
    }
    if ((branchMutationMode !== 'off' || showStripMutations) && input.parsimony) {
      const baseMutNote = isProteinAlignment
        ? branchMutationSynapomorphiesOnly
          ? 'Protein AA (CI=1.0)'
          : 'Protein AA'
        : branchMutationFilter === 'nonsyn-aa' && hasGff3Features
          ? branchMutationSynapomorphiesOnly
            ? 'Non-syn AA (CI=1.0)'
            : 'Non-syn AA'
          : branchMutationSynapomorphiesOnly
            ? 'NT (CI=1.0)'
            : 'All NT';
      const geneSuffix = mutationGeneFilter ? ` · ${mutationGeneFilter}` : '';
      if (showStripMutations && genomeMutationStyle === 'density') {
        legendBlocks.push({
          title: 'Mutations',
          kind: 'symbol',
          items: [
            {
              label: `${baseMutNote}${geneSuffix}`,
              color: palSpec.accent,
              symbol: 'density-curve',
            },
          ],
        });
      } else {
        legendBlocks.push({
          title: 'Mutations',
          kind: 'note',
          noteText: `${baseMutNote}${geneSuffix}`,
        });
      }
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
    Boolean(input.expandLegendRows),
    keyFontPtOverride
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
  // Guaranteed header top reserve in rectangular mode (rotated -58 deg, staggered horizontal tiers, or Focal samples header)
  const needsFocalTitleBand =
    input.layoutMode !== 'circular' && spotlightActive && resolvedTipLabelMode === 'focal';
  const trackHeaderReserveH =
    input.layoutMode !== 'circular' && resolvedTracks.length > 0
      ? horizontalTrackHeaders
        ? Math.ceil((trackHeaderLineH + 2.5) * Math.min(3, Math.max(1, resolvedTracks.length)) + 4)
        : Math.ceil(maxHeaderAdvancePt * sinHdr + trackHeaderFontPt + 6)
      : needsFocalTitleBand
        ? Math.ceil(trackHeaderLineH + 6)
        : 0;

  // Precompute genome window coordinates for exact short-ORF callout and recombination swimlane heights
  const rawGenomeLen = Math.max(
    1,
    input.alignment?.length ??
      Math.max(
        (input.features ?? []).reduce((a, f) => Math.max(a, f.end), 0),
        (input.recombination ?? []).reduce((a, r) => Math.max(a, r.end), 0)
      )
  );
  const preWin = input.genomeWindow ?? [1, rawGenomeLen];
  const preWinStart1 = Math.max(1, Math.min(rawGenomeLen, Math.floor(preWin[0])));
  const preWinEnd1 = Math.max(preWinStart1, Math.min(rawGenomeLen, Math.floor(preWin[1])));

  const estSnpW = Math.max(80, contentW * 0.38);
  const snpHeaderOrfCalloutH =
    showGenomeMap && input.showGenomeMap && input.features && input.features.length > 0 && estSnpW >= 140
      ? estimateShortOrfCalloutHeightPt(input.features, estSnpW, preWinStart1, preWinEnd1)
      : 0;
  const snpHeaderSwimlaneCount =
    showGenomeMap && showRecombination && recombinationStyle === 'swimlanes' && input.recombination
      ? computeRecombinationSwimlaneCount(input.recombination, preWinStart1, preWinEnd1, estSnpW)
      : 1;
  const snpHeaderRecombH = showRecombination
    ? getRecombinationBandHeightPt(recombinationStyle, 'snp-header', snpHeaderSwimlaneCount)
    : 0;
  const genomeHeaderReserveH = showGenomeMap
    ? showRecombination
      ? Math.ceil(35.5 + snpHeaderOrfCalloutH + snpHeaderRecombH)
      : Math.ceil(30 + snpHeaderOrfCalloutH)
    : showSnpTrack
      ? Math.max(14, baseFontPt * 2.2)
      : 0;

  const stripShortOrfCalloutH =
    showGenomeStrip && showStripOrfs && !isProteinAlignment && input.features && input.features.length > 0
      ? estimateShortOrfCalloutHeightPt(input.features, contentW, preWinStart1, preWinEnd1)
      : 0;
  const stripSwimlaneCount =
    showGenomeStrip && showStripRecomb && recombinationStyle === 'swimlanes' && input.recombination
      ? computeRecombinationSwimlaneCount(input.recombination, preWinStart1, preWinEnd1, contentW)
      : 1;
  const lollipopStripH = showGenomeStrip
    ? estimateGenomeStripHeight({
        showMutations: showStripMutations,
        genomeMutationStyle,
        showOrfs: showStripOrfs,
        shortOrfCalloutH: stripShortOrfCalloutH,
        showRecombination: showStripRecomb,
        recombinationStyle,
        swimlaneCount: stripSwimlaneCount,
      })
    : 0;
  const lollipopTopReserveH = showGenomeStrip && lollipopPosition === 'top' ? lollipopStripH + 6 : 0;
  const lollipopBottomReserveH = showGenomeStrip && lollipopPosition === 'bottom' ? lollipopStripH + 6 : 0;
  const panelFontPtResolved = panelFontPtOverride ?? 10.0;
  const panelReserveH = panelLabel ? Math.max(10.5, panelFontPtResolved + 2.5) : 0;

  const headerBandH =
    panelReserveH +
    (lollipopTopReserveH > 0
      ? lollipopTopReserveH + Math.max(2, trackHeaderReserveH)
      : Math.max(2, trackHeaderReserveH, genomeHeaderReserveH));
  // Ensure comfortable top page breathing room when track headers are enabled
  const finalMarginsPt = {
    ...marginsPt,
    top:
      !input.customMarginsPt && input.layoutMode !== 'circular' && (resolvedTracks.length > 0 || needsFocalTitleBand)
        ? Math.max(marginsPt.top, 8)
        : marginsPt.top,
  };

  // Auto-Fit Page Height ("Show All Tips") dynamically expands figure height for <= 350 tip trees
  // (or up to 1,200 tips when explicitly requested for a Supplementary Atlas companion)
  let heightPt = baseHeightPt;
  let heightMm = baseHeightMm;
  const maxAutoFitRows = input.allowLargeAutoFit ? 1200 : 350;
  if (input.autoFitHeight && input.layoutMode !== 'circular' && rowCount <= maxAutoFitRows) {
    const autoFitFontPt = tipFontPtOverride ?? resolveTipFontPt(tipFontSize, baseFontPt, 20);
    const labelLineH = measureTextPt('Ag', autoFitFontPt, 'normal', tipFontStyle).lineHeight;
    const minRowHeightPt = Math.ceil((labelLineH + 1.8) * 10) / 10;
    const neededPlotH = rowCount * minRowHeightPt;
    const neededTotalPt =
      finalMarginsPt.top +
      headerBandH +
      neededPlotH +
      axisBandH +
      bracketCaptionReserveH +
      lollipopBottomReserveH +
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

  const tipRows: TipRowCoordinate[] = [];
  const trackRows: TrackRowGeometry[] = [];
  const visibleTipLabelTexts: string[] = [];
  const visibleCladeBracketTexts: string[] = [];
  const visibleAxisTexts: string[] = [];
  const visibleTrackHeaderTexts: string[] = [];
  const visibleMutationPillTexts: string[] = [];
  const visibleLollipopTexts: string[] = [];

  // Optional multi-panel journal figure tag (e.g. "a", "A", "b") in crisp bold upright Arial at top-left
  if (panelLabel) {
    const panelFontPt = panelFontPtResolved;
    const pm = measureTextPt(panelLabel, panelFontPt, 'bold');
    const panelNode = makeTextNode(
      'figure-panel-label',
      panelLabel,
      contentBox.minX,
      contentBox.minY + pm.ascent,
      panelFontPt,
      'bold',
      INK_TITLE,
      'start',
      { role: 'panel-label', value: panelLabel }
    );
    layerMap['grid-and-axes'].push(panelNode);
    visibleAxisTexts.push(panelLabel);
  }

  const plotTop = contentBox.minY + headerBandH;
  const legendTop = contentBox.maxY - legendPlan.heightPt;
  const plotBottom = Math.max(
    plotTop + 24,
    contentBox.maxY - legendReserveH - lollipopBottomReserveH - bracketCaptionReserveH - axisBandH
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

  if (legendOnlyCapture) {
    legendOnlyCapture.out = {
      legendNodes: layerMap.legends,
      legendHeightPt: legendPlan.heightPt,
      visibleLegendTexts,
      legendOverflow: legendPlan.overflow,
      hasMissingRenderedValues,
    };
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
      effectiveTipFontPt: baseFontPt,
      branchGeometry,
      branchColorMode,
      supportDisplayMode,
      branchMutationMode,
      genomeTrackMode: effectiveGenomeTrackMode,
      circularRingCount: 0,
      spotlightActive,
      spotlightCount: spotlightTipSet.size,
      spotlightTrackLayout,
      spotlightCallouts,
      fitFeasibility: computeFitFeasibility({
        activeTipCount: tree.tipCount,
        tipFontPt: baseFontPt,
        availableTreeHeightMm: plotH * PT_TO_MM,
        layoutMode: input.layoutMode,
      }),
      insetSuggestion: null,
      multiPanel: null,
      scaleBarLengthValue: null,
      hasMissingRenderedValues,
      studyIsolateCount,
      textRoleSizes: [],
      strokeClassWidths: [],
      panelIdMetrics: null,
      allPanelIdMetrics: [],
      inkBoundsPt: contentBox,
      effectiveBranchUnit,
      effectiveSupportType,
      effectiveSupportScale,
      journalPreset: input.journalPreset,
      resolvedTipLabelMode,
      effectiveBranchStrokePt: branchStrokePt,
      truncatedBranchCount: 0,
      panelLabel,
      bracketSummary: null,
      cladeWashSummary: null,
      legendOverflow: legendPlan.overflow,
      layers: SCENE_LAYER_NAMES.map((name) => ({ name, nodes: layerMap[name] })),
      tipRows,
      trackRows,
      regions: {
        page: makeBBox(0, 0, widthPt, heightPt),
        content: contentBox,
        tree: contentBox,
        tipLabels: contentBox,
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
      visibleMutationPillTexts,
      visibleLollipopTexts,
      stats: {
        totalNodes: n,
        renderedTips: 0,
        visibleTipLabels: 0,
        totalFocalCandidates: 0,
        collapsedClades: 0,
        primitiveCount: layerMap.legends.length,
        mutationPillCount: 0,
        lollipopMutationCount: 0,
      },
    };
  }

  // Helper resolving tip-node marker fill, shape, and explicit missing-value flags for a single terminal tip
  const resolveTipMarkerStyle = (
    u: number,
    tipName: string
  ): {
    fill: string;
    shape: TipNodeShapeKind;
    isMissingShape: boolean;
    isMissingColor: boolean;
  } => {
    let fill = palSpec.accent;
    let isMissingColor = false;
    if (tipColorCol && metaTable) {
      const rawVal = metaTable.rowsByTipName[tipName]?.[tipColorCol];
      if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') {
        fill = NA_CELL_FILL;
        isMissingColor = true;
      } else if (tipColorKind === 'categorical' && tipCategoryColors) {
        const mapped = tipCategoryColors[String(rawVal).trim()];
        if (mapped) fill = mapped;
        else {
          fill = NA_CELL_FILL;
          isMissingColor = true;
        }
      } else if (tipColorKind === 'continuous' && tipContinuousMeta && typeof rawVal === 'number' && Number.isFinite(rawVal)) {
        const span = Math.max(1e-12, tipContinuousMeta.max - tipContinuousMeta.min);
        fill = sampleContinuousPalette(tipContinuousMeta.palette, (rawVal - tipContinuousMeta.min) / span);
      } else {
        fill = NA_CELL_FILL;
        isMissingColor = true;
      }
    } else if (branchColorCol && branchCategoryColors && branchTraitStates) {
      const st = branchTraitStates[u];
      if (st && branchCategoryColors[st]) {
        fill = branchCategoryColors[st]!;
      }
    }

    let shape: TipNodeShapeKind = 'circle';
    let isMissingShape = false;
    if (tipShapeCol && tipShapeMap && metaTable) {
      const rawVal = metaTable.rowsByTipName[tipName]?.[tipShapeCol];
      if (rawVal !== null && rawVal !== undefined && String(rawVal).trim() !== '') {
        const mappedShape = tipShapeMap[String(rawVal).trim()];
        if (mappedShape) {
          shape = mappedShape;
        } else {
          isMissingShape = true;
        }
      } else {
        isMissingShape = true;
      }
    }
    if (isMissingColor || isMissingShape) {
      hasMissingRenderedValues = true;
    }
    return { fill, shape, isMissingShape, isMissingColor };
  };

  // =========================================================================
  // CIRCULAR / RADIAL LAYOUT BRANCH (concentric vector metadata rings + 12 o'clock seam labels)
  // =========================================================================
  if (input.layoutMode === 'circular') {
    const showCircularLabels = resolvedTipLabelMode === 'all' || resolvedTipLabelMode === 'focal';
    const cx = contentBox.minX + contentW / 2;
    const cy = plotTop + plotH / 2;
    const maxAllowedRadius = Math.max(28, Math.min(contentW, plotH) / 2 - 4);
    let tipFontPt =
      tipFontPtOverride ??
      (tipFontSize === 'auto'
        ? Math.max(4.6, baseFontPt * 0.88)
        : resolveTipFontPt(tipFontSize, baseFontPt, 20));
    const markerR = hasTipMarkers ? Math.max(1.6, Math.min(2.4, widthMm <= 95 ? 1.8 : 2.1)) : 0;

    // Concentric metadata ring budget (outer rings with white radial hairlines & inter-ring gaps)
    const numRings = resolvedTracks.length;
    const ringGap = numRings > 0 ? (maxAllowedRadius < 95 ? 1.4 : 1.8) : 0;
    const ringInnerGap = numRings > 0 ? (hasTipMarkers ? markerR + 2.8 : 3.2) : 0;
    const maxRingBandBudget = maxAllowedRadius * 0.36;
    let ringWidth = numRings > 0 ? (maxAllowedRadius < 95 ? 5.2 : 6.0) : 0;
    if (numRings > 0) {
      const desiredBand = ringInnerGap + numRings * ringWidth + Math.max(0, numRings - 1) * ringGap;
      if (desiredBand > maxRingBandBudget) {
        const availForRings = Math.max(
          numRings * 3.8,
          maxRingBandBudget - ringInnerGap - Math.max(0, numRings - 1) * ringGap
        );
        ringWidth = Math.max(3.8, availForRings / numRings);
      }
    }
    const totalRingBand =
      numRings > 0 ? ringInnerGap + numRings * ringWidth + Math.max(0, numRings - 1) * ringGap : 0;

    // Dynamic fontkit-measured radial label budget:
    // On small/medium circular trees (<= 60 tips), allocate full measured label width (stepping Auto font
    // gently down to 4.5 pt if needed) so taxon names render verbatim instead of truncating with '...'.
    let labelRingReserve = 3;
    if (showCircularLabels) {
      const remainAfterRings = Math.max(20, maxAllowedRadius - totalRingBand);
      const measureCircularLabelWidths = (pt: number): { maxW: number; p90W: number } => {
        const ws: number[] = [];
        const stride = Math.max(1, Math.floor(displayedRows.length / 120));
        for (let i = 0; i < displayedRows.length; i += stride) {
          const row = displayedRows[i]!;
          const st: FontStyle = row.isCollapsedClade ? 'normal' : tipFontStyle;
          ws.push(measureTextPt(row.label, pt, 'normal', st).width);
        }
        if (ws.length === 0) return { maxW: 24, p90W: 24 };
        ws.sort((a, b) => a - b);
        return {
          maxW: ws[ws.length - 1]!,
          p90W: ws[Math.min(ws.length - 1, Math.floor(ws.length * 0.9))]!,
        };
      };

      const minTreeR = Math.max(24, maxAllowedRadius * (rowCount <= 60 ? 0.23 : 0.34));
      const maxLabelBudget = Math.max(22, remainAfterRings - minTreeR);
      const radialPad = 7.8;
      let measured = measureCircularLabelWidths(tipFontPt);

      if (rowCount <= 60) {
        if (tipFontSize === 'auto' && measured.maxW + radialPad > maxLabelBudget && tipFontPt > 4.0) {
          const ratio = Math.max(0.68, (maxLabelBudget - radialPad) / Math.max(1, measured.maxW));
          tipFontPt = Math.max(4.0, Number((tipFontPt * ratio).toFixed(2)));
          measured = measureCircularLabelWidths(tipFontPt);
        }
        labelRingReserve = Math.min(maxLabelBudget, Math.max(24, measured.maxW + radialPad));
      } else {
        const denseCap = Math.min(
          maxLabelBudget,
          remainAfterRings * (numRings > 0 ? 0.38 : 0.44)
        );
        labelRingReserve = Math.min(denseCap, Math.max(24, measured.p90W + 5.0));
      }
    }

    const treeRadius = Math.max(20, maxAllowedRadius - totalRingBand - labelRingReserve);
    const ringStartR = treeRadius + ringInnerGap;
    const ringOuterR =
      numRings > 0 ? ringStartR + numRings * ringWidth + Math.max(0, numRings - 1) * ringGap : treeRadius;

    // Size 12 o'clock radial open seam using exact per-ring wedge geometry so ring headers render verbatim
    const ringPitch = ringWidth + ringGap;
    let ringLabelFontPt =
      numRings > 0
        ? Math.max(4.4, Math.min(5.5, (ringPitch - 0.8) * 0.82))
        : 5.5;
    let seamNeededRad = 0.14;
    if (numRings > 0) {
      const computeSeamNeed = (fontPt: number): number => {
        let worst = 0.32;
        for (let tIdx = 0; tIdx < numRings; tIdx++) {
          const tr = resolvedTracks[tIdx]!;
          const rMid = ringStartR + tIdx * ringPitch + ringWidth * 0.5;
          const mw = measureTextPt(tr.config.column, fontPt, 'normal').width;
          const need = Math.atan2(Math.min(62, mw) + 4.5, Math.max(16, rMid - 2.0)) + 0.05;
          if (need > worst) worst = need;
        }
        return worst;
      };
      seamNeededRad = computeSeamNeed(ringLabelFontPt);
      if (seamNeededRad > 0.78 && ringLabelFontPt > 4.2) {
        ringLabelFontPt = 4.2;
        seamNeededRad = computeSeamNeed(ringLabelFontPt);
      }
    }
    const seamAngle =
      numRings > 0
        ? Math.max(0.32, Math.min(0.95, seamNeededRad))
        : 0.14;

    // Open wedge runs from 12 o'clock (-pi/2) clockwise to (-pi/2 + seamAngle)
    const startAngle = -Math.PI / 2 + seamAngle;
    const angularSpan = Math.PI * 2 - seamAngle;

    let maxR = 0;
    for (let u = 0; u < n; u++) {
      if (visibleNodeMask[u] && rawX[u]! > maxR) maxR = rawX[u]!;
    }
    if (maxR <= 1e-12) maxR = 1;

    // Weighted angular spans per displayed row (collapsed clades get wider wedge spans cleanly)
    const rowStartAngle = new Float64Array(displayedRows.length);
    const rowEndAngle = new Float64Array(displayedRows.length);
    const nodeAngle = new Float64Array(n);
    const nodeRadius = new Float64Array(n);

    if (collapsedCladeCount === 0) {
      const stepA = angularSpan / rowCount;
      for (let r = 0; r < displayedRows.length; r++) {
        const a0 = startAngle + r * stepA;
        const a1 = a0 + stepA;
        rowStartAngle[r] = a0;
        rowEndAngle[r] = a1;
        const row = displayedRows[r]!;
        nodeAngle[row.nodeIndex] = 0.5 * (a0 + a1);
        nodeRadius[row.nodeIndex] = (rawX[row.nodeIndex]! / maxR) * treeRadius;
      }
    } else {
      const weights = new Float64Array(displayedRows.length);
      let wSum = 0;
      for (let r = 0; r < displayedRows.length; r++) {
        const row = displayedRows[r]!;
        const w = row.isCollapsedClade
          ? Math.min(5.0, Math.max(1.5, Math.log2(row.collapsedTipCount + 1) * 0.72))
          : 1.0;
        weights[r] = w;
        wSum += w;
      }
      let curA = startAngle;
      for (let r = 0; r < displayedRows.length; r++) {
        const span = (weights[r]! / Math.max(1e-9, wSum)) * angularSpan;
        const a0 = curA;
        const a1 = curA + span;
        curA = a1;
        rowStartAngle[r] = a0;
        rowEndAngle[r] = a1;
        const row = displayedRows[r]!;
        nodeAngle[row.nodeIndex] = 0.5 * (a0 + a1);
        nodeRadius[row.nodeIndex] = (rawX[row.nodeIndex]! / maxR) * treeRadius;
      }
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
      nodeAngle[u] = Number.isFinite(minA) ? 0.5 * (minA + maxA) : startAngle;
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

        const baseSw = getBranchSupportWeight(u, effectiveBranchStroke);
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
              ? Math.min(0.35, Math.max(0.18, baseSw * 0.6))
              : isSel
                ? Math.max(1.2, baseSw * 1.9)
                : spotlightActive
                  ? Math.max(0.85, baseSw * 1.35)
                  : baseSw;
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
              const arcSpec: CircularArcSpec = { cx, cy, r: rArc, startAngle: minA, endAngle: maxA };
              const d = buildCircularArcPathD(arcSpec);
              layerMap.branches.push({
                kind: 'path',
                id: `arc-clade-${u}`,
                d,
                circularArc: arcSpec,
                stroke: getCircularBranchColor(u),
                strokeWidth:
                  spotlightActive && !isFocalNode
                    ? Math.min(0.35, Math.max(0.18, baseSw * 0.6))
                    : baseSw,
                lineCap: 'round',
                bbox: computeArcBBox(cx, cy, rArc, minA, maxA),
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

    // Collapsed clade wedges in Circular mode
    for (let r = 0; r < displayedRows.length; r++) {
      const row = displayedRows[r]!;
      if (!row.isCollapsedClade) continue;
      const u = row.nodeIndex;
      const r0 = nodeRadius[u]!;
      const r1 = Math.max(r0 + 8, Math.min(treeRadius, (row.collapsedMaxXRaw / maxR) * treeRadius));
      const aMid = nodeAngle[u]!;
      const padA = Math.min(0.015, (rowEndAngle[r]! - rowStartAngle[r]!) * 0.12);
      const a0 = rowStartAngle[r]! + padA;
      const a1 = Math.max(a0 + 0.005, rowEndAngle[r]! - padA);
      const vx = cx + r0 * Math.cos(aMid);
      const vy = cy + r0 * Math.sin(aMid);
      const x1 = cx + r1 * Math.cos(a0);
      const y1 = cy + r1 * Math.sin(a0);
      const x2 = cx + r1 * Math.cos(a1);
      const y2 = cy + r1 * Math.sin(a1);
      const largeArc = a1 - a0 > Math.PI ? 1 : 0;
      const d = `M ${vx.toFixed(3)} ${vy.toFixed(3)} L ${x1.toFixed(3)} ${y1.toFixed(3)} A ${r1.toFixed(3)} ${r1.toFixed(3)} 0 ${largeArc} 1 ${x2.toFixed(3)} ${y2.toFixed(3)} Z`;
      const inFocus = isSpotlightRow(row);
      layerMap.branches.push({
        kind: 'path',
        id: `collapsed-clade-${u}`,
        d,
        fill: input.selectedNodeId === u ? '#FFEDD5' : inFocus ? '#EEF2F6' : '#F8FAFC',
        stroke: input.selectedNodeId === u ? SELECT_COLOR : inFocus ? INK_MUTED : DIM_BRANCH_COLOR,
        strokeWidth: 0.5,
        lineJoin: 'round',
        bbox: makeBBox(
          Math.min(vx, x1, x2),
          Math.min(vy, y1, y2),
          Math.max(vx, x1, x2),
          Math.max(vy, y1, y2)
        ),
        meta: { role: 'collapsed-clade', nodeIndex: u, interactive: true },
      });
    }

    // Node supports in Circular mode (Node Dots or Numerals Only)
    if (
      (supportDisplayMode === 'node-dots' || supportDisplayMode === 'numerals-only') &&
      effectiveSupportType !== 'node-id' &&
      rowCount <= 1500
    ) {
      const dotR = rowCount > 250 ? 1.1 : 1.45;
      const placedSupBoxes: BBox[] = [];
      const emitDots = supportDisplayMode === 'node-dots';
      const showCircularNumerals = supportDisplayMode === 'numerals-only' && rowCount <= 200;
      for (let u = 0; u < n; u++) {
        if (!visibleNodeMask[u] || tree.isTip[u] || u === tree.rootIndex) continue;
        const resolved = resolveNodeSupport(tree, u, effectiveSupportType, effectiveSupportScale);
        const tier = evaluateSupportTier(resolved, supportThreshold);
        if (tier !== 'strong' && tier !== 'moderate') continue;
        const ang = nodeAngle[u]!;
        const rad = nodeRadius[u]!;
        const ux = cx + rad * Math.cos(ang);
        const uy = cy + rad * Math.sin(ang);
        const isStrong = tier === 'strong';
        const inFocus = !spotlightActive || spotlightBranchSet.has(u);
        if (emitDots) {
          layerMap['node-supports'].push({
            kind: 'circle',
            id: `support-dot-${u}`,
            cx: ux,
            cy: uy,
            r: dotR,
            fill: isStrong ? (inFocus ? INK_PRIMARY : DIM_BRANCH_COLOR) : '#FFFFFF',
            stroke: inFocus ? INK_PRIMARY : DIM_BRANCH_COLOR,
            strokeWidth: 0.45,
            opacity: inFocus ? 1 : 0.45,
            bbox: makeBBox(ux - dotR, uy - dotR, ux + dotR, uy + dotR),
            meta: { role: 'node-support', nodeIndex: u, value: resolved.normalized01 ?? undefined, interactive: true },
          });
        }
        if (showCircularNumerals && inFocus && resolved.displayShort) {
          const tNode = makeTextNode(
            `support-txt-${u}`,
            resolved.displayShort,
            ux,
            uy - 1.5,
            4.5,
            'normal',
            INK_MUTED,
            'middle',
            { role: 'node-support', nodeIndex: u, value: resolved.normalized01 ?? undefined }
          );
          if (!placedSupBoxes.some((b) => boxesOverlap(tNode.bbox, b, 0.8))) {
            placedSupBoxes.push(tNode.bbox);
            layerMap['node-supports'].push(tNode);
          }
        }
      }
    }

    if (hasTipMarkers) {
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

    // Concentric Vector Metadata Rings around circular tree perimeter
    const placedRingHeaderObbs: Array<readonly [Point2D, Point2D, Point2D, Point2D]> = [];
    let circularMetaRegion: BBox | null = null;

    if (numRings > 0 && metaTable) {
      circularMetaRegion = makeBBox(cx - ringOuterR, cy - ringOuterR, cx + ringOuterR, cy + ringOuterR);
      const ringLabelMetric = measureTextPt('Ag', ringLabelFontPt, 'normal');
      const ringLabelRotDeg = Number(Math.min(13, Math.max(6, ((seamAngle * 180) / Math.PI) * 0.30)).toFixed(2));
      const ringLabelRotRad = (ringLabelRotDeg * Math.PI) / 180;

      for (let tIdx = 0; tIdx < numRings; tIdx++) {
        const tr = resolvedTracks[tIdx]!;
        const colName = tr.config.column;
        const rIn = ringStartR + tIdx * (ringWidth + ringGap);
        const rOut = rIn + ringWidth;
        const rMid = 0.5 * (rIn + rOut);

        const cMin = tr.columnMeta.min ?? 0;
        const cMax = tr.columnMeta.max ?? 1;
        const cSpan = Math.max(1e-12, cMax - cMin);

        const avgSectorArcPt = (angularSpan / rowCount) * rIn;
        const useRadialHairlines = rowCount <= 260 && avgSectorArcPt >= 1.7;
        const canMergeDenseSectors = collapsedCladeCount === 0 && !useRadialHairlines;

        if (canMergeDenseSectors) {
          // Merge consecutive identical color/opacity annular sectors for fast, seam-free dense circular rendering
          let runStart = -1;
          let runEnd = -1;
          let runFill = '';
          let runOpacity: number | undefined;
          let runNodeIdx = 0;
          let runTipName = '';
          let runIdx = 0;

          const flushRun = () => {
            if (runStart < 0) return;
            const spec: AnnularSectorSpec = {
              cx,
              cy,
              innerR: rIn,
              outerR: rOut,
              startAngle: runStart,
              endAngle: runEnd,
            };
            layerMap['metadata-tracks'].push({
              kind: 'path',
              id: `ring-${tIdx}-m${runIdx++}`,
              d: buildAnnularSectorPathD(spec),
              annularSector: spec,
              fill: runFill,
              opacity: runOpacity,
              bbox: computeAnnularSectorBBox(spec),
              meta: {
                role: 'ring-sector',
                nodeIndex: runNodeIdx,
                tipName: runTipName,
                column: colName,
                interactive: false,
              },
            });
            runStart = -1;
          };

          for (let r = 0; r < displayedRows.length; r++) {
            const row = displayedRows[r]!;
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
            const op = spotlightActive && !isSpotlightRow(row) ? 0.22 : undefined;
            if (runStart >= 0 && runFill === fill && runOpacity === op) {
              runEnd = rowEndAngle[r]!;
            } else {
              flushRun();
              runStart = rowStartAngle[r]!;
              runEnd = rowEndAngle[r]!;
              runFill = fill;
              runOpacity = op;
              runNodeIdx = row.nodeIndex;
              runTipName = row.tipName;
            }
          }
          flushRun();
        } else {
          for (let r = 0; r < displayedRows.length; r++) {
            const row = displayedRows[r]!;
            const a0 = rowStartAngle[r]!;
            const a1 = rowEndAngle[r]!;
            const cellOpacity = spotlightActive && !isSpotlightRow(row) ? 0.22 : undefined;

            if (row.isCollapsedClade) {
              if (tr.config.kind === 'categorical' && tr.categoryColors) {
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
                let segA = a0;
                for (let eIdx = 0; eIdx < entries.length; eIdx++) {
                  const [catKey, cnt] = entries[eIdx]!;
                  const isLast = eIdx === entries.length - 1;
                  const segEnd = isLast ? a1 : Math.min(a1, segA + (cnt / totalTips) * (a1 - a0));
                  if (segEnd <= segA + 1e-5) continue;
                  const spec: AnnularSectorSpec = {
                    cx,
                    cy,
                    innerR: rIn,
                    outerR: rOut,
                    startAngle: segA,
                    endAngle: segEnd,
                  };
                  layerMap['metadata-tracks'].push({
                    kind: 'path',
                    id: `ring-${tIdx}-${r}-seg-${eIdx}`,
                    d: buildAnnularSectorPathD(spec),
                    annularSector: spec,
                    fill: catKey === '__NA__' ? NA_CELL_FILL : tr.categoryColors[catKey] ?? NA_CELL_FILL,
                    stroke: useRadialHairlines ? '#FFFFFF' : undefined,
                    strokeWidth: useRadialHairlines ? 0.25 : undefined,
                    opacity: cellOpacity,
                    bbox: computeAnnularSectorBBox(spec),
                    meta: {
                      role: 'ring-sector',
                      nodeIndex: row.nodeIndex,
                      tipName: row.tipName,
                      column: colName,
                      value: catKey === '__NA__' ? null : `${catKey} (${cnt}/${totalTips})`,
                      interactive: true,
                    },
                  });
                  segA = segEnd;
                }
              } else {
                const vals: number[] = [];
                for (let k = 0; k < row.descendantTipNames.length; k++) {
                  const rv = metaTable.rowsByTipName[row.descendantTipNames[k]!]?.[colName];
                  if (typeof rv === 'number' && Number.isFinite(rv)) vals.push(rv);
                }
                vals.sort((a, b) => a - b);
                const median =
                  vals.length > 0
                    ? vals.length % 2 === 1
                      ? vals[vals.length >> 1]!
                      : 0.5 * (vals[(vals.length >> 1) - 1]! + vals[vals.length >> 1]!)
                    : null;
                const fill =
                  median !== null
                    ? sampleContinuousPalette(tr.palette, (median - cMin) / cSpan)
                    : NA_CELL_FILL;
                const spec: AnnularSectorSpec = { cx, cy, innerR: rIn, outerR: rOut, startAngle: a0, endAngle: a1 };
                layerMap['metadata-tracks'].push({
                  kind: 'path',
                  id: `ring-${tIdx}-${r}`,
                  d: buildAnnularSectorPathD(spec),
                  annularSector: spec,
                  fill,
                  stroke: '#FFFFFF',
                  strokeWidth: 0.28,
                  opacity: cellOpacity,
                  bbox: computeAnnularSectorBBox(spec),
                  meta: {
                    role: 'ring-sector',
                    nodeIndex: row.nodeIndex,
                    tipName: row.tipName,
                    column: colName,
                    value: median !== null ? Number(median.toFixed(2)) : null,
                    interactive: true,
                  },
                });
              }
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

            const spec: AnnularSectorSpec = {
              cx,
              cy,
              innerR: rIn,
              outerR: rOut,
              startAngle: a0,
              endAngle: a1,
            };
            layerMap['metadata-tracks'].push({
              kind: 'path',
              id: `ring-${tIdx}-${r}`,
              d: buildAnnularSectorPathD(spec),
              annularSector: spec,
              fill,
              stroke: useRadialHairlines ? '#FFFFFF' : undefined,
              strokeWidth: useRadialHairlines ? 0.28 : undefined,
              opacity: cellOpacity,
              bbox: computeAnnularSectorBBox(spec),
              meta: {
                role: 'ring-sector',
                nodeIndex: row.nodeIndex,
                tipName: row.tipName,
                column: colName,
                value: rawVal ?? null,
                interactive: rowCount <= 1000,
              },
            });
          }
        }

        // Subtle outer & inner border arcs on light continuous/binary rings so pale cells stay sharply framed
        if (tr.config.kind === 'continuous' || tr.isBinary) {
          for (const [bSuffix, br] of [['in', rIn], ['out', rOut]] as const) {
            const arcSpec: CircularArcSpec = {
              cx,
              cy,
              r: br,
              startAngle,
              endAngle: startAngle + angularSpan,
            };
            layerMap['metadata-tracks'].push({
              kind: 'path',
              id: `ring-border-${tIdx}-${bSuffix}`,
              d: buildCircularArcPathD(arcSpec),
              circularArc: arcSpec,
              stroke: '#E2E8F0',
              strokeWidth: 0.32,
              bbox: computeArcBBox(cx, cy, br, startAngle, startAngle + angularSpan),
              meta: { role: 'track-header', column: colName },
            });
          }
        }

        // Crisp horizontal ring label anchored cleanly along the 12 o'clock radial open seam
        // Exact open-wedge clearance to the right-edge ray (-pi/2 + seamAngle) at the label's bottom edge
        const availChordW = Math.max(
          14,
          (rMid - ringLabelMetric.descent - 0.8) * Math.tan(Math.max(0.22, seamAngle - 0.04)) - 3.0
        );
        const fittedRingHdr = fitTextToWidth(colName, availChordW, ringLabelFontPt, 'normal');
        if (fittedRingHdr.text) {
          const lx = cx + 2.0;
          const ly = cy - rMid + (ringLabelMetric.ascent - ringLabelMetric.descent) * 0.36;
          const hdrNode = makeTextNode(
            `ring-hdr-${tIdx}`,
            fittedRingHdr.text,
            lx,
            ly,
            ringLabelFontPt,
            'normal',
            INK_SECONDARY,
            'start',
            { role: 'track-header', column: colName },
            0
          );
          const hdrObb = computeTextObb(hdrNode);
          const pageBounds = makeBBox(0, 0, widthPt, heightPt);
          const fitsInside =
            isObbInsideRect(hdrObb, pageBounds, 0) &&
            isObbInsideRect(hdrObb, contentBox, 0.2) &&
            !placedRingHeaderObbs.some((o) => obbsOverlap(hdrObb, o, 0.2));
          if (fitsInside) {
            placedRingHeaderObbs.push(hdrObb);
            layerMap['metadata-tracks'].push(hdrNode);
            visibleTrackHeaderTexts.push(fittedRingHdr.text);
          }
          void ringLabelRotDeg;
          void ringLabelRotRad;
        }
      }
    }

    // Outer-ring aligned radial tip labels with exact 2D OBB SAT collision testing against other labels AND ring headers!
    const placedLabelObbs: Array<readonly [Point2D, Point2D, Point2D, Point2D]> = [];
    const labelMetric = measureTextPt('Ag', tipFontPt, 'normal', tipFontStyle);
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
      const plotBounds = makeBBox(contentBox.minX, plotTop, contentBox.maxX, plotBottom);
      const rLabelBase = (numRings > 0 ? ringOuterR : treeRadius) + 3.0;

      for (const idx of radialOrder) {
        const row = displayedRows[idx]!;
        const focal = isFocalRow(row);
        if (resolvedTipLabelMode === 'focal') {
          if (!focal) continue;
          circularFocalCandidates++;
        }
        const ang = nodeAngle[row.nodeIndex]!;
        const rTip = nodeRadius[row.nodeIndex]!;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        const isLeftHalf = cosA < 0;
        const rotDeg = isLeftHalf ? (ang * 180) / Math.PI + 180 : (ang * 180) / Math.PI;
        const anchor: TextAnchor = isLeftHalf ? 'end' : 'start';

        const perpOffset = (labelMetric.ascent - labelMetric.descent) * 0.36;
        const perpSign = isLeftHalf ? -1 : 1;
        const lx = cx + rLabelBase * cosA - perpSign * perpOffset * sinA;
        const ly = cy + rLabelBase * sinA + perpSign * perpOffset * cosA;

        // Exact directional radial distance to plotBounds along ray (cosA, sinA), giving wide flanks extra room!
        const horizLimit =
          Math.abs(cosA) > 1e-4
            ? ((cosA > 0 ? contentBox.maxX - cx : cx - contentBox.minX) - 2.0) / Math.abs(cosA)
            : Infinity;
        const vertLimit =
          Math.abs(sinA) > 1e-4
            ? ((sinA > 0 ? plotBottom - cy : cy - plotTop) - 2.0) / Math.abs(sinA)
            : Infinity;
        const availAtAngle = Math.min(horizLimit, vertLimit) - rLabelBase - 2.0;
        const maxAvailW = Math.max(14, Math.min(availAtAngle, Math.max(labelRingReserve - 2.5, rowCount <= 60 ? availAtAngle : labelRingReserve + 18)));

        const rowStyle: FontStyle = row.isCollapsedClade ? 'normal' : tipFontStyle;
        const isHi = focal;
        const isStudy = !row.isCollapsedClade && studyIsolateTipIds.has(row.tipName);
        const rowWeight: FontWeight = studyIsolatesEnabled
          ? isStudy
            ? 'bold'
            : 'normal'
          : isHi
            ? 'bold'
            : 'normal';
        const fitted = fitTextToWidth(row.label, maxAvailW, tipFontPt, rowWeight, rowStyle);
        if (!fitted.text) continue;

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
          rowWeight,
          labelColor,
          anchor,
          { role: 'tip-label', nodeIndex: row.nodeIndex, tipName: row.tipName, interactive: true },
          rotDeg,
          rowStyle
        );

        const obb = computeTextObb(tNode);
        const inside = isObbInsideRect(obb, pageBounds, 0) && isObbInsideRect(obb, plotBounds, 0);
        if (!inside) continue;

        let collides = false;
        for (let k = 0; k < placedLabelObbs.length; k++) {
          if (obbsOverlap(obb, placedLabelObbs[k]!, 0.45)) {
            collides = true;
            break;
          }
        }
        if (!collides) {
          for (let k = 0; k < placedRingHeaderObbs.length; k++) {
            if (obbsOverlap(obb, placedRingHeaderObbs[k]!, 0.6)) {
              collides = true;
              break;
            }
          }
        }
        if (collides) continue;

        placedLabelObbs.push(obb);
        visibleFlags[idx] = 1;
        layerMap['tip-labels'].push(tNode);
        visibleTipLabelTexts.push(fitted.text);

        if (treeRadius - rTip > 2.5) {
          const leaderR0 = rTip + (hasTipMarkers ? markerR + 1.0 : 1.0);
          const leaderR1 = treeRadius - 0.5;
          if (leaderR1 > leaderR0 + 1.0) {
            const gx1 = cx + leaderR0 * cosA;
            const gy1 = cy + leaderR0 * sinA;
            const gx2 = cx + leaderR1 * cosA;
            const gy2 = cy + leaderR1 * sinA;
            layerMap['grid-and-axes'].push({
              kind: 'line',
              id: `rad-leader-${row.nodeIndex}`,
              x1: gx1,
              y1: gy1,
              x2: gx2,
              y2: gy2,
              stroke: LEADER_COLOR,
              strokeWidth: leaderStrokePtOverride ?? 0.3,
              dash: [1.4, 1.8],
              opacity: spotlightActive && !isSpotlightRow(row) ? 0.3 : 1,
              bbox: makeBBox(gx1, gy1, gx2, gy2),
              meta: { role: 'axis-line' },
            });
          }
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
      scaleBarLengthValue = actualVal;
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
    const telemetry = computeSceneTelemetry(layers, widthPt, heightPt);
    const fitFeasibility = computeFitFeasibility({
      activeTipCount: tree.tipCount,
      tipFontPt,
      availableTreeHeightMm: plotH * PT_TO_MM,
      layoutMode: input.layoutMode,
      nonTreeVerticalChromeMm: Math.max(10, heightMm - plotH * PT_TO_MM),
    });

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
      supportDisplayMode,
      branchMutationMode,
      genomeTrackMode: effectiveGenomeTrackMode,
      circularRingCount: numRings,
      spotlightActive,
      spotlightCount: spotlightTipSet.size,
      spotlightTrackLayout,
      spotlightCallouts,
      fitFeasibility,
      insetSuggestion: null,
      multiPanel: null,
      scaleBarLengthValue,
      hasMissingRenderedValues,
      studyIsolateCount,
      textRoleSizes: telemetry.textRoleSizes,
      strokeClassWidths: telemetry.strokeClassWidths,
      panelIdMetrics: telemetry.panelIdMetrics,
      allPanelIdMetrics: telemetry.allPanelIdMetrics,
      inkBoundsPt: telemetry.inkBoundsPt,
      journalPreset: input.journalPreset,
      resolvedTipLabelMode,
      effectiveBranchStrokePt: effectiveBranchStroke,
      truncatedBranchCount: 0,
      panelLabel,
      effectiveBranchUnit,
      effectiveSupportType,
      effectiveSupportScale,
      bracketSummary: null,
      cladeWashSummary: null,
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
        metadataTracks: circularMetaRegion,
        snpHighlighter: null,
        genomeMap: null,
        legend: legendBox,
      },
      visibleTipLabelTexts,
      visibleCladeBracketTexts,
      visibleAxisTexts,
      visibleTrackHeaderTexts,
      visibleLegendTexts,
      visibleMutationPillTexts,
      visibleLollipopTexts,
      stats: {
        totalNodes: n,
        renderedTips: displayedRows.length,
        visibleTipLabels: visibleTipLabelTexts.length,
        totalFocalCandidates: circularFocalCandidates,
        collapsedClades: collapsedCladeCount,
        primitiveCount,
        mutationPillCount: 0,
        lollipopMutationCount: 0,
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
  const tipFontPt = tipFontPtOverride ?? resolveTipFontPt(tipFontSize, baseFontPt, minRowBandH);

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

  // Precompute honest Clade Brackets (Monophyletic Clades vs Contiguous Runs) + Custom User Clade Callouts
  let cladeBrackets: CladeBracketSpan[] = [];
  let bracketSummary: BracketSummary | null = null;
  const bracketRule: BracketGroupingRule = input.bracketRule ?? 'monophyletic';
  const bracketNameFontPt =
    tipFontPtOverride ?? keyFontPtOverride ?? (widthMm <= 95 ? 6.4 : 7.2);
  const bracketCountFontPt = keyFontPtOverride ?? (widthMm <= 95 ? 4.8 : 5.2);
  const bracketTickW = 2.2;
  const bracketTextGap = 3.2;
  let bracketGap = 0;
  let bracketW = 0;

  let bracketColorMap: Record<string, string> | null = null;
  if (bracketColumnName && metaTable) {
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
        bracketColorMap = buildCategoryColorMap(
          bColMeta.uniqueValues,
          getColumnColorOverrides(colKey),
          0,
          colKey,
          paletteId
        );
      }
    }
  }

  // Helper building custom user-labeled uncollapsed clade brackets with muted epidemiological subtext
  const buildCustomUncollapsedBrackets = (): CladeBracketSpan[] => {
    const entries = Object.entries(customCladeLabels);
    if (entries.length === 0) return [];
    const customSpans: CladeBracketSpan[] = [];
    for (const [nidStr, rawLabel] of entries) {
      const u = Number(nidStr);
      const cleanLbl = (rawLabel ?? '').trim();
      if (!cleanLbl || !Number.isInteger(u) || u < 0 || u >= n) continue;
      if (tree.isTip[u] || u === tree.rootIndex || !visibleNodeMask[u] || collapsedSet.has(u)) continue;

      const subTips = getSubtreeTips(tree, u);
      if (subTips.length < 2) continue;
      const tipSet = new Set<number>(subTips);
      let startRow = Infinity;
      let endRow = -Infinity;
      const tipNames: string[] = [];

      for (let r = 0; r < displayedRows.length; r++) {
        const row = displayedRows[r]!;
        let belongs = false;
        if (!row.isCollapsedClade) {
          belongs = tipSet.has(row.nodeIndex);
        } else {
          belongs = row.descendantTipIndices.some((id) => tipSet.has(id));
        }
        if (belongs) {
          if (r < startRow) startRow = r;
          if (r > endRow) endRow = r;
          for (let k = 0; k < row.descendantTipNames.length; k++) {
            tipNames.push(row.descendantTipNames[k]!);
          }
        }
      }

      if (!Number.isFinite(startRow) || endRow < startRow) continue;
      const subtext = formatCladeEpidemiologicalSubtext(tipNames, metaTable);
      let brkColor = palSpec.accent;
      if (branchColorCol && branchCategoryColors && branchTraitStates) {
        const st = branchTraitStates[u];
        if (st && branchCategoryColors[st]) brkColor = branchCategoryColors[st]!;
      }
      customSpans.push({
        label: cleanLbl,
        subtext,
        count: tipNames.length,
        startRow,
        endRow,
        nodeIndex: u,
        displayText: `${cleanLbl} (${subtext})`,
        color: brkColor,
      });
    }
    customSpans.sort((a, b) => a.startRow - b.startRow || a.endRow - b.endRow);
    return customSpans;
  };

  const customUncollapsedBrackets = buildCustomUncollapsedBrackets();
  let autoWashSpans: CladeBracketSpan[] = [];

  if (resolvedTipLabelMode === 'clade-brackets' && bracketColumnName && metaTable) {
    const colKey = bracketColumnName;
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

    // Override auto-bracket labels when a user assigned a custom label to that exact internal clade
    const enrichedAuto: CladeBracketSpan[] = grouped.brackets.map((brk) => {
      if (brk.nodeIndex !== undefined) {
        const customLbl = (customCladeLabels[brk.nodeIndex] ?? '').trim();
        if (customLbl) {
          const tipNames: string[] = [];
          for (let r = brk.startRow; r <= brk.endRow; r++) {
            for (const tn of displayedRows[r]!.descendantTipNames) tipNames.push(tn);
          }
          const subtext = formatCladeEpidemiologicalSubtext(tipNames, metaTable);
          return {
            ...brk,
            label: customLbl,
            subtext,
            displayText: `${customLbl} (${subtext})`,
            color: bracketColorMap?.[brk.label] ?? palSpec.accent,
          };
        }
      }
      return brk;
    });

    // Also include any custom user clade brackets that don't overlap already-overridden auto brackets
    const mergedBrackets: CladeBracketSpan[] = [...enrichedAuto];
    for (const cBrk of customUncollapsedBrackets) {
      const alreadyByNode = mergedBrackets.some((b) => b.nodeIndex !== undefined && b.nodeIndex === cBrk.nodeIndex);
      if (alreadyByNode) continue;
      // Replace any auto bracket strictly contained inside or colliding with the custom span
      const filtered = mergedBrackets.filter(
        (b) => b.endRow < cBrk.startRow || b.startRow > cBrk.endRow
      );
      mergedBrackets.length = 0;
      mergedBrackets.push(...filtered, cBrk);
    }
    mergedBrackets.sort((a, b) => a.startRow - b.startRow || a.endRow - b.endRow);

    const brkLineH = measureTextPt('Ag', bracketNameFontPt, 'bold').lineHeight + 1.6;
    const maxRenderableBrackets = Math.max(1, Math.floor(plotH / Math.max(5.5, brkLineH)));
    if (mergedBrackets.length <= maxRenderableBrackets) {
      cladeBrackets = mergedBrackets;
    } else {
      cladeBrackets = [...mergedBrackets]
        .sort((a, b) => {
          const aCust = a.subtext ? 1 : 0;
          const bCust = b.subtext ? 1 : 0;
          if (aCust !== bCust) return bCust - aCust;
          return b.count - a.count || a.startRow - b.startRow;
        })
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
  } else if (customUncollapsedBrackets.length > 0) {
    // Render user-pinned custom clade brackets even when tipLabelMode is 'all', 'focal', or 'off'
    const nonOverlapping: CladeBracketSpan[] = [];
    for (const cBrk of customUncollapsedBrackets) {
      if (!nonOverlapping.some((b) => !(b.endRow < cBrk.startRow || b.startRow > cBrk.endRow))) {
        nonOverlapping.push(cBrk);
      }
    }
    cladeBrackets = nonOverlapping;
  }

  // If soft clade washes are enabled outside clade-brackets mode (e.g. Classic Monograph preset),
  // compute monophyletic clade wash spans silently for the background layer.
  if (showCladeWashes && cladeBrackets.length === 0 && bracketColumnName && metaTable) {
    const colKey = bracketColumnName;
    const getTipTrait = (tipName: string): string | null => {
      const rec = metaTable.rowsByTipName[tipName];
      const raw = rec ? rec[colKey] : null;
      return raw !== null && raw !== undefined ? String(raw) : null;
    };
    autoWashSpans = computeMonophyleticCladeBrackets(
      tree,
      displayedRows,
      getTipTrait,
      input.bracketMinSize ?? undefined
    ).brackets;
  }

  if (cladeBrackets.length > 0) {
    let maxBrkTxtW = 0;
    for (const brk of cladeBrackets) {
      const nameW = measureTextPt(brk.label, bracketNameFontPt, 'bold').width;
      if (brk.subtext) {
        const subW = measureTextPt(brk.subtext, bracketCountFontPt, 'normal').width;
        const stackedW = Math.max(nameW, subW);
        if (stackedW > maxBrkTxtW) maxBrkTxtW = stackedW;
      } else {
        const cntStr = `(n=${brk.count.toLocaleString('en-US')})`;
        const cntW = measureTextPt(cntStr, bracketCountFontPt, 'normal').width;
        const totalW = nameW + 2.0 + cntW;
        if (totalW > maxBrkTxtW) maxBrkTxtW = totalW;
      }
    }
    bracketGap = 5.0;
    bracketW = Math.min(contentW * 0.27, bracketTickW + bracketTextGap + maxBrkTxtW + 2.5);
  }

  let focalRowIndices: number[] = [];
  let totalFocalCandidates = 0;
  let focalFontPt =
    tipFontPtOverride ??
    (tipFontSize !== 'auto'
      ? Math.max(4.5, Math.min(7.5, tipFontPt))
      : Math.max(4.7, Math.min(baseFontPt * 0.94, 6.0)));
  if (resolvedTipLabelMode === 'focal') {
    const allFocal: number[] = [];
    for (let r = 0; r < displayedRows.length; r++) {
      if (isFocalRow(displayedRows[r]!)) allFocal.push(r);
    }
    totalFocalCandidates = allFocal.length;
    // Cap focal callouts to fit cleanly vertically within plotH (preserving displayed tree order)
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

  // Spotlight Callout-to-Metadata layout discipline (P0 fix):
  // - 'callout-cells' (default in Spotlight): compact metadata cells attached directly to each focal callout's labelY
  //   (keyed strictly by immutable tipId), omitting the unaligned full-height strip.
  // - 'full-context': full-height metadata strips placed immediately adjacent to the tree at true tip sourceY,
  //   with callout leader elbows routed from the OUTER edge of the tracks to an outer focal label column.
  const useSpotlightCalloutCells = Boolean(
    spotlightActive &&
      resolvedTipLabelMode === 'focal' &&
      focalRowIndices.length > 0 &&
      spotlightTrackLayout === 'callout-cells' &&
      resolvedTracks.length > 0 &&
      metaTable
  );
  const useFullContextTracksBeforeFocal = Boolean(
    resolvedTipLabelMode === 'focal' &&
      focalRowIndices.length > 0 &&
      resolvedTracks.length > 0 &&
      !useSpotlightCalloutCells
  );
  const calloutInlineMarkerW =
    spotlightActive && resolvedTipLabelMode === 'focal' && hasTipMarkers
      ? tipMarkerR * 2 + 2.4
      : 0;

  // Right-edge overhang: when clade brackets sit right of tracks (no SNP track), track headers lean cleanly above brackets.
  // In full-context focal mode, the outer focal label column sits right of tracks so tracks never overhang page edge.
  const pageRightOverhangPt =
    showSnpTrack || useFullContextTracksBeforeFocal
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
  const fullContextMarkerPad = useFullContextTracksBeforeFocal && hasTipMarkers ? tipMarkerClearance : 0;

  const remainingForTreeAndLabels = Math.max(
    40,
    usableHorizontalW - snpW - snpGap - metaW - metaGap - fullContextMarkerPad
  );
  let labelW = 0;
  let labelGap = 0;

  if (resolvedTipLabelMode === 'all') {
    let maxMeasuredTipW = 0;
    const stride = Math.max(1, Math.floor(displayedRows.length / 160));
    for (let i = 0; i < displayedRows.length; i += stride) {
      const row = displayedRows[i]!;
      const rowStyle: FontStyle = row.isCollapsedClade ? 'normal' : tipFontStyle;
      const isStudy = !row.isCollapsedClade && studyIsolateTipIds.has(row.tipName);
      const weight: FontWeight = studyIsolatesEnabled
        ? isStudy || row.isCollapsedClade
          ? 'bold'
          : 'normal'
        : row.isCollapsedClade || isFocalRow(row)
          ? 'bold'
          : 'normal';
      const w = measureTextPt(row.label, tipFontPt, weight, rowStyle).width;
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
    // Allow slightly tighter font (down to 4.5 pt, unless explicit journal tipFontPtOverride) so long accessions fit cleanly
    const maxFocalShare = showSnpTrack ? 0.42 : 0.48;
    const maxAllowedFocalW = remainingForTreeAndLabels * maxFocalShare;
    const measureMaxFocalW = (pt: number): number => {
      let mx = 0;
      for (const r of focalRowIndices) {
        const row = displayedRows[r]!;
        const st: FontStyle = row.isCollapsedClade ? 'normal' : tipFontStyle;
        const isStudy = !row.isCollapsedClade && studyIsolateTipIds.has(row.tipName);
        const wgt: FontWeight = studyIsolatesEnabled ? (isStudy ? 'bold' : 'normal') : 'bold';
        const w = measureTextPt(row.label, pt, wgt, st).width + calloutInlineMarkerW;
        if (w > mx) mx = w;
      }
      return mx;
    };
    let maxFocalW = measureMaxFocalW(focalFontPt);
    if (!tipFontPtOverride && maxFocalW + 2.0 > maxAllowedFocalW) {
      const ratio = (maxAllowedFocalW - 2.0) / Math.max(1, maxFocalW);
      focalFontPt = Math.max(4.5, Number((focalFontPt * ratio).toFixed(2)));
      maxFocalW = measureMaxFocalW(focalFontPt);
    }
    const focalHeaderMinW = spotlightActive
      ? measureTextPt('Focal samples', trackHeaderFontPt, 'bold').width + 3.0
      : 0;
    labelW = Math.min(Math.max(34, focalHeaderMinW, maxFocalW + 2.5), maxAllowedFocalW);
    labelGap = 13.5 + (useFullContextTracksBeforeFocal ? 0 : hasTipMarkers ? tipMarkerR : 0); // crisp callout elbow corridor
  }
  // In 'clade-brackets' and 'off' (or 'focal' with 0 focal tips), labelW = 0 & labelGap = 0 -> 100% reclaimed!

  const treeW = Math.max(36, remainingForTreeAndLabels - labelW - labelGap);

  const treeMinX = contentBox.minX;
  const treeMaxX = treeMinX + treeW;
  let labelMinX: number;
  let labelMaxX: number;
  let metaMinX: number;
  let metaMaxX: number;
  let snpMinX: number;
  let snpMaxX: number;
  let bracketAnchorLeftX: number;

  if (useFullContextTracksBeforeFocal) {
    // Tree -> Full-height Metadata Tracks (true sourceY) -> [Optional SNP] -> Callout Elbow Corridor -> Outer Focal Labels -> [Optional Brackets]
    metaMinX = treeMaxX + fullContextMarkerPad + metaGap;
    metaMaxX = metaMinX + metaW;
    snpMinX = metaMaxX + (showSnpTrack ? snpGap : 0);
    snpMaxX = snpMinX + snpW;
    const outerTracksRightX = showSnpTrack ? snpMaxX : metaMaxX;
    labelMinX = outerTracksRightX + labelGap;
    labelMaxX = labelMinX + labelW;
    bracketAnchorLeftX = labelMaxX;
  } else {
    // Standard OR Spotlight callout-cells:
    // Tree -> [Callout Elbow Corridor + Focal Labels] -> [Callout Cells / Metadata Tracks] -> [SNP] -> [Brackets]
    labelMinX = treeMaxX + labelGap;
    labelMaxX = labelMinX + labelW;
    metaMinX = labelMaxX + (resolvedTracks.length > 0 ? metaGap : 0);
    metaMaxX = metaMinX + metaW;
    snpMinX = (resolvedTracks.length > 0 ? metaMaxX : labelMaxX) + (showSnpTrack ? snpGap : 0);
    snpMaxX = snpMinX + snpW;
    bracketAnchorLeftX = showSnpTrack
      ? snpMaxX
      : resolvedTracks.length > 0
        ? metaMaxX
        : labelMaxX;
  }
  const bracketMinX = bracketAnchorLeftX + bracketGap;
  const bracketMaxX = bracketMinX + bracketW;

  const treeRegion = makeBBox(treeMinX, plotTop, treeMaxX, plotBottom);
  const bracketsRegion = bracketW > 0 ? makeBBox(bracketMinX, plotTop, bracketMaxX, plotBottom) : null;
  const tipLabelsRegion =
    bracketsRegion !== null && resolvedTipLabelMode === 'clade-brackets'
      ? bracketsRegion
      : tipAlignment === 'at-tips' && resolvedTipLabelMode === 'all'
        ? makeBBox(treeMinX, plotTop, labelMaxX, plotBottom)
        : makeBBox(labelMinX, plotTop, labelMaxX, plotBottom);
  const metadataRegion = resolvedTracks.length > 0 ? makeBBox(metaMinX, plotTop, metaMaxX, plotBottom) : null;
  const snpRegion = showSnpTrack ? makeBBox(snpMinX, plotTop, snpMaxX, plotBottom) : null;
  let genomeMapRegion: BBox | null =
    showGenomeMap && snpRegion ? makeBBox(snpMinX, contentBox.minY + panelReserveH, snpMaxX, plotTop - 3) : null;

  // Optional subtle full-width clade background washes (8% tint, zero harsh outlines, strictly in background layer)
  const washSpans = cladeBrackets.length > 0 ? cladeBrackets : autoWashSpans;
  const cladeWashSummary: CladeWashSummary | null = showCladeWashes
    ? {
        source:
          resolvedTipLabelMode === 'clade-brackets'
            ? 'brackets'
            : cladeBrackets.length > 0
              ? 'custom'
              : 'auto-monophyletic',
        column:
          resolvedTipLabelMode === 'clade-brackets' || cladeBrackets.length === 0
            ? bracketColumnName
            : null,
        count: washSpans.length,
      }
    : null;
  if (showCladeWashes && washSpans.length > 0) {
    const washRightX = Math.max(treeMaxX, bracketAnchorLeftX);
    for (let i = 0; i < washSpans.length; i++) {
      const brk = washSpans[i]!;
      const y1 = rowTop[brk.startRow]!;
      const y2 = rowBottom[brk.endRow]!;
      const washColor = brk.color ?? bracketColorMap?.[brk.label] ?? palSpec.accent;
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
        const shift = nodeRawXShift[u]!;
        if (isCalendarAxis) {
          loX = refDateForHpd - hpd[1] + shift;
          hiX = refDateForHpd - hpd[0] + shift;
        } else {
          const nodeHeight = tree.annotations[u]?.height;
          if (nodeHeight !== undefined && Number.isFinite(nodeHeight)) {
            loX = xVal - (hpd[1] - nodeHeight);
            hiX = xVal + (nodeHeight - hpd[0]);
          } else {
            loX = Math.max(0, maxRootDist - hpd[1] + shift);
            hiX = Math.max(0, maxRootDist - hpd[0] + shift);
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
    scaleBarLengthValue = displayVal;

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
  const branchSegments: BranchSegmentObstacle[] = [];
  const trackBranchSegments = branchMutationMode !== 'off';

  const emitBranchesPass = (focalPass: boolean) => {
    for (let u = 0; u < n; u++) {
      if (!visibleNodeMask[u]) continue;
      const isFocalNode = !spotlightActive || spotlightBranchSet.has(u);
      if (spotlightActive && isFocalNode !== focalPass) continue;

      const ux = nodeX[u]!;
      const uy = nodeY[u]!;
      const p = tree.parent[u]!;
      const dimmed = spotlightActive && !isFocalNode;
      const baseSw = getBranchSupportWeight(u, effectiveBranchStroke);
      const dimStroke = Math.min(0.35, Math.max(0.18, baseSw * 0.6));

      if (p !== -1 && visibleNodeMask[p]) {
        const px = nodeX[p]!;
        const py = nodeY[p]!;
        const stroke = getBranchColor(u);
        const isAccented = input.selectedNodeId === u || highlightedTips.has(u) || pinnedFocalTips.has(u);
        const sw = dimmed
          ? dimStroke
          : isAccented
            ? Math.max(0.85, baseSw * 2.0)
            : spotlightActive
              ? Math.max(0.85, baseSw * 1.35)
              : baseSw;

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
          if (trackBranchSegments) {
            branchSegments.push({ nodeIndex: u, x1: px, y1: py, x2: c2x, y2: uy });
            branchSegments.push({ nodeIndex: u, x1: c2x, y1: uy, x2: ux, y2: uy });
          }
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
          if (trackBranchSegments) {
            branchSegments.push({ nodeIndex: u, x1: px, y1: py, x2: ux, y2: uy });
          }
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
          if (trackBranchSegments) {
            branchSegments.push({ nodeIndex: u, x1: px, y1: uy, x2: ux, y2: uy });
          }
        }

        // Crisp vector double-slash (//) break symbol across any explicitly truncated long branch
        if (truncatedBranches.has(u) && Math.abs(ux - px) >= 8) {
          let bx = 0.5 * (px + ux);
          let by = uy;
          if (branchGeometry === 'slanted') {
            by = 0.5 * (py + uy);
          } else if (branchGeometry === 'curved') {
            const dx = ux - px;
            const dy = uy - py;
            const bendX = dx > 0 ? Math.min(dx * 0.48, Math.max(2.5, Math.abs(dy) * 0.55)) : 0;
            const c1x = px + bendX * 0.15;
            const c1y = py + dy * 0.72;
            const c2x = px + bendX;
            const c2y = uy;
            const t = 0.65;
            const mt = 1 - t;
            bx = mt * mt * mt * px + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * ux;
            by = mt * mt * mt * py + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * uy;
          }
          const gapW = 3.4;
          const gapH = 3.2;
          const halfH = 2.3;
          const slantX = 0.9;
          const sep = 1.25;
          const breakSw = Math.max(0.55, sw);
          layerMap.branches.push({
            kind: 'rect',
            id: `branch-break-bg-${u}`,
            x: bx - gapW / 2,
            y: by - gapH / 2,
            width: gapW,
            height: gapH,
            fill: '#FFFFFF',
            bbox: makeBBox(bx - gapW / 2, by - gapH / 2, bx + gapW / 2, by + gapH / 2),
            meta: { role: 'branch-break', nodeIndex: u },
          });
          layerMap.branches.push({
            kind: 'line',
            id: `branch-break-l-${u}`,
            x1: bx - sep - slantX,
            y1: by + halfH,
            x2: bx - sep + slantX,
            y2: by - halfH,
            stroke,
            strokeWidth: breakSw,
            lineCap: 'round',
            bbox: makeBBox(bx - sep - slantX, by - halfH, bx - sep + slantX, by + halfH),
            meta: { role: 'branch-break', nodeIndex: u },
          });
          layerMap.branches.push({
            kind: 'line',
            id: `branch-break-r-${u}`,
            x1: bx + sep - slantX,
            y1: by + halfH,
            x2: bx + sep + slantX,
            y2: by - halfH,
            stroke,
            strokeWidth: breakSw,
            lineCap: 'round',
            bbox: makeBBox(bx + sep - slantX, by - halfH, bx + sep + slantX, by + halfH),
            meta: { role: 'branch-break', nodeIndex: u },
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
                ? Math.max(0.85, baseSw * 1.35)
                : dimStroke,
              lineCap: 'round',
              bbox: makeBBox(ux, minCy, ux, maxCy),
              meta: { role: 'branch', nodeIndex: u, interactive: true },
            });
            if (trackBranchSegments && !focalPass) {
              branchSegments.push({ nodeIndex: u, x1: ux, y1: minCy, x2: ux, y2: maxCy });
            }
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
              strokeWidth: input.selectedNodeId === u ? Math.max(0.85, baseSw * 2.0) : baseSw,
              lineCap: 'round',
              bbox: makeBBox(ux, minCy, ux, maxCy),
              meta: { role: 'branch', nodeIndex: u, interactive: true },
            });
            if (trackBranchSegments) {
              branchSegments.push({ nodeIndex: u, x1: ux, y1: minCy, x2: ux, y2: maxCy });
            }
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
        const baseSw = getBranchSupportWeight(u, effectiveBranchStroke);
        layerMap.branches.push({
          kind: 'line',
          id: `branch-vdim-${u}`,
          x1: ux,
          y1: minCy,
          x2: ux,
          y2: maxCy,
          stroke: DIM_BRANCH_COLOR,
          strokeWidth: Math.min(0.35, Math.max(0.18, baseSw * 0.6)),
          lineCap: 'round',
          bbox: makeBBox(ux, minCy, ux, maxCy),
          meta: { role: 'branch', nodeIndex: u, interactive: true },
        });
        if (trackBranchSegments) {
          branchSegments.push({ nodeIndex: u, x1: ux, y1: minCy, x2: ux, y2: maxCy });
        }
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

  // Tip-Node Colour & Shape vector markers (2.2–2.8 pt + crisp halo; missing shapes render distinct hollow NA ring)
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
        if (style.isMissingShape) {
          // Distinct hollow NA indicator so missing shape metadata NEVER silently mimics 'circle'
          layerMap.branches.push({
            kind: 'circle',
            id: `tip-marker-${u}`,
            cx: tx,
            cy: ty,
            r: Math.max(1.2, rad * 0.85),
            fill: NA_CELL_FILL,
            stroke: spotlightActive && !inFocus ? DIM_BRANCH_COLOR : NA_CELL_STROKE,
            strokeWidth: 0.7,
            opacity: spotlightActive && !inFocus ? 0.6 : 1,
            bbox: makeBBox(tx - rad, ty - rad, tx + rad, ty + rad),
            meta: {
              role: 'tip-marker',
              nodeIndex: u,
              tipName: row.tipName,
              column: tipShapeCol ?? tipColorCol ?? undefined,
              value: null,
              interactive: true,
            },
          });
        } else {
          layerMap.branches.push(
            makeTipShapePrimitive({
              id: `tip-marker-${u}`,
              shape: style.shape,
              cx: tx,
              cy: ty,
              r: rad,
              fill: spotlightActive && !inFocus ? DIM_BRANCH_COLOR : style.fill,
              stroke: style.isMissingColor ? NA_CELL_STROKE : '#FFFFFF',
              strokeWidth: style.isMissingColor ? 0.55 : 0.45,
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

  // 9. Layer: node-supports (Node Dots | Branch Weight | Numerals Only | Off; 4.5 pt or journal keyFontPtOverride)
  if (
    (supportDisplayMode === 'node-dots' || supportDisplayMode === 'numerals-only') &&
    effectiveSupportType !== 'node-id' &&
    rowCount <= 1500
  ) {
    const placedSupportBoxes: BBox[] = [];
    const supFontPt = keyFontPtOverride ?? 4.5;
    const dotR = Math.max(1.0, Math.min(1.9, minRowBandH * 0.25));
    const emitDots = supportDisplayMode === 'node-dots';
    const showSupportText =
      supportDisplayMode === 'numerals-only'
        ? rowCount <= 250
        : supportLabelDisplay === 'thresholded' && rowCount <= 80;

    for (let u = 0; u < n; u++) {
      if (!visibleNodeMask[u] || tree.isTip[u] || u === tree.rootIndex) continue;
      const resolved = resolveNodeSupport(tree, u, effectiveSupportType, effectiveSupportScale);
      const tier = evaluateSupportTier(resolved, supportThreshold);
      if (tier !== 'strong' && tier !== 'moderate') continue;

      const ux = nodeX[u]!;
      const uy = nodeY[u]!;
      const isStrong = tier === 'strong';
      const inFocus = !spotlightActive || spotlightBranchSet.has(u);

      if (emitDots) {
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
          meta: { role: 'node-support', nodeIndex: u, value: resolved.normalized01 ?? undefined, interactive: true },
        });
      }

      if (showSupportText && inFocus && resolved.displayShort) {
        const lx = emitDots ? ux - dotR - 1.5 : ux - 1.5;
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
          { role: 'node-support', nodeIndex: u, value: resolved.normalized01 ?? undefined }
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

  // Shared track header emitter supporting both -58 deg angled headers and zero-overlap 0 deg horizontal tiers (EID)
  const emitTrackHeadersAt = (startX: number): void => {
    let curX = startX;
    const placedHorizontalHeaders: BBox[] = [];
    for (let tIdx = 0; tIdx < resolvedTracks.length; tIdx++) {
      const tr = resolvedTracks[tIdx]!;
      const colName = tr.config.column;
      const colW = tr.widthPt;
      const hdrSpec = preparedTrackHeaders[tIdx]!;
      if (hdrSpec.text) {
        if (horizontalTrackHeaders) {
          const rawCenterX = curX + colW * 0.5;
          const clampedX = Math.max(
            contentBox.minX + hdrSpec.width * 0.5,
            Math.min(contentBox.maxX - hdrSpec.width * 0.5, rawCenterX)
          );
          let placedNode: SceneText | null = null;
          for (let tier = 0; tier < 3; tier++) {
            const tierY = plotTop - 3.5 - tier * (trackHeaderLineH + 2.2);
            const cand = makeTextNode(
              `track-hdr-${tIdx}`,
              hdrSpec.text,
              clampedX,
              tierY,
              trackHeaderFontPt,
              'normal',
              INK_SECONDARY,
              'middle',
              { role: 'track-header', column: colName },
              undefined
            );
            if (!placedHorizontalHeaders.some((b) => boxesOverlap(b, cand.bbox, 1.0))) {
              placedNode = cand;
              break;
            }
          }
          const finalNode =
            placedNode ??
            makeTextNode(
              `track-hdr-${tIdx}`,
              hdrSpec.text,
              clampedX,
              plotTop - 3.5,
              trackHeaderFontPt,
              'normal',
              INK_SECONDARY,
              'middle',
              { role: 'track-header', column: colName },
              undefined
            );
          placedHorizontalHeaders.push(finalNode.bbox);
          layerMap['metadata-tracks'].push(finalNode);
          visibleTrackHeaderTexts.push(hdrSpec.text);
        } else {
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
      }
      curX += colW + trackGap;
    }
  };

  // 10. Layer: tip-labels (Mode-aware: 'all' [Aligned | At Tips] | 'focal' | 'clade-brackets' | 'off')
  const tipLabelVisible = new Uint8Array(displayedRows.length);

  if (resolvedTipLabelMode === 'all' && labelW > 8) {
    const sampleM = measureTextPt('Ag', tipFontPt, 'normal', tipFontStyle);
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
      const inFocus = isSpotlightRow(row);
      const isPriority = isFocalRow(row);
      const isStudy = !row.isCollapsedClade && studyIsolateTipIds.has(row.tipName);
      const rowStyle: FontStyle = row.isCollapsedClade ? 'normal' : tipFontStyle;
      const weight: FontWeight = studyIsolatesEnabled
        ? isStudy || row.isCollapsedClade
          ? 'bold'
          : 'normal'
        : (isPriority && !spotlightActive) || (spotlightActive && inFocus) || row.isCollapsedClade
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

      const textFill =
        spotlightActive && !inFocus
          ? DIM_TEXT_COLOR
          : isPriority && !spotlightActive
            ? SELECT_COLOR
            : row.isCollapsedClade
              ? row.hasCustomLabel
                ? INK_TITLE
                : INK_SECONDARY
              : INK_PRIMARY;

      // Support stacked muted epidemiological subtext on custom-labeled collapsed clades when row height permits
      const subFontPt = keyFontPtOverride ?? Math.max(4.5, Math.min(5.2, tipFontPt - 0.7));
      const subMetric = row.hasCustomLabel && row.subtext ? measureTextPt('Ag', subFontPt, 'normal') : null;
      const mainMetric = measureTextPt('Ag', tipFontPt, weight, rowStyle);
      const canStackSub = Boolean(
        subMetric &&
          row.isCollapsedClade &&
          row.subtext &&
          visH[r]! >= mainMetric.lineHeight + subMetric.lineHeight + 2.4
      );
      const yBase = canStackSub && subMetric
        ? yCenter - subMetric.lineHeight * 0.42 + baselineOffset
        : yCenter + baselineOffset;

      const builtLabel = buildTipLabelNodes({
        idPrefix: `tip-label-${row.nodeIndex}`,
        tipName: row.tipName,
        fallbackLabel: row.label,
        isCollapsedClade: row.isCollapsedClade,
        x: textStartX,
        yBase,
        maxWidth: maxAvailW,
        fontSize: tipFontPt,
        weight,
        fill: textFill,
        nodeIndex: row.nodeIndex,
      });
      if (!builtLabel) return;

      const yMin = builtLabel.bbox.minY;
      let yMax = builtLabel.bbox.maxY;
      const fittedSub =
        canStackSub && row.subtext
          ? fitTextToWidth(row.subtext, maxAvailW, subFontPt, 'normal')
          : null;
      const subBaseY =
        fittedSub && fittedSub.text ? yMax + 1.1 + fittedSub.metrics.ascent : 0;
      if (fittedSub && fittedSub.text) {
        yMax = subBaseY + fittedSub.metrics.descent;
      }

      if (yMin < contentBox.minY || yMax > contentBox.maxY) return;

      const maxBoxW = Math.max(builtLabel.totalWidth, fittedSub?.metrics.width ?? 0);
      const candBox = makeBBox(textStartX, yMin, textStartX + maxBoxW, yMax);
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
      for (const tn of builtLabel.nodes) {
        layerMap['tip-labels'].push(tn);
      }
      visibleTipLabelTexts.push(builtLabel.fullText);

      if (fittedSub && fittedSub.text) {
        const subNode = makeTextNode(
          `tip-label-sub-${row.nodeIndex}`,
          fittedSub.text,
          textStartX,
          subBaseY,
          subFontPt,
          'normal',
          INK_MUTED,
          'start',
          { role: 'tip-label', nodeIndex: row.nodeIndex, tipName: row.tipName, interactive: true }
        );
        layerMap['tip-labels'].push(subNode);
        visibleTipLabelTexts.push(fittedSub.text);
      } else if (row.isCollapsedClade && row.hasCustomLabel && row.subtext) {
        const remW = maxAvailW - builtLabel.totalWidth - 2.6;
        if (remW >= 20) {
          const inlineSub = fitTextToWidth(`(${row.subtext})`, remW, subFontPt, 'normal');
          if (inlineSub.text) {
            const subX = textStartX + builtLabel.totalWidth + 2.4;
            const subNode = makeTextNode(
              `tip-label-sub-${row.nodeIndex}`,
              inlineSub.text,
              subX,
              yBase,
              subFontPt,
              'normal',
              INK_MUTED,
              'start',
              { role: 'tip-label', nodeIndex: row.nodeIndex, tipName: row.tipName, interactive: true }
            );
            if (
              subNode.bbox.maxX <= contentBox.maxX + 0.05 &&
              !placedLabelBBoxes.some((b) => b !== candBox && boxesOverlap(subNode.bbox, b, minVerticalGap))
            ) {
              if (tipAlignment === 'at-tips') placedLabelBBoxes.push(subNode.bbox);
              layerMap['tip-labels'].push(subNode);
              visibleTipLabelTexts.push(inlineSub.text);
            }
          }
        }
      }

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
            strokeWidth: leaderStrokePtOverride ?? 0.3,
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
    // Focal Callouts & Spotlight auto-label mode: deterministic 1D PAV non-overlap repulsion preserving displayed tree order
    const focalMetric = measureTextPt('Ag', focalFontPt, 'bold', tipFontStyle);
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

    // Emit clean 'Focal samples' column title in Spotlight mode (added to visibleAxisTexts, never visibleTipLabelTexts)
    if (spotlightActive) {
      const focalHdrFit = fitTextToWidth('Focal samples', Math.max(20, labelW), trackHeaderFontPt, 'bold');
      if (focalHdrFit.text) {
        const focalHdrNode = makeTextNode(
          'spotlight-focal-header',
          focalHdrFit.text,
          labelMinX,
          plotTop - 3.5,
          trackHeaderFontPt,
          'bold',
          INK_SECONDARY,
          'start',
          { role: 'axis-label' }
        );
        layerMap['grid-and-axes'].push(focalHdrNode);
        visibleAxisTexts.push(focalHdrFit.text);
      }
    }

    // In Spotlight callout-cells mode, emit track headers above the callout-attached metadata cell columns
    if (useSpotlightCalloutCells) {
      emitTrackHeadersAt(metaMinX);
    }

    const outerTracksRightX = showSnpTrack ? snpMaxX : metaMaxX;
    const knee1X = useFullContextTracksBeforeFocal
      ? outerTracksRightX + 3.0
      : treeMaxX + 2.0 + (hasTipMarkers ? tipMarkerR * 0.6 : 0);
    const knee2X = labelMinX - 3.5;
    const labelEndX = labelMinX - 1.2;
    const calloutStrokeW = leaderStrokePtOverride ?? 0.35;
    const calloutCellH = Math.max(3.6, Math.min(minSpacing - 0.9, Math.max(focalMetric.lineHeight * 0.95, 4.4)));
    const activeTrackIds = resolvedTracks.map((t) => t.config.column);

    for (let k = 0; k < focalRowIndices.length; k++) {
      const r = focalRowIndices[k]!;
      const row = displayedRows[r]!;
      const tipY = anchors[k]!;
      const labelCenterY = resolvedYs[k]!;
      const yBase = labelCenterY + baselineOffset;
      const isStudy = !row.isCollapsedClade && studyIsolateTipIds.has(row.tipName);
      const rowWeight: FontWeight = studyIsolatesEnabled ? (isStudy ? 'bold' : 'normal') : 'bold';

      const textX = labelMinX + calloutInlineMarkerW;
      const availTextW = Math.max(10, labelW - calloutInlineMarkerW - 0.5);
      const builtLabel = buildTipLabelNodes({
        idPrefix: `tip-label-${row.nodeIndex}`,
        tipName: row.tipName,
        fallbackLabel: row.label,
        isCollapsedClade: row.isCollapsedClade,
        x: textX,
        yBase,
        maxWidth: availTextW,
        fontSize: focalFontPt,
        weight: rowWeight,
        fill: INK_TITLE,
        nodeIndex: row.nodeIndex,
      });
      if (!builtLabel) continue;

      tipLabelVisible[r] = 1;
      const tipEndX = row.isCollapsedClade
        ? Math.max(nodeX[row.nodeIndex]! + 8, Math.min(treeMaxX, mapX(row.collapsedMaxXRaw)))
        : nodeX[row.nodeIndex]!;
      const startX = useFullContextTracksBeforeFocal
        ? outerTracksRightX + 1.5
        : Math.min(knee1X, tipEndX + (hasTipMarkers ? tipMarkerClearance + 0.6 : 1.8));

      // Crisp 3-segment hairline elbow/angled callout connector
      const elbowD =
        Math.abs(labelCenterY - tipY) < 0.35
          ? `M ${startX.toFixed(3)} ${tipY.toFixed(3)} L ${labelEndX.toFixed(3)} ${tipY.toFixed(3)}`
          : `M ${startX.toFixed(3)} ${tipY.toFixed(3)} L ${knee1X.toFixed(3)} ${tipY.toFixed(3)} L ${knee2X.toFixed(3)} ${labelCenterY.toFixed(3)} L ${labelEndX.toFixed(3)} ${labelCenterY.toFixed(3)}`;
      layerMap['grid-and-axes'].push({
        kind: 'path',
        id: `focal-callout-${row.nodeIndex}`,
        d: elbowD,
        stroke: INK_MUTED,
        strokeWidth: calloutStrokeW,
        lineCap: 'round',
        lineJoin: 'round',
        bbox: makeBBox(startX, Math.min(tipY, labelCenterY), labelEndX, Math.max(tipY, labelCenterY)),
        meta: { role: 'callout-line', nodeIndex: row.nodeIndex, tipName: row.tipName },
      });

      // Optional inline matched tip marker swatch right beside the focal callout label (strictly keyed by tipId)
      let tipMarkerShapeRec: string | null = null;
      let tipMarkerFillRec: string | null = null;
      let tipMarkerMissingRec = false;
      if (calloutInlineMarkerW > 0 && !row.isCollapsedClade) {
        const mStyle = resolveTipMarkerStyle(row.nodeIndex, row.tipName);
        tipMarkerShapeRec = mStyle.isMissingShape ? null : mStyle.shape;
        tipMarkerFillRec = mStyle.fill;
        tipMarkerMissingRec = mStyle.isMissingShape || mStyle.isMissingColor;
        const mCx = labelMinX + tipMarkerR;
        const mRad = Math.min(tipMarkerR, calloutCellH * 0.44);
        if (mStyle.isMissingShape) {
          layerMap['tip-labels'].push({
            kind: 'circle',
            id: `callout-marker-${row.nodeIndex}`,
            cx: mCx,
            cy: labelCenterY,
            r: Math.max(1.2, mRad * 0.85),
            fill: NA_CELL_FILL,
            stroke: NA_CELL_STROKE,
            strokeWidth: 0.7,
            bbox: makeBBox(mCx - mRad, labelCenterY - mRad, mCx + mRad, labelCenterY + mRad),
            meta: {
              role: 'tip-marker',
              nodeIndex: row.nodeIndex,
              tipName: row.tipName,
              column: tipShapeCol ?? tipColorCol ?? undefined,
              value: null,
              interactive: true,
            },
          });
        } else {
          layerMap['tip-labels'].push(
            makeTipShapePrimitive({
              id: `callout-marker-${row.nodeIndex}`,
              shape: mStyle.shape,
              cx: mCx,
              cy: labelCenterY,
              r: mRad,
              fill: mStyle.fill,
              stroke: mStyle.isMissingColor ? NA_CELL_STROKE : '#FFFFFF',
              strokeWidth: mStyle.isMissingColor ? 0.55 : 0.45,
              meta: {
                role: 'tip-marker',
                nodeIndex: row.nodeIndex,
                tipName: row.tipName,
                column: tipColorCol ?? tipShapeCol ?? undefined,
                interactive: true,
              },
            })
          );
        }
      }

      for (const tn of builtLabel.nodes) {
        layerMap['tip-labels'].push(tn);
      }
      visibleTipLabelTexts.push(builtLabel.fullText);

      // Callout-Attached Metadata Cells (Default in Spotlight mode): strictly keyed by immutable row.tipName (tipId),
      // drawn on the exact callout labelCenterY baseline (Δy === 0.00 pt <= 0.5 pt).
      const calloutCells: SpotlightCalloutCell[] = [];
      if (useSpotlightCalloutCells && metaTable) {
        let curCellX = metaMinX;
        const cellY = labelCenterY - calloutCellH * 0.5;

        for (let tIdx = 0; tIdx < resolvedTracks.length; tIdx++) {
          const tr = resolvedTracks[tIdx]!;
          const colName = tr.config.column;
          const colW = tr.widthPt;
          const cMin = tr.columnMeta.min ?? 0;
          const cMax = tr.columnMeta.max ?? 1;
          const cSpan = Math.max(1e-12, cMax - cMin);

          if (row.isCollapsedClade) {
            if (tr.config.kind === 'categorical' && tr.categoryColors) {
              // Proportional horizontal stack across descendants (NEVER silently pick 1 representative!)
              const counts = new Map<string, number>();
              let naCount = 0;
              const totalTips = Math.max(1, row.descendantTipNames.length);
              for (let d = 0; d < row.descendantTipNames.length; d++) {
                const rv = metaTable.rowsByTipName[row.descendantTipNames[d]!]?.[colName];
                if (rv !== null && rv !== undefined && String(rv).trim() !== '') {
                  const key = String(rv).trim();
                  counts.set(key, (counts.get(key) ?? 0) + 1);
                } else {
                  naCount++;
                }
              }
              const entries = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
              if (naCount > 0) {
                entries.push(['__NA__', naCount]);
                hasMissingRenderedValues = true;
              }
              let segX = curCellX;
              const cellEndX = curCellX + colW;
              for (let eIdx = 0; eIdx < entries.length; eIdx++) {
                const [catKey, cnt] = entries[eIdx]!;
                const isLast = eIdx === entries.length - 1;
                const segW = isLast
                  ? Math.max(0.2, cellEndX - segX)
                  : Math.max(0.2, Math.min(cellEndX - segX, (cnt / totalTips) * colW));
                const segFill = catKey === '__NA__' ? NA_CELL_FILL : tr.categoryColors[catKey] ?? NA_CELL_FILL;
                layerMap['metadata-tracks'].push({
                  kind: 'rect',
                  id: `callout-cell-${tIdx}-${row.nodeIndex}-seg-${eIdx}`,
                  x: segX,
                  y: cellY,
                  width: segW,
                  height: calloutCellH,
                  fill: segFill,
                  bbox: makeBBox(segX, cellY, segX + segW, cellY + calloutCellH),
                  meta: {
                    role: 'track-cell',
                    nodeIndex: row.nodeIndex,
                    tipName: row.tipName,
                    column: colName,
                    value: catKey === '__NA__' ? null : `${catKey} (${cnt}/${totalTips})`,
                    interactive: true,
                  },
                });
                segX += segW;
              }
              layerMap['metadata-tracks'].push({
                kind: 'rect',
                id: `callout-cell-${tIdx}-${row.nodeIndex}-outline`,
                x: curCellX,
                y: cellY,
                width: colW,
                height: calloutCellH,
                stroke: '#94A3B8',
                strokeWidth: 0.35,
                bbox: makeBBox(curCellX, cellY, curCellX + colW, cellY + calloutCellH),
                meta: { role: 'track-cell', nodeIndex: row.nodeIndex, tipName: row.tipName, column: colName, interactive: false },
              });
              const isMixed = entries.length > 1;
              const summaryLabel = entries
                .map(([k, cnt]) => `${k === '__NA__' ? 'NA' : k}:${cnt}/${totalTips}`)
                .join(', ');
              calloutCells.push({
                column: colName,
                x: curCellX,
                y: cellY,
                width: colW,
                height: calloutCellH,
                centerY: labelCenterY,
                fill: entries.length === 1 && entries[0]![0] !== '__NA__' ? tr.categoryColors[entries[0]![0]] ?? NA_CELL_FILL : NA_CELL_FILL,
                value: summaryLabel || null,
                isMissing: entries.length === 0 || (entries.length === 1 && entries[0]![0] === '__NA__'),
                isMixedCollapsed: isMixed,
              });
            } else {
              const vals: number[] = [];
              for (let d = 0; d < row.descendantTipNames.length; d++) {
                const rv = metaTable.rowsByTipName[row.descendantTipNames[d]!]?.[colName];
                if (typeof rv === 'number' && Number.isFinite(rv)) vals.push(rv);
              }
              vals.sort((a, b) => a - b);
              const median =
                vals.length === 0
                  ? null
                  : vals.length % 2 === 1
                    ? vals[vals.length >> 1]!
                    : 0.5 * (vals[(vals.length >> 1) - 1]! + vals[vals.length >> 1]!);
              const isMissing = median === null;
              if (isMissing) hasMissingRenderedValues = true;
              const fill =
                median !== null ? sampleContinuousPalette(tr.palette, (median - cMin) / cSpan) : NA_CELL_FILL;
              layerMap['metadata-tracks'].push({
                kind: 'rect',
                id: `callout-cell-${tIdx}-${row.nodeIndex}`,
                x: curCellX,
                y: cellY,
                width: colW,
                height: calloutCellH,
                rx: 0.6,
                fill,
                stroke: '#94A3B8',
                strokeWidth: 0.35,
                bbox: makeBBox(curCellX, cellY, curCellX + colW, cellY + calloutCellH),
                meta: {
                  role: 'track-cell',
                  nodeIndex: row.nodeIndex,
                  tipName: row.tipName,
                  column: colName,
                  value: median !== null ? Number(median.toFixed(2)) : null,
                  interactive: true,
                },
              });
              calloutCells.push({
                column: colName,
                x: curCellX,
                y: cellY,
                width: colW,
                height: calloutCellH,
                centerY: labelCenterY,
                fill,
                value: median !== null ? Number(median.toFixed(2)) : null,
                isMissing,
              });
            }
          } else {
            // Single focal tip: strictly keyed by immutable row.tipName (tipId)
            const rec = metaTable.rowsByTipName[row.tipName];
            const rawVal = rec ? rec[colName] : null;
            let fill = NA_CELL_FILL;
            let isMissing = true;
            if (rawVal !== null && rawVal !== undefined && String(rawVal).trim() !== '') {
              if (tr.config.kind === 'categorical' && tr.categoryColors) {
                const mapped = tr.categoryColors[String(rawVal).trim()];
                if (mapped) {
                  fill = mapped;
                  isMissing = false;
                }
              } else if (tr.config.kind === 'continuous' && typeof rawVal === 'number' && Number.isFinite(rawVal)) {
                fill = sampleContinuousPalette(tr.palette, (rawVal - cMin) / cSpan);
                isMissing = false;
              }
            }
            if (isMissing) hasMissingRenderedValues = true;

            layerMap['metadata-tracks'].push({
              kind: 'rect',
              id: `callout-cell-${tIdx}-${row.nodeIndex}`,
              x: curCellX,
              y: cellY,
              width: colW,
              height: calloutCellH,
              rx: 0.6,
              fill,
              stroke: isMissing || tr.config.kind === 'continuous' || tr.isBinary ? NA_CELL_STROKE : undefined,
              strokeWidth: isMissing || tr.config.kind === 'continuous' || tr.isBinary ? 0.35 : undefined,
              bbox: makeBBox(curCellX, cellY, curCellX + colW, cellY + calloutCellH),
              meta: {
                role: 'track-cell',
                nodeIndex: row.nodeIndex,
                tipName: row.tipName,
                column: colName,
                value: isMissing ? null : rawVal ?? null,
                interactive: true,
              },
            });
            calloutCells.push({
              column: colName,
              x: curCellX,
              y: cellY,
              width: colW,
              height: calloutCellH,
              centerY: labelCenterY,
              fill,
              value: isMissing ? null : rawVal ?? null,
              isMissing,
            });
          }

          curCellX += colW + trackGap;
        }
      }

      spotlightCallouts.push({
        tipId: row.tipName,
        nodeIndex: row.nodeIndex,
        displayLabel: builtLabel.fullText,
        sourceY: tipY,
        labelY: yBase,
        labelCenterY,
        trackIds: activeTrackIds,
        anchorX: startX,
        labelX: labelMinX,
        isStudyIsolate: isStudy,
        isCollapsedClade: row.isCollapsedClade,
        tipMarkerShape: tipMarkerShapeRec,
        tipMarkerFill: tipMarkerFillRec,
        tipMarkerMissing: tipMarkerMissingRec,
        cells: calloutCells,
      });
    }
  }

  // Dedicated non-overlapping right-hand editorial bracket lane:
  // runs in 'clade-brackets' mode AND whenever custom user clade callouts are assigned in any mode
  if (cladeBrackets.length > 0 && bracketW > 8) {
    const brkMetric = measureTextPt('Ag', bracketNameFontPt, 'bold');
    const subMetric = measureTextPt('Ag', bracketCountFontPt, 'normal');
    const baselineOffset = (brkMetric.ascent - brkMetric.descent) * 0.36;
    const hasSubtextBrackets = cladeBrackets.some((b) => Boolean(b.subtext));
    const minSpacing = hasSubtextBrackets
      ? brkMetric.lineHeight + subMetric.lineHeight + 3.2
      : brkMetric.lineHeight + 1.6;
    const halfH = hasSubtextBrackets
      ? (brkMetric.lineHeight + subMetric.lineHeight + 1.6) * 0.55
      : brkMetric.lineHeight * 0.55;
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
    const placedBracketTextBoxes: BBox[] = [];

    for (let i = 0; i < cladeBrackets.length; i++) {
      const brk = cladeBrackets[i]!;
      const rawTop = rowTop[brk.startRow]!;
      const rawBot = rowBottom[brk.endRow]!;
      const spanH = rawBot - rawTop;
      const pad = Math.min(1.6, spanH * 0.06);
      const y1 = rawTop + pad;
      const y2 = Math.max(y1 + 1.0, rawBot - pad);

      const ruleColor = brk.color ?? bracketColorMap?.[brk.label] ?? INK_SECONDARY;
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
        meta: { role: 'clade-bracket', nodeIndex: brk.nodeIndex, column: bracketColumnName ?? undefined, value: brk.label },
      });

      const labelY = labelYs[i]!;

      if (brk.subtext) {
        // Custom narrative clade callout: bold title line + muted epidemiological subtext line underneath
        const fittedName = fitTextToWidth(brk.label, maxBrkTxtW, bracketNameFontPt, 'bold');
        if (!fittedName.text) continue;
        const nameYBase = labelY - subMetric.lineHeight * 0.42 + baselineOffset;
        const nameNode = makeTextNode(
          `clade-bracket-lbl-${i}`,
          fittedName.text,
          textX,
          nameYBase,
          bracketNameFontPt,
          'bold',
          INK_TITLE,
          'start',
          { role: 'clade-bracket', nodeIndex: brk.nodeIndex, column: bracketColumnName ?? undefined, value: brk.label }
        );
        if (placedBracketTextBoxes.some((b) => boxesOverlap(b, nameNode.bbox, 0.5))) continue;
        placedBracketTextBoxes.push(nameNode.bbox);
        layerMap['tip-labels'].push(nameNode);
        visibleTipLabelTexts.push(fittedName.text);

        const fittedSub = fitTextToWidth(brk.subtext, maxBrkTxtW, bracketCountFontPt, 'normal');
        if (fittedSub.text) {
          const subYBase = nameNode.bbox.maxY + 1.15 + fittedSub.metrics.ascent;
          const subNode = makeTextNode(
            `clade-bracket-sub-${i}`,
            fittedSub.text,
            textX,
            subYBase,
            bracketCountFontPt,
            'normal',
            INK_MUTED,
            'start',
            { role: 'clade-bracket', nodeIndex: brk.nodeIndex, column: bracketColumnName ?? undefined, value: brk.subtext }
          );
          if (
            subNode.bbox.maxY <= contentBox.maxY &&
            !placedBracketTextBoxes.some((b) => boxesOverlap(b, subNode.bbox, 0.4))
          ) {
            placedBracketTextBoxes.push(subNode.bbox);
            layerMap['tip-labels'].push(subNode);
            visibleTipLabelTexts.push(fittedSub.text);
            visibleCladeBracketTexts.push(`${fittedName.text} · ${fittedSub.text}`);
          } else {
            visibleCladeBracketTexts.push(fittedName.text);
          }
        } else {
          visibleCladeBracketTexts.push(fittedName.text);
        }
      } else {
        const countStr = `(n=${brk.count.toLocaleString('en-US')})`;
        const countMetrics = measureTextPt(countStr, bracketCountFontPt, 'normal');
        const countGap = 2.0;
        const availNameW = maxBrkTxtW - countMetrics.width - countGap;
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
            { role: 'clade-bracket', nodeIndex: brk.nodeIndex, column: bracketColumnName ?? undefined, value: brk.label }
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
            { role: 'clade-bracket', nodeIndex: brk.nodeIndex, column: bracketColumnName ?? undefined, value: brk.label }
          );
          if (
            !placedBracketTextBoxes.some(
              (b) => boxesOverlap(b, nameNode.bbox, 0.5) || boxesOverlap(b, cntNode.bbox, 0.5)
            )
          ) {
            placedBracketTextBoxes.push(nameNode.bbox, cntNode.bbox);
            layerMap['tip-labels'].push(nameNode, cntNode);
            visibleTipLabelTexts.push(fittedName.text, countStr);
            visibleCladeBracketTexts.push(`${fittedName.text} ${countStr}`);
          }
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
            { role: 'clade-bracket', nodeIndex: brk.nodeIndex, column: bracketColumnName ?? undefined, value: brk.label }
          );
          if (!placedBracketTextBoxes.some((b) => boxesOverlap(b, tNode.bbox, 0.5))) {
            placedBracketTextBoxes.push(tNode.bbox);
            layerMap['tip-labels'].push(tNode);
            visibleTipLabelTexts.push(fitted.text);
            visibleCladeBracketTexts.push(fitted.text);
          }
        }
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

  // 11. Layer: metadata-tracks (omitted in Spotlight callout-cells mode where cells live directly on focal callouts)
  if (resolvedTracks.length > 0 && metaTable && metadataRegion && !useSpotlightCalloutCells) {
    emitTrackHeadersAt(metaMinX);

    const rawBinSize =
      collapsedCladeCount === 0 && rowHeight < 0.45 ? Math.ceil(2.1 / Math.max(1e-6, rowHeight)) : 1;
    const binSize = rawBinSize > 1 ? (rawBinSize % 2 === 0 ? rawBinSize + 1 : rawBinSize) : 1;

    let curX = metaMinX;

    for (let tIdx = 0; tIdx < resolvedTracks.length; tIdx++) {
      const tr = resolvedTracks[tIdx]!;
      const colName = tr.config.column;
      const colW = tr.widthPt;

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
          let isCellMissing = true;
          if (rawVal !== null && rawVal !== undefined && String(rawVal).trim() !== '') {
            if (tr.config.kind === 'categorical' && tr.categoryColors) {
              const mapped = tr.categoryColors[String(rawVal).trim()];
              if (mapped) {
                fill = mapped;
                isCellMissing = false;
              }
            } else if (tr.config.kind === 'continuous' && typeof rawVal === 'number' && Number.isFinite(rawVal)) {
              fill = sampleContinuousPalette(tr.palette, (rawVal - cMin) / cSpan);
              isCellMissing = false;
            }
          }
          if (isCellMissing) hasMissingRenderedValues = true;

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
      if (recombinationStyle === 'intervals' || recombinationStyle === 'swimlanes') {
        for (let i = 0; i < input.recombination.length; i++) {
          const rec = input.recombination[i]!;
          if (rec.end < winStart1 || rec.start > winEnd1) continue;
          const rx1 = Math.max(snpMinX, mapGenomeX(Math.max(winStart1, rec.start)));
          const rx2 = Math.min(snpMaxX, mapGenomeX(Math.min(winEnd1, rec.end) + 1));
          if (rx2 - rx1 > 0.5) {
            const vis = recombVisualStyles?.[i];
            const bandFill =
              vis && vis.resolvedCategory ? mixHexWithWhite(vis.stroke, 0.22) : RECOMB_BG;
            layerMap['snp-highlighter'].push({
              kind: 'rect',
              id: `snp-recomb-band-${i}`,
              x: rx1,
              y: snpSpanTop,
              width: rx2 - rx1,
              height: snpSpanH,
              fill: bandFill,
              opacity: 0.42,
              bbox: makeBBox(rx1, snpSpanTop, rx2, snpSpanBot),
              meta: { role: 'recomb-bar', featureId: rec.id, recombIndex: i },
            });
          }
        }
      } else {
        const bps = extractRecombinationBreakpoints(input.recombination, winStart1, winEnd1);
        const seenPx = new Set<number>();
        for (let i = 0; i < bps.length; i++) {
          const bp = bps[i]!;
          const rx = Math.max(snpMinX, Math.min(snpMaxX, mapGenomeX(bp.site)));
          const bucket = Math.round(rx * 2);
          if (seenPx.has(bucket)) continue;
          seenPx.add(bucket);
          const vis = recombVisualStyles?.[bp.intervalIndex];
          layerMap['snp-highlighter'].push({
            kind: 'line',
            id: `snp-recomb-bp-${i}`,
            x1: rx,
            y1: snpSpanTop,
            x2: rx,
            y2: snpSpanBot,
            stroke: vis?.dotFill ?? RECOMB_COLOR,
            strokeWidth: 0.4,
            dash: [2, 2],
            opacity: 0.4,
            bbox: makeBBox(rx, snpSpanTop, rx, snpSpanBot),
            meta: {
              role: 'recomb-bar',
              featureId: bp.rec.id,
              recombIndex: bp.intervalIndex,
              genomeSite: bp.site,
            },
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
      if (isProteinAlignment) {
        const aaCounts = new Map<number, number>();
        let cGap = 0;
        let totalCalled = 0;
        for (let i = 0; i < seqIndices.length; i++) {
          const code = aln.sequences[seqIndices[i]! * aln.length + site0]!;
          if (code === 45) {
            cGap++;
          } else if (code !== 88 && code !== 63 && code !== 46) {
            aaCounts.set(code, (aaCounts.get(code) ?? 0) + 1);
            totalCalled++;
          }
        }
        if (aaCounts.size > 0) {
          const sorted = Array.from(aaCounts.entries()).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
          const bestCode = sorted[0]![0];
          const secondCnt = sorted.length > 1 ? sorted[1]![1] : 0;
          const minorChar = sorted.length > 1 ? String.fromCharCode(sorted[1]![0]) : '-';
          const isPolymorphic = totalCalled >= 2 && secondCnt > 0 && secondCnt / totalCalled >= 0.05;
          return {
            majorityCode: bestCode,
            isPolymorphic,
            minorColor: AA_BIOCHEM_COLORS[minorChar] ?? '#94A3B8',
          };
        }
        return {
          majorityCode: cGap > 0 ? 45 : 88,
          isPolymorphic: false,
          minorColor: '#94A3B8',
        };
      }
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
              if (isProteinAlignment) {
                fill = AA_BIOCHEM_COLORS[baseChar] ?? '#CBD5E1';
              } else if (baseChar === '-') {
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
          if (isProteinAlignment) {
            fill = AA_BIOCHEM_COLORS[baseChar] ?? '#CBD5E1';
          } else if (baseChar === '-') {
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

    // Genome / Protein coordinate axis beneath SNP highlighter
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
      const lbl = formatGenomeCoord(pos, winLen, isProteinAlignment);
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
      // Harmonized flat publication genome schematic: 0.6 pt #64748B central backbone + flat low-chroma blocks + staggered short-ORF callouts
      const orfTop = plotTop - (showRecombination ? 29.5 + snpHeaderOrfCalloutH + snpHeaderRecombH : 22 + snpHeaderOrfCalloutH);
      const orfH = showRecombination ? 12 : 14;
      const features = input.features ?? [];

      if (input.showGenomeMap && features.length > 0) {
        appendOrfTrackNodes({
          nodes: layerMap['genome-map'],
          features,
          stripMinX: snpMinX,
          stripMaxX: snpMaxX,
          orfTopY: orfTop,
          orfH,
          winStart1,
          winEnd1,
          mapX: mapGenomeX,
          palSpec,
          idPrefix: 'orf',
          backboneId: 'genome-backbone',
          calloutHeightPt: snpHeaderOrfCalloutH,
        });
      }

      if (showRecombination && input.recombination) {
        const recY = orfTop + orfH + snpHeaderOrfCalloutH + 4;
        const recH = snpHeaderRecombH;
        appendRecombinationTrackNodes({
          nodes: layerMap['genome-map'],
          recombination: input.recombination,
          style: recombinationStyle,
          labelMode: recombinationLabelMode,
          visualStyles: recombVisualStyles,
          stripMinX: snpMinX,
          stripMaxX: snpMaxX,
          recombY: recY,
          recombH: recH,
          winStart1,
          winEnd1,
          mapX: mapGenomeX,
          idPrefix: 'recomb-bar',
          showIntervalLabels: true,
        });
      }
    } else if (showSnpTrack) {
      const hdrFontPt = 5.5;
      const hdrText = isProteinAlignment
        ? 'Protein Variants'
        : snpMode === 'aa'
          ? 'Amino Acid / Codon Track'
          : 'SNP Highlighter';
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

  // 13. Inline Branch Mutation Pills + Decoupled Horizontal Genome Strip (ORFs, Mutations/SNPs, Recombination)
  let placedMutationPillCount = 0;
  let renderedLollipopCount = 0;
  let allQualifyingStripMutations: DisplayedMutationRecord[] = [];
  let geneMutationCounts: Array<{ readonly gene: string; readonly count: number }> = [];
  const alignmentAlphabet = input.alignment?.alphabet ?? 'nt';

  if (input.parsimony && (branchMutationMode !== 'off' || showStripMutations)) {
    const pillCandidates =
      branchMutationMode !== 'off'
        ? selectQualifyingBranchMutations({
            tree,
            parsimony: input.parsimony,
            visibleNodeMask,
            mode: branchMutationMode,
            filterMode: branchMutationFilter,
            synapomorphiesOnly: branchMutationSynapomorphiesOnly,
            hasGff3Features,
            alignmentAlphabet,
            pinnedNodeIds: pinnedMutationNodeIds,
            getBranchColor,
            spotlightActive,
            spotlightBranchSet,
          })
        : [];

    if (branchMutationMode !== 'off' && pillCandidates.length > 0) {
      const hardObstacles: BBox[] = [];
      for (const nd of layerMap['node-supports']) hardObstacles.push(nd.bbox);
      for (const nd of layerMap['hpd-bars']) hardObstacles.push(nd.bbox);
      for (const nd of layerMap['tip-labels']) hardObstacles.push(nd.bbox);
      for (const nd of layerMap.branches) {
        if (
          nd.meta?.role === 'tip-marker' ||
          nd.meta?.role === 'collapsed-clade' ||
          nd.meta?.role === 'branch-break'
        ) {
          hardObstacles.push(nd.bbox);
        }
      }

      const pillRes = layoutBranchMutationPills({
        tree,
        candidates: pillCandidates,
        nodeX,
        nodeY,
        branchGeometry,
        maxPerBranch: branchMutationMaxPerBranch,
        bounds: treeRegion,
        hardObstacles,
        branchSegments,
        spotlightActive,
        spotlightBranchSet,
        mutationGeneFilter,
      });

      layerMap['node-supports'].push(...pillRes.nodes);
      visibleMutationPillTexts.push(...pillRes.visibleTexts);
      placedMutationPillCount = pillRes.placedPillCount;
    }

    // Collect 100% of qualifying mutations across all qualifying internal branches without per-branch 5'-end slicing
    // so Density / Dots / genome-wide stratified Lollipops and per-gene summary chips reflect the full genome honestly!
    const usePinnedOnly = branchMutationMode === 'pinned' && pinnedMutationNodeIds.size > 0;
    const stripCandidates = usePinnedOnly
      ? pillCandidates
      : selectQualifyingBranchMutations({
          tree,
          parsimony: input.parsimony,
          visibleNodeMask,
          mode: 'major-clades',
          filterMode: branchMutationFilter,
          synapomorphiesOnly: branchMutationSynapomorphiesOnly,
          hasGff3Features,
          alignmentAlphabet,
          pinnedNodeIds: pinnedMutationNodeIds,
          getBranchColor,
          spotlightActive,
          spotlightBranchSet,
          includeAllInternal: true,
        });

    const stripDedup = new Map<string, DisplayedMutationRecord>();
    for (let cIdx = 0; cIdx < stripCandidates.length; cIdx++) {
      const cand = stripCandidates[cIdx]!;
      for (let k = 0; k < cand.mutations.length; k++) {
        const item = cand.mutations[k]!;
        const key = `${item.mut.site}:${item.label}`;
        const prev = stripDedup.get(key);
        if (
          !prev ||
          (cand.isPinned && !prev.isPinned) ||
          (cand.isPinned === prev.isPinned && cand.descendantTipCount > prev.descendantTipCount)
        ) {
          stripDedup.set(key, {
            nodeIndex: cand.nodeIndex,
            mut: item.mut,
            label: item.label,
            color: cand.color,
            isPinned: cand.isPinned,
            descendantTipCount: cand.descendantTipCount,
          });
        }
      }
    }
    allQualifyingStripMutations = Array.from(stripDedup.values()).sort((a, b) => a.mut.site - b.mut.site);
    geneMutationCounts = computeGeneMutationCounts(allQualifyingStripMutations);
  }

  if (showGenomeStrip) {
    const lolTop =
      lollipopPosition === 'top'
        ? contentBox.minY + panelReserveH
        : contentBox.maxY - legendReserveH - lollipopStripH;
    const lollipopRegion = makeBBox(contentBox.minX, lolTop, contentBox.maxX, lolTop + lollipopStripH);
    const filterLabel = isProteinAlignment
      ? branchMutationSynapomorphiesOnly
        ? 'AA (CI=1.0)'
        : 'AA'
      : branchMutationFilter === 'nonsyn-aa' && hasGff3Features
        ? branchMutationSynapomorphiesOnly
          ? 'non-syn AA (CI=1.0)'
          : 'non-syn AA'
        : branchMutationSynapomorphiesOnly
          ? 'NT (CI=1.0)'
          : 'NT';

    const lolRes = layoutGenomeLollipopStrip({
      region: lollipopRegion,
      alignment: input.alignment ?? null,
      features: input.features ?? [],
      recombination: input.recombination ?? [],
      showOrfs: showStripOrfs,
      showMutations: showStripMutations,
      genomeMutationStyle,
      mutationGeneFilter,
      showRecombination: showStripRecomb,
      recombinationStyle,
      recombinationLabelMode,
      recombinationVisualStyles: recombVisualStyles,
      genomeWindow: input.genomeWindow ?? null,
      mutations: allQualifyingStripMutations,
      palSpec,
      filterLabel,
      referenceTipName: input.referenceTipName ?? null,
    });

    layerMap['genome-map'].push(...lolRes.nodes);
    layerMap['grid-and-axes'].push(...lolRes.axisNodes);
    visibleLollipopTexts.push(...lolRes.visibleLollipopTexts);
    visibleAxisTexts.push(...lolRes.visibleAxisTexts);
    renderedLollipopCount = lolRes.renderedLollipopCount;
    genomeMapRegion = lollipopRegion;
  }

  const layers: SceneLayer[] = SCENE_LAYER_NAMES.map((name) => ({ name, nodes: layerMap[name] }));
  const primitiveCount = layers.reduce((acc, l) => acc + l.nodes.length, 0);
  const telemetry = computeSceneTelemetry(layers, widthPt, heightPt);
  const effectiveTipSizeForReturn =
    resolvedTipLabelMode === 'focal' && focalRowIndices.length > 0 ? focalFontPt : tipFontPt;
  const fitFeasibility = computeFitFeasibility({
    activeTipCount: tree.tipCount,
    tipFontPt: effectiveTipSizeForReturn,
    availableTreeHeightMm: plotH * PT_TO_MM,
    layoutMode: input.layoutMode,
    nonTreeVerticalChromeMm: Math.max(10, heightMm - plotH * PT_TO_MM),
  });

  // Automatic Inset Suggestion Heuristic (design helper, never a publisher requirement):
  // Compare measured fontkit focal label height vs available focal vertical span.
  let insetSuggestion: InsetSuggestionReport | null = null;
  if (!input.customMarginsPt && !input.autoFitHeight && tipRows.length >= 6) {
    const threshold = input.insetSuggestionThreshold ?? 2.0;
    let candidateTipNames: readonly string[] = [];
    let candidateLabel: string | null = null;
    if (spotlightActive && spotlightTipSet.size >= 4) {
      const names: string[] = [];
      for (const nid of spotlightTipSet) {
        const nm = tree.names[nid];
        if (nm) names.push(nm);
      }
      candidateTipNames = names.sort();
      candidateLabel =
        input.spotlight?.mode === 'metadata' && input.spotlight.values?.length
          ? input.spotlight.values.join(', ')
          : 'Focal cluster';
    } else if (tree.tipCount >= 40) {
      const picked = pickDefaultInsetClade(tree, input);
      if (picked.tipIds.length >= 4 && picked.tipIds.length < tree.tipCount) {
        candidateTipNames = picked.tipIds;
        candidateLabel = picked.label;
      }
    }

    if (candidateTipNames.length >= 4) {
      const candSet = new Set(candidateTipNames);
      let minFocalY = Infinity;
      let maxFocalY = -Infinity;
      let matchedCount = 0;
      let sampleRowH = 4;
      for (let i = 0; i < tipRows.length; i++) {
        const r = tipRows[i]!;
        if (candSet.has(r.tipName)) {
          matchedCount++;
          if (r.y < minFocalY) minFocalY = r.y;
          if (r.y > maxFocalY) maxFocalY = r.y;
          sampleRowH = r.rowHeight;
        }
      }
      if (matchedCount >= 4 && Number.isFinite(minFocalY) && Number.isFinite(maxFocalY)) {
        const lineH = measureTextPt('Ag', effectiveTipSizeForReturn, 'normal', tipFontStyle).lineHeight;
        const measuredLabelHeightPt = matchedCount * (lineH + 1.4);
        const availableSpanPt = Math.max(1, maxFocalY - minFocalY + sampleRowH);
        const crowdingRatio = measuredLabelHeightPt / availableSpanPt;
        const suggested = crowdingRatio >= threshold;
        insetSuggestion = {
          suggested,
          crowdingRatio: Number(crowdingRatio.toFixed(2)),
          threshold,
          focalTipCount: matchedCount,
          measuredLabelHeightPt: Number(measuredLabelHeightPt.toFixed(2)),
          availableSpanPt: Number(availableSpanPt.toFixed(2)),
          recommendedCladeTipIds: candidateTipNames,
          focalLabel: candidateLabel,
          message: suggested
            ? 'Dense focal cluster — try Overview + Inset (Panel A + B)'
            : null,
        };
      }
    }
  }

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
    effectiveTipFontPt: effectiveTipSizeForReturn,
    branchGeometry,
    branchColorMode,
    supportDisplayMode,
    branchMutationMode,
    genomeTrackMode: effectiveGenomeTrackMode,
    circularRingCount: 0,
    spotlightActive,
    spotlightCount: spotlightTipSet.size,
    spotlightTrackLayout,
    spotlightCallouts,
    fitFeasibility,
    insetSuggestion,
    multiPanel: null,
    scaleBarLengthValue,
    hasMissingRenderedValues,
    studyIsolateCount,
    textRoleSizes: telemetry.textRoleSizes,
    strokeClassWidths: telemetry.strokeClassWidths,
    panelIdMetrics: telemetry.panelIdMetrics,
    allPanelIdMetrics: telemetry.allPanelIdMetrics,
    inkBoundsPt: telemetry.inkBoundsPt,
    journalPreset: input.journalPreset,
    resolvedTipLabelMode,
    effectiveBranchStrokePt: effectiveBranchStroke,
    truncatedBranchCount: truncatedBranches.size,
    panelLabel,
    effectiveBranchUnit,
    effectiveSupportType,
    effectiveSupportScale,
    bracketSummary,
    cladeWashSummary,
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
    visibleMutationPillTexts,
    visibleLollipopTexts,
    geneMutationCounts,
    totalQualifyingStripMutations: allQualifyingStripMutations.length,
    displayedStripMutations: renderedLollipopCount,
    recombinationColorSummary,
    stats: {
      totalNodes: n,
      renderedTips: displayedRows.length,
      visibleTipLabels: visibleTipLabelTexts.length,
      totalFocalCandidates,
      collapsedClades: collapsedCladeCount,
      primitiveCount,
      mutationPillCount: placedMutationPillCount,
      lollipopMutationCount: renderedLollipopCount,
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
  const mutationPillBoxes: DebugTextBox[] = [];
  const lollipopLabelBoxes: DebugTextBox[] = [];
  const bracketBoxes: Array<{ id: string; kind: SceneNode['kind']; bbox: BBox }> = [];
  const tipMarkerBoxes: Array<{ id: string; nodeIndex?: number; bbox: BBox }> = [];
  const hpdBoxes: Array<{ id: string; nodeIndex?: number; bbox: BBox }> = [];
  const legendBoxes: Array<{ id: string; bbox: BBox }> = [];
  const treeAndTrackBoxes: Array<{ id: string; layer: SceneLayerName; bbox: BBox }> = [];
  let ringSectorCount = 0;

  for (const layer of scene.layers) {
    for (const node of layer.nodes) {
      if (layer.name === 'tip-labels' && node.kind === 'text') {
        tipLabelBoxes.push({
          id: node.id,
          text: node.text,
          nodeIndex: node.meta?.nodeIndex,
          tipId: node.meta?.tipName,
          fontSize: node.fontSize,
          fontWeight: node.fontWeight,
          fontStyle: node.fontStyle ?? 'normal',
          bbox: node.bbox,
          rotationDeg: node.rotationDeg,
          obb: computeTextObb(node),
        });
      } else if (layer.name === 'metadata-tracks' && node.kind === 'text' && node.meta?.role === 'track-header') {
        trackHeaderBoxes.push({
          id: node.id,
          text: node.text,
          column: node.meta.column,
          fontSize: node.fontSize,
          fontWeight: node.fontWeight,
          fontStyle: node.fontStyle ?? 'normal',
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
      if (node.meta?.role === 'mutation-pill' && node.kind === 'rect') {
        const b = node.bbox;
        mutationPillBoxes.push({
          id: node.id,
          text: String(node.meta.value ?? ''),
          nodeIndex: node.meta.nodeIndex,
          bbox: b,
          obb: [
            [b.minX, b.minY],
            [b.maxX, b.minY],
            [b.maxX, b.maxY],
            [b.minX, b.maxY],
          ],
        });
      }
      if (node.meta?.role === 'lollipop-label' && node.kind === 'text') {
        lollipopLabelBoxes.push({
          id: node.id,
          text: node.text,
          nodeIndex: node.meta.nodeIndex,
          bbox: node.bbox,
          rotationDeg: node.rotationDeg,
          obb: computeTextObb(node),
        });
      }
      if (node.meta?.role === 'ring-sector') {
        ringSectorCount++;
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
    supportDisplayMode: scene.supportDisplayMode,
    branchMutationMode: scene.branchMutationMode,
    genomeTrackMode: scene.genomeTrackMode,
    circularRingCount: scene.circularRingCount,
    ringSectorCount,
    spotlightActive: scene.spotlightActive,
    spotlightCount: scene.spotlightCount,
    spotlightTrackLayout: scene.spotlightTrackLayout,
    spotlightCallouts: scene.spotlightCallouts,
    fitFeasibility: scene.fitFeasibility,
    insetSuggestion: scene.insetSuggestion ?? null,
    multiPanel: scene.multiPanel ?? null,
    scaleBarLengthValue: scene.scaleBarLengthValue,
    hasMissingRenderedValues: scene.hasMissingRenderedValues,
    studyIsolateCount: scene.studyIsolateCount,
    textRoleSizes: scene.textRoleSizes,
    strokeClassWidths: scene.strokeClassWidths,
    panelIdMetrics: scene.panelIdMetrics,
    allPanelIdMetrics: scene.allPanelIdMetrics,
    inkBoundsPt: scene.inkBoundsPt,
    totalFocalCandidates: scene.stats.totalFocalCandidates,
    resolvedTipLabelMode: scene.resolvedTipLabelMode,
    effectiveBranchStrokePt: scene.effectiveBranchStrokePt,
    truncatedBranchCount: scene.truncatedBranchCount,
    panelLabel: scene.panelLabel,
    effectiveBranchUnit: scene.effectiveBranchUnit,
    effectiveSupportType: scene.effectiveSupportType,
    effectiveSupportScale: scene.effectiveSupportScale,
    bracketSummary: scene.bracketSummary,
    cladeWashSummary: scene.cladeWashSummary,
    legendOverflow: scene.legendOverflow,
    regions: scene.regions,
    tipLabelBoxes,
    trackHeaderBoxes,
    mutationPillBoxes,
    lollipopLabelBoxes,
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
    visibleMutationPillTexts: scene.visibleMutationPillTexts,
    visibleLollipopTexts: scene.visibleLollipopTexts,
  };
}
