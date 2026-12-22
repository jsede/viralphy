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
  GenomeTrackMode,
  MetadataTable,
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

export interface FigureCaptionInput {
  readonly tipCount: number;
  readonly collapsedCladeCount: number;
  readonly layoutMode: TreeLayoutMode;
  readonly branchGeometry: BranchGeometryStyle;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly branchUnit: BranchUnit;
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
  readonly alignmentAlphabet?: AlignmentAlphabet;
  readonly compressLongBranches?: boolean;
  readonly truncatedBranchCount?: number;
  readonly referenceTipName?: string | null;
  readonly subtreeInfo?: FigureCaptionSubtreeInfo | null;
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

/**
 * Generate a plain-English 2–3 sentence publication figure caption & methods snippet
 * strictly reflecting the active rendered figure state.
 */
export function generateFigureCaption(input: FigureCaptionInput): string {
  const sentences: string[] = [];

  // Sentence 1: Tree geometry, tip count, branch-length units, support & HPD encoding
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
      ? ` (with ${input.collapsedCladeCount} collapsed clade${input.collapsedCladeCount === 1 ? '' : 's'})`
      : '';

  const unitDesc =
    input.layoutMode === 'cladogram'
      ? 'Branch lengths are uniform (topology only).'
      : input.branchUnit === 'years'
        ? 'Branch lengths represent calendar time in years.'
        : input.branchUnit === 'substitutions'
          ? 'Branch lengths represent genetic distance in substitutions per site.'
          : 'Branch lengths reflect input tree units.';

  const supParts: string[] = [];
  if (input.compressLongBranches && (input.truncatedBranchCount ?? 0) > 0) {
    const k = input.truncatedBranchCount!;
    supParts.push(
      `${k} extreme outlier branch${k === 1 ? ' is' : 'es are'} visually truncated (//) to preserve ingroup resolution.`
    );
  }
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
  }
  if (input.hasHpdBars && input.layoutMode !== 'circular' && input.layoutMode !== 'cladogram') {
    supParts.push('Horizontal node bars denote 95% highest posterior density (HPD) intervals.');
  }

  const article = /^[aeiou]/i.test(layoutDesc) ? 'an' : 'a';
  const subjectLead = input.subtreeInfo
    ? `Extracted clade subtree of ${input.subtreeInfo.extractedTips.toLocaleString('en-US')} tips (from a ${input.subtreeInfo.fullTreeTips.toLocaleString('en-US')}-tip phylogeny)`
    : `Phylogenetic reconstruction of ${input.tipCount.toLocaleString('en-US')} tips`;
  sentences.push(
    `${subjectLead} rendered as ${article} ${layoutDesc}${collapseNote} (${Math.round(input.widthMm)} × ${Math.round(input.heightMm)} mm). ${unitDesc}${supParts.length > 0 ? ' ' + supParts.join(' ') : ''}`
  );

  // Sentence 2: Encodings, tracks/rings, brackets + exact coverage, spotlight, palette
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
    const trackNoun =
      input.layoutMode === 'circular'
        ? 'concentric outer metadata rings'
        : 'aligned metadata strips';
    encParts.push(`${trackNoun} display ${input.visibleTrackColumns.join(', ')}`);
  }

  const extraClauses: string[] = [];
  if (encParts.length > 0) {
    const joined = encParts.join('; ');
    extraClauses.push(
      `${joined.charAt(0).toUpperCase()}${joined.slice(1)} using the ${paletteDisplayName(input.palette)} palette.`
    );
  } else {
    extraClauses.push(`Styled using the ${paletteDisplayName(input.palette)} editorial palette.`);
  }

  if (input.bracketSummary && input.bracketSummary.bracketCount > 0) {
    const ruleLabel =
      input.bracketSummary.rule === 'monophyletic'
        ? 'monophyletic clades'
        : 'contiguous tip runs';
    extraClauses.push(
      `Clade brackets delineate ${input.bracketSummary.bracketCount} ${ruleLabel} by ${input.bracketSummary.column}, covering ${input.bracketSummary.coveredTips.toLocaleString('en-US')}/${input.bracketSummary.totalTips.toLocaleString('en-US')} tips (minimum size ${input.bracketSummary.minSize}).`
    );
  }

  if (input.spotlight && input.spotlight.mode !== 'off' && (input.spotlightCount ?? 0) > 0) {
    const targetDesc =
      input.spotlight.mode === 'metadata' && input.spotlight.column && input.spotlight.values?.length
        ? `${input.spotlight.column} = ${input.spotlight.values.join(', ')}`
        : 'active focal selection';
    extraClauses.push(
      `Spotlight focus emphasizes ${targetDesc} (${(input.spotlightCount ?? 0).toLocaleString('en-US')} tips) with background lineages dimmed.`
    );
  }

  if (extraClauses.length > 0) {
    sentences.push(extraClauses.join(' '));
  }

  // Sentence 3: Genomic Fitch parsimony mutations, Lollipop Strip, or SNP Matrix
  const showBranchMuts = input.branchMutationMode !== 'off';
  const showLollipop = input.genomeTrackMode === 'lollipop-strip' && input.layoutMode !== 'circular';
  const showSnp = input.genomeTrackMode === 'snp-matrix' && input.layoutMode !== 'circular';
  const isProtein = input.alignmentAlphabet === 'aa';
  const refNote = input.referenceTipName
    ? `, numbered relative to reference ${input.referenceTipName}`
    : '';

  if (showBranchMuts || showLollipop) {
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
    const ciDesc = input.branchMutationSynapomorphiesOnly ? ' (CI = 1.0 synapomorphies only)' : ' (including homoplasies)';
    const capDesc = showBranchMuts
      ? `, capped at ${input.branchMutationMaxPerBranch} labels per branch`
      : '';
    const lenDesc = input.genomeLengthBp
      ? isProtein
        ? ` (${input.genomeLengthBp.toLocaleString('en-US')} aa)`
        : ` (${(input.genomeLengthBp / 1000).toFixed(1)} kb)`
      : '';
    const lollipopDesc = showLollipop
      ? ` and mapped onto the ${isProtein ? 'protein' : input.hasGff3Features ? 'GFF3 ORF genome' : 'genome'} lollipop strip${lenDesc}`
      : '';
    sentences.push(
      `Defining ${filterDesc} on ${scope} were reconstructed via ${fitchDesc}${ciDesc}${capDesc}${refNote}${lollipopDesc}.`
    );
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
    const mapDesc = !isProtein && input.hasGff3Features ? ' aligned beneath the GFF3 ORF schematic' : '';
    sentences.push(
      `Per-tip ${modeDesc} variants relative to the alignment consensus are plotted across the ${isProtein ? 'protein variant' : 'SNP'} highlighter${winDesc}${refNote}${mapDesc}.`
    );
  }

  return sentences.join(' ');
}
