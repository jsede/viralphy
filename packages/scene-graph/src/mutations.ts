/**
 * Inline Branch Mutation Pills & Compact Genome Lollipop Strip layout engines.
 * Pure headless print-point (pt) vector primitives with deterministic collision avoidance
 * and 100% Canvas 2D / SVG 1.1 / PDFKit parity.
 */

import {
  formatCompactRecombEventId,
  getSubtreeTipCounts,
  type AlignmentData,
  type BranchGeometryStyle,
  type BranchMutation,
  type BranchMutationCalloutMode,
  type BranchMutationFilterMode,
  type GenomeFeature,
  type GenomeMutationDisplayStyle,
  type ParsimonyResult,
  type PhyloTree,
  type RecombinationDisplayStyle,
  type RecombinationInterval,
  type RecombinationLabelMode,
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
  readonly includeAllInternal?: boolean;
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
    includeAllInternal = false,
  } = params;

  if (mode === 'off' && !includeAllInternal) return [];

  const subCounts = getSubtreeTipCounts(tree);
  const minMajorTips = tree.tipCount < 20 ? 2 : Math.max(3, Math.ceil(tree.tipCount * 0.03));
  const list: QualifyingBranchMutations[] = [];

  for (const [nidStr, rawMuts] of Object.entries(parsimony.branchMutations)) {
    const u = Number(nidStr);
    if (!Number.isInteger(u) || u < 0 || u >= tree.nodeCount) continue;
    if (tree.isTip[u] || u === tree.rootIndex || !visibleNodeMask[u]) continue;

    const isPinned = pinnedNodeIds.has(u);
    const descCount = subCounts[u] ?? 0;

    if (!includeAllInternal) {
      if (mode === 'pinned' && !isPinned) continue;
      if (mode === 'major-clades' && !isPinned && descCount < minMajorTips) continue;
    }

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

const PRIORITY_SURFACE_GENE_RE =
  /^(s|spike|ha|na|env|gp|g|f|e2|vp1|gp120|he|hn|rbd)$/i;
const PRIORITY_STRUCT_ACC_GENE_RE =
  /^(n|m|e|nucleocapsid|membrane|envelope|matrix|capsid|ns\w*|orf3\w*|orf6\w*|orf7\w*|orf8\w*|orf9\w*|orf10\w*|orfx)$/i;
const PRIORITY_POL_GENE_RE = /^(orf1b|rdrp|pol|pb1|pb2|pa|l|rep)$/i;

/**
 * Priority rank for displaying representative mutations on deep branches / stratified strips:
 * 0 = matches user-selected gene filter; 1 = surface/antigenic structural genes (S, HA, NA, Env...);
 * 2 = structural & accessory ORFs (N, M, E, NS3, ORF3a...); 3 = polymerase/ORF1b; 4 = ORF1a / other.
 */
export function genePriorityRank(gene?: string | null, geneFilter?: string | null): number {
  const g = (gene ?? '').trim();
  if (geneFilter && g.toLowerCase() === geneFilter.trim().toLowerCase()) return 0;
  if (!g) return 4;
  if (PRIORITY_SURFACE_GENE_RE.test(g)) return 1;
  if (PRIORITY_STRUCT_ACC_GENE_RE.test(g)) return 2;
  if (PRIORITY_POL_GENE_RE.test(g)) return 3;
  return 4;
}

/**
 * Select up to `maxTake` representative mutations for an inline branch pill.
 * Preserves verbatim order when `mutations.length <= maxTake` (unless a gene filter reorders),
 * and spreads picks across distinct priority genes / genomic positions on dense deep branches
 * instead of always slicing only the first 1–3 5'-most ORF1a sites.
 */
export function selectRepresentativeBranchMutations(
  mutations: readonly FilteredMutationItem[],
  maxTake: number,
  geneFilter?: string | null
): FilteredMutationItem[] {
  const cap = Math.max(1, maxTake);
  const filteredPool = geneFilter
    ? mutations.filter((it) => (it.mut.gene ?? '').toLowerCase() === geneFilter.toLowerCase())
    : mutations;
  const pool = filteredPool.length > 0 ? filteredPool : mutations;

  if (pool.length <= cap) {
    return [...pool];
  }

  // Group mutations by gene while keeping site order inside each gene
  const byGene = new Map<string, FilteredMutationItem[]>();
  for (let i = 0; i < pool.length; i++) {
    const it = pool[i]!;
    const key = it.mut.gene ?? '__unannotated__';
    let arr = byGene.get(key);
    if (!arr) {
      arr = [];
      byGene.set(key, arr);
    }
    arr.push(it);
  }

  // Sort gene groups by priority rank, then first genomic coordinate
  const geneGroups = Array.from(byGene.entries()).sort(([ga, a], [gb, b]) => {
    const ra = genePriorityRank(ga === '__unannotated__' ? null : ga, geneFilter);
    const rb = genePriorityRank(gb === '__unannotated__' ? null : gb, geneFilter);
    if (ra !== rb) return ra - rb;
    return (a[0]?.mut.site ?? 0) - (b[0]?.mut.site ?? 0);
  });

  // Round-robin across distinct genes first, picking evenly spaced sites inside each gene
  const chosen: FilteredMutationItem[] = [];
  const nextPickIdx = new Int32Array(geneGroups.length);
  let pass = 0;
  while (chosen.length < cap) {
    let addedInPass = false;
    for (let g = 0; g < geneGroups.length && chosen.length < cap; g++) {
      const items = geneGroups[g]![1]!;
      const takenSoFar = nextPickIdx[g]!;
      if (takenSoFar >= items.length) continue;
      // Spread picks across the gene rather than always picking index 0, 1, 2
      const pickSlot =
        takenSoFar === 0
          ? 0
          : Math.min(
              items.length - 1,
              Math.round((takenSoFar * (items.length - 1)) / Math.max(1, Math.min(cap, items.length) - 1))
            );
      const item = items[pickSlot]!;
      if (!chosen.includes(item)) {
        chosen.push(item);
        addedInPass = true;
      } else {
        // Fallback: find first unpicked item in this gene
        const fallback = items.find((x) => !chosen.includes(x));
        if (fallback) {
          chosen.push(fallback);
          addedInPass = true;
        }
      }
      nextPickIdx[g] = takenSoFar + 1;
    }
    pass++;
    if (!addedInPass || pass > cap + 2) break;
  }

  return chosen;
}

/**
 * Compute per-gene mutation counts across all qualifying mutations in 5' -> 3' genomic order.
 */
export function computeGeneMutationCounts(
  mutations: readonly DisplayedMutationRecord[]
): Array<{ readonly gene: string; readonly count: number }> {
  const counts = new Map<string, { count: number; firstSite: number }>();
  for (let i = 0; i < mutations.length; i++) {
    const m = mutations[i]!;
    const gene = (m.mut.gene ?? '').trim();
    if (!gene) continue;
    const prev = counts.get(gene);
    if (!prev) {
      counts.set(gene, { count: 1, firstSite: m.mut.site });
    } else {
      prev.count++;
      if (m.mut.site < prev.firstSite) prev.firstSite = m.mut.site;
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => a[1].firstSite - b[1].firstSite || b[1].count - a[1].count)
    .map(([gene, info]) => ({ gene, count: info.count }));
}

/**
 * Uniformly stratify dense mutations across [winStart1, winEnd1] so lollipop mode NEVER
 * bunches at the 5' start of the genome and hides the remaining genes.
 * User-pinned branch mutations are always retained first; remaining slots round-robin across
 * equal genomic bins prioritizing surface/structural genes and deeper clades.
 */
export function stratifyMutationsAcrossGenome(
  mutations: readonly DisplayedMutationRecord[],
  winStart1: number,
  winEnd1: number,
  maxCount = 28,
  geneFilter?: string | null
): DisplayedMutationRecord[] {
  if (mutations.length <= maxCount) {
    return [...mutations].sort((a, b) => a.mut.site - b.mut.site);
  }

  const chosen: DisplayedMutationRecord[] = [];
  const chosenSet = new Set<DisplayedMutationRecord>();

  // 1. Always preserve user-pinned branch mutations first (sorted by site)
  const pinned = mutations.filter((m) => m.isPinned).sort((a, b) => a.mut.site - b.mut.site);
  for (let i = 0; i < pinned.length && chosen.length < maxCount; i++) {
    const p = pinned[i]!;
    chosen.push(p);
    chosenSet.add(p);
  }

  // 2. Partition remaining mutations into equal genomic bins across [winStart1, winEnd1]
  const remaining = mutations.filter((m) => !chosenSet.has(m));
  const span = Math.max(1, winEnd1 - winStart1 + 1);
  const binCount = Math.min(14, Math.max(6, Math.floor(maxCount / 2)));
  const bins: DisplayedMutationRecord[][] = Array.from({ length: binCount }, () => []);

  for (let i = 0; i < remaining.length; i++) {
    const rec = remaining[i]!;
    const frac = Math.max(0, Math.min(0.999999, (rec.mut.site - winStart1) / span));
    const bIdx = Math.floor(frac * binCount);
    bins[bIdx]!.push(rec);
  }

  // Inside each bin, rank by gene priority -> larger clade size -> closest to bin center
  for (let b = 0; b < binCount; b++) {
    const binCenter = winStart1 + ((b + 0.5) / binCount) * span;
    bins[b]!.sort((a, c) => {
      const ra = genePriorityRank(a.mut.gene, geneFilter);
      const rc = genePriorityRank(c.mut.gene, geneFilter);
      if (ra !== rc) return ra - rc;
      if (c.descendantTipCount !== a.descendantTipCount) {
        return c.descendantTipCount - a.descendantTipCount;
      }
      return Math.abs(a.mut.site - binCenter) - Math.abs(c.mut.site - binCenter);
    });
  }

  // Round-robin across genomic bins so every active region of the genome gets fair representation
  const binCursor = new Int32Array(binCount);
  while (chosen.length < maxCount) {
    let addedAny = false;
    for (let b = 0; b < binCount && chosen.length < maxCount; b++) {
      const idx = binCursor[b]!;
      const bucket = bins[b]!;
      if (idx < bucket.length) {
        chosen.push(bucket[idx]!);
        binCursor[b] = idx + 1;
        addedAny = true;
      }
    }
    if (!addedAny) break;
  }

  return chosen.sort((a, b) => a.mut.site - b.mut.site);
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
  readonly mutationGeneFilter?: string | null;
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
    mutationGeneFilter,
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
    const orderedMuts = selectRepresentativeBranchMutations(
      cand.mutations,
      Math.min(baseCap, cand.mutations.length),
      mutationGeneFilter
    );
    const maxTryCount = Math.min(baseCap, orderedMuts.length);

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
        const item = orderedMuts[k]!;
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
 * Compute how many non-overlapping horizontal swimlanes are needed to pack visible recombination
 * intervals within [winStart1, winEnd1] (capped at maxLanes).
 */
export function computeRecombinationSwimlaneCount(
  recombination: readonly RecombinationInterval[],
  winStart1: number,
  winEnd1: number,
  stripW = 450,
  maxLanes = 8
): number {
  const winLen = Math.max(1, winEnd1 - winStart1 + 1);
  const items: Array<{ x1: number; x2: number }> = [];
  for (let i = 0; i < recombination.length; i++) {
    const rec = recombination[i]!;
    if (rec.end < winStart1 || rec.start > winEnd1) continue;
    const x1 = ((Math.max(winStart1, rec.start) - winStart1) / winLen) * stripW;
    const x2 = Math.max(x1 + 2, ((Math.min(winEnd1, rec.end) + 1 - winStart1) / winLen) * stripW);
    items.push({ x1, x2 });
  }
  if (items.length === 0) return 0;
  items.sort((a, b) => a.x1 - b.x1 || a.x2 - b.x2);
  const laneEnds: number[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i]!;
    let placed = false;
    for (let l = 0; l < laneEnds.length; l++) {
      if (laneEnds[l]! <= it.x1 - 1.4) {
        laneEnds[l] = it.x2;
        placed = true;
        break;
      }
    }
    if (!placed && laneEnds.length < maxLanes) {
      laneEnds.push(it.x2);
    }
  }
  return Math.max(1, Math.min(maxLanes, laneEnds.length));
}

export interface RecombinationEventVisualStyle {
  readonly fill: string;
  readonly stroke: string;
  readonly textColor: string;
  readonly dotFill: string;
  readonly stemStroke: string;
  readonly rugStroke: string;
  readonly strokeWidth: number;
  readonly isProxyUnknown: boolean;
  readonly compactId: string;
  readonly recombinantLabel: string;
  readonly donorLabel: string;
  readonly resolvedCategory: string | null;
}

export interface RecombinationTrackRenderSummary {
  readonly visibleIntervals: number;
  readonly shownIntervals: number;
  readonly overflowCount: number;
  readonly usedLanes: number;
  readonly breakpointCount: number;
}

function defaultVisualStyle(rec: RecombinationInterval, idx: number): RecombinationEventVisualStyle {
  const compactId = formatCompactRecombEventId(rec, idx);
  return {
    fill: '#FCA5A5',
    stroke: RECOMB_COLOR,
    textColor: '#991B1B',
    dotFill: RECOMB_COLOR,
    stemStroke: '#FCA5A5',
    rugStroke: '#B91C1C',
    strokeWidth: 0.45,
    isProxyUnknown: false,
    compactId,
    recombinantLabel: rec.recombinant?.trim() || compactId,
    donorLabel: rec.minorParent?.trim() || '?',
    resolvedCategory: null,
  };
}

function roundedRectPathD(x: number, y: number, w: number, h: number, rx: number): string {
  const r = Math.max(0, Math.min(rx, w / 2, h / 2));
  const f = (n: number) => n.toFixed(2);
  if (r <= 0.05) {
    return `M ${f(x)} ${f(y)} L ${f(x + w)} ${f(y)} L ${f(x + w)} ${f(y + h)} L ${f(x)} ${f(y + h)} Z`;
  }
  const c = r * (1 - 0.55228475);
  return [
    `M ${f(x + r)} ${f(y)}`,
    `L ${f(x + w - r)} ${f(y)}`,
    `C ${f(x + w - c)} ${f(y)} ${f(x + w)} ${f(y + c)} ${f(x + w)} ${f(y + r)}`,
    `L ${f(x + w)} ${f(y + h - r)}`,
    `C ${f(x + w)} ${f(y + h - c)} ${f(x + w - c)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)}`,
    `L ${f(x + r)} ${f(y + h)}`,
    `C ${f(x + c)} ${f(y + h)} ${f(x)} ${f(y + h - c)} ${f(x)} ${f(y + h - r)}`,
    `L ${f(x)} ${f(y + r)}`,
    `C ${f(x)} ${f(y + c)} ${f(x + c)} ${f(y)} ${f(x + r)} ${f(y)}`,
    'Z',
  ].join(' ');
}

function makeRecombBarNode(params: {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rx: number;
  readonly vis: RecombinationEventVisualStyle;
  readonly rec: RecombinationInterval;
  readonly idx: number;
  readonly strokeWidth: number;
}): SceneNode {
  const { id, x, y, w, h, rx, vis, rec, idx, strokeWidth } = params;
  const meta = {
    role: 'recomb-bar' as const,
    featureId: rec.id,
    recombIndex: idx,
    value: rec.label ?? rec.recombinant ?? rec.id,
    interactive: true,
  };
  const bbox = makeBBox(x, y, x + w, y + h);
  if (vis.isProxyUnknown) {
    return {
      kind: 'path',
      id,
      d: roundedRectPathD(x, y, w, h, rx),
      fill: vis.fill,
      stroke: vis.stroke,
      strokeWidth,
      dash: [2.2, 1.4],
      bbox,
      meta,
    };
  }
  return {
    kind: 'rect',
    id,
    x,
    y,
    width: w,
    height: h,
    rx,
    fill: vis.fill,
    stroke: vis.stroke,
    strokeWidth,
    bbox,
    meta,
  };
}

/**
 * Print-point height reserved for the recombination band beneath the ORF schematic.
 * Swimlane bars scale cleanly to ~half the 11 pt ORF bar height (5.4 pt bars on 6.8 pt pitch)
 * so isolate labels inside lanes remain legible without vertical squishing.
 */
export function getRecombinationBandHeightPt(
  style: RecombinationDisplayStyle = 'intervals',
  context: 'lollipop' | 'snp-header' = 'lollipop',
  swimlaneCount = 1
): number {
  if (style === 'density') return 14.5;
  if (style === 'breakpoints') return 12.0;
  if (style === 'swimlanes') {
    const lanes = Math.max(1, Math.min(8, Math.round(swimlaneCount)));
    const pitch = context === 'snp-header' ? 5.6 : 6.8;
    return lanes * pitch + 2.0;
  }
  return context === 'snp-header' ? 6.5 : 5.5;
}

/**
 * Emit pure-vector SceneGraph primitives for the recombination band beneath the ORF schematic:
 * - 'intervals': Filled horizontal [start, end] span bars on a single row
 * - 'swimlanes': Interval-graph greedy packed non-overlapping swimlanes (~half ORF bar height)
 *                with adaptive inside-bar -> open same-lane flank -> event-ID fallback labeling
 * - 'breakpoints': Beeswarm-stacked breakpoint dots with hairline stems to exact genomic sites
 * - 'density': Smooth Gaussian kernel breakpoint density curve + discrete breakpoint rug ticks
 */
export function appendRecombinationTrackNodes(params: {
  readonly nodes: SceneNode[];
  readonly recombination: readonly RecombinationInterval[];
  readonly style: RecombinationDisplayStyle;
  readonly labelMode?: RecombinationLabelMode;
  readonly visualStyles?: readonly RecombinationEventVisualStyle[];
  readonly stripMinX: number;
  readonly stripMaxX: number;
  readonly recombY: number;
  readonly recombH: number;
  readonly winStart1: number;
  readonly winEnd1: number;
  readonly mapX: (coord1: number) => number;
  readonly idPrefix: string;
  readonly showIntervalLabels?: boolean;
  readonly hideOverflowLabel?: boolean;
}): RecombinationTrackRenderSummary {
  const {
    nodes,
    recombination,
    style,
    labelMode = 'auto',
    visualStyles,
    stripMinX,
    stripMaxX,
    recombY,
    recombH,
    winStart1,
    winEnd1,
    mapX,
    idPrefix,
    showIntervalLabels = false,
    hideOverflowLabel = false,
  } = params;

  const stripW = Math.max(1, stripMaxX - stripMinX);
  const getVis = (rec: RecombinationInterval, idx: number): RecombinationEventVisualStyle =>
    visualStyles?.[idx] ?? defaultVisualStyle(rec, idx);

  let visibleIntervals = 0;
  for (let i = 0; i < recombination.length; i++) {
    const rec = recombination[i]!;
    if (rec.end >= winStart1 && rec.start <= winEnd1) visibleIntervals++;
  }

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
    const recFontPt = 4.6;
    const shouldLabelIntervals =
      labelMode !== 'off' && (showIntervalLabels || labelMode !== 'auto');
    for (let i = 0; i < recombination.length; i++) {
      const rec = recombination[i]!;
      if (rec.end < winStart1 || rec.start > winEnd1) continue;
      const vis = getVis(rec, i);
      const x1 = Math.max(stripMinX, mapX(Math.max(winStart1, rec.start)));
      const x2 = Math.min(stripMaxX, mapX(Math.min(winEnd1, rec.end) + 1));
      const w = Math.max(2, x2 - x1);
      nodes.push(
        makeRecombBarNode({
          id: `${idPrefix}-${i}`,
          x: x1,
          y: recombY,
          w,
          h: recombH,
          rx: 0.8,
          vis,
          rec,
          idx: i,
          strokeWidth: Math.max(vis.strokeWidth, showIntervalLabels ? 0.45 : 0.4),
        })
      );

      if (shouldLabelIntervals) {
        const primaryTag =
          labelMode === 'event'
            ? vis.compactId
            : labelMode === 'donor'
              ? vis.donorLabel
              : vis.recombinantLabel;
        const primaryW = measureTextPt(primaryTag, recFontPt, 'bold').width;
        const shortTag = vis.compactId;
        const shortW = measureTextPt(shortTag, recFontPt, 'bold').width;
        const chosenTag =
          primaryW + 2.0 <= w
            ? primaryTag
            : labelMode === 'auto' && shortW + 1.5 <= w
              ? shortTag
              : '';
        if (chosenTag) {
          const tm = measureTextPt(chosenTag, recFontPt, 'bold');
          const lbl = makeSimpleText(
            `${idPrefix}-lbl-${i}`,
            chosenTag,
            x1 + w / 2,
            recombY + recombH / 2 + (tm.ascent - tm.descent) * 0.36,
            recFontPt,
            'bold',
            vis.textColor,
            'middle',
            { role: 'recomb-bar', featureId: rec.id, recombIndex: i }
          );
          if (!placedRecLbls.some((b) => boxesOverlapPad(b, lbl.bbox, 0.6))) {
            placedRecLbls.push(lbl.bbox);
            nodes.push(lbl);
          }
        }
      }
    }
    return {
      visibleIntervals,
      shownIntervals: visibleIntervals,
      overflowCount: 0,
      usedLanes: visibleIntervals > 0 ? 1 : 0,
      breakpointCount: 0,
    };
  }

  if (style === 'swimlanes') {
    const maxLanes = 8;
    const items: Array<{ rec: RecombinationInterval; idx: number; x1: number; x2: number }> = [];
    for (let i = 0; i < recombination.length; i++) {
      const rec = recombination[i]!;
      if (rec.end < winStart1 || rec.start > winEnd1) continue;
      const x1 = Math.max(stripMinX, mapX(Math.max(winStart1, rec.start)));
      const x2 = Math.min(stripMaxX, mapX(Math.min(winEnd1, rec.end) + 1));
      items.push({ rec, idx: i, x1, x2: Math.max(x1 + 2, x2) });
    }
    items.sort((a, b) => a.x1 - b.x1 || a.x2 - b.x2 || a.idx - b.idx);

    const laneEndX: number[] = [];
    const placed: Array<{ rec: RecombinationInterval; idx: number; x1: number; x2: number; lane: number }> = [];
    let overflowCount = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i]!;
      let chosenLane = -1;
      for (let l = 0; l < laneEndX.length; l++) {
        if (laneEndX[l]! <= it.x1 - 1.4) {
          chosenLane = l;
          laneEndX[l] = it.x2;
          break;
        }
      }
      if (chosenLane === -1) {
        if (laneEndX.length < maxLanes) {
          chosenLane = laneEndX.length;
          laneEndX.push(it.x2);
        } else {
          overflowCount++;
          continue;
        }
      }
      placed.push({ ...it, lane: chosenLane });
    }

    const usedLanes = Math.max(1, laneEndX.length);
    const barH = Math.min(5.5, Math.max(3.6, (recombH - 2.0) / usedLanes - 1.4));
    const topPad = usedLanes === 1 ? (recombH - barH) / 2 : 0.8;
    const laneStep = usedLanes === 1 ? 0 : (recombH - 1.6 - barH) / Math.max(1, usedLanes - 1);

    // Subtle hairline lane guides
    for (let l = 0; l < usedLanes; l++) {
      const ly = recombY + topPad + l * laneStep + barH / 2;
      nodes.push({
        kind: 'line',
        id: `${idPrefix}-lane-guide-${l}`,
        x1: stripMinX,
        y1: ly,
        x2: stripMaxX,
        y2: ly,
        stroke: '#E2E8F0',
        strokeWidth: 0.35,
        bbox: makeBBox(stripMinX, ly, stripMaxX, ly),
        meta: { role: 'recomb-bar' },
      });
    }

    // Track per-lane occupied x-intervals (all bars + placed flanking labels) for zero-overlap flanking labels
    const laneOccupied: Array<Array<{ minX: number; maxX: number }>> = Array.from(
      { length: usedLanes },
      () => []
    );

    // Emit all swimlane bars first and register their x-extents in laneOccupied
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i]!;
      const vis = getVis(p.rec, p.idx);
      const y = recombY + topPad + p.lane * laneStep;
      const w = Math.max(2, p.x2 - p.x1);
      laneOccupied[p.lane]!.push({ minX: p.x1, maxX: p.x1 + w });
      nodes.push(
        makeRecombBarNode({
          id: `${idPrefix}-lane-${p.lane}-${p.idx}`,
          x: p.x1,
          y,
          w,
          h: barH,
          rx: 0.85,
          vis,
          rec: p.rec,
          idx: p.idx,
          strokeWidth: vis.strokeWidth,
        })
      );
    }

    // Adaptive 3-stage label placement across swimlanes (zero overlap, zero clipping!)
    if (labelMode !== 'off' && barH >= 3.4) {
      const baseFontPt = barH >= 4.8 ? 4.2 : 3.7;
      const tightFontPt = Math.max(3.5, baseFontPt - 0.6);
      const flankFontPt = barH >= 4.8 ? 4.0 : 3.6;
      const flankGap = 2.0;

      const getRightCorridor = (lane: number, barRight: number): number => {
        const occ = laneOccupied[lane]!;
        let limit = stripMaxX;
        for (let k = 0; k < occ.length; k++) {
          const o = occ[k]!;
          if (o.minX >= barRight - 0.1 && o.minX < limit) {
            limit = o.minX;
          }
        }
        return Math.max(0, limit - (barRight + flankGap) - 1.2);
      };

      const getLeftCorridor = (lane: number, barLeft: number): number => {
        const occ = laneOccupied[lane]!;
        let limit = stripMinX;
        for (let k = 0; k < occ.length; k++) {
          const o = occ[k]!;
          if (o.maxX <= barLeft + 0.1 && o.maxX > limit) {
            limit = o.maxX;
          }
        }
        return Math.max(0, barLeft - flankGap - (limit + 1.2));
      };

      const placeInside = (
        p: (typeof placed)[number],
        y: number,
        w: number,
        text: string,
        fontPt: number,
        vis: RecombinationEventVisualStyle
      ): void => {
        const tm = measureTextPt(text, fontPt, 'bold');
        nodes.push(
          makeSimpleText(
            `${idPrefix}-lane-lbl-${p.idx}`,
            text,
            p.x1 + w / 2,
            y + barH / 2 + tm.ascent * 0.35,
            fontPt,
            'bold',
            vis.textColor,
            'middle',
            { role: 'recomb-bar', featureId: p.rec.id, recombIndex: p.idx }
          )
        );
      };

      const placeFlank = (
        p: (typeof placed)[number],
        y: number,
        w: number,
        side: 'right' | 'left',
        text: string,
        fontPt: number,
        vis: RecombinationEventVisualStyle
      ): void => {
        const tm = measureTextPt(text, fontPt, 'bold');
        const anchorX = side === 'right' ? p.x1 + w + flankGap : p.x1 - flankGap;
        const lblMinX = side === 'right' ? anchorX : anchorX - tm.width;
        const lblMaxX = side === 'right' ? anchorX + tm.width : anchorX;
        laneOccupied[p.lane]!.push({ minX: lblMinX - 0.5, maxX: lblMaxX + 0.5 });
        nodes.push(
          makeSimpleText(
            `${idPrefix}-lane-lbl-${p.idx}`,
            text,
            anchorX,
            y + barH / 2 + tm.ascent * 0.35,
            fontPt,
            'bold',
            vis.textColor,
            side === 'right' ? 'start' : 'end',
            {
              role: 'recomb-bar',
              featureId: p.rec.id,
              recombIndex: p.idx,
              value: p.rec.label ?? p.rec.recombinant ?? p.rec.id,
              interactive: true,
            }
          )
        );
      };

      for (let i = 0; i < placed.length; i++) {
        const p = placed[i]!;
        const vis = getVis(p.rec, p.idx);
        const y = recombY + topPad + p.lane * laneStep;
        const w = Math.max(2, p.x2 - p.x1);

        const primary =
          labelMode === 'event'
            ? vis.compactId
            : labelMode === 'donor'
              ? vis.donorLabel
              : vis.recombinantLabel;
        if (!primary) continue;

        // Stage 1: Centered inside bar at baseFontPt, then tightFontPt
        const mBase = measureTextPt(primary, baseFontPt, 'bold');
        if (mBase.width + 2.4 <= w) {
          placeInside(p, y, w, primary, baseFontPt, vis);
          continue;
        }
        const mTight = measureTextPt(primary, tightFontPt, 'bold');
        if (mTight.width + 2.0 <= w) {
          placeInside(p, y, w, primary, tightFontPt, vis);
          continue;
        }

        // Stage 2: Open same-lane flanking corridor (right preferred for L->R reading, else left)
        const rightAvail = getRightCorridor(p.lane, p.x1 + w);
        const leftAvail = getLeftCorridor(p.lane, p.x1);
        const mFlank = measureTextPt(primary, flankFontPt, 'bold');
        const mFlankTight = measureTextPt(primary, tightFontPt, 'bold');

        if (mFlank.width <= rightAvail) {
          placeFlank(p, y, w, 'right', primary, flankFontPt, vis);
          continue;
        }
        if (mFlank.width <= leftAvail) {
          placeFlank(p, y, w, 'left', primary, flankFontPt, vis);
          continue;
        }
        if (mFlankTight.width <= rightAvail) {
          placeFlank(p, y, w, 'right', primary, tightFontPt, vis);
          continue;
        }
        if (mFlankTight.width <= leftAvail) {
          placeFlank(p, y, w, 'left', primary, tightFontPt, vis);
          continue;
        }

        // Stage 3: Sandwiched narrow bar fallback
        if (labelMode === 'auto') {
          const evId = vis.compactId;
          const mEv = measureTextPt(evId, flankFontPt, 'bold');
          const mEvTight = measureTextPt(evId, 3.4, 'bold');
          if (mEv.width + 2.0 <= w) {
            placeInside(p, y, w, evId, flankFontPt, vis);
          } else if (mEvTight.width + 1.6 <= w) {
            placeInside(p, y, w, evId, 3.4, vis);
          } else if (mEvTight.width <= rightAvail) {
            placeFlank(p, y, w, 'right', evId, 3.4, vis);
          } else if (mEvTight.width <= leftAvail) {
            placeFlank(p, y, w, 'left', evId, 3.4, vis);
          }
        } else if (labelMode === 'recombinant' || labelMode === 'donor') {
          // Graceful ellipsis inside bar (if >= 16 pt) or larger flank corridor (if >= 18 pt)
          if (w >= 16) {
            const fitted = fitTextToWidth(primary, w - 2.0, tightFontPt, 'bold');
            if (fitted.text && fitted.text.length >= 4) {
              placeInside(p, y, w, fitted.text, tightFontPt, vis);
              continue;
            }
          }
          const bestSide: 'right' | 'left' | null =
            rightAvail >= leftAvail && rightAvail >= 18
              ? 'right'
              : leftAvail >= 18
                ? 'left'
                : null;
          if (bestSide) {
            const avail = bestSide === 'right' ? rightAvail : leftAvail;
            const fitted = fitTextToWidth(primary, avail, tightFontPt, 'bold');
            if (fitted.text && fitted.text.length >= 4) {
              placeFlank(p, y, w, bestSide, fitted.text, tightFontPt, vis);
            }
          }
        }
      }
    }

    if (overflowCount > 0 && !hideOverflowLabel) {
      const note = `+${overflowCount} more`;
      const nm = measureTextPt(note, 4.2, 'normal');
      const padX = 1.6;
      const padY = 0.6;
      const txtY = recombY + recombH - 1.0;
      const bgX = stripMaxX - nm.width - padX * 2 - 0.4;
      const bgY = txtY - nm.ascent - padY;
      nodes.push({
        kind: 'rect',
        id: `${idPrefix}-lane-overflow-bg`,
        x: bgX,
        y: bgY,
        width: nm.width + padX * 2,
        height: nm.ascent + nm.descent + padY * 2,
        rx: 0.8,
        fill: '#FFFFFF',
        opacity: 0.94,
        bbox: makeBBox(bgX, bgY, bgX + nm.width + padX * 2, bgY + nm.ascent + nm.descent + padY * 2),
        meta: { role: 'recomb-bar' },
      });
      nodes.push(
        makeSimpleText(
          `${idPrefix}-lane-overflow`,
          note,
          stripMaxX - padX - 0.4,
          txtY,
          4.2,
          'normal',
          '#991B1B',
          'end',
          { role: 'recomb-bar' }
        )
      );
    }
    return {
      visibleIntervals,
      shownIntervals: placed.length,
      overflowCount,
      usedLanes: laneEndX.length,
      breakpointCount: 0,
    };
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
      const vis = getVis(p.bp.rec, p.bp.intervalIndex);
      nodes.push({
        kind: 'line',
        id: `${idPrefix}-bp-stem-${i}`,
        x1: p.x,
        y1: baseY,
        x2: p.x,
        y2: p.cy + r * 0.7,
        stroke: vis.stemStroke,
        strokeWidth: 0.35,
        opacity: 0.75,
        bbox: makeBBox(p.x, p.cy + r * 0.7, p.x, baseY),
        meta: {
          role: 'recomb-bar',
          featureId: p.bp.rec.id,
          recombIndex: p.bp.intervalIndex,
          genomeSite: p.bp.site,
        },
      });
    }

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      const vis = getVis(p.bp.rec, p.bp.intervalIndex);
      const baseTag = p.bp.rec.label ?? p.bp.rec.recombinant ?? p.bp.rec.id;
      const endKindNorm = p.bp.endKind === "5'" ? '5′' : p.bp.endKind === "3'" ? '3′' : 'point';
      const endTag = p.bp.endKind === 'point' ? 'breakpoint' : `${endKindNorm} breakpoint`;
      nodes.push({
        kind: 'circle',
        id: `${idPrefix}-bp-dot-${i}`,
        cx: p.x,
        cy: p.cy,
        r,
        fill: vis.dotFill,
        stroke: '#FFFFFF',
        strokeWidth: 0.4,
        opacity: p.overflowed ? 0.78 : 0.96,
        bbox: makeBBox(p.x - r, p.cy - r, p.x + r, p.cy + r),
        meta: {
          role: 'recomb-bar',
          featureId: p.bp.rec.id,
          recombIndex: p.bp.intervalIndex,
          recombEndKind: endKindNorm,
          genomeSite: p.bp.site,
          value: `${baseTag} (${endTag})`,
          interactive: true,
        },
      });
    }
    return {
      visibleIntervals,
      shownIntervals: visibleIntervals,
      overflowCount: 0,
      usedLanes: 1,
      breakpointCount: breakpoints.length,
    };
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

  if (breakpoints.length === 0) {
    return {
      visibleIntervals,
      shownIntervals: visibleIntervals,
      overflowCount: 0,
      usedLanes: 0,
      breakpointCount: 0,
    };
  }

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

  for (let i = 0; i < breakpoints.length; i++) {
    const bp = breakpoints[i]!;
    const vis = getVis(bp.rec, bp.intervalIndex);
    const x = Math.max(stripMinX + 0.5, Math.min(stripMaxX - 0.5, mapX(bp.site)));
    const baseTag = bp.rec.label ?? bp.rec.recombinant ?? bp.rec.id;
    const endKindNorm = bp.endKind === "5'" ? '5′' : bp.endKind === "3'" ? '3′' : 'point';
    const endTag = bp.endKind === 'point' ? 'breakpoint' : `${endKindNorm} breakpoint`;
    nodes.push({
      kind: 'line',
      id: `${idPrefix}-dens-rug-${i}`,
      x1: x,
      y1: curveBaseY,
      x2: x,
      y2: curveBaseY + rugH,
      stroke: vis.rugStroke,
      strokeWidth: 0.6,
      opacity: 0.82,
      bbox: makeBBox(x - 0.5, curveBaseY, x + 0.5, curveBaseY + rugH),
      meta: {
        role: 'recomb-bar',
        featureId: bp.rec.id,
        recombIndex: bp.intervalIndex,
        recombEndKind: endKindNorm,
        genomeSite: bp.site,
        value: `${baseTag} (${endTag})`,
        interactive: true,
      },
    });
  }
  return {
    visibleIntervals,
    shownIntervals: visibleIntervals,
    overflowCount: 0,
    usedLanes: 1,
    breakpointCount: breakpoints.length,
  };
}

interface NarrowOrfCandidate {
  readonly feat: GenomeFeature;
  readonly idx: number;
  readonly cx: number;
  readonly bottomY: number;
  readonly labelWidth: number;
}

/**
 * Estimate extra height (in pt) required below the ORF schematic for staggered callout labels
 * of narrow accessory ORFs (e.g. NS3, E, ORF6, NS7a, ORFx, NS7b, ORF8, ORF10) that cannot fit
 * inside their boxes. Returns 0 when all visible ORFs fit cleanly inside their boxes.
 */
export function estimateShortOrfCalloutHeightPt(
  features: readonly GenomeFeature[],
  stripW: number,
  winStart1: number,
  winEnd1: number
): number {
  if (features.length === 0 || stripW < 110) return 0;
  const winLen = Math.max(1, winEnd1 - winStart1 + 1);
  const orfFontPt = 5.5;
  const calloutFontPt = 4.3;
  const gap = 2.4;

  const narrow: Array<{ cx: number; w: number }> = [];
  for (let i = 0; i < features.length; i++) {
    const f = features[i]!;
    if (f.end < winStart1 || f.start > winEnd1) continue;
    const x1 = Math.max(0, ((Math.max(winStart1, f.start) - winStart1) / winLen) * stripW);
    const x2 = Math.min(stripW, ((Math.min(winEnd1, f.end) + 1 - winStart1) / winLen) * stripW);
    const boxW = Math.max(1.2, x2 - x1);
    const insideW = measureTextPt(f.name, orfFontPt, 'normal').width;
    if (insideW + 2.0 > boxW) {
      narrow.push({
        cx: x1 + boxW / 2,
        w: measureTextPt(f.name, calloutFontPt, 'normal').width,
      });
    }
  }
  if (narrow.length === 0) return 0;
  narrow.sort((a, b) => a.cx - b.cx);

  // Check if 1 row suffices without collisions; otherwise reserve 2 staggered callout rows
  let lastRight = -Infinity;
  let needsTwoRows = false;
  for (let i = 0; i < narrow.length; i++) {
    const n = narrow[i]!;
    const left = n.cx - n.w / 2;
    if (left < lastRight + gap) {
      needsTwoRows = true;
      break;
    }
    lastRight = n.cx + n.w / 2;
  }
  return needsTwoRows ? 15.6 : 9.2;
}

/**
 * Render the flat GFF3 ORF schematic + optional staggered external callout labels for short
 * accessory ORFs (NS3, E, ORF6, NS7a, ORFx, NS7b, ORF8, ORF10) that don't fit inside their box.
 */
export function appendOrfTrackNodes(params: {
  readonly nodes: SceneNode[];
  readonly features: readonly GenomeFeature[];
  readonly stripMinX: number;
  readonly stripMaxX: number;
  readonly orfTopY: number;
  readonly orfH: number;
  readonly winStart1: number;
  readonly winEnd1: number;
  readonly mapX: (pos1: number) => number;
  readonly palSpec: EditorialPaletteSpec;
  readonly idPrefix: string;
  readonly backboneId?: string;
  readonly calloutHeightPt?: number;
}): void {
  const {
    nodes,
    features,
    stripMinX,
    stripMaxX,
    orfTopY,
    orfH,
    winStart1,
    winEnd1,
    mapX,
    palSpec,
    idPrefix,
    backboneId,
    calloutHeightPt = 0,
  } = params;

  const orfMidY = orfTopY + orfH / 2;
  const stripW = Math.max(1, stripMaxX - stripMinX);

  nodes.push({
    kind: 'line',
    id: backboneId ?? `${idPrefix}-backbone`,
    x1: stripMinX,
    y1: orfMidY,
    x2: stripMaxX,
    y2: orfMidY,
    stroke: INK_MUTED,
    strokeWidth: 0.6,
    bbox: makeBBox(stripMinX, orfMidY, stripMaxX, orfMidY),
    meta: { role: 'genome-orf' },
  });

  const placedOrfLblBoxes: BBox[] = [];
  const narrowOrfs: NarrowOrfCandidate[] = [];
  const orfFontPt = 5.5;
  const calloutFontPt = 4.3;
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
      id: `${idPrefix}-box-${i}`,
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
        `${idPrefix}-lbl-${i}`,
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
    } else if (calloutHeightPt >= 7.5 && stripW >= 110) {
      narrowOrfs.push({
        feat: f,
        idx: i,
        cx: x1 + w / 2,
        bottomY: yOff + boxH,
        labelWidth: measureTextPt(f.name, calloutFontPt, 'normal').width,
      });
    }
  }

  // Emit crisp staggered callout labels for narrow accessory ORFs directly beneath the ORF bar
  if (narrowOrfs.length > 0 && calloutHeightPt >= 7.5) {
    narrowOrfs.sort((a, b) => a.cx - b.cx || a.idx - b.idx);
    const maxRows = calloutHeightPt >= 13.5 ? 2 : 1;
    const cm = measureTextPt('Ag', calloutFontPt, 'normal');
    const rowStepY = Math.max(6.2, cm.ascent + cm.descent + 1.8);
    const row0BaseY = orfTopY + orfH + 2.4 + cm.ascent;
    const gap = 2.4;

    const rowBuckets: NarrowOrfCandidate[][] = Array.from({ length: maxRows }, () => []);
    const rowRight = new Float64Array(maxRows).fill(-Infinity);

    for (let i = 0; i < narrowOrfs.length; i++) {
      const cand = narrowOrfs[i]!;
      const left = cand.cx - cand.labelWidth / 2;
      let pickedRow = -1;
      for (let r = 0; r < maxRows; r++) {
        if (left >= rowRight[r]! + gap) {
          pickedRow = r;
          break;
        }
      }
      if (pickedRow === -1) {
        // Alternate to row with smallest right edge so repulsion spreads tightly clustered accessory ORFs cleanly
        pickedRow = maxRows === 2 && rowRight[1]! < rowRight[0]! ? 1 : 0;
      }
      rowBuckets[pickedRow]!.push(cand);
      rowRight[pickedRow] = Math.max(cand.cx + cand.labelWidth / 2, rowRight[pickedRow]! + gap + cand.labelWidth);
    }

    const placedCalloutBoxes: BBox[] = [];
    const stemNodes: SceneNode[] = [];
    const textNodes: SceneNode[] = [];

    for (let r = 0; r < maxRows; r++) {
      const bucket = rowBuckets[r]!;
      if (bucket.length === 0) continue;
      const baseY = row0BaseY + r * rowStepY;
      const topLblY = baseY - cm.ascent - 0.5;
      const anchors = bucket.map((c) => c.cx);
      const widths = bucket.map((c) => c.labelWidth);
      const placedXs = resolveHorizontalLollipopLabels(
        anchors,
        widths,
        gap,
        stripMinX + 0.5,
        stripMaxX - 0.5
      );

      for (let i = 0; i < bucket.length; i++) {
        const cand = bucket[i]!;
        const lx = placedXs[i]!;
        const txt = makeSimpleText(
          `${idPrefix}-callout-lbl-${cand.idx}`,
          cand.feat.name,
          lx,
          baseY,
          calloutFontPt,
          'normal',
          INK_SECONDARY,
          'middle',
          { role: 'genome-orf', featureId: cand.feat.id, value: cand.feat.name, interactive: true }
        );
        if (
          txt.bbox.minX < stripMinX - 0.1 ||
          txt.bbox.maxX > stripMaxX + 0.1 ||
          placedCalloutBoxes.some((b) => boxesOverlapPad(b, txt.bbox, 0.5))
        ) {
          continue;
        }
        placedCalloutBoxes.push(txt.bbox);

        const stemStartY = cand.bottomY + 0.3;
        const dx = Math.abs(lx - cand.cx);
        const pathD =
          dx < 0.7
            ? `M ${cand.cx.toFixed(2)} ${stemStartY.toFixed(2)} L ${cand.cx.toFixed(2)} ${topLblY.toFixed(2)}`
            : `M ${cand.cx.toFixed(2)} ${stemStartY.toFixed(2)} L ${cand.cx.toFixed(2)} ${(stemStartY + 1.4).toFixed(2)} L ${lx.toFixed(2)} ${(topLblY - 0.7).toFixed(2)} L ${lx.toFixed(2)} ${topLblY.toFixed(2)}`;
        stemNodes.push({
          kind: 'path',
          id: `${idPrefix}-callout-stem-${cand.idx}`,
          d: pathD,
          stroke: '#94A3B8',
          strokeWidth: 0.35,
          opacity: r === 0 ? 0.85 : 0.65,
          lineCap: 'round',
          lineJoin: 'round',
          bbox: makeBBox(Math.min(cand.cx, lx), stemStartY, Math.max(cand.cx, lx), topLblY),
          meta: { role: 'genome-orf', featureId: cand.feat.id },
        });
        textNodes.push({
          kind: 'rect',
          id: `${idPrefix}-callout-bg-${cand.idx}`,
          x: txt.bbox.minX - 0.8,
          y: txt.bbox.minY - 0.3,
          width: txt.measuredWidth + 1.6,
          height: txt.ascent + txt.descent + 0.6,
          rx: 0.6,
          fill: '#FFFFFF',
          opacity: 0.9,
          bbox: makeBBox(txt.bbox.minX - 0.8, txt.bbox.minY - 0.3, txt.bbox.maxX + 0.8, txt.bbox.maxY + 0.3),
          meta: { role: 'genome-orf', featureId: cand.feat.id },
        });
        textNodes.push(txt);
      }
    }

    nodes.push(...stemNodes, ...textNodes);
  }
}

/**
 * Compute recommended height (in print pt) for the horizontal Genome Strip depending on which
 * decoupled layers (Mutations, GFF3 ORFs + short-ORF callouts, Recombination) are enabled.
 */
export function estimateGenomeStripHeight(opts: {
  readonly showMutations: boolean;
  readonly genomeMutationStyle?: GenomeMutationDisplayStyle;
  readonly showOrfs: boolean;
  readonly shortOrfCalloutH?: number;
  readonly showRecombination: boolean;
  readonly recombinationStyle?: RecombinationDisplayStyle;
  readonly swimlaneCount?: number;
}): number {
  const {
    showMutations,
    genomeMutationStyle = 'lollipops',
    showOrfs,
    shortOrfCalloutH = 0,
    showRecombination,
    recombinationStyle = 'intervals',
    swimlaneCount = 1,
  } = opts;

  const recombExtra = showRecombination
    ? getRecombinationBandHeightPt(recombinationStyle, 'lollipop', swimlaneCount) + 4.0
    : 0;
  const orfCalloutExtra = showOrfs && shortOrfCalloutH > 0 ? shortOrfCalloutH + 1.0 : 0;

  if (showMutations && genomeMutationStyle === 'lollipops') {
    const base = showOrfs ? 76 : 64;
    return Math.ceil(base + orfCalloutExtra + recombExtra);
  }

  const mutH = showMutations ? (genomeMutationStyle === 'density' ? 30 : 22) : 0;
  const orfH = showOrfs ? 11 + orfCalloutExtra + 2.5 : 0;
  return Math.ceil(23 + mutH + orfH + recombExtra);
}

/**
 * Backward-compatible height estimator alias for legacy callers.
 */
export function estimateLollipopStripHeight(
  showRecombination: boolean,
  recombinationStyle: RecombinationDisplayStyle = 'intervals',
  swimlaneCount = 1
): number {
  return estimateGenomeStripHeight({
    showMutations: true,
    genomeMutationStyle: 'lollipops',
    showOrfs: true,
    shortOrfCalloutH: 0,
    showRecombination,
    recombinationStyle,
    swimlaneCount,
  });
}

function joinNaturalParts(parts: readonly string[]): string {
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0]!;
  if (parts.length === 2) return `${parts[0]!} & ${parts[1]!}`;
  return `${parts.slice(0, -1).join(', ')} & ${parts[parts.length - 1]!}`;
}

/**
 * Render the decoupled horizontal Genome Strip supporting any independent combination of:
 * - Mutations / SNPs (`lollipops` stratified across full genome | `dots` beeswarm | `density` histogram+KDE)
 * - GFF3 ORF schematic (with staggered callout labels for short accessory ORFs) or Protein alignment bar
 * - Recombination track (`intervals` | `swimlanes` | `breakpoints` | `density`) with adaptive labeling & donor coloring
 * - Genome / Protein coordinate axis
 */
export function layoutGenomeLollipopStrip(params: {
  readonly region: BBox;
  readonly alignment?: AlignmentData | null;
  readonly features: readonly GenomeFeature[];
  readonly recombination?: readonly RecombinationInterval[];
  readonly showOrfs?: boolean;
  readonly showMutations?: boolean;
  readonly genomeMutationStyle?: GenomeMutationDisplayStyle;
  readonly mutationGeneFilter?: string | null;
  readonly showRecombination: boolean;
  readonly recombinationStyle?: RecombinationDisplayStyle;
  readonly recombinationLabelMode?: RecombinationLabelMode;
  readonly recombinationVisualStyles?: readonly RecombinationEventVisualStyle[];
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
    showOrfs = true,
    showMutations = true,
    genomeMutationStyle = 'lollipops',
    mutationGeneFilter = null,
    showRecombination,
    recombinationStyle = 'intervals',
    recombinationLabelMode = 'auto',
    recombinationVisualStyles,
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
  const maxRecEnd = (recombination ?? []).reduce((acc, r) => Math.max(acc, r.end), 0);
  const genomeLen = Math.max(1, alignment?.length ?? Math.max(maxFeatEnd, maxRecEnd));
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
  if (showMutations) {
    for (const rec of mutations) {
      if (rec.mut.site < winStart1 || rec.mut.site > winEnd1) continue;
      if (
        mutationGeneFilter &&
        (rec.mut.gene ?? '').toLowerCase() !== mutationGeneFilter.toLowerCase()
      ) {
        continue;
      }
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
  }
  const allWindowMuts = Array.from(dedupMap.values()).sort((a, b) => a.mut.site - b.mut.site);

  // In lollipops mode, stratify uniformly across the genome when dense (> 28 sites) instead of truncating at 5' end!
  const activeLollipopMuts =
    showMutations && genomeMutationStyle === 'lollipops' && allWindowMuts.length > 28
      ? stratifyMutationsAcrossGenome(allWindowMuts, winStart1, winEnd1, 28, mutationGeneFilter)
      : allWindowMuts;

  // Build gene-color lookup fallback when branches are uniform dark slate
  const geneColorByName = new Map<string, string>();
  const catSet = palSpec.categoricalSets[0]!;
  let visibleFeatureCount = 0;
  for (let i = 0; i < features.length; i++) {
    const feat = features[i]!;
    geneColorByName.set(feat.name, catSet[i % catSet.length]!);
    if (feat.end >= winStart1 && feat.start <= winEnd1) visibleFeatureCount++;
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
  const hasOrfBand = Boolean(
    showOrfs && (features.length > 0 || (isProtein && showMutations))
  );
  const hasNamedOrfMap = Boolean(hasOrfBand && !isProtein && features.length > 0);
  const shortOrfCalloutH =
    hasNamedOrfMap
      ? estimateShortOrfCalloutHeightPt(features, stripW, winStart1, winEnd1)
      : 0;

  const titleFontPt = 5.5;
  const titleMetric = measureTextPt('Ag', titleFontPt, 'bold');
  const titleBaseY = topY + titleMetric.ascent + 0.5;
  const headerBottomY = titleBaseY + titleMetric.descent + 1.5;

  // Bottom-up vertical geometry
  const axisFontPt = 5.0;
  const axisMetric = measureTextPt('0', axisFontPt, 'normal');
  const axisY = region.maxY - (axisMetric.ascent + axisMetric.descent + 3.2);
  let cursorY = axisY - 3.0;

  const swimlaneCount =
    hasRecombBand && recombination && recombinationStyle === 'swimlanes'
      ? computeRecombinationSwimlaneCount(recombination, winStart1, winEnd1, stripW)
      : 1;
  const recombH = hasRecombBand
    ? getRecombinationBandHeightPt(recombinationStyle, 'lollipop', swimlaneCount)
    : 0;
  const recombY = cursorY - recombH;
  if (hasRecombBand) {
    cursorY = recombY - 4.0;
  }

  const orfH = hasOrfBand ? 11.0 : 0;
  if (hasOrfBand && shortOrfCalloutH > 0) {
    cursorY -= shortOrfCalloutH + 1.0;
  }
  const orfTopY = hasOrfBand ? cursorY - orfH : cursorY;
  const orfMidY = orfTopY + orfH / 2;

  // Precompute mutation density peak (for honest peak/kb readout in header)
  let densityPeakPerKb = 0;
  if (showMutations && genomeMutationStyle === 'density' && allWindowMuts.length > 0) {
    const winSpanKb = Math.max(0.1, winLen / 1000);
    const binCount = Math.max(20, Math.min(60, Math.round(stripW / 7)));
    const binSpanKb = winSpanKb / binCount;
    const binCounts = new Int32Array(binCount);
    for (let i = 0; i < allWindowMuts.length; i++) {
      const frac = Math.max(0, Math.min(0.999999, (allWindowMuts[i]!.mut.site - winStart1) / Math.max(1, winLen)));
      binCounts[Math.floor(frac * binCount)]! += 1;
    }
    let maxBin = 0;
    for (let b = 0; b < binCount; b++) {
      if (binCounts[b]! > maxBin) maxBin = binCounts[b]!;
    }
    densityPeakPerKb = Math.max(1, Math.round(maxBin / Math.max(0.05, binSpanKb)));
  }

  // Render recombination band first into a local list so its exact shown/lane/overflow/breakpoint
  // summary feeds the single non-redundant top strip subtitle!
  const recombNodes: SceneNode[] = [];
  let recombSummary: RecombinationTrackRenderSummary | null = null;
  if (hasRecombBand && recombination) {
    recombSummary = appendRecombinationTrackNodes({
      nodes: recombNodes,
      recombination,
      style: recombinationStyle,
      labelMode: recombinationLabelMode,
      visualStyles: recombinationVisualStyles,
      stripMinX,
      stripMaxX,
      recombY,
      recombH,
      winStart1,
      winEnd1,
      mapX,
      idPrefix: 'lollipop-recomb',
      showIntervalLabels: false,
      hideOverflowLabel: true,
    });
  }

  const recombDetailStr = (() => {
    if (!hasRecombBand || !recombination || !recombSummary) return '';
    const evCount = recombination.length;
    const evWord = `${evCount} recomb event${evCount === 1 ? '' : 's'}`;
    if (recombinationStyle === 'swimlanes') {
      const laneWord = `${recombSummary.usedLanes} lane${recombSummary.usedLanes === 1 ? '' : 's'}`;
      return recombSummary.overflowCount > 0
        ? `${recombSummary.shownIntervals}/${evCount} recomb (${laneWord})`
        : `${evWord} · ${laneWord}`;
    }
    if (recombinationStyle === 'breakpoints') {
      return `${evWord} · ${recombSummary.breakpointCount} breakpoints`;
    }
    if (recombinationStyle === 'density') {
      return `${evWord} · ${recombSummary.breakpointCount} breakpoints (KDE)`;
    }
    return evWord;
  })();

  // 1. Single additive editorial strip header — EVERY active layer contributes ONCE (zero sub-header duplication!)
  const titleParts: string[] = [];
  if (hasNamedOrfMap) {
    titleParts.push('Genome Map');
  }
  if (showMutations) {
    if (isProtein) {
      titleParts.push(
        genomeMutationStyle === 'density' ? 'Protein Mutation Density' : 'Protein Substitutions'
      );
    } else if (hasNamedOrfMap || hasRecombBand) {
      titleParts.push(genomeMutationStyle === 'density' ? 'Mutation Density' : 'Mutations');
    } else {
      titleParts.push(
        genomeMutationStyle === 'density' ? 'Genome Mutation Density' : 'Genome Mutations'
      );
    }
  }
  if (hasRecombBand) {
    if (hasNamedOrfMap || showMutations) {
      titleParts.push('Recombination');
    } else {
      titleParts.push(
        recombinationStyle === 'density'
          ? 'Recombination Density'
          : recombinationStyle === 'breakpoints'
            ? 'Recombination Breakpoints'
            : 'Recombination'
      );
    }
  }
  const stripTitle = joinNaturalParts(titleParts) || 'Genome Strip';

  const rangeStr = `${fmtGenomeTick(winStart1 === 1 ? 0 : winStart1, winLen, isProtein)}–${fmtGenomeTick(winEnd1, winLen, isProtein)}`;
  const refPart = referenceTipName ? `ref: ${referenceTipName}` : '';
  const genePrefix = mutationGeneFilter ? `${mutationGeneFilter}: ` : '';
  const orfPart = hasNamedOrfMap && visibleFeatureCount > 0 ? `${visibleFeatureCount} ORFs` : '';

  const mutFullPart = showMutations
    ? genomeMutationStyle === 'density'
      ? `${genePrefix}${allWindowMuts.length} ${filterLabel}${densityPeakPerKb > 0 && !isProtein ? ` · peak ${densityPeakPerKb}/kb` : ''}`
      : genomeMutationStyle === 'lollipops' && activeLollipopMuts.length < allWindowMuts.length
        ? `${activeLollipopMuts.length} stratified / ${allWindowMuts.length} ${filterLabel}${mutationGeneFilter ? ` (${mutationGeneFilter})` : ''}`
        : `${genePrefix}${allWindowMuts.length} ${filterLabel}`
    : '';
  const mutCompactPart = showMutations
    ? `${genePrefix}${allWindowMuts.length} ${isProtein ? 'AA' : 'muts'}`
    : '';

  const recombFullPart =
    hasRecombBand && recombination && recombSummary
      ? !hasNamedOrfMap && !showMutations
        ? recombDetailStr
        : recombinationStyle === 'swimlanes' && recombSummary.overflowCount > 0
          ? `${recombSummary.shownIntervals}/${recombination.length} recomb (${recombSummary.usedLanes} lanes)`
          : `${recombination.length} recomb event${recombination.length === 1 ? '' : 's'}`
      : '';
  const recombShortPart =
    hasRecombBand && recombination && recombSummary
      ? recombinationStyle === 'swimlanes' && recombSummary.overflowCount > 0
        ? `${recombSummary.shownIntervals}/${recombination.length} recomb`
        : `${recombination.length} recomb`
      : '';

  // Try full additive summary first, then progressively tighten verbose words on narrow 85 mm layouts
  // so active ORF / Mutation / Recombination counts all remain visible instead of dropping a layer!
  const summaryCandidates = [
    [rangeStr, orfPart, mutFullPart, recombFullPart, refPart].filter(Boolean).join(' · '),
    [rangeStr, orfPart, mutFullPart, recombShortPart, refPart].filter(Boolean).join(' · '),
    [rangeStr, mutFullPart, recombShortPart, refPart].filter(Boolean).join(' · '),
    [rangeStr, mutCompactPart, recombShortPart].filter(Boolean).join(' · '),
  ];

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
    let chosenSummary = summaryCandidates[summaryCandidates.length - 1]!;
    for (const cand of summaryCandidates) {
      if (measureTextPt(cand, 5.0, 'normal').width <= rightAvail) {
        chosenSummary = cand;
        break;
      }
    }
    const fittedSub = fitTextToWidth(chosenSummary, rightAvail, 5.0, 'normal');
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

  // 2. Flat GFF3 ORF schematic (with staggered callout labels for narrow accessory ORFs) or Protein bar
  if (hasOrfBand) {
    if (isProtein && features.length === 0) {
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
      appendOrfTrackNodes({
        nodes,
        features,
        stripMinX,
        stripMaxX,
        orfTopY,
        orfH,
        winStart1,
        winEnd1,
        mapX,
        palSpec,
        idPrefix: 'lollipop-orf',
        calloutHeightPt: shortOrfCalloutH,
      });
    }
  }

  // Recombination primitives directly beneath the ORF band (no redundant sub-header!)
  if (hasRecombBand && recombination) {
    nodes.push(...recombNodes);
  }

  // 3. Mutations / SNPs Layer (independent of ORFs and Recombination!)
  if (showMutations && genomeMutationStyle === 'density') {
    const rugH = 2.2;
    const densBaseY = orfTopY - 2.8;
    const densTopY = headerBottomY + 1.4;
    const densMaxH = Math.max(8, densBaseY - densTopY);

    nodes.push({
      kind: 'line',
      id: 'mut-dens-axis',
      x1: stripMinX,
      y1: densBaseY,
      x2: stripMaxX,
      y2: densBaseY,
      stroke: '#CBD5E1',
      strokeWidth: 0.45,
      bbox: makeBBox(stripMinX, densBaseY, stripMaxX, densBaseY),
      meta: { role: 'genome-orf' },
    });

    if (allWindowMuts.length > 0) {
      // 3a. Subtle binned mutation histogram across the visible window
      const binCount = Math.max(24, Math.min(64, Math.round(stripW / 6.5)));
      const binCounts = new Int32Array(binCount);
      let maxBinCount = 0;
      for (let i = 0; i < allWindowMuts.length; i++) {
        const frac = Math.max(0, Math.min(0.999999, (allWindowMuts[i]!.mut.site - winStart1) / Math.max(1, winLen)));
        const b = Math.floor(frac * binCount);
        binCounts[b]! += 1;
        if (binCounts[b]! > maxBinCount) maxBinCount = binCounts[b]!;
      }
      const binW = stripW / binCount;
      if (maxBinCount > 0) {
        for (let b = 0; b < binCount; b++) {
          const cnt = binCounts[b]!;
          if (cnt === 0) continue;
          const bh = (cnt / maxBinCount) * densMaxH * 0.88;
          const bx = stripMinX + b * binW + 0.3;
          const bw = Math.max(0.8, binW - 0.6);
          nodes.push({
            kind: 'rect',
            id: `mut-dens-bin-${b}`,
            x: bx,
            y: densBaseY - bh,
            width: bw,
            height: bh,
            rx: 0.4,
            fill: palSpec.accent,
            opacity: 0.16,
            bbox: makeBBox(bx, densBaseY - bh, bx + bw, densBaseY),
            meta: { role: 'lollipop-dot', value: `${cnt} mutation${cnt === 1 ? '' : 's'} in bin` },
          });
        }
      }

      // 3b. Smooth Gaussian KDE profile across 100% of allWindowMuts (zero 5' truncation!)
      const winSpan = Math.max(1, winEnd1 - winStart1);
      const sigmaBp = Math.max(18, winSpan * 0.015);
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
        for (let j = 0; j < allWindowMuts.length; j++) {
          const diff = coord - allWindowMuts[j]!.mut.site;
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
          const y = densBaseY - (vals[s]! / maxVal) * densMaxH;
          curveSegs.push(`${s === 0 ? 'M' : 'L'} ${fmt(xs[s]!)} ${fmt(y)}`);
        }
        const lineD = curveSegs.join(' ');
        const areaD = `M ${fmt(xs[0]!)} ${fmt(densBaseY)} ${curveSegs.join(' ').replace(/^M/, 'L')} L ${fmt(xs[sampleCount - 1]!)} ${fmt(densBaseY)} Z`;
        const curveBBox = makeBBox(stripMinX, densTopY, stripMaxX, densBaseY);

        nodes.push({
          kind: 'path',
          id: 'mut-dens-area',
          d: areaD,
          fill: palSpec.accent,
          opacity: 0.22,
          bbox: curveBBox,
          meta: {
            role: 'lollipop-dot',
            value: `Mutation density (${allWindowMuts.length} ${filterLabel})`,
            interactive: true,
          },
        });
        nodes.push({
          kind: 'path',
          id: 'mut-dens-curve',
          d: lineD,
          stroke: palSpec.accent,
          strokeWidth: 0.9,
          lineJoin: 'round',
          lineCap: 'round',
          opacity: 0.95,
          bbox: curveBBox,
          meta: { role: 'lollipop-dot' },
        });
      }

      // 3c. Discrete variant rug ticks along baseline (deduplicated to 0.75 pt x-resolution for crisp vector PDFs)
      const seenRugBucket = new Set<number>();
      for (let i = 0; i < allWindowMuts.length; i++) {
        const rec = allWindowMuts[i]!;
        const x = Math.max(stripMinX + 0.5, Math.min(stripMaxX - 0.5, mapX(rec.mut.site)));
        const bucket = Math.round(x * 1.33);
        if (seenRugBucket.has(bucket)) continue;
        seenRugBucket.add(bucket);
        nodes.push({
          kind: 'line',
          id: `mut-dens-rug-${i}`,
          x1: x,
          y1: densBaseY,
          x2: x,
          y2: densBaseY + rugH,
          stroke: resolveLollipopColor(rec),
          strokeWidth: 0.45,
          opacity: 0.72,
          bbox: makeBBox(x - 0.4, densBaseY, x + 0.4, densBaseY + rugH),
          meta: {
            role: 'lollipop-dot',
            nodeIndex: rec.nodeIndex,
            genomeSite: rec.mut.site,
            value: rec.label,
            interactive: true,
          },
        });
      }
    }
  } else if (showMutations && genomeMutationStyle === 'dots') {
    // Unlabeled beeswarm-stacked mutation dots across the full genome (zero text clutter!)
    const baseY = orfTopY - 2.0;
    const availH = Math.max(10, baseY - headerBottomY - 1.0);
    const dotR = 1.45;
    const minSepX = dotR * 2.15;
    const maxLanes = Math.max(2, Math.min(5, Math.floor(availH / 2.9)));
    const laneStepY = Math.min(3.1, Math.max(2.1, (availH - dotR * 2) / Math.max(1, maxLanes)));
    const laneLastX = new Array<number>(maxLanes).fill(-Infinity);

    // Evenly thin only if an extreme alignment has > 350 mutations in window
    const dotSource =
      allWindowMuts.length > 350
        ? stratifyMutationsAcrossGenome(allWindowMuts, winStart1, winEnd1, 350, mutationGeneFilter)
        : allWindowMuts;

    const placements: Array<{
      readonly rec: DisplayedMutationRecord;
      readonly x: number;
      readonly cy: number;
      readonly color: string;
      readonly overflowed: boolean;
    }> = [];

    for (let i = 0; i < dotSource.length; i++) {
      const rec = dotSource[i]!;
      const x = Math.max(stripMinX + dotR, Math.min(stripMaxX - dotR, mapX(rec.mut.site)));
      let chosenLane = -1;
      for (let l = 0; l < maxLanes; l++) {
        if (x - laneLastX[l]! >= minSepX) {
          chosenLane = l;
          break;
        }
      }
      let overflowed = false;
      if (chosenLane === -1) {
        overflowed = true;
        let bestLane = 0;
        for (let l = 1; l < maxLanes; l++) {
          if (laneLastX[l]! < laneLastX[bestLane]!) bestLane = l;
        }
        chosenLane = bestLane;
      }
      laneLastX[chosenLane] = x;
      const cy = Math.max(headerBottomY + dotR + 0.3, baseY - 1.8 - chosenLane * laneStepY);
      placements.push({ rec, x, cy, color: resolveLollipopColor(rec), overflowed });
    }

    // Subtle hairline stems down to ORF top
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      nodes.push({
        kind: 'line',
        id: `mut-dot-stem-${i}`,
        x1: p.x,
        y1: orfTopY,
        x2: p.x,
        y2: p.cy + dotR * 0.7,
        stroke: p.color,
        strokeWidth: 0.35,
        opacity: 0.45,
        bbox: makeBBox(p.x, p.cy + dotR * 0.7, p.x, orfTopY),
        meta: { role: 'lollipop-stem', nodeIndex: p.rec.nodeIndex, genomeSite: p.rec.mut.site },
      });
    }
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      nodes.push({
        kind: 'circle',
        id: `lollipop-dot-${i}`,
        cx: p.x,
        cy: p.cy,
        r: dotR,
        fill: p.color,
        stroke: '#FFFFFF',
        strokeWidth: 0.4,
        opacity: p.overflowed ? 0.72 : 0.94,
        bbox: makeBBox(p.x - dotR, p.cy - dotR, p.x + dotR, p.cy + dotR),
        meta: {
          role: 'lollipop-dot',
          nodeIndex: p.rec.nodeIndex,
          genomeSite: p.rec.mut.site,
          value: p.rec.label,
          interactive: true,
        },
      });
    }
  } else if (showMutations) {
    // Classic genome-wide stratified Lollipop stems + dots + multi-tier collision-free labels
    const dotYLow = orfTopY - 5.6;
    const dotYHigh = orfTopY - 9.4;

    const labelFontPt = 4.6;
    const lblMetric = measureTextPt('Ag', labelFontPt, 'bold');
    const tierStepY = Math.max(8.6, lblMetric.lineHeight + 3.1);
    const tier0BaseY = dotYHigh - 5.2;
    const availTierSpan = Math.max(0, tier0BaseY - lblMetric.ascent - headerBottomY);
    const maxTiers = Math.max(1, Math.min(3, 1 + Math.floor(availTierSpan / tierStepY)));

    const dotR = 2.05;
    const lollipopCoords: Array<{ rec: DisplayedMutationRecord; x: number; dotY: number; color: string }> = [];
    let lastHighX = -Infinity;
    let lastLowX = -Infinity;

    for (let i = 0; i < activeLollipopMuts.length; i++) {
      const rec = activeLollipopMuts[i]!;
      const x = Math.max(stripMinX + dotR, Math.min(stripMaxX - dotR, mapX(rec.mut.site)));
      const color = resolveLollipopColor(rec);

      let dotY = dotYHigh;
      if (x - lastHighX < dotR * 2.4 && x - lastLowX >= dotR * 2.4) {
        dotY = dotYLow;
        lastLowX = x;
      } else {
        dotY = dotYHigh;
        lastHighX = x;
      }
      lollipopCoords.push({ rec, x, dotY, color });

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

    if (lollipopCoords.length > 0) {
      const labelGap = 3.0;
      const ranked = lollipopCoords.map((lc, idx) => ({
        lc,
        idx,
        width: measureTextPt(lc.rec.label, labelFontPt, 'bold').width,
      }));
      ranked.sort((a, b) => {
        if (a.lc.rec.isPinned !== b.lc.rec.isPinned) return a.lc.rec.isPinned ? -1 : 1;
        const ra = genePriorityRank(a.lc.rec.mut.gene, mutationGeneFilter);
        const rb = genePriorityRank(b.lc.rec.mut.gene, mutationGeneFilter);
        if (ra !== rb) return ra - rb;
        if (b.lc.rec.descendantTipCount !== a.lc.rec.descendantTipCount) {
          return b.lc.rec.descendantTipCount - a.lc.rec.descendantTipCount;
        }
        return a.idx - b.idx;
      });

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

      chosenForLabel.sort((a, b) => a.lc.x - b.lc.x || a.idx - b.idx);

      const tierBuckets: Array<typeof ranked> = Array.from({ length: maxTiers }, () => []);
      const tierRightEdge = new Float64Array(maxTiers).fill(-Infinity);
      const tierUsedW = new Float64Array(maxTiers);

      for (const item of chosenForLabel) {
        const hw = item.width * 0.5;
        const idealCenter = Math.max(stripMinX + 0.5 + hw, Math.min(stripMaxX - 0.5 - hw, item.lc.x));
        const idealLeft = idealCenter - hw;

        let pickedTier = -1;
        for (let t = 0; t < maxTiers; t++) {
          if (
            idealLeft >= tierRightEdge[t]! + labelGap &&
            tierUsedW[t]! + item.width + (tierBuckets[t]!.length > 0 ? labelGap : 0) <= stripW - 2.0
          ) {
            pickedTier = t;
            break;
          }
        }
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

          const dotTopY = item.lc.dotY - dotR - 0.35;
          const dx = Math.abs(lx - item.lc.x);
          let leaderPath: string;
          if (dx < 0.8) {
            leaderPath = `M ${item.lc.x.toFixed(3)} ${dotTopY.toFixed(3)} L ${item.lc.x.toFixed(3)} ${tierBotY.toFixed(3)}`;
          } else {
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

      nodes.push(...leaderNodes, ...labelTextNodes);
    }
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

  const displayedCount = !showMutations
    ? 0
    : genomeMutationStyle === 'lollipops'
      ? activeLollipopMuts.length
      : genomeMutationStyle === 'dots'
        ? Math.min(350, allWindowMuts.length)
        : allWindowMuts.length;

  return {
    nodes,
    axisNodes,
    visibleLollipopTexts,
    visibleAxisTexts,
    renderedLollipopCount: displayedCount,
  };
}
