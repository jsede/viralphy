/**
 * Fast, iterative Newick parser and serializer.
 * Handles arbitrary depth (5,000+ ladderized tips), hard polytomies, quoted labels with escaped
 * quotes and special characters, inline [&...] BEAST comments, zero/negative/scientific branch lengths.
 */

import type { PhyloTree, TreeSourceFormat } from '../types.js';
import {
  buildPhyloTree,
  mergeAnnotations,
  parseBeastComment,
  type MutableNodeRecord,
} from './builder.js';

export interface ParseNewickOptions {
  readonly translateMap?: ReadonlyMap<string, string>;
  readonly sourceFormat?: TreeSourceFormat;
}

export function parseNewick(input: string, options: ParseNewickOptions = {}): PhyloTree {
  const s = input.trim();
  if (!s) {
    throw new Error('Newick input is empty.');
  }

  const records: MutableNodeRecord[] = [];
  const createNode = (parent: number): number => {
    const id = records.length;
    records.push({
      parent,
      children: [],
      branchLength: Number.NaN,
      name: '',
      annotation: null,
    });
    if (parent !== -1) {
      records[parent]!.children.push(id);
    }
    return id;
  };

  let i = 0;
  const n = s.length;

  const skipWsAndLeadingComments = (): void => {
    while (i < n) {
      const ch = s[i]!;
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        i++;
      } else if (ch === '[') {
        // Consume leading tree comment like [&R] or [&U]
        i++;
        let depth = 1;
        while (i < n && depth > 0) {
          if (s[i] === '[') depth++;
          else if (s[i] === ']') depth--;
          i++;
        }
      } else {
        break;
      }
    }
  };

  const readCommentBlock = (): string => {
    // Assumes s[i] === '['
    i++;
    const start = i;
    let depth = 1;
    while (i < n && depth > 0) {
      if (s[i] === '[') depth++;
      else if (s[i] === ']') {
        depth--;
        if (depth === 0) break;
      }
      i++;
    }
    const content = s.slice(start, i);
    if (i < n && s[i] === ']') i++;
    return content;
  };

  const skipWs = (): void => {
    while (i < n) {
      const c = s[i]!;
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') i++;
      else break;
    }
  };

  const readLabelAndMeta = (nodeId: number): void => {
    skipWs();
    if (i >= n) return;

    // Optional comment immediately before label
    while (i < n && s[i] === '[') {
      const ann = parseBeastComment(readCommentBlock());
      if (ann) records[nodeId]!.annotation = mergeAnnotations(records[nodeId]!.annotation, ann);
      skipWs();
    }

    // Read label (single-quoted, double-quoted, or unquoted)
    if (i < n && (s[i] === "'" || s[i] === '"')) {
      const quote = s[i++]!;
      let label = '';
      while (i < n) {
        if (s[i] === quote) {
          if (i + 1 < n && s[i + 1] === quote) {
            label += quote;
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          label += s[i++];
        }
      }
      records[nodeId]!.name = label;
    } else if (i < n && s[i] !== ':' && s[i] !== ',' && s[i] !== ')' && s[i] !== ';' && s[i] !== '(' && s[i] !== '[') {
      const start = i;
      while (
        i < n &&
        s[i] !== ':' &&
        s[i] !== ',' &&
        s[i] !== ')' &&
        s[i] !== ';' &&
        s[i] !== '(' &&
        s[i] !== '['
      ) {
        i++;
      }
      records[nodeId]!.name = s.slice(start, i).trim();
    }

    skipWs();
    // Optional comment(s) between label and ':' (BEAST standard position)
    while (i < n && s[i] === '[') {
      const ann = parseBeastComment(readCommentBlock());
      if (ann) records[nodeId]!.annotation = mergeAnnotations(records[nodeId]!.annotation, ann);
      skipWs();
    }

    // Optional branch length ':value'
    if (i < n && s[i] === ':') {
      i++;
      skipWs();
      // Optional comment between ':' and number
      while (i < n && s[i] === '[') {
        const ann = parseBeastComment(readCommentBlock());
        if (ann) records[nodeId]!.annotation = mergeAnnotations(records[nodeId]!.annotation, ann);
        skipWs();
      }
      const start = i;
      while (
        i < n &&
        s[i] !== ',' &&
        s[i] !== ')' &&
        s[i] !== ';' &&
        s[i] !== '[' &&
        s[i] !== ' ' &&
        s[i] !== '\t' &&
        s[i] !== '\n' &&
        s[i] !== '\r'
      ) {
        i++;
      }
      const numStr = s.slice(start, i).trim();
      if (numStr !== '') {
        const parsed = Number(numStr);
        if (Number.isFinite(parsed)) {
          records[nodeId]!.branchLength = parsed;
        }
      }
      skipWs();
      while (i < n && s[i] === '[') {
        const ann = parseBeastComment(readCommentBlock());
        if (ann) records[nodeId]!.annotation = mergeAnnotations(records[nodeId]!.annotation, ann);
        skipWs();
      }
    }
  };

  skipWsAndLeadingComments();

  const rootId = createNode(-1);
  let current = rootId;

  // Iterative state machine
  while (i < n) {
    skipWs();
    if (i >= n) break;
    const ch = s[i]!;

    if (ch === '(') {
      i++;
      current = createNode(current);
    } else if (ch === ',') {
      i++;
      const p = records[current]!.parent;
      if (p === -1) {
        throw new Error(`Malformed Newick: unexpected comma at offset ${i - 1}.`);
      }
      current = createNode(p);
    } else if (ch === ')') {
      i++;
      const p = records[current]!.parent;
      if (p === -1) {
        throw new Error(`Malformed Newick: unmatched closing parenthesis at offset ${i - 1}.`);
      }
      current = p;
      readLabelAndMeta(current);
    } else if (ch === ';') {
      i++;
      break;
    } else {
      readLabelAndMeta(current);
    }
  }

  // Apply NEXUS Translate map if supplied (primarily to tips, or any matching token)
  if (options.translateMap && options.translateMap.size > 0) {
    for (const rec of records) {
      if (rec.children.length === 0 && rec.name !== '') {
        const mapped = options.translateMap.get(rec.name);
        if (mapped !== undefined) {
          rec.name = mapped;
        }
      }
    }
  }

  return buildPhyloTree(records, rootId, options.sourceFormat ?? 'newick');
}

export function escapeNewickLabel(label: string): string {
  if (!label) return '';
  if (/[\s(),:;\[\]'"]/.test(label)) {
    return `'${label.replace(/'/g, "''")}'`;
  }
  return label;
}

export function formatBranchLengthValue(bl: number, precision = 8): string {
  if (bl === 0) return '0';
  if (Math.abs(bl) > 0 && Math.abs(bl) < 1e-4) {
    return Number(bl.toPrecision(Math.min(8, precision))).toString();
  }
  return Number(bl.toFixed(precision)).toString();
}

export interface SerializeNewickOptions {
  readonly includeAnnotations?: boolean;
  readonly precision?: number;
}

export function formatBeastAnnotation(tree: PhyloTree, nodeIdx: number): string {
  const ann = tree.annotations[nodeIdx];
  if (!ann) return '';
  const parts: string[] = [];
  if (ann.posterior !== undefined) parts.push(`posterior=${ann.posterior}`);
  if (ann.bootstrap !== undefined) parts.push(`bootstrap=${ann.bootstrap}`);
  if (ann.height !== undefined) parts.push(`height=${ann.height}`);
  if (ann.heightMedian !== undefined) parts.push(`height_median=${ann.heightMedian}`);
  if (ann.height95Hpd) parts.push(`height_95%_HPD={${ann.height95Hpd[0]},${ann.height95Hpd[1]}}`);
  if (ann.length95Hpd) parts.push(`length_95%_HPD={${ann.length95Hpd[0]},${ann.length95Hpd[1]}}`);
  if (ann.rate !== undefined) parts.push(`rate=${ann.rate}`);
  if (ann.rate95Hpd) parts.push(`rate_95%_HPD={${ann.rate95Hpd[0]},${ann.rate95Hpd[1]}}`);
  for (const [k, v] of Object.entries(ann.traits)) {
    if (Array.isArray(v)) {
      parts.push(`${k}={${v.join(',')}}`);
    } else if (typeof v === 'number') {
      parts.push(`${k}=${v}`);
    } else {
      parts.push(`${k}="${String(v).replace(/"/g, '""')}"`);
    }
  }
  return parts.length > 0 ? `[&${parts.join(',')}]` : '';
}

/**
 * Iterative Newick serializer (safe for deeply ladderized trees of 5,000+ tips).
 */
export function serializeNewick(tree: PhyloTree, options: SerializeNewickOptions = {}): string {
  const includeAnnotations = options.includeAnnotations ?? false;
  const precision = options.precision ?? 8;

  // Iterative DFS using explicit open/close events
  const out: string[] = [];
  const stack: Array<{ node: number; state: 'enter' | 'exit'; hasPrevSibling: boolean }> = [
    { node: tree.rootIndex, state: 'enter', hasPrevSibling: false },
  ];

  while (stack.length > 0) {
    const frame = stack.pop()!;
    const u = frame.node;

    if (frame.state === 'enter') {
      if (frame.hasPrevSibling) out.push(',');
      const fc = tree.firstChild[u]!;
      if (fc !== -1) {
        out.push('(');
        stack.push({ node: u, state: 'exit', hasPrevSibling: false });
        // Push children in reverse order so first child pops first
        const children: number[] = [];
        for (let c = fc; c !== -1; c = tree.nextSibling[c]!) {
          children.push(c);
        }
        for (let k = children.length - 1; k >= 0; k--) {
          stack.push({ node: children[k]!, state: 'enter', hasPrevSibling: k > 0 });
        }
      } else {
        out.push(escapeNewickLabel(tree.names[u] ?? ''));
        if (includeAnnotations) {
          const annStr = formatBeastAnnotation(tree, u);
          if (annStr) out.push(annStr);
        }
        const bl = tree.branchLength[u]!;
        if (u !== tree.rootIndex && Number.isFinite(bl)) {
          out.push(`:${formatBranchLengthValue(bl, precision)}`);
        }
      }
    } else {
      out.push(')');
      const label = tree.names[u] ?? '';
      if (label) out.push(escapeNewickLabel(label));
      if (includeAnnotations) {
        const annStr = formatBeastAnnotation(tree, u);
        if (annStr) out.push(annStr);
      }
      const bl = tree.branchLength[u]!;
      if (u !== tree.rootIndex && Number.isFinite(bl)) {
        out.push(`:${formatBranchLengthValue(bl, precision)}`);
      }
    }
  }

  out.push(';');
  return out.join('');
}
