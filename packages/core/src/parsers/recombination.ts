/**
 * Recombination breakpoint TSV/CSV parser.
 */

import type { RecombinationInterval } from '../types.js';

export function parseRecombinationTsv(input: string): RecombinationInterval[] {
  const lines = input.split(/\r?\n/).filter((l) => l.trim().length > 0 && !l.trim().startsWith('#'));
  if (lines.length < 2) return [];

  const delimiter = lines[0]!.includes('\t') ? '\t' : ',';
  const headers = lines[0]!.split(delimiter).map((h) => h.trim().toLowerCase());

  const idxOf = (...candidates: string[]): number => {
    for (const c of candidates) {
      const idx = headers.indexOf(c);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const idIdx = idxOf('id', 'event', 'event_id', 'name');
  const startIdx = idxOf('start', 'bp_start', 'breakpoint_start', 'begin', 'from');
  const endIdx = idxOf('end', 'bp_end', 'breakpoint_end', 'stop', 'to');
  const majorIdx = idxOf('major_parent', 'major', 'backbone', 'backbone_parent', 'parent1', 'parent_a');
  const minorIdx = idxOf('minor_parent', 'minor', 'donor', 'donor_parent', 'donor_clade', 'donor_lineage', 'parent2', 'parent_b');
  const recIdx = idxOf('recombinant', 'daughter', 'clade', 'strain', 'isolate', 'sequence');
  const tipsIdx = idxOf('affected_tips', 'tips');
  const pvalIdx = idxOf('pvalue', 'p_value', 'pval', 'p');
  const methodIdx = idxOf('method', 'tool', 'program');
  const labelIdx = idxOf('label', 'description', 'note');

  if (startIdx < 0 || endIdx < 0) {
    throw new Error('Recombination TSV must contain "start" and "end" columns.');
  }

  const out: RecombinationInterval[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i]!.split(delimiter).map((c) => c.trim());
    const start = Number(cols[startIdx]);
    const end = Number(cols[endIdx]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;

    const pvalRaw = pvalIdx >= 0 ? Number(cols[pvalIdx]) : Number.NaN;
    const affectedRaw = tipsIdx >= 0 ? cols[tipsIdx] ?? '' : '';

    out.push({
      id: (idIdx >= 0 ? cols[idIdx] : undefined) || `RECOMB_${i}`,
      start: Math.floor(start),
      end: Math.floor(end),
      majorParent: majorIdx >= 0 && cols[majorIdx] ? cols[majorIdx] : undefined,
      minorParent: minorIdx >= 0 && cols[minorIdx] ? cols[minorIdx] : undefined,
      recombinant: recIdx >= 0 && cols[recIdx] ? cols[recIdx] : undefined,
      affectedTips: affectedRaw ? affectedRaw.split(/[;,]+/).map((s) => s.trim()).filter(Boolean) : undefined,
      pValue: Number.isFinite(pvalRaw) ? pvalRaw : undefined,
      method: methodIdx >= 0 && cols[methodIdx] ? cols[methodIdx] : undefined,
      label: labelIdx >= 0 && cols[labelIdx] ? cols[labelIdx] : undefined,
    });
  }

  out.sort((a, b) => a.start - b.start || a.end - b.end);
  return out;
}
