/**
 * Frozen Scene Graph IR contracts for @viralphy/scene-graph.
 * Every coordinate is expressed in exact print points (pt: 1 pt = 1/72 in; 1 mm = 72/25.4 pt).
 * Shared verbatim by @viralphy/renderer-canvas and @viralphy/exporter-vector (PDFKit + SVG 1.1).
 */

import type {
  AlignmentData,
  BracketGroupingRule,
  BranchColorMode,
  BranchGeometryStyle,
  BranchMutationCalloutMode,
  BranchMutationFilterMode,
  BranchUnit,
  ContinuousPaletteName,
  EditorialPaletteId,
  FocalCategoryFilter,
  GenomeFeature,
  GenomeMutationDisplayStyle,
  GenomeTrackMode,
  JournalPresetId,
  LollipopPosition,
  MetadataTable,
  MultiPanelConfig,
  MultiPanelOrientation,
  ParsimonyResult,
  PhyloTree,
  RecombinationColorBy,
  RecombinationDisplayStyle,
  RecombinationInterval,
  RecombinationLabelMode,
  ResolvedSupportScale,
  SnpTrackMode,
  SpotlightFilter,
  SpotlightTrackLayout,
  StudyIsolatesConfig,
  SupportDisplayMode,
  SupportLabelDisplay,
  SupportScale,
  SupportType,
  TipAlignment,
  TipFontSizePreset,
  TipLabelFormatConfig,
  TipLabelMode,
  TreeLayoutMode,
  VphyTrackConfig,
} from '@viralphy/core';

export const MM_TO_PT = 72 / 25.4;
export const PT_TO_MM = 25.4 / 72;

export const SCENE_LAYER_NAMES = [
  'background',
  'grid-and-axes',
  'hpd-bars',
  'branches',
  'node-supports',
  'tip-labels',
  'metadata-tracks',
  'snp-highlighter',
  'genome-map',
  'legends',
] as const;

export type SceneLayerName = (typeof SCENE_LAYER_NAMES)[number];

export interface BBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface AnnularSectorSpec {
  readonly cx: number;
  readonly cy: number;
  readonly innerR: number;
  readonly outerR: number;
  readonly startAngle: number;
  readonly endAngle: number;
}

export interface CircularArcSpec {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly startAngle: number;
  readonly endAngle: number;
}

export interface SceneMetadataTag {
  readonly role?:
    | 'background'
    | 'clade-wash'
    | 'inset-highlight'
    | 'inset-connector'
    | 'branch'
    | 'branch-break'
    | 'tip-marker'
    | 'collapsed-clade'
    | 'hpd-bar'
    | 'node-support'
    | 'mutation-pill'
    | 'tip-label'
    | 'clade-bracket'
    | 'callout-line'
    | 'axis-label'
    | 'axis-line'
    | 'panel-label'
    | 'track-cell'
    | 'ring-sector'
    | 'track-header'
    | 'snp-cell'
    | 'genome-orf'
    | 'lollipop-stem'
    | 'lollipop-dot'
    | 'lollipop-label'
    | 'recomb-bar'
    | 'legend-box'
    | 'legend-item'
    | 'scale-bar';
  readonly panelId?: 'A' | 'B';
  readonly nodeIndex?: number;
  readonly tipName?: string;
  readonly column?: string;
  readonly value?: string | number | null;
  readonly genomeSite?: number;
  readonly featureId?: string;
  readonly recombIndex?: number;
  readonly recombEndKind?: '5′' | '3′' | 'point';
  readonly interactive?: boolean;
}

export interface SceneNodeBase {
  readonly id: string;
  readonly bbox: BBox;
  readonly opacity?: number;
  readonly meta?: SceneMetadataTag;
}

export interface SceneLine extends SceneNodeBase {
  readonly kind: 'line';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly stroke: string;
  readonly strokeWidth: number;
  readonly lineCap?: 'butt' | 'round' | 'square';
  readonly dash?: readonly number[];
}

export interface ScenePath extends SceneNodeBase {
  readonly kind: 'path';
  /** SVG path data using absolute M, L, A, Q, C, Z commands in print pt */
  readonly d: string;
  /** Optional native cubic Bezier tuple [x0, y0, c1x, c1y, c2x, c2y, x1, y1] for fast Canvas bezierCurveTo & native PDF `c` emission */
  readonly cubicCurve?: readonly [number, number, number, number, number, number, number, number];
  /** Optional native annular sector spec for exact Canvas `arc` + PDF cubic-Bezier vector emission */
  readonly annularSector?: AnnularSectorSpec;
  /** Optional native circular arc spec for exact Canvas `arc` + PDF cubic-Bezier stroke emission */
  readonly circularArc?: CircularArcSpec;
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly lineCap?: 'butt' | 'round' | 'square';
  readonly lineJoin?: 'miter' | 'round' | 'bevel';
  readonly dash?: readonly number[];
}

export interface SceneRect extends SceneNodeBase {
  readonly kind: 'rect';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rx?: number;
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
}

export interface SceneCircle extends SceneNodeBase {
  readonly kind: 'circle';
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
}

export type FontWeight = 'normal' | 'bold';
export type FontStyle = 'normal' | 'italic';
export type TextAnchor = 'start' | 'middle' | 'end';

export interface SceneText extends SceneNodeBase {
  readonly kind: 'text';
  readonly text: string;
  /** Horizontal anchor x in print pt */
  readonly x: number;
  /** Exact typographic alphabetic baseline y in print pt */
  readonly y: number;
  /** Left edge of the rendered text run (precomputed from fontkit advanceWidth & textAnchor) */
  readonly xStart: number;
  /** Measured width in print pt from fontkit */
  readonly measuredWidth: number;
  /** Font ascender in print pt above baseline */
  readonly ascent: number;
  /** Font descender magnitude in print pt below baseline */
  readonly descent: number;
  readonly fontSize: number;
  readonly fontFamily: 'Arial' | 'Liberation Sans';
  readonly fontWeight: FontWeight;
  readonly fontStyle?: FontStyle;
  readonly fill: string;
  readonly textAnchor: TextAnchor;
  /** Optional rotation in degrees around (x, y) */
  readonly rotationDeg?: number;
}

export interface SceneGroup extends SceneNodeBase {
  readonly kind: 'group';
  readonly clipRect?: BBox;
  readonly children: readonly SceneNode[];
}

export type SceneNode = SceneLine | ScenePath | SceneRect | SceneCircle | SceneText | SceneGroup;

export interface SceneLayer {
  readonly name: SceneLayerName;
  readonly nodes: readonly SceneNode[];
}

export interface TipRowCoordinate {
  readonly nodeIndex: number;
  readonly tipName: string;
  readonly x: number;
  readonly y: number;
  readonly yTop?: number;
  readonly yBottom?: number;
  readonly angleRad?: number;
  readonly rowHeight: number;
  readonly labelVisible: boolean;
  readonly isCollapsedClade?: boolean;
  readonly collapsedTipCount?: number;
}

export interface TrackRowGeometry {
  readonly column: string;
  readonly nodeIndex: number;
  readonly tipName: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly centerY: number;
}

export interface SceneRegions {
  readonly page: BBox;
  readonly content: BBox;
  readonly tree: BBox;
  readonly tipLabels: BBox;
  readonly brackets: BBox | null;
  readonly metadataTracks: BBox | null;
  readonly snpHighlighter: BBox | null;
  readonly genomeMap: BBox | null;
  readonly legend: BBox | null;
}

export type ResolvedTipLabelMode = Exclude<TipLabelMode, 'auto'>;

export interface CladeBracketSpan {
  readonly label: string;
  readonly count: number;
  readonly startRow: number;
  readonly endRow: number;
  readonly displayText: string;
  /** Optional muted narrative/epidemiological subtext (e.g. "n = 37 · NSW / QLD / NT") */
  readonly subtext?: string;
  /** Internal node index when grouped by 'monophyletic' rule or custom clade callout */
  readonly nodeIndex?: number;
  /** Optional custom accent color */
  readonly color?: string;
}

export interface BracketSummary {
  readonly rule: BracketGroupingRule;
  readonly column: string;
  readonly bracketCount: number;
  readonly totalMatchingBrackets: number;
  readonly coveredTips: number;
  readonly totalTips: number;
  readonly minSize: number;
  readonly captionText: string;
}

export interface CladeWashSummary {
  readonly source: 'custom' | 'brackets' | 'auto-monophyletic';
  readonly column: string | null;
  readonly count: number;
}

export interface LegendOverflowItem {
  readonly title: string;
  readonly column?: string;
  readonly totalItems: number;
  readonly shownItems: number;
  readonly hiddenItems: number;
  readonly reason: 'item-cap' | 'row-cap';
}

export interface SpotlightCalloutCell {
  readonly column: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly centerY: number;
  readonly fill: string;
  readonly value: string | number | null;
  readonly isMissing: boolean;
  readonly isMixedCollapsed?: boolean;
}

export interface SpotlightCalloutRecord {
  readonly tipId: string;
  readonly nodeIndex: number;
  readonly displayLabel: string;
  readonly sourceY: number;
  readonly labelY: number;
  readonly labelCenterY: number;
  readonly trackIds: readonly string[];
  readonly anchorX: number;
  readonly labelX: number;
  readonly isStudyIsolate: boolean;
  readonly isCollapsedClade?: boolean;
  readonly tipMarkerShape?: string | null;
  readonly tipMarkerFill?: string | null;
  readonly tipMarkerMissing?: boolean;
  readonly cells: readonly SpotlightCalloutCell[];
}

export interface FitFeasibilityReport {
  readonly feasible: boolean;
  readonly activeTipCount: number;
  readonly tipFontPt: number;
  readonly rowBudgetMm: number;
  readonly availableTreeHeightMm: number;
  readonly minRequiredPageHeightMm: number;
  readonly message: string | null;
}

export type SceneTextSemanticRole =
  | 'tip'
  | 'key'
  | 'axis'
  | 'annotation'
  | 'support'
  | 'trackHeader'
  | 'panelId';

export interface TextRoleSizeSummary {
  readonly role: SceneTextSemanticRole;
  readonly minPt: number;
  readonly maxPt: number;
  readonly count: number;
  readonly rotatedCount: number;
}

export type SceneStrokeClass = 'branch' | 'leader' | 'axis' | 'bracket' | 'key-border' | 'other';

export interface StrokeClassWidthSummary {
  readonly strokeClass: SceneStrokeClass;
  readonly minPt: number;
  readonly maxPt: number;
  readonly count: number;
}

export interface PanelIdMetrics {
  readonly text: string;
  readonly fontSizePt: number;
  readonly fontWeight: FontWeight;
  readonly fontStyle: FontStyle;
  readonly isLowercase: boolean;
  readonly isUppercase: boolean;
}

export interface InsetSuggestionReport {
  readonly suggested: boolean;
  readonly crowdingRatio: number;
  readonly threshold: number;
  readonly focalTipCount: number;
  readonly measuredLabelHeightPt: number;
  readonly availableSpanPt: number;
  readonly recommendedCladeTipIds: readonly string[];
  readonly focalLabel: string | null;
  readonly message: string | null;
}

export interface MultiPanelSlotSummary {
  readonly label: string;
  readonly boxPt: BBox;
  readonly tipCount: number;
  readonly scaleBarLengthValue: number | null;
  readonly branchPtPerUnit: number | null;
}

export interface MultiPanelSceneMeta {
  readonly orientation: MultiPanelOrientation;
  readonly splitRatio: number;
  readonly panelA: MultiPanelSlotSummary;
  readonly panelB: MultiPanelSlotSummary & {
    readonly isMonophyleticClade: boolean;
    readonly containsInterveningTips: boolean;
    readonly cladeTipIds: readonly string[];
  };
  readonly hasIndependentScaleBars: boolean;
  readonly isScatteredFocal: boolean;
  readonly overviewHighlightRegionCount: number;
  readonly focalLabel: string | null;
}

export interface SceneGraph {
  readonly version: '1.0.0';
  readonly widthPt: number;
  readonly heightPt: number;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly marginsPt: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly layoutMode: TreeLayoutMode;
  readonly palette: EditorialPaletteId;
  readonly tipAlignment: TipAlignment;
  readonly tipFontSize: TipFontSizePreset;
  readonly effectiveTipFontPt: number;
  readonly branchGeometry: BranchGeometryStyle;
  readonly branchColorMode: BranchColorMode;
  readonly supportDisplayMode: SupportDisplayMode;
  readonly branchMutationMode: BranchMutationCalloutMode;
  readonly genomeTrackMode: GenomeTrackMode;
  readonly circularRingCount: number;
  readonly spotlightActive: boolean;
  readonly spotlightCount: number;
  readonly spotlightTrackLayout: SpotlightTrackLayout;
  readonly spotlightCallouts: readonly SpotlightCalloutRecord[];
  readonly fitFeasibility: FitFeasibilityReport;
  readonly insetSuggestion?: InsetSuggestionReport | null;
  readonly multiPanel?: MultiPanelSceneMeta | null;
  readonly scaleBarLengthValue: number | null;
  readonly hasMissingRenderedValues: boolean;
  readonly studyIsolateCount: number;
  readonly textRoleSizes: readonly TextRoleSizeSummary[];
  readonly strokeClassWidths: readonly StrokeClassWidthSummary[];
  readonly panelIdMetrics: PanelIdMetrics | null;
  readonly allPanelIdMetrics?: readonly PanelIdMetrics[];
  readonly inkBoundsPt: BBox;
  readonly effectiveBranchUnit: BranchUnit;
  readonly effectiveSupportType: SupportType;
  readonly effectiveSupportScale: ResolvedSupportScale;
  readonly journalPreset: JournalPresetId;
  readonly resolvedTipLabelMode: ResolvedTipLabelMode;
  readonly effectiveBranchStrokePt: number;
  readonly truncatedBranchCount: number;
  readonly panelLabel: string | null;
  readonly bracketSummary: BracketSummary | null;
  readonly cladeWashSummary: CladeWashSummary | null;
  readonly legendOverflow: readonly LegendOverflowItem[];
  readonly layers: readonly SceneLayer[];
  readonly tipRows: readonly TipRowCoordinate[];
  readonly trackRows: readonly TrackRowGeometry[];
  readonly regions: SceneRegions;
  readonly visibleTipLabelTexts: readonly string[];
  readonly visibleCladeBracketTexts: readonly string[];
  readonly visibleAxisTexts: readonly string[];
  readonly visibleTrackHeaderTexts: readonly string[];
  readonly visibleLegendTexts: readonly string[];
  readonly visibleMutationPillTexts: readonly string[];
  readonly visibleLollipopTexts: readonly string[];
  /** Per-gene mutation counts across all qualifying strip mutations (for UI gene-summary chips) */
  readonly geneMutationCounts?: readonly { readonly gene: string; readonly count: number }[];
  readonly totalQualifyingStripMutations?: number;
  readonly displayedStripMutations?: number;
  /** Honest diagnostics for donor/recombinant/major-parent category color matching */
  readonly recombinationColorSummary?: RecombinationColorSummary | null;
  readonly stats: {
    readonly totalNodes: number;
    readonly renderedTips: number;
    readonly visibleTipLabels: number;
    readonly totalFocalCandidates: number;
    readonly collapsedClades: number;
    readonly primitiveCount: number;
    readonly mutationPillCount: number;
    readonly lollipopMutationCount: number;
  };
}

export interface RecombinationColorSummary {
  readonly colorBy: RecombinationColorBy;
  readonly resolvedColumn: string | null;
  readonly matchedCount: number;
  readonly proxyCount: number;
  readonly unknownCount: number;
  readonly ambiguousCount: number;
  readonly unmatchedCount: number;
  readonly totalCount: number;
}

export interface JournalPresetSpec {
  readonly id: JournalPresetId;
  readonly label: string;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly baseFontSizePt: number;
  readonly titleFontSizePt: number;
  readonly axisFontSizePt: number;
  readonly branchStrokePt: number;
}

export interface LayoutInput {
  readonly tree: PhyloTree;
  readonly metadata?: MetadataTable | null;
  readonly alignment?: AlignmentData | null;
  readonly features?: readonly GenomeFeature[];
  readonly recombination?: readonly RecombinationInterval[];
  readonly parsimony?: ParsimonyResult | null;
  readonly layoutMode: TreeLayoutMode;
  readonly branchUnit?: BranchUnit;
  readonly branchUnitConfirmed?: boolean;
  readonly calendarAnchor?: number | null;
  readonly journalPreset: JournalPresetId;
  readonly widthMm?: number;
  readonly heightMm?: number;
  readonly autoFitHeight?: boolean;
  readonly allowLargeAutoFit?: boolean;
  readonly customMarginsPt?: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  } | null;
  readonly multiPanel?: MultiPanelConfig | null;
  readonly journalPanelLetterStyle?: 'lowercase' | 'uppercase' | null;
  readonly insetSuggestionThreshold?: number;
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
  /** Deterministic category colors locked from the full source dataset so focus/prune never recolours categories */
  readonly lockedCategoryColors?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly categoryColorOverrides?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly panelLabel?: string | null;
  readonly compressLongBranches?: boolean;
  readonly referenceTipName?: string | null;
  readonly branchGeometry?: BranchGeometryStyle;
  readonly branchColorMode?: BranchColorMode;
  readonly tipNodeColorBy?: string | null;
  readonly tipNodeShapeBy?: string | null;
  readonly spotlight?: SpotlightFilter | null;
  readonly spotlightTipIds?: ReadonlySet<number>;
  readonly spotlightTrackLayout?: SpotlightTrackLayout;
  readonly supportDisplayMode?: SupportDisplayMode;
  readonly supportLabelDisplay?: SupportLabelDisplay;
  readonly showCladeWashes?: boolean;
  readonly branchMutationMode?: BranchMutationCalloutMode;
  readonly branchMutationFilter?: BranchMutationFilterMode;
  readonly branchMutationSynapomorphiesOnly?: boolean;
  readonly branchMutationMaxPerBranch?: number;
  readonly pinnedMutationNodeIds?: ReadonlySet<number>;
  readonly genomeTrackMode?: GenomeTrackMode;
  readonly lollipopPosition?: LollipopPosition;
  readonly customCladeLabels?: Readonly<Record<number, string>>;
  readonly collapsedNodeIds?: ReadonlySet<number>;
  readonly showTipLabels?: boolean;
  readonly tipLabelMode?: TipLabelMode;
  readonly bracketColumn?: string | null;
  readonly bracketRule?: BracketGroupingRule;
  readonly bracketMinSize?: number | null;
  readonly showBracketCaption?: boolean;
  readonly focalTipIds?: ReadonlySet<number>;
  readonly focalCategoryFilter?: FocalCategoryFilter | null;
  readonly showTipLeaderLines?: boolean;
  readonly branchStrokePt?: number | null;
  readonly showHpdBars?: boolean;
  readonly showNodeSupports?: boolean;
  readonly supportType?: SupportType;
  readonly supportScale?: SupportScale;
  readonly supportThreshold?: number;
  readonly showScaleBar?: boolean;
  readonly showLegends?: boolean;
  readonly expandLegendRows?: boolean;
  readonly showSelectionLegend?: boolean;
  readonly tracks?: readonly VphyTrackConfig[];
  readonly defaultContinuousPalette?: ContinuousPaletteName;
  readonly showSnpTrack?: boolean;
  readonly snpTrackMode?: SnpTrackMode;
  readonly genomeWindow?: readonly [number, number] | null;
  readonly showGenomeMap?: boolean;
  readonly showGenomeMutations?: boolean;
  readonly genomeMutationStyle?: GenomeMutationDisplayStyle;
  readonly mutationGeneFilter?: string | null;
  readonly showRecombination?: boolean;
  readonly recombinationStyle?: RecombinationDisplayStyle;
  readonly recombinationLabelMode?: RecombinationLabelMode;
  readonly recombinationColorBy?: RecombinationColorBy;
  readonly recombinationColorColumn?: string | null;
  readonly colorBranchesBy?: string | null;
  readonly selectedNodeId?: number | null;
  readonly highlightedTipIds?: ReadonlySet<number>;
  readonly searchMatchedTipIds?: ReadonlySet<number>;
  readonly dateByTipName?: Readonly<Record<string, number>>;
}

export type Point2D = readonly [number, number];

export interface DebugTextBox {
  readonly id: string;
  readonly text: string;
  readonly nodeIndex?: number;
  readonly tipId?: string;
  readonly column?: string;
  readonly fontSize?: number;
  readonly fontWeight?: FontWeight;
  readonly fontStyle?: FontStyle;
  readonly bbox: BBox;
  readonly rotationDeg?: number;
  readonly obb: readonly [Point2D, Point2D, Point2D, Point2D];
}

export interface DebugSceneSnapshot {
  readonly widthPt: number;
  readonly heightPt: number;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly journalPreset: JournalPresetId;
  readonly layoutMode: TreeLayoutMode;
  readonly palette: EditorialPaletteId;
  readonly tipAlignment: TipAlignment;
  readonly tipFontSize: TipFontSizePreset;
  readonly effectiveTipFontPt: number;
  readonly branchGeometry: BranchGeometryStyle;
  readonly branchColorMode: BranchColorMode;
  readonly supportDisplayMode: SupportDisplayMode;
  readonly branchMutationMode: BranchMutationCalloutMode;
  readonly genomeTrackMode: GenomeTrackMode;
  readonly circularRingCount: number;
  readonly ringSectorCount: number;
  readonly spotlightActive: boolean;
  readonly spotlightCount: number;
  readonly spotlightTrackLayout: SpotlightTrackLayout;
  readonly spotlightCallouts: readonly SpotlightCalloutRecord[];
  readonly fitFeasibility: FitFeasibilityReport;
  readonly insetSuggestion?: InsetSuggestionReport | null;
  readonly multiPanel?: MultiPanelSceneMeta | null;
  readonly scaleBarLengthValue: number | null;
  readonly hasMissingRenderedValues: boolean;
  readonly studyIsolateCount: number;
  readonly textRoleSizes: readonly TextRoleSizeSummary[];
  readonly strokeClassWidths: readonly StrokeClassWidthSummary[];
  readonly panelIdMetrics: PanelIdMetrics | null;
  readonly allPanelIdMetrics?: readonly PanelIdMetrics[];
  readonly inkBoundsPt: BBox;
  readonly totalFocalCandidates: number;
  readonly effectiveBranchUnit: BranchUnit;
  readonly effectiveSupportType: SupportType;
  readonly effectiveSupportScale: ResolvedSupportScale;
  readonly resolvedTipLabelMode: ResolvedTipLabelMode;
  readonly effectiveBranchStrokePt: number;
  readonly truncatedBranchCount: number;
  readonly panelLabel: string | null;
  readonly bracketSummary: BracketSummary | null;
  readonly cladeWashSummary: CladeWashSummary | null;
  readonly legendOverflow: readonly LegendOverflowItem[];
  readonly regions: SceneRegions;
  readonly tipLabelBoxes: readonly DebugTextBox[];
  readonly trackHeaderBoxes: readonly DebugTextBox[];
  readonly mutationPillBoxes: readonly DebugTextBox[];
  readonly lollipopLabelBoxes: readonly DebugTextBox[];
  readonly bracketBoxes: readonly { readonly id: string; readonly kind: SceneNode['kind']; readonly bbox: BBox }[];
  readonly tipMarkerBoxes: readonly { readonly id: string; readonly nodeIndex?: number; readonly bbox: BBox }[];
  readonly hpdBoxes: readonly { readonly id: string; readonly nodeIndex?: number; readonly bbox: BBox }[];
  readonly legendBoxes: readonly { readonly id: string; readonly bbox: BBox }[];
  readonly treeAndTrackBoxes: readonly { readonly id: string; readonly layer: SceneLayerName; readonly bbox: BBox }[];
  readonly tipRows: readonly TipRowCoordinate[];
  readonly trackRows: readonly TrackRowGeometry[];
  readonly visibleTipLabelTexts: readonly string[];
  readonly visibleCladeBracketTexts: readonly string[];
  readonly visibleAxisTexts: readonly string[];
  readonly visibleTrackHeaderTexts: readonly string[];
  readonly visibleLegendTexts: readonly string[];
  readonly visibleMutationPillTexts: readonly string[];
  readonly visibleLollipopTexts: readonly string[];
}
