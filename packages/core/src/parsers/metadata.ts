/**
 * TSV/CSV viral metadata table parser with automatic column type inference,
 * missing-value normalization (NA/null/empty), tip-ID matching, and fuzzy Levenshtein mismatch diagnostics.
 */

import type {
  FuzzyTipMismatch,
  MetadataColumn,
  MetadataColumnKind,
  MetadataTable,
  PhyloTree,
} from '../types.js';
import { parseDecimalDate } from '../tree/dates.js';

const MISSING_VALS = new Set(['', 'na', 'n/a', 'nan', 'null', 'none', '?', '-', 'undated']);
const PREFERRED_ID_COLS = new Set(['taxon', 'taxa', 'strain', 'tip', 'name', 'id', 'sample', 'isolate', 'sequence']);

function detectDelimiter(headerLine: string): '\t' | ',' {
  const tabs = (headerLine.match(/\t/g) ?? []).length;
  const commas = (headerLine.match(/,/g) ?? []).length;
  return tabs >= commas ? '\t' : ',';
}

function splitDelimitedLine(line: string, delimiter: '\t' | ','): string[] {
  if (delimiter === '\t' && !line.includes('"')) {
    return line.split('\t').map((s) => s.trim());
  }
  const fields: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

/**
 * Bounded Levenshtein edit distance (returns maxDist + 1 if distance exceeds maxDist).
 */
export function boundedLevenshtein(a: string, b: string, maxDist: number): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev = new Int32Array(lb + 1);
  let curr = new Int32Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j]! + 1;
      const ins = curr[j - 1]! + 1;
      const sub = prev[j - 1]! + cost;
      const val = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lb]!;
}

const COORD_HEADER_RE =
  /(?:^|[\s_.-])(lat|latitude|lon|lng|long|longitude|coord|coords|coordinates|gps|geo_?loc(?:ation)?_?coord|lat_?lon|latlon)(?:$|[\s_.-])/i;
const COORD_PAIR_VALUE_RE =
  /^\s*[+-]?\d{1,3}(?:\.\d+)?\s*(?:°\s*(?:\d{1,2}['′]\s*(?:\d{1,2}(?:\.\d+)?["″]\s*)?)?[NS]|[NS])\s*[,;/\s]+\s*[+-]?\d{1,3}(?:\.\d+)?\s*(?:°\s*(?:\d{1,2}['′]\s*(?:\d{1,2}(?:\.\d+)?["″]\s*)?)?[EW]|[EW])\s*$/i;
const DECIMAL_PAIR_VALUE_RE =
  /^\s*([+-]?\d{1,2}(?:\.\d+)?)\s*,\s*([+-]?\d{1,3}(?:\.\d+)?)\s*$/;
const SINGLE_DMS_VALUE_RE =
  /^\s*\d{1,3}(?:\.\d+)?\s*°\s*(?:\d{1,2}['′]\s*(?:\d{1,2}(?:\.\d+)?["″]\s*)?)?[NSEW]\s*$/i;

/**
 * Detect geographic latitude/longitude / GPS coordinate metadata columns by header semantics
 * and/or formatted coordinate values (e.g. `27.23°S, 153.10°E`, `-27.23, 153.10`, numeric lat/lon).
 */
export function detectCoordinateColumn(
  columnName: string,
  nonEmptyValues: readonly string[],
  numericStats?: { allNumeric: boolean; min: number; max: number }
): boolean {
  if (nonEmptyValues.length === 0) return false;
  let coordMatches = 0;
  for (let i = 0; i < nonEmptyValues.length; i++) {
    const v = nonEmptyValues[i]!;
    if (COORD_PAIR_VALUE_RE.test(v) || SINGLE_DMS_VALUE_RE.test(v)) {
      coordMatches++;
      continue;
    }
    const dec = DECIMAL_PAIR_VALUE_RE.exec(v);
    if (dec) {
      const a = Number(dec[1]);
      const b = Number(dec[2]);
      if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180) {
        coordMatches++;
      }
    }
  }
  const matchFrac = coordMatches / nonEmptyValues.length;
  if (matchFrac >= 0.7) return true;

  const headerLooksLikeCoord = COORD_HEADER_RE.test(columnName);
  if (headerLooksLikeCoord) {
    if (matchFrac >= 0.35) return true;
    if (numericStats && numericStats.allNumeric && numericStats.min >= -180 && numericStats.max <= 180) {
      // Distinguish pure lat/lon columns (e.g. latitude [-90, 90], longitude [-180, 180])
      const lname = columnName.toLowerCase();
      const isLat = /(?:^|[\s_.-])(lat|latitude)(?:$|[\s_.-])/i.test(lname);
      if (!isLat || (numericStats.min >= -90 && numericStats.max <= 90)) {
        return true;
      }
    }
  }
  return false;
}

export function parseMetadataTable(input: string, tree?: PhyloTree | null, explicitIdColumn?: string): MetadataTable {
  const rawLines = input.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (rawLines.length < 1) {
    throw new Error('Metadata table is empty.');
  }

  const delimiter = detectDelimiter(rawLines[0]!);
  const headers = splitDelimitedLine(rawLines[0]!, delimiter);
  if (headers.length === 0) {
    throw new Error('Metadata table has no header columns.');
  }

  const rawRows: string[][] = [];
  for (let i = 1; i < rawLines.length; i++) {
    const fields = splitDelimitedLine(rawLines[i]!, delimiter);
    if (fields.length === 1 && fields[0] === '') continue;
    rawRows.push(fields);
  }

  // Collect tree tip names for ID column detection & matching
  const treeTipNames: string[] = [];
  const treeTipSet = new Set<string>();
  if (tree) {
    for (let i = 0; i < tree.tipIndices.length; i++) {
      const nm = tree.names[tree.tipIndices[i]!] ?? '';
      if (nm) {
        treeTipNames.push(nm);
        treeTipSet.add(nm);
      }
    }
  }

  // Pick ID column
  let idColIndex = 0;
  if (explicitIdColumn) {
    const found = headers.indexOf(explicitIdColumn);
    if (found >= 0) idColIndex = found;
  } else if (treeTipSet.size > 0) {
    let bestScore = -1;
    for (let c = 0; c < headers.length; c++) {
      let matches = 0;
      const limit = Math.min(rawRows.length, 500);
      for (let r = 0; r < limit; r++) {
        const val = rawRows[r]![c] ?? '';
        if (treeTipSet.has(val)) matches++;
      }
      const bonus = PREFERRED_ID_COLS.has(headers[c]!.toLowerCase()) ? 0.5 : 0;
      const score = matches + bonus;
      if (score > bestScore) {
        bestScore = score;
        idColIndex = c;
      }
    }
  } else {
    const preferred = headers.findIndex((h) => PREFERRED_ID_COLS.has(h.toLowerCase()));
    if (preferred >= 0) idColIndex = preferred;
  }

  const idColumn = headers[idColIndex]!;

  // Classify non-ID columns
  const columns: MetadataColumn[] = [];
  const colKinds: MetadataColumnKind[] = new Array(headers.length);

  for (let c = 0; c < headers.length; c++) {
    if (c === idColIndex) {
      colKinds[c] = 'text';
      continue;
    }
    const name = headers[c]!;
    const lname = name.toLowerCase();
    let missingCount = 0;
    let nonEmptyCount = 0;
    let numericCount = 0;
    let dateCount = 0;
    let minVal = Infinity;
    let maxVal = -Infinity;
    const uniqueSet = new Set<string>();
    const nonEmptyValues: string[] = [];

    for (let r = 0; r < rawRows.length; r++) {
      const raw = (rawRows[r]![c] ?? '').trim();
      if (MISSING_VALS.has(raw.toLowerCase())) {
        missingCount++;
        continue;
      }
      nonEmptyCount++;
      nonEmptyValues.push(raw);
      uniqueSet.add(raw);
      const num = Number(raw);
      if (Number.isFinite(num)) {
        numericCount++;
        if (num < minVal) minVal = num;
        if (num > maxVal) maxVal = num;
      }
      if (parseDecimalDate(raw) !== null) {
        dateCount++;
      }
    }

    const isCoordinates = detectCoordinateColumn(name, nonEmptyValues, {
      allNumeric: nonEmptyCount > 0 && numericCount === nonEmptyCount,
      min: minVal,
      max: maxVal,
    });

    let kind: MetadataColumnKind = 'categorical';
    const looksLikeDateName = lname.includes('date') || lname.includes('time') || lname === 'year';
    if (nonEmptyCount > 0 && dateCount / nonEmptyCount >= 0.8 && (looksLikeDateName || numericCount < dateCount)) {
      kind = 'date';
    } else if (nonEmptyCount > 0 && numericCount === nonEmptyCount && !looksLikeDateName) {
      // Distinguish continuous numerical columns from small binary integer flags only when >= 3 values or decimals
      kind = 'continuous';
    } else if (uniqueSet.size > 60 && uniqueSet.size > nonEmptyCount * 0.7) {
      kind = 'text';
    } else {
      kind = 'categorical';
    }

    colKinds[c] = kind;
    columns.push({
      name,
      kind,
      uniqueValues: kind === 'categorical' ? Array.from(uniqueSet).sort() : undefined,
      min: kind === 'continuous' && Number.isFinite(minVal) ? minVal : undefined,
      max: kind === 'continuous' && Number.isFinite(maxVal) ? maxVal : undefined,
      missingCount,
      semanticRole: isCoordinates ? 'coordinates' : undefined,
    });
  }

  // Build rows indexed by tip ID (track duplicates transparently while retaining last row)
  const rowsByTipName: Record<string, Record<string, string | number | null>> = {};
  const metaIds: string[] = [];
  const seenMetaIds = new Set<string>();
  const duplicateMetaIdSet = new Set<string>();
  for (let r = 0; r < rawRows.length; r++) {
    const fields = rawRows[r]!;
    const id = (fields[idColIndex] ?? '').trim();
    if (!id) continue;
    if (seenMetaIds.has(id)) {
      duplicateMetaIdSet.add(id);
    } else {
      seenMetaIds.add(id);
      metaIds.push(id);
    }
    const rec: Record<string, string | number | null> = {};
    for (let c = 0; c < headers.length; c++) {
      if (c === idColIndex) continue;
      const h = headers[c]!;
      const raw = (fields[c] ?? '').trim();
      if (MISSING_VALS.has(raw.toLowerCase())) {
        rec[h] = null;
      } else if (colKinds[c] === 'continuous') {
        const num = Number(raw);
        rec[h] = Number.isFinite(num) ? num : null;
      } else {
        rec[h] = raw;
      }
    }
    rowsByTipName[id] = rec;
  }

  // Compute match report + fuzzy suggestions for unmatched tips
  const metaIdSet = seenMetaIds;
  const duplicateMetadataIds = Array.from(duplicateMetaIdSet);
  const unmatchedTreeTips: string[] = [];
  const unmatchedMetadataRows: string[] = [];
  let matchedCount = 0;

  if (treeTipSet.size > 0) {
    for (const tip of treeTipNames) {
      if (metaIdSet.has(tip)) matchedCount++;
      else unmatchedTreeTips.push(tip);
    }
    for (const mid of metaIds) {
      if (!treeTipSet.has(mid)) unmatchedMetadataRows.push(mid);
    }
  } else {
    matchedCount = metaIds.length;
  }

  // Fuzzy Levenshtein mismatch diagnostics (capped for O(1) responsiveness on 5,000-tip datasets)
  const fuzzySuggestions: FuzzyTipMismatch[] = [];
  if (unmatchedTreeTips.length > 0 && unmatchedMetadataRows.length > 0) {
    const maxCheckTips = Math.min(unmatchedTreeTips.length, 40);
    const maxCheckMeta = Math.min(unmatchedMetadataRows.length, 200);
    for (let i = 0; i < maxCheckTips; i++) {
      const tip = unmatchedTreeTips[i]!;
      const maxAllowed = Math.max(2, Math.min(6, Math.floor(tip.length * 0.25)));
      let bestCand: string | null = null;
      let bestDist = maxAllowed + 1;
      for (let j = 0; j < maxCheckMeta; j++) {
        const cand = unmatchedMetadataRows[j]!;
        const d = boundedLevenshtein(tip, cand, bestDist - 1);
        if (d < bestDist) {
          bestDist = d;
          bestCand = cand;
        }
      }
      if (bestCand !== null && bestDist <= maxAllowed) {
        fuzzySuggestions.push({
          treeTip: tip,
          candidateMetadataId: bestCand,
          editDistance: bestDist,
        });
      }
    }
  }

  return {
    idColumn,
    columns,
    rowsByTipName,
    rawRowCount: rawRows.length,
    matchReport: {
      totalTreeTips: treeTipNames.length,
      totalMetadataRows: rawRows.length,
      matchedCount,
      unmatchedTreeTips,
      unmatchedMetadataRows,
      duplicateMetadataIds,
      fuzzySuggestions,
    },
  };
}
