/**
 * Nextstrain Auspice v2 JSON phylogenetic tree parser.
 * Extracts divergence branch lengths (div), numeric calendar dates (num_date + confidence),
 * and arbitrary discrete/continuous node_attrs traits.
 */

import type { NodeAnnotation, PhyloTree } from '../types.js';
import { buildPhyloTree, type MutableNodeRecord } from './builder.js';

interface AuspiceAttrValue {
  value?: string | number;
  confidence?: readonly [number, number];
}

interface AuspiceNode {
  name?: string;
  node_attrs?: Record<string, AuspiceAttrValue | string | number>;
  branch_attrs?: {
    mutations?: Record<string, string[]>;
    labels?: Record<string, string>;
  };
  children?: AuspiceNode[];
}

interface AuspiceJson {
  version?: string;
  meta?: Record<string, unknown>;
  tree?: AuspiceNode;
  name?: string;
  children?: AuspiceNode[];
}

function getNumericAttr(node: AuspiceNode, key: string): number | undefined {
  const raw = node.node_attrs?.[key];
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw && typeof raw === 'object' && typeof raw.value === 'number' && Number.isFinite(raw.value)) {
    return raw.value;
  }
  return undefined;
}

export function parseAuspiceJson(input: string): PhyloTree {
  let parsed: AuspiceJson;
  try {
    parsed = JSON.parse(input) as AuspiceJson;
  } catch (err) {
    throw new Error(`Invalid Auspice JSON: ${(err as Error).message}`);
  }

  const rootObj: AuspiceNode | undefined = parsed.tree ?? (parsed.children ? parsed : undefined);
  if (!rootObj) {
    throw new Error('Auspice JSON does not contain a root "tree" node.');
  }

  const records: MutableNodeRecord[] = [];
  let maxDate = -Infinity;

  // Iterative preorder traversal
  interface Frame {
    node: AuspiceNode;
    parentIdx: number;
    parentDiv: number | undefined;
    parentDate: number | undefined;
  }

  const stack: Frame[] = [{ node: rootObj, parentIdx: -1, parentDiv: undefined, parentDate: undefined }];

  // First pass: collect nodes iteratively
  while (stack.length > 0) {
    const { node, parentIdx, parentDiv, parentDate } = stack.pop()!;
    const div = getNumericAttr(node, 'div');
    const numDate = getNumericAttr(node, 'num_date');

    let bl = Number.NaN;
    if (parentIdx !== -1) {
      if (div !== undefined && parentDiv !== undefined) {
        bl = div - parentDiv;
      } else if (numDate !== undefined && parentDate !== undefined) {
        bl = numDate - parentDate;
      } else {
        bl = 0;
      }
    }

    const traits: Record<string, string | number | readonly number[]> = {};
    let dateConf: [number, number] | undefined;

    if (node.node_attrs) {
      for (const [k, raw] of Object.entries(node.node_attrs)) {
        if (k === 'div') continue;
        if (k === 'num_date') {
          if (raw && typeof raw === 'object' && Array.isArray(raw.confidence) && raw.confidence.length === 2) {
            dateConf = [Number(raw.confidence[0]), Number(raw.confidence[1])];
          }
          continue;
        }
        if (typeof raw === 'string' || typeof raw === 'number') {
          traits[k] = raw;
        } else if (raw && typeof raw === 'object' && raw.value !== undefined) {
          traits[k] = raw.value;
        }
      }
    }

    if (numDate !== undefined && (!node.children || node.children.length === 0)) {
      if (numDate > maxDate) maxDate = numDate;
    }

    const ann: NodeAnnotation = {
      numDate,
      // Store raw date confidence interval in traits for later height HPD conversion
      traits: dateConf ? { ...traits, num_date_confidence: dateConf } : traits,
    };

    const idx = records.length;
    records.push({
      parent: parentIdx,
      children: [],
      branchLength: bl,
      name: node.name ?? '',
      annotation: ann,
    });
    if (parentIdx !== -1) {
      records[parentIdx]!.children.push(idx);
    }

    if (node.children && node.children.length > 0) {
      for (let k = node.children.length - 1; k >= 0; k--) {
        stack.push({
          node: node.children[k]!,
          parentIdx: idx,
          parentDiv: div,
          parentDate: numDate,
        });
      }
    }
  }

  // Convert Auspice num_date & confidence into BEAST-compatible height and height95Hpd when maxDate is known
  if (Number.isFinite(maxDate)) {
    for (const rec of records) {
      if (!rec.annotation) continue;
      const nd = rec.annotation.numDate;
      const conf = rec.annotation.traits['num_date_confidence'];
      const height = nd !== undefined ? Math.max(0, maxDate - nd) : undefined;
      let hpd: [number, number] | undefined;
      if (Array.isArray(conf) && conf.length === 2) {
        const h1 = Math.max(0, maxDate - conf[1]!);
        const h2 = Math.max(0, maxDate - conf[0]!);
        hpd = h1 <= h2 ? [h1, h2] : [h2, h1];
      }
      rec.annotation = {
        ...rec.annotation,
        height,
        height95Hpd: hpd,
      };
    }
  }

  return buildPhyloTree(records, 0, 'auspice', Number.isFinite(maxDate) ? maxDate : undefined);
}
