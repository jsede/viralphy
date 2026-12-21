/**
 * Iterative phylogenetic tree operations: traversals, midpoint rooting, arbitrary branch rerooting,
 * ladderizing up/down, clade collapse helpers, tip date resolution, and regex search.
 * All algorithms are O(N) iterative (zero recursion stack risk on 5,000+ tip trees).
 */

import type { MetadataTable, NodeAnnotation, PhyloTree } from '../types.js';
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

  let regex: RegExp;
  try {
    regex = new RegExp(trimmed, 'i');
  } catch {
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
