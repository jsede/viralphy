/**
 * Inline Branch Mutation Pills & Compact Genome Lollipop Strip layout engines.
 * Pure headless print-point (pt) vector primitives with deterministic collision avoidance
 * and 100% Canvas 2D / SVG 1.1 / PDFKit parity.
 */

import {
  getSubtreeTipCounts,
  type AlignmentData,
  type BranchGeometryStyle,
  type BranchMutation,
  type BranchMutationCalloutMode,
  type BranchMutationFilterMode,
  type GenomeFeature,
  type ParsimonyResult,
  type PhyloTree,
  type RecombinationDisplayStyle,
  type RecombinationInterval,
} from '@viralphy/core';
import { fitTextToWidth, measureTextPt } from './fonts.js';
import type { EditorialPaletteSpec } from './palettes.js';
import type { BBox, SceneNode, SceneText } from './types.js';

const INK_TITLE = '#0F172A';
const INK_PRIMARY = '#1E293B';
const INK_SECONDARY = '#475569';
const INK_MUTED = '#64748B';
const AXIS_COLOR = '#64748B';
const RECOMB_COLOR = '#DC2626';

function makeBBox(minX: number, minY: number, maxX: number, maxY: number): BBox {
  return {
    minX: Math.min(minX, maxX),
    minY: Math.min(minY, maxY),
    maxX: Math.max(minX, maxX),
    maxY: Math.max(minY, maxY),
  };
}

function boxesOverlapPad(a: BBox, b: BBox, pad = 0): boolean {
  return (
    a.minX - pad < b.maxX &&
    a.maxX + pad > b.minX &&
    a.minY - pad < b.maxY &&
    a.maxY + pad > b.minY
  );
}

export interface BranchSegmentObstacle {
  readonly nodeIndex: number;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/**
 * Check whether an axis-aligned or slanted line segment intersects an axis-aligned rectangle inflated by `pad`.
 */
function segmentIntersectsRect(seg: BranchSegmentObstacle, rect: BBox, pad: number): boolean {
  const minX = rect.minX - pad;
  const minY = rect.minY - pad;
  const maxX = rect.maxX + pad;
  const maxY = rect.maxY + pad;

  const sxMin = Math.min(seg.x1, seg.x2);
  const sxMax = Math.max(seg.x1, seg.x2);
  const syMin = Math.min(seg.y1, seg.y2);
  const syMax = Math.max(seg.y1, seg.y2);

  if (sxMax < minX || sxMin > maxX || syMax < minY || syMin > maxY) return false;

  // Axis-aligned fast path (covers horizontal & vertical orthogonal segments)
  if (Math.abs(seg.x1 - seg.x2) < 1e-6 || Math.abs(seg.y1 - seg.y2) < 1e-6) {
    return true;
  }

  // Liang-Barsky parametric line clipping against [minX, maxX] x [minY, maxY]
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  let t0 = 0;
  let t1 = 1;
  const checks: Array<[number, number]> = [
    [-dx, seg.x1 - minX],
    [dx, maxX - seg.x1],
    [-dy, seg.y1 - minY],
    [dy, maxY - seg.y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function makeSimpleText(
  id: string,
  text: string,
  x: number,
  yBaseline: number,
  fontSize: number,
  fontWeight: 'normal' | 'bold',
  fill: string,
  textAnchor: 'start' | 'middle' | 'end',
  meta?: SceneText['meta']
): SceneText {
  const m = measureTextPt(text, fontSize, fontWeight);
  const xStart =
    textAnchor === 'start' ? x : textAnchor === 'middle' ? x - m.width / 2 : x - m.width;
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
    fontWeight,
    fill,
    textAnchor,
    bbox: {
      minX: xStart,
      minY: yBaseline - m.ascent,
      maxX: xStart + m.width,
      maxY: yBaseline + m.descent,
    },
    meta,
  };
}

export interface FilteredMutationItem {
  readonly mut: BranchMutation;
  readonly label: string;
}

export interface QualifyingBranchMutations {
  readonly nodeIndex: number;
  readonly descendantTipCount: number;
  readonly isPinned: boolean;
  readonly color: string;
  readonly mutations: readonly FilteredMutationItem[];
}

export interface DisplayedMutationRecord {
  readonly nodeIndex: number;
  readonly mut: BranchMutation;
  readonly label: string;
  readonly color: string;
  readonly isPinned: boolean;
  readonly descendantTipCount: number;
}

/**
 * Filter a branch's reconstructed mutations by Non-syn AA vs All NT and optional CI=1.0 synapomorphy filter.
 * Supports protein-only alignments directly without requiring GFF3 CDS annotations.
 */
export function filterBranchMutations(
  muts: readonly BranchMutation[],
  filterMode: BranchMutationFilterMode,
  synapomorphiesOnly: boolean,
  hasGff3Features: boolean,
  alignmentAlphabet: 'nt' | 'aa' = 'nt'
): FilteredMutationItem[] {
  const out: FilteredMutationItem[] = [];
  const isProtein = alignmentAlphabet === 'aa';
  const useAa = isProtein || (filterMode === 'nonsyn-aa' && hasGff3Features);
  for (let i = 0; i < muts.length; i++) {
    const m = muts[i]!;
    if (synapomorphiesOnly && m.classification !== 'synapomorphy') {
      continue;
    }
    if (isProtein) {
      out.push({ mut: m, label: m.aaLabel ?? m.ntLabel });
    } else if (useAa) {
      if (!m.aaLabel || m.isSynonymous) continue;
      out.push({ mut: m, label: m.aaLabel });
    } else {
      out.push({ mut: m, label: m.ntLabel });
    }
  }
  // Deduplicate identical AA labels caused by double-nt codon changes on same branch
  if (useAa && out.length > 1) {
    const seen = new Set<string>();
    const dedup: FilteredMutationItem[] = [];
    for (const item of out) {
      if (!seen.has(item.label)) {
        seen.add(item.label);
        dedup.push(item);
      }
    }
    return dedup;
  }
  return out;
}

/**
 * Select qualifying internal branches and their filtered defining mutations for pills and lollipop summary.
 */
export function selectQualifyingBranchMutations(params: {
  readonly tree: PhyloTree;
  readonly parsimony: ParsimonyResult;
  readonly visibleNodeMask: Uint8Array;
  readonly mode: BranchMutationCalloutMode;
  readonly filterMode: BranchMutationFilterMode;
  readonly synapomorphiesOnly: boolean;
  readonly hasGff3Features: boolean;
  readonly alignmentAlphabet?: 'nt' | 'aa';
  readonly pinnedNodeIds: ReadonlySet<number>;
  readonly getBranchColor: (nodeIndex: number) => string;
  readonly spotlightActive?: boolean;
  readonly spotlightBranchSet?: ReadonlySet<number>;
}): QualifyingBranchMutations[] {
  const {
    tree,
    parsimony,
    visibleNodeMask,
    mode,
    filterMode,
    synapomorphiesOnly,
    hasGff3Features,
    alignmentAlphabet = 'nt',
    pinnedNodeIds,
    getBranchColor,
    spotlightActive,
    spotlightBranchSet,
  } = params;

  if (mode === 'off') return [];

  const subCounts = getSubtreeTipCounts(tree);
  const minMajorTips = tree.tipCount < 20 ? 2 : Math.max(3, Math.ceil(tree.tipCount * 0.03));
  const list: QualifyingBranchMutations[] = [];

  for (const [nidStr, rawMuts] of Object.entries(parsimony.branchMutations)) {
    const u = Number(nidStr);
    if (!Number.isInteger(u) || u < 0 || u >= tree.nodeCount) continue;
    if (tree.isTip[u] || u === tree.rootIndex || !visibleNodeMask[u]) continue;

    const isPinned = pinnedNodeIds.has(u);
    const descCount = subCounts[u] ?? 0;

    if (mode === 'pinned' && !isPinned) continue;
    if (mode === 'major-clades' && !isPinned && descCount < minMajorTips) continue;

    const filtered = filterBranchMutations(
      rawMuts,
      filterMode,
      synapomorphiesOnly,
      hasGff3Features,
      alignmentAlphabet
    );
    if (filtered.length === 0) continue;

    list.push({
      nodeIndex: u,
      descendantTipCount: descCount,
      isPinned,
      color: getBranchColor(u),
      mutations: filtered,
    });
  }

  list.sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    if (spotlightActive && spotlightBranchSet) {
      const aSpot = spotlightBranchSet.has(a.nodeIndex);
      const bSpot = spotlightBranchSet.has(b.nodeIndex);
      if (aSpot !== bSpot) return aSpot ? -1 : 1;
    }
    if (b.descendantTipCount !== a.descendantTipCount) return b.descendantTipCount - a.descendantTipCount;
    if (b.mutations.length !== a.mutations.length) return b.mutations.length - a.mutations.length;
    return a.nodeIndex - b.nodeIndex;
  });

  return list;
}

export interface BranchMutationPillLayoutResult {
  readonly nodes: SceneNode[];
  readonly visibleTexts: string[];
  readonly displayedMutations: DisplayedMutationRecord[];
  readonly placedPillCount: number;
}

/**
 * Deterministically lay out crisp inline branch mutation pills above qualifying internal branch midpoints
 * with strict collision avoidance against branches, node supports, HPD bars, tip labels, and other pills.
 */
export function layoutBranchMutationPills(params: {
  readonly tree: PhyloTree;
  readonly candidates: readonly QualifyingBranchMutations[];
  readonly nodeX: Float64Array;
  readonly nodeY: Float64Array;
  readonly branchGeometry: BranchGeometryStyle;
  readonly maxPerBranch: number;
  readonly bounds: BBox;
  readonly hardObstacles: readonly BBox[];
  readonly branchSegments: readonly BranchSegmentObstacle[];
  readonly spotlightActive?: boolean;
  readonly spotlightBranchSet?: ReadonlySet<number>;
}): BranchMutationPillLayoutResult {
  const {
    tree,
    candidates,
    nodeX,
    nodeY,
    branchGeometry,
    maxPerBranch,
    bounds,
    hardObstacles,
    branchSegments,
    spotlightActive,
    spotlightBranchSet,
  } = params;

  const nodes: SceneNode[] = [];
  const visibleTexts: string[] = [];
  const displayedMutations: DisplayedMutationRecord[] = [];
  const placedBoxes: BBox[] = [];

  if (candidates.length === 0) {
    return { nodes, visibleTexts, displayedMutations, placedPillCount: 0 };
  }

  const fontSize = 4.5;
  const metric = measureTextPt('Ag', fontSize, 'bold');
  const padX = 2.0;
  const padY = 0.9;
  const pillH = metric.ascent + metric.descent + padY * 2;
  const chipGap = 1.4;
  const baseCap = Math.max(1, Math.min(6, Math.round(maxPerBranch)));

  const isSlotFree = (box: BBox, hostNode: number, parentNode: number): boolean => {
    if (
      box.minX < bounds.minX + 0.5 ||
      box.maxX > bounds.maxX - 0.5 ||
      box.minY < bounds.minY + 0.5 ||
      box.maxY > bounds.maxY - 0.5
    ) {
      return false;
    }
    for (let i = 0; i < placedBoxes.length; i++) {
      if (boxesOverlapPad(box, placedBoxes[i]!, 1.0)) return false;
    }
    for (let i = 0; i < hardObstacles.length; i++) {
      if (boxesOverlapPad(box, hardObstacles[i]!, 1.0)) return false;
    }
    for (let i = 0; i < branchSegments.length; i++) {
      const seg = branchSegments[i]!;
      if (seg.nodeIndex === hostNode || seg.nodeIndex === parentNode) continue;
      if (segmentIntersectsRect(seg, box, 0.7)) return false;
    }
    return true;
  };

  let placedPillCount = 0;

  for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
    const cand = candidates[cIdx]!;
    const u = cand.nodeIndex;
    const p = tree.parent[u]!;
    if (p < 0) continue;

    const px = nodeX[p]!;
    const py = nodeY[p]!;
    const ux = nodeX[u]!;
    const uy = nodeY[u]!;

    // Compute exact branch anchor midpoint depending on geometry style
    let anchorX = 0.5 * (px + ux);
    let anchorY = uy;
    if (branchGeometry === 'slanted') {
      anchorX = 0.5 * (px + ux);
      anchorY = 0.5 * (py + uy);
    } else if (branchGeometry === 'curved') {
      const dx = ux - px;
      const dy = uy - py;
      const bendX = dx > 0 ? Math.min(dx * 0.48, Math.max(2.5, Math.abs(dy) * 0.55)) : 0;
      const c1x = px + bendX * 0.15;
      const c1y = py + dy * 0.72;
      const c2x = px + bendX;
      const c2y = uy;
      const t = 0.62;
      const mt = 1 - t;
      anchorX = mt * mt * mt * px + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * ux;
      anchorY = mt * mt * mt * py + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * uy;
    }

    const dimmed = Boolean(spotlightActive && spotlightBranchSet && !spotlightBranchSet.has(u));
    const maxTryCount = Math.min(baseCap, cand.mutations.length);

    let chosenPlacement: {
      x: number;
      y: number;
      totalW: number;
      chips: Array<{ text: string; width: number; isOverflow: boolean; item?: FilteredMutationItem }>;
      needsTick: boolean;
    } | null = null;

    // Try from full requested count down to 1 chip + "+N more" so major clades always find a crisp non-colliding fit
    for (let take = maxTryCount; take >= 1 && !chosenPlacement; take--) {
      const chips: Array<{ text: string; width: number; isOverflow: boolean; item?: FilteredMutationItem }> = [];
      for (let k = 0; k < take; k++) {
        const item = cand.mutations[k]!;
        const tw = measureTextPt(item.label, fontSize, 'bold').width;
        chips.push({ text: item.label, width: tw + padX * 2, isOverflow: false, item });
      }
      const overflow = cand.mutations.length - take;
      if (overflow > 0) {
        const moreText = `+${overflow} more`;
        const mw = measureTextPt(moreText, fontSize, 'normal').width;
        chips.push({ text: moreText, width: mw + padX * 2, isOverflow: true });
      }

      const totalW =
        chips.reduce((acc, ch) => acc + ch.width, 0) + Math.max(0, chips.length - 1) * chipGap;

      const clampX = (rawX: number) =>
        Math.max(bounds.minX + 0.8, Math.min(bounds.maxX - totalW - 0.8, rawX));

      const candidateSlots: Array<{ x: number; y: number; needsTick: boolean }> = [
        // 1. Cleanly centered directly above branch midpoint
        { x: clampX(anchorX - totalW / 2), y: anchorY - pillH - 1.7, needsTick: false },
        // 2. Right-aligned above branch endpoint (avoids parent vertical stem)
        { x: clampX(ux - totalW - 1.5), y: anchorY - pillH - 1.7, needsTick: false },
        // 3. Left-aligned just right of parent vertical stem
        { x: clampX(px + 2.0), y: anchorY - pillH - 1.7, needsTick: false },
        // 4. Directly below branch midpoint
        { x: clampX(anchorX - totalW / 2), y: anchorY + 1.8, needsTick: false },
        // 5. Elevated slightly above midpoint with delicate hairline connector
        { x: clampX(anchorX - totalW / 2), y: anchorY - pillH - 5.2, needsTick: true },
        // 6. Shifted slightly right above branch
        { x: clampX(ux + 2.5), y: anchorY - pillH - 1.7, needsTick: true },
        // 7. Shifted slightly below with delicate connector
        { x: clampX(anchorX - totalW / 2), y: anchorY + 5.2, needsTick: true },
      ];

      for (const slot of candidateSlots) {
        const groupBox = makeBBox(slot.x, slot.y, slot.x + totalW, slot.y + pillH);
        if (isSlotFree(groupBox, u, p)) {
          chosenPlacement = {
            x: slot.x,
            y: slot.y,
            totalW,
            chips,
            needsTick: slot.needsTick,
          };
          break;
        }
      }
    }

    if (!chosenPlacement) continue;

    const groupBox = makeBBox(
      chosenPlacement.x,
      chosenPlacement.y,
      chosenPlacement.x + chosenPlacement.totalW,
      chosenPlacement.y + pillH
    );
    placedBoxes.push(groupBox);

    // Optional delicate connector tick when collision avoidance shifted pill slightly off-branch
    if (chosenPlacement.needsTick) {
      const pillCx = Math.max(
        chosenPlacement.x + 2,
        Math.min(chosenPlacement.x + chosenPlacement.totalW - 2, anchorX)
      );
      const isAbove = chosenPlacement.y + pillH < anchorY;
      const tickY1 = isAbove ? chosenPlacement.y + pillH : chosenPlacement.y;
      const tickY2 = isAbove ? anchorY - 0.7 : anchorY + 0.7;
      nodes.push({
        kind: 'line',
        id: `mut-pill-tick-${u}`,
        x1: pillCx,
        y1: tickY1,
        x2: anchorX,
        y2: tickY2,
        stroke: '#94A3B8',
        strokeWidth: 0.35,
        opacity: dimmed ? 0.35 : 0.85,
        bbox: makeBBox(pillCx, tickY1, anchorX, tickY2),
        meta: { role: 'callout-line', nodeIndex: u },
      });
    }

    const accentStroke = cand.color === INK_PRIMARY ? '#64748B' : cand.color;
    let curX = chosenPlacement.x;
    for (let k = 0; k < chosenPlacement.chips.length; k++) {
      const ch = chosenPlacement.chips[k]!;
      const chipBox = makeBBox(curX, chosenPlacement.y, curX + ch.width, chosenPlacement.y + pillH);

      nodes.push({
        kind: 'rect',
        id: `mut-pill-bg-${u}-${k}`,
        x: curX,
        y: chosenPlacement.y,
        width: ch.width,
        height: pillH,
        rx: 1.5,
        fill: ch.isOverflow ? '#F1F5F9' : '#FFFFFF',
        stroke: ch.isOverflow ? '#CBD5E1' : accentStroke,
        strokeWidth: ch.isOverflow ? 0.38 : 0.48,
        opacity: dimmed ? 0.35 : 0.96,
        bbox: chipBox,
        meta: {
          role: 'mutation-pill',
          nodeIndex: u,
          genomeSite: ch.item?.mut.site,
          value: ch.text,
          interactive: true,
        },
      });

      const yBase = chosenPlacement.y + padY + metric.ascent;
      const txtNode = makeSimpleText(
        `mut-pill-txt-${u}-${k}`,
        ch.text,
        curX + ch.width / 2,
        yBase,
        fontSize,
        ch.isOverflow ? 'normal' : 'bold',
        ch.isOverflow ? INK_SECONDARY : INK_TITLE,
        'middle',
        {
          role: 'mutation-pill',
          nodeIndex: u,
          genomeSite: ch.item?.mut.site,
          value: ch.text,
          interactive: true,
        }
      );
      nodes.push({
        ...txtNode,
        opacity: dimmed ? 0.4 : 1,
      });
      visibleTexts.push(ch.text);
      placedPillCount++;

      if (ch.item) {
        displayedMutations.push({
          nodeIndex: u,
          mut: ch.item.mut,
          label: ch.item.label,
          color: cand.color,
          isPinned: cand.isPinned,
          descendantTipCount: cand.descendantTipCount,
        });
      }

      curX += ch.width + chipGap;
    }
  }

  return { nodes, visibleTexts, displayedMutations, placedPillCount };
}

/**
 * Deterministic variable-width 1D PAV non-overlap solver along X.
 * Preserves monotonic left-to-right ordering so connecting leaders NEVER cross!
 */
function resolveHorizontalLollipopLabels(
  anchors: readonly number[],
  widths: readonly number[],
  gap: number,
  minX: number,
  maxX: number
): number[] {
  const k = anchors.length;
  if (k === 0) return [];
  if (k === 1) {
    const hw = widths[0]! / 2;
    return [Math.max(minX + hw, Math.min(maxX - hw, anchors[0]!))];
  }

  // Cumulative minimum left offsets: pos[i] - pos[0] >= offset[i]
  const offset = new Float64Array(k);
  for (let i = 1; i < k; i++) {
    offset[i] = offset[i - 1]! + 0.5 * (widths[i - 1]! + widths[i]!) + gap;
  }

  const lower = minX + widths[0]! / 2;
  const upper = maxX - widths[k - 1]! / 2 - offset[k - 1]!;
  if (upper < lower) {
    // Fallback proportional distribution if widths barely exceed span
    const span = Math.max(0, maxX - minX - 0.5 * (widths[0]! + widths[k - 1]!));
    return Array.from({ length: k }, (_, i) => lower + (span * offset[i]!) / Math.max(1e-6, offset[k - 1]!));
  }

  const blocks: Array<{ sum: number; count: number; start: number; end: number }> = [];
  for (let i = 0; i < k; i++) {
    const z = anchors[i]! - offset[i]!;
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
      out[i] = w + offset[i]!;
    }
  }
  return out;
}

function niceGenomeStep(range: number, targetTicks: number): number {
  if (range <= 0 || !Number.isFinite(range)) return 1000;
  const rough = range / Math.max(1, targetTicks);
  const exp = Math.floor(Math.log10(rough));
  const frac = rough / Math.pow(10, exp);
  const niceFrac = frac <= 1.2 ? 1 : frac <= 2.5 ? 2 : frac <= 6 ? 5 : 10;
  return niceFrac * Math.pow(10, exp);
}

function fmtGenomeTick(pos: number, windowLen: number, isProtein = false): string {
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

export interface LollipopStripResult {
  readonly nodes: SceneNode[];
  readonly axisNodes: SceneNode[];
  readonly visibleLollipopTexts: string[];
  readonly visibleAxisTexts: string[];
  readonly renderedLollipopCount: number;
}

export interface RecombinationBreakpointPoint {
  readonly site: number;
  readonly endKind: "5'" | "3'" | 'point';
  readonly intervalIndex: number;
  readonly rec: RecombinationInterval;
}

/**
 * Extract exact 5' (start) and 3' (end) breakpoint coordinates from recombination intervals
 * falling within [winStart1, winEnd1]. Point-only events (start === end) emit a single point.
 */
export function extractRecombinationBreakpoints(
  recombination: readonly RecombinationInterval[],
  winStart1: number,
  winEnd1: number
): RecombinationBreakpointPoint[] {
  const pts: RecombinationBreakpointPoint[] = [];
  for (let i = 0; i < recombination.length; i++) {
    const rec = recombination[i]!;
    if (rec.start >= winStart1 && rec.start <= winEnd1) {
      pts.push({
        site: rec.start,
        endKind: rec.start === rec.end ? 'point' : "5'",
        intervalIndex: i,
        rec,
      });
    }
    if (rec.end !== rec.start && rec.end >= winStart1 && rec.end <= winEnd1) {
      pts.push({
        site: rec.end,
        endKind: "3'",
        intervalIndex: i,
        rec,
      });
    }
  }
  return pts;
}

/**
 * Compute maximum simultaneous overlap depth across recombination intervals.
 * Used by UI hints to suggest Dots or Density when intervals overlap heavily.
 */
export function computeMaxRecombinationOverlap(
  recombination: readonly RecombinationInterval[]
): number {
  if (recombination.length <= 1) return recombination.length;
  const events: Array<{ coord: number; delta: number }> = [];
  for (let i = 0; i < recombination.length; i++) {
    const r = recombination[i]!;
    const lo = Math.min(r.start, r.end);
    const hi = Math.max(r.start, r.end);
    events.push({ coord: lo, delta: 1 });
    events.push({ coord: hi + 1, delta: -1 });
  }
  events.sort((a, b) => a.coord - b.coord || a.delta - b.delta);
  let cur = 0;
  let maxDepth = 0;
  for (let i = 0; i < events.length; i++) {
    cur += events[i]!.delta;
    if (cur > maxDepth) maxDepth = cur;
  }
  return maxDepth;
}

/**
 * Print-point height reserved for the recombination band beneath the ORF schematic.
 */
export function getRecombinationBandHeightPt(
  style: RecombinationDisplayStyle = 'intervals',
  context: 'lollipop' | 'snp-header' = 'lollipop'
): number {
  if (style === 'density') return 14.5;
  if (style === 'breakpoints') return 12.0;
  return context === 'snp-header' ? 6.5 : 5.5;
}

/**
 * Emit pure-vector SceneGraph primitives for the recombination band beneath the ORF schematic:
 * - 'intervals': Filled horizontal [start, end] span bars
 * - 'breakpoints': Beeswarm-stacked breakpoint dots with hairline stems to exact genomic sites
 * - 'density': Smooth Gaussian kernel breakpoint density curve + discrete breakpoint rug ticks
 */
export function appendRecombinationTrackNodes(params: {
  readonly nodes: SceneNode[];
  readonly recombination: readonly RecombinationInterval[];
  readonly style: RecombinationDisplayStyle;
  readonly stripMinX: number;
  readonly stripMaxX: number;
  readonly recombY: number;
  readonly recombH: number;
  readonly winStart1: number;
  readonly winEnd1: number;
  readonly mapX: (coord1: number) => number;
  readonly idPrefix: string;
  readonly showIntervalLabels?: boolean;
}): void {
  const {
    nodes,
    recombination,
    style,
    stripMinX,
    stripMaxX,
    recombY,
    recombH,
    winStart1,
    winEnd1,
    mapX,
    idPrefix,
    showIntervalLabels = false,
  } = params;

  const stripW = Math.max(1, stripMaxX - stripMinX);

  if (style === 'intervals') {
    const midY = recombY + recombH / 2;
    nodes.push({
      kind: 'line',
      id: `${idPrefix}-axis`,
      x1: stripMinX,
      y1: midY,
      x2: stripMaxX,
      y2: midY,
      stroke: '#CBD5E1',
      strokeWidth: showIntervalLabels ? 0.45 : 0.4,
      bbox: makeBBox(stripMinX, midY, stripMaxX, midY),
      meta: { role: 'recomb-bar' },
    });

    const placedRecLbls: BBox[] = [];
    const recFontPt = 4.8;
    for (let i = 0; i < recombination.length; i++) {
      const rec = recombination[i]!;
      if (rec.end < winStart1 || rec.start > winEnd1) continue;
      const x1 = Math.max(stripMinX, mapX(Math.max(winStart1, rec.start)));
      const x2 = Math.min(stripMaxX, mapX(Math.min(winEnd1, rec.end) + 1));
      const w = Math.max(2, x2 - x1);
      nodes.push({
        kind: 'rect',
        id: `${idPrefix}-${i}`,
        x: x1,
        y: recombY,
        width: w,
        height: recombH,
        rx: 0.8,
        fill: '#FCA5A5',
        stroke: RECOMB_COLOR,
        strokeWidth: showIntervalLabels ? 0.45 : 0.4,
        bbox: makeBBox(x1, recombY, x1 + w, recombY + recombH),
        meta: { role: 'recomb-bar', featureId: rec.id, value: rec.label ?? rec.id, interactive: true },
      });

      if (showIntervalLabels) {
        const fullTag = rec.recombinant ? `${rec.recombinant}` : rec.id;
        const fullW = measureTextPt(fullTag, recFontPt, 'bold').width;
        const shortTag = `R${i + 1}`;
        const shortW = measureTextPt(shortTag, recFontPt, 'bold').width;
        const chosenTag = fullW + 2 <= w ? fullTag : shortW + 1.5 <= w ? shortTag : '';
        if (chosenTag) {
          const tm = measureTextPt(chosenTag, recFontPt, 'bold');
          const lbl = makeSimpleText(
            `${idPrefix}-lbl-${i}`,
            chosenTag,
            x1 + w / 2,
            recombY + recombH / 2 + (tm.ascent - tm.descent) * 0.36,
            recFontPt,
            'bold',
            '#991B1B',
            'middle',
            { role: 'recomb-bar', featureId: rec.id }
          );
          if (!placedRecLbls.some((b) => boxesOverlapPad(b, lbl.bbox, 0.6))) {
            placedRecLbls.push(lbl.bbox);
            nodes.push(lbl);
          }
        }
      }
    }
    return;
  }

  const breakpoints = extractRecombinationBreakpoints(recombination, winStart1, winEnd1);

  if (style === 'breakpoints') {
    const baseY = recombY + recombH - 1.3;
    nodes.push({
      kind: 'line',
      id: `${idPrefix}-bp-axis`,
      x1: stripMinX,
      y1: baseY,
      x2: stripMaxX,
      y2: baseY,
      stroke: '#CBD5E1',
      strokeWidth: 0.45,
      bbox: makeBBox(stripMinX, baseY, stripMaxX, baseY),
      meta: { role: 'recomb-bar' },
    });

    const r = 1.35;
    const minSepX = r * 2.15;
    const maxLanes = 4;
    const laneStepY = Math.min(2.55, Math.max(1.9, (recombH - 3.2) / maxLanes));
    const laneLastX = new Array<number>(maxLanes).fill(-Infinity);

    const sorted = breakpoints
      .map((bp, idx) => ({
        bp,
        idx,
        x: Math.max(stripMinX + r, Math.min(stripMaxX - r, mapX(bp.site))),
      }))
      .sort((a, b) => a.x - b.x || a.bp.site - b.bp.site || a.idx - b.idx);

    // Emit faint hairline stems first so crisp white-rimmed breakpoint dots paint cleanly on top
    const placements: Array<{
      readonly bp: RecombinationBreakpointPoint;
      readonly idx: number;
      readonly x: number;
      readonly cy: number;
      readonly overflowed: boolean;
    }> = [];

    for (let i = 0; i < sorted.length; i++) {
      const item = sorted[i]!;
      let chosenLane = -1;
      for (let l = 0; l < maxLanes; l++) {
        if (item.x - laneLastX[l]! >= minSepX) {
          chosenLane = l;
          break;
        }
      }
      let overflowed = false;
      if (chosenLane === -1) {
        overflowed = true;
        // Pick lane with oldest lastX so dense identical coordinates stay strictly inside band
        let bestLane = 0;
        for (let l = 1; l < maxLanes; l++) {
          if (laneLastX[l]! < laneLastX[bestLane]!) bestLane = l;
        }
        chosenLane = bestLane;
      }
      laneLastX[chosenLane] = item.x;
      const cy = Math.max(recombY + r + 0.2, baseY - 1.75 - chosenLane * laneStepY);
      placements.push({ bp: item.bp, idx: item.idx, x: item.x, cy, overflowed });
    }

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      nodes.push({
        kind: 'line',
        id: `${idPrefix}-bp-stem-${i}`,
        x1: p.x,
        y1: baseY,
        x2: p.x,
        y2: p.cy + r * 0.7,
        stroke: '#FCA5A5',
        strokeWidth: 0.35,
        opacity: 0.72,
        bbox: makeBBox(p.x, p.cy + r * 0.7, p.x, baseY),
        meta: { role: 'recomb-bar', featureId: p.bp.rec.id, genomeSite: p.bp.site },
      });
    }

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      const baseTag = p.bp.rec.label ?? p.bp.rec.recombinant ?? p.bp.rec.id;
      const endTag = p.bp.endKind === 'point' ? 'breakpoint' : `${p.bp.endKind} breakpoint`;
      nodes.push({
        kind: 'circle',
        id: `${idPrefix}-bp-dot-${i}`,
        cx: p.x,
        cy: p.cy,
        r,
        fill: RECOMB_COLOR,
        stroke: '#FFFFFF',
        strokeWidth: 0.4,
        opacity: p.overflowed ? 0.75 : 0.94,
        bbox: makeBBox(p.x - r, p.cy - r, p.x + r, p.cy + r),
        meta: {
          role: 'recomb-bar',
          featureId: p.bp.rec.id,
          genomeSite: p.bp.site,
          value: `${baseTag} (${endTag})`,
          interactive: true,
        },
      });
    }
    return;
  }

  // style === 'density': Smooth Gaussian kernel density curve + discrete breakpoint rug ticks
  const rugH = 2.5;
  const curveBaseY = recombY + recombH - rugH - 0.5;
  const curveTopY = recombY + 0.9;
  const curveMaxH = Math.max(3, curveBaseY - curveTopY);

  nodes.push({
    kind: 'line',
    id: `${idPrefix}-dens-axis`,
    x1: stripMinX,
    y1: curveBaseY,
    x2: stripMaxX,
    y2: curveBaseY,
    stroke: '#CBD5E1',
    strokeWidth: 0.45,
    bbox: makeBBox(stripMinX, curveBaseY, stripMaxX, curveBaseY),
    meta: { role: 'recomb-bar' },
  });

  if (breakpoints.length === 0) return;

  const winSpan = Math.max(1, winEnd1 - winStart1);
  const sigmaBp = Math.max(20, winSpan * 0.016);
  const invTwoSigSq = 1 / (2 * sigmaBp * sigmaBp);
  const sampleCount = Math.max(64, Math.min(180, Math.round(stripW * 0.65)));

  const xs = new Float64Array(sampleCount);
  const vals = new Float64Array(sampleCount);
  let maxVal = 0;

  for (let s = 0; s < sampleCount; s++) {
    const frac = sampleCount === 1 ? 0 : s / (sampleCount - 1);
    const coord = winStart1 + frac * winSpan;
    xs[s] = stripMinX + frac * stripW;
    let sum = 0;
    for (let j = 0; j < breakpoints.length; j++) {
      const diff = coord - breakpoints[j]!.site;
      const z = diff * diff * invTwoSigSq;
      if (z < 18) sum += Math.exp(-z);
    }
    vals[s] = sum;
    if (sum > maxVal) maxVal = sum;
  }

  if (maxVal > 1e-9) {
    const fmt = (n: number) => n.toFixed(2);
    const curveSegs: string[] = [];
    for (let s = 0; s < sampleCount; s++) {
      const y = curveBaseY - (vals[s]! / maxVal) * curveMaxH;
      curveSegs.push(`${s === 0 ? 'M' : 'L'} ${fmt(xs[s]!)} ${fmt(y)}`);
    }
    const lineD = curveSegs.join(' ');
    const areaD = `M ${fmt(xs[0]!)} ${fmt(curveBaseY)} ${curveSegs.join(' ').replace(/^M/, 'L')} L ${fmt(xs[sampleCount - 1]!)} ${fmt(curveBaseY)} Z`;
    const curveBBox = makeBBox(stripMinX, curveTopY, stripMaxX, curveBaseY);

    // Emit translucent area fill and crisp solid stroke as separate Path nodes for 100% Canvas/SVG/PDFKit parity
    nodes.push({
      kind: 'path',
      id: `${idPrefix}-dens-area`,
      d: areaD,
      fill: RECOMB_COLOR,
      opacity: 0.22,
      bbox: curveBBox,
      meta: {
        role: 'recomb-bar',
        value: `Breakpoint density (${recombination.length} events, ${breakpoints.length} breakpoints)`,
        interactive: true,
      },
    });
    nodes.push({
      kind: 'path',
      id: `${idPrefix}-dens-curve`,
      d: lineD,
      stroke: RECOMB_COLOR,
      strokeWidth: 0.85,
      lineJoin: 'round',
      lineCap: 'round',
      opacity: 0.95,
      bbox: curveBBox,
      meta: { role: 'recomb-bar' },
    });
  }

  // Discrete breakpoint rug ticks underneath baseline so exact sites stay pinpoint-readable
  for (let i = 0; i < breakpoints.length; i++) {
    const bp = breakpoints[i]!;
    const x = Math.max(stripMinX + 0.5, Math.min(stripMaxX - 0.5, mapX(bp.site)));
    const baseTag = bp.rec.label ?? bp.rec.recombinant ?? bp.rec.id;
    const endTag = bp.endKind === 'point' ? 'breakpoint' : `${bp.endKind} breakpoint`;
    nodes.push({
      kind: 'line',
      id: `${idPrefix}-dens-rug-${i}`,
      x1: x,
      y1: curveBaseY,
      x2: x,
      y2: curveBaseY + rugH,
      stroke: '#B91C1C',
      strokeWidth: 0.55,
      opacity: 0.72,
      bbox: makeBBox(x - 0.5, curveBaseY, x + 0.5, curveBaseY + rugH),
      meta: {
        role: 'recomb-bar',
        featureId: bp.rec.id,
        genomeSite: bp.site,
        value: `${baseTag} (${endTag})`,
        interactive: true,
      },
    });
  }
}

/**
 * Compute recommended height (in print pt) for the Genome / Protein Lollipop Strip.
 * Reserves crisp vertical breathing room for up to 3 staggered label tiers so clustered
 * hotspots (e.g. multiple substitutions inside one ORF) stay directly above their true sites.
 */
export function estimateLollipopStripHeight(
  showRecombination: boolean,
  recombinationStyle: RecombinationDisplayStyle = 'intervals'
): number {
  if (!showRecombination) return 76;
  if (recombinationStyle === 'density') return 94;
  if (recombinationStyle === 'breakpoints') return 91;
  return 84;
}

/**
 * Render the compact horizontal Genome / Protein Lollipop Strip (flat GFF3 ORF or protein
 * domain schematic + stem-and-dot lollipops + multi-tier collision-free labels + coordinate axis).
 */
export function layoutGenomeLollipopStrip(params: {
  readonly region: BBox;
  readonly alignment?: AlignmentData | null;
  readonly features: readonly GenomeFeature[];
  readonly recombination?: readonly RecombinationInterval[];
  readonly showRecombination: boolean;
  readonly recombinationStyle?: RecombinationDisplayStyle;
  readonly genomeWindow?: readonly [number, number] | null;
  readonly mutations: readonly DisplayedMutationRecord[];
  readonly palSpec: EditorialPaletteSpec;
  readonly filterLabel: string;
  readonly referenceTipName?: string | null;
}): LollipopStripResult {
  const {
    region,
    alignment,
    features,
    recombination,
    showRecombination,
    recombinationStyle = 'intervals',
    genomeWindow,
    mutations,
    palSpec,
    filterLabel,
    referenceTipName,
  } = params;

  const nodes: SceneNode[] = [];
  const axisNodes: SceneNode[] = [];
  const visibleLollipopTexts: string[] = [];
  const visibleAxisTexts: string[] = [];

  const isProtein = alignment?.alphabet === 'aa';
  const maxFeatEnd = features.reduce((acc, f) => Math.max(acc, f.end), 0);
  const genomeLen = Math.max(1, alignment?.length ?? maxFeatEnd);
  const rawWin = genomeWindow ?? [1, genomeLen];
  const winStart1 = Math.max(1, Math.min(genomeLen, Math.floor(rawWin[0])));
  const winEnd1 = Math.max(winStart1, Math.min(genomeLen, Math.floor(rawWin[1])));
  const winLen = Math.max(1, winEnd1 - winStart1 + 1);

  const stripMinX = region.minX;
  const stripMaxX = region.maxX;
  const stripW = Math.max(40, stripMaxX - stripMinX);
  const mapX = (pos1: number): number =>
    stripMinX + ((pos1 - winStart1) / Math.max(1, winLen)) * stripW;

  // Deduplicate mutations in genome window by (site, label), keeping highest-priority branch record
  const dedupMap = new Map<string, DisplayedMutationRecord>();
  for (const rec of mutations) {
    if (rec.mut.site < winStart1 || rec.mut.site > winEnd1) continue;
    const key = `${rec.mut.site}:${rec.label}`;
    const prev = dedupMap.get(key);
    if (
      !prev ||
      (rec.isPinned && !prev.isPinned) ||
      (rec.isPinned === prev.isPinned && rec.descendantTipCount > prev.descendantTipCount)
    ) {
      dedupMap.set(key, rec);
    }
  }
  const activeMuts = Array.from(dedupMap.values()).sort((a, b) => a.mut.site - b.mut.site);

  // Build gene-color lookup fallback when branches are uniform dark slate
  const geneColorByName = new Map<string, string>();
  const catSet = palSpec.categoricalSets[0]!;
  for (let i = 0; i < features.length; i++) {
    geneColorByName.set(features[i]!.name, catSet[i % catSet.length]!);
  }
  const resolveLollipopColor = (rec: DisplayedMutationRecord): string => {
    if (rec.color && rec.color !== INK_PRIMARY && rec.color !== '#CBD5E1') {
      return rec.color;
    }
    if (rec.mut.gene && geneColorByName.has(rec.mut.gene)) {
      return geneColorByName.get(rec.mut.gene)!;
    }
    return palSpec.accent;
  };

  // Vertical bands anchored bottom-up inside region so axis never overflows region.maxY
  const topY = region.minY;
  const hasRecombBand = Boolean(!isProtein && showRecombination && recombination && recombination.length > 0);
  const titleFontPt = 5.5;
  const titleMetric = measureTextPt('Ag', titleFontPt, 'bold');
  const titleBaseY = topY + titleMetric.ascent + 0.5;
  const headerBottomY = titleBaseY + titleMetric.descent + 1.5;

  // 1. Subtle editorial strip header
  const stripTitle = isProtein ? 'Protein Substitutions' : 'Genome Mutations';
  const refSuffix = referenceTipName ? ` · ref: ${referenceTipName}` : '';
  const summaryRight = `${fmtGenomeTick(winStart1 === 1 ? 0 : winStart1, winLen, isProtein)}–${fmtGenomeTick(winEnd1, winLen, isProtein)} · ${activeMuts.length} ${filterLabel}${refSuffix}`;
  const titleNode = makeSimpleText(
    'lollipop-strip-title',
    stripTitle,
    stripMinX,
    titleBaseY,
    titleFontPt,
    'bold',
    INK_TITLE,
    'start',
    { role: 'genome-orf' }
  );
  nodes.push(titleNode);
  visibleAxisTexts.push(stripTitle);

  const rightAvail = Math.max(0, stripW - titleNode.measuredWidth - 8);
  if (rightAvail >= 30) {
    const fittedSub = fitTextToWidth(summaryRight, rightAvail, 5.0, 'normal');
    if (fittedSub.text) {
      nodes.push(
        makeSimpleText(
          'lollipop-strip-sub',
          fittedSub.text,
          stripMaxX,
          titleBaseY,
          5.0,
          'normal',
          INK_MUTED,
          'end',
          { role: 'genome-orf' }
        )
      );
      visibleAxisTexts.push(fittedSub.text);
    }
  }

  // Bottom-up vertical geometry
  const axisFontPt = 5.0;
  const axisMetric = measureTextPt('0', axisFontPt, 'normal');
  const axisY = region.maxY - (axisMetric.ascent + axisMetric.descent + 3.2);
  const recombH = getRecombinationBandHeightPt(recombinationStyle, 'lollipop');
  const recombY = axisY - 3.0 - recombH;
  const orfH = 11.0;
  const orfTopY = (hasRecombBand ? recombY - 2.5 : axisY - 3.0) - orfH;
  const orfMidY = orfTopY + orfH / 2;
  const dotYLow = orfTopY - 5.6;
  const dotYHigh = orfTopY - 9.4;

  const labelFontPt = 4.6;
  const lblMetric = measureTextPt('Ag', labelFontPt, 'bold');
  const tierStepY = Math.max(8.6, lblMetric.lineHeight + 3.1);
  const tier0BaseY = dotYHigh - 5.2;
  const availTierSpan = Math.max(0, tier0BaseY - lblMetric.ascent - headerBottomY);
  const maxTiers = Math.max(1, Math.min(3, 1 + Math.floor(availTierSpan / tierStepY)));

  // 2. Flat GFF3 ORF schematic (or clean protein alignment backbone bar)
  nodes.push({
    kind: 'line',
    id: 'lollipop-genome-backbone',
    x1: stripMinX,
    y1: orfMidY,
    x2: stripMaxX,
    y2: orfMidY,
    stroke: INK_MUTED,
    strokeWidth: 0.6,
    bbox: makeBBox(stripMinX, orfMidY, stripMaxX, orfMidY),
    meta: { role: 'genome-orf' },
  });

  if (isProtein && features.length === 0) {
    // Sleek full-span protein domain bar so protein lollipops sit on a crisp editorial anchor
    const boxH = orfH - 2.0;
    const yOff = orfMidY - boxH / 2;
    nodes.push({
      kind: 'rect',
      id: 'lollipop-protein-bar',
      x: stripMinX,
      y: yOff,
      width: stripW,
      height: boxH,
      rx: 1.0,
      fill: palSpec.orfFills[0] ?? '#DCE7EE',
      stroke: palSpec.orfStroke,
      strokeWidth: 0.4,
      bbox: makeBBox(stripMinX, yOff, stripMaxX, yOff + boxH),
      meta: { role: 'genome-orf', value: `Protein (${genomeLen} aa)` },
    });
    const protLbl = `Protein Alignment (${genomeLen.toLocaleString('en-US')} aa)`;
    const pm = measureTextPt(protLbl, 5.2, 'normal');
    if (pm.width + 8 <= stripW) {
      nodes.push(
        makeSimpleText(
          'lollipop-protein-lbl',
          protLbl,
          stripMinX + stripW / 2,
          yOff + boxH / 2 + (pm.ascent - pm.descent) * 0.36,
          5.2,
          'normal',
          INK_PRIMARY,
          'middle',
          { role: 'genome-orf' }
        )
      );
    }
  } else {
    const placedOrfLblBoxes: BBox[] = [];
    const orfFontPt = 5.5;
    let prevEndCoord = -1;
    let laneFlip = false;
    for (let i = 0; i < features.length; i++) {
      const f = features[i]!;
      if (f.end < winStart1 || f.start > winEnd1) continue;
      const x1 = Math.max(stripMinX, mapX(Math.max(winStart1, f.start)));
      const x2 = Math.min(stripMaxX, mapX(Math.min(winEnd1, f.end) + 1));
      const w = Math.max(1.2, x2 - x1);

      const overlapsPrev = prevEndCoord >= 0 && f.start <= prevEndCoord;
      if (overlapsPrev) laneFlip = !laneFlip;
      else laneFlip = false;
      prevEndCoord = Math.max(prevEndCoord, f.end);

      const boxH = overlapsPrev ? orfH - 2.6 : orfH - 1.6;
      const yOff = overlapsPrev ? (laneFlip ? orfTopY + 2.4 : orfTopY) : orfMidY - boxH / 2;

      nodes.push({
        kind: 'rect',
        id: `lollipop-orf-box-${i}`,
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
        const lbl = makeSimpleText(
          `lollipop-orf-lbl-${i}`,
          f.name,
          x1 + w / 2,
          yOff + boxH / 2 + (om.ascent - om.descent) * 0.36,
          orfFontPt,
          'normal',
          INK_PRIMARY,
          'middle',
          { role: 'genome-orf', featureId: f.id, value: f.name, interactive: true }
        );
        if (!placedOrfLblBoxes.some((b) => boxesOverlapPad(b, lbl.bbox, 0.8))) {
          placedOrfLblBoxes.push(lbl.bbox);
          nodes.push(lbl);
        }
      }
    }
  }

  // Optional recombination band (Intervals / Breakpoint Dots / Breakpoint Density + Rug)
  if (hasRecombBand && recombination) {
    appendRecombinationTrackNodes({
      nodes,
      recombination,
      style: recombinationStyle,
      stripMinX,
      stripMaxX,
      recombY,
      recombH,
      winStart1,
      winEnd1,
      mapX,
      idPrefix: 'lollipop-recomb',
      showIntervalLabels: false,
    });
  }

  // 3. Stems + Dots for ALL active mutations (staggered slightly across 2 dot heights if close in X)
  const dotR = 2.05;
  const lollipopCoords: Array<{ rec: DisplayedMutationRecord; x: number; dotY: number; color: string }> = [];
  let lastHighX = -Infinity;
  let lastLowX = -Infinity;

  for (let i = 0; i < activeMuts.length; i++) {
    const rec = activeMuts[i]!;
    const x = Math.max(stripMinX + dotR, Math.min(stripMaxX - dotR, mapX(rec.mut.site)));
    const color = resolveLollipopColor(rec);

    // Pick height tier to keep neighboring dots visually clean
    let dotY = dotYHigh;
    if (x - lastHighX < dotR * 2.4 && x - lastLowX >= dotR * 2.4) {
      dotY = dotYLow;
      lastLowX = x;
    } else {
      dotY = dotYHigh;
      lastHighX = x;
    }
    lollipopCoords.push({ rec, x, dotY, color });

    // Stem line from ORF top up to lollipop head
    nodes.push({
      kind: 'line',
      id: `lollipop-stem-${i}`,
      x1: x,
      y1: orfTopY,
      x2: x,
      y2: dotY + dotR * 0.7,
      stroke: color,
      strokeWidth: 0.65,
      bbox: makeBBox(x, dotY, x, orfTopY),
      meta: {
        role: 'lollipop-stem',
        nodeIndex: rec.nodeIndex,
        genomeSite: rec.mut.site,
        value: rec.label,
        interactive: true,
      },
    });
  }

  // Emit dots after stems so white halos cleanly overlay stem tips
  for (let i = 0; i < lollipopCoords.length; i++) {
    const lc = lollipopCoords[i]!;
    nodes.push({
      kind: 'circle',
      id: `lollipop-dot-${i}`,
      cx: lc.x,
      cy: lc.dotY,
      r: dotR,
      fill: lc.color,
      stroke: '#FFFFFF',
      strokeWidth: 0.5,
      bbox: makeBBox(lc.x - dotR, lc.dotY - dotR, lc.x + dotR, lc.dotY + dotR),
      meta: {
        role: 'lollipop-dot',
        nodeIndex: lc.rec.nodeIndex,
        genomeSite: lc.rec.mut.site,
        value: lc.rec.label,
        interactive: true,
      },
    });
  }

  // 4. Multi-tier clustered non-overlapping mutation labels above lollipops!
  //    Distributes dense hotspots across 2–3 vertical stagger tiers so labels stay anchored
  //    directly over their true ORF coordinates instead of drifting horizontally across genes.
  if (lollipopCoords.length > 0) {
    const labelGap = 3.0;
    const ranked = lollipopCoords.map((lc, idx) => ({
      lc,
      idx,
      width: measureTextPt(lc.rec.label, labelFontPt, 'bold').width,
    }));
    ranked.sort((a, b) => {
      if (a.lc.rec.isPinned !== b.lc.rec.isPinned) return a.lc.rec.isPinned ? -1 : 1;
      if (b.lc.rec.descendantTipCount !== a.lc.rec.descendantTipCount) {
        return b.lc.rec.descendantTipCount - a.lc.rec.descendantTipCount;
      }
      return a.idx - b.idx;
    });

    // Multi-tier horizontal width capacity allows ~2.7x more labels while keeping every tier uncluttered
    const maxTotalBudgetW = maxTiers * (stripW - 4.0) * 0.92;
    const chosenForLabel: typeof ranked = [];
    let usedW = 0;
    for (const item of ranked) {
      const addW = item.width + labelGap;
      if (usedW + addW <= maxTotalBudgetW) {
        chosenForLabel.push(item);
        usedW += addW;
      }
    }

    // Re-sort left-to-right by exact genome coordinate
    chosenForLabel.sort((a, b) => a.lc.x - b.lc.x || a.idx - b.idx);

    // Greedily assign each label to the lowest tier (0..maxTiers-1) that stays closest to its true x
    const tierBuckets: Array<typeof ranked> = Array.from({ length: maxTiers }, () => []);
    const tierRightEdge = new Float64Array(maxTiers).fill(-Infinity);
    const tierUsedW = new Float64Array(maxTiers);

    for (const item of chosenForLabel) {
      const hw = item.width * 0.5;
      const idealCenter = Math.max(stripMinX + 0.5 + hw, Math.min(stripMaxX - 0.5 - hw, item.lc.x));
      const idealLeft = idealCenter - hw;

      let pickedTier = -1;
      // Pass 1: lowest tier where label fits directly centered at idealCenter with zero horizontal push
      for (let t = 0; t < maxTiers; t++) {
        if (
          idealLeft >= tierRightEdge[t]! + labelGap &&
          tierUsedW[t]! + item.width + (tierBuckets[t]!.length > 0 ? labelGap : 0) <= stripW - 2.0
        ) {
          pickedTier = t;
          break;
        }
      }
      // Pass 2: tier with smallest horizontal push that still fits within stripW
      if (pickedTier < 0) {
        let bestRight = Infinity;
        for (let t = 0; t < maxTiers; t++) {
          const nextW = tierUsedW[t]! + item.width + (tierBuckets[t]!.length > 0 ? labelGap : 0);
          if (nextW <= stripW - 2.0 && tierRightEdge[t]! < bestRight) {
            bestRight = tierRightEdge[t]!;
            pickedTier = t;
          }
        }
      }
      if (pickedTier < 0) continue;

      tierBuckets[pickedTier]!.push(item);
      const placedRight = Math.max(idealCenter + hw, tierRightEdge[pickedTier]! + labelGap + item.width);
      tierRightEdge[pickedTier] = placedRight;
      tierUsedW[pickedTier] =
        tierUsedW[pickedTier]! + item.width + (tierBuckets[pickedTier]!.length > 1 ? labelGap : 0);
    }

    const placedLblBoxes: BBox[] = [];
    const leaderNodes: SceneNode[] = [];
    const labelTextNodes: SceneNode[] = [];

    for (let t = 0; t < maxTiers; t++) {
      const bucket = tierBuckets[t]!;
      if (bucket.length === 0) continue;

      const tierBaseY = tier0BaseY - t * tierStepY;
      const tierBotY = tierBaseY + lblMetric.descent + 0.7;
      const anchors = bucket.map((it) => it.lc.x);
      const widths = bucket.map((it) => it.width);
      const placedXs = resolveHorizontalLollipopLabels(
        anchors,
        widths,
        labelGap,
        stripMinX + 0.5,
        stripMaxX - 0.5
      );

      for (let i = 0; i < bucket.length; i++) {
        const item = bucket[i]!;
        const lx = placedXs[i]!;
        const txtNode = makeSimpleText(
          `lollipop-lbl-${item.idx}`,
          item.lc.rec.label,
          lx,
          tierBaseY,
          labelFontPt,
          'bold',
          INK_TITLE,
          'middle',
          {
            role: 'lollipop-label',
            nodeIndex: item.lc.rec.nodeIndex,
            genomeSite: item.lc.rec.mut.site,
            value: item.lc.rec.label,
            interactive: true,
          }
        );

        if (
          txtNode.bbox.minX < stripMinX - 0.1 ||
          txtNode.bbox.maxX > stripMaxX + 0.1 ||
          txtNode.bbox.minY < headerBottomY - 0.5 ||
          placedLblBoxes.some((b) => boxesOverlapPad(b, txtNode.bbox, 0.7))
        ) {
          continue;
        }
        placedLblBoxes.push(txtNode.bbox);

        // Crisp hairline stem/short-elbow connecting lollipop dot top directly up to its label tier
        const dotTopY = item.lc.dotY - dotR - 0.35;
        const dx = Math.abs(lx - item.lc.x);
        let leaderPath: string;
        if (dx < 0.8) {
          leaderPath = `M ${item.lc.x.toFixed(3)} ${dotTopY.toFixed(3)} L ${item.lc.x.toFixed(3)} ${tierBotY.toFixed(3)}`;
        } else {
          // Keep elbow compact right below the label's own tier so long diagonal webs never form
          const bendY = Math.min(dotTopY - 1.2, tierBotY + 2.4);
          leaderPath = `M ${item.lc.x.toFixed(3)} ${dotTopY.toFixed(3)} L ${item.lc.x.toFixed(3)} ${bendY.toFixed(3)} L ${lx.toFixed(3)} ${(tierBotY + 0.9).toFixed(3)} L ${lx.toFixed(3)} ${tierBotY.toFixed(3)}`;
        }

        leaderNodes.push({
          kind: 'path',
          id: `lollipop-leader-${item.idx}`,
          d: leaderPath,
          stroke: '#94A3B8',
          strokeWidth: 0.35,
          opacity: t === 0 ? 0.85 : 0.65,
          lineCap: 'round',
          lineJoin: 'round',
          bbox: makeBBox(Math.min(lx, item.lc.x), tierBotY, Math.max(lx, item.lc.x), dotTopY),
          meta: { role: 'callout-line', nodeIndex: item.lc.rec.nodeIndex, genomeSite: item.lc.rec.mut.site },
        });

        // Subtle crisp white halo rect behind each label so higher-tier vertical stems break cleanly around text
        const bgPadX = 1.1;
        const bgPadY = 0.45;
        labelTextNodes.push({
          kind: 'rect',
          id: `lollipop-lbl-bg-${item.idx}`,
          x: txtNode.bbox.minX - bgPadX,
          y: txtNode.bbox.minY - bgPadY,
          width: txtNode.measuredWidth + bgPadX * 2,
          height: txtNode.ascent + txtNode.descent + bgPadY * 2,
          rx: 0.8,
          fill: '#FFFFFF',
          opacity: 0.92,
          bbox: makeBBox(
            txtNode.bbox.minX - bgPadX,
            txtNode.bbox.minY - bgPadY,
            txtNode.bbox.maxX + bgPadX,
            txtNode.bbox.maxY + bgPadY
          ),
          meta: { role: 'callout-line', nodeIndex: item.lc.rec.nodeIndex },
        });
        labelTextNodes.push(txtNode);
        visibleLollipopTexts.push(item.lc.rec.label);
      }
    }

    // Paint all leaders first, then crisp white halos + bold labels on top
    nodes.push(...leaderNodes, ...labelTextNodes);
  }

  // 5. Genome / Protein coordinate axis directly underneath ORF / recombination band
  axisNodes.push({
    kind: 'line',
    id: 'lollipop-axis-line',
    x1: stripMinX,
    y1: axisY,
    x2: stripMaxX,
    y2: axisY,
    stroke: AXIS_COLOR,
    strokeWidth: 0.5,
    bbox: makeBBox(stripMinX, axisY, stripMaxX, axisY),
    meta: { role: 'axis-line' },
  });

  const targetTicks = Math.max(3, Math.min(7, Math.floor(stripW / 55)));
  const step = niceGenomeStep(winLen, targetTicks);
  const firstTick = winStart1 === 1 ? 0 : Math.ceil(winStart1 / step) * step;
  let lastTickMaxX = -Infinity;
  let tIdx = 0;

  for (let pos = firstTick; pos <= winEnd1; pos += step) {
    const gx = pos === 0 ? stripMinX : mapX(pos);
    if (gx < stripMinX - 0.1 || gx > stripMaxX + 0.1) continue;
    axisNodes.push({
      kind: 'line',
      id: `lollipop-axis-tick-${tIdx}`,
      x1: gx,
      y1: axisY,
      x2: gx,
      y2: axisY + 2.0,
      stroke: AXIS_COLOR,
      strokeWidth: 0.45,
      bbox: makeBBox(gx, axisY, gx, axisY + 2.0),
      meta: { role: 'axis-line' },
    });

    const lbl = fmtGenomeTick(pos, winLen, isProtein);
    const lm = measureTextPt(lbl, axisFontPt, 'normal');
    let anchor: 'start' | 'middle' | 'end' = 'middle';
    let tx = gx;
    if (gx - lm.width / 2 < stripMinX) {
      anchor = 'start';
      tx = stripMinX;
    } else if (gx + lm.width / 2 > stripMaxX) {
      anchor = 'end';
      tx = stripMaxX;
    }

    const tNode = makeSimpleText(
      `lollipop-axis-lbl-${tIdx++}`,
      lbl,
      tx,
      axisY + 2.0 + lm.ascent + 0.9,
      axisFontPt,
      'normal',
      INK_SECONDARY,
      anchor,
      { role: 'axis-label' }
    );
    if (tNode.bbox.minX >= lastTickMaxX + 3.5) {
      axisNodes.push(tNode);
      visibleAxisTexts.push(lbl);
      lastTickMaxX = tNode.bbox.maxX;
    }
  }

  return {
    nodes,
    axisNodes,
    visibleLollipopTexts,
    visibleAxisTexts,
    renderedLollipopCount: activeMuts.length,
  };
}
