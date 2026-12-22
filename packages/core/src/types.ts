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

export interface MetadataColumn {
  readonly name: string;
  readonly kind: MetadataColumnKind;
  readonly uniqueValues?: readonly string[];
  readonly min?: number;
  readonly max?: number;
  readonly missingCount: number;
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

export interface TempEstPoint {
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

export interface TempEstResult {
  readonly points: readonly TempEstPoint[];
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
  readonly regression: TempEstResult;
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
export type EditorialPresetId =
  | 'editorial-minimal'
  | 'spotlight-focus'
  | 'surveillance-matrix'
  | 'lineage-mutations'
  | 'classic-monograph'
  | 'custom';

export interface SpotlightFilter {
  readonly mode: SpotlightMode;
  readonly column?: string;
  readonly values?: readonly string[];
}

export interface TipLabelFormatConfig {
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

export interface VphyViewState {
  readonly layoutMode: TreeLayoutMode;
  readonly branchUnit?: BranchUnit;
  readonly calendarAnchor?: number | null;
  readonly journalPreset: JournalPresetId;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly autoFitHeight?: boolean;
  readonly editorialPreset?: EditorialPresetId;
  readonly palette?: EditorialPaletteId;
  readonly tipAlignment?: TipAlignment;
  readonly tipFontSize?: TipFontSizePreset;
  readonly tipLabelFormat?: TipLabelFormatConfig | null;
  readonly categoryColorOverrides?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly panelLabel?: string | null;
  readonly compressLongBranches?: boolean;
  readonly referenceTipName?: string | null;
  readonly branchGeometry?: BranchGeometryStyle;
  readonly branchColorMode?: BranchColorMode;
  readonly tipNodeColorBy?: string | null;
  readonly tipNodeShapeBy?: string | null;
  readonly spotlight?: SpotlightFilter | null;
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
  readonly showRecombination: boolean;
  readonly tracks: readonly VphyTrackConfig[];
  readonly colorBranchesBy?: string | null;
  readonly dateColumn?: string | null;
  readonly searchQuery: string;
  readonly selectedNodeId: number | null;
  readonly highlightedTipIds: readonly number[];
  readonly showTempEstPanel: boolean;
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

export interface VphySession {
  readonly schemaVersion: '1.0.0';
  readonly createdAt: string;
  readonly name: string;
  readonly viewState: VphyViewState;
  readonly embeddedData?: VphyEmbeddedData;
}
