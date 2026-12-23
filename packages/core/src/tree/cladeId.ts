/**
 * Stable tip-ID clade identity, pure SHA-256 source fingerprinting,
 * deterministic topology operation replay, and stable annotation resolution.
 * Never depends on volatile render/node indexes across ladderize, reroot, or reload.
 */

import type {
  PhyloTree,
  StudyIsolatesConfig,
  VphyCladeLabelRef,
  VphyEmbeddedData,
  VphyStableAnnotations,
  VphyTopologyOp,
} from '../types.js';
import {
  extractSubtree,
  getPostorderIndices,
  getSubtreeTips,
  ladderizeTree,
  midpointRoot,
  pruneTips,
  rerootAtBranch,
} from './ops.js';

// =========================================================================
// Pure Synchronous SHA-256 (Browser + Worker + Node, zero Node built-ins)
// =========================================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Encode(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(++i);
      code = 0x10000 + (((code - 0xd800) << 10) | (next - 0xdc00));
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

export function sha256Hex(input: string): string {
  const bytes = utf8Encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const dv = new DataView(padded.buffer);
  const hiBits = Math.floor(bitLen / 0x100000000);
  const loBits = bitLen >>> 0;
  dv.setUint32(paddedLen - 8, hiBits, false);
  dv.setUint32(paddedLen - 4, loBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = dv.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export function computeSourceFingerprint(embedded?: VphyEmbeddedData | null): string | null {
  if (!embedded || !embedded.treeText) return null;
  const canonical = JSON.stringify({
    treeFormat: embedded.treeFormat,
    treeText: embedded.treeText,
    metadataText: embedded.metadataText ?? null,
    fastaText: embedded.fastaText ?? null,
    gff3Text: embedded.gff3Text ?? null,
    recombinationText: embedded.recombinationText ?? null,
  });
  return `sha256:${sha256Hex(canonical)}`;
}

// =========================================================================
// Stable Clade Identity (Complete Sorted Descendant Tip-ID Set)
// =========================================================================

export function getDescendantTipIds(tree: PhyloTree, nodeIdx: number): readonly string[] {
  if (nodeIdx < 0 || nodeIdx >= tree.nodeCount) return [];
  const tipIdxs = getSubtreeTips(tree, nodeIdx);
  const names: string[] = [];
  for (let i = 0; i < tipIdxs.length; i++) {
    const name = tree.names[tipIdxs[i]!] ?? '';
    if (name) names.push(name);
  }
  names.sort();
  return names;
}

export function getOriginalTipIds(tree: PhyloTree): readonly string[] {
  const names: string[] = [];
  for (let i = 0; i < tree.tipIndices.length; i++) {
    const name = tree.names[tree.tipIndices[i]!] ?? '';
    if (name) names.push(name);
  }
  names.sort();
  return names;
}

function exactMultisetMatch(actual: readonly string[], targetSorted: readonly string[]): boolean {
  if (actual.length !== targetSorted.length) return false;
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] !== targetSorted[i]) return false;
  }
  return true;
}

/**
 * Find the unique node whose complete descendant tip-ID set equals `targetTipIds`.
 * O(N) iterative postorder; completely immune to ladderizing, rerooting, or node re-indexing.
 */
export function findNodeByDescendantTipIds(
  tree: PhyloTree,
  targetTipIds: readonly string[]
): number | null {
  if (targetTipIds.length === 0) return null;
  const targetSorted = [...targetTipIds].sort();
  const targetCount = targetSorted.length;

  // Fast path for single tip
  if (targetCount === 1) {
    const wanted = targetSorted[0]!;
    for (let i = 0; i < tree.tipIndices.length; i++) {
      const idx = tree.tipIndices[i]!;
      if (tree.names[idx] === wanted) return idx;
    }
    return null;
  }

  const targetSet = new Set<string>(targetSorted);
  const post = getPostorderIndices(tree);
  const totalTips = new Int32Array(tree.nodeCount);
  const matchedTips = new Int32Array(tree.nodeCount);

  for (let i = 0; i < post.length; i++) {
    const u = post[i]!;
    if (tree.isTip[u]) {
      totalTips[u] = 1;
      matchedTips[u] = targetSet.has(tree.names[u] ?? '') ? 1 : 0;
    } else {
      let t = 0;
      let m = 0;
      for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
        t += totalTips[c]!;
        m += matchedTips[c]!;
      }
      totalTips[u] = t;
      matchedTips[u] = m;
    }

    if (totalTips[u] === targetCount && matchedTips[u] === targetCount) {
      // Exact membership verification (guards against duplicate taxon names)
      const actual = getDescendantTipIds(tree, u);
      if (exactMultisetMatch(actual, targetSorted)) {
        return u;
      }
    }
  }

  return null;
}

/**
 * Find the branch (childNodeIndex) matching the unrooted bipartition defined by `cladeTipIds`.
 * Handles both direct clades and complement clades (when a prior rooting flipped orientation).
 */
export function findBranchBySplitTipIds(
  tree: PhyloTree,
  cladeTipIds: readonly string[]
): { readonly nodeIndex: number; readonly flipped: boolean } | null {
  const direct = findNodeByDescendantTipIds(tree, cladeTipIds);
  if (direct !== null && direct !== tree.rootIndex) {
    return { nodeIndex: direct, flipped: false };
  }

  // Try complement split
  const targetSet = new Set<string>(cladeTipIds);
  const complement: string[] = [];
  for (let i = 0; i < tree.tipIndices.length; i++) {
    const name = tree.names[tree.tipIndices[i]!] ?? '';
    if (name && !targetSet.has(name)) {
      complement.push(name);
    }
  }
  if (complement.length > 0 && complement.length < tree.tipCount) {
    const compNode = findNodeByDescendantTipIds(tree, complement);
    if (compNode !== null && compNode !== tree.rootIndex) {
      return { nodeIndex: compNode, flipped: true };
    }
  }
  return null;
}

// =========================================================================
// Deterministic Topology Operation Replay
// =========================================================================

export interface TopologyReplayResult {
  readonly activeTree: PhyloTree;
  /** Full tree immediately before the first focus-subtree op (for Return to Full Tree) */
  readonly fullTreeBeforeFocus: PhyloTree | null;
  /** Ordered stack of ancestor trees for nested focus operations */
  readonly focusStack: readonly PhyloTree[];
  /** Number of focus-subtree ops successfully applied */
  readonly focusDepth: number;
  /** True when at least one focus-subtree op failed to resolve (caller must fall back honestly) */
  readonly focusResolutionFailed: boolean;
  /** Human-readable unresolved topology operations */
  readonly unresolved: readonly string[];
}

export function replayTopologyOps(
  sourceTree: PhyloTree,
  ops: readonly VphyTopologyOp[]
): TopologyReplayResult {
  let current = sourceTree;
  let fullTreeBeforeFocus: PhyloTree | null = null;
  const focusStack: PhyloTree[] = [];
  let focusDepth = 0;
  let focusResolutionFailed = false;
  const unresolved: string[] = [];

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]!;
    if (op.op === 'midpoint-root') {
      current = midpointRoot(current);
    } else if (op.op === 'reroot-branch' || op.op === 'best-fit-root') {
      const match = findBranchBySplitTipIds(current, op.cladeTipIds);
      if (!match) {
        unresolved.push(
          `${op.op === 'best-fit-root' ? 'Best-fit root' : 'Reroot'} branch (${op.cladeTipIds.length} tips) could not be resolved.`
        );
        continue;
      }
      const frac = match.flipped ? 1 - op.fraction : op.fraction;
      current = rerootAtBranch(current, match.nodeIndex, frac);
    } else if (op.op === 'ladderize') {
      current = ladderizeTree(current, op.direction);
    } else if (op.op === 'prune-tips') {
      const tipNameToIdx = new Map<string, number>();
      for (let t = 0; t < current.tipIndices.length; t++) {
        const idx = current.tipIndices[t]!;
        tipNameToIdx.set(current.names[idx] ?? '', idx);
      }
      const dropIndices: number[] = [];
      let missing = 0;
      for (let k = 0; k < op.tipIds.length; k++) {
        const idx = tipNameToIdx.get(op.tipIds[k]!);
        if (idx !== undefined) dropIndices.push(idx);
        else missing++;
      }
      if (dropIndices.length === 0) {
        unresolved.push(`Prune operation (${op.tipIds.length} tips) matched 0 tips.`);
        continue;
      }
      if (current.tipCount - dropIndices.length < 2) {
        unresolved.push(`Prune operation would leave fewer than 2 tips and was skipped.`);
        continue;
      }
      if (missing > 0) {
        unresolved.push(`Prune operation skipped ${missing} missing tip ID(s).`);
      }
      current = pruneTips(current, dropIndices);
    } else if (op.op === 'focus-subtree') {
      const nodeIdx = findNodeByDescendantTipIds(current, op.cladeTipIds);
      if (nodeIdx === null || current.isTip[nodeIdx]) {
        focusResolutionFailed = true;
        unresolved.push(
          `Focused subtree (${op.cladeTipIds.length} tips: ${op.cladeTipIds.slice(0, 3).join(', ')}${op.cladeTipIds.length > 3 ? ', …' : ''}) could not be resolved in source tree.`
        );
        // Honest fallback: stop replaying further focus ops and revert to full pre-focus tree
        const fallbackTree = fullTreeBeforeFocus ?? current;
        return {
          activeTree: fallbackTree,
          fullTreeBeforeFocus: null,
          focusStack: [],
          focusDepth: 0,
          focusResolutionFailed: true,
          unresolved,
        };
      }
      if (fullTreeBeforeFocus === null) {
        fullTreeBeforeFocus = current;
      }
      focusStack.push(current);
      current = extractSubtree(current, nodeIdx);
      focusDepth++;
    }
  }

  return {
    activeTree: current,
    fullTreeBeforeFocus,
    focusStack,
    focusDepth,
    focusResolutionFailed,
    unresolved,
  };
}

export interface FocalSelectionAnalysis {
  /** Resolved valid tip names present in `tree` */
  readonly resolvedTipNames: readonly string[];
  /** True iff `resolvedTipNames` equals the complete descendant set of a single internal node */
  readonly isMonophyletic: boolean;
  /** Internal node index if strictly monophyletic, else null */
  readonly monophyleticNodeIndex: number | null;
  /** Lowest common ancestor (MRCA) node index covering all resolved focal tips */
  readonly mrcaNodeIndex: number | null;
  /** Complete descendant tip names of the MRCA (including any intervening non-focal tips — NEVER dropped!) */
  readonly mrcaDescendantTipNames: readonly string[];
  /** True when the MRCA contains intervening non-focal tips */
  readonly mrcaContainsInterveningTips: boolean;
  /** All maximal strictly monophyletic clades (>= 2 tips) whose descendants are 100% inside the focal set */
  readonly maximalMonophyleticClades: readonly {
    readonly nodeIndex: number;
    readonly tipIds: readonly string[];
  }[];
  /** Recommended honest inset clade node (monophyletic node if pure; else largest pure subclade >= 2 tips, or MRCA retaining intervening tips) */
  readonly recommendedInsetNodeIndex: number | null;
  /** Complete descendant tip IDs of `recommendedInsetNodeIndex` */
  readonly recommendedInsetTipIds: readonly string[];
}

/**
 * Analyze a focal tip selection honestly for Overview + Inset composition.
 * NEVER drops intervening tips to fabricate a fake monophyletic clade.
 */
export function analyzeFocalTipSelection(
  tree: PhyloTree,
  selectedTipNames: readonly string[]
): FocalSelectionAnalysis {
  const validNameSet = new Set<string>();
  for (let i = 0; i < tree.tipIndices.length; i++) {
    const nm = tree.names[tree.tipIndices[i]!] ?? '';
    if (nm) validNameSet.add(nm);
  }
  const resolvedSet = new Set<string>();
  for (let i = 0; i < selectedTipNames.length; i++) {
    const nm = selectedTipNames[i]!;
    if (validNameSet.has(nm)) resolvedSet.add(nm);
  }
  const resolvedTipNames = Array.from(resolvedSet).sort();
  if (resolvedTipNames.length === 0) {
    return {
      resolvedTipNames: [],
      isMonophyletic: false,
      monophyleticNodeIndex: null,
      mrcaNodeIndex: null,
      mrcaDescendantTipNames: [],
      mrcaContainsInterveningTips: false,
      maximalMonophyleticClades: [],
      recommendedInsetNodeIndex: null,
      recommendedInsetTipIds: [],
    };
  }

  const exactNode =
    resolvedTipNames.length >= 2 ? findNodeByDescendantTipIds(tree, resolvedTipNames) : null;
  if (exactNode !== null && !tree.isTip[exactNode]) {
    return {
      resolvedTipNames,
      isMonophyletic: true,
      monophyleticNodeIndex: exactNode,
      mrcaNodeIndex: exactNode,
      mrcaDescendantTipNames: resolvedTipNames,
      mrcaContainsInterveningTips: false,
      maximalMonophyleticClades: [{ nodeIndex: exactNode, tipIds: resolvedTipNames }],
      recommendedInsetNodeIndex: exactNode,
      recommendedInsetTipIds: resolvedTipNames,
    };
  }

  // Postorder: compute total descendant tips and matched focal descendant tips per node
  const post = getPostorderIndices(tree);
  const totalTips = new Int32Array(tree.nodeCount);
  const matchedTips = new Int32Array(tree.nodeCount);
  const isPureFocal = new Uint8Array(tree.nodeCount);
  const targetCount = resolvedTipNames.length;
  let mrcaNodeIndex: number | null = null;

  for (let i = 0; i < post.length; i++) {
    const u = post[i]!;
    if (tree.isTip[u]) {
      totalTips[u] = 1;
      const hit = resolvedSet.has(tree.names[u] ?? '') ? 1 : 0;
      matchedTips[u] = hit;
      isPureFocal[u] = hit;
    } else {
      let t = 0;
      let m = 0;
      for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
        t += totalTips[c]!;
        m += matchedTips[c]!;
      }
      totalTips[u] = t;
      matchedTips[u] = m;
      isPureFocal[u] = t > 0 && m === t ? 1 : 0;
      if (mrcaNodeIndex === null && m === targetCount) {
        mrcaNodeIndex = u;
      }
    }
  }

  // Collect maximal pure monophyletic focal clades (>= 2 tips, parent is NOT pure focal)
  const maximal: Array<{ nodeIndex: number; tipIds: readonly string[] }> = [];
  for (let u = 0; u < tree.nodeCount; u++) {
    if (tree.isTip[u] || totalTips[u]! < 2 || isPureFocal[u] !== 1) continue;
    const p = tree.parent[u]!;
    if (p === -1 || isPureFocal[p] !== 1) {
      maximal.push({ nodeIndex: u, tipIds: getDescendantTipIds(tree, u) });
    }
  }
  maximal.sort((a, b) => b.tipIds.length - a.tipIds.length || a.nodeIndex - b.nodeIndex);

  const mrcaDesc = mrcaNodeIndex !== null ? getDescendantTipIds(tree, mrcaNodeIndex) : [];
  const mrcaContainsInterveningTips = mrcaDesc.length > resolvedTipNames.length;

  // Honest recommendation: prefer largest true monophyletic focal subclade (>= 2 tips) if one exists
  // and isn't tiny relative to selection; otherwise use the true MRCA keeping ALL intervening tips intact!
  let recommendedNode: number | null = null;
  if (maximal.length > 0 && maximal[0]!.tipIds.length >= 2) {
    recommendedNode = maximal[0]!.nodeIndex;
  } else if (mrcaNodeIndex !== null && !tree.isTip[mrcaNodeIndex]) {
    recommendedNode = mrcaNodeIndex;
  }

  return {
    resolvedTipNames,
    isMonophyletic: false,
    monophyleticNodeIndex: null,
    mrcaNodeIndex,
    mrcaDescendantTipNames: mrcaDesc,
    mrcaContainsInterveningTips,
    maximalMonophyleticClades: maximal,
    recommendedInsetNodeIndex: recommendedNode,
    recommendedInsetTipIds:
      recommendedNode !== null ? getDescendantTipIds(tree, recommendedNode) : [],
  };
}

// =========================================================================
// Stable Annotation Extraction & Resolution
// =========================================================================

export function extractStableAnnotations(
  tree: PhyloTree,
  input: {
    readonly collapsedNodeIds: readonly number[];
    readonly pinnedMutationNodeIds: readonly number[];
    readonly customCladeLabels: Readonly<Record<number, string>>;
    readonly focalTipIds: readonly number[];
    readonly studyIsolates?: StudyIsolatesConfig | null;
    readonly insetCladeTipIds?: readonly string[];
    readonly overviewHighlightTipIds?: readonly string[];
  }
): VphyStableAnnotations {
  const collapsedClades: (readonly string[])[] = [];
  for (const nid of input.collapsedNodeIds) {
    if (nid >= 0 && nid < tree.nodeCount && !tree.isTip[nid]) {
      const tips = getDescendantTipIds(tree, nid);
      if (tips.length > 0) collapsedClades.push(tips);
    }
  }

  const pinnedMutationBranches: (readonly string[])[] = [];
  for (const nid of input.pinnedMutationNodeIds) {
    if (nid >= 0 && nid < tree.nodeCount) {
      const tips = getDescendantTipIds(tree, nid);
      if (tips.length > 0) pinnedMutationBranches.push(tips);
    }
  }

  const customCladeLabels: VphyCladeLabelRef[] = [];
  for (const [k, label] of Object.entries(input.customCladeLabels)) {
    const nid = Number(k);
    if (Number.isInteger(nid) && nid >= 0 && nid < tree.nodeCount && label.trim()) {
      const tips = getDescendantTipIds(tree, nid);
      if (tips.length > 0) {
        customCladeLabels.push({ tipIds: tips, label });
      }
    }
  }

  const pinnedFocalTipIds: string[] = [];
  for (const nid of input.focalTipIds) {
    if (nid >= 0 && nid < tree.nodeCount && tree.isTip[nid]) {
      const name = tree.names[nid];
      if (name) pinnedFocalTipIds.push(name);
    }
  }
  pinnedFocalTipIds.sort();

  const studyIsolateTipIds = [...(input.studyIsolates?.tipIds ?? [])].sort();
  const insetCladeTipIds = input.insetCladeTipIds ? [...input.insetCladeTipIds].sort() : undefined;
  const overviewHighlightTipIds = input.overviewHighlightTipIds
    ? [...input.overviewHighlightTipIds].sort()
    : undefined;

  return {
    collapsedClades,
    pinnedMutationBranches,
    customCladeLabels,
    pinnedFocalTipIds,
    studyIsolateTipIds,
    ...(insetCladeTipIds && insetCladeTipIds.length > 0 ? { insetCladeTipIds } : {}),
    ...(overviewHighlightTipIds && overviewHighlightTipIds.length > 0
      ? { overviewHighlightTipIds }
      : {}),
  };
}

export interface ResolvedStableAnnotations {
  readonly collapsedNodeIds: readonly number[];
  readonly pinnedMutationNodeIds: readonly number[];
  readonly customCladeLabels: Readonly<Record<number, string>>;
  readonly focalTipIds: readonly number[];
  readonly studyIsolateTipIds: readonly string[];
  readonly insetCladeTipIds: readonly string[];
  readonly overviewHighlightTipIds: readonly string[];
  readonly unresolved: readonly string[];
}

export function resolveStableAnnotations(
  tree: PhyloTree,
  annotations: VphyStableAnnotations
): ResolvedStableAnnotations {
  const unresolved: string[] = [];
  const collapsedNodeIds: number[] = [];
  const pinnedMutationNodeIds: number[] = [];
  const customCladeLabels: Record<number, string> = {};
  const focalTipIds: number[] = [];
  const studyIsolateTipIds: string[] = [];
  const insetCladeTipIds: string[] = [];
  const overviewHighlightTipIds: string[] = [];

  const tipNameToIdx = new Map<string, number>();
  for (let i = 0; i < tree.tipIndices.length; i++) {
    const idx = tree.tipIndices[i]!;
    tipNameToIdx.set(tree.names[idx] ?? '', idx);
  }

  for (const cladeTips of annotations.collapsedClades) {
    const nid = findNodeByDescendantTipIds(tree, cladeTips);
    if (nid !== null && !tree.isTip[nid]) {
      collapsedNodeIds.push(nid);
    } else {
      unresolved.push(`Collapsed clade (${cladeTips.length} tips) could not be resolved.`);
    }
  }

  for (const branchTips of annotations.pinnedMutationBranches) {
    const nid = findNodeByDescendantTipIds(tree, branchTips);
    if (nid !== null) {
      pinnedMutationNodeIds.push(nid);
    } else {
      unresolved.push(`Pinned mutation branch (${branchTips.length} tips) could not be resolved.`);
    }
  }

  for (const ref of annotations.customCladeLabels) {
    const nid = findNodeByDescendantTipIds(tree, ref.tipIds);
    if (nid !== null) {
      customCladeLabels[nid] = ref.label;
    } else {
      unresolved.push(`Custom clade label "${ref.label}" (${ref.tipIds.length} tips) could not be resolved.`);
    }
  }

  for (const tipId of annotations.pinnedFocalTipIds) {
    const idx = tipNameToIdx.get(tipId);
    if (idx !== undefined) {
      focalTipIds.push(idx);
    } else {
      unresolved.push(`Pinned focal tip "${tipId}" is absent from active tree.`);
    }
  }

  for (const tipId of annotations.studyIsolateTipIds) {
    if (tipNameToIdx.has(tipId)) {
      studyIsolateTipIds.push(tipId);
    } else {
      unresolved.push(`Pinned study isolate "${tipId}" is absent from active tree.`);
    }
  }

  if (annotations.insetCladeTipIds && annotations.insetCladeTipIds.length > 0) {
    const exactInset = findNodeByDescendantTipIds(tree, annotations.insetCladeTipIds);
    if (exactInset !== null && !tree.isTip[exactInset]) {
      insetCladeTipIds.push(...getDescendantTipIds(tree, exactInset));
    } else {
      const present = annotations.insetCladeTipIds.filter((t) => tipNameToIdx.has(t));
      if (present.length >= 2) {
        const analysis = analyzeFocalTipSelection(tree, present);
        if (analysis.recommendedInsetTipIds.length >= 2) {
          insetCladeTipIds.push(...analysis.recommendedInsetTipIds);
        }
      }
      unresolved.push(
        `Saved Panel B inset clade (${annotations.insetCladeTipIds.length} tips) did not match an exact clade in the restored tree.`
      );
    }
  }

  if (annotations.overviewHighlightTipIds && annotations.overviewHighlightTipIds.length > 0) {
    for (const tipId of annotations.overviewHighlightTipIds) {
      if (tipNameToIdx.has(tipId)) {
        overviewHighlightTipIds.push(tipId);
      }
    }
  }

  return {
    collapsedNodeIds,
    pinnedMutationNodeIds,
    customCladeLabels,
    focalTipIds,
    studyIsolateTipIds,
    insetCladeTipIds,
    overviewHighlightTipIds,
    unresolved,
  };
}
