/**
 * Scientific tree semantics: branch-length unit inference, dataset-level support semantics
 * (Posterior / Support / SH-aLRT / Bootstrap / Node ID + 0-1 vs 0-100 scales),
 * cladistic mutation classification (Synapomorphy / Autapomorphy / Homoplasy),
 * and high-cardinality metadata track auto-selection guards.
 */

import type {
  BranchMutation,
  BranchUnit,
  MetadataColumn,
  MutationClassification,
  NodeAnnotation,
  PhyloTree,
  ResolvedSupportScale,
  SupportScale,
  SupportType,
  TemporalResult,
  TreeSourceFormat,
} from '../types.js';

export const DEFAULT_MAX_AUTO_TRACK_CATEGORIES = 12;

const STRICT_NUMERIC_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const DUAL_NUMERIC_SUPPORT_RE = /^\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?$/;

/**
 * Returns true if a trimmed string is a pure numeric value (including "0", "0.732", "1", "100").
 * Strictly distinguishes empty strings and non-numeric node identifiers (e.g. "Clade_A").
 */
export function isStrictNumericLabel(label: string): boolean {
  const s = label.trim();
  if (!s) return false;
  return STRICT_NUMERIC_RE.test(s) && Number.isFinite(Number(s));
}

/**
 * Returns true if a node label looks like a raw numeric support string (e.g. "1", "0.95", "100", "95/100")
 * that should NOT be treated as a human clade name when collapsing a clade.
 */
export function isNumericSupportLikeLabel(label: string): boolean {
  const s = label.trim();
  if (!s) return false;
  return isStrictNumericLabel(s) || DUAL_NUMERIC_SUPPORT_RE.test(s);
}

/**
 * Parse a raw internal node label as a numeric support value in [0, 100].
 * Returns 0 for "0" (distinct from null for missing "" or non-numeric IDs like "Node_A").
 */
export function parseNumericSupportLabel(label: string): number | null {
  const s = label.trim();
  if (!s || !STRICT_NUMERIC_RE.test(s)) return null;
  const val = Number(s);
  if (!Number.isFinite(val) || val < 0 || val > 100) return null;
  return val;
}

/**
 * Parse IQ-TREE slash-separated dual support labels such as "95.4/98", "100/100", or "0.95/98"
 * representing [SH-aLRT, UFBoot] (both values in [0, 100]).
 */
export function parseDualSupportLabel(label: string): readonly [number, number] | null {
  const s = label.trim();
  if (!s || !DUAL_NUMERIC_SUPPORT_RE.test(s)) return null;
  const parts = s.split('/');
  if (parts.length !== 2) return null;
  const a = Number(parts[0]!.trim());
  const b = Number(parts[1]!.trim());
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || a > 100 || b < 0 || b > 100) {
    return null;
  }
  return [a, b];
}

/**
 * Conservatively infer dataset-level default support type and numeric scale from parsed annotations & labels.
 * - BEAST/MrBayes NEXUS with explicit [&posterior=...] -> 'posterior' ('0-1')
 * - IQ-TREE slash-separated dual labels ("95.4/98") -> 'sh-alrt-ufboot' ('0-100')
 * - Explicit [&sh_alrt=...] -> 'sh-alrt'
 * - Explicit [&bootstrap=...] / [&ufboot=...] -> 'bootstrap'
 * - Generic Newick with numeric internal labels -> 'support' ('0-1' if max <= 1 else '0-100')
 * - Internal nodes with non-numeric names only -> 'node-id'
 */
export function inferSupportDefaults(
  annotations: readonly (NodeAnnotation | null)[],
  names: readonly string[],
  isTip: Uint8Array,
  rootIndex: number,
  sourceFormat: TreeSourceFormat
): { defaultSupportType: SupportType; defaultSupportScale: ResolvedSupportScale } {
  let hasExplicitPosterior = false;
  let hasExplicitShAlrt = false;
  let hasExplicitBootstrap = false;
  let dualSupportCount = 0;
  let hasNumericRawSupport = false;
  let hasNonNumericInternalLabel = false;
  let maxNumericSupport = -1;

  for (let u = 0; u < names.length; u++) {
    if (isTip[u] === 1) continue;
    const ann = annotations[u];
    const isRoot = u === rootIndex;

    if (ann) {
      if (ann.dualSupport) {
        dualSupportCount++;
        const m = Math.max(ann.dualSupport[0], ann.dualSupport[1]);
        if (m > maxNumericSupport) maxNumericSupport = m;
      }
      if (
        ann.explicitSupportKind === 'posterior' ||
        (sourceFormat === 'nexus' && ann.posterior !== undefined && Number.isFinite(ann.posterior))
      ) {
        hasExplicitPosterior = true;
        if (ann.posterior !== undefined && ann.posterior > maxNumericSupport) {
          maxNumericSupport = ann.posterior;
        }
      } else if (ann.explicitSupportKind === 'sh-alrt') {
        hasExplicitShAlrt = true;
        if (ann.bootstrap !== undefined && ann.bootstrap > maxNumericSupport) {
          maxNumericSupport = ann.bootstrap;
        }
      } else if (ann.explicitSupportKind === 'bootstrap' || ann.bootstrap !== undefined) {
        hasExplicitBootstrap = true;
        if (ann.bootstrap !== undefined && ann.bootstrap > maxNumericSupport) {
          maxNumericSupport = ann.bootstrap;
        }
      }
      if (ann.rawSupport !== undefined && Number.isFinite(ann.rawSupport)) {
        hasNumericRawSupport = true;
        if (ann.rawSupport > maxNumericSupport) {
          maxNumericSupport = ann.rawSupport;
        }
      }
    }

    if (!isRoot) {
      const rawName = (names[u] ?? '').trim();
      if (rawName !== '') {
        const dual = parseDualSupportLabel(rawName);
        if (dual !== null) {
          dualSupportCount++;
          const m = Math.max(dual[0], dual[1]);
          if (m > maxNumericSupport) maxNumericSupport = m;
        } else {
          const parsed = parseNumericSupportLabel(rawName);
          if (parsed !== null) {
            hasNumericRawSupport = true;
            if (parsed > maxNumericSupport) maxNumericSupport = parsed;
          } else {
            hasNonNumericInternalLabel = true;
          }
        }
      }
    }
  }

  let defaultSupportType: SupportType = 'support';
  if (hasExplicitPosterior) {
    defaultSupportType = 'posterior';
  } else if (dualSupportCount > 0) {
    defaultSupportType = 'sh-alrt-ufboot';
  } else if (hasExplicitShAlrt) {
    defaultSupportType = 'sh-alrt';
  } else if (hasExplicitBootstrap) {
    defaultSupportType = 'bootstrap';
  } else if (hasNumericRawSupport) {
    defaultSupportType = 'support';
  } else if (hasNonNumericInternalLabel) {
    defaultSupportType = 'node-id';
  }

  const defaultSupportScale: ResolvedSupportScale =
    defaultSupportType === 'posterior' ? '0-1' : maxNumericSupport > 1 ? '0-100' : '0-1';

  return { defaultSupportType, defaultSupportScale };
}

export function supportTypeDisplayLabel(type: SupportType): string {
  switch (type) {
    case 'posterior':
      return 'Posterior';
    case 'sh-alrt':
      return 'SH-aLRT';
    case 'sh-alrt-ufboot':
      return 'SH-aLRT / UFBoot';
    case 'bootstrap':
      return 'Bootstrap';
    case 'node-id':
      return 'Node ID';
    case 'support':
    default:
      return 'Support';
  }
}

export interface ResolvedNodeSupport {
  readonly type: SupportType;
  readonly scale: ResolvedSupportScale;
  readonly rawLabel: string;
  /** Numeric support in native dataset scale (0 is valid and strictly distinct from null) */
  readonly numericValue: number | null;
  /** Support normalized to [0, 1] for threshold comparison (null when missing or non-numeric) */
  readonly normalized01: number | null;
  /** Optional IQ-TREE dual support values [SH-aLRT, UFBoot] in native scale */
  readonly dualValues?: readonly [number, number] | null;
  /** Optional dual normalized [0..1] pair for compound threshold evaluation */
  readonly dualNormalized01?: readonly [number, number] | null;
  /** Compact label for on-tree rendering */
  readonly displayShort: string | null;
  /** Detailed label for Branch Inspector / tooltip */
  readonly displayDetail: string | null;
  readonly isMissing: boolean;
  readonly isNonNumericId: boolean;
}

export type SupportTier = 'strong' | 'moderate' | 'low' | 'none';

/**
 * Classify a resolved node support into publication tiers ('strong' / 'moderate' / 'low' / 'none').
 * - Standard single metric: strong >= 0.95, moderate >= threshold01, low < threshold01.
 * - IQ-TREE dual SH-aLRT/UFBoot: strong when SH-aLRT >= 80% AND UFBoot >= 95% (Guindon/Minh standard);
 *   moderate when both >= threshold01 (default 70%/70%); low otherwise.
 */
export function evaluateSupportTier(
  resolved: ResolvedNodeSupport,
  threshold01 = 0.7
): SupportTier {
  if (resolved.type === 'node-id') return 'none';
  if (resolved.type === 'sh-alrt-ufboot' && resolved.dualNormalized01) {
    const [sh01, uf01] = resolved.dualNormalized01;
    if (sh01 >= 0.8 && uf01 >= 0.95) return 'strong';
    if (sh01 >= threshold01 && uf01 >= threshold01) return 'moderate';
    return 'low';
  }
  if (resolved.normalized01 === null) return 'none';
  if (resolved.normalized01 >= 0.95) return 'strong';
  if (resolved.normalized01 >= threshold01) return 'moderate';
  return 'low';
}

function fmtCompactPct(v: number): string {
  const rounded = Math.round(v);
  return Math.abs(v - rounded) < 1e-4 ? String(rounded) : v.toFixed(1);
}

/**
 * Resolve an internal node's support value cleanly under the active dataset supportType & supportScale.
 * Strictly distinguishes numeric 0, missing/unlabeled nodes, non-numeric node IDs, and IQ-TREE dual supports.
 */
export function resolveNodeSupport(
  tree: PhyloTree,
  nodeIndex: number,
  supportType?: SupportType,
  supportScale: SupportScale = 'auto'
): ResolvedNodeSupport {
  const effectiveType: SupportType = supportType ?? tree.defaultSupportType;
  const effectiveScale: ResolvedSupportScale =
    supportScale === 'auto' ? tree.defaultSupportScale : supportScale;
  const rawLabel = (tree.names[nodeIndex] ?? '').trim();
  const ann = tree.annotations[nodeIndex];

  if (effectiveType === 'node-id') {
    return {
      type: effectiveType,
      scale: effectiveScale,
      rawLabel,
      numericValue: null,
      normalized01: null,
      dualValues: null,
      dualNormalized01: null,
      displayShort: rawLabel !== '' ? rawLabel : null,
      displayDetail: rawLabel !== '' ? rawLabel : null,
      isMissing: rawLabel === '',
      isNonNumericId: rawLabel !== '' && !isNumericSupportLikeLabel(rawLabel),
    };
  }

  const parsedDual = ann?.dualSupport ?? (rawLabel !== '' ? parseDualSupportLabel(rawLabel) : null);

  if (effectiveType === 'sh-alrt-ufboot' && parsedDual !== null) {
    const [rawA, rawB] = parsedDual;
    const normA =
      effectiveScale === '0-100'
        ? Math.max(0, Math.min(1, rawA / 100))
        : Math.max(0, Math.min(1, rawA > 1 ? rawA / 100 : rawA));
    const normB =
      effectiveScale === '0-100'
        ? Math.max(0, Math.min(1, rawB / 100))
        : Math.max(0, Math.min(1, rawB > 1 ? rawB / 100 : rawB));
    const displayShort =
      effectiveScale === '0-100'
        ? `${fmtCompactPct(rawA)}/${fmtCompactPct(rawB)}`
        : `${normA.toFixed(2)}/${normB.toFixed(2)}`;
    const displayDetail =
      effectiveScale === '0-100'
        ? `${fmtCompactPct(rawA)}% / ${fmtCompactPct(rawB)}%`
        : `${normA.toFixed(2)} / ${normB.toFixed(2)}`;
    return {
      type: effectiveType,
      scale: effectiveScale,
      rawLabel,
      numericValue: Math.min(rawA, rawB),
      normalized01: Math.min(normA, normB),
      dualValues: parsedDual,
      dualNormalized01: [normA, normB],
      displayShort,
      displayDetail,
      isMissing: false,
      isNonNumericId: false,
    };
  }

  let numericValue: number | null = null;
  if (effectiveType === 'sh-alrt' && parsedDual !== null) {
    numericValue = parsedDual[0];
  } else if (effectiveType === 'bootstrap' && parsedDual !== null) {
    numericValue = parsedDual[1];
  } else if (effectiveType === 'posterior' && ann?.posterior !== undefined && Number.isFinite(ann.posterior)) {
    numericValue = ann.posterior;
  } else if (
    (effectiveType === 'bootstrap' || effectiveType === 'sh-alrt') &&
    ann?.bootstrap !== undefined &&
    Number.isFinite(ann.bootstrap)
  ) {
    numericValue = ann.bootstrap;
  } else if (ann?.posterior !== undefined && Number.isFinite(ann.posterior)) {
    numericValue = ann.posterior;
  } else if (ann?.bootstrap !== undefined && Number.isFinite(ann.bootstrap)) {
    numericValue = ann.bootstrap;
  } else if (ann?.rawSupport !== undefined && Number.isFinite(ann.rawSupport)) {
    numericValue = ann.rawSupport;
  } else if (parsedDual !== null) {
    numericValue = parsedDual[1];
  } else if (rawLabel !== '') {
    numericValue = parseNumericSupportLabel(rawLabel);
  }

  if (numericValue === null) {
    const isNonNumericId = rawLabel !== '' && !isNumericSupportLikeLabel(rawLabel);
    return {
      type: effectiveType,
      scale: effectiveScale,
      rawLabel,
      numericValue: null,
      normalized01: null,
      dualValues: null,
      dualNormalized01: null,
      displayShort: null,
      displayDetail: null,
      isMissing: !isNonNumericId,
      isNonNumericId,
    };
  }

  const normalized01 =
    effectiveScale === '0-100'
      ? Math.max(0, Math.min(1, numericValue / 100))
      : Math.max(0, Math.min(1, numericValue > 1 ? numericValue / 100 : numericValue));

  let displayShort: string;
  let displayDetail: string;
  if (effectiveScale === '0-100') {
    const rounded = Math.round(numericValue);
    displayShort = Math.abs(numericValue - rounded) < 1e-4 ? String(rounded) : numericValue.toFixed(1);
    displayDetail = Math.abs(numericValue - rounded) < 1e-4 ? String(rounded) : numericValue.toFixed(2);
  } else {
    const scaled01 = numericValue > 1 ? numericValue / 100 : numericValue;
    if (scaled01 === 0) {
      displayShort = '0';
      displayDetail = '0';
    } else if (Math.abs(scaled01 - 1) < 1e-6) {
      displayShort = '1';
      displayDetail = '1.000';
    } else {
      displayShort = scaled01.toFixed(2);
      displayDetail = Number(scaled01.toFixed(3)).toString();
    }
  }

  return {
    type: effectiveType,
    scale: effectiveScale,
    rawLabel,
    numericValue,
    normalized01,
    dualValues: parsedDual,
    dualNormalized01: null,
    displayShort,
    displayDetail,
    isMissing: false,
    isNonNumericId: false,
  };
}

export interface BranchUnitInference {
  readonly branchUnit: BranchUnit;
  readonly calendarAnchor?: number;
  readonly isTimeScaled: boolean;
  readonly reason: string;
}

/**
 * Unified heuristic + parser-metadata inference for branch-length units ('years' vs 'substitutions' vs 'unknown').
 * Shared across tree parsing, TemporalPanel, TopBar Time-Scaled guard, and SceneGraph calendar axis.
 */
export function inferBranchUnitFromArrays(params: {
  readonly sourceFormat: TreeSourceFormat;
  readonly nodeCount: number;
  readonly rootIndex: number;
  readonly firstChild: Int32Array;
  readonly nextSibling: Int32Array;
  readonly branchLength: Float64Array;
  readonly annotations: readonly (NodeAnnotation | null)[];
  readonly missingLengthCount: number;
  readonly calendarAnchor?: number;
}): BranchUnitInference {
  const {
    sourceFormat,
    nodeCount,
    rootIndex,
    firstChild,
    nextSibling,
    branchLength,
    annotations,
    missingLengthCount,
    calendarAnchor,
  } = params;

  let hpdCount = 0;
  let heightCount = 0;
  let numDateCount = 0;
  for (let u = 0; u < nodeCount; u++) {
    const ann = annotations[u];
    if (!ann) continue;
    if (ann.height95Hpd !== undefined) hpdCount++;
    if (ann.height !== undefined && Number.isFinite(ann.height)) heightCount++;
    if (ann.numDate !== undefined && Number.isFinite(ann.numDate)) numDateCount++;
  }

  // Compute max root-to-tip distance iteratively
  const dist = new Float64Array(nodeCount);
  const stack: number[] = [rootIndex];
  let maxRootDist = 0;
  while (stack.length > 0) {
    const u = stack.pop()!;
    const du = dist[u]!;
    if (du > maxRootDist) maxRootDist = du;
    for (let c = firstChild[u]!; c !== -1; c = nextSibling[c]!) {
      const bl = branchLength[c]!;
      const safeBl = Number.isFinite(bl) && bl > 0 ? bl : 0;
      dist[c] = du + safeBl;
      stack.push(c);
    }
  }

  if (sourceFormat === 'auspice' && numDateCount >= 2) {
    return {
      branchUnit: 'years',
      calendarAnchor,
      isTimeScaled: true,
      reason: 'Auspice JSON num_date annotations',
    };
  }

  if (hpdCount >= 2) {
    return {
      branchUnit: 'years',
      calendarAnchor,
      isTimeScaled: true,
      reason: 'BEAST height_95%_HPD annotations',
    };
  }

  if (sourceFormat === 'nexus' && heightCount >= 2 && maxRootDist >= 0.25) {
    return {
      branchUnit: 'years',
      calendarAnchor,
      isTimeScaled: true,
      reason: 'NEXUS node height annotations with year-scale span',
    };
  }

  if (nodeCount > 1 && (missingLengthCount >= nodeCount - 1 || maxRootDist <= 0)) {
    return {
      branchUnit: 'unknown',
      calendarAnchor,
      isTimeScaled: false,
      reason: 'Branches lack finite positive lengths',
    };
  }

  return {
    branchUnit: 'substitutions',
    calendarAnchor,
    isTimeScaled: false,
    reason: 'Genetic-distance branch lengths (substitutions/site)',
  };
}

/**
 * Refine branch-unit inference using Temporal root-to-tip regression when sampling dates are available.
 * Detects time-scaled trees (including plain Newick TreeTime trees whose slope is ~1.0 yr/yr)
 * while keeping substitution-rate ML trees (slope ~ 1e-4..1e-2 subs/site/yr) cleanly as 'substitutions'.
 */
export function inferBranchUnit(
  tree: PhyloTree,
  temporal?: TemporalResult | null
): BranchUnitInference {
  const baseAnchor = tree.calendarAnchor ?? tree.maxTipDate;
  if (tree.branchUnit === 'years') {
    return {
      branchUnit: 'years',
      calendarAnchor: baseAnchor,
      isTimeScaled: true,
      reason: 'Time-scaled tree metadata',
    };
  }

  if (temporal && temporal.validPointCount >= 2) {
    let maxDist = 0;
    let minDate = Infinity;
    let maxDate = -Infinity;
    for (const p of temporal.points) {
      if (p.rootToTipDistance > maxDist) maxDist = p.rootToTipDistance;
      if (p.date < minDate) minDate = p.date;
      if (p.date > maxDate) maxDate = p.date;
    }
    const dateSpan = Math.max(0, maxDate - minDate);
    let heightAnnotatedNodes = 0;
    for (const ann of tree.annotations) {
      if (ann && (ann.height !== undefined || ann.height95Hpd !== undefined)) {
        heightAnnotatedNodes++;
        if (heightAnnotatedNodes >= 2) break;
      }
    }
    const slopeNearOne =
      temporal.slope >= 0.65 &&
      temporal.slope <= 1.65 &&
      maxDist >= 0.25 &&
      dateSpan > 0;
    const beastTimeScale =
      heightAnnotatedNodes >= 2 &&
      maxDist >= 0.4 &&
      temporal.slope >= 0.45 &&
      dateSpan > 0;

    if (slopeNearOne || beastTimeScale) {
      const anchor = Number.isFinite(maxDate) ? maxDate : baseAnchor;
      return {
        branchUnit: 'years',
        calendarAnchor: anchor,
        isTimeScaled: true,
        reason: 'Temporal root-to-tip slope ~ 1.0 yr/yr',
      };
    }
  }

  return {
    branchUnit: tree.branchUnit,
    calendarAnchor: baseAnchor,
    isTimeScaled: false,
    reason:
      tree.branchUnit === 'unknown'
        ? 'Branch length units unknown'
        : 'Genetic-distance branch lengths (substitutions/site)',
  };
}

/**
 * Cladistic classification for Fitch-reconstructed branch mutations:
 * - Internal branch (descendantTipCount >= 2) with CI === 1.0 -> 'synapomorphy'
 * - Terminal branch (descendantTipCount === 1) with CI === 1.0 -> 'autapomorphy'
 * - Either branch type with CI < 1.0 (or recurrent homoplasy) -> 'homoplasy'
 */
export function classifyBranchMutation(
  mut: Pick<BranchMutation, 'isHomoplasy' | 'consistencyIndex'>,
  descendantTipCount: number
): MutationClassification {
  if (mut.isHomoplasy || mut.consistencyIndex < 1.0 - 1e-9) {
    return 'homoplasy';
  }
  return descendantTipCount >= 2 ? 'synapomorphy' : 'autapomorphy';
}

/**
 * Auto-selection guard for metadata tracks on initial load:
 * skips high-cardinality categorical columns (> 12 unique values) so legends stay clean by default.
 */
export function shouldAutoEnableMetadataColumn(
  col: MetadataColumn,
  maxCategories = DEFAULT_MAX_AUTO_TRACK_CATEGORIES
): boolean {
  if (col.semanticRole === 'coordinates') return false;
  if (col.kind === 'continuous') return true;
  if (col.kind === 'categorical') {
    return (col.uniqueValues?.length ?? 0) <= maxCategories;
  }
  return false;
}

/**
 * Format a clean, scientifically honest collapsed-clade wedge label.
 * Ignores raw numeric branch support strings (e.g. "1", "1.0", "0.95", "100", "95/100")
 * so collapsed clades display "Collapsed clade (N tips)" instead of "1 (203 tips)".
 */
export function formatCollapsedCladeLabel(rawNodeName: string, tipCount: number): string {
  const trimmed = rawNodeName.trim();
  const unit = tipCount === 1 ? 'tip' : 'tips';
  if (!trimmed || isNumericSupportLikeLabel(trimmed)) {
    return `Collapsed clade (${tipCount} ${unit})`;
  }
  return `${trimmed} (${tipCount} ${unit})`;
}
