/**
 * Format auto-detection for phylogenetic trees and synthetic metadata extraction from BEAST/Auspice annotations.
 */

import type { MetadataColumn, MetadataTable, PhyloTree, TreeSourceFormat } from '../types.js';
import { parseAuspiceJson } from './auspice.js';
import { parseNewick } from './newick.js';
import { parseNexus } from './nexus.js';

export function detectTreeFormat(input: string): TreeSourceFormat {
  const trimmed = input.trimStart();
  if (/^#nexus\b/i.test(trimmed) || /\bbegin\s+trees\s*;/i.test(trimmed)) {
    return 'nexus';
  }
  if (trimmed.startsWith('{')) {
    return 'auspice';
  }
  return 'newick';
}

export function parseTree(input: string, formatHint?: TreeSourceFormat): PhyloTree {
  const format = formatHint ?? detectTreeFormat(input);
  switch (format) {
    case 'nexus':
      return parseNexus(input);
    case 'auspice':
      return parseAuspiceJson(input);
    case 'newick':
      return parseNewick(input);
  }
}

/**
 * Extract tip-level traits embedded in BEAST NEXUS [&...] comments or Auspice JSON node_attrs
 * into a standard MetadataTable so tracks work even without a separate TSV upload.
 */
export function extractAnnotationMetadata(tree: PhyloTree): MetadataTable | null {
  const traitKeys = new Set<string>();
  const skipKeys = new Set(['num_date_confidence']);

  for (let i = 0; i < tree.tipIndices.length; i++) {
    const idx = tree.tipIndices[i]!;
    const ann = tree.annotations[idx];
    if (!ann) continue;
    for (const [k, v] of Object.entries(ann.traits)) {
      if (skipKeys.has(k) || Array.isArray(v)) continue;
      traitKeys.add(k);
    }
    if (ann.rate !== undefined) traitKeys.add('rate');
  }

  if (traitKeys.size === 0) return null;

  const keys = Array.from(traitKeys).sort();
  const rowsByTipName: Record<string, Record<string, string | number | null>> = {};

  for (let i = 0; i < tree.tipIndices.length; i++) {
    const idx = tree.tipIndices[i]!;
    const tipName = tree.names[idx] ?? '';
    if (!tipName) continue;
    const ann = tree.annotations[idx];
    const row: Record<string, string | number | null> = {};
    for (const k of keys) {
      if (k === 'rate') {
        row[k] = ann?.rate ?? null;
      } else {
        const val = ann?.traits[k];
        row[k] = typeof val === 'string' || typeof val === 'number' ? val : null;
      }
    }
    rowsByTipName[tipName] = row;
  }

  const columns: MetadataColumn[] = [];
  for (const k of keys) {
    let missingCount = 0;
    let numericCount = 0;
    let nonEmpty = 0;
    let minVal = Infinity;
    let maxVal = -Infinity;
    const uniq = new Set<string>();

    for (const row of Object.values(rowsByTipName)) {
      const val = row[k];
      if (val === null || val === undefined || val === '') {
        missingCount++;
        continue;
      }
      nonEmpty++;
      if (typeof val === 'number' && Number.isFinite(val)) {
        numericCount++;
        if (val < minVal) minVal = val;
        if (val > maxVal) maxVal = val;
      } else {
        uniq.add(String(val));
      }
    }

    const isContinuous = nonEmpty > 0 && numericCount === nonEmpty;
    columns.push({
      name: k,
      kind: isContinuous ? 'continuous' : 'categorical',
      uniqueValues: isContinuous ? undefined : Array.from(uniq).sort(),
      min: isContinuous && Number.isFinite(minVal) ? minVal : undefined,
      max: isContinuous && Number.isFinite(maxVal) ? maxVal : undefined,
      missingCount,
    });
  }

  return {
    idColumn: 'taxon',
    columns,
    rowsByTipName,
    rawRowCount: tree.tipCount,
    matchReport: {
      totalTreeTips: tree.tipCount,
      totalMetadataRows: tree.tipCount,
      matchedCount: tree.tipCount,
      unmatchedTreeTips: [],
      unmatchedMetadataRows: [],
      duplicateMetadataIds: [],
      fuzzySuggestions: [],
    },
  };
}
