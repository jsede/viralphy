/**
 * Final-size Fit-Feasibility Estimator and Journal Profile Export Preflight engine.
 * All checks run strictly in final physical print points (pt = mm * 72 / 25.4),
 * independent of screen CSS zoom or devicePixelRatio.
 */

import {
  JOURNAL_REGISTRY_REVISION,
  type JournalNumericBound,
  type JournalPreflightStatus,
  type JournalProfileId,
  type JournalProfileSpec,
  type JournalRuleLevel,
  type JournalRuleOverride,
  type SupportDisplayMode,
  type TreeLayoutMode,
} from '@viralphy/core';
import {
  PT_TO_MM,
  type FitFeasibilityReport,
  type SceneGraph,
  type SceneTextSemanticRole,
} from './types.js';

export type PreflightCategory =
  | 'scope'
  | 'spotlight-identity'
  | 'fit-feasibility'
  | 'dimensions'
  | 'typography'
  | 'strokes'
  | 'geometry'
  | 'semantics'
  | 'font-advisory'
  | 'file-size'
  | 'caption'
  | 'delivery'
  | 'review';

export type PreflightQuickActionId =
  | 'apply-journal-sizes'
  | 'disable-optional-leaders'
  | 'switch-support-dots'
  | 'switch-support-numerals'
  | 'enable-horizontal-headers'
  | 'enable-spotlight-focus'
  | 'enable-clade-brackets'
  | 'enable-tall-atlas'
  | 'pin-transient-spotlight'
  | 'open-study-isolates'
  | 'fix-panel-label-lowercase';

export interface PreflightQuickAction {
  readonly id: PreflightQuickActionId;
  readonly label: string;
}

export interface PreflightCheckItem {
  readonly id: string;
  readonly category: PreflightCategory;
  readonly title: string;
  readonly level: JournalRuleLevel;
  readonly status: JournalPreflightStatus;
  readonly observed: string;
  readonly expected: string;
  readonly message: string;
  readonly sourceId?: string;
  readonly overridden?: boolean;
  readonly overrideNote?: string;
  readonly quickActions?: readonly PreflightQuickAction[];
}

export interface JournalPreflightReport {
  readonly profileId: JournalProfileId;
  readonly profileName: string;
  readonly stageId: string | null;
  readonly registryRevision: string;
  readonly overallStatus: JournalPreflightStatus;
  readonly fitFeasibility: FitFeasibilityReport;
  readonly counts: {
    readonly passed: number;
    readonly advisory: number;
    readonly needsReview: number;
    readonly workingMaster: number;
    readonly failed: number;
  };
  readonly checks: readonly PreflightCheckItem[];
}

export interface FitFeasibilityInput {
  readonly activeTipCount: number;
  readonly tipFontPt: number;
  readonly availableTreeHeightMm: number;
  readonly layoutMode: TreeLayoutMode;
  readonly nonTreeVerticalChromeMm?: number;
}

/**
 * Compute the lower-bound single-row label height budget in physical millimetres:
 *   rowBudgetMm = activeTipCount * tipFontPt * 1.2 * 25.4 / 72
 * Never prunes tips; produces a concise advisory when labels exceed available row height.
 */
export function computeFitFeasibility(input: FitFeasibilityInput): FitFeasibilityReport {
  const activeTipCount = Math.max(0, input.activeTipCount);
  const tipFontPt = Math.max(1, input.tipFontPt);
  const availableTreeHeightMm = Math.max(1, input.availableTreeHeightMm);
  const rowBudgetMm = activeTipCount * tipFontPt * 1.2 * PT_TO_MM;
  const chromeMm = input.nonTreeVerticalChromeMm ?? 20;
  const minRequiredPageHeightMm = Math.ceil(rowBudgetMm + chromeMm);

  if (input.layoutMode === 'circular' || activeTipCount === 0) {
    return {
      feasible: true,
      activeTipCount,
      tipFontPt,
      rowBudgetMm,
      availableTreeHeightMm,
      minRequiredPageHeightMm,
      message: null,
    };
  }

  const feasible = rowBudgetMm <= availableTreeHeightMm + 0.5;
  const fontText = Number.isInteger(tipFontPt) ? `${tipFontPt}` : tipFontPt.toFixed(1);
  const message = feasible
    ? null
    : `${activeTipCount} labels need ~${Math.round(rowBudgetMm)} mm at ${fontText} pt, exceeding the ~${Math.round(availableTreeHeightMm)} mm available row height. Try Spotlight Focus, Focus Subtree, Clade Brackets, or a tall Supplementary Atlas.`;

  return {
    feasible,
    activeTipCount,
    tipFontPt,
    rowBudgetMm,
    availableTreeHeightMm,
    minRequiredPageHeightMm,
    message,
  };
}

const EPS = 1e-6;

function passesLowerBound(value: number, min: number | null | undefined, exclusive?: boolean): boolean {
  if (min === null || min === undefined) return true;
  if (exclusive) return value > min + EPS;
  return value >= min - EPS;
}

function passesUpperBound(value: number, max: number | null | undefined, exclusive?: boolean): boolean {
  if (max === null || max === undefined) return true;
  if (exclusive) return value < max - EPS;
  return value <= max + EPS;
}

function passesBound(value: number, bound: JournalNumericBound): boolean {
  return (
    passesLowerBound(value, bound.min, bound.minExclusive) &&
    passesUpperBound(value, bound.max, bound.maxExclusive)
  );
}

function formatRangeExpectation(bound: JournalNumericBound, unit: string): string {
  const hasMin = bound.min !== null && bound.min !== undefined;
  const hasMax = bound.max !== null && bound.max !== undefined;
  if (hasMin && hasMax) {
    const leftOp = bound.minExclusive ? '>' : '≥';
    const rightOp = bound.maxExclusive ? '<' : '≤';
    if (!bound.minExclusive && !bound.maxExclusive) {
      return `${bound.min}–${bound.max} ${unit}`;
    }
    return `${leftOp} ${bound.min} and ${rightOp} ${bound.max} ${unit}`;
  }
  if (hasMin) {
    return `${bound.minExclusive ? '>' : '≥'} ${bound.min} ${unit}`;
  }
  if (hasMax) {
    return `${bound.maxExclusive ? '<' : '≤'} ${bound.max} ${unit}`;
  }
  return `Author-defined (${unit})`;
}

function statusForLevelViolation(level: JournalRuleLevel): JournalPreflightStatus {
  if (level === 'requirement') return 'failed';
  if (level === 'review') return 'needs-review';
  return 'advisory';
}

const ORDINARY_TEXT_ROLES: ReadonlySet<SceneTextSemanticRole> = new Set([
  'tip',
  'key',
  'axis',
  'annotation',
  'support',
  'trackHeader',
]);

export interface EvaluatePreflightInput {
  readonly scene: SceneGraph;
  readonly profile: JournalProfileSpec;
  readonly stageId?: string | null;
  readonly ruleOverrides?: readonly JournalRuleOverride[];
  readonly activeTipCount: number;
  readonly sourceTipCount: number;
  readonly branchUnitConfirmed?: boolean;
  readonly showScaleBar?: boolean;
  readonly supportDisplayMode?: SupportDisplayMode;
  readonly captionWordCount?: number | null;
  readonly titleWordCount?: number | null;
  readonly estimatedPdfBytes?: number | null;
  readonly spotlightTransientCount?: number;
  readonly exportMode?: 'Clean Figure' | 'Current View';
  /** Optional synthetic overrides for deterministic unit-testing of boundary conditions */
  readonly measuredOverrides?: {
    readonly ordinaryTextMinPt?: number;
    readonly ordinaryTextMaxPt?: number;
    readonly panelIdPt?: number;
    readonly panelIdBold?: boolean;
    readonly panelIdUpright?: boolean;
    readonly panelIdLowercase?: boolean;
    readonly branchStrokeMinPt?: number;
    readonly branchStrokeMaxPt?: number;
    readonly leaderStrokeMinPt?: number;
    readonly leaderStrokeMaxPt?: number;
  };
}

export function evaluateJournalPreflight(input: EvaluatePreflightInput): JournalPreflightReport {
  const { scene, profile } = input;
  const stageId = input.stageId ?? profile.defaultStage ?? null;
  const overridesByRule = new Map<string, JournalRuleOverride>(
    (input.ruleOverrides ?? []).map((o) => [o.ruleId, o])
  );
  const checks: PreflightCheckItem[] = [];

  const getOverride = (ruleId: string): JournalRuleOverride | undefined => overridesByRule.get(ruleId);

  const availableTreeHeightMm = Math.max(
    1,
    (scene.regions.tree.maxY - scene.regions.tree.minY) * PT_TO_MM
  );
  const nonTreeVerticalChromeMm = Math.max(10, scene.heightMm - availableTreeHeightMm);

  // Fit-feasibility evaluated at the journal's minimum ordinary text size if defined (lower-bound check),
  // otherwise at the active effective tip font size.
  const feasibilityFontPt =
    profile.rules.ordinaryTextPt?.min !== null && profile.rules.ordinaryTextPt?.min !== undefined
      ? profile.rules.ordinaryTextPt.min
      : scene.effectiveTipFontPt;
  const fitFeasibility = computeFitFeasibility({
    activeTipCount: input.activeTipCount,
    tipFontPt: feasibilityFontPt,
    availableTreeHeightMm,
    layoutMode: scene.layoutMode,
    nonTreeVerticalChromeMm,
  });

  // 1. Scope summary check
  const isSubset = input.activeTipCount < input.sourceTipCount;
  checks.push({
    id: 'scope-summary',
    category: 'scope',
    title: 'Export scope',
    level: 'design-default',
    status: 'passed',
    observed: isSubset
      ? `${input.activeTipCount} active tips (${input.sourceTipCount} source) · ${scene.stats.visibleTipLabels} labels`
      : `${input.activeTipCount} tips · ${scene.stats.visibleTipLabels} labels`,
    expected: `${input.exportMode ?? 'Clean Figure'} (no hidden-sample leakage)`,
    message: isSubset
      ? `Exporting active subset (${input.activeTipCount} of ${input.sourceTipCount} source tips); excluded taxa are omitted from vector output.`
      : `Exporting full active tree (${input.activeTipCount} tips, ${scene.stats.renderedTips} rendered row units).`,
  });

  // 2. Spotlight callout-to-metadata association & transient selection guard
  if (scene.spotlightActive) {
    let maxDriftPt = 0;
    let misalignedCount = 0;
    if (scene.spotlightTrackLayout === 'callout-cells') {
      for (const c of scene.spotlightCallouts) {
        for (const cell of c.cells) {
          const drift = Math.abs(cell.centerY - c.labelCenterY);
          if (drift > maxDriftPt) maxDriftPt = drift;
          if (drift > 0.5 + EPS) misalignedCount += 1;
        }
      }
      checks.push({
        id: 'spotlight-row-identity',
        category: 'spotlight-identity',
        title: 'Spotlight callout-to-metadata identity',
        level: 'requirement',
        status: misalignedCount === 0 ? 'passed' : 'failed',
        observed:
          misalignedCount === 0
            ? `${scene.spotlightCallouts.length} callouts · max Δy ${maxDriftPt.toFixed(2)} pt`
            : `${misalignedCount} misaligned callout cells (max Δy ${maxDriftPt.toFixed(2)} pt)`,
        expected: 'All callout cells keyed by tipId with |Δy| ≤ 0.5 pt',
        message:
          misalignedCount === 0
            ? 'Every focal callout cell is keyed by immutable tipId and aligned on its callout baseline.'
            : 'One or more Spotlight callout metadata cells drifted more than 0.5 pt from their label baseline.',
      });
    } else {
      const tracksRight = scene.regions.metadataTracks?.maxX ?? scene.regions.tree.maxX;
      const labelsLeft = scene.regions.tipLabels.minX;
      const clearOrder = scene.spotlightCallouts.length === 0 || labelsLeft >= tracksRight - 0.5;
      checks.push({
        id: 'spotlight-row-identity',
        category: 'spotlight-identity',
        title: 'Spotlight full-context track ordering',
        level: 'requirement',
        status: clearOrder ? 'passed' : 'failed',
        observed: clearOrder
          ? `Full tracks at sourceY (maxX=${tracksRight.toFixed(1)} pt) left of outer labels (minX=${labelsLeft.toFixed(1)} pt)`
          : `Outer labels overlap or precede full-context tracks`,
        expected: 'Full-context tracks adjacent to tree; leaders routed from outer edge to outer label column',
        message: clearOrder
          ? 'Full-context metadata strips sit at true tip rows with leaders routed cleanly from their outer edge.'
          : 'Displaced focal labels must remain to the right of full-context metadata strips.',
      });
    }

    if ((input.spotlightTransientCount ?? 0) > 0 && (input.exportMode ?? 'Clean Figure') === 'Clean Figure') {
      const n = input.spotlightTransientCount!;
      checks.push({
        id: 'spotlight-transient-guard',
        category: 'spotlight-identity',
        title: 'Transient Spotlight selection',
        level: 'recommendation',
        status: 'advisory',
        observed: `${n} transient search/selected sample${n === 1 ? '' : 's'} active`,
        expected: 'Deliberate Spotlight filter or pinned focal samples for Clean Figure export',
        message: `Clean Figure export omits transient search/selection states. Pin these ${n} sample${n === 1 ? '' : 's'} first to preserve them in the exported figure.`,
        quickActions: [{ id: 'pin-transient-spotlight', label: `Pin ${n} samples` }],
      });
    }
  }

  // 3. Fit-Feasibility advisory (when labels exceed available row height)
  if (!fitFeasibility.feasible && fitFeasibility.message) {
    checks.push({
      id: 'fit-feasibility',
      category: 'fit-feasibility',
      title: 'Label row-height feasibility',
      level: 'recommendation',
      status: 'advisory',
      observed: `~${Math.round(fitFeasibility.rowBudgetMm)} mm needed at ${fitFeasibility.tipFontPt} pt vs ~${Math.round(fitFeasibility.availableTreeHeightMm)} mm available`,
      expected: `rowBudgetMm ≤ availableTreeHeightMm`,
      message: fitFeasibility.message,
      quickActions: [
        { id: 'enable-spotlight-focus', label: 'Spotlight Focus' },
        { id: 'enable-clade-brackets', label: 'Clade Brackets' },
        { id: 'enable-tall-atlas', label: 'Tall Atlas' },
      ],
    });
  }

  // 4. Dimensions checks (Width range, Width presets, Max height, EID print envelope)
  const rules = profile.rules;
  if (rules.widthRangeMm) {
    const ov = getOverride('width-range');
    const effBound: JournalNumericBound = {
      min: ov?.min !== undefined ? ov.min : rules.widthRangeMm.min,
      max: ov?.max !== undefined ? ov.max : rules.widthRangeMm.max,
      minExclusive: rules.widthRangeMm.minExclusive,
      maxExclusive: rules.widthRangeMm.maxExclusive,
    };
    const ok = ov?.waived ? true : passesBound(scene.widthMm, effBound);
    checks.push({
      id: 'width-range',
      category: 'dimensions',
      title: 'Figure width limit',
      level: rules.widthRangeMm.level,
      status: ok ? 'passed' : statusForLevelViolation(rules.widthRangeMm.level),
      observed: `${scene.widthMm.toFixed(1)} mm`,
      expected: formatRangeExpectation(effBound, 'mm'),
      message: ok
        ? `Figure width (${scene.widthMm.toFixed(1)} mm) is within ${profile.shortName} bounds.`
        : rules.widthRangeMm.note ??
          `Figure width (${scene.widthMm.toFixed(1)} mm) violates ${profile.shortName} width limit (${formatRangeExpectation(effBound, 'mm')}).`,
      sourceId: rules.widthRangeMm.sourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
      quickActions: !ok ? [{ id: 'apply-journal-sizes', label: 'Apply suggested width' }] : undefined,
    });
  } else if (rules.widthPresetsMm && rules.widthPresetsMm.length > 0 && profile.id !== 'generic') {
    const ov = getOverride('width-preset');
    const matchesPreset = rules.widthPresetsMm.some((w) => Math.abs(scene.widthMm - w) <= 0.5);
    const ok = ov?.waived ? true : matchesPreset;
    const level = rules.widthPresetLevel ?? 'recommendation';
    checks.push({
      id: 'width-preset',
      category: 'dimensions',
      title: 'Standard column width',
      level,
      status: ok ? 'passed' : statusForLevelViolation(level),
      observed: `${scene.widthMm.toFixed(1)} mm`,
      expected: `${rules.widthPresetsMm.join(' / ')} mm`,
      message: ok
        ? `Figure width matches a ${profile.shortName} column preset (${scene.widthMm.toFixed(1)} mm).`
        : `${profile.shortName} recommends ${rules.widthPresetsMm.join(' or ')} mm column widths (current: ${scene.widthMm.toFixed(1)} mm).`,
      sourceId: rules.widthPresetSourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
      quickActions: !ok ? [{ id: 'apply-journal-sizes', label: 'Apply suggested width' }] : undefined,
    });
  }

  if (rules.maxHeightMm) {
    const ov = getOverride('max-height');
    const maxH = ov?.max !== undefined && ov.max !== null ? ov.max : rules.maxHeightMm.max;
    const withinArtwork = scene.heightMm <= maxH + 0.05;
    let status: JournalPreflightStatus;
    if (ov?.waived) {
      status = 'passed';
    } else if (!withinArtwork) {
      status = rules.maxHeightMm.level === 'review' ? 'failed' : statusForLevelViolation(rules.maxHeightMm.level);
    } else if (rules.maxHeightMm.includesCaption || rules.maxHeightMm.level === 'review') {
      status = 'needs-review';
    } else {
      status = 'passed';
    }
    checks.push({
      id: 'max-height',
      category: 'dimensions',
      title: rules.maxHeightMm.includesCaption ? 'Height limit (incl. caption)' : 'Maximum artwork height',
      level: rules.maxHeightMm.level,
      status,
      observed: `${scene.heightMm.toFixed(1)} mm (artwork only)`,
      expected: rules.maxHeightMm.includesCaption ? `≤ ${maxH} mm (artwork + caption)` : `≤ ${maxH} mm`,
      message: !withinArtwork
        ? `Artwork height (${scene.heightMm.toFixed(1)} mm) exceeds ${maxH} mm limit.`
        : rules.maxHeightMm.includesCaption
          ? `Artwork (${scene.heightMm.toFixed(1)} mm) fits under ${maxH} mm; confirm combined artwork + caption height remains ≤ ${maxH} mm.`
          : `Artwork height (${scene.heightMm.toFixed(1)} mm) is within ${maxH} mm limit.`,
      sourceId: rules.maxHeightMm.sourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
      quickActions: !withinArtwork ? [{ id: 'apply-journal-sizes', label: 'Apply suggested height' }] : undefined,
    });
  }

  if (rules.printEnvelopeMm) {
    const ov = getOverride('print-envelope');
    const fitsPrint =
      scene.widthMm <= rules.printEnvelopeMm.maxWidthMm + 0.05 &&
      scene.heightMm <= rules.printEnvelopeMm.maxHeightMm + 0.05;
    const ok = ov?.waived ? true : fitsPrint;
    checks.push({
      id: 'print-envelope',
      category: 'dimensions',
      title: 'Print envelope notice',
      level: rules.printEnvelopeMm.level,
      status: ok ? 'passed' : 'advisory',
      observed: `${scene.widthMm.toFixed(1)} × ${scene.heightMm.toFixed(1)} mm`,
      expected: `≤ ${rules.printEnvelopeMm.maxWidthMm} × ${rules.printEnvelopeMm.maxHeightMm} mm for print placement`,
      message: ok
        ? `Dimensions fit inside the ${rules.printEnvelopeMm.maxWidthMm} × ${rules.printEnvelopeMm.maxHeightMm} mm print envelope.`
        : rules.printEnvelopeMm.note,
      sourceId: rules.printEnvelopeMm.sourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
    });
  }

  // 5. Typography checks — Ordinary text (excluding panel IDs) + Panel ID rule + Horizontal text
  const ordinaryRoles = scene.textRoleSizes.filter((r) => ORDINARY_TEXT_ROLES.has(r.role) && r.count > 0);
  let measuredOrdMin = Infinity;
  let measuredOrdMax = -Infinity;
  for (const r of ordinaryRoles) {
    if (r.minPt < measuredOrdMin) measuredOrdMin = r.minPt;
    if (r.maxPt > measuredOrdMax) measuredOrdMax = r.maxPt;
  }
  if (input.measuredOverrides?.ordinaryTextMinPt !== undefined) {
    measuredOrdMin = input.measuredOverrides.ordinaryTextMinPt;
  }
  if (input.measuredOverrides?.ordinaryTextMaxPt !== undefined) {
    measuredOrdMax = input.measuredOverrides.ordinaryTextMaxPt;
  }
  const hasOrdinaryText = Number.isFinite(measuredOrdMin) && Number.isFinite(measuredOrdMax);

  if (rules.ordinaryTextPt) {
    const ov = getOverride('ordinary-text-pt');
    const effBound: JournalNumericBound = {
      min: ov?.min !== undefined ? ov.min : rules.ordinaryTextPt.min,
      max: ov?.max !== undefined ? ov.max : rules.ordinaryTextPt.max,
      minExclusive: rules.ordinaryTextPt.minExclusive,
      maxExclusive: rules.ordinaryTextPt.maxExclusive,
    };
    const inRange = !hasOrdinaryText
      ? true
      : passesBound(measuredOrdMin, effBound) && passesBound(measuredOrdMax, effBound);
    const ok = ov?.waived ? true : inRange;
    const roleSummary = ordinaryRoles
      .map((r) => `${r.role} ${r.minPt.toFixed(2)}–${r.maxPt.toFixed(2)} pt`)
      .join(', ');
    checks.push({
      id: 'ordinary-text-pt',
      category: 'typography',
      title: 'Ordinary text size (final print pt)',
      level: rules.ordinaryTextPt.level,
      status: ok ? 'passed' : statusForLevelViolation(rules.ordinaryTextPt.level),
      observed: hasOrdinaryText
        ? `${measuredOrdMin.toFixed(2)}–${measuredOrdMax.toFixed(2)} pt`
        : 'No ordinary text rendered',
      expected: formatRangeExpectation(effBound, 'pt'),
      message: ok
        ? `All ordinary text roles (${roleSummary || 'none'}) are within ${formatRangeExpectation(effBound, 'pt')}.`
        : `${rules.ordinaryTextPt.note ?? 'Ordinary text size falls outside target range.'} Observed: ${measuredOrdMin.toFixed(2)}–${measuredOrdMax.toFixed(2)} pt (${roleSummary}).`,
      sourceId: rules.ordinaryTextPt.sourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
      quickActions: !ok ? [{ id: 'apply-journal-sizes', label: 'Apply suggested text sizes' }] : undefined,
    });
  }

  if (rules.panelIdRule) {
    const pm = scene.panelIdMetrics;
    const panelPt = input.measuredOverrides?.panelIdPt ?? pm?.fontSizePt;
    const panelBold = input.measuredOverrides?.panelIdBold ?? (pm ? pm.fontWeight === 'bold' : undefined);
    const panelUpright =
      input.measuredOverrides?.panelIdUpright ?? (pm ? pm.fontStyle === 'normal' : undefined);
    const panelLower = input.measuredOverrides?.panelIdLowercase ?? pm?.isLowercase;
    const hasPanel = pm !== null || input.measuredOverrides?.panelIdPt !== undefined;

    if (hasPanel) {
      const ov = getOverride('panel-id-rule');
      const issues: string[] = [];
      if (
        rules.panelIdRule.exactPt !== undefined &&
        panelPt !== undefined &&
        Math.abs(panelPt - rules.panelIdRule.exactPt) > 0.05
      ) {
        issues.push(`size ${panelPt.toFixed(1)} pt (expected ${rules.panelIdRule.exactPt} pt)`);
      }
      if (rules.panelIdRule.bold && panelBold === false) issues.push('must be bold');
      if (rules.panelIdRule.upright && panelUpright === false) issues.push('must be upright');
      if (rules.panelIdRule.lowercase && panelLower === false) issues.push('must be lowercase (a, b, c)');
      const ok = ov?.waived ? true : issues.length === 0;
      checks.push({
        id: 'panel-id-rule',
        category: 'typography',
        title: 'Panel label typography',
        level: rules.panelIdRule.level,
        status: ok ? 'passed' : statusForLevelViolation(rules.panelIdRule.level),
        observed: `${pm?.text ? `"${pm.text}" ` : ''}${panelPt !== undefined ? `${panelPt.toFixed(1)} pt ` : ''}${panelBold ? 'bold' : 'regular'} ${panelUpright ? 'upright' : 'italic'}`,
        expected: `${rules.panelIdRule.exactPt ? `${rules.panelIdRule.exactPt} pt ` : ''}${rules.panelIdRule.bold ? 'bold ' : ''}${rules.panelIdRule.upright ? 'upright ' : ''}${rules.panelIdRule.lowercase ? 'lowercase' : ''}`.trim(),
        message: ok
          ? 'Panel identifier meets journal lettering exception (checked separately from ordinary text).'
          : `Panel label issue: ${issues.join('; ')}.`,
        sourceId: rules.panelIdRule.sourceId,
        overridden: Boolean(ov),
        overrideNote: ov?.note,
        quickActions: !ok
          ? [
              ...(panelLower === false
                ? [{ id: 'fix-panel-label-lowercase' as const, label: 'Use lowercase panel letter' }]
                : []),
              { id: 'apply-journal-sizes' as const, label: 'Apply panel size' },
            ]
          : undefined,
      });
    }
  }

  if (rules.horizontalTextExpected) {
    const ov = getOverride('horizontal-text');
    const isCircular = scene.layoutMode === 'circular';
    const rotatedHeaders =
      scene.textRoleSizes.find((r) => r.role === 'trackHeader')?.rotatedCount ?? 0;
    const rotatedTips = scene.textRoleSizes.find((r) => r.role === 'tip')?.rotatedCount ?? 0;
    const ok = ov?.waived ? true : !isCircular && rotatedHeaders === 0 && rotatedTips === 0;
    const issues: string[] = [];
    if (isCircular || rotatedTips > 0) issues.push('radial/rotated tip labels');
    if (rotatedHeaders > 0) issues.push(`${rotatedHeaders} angled track header${rotatedHeaders === 1 ? '' : 's'}`);
    checks.push({
      id: 'horizontal-text',
      category: 'typography',
      title: 'Horizontal text orientation',
      level: rules.horizontalTextExpected.level,
      status: ok ? 'passed' : statusForLevelViolation(rules.horizontalTextExpected.level),
      observed: ok ? 'All labels horizontal (0°)' : issues.join(', '),
      expected: 'Horizontal labels and track headers (0°)',
      message: ok ? 'All tip labels and track headers are horizontal.' : rules.horizontalTextExpected.note,
      sourceId: rules.horizontalTextExpected.sourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
      quickActions:
        !ok && rotatedHeaders > 0
          ? [{ id: 'enable-horizontal-headers', label: 'Use horizontal track headers' }]
          : undefined,
    });
  }

  // 6. Stroke widths by class (branches vs leaders)
  const branchSummary = scene.strokeClassWidths.find((s) => s.strokeClass === 'branch');
  const leaderSummary = scene.strokeClassWidths.find((s) => s.strokeClass === 'leader');
  const branchMin = input.measuredOverrides?.branchStrokeMinPt ?? branchSummary?.minPt ?? scene.effectiveBranchStrokePt;
  const branchMax = input.measuredOverrides?.branchStrokeMaxPt ?? branchSummary?.maxPt ?? scene.effectiveBranchStrokePt;
  const hasLeaders =
    (input.measuredOverrides?.leaderStrokeMinPt !== undefined) ||
    ((leaderSummary?.count ?? 0) > 0);
  const leaderMin = input.measuredOverrides?.leaderStrokeMinPt ?? leaderSummary?.minPt;
  const leaderMax = input.measuredOverrides?.leaderStrokeMaxPt ?? leaderSummary?.maxPt;

  if (rules.strokePt) {
    const ov = getOverride('stroke-pt');
    const effBound: JournalNumericBound = {
      min: ov?.min !== undefined ? ov.min : rules.strokePt.min,
      max: ov?.max !== undefined ? ov.max : rules.strokePt.max,
      minExclusive: rules.strokePt.minExclusive,
      maxExclusive: rules.strokePt.maxExclusive,
    };
    const branchOk = passesBound(branchMin, effBound) && passesBound(branchMax, effBound);
    const leadersChecked = Boolean(rules.strokePt.appliesToLeaders && hasLeaders && leaderMin !== undefined && leaderMax !== undefined);
    const leaderOk = !leadersChecked || (passesBound(leaderMin!, effBound) && passesBound(leaderMax!, effBound));
    const ok = ov?.waived ? true : branchOk && leaderOk;

    const observedParts = [`branches ${branchMin.toFixed(2)}–${branchMax.toFixed(2)} pt`];
    if (hasLeaders && leaderMin !== undefined && leaderMax !== undefined) {
      observedParts.push(`leaders ${leaderMin.toFixed(2)}–${leaderMax.toFixed(2)} pt`);
    }

    const quickActions: PreflightQuickAction[] = [];
    if (!ok) {
      if (rules.strokePt.appliesToLeaders && !leaderOk) {
        quickActions.push({ id: 'disable-optional-leaders', label: 'Turn off optional leaders' });
      }
      if (
        (input.supportDisplayMode ?? scene.supportDisplayMode) === 'branch-weight' &&
        (effBound.min ?? 0) >= 1.0
      ) {
        quickActions.push(
          { id: 'switch-support-dots', label: 'Switch to Node Dots' },
          { id: 'switch-support-numerals', label: 'Switch to Numerals' }
        );
      } else {
        quickActions.push({ id: 'apply-journal-sizes', label: 'Apply suggested strokes' });
      }
    }

    const weightGuardrail =
      !ok &&
      (input.supportDisplayMode ?? scene.supportDisplayMode) === 'branch-weight' &&
      (effBound.min ?? 0) >= 1.0
        ? ' Support-by-Weight is active: clamping all branches to ≥ 1.0 pt would collapse visual support distinctions—consider switching to Node Dots or Numerals.'
        : '';

    checks.push({
      id: 'stroke-pt',
      category: 'strokes',
      title: rules.strokePt.appliesToLeaders ? 'Stroke widths (branches & leaders)' : 'Branch stroke widths',
      level: rules.strokePt.level,
      status: ok ? 'passed' : statusForLevelViolation(rules.strokePt.level),
      observed: observedParts.join('; '),
      expected: formatRangeExpectation(effBound, 'pt'),
      message: ok
        ? `Measured strokes (${observedParts.join('; ')}) satisfy ${formatRangeExpectation(effBound, 'pt')}.`
        : `${rules.strokePt.note ?? 'Stroke width falls outside recommended bounds.'}${weightGuardrail}`,
      sourceId: rules.strokePt.sourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
      quickActions: quickActions.length > 0 ? quickActions : undefined,
    });
  }

  // 7. Geometry: ink bounds clipping, safety border, legend overflow
  const ink = scene.inkBoundsPt;
  const clipped =
    ink.minX < -0.5 ||
    ink.minY < -0.5 ||
    ink.maxX > scene.widthPt + 0.5 ||
    ink.maxY > scene.heightPt + 0.5;
  const minMarginPt = Math.min(
    ink.minX,
    ink.minY,
    scene.widthPt - ink.maxX,
    scene.heightPt - ink.maxY
  );
  if (clipped) {
    checks.push({
      id: 'ink-bounds',
      category: 'geometry',
      title: 'Page boundary clipping',
      level: 'requirement',
      status: 'failed',
      observed: `Ink extends outside [0, ${scene.widthPt.toFixed(1)}] × [0, ${scene.heightPt.toFixed(1)}] pt`,
      expected: 'All artwork inside page box',
      message: 'One or more vector primitives extend beyond the figure page box.',
    });
  } else if (rules.safetyBorderPt) {
    const ov = getOverride('safety-border');
    const minReq = ov?.min ?? rules.safetyBorderPt.min;
    const ok = ov?.waived ? true : minMarginPt >= minReq - 0.05;
    checks.push({
      id: 'safety-border',
      category: 'geometry',
      title: 'Safety border margin',
      level: rules.safetyBorderPt.level,
      status: ok ? 'passed' : statusForLevelViolation(rules.safetyBorderPt.level),
      observed: `${Math.max(0, minMarginPt).toFixed(1)} pt`,
      expected: `≥ ${minReq} pt`,
      message: ok
        ? `Minimum ink margin (${minMarginPt.toFixed(1)} pt) satisfies ≥ ${minReq} pt safety border.`
        : `Artwork approaches page edge (${minMarginPt.toFixed(1)} pt < ${minReq} pt).`,
      sourceId: rules.safetyBorderPt.sourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
    });
  } else {
    checks.push({
      id: 'ink-bounds',
      category: 'geometry',
      title: 'Ink bounds & clipping',
      level: 'requirement',
      status: 'passed',
      observed: `Min edge margin ${Math.max(0, minMarginPt).toFixed(1)} pt`,
      expected: 'Zero clipped labels, bars, or tracks',
      message: 'All rendered primitives lie cleanly within the page bounds.',
    });
  }

  if (scene.legendOverflow.length > 0) {
    const totalHidden = scene.legendOverflow.reduce((acc, item) => acc + item.hiddenItems, 0);
    checks.push({
      id: 'legend-overflow',
      category: 'geometry',
      title: 'Legend truncation (+N more)',
      level: 'recommendation',
      status: 'advisory',
      observed: `${scene.legendOverflow.length} legend block${scene.legendOverflow.length === 1 ? '' : 's'} hiding ${totalHidden} categor${totalHidden === 1 ? 'y' : 'ies'}`,
      expected: 'All rendered categories visible in figure key',
      message: `Figure key truncates ${totalHidden} categor${totalHidden === 1 ? 'y' : 'ies'} ("+N more"). Expand legend rows or filter tracks before final export.`,
    });
  }

  // 8. Scientific semantics checks (branch units, scale bar, support metric, EID study isolates)
  if (scene.layoutMode !== 'cladogram') {
    const unitsKnown =
      (scene.effectiveBranchUnit === 'substitutions' || scene.effectiveBranchUnit === 'years') &&
      input.branchUnitConfirmed !== false;
    if (!unitsKnown) {
      checks.push({
        id: 'branch-unit-semantics',
        category: 'semantics',
        title: 'Branch-length units',
        level: 'review',
        status: 'needs-review',
        observed: scene.effectiveBranchUnit === 'unknown' ? 'Unknown / unconfirmed' : `${scene.effectiveBranchUnit} (unconfirmed)`,
        expected: 'Confirmed substitutions/site or calendar years',
        message: 'Branch-length units are not confirmed. Unknown semantics are never marked as Passed; confirm units in Tree Semantics.',
      });
    }
  }

  if (rules.scaleBarRequired) {
    const ov = getOverride('scale-bar-required');
    const hasMeaningfulScale =
      scene.layoutMode !== 'cladogram' &&
      input.showScaleBar !== false &&
      (scene.scaleBarLengthValue ?? 0) > 0;
    const ok = ov?.waived ? true : hasMeaningfulScale;
    checks.push({
      id: 'scale-bar-required',
      category: 'semantics',
      title: 'Evolutionary distance scale bar',
      level: rules.scaleBarRequired.level,
      status: ok ? 'passed' : statusForLevelViolation(rules.scaleBarRequired.level),
      observed:
        scene.layoutMode === 'cladogram'
          ? 'Cladogram (topology only, no distance scale)'
          : input.showScaleBar === false
            ? 'Scale bar hidden'
            : `Scale bar = ${scene.scaleBarLengthValue ?? 'active'}`,
      expected: 'Visible distance scale bar on phylogram or time-scaled tree',
      message: ok
        ? 'Meaningful evolutionary distance scale bar is displayed.'
        : rules.scaleBarRequired.note,
      sourceId: rules.scaleBarRequired.sourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
    });
  }

  if (
    scene.supportDisplayMode !== 'off' &&
    scene.effectiveSupportType === 'support'
  ) {
    checks.push({
      id: 'support-semantics',
      category: 'semantics',
      title: 'Node support metric',
      level: 'review',
      status: 'needs-review',
      observed: `Generic "Support" (${scene.effectiveSupportScale})`,
      expected: 'Confirmed support metric if applicable',
      message: 'Node support is displayed as generic "Support" (never guessed as Posterior). Confirm the exact metric if known.',
    });
  }

  if (rules.studyIsolateBoldConvention) {
    const ov = getOverride('study-isolates-convention');
    const hasBold = scene.studyIsolateCount > 0;
    checks.push({
      id: 'study-isolates-convention',
      category: 'semantics',
      title: 'Study isolates bold convention',
      level: 'review',
      status: ov?.waived ? 'passed' : 'needs-review',
      observed: hasBold
        ? `${scene.studyIsolateCount} bold study isolate${scene.studyIsolateCount === 1 ? '' : 's'} marked`
        : 'Study Isolates selector is Off',
      expected: 'Newly sequenced study isolates in bold; references in regular weight',
      message: hasBold
        ? `Confirm all ${scene.studyIsolateCount} bold taxa match your newly sequenced study isolates.`
        : rules.studyIsolateBoldConvention.note,
      sourceId: rules.studyIsolateBoldConvention.sourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
      quickActions: !hasBold ? [{ id: 'open-study-isolates', label: 'Configure Study Isolates' }] : undefined,
    });
  }

  // 9. Font family advisory (e.g., PLOS Liberation Sans -> Arial metric-compatible advisory, NEVER hard fail)
  if (rules.fontAdvisory) {
    checks.push({
      id: 'font-advisory',
      category: 'font-advisory',
      title: 'Embedded font advisory',
      level: 'recommendation',
      status: 'advisory',
      observed: 'Liberation Sans (SIL OFL 1.1, Arial-metric-identical TTF)',
      expected: 'Sans-serif (Arial / Helvetica / Liberation Sans)',
      message: rules.fontAdvisory.note,
      sourceId: rules.fontAdvisory.sourceId,
    });
  }

  // 10. File size limit (stage-aware for ASM)
  if (rules.maxFileSizeMb) {
    const stageRule =
      stageId && rules.maxFileSizeMb.byStage?.[stageId]
        ? rules.maxFileSizeMb.byStage[stageId]!
        : {
            max: rules.maxFileSizeMb.max,
            exclusive: rules.maxFileSizeMb.exclusive,
            level: rules.maxFileSizeMb.level,
          };
    const ov = getOverride('max-file-size-mb');
    const maxMb = ov?.max !== undefined && ov.max !== null ? ov.max : stageRule.max;
    const estBytes = input.estimatedPdfBytes;
    if (estBytes !== null && estBytes !== undefined) {
      const estMb = estBytes / (1024 * 1024);
      const ok = ov?.waived ? true : passesUpperBound(estMb, maxMb, stageRule.exclusive);
      checks.push({
        id: 'max-file-size-mb',
        category: 'file-size',
        title: 'File size limit',
        level: stageRule.level,
        status: ok ? 'passed' : statusForLevelViolation(stageRule.level),
        observed: `${estMb.toFixed(2)} MB`,
        expected: `${stageRule.exclusive ? '<' : '≤'} ${maxMb} MB`,
        message: ok
          ? `PDF size (${estMb.toFixed(2)} MB) is within the ${stageRule.exclusive ? '<' : '≤'} ${maxMb} MB limit.`
          : `PDF size (${estMb.toFixed(2)} MB) exceeds ${profile.shortName} ${stageId ? `(${stageId}) ` : ''}limit (${stageRule.exclusive ? '<' : '≤'} ${maxMb} MB).`,
        sourceId: rules.maxFileSizeMb.sourceId,
        overridden: Boolean(ov),
        overrideNote: ov?.note,
      });
    } else {
      checks.push({
        id: 'max-file-size-mb',
        category: 'file-size',
        title: 'File size limit',
        level: 'review',
        status: 'needs-review',
        observed: 'Measured upon export',
        expected: `${stageRule.exclusive ? '<' : '≤'} ${maxMb} MB`,
        message: `Confirm exported file stays ${stageRule.exclusive ? 'under' : 'at or below'} ${maxMb} MB.`,
        sourceId: rules.maxFileSizeMb.sourceId,
      });
    }
  }

  // 11. Caption & title word count limits (Nature Comms, BMC)
  if (rules.captionMaxWords && input.captionWordCount !== null && input.captionWordCount !== undefined) {
    const ov = getOverride('caption-max-words');
    const maxW = ov?.max ?? rules.captionMaxWords.max;
    const ok = ov?.waived ? true : input.captionWordCount <= maxW;
    checks.push({
      id: 'caption-max-words',
      category: 'caption',
      title: 'Caption length',
      level: rules.captionMaxWords.level,
      status: ok ? 'passed' : statusForLevelViolation(rules.captionMaxWords.level),
      observed: `${input.captionWordCount} words`,
      expected: `≤ ${maxW} words`,
      message: ok
        ? `Generated caption (${input.captionWordCount} words) is within ${maxW} words.`
        : `Generated caption (${input.captionWordCount} words) exceeds ${profile.shortName} recommendation of ≤ ${maxW} words.`,
      sourceId: rules.captionMaxWords.sourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
    });
  }

  if (rules.titleMaxWords && input.titleWordCount !== null && input.titleWordCount !== undefined) {
    const ov = getOverride('title-max-words');
    const maxW = ov?.max ?? rules.titleMaxWords.max;
    const ok = ov?.waived ? true : input.titleWordCount <= maxW;
    checks.push({
      id: 'title-max-words',
      category: 'caption',
      title: 'Figure title length',
      level: rules.titleMaxWords.level,
      status: ok ? 'passed' : statusForLevelViolation(rules.titleMaxWords.level),
      observed: `${input.titleWordCount} words`,
      expected: `≤ ${maxW} words`,
      message: ok
        ? `Figure title (${input.titleWordCount} words) is within ${maxW} words.`
        : `Figure title (${input.titleWordCount} words) exceeds ${profile.shortName} recommendation of ≤ ${maxW} words.`,
      sourceId: rules.titleMaxWords.sourceId,
      overridden: Boolean(ov),
      overrideNote: ov?.note,
    });
  }

  // 12. Journal-specific author review prompts (NEVER reported as Passed unless explicitly waived)
  if (rules.reviewPrompts) {
    for (const prompt of rules.reviewPrompts) {
      const ov = getOverride(prompt.id);
      checks.push({
        id: prompt.id,
        category: 'review',
        title: prompt.title,
        level: 'review',
        status: ov?.waived ? 'passed' : 'needs-review',
        observed: ov?.waived ? 'Reviewed by author' : 'Requires author judgement',
        expected: 'Author confirmation',
        message: prompt.message,
        sourceId: prompt.sourceId,
        overridden: Boolean(ov),
        overrideNote: ov?.note,
      });
    }
  }

  // 13. Delivery format policy (honest working-master marking for TIFF/EPS stages)
  const stageDelivery =
    stageId && rules.deliveryPolicy.byStage?.[stageId]
      ? rules.deliveryPolicy.byStage[stageId]!
      : {
          preferredRoute: rules.deliveryPolicy.preferredRoute,
          status: rules.deliveryPolicy.status,
          note: rules.deliveryPolicy.note,
        };
  checks.push({
    id: 'delivery-policy',
    category: 'delivery',
    title: 'Deliverable format status',
    level: stageDelivery.status === 'working-master' ? 'recommendation' : 'design-default',
    status: stageDelivery.status,
    observed: 'Editable RGB Vector PDF (TrueType embedded)',
    expected: stageDelivery.preferredRoute,
    message: stageDelivery.note,
    sourceId: rules.deliveryPolicy.sourceId,
  });

  // Aggregate counts & overall status
  const counts = {
    passed: 0,
    advisory: 0,
    needsReview: 0,
    workingMaster: 0,
    failed: 0,
  };
  for (const c of checks) {
    if (c.status === 'passed') counts.passed += 1;
    else if (c.status === 'advisory') counts.advisory += 1;
    else if (c.status === 'needs-review') counts.needsReview += 1;
    else if (c.status === 'working-master') counts.workingMaster += 1;
    else if (c.status === 'failed') counts.failed += 1;
  }

  const overallStatus: JournalPreflightStatus =
    counts.failed > 0
      ? 'failed'
      : counts.workingMaster > 0
        ? 'working-master'
        : counts.advisory > 0
          ? 'advisory'
          : counts.needsReview > 0
            ? 'needs-review'
            : 'passed';

  return {
    profileId: profile.id,
    profileName: profile.name,
    stageId,
    registryRevision: JOURNAL_REGISTRY_REVISION,
    overallStatus,
    fitFeasibility,
    counts,
    checks,
  };
}
