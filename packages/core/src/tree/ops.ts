/**
 * Iterative phylogenetic tree operations: traversals, midpoint rooting, arbitrary branch rerooting,
 * ladderizing up/down, clade collapse helpers, tip date resolution, and regex search.
 * All algorithms are O(N) iterative (zero recursion stack risk on 5,000+ tip trees).
 */

import type { BranchColorMode, MetadataTable, NodeAnnotation, PhyloTree } from '../types.js';
import { buildPhyloTree, type MutableNodeRecord } from '../parsers/builder.js';
import { extractDateFromLabel, parseDecimalDate } from './dates.js';

export function getChildren(tree: PhyloTree, nodeIdx: number): number[] {
  const out: number[] = [];
  for (let c = tree.firstChild[nodeIdx]!; c !== -1; c = tree.nextSibling[c]!) {
    out.push(c);
  }
  return out;
}

/**
 * Safe non-negative branch length for distance/layout calculations (missing or negative -> 0).
 */
export function safeBranchLength(tree: PhyloTree, nodeIdx: number): number {
  if (nodeIdx === tree.rootIndex) return 0;
  const bl = tree.branchLength[nodeIdx]!;
  if (!Number.isFinite(bl) || bl < 0) return 0;
  return bl;
}

/**
 * Since PhyloTree is always stored in preorder (0..nodeCount-1), postorder is simply reverse preorder!
 */
export function getPostorderIndices(tree: PhyloTree): Int32Array {
  const n = tree.nodeCount;
  const order = new Int32Array(n);
  // Compute explicit BFS/DFS postorder just in case rootIndex != 0
  const stack: number[] = [tree.rootIndex];
  let idx = n - 1;
  while (stack.length > 0) {
    const u = stack.pop()!;
    order[idx--] = u;
    for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
      stack.push(c);
    }
  }
  return order;
}

export function getSubtreeTipCounts(tree: PhyloTree): Int32Array {
  const post = getPostorderIndices(tree);
  const counts = new Int32Array(tree.nodeCount);
  for (let i = 0; i < post.length; i++) {
    const u = post[i]!;
    if (tree.isTip[u]) {
      counts[u] = 1;
    } else {
      let sum = 0;
      for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
        sum += counts[c]!;
      }
      counts[u] = sum;
    }
  }
  return counts;
}

export function getSubtreeTips(tree: PhyloTree, nodeIdx: number): number[] {
  const tips: number[] = [];
  const stack: number[] = [nodeIdx];
  while (stack.length > 0) {
    const u = stack.pop()!;
    if (tree.isTip[u]) {
      tips.push(u);
    } else {
      const ch = getChildren(tree, u);
      for (let k = ch.length - 1; k >= 0; k--) {
        stack.push(ch[k]!);
      }
    }
  }
  return tips;
}

export function getRootToTipDistances(tree: PhyloTree): Float64Array {
  const dist = new Float64Array(tree.nodeCount);
  const stack: number[] = [tree.rootIndex];
  while (stack.length > 0) {
    const u = stack.pop()!;
    const du = dist[u]!;
    for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
      dist[c] = du + safeBranchLength(tree, c);
      stack.push(c);
    }
  }
  return dist;
}

/**
 * Ladderize tree by sorting sibling order at every internal node by subtree tip count.
 * 'up' places larger clades toward the bottom (ascending); 'down' places larger clades toward the top (descending).
 */
export function ladderizeTree(tree: PhyloTree, direction: 'up' | 'down'): PhyloTree {
  const tipCounts = getSubtreeTipCounts(tree);
  const records: MutableNodeRecord[] = new Array(tree.nodeCount);

  for (let u = 0; u < tree.nodeCount; u++) {
    const ch = getChildren(tree, u);
    if (ch.length > 1) {
      ch.sort((a, b) => {
        const diff = tipCounts[a]! - tipCounts[b]!;
        if (diff !== 0) return direction === 'up' ? diff : -diff;
        return a - b;
      });
    }
    records[u] = {
      parent: tree.parent[u]!,
      children: ch,
      branchLength: tree.branchLength[u]!,
      name: tree.names[u] ?? '',
      annotation: tree.annotations[u] ?? null,
    };
  }

  return buildPhyloTree(records, tree.rootIndex, tree.sourceFormat, tree.maxTipDate, {
    branchUnit: tree.branchUnit,
    calendarAnchor: tree.calendarAnchor ?? tree.maxTipDate,
  });
}

interface UndirectedNeighbor {
  to: number;
  length: number;
  /** Original directed child node index that owns this branch's support/length annotation */
  branchOwner: number;
}

function buildUndirectedAdjacency(tree: PhyloTree): UndirectedNeighbor[][] {
  const adj: UndirectedNeighbor[][] = Array.from({ length: tree.nodeCount }, () => []);
  for (let u = 0; u < tree.nodeCount; u++) {
    const p = tree.parent[u]!;
    if (p === -1) continue;
    const len = safeBranchLength(tree, u);
    adj[p]!.push({ to: u, length: len, branchOwner: u });
    adj[u]!.push({ to: p, length: len, branchOwner: u });
  }
  return adj;
}

/**
 * Reroot a tree on the branch connecting (parent[childNodeIndex], childNodeIndex).
 * fraction ∈ [0, 1] is the fraction of that branch measured FROM parent TOWARD child:
 *   - newRoot -> child length = (1 - fraction) * L
 *   - newRoot -> parent length = fraction * L
 * Collapses the old degree-2 root cleanly so no redundant unary nodes remain.
 */
export function rerootAtBranch(tree: PhyloTree, childNodeIndex: number, fraction = 0.5): PhyloTree {
  if (childNodeIndex < 0 || childNodeIndex >= tree.nodeCount) {
    throw new Error(`Invalid childNodeIndex ${childNodeIndex}`);
  }
  const oldParent = tree.parent[childNodeIndex]!;
  if (oldParent === -1) {
    return tree; // Already root
  }

  const clampedFrac = Math.max(0, Math.min(1, fraction));
  const edgeLen = safeBranchLength(tree, childNodeIndex);
  const lenToChild = edgeLen * (1 - clampedFrac);
  const lenToParent = edgeLen * clampedFrac;

  // If rerooting directly on an edge incident to a degree-2 root, simply rebalance its two child lengths
  if (oldParent === tree.rootIndex && tree.childCount[oldParent] === 2) {
    const ch = getChildren(tree, oldParent);
    const other = ch[0] === childNodeIndex ? ch[1]! : ch[0]!;
    const total = safeBranchLength(tree, childNodeIndex) + safeBranchLength(tree, other);
    const newChildLen = lenToChild;
    const newOtherLen = Math.max(0, total - newChildLen);

    const records: MutableNodeRecord[] = new Array(tree.nodeCount);
    for (let u = 0; u < tree.nodeCount; u++) {
      let bl = tree.branchLength[u]!;
      if (u === childNodeIndex) bl = newChildLen;
      else if (u === other) bl = newOtherLen;
      records[u] = {
        parent: tree.parent[u]!,
        children: getChildren(tree, u),
        branchLength: bl,
        name: tree.names[u] ?? '',
        annotation: tree.annotations[u] ?? null,
      };
    }
    return buildPhyloTree(records, tree.rootIndex, tree.sourceFormat, tree.maxTipDate, {
      branchUnit: tree.branchUnit,
      calendarAnchor: tree.calendarAnchor ?? tree.maxTipDate,
    });
  }

  // Build undirected adjacency and suppress old root if degree == 2
  const adj = buildUndirectedAdjacency(tree);
  const oldRoot = tree.rootIndex;
  let suppressedOldRoot = false;
  if (adj[oldRoot]!.length === 2 && oldParent !== oldRoot && childNodeIndex !== oldRoot) {
    const e0 = adj[oldRoot]![0]!;
    const e1 = adj[oldRoot]![1]!;
    const combinedLen = e0.length + e1.length;
    // Remove oldRoot from e0.to and e1.to, connect them directly
    adj[e0.to] = adj[e0.to]!.filter((x) => x.to !== oldRoot);
    adj[e1.to] = adj[e1.to]!.filter((x) => x.to !== oldRoot);
    adj[e0.to]!.push({ to: e1.to, length: combinedLen, branchOwner: e1.branchOwner });
    adj[e1.to]!.push({ to: e0.to, length: combinedLen, branchOwner: e0.branchOwner });
    adj[oldRoot] = [];
    suppressedOldRoot = true;
  }

  // Remove the split edge (oldParent <-> childNodeIndex) and attach both to a new root
  adj[oldParent] = adj[oldParent]!.filter((x) => x.to !== childNodeIndex);
  adj[childNodeIndex] = adj[childNodeIndex]!.filter((x) => x.to !== oldParent);

  const newRootId = tree.nodeCount;
  adj.push([
    { to: childNodeIndex, length: lenToChild, branchOwner: childNodeIndex },
    { to: oldParent, length: lenToParent, branchOwner: childNodeIndex },
  ]);

  // Iterative BFS/DFS to orient all edges away from newRootId
  const records: MutableNodeRecord[] = [];
  const oldToRec = new Int32Array(tree.nodeCount + 1).fill(-1);

  const allocRec = (
    origNode: number,
    parentRec: number,
    bl: number,
    name: string,
    annotation: NodeAnnotation | null
  ): number => {
    const id = records.length;
    records.push({
      parent: parentRec,
      children: [],
      branchLength: bl,
      name,
      annotation,
    });
    if (parentRec !== -1) {
      records[parentRec]!.children.push(id);
    }
    oldToRec[origNode] = id;
    return id;
  };

  const rootRec = allocRec(newRootId, -1, Number.NaN, '', null);
  const visited = new Uint8Array(tree.nodeCount + 1);
  visited[newRootId] = 1;

  const stack: Array<{ orig: number; rec: number }> = [{ orig: newRootId, rec: rootRec }];
  while (stack.length > 0) {
    const { orig, rec } = stack.pop()!;
    const neighbors = adj[orig]!;
    for (let k = 0; k < neighbors.length; k++) {
      const nb = neighbors[k]!;
      if (visited[nb.to]) continue;
      visited[nb.to] = 1;
      const origName = nb.to < tree.nodeCount ? (tree.names[nb.to] ?? '') : '';
      // Preserve tip annotations on tips; on internal nodes preserve support/traits from branch owner
      let ann: NodeAnnotation | null = null;
      if (nb.to < tree.nodeCount) {
        if (tree.isTip[nb.to]) {
          ann = tree.annotations[nb.to] ?? null;
        } else {
          ann = tree.annotations[nb.branchOwner] ?? tree.annotations[nb.to] ?? null;
        }
      }
      const childRec = allocRec(nb.to, rec, nb.length, origName, ann);
      stack.push({ orig: nb.to, rec: childRec });
    }
  }

  // Silence unused variable warning while documenting suppression
  void suppressedOldRoot;

  return buildPhyloTree(records, rootRec, tree.sourceFormat, tree.maxTipDate, {
    branchUnit: tree.branchUnit,
    calendarAnchor: tree.calendarAnchor ?? tree.maxTipDate,
  });
}

/**
 * Exact O(N) iterative midpoint rooting via two-pass tree diameter search.
 */
export function midpointRoot(tree: PhyloTree): PhyloTree {
  if (tree.tipCount < 2) return tree;
  const adj = buildUndirectedAdjacency(tree);

  const farthestFrom = (start: number): { farthest: number; dist: Float64Array; prev: Int32Array } => {
    const dist = new Float64Array(tree.nodeCount).fill(-1);
    const prev = new Int32Array(tree.nodeCount).fill(-1);
    const stack: number[] = [start];
    dist[start] = 0;
    let bestNode = start;
    let bestDist = -1;

    while (stack.length > 0) {
      const u = stack.pop()!;
      const du = dist[u]!;
      if (tree.isTip[u] && du > bestDist) {
        bestDist = du;
        bestNode = u;
      }
      const nbs = adj[u]!;
      for (let k = 0; k < nbs.length; k++) {
        const nb = nbs[k]!;
        if (dist[nb.to]! < 0) {
          dist[nb.to] = du + nb.length;
          prev[nb.to] = u;
          stack.push(nb.to);
        }
      }
    }
    return { farthest: bestNode, dist, prev };
  };

  const pass1 = farthestFrom(tree.tipIndices[0]!);
  const pass2 = farthestFrom(pass1.farthest);
  const diameter = pass2.dist[pass2.farthest]!;
  if (diameter <= 0) return tree;

  const half = diameter / 2;

  // Walk from pass2.farthest back to pass1.farthest along prev[] to find edge straddling half
  let curr = pass2.farthest;
  while (curr !== -1) {
    const p = pass2.prev[curr]!;
    if (p === -1) break;
    const dCurr = pass2.dist[curr]!;
    const dPrev = pass2.dist[p]!;
    if (dPrev <= half && dCurr >= half) {
      // Edge between p and curr contains the midpoint!
      const edgeLen = dCurr - dPrev;
      const distFromPrev = half - dPrev;
      // Map undirected edge (p, curr) to directed (tree.parent[child], child)
      if (tree.parent[curr] === p) {
        const frac = edgeLen > 0 ? distFromPrev / edgeLen : 0.5;
        return rerootAtBranch(tree, curr, frac);
      } else {
        // tree.parent[p] === curr
        const distFromCurr = edgeLen - distFromPrev;
        const frac = edgeLen > 0 ? distFromCurr / edgeLen : 0.5;
        return rerootAtBranch(tree, p, frac);
      }
    }
    curr = p;
  }

  return tree;
}

export interface TreeSearchMatch {
  readonly nodeIndex: number;
  readonly tipName: string;
  readonly matchedIn: readonly string[];
}

export interface SearchRegexValidation {
  readonly valid: boolean;
  readonly regex: RegExp | null;
  readonly error: string | null;
}

/**
 * Validate regex syntax explicitly so the UI can distinguish invalid regex patterns
 * (e.g. `[` or `(unclosed`) from valid zero-hit queries while retaining the last valid selection.
 */
export function validateSearchRegex(query: string): SearchRegexValidation {
  const trimmed = query.trim();
  if (!trimmed) {
    return { valid: true, regex: null, error: null };
  }
  try {
    const regex = new RegExp(trimmed, 'i');
    return { valid: true, regex, error: null };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const cleaned = rawMsg.replace(/^Invalid regular expression:\s*\/.*?\/[a-z]*:\s*/i, '');
    return { valid: false, regex: null, error: cleaned || 'Invalid regular expression' };
  }
}

/**
 * Regex search across tip names, BEAST traits, and attached metadata columns.
 * Falls back to case-insensitive literal substring match if the regex syntax is invalid.
 */
export function searchTree(
  tree: PhyloTree,
  query: string,
  metadata?: MetadataTable | null
): TreeSearchMatch[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const check = validateSearchRegex(trimmed);
  let regex: RegExp;
  if (check.valid && check.regex) {
    regex = check.regex;
  } else {
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    regex = new RegExp(escaped, 'i');
  }

  const matches: TreeSearchMatch[] = [];
  for (let i = 0; i < tree.tipIndices.length; i++) {
    const nodeIndex = tree.tipIndices[i]!;
    const tipName = tree.names[nodeIndex] ?? '';
    const matchedIn: string[] = [];

    if (regex.test(tipName)) {
      matchedIn.push('taxon');
    }

    const ann = tree.annotations[nodeIndex];
    if (ann) {
      for (const [k, v] of Object.entries(ann.traits)) {
        if (regex.test(String(v))) {
          matchedIn.push(`trait:${k}`);
        }
      }
    }

    const row = metadata?.rowsByTipName[tipName];
    if (row) {
      for (const [col, val] of Object.entries(row)) {
        if (val !== null && val !== undefined && regex.test(String(val))) {
          matchedIn.push(col);
        }
      }
    }

    if (matchedIn.length > 0) {
      matches.push({ nodeIndex, tipName, matchedIn });
    }
  }

  return matches;
}

/**
 * Resolve discrete categorical trait states across all tree nodes (tips + internal branches)
 * for internal branch coloring under either:
 * - 'clade-consensus': honors explicit internal BEAST/Auspice trait annotations when present,
 *   otherwise colors an internal branch only if 100% of its descendant tips share the exact same state.
 * - 'fitch-ancestral': iterative O(N) 2-pass generalized Fitch parsimony across binary and
 *   multifurcating nodes with deterministic descendant-frequency tie-breaking.
 */
export function reconstructBranchTraitStates(
  tree: PhyloTree,
  column: string,
  metadata?: MetadataTable | null,
  mode: BranchColorMode = 'clade-consensus'
): readonly (string | null)[] {
  const n = tree.nodeCount;
  const result: Array<string | null> = new Array(n).fill(null);
  if (n === 0 || !column) return result;

  const getDirectTrait = (u: number): string | null => {
    const annVal = tree.annotations[u]?.traits[column];
    if (typeof annVal === 'string' && annVal.trim() !== '') {
      return annVal.trim();
    }
    if (tree.isTip[u] && metadata) {
      const tipName = tree.names[u] ?? '';
      const mv = metadata.rowsByTipName[tipName]?.[column];
      if (mv !== null && mv !== undefined && String(mv).trim() !== '') {
        return String(mv).trim();
      }
    }
    return null;
  };

  const post = getPostorderIndices(tree);

  if (mode === 'clade-consensus') {
    const MIXED = '\u0000__MIXED__';
    const cons: Array<string | null> = new Array(n).fill(null);

    for (let i = 0; i < post.length; i++) {
      const u = post[i]!;
      if (tree.isTip[u]) {
        const v = getDirectTrait(u);
        cons[u] = v;
        result[u] = v;
      } else {
        let shared: string | null = null;
        let valid = true;
        let hasChild = false;
        for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
          hasChild = true;
          const cv = cons[c] ?? null;
          if (cv === null || cv === MIXED) {
            valid = false;
            break;
          }
          if (shared === null) {
            shared = cv;
          } else if (shared !== cv) {
            valid = false;
            break;
          }
        }
        if (hasChild && valid && shared !== null) {
          cons[u] = shared;
          result[u] = shared;
        } else {
          cons[u] = MIXED;
          // Preserve explicit internal BEAST/Auspice annotation when available
          const explicitInternal = tree.annotations[u]?.traits[column];
          result[u] =
            typeof explicitInternal === 'string' && explicitInternal.trim() !== ''
              ? explicitInternal.trim()
              : null;
        }
      }
    }
    return result;
  }

  // Generalized 2-pass Fitch parsimony across arbitrary discrete states (O(N * K_active))
  const stateToId = new Map<string, number>();
  const idToState: string[] = [];
  const tipStateId = new Int32Array(n).fill(-1);
  const globalCounts: number[] = [];

  for (let i = 0; i < tree.tipIndices.length; i++) {
    const u = tree.tipIndices[i]!;
    const v = getDirectTrait(u);
    if (v === null) continue;
    let sid = stateToId.get(v);
    if (sid === undefined) {
      sid = idToState.length;
      stateToId.set(v, sid);
      idToState.push(v);
      globalCounts.push(0);
    }
    tipStateId[u] = sid;
    globalCounts[sid]!++;
  }

  const numStates = idToState.length;
  if (numStates === 0) return result;

  // Track candidate state sets per node (null represents wildcard / missing data)
  const fitchSets: Array<number[] | null> = new Array(n).fill(null);

  // Pass 1 (postorder): generalized max-overlap Fitch set (exact for binary + polytomies)
  const scratchCounts = new Int32Array(numStates);
  const touchedStates: number[] = [];

  for (let i = 0; i < post.length; i++) {
    const u = post[i]!;
    if (tree.isTip[u]) {
      const sid = tipStateId[u]!;
      fitchSets[u] = sid >= 0 ? [sid] : null;
      continue;
    }

    let informedChildren = 0;
    let maxVotes = 0;
    touchedStates.length = 0;

    for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
      const cs = fitchSets[c];
      if (!cs || cs.length === 0) continue;
      informedChildren++;
      for (let k = 0; k < cs.length; k++) {
        const s = cs[k]!;
        if (scratchCounts[s] === 0) touchedStates.push(s);
        const nv = ++scratchCounts[s]!;
        if (nv > maxVotes) maxVotes = nv;
      }
    }

    if (informedChildren === 0 || maxVotes === 0) {
      fitchSets[u] = null;
    } else {
      const best: number[] = [];
      for (let k = 0; k < touchedStates.length; k++) {
        const s = touchedStates[k]!;
        if (scratchCounts[s] === maxVotes) {
          best.push(s);
        }
        scratchCounts[s] = 0;
      }
      fitchSets[u] = best;
    }
  }

  // Deterministic tie-breaker: higher global frequency first, then alphabetical state name
  const pickBestState = (candidates: readonly number[]): number => {
    let best = candidates[0]!;
    for (let i = 1; i < candidates.length; i++) {
      const cand = candidates[i]!;
      const diff = (globalCounts[cand] ?? 0) - (globalCounts[best] ?? 0);
      if (diff > 0 || (diff === 0 && idToState[cand]!.localeCompare(idToState[best]!) < 0)) {
        best = cand;
      }
    }
    return best;
  };

  // Pass 2 (preorder): inherit parent state when in candidate set, else pick best candidate
  const assignedId = new Int32Array(n).fill(-1);
  const stack: number[] = [tree.rootIndex];
  while (stack.length > 0) {
    const u = stack.pop()!;
    const p = tree.parent[u]!;
    const pState = p !== -1 ? assignedId[p]! : -1;
    const cs = fitchSets[u];

    if (cs && cs.length > 0) {
      if (pState >= 0 && cs.includes(pState)) {
        assignedId[u] = pState;
      } else {
        assignedId[u] = cs.length === 1 ? cs[0]! : pickBestState(cs);
      }
    } else if (pState >= 0) {
      assignedId[u] = pState;
    }

    if (assignedId[u]! >= 0) {
      result[u] = idToState[assignedId[u]!]!;
    }

    const ch = getChildren(tree, u);
    for (let k = ch.length - 1; k >= 0; k--) {
      stack.push(ch[k]!);
    }
  }

  return result;
}

/**
 * Resolve decimal calendar dates per tip from (in priority order):
 * 1. Explicit metadata date column (if provided or auto-detected 'date' column)
 * 2. Auspice/BEAST annotation numDate
 * 3. Tip label parsing (YYYY-MM-DD, YYYY-MM, YYYY, decimal)
 */
export function resolveTipDates(
  tree: PhyloTree,
  metadata?: MetadataTable | null,
  dateColumn?: string | null
): Record<string, number> {
  const out: Record<string, number> = {};
  const effectiveCol =
    dateColumn ??
    metadata?.columns.find((c) => c.kind === 'date')?.name ??
    metadata?.columns.find((c) => c.name.toLowerCase() === 'date')?.name ??
    null;

  for (let i = 0; i < tree.tipIndices.length; i++) {
    const nodeIdx = tree.tipIndices[i]!;
    const tipName = tree.names[nodeIdx] ?? '';
    if (!tipName) continue;

    let dec: number | null = null;
    if (effectiveCol && metadata?.rowsByTipName[tipName]) {
      const raw = metadata.rowsByTipName[tipName]![effectiveCol];
      if (raw !== null && raw !== undefined) {
        dec = parseDecimalDate(raw);
      }
    }
    if (dec === null && tree.annotations[nodeIdx]?.numDate !== undefined) {
      dec = tree.annotations[nodeIdx]!.numDate!;
    }
    if (dec === null) {
      dec = extractDateFromLabel(tipName);
    }
    if (dec !== null) {
      out[tipName] = dec;
    }
  }

  return out;
}
