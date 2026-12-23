/**
 * Auto-generated plain-English figure caption / methods snippet and
 * epidemiological clade subtext helpers for @viralphy/core.
 */

import type {
  AlignmentAlphabet,
  BracketGroupingRule,
  BranchColorMode,
  BranchGeometryStyle,
  BranchMutationCalloutMode,
  BranchMutationFilterMode,
  BranchUnit,
  EditorialPaletteId,
  GenomeMutationDisplayStyle,
  GenomeTrackMode,
  MetadataTable,
  RecombinationColorBy,
  RecombinationDisplayStyle,
  ResolvedSupportScale,
  SnpTrackMode,
  SpotlightFilter,
  SupportDisplayMode,
  SupportType,
  TreeLayoutMode,
} from '../types.js';
import { supportTypeDisplayLabel } from './semantics.js';

const GEO_EPI_COLUMN_PRIORITY = [
  /^state$/i,
  /^region$/i,
  /^location$/i,
  /^country$/i,
  /^division$/i,
  /^province$/i,
  /^host(_order|_setting)?$/i,
  /^season|year|wave$/i,
];

/**
 * Format compact epidemiological narrative subtext for a clade's descendant tips,
 * e.g. `n = 37 · NSW / QLD / NT` (selecting top-3 most frequent geographic/epidemiological states).
 */
export function formatCladeEpidemiologicalSubtext(
  descendantTipNames: readonly string[],
  metadata?: MetadataTable | null,
  preferredColumn?: string | null
): string {
  const n = descendantTipNames.length;
  const countPart = `n = ${n.toLocaleString('en-US')}`;
  if (!metadata || n === 0) return countPart;

  const catCols = metadata.columns.filter((c) => c.kind === 'categorical');
  if (catCols.length === 0) return countPart;

  let chosenCol: string | null = null;
  if (preferredColumn && catCols.some((c) => c.name === preferredColumn)) {
    chosenCol = preferredColumn;
  } else {
    for (const pat of GEO_EPI_COLUMN_PRIORITY) {
      const match = catCols.find((c) => pat.test(c.name));
      if (match) {
        chosenCol = match.name;
        break;
      }
    }
    if (!chosenCol) {
      chosenCol = catCols[0]!.name;
    }
  }

  const counts = new Map<string, number>();
  for (let i = 0; i < descendantTipNames.length; i++) {
    const raw = metadata.rowsByTipName[descendantTipNames[i]!]?.[chosenCol];
    if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
      const val = String(raw).trim();
      counts.set(val, (counts.get(val) ?? 0) + 1);
    }
  }

  if (counts.size === 0) return countPart;

  const topVals = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([val]) => val);

  const suffix = counts.size > 3 ? ` / +${counts.size - 3}` : '';
  return `${countPart} · ${topVals.join(' / ')}${suffix}`;
}

export interface FigureCaptionBracketInfo {
  readonly rule: BracketGroupingRule;
  readonly column: string;
  readonly bracketCount: number;
  readonly coveredTips: number;
  readonly totalTips: number;
  readonly minSize: number;
}

export interface FigureCaptionSubtreeInfo {
  readonly extractedTips: number;
  readonly fullTreeTips: number;
}

export interface FigureCaptionMultiPanelInfo {
  readonly panelALabel: string;
  readonly panelBLabel: string;
  readonly panelATipCount: number;
  readonly panelBTipCount: number;
  readonly panelAScaleBar?: number | null;
  readonly panelBScaleBar?: number | null;
  readonly hasIndependentScaleBars: boolean;
  readonly focalLabel?: string | null;
  readonly isScatteredFocal?: boolean;
  readonly overviewHighlightRegionCount?: number;
  readonly panelBContainsInterveningTips?: boolean;
}

export interface FigureCaptionInput {
  readonly tipCount: number;
  readonly collapsedCladeCount: number;
  readonly renderedGraphicalUnits?: number;
  readonly layoutMode: TreeLayoutMode;
  readonly branchGeometry: BranchGeometryStyle;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly branchUnit: BranchUnit;
  readonly branchUnitConfirmed?: boolean;
  readonly showScaleBar?: boolean;
  readonly scaleBarLengthValue?: number | null;
  readonly supportDisplayMode: SupportDisplayMode;
  readonly supportType: SupportType;
  readonly supportScale: ResolvedSupportScale;
  readonly supportThreshold: number;
  readonly hasHpdBars: boolean;
  readonly palette: EditorialPaletteId;
  readonly colorBranchesBy?: string | null;
  readonly branchColorMode?: BranchColorMode;
  readonly tipNodeColorBy?: string | null;
  readonly tipNodeShapeBy?: string | null;
  readonly visibleTrackColumns: readonly string[];
  readonly bracketSummary?: FigureCaptionBracketInfo | null;
  readonly spotlight?: SpotlightFilter | null;
  readonly spotlightCount?: number;
  readonly spotlightTrackLayout?: 'callout-cells' | 'full-context';
  readonly studyIsolateCount?: number;
  readonly studyIsolateTotalTips?: number;
  readonly hasMissingRenderedValues?: boolean;
  readonly branchMutationMode: BranchMutationCalloutMode;
  readonly branchMutationFilter: BranchMutationFilterMode;
  readonly branchMutationSynapomorphiesOnly: boolean;
  readonly branchMutationMaxPerBranch: number;
  readonly displayedMutationPillCount?: number;
  readonly genomeTrackMode: GenomeTrackMode;
  readonly snpTrackMode?: SnpTrackMode;
  readonly genomeLengthBp?: number | null;
  readonly genomeWindow?: readonly [number, number] | null;
  readonly hasGff3Features?: boolean;
  readonly showGenomeMap?: boolean;
  readonly showGenomeMutations?: boolean;
  readonly genomeMutationStyle?: GenomeMutationDisplayStyle;
  readonly mutationGeneFilter?: string | null;
  readonly recombinationCount?: number;
  readonly recombinationStyle?: RecombinationDisplayStyle;
  readonly recombinationColorBy?: RecombinationColorBy;
  readonly recombinationColorColumn?: string | null;
  readonly isOutgroupCropped?: boolean;
  readonly alignmentAlphabet?: AlignmentAlphabet;
  readonly compressLongBranches?: boolean;
  readonly truncatedBranchCount?: number;
  readonly referenceTipName?: string | null;
  readonly subtreeInfo?: FigureCaptionSubtreeInfo | null;
  readonly multiPanelInfo?: FigureCaptionMultiPanelInfo | null;
}

export type CaptionClauseId =
  | 'dataset-scope'
  | 'scale-units'
  | 'support'
  | 'visual-channels'
  | 'grouping'
  | 'genomics';

export interface CaptionClause {
  readonly id: CaptionClauseId;
  readonly label: string;
  readonly text: string;
}

export interface OmittedCaptionPrompt {
  readonly clauseId: CaptionClauseId;
  readonly reason: string;
  readonly suggestion: string;
}

export interface StructuredCaptionResult {
  readonly clauses: readonly CaptionClause[];
  readonly omittedPrompts: readonly OmittedCaptionPrompt[];
  readonly text: string;
  readonly wordCount: number;
}

function paletteDisplayName(palette: EditorialPaletteId): string {
  switch (palette) {
    case 'okabe-ito':
      return 'Okabe-Ito';
    case 'monochrome-accent':
      return 'Monochrome + Accent';
    case 'viridis-soft':
      return 'Viridis Soft';
    case 'nature-editorial':
    default:
      return 'Nature Editorial';
  }
}

function formatScaleBarNumber(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '';
  if (val >= 1) {
    return Number.isInteger(val) ? String(val) : val.toPrecision(3).replace(/\.?0+$/, '');
  }
  const fixed = val.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return fixed;
}

function formatSupportThresholdText(
  threshold01: number,
  scale: ResolvedSupportScale,
  supportType: SupportType
): { high: string; mid: string; low: string } {
  if (supportType === 'sh-alrt-ufboot') {
    const t = Math.round(threshold01 * 100);
    return {
      high: '≥80/95%',
      mid: `≥${t}/${t}%`,
      low: `<${t}/${t}%`,
    };
  }
  if (scale === '0-100') {
    const suffix = supportType === 'bootstrap' ? '%' : '';
    const t = Math.round(threshold01 * 100);
    return {
      high: `≥95${suffix}`,
      mid: `${t}–95${suffix}`,
      low: `<${t}${suffix}`,
    };
  }
  const t = threshold01.toFixed(2);
  return {
    high: '≥0.95',
    mid: `${t}–0.95`,
    low: `<${t}`,
  };
}

export function countCaptionWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Generate structured, independent, source-grounded publication caption clauses
 * strictly derived from the exported scene (never inventing inference software
 * or unconfirmed branch/support semantics).
 */
export function generateStructuredCaption(input: FigureCaptionInput): StructuredCaptionResult {
  const clauses: CaptionClause[] = [];
  const omittedPrompts: OmittedCaptionPrompt[] = [];

  // 1. Dataset & scope clause
  const layoutDesc =
    input.layoutMode === 'circular'
      ? 'circular phylogeny'
      : input.layoutMode === 'time-scaled'
        ? `${input.branchGeometry} time-scaled phylogeny`
        : input.layoutMode === 'cladogram'
          ? `${input.branchGeometry} cladogram`
          : `${input.branchGeometry} phylogram`;

  const collapseNote =
    input.collapsedCladeCount > 0
      ? input.renderedGraphicalUnits !== undefined
        ? ` (${input.renderedGraphicalUnits.toLocaleString('en-US')} graphical row units including ${input.collapsedCladeCount} collapsed clade${input.collapsedCladeCount === 1 ? '' : 's'})`
        : ` (with ${input.collapsedCladeCount} collapsed clade${input.collapsedCladeCount === 1 ? '' : 's'})`
      : '';

  const article = /^[aeiou]/i.test(layoutDesc) ? 'an' : 'a';

  if (input.multiPanelInfo) {
    const mp = input.multiPanelInfo;
    const focalDesc = mp.focalLabel ? ` (${mp.focalLabel})` : '';
    const scatteredNote = mp.isScatteredFocal
      ? mp.panelBContainsInterveningTips
        ? ` Focal taxa span ${mp.overviewHighlightRegionCount ?? 2} regions highlighted in panel ${mp.panelALabel}; panel ${mp.panelBLabel} retains all intervening taxa within the enclosing clade without pruning.`
        : ` All focal regions are highlighted in panel ${mp.panelALabel}, with the focal monophyletic clade magnified in panel ${mp.panelBLabel}.`
      : '';
    clauses.push({
      id: 'dataset-scope',
      label: 'Dataset & scope',
      text: `Two-panel overview and inset phylogeny (${Math.round(input.widthMm)} × ${Math.round(input.heightMm)} mm). Panel ${mp.panelALabel}: overview of ${mp.panelATipCount.toLocaleString('en-US')} tips rendered as ${article} ${layoutDesc}${collapseNote}, with the focal region${focalDesc} boxed. Panel ${mp.panelBLabel}: magnified inset of the ${mp.panelBTipCount.toLocaleString('en-US')}-tip focal clade with aligned tip labels and shared colour/shape key.${scatteredNote}`,
    });
  } else {
    const subjectLead = input.subtreeInfo
      ? `Focused subtree of ${input.subtreeInfo.extractedTips.toLocaleString('en-US')} tips (from a ${input.subtreeInfo.fullTreeTips.toLocaleString('en-US')}-tip phylogeny)`
      : `Phylogenetic tree of ${input.tipCount.toLocaleString('en-US')} tips`;

    clauses.push({
      id: 'dataset-scope',
      label: 'Dataset & scope',
      text: `${subjectLead} rendered as ${article} ${layoutDesc}${collapseNote} (${Math.round(input.widthMm)} × ${Math.round(input.heightMm)} mm).`,
    });
  }

  // 2. Scale & units clause (emitted only when confirmed or cladogram)
  const scaleParts: string[] = [];
  if (input.layoutMode === 'cladogram') {
    scaleParts.push('Branch lengths are displayed uniformly (topology only; no evolutionary distance scale).');
  } else if (input.branchUnit === 'years' || input.branchUnit === 'substitutions') {
    const confirmed = input.branchUnitConfirmed !== false;
    if (confirmed) {
      const unitPhrase =
        input.branchUnit === 'years'
          ? 'calendar time in years'
          : 'genetic distance in substitutions per site';
      const unitForVal = (valStr: string) =>
        input.branchUnit === 'years'
          ? Number(valStr) === 1
            ? 'year'
            : 'years'
          : 'substitutions per site';

      if (input.multiPanelInfo && input.showScaleBar !== false) {
        const mp = input.multiPanelInfo;
        const barA =
          typeof mp.panelAScaleBar === 'number' && mp.panelAScaleBar > 0
            ? formatScaleBarNumber(mp.panelAScaleBar)
            : '';
        const barB =
          typeof mp.panelBScaleBar === 'number' && mp.panelBScaleBar > 0
            ? formatScaleBarNumber(mp.panelBScaleBar)
            : '';
        if (barA && barB) {
          scaleParts.push(
            mp.hasIndependentScaleBars
              ? `Branch lengths represent ${unitPhrase} with independent scale bars (panel ${mp.panelALabel} = ${barA} ${unitForVal(barA)}; panel ${mp.panelBLabel} = ${barB} ${unitForVal(barB)}).`
              : `Branch lengths represent ${unitPhrase} (scale bars: panel ${mp.panelALabel} = ${barA}, panel ${mp.panelBLabel} = ${barB} ${unitForVal(barB)}).`
          );
        } else if (barA || barB) {
          const single = barA || barB;
          scaleParts.push(
            `Branch lengths represent ${unitPhrase} (scale bar = ${single} ${unitForVal(single)}).`
          );
        } else {
          scaleParts.push(`Branch lengths represent ${unitPhrase}.`);
        }
      } else {
        const barVal =
          input.showScaleBar !== false &&
          typeof input.scaleBarLengthValue === 'number' &&
          input.scaleBarLengthValue > 0
            ? formatScaleBarNumber(input.scaleBarLengthValue)
            : '';
        if (barVal) {
          scaleParts.push(
            `Branch lengths represent ${unitPhrase} (scale bar = ${barVal} ${unitForVal(barVal)}).`
          );
        } else {
          scaleParts.push(`Branch lengths represent ${unitPhrase}.`);
          if (input.showScaleBar === false) {
            omittedPrompts.push({
              clauseId: 'scale-units',
              reason: 'Scale bar is currently hidden.',
              suggestion: 'Enable the scale bar before citing a numeric scale length.',
            });
          }
        }
      }
    } else {
      omittedPrompts.push({
        clauseId: 'scale-units',
        reason: 'Branch-length units are not confirmed.',
        suggestion: 'Confirm branch units (substitutions/site or calendar years) to include a scale-unit statement.',
      });
    }
  } else {
    omittedPrompts.push({
      clauseId: 'scale-units',
      reason: 'Branch-length units are unconfirmed (unknown).',
      suggestion: 'Select explicit branch units in Tree Semantics to emit a verified scale-bar clause.',
    });
  }

  if (input.compressLongBranches && (input.truncatedBranchCount ?? 0) > 0) {
    const k = input.truncatedBranchCount!;
    scaleParts.push(
      `${k} extreme outlier branch${k === 1 ? ' is' : 'es are'} visually truncated (//) to preserve ingroup resolution.`
    );
  }
  if (scaleParts.length > 0) {
    clauses.push({
      id: 'scale-units',
      label: 'Scale & units',
      text: scaleParts.join(' '),
    });
  }

  // 3. Support & HPD clause
  const supParts: string[] = [];
  if (input.supportDisplayMode !== 'off' && input.supportType !== 'node-id') {
    const supName = supportTypeDisplayLabel(input.supportType);
    const supPhrase =
      input.supportType === 'sh-alrt' || input.supportType === 'sh-alrt-ufboot'
        ? supName
        : supName.toLowerCase();
    const th = formatSupportThresholdText(input.supportThreshold, input.supportScale, input.supportType);
    const scaleNote = input.supportType === 'sh-alrt-ufboot' ? '' : ` (${input.supportScale} scale)`;
    if (input.supportDisplayMode === 'branch-weight') {
      supParts.push(
        `Internal branch ${supPhrase}${scaleNote} is encoded by stroke weight (0.95 pt for ${th.high}, 0.55 pt for ${th.mid}, and 0.32 pt for ${th.low}).`
      );
    } else if (input.supportDisplayMode === 'numerals-only') {
      supParts.push(
        `Internal node ${supPhrase} values${scaleNote} (${th.mid} and ${th.high}) are labeled directly on nodes.`
      );
    } else {
      supParts.push(
        `Node ${supPhrase} values${scaleNote} are indicated by filled circles (${th.high}) and open circles (${th.mid}).`
      );
    }
    if (input.supportType === 'support') {
      omittedPrompts.push({
        clauseId: 'support',
        reason: 'Node support metric is generic ("Support").',
        suggestion: 'Specify Bootstrap, UFBoot, SH-aLRT, or Posterior only if known from your inference run.',
      });
    }
  }
  if (input.hasHpdBars && input.layoutMode !== 'circular' && input.layoutMode !== 'cladogram') {
    supParts.push('Horizontal node bars denote 95% highest posterior density (HPD) intervals.');
  }
  if (supParts.length > 0) {
    clauses.push({
      id: 'support',
      label: 'Support & uncertainty',
      text: supParts.join(' '),
    });
  }

  // 4. Visual channels clause (strictly rendered elements only)
  const encParts: string[] = [];
  if (input.colorBranchesBy) {
    const method =
      input.branchColorMode === 'fitch-ancestral'
        ? 'Fitch ancestral state reconstruction'
        : 'exact clade consensus';
    encParts.push(`branches are colored by ${input.colorBranchesBy} (${method})`);
  }
  if (input.tipNodeColorBy && input.tipNodeColorBy !== input.colorBranchesBy) {
    encParts.push(`tip markers are colored by ${input.tipNodeColorBy}`);
  }
  if (input.tipNodeShapeBy) {
    encParts.push(`tip shapes encode ${input.tipNodeShapeBy}`);
  }
  if (input.visibleTrackColumns.length > 0) {
    const spotlightActive = Boolean(
      input.spotlight && input.spotlight.mode !== 'off' && (input.spotlightCount ?? 0) > 0
    );
    const trackNoun =
      input.layoutMode === 'circular'
        ? 'concentric outer metadata rings'
        : spotlightActive && input.spotlightTrackLayout !== 'full-context'
          ? 'callout-attached focal metadata cells'
          : 'aligned metadata strips';
    encParts.push(`${trackNoun} display ${input.visibleTrackColumns.join(', ')}`);
  }

  const channelSentences: string[] = [];
  if (encParts.length > 0) {
    const joined = encParts.join('; ');
    channelSentences.push(
      `${joined.charAt(0).toUpperCase()}${joined.slice(1)} using the ${paletteDisplayName(input.palette)} palette.`
    );
  }
  if ((input.studyIsolateCount ?? 0) > 0) {
    const nStudy = input.studyIsolateCount!;
    const nTotal = input.studyIsolateTotalTips ?? input.tipCount;
    const nRef = Math.max(0, nTotal - nStudy);
    channelSentences.push(
      `Study isolates (n = ${nStudy.toLocaleString('en-US')}) are shown in bold type and reference taxa (n = ${nRef.toLocaleString('en-US')}) in regular weight.`
    );
  }
  if (input.spotlight && input.spotlight.mode !== 'off' && (input.spotlightCount ?? 0) > 0) {
    const targetDesc =
      input.spotlight.mode === 'metadata' && input.spotlight.column && input.spotlight.values?.length
        ? `${input.spotlight.column} = ${input.spotlight.values.join(', ')}`
        : 'pinned focal samples';
    channelSentences.push(
      `Spotlight focus emphasizes ${targetDesc} (${(input.spotlightCount ?? 0).toLocaleString('en-US')} tips) with context lineages dimmed.`
    );
  }
  if (input.hasMissingRenderedValues) {
    channelSentences.push('Missing or unavailable metadata values are shown with light neutral fills.');
  }
  if (channelSentences.length > 0) {
    clauses.push({
      id: 'visual-channels',
      label: 'Visual channels',
      text: channelSentences.join(' '),
    });
  }

  // 5. Grouping clause
  if (input.bracketSummary && input.bracketSummary.bracketCount > 0) {
    const ruleLabel =
      input.bracketSummary.rule === 'monophyletic'
        ? 'monophyletic clades'
        : 'contiguous tip runs';
    clauses.push({
      id: 'grouping',
      label: 'Clade grouping',
      text: `Brackets delineate ${input.bracketSummary.bracketCount} ${ruleLabel} by ${input.bracketSummary.column}, covering ${input.bracketSummary.coveredTips.toLocaleString('en-US')}/${input.bracketSummary.totalTips.toLocaleString('en-US')} tips (minimum size ${input.bracketSummary.minSize}).`,
    });
  }

  // 6. Genomics clause
  const showBranchMuts = Boolean(input.branchMutationMode && input.branchMutationMode !== 'off');
  const showSnp = input.genomeTrackMode === 'snp-matrix' && input.layoutMode !== 'circular';
  const showStripMuts =
    input.layoutMode !== 'circular' &&
    !showSnp &&
    (input.showGenomeMutations ?? input.genomeTrackMode === 'lollipop-strip');
  const showStripOrfs =
    input.layoutMode !== 'circular' &&
    !showSnp &&
    Boolean(input.hasGff3Features) &&
    (input.showGenomeMap ?? input.genomeTrackMode === 'lollipop-strip');
  const isProtein = input.alignmentAlphabet === 'aa';
  const refNote = input.referenceTipName
    ? `, numbered relative to reference ${input.referenceTipName}`
    : '';

  const recombCount =
    !isProtein && input.layoutMode !== 'circular' ? (input.recombinationCount ?? 0) : 0;
  const recombStyle = input.recombinationStyle ?? 'intervals';
  const recombColorRole =
    input.recombinationColorBy === 'minor-parent'
      ? 'minor (donor) parent'
      : input.recombinationColorBy === 'recombinant'
        ? 'recombinant isolate'
        : input.recombinationColorBy === 'major-parent'
          ? 'major (backbone) parent'
          : null;
  const recombColorPhrase =
    recombColorRole && input.recombinationColorColumn
      ? `, coloured by ${recombColorRole} ${input.recombinationColorColumn} matching the phylogeny`
      : '';
  const recombSentence =
    recombCount > 0
      ? recombStyle === 'density'
        ? ` Recombination breakpoint density across ${recombCount.toLocaleString('en-US')} event${recombCount === 1 ? '' : 's'} is plotted beneath the genome schematic as a Gaussian kernel profile with individual breakpoint rug ticks${recombColorPhrase}.`
        : recombStyle === 'breakpoints'
          ? ` Individual 5′ and 3′ recombination breakpoints across ${recombCount.toLocaleString('en-US')} event${recombCount === 1 ? '' : 's'} are plotted as stacked markers beneath the genome schematic${recombColorPhrase}.`
          : recombStyle === 'swimlanes'
            ? ` Recombination intervals (n = ${recombCount.toLocaleString('en-US')}) are packed into non-overlapping swimlanes beneath the genome schematic${recombColorPhrase}.`
            : ` Recombination intervals (n = ${recombCount.toLocaleString('en-US')}) are shown beneath the genome schematic${recombColorPhrase}.`
      : '';
  const cropPolarizationNote =
    input.isOutgroupCropped
      ? ' Ancestral states were reconstructed on the focused subtree without cropped context lineages.'
      : '';

  if (showBranchMuts || showStripMuts) {
    const scope =
      input.branchMutationMode === 'pinned'
        ? 'user-pinned internal branches'
        : 'major clade-defining internal branches';
    const filterDesc = isProtein
      ? 'amino-acid substitutions'
      : input.branchMutationFilter === 'nonsyn-aa' && input.hasGff3Features
        ? 'non-synonymous amino-acid substitutions'
        : 'nucleotide substitutions';
    const fitchDesc = isProtein
      ? '20-state protein Fitch parsimony'
      : '2-pass Fitch parsimony';
    const ciDesc = input.branchMutationSynapomorphiesOnly
      ? ' (CI = 1.0 synapomorphies only)'
      : ' (including homoplasies)';
    const geneFilterDesc = input.mutationGeneFilter ? ` within ${input.mutationGeneFilter}` : '';
    const capDesc = showBranchMuts
      ? `, capped at ${input.branchMutationMaxPerBranch} labels per branch`
      : '';
    const lenDesc = input.genomeLengthBp
      ? isProtein
        ? ` (${input.genomeLengthBp.toLocaleString('en-US')} aa)`
        : ` (${(input.genomeLengthBp / 1000).toFixed(1)} kb)`
      : '';
    const mutStyle = input.genomeMutationStyle ?? 'lollipops';
    const stripStyleLabel =
      mutStyle === 'density'
        ? 'genome-wide mutation density profile'
        : mutStyle === 'dots'
          ? 'genome-wide stacked mutation markers'
          : `${isProtein ? 'protein' : input.hasGff3Features ? 'GFF3 ORF genome' : 'genome'} lollipop strip`;
    const stripDesc = showStripMuts ? ` and mapped onto the ${stripStyleLabel}${lenDesc}` : '';
    clauses.push({
      id: 'genomics',
      label: 'Mutations & genome track',
      text: `Defining ${filterDesc}${geneFilterDesc} on ${scope} were reconstructed via ${fitchDesc}${ciDesc}${capDesc}${refNote}${stripDesc}.${cropPolarizationNote}${recombSentence}`,
    });
  } else if (showSnp) {
    const modeDesc = isProtein
      ? 'amino-acid'
      : input.snpTrackMode === 'aa'
        ? 'amino-acid/codon'
        : 'nucleotide';
    const unitWord = isProtein ? 'aa' : 'bp';
    const winDesc = input.genomeWindow
      ? ` (${input.genomeWindow[0].toLocaleString('en-US')}–${input.genomeWindow[1].toLocaleString('en-US')} ${unitWord})`
      : input.genomeLengthBp
        ? isProtein
          ? ` (${input.genomeLengthBp.toLocaleString('en-US')} aa alignment)`
          : ` (${(input.genomeLengthBp / 1000).toFixed(1)} kb genome)`
        : '';
    const mapDesc = !isProtein && input.hasGff3Features && input.showGenomeMap !== false ? ' aligned beneath the GFF3 ORF schematic' : '';
    clauses.push({
      id: 'genomics',
      label: 'Variant highlighter',
      text: `Per-tip ${modeDesc} variants relative to the alignment consensus are plotted across the ${isProtein ? 'protein variant' : 'SNP'} highlighter${winDesc}${refNote}${mapDesc}.${recombSentence}`,
    });
  } else if (showStripOrfs || recombCount > 0) {
    const parts: string[] = [];
    if (showStripOrfs) {
      const lenDesc = input.genomeLengthBp ? ` (${(input.genomeLengthBp / 1000).toFixed(1)} kb)` : '';
      parts.push(`The GFF3 viral genome organization${lenDesc} is displayed in the companion genome strip.`);
    }
    if (recombSentence) parts.push(recombSentence.trim());
    clauses.push({
      id: 'genomics',
      label: 'Genome organization & recombination',
      text: parts.join(' '),
    });
  }

  const text = clauses.map((c) => c.text).join(' ');
  return {
    clauses,
    omittedPrompts,
    text,
    wordCount: countCaptionWords(text),
  };
}

/**
 * Generate a plain-English publication figure caption derived from the structured clause builder.
 */
export function generateFigureCaption(input: FigureCaptionInput): string {
  return generateStructuredCaption(input).text;
}

/**
 * Generate a concise, purely visual alt-text draft describing rendered graphical elements
 * without inferring transmission, emergence, or causality from tree proximity.
 */
export function generateAltText(input: FigureCaptionInput): string {
  const layoutWord =
    input.layoutMode === 'circular'
      ? 'Circular'
      : input.layoutMode === 'time-scaled'
        ? 'Time-scaled'
        : input.layoutMode === 'cladogram'
          ? 'Cladogram'
          : 'Rectangular';
  const scopePart = input.multiPanelInfo
    ? `Two-panel phylogenetic figure: panel ${input.multiPanelInfo.panelALabel} shows a ${layoutWord.toLowerCase()} overview tree of ${input.multiPanelInfo.panelATipCount.toLocaleString('en-US')} tips with a highlighted focal box, and panel ${input.multiPanelInfo.panelBLabel} shows a magnified inset of ${input.multiPanelInfo.panelBTipCount.toLocaleString('en-US')} tips`
    : input.subtreeInfo
      ? `${layoutWord} phylogenetic tree showing a focused subtree of ${input.subtreeInfo.extractedTips.toLocaleString('en-US')} tips (from ${input.subtreeInfo.fullTreeTips.toLocaleString('en-US')} total tips)`
      : `${layoutWord} phylogenetic tree with ${input.tipCount.toLocaleString('en-US')} tips`;
  const collapsePart =
    input.collapsedCladeCount > 0
      ? `, with ${input.collapsedCladeCount} collapsed clade triangle${input.collapsedCladeCount === 1 ? '' : 's'}`
      : '';

  const visualBits: string[] = [];
  if (input.spotlight && input.spotlight.mode !== 'off' && (input.spotlightCount ?? 0) > 0) {
    visualBits.push(
      `${input.spotlightCount} focal tips highlighted in full contrast against dimmed context branches`
    );
  }
  if ((input.studyIsolateCount ?? 0) > 0) {
    visualBits.push(`${input.studyIsolateCount} bold tip labels distinguishing study isolates from regular-weight labels`);
  }
  if (input.visibleTrackColumns.length > 0) {
    const noun =
      input.layoutMode === 'circular'
        ? 'outer color rings'
        : input.spotlight && input.spotlight.mode !== 'off' && input.spotlightTrackLayout !== 'full-context'
          ? 'callout-attached metadata swatches'
          : 'adjacent color strips';
    visualBits.push(`${noun} for ${input.visibleTrackColumns.join(', ')}`);
  }
  if (input.bracketSummary && input.bracketSummary.bracketCount > 0) {
    const kind = input.bracketSummary.rule === 'monophyletic' ? 'monophyletic clade' : 'contiguous run';
    visualBits.push(`${input.bracketSummary.bracketCount} labeled ${kind} brackets by ${input.bracketSummary.column}`);
  }
  if (input.supportDisplayMode !== 'off' && input.supportType !== 'node-id') {
    visualBits.push(
      input.supportDisplayMode === 'branch-weight'
        ? 'varying branch line weights indicating internal support'
        : input.supportDisplayMode === 'numerals-only'
          ? 'numeric support labels on internal nodes'
          : 'circle markers on supported internal nodes'
    );
  }
  if (input.showScaleBar !== false && input.layoutMode !== 'cladogram') {
    visualBits.push(
      input.multiPanelInfo?.hasIndependentScaleBars
        ? 'independent horizontal distance scale bars for each panel'
        : 'a horizontal distance scale bar'
    );
  }

  const tail = visualBits.length > 0 ? `. Visual features include ${visualBits.join('; ')}.` : '.';
  return `${scopePart}${collapsePart}${tail}`;
}

