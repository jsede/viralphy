/**
 * Ambiguity-safe recombination taxon & donor-parent resolver.
 *
 * Maps recombination TSV identifiers (recombinant, minorParent / donor, majorParent)
 * cleanly to tree tips, formatted tip display names, and categorical metadata/trait values
 * (e.g., "RdRp clade" -> "2d-v") while handling real-world RDP4/RDP5 conventions such as:
 *   - Compound alignment headers containing shorter tree tip IDs (e.g. "CoV_2d-ii_ACRED010_53_PV683361" -> "ACRED010_53")
 *   - Outgroup donors cropped from the active ingroup tree but still present in metadata.rowsByTipName
 *   - RDP "Unknown (ClosestSeq)" inferred/proxy donor wrappers (flagged as isProxyUnknown = true)
 *   - Trailing inference markers (*, ^) and multi-candidate lists (SeqA;SeqB requiring unanimous category agreement)
 *   - Safe category-token fallback that never splits on delimiters appearing inside valid category labels
 *   - Honest unknown / ambiguous / unmatched states (never fabricating a clade match)
 */

import type {
  MetadataTable,
  PhyloTree,
  RecombinationColorBy,
  RecombinationInterval,
} from '../types.js';

export type RecombinationMatchStatus =
  | 'matched-category'
  | 'matched-tip'
  | 'matched-token-tip'
  | 'matched-token-cat'
  | 'unknown'
  | 'ambiguous'
  | 'unmatched';

export interface RecombinationTaxonResolution {
  readonly raw: string;
  readonly cleaned: string;
  /** True when RDP4/5 wrapped a closest sampled proxy sequence inside "Unknown (SeqX)" */
  readonly isProxyUnknown: boolean;
  readonly status: RecombinationMatchStatus;
  readonly category: string | null;
  readonly matchedTipId: string | null;
  readonly matchedTipDisplay: string | null;
  /** Human-readable explanation suitable for interactive hover bubbles */
  readonly detail: string;
}

export interface RecombinationEventResolution {
  readonly index: number;
  readonly event: RecombinationInterval;
  readonly compactId: string;
  readonly recombinantDisplay: string;
  readonly recombinantMatch: RecombinationTaxonResolution;
  readonly minorParentMatch: RecombinationTaxonResolution;
  readonly majorParentMatch: RecombinationTaxonResolution;
  /** Resolution corresponding to the active colorBy role (null when colorBy === 'fixed') */
  readonly activeColorMatch: RecombinationTaxonResolution | null;
}

export interface RecombinationResolutionBatch {
  readonly colorBy: RecombinationColorBy;
  readonly column: string | null;
  readonly events: readonly RecombinationEventResolution[];
  readonly matchedCount: number;
  readonly proxyCount: number;
  readonly unknownCount: number;
  readonly ambiguousCount: number;
  readonly unmatchedCount: number;
  readonly totalCount: number;
}

export interface RecombinationLookupContext {
  readonly tree: PhyloTree | null;
  readonly metadata: MetadataTable | null;
  readonly column: string | null;
  /** Valid categorical values for `column` (used for exact & safe-token category matching) */
  readonly validCategories?: readonly string[];
  /** Optional mapping from raw tree tip ID -> formatted display label (respecting TipLabelFormatConfig) */
  readonly displayLabelByTipId?: ReadonlyMap<string, string>;
}

const UNKNOWN_TOKENS = new Set([
  '',
  'unknown',
  'unk',
  'na',
  'n/a',
  'none',
  'null',
  'nil',
  '-',
  '?',
  '.',
  'unassigned',
  'undetermined',
]);

const BOUNDARY_DELIM_RE = /^[_|/:\s.\-()[\]]$/;

function isBoundaryChar(ch: string | undefined): boolean {
  if (!ch) return true;
  return BOUNDARY_DELIM_RE.test(ch);
}

/**
 * Check whether `needleLower` occurs inside `haystackLower` aligned strictly to delimiter boundaries
 * on both ends (preventing spurious partial-word matches).
 */
function isBoundaryContained(needleLower: string, haystackLower: string): boolean {
  if (!needleLower || needleLower.length > haystackLower.length) return false;
  let idx = haystackLower.indexOf(needleLower);
  while (idx >= 0) {
    const prev = idx > 0 ? haystackLower[idx - 1] : undefined;
    const next = idx + needleLower.length < haystackLower.length ? haystackLower[idx + needleLower.length] : undefined;
    if (isBoundaryChar(prev) && isBoundaryChar(next)) {
      return true;
    }
    idx = haystackLower.indexOf(needleLower, idx + 1);
  }
  return false;
}

interface ParsedTaxonRef {
  readonly raw: string;
  readonly cleaned: string;
  readonly isProxyUnknown: boolean;
  readonly isBareUnknown: boolean;
}

function parseTaxonRef(rawInput: string | undefined): ParsedTaxonRef {
  const raw = (rawInput ?? '').trim();
  if (!raw) {
    return { raw: '', cleaned: '', isProxyUnknown: false, isBareUnknown: true };
  }

  // Detect RDP4/5 "Unknown (ClosestSeq)" or "Unknown(ClosestSeq)"
  const proxyMatch = /^unknown\s*\(([^()]+)\)\s*[*^†‡]*$/i.exec(raw);
  if (proxyMatch) {
    const inner = proxyMatch[1]!.trim().replace(/[*^†‡]+$/g, '').trim();
    const innerLower = inner.toLowerCase();
    if (!inner || UNKNOWN_TOKENS.has(innerLower)) {
      return { raw, cleaned: '', isProxyUnknown: false, isBareUnknown: true };
    }
    return { raw, cleaned: inner, isProxyUnknown: true, isBareUnknown: false };
  }

  const cleaned = raw.replace(/[*^†‡]+$/g, '').trim();
  if (UNKNOWN_TOKENS.has(cleaned.toLowerCase())) {
    return { raw, cleaned, isProxyUnknown: false, isBareUnknown: true };
  }
  return { raw, cleaned, isProxyUnknown: false, isBareUnknown: false };
}

interface IndexedTipEntry {
  readonly tipId: string;
  readonly tipIdLower: string;
  readonly displayLabel: string;
  readonly displayLower: string;
  readonly category: string | null;
}

interface BuiltLookupIndex {
  readonly column: string | null;
  readonly categoryByLower: ReadonlyMap<string, string>;
  readonly safeTokenSplitRegex: RegExp;
  readonly entries: readonly IndexedTipEntry[];
  readonly byTipIdLower: ReadonlyMap<string, IndexedTipEntry>;
  /** Populated only for display labels that map uniquely to a single tip/category */
  readonly byUniqueDisplayLower: ReadonlyMap<string, IndexedTipEntry>;
}

function escapeRegexChar(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildLookupIndex(ctx: RecombinationLookupContext): BuiltLookupIndex {
  const { tree, metadata, column, validCategories, displayLabelByTipId } = ctx;

  // Build valid category map
  const categoryByLower = new Map<string, string>();
  if (validCategories) {
    for (const v of validCategories) {
      const s = v.trim();
      if (s && !categoryByLower.has(s.toLowerCase())) {
        categoryByLower.set(s.toLowerCase(), s);
      }
    }
  }
  if (column && metadata) {
    const colMeta = metadata.columns.find((c) => c.name === column);
    if (colMeta?.uniqueValues) {
      for (const v of colMeta.uniqueValues) {
        const s = v.trim();
        if (s && !categoryByLower.has(s.toLowerCase())) {
          categoryByLower.set(s.toLowerCase(), s);
        }
      }
    }
  }

  // Build safe delimiter regex for Tier-4 token category matching:
  // Exclude any delimiter character that appears inside a valid category name (e.g. '-' in "2d-ii"!).
  const candidateDelims = ['_', '|', '/', ':', ';', ',', ' ', '-', '.'];
  const allCats = Array.from(categoryByLower.values());
  const safeDelims = candidateDelims.filter((d) => !allCats.some((c) => c.includes(d)));
  const safeTokenSplitRegex =
    safeDelims.length > 0
      ? new RegExp(`[${safeDelims.map(escapeRegexChar).join('')}]+`)
      : /\s+/;

  // Collect all tips from active tree + all metadata rows (including cropped outgroups!)
  const tipEntriesMap = new Map<string, IndexedTipEntry>();
  const readCategory = (tipId: string, nodeIndex?: number): string | null => {
    if (!column) return null;
    const row = metadata?.rowsByTipName[tipId];
    if (row) {
      const raw = row[column];
      if (raw !== null && raw !== undefined) {
        const s = String(raw).trim();
        if (s && !UNKNOWN_TOKENS.has(s.toLowerCase())) {
          return categoryByLower.get(s.toLowerCase()) ?? s;
        }
      }
    }
    if (tree && nodeIndex !== undefined) {
      const tv = tree.annotations[nodeIndex]?.traits[column];
      if (typeof tv === 'string') {
        const s = tv.trim();
        if (s && !UNKNOWN_TOKENS.has(s.toLowerCase())) {
          return categoryByLower.get(s.toLowerCase()) ?? s;
        }
      }
    }
    return null;
  };

  if (tree) {
    for (let u = 0; u < tree.nodeCount; u++) {
      if (!tree.isTip[u]) continue;
      const tipId = (tree.names[u] ?? '').trim();
      if (!tipId) continue;
      const key = tipId.toLowerCase();
      if (tipEntriesMap.has(key)) continue;
      const disp = (displayLabelByTipId?.get(tipId) ?? tipId).trim() || tipId;
      const cat = readCategory(tipId, u);
      if (cat && !categoryByLower.has(cat.toLowerCase())) {
        categoryByLower.set(cat.toLowerCase(), cat);
      }
      tipEntriesMap.set(key, {
        tipId,
        tipIdLower: key,
        displayLabel: disp,
        displayLower: disp.toLowerCase(),
        category: cat,
      });
    }
  }

  if (metadata) {
    for (const rawTipId of Object.keys(metadata.rowsByTipName)) {
      const tipId = rawTipId.trim();
      if (!tipId) continue;
      const key = tipId.toLowerCase();
      if (tipEntriesMap.has(key)) continue;
      const disp = (displayLabelByTipId?.get(tipId) ?? tipId).trim() || tipId;
      const cat = readCategory(tipId);
      if (cat && !categoryByLower.has(cat.toLowerCase())) {
        categoryByLower.set(cat.toLowerCase(), cat);
      }
      tipEntriesMap.set(key, {
        tipId,
        tipIdLower: key,
        displayLabel: disp,
        displayLower: disp.toLowerCase(),
        category: cat,
      });
    }
  }

  const entries = Array.from(tipEntriesMap.values());
  const byTipIdLower = new Map<string, IndexedTipEntry>();
  const displayBuckets = new Map<string, IndexedTipEntry[]>();
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    byTipIdLower.set(e.tipIdLower, e);
    const arr = displayBuckets.get(e.displayLower);
    if (arr) arr.push(e);
    else displayBuckets.set(e.displayLower, [e]);
  }

  const byUniqueDisplayLower = new Map<string, IndexedTipEntry>();
  for (const [dispKey, bucket] of displayBuckets.entries()) {
    if (bucket.length === 1) {
      byUniqueDisplayLower.set(dispKey, bucket[0]!);
    }
  }

  return {
    column,
    categoryByLower,
    safeTokenSplitRegex,
    entries,
    byTipIdLower,
    byUniqueDisplayLower,
  };
}

function resolveSingleCandidate(
  candidate: string,
  raw: string,
  isProxyUnknown: boolean,
  index: BuiltLookupIndex
): RecombinationTaxonResolution {
  const lower = candidate.toLowerCase();
  const proxyPrefix = isProxyUnknown ? 'Proxy donor (RDP Unknown): ' : '';

  // Tier 1: Exact category match (e.g. "Clade_C" or "2d-v")
  if (index.column) {
    const exactCat = index.categoryByLower.get(lower);
    if (exactCat) {
      return {
        raw,
        cleaned: candidate,
        isProxyUnknown,
        status: 'matched-category',
        category: exactCat,
        matchedTipId: null,
        matchedTipDisplay: null,
        detail: `${proxyPrefix}${index.column}: ${exactCat}`,
      };
    }
  }

  // Tier 2: Exact tip ID or unique formatted display label match (checks both active tree & full metadata rows)
  const exactEntry = index.byTipIdLower.get(lower) ?? index.byUniqueDisplayLower.get(lower);
  if (exactEntry) {
    if (index.column && exactEntry.category) {
      return {
        raw,
        cleaned: candidate,
        isProxyUnknown,
        status: 'matched-tip',
        category: exactEntry.category,
        matchedTipId: exactEntry.tipId,
        matchedTipDisplay: exactEntry.displayLabel,
        detail: `${proxyPrefix}tip ${exactEntry.displayLabel} -> ${index.column}: ${exactEntry.category}`,
      };
    }
    return {
      raw,
      cleaned: candidate,
      isProxyUnknown,
      status: index.column ? 'unmatched' : 'matched-tip',
      category: null,
      matchedTipId: exactEntry.tipId,
      matchedTipDisplay: exactEntry.displayLabel,
      detail: index.column
        ? `${proxyPrefix}tip ${exactEntry.displayLabel} has no ${index.column} value`
        : `${proxyPrefix}tip ${exactEntry.displayLabel}`,
    };
  }

  // Tier 3: Boundary-delimited tip match inside compound headers (e.g. "ACRED010_53" in "CoV_2d-ii_ACRED010_53_PV683361")
  // Longest matched tip ID wins; ties must be unique (or unanimous on category when coloring).
  let bestLen = 0;
  let bestMatches: IndexedTipEntry[] = [];
  for (let i = 0; i < index.entries.length; i++) {
    const e = index.entries[i]!;
    let matchedLen = 0;
    if (e.tipIdLower.length >= 4 && isBoundaryContained(e.tipIdLower, lower)) {
      matchedLen = Math.max(matchedLen, e.tipIdLower.length);
    }
    if (e.displayLower.length >= 4 && e.displayLower !== e.tipIdLower && isBoundaryContained(e.displayLower, lower)) {
      matchedLen = Math.max(matchedLen, e.displayLower.length);
    }
    if (lower.length >= 4 && isBoundaryContained(lower, e.tipIdLower)) {
      matchedLen = Math.max(matchedLen, lower.length);
    }
    if (matchedLen > 0) {
      if (matchedLen > bestLen) {
        bestLen = matchedLen;
        bestMatches = [e];
      } else if (matchedLen === bestLen) {
        bestMatches.push(e);
      }
    }
  }

  if (bestMatches.length === 1) {
    const m = bestMatches[0]!;
    if (index.column && m.category) {
      return {
        raw,
        cleaned: candidate,
        isProxyUnknown,
        status: 'matched-token-tip',
        category: m.category,
        matchedTipId: m.tipId,
        matchedTipDisplay: m.displayLabel,
        detail: `${proxyPrefix}matched tip ${m.displayLabel} -> ${index.column}: ${m.category}`,
      };
    }
    return {
      raw,
      cleaned: candidate,
      isProxyUnknown,
      status: index.column ? 'unmatched' : 'matched-token-tip',
      category: null,
      matchedTipId: m.tipId,
      matchedTipDisplay: m.displayLabel,
      detail: index.column
        ? `${proxyPrefix}matched tip ${m.displayLabel} (no ${index.column} value)`
        : `${proxyPrefix}matched tip ${m.displayLabel}`,
    };
  } else if (bestMatches.length > 1 && index.column) {
    // Multiple matching tips (e.g. clade prefix "Recomb_R" matching Recomb_R_01..03):
    // Resolve ONLY if all matching tips with non-null category agree unanimously!
    const cats = new Set<string>();
    for (const m of bestMatches) {
      if (m.category) cats.add(m.category);
    }
    if (cats.size === 1) {
      const agreed = Array.from(cats)[0]!;
      return {
        raw,
        cleaned: candidate,
        isProxyUnknown,
        status: 'matched-token-tip',
        category: agreed,
        matchedTipId: null,
        matchedTipDisplay: null,
        detail: `${proxyPrefix}${bestMatches.length} matching tips -> ${index.column}: ${agreed}`,
      };
    }
    if (cats.size > 1) {
      return {
        raw,
        cleaned: candidate,
        isProxyUnknown,
        status: 'ambiguous',
        category: null,
        matchedTipId: null,
        matchedTipDisplay: null,
        detail: `${proxyPrefix}ambiguous across ${Array.from(cats).join(' / ')}`,
      };
    }
  }

  // Tier 4: Safe delimiter-token category fallback when sequence is absent from tree & metadata
  if (index.column && index.categoryByLower.size > 0) {
    const tokens = candidate
      .split(index.safeTokenSplitRegex)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    const matchedCats = new Set<string>();
    for (const tok of tokens) {
      const c = index.categoryByLower.get(tok.toLowerCase());
      if (c) matchedCats.add(c);
    }
    if (matchedCats.size === 1) {
      const cat = Array.from(matchedCats)[0]!;
      return {
        raw,
        cleaned: candidate,
        isProxyUnknown,
        status: 'matched-token-cat',
        category: cat,
        matchedTipId: null,
        matchedTipDisplay: null,
        detail: `${proxyPrefix}inferred from name token -> ${index.column}: ${cat}`,
      };
    }
    if (matchedCats.size > 1) {
      return {
        raw,
        cleaned: candidate,
        isProxyUnknown,
        status: 'ambiguous',
        category: null,
        matchedTipId: null,
        matchedTipDisplay: null,
        detail: `${proxyPrefix}ambiguous category tokens (${Array.from(matchedCats).join(' / ')})`,
      };
    }
  }

  return {
    raw,
    cleaned: candidate,
    isProxyUnknown,
    status: 'unmatched',
    category: null,
    matchedTipId: null,
    matchedTipDisplay: null,
    detail: index.column
      ? `${proxyPrefix}unmatched in tree/metadata (${index.column})`
      : `${proxyPrefix}not in active tree`,
  };
}

function resolveWithIndex(
  rawInput: string | undefined,
  index: BuiltLookupIndex
): RecombinationTaxonResolution {
  const parsed = parseTaxonRef(rawInput);
  if (parsed.isBareUnknown) {
    return {
      raw: parsed.raw,
      cleaned: parsed.cleaned,
      isProxyUnknown: false,
      status: 'unknown',
      category: null,
      matchedTipId: null,
      matchedTipDisplay: null,
      detail: parsed.raw ? 'Unknown / unspecified' : 'Not specified',
    };
  }

  // If the full string is an exact category or exact tip/display match, return immediately
  // (preserves literal tip IDs that might themselves contain commas/semicolons).
  const lower = parsed.cleaned.toLowerCase();
  const isExactCategory = Boolean(index.column && index.categoryByLower.has(lower));
  const isExactTip = index.byTipIdLower.has(lower) || index.byUniqueDisplayLower.has(lower);
  if (isExactCategory || isExactTip) {
    return resolveSingleCandidate(parsed.cleaned, parsed.raw, parsed.isProxyUnknown, index);
  }

  // Handle multi-candidate parent lists (e.g. "SeqA;SeqB" or "Clade_A, Clade_B") BEFORE
  // substring/token matching so conflicting candidates are NEVER masked by a partial prefix hit.
  if (/[;,]/.test(parsed.cleaned)) {
    const parts = parsed.cleaned
      .split(/[;,]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 1) {
      const subResults = parts.map((p) => {
        const subParsed = parseTaxonRef(p);
        if (subParsed.isBareUnknown) return null;
        return resolveSingleCandidate(
          subParsed.cleaned,
          p,
          parsed.isProxyUnknown || subParsed.isProxyUnknown,
          index
        );
      });
      const cats = new Set<string>();
      let anyProxy = parsed.isProxyUnknown;
      let anyAmbiguous = false;
      for (const r of subResults) {
        if (!r) continue;
        if (r.isProxyUnknown) anyProxy = true;
        if (r.status === 'ambiguous') anyAmbiguous = true;
        if (r.category) cats.add(r.category);
      }
      if (anyAmbiguous || cats.size > 1) {
        return {
          raw: parsed.raw,
          cleaned: parsed.cleaned,
          isProxyUnknown: anyProxy,
          status: 'ambiguous',
          category: null,
          matchedTipId: null,
          matchedTipDisplay: null,
          detail: `Ambiguous across multiple candidates (${Array.from(cats).join(' / ') || 'conflicting'})`,
        };
      }
      if (cats.size === 1) {
        const agreed = Array.from(cats)[0]!;
        return {
          raw: parsed.raw,
          cleaned: parsed.cleaned,
          isProxyUnknown: anyProxy,
          status: 'matched-tip',
          category: agreed,
          matchedTipId: null,
          matchedTipDisplay: null,
          detail: `${anyProxy ? 'Proxy donor: ' : ''}${parts.length} candidates -> ${index.column}: ${agreed}`,
        };
      }
      return {
        raw: parsed.raw,
        cleaned: parsed.cleaned,
        isProxyUnknown: anyProxy,
        status: 'unmatched',
        category: null,
        matchedTipId: null,
        matchedTipDisplay: null,
        detail: index.column
          ? `Unmatched across ${parts.length} candidates (${index.column})`
          : `Unmatched across ${parts.length} candidates`,
      };
    }
  }

  return resolveSingleCandidate(parsed.cleaned, parsed.raw, parsed.isProxyUnknown, index);
}

/**
 * Resolve a single recombination taxon/parent string against the tree + metadata + color column.
 */
export function resolveRecombinationTaxonToCategory(
  rawInput: string | undefined,
  ctx: RecombinationLookupContext
): RecombinationTaxonResolution {
  const index = buildLookupIndex(ctx);
  return resolveWithIndex(rawInput, index);
}

/**
 * Format a concise uniform event badge (`E1`, `E2`, ... or concise TSV ID when already short like `R1`, `EV2`).
 */
export function formatCompactRecombEventId(rec: RecombinationInterval, index: number): string {
  const raw = (rec.id ?? '').trim();
  if (!raw) return `E${index + 1}`;
  // Purely numeric IDs ("1", "2") -> "E1", "E2"
  if (/^\d{1,3}$/.test(raw)) return `E${raw}`;
  // Already concise identifier (e.g. "E1", "R1", "EV12", "REC1")
  if (raw.length <= 6 && !/^recomb/i.test(raw)) return raw;
  return `E${index + 1}`;
}

/**
 * Batch-resolve every recombination event once (recombinant, minor parent, major parent)
 * with aggregate match statistics for rendering, legends, hover tooltips, and sidebar diagnostics.
 */
export function resolveRecombinationEvents(
  recombination: readonly RecombinationInterval[],
  colorBy: RecombinationColorBy,
  ctx: RecombinationLookupContext
): RecombinationResolutionBatch {
  const index = buildLookupIndex(ctx);
  const events: RecombinationEventResolution[] = [];
  let matchedCount = 0;
  let proxyCount = 0;
  let unknownCount = 0;
  let ambiguousCount = 0;
  let unmatchedCount = 0;

  for (let i = 0; i < recombination.length; i++) {
    const ev = recombination[i]!;
    const compactId = formatCompactRecombEventId(ev, i);
    const recombinantMatch = resolveWithIndex(ev.recombinant, index);
    const minorParentMatch = resolveWithIndex(ev.minorParent, index);
    const majorParentMatch = resolveWithIndex(ev.majorParent, index);

    const recombinantDisplay =
      recombinantMatch.matchedTipDisplay ??
      (ev.recombinant && ev.recombinant.trim() ? ev.recombinant.trim() : compactId);

    const activeColorMatch =
      colorBy === 'minor-parent'
        ? minorParentMatch
        : colorBy === 'recombinant'
          ? recombinantMatch
          : colorBy === 'major-parent'
            ? majorParentMatch
            : null;

    if (activeColorMatch) {
      if (activeColorMatch.category !== null) {
        matchedCount++;
        if (activeColorMatch.isProxyUnknown) proxyCount++;
      } else if (activeColorMatch.status === 'unknown') {
        unknownCount++;
      } else if (activeColorMatch.status === 'ambiguous') {
        ambiguousCount++;
      } else {
        unmatchedCount++;
      }
    }

    events.push({
      index: i,
      event: ev,
      compactId,
      recombinantDisplay,
      recombinantMatch,
      minorParentMatch,
      majorParentMatch,
      activeColorMatch,
    });
  }

  return {
    colorBy,
    column: index.column,
    events,
    matchedCount,
    proxyCount,
    unknownCount,
    ambiguousCount,
    unmatchedCount,
    totalCount: recombination.length,
  };
}
