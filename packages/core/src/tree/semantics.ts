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
  TempEstResult,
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
 * Conservatively infer dataset-level default support type and numeric scale from parsed annotations & labels.
 * - BEAST/MrBayes NEXUS with explicit [&posterior=...] -> 'posterior' ('0-1')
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
  let hasNumericRawSupport = false;
  let hasNonNumericInternalLabel = false;
  let maxNumericSupport = -1;

  for (let u = 0; u < names.length; u++) {
    if (isTip[u] === 1) continue;
    const ann = annotations[u];
    const isRoot = u === rootIndex;

    if (ann) {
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

  let defaultSupportType: SupportType = 'support';
  if (hasExplicitPosterior) {
    defaultSupportType = 'posterior';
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
  /** Compact label for on-tree rendering */
  readonly displayShort: string | null;
  /** Detailed label for Branch Inspector / tooltip */
  readonly displayDetail: string | null;
  readonly isMissing: boolean;
  readonly isNonNumericId: boolean;
}

/**
 * Resolve an internal node's support value cleanly under the active dataset supportType & supportScale.
 * Strictly distinguishes numeric 0, missing/unlabeled nodes, and non-numeric node IDs.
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
      displayShort: rawLabel !== '' ? rawLabel : null,
      displayDetail: rawLabel !== '' ? rawLabel : null,
      isMissing: rawLabel === '',
      isNonNumericId: rawLabel !== '' && !isStrictNumericLabel(rawLabel),
    };
  }

  let numericValue: number | null = null;
  if (effectiveType === 'posterior' && ann?.posterior !== undefined && Number.isFinite(ann.posterior)) {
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
  } else if (rawLabel !== '') {
    numericValue = parseNumericSupportLabel(rawLabel);
  }

  if (numericValue === null) {
    const isNonNumericId = rawLabel !== '' && !isStrictNumericLabel(rawLabel);
    return {
      type: effectiveType,
      scale: effectiveScale,
      rawLabel,
      numericValue: null,
      normalized01: null,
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
 * Shared across tree parsing, TempEstPanel, TopBar Time-Scaled guard, and SceneGraph calendar axis.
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
 * Refine branch-unit inference using TempEst root-to-tip regression when sampling dates are available.
 * Detects time-scaled trees (including plain Newick TreeTime trees whose slope is ~1.0 yr/yr)
 * while keeping substitution-rate ML trees (slope ~ 1e-4..1e-2 subs/site/yr) cleanly as 'substitutions'.
 */
export function inferBranchUnit(
  tree: PhyloTree,
  tempEst?: TempEstResult | null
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

  if (tempEst && tempEst.validPointCount >= 2) {
    let maxDist = 0;
    let minDate = Infinity;
    let maxDate = -Infinity;
    for (const p of tempEst.points) {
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
      tempEst.slope >= 0.65 &&
      tempEst.slope <= 1.65 &&
      maxDist >= 0.25 &&
      dateSpan > 0;
    const beastTimeScale =
      heightAnnotatedNodes >= 2 &&
      maxDist >= 0.4 &&
      tempEst.slope >= 0.45 &&
      dateSpan > 0;

    if (slopeNearOne || beastTimeScale) {
      const anchor = Number.isFinite(maxDate) ? maxDate : baseAnchor;
      return {
        branchUnit: 'years',
        calendarAnchor: anchor,
        isTimeScaled: true,
        reason: 'TempEst root-to-tip slope ~ 1.0 yr/yr',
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
