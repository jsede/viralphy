/**
 * BEAST / MrBayes / FigTree NEXUS parser and serializer.
 * Supports Translate blocks, quoted taxon names, and full [&...] node annotations
 * (posterior, height, height_95%_HPD, rate, discrete/continuous traits).
 */

import type { PhyloTree } from '../types.js';
import {
  escapeNewickLabel,
  formatBeastAnnotation,
  formatBranchLengthValue,
  parseNewick,
} from './newick.js';

export function parseNexus(input: string): PhyloTree {
  // Locate the BEGIN TREES; ... END; block case-insensitively
  const treesBlockMatch = /begin\s+trees\s*;([\s\S]*?)end\s*;/i.exec(input);
  if (!treesBlockMatch) {
    throw new Error('NEXUS file does not contain a valid BEGIN TREES; ... END; block.');
  }
  const block = treesBlockMatch[1]!;

  // Parse optional Translate table
  const translateMap = new Map<string, string>();
  const translateMatch = /\btranslate\b([\s\S]*?);/i.exec(block);
  if (translateMatch) {
    const tableBody = translateMatch[1]!;
    let i = 0;
    const n = tableBody.length;
    const skipWsComma = () => {
      while (i < n && /[\s,]/.test(tableBody[i]!)) i++;
    };
    const readToken = (): string => {
      skipWsComma();
      if (i >= n) return '';
      if (tableBody[i] === "'" || tableBody[i] === '"') {
        const q = tableBody[i++]!;
        let out = '';
        while (i < n) {
          if (tableBody[i] === q) {
            if (i + 1 < n && tableBody[i + 1] === q) {
              out += q;
              i += 2;
            } else {
              i++;
              break;
            }
          } else {
            out += tableBody[i++];
          }
        }
        return out;
      }
      const start = i;
      while (i < n && !/[\s,;']/.test(tableBody[i]!)) i++;
      return tableBody.slice(start, i);
    };

    while (i < n) {
      const key = readToken();
      if (!key) break;
      const val = readToken();
      if (!val) break;
      translateMap.set(key, val);
    }
  }

  // Locate first TREE statement inside block (handles tree NAME = [&R] (...);)
  const treeStmtMatch = /\btree\s+[^=]+=\s*([\s\S]*?;)/i.exec(block);
  if (!treeStmtMatch) {
    throw new Error('NEXUS TREES block does not contain a TREE definition.');
  }
  const newickBody = treeStmtMatch[1]!;

  return parseNewick(newickBody, {
    translateMap,
    sourceFormat: 'nexus',
  });
}

function quoteNexusTaxon(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

/**
 * Serialize a PhyloTree into BEAST/FigTree-compatible NEXUS format preserving Translate and [&...] comments.
 */
export function serializeNexus(tree: PhyloTree, treeName = 'TREE1'): string {
  const tipIdMap = new Map<number, number>();
  const lines: string[] = [
    '#NEXUS',
    'Begin taxa;',
    `\tDimensions ntax=${tree.tipCount};`,
    '\tTaxlabels',
  ];

  for (let i = 0; i < tree.tipIndices.length; i++) {
    const nodeIdx = tree.tipIndices[i]!;
    tipIdMap.set(nodeIdx, i + 1);
    lines.push(`\t\t${quoteNexusTaxon(tree.names[nodeIdx] ?? `tip_${i + 1}`)}`);
  }
  lines.push('\t\t;', 'End;', '', 'Begin trees;', '\tTranslate');

  for (let i = 0; i < tree.tipIndices.length; i++) {
    const nodeIdx = tree.tipIndices[i]!;
    const sep = i < tree.tipIndices.length - 1 ? ',' : '';
    lines.push(`\t\t${i + 1} ${quoteNexusTaxon(tree.names[nodeIdx] ?? `tip_${i + 1}`)}${sep}`);
  }
  lines.push('\t\t;');

  // Iterative Newick serialization using Translate numeric IDs for tips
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
        const children: number[] = [];
        for (let c = fc; c !== -1; c = tree.nextSibling[c]!) children.push(c);
        for (let k = children.length - 1; k >= 0; k--) {
          stack.push({ node: children[k]!, state: 'enter', hasPrevSibling: k > 0 });
        }
      } else {
        out.push(String(tipIdMap.get(u) ?? u + 1));
        const annStr = formatBeastAnnotation(tree, u);
        if (annStr) out.push(annStr);
        const bl = tree.branchLength[u]!;
        if (u !== tree.rootIndex && Number.isFinite(bl)) {
          out.push(`:${formatBranchLengthValue(bl, 8)}`);
        }
      }
    } else {
      out.push(')');
      const label = tree.names[u] ?? '';
      if (label) out.push(escapeNewickLabel(label));
      const annStr = formatBeastAnnotation(tree, u);
      if (annStr) out.push(annStr);
      const bl = tree.branchLength[u]!;
      if (u !== tree.rootIndex && Number.isFinite(bl)) {
        out.push(`:${formatBranchLengthValue(bl, 8)}`);
      }
    }
  }

  lines.push(`tree ${treeName} = [&R] ${out.join('')};`, 'End;', '');
  return lines.join('\n');
}
