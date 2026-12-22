/**
 * Internal tree builder and annotation comment parser shared by Newick, NEXUS, and Auspice parsers.
 * Strictly iterative (zero call-stack recursion) so 5,000+ tip deeply ladderized trees parse safely.
 */

import type {
  BranchUnit,
  NodeAnnotation,
  PhyloTree,
  TreeDiagnostics,
  TreeSourceFormat,
} from '../types.js';
import { extractDateFromLabel } from '../tree/dates.js';
import {
  inferBranchUnitFromArrays,
  inferSupportDefaults,
  parseDualSupportLabel,
  parseNumericSupportLabel,
} from '../tree/semantics.js';

export interface MutableNodeRecord {
  parent: number;
  children: number[];
  branchLength: number;
  name: string;
  annotation: NodeAnnotation | null;
}

export interface BuildPhyloTreeOptions {
  readonly branchUnit?: BranchUnit;
  readonly calendarAnchor?: number;
}

/**
 * Parse a BEAST/FigTree/MrBayes `[&key=val,...]` annotation payload (without outer `[` and `]`).
 */
export function parseBeastComment(rawComment: string): NodeAnnotation | null {
  const trimmed = rawComment.trim();
  if (!trimmed.startsWith('&')) return null;
  const body = trimmed.slice(1);

  const traits: Record<string, string | number | readonly number[]> = {};
  let posterior: number | undefined;
  let bootstrap: number | undefined;
  let explicitSupportKind: 'posterior' | 'bootstrap' | 'sh-alrt' | undefined;
  let height: number | undefined;
  let heightMedian: number | undefined;
  let height95Hpd: [number, number] | undefined;
  let length95Hpd: [number, number] | undefined;
  let rate: number | undefined;
  let rate95Hpd: [number, number] | undefined;

  let i = 0;
  const n = body.length;

  const skipWs = () => {
    while (i < n && (body[i] === ' ' || body[i] === '\t' || body[i] === '\n' || body[i] === '\r' || body[i] === ',')) {
      i++;
    }
  };

  while (i < n) {
    skipWs();
    if (i >= n) break;

    // Parse key (may be quoted or unquoted up to '=')
    let key = '';
    if (body[i] === '"' || body[i] === "'") {
      const q = body[i++]!;
      const start = i;
      while (i < n && body[i] !== q) i++;
      key = body.slice(start, i);
      if (i < n) i++;
    } else {
      const start = i;
      while (i < n && body[i] !== '=' && body[i] !== ',') i++;
      key = body.slice(start, i).trim();
    }

    while (i < n && (body[i] === ' ' || body[i] === '\t')) i++;
    if (i >= n || body[i] !== '=') {
      // Flag without value (e.g. &R or &U)
      continue;
    }
    i++; // consume '='
    while (i < n && (body[i] === ' ' || body[i] === '\t')) i++;

    // Parse value: brace-array {...}, quoted string, or bare token
    let parsedVal: string | number | number[];
    if (body[i] === '{') {
      i++;
      const arrStart = i;
      let depth = 1;
      while (i < n && depth > 0) {
        if (body[i] === '{') depth++;
        else if (body[i] === '}') depth--;
        if (depth > 0) i++;
      }
      const arrContent = body.slice(arrStart, i);
      if (i < n && body[i] === '}') i++;
      const parts = arrContent.split(',').map((s) => s.trim()).filter(Boolean);
      const nums = parts.map((p) => Number(p.replace(/^["']|["']$/g, '')));
      if (nums.length > 0 && nums.every((x) => Number.isFinite(x))) {
        parsedVal = nums;
      } else {
        parsedVal = parts.map((p) => p.replace(/^["']|["']$/g, '')).join(',');
      }
    } else if (body[i] === '"' || body[i] === "'") {
      const q = body[i++]!;
      let str = '';
      while (i < n) {
        if (body[i] === q) {
          if (i + 1 < n && body[i + 1] === q) {
            str += q;
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          str += body[i++];
        }
      }
      parsedVal = str;
    } else {
      const start = i;
      while (i < n && body[i] !== ',') i++;
      const token = body.slice(start, i).trim();
      const num = Number(token);
      parsedVal = token !== '' && Number.isFinite(num) ? num : token;
    }

    if (!key) continue;
    const lk = key.toLowerCase();
    if (lk === 'posterior' && typeof parsedVal === 'number') {
      posterior = parsedVal;
      explicitSupportKind = 'posterior';
    } else if ((lk === 'bootstrap' || lk === 'ufboot') && typeof parsedVal === 'number') {
      bootstrap = parsedVal;
      explicitSupportKind = explicitSupportKind ?? 'bootstrap';
    } else if (lk === 'sh_alrt' && typeof parsedVal === 'number') {
      bootstrap = parsedVal;
      explicitSupportKind = explicitSupportKind ?? 'sh-alrt';
    } else if (lk === 'height' && typeof parsedVal === 'number') {
      height = parsedVal;
    } else if (lk === 'height_median' && typeof parsedVal === 'number') {
      heightMedian = parsedVal;
    } else if ((lk === 'height_95%_hpd' || lk === 'height_hpd') && Array.isArray(parsedVal) && parsedVal.length === 2) {
      const a = parsedVal[0]!;
      const b = parsedVal[1]!;
      height95Hpd = a <= b ? [a, b] : [b, a];
    } else if ((lk === 'length_95%_hpd' || lk === 'length_hpd') && Array.isArray(parsedVal) && parsedVal.length === 2) {
      const a = parsedVal[0]!;
      const b = parsedVal[1]!;
      length95Hpd = a <= b ? [a, b] : [b, a];
    } else if (lk === 'rate' && typeof parsedVal === 'number') {
      rate = parsedVal;
    } else if (lk === 'rate_95%_hpd' && Array.isArray(parsedVal) && parsedVal.length === 2) {
      const a = parsedVal[0]!;
      const b = parsedVal[1]!;
      rate95Hpd = a <= b ? [a, b] : [b, a];
    } else {
      traits[key] = parsedVal;
    }
  }

  return {
    posterior,
    bootstrap,
    explicitSupportKind,
    height,
    heightMedian,
    height95Hpd,
    length95Hpd,
    rate,
    rate95Hpd,
    traits,
  };
}

export function mergeAnnotations(a: NodeAnnotation | null, b: NodeAnnotation | null): NodeAnnotation | null {
  if (!a) return b;
  if (!b) return a;
  return {
    posterior: b.posterior ?? a.posterior,
    bootstrap: b.bootstrap ?? a.bootstrap,
    rawSupport: b.rawSupport ?? a.rawSupport,
    dualSupport: b.dualSupport ?? a.dualSupport,
    explicitSupportKind: b.explicitSupportKind ?? a.explicitSupportKind,
    height: b.height ?? a.height,
    heightMedian: b.heightMedian ?? a.heightMedian,
    height95Hpd: b.height95Hpd ?? a.height95Hpd,
    length95Hpd: b.length95Hpd ?? a.length95Hpd,
    rate: b.rate ?? a.rate,
    rate95Hpd: b.rate95Hpd ?? a.rate95Hpd,
    numDate: b.numDate ?? a.numDate,
    traits: { ...a.traits, ...b.traits },
  };
}

/**
 * Finalize mutable node list into an immutable TypedArray-backed PhyloTree in strict preorder.
 */
export function buildPhyloTree(
  records: readonly MutableNodeRecord[],
  rootOldIndex: number,
  sourceFormat: TreeSourceFormat,
  explicitMaxTipDate?: number,
  options?: BuildPhyloTreeOptions
): PhyloTree {
  const n = records.length;
  if (n === 0 || rootOldIndex < 0 || rootOldIndex >= n) {
    throw new Error('Cannot build PhyloTree from empty node set.');
  }

  // Iterative preorder re-indexing so root is 0 and preorder traversal is linear 0..n-1
  const oldToNew = new Int32Array(n).fill(-1);
  const newToOld = new Int32Array(n);
  const stack: number[] = [rootOldIndex];
  let cursor = 0;
  while (stack.length > 0) {
    const oldIdx = stack.pop()!;
    if (oldToNew[oldIdx] !== -1) continue;
    oldToNew[oldIdx] = cursor;
    newToOld[cursor] = oldIdx;
    cursor++;
    const ch = records[oldIdx]!.children;
    for (let k = ch.length - 1; k >= 0; k--) {
      stack.push(ch[k]!);
    }
  }

  const nodeCount = cursor;
  const parent = new Int32Array(nodeCount).fill(-1);
  const firstChild = new Int32Array(nodeCount).fill(-1);
  const nextSibling = new Int32Array(nodeCount).fill(-1);
  const childCount = new Int32Array(nodeCount);
  const branchLength = new Float64Array(nodeCount);
  const isTip = new Uint8Array(nodeCount);
  const names: string[] = new Array(nodeCount);
  const annotations: (NodeAnnotation | null)[] = new Array(nodeCount);

  const tips: number[] = [];
  let zeroLengthBranchCount = 0;
  let negativeBranchCount = 0;
  let missingLengthCount = 0;
  let polytomyCount = 0;
  let maxOutDegree = 0;
  let inferredMaxDate = -Infinity;

  for (let newIdx = 0; newIdx < nodeCount; newIdx++) {
    const rec = records[newToOld[newIdx]!]!;
    parent[newIdx] = rec.parent === -1 ? -1 : oldToNew[rec.parent]!;
    branchLength[newIdx] = rec.branchLength;
    names[newIdx] = rec.name;

    // Preserve raw internal node label verbatim; store pure numeric labels in rawSupport
    // (NOT falsely stuffed into posterior/bootstrap so dataset-level semantics remain honest!)
    let ann = rec.annotation;
    const ch = rec.children;
    const deg = ch.length;
    childCount[newIdx] = deg;
    if (deg > maxOutDegree) maxOutDegree = deg;
    if (deg > 2) polytomyCount++;

    if (deg === 0) {
      isTip[newIdx] = 1;
      tips.push(newIdx);
      const d = ann?.numDate ?? extractDateFromLabel(rec.name);
      if (d !== null && d > inferredMaxDate) {
        inferredMaxDate = d;
      }
    } else {
      isTip[newIdx] = 0;
      firstChild[newIdx] = oldToNew[ch[0]!]!;
      for (let k = 0; k < deg - 1; k++) {
        nextSibling[oldToNew[ch[k]!]!] = oldToNew[ch[k + 1]!]!;
      }
      if (
        rec.name !== '' &&
        ann?.posterior === undefined &&
        ann?.bootstrap === undefined &&
        ann?.rawSupport === undefined &&
        ann?.dualSupport === undefined
      ) {
        const dualLabel = parseDualSupportLabel(rec.name);
        if (dualLabel !== null) {
          ann = mergeAnnotations(ann, {
            dualSupport: dualLabel,
            traits: {},
          });
        } else {
          const numericLabel = parseNumericSupportLabel(rec.name);
          if (numericLabel !== null) {
            ann = mergeAnnotations(ann, {
              rawSupport: numericLabel,
              traits: {},
            });
          }
        }
      }
    }

    annotations[newIdx] = ann;

    if (newIdx !== 0) {
      const bl = rec.branchLength;
      if (Number.isNaN(bl)) {
        missingLengthCount++;
      } else if (bl === 0) {
        zeroLengthBranchCount++;
      } else if (bl < 0) {
        negativeBranchCount++;
      }
    }
  }

  const warnings: string[] = [];
  if (negativeBranchCount > 0) {
    warnings.push(
      `${negativeBranchCount} branch(es) have negative lengths (preserved in data; clamped to 0 for visual layout).`
    );
  }
  if (zeroLengthBranchCount > 0) {
    warnings.push(`${zeroLengthBranchCount} branch(es) have zero length.`);
  }
  if (polytomyCount > 0) {
    warnings.push(`${polytomyCount} multifurcating polytomy node(s) detected (max degree ${maxOutDegree}).`);
  }
  if (missingLengthCount > 0) {
    warnings.push(`${missingLengthCount} branch(es) lack explicit branch lengths.`);
  }

  const diagnostics: TreeDiagnostics = {
    zeroLengthBranchCount,
    negativeBranchCount,
    missingLengthCount,
    polytomyCount,
    maxOutDegree,
    warnings,
  };

  const resolvedMaxTipDate =
    options?.calendarAnchor ?? explicitMaxTipDate ?? (Number.isFinite(inferredMaxDate) ? inferredMaxDate : undefined);

  const inferredUnits = inferBranchUnitFromArrays({
    sourceFormat,
    nodeCount,
    rootIndex: 0,
    firstChild,
    nextSibling,
    branchLength,
    annotations,
    missingLengthCount,
    calendarAnchor: resolvedMaxTipDate,
  });

  const { defaultSupportType, defaultSupportScale } = inferSupportDefaults(
    annotations,
    names,
    isTip,
    0,
    sourceFormat
  );

  return {
    nodeCount,
    tipCount: tips.length,
    rootIndex: 0,
    parent,
    firstChild,
    nextSibling,
    childCount,
    branchLength,
    isTip,
    tipIndices: Int32Array.from(tips),
    names,
    annotations,
    sourceFormat,
    diagnostics,
    branchUnit: options?.branchUnit ?? inferredUnits.branchUnit,
    calendarAnchor: resolvedMaxTipDate,
    maxTipDate: resolvedMaxTipDate,
    defaultSupportType,
    defaultSupportScale,
  };
}
