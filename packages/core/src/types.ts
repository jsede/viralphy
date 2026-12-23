/**
 * Frozen phylogenetic and viral genomic data contracts for @viralphy/core.
 * Pure TypeScript + TypedArrays (zero DOM/UI dependencies; WASM-drop-in ready).
 */

export type TreeSourceFormat = 'newick' | 'nexus' | 'auspice';

export type BranchUnit = 'substitutions' | 'years' | 'unknown';
export type SupportType = 'support' | 'posterior' | 'sh-alrt' | 'bootstrap' | 'sh-alrt-ufboot' | 'node-id';
export type SupportScale = 'auto' | '0-1' | '0-100';
export type ResolvedSupportScale = '0-1' | '0-100';
export type MutationClassification = 'synapomorphy' | 'autapomorphy' | 'homoplasy';
export type BracketGroupingRule = 'monophyletic' | 'contiguous-runs';

export interface NodeAnnotation {
  /** Explicit posterior probability (0..1) parsed from [&posterior=...] */
  readonly posterior?: number;
  /** Explicit bootstrap / SH-aLRT support value parsed from [&bootstrap=...]/[&ufboot=...]/[&sh_alrt=...] */
  readonly bootstrap?: number;
  /** Numeric support parsed from a raw internal Newick label (kept distinct from explicit posterior/bootstrap) */
  readonly rawSupport?: number;
  /** Dual slash-separated support pair (e.g. IQ-TREE SH-aLRT / UFBoot such as [95.4, 98]) */
  readonly dualSupport?: readonly [number, number];
  /** Explicit support semantic tag when present in [&...] annotations */
  readonly explicitSupportKind?: 'posterior' | 'bootstrap' | 'sh-alrt';
  /** BEAST node height (time before most recent tip) */
  readonly height?: number;
  /** BEAST median node height */
  readonly heightMedian?: number;
  /** BEAST 95% Highest Posterior Density interval for node height [lower, upper] */
  readonly height95Hpd?: readonly [number, number];
  /** BEAST 95% HPD interval for branch length [lower, upper] */
  readonly length95Hpd?: readonly [number, number];
  /** Molecular clock rate annotated on branch */
  readonly rate?: number;
  /** 95% HPD for clock rate */
  readonly rate95Hpd?: readonly [number, number];
  /** Numeric decimal calendar date (e.g. from Auspice JSON) */
  readonly numDate?: number;
  /** Arbitrary discrete or continuous traits extracted from [&...] or Auspice node_attrs */
  readonly traits: Readonly<Record<string, string | number | readonly number[]>>;
}

export interface TreeDiagnostics {
  readonly zeroLengthBranchCount: number;
  readonly negativeBranchCount: number;
  readonly missingLengthCount: number;
  readonly polytomyCount: number;
  readonly maxOutDegree: number;
  readonly warnings: readonly string[];
}

export interface PhyloTree {
  readonly nodeCount: number;
  readonly tipCount: number;
  readonly rootIndex: number;
  /** Parent node index per node (-1 for root) */
  readonly parent: Int32Array;
  /** First child node index per node (-1 for tips) */
  readonly firstChild: Int32Array;
  /** Next sibling node index per node (-1 if last child) */
  readonly nextSibling: Int32Array;
  /** Number of direct children per node */
  readonly childCount: Int32Array;
  /** Raw branch length per node (NaN if absent; negative values preserved verbatim) */
  readonly branchLength: Float64Array;
  /** 1 if tip (leaf), 0 if internal node */
  readonly isTip: Uint8Array;
  /** Ordered list of tip node indices */
  readonly tipIndices: Int32Array;
  /** Taxon or internal node labels (empty string if unnamed) */
  readonly names: readonly string[];
  /** Optional per-node BEAST/Auspice annotations */
  readonly annotations: readonly (NodeAnnotation | null)[];
  readonly sourceFormat: TreeSourceFormat;
  readonly diagnostics: TreeDiagnostics;
  /** Explicit branch-length scale units ('years' required for Time-Scaled calendar axis) */
  readonly branchUnit: BranchUnit;
  /** Most-recent sampling date (decimal calendar year) anchoring time-scaled layouts */
  readonly calendarAnchor?: number;
  /** Optional most-recent sampling date (decimal year) for converting BEAST heights to calendar dates */
  readonly maxTipDate?: number;
  /** Conservatively inferred dataset-level internal node support semantics */
  readonly defaultSupportType: SupportType;
  /** Auto-detected numeric scale ('0-1' vs '0-100') for numeric supports */
  readonly defaultSupportScale: ResolvedSupportScale;
}

export type MetadataColumnKind = 'categorical' | 'continuous' | 'date' | 'text';

export type MetadataSemanticRole = 'coordinates';

export interface MetadataColumn {
  readonly name: string;
  readonly kind: MetadataColumnKind;
  readonly uniqueValues?: readonly string[];
  readonly min?: number;
  readonly max?: number;
  readonly missingCount: number;
  /** Optional detected semantic role (e.g. geographic lat/lon coordinates excluded from default auto-enable) */
  readonly semanticRole?: MetadataSemanticRole;
}

export interface FuzzyTipMismatch {
  readonly treeTip: string;
  readonly candidateMetadataId: string;
  readonly editDistance: number;
}

export interface MetadataMatchReport {
  readonly totalTreeTips: number;
  readonly totalMetadataRows: number;
  readonly matchedCount: number;
  readonly unmatchedTreeTips: readonly string[];
  readonly unmatchedMetadataRows: readonly string[];
  readonly duplicateMetadataIds: readonly string[];
  readonly fuzzySuggestions: readonly FuzzyTipMismatch[];
}

export interface MetadataTable {
  readonly idColumn: string;
  readonly columns: readonly MetadataColumn[];
  readonly rowsByTipName: Readonly<Record<string, Readonly<Record<string, string | number | null>>>>;
  readonly rawRowCount: number;
  readonly matchReport: MetadataMatchReport;
}

export type AlignmentAlphabet = 'nt' | 'aa';

export interface AlignmentData {
  readonly sequenceCount: number;
  readonly length: number;
  /** Auto-detected sequence alphabet ('nt' for nucleotide, 'aa' for protein-only alignments) */
  readonly alphabet: AlignmentAlphabet;
  readonly names: readonly string[];
  readonly nameToIndex: Readonly<Record<string, number>>;
  /** Row-major ASCII uppercase sequence bytes (sequenceCount * length) */
  readonly sequences: Uint8Array;
  /** Reference sequence index (default 0) */
  readonly referenceIndex: number;
  /** Per-site majority consensus character (ASCII uppercase, length = alignment length) */
  readonly consensus: Uint8Array;
  /** 0-based alignment positions with >= 2 unambiguous states across sequences */
  readonly variableSites: Int32Array;
}

export interface GenomeFeature {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly seqId: string;
  /** 1-based inclusive start coordinate */
  readonly start: number;
  /** 1-based inclusive end coordinate */
  readonly end: number;
  readonly strand: '+' | '-' | '.';
  readonly phase: 0 | 1 | 2;
  readonly product?: string;
  readonly attributes: Readonly<Record<string, string>>;
}

export interface RecombinationInterval {
  readonly id: string;
  /** 1-based inclusive genome start */
  readonly start: number;
  /** 1-based inclusive genome end */
  readonly end: number;
  readonly majorParent?: string;
  readonly minorParent?: string;
  readonly recombinant?: string;
  readonly affectedTips?: readonly string[];
  readonly pValue?: number;
  readonly method?: string;
  readonly label?: string;
}

/**
 * Visual encoding for the recombination track beneath the genome/ORF map:
 * - 'intervals': Filled horizontal [start, end] span bars on a single row (sparse events)
 * - 'swimlanes': Interval-graph packed non-overlapping swimlanes showing every full [start, end] span
 * - 'breakpoints': Beeswarm-stacked breakpoint dots at exact 5' (start) and 3' (end) sites
 * - 'density': Smooth Gaussian kernel breakpoint density curve + discrete breakpoint rug ticks
 */
export type RecombinationDisplayStyle = 'intervals' | 'swimlanes' | 'breakpoints' | 'density';

/**
 * Label display mode for recombination span bars (Regions / Lanes):
 * - 'auto': Matched tree tip / recombinant name inside bar -> open same-lane flanking corridor -> compact event ID fallback
 * - 'recombinant': Matched tree tip display name (or recombinant string) inside bar or open same-lane flank
 * - 'event': Crisp uniform event badge (concise TSV id or E1..En) fitting even narrow spans
 * - 'donor': Resolved minor/donor parent clade (when color-matched) or donor tip name
 * - 'off': Unlabeled pure-geometry span bars
 */
export type RecombinationLabelMode = 'auto' | 'recombinant' | 'event' | 'donor' | 'off';

/**
 * Color source for recombination span bars, breakpoint dots, and density rug ticks:
 * - 'fixed': Classic editorial coral (#DC2626 / #FCA5A5)
 * - 'minor-parent': Match the minor (donor) parent's category color in the tree/metadata
 * - 'recombinant': Match the recombinant isolate's category color in the tree/metadata
 * - 'major-parent': Match the major (backbone) parent's category color in the tree/metadata
 */
export type RecombinationColorBy = 'fixed' | 'minor-parent' | 'recombinant' | 'major-parent';

/**
 * Visual encoding for mutations / SNPs on the horizontal genome strip:
 * - 'lollipops': Genome-wide stratified stems + dots + collision-free multi-tier labels
 * - 'dots': Unlabeled beeswarm-stacked mutation dots across all qualifying sites
 * - 'density': Full-genome mutation/SNP histogram + smooth Gaussian KDE profile (zero truncation)
 */
export type GenomeMutationDisplayStyle = 'lollipops' | 'dots' | 'density';

export interface TemporalPoint {
  readonly nodeIndex: number;
  readonly tipName: string;
  /** Decimal calendar year */
  readonly date: number;
  /** Path distance from root to tip */
  readonly rootToTipDistance: number;
  readonly predictedDistance: number;
  readonly residual: number;
  readonly residualZ: number;
  readonly isOutlier: boolean;
}

export interface TemporalResult {
  readonly points: readonly TemporalPoint[];
  readonly missingDateTips: readonly string[];
  /** Evolutionary rate (substitutions per site per year) */
  readonly slope: number;
  readonly intercept: number;
  /** Coefficient of determination R^2 */
  readonly rSquared: number;
  /** Signed Pearson correlation r */
  readonly correlationR: number;
  /** Estimated time to most recent common ancestor (x-intercept = -intercept / slope) */
  readonly tmrca: number;
  /** Root mean square residual */
  readonly rmse: number;
  readonly meanDate: number;
  readonly meanDistance: number;
  readonly validPointCount: number;
}

export type RootOptimizationObjective = 'max-r2' | 'min-rmse';

export interface RootOptimizationResult {
  readonly objective: RootOptimizationObjective;
  readonly bestEdgeChildIndex: number;
  readonly bestEdgeFraction: number;
  readonly tree: PhyloTree;
  readonly regression: TemporalResult;
  readonly evaluatedBranches: number;
}

export interface BranchMutation {
  /** 1-based alignment column site coordinate */
  readonly site: number;
  /** Optional reference-anchored site string (e.g. "14408" or "144.1" when reference sequence has gaps) */
  readonly refSiteLabel?: string;
  readonly fromNt: string;
  readonly toNt: string;
  /** Canonical HGVS-like notation e.g. C14408T (or P314L for protein-only alignments) */
  readonly ntLabel: string;
  /** Affected gene/ORF name if site falls inside a CDS */
  readonly gene?: string;
  /** 1-based codon index inside the CDS */
  readonly codonPosition?: number;
  readonly fromAa?: string;
  readonly toAa?: string;
  /** Amino acid notation e.g. ORF1b:P314L */
  readonly aaLabel?: string;
  readonly isSynonymous?: boolean;
  /** True if same mutation or site recurs independently elsewhere in the tree */
  readonly isHomoplasy: boolean;
  /** Number of independent branches with this exact derived mutation */
  readonly occurrenceCount: number;
  /** Site consistency index (minSteps / totalSteps) */
  readonly consistencyIndex: number;
  /** Number of descendant tips beneath this branch (1 = terminal tip, >=2 = internal clade) */
  readonly descendantTipCount: number;
  /** Cladistic classification: synapomorphy (internal, CI=1), autapomorphy (terminal, CI=1), or homoplasy (CI<1) */
  readonly classification: MutationClassification;
}

export interface SiteParsimonyStats {
  readonly site: number;
  readonly minSteps: number;
  readonly totalSteps: number;
  readonly consistencyIndex: number;
}

export interface ParsimonyResult {
  /** Mutations mapped onto each branch keyed by child node index */
  readonly branchMutations: Readonly<Record<number, readonly BranchMutation[]>>;
  readonly siteStats: Readonly<Record<number, SiteParsimonyStats>>;
  readonly totalMutations: number;
  readonly homoplasicMutationCount: number;
  readonly mappedTipCount: number;
  readonly variableSites: Int32Array;
  readonly rootVariableStates: Uint8Array;
}

export const VIRALPHY_VERSION = '0.9.1';
export const VIRALPHY_BUILD_ID = 'v0.9.1-2026.12.23';
export const JOURNAL_REGISTRY_REVISION = '2026-12-22.2';

export type TreeLayoutMode = 'rectangular' | 'cladogram' | 'time-scaled' | 'circular';
export type JournalPresetId = 'single-column' | 'double-column' | 'a4-landscape' | 'custom';
export type ContinuousPaletteName = 'Blues' | 'YlGnBu' | 'ViridisSoft';
export type SnpTrackMode = 'nt' | 'aa';
export type EditorialPaletteId = 'nature-editorial' | 'okabe-ito' | 'monochrome-accent' | 'viridis-soft';
export type TipAlignment = 'aligned' | 'at-tips';
export type TipFontSizePreset = 'auto' | 'xs' | 's' | 'm' | 'l';
export type BranchGeometryStyle = 'orthogonal' | 'curved' | 'slanted';
export type BranchColorMode = 'clade-consensus' | 'fitch-ancestral';
export type TipNodeShapeKind =
  | 'circle'
  | 'diamond'
  | 'triangle'
  | 'square'
  | 'inverted-triangle'
  | 'pentagon';
export type SupportLabelDisplay = 'off' | 'thresholded';
export type SupportDisplayMode = 'node-dots' | 'branch-weight' | 'numerals-only' | 'off';
export type BranchMutationCalloutMode = 'off' | 'major-clades' | 'pinned';
export type BranchMutationFilterMode = 'nonsyn-aa' | 'all-nt';
export type GenomeTrackMode = 'snp-matrix' | 'lollipop-strip' | 'off';
export type LollipopPosition = 'top' | 'bottom';
export type SpotlightMode = 'off' | 'metadata' | 'selection';
export type SpotlightTrackLayout = 'callout-cells' | 'full-context';
export type StudyIsolatesMode = 'off' | 'metadata' | 'pinned';
export type CompositionMode = 'single' | 'overview-inset';
export type MultiPanelOrientation = 'side-by-side' | 'stacked';
export type PanelLetterStyle = 'auto' | 'lowercase' | 'uppercase';
export type ExportPackagingMode = 'composite' | 'separate-zip';
export type ProofingMode = 'normal' | 'greyscale' | 'deuteranopia' | 'protanopia' | 'tritanopia';
export type ScienceLayoutSourceId = 'sc1' | 'sc2';
export type TiffColorMode = 'rgb' | 'greyscale';
export type TiffCompressionMode = 'lzw' | 'none';
export type EditorialPresetId =
  | 'editorial-minimal'
  | 'spotlight-focus'
  | 'surveillance-matrix'
  | 'lineage-mutations'
  | 'classic-monograph'
  | 'study-isolates'
  | 'custom';

export interface MultiPanelConfig {
  readonly mode: CompositionMode;
  readonly orientation: MultiPanelOrientation;
  /** Fraction of composite width (side-by-side) or height (stacked) allocated to Panel A (0.25..0.55) */
  readonly splitRatio: number;
  readonly panelLetterStyle: PanelLetterStyle;
  /** Stable sorted descendant tip IDs defining the focal clade zoomed in Panel B */
  readonly insetCladeTipIds: readonly string[];
  /** Optional explicit focal tip IDs highlighted across Panel A (for scattered paraphyletic/polyphyletic selections) */
  readonly overviewHighlightTipIds?: readonly string[];
  /** Optional short callout badge label in Panel A */
  readonly focalLabel?: string | null;
  /** Independent Panel B track / mutation / label overrides */
  readonly insetShowTracks?: boolean;
  readonly insetShowMutations?: boolean;
  readonly insetTipAlignment?: TipAlignment | null;
  readonly insetTipFontPt?: number | null;
}

export interface ExportPackagingConfig {
  readonly mode: ExportPackagingMode;
  readonly figureNumber?: number;
  readonly manuscriptId?: string | null;
  readonly revisionSuffix?: string | null;
  readonly customBasename?: string | null;
}

export interface SpotlightFilter {
  readonly mode: SpotlightMode;
  readonly column?: string;
  readonly values?: readonly string[];
}

export interface StudyIsolatesConfig {
  readonly mode: StudyIsolatesMode;
  readonly column?: string;
  readonly values?: readonly string[];
  /** Stable original tip IDs (names), never volatile node indices */
  readonly tipIds?: readonly string[];
}

export interface TipLabelFormatConfig {
  /** Optional metadata column to display instead of raw tip ID (e.g. "display"), while keeping immutable tipId as data key */
  readonly displayColumn?: string | null;
  /** Replace underscores with spaces for cleaner publication typography */
  readonly replaceUnderscores?: boolean;
  /** Optional delimiter for splitting GISAID/GenBank composite headers (e.g. '|' or '/') */
  readonly delimiter?: '|' | '/' | '_' | null;
  /** 1-based token indices to retain when splitting on delimiter */
  readonly keepTokens?: readonly number[];
  /** Optional metadata column appended cleanly as " (val)" */
  readonly appendColumn?: string | null;
  /** Render tip labels in true vector italics (e.g. viral species/genera) */
  readonly italic?: boolean;
  /** When italic is active with split/appended tokens, keep accession/ID suffixes upright */
  readonly keepSuffixUpright?: boolean;
}

export interface TipDisplaySpan {
  readonly text: string;
  readonly italic: boolean;
}

export interface VphyTrackConfig {
  readonly column: string;
  readonly visible: boolean;
  readonly kind: 'categorical' | 'continuous';
  readonly palette?: ContinuousPaletteName;
  readonly categoryColors?: Readonly<Record<string, string>>;
  /** When true, render the track strip without adding its key to the bottom legend */
  readonly hideLegend?: boolean;
}

export type TipLabelMode = 'auto' | 'all' | 'focal' | 'clade-brackets' | 'off';

export interface FocalCategoryFilter {
  readonly column: string;
  readonly value: string;
}

// =========================================================================
// Decoupled Versioned Journal Profiles & Preflight Contracts (v0.8 / v0.9)
// =========================================================================

export type JournalProfileId =
  | 'generic'
  | 'nature-main'
  | 'nature-comms'
  | 'nature-micro'
  | 'pnas'
  | 'eid'
  | 'bmc'
  | 'asm'
  | 'plos-pathogens'
  | 'virus-evolution'
  | 'embo'
  | 'jem'
  | 'science';

export type JournalRuleLevel = 'requirement' | 'recommendation' | 'review' | 'design-default';

export type JournalPreflightStatus =
  | 'passed'
  | 'advisory'
  | 'needs-review'
  | 'working-master'
  | 'failed';

export interface JournalProfileSource {
  readonly id: string;
  readonly label: string;
  readonly url: string;
  readonly section: string;
  readonly checked: string;
}

export interface JournalRuleOverride {
  readonly ruleId: string;
  readonly note: string;
  readonly value?: number | string | boolean | null;
  readonly min?: number | null;
  readonly max?: number | null;
  readonly waived?: boolean;
}

export interface JournalNumericBound {
  readonly min?: number | null;
  readonly max?: number | null;
  /** When true, lower bound is strictly open (value > min); otherwise closed (value >= min) */
  readonly minExclusive?: boolean;
  /** When true, upper bound is strictly open (value < max); otherwise closed (value <= max) */
  readonly maxExclusive?: boolean;
}

export interface JournalLayoutSourceOption {
  readonly id: string;
  readonly label: string;
  readonly sourceId: string;
  readonly widthPresetsMm: readonly number[];
  readonly defaultWidthMm: number;
  readonly note?: string;
}

export interface JournalRasterPixelBounds {
  readonly minWidthPx?: number;
  readonly maxWidthPx?: number;
  readonly maxHeightPx?: number;
}

export interface JournalProfileRules {
  readonly widthPresetsMm?: readonly number[];
  readonly widthPresetLevel?: JournalRuleLevel;
  readonly widthPresetSourceId?: string;
  readonly layoutSources?: readonly JournalLayoutSourceOption[];
  readonly widthRangeMm?: JournalNumericBound & {
    readonly conservativeMetricMax?: number;
    readonly level: JournalRuleLevel;
    readonly sourceId: string;
    readonly note?: string;
  };
  readonly maxHeightMm?: {
    readonly max: number;
    readonly conservativeMetricMax?: number;
    readonly level: JournalRuleLevel;
    readonly sourceId: string;
    readonly includesCaption?: boolean;
    readonly captionEstimator?: 'embo';
    readonly note?: string;
  };
  readonly printEnvelopeMm?: {
    readonly maxWidthMm: number;
    readonly maxHeightMm: number;
    readonly level: JournalRuleLevel;
    readonly sourceId: string;
    readonly note: string;
  };
  readonly safetyBorderPt?: { readonly min: number; readonly level: JournalRuleLevel; readonly sourceId: string };
  readonly ordinaryTextPt?: JournalNumericBound & {
    readonly level: JournalRuleLevel;
    readonly sourceId: string;
    readonly targetPt?: readonly [number, number];
    readonly targetLevel?: JournalRuleLevel;
    readonly targetSourceId?: string;
    readonly subscriptMinPt?: number;
    readonly preferredValuesPt?: readonly number[];
    readonly note?: string;
  };
  readonly panelIdRule?: {
    readonly exactPt?: number;
    readonly bold?: boolean;
    readonly upright?: boolean;
    readonly lowercase?: boolean;
    readonly uppercase?: boolean;
    readonly level: JournalRuleLevel;
    readonly sourceId: string;
    readonly note?: string;
  };
  readonly strokePt?: JournalNumericBound & {
    readonly level: JournalRuleLevel;
    readonly sourceId: string;
    readonly appliesToLeaders?: boolean;
    readonly appliesToKeyBorders?: boolean;
    readonly lightOnDarkMinPt?: number;
    readonly note?: string;
  };
  readonly horizontalTextExpected?: { readonly level: JournalRuleLevel; readonly sourceId: string; readonly note: string };
  readonly scaleBarRequired?: { readonly level: JournalRuleLevel; readonly sourceId: string; readonly note: string };
  readonly studyIsolateBoldConvention?: { readonly level: JournalRuleLevel; readonly sourceId: string; readonly note: string };
  readonly basenamePolicy?: {
    readonly alphanumericOnly: boolean;
    readonly noSpaces: boolean;
    readonly example?: string;
    readonly level: JournalRuleLevel;
    readonly sourceId: string;
    readonly note: string;
  };
  readonly rasterPolicy?: {
    readonly minDpi: number;
    readonly maxDpi?: number;
    readonly defaultDpi: number;
    readonly bounds300?: JournalRasterPixelBounds;
    readonly bounds600?: JournalRasterPixelBounds;
    readonly level: JournalRuleLevel;
    readonly sourceId: string;
    readonly note?: string;
  };
  readonly colorblindRedGreenCheck?: {
    readonly level: JournalRuleLevel;
    readonly sourceId: string;
    readonly note: string;
  };
  readonly packagingDefault?: ExportPackagingMode;
  readonly maxFileSizeMb?: {
    readonly max: number;
    readonly exclusive?: boolean;
    readonly exactBoundaryReview?: boolean;
    readonly level: JournalRuleLevel;
    readonly sourceId: string;
    readonly byStage?: Readonly<
      Record<
        string,
        {
          readonly max: number;
          readonly exclusive?: boolean;
          readonly exactBoundaryReview?: boolean;
          readonly level: JournalRuleLevel;
        }
      >
    >;
  };
  readonly captionMaxWords?: { readonly max: number; readonly level: JournalRuleLevel; readonly sourceId: string };
  readonly titleMaxWords?: { readonly max: number; readonly level: JournalRuleLevel; readonly sourceId: string };
  readonly fontAdvisory?: { readonly level: JournalRuleLevel; readonly sourceId: string; readonly note: string };
  readonly deliveryPolicy: {
    readonly preferredRoute: string;
    readonly status: 'passed' | 'working-master';
    readonly supportsDirectTiff?: boolean;
    readonly defaultTiffDpi?: number;
    readonly epsUnsupportedNote?: string;
    readonly flattenedTiffLimitationNote?: string;
    readonly note: string;
    readonly sourceId: string;
    readonly byStage?: Readonly<
      Record<
        string,
        {
          readonly preferredRoute: string;
          readonly status: 'passed' | 'working-master';
          readonly supportsDirectTiff?: boolean;
          readonly defaultTiffDpi?: number;
          readonly flattenedTiffLimitationNote?: string;
          readonly note: string;
        }
      >
    >;
  };
  readonly reviewPrompts?: readonly {
    readonly id: string;
    readonly title: string;
    readonly message: string;
    readonly sourceId: string;
    readonly stageIds?: readonly string[];
  }[];
}

export interface JournalProfileDefaults {
  readonly widthMm?: number;
  readonly heightMm?: number;
  readonly tipFontPt?: number;
  readonly keyFontPt?: number;
  readonly panelFontPt?: number;
  readonly panelLetterStyle?: PanelLetterStyle;
  readonly branchStrokePt?: number;
  readonly leaderStrokePt?: number;
  readonly showTipLeaderLines?: boolean;
  readonly branchGeometry?: BranchGeometryStyle;
  readonly horizontalTrackHeaders?: boolean;
  readonly tiffDpi?: number;
  readonly packagingMode?: ExportPackagingMode;
}

export interface JournalProfileStage {
  readonly id: string;
  readonly label: string;
  readonly description: string;
}

export interface JournalProfileSpec {
  readonly id: JournalProfileId;
  readonly name: string;
  readonly shortName: string;
  readonly subtitle: string;
  readonly isAdvisoryPrepTarget?: boolean;
  readonly defaultStage?: string | null;
  readonly supportedStages: readonly JournalProfileStage[];
  readonly sources: readonly JournalProfileSource[];
  readonly rules: JournalProfileRules;
  readonly defaults: JournalProfileDefaults;
}

export interface JournalRegistry {
  readonly schemaVersion: 1;
  readonly revision: string;
  readonly checked: string;
  readonly profiles: readonly JournalProfileSpec[];
}

// =========================================================================
// Scoped View Counts & Session Persistence (v0.8)
// =========================================================================

export interface ScopedViewCounts {
  readonly source: {
    readonly totalTips: number;
    readonly matchedTips: number;
    readonly unmatchedTips: number;
    readonly unmatchedTipNames: readonly string[];
    readonly duplicateMetadataCount: number;
    readonly totalMetadataRows: number;
  };
  readonly active: {
    readonly totalTips: number;
    readonly matchedTips: number;
    readonly unmatchedTips: number;
    readonly unmatchedTipNames: readonly string[];
    readonly datedTips: number;
    readonly searchHitCount: number;
    readonly searchQuery: string;
    readonly zeroLengthBranches: number;
    readonly isSubset: boolean;
  };
  readonly rendered: {
    readonly visibleGraphicalUnits: number;
    readonly visibleTips: number;
    readonly collapsedCladeUnits: number;
    readonly collapsedUnderlyingTips: number;
    readonly visibleLabels: number;
    readonly totalFocalCandidates: number;
  };
  readonly exportScope: {
    readonly activeTips: number;
    readonly renderedUnits: number;
    readonly visibleLabels: number;
    readonly mode: 'Clean Figure' | 'Current View';
    readonly summaryText: string;
  };
}

export type VphyTopologyOp =
  | { readonly op: 'midpoint-root' }
  | { readonly op: 'reroot-branch'; readonly cladeTipIds: readonly string[]; readonly fraction: number }
  | {
      readonly op: 'best-fit-root';
      readonly objective: RootOptimizationObjective;
      readonly cladeTipIds: readonly string[];
      readonly fraction: number;
    }
  | { readonly op: 'ladderize'; readonly direction: 'up' | 'down' }
  | { readonly op: 'prune-tips'; readonly tipIds: readonly string[]; readonly reason?: string }
  | { readonly op: 'focus-subtree'; readonly cladeTipIds: readonly string[] };

export interface VphyCladeLabelRef {
  readonly tipIds: readonly string[];
  readonly label: string;
}

export interface VphyStableAnnotations {
  readonly collapsedClades: readonly (readonly string[])[];
  readonly pinnedMutationBranches: readonly (readonly string[])[];
  readonly customCladeLabels: readonly VphyCladeLabelRef[];
  readonly pinnedFocalTipIds: readonly string[];
  readonly studyIsolateTipIds: readonly string[];
  /** v0.9 stable sorted descendant tip IDs for Overview + Inset Panel B */
  readonly insetCladeTipIds?: readonly string[];
  /** v0.9 stable focal tip IDs highlighted in Panel A overview */
  readonly overviewHighlightTipIds?: readonly string[];
}

export interface VphyViewState {
  readonly layoutMode: TreeLayoutMode;
  readonly branchUnit?: BranchUnit;
  readonly calendarAnchor?: number | null;
  readonly journalPreset: JournalPresetId;
  readonly journalProfileId?: JournalProfileId;
  readonly journalStage?: string | null;
  readonly journalLayoutSource?: ScienceLayoutSourceId | null;
  readonly journalRuleOverrides?: readonly JournalRuleOverride[];
  readonly emboCaptionLinesOverride?: number | null;
  readonly emboCaptionHeightMmOverride?: number | null;
  readonly multiPanel?: MultiPanelConfig | null;
  readonly exportPackaging?: ExportPackagingConfig | null;
  readonly tiffDpi?: number;
  readonly tiffColorMode?: TiffColorMode;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly autoFitHeight?: boolean;
  readonly editorialPreset?: EditorialPresetId;
  readonly palette?: EditorialPaletteId;
  readonly tipAlignment?: TipAlignment;
  readonly tipFontSize?: TipFontSizePreset;
  readonly tipFontPtOverride?: number | null;
  readonly keyFontPtOverride?: number | null;
  readonly panelFontPtOverride?: number | null;
  readonly leaderStrokePtOverride?: number | null;
  readonly horizontalTrackHeaders?: boolean;
  readonly tipLabelFormat?: TipLabelFormatConfig | null;
  readonly studyIsolates?: StudyIsolatesConfig | null;
  readonly categoryColorOverrides?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly panelLabel?: string | null;
  readonly compressLongBranches?: boolean;
  readonly referenceTipName?: string | null;
  readonly branchGeometry?: BranchGeometryStyle;
  readonly branchColorMode?: BranchColorMode;
  readonly tipNodeColorBy?: string | null;
  readonly tipNodeShapeBy?: string | null;
  readonly spotlight?: SpotlightFilter | null;
  readonly spotlightTrackLayout?: SpotlightTrackLayout;
  readonly supportDisplayMode?: SupportDisplayMode;
  readonly supportLabelDisplay?: SupportLabelDisplay;
  readonly showCladeWashes?: boolean;
  readonly branchMutationMode?: BranchMutationCalloutMode;
  readonly branchMutationFilter?: BranchMutationFilterMode;
  readonly branchMutationSynapomorphiesOnly?: boolean;
  readonly branchMutationMaxPerBranch?: number;
  readonly pinnedMutationNodeIds?: readonly number[];
  readonly genomeTrackMode?: GenomeTrackMode;
  readonly lollipopPosition?: LollipopPosition;
  readonly customCladeLabels?: Readonly<Record<number, string>>;
  readonly ladderize: 'none' | 'up' | 'down';
  readonly collapsedNodeIds: readonly number[];
  readonly showTipLabels: boolean;
  readonly tipLabelMode?: TipLabelMode;
  readonly bracketColumn?: string | null;
  readonly bracketRule?: BracketGroupingRule;
  readonly bracketMinSize?: number | null;
  readonly showBracketCaption?: boolean;
  readonly focalTipIds?: readonly number[];
  readonly focalCategoryFilter?: FocalCategoryFilter | null;
  readonly showTipLeaderLines?: boolean;
  readonly branchStrokePt?: number | null;
  readonly showHpdBars: boolean;
  readonly showNodeSupports: boolean;
  readonly supportType?: SupportType;
  readonly supportScale?: SupportScale;
  readonly showScaleBar: boolean;
  readonly showLegends: boolean;
  readonly expandLegendRows?: boolean;
  readonly exportIncludeSelections?: boolean;
  readonly supportThreshold: number;
  readonly showSnpTrack: boolean;
  readonly snpTrackMode: SnpTrackMode;
  readonly genomeWindow: readonly [number, number] | null;
  readonly showGenomeMap: boolean;
  readonly showGenomeMutations?: boolean;
  readonly genomeMutationStyle?: GenomeMutationDisplayStyle;
  readonly mutationGeneFilter?: string | null;
  readonly showRecombination: boolean;
  readonly recombinationStyle?: RecombinationDisplayStyle;
  readonly recombinationLabelMode?: RecombinationLabelMode;
  readonly recombinationColorBy?: RecombinationColorBy;
  readonly recombinationColorColumn?: string | null;
  readonly tracks: readonly VphyTrackConfig[];
  readonly colorBranchesBy?: string | null;
  readonly dateColumn?: string | null;
  readonly searchQuery: string;
  readonly selectedNodeId: number | null;
  readonly highlightedTipIds: readonly number[];
  readonly showTemporalPanel: boolean;
  readonly showCladeInspector: boolean;
}

export interface VphyEmbeddedData {
  readonly treeText: string;
  readonly treeFormat: TreeSourceFormat;
  readonly metadataText?: string;
  readonly fastaText?: string;
  readonly gff3Text?: string;
  readonly recombinationText?: string;
}

export interface VphySessionV1 {
  readonly schemaVersion: '1.0.0';
  readonly createdAt: string;
  readonly name: string;
  readonly viewState: VphyViewState;
  readonly embeddedData?: VphyEmbeddedData;
}

export interface VphyJournalSessionMeta {
  readonly profileId: JournalProfileId;
  readonly revision: string;
  readonly stage?: string | null;
  readonly localOverrides?: readonly JournalRuleOverride[];
  readonly savedProfileSpec?: JournalProfileSpec;
}

export interface VphySessionV2 {
  readonly schemaVersion: 2;
  readonly createdAt: string;
  readonly name: string;
  readonly mode: 'self-contained' | 'style-template';
  readonly sourceFingerprint: string | null;
  readonly originalTipIds?: readonly string[];
  readonly topologyOps: readonly VphyTopologyOp[];
  readonly stableAnnotations: VphyStableAnnotations;
  readonly persistentSearchQuery: string;
  readonly sourceCategoryColors?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly journalProfile?: VphyJournalSessionMeta;
  readonly viewState: VphyViewState;
  readonly embeddedData?: VphyEmbeddedData;
}

export type VphySession = VphySessionV1 | VphySessionV2;

