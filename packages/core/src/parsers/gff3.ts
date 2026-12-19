/**
 * GFF3 genomic feature / viral ORF annotation parser.
 */

import type { GenomeFeature } from '../types.js';

function decodeGffValue(val: string): string {
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

export function parseGff3(input: string): GenomeFeature[] {
  const features: GenomeFeature[] = [];
  const lines = input.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line || line.startsWith('#')) continue;
    if (line === '##FASTA') break;

    const cols = line.split('\t');
    if (cols.length < 8) continue;

    const seqId = cols[0]!.trim();
    const type = cols[2]!.trim();
    const start = Number(cols[3]!.trim());
    const end = Number(cols[4]!.trim());
    const strandRaw = cols[6]!.trim();
    const phaseRaw = cols[7]!.trim();
    const attrStr = cols[8]?.trim() ?? '';

    if (!Number.isFinite(start) || !Number.isFinite(end) || start <= 0 || end < start) {
      continue;
    }

    const strand: '+' | '-' | '.' = strandRaw === '-' ? '-' : strandRaw === '+' ? '+' : '.';
    const phaseNum = Number(phaseRaw);
    const phase: 0 | 1 | 2 = phaseNum === 1 ? 1 : phaseNum === 2 ? 2 : 0;

    const attributes: Record<string, string> = {};
    if (attrStr && attrStr !== '.') {
      const pairs = attrStr.split(';');
      for (const pair of pairs) {
        const trimmed = pair.trim();
        if (!trimmed) continue;
        const eq = trimmed.indexOf('=');
        if (eq > 0) {
          const k = trimmed.slice(0, eq).trim();
          const v = decodeGffValue(trimmed.slice(eq + 1).trim());
          attributes[k] = v;
        }
      }
    }

    const id = attributes['ID'] ?? attributes['Name'] ?? attributes['gene'] ?? `${type}_${start}_${end}`;
    const name = attributes['Name'] ?? attributes['gene'] ?? attributes['ID'] ?? `${type}_${features.length + 1}`;
    const product = attributes['product'];

    features.push({
      id,
      name,
      type,
      seqId,
      start: Math.floor(start),
      end: Math.floor(end),
      strand,
      phase,
      product,
      attributes,
    });
  }

  features.sort((a, b) => a.start - b.start || a.end - b.end);
  return features;
}
