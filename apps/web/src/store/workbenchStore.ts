/**
 * Zustand state store for the viralphy workbench.
 * Orchestrates Web Worker compute, hot-reloadable metadata, SceneGraph rebuilds,
 * synchronized Temporal & Clade Inspector views, and .vphy / PDF / SVG / PNG exports.
 */

import { create } from 'zustand';
import {
  analyzeFocalTipSelection,
  buildPrivacySafeTechReport,
  compareJournalProfileSpecs,
  computeScopedCounts,
  createStyleTemplateVphy,
  createVphySessionV2,
  estimateEmbeddedDataSummary,
  extractStableAnnotations,
  generateAltText,
  generateStructuredCaption,
  getDescendantTipIds,
  getJournalProfile,
  getOriginalTipIds,
  inferBranchUnit,
  isVphySessionV2,
  JOURNAL_REGISTRY_REVISION,
  parseVphySession,
  replayTopologyOps,
  resolveStableAnnotations,
  resolveTipDates,
  serializeVphySession,
  shouldAutoEnableMetadataColumn,
  validateSearchRegex,
  VIRALPHY_BUILD_ID,
  type AlignmentAlphabet,
  type AlignmentData,
  type BranchColorMode,
  type BranchGeometryStyle,
  type BranchMutationCalloutMode,
  type BranchMutationFilterMode,
  type BranchUnit,
  type ContinuousPaletteName,
  type EditorialPaletteId,
  type EditorialPresetId,
  type EmbeddedDataDisclosureSummary,
  type ExportPackagingConfig,
  type FigureCaptionInput,
  type GenomeFeature,
  type GenomeMutationDisplayStyle,
  type GenomeTrackMode,
  type JournalPresetId,
  type JournalProfileDiffItem,
  type JournalProfileId,
  type JournalRuleOverride,
  type LollipopPosition,
  type MetadataTable,
  type MultiPanelConfig,
  type MultiPanelOrientation,
  type ParsimonyResult,
  type PhyloTree,
  type ProofingMode,
  type RecombinationColorBy,
  type RecombinationDisplayStyle,
  type RecombinationInterval,
  type RecombinationLabelMode,
  type RootOptimizationObjective,
  type ScienceLayoutSourceId,
  type ScopedViewCounts,
  type SnpTrackMode,
  type SpotlightTrackLayout,
  type StructuredCaptionResult,
  type StudyIsolatesConfig,
  type SupportDisplayMode,
  type SupportScale,
  type SupportType,
  type TemporalResult,
  type TiffColorMode,
  type TiffCompressionMode,
  type TipAlignment,
  type TipFontSizePreset,
  type TipLabelFormatConfig,
  type TreeLayoutMode,
  type TreeSearchMatch,
  type TreeSourceFormat,
  type VphyJournalSessionMeta,
  type VphyTopologyOp,
  type VphyTrackConfig,
  type VphyViewState,
} from '@viralphy/core';
import {
  buildCategoryColorMap,
  buildSceneGraph,
  buildSeparatePanels,
  buildSourceCategoryColorMap,
  buildSupplementaryAtlas,
  evaluateJournalPreflight,
  extractDebugSceneSnapshot,
  isBinaryFlagColumn,
  JOURNAL_PRESETS,
  pickDefaultInsetClade,
  type DebugSceneSnapshot,
  type JournalPreflightReport,
  type LayoutInput,
  type PreflightQuickActionId,
  type RasterExportMetrics,
  type RecombinationColorSummary,
  type SceneGraph,
} from '@viralphy/scene-graph';
import { createCanvasStripRasterizer, renderSceneExactPage } from '@viralphy/renderer-canvas';
import {
  buildPublicationFilenames,
  computePhysicalPixelDimensions,
  createZipArchive,
  exportSceneToPdf,
  exportSceneToPngBytes,
  exportSceneToSvg,
  exportSceneToTiff,
  type TiffExportProgress,
  type ZipArchiveEntry,
} from '@viralphy/exporter-vector';
import { phyloWorker } from '../worker/client.js';
import { getBuiltInDemos, type BuiltInDemoDataset } from '../demos/datasets.js';
import { detectDroppedFileKind, triggerBlobDownload } from '../utils/files.js';

export type ClickActionMode = 'inspect' | 'reroot';
export type ViewportFitMode = 'fit-page' | 'fit-width' | 'actual-100' | 'custom';

export interface WorkbenchMetrics {
  readonly lastWorkerParseMs: number;
  readonly lastLayoutMs: number;
  readonly lastOpLabel: string;
}

interface RawDatasetTexts {
  treeText: string;
  treeFormat: TreeSourceFormat;
  metadataText?: string;
  fastaText?: string;
  gff3Text?: string;
  recombinationText?: string;
}

export interface FullTreeSnapshot {
  readonly tree: PhyloTree;
  readonly collapsedNodeIds: readonly number[];
  readonly pinnedMutationNodeIds: readonly number[];
  readonly customCladeLabels: Readonly<Record<number, string>>;
  readonly branchUnit: BranchUnit;
  readonly calendarAnchor: number | null;
  readonly topologyOps: readonly VphyTopologyOp[];
}

interface RootHistoryEntry extends FullTreeSnapshot {
  readonly label: string;
  readonly previousFullTreeSnapshot?: FullTreeSnapshot | null;
}

export interface PendingJournalPreview {
  readonly profileId: JournalProfileId;
  readonly previousProfileId: JournalProfileId;
}

export interface WorkbenchState {
  datasetName: string;
  activeDemoId: BuiltInDemoDataset['id'] | null;
  busy: boolean;
  busyMessage: string;
  error: string | null;
  toast: string | null;

  /** Monotonically increasing committed view revision guarding UI & async worker replies */
  viewRevision: number;
  /** Original full tree as imported (authority for source counts & .vphy v2 replay) */
  sourceTree: PhyloTree | null;
  /** Ordered persistent topology edit & focus stack */
  topologyOps: readonly VphyTopologyOp[];
  /** Deterministic (field, categoryValue) colours locked from full source metadata */
  sourceCategoryColors: Readonly<Record<string, Readonly<Record<string, string>>>>;

  tree: PhyloTree | null;
  metadata: MetadataTable | null;
  alignment: AlignmentData | null;
  features: readonly GenomeFeature[];
  recombination: readonly RecombinationInterval[];
  temporal: TemporalResult | null;
  parsimony: ParsimonyResult | null;
  searchMatches: readonly TreeSearchMatch[];
  searchRegexError: string | null;
  dateByTipName: Record<string, number>;
  scene: SceneGraph | null;

  /** Explicit four-scope counts synchronized to viewRevision */
  scopedCounts: ScopedViewCounts;
  /** Live final-size Journal Profile Preflight report */
  preflightReport: JournalPreflightReport | null;
  /** Compact journal suggestion preview awaiting Apply / Keep / Undo */
  pendingJournalPreview: PendingJournalPreview | null;
  /** Remembered custom dimensions under Generic so returning from a journal restores them */
  genericCustomDimensions: { journalPreset: JournalPresetId; widthMm: number; heightMm: number } | null;
  /** Presentation snapshot for 1-click Undo profile change */
  journalUndoSnapshot: Partial<VphyViewState> | null;
  /** Saved journal snapshot when a .vphy was created under an older registry revision */
  savedSessionJournalMeta: VphyJournalSessionMeta | null;
  /** Unresolved clades/annotations reported honestly on .vphy fallback */
  vphyRestoreWarnings: readonly string[];
  /** Last exported PDF byte size (if exported in this session) for file-size preflight checks */
  lastExportPdfBytes: number | null;
  /** Last exported raster metrics (TIFF/PNG) for live pixel-bound & file-size preflight checks */
  lastExportRasterMetrics: RasterExportMetrics | null;
  /** Non-destructive interactive canvas colour-vision / greyscale proofing mode */
  proofingMode: ProofingMode;
  /** Dismiss state for Automatic Overview+Inset suggestion pill */
  insetSuggestionDismissed: boolean;
  /** Live strip-based TIFF export progress (null when idle) */
  tiffExportProgress: TiffExportProgress | null;
  /** True once user or inferred metadata confirmed branch units */
  branchUnitConfirmed: boolean;

  rawTexts: RawDatasetTexts | null;
  fullTreeSnapshot: FullTreeSnapshot | null;
  rootHistory: readonly RootHistoryEntry[];
  embedDataInVphy: boolean;
  viewState: VphyViewState;
  clickMode: ClickActionMode;
  viewportFitMode: ViewportFitMode;
  cameraResetNonce: number;
  metrics: WorkbenchMetrics;

  // Actions
  loadDemo: (demoId: BuiltInDemoDataset['id']) => Promise<void>;
  ingestFiles: (files: Array<{ name: string; text: string }>) => Promise<void>;
  updateViewState: (patch: Partial<VphyViewState>) => void;
  setPalette: (palette: EditorialPaletteId) => void;
  applyEditorialPreset: (preset: Exclude<EditorialPresetId, 'custom'>) => void;
  clearSelections: () => void;
  setViewportFitMode: (mode: ViewportFitMode) => void;
  setProofingMode: (mode: ProofingMode) => void;
  dismissInsetSuggestion: () => void;
  enableOverviewInset: (options?: {
    cladeTipIds?: readonly string[];
    focalLabel?: string | null;
    overviewHighlightTipIds?: readonly string[];
    orientation?: MultiPanelOrientation;
  }) => void;
  disableOverviewInset: () => void;
  updateMultiPanel: (patch: Partial<MultiPanelConfig>) => void;
  setInsetCladeFromNode: (nodeId: number) => void;
  setJournalPreset: (preset: JournalPresetId) => void;
  selectJournalProfile: (profileId: JournalProfileId) => void;
  applyJournalSuggestedSizes: () => void;
  keepJournalSettings: () => void;
  undoJournalProfileChange: () => void;
  setJournalStage: (stageId: string | null) => void;
  setJournalLayoutSource: (sourceId: ScienceLayoutSourceId | null) => void;
  setExportPackaging: (patch: Partial<ExportPackagingConfig>) => void;
  setJournalRuleOverride: (override: JournalRuleOverride) => void;
  removeJournalRuleOverride: (ruleId: string) => void;
  getSavedJournalDiffs: () => readonly JournalProfileDiffItem[];
  updateSavedJournalRulesToLatest: () => void;
  runPreflightQuickAction: (actionId: PreflightQuickActionId) => void;
  dismissVphyWarnings: () => void;
  setLayoutMode: (mode: TreeLayoutMode) => void;
  toggleTrackVisibility: (column: string) => void;
  toggleTrackLegend: (column: string) => void;
  setTrackPalette: (column: string, palette: ContinuousPaletteName) => void;
  reorderTrack: (column: string, direction: 'up' | 'down') => void;
  setCategoryColorOverride: (column: string, value: string, color: string | null) => void;
  resetCategoryColorOverrides: (column?: string) => void;
  setReferenceTipName: (tipName: string | null) => Promise<void>;
  setSearchQuery: (query: string) => Promise<void>;
  setClickMode: (mode: ClickActionMode) => void;
  selectNode: (nodeId: number | null, openInspector?: boolean) => void;
  setHighlightedTips: (tipIds: number[]) => void;
  toggleCollapseNode: (nodeId: number) => void;
  expandAllClades: () => void;
  togglePinFocalTip: (nodeId: number) => void;
  pinTransientSpotlightSamples: () => void;
  togglePinStudyIsolate: (tipId: string) => void;
  clearFocalTips: () => void;
  togglePinMutationBranch: (nodeId: number) => void;
  setCustomCladeLabel: (nodeId: number, label: string) => void;
  setEmbedDataInVphy: (embed: boolean) => void;
  getStructuredCaption: () => StructuredCaptionResult;
  getGeneratedCaption: () => string;
  getGeneratedAltText: () => string;
  copyFigureCaption: () => Promise<string>;
  copyAltText: () => Promise<string>;
  copyTechReport: () => Promise<string>;
  getVphyDataScopeSummary: () => EmbeddedDataDisclosureSummary & {
    readonly isSubset: boolean;
    readonly activeTips: number;
    readonly sourceTips: number;
  };
  runMidpointRoot: () => Promise<void>;
  runRerootAtBranch: (childNodeIndex: number, fraction?: number) => Promise<void>;
  extractCladeSubtree: (nodeId: number) => Promise<void>;
  returnToFullTree: () => Promise<void>;
  pruneTipNodes: (tipIds: readonly number[], reasonLabel?: string) => Promise<void>;
  undoReroot: () => Promise<void>;
  runLadderize: (direction: 'up' | 'down') => Promise<void>;
  runBestFitRoot: (objective: RootOptimizationObjective) => Promise<void>;
  setDateColumn: (column: string | null) => Promise<void>;
  zoomGenomeWindow: (window: readonly [number, number] | null) => void;
  exportPdf: () => Promise<void>;
  exportSvg: () => void;
  exportPng: (dpi?: number) => Promise<void>;
  exportTiff: (options?: {
    dpi?: number;
    colorMode?: TiffColorMode;
    compression?: TiffCompressionMode;
  }) => Promise<void>;
  cancelTiffExport: () => void;
  exportSupplementaryAtlas: () => Promise<void>;
  exportTreeFile: (format: 'newick' | 'nexus') => Promise<void>;
  saveSessionVphy: (embedData?: boolean) => void;
  saveStyleTemplateVphy: () => void;
  clearError: () => void;
}

const DEFAULT_VIEW_STATE: VphyViewState = {
  layoutMode: 'rectangular',
  journalPreset: 'double-column',
  journalProfileId: 'generic',
  journalStage: null,
  journalLayoutSource: null,
  journalRuleOverrides: [],
  emboCaptionLinesOverride: null,
  emboCaptionHeightMmOverride: null,
  multiPanel: null,
  exportPackaging: { mode: 'composite', figureNumber: 1 },
  tiffDpi: 300,
  tiffColorMode: 'rgb',
  widthMm: 174,
  heightMm: 125,
  autoFitHeight: false,
  editorialPreset: 'surveillance-matrix',
  palette: 'nature-editorial',
  tipAlignment: 'aligned',
  tipFontSize: 'auto',
  tipFontPtOverride: null,
  keyFontPtOverride: null,
  panelFontPtOverride: null,
  leaderStrokePtOverride: null,
  horizontalTrackHeaders: false,
  tipLabelFormat: null,
  studyIsolates: { mode: 'off' },
  categoryColorOverrides: {},
  panelLabel: null,
  compressLongBranches: false,
  referenceTipName: null,
  branchGeometry: 'orthogonal',
  branchColorMode: 'clade-consensus',
  tipNodeColorBy: null,
  tipNodeShapeBy: null,
  spotlight: null,
  spotlightTrackLayout: 'callout-cells',
  supportDisplayMode: 'node-dots',
  supportLabelDisplay: 'off',
  showCladeWashes: false,
  branchMutationMode: 'off',
  branchMutationFilter: 'nonsyn-aa',
  branchMutationSynapomorphiesOnly: true,
  branchMutationMaxPerBranch: 3,
  pinnedMutationNodeIds: [],
  genomeTrackMode: 'off',
  lollipopPosition: 'top',
  customCladeLabels: {},
  tipLabelMode: 'auto',
  bracketColumn: null,
  bracketRule: 'monophyletic',
  bracketMinSize: null,
  showBracketCaption: false,
  focalTipIds: [],
  focalCategoryFilter: null,
  showTipLeaderLines: true,
  branchStrokePt: null,
  branchUnit: 'unknown',
  calendarAnchor: null,
  supportType: 'support',
  supportScale: 'auto',
  expandLegendRows: false,
  exportIncludeSelections: false,
  ladderize: 'none',
  collapsedNodeIds: [],
  showTipLabels: true,
  showHpdBars: true,
  showNodeSupports: true,
  showScaleBar: true,
  showLegends: true,
  supportThreshold: 0.7,
  showSnpTrack: false,
  snpTrackMode: 'nt',
  genomeWindow: null,
  showGenomeMap: false,
  showGenomeMutations: false,
  genomeMutationStyle: 'lollipops',
  mutationGeneFilter: null,
  showRecombination: false,
  recombinationStyle: 'intervals',
  recombinationLabelMode: 'auto',
  recombinationColorBy: 'fixed',
  recombinationColorColumn: null,
  tracks: [],
  colorBranchesBy: null,
  dateColumn: null,
  searchQuery: '',
  selectedNodeId: null,
  highlightedTipIds: [],
  showTemporalPanel: false,
  showCladeInspector: false,
};

const EMPTY_SCOPED_COUNTS: ScopedViewCounts = computeScopedCounts({
  sourceTree: null,
  activeTree: null,
  metadata: null,
  dateByTipName: {},
  searchQuery: '',
  searchMatches: [],
  exportStats: { renderedTips: 0, visibleTipLabels: 0, includeSelections: false },
});

const PRESET_STYLE_KEYS: ReadonlyArray<keyof VphyViewState> = [
  'palette',
  'tipAlignment',
  'branchGeometry',
  'branchColorMode',
  'tipNodeColorBy',
  'tipNodeShapeBy',
  'spotlight',
  'supportDisplayMode',
  'branchMutationMode',
  'genomeTrackMode',
];

function mergeTracksPreservingColors(
  existing: readonly VphyTrackConfig[],
  metadata: MetadataTable | null,
  defaults?: readonly VphyTrackConfig[],
  paletteId: EditorialPaletteId = 'nature-editorial',
  resetCategoryColors = false
): VphyTrackConfig[] {
  if (!metadata) return [];
  const existingByCol = new Map<string, VphyTrackConfig>();
  for (const t of existing) existingByCol.set(t.column, t);
  const defaultByCol = new Map<string, VphyTrackConfig>();
  if (defaults) {
    for (const d of defaults) defaultByCol.set(d.column, d);
  }

  const out: VphyTrackConfig[] = [];
  let autoEnabledCount = 0;
  let catPaletteIdx = 0;

  for (const col of metadata.columns) {
    if (col.kind !== 'categorical' && col.kind !== 'continuous') continue;
    const prev = existingByCol.get(col.name);
    const def = defaultByCol.get(col.name);
    const isBinary =
      col.kind === 'categorical' && isBinaryFlagColumn(col.name, col.uniqueValues ?? []);
    const paletteSetIdx = col.kind === 'categorical' && !isBinary ? catPaletteIdx++ : 0;

    if (prev) {
      // Hot-reload preservation: keep visibility, hideLegend, palette, and existing category color map intact
      // unless an explicit palette switch requests regenerating category colors!
      const mergedColors =
        col.kind === 'categorical'
          ? buildCategoryColorMap(
              col.uniqueValues ?? [],
              resetCategoryColors ? undefined : prev.categoryColors,
              paletteSetIdx,
              col.name,
              paletteId
            )
          : undefined;
      const contPal: ContinuousPaletteName | undefined =
        col.kind === 'continuous'
          ? resetCategoryColors && paletteId === 'viridis-soft'
            ? 'ViridisSoft'
            : (prev.palette ?? 'Blues')
          : undefined;
      out.push({
        column: col.name,
        visible: prev.visible,
        kind: col.kind,
        palette: contPal,
        categoryColors: mergedColors,
        hideLegend: prev.hideLegend,
      });
    } else if (def) {
      out.push({
        column: col.name,
        visible: def.visible,
        kind: col.kind,
        palette: def.palette ?? (col.kind === 'continuous' ? 'Blues' : undefined),
        categoryColors:
          col.kind === 'categorical'
            ? buildCategoryColorMap(col.uniqueValues ?? [], def.categoryColors, paletteSetIdx, col.name, paletteId)
            : undefined,
        hideLegend: def.hideLegend,
      });
    } else {
      // High-cardinality metadata guard: auto-skip categorical columns with > 12 unique values on initial load
      const allowAuto = shouldAutoEnableMetadataColumn(col);
      const visible = defaults ? false : allowAuto && autoEnabledCount < 6;
      if (visible) autoEnabledCount++;
      const palettes: ContinuousPaletteName[] =
        paletteId === 'viridis-soft'
          ? ['ViridisSoft', 'YlGnBu', 'Blues']
          : ['Blues', 'YlGnBu', 'ViridisSoft'];
      out.push({
        column: col.name,
        visible,
        kind: col.kind,
        palette: col.kind === 'continuous' ? palettes[out.length % palettes.length] : undefined,
        categoryColors:
          col.kind === 'categorical'
            ? buildCategoryColorMap(col.uniqueValues ?? [], undefined, paletteSetIdx, col.name, paletteId)
            : undefined,
      });
    }
  }
  return out;
}

declare global {
  interface Window {
    __DEBUG_SCENE__?: DebugSceneSnapshot | null;
    __VIRALPHY_QA__?: {
      getMetrics: () => WorkbenchMetrics;
      getStateSummary: () => {
        datasetName: string;
        activeDemoId: string | null;
        tipCount: number;
        nodeCount: number;
        isSubtreeView: boolean;
        fullTreeTipCount: number | null;
        alignmentAlphabet: AlignmentAlphabet | null;
        truncatedBranchCount: number;
        panelLabel: string | null;
        tipLabelItalic: boolean;
        referenceTipName: string | null;
        trackOrder: readonly string[];
        layoutMode: TreeLayoutMode;
        journalPreset: JournalPresetId;
        editorialPreset: EditorialPresetId;
        palette: EditorialPaletteId;
        branchGeometry: BranchGeometryStyle;
        branchColorMode: BranchColorMode;
        tipAlignment: TipAlignment;
        tipFontSize: TipFontSizePreset;
        supportDisplayMode: SupportDisplayMode;
        branchMutationMode: BranchMutationCalloutMode;
        genomeTrackMode: GenomeTrackMode;
        showGenomeMap: boolean;
        showGenomeMutations: boolean;
        genomeMutationStyle: GenomeMutationDisplayStyle;
        mutationGeneFilter: string | null;
        showRecombination: boolean;
        recombinationStyle: RecombinationDisplayStyle;
        recombinationLabelMode: RecombinationLabelMode;
        recombinationColorBy: RecombinationColorBy;
        recombinationColorColumn: string | null;
        recombinationColorSummary: RecombinationColorSummary | null;
        geneMutationCounts: readonly { readonly gene: string; readonly count: number }[];
        totalQualifyingStripMutations: number;
        displayedStripMutations: number;
        lollipopPosition: LollipopPosition;
        pinnedMutationNodeIds: readonly number[];
        customCladeLabels: Readonly<Record<number, string>>;
        rootHistoryDepth: number;
        embedDataInVphy: boolean;
        duplicateMetadataCount: number;
        unmatchedTipCount: number;
        activeTrackCount: number;
        spotlightActive: boolean;
        spotlightCount: number;
        expandLegendRows: boolean;
        searchRegexError: string | null;
        branchUnit: BranchUnit;
        supportType: SupportType;
        supportScale: SupportScale;
        viewportFitMode: ViewportFitMode;
        exportIncludeSelections: boolean;
        legendOverflowCount: number;
        hasMetadata: boolean;
        hasAlignment: boolean;
        temporalR2: number | null;
        parsimonyMutations: number;
        selectedNodeId: number | null;
        highlightedCount: number;
        searchMatchCount: number;
        collapsedNodeIds: readonly number[];
        genomeWindow: readonly [number, number] | null;
        viewRevision: number;
        journalProfileId: JournalProfileId;
        journalStage: string | null;
        journalLayoutSource: ScienceLayoutSourceId | null;
        spotlightTrackLayout: SpotlightTrackLayout;
        studyIsolateCount: number;
        preflightStatus: string | null;
        vphyRestoreWarnings: readonly string[];
        hasJournalRevisionUpdate: boolean;
        multiPanelActive: boolean;
        multiPanelOrientation: MultiPanelOrientation | null;
        multiPanelPanelBTips: number;
        multiPanelIndependentScales: boolean;
        insetSuggested: boolean;
        proofingMode: ProofingMode;
        packagingMode: 'composite' | 'separate-zip';
        tiffDpi: number;
        tiffColorMode: TiffColorMode;
        scopedCounts: ScopedViewCounts;
      };
      getExportSceneSnapshot: () => DebugSceneSnapshot | null;
      renderExactPageDataUrl: (dpi?: number) => string | null;
      getGeneratedCaption: () => string;
      getStructuredCaption: () => StructuredCaptionResult;
      getGeneratedAltText: () => string;
      getScopedCounts: () => ScopedViewCounts;
      getPreflightReport: () => JournalPreflightReport | null;
      getSourceCategoryColors: () => Readonly<Record<string, Readonly<Record<string, string>>>>;
      toggleCollapseNode: (nodeId: number) => void;
      togglePinMutationBranch: (nodeId: number) => void;
      setCustomCladeLabel: (nodeId: number, label: string) => void;
      extractCladeSubtree: (nodeId: number) => Promise<void>;
      returnToFullTree: () => Promise<void>;
      pruneTipNodes: (tipIds: readonly number[], reasonLabel?: string) => Promise<void>;
      reorderTrack: (column: string, direction: 'up' | 'down') => void;
      setCategoryColorOverride: (column: string, value: string, color: string | null) => void;
      setReferenceTipName: (tipName: string | null) => Promise<void>;
      undoReroot: () => Promise<void>;
      selectNode: (nodeId: number | null, openInspector?: boolean) => void;
      selectJournalProfile: (profileId: JournalProfileId) => void;
      applyJournalSuggestedSizes: () => void;
      keepJournalSettings: () => void;
      undoJournalProfileChange: () => void;
      setJournalStage: (stageId: string | null) => void;
      setJournalLayoutSource: (sourceId: ScienceLayoutSourceId | null) => void;
      setExportPackaging: (patch: Partial<ExportPackagingConfig>) => void;
      enableOverviewInset: (options?: {
        cladeTipIds?: readonly string[];
        focalLabel?: string | null;
        overviewHighlightTipIds?: readonly string[];
        orientation?: MultiPanelOrientation;
      }) => void;
      disableOverviewInset: () => void;
      updateMultiPanel: (patch: Partial<MultiPanelConfig>) => void;
      setProofingMode: (mode: ProofingMode) => void;
      exportTiff: (options?: {
        dpi?: number;
        colorMode?: TiffColorMode;
        compression?: TiffCompressionMode;
      }) => Promise<void>;
      cancelTiffExport: () => void;
      exportSupplementaryAtlas: () => Promise<void>;
      updateViewState: (patch: Partial<VphyViewState>) => void;
      pinTransientSpotlightSamples: () => void;
      applyEditorialPreset: (preset: Exclude<EditorialPresetId, 'custom'>) => void;
    };
  }
}

interface SceneSourceState {
  datasetName?: string;
  sourceTree?: PhyloTree | null;
  tree: PhyloTree | null;
  metadata: MetadataTable | null;
  alignment: AlignmentData | null;
  features: readonly GenomeFeature[];
  recombination: readonly RecombinationInterval[];
  parsimony: ParsimonyResult | null;
  dateByTipName: Record<string, number>;
  searchMatches: readonly TreeSearchMatch[];
  sourceCategoryColors?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  savedSessionJournalMeta?: VphyJournalSessionMeta | null;
  lastExportPdfBytes?: number | null;
  lastExportRasterMetrics?: RasterExportMetrics | null;
  branchUnitConfirmed?: boolean;
  fullTreeSnapshot?: FullTreeSnapshot | null;
  viewState: VphyViewState;
}

function getTransientSpotlightTipIds(state: SceneSourceState): number[] {
  const tree = state.tree;
  if (!tree) return [];
  const vs = state.viewState;
  const requestedLabelMode = vs.tipLabelMode ?? (vs.showTipLabels ? 'auto' : 'off');
  const usesSelectionSpotlight =
    vs.spotlight?.mode === 'selection' ||
    (requestedLabelMode === 'focal' && (!vs.spotlight || vs.spotlight.mode === 'off'));
  if (!usesSelectionSpotlight) return [];

  const pinned = new Set<number>(vs.focalTipIds ?? []);
  const transient = new Set<number>();
  for (const m of state.searchMatches) {
    if (!pinned.has(m.nodeIndex) && tree.isTip[m.nodeIndex]) transient.add(m.nodeIndex);
  }
  for (const id of vs.highlightedTipIds) {
    if (!pinned.has(id) && tree.isTip[id]) transient.add(id);
  }
  if (vs.selectedNodeId !== null && vs.selectedNodeId >= 0 && vs.selectedNodeId < tree.nodeCount) {
    if (tree.isTip[vs.selectedNodeId] && !pinned.has(vs.selectedNodeId)) {
      transient.add(vs.selectedNodeId);
    }
  }
  return Array.from(transient);
}

function resolveEffectiveJournalProfile(state: SceneSourceState) {
  const profileId = state.viewState.journalProfileId ?? 'generic';
  const saved = state.savedSessionJournalMeta;
  if (saved && saved.profileId === profileId && saved.savedProfileSpec) {
    return saved.savedProfileSpec;
  }
  return getJournalProfile(profileId);
}

function computeExportBasenameForState(state: SceneSourceState): string {
  const names = buildPublicationFilenames({
    formatExt: state.viewState.journalProfileId === 'plos-pathogens' ? 'tif' : 'pdf',
    journalProfileId: state.viewState.journalProfileId ?? 'generic',
    packaging: state.viewState.exportPackaging ?? null,
    datasetName: state.datasetName,
  });
  return names.basename;
}

function buildCaptionInputFromState(
  state: SceneSourceState,
  sc: SceneGraph
): FigureCaptionInput {
  const tree = state.tree!;
  const vs = state.viewState;
  const hasBeastHpd = tree.annotations.some((a) => Boolean(a?.height95Hpd));
  const fullTipCount = state.sourceTree?.tipCount ?? state.fullTreeSnapshot?.tree.tipCount ?? tree.tipCount;
  return {
    tipCount: tree.tipCount,
    collapsedCladeCount: sc.stats.collapsedClades,
    renderedGraphicalUnits: sc.stats.renderedTips,
    layoutMode: sc.layoutMode,
    branchGeometry: sc.branchGeometry,
    widthMm: sc.widthMm,
    heightMm: sc.heightMm,
    branchUnit: sc.effectiveBranchUnit,
    branchUnitConfirmed: state.branchUnitConfirmed !== false && sc.effectiveBranchUnit !== 'unknown',
    showScaleBar: vs.showScaleBar,
    scaleBarLengthValue: sc.scaleBarLengthValue,
    supportDisplayMode: sc.supportDisplayMode,
    supportType: sc.effectiveSupportType,
    supportScale: sc.effectiveSupportScale,
    supportThreshold: vs.supportThreshold,
    hasHpdBars: Boolean(vs.showHpdBars && hasBeastHpd && sc.layoutMode !== 'circular'),
    palette: sc.palette,
    colorBranchesBy: vs.colorBranchesBy,
    branchColorMode: sc.branchColorMode,
    tipNodeColorBy: vs.tipNodeColorBy,
    tipNodeShapeBy: vs.tipNodeShapeBy,
    visibleTrackColumns: vs.tracks.filter((t) => t.visible).map((t) => t.column),
    bracketSummary: sc.bracketSummary,
    spotlight: sc.spotlightActive ? vs.spotlight : null,
    spotlightCount: sc.spotlightCount,
    spotlightTrackLayout: sc.spotlightTrackLayout,
    studyIsolateCount: sc.studyIsolateCount,
    studyIsolateTotalTips: tree.tipCount,
    hasMissingRenderedValues: sc.hasMissingRenderedValues,
    branchMutationMode: sc.branchMutationMode,
    branchMutationFilter:
      vs.branchMutationFilter ??
      (state.alignment?.alphabet === 'aa' || state.features.length > 0 ? 'nonsyn-aa' : 'all-nt'),
    branchMutationSynapomorphiesOnly: vs.branchMutationSynapomorphiesOnly ?? true,
    branchMutationMaxPerBranch: vs.branchMutationMaxPerBranch ?? 3,
    displayedMutationPillCount: sc.stats.mutationPillCount,
    genomeTrackMode: sc.genomeTrackMode,
    showGenomeMap: vs.showGenomeMap,
    showGenomeMutations: vs.showGenomeMutations ?? (sc.genomeTrackMode === 'lollipop-strip'),
    genomeMutationStyle: vs.genomeMutationStyle ?? 'lollipops',
    mutationGeneFilter: vs.mutationGeneFilter ?? null,
    snpTrackMode: vs.snpTrackMode,
    genomeLengthBp: state.alignment?.length ?? null,
    genomeWindow: vs.genomeWindow,
    hasGff3Features: state.features.length > 0,
    recombinationCount: vs.showRecombination ? state.recombination.length : 0,
    recombinationStyle: vs.recombinationStyle ?? 'intervals',
    recombinationColorBy: vs.recombinationColorBy ?? 'fixed',
    recombinationColorColumn: sc.recombinationColorSummary?.resolvedColumn ?? vs.recombinationColorColumn ?? null,
    alignmentAlphabet: state.alignment?.alphabet,
    compressLongBranches: Boolean(vs.compressLongBranches),
    truncatedBranchCount: sc.truncatedBranchCount,
    referenceTipName: vs.referenceTipName ?? null,
    isOutgroupCropped: fullTipCount > tree.tipCount,
    subtreeInfo:
      fullTipCount > tree.tipCount
        ? {
            extractedTips: tree.tipCount,
            fullTreeTips: fullTipCount,
          }
        : null,
    multiPanelInfo: sc.multiPanel
      ? {
          panelALabel: sc.multiPanel.panelA.label,
          panelBLabel: sc.multiPanel.panelB.label,
          panelATipCount: sc.multiPanel.panelA.tipCount,
          panelBTipCount: sc.multiPanel.panelB.tipCount,
          panelAScaleBar: sc.multiPanel.panelA.scaleBarLengthValue,
          panelBScaleBar: sc.multiPanel.panelB.scaleBarLengthValue,
          hasIndependentScaleBars: sc.multiPanel.hasIndependentScaleBars,
          focalLabel: sc.multiPanel.focalLabel,
          isScatteredFocal: sc.multiPanel.isScatteredFocal,
          overviewHighlightRegionCount: sc.multiPanel.overviewHighlightRegionCount,
          panelBContainsInterveningTips: sc.multiPanel.panelB.containsInterveningTips,
        }
      : null,
  };
}

function buildLayoutInputForState(
  state: SceneSourceState,
  options?: { forExport?: boolean; includeSelections?: boolean }
): LayoutInput | null {
  if (!state.tree) return null;
  const vs = state.viewState;
  const forExport = Boolean(options?.forExport);
  const includeSelections = forExport
    ? (options?.includeSelections ?? Boolean(vs.exportIncludeSelections))
    : true;

  const requestedLabelMode = vs.tipLabelMode ?? (vs.showTipLabels ? 'auto' : 'off');
  const selectedNodeId = includeSelections ? vs.selectedNodeId : null;
  const highlightedTipIds = includeSelections ? new Set(vs.highlightedTipIds) : new Set<number>();
  // Clean Figure export NEVER persists transient search/hover/brush states; only deliberate Spotlight filters & pinned tips persist.
  const searchMatchedTipIds = includeSelections
    ? new Set(state.searchMatches.map((m) => m.nodeIndex))
    : new Set<number>();

  let spotlightTipIds: Set<number> | undefined;
  if (vs.spotlight?.mode === 'selection') {
    spotlightTipIds = new Set<number>();
    for (const id of vs.focalTipIds ?? []) spotlightTipIds.add(id);
    if (includeSelections) {
      for (const m of state.searchMatches) spotlightTipIds.add(m.nodeIndex);
      for (const id of vs.highlightedTipIds) spotlightTipIds.add(id);
    }
  }

  const effectiveSupportDisplay: SupportDisplayMode =
    vs.supportDisplayMode ?? (vs.showNodeSupports ? 'node-dots' : 'off');
  const effectiveGenomeTrack: GenomeTrackMode =
    vs.genomeTrackMode ?? (vs.showSnpTrack ? 'snp-matrix' : 'off');

  const activeProfile = resolveEffectiveJournalProfile(state);
  const journalPanelLetterStyle: 'lowercase' | 'uppercase' =
    activeProfile.rules.panelIdRule?.lowercase
      ? 'lowercase'
      : activeProfile.rules.panelIdRule?.uppercase || activeProfile.defaults.panelLetterStyle === 'uppercase'
        ? 'uppercase'
        : 'lowercase';

  return {
    tree: state.tree,
    metadata: state.metadata,
    alignment: state.alignment,
    features: state.features,
    recombination: state.recombination,
    parsimony: state.parsimony,
    layoutMode: vs.layoutMode,
    journalPreset: vs.journalPreset,
    widthMm: vs.widthMm,
    heightMm: vs.heightMm,
    autoFitHeight: vs.autoFitHeight ?? false,
    palette: vs.palette ?? 'nature-editorial',
    tipAlignment: vs.tipAlignment ?? 'aligned',
    tipFontSize: vs.tipFontSize ?? 'auto',
    tipFontPtOverride: vs.tipFontPtOverride ?? null,
    keyFontPtOverride: vs.keyFontPtOverride ?? null,
    panelFontPtOverride: vs.panelFontPtOverride ?? null,
    leaderStrokePtOverride: vs.leaderStrokePtOverride ?? null,
    horizontalTrackHeaders: Boolean(vs.horizontalTrackHeaders),
    tipLabelFormat: vs.tipLabelFormat ?? null,
    studyIsolates: vs.studyIsolates ?? null,
    lockedCategoryColors: state.sourceCategoryColors ?? {},
    categoryColorOverrides: vs.categoryColorOverrides ?? {},
    panelLabel: vs.panelLabel ?? null,
    compressLongBranches: Boolean(vs.compressLongBranches),
    referenceTipName: vs.referenceTipName ?? null,
    branchGeometry: vs.branchGeometry ?? 'orthogonal',
    branchColorMode: vs.branchColorMode ?? 'clade-consensus',
    tipNodeColorBy: vs.tipNodeColorBy ?? null,
    tipNodeShapeBy: vs.tipNodeShapeBy ?? null,
    spotlight: vs.spotlight ?? null,
    spotlightTipIds,
    spotlightTrackLayout: vs.spotlightTrackLayout ?? 'callout-cells',
    supportDisplayMode: effectiveSupportDisplay,
    supportLabelDisplay: vs.supportLabelDisplay ?? 'off',
    showCladeWashes: vs.showCladeWashes ?? false,
    branchMutationMode: vs.branchMutationMode ?? 'off',
    branchMutationFilter:
      vs.branchMutationFilter ??
      (state.alignment?.alphabet === 'aa' || state.features.length > 0 ? 'nonsyn-aa' : 'all-nt'),
    branchMutationSynapomorphiesOnly: vs.branchMutationSynapomorphiesOnly ?? true,
    branchMutationMaxPerBranch: vs.branchMutationMaxPerBranch ?? 3,
    pinnedMutationNodeIds: new Set(vs.pinnedMutationNodeIds ?? []),
    genomeTrackMode: effectiveGenomeTrack,
    lollipopPosition: vs.lollipopPosition ?? 'top',
    customCladeLabels: vs.customCladeLabels ?? {},
    tipLabelMode: requestedLabelMode,
    bracketColumn: vs.bracketColumn ?? null,
    bracketRule: vs.bracketRule ?? 'monophyletic',
    bracketMinSize: vs.bracketMinSize ?? null,
    showBracketCaption: vs.showBracketCaption ?? false,
    focalTipIds: new Set(vs.focalTipIds ?? []),
    focalCategoryFilter: vs.focalCategoryFilter ?? null,
    showTipLeaderLines: vs.showTipLeaderLines ?? true,
    branchStrokePt: vs.branchStrokePt ?? null,
    branchUnit: vs.branchUnit ?? state.tree.branchUnit,
    branchUnitConfirmed: state.branchUnitConfirmed !== false,
    calendarAnchor: vs.calendarAnchor ?? state.tree.calendarAnchor ?? null,
    supportType: vs.supportType ?? state.tree.defaultSupportType,
    supportScale: vs.supportScale ?? 'auto',
    expandLegendRows: vs.expandLegendRows ?? false,
    showSelectionLegend: forExport && includeSelections,
    collapsedNodeIds: new Set(vs.collapsedNodeIds),
    showTipLabels: vs.showTipLabels,
    showHpdBars: vs.showHpdBars,
    showNodeSupports: effectiveSupportDisplay !== 'off',
    supportThreshold: vs.supportThreshold,
    showScaleBar: vs.showScaleBar,
    showLegends: vs.showLegends,
    tracks: vs.tracks,
    showSnpTrack: effectiveGenomeTrack === 'snp-matrix',
    snpTrackMode: vs.snpTrackMode,
    genomeWindow: vs.genomeWindow,
    showGenomeMap: vs.showGenomeMap,
    showGenomeMutations: vs.showGenomeMutations,
    genomeMutationStyle: vs.genomeMutationStyle ?? 'lollipops',
    mutationGeneFilter: vs.mutationGeneFilter ?? null,
    showRecombination: vs.showRecombination,
    recombinationStyle: vs.recombinationStyle ?? 'intervals',
    recombinationLabelMode: vs.recombinationLabelMode ?? 'auto',
    recombinationColorBy: vs.recombinationColorBy ?? 'fixed',
    recombinationColorColumn: vs.recombinationColorColumn ?? null,
    colorBranchesBy: vs.colorBranchesBy,
    selectedNodeId,
    highlightedTipIds,
    searchMatchedTipIds,
    dateByTipName: state.dateByTipName,
    multiPanel: vs.multiPanel ?? null,
    journalPanelLetterStyle,
  };
}

function buildSceneForState(
  state: SceneSourceState,
  options?: { forExport?: boolean; includeSelections?: boolean }
): SceneGraph | null {
  const layoutInput = buildLayoutInputForState(state, options);
  if (!layoutInput) return null;
  return buildSceneGraph(layoutInput);
}

function recomputeScene(state: SceneSourceState): {
  scene: SceneGraph | null;
  layoutMs: number;
  scopedCounts: ScopedViewCounts;
  preflightReport: JournalPreflightReport | null;
} {
  if (!state.tree) {
    if (typeof window !== 'undefined') window.__DEBUG_SCENE__ = null;
    return {
      scene: null,
      layoutMs: 0,
      scopedCounts: EMPTY_SCOPED_COUNTS,
      preflightReport: null,
    };
  }
  const t0 = performance.now();
  const scene = buildSceneForState(state, { forExport: false });
  const layoutMs = performance.now() - t0;

  if (typeof window !== 'undefined') {
    window.__DEBUG_SCENE__ = scene ? extractDebugSceneSnapshot(scene) : null;
  }

  let collapsedUnderlyingTips = 0;
  if (scene) {
    for (const r of scene.tipRows) {
      if (r.isCollapsedClade) collapsedUnderlyingTips += r.collapsedTipCount ?? 0;
    }
  }

  const includeSelInExport = Boolean(state.viewState.exportIncludeSelections);
  const transientSpotlightCount = getTransientSpotlightTipIds(state).length;
  const exportSceneForStats =
    scene && !includeSelInExport && transientSpotlightCount > 0
      ? buildSceneForState(state, { forExport: true, includeSelections: false })
      : scene;

  const scopedCounts = computeScopedCounts({
    sourceTree: state.sourceTree ?? state.fullTreeSnapshot?.tree ?? state.tree,
    activeTree: state.tree,
    metadata: state.metadata,
    dateByTipName: state.dateByTipName,
    searchQuery: state.viewState.searchQuery,
    searchMatches: state.searchMatches,
    renderedStats: scene
      ? {
          renderedTips: scene.stats.renderedTips,
          visibleTipLabels: scene.stats.visibleTipLabels,
          totalFocalCandidates: scene.stats.totalFocalCandidates,
          collapsedClades: scene.stats.collapsedClades,
          collapsedUnderlyingTips,
        }
      : null,
    exportStats: exportSceneForStats
      ? {
          renderedTips: exportSceneForStats.stats.renderedTips,
          visibleTipLabels: exportSceneForStats.stats.visibleTipLabels,
          includeSelections: includeSelInExport,
        }
      : null,
  });

  let preflightReport: JournalPreflightReport | null = null;
  if (scene) {
    const profile = resolveEffectiveJournalProfile(state);
    const captionScene = exportSceneForStats ?? scene;
    const caption = generateStructuredCaption(buildCaptionInputFromState(state, captionScene));
    preflightReport = evaluateJournalPreflight({
      scene,
      profile,
      stageId: state.viewState.journalStage ?? profile.defaultStage ?? null,
      layoutSourceId: state.viewState.journalLayoutSource ?? null,
      ruleOverrides: state.viewState.journalRuleOverrides ?? [],
      activeTipCount: state.tree.tipCount,
      sourceTipCount: (state.sourceTree ?? state.fullTreeSnapshot?.tree ?? state.tree).tipCount,
      branchUnitConfirmed: state.branchUnitConfirmed !== false && scene.effectiveBranchUnit !== 'unknown',
      showScaleBar: state.viewState.showScaleBar,
      supportDisplayMode: scene.supportDisplayMode,
      captionText: caption.text,
      captionWordCount: caption.wordCount,
      emboCaptionLinesOverride: state.viewState.emboCaptionLinesOverride ?? null,
      emboCaptionHeightMmOverride: state.viewState.emboCaptionHeightMmOverride ?? null,
      estimatedPdfBytes: state.lastExportPdfBytes ?? null,
      exportBasename: computeExportBasenameForState(state),
      targetTiffDpi: state.viewState.tiffDpi ?? profile.defaults.tiffDpi ?? 300,
      rasterExportMetrics: state.lastExportRasterMetrics ?? null,
      spotlightTransientCount: transientSpotlightCount,
      exportMode: state.viewState.exportIncludeSelections ? 'Current View' : 'Clean Figure',
    });
  }

  return { scene, layoutMs, scopedCounts, preflightReport };
}

export const useWorkbenchStore = create<WorkbenchState>((set, get) => {
  // Monotonic async operation tokens guarding against stale/late Web Worker replies
  let latestTreeOpToken = 0;
  let latestSearchToken = 0;
  let activeTiffAbort: AbortController | null = null;

  // Attach QA helper hooks once in browser
  if (typeof window !== 'undefined') {
    window.__VIRALPHY_QA__ = {
      getMetrics: () => get().metrics,
      getStateSummary: () => {
        const s = get();
        const savedMeta = s.savedSessionJournalMeta;
        const hasJournalRevisionUpdate = Boolean(
          savedMeta && savedMeta.revision !== JOURNAL_REGISTRY_REVISION
        );
        return {
          datasetName: s.datasetName,
          activeDemoId: s.activeDemoId,
          tipCount: s.tree?.tipCount ?? 0,
          nodeCount: s.tree?.nodeCount ?? 0,
          isSubtreeView: s.fullTreeSnapshot !== null,
          fullTreeTipCount: s.fullTreeSnapshot?.tree.tipCount ?? null,
          alignmentAlphabet: s.alignment?.alphabet ?? null,
          truncatedBranchCount: s.scene?.truncatedBranchCount ?? 0,
          panelLabel: s.scene?.panelLabel ?? s.viewState.panelLabel ?? null,
          tipLabelItalic: Boolean(s.viewState.tipLabelFormat?.italic),
          referenceTipName: s.viewState.referenceTipName ?? null,
          trackOrder: s.viewState.tracks.map((t) => t.column),
          layoutMode: s.viewState.layoutMode,
          journalPreset: s.viewState.journalPreset,
          editorialPreset: s.viewState.editorialPreset ?? 'custom',
          palette: s.viewState.palette ?? 'nature-editorial',
          branchGeometry: s.viewState.branchGeometry ?? 'orthogonal',
          branchColorMode: s.viewState.branchColorMode ?? 'clade-consensus',
          tipAlignment: s.viewState.tipAlignment ?? 'aligned',
          tipFontSize: s.viewState.tipFontSize ?? 'auto',
          supportDisplayMode:
            s.viewState.supportDisplayMode ?? (s.viewState.showNodeSupports ? 'node-dots' : 'off'),
          branchMutationMode: s.viewState.branchMutationMode ?? 'off',
          genomeTrackMode:
            s.viewState.genomeTrackMode ?? (s.viewState.showSnpTrack ? 'snp-matrix' : 'off'),
          showGenomeMap: s.viewState.showGenomeMap,
          showGenomeMutations:
            s.viewState.showGenomeMutations ?? (s.viewState.genomeTrackMode === 'lollipop-strip'),
          genomeMutationStyle: s.viewState.genomeMutationStyle ?? 'lollipops',
          mutationGeneFilter: s.viewState.mutationGeneFilter ?? null,
          showRecombination: s.viewState.showRecombination,
          recombinationStyle: s.viewState.recombinationStyle ?? 'intervals',
          recombinationLabelMode: s.viewState.recombinationLabelMode ?? 'auto',
          recombinationColorBy: s.viewState.recombinationColorBy ?? 'fixed',
          recombinationColorColumn: s.viewState.recombinationColorColumn ?? null,
          recombinationColorSummary: s.scene?.recombinationColorSummary ?? null,
          geneMutationCounts: s.scene?.geneMutationCounts ?? [],
          totalQualifyingStripMutations: s.scene?.totalQualifyingStripMutations ?? 0,
          displayedStripMutations: s.scene?.displayedStripMutations ?? 0,
          lollipopPosition: s.viewState.lollipopPosition ?? 'top',
          pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
          customCladeLabels: s.viewState.customCladeLabels ?? {},
          rootHistoryDepth: s.rootHistory.length,
          embedDataInVphy: s.embedDataInVphy,
          duplicateMetadataCount: s.scopedCounts.source.duplicateMetadataCount,
          unmatchedTipCount: s.scopedCounts.active.unmatchedTips,
          activeTrackCount: s.viewState.tracks.filter((t) => t.visible).length,
          spotlightActive: Boolean(s.scene?.spotlightActive),
          spotlightCount: s.scene?.spotlightCount ?? 0,
          expandLegendRows: Boolean(s.viewState.expandLegendRows),
          searchRegexError: s.searchRegexError,
          branchUnit: s.scene?.effectiveBranchUnit ?? s.viewState.branchUnit ?? s.tree?.branchUnit ?? 'unknown',
          supportType: s.scene?.effectiveSupportType ?? s.viewState.supportType ?? s.tree?.defaultSupportType ?? 'support',
          supportScale: s.viewState.supportScale ?? 'auto',
          viewportFitMode: s.viewportFitMode,
          exportIncludeSelections: Boolean(s.viewState.exportIncludeSelections),
          legendOverflowCount: s.scene?.legendOverflow.length ?? 0,
          hasMetadata: s.metadata !== null,
          hasAlignment: s.alignment !== null,
          temporalR2: s.temporal ? s.temporal.rSquared : null,
          parsimonyMutations: s.parsimony?.totalMutations ?? 0,
          selectedNodeId: s.viewState.selectedNodeId,
          highlightedCount: s.viewState.highlightedTipIds.length,
          searchMatchCount: s.searchMatches.length,
          collapsedNodeIds: s.viewState.collapsedNodeIds,
          genomeWindow: s.viewState.genomeWindow,
          viewRevision: s.viewRevision,
          journalProfileId: s.viewState.journalProfileId ?? 'generic',
          journalStage: s.viewState.journalStage ?? null,
          journalLayoutSource: s.viewState.journalLayoutSource ?? null,
          spotlightTrackLayout: s.viewState.spotlightTrackLayout ?? 'callout-cells',
          studyIsolateCount: s.scene?.studyIsolateCount ?? 0,
          preflightStatus: s.preflightReport?.overallStatus ?? null,
          vphyRestoreWarnings: s.vphyRestoreWarnings,
          hasJournalRevisionUpdate,
          multiPanelActive: Boolean(s.scene?.multiPanel),
          multiPanelOrientation: s.scene?.multiPanel?.orientation ?? null,
          multiPanelPanelBTips: s.scene?.multiPanel?.panelB.tipCount ?? 0,
          multiPanelIndependentScales: Boolean(s.scene?.multiPanel?.hasIndependentScaleBars),
          insetSuggested: Boolean(s.scene?.insetSuggestion?.suggested),
          proofingMode: s.proofingMode,
          packagingMode: s.viewState.exportPackaging?.mode ?? 'composite',
          tiffDpi: s.viewState.tiffDpi ?? 300,
          tiffColorMode: s.viewState.tiffColorMode ?? 'rgb',
          scopedCounts: s.scopedCounts,
        };
      },
      getExportSceneSnapshot: () => {
        const sc = buildSceneForState(get(), { forExport: true });
        return sc ? extractDebugSceneSnapshot(sc) : null;
      },
      renderExactPageDataUrl: (dpi = 300) => {
        const sc = buildSceneForState(get(), { forExport: true });
        if (!sc) return null;
        const canvas = document.createElement('canvas');
        renderSceneExactPage(canvas, sc, dpi);
        return canvas.toDataURL('image/png');
      },
      getGeneratedCaption: () => get().getGeneratedCaption(),
      getStructuredCaption: () => get().getStructuredCaption(),
      getGeneratedAltText: () => get().getGeneratedAltText(),
      getScopedCounts: () => get().scopedCounts,
      getPreflightReport: () => get().preflightReport,
      getSourceCategoryColors: () => get().sourceCategoryColors,
      toggleCollapseNode: (nodeId: number) => get().toggleCollapseNode(nodeId),
      togglePinMutationBranch: (nodeId: number) => get().togglePinMutationBranch(nodeId),
      setCustomCladeLabel: (nodeId: number, label: string) => get().setCustomCladeLabel(nodeId, label),
      extractCladeSubtree: (nodeId: number) => get().extractCladeSubtree(nodeId),
      returnToFullTree: () => get().returnToFullTree(),
      pruneTipNodes: (tipIds: readonly number[], reasonLabel?: string) => get().pruneTipNodes(tipIds, reasonLabel),
      reorderTrack: (column: string, direction: 'up' | 'down') => get().reorderTrack(column, direction),
      setCategoryColorOverride: (column: string, value: string, color: string | null) =>
        get().setCategoryColorOverride(column, value, color),
      setReferenceTipName: (tipName: string | null) => get().setReferenceTipName(tipName),
      undoReroot: () => get().undoReroot(),
      selectNode: (nodeId: number | null, openInspector = false) => get().selectNode(nodeId, openInspector),
      selectJournalProfile: (profileId: JournalProfileId) => get().selectJournalProfile(profileId),
      applyJournalSuggestedSizes: () => get().applyJournalSuggestedSizes(),
      keepJournalSettings: () => get().keepJournalSettings(),
      undoJournalProfileChange: () => get().undoJournalProfileChange(),
      setJournalStage: (stageId: string | null) => get().setJournalStage(stageId),
      setJournalLayoutSource: (sourceId: ScienceLayoutSourceId | null) => get().setJournalLayoutSource(sourceId),
      setExportPackaging: (patch: Partial<ExportPackagingConfig>) => get().setExportPackaging(patch),
      enableOverviewInset: (opts) => get().enableOverviewInset(opts),
      disableOverviewInset: () => get().disableOverviewInset(),
      updateMultiPanel: (patch) => get().updateMultiPanel(patch),
      setProofingMode: (mode: ProofingMode) => get().setProofingMode(mode),
      exportTiff: (opts) => get().exportTiff(opts),
      cancelTiffExport: () => get().cancelTiffExport(),
      exportSupplementaryAtlas: () => get().exportSupplementaryAtlas(),
      updateViewState: (patch: Partial<VphyViewState>) => get().updateViewState(patch),
      pinTransientSpotlightSamples: () => get().pinTransientSpotlightSamples(),
      applyEditorialPreset: (preset: Exclude<EditorialPresetId, 'custom'>) => get().applyEditorialPreset(preset),
    };
  }

  const showToast = (msg: string) => {
    set({ toast: msg });
    setTimeout(() => {
      if (get().toast === msg) set({ toast: null });
    }, 3600);
  };

  const refreshDerivedForTree = async (
    tree: PhyloTree,
    metadata: MetadataTable | null,
    alignment: AlignmentData | null,
    features: readonly GenomeFeature[],
    viewState: VphyViewState
  ) => {
    const dateByTipName = resolveTipDates(tree, metadata, viewState.dateColumn);
    const datedCount = Object.keys(dateByTipName).length;
    const temporalPromise =
      datedCount >= 2
        ? phyloWorker.call({ type: 'computeTemporal', tree, dateByTipName }).then((r) => r.data.temporal)
        : Promise.resolve(null);
    const parsimonyPromise = alignment
      ? phyloWorker
          .call({
            type: 'reconstructParsimony',
            tree,
            alignment,
            features,
            referenceTipName: viewState.referenceTipName ?? null,
          })
          .then((r) => r.data.parsimony)
      : Promise.resolve(null);
    const searchPromise = viewState.searchQuery.trim()
      ? phyloWorker
          .call({ type: 'searchTree', tree, query: viewState.searchQuery, metadata })
          .then((r) => r.data.matches)
      : Promise.resolve([]);

    const [temporal, parsimony, searchMatches] = await Promise.all([
      temporalPromise,
      parsimonyPromise,
      searchPromise,
    ]);
    return { dateByTipName, temporal, parsimony, searchMatches };
  };

  return {
    datasetName: '',
    activeDemoId: null,
    busy: false,
    busyMessage: '',
    error: null,
    toast: null,

    viewRevision: 0,
    sourceTree: null,
    topologyOps: [],
    sourceCategoryColors: {},

    tree: null,
    metadata: null,
    alignment: null,
    features: [],
    recombination: [],
    temporal: null,
    parsimony: null,
    searchMatches: [],
    searchRegexError: null,
    dateByTipName: {},
    scene: null,

    scopedCounts: EMPTY_SCOPED_COUNTS,
    preflightReport: null,
    pendingJournalPreview: null,
    genericCustomDimensions: null,
    journalUndoSnapshot: null,
    savedSessionJournalMeta: null,
    vphyRestoreWarnings: [],
    lastExportPdfBytes: null,
    lastExportRasterMetrics: null,
    proofingMode: 'normal',
    insetSuggestionDismissed: false,
    tiffExportProgress: null,
    branchUnitConfirmed: false,

    rawTexts: null,
    fullTreeSnapshot: null,
    rootHistory: [],
    embedDataInVphy: true,
    viewState: DEFAULT_VIEW_STATE,
    clickMode: 'inspect',
    viewportFitMode: 'fit-page',
    cameraResetNonce: 0,
    metrics: { lastWorkerParseMs: 0, lastLayoutMs: 0, lastOpLabel: 'idle' },

    clearError: () => set({ error: null }),
    dismissVphyWarnings: () => set({ vphyRestoreWarnings: [] }),
    setViewportFitMode: (viewportFitMode) => set({ viewportFitMode }),
    setEmbedDataInVphy: (embedDataInVphy) => set({ embedDataInVphy }),
    setProofingMode: (proofingMode) => {
      set({ proofingMode });
      if (proofingMode !== 'normal') {
        showToast(`View Proofing: ${proofingMode} (preview only — exports keep original RGB unless Greyscale TIFF is chosen)`);
      }
    },
    dismissInsetSuggestion: () => set({ insetSuggestionDismissed: true }),

    enableOverviewInset: (options) => {
      const s = get();
      if (!s.tree) return;
      const tree = s.tree;
      let cladeTipIds = options?.cladeTipIds ? [...options.cladeTipIds] : [];
      let overviewHighlightTipIds = options?.overviewHighlightTipIds
        ? [...options.overviewHighlightTipIds]
        : undefined;
      let focalLabel = options?.focalLabel ?? null;

      if (cladeTipIds.length === 0) {
        // 1. Check active inset suggestion
        if (s.scene?.insetSuggestion && s.scene.insetSuggestion.recommendedCladeTipIds.length >= 2) {
          cladeTipIds = [...s.scene.insetSuggestion.recommendedCladeTipIds];
          focalLabel = focalLabel ?? s.scene.insetSuggestion.focalLabel;
        } else if (
          s.viewState.selectedNodeId !== null &&
          s.viewState.selectedNodeId >= 0 &&
          s.viewState.selectedNodeId < tree.nodeCount &&
          !tree.isTip[s.viewState.selectedNodeId] &&
          s.viewState.selectedNodeId !== tree.rootIndex
        ) {
          cladeTipIds = [...getDescendantTipIds(tree, s.viewState.selectedNodeId)];
          focalLabel =
            focalLabel ??
            s.viewState.customCladeLabels?.[s.viewState.selectedNodeId] ??
            `Clade (${cladeTipIds.length} tips)`;
        } else if (s.viewState.spotlight?.mode === 'metadata' && s.viewState.spotlight.column && s.metadata) {
          const col = s.viewState.spotlight.column;
          const valSet = new Set(s.viewState.spotlight.values ?? []);
          const matchedNames: string[] = [];
          for (let i = 0; i < tree.nodeCount; i++) {
            if (!tree.isTip[i]) continue;
            const name = tree.names[i] ?? '';
            const raw = s.metadata.rowsByTipName[name]?.[col];
            if (raw !== null && raw !== undefined && valSet.has(String(raw))) {
              matchedNames.push(name);
            }
          }
          if (matchedNames.length >= 2) {
            const analysis = analyzeFocalTipSelection(tree, matchedNames);
            overviewHighlightTipIds = matchedNames;
            cladeTipIds =
              analysis.recommendedInsetTipIds.length >= 2
                ? [...analysis.recommendedInsetTipIds]
                : [...analysis.mrcaDescendantTipNames];
            focalLabel = focalLabel ?? `${col}: ${(s.viewState.spotlight.values ?? []).join(', ')}`;
          }
        }

        if (cladeTipIds.length < 2) {
          const picked = pickDefaultInsetClade(tree, {
            metadata: s.metadata,
            spotlight: s.viewState.spotlight,
            focalTipIds: new Set(s.viewState.focalTipIds ?? []),
          });
          if (picked.tipIds.length >= 2) {
            cladeTipIds = [...picked.tipIds];
            focalLabel = focalLabel ?? picked.label;
          }
        }
      }

      const prevMp = s.viewState.multiPanel;
      const nextMp: MultiPanelConfig = {
        mode: 'overview-inset',
        orientation: options?.orientation ?? prevMp?.orientation ?? 'side-by-side',
        splitRatio: prevMp?.splitRatio ?? 0.38,
        panelLetterStyle: prevMp?.panelLetterStyle ?? 'auto',
        insetCladeTipIds: cladeTipIds,
        overviewHighlightTipIds: overviewHighlightTipIds ?? prevMp?.overviewHighlightTipIds,
        focalLabel: focalLabel ?? prevMp?.focalLabel ?? null,
        insetShowTracks: prevMp?.insetShowTracks ?? true,
        insetShowMutations: prevMp?.insetShowMutations ?? false,
      };
      s.updateViewState({ multiPanel: nextMp });
      set({ insetSuggestionDismissed: false });
      showToast(`Enabled Overview + Inset (Panel A overview + Panel B ${cladeTipIds.length}-tip magnified inset)`);
    },

    disableOverviewInset: () => {
      const s = get();
      if (!s.viewState.multiPanel || s.viewState.multiPanel.mode === 'single') return;
      s.updateViewState({
        multiPanel: {
          ...s.viewState.multiPanel,
          mode: 'single',
        },
      });
      showToast('Switched back to Single Panel composition');
    },

    updateMultiPanel: (patch) => {
      const s = get();
      const base: MultiPanelConfig = s.viewState.multiPanel ?? {
        mode: 'overview-inset',
        orientation: 'side-by-side',
        splitRatio: 0.38,
        panelLetterStyle: 'auto',
        insetCladeTipIds: [],
        insetShowTracks: true,
        insetShowMutations: false,
      };
      s.updateViewState({ multiPanel: { ...base, ...patch } });
    },

    setInsetCladeFromNode: (nodeId) => {
      const s = get();
      if (!s.tree || s.tree.isTip[nodeId] || nodeId === s.tree.rootIndex) return;
      const tipIds = getDescendantTipIds(s.tree, nodeId);
      if (tipIds.length < 2) {
        showToast('Select an internal clade with at least 2 tips for Panel B inset');
        return;
      }
      const label = s.viewState.customCladeLabels?.[nodeId]?.trim() || `Clade (${tipIds.length} tips)`;
      s.enableOverviewInset({
        cladeTipIds: tipIds,
        overviewHighlightTipIds: tipIds,
        focalLabel: label,
      });
    },

    loadDemo: async (demoId) => {
      const demo = getBuiltInDemos().find((d) => d.id === demoId);
      if (!demo) return;
      const opToken = ++latestTreeOpToken;
      set({ busy: true, busyMessage: `Loading ${demo.name}…`, error: null, toast: null, searchRegexError: null });
      try {
        const treeRes = await phyloWorker.call({
          type: 'parseTree',
          text: demo.treeText,
          formatHint: demo.treeFormat,
        });
        if (opToken !== latestTreeOpToken) return;
        const tree = treeRes.data.tree;
        let totalParseMs = treeRes.elapsedMs;

        const metaRes = await phyloWorker.call({
          type: 'parseMetadata',
          text: demo.metadataText,
          tree,
        });
        if (opToken !== latestTreeOpToken) return;
        totalParseMs += metaRes.elapsedMs;
        const metadata = metaRes.data.metadata;

        let alignment: AlignmentData | null = null;
        let features: readonly GenomeFeature[] = [];
        let recombination: readonly RecombinationInterval[] = [];

        if (demo.fastaText) {
          const r = await phyloWorker.call({ type: 'parseFasta', text: demo.fastaText });
          if (opToken !== latestTreeOpToken) return;
          alignment = r.data.alignment;
          totalParseMs += r.elapsedMs;
        }
        if (demo.gff3Text) {
          const r = await phyloWorker.call({ type: 'parseGff3', text: demo.gff3Text });
          if (opToken !== latestTreeOpToken) return;
          features = r.data.features;
          totalParseMs += r.elapsedMs;
        }
        if (demo.recombinationText) {
          const r = await phyloWorker.call({ type: 'parseRecombination', text: demo.recombinationText });
          if (opToken !== latestTreeOpToken) return;
          recombination = r.data.recombination;
          totalParseMs += r.elapsedMs;
        }

        const presetSpec = JOURNAL_PRESETS[demo.defaultPreset];
        const paletteId = DEFAULT_VIEW_STATE.palette ?? 'nature-editorial';
        const tracks = mergeTracksPreservingColors(
          [],
          metadata,
          demo.defaultTracks,
          paletteId
        );
        const sourceCategoryColors = buildSourceCategoryColorMap(
          metadata.columns,
          paletteId,
          tracks.map((t) => t.column)
        );

        const nextViewState: VphyViewState = {
          ...DEFAULT_VIEW_STATE,
          layoutMode: demo.defaultLayout,
          journalPreset: demo.defaultPreset,
          widthMm: presetSpec.widthMm,
          heightMm: presetSpec.heightMm,
          branchUnit: tree.branchUnit,
          calendarAnchor: tree.calendarAnchor ?? null,
          supportType: tree.defaultSupportType,
          supportScale: 'auto',
          supportDisplayMode: 'node-dots',
          tracks,
          colorBranchesBy: demo.defaultColorBranchesBy,
          genomeTrackMode: alignment !== null ? 'snp-matrix' : 'off',
          showSnpTrack: alignment !== null,
          showGenomeMap: features.length > 0,
          showRecombination: recombination.length > 0,
          showTemporalPanel: demo.openTemporal,
          showCladeInspector: demo.openCladeInspector,
        };

        const derived = await refreshDerivedForTree(tree, metadata, alignment, features, nextViewState);
        if (opToken !== latestTreeOpToken) return;
        const inferredUnit = inferBranchUnit(tree, derived.temporal);
        const resolvedLayoutMode: TreeLayoutMode =
          nextViewState.layoutMode === 'time-scaled' && inferredUnit.branchUnit !== 'years'
            ? 'rectangular'
            : nextViewState.layoutMode;

        // Select an informative internal clade in Recombinant demo so mutations are immediately visible
        let initialSelected: number | null = null;
        if (derived.parsimony) {
          let bestNode: number | null = null;
          let bestCount = 0;
          for (const [nid, muts] of Object.entries(derived.parsimony.branchMutations)) {
            const numId = Number(nid);
            if (!tree.isTip[numId] && muts.length > bestCount) {
              bestCount = muts.length;
              bestNode = numId;
            }
          }
          initialSelected = bestNode;
        }

        const finalViewState: VphyViewState = {
          ...nextViewState,
          layoutMode: resolvedLayoutMode,
          branchUnit: inferredUnit.branchUnit,
          calendarAnchor: inferredUnit.calendarAnchor ?? tree.calendarAnchor ?? null,
          selectedNodeId: initialSelected,
        };
        const branchUnitConfirmed = inferredUnit.branchUnit !== 'unknown';
        const computed = recomputeScene({
          sourceTree: tree,
          tree,
          metadata,
          alignment,
          features,
          recombination,
          parsimony: derived.parsimony,
          dateByTipName: derived.dateByTipName,
          searchMatches: derived.searchMatches,
          sourceCategoryColors,
          branchUnitConfirmed,
          viewState: finalViewState,
        });

        set((prev) => ({
          datasetName: demo.name,
          activeDemoId: demo.id,
          busy: false,
          busyMessage: '',
          viewRevision: prev.viewRevision + 1,
          sourceTree: tree,
          topologyOps: [],
          sourceCategoryColors,
          tree,
          metadata,
          alignment,
          features,
          recombination,
          temporal: derived.temporal,
          parsimony: derived.parsimony,
          searchMatches: derived.searchMatches,
          searchRegexError: null,
          dateByTipName: derived.dateByTipName,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          pendingJournalPreview: null,
          genericCustomDimensions: null,
          journalUndoSnapshot: null,
          savedSessionJournalMeta: null,
          vphyRestoreWarnings: [],
          lastExportPdfBytes: null,
          branchUnitConfirmed,
          fullTreeSnapshot: null,
          rootHistory: [],
          rawTexts: {
            treeText: demo.treeText,
            treeFormat: demo.treeFormat,
            metadataText: demo.metadataText,
            fastaText: demo.fastaText,
            gff3Text: demo.gff3Text,
            recombinationText: demo.recombinationText,
          },
          viewState: finalViewState,
          cameraResetNonce: prev.cameraResetNonce + 1,
          metrics: {
            lastWorkerParseMs: totalParseMs,
            lastLayoutMs: computed.layoutMs,
            lastOpLabel: `Loaded ${demo.shortLabel}`,
          },
        }));
      } catch (err) {
        if (opToken !== latestTreeOpToken) return;
        set({
          busy: false,
          busyMessage: '',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },

    ingestFiles: async (files) => {
      if (files.length === 0) return;
      const opToken = ++latestTreeOpToken;
      set({ busy: true, busyMessage: `Parsing ${files.length} local file(s)…`, error: null });
      try {
        const classified = files.map((f) => ({
          ...f,
          kind: detectDroppedFileKind(f.name, f.text),
        }));

        // Check for portable .vphy session bundle first — validate strictly BEFORE mutating current project
        const vphyFile = classified.find((f) => f.kind === 'vphy');
        if (vphyFile) {
          const session = parseVphySession(vphyFile.text);
          const isV2 = isVphySessionV2(session);

          // Style-template-only v2 .vphy: apply presentation styling onto currently loaded project
          if (isV2 && session.mode === 'style-template') {
            const cur = get();
            if (!cur.tree) {
              throw new Error(
                'This .vphy file is a Style Template (contains no tree or sequence data) — please load a tree first.'
              );
            }
            const nextPalette = session.viewState.palette ?? cur.viewState.palette ?? 'nature-editorial';
            const mergedTracks = mergeTracksPreservingColors(
              session.viewState.tracks,
              cur.metadata,
              undefined,
              nextPalette
            );
            const nextSourceColors = cur.metadata
              ? buildSourceCategoryColorMap(
                  cur.metadata.columns,
                  nextPalette,
                  mergedTracks.map((t) => t.column)
                )
              : cur.sourceCategoryColors;
            const restoredSupportMode: SupportDisplayMode =
              session.viewState.supportDisplayMode ??
              (session.viewState.showNodeSupports === false ? 'off' : 'node-dots');
            const appliedView: VphyViewState = {
              ...cur.viewState,
              layoutMode: session.viewState.layoutMode,
              journalPreset: session.viewState.journalPreset,
              journalProfileId: session.viewState.journalProfileId ?? 'generic',
              journalStage: session.viewState.journalStage ?? null,
              journalRuleOverrides: session.viewState.journalRuleOverrides ?? [],
              widthMm: session.viewState.widthMm,
              heightMm: session.viewState.heightMm,
              autoFitHeight: session.viewState.autoFitHeight,
              editorialPreset: session.viewState.editorialPreset,
              palette: nextPalette,
              tipAlignment: session.viewState.tipAlignment,
              tipFontSize: session.viewState.tipFontSize,
              tipFontPtOverride: session.viewState.tipFontPtOverride ?? null,
              keyFontPtOverride: session.viewState.keyFontPtOverride ?? null,
              panelFontPtOverride: session.viewState.panelFontPtOverride ?? null,
              leaderStrokePtOverride: session.viewState.leaderStrokePtOverride ?? null,
              horizontalTrackHeaders: session.viewState.horizontalTrackHeaders ?? false,
              tipLabelFormat: session.viewState.tipLabelFormat ?? null,
              studyIsolates:
                session.viewState.studyIsolates?.mode === 'metadata'
                  ? session.viewState.studyIsolates
                  : cur.viewState.studyIsolates,
              branchGeometry: session.viewState.branchGeometry,
              branchColorMode: session.viewState.branchColorMode,
              spotlightTrackLayout: session.viewState.spotlightTrackLayout ?? 'callout-cells',
              supportDisplayMode: restoredSupportMode,
              showNodeSupports: restoredSupportMode !== 'off',
              supportLabelDisplay: session.viewState.supportLabelDisplay,
              showCladeWashes: session.viewState.showCladeWashes,
              showTipLeaderLines: session.viewState.showTipLeaderLines,
              branchStrokePt: session.viewState.branchStrokePt,
              showHpdBars: session.viewState.showHpdBars,
              showScaleBar: session.viewState.showScaleBar,
              showLegends: session.viewState.showLegends,
              expandLegendRows: session.viewState.expandLegendRows,
              tracks: mergedTracks,
            };
            const savedJournalMeta =
              session.journalProfile && session.journalProfile.revision !== JOURNAL_REGISTRY_REVISION
                ? session.journalProfile
                : null;
            const computed = recomputeScene({
              ...cur,
              sourceCategoryColors: nextSourceColors,
              savedSessionJournalMeta: savedJournalMeta,
              viewState: appliedView,
            });
            if (opToken !== latestTreeOpToken) return;
            set((prev) => ({
              busy: false,
              busyMessage: '',
              viewRevision: prev.viewRevision + 1,
              sourceCategoryColors: nextSourceColors,
              savedSessionJournalMeta: savedJournalMeta,
              pendingJournalPreview: null,
              vphyRestoreWarnings: [],
              viewState: appliedView,
              scene: computed.scene,
              scopedCounts: computed.scopedCounts,
              preflightReport: computed.preflightReport,
              metrics: { ...prev.metrics, lastLayoutMs: computed.layoutMs, lastOpLabel: 'Applied style template' },
            }));
            showToast(`Applied style template "${session.name}" (source data & topology preserved)`);
            return;
          }

          // Deterministic Restore Pipeline:
          // 1. Restore source -> 2. Validate IDs -> 3. Replay topology ops & focus stack ->
          // 4. Resolve stable annotations -> 5. Join metadata -> 6. Scoped counts & preflight -> 7. Layout figure
          const embedded = session.embeddedData;
          const hasEmbeddedTree = Boolean(embedded?.treeText);
          let sourceTree = hasEmbeddedTree ? null : (get().sourceTree ?? get().tree);
          let metadata = hasEmbeddedTree ? null : get().metadata;
          let alignment = hasEmbeddedTree ? null : get().alignment;
          let features: readonly GenomeFeature[] = hasEmbeddedTree ? [] : get().features;
          let recombination: readonly RecombinationInterval[] = hasEmbeddedTree ? [] : get().recombination;
          let totalParseMs = 0;

          if (embedded?.treeText) {
            const tr = await phyloWorker.call({
              type: 'parseTree',
              text: embedded.treeText,
              formatHint: embedded.treeFormat,
            });
            if (opToken !== latestTreeOpToken) return;
            sourceTree = tr.data.tree;
            metadata = tr.data.autoMetadata;
            totalParseMs += tr.elapsedMs;
          }
          if (!sourceTree) {
            throw new Error('This .vphy session contains view settings only — please load a tree first.');
          }
          if (embedded?.metadataText) {
            const mr = await phyloWorker.call({
              type: 'parseMetadata',
              text: embedded.metadataText,
              tree: sourceTree,
            });
            if (opToken !== latestTreeOpToken) return;
            metadata = mr.data.metadata;
            totalParseMs += mr.elapsedMs;
          }
          if (embedded?.fastaText) {
            const fr = await phyloWorker.call({ type: 'parseFasta', text: embedded.fastaText });
            if (opToken !== latestTreeOpToken) return;
            alignment = fr.data.alignment;
            totalParseMs += fr.elapsedMs;
          }
          if (embedded?.gff3Text) {
            const gr = await phyloWorker.call({ type: 'parseGff3', text: embedded.gff3Text });
            if (opToken !== latestTreeOpToken) return;
            features = gr.data.features;
            totalParseMs += gr.elapsedMs;
          }
          if (embedded?.recombinationText) {
            const rr = await phyloWorker.call({
              type: 'parseRecombination',
              text: embedded.recombinationText,
            });
            if (opToken !== latestTreeOpToken) return;
            recombination = rr.data.recombination;
            totalParseMs += rr.elapsedMs;
          }

          const restoreWarnings: string[] = [];
          let activeTree: PhyloTree = sourceTree;
          let restoredTopologyOps: readonly VphyTopologyOp[] = [];
          let restoredFullTreeSnapshot: FullTreeSnapshot | null = null;
          let focusFailed = false;

          if (isV2) {
            // Validate original tip identifiers if recorded
            if (session.originalTipIds && session.originalTipIds.length > 0) {
              const presentTips = new Set(getOriginalTipIds(sourceTree));
              const missingTips = session.originalTipIds.filter((id) => !presentTips.has(id));
              if (missingTips.length > 0) {
                restoreWarnings.push(
                  `${missingTips.length} saved tip identifier(s) were not found in the source tree.`
                );
              }
            }

            // Replay persistent topology edits & nested focus subtree stack
            const replay = replayTopologyOps(sourceTree, session.topologyOps);
            activeTree = replay.activeTree;
            focusFailed = replay.focusResolutionFailed;
            if (replay.unresolved.length > 0) {
              restoreWarnings.push(...replay.unresolved);
            }
            if (!focusFailed) {
              restoredTopologyOps = [...session.topologyOps];
              if (replay.fullTreeBeforeFocus) {
                const firstFocusIdx = session.topologyOps.findIndex((o) => o.op === 'focus-subtree');
                const opsBeforeFocus =
                  firstFocusIdx >= 0 ? session.topologyOps.slice(0, firstFocusIdx) : [];
                restoredFullTreeSnapshot = {
                  tree: replay.fullTreeBeforeFocus,
                  collapsedNodeIds: [],
                  pinnedMutationNodeIds: [],
                  customCladeLabels: {},
                  branchUnit: session.viewState.branchUnit ?? replay.fullTreeBeforeFocus.branchUnit,
                  calendarAnchor:
                    session.viewState.calendarAnchor ?? replay.fullTreeBeforeFocus.calendarAnchor ?? null,
                  topologyOps: opsBeforeFocus,
                };
              }
            } else {
              // Honest fallback: drop unresolvable focus ops
              restoredTopologyOps = session.topologyOps.filter((o) => o.op !== 'focus-subtree');
              restoredFullTreeSnapshot = null;
            }
          }

          // Resolve stable annotations by complete descendant tip-ID sets (never volatile node indexes)
          let resolvedCollapsedIds: readonly number[] = session.viewState.collapsedNodeIds ?? [];
          let resolvedPinnedMutIds: readonly number[] = session.viewState.pinnedMutationNodeIds ?? [];
          let resolvedCustomLabels: Readonly<Record<number, string>> =
            session.viewState.customCladeLabels ?? {};
          let resolvedFocalTipIds: readonly number[] = session.viewState.focalTipIds ?? [];
          let resolvedStudyIsolates: StudyIsolatesConfig | null =
            session.viewState.studyIsolates ?? { mode: 'off' };
          let resolvedMultiPanel: MultiPanelConfig | null = session.viewState.multiPanel ?? null;

          if (isV2) {
            const annResolved = resolveStableAnnotations(activeTree, session.stableAnnotations);
            resolvedCollapsedIds = annResolved.collapsedNodeIds;
            resolvedPinnedMutIds = annResolved.pinnedMutationNodeIds;
            resolvedCustomLabels = annResolved.customCladeLabels;
            resolvedFocalTipIds = annResolved.focalTipIds;
            if (annResolved.unresolved.length > 0) {
              restoreWarnings.push(...annResolved.unresolved);
            }
            if (resolvedStudyIsolates?.mode === 'pinned') {
              resolvedStudyIsolates = {
                mode: 'pinned',
                tipIds: annResolved.studyIsolateTipIds,
              };
            }
            if (resolvedMultiPanel && resolvedMultiPanel.mode === 'overview-inset') {
              resolvedMultiPanel = {
                ...resolvedMultiPanel,
                insetCladeTipIds:
                  annResolved.insetCladeTipIds.length > 0
                    ? annResolved.insetCladeTipIds
                    : resolvedMultiPanel.insetCladeTipIds,
                overviewHighlightTipIds:
                  annResolved.overviewHighlightTipIds.length > 0
                    ? annResolved.overviewHighlightTipIds
                    : resolvedMultiPanel.overviewHighlightTipIds,
              };
            }
          }

          const restoredSupportMode: SupportDisplayMode =
            session.viewState.supportDisplayMode ??
            (session.viewState.showNodeSupports === false ? 'off' : 'node-dots');
          const restoredGenomeMode: GenomeTrackMode =
            session.viewState.genomeTrackMode ??
            (session.viewState.showSnpTrack ? 'snp-matrix' : 'off');
          const restoredPalette = session.viewState.palette ?? 'nature-editorial';
          const restoredSourceColors =
            (isV2 && session.sourceCategoryColors) ||
            (metadata
              ? buildSourceCategoryColorMap(
                  metadata.columns,
                  restoredPalette,
                  session.viewState.tracks.map((t) => t.column)
                )
              : {});

          const savedJournalMeta =
            isV2 && session.journalProfile && session.journalProfile.revision !== JOURNAL_REGISTRY_REVISION
              ? session.journalProfile
              : null;

          const restoredViewBase: VphyViewState = {
            ...DEFAULT_VIEW_STATE,
            ...session.viewState,
            collapsedNodeIds: resolvedCollapsedIds,
            pinnedMutationNodeIds: resolvedPinnedMutIds,
            customCladeLabels: resolvedCustomLabels,
            focalTipIds: resolvedFocalTipIds,
            studyIsolates: resolvedStudyIsolates,
            multiPanel: resolvedMultiPanel,
            searchQuery: isV2 ? session.persistentSearchQuery : session.viewState.searchQuery,
            selectedNodeId: null,
            highlightedTipIds: [],
            journalProfileId:
              (isV2 ? session.journalProfile?.profileId : undefined) ??
              session.viewState.journalProfileId ??
              'generic',
            journalStage:
              (isV2 ? session.journalProfile?.stage : undefined) ??
              session.viewState.journalStage ??
              null,
            journalRuleOverrides:
              (isV2 ? session.journalProfile?.localOverrides : undefined) ??
              session.viewState.journalRuleOverrides ??
              [],
            supportDisplayMode: restoredSupportMode,
            showNodeSupports: restoredSupportMode !== 'off',
            genomeTrackMode: restoredGenomeMode,
            showSnpTrack: restoredGenomeMode === 'snp-matrix',
            showGenomeMutations:
              session.viewState.showGenomeMutations ?? (restoredGenomeMode === 'lollipop-strip'),
            showGenomeMap:
              session.viewState.showGenomeMap !== undefined
                ? session.viewState.showGenomeMap
                : restoredGenomeMode === 'lollipop-strip' && features.length > 0,
            genomeMutationStyle: session.viewState.genomeMutationStyle ?? 'lollipops',
            mutationGeneFilter: session.viewState.mutationGeneFilter ?? null,
            branchUnit: session.viewState.branchUnit ?? activeTree.branchUnit,
            calendarAnchor: session.viewState.calendarAnchor ?? activeTree.calendarAnchor ?? null,
            supportType: session.viewState.supportType ?? activeTree.defaultSupportType,
            supportScale: session.viewState.supportScale ?? 'auto',
          };

          const derived = await refreshDerivedForTree(
            activeTree,
            metadata,
            alignment,
            features,
            restoredViewBase
          );
          if (opToken !== latestTreeOpToken) return;

          const inferredUnit = inferBranchUnit(activeTree, derived.temporal);
          const restoredUnit: BranchUnit =
            restoredViewBase.branchUnit && restoredViewBase.branchUnit !== 'unknown'
              ? restoredViewBase.branchUnit
              : inferredUnit.branchUnit;
          const restoredView: VphyViewState = {
            ...restoredViewBase,
            branchUnit: restoredUnit,
            calendarAnchor: restoredViewBase.calendarAnchor ?? inferredUnit.calendarAnchor ?? null,
            layoutMode:
              restoredViewBase.layoutMode === 'time-scaled' && restoredUnit !== 'years'
                ? 'rectangular'
                : restoredViewBase.layoutMode,
          };
          const branchUnitConfirmed = restoredUnit !== 'unknown';

          const computed = recomputeScene({
            sourceTree,
            tree: activeTree,
            metadata,
            alignment,
            features,
            recombination,
            parsimony: derived.parsimony,
            dateByTipName: derived.dateByTipName,
            searchMatches: derived.searchMatches,
            sourceCategoryColors: restoredSourceColors,
            savedSessionJournalMeta: savedJournalMeta,
            branchUnitConfirmed,
            fullTreeSnapshot: restoredFullTreeSnapshot,
            viewState: restoredView,
          });

          set((prev) => ({
            datasetName: session.name,
            activeDemoId: null,
            busy: false,
            busyMessage: '',
            viewRevision: prev.viewRevision + 1,
            sourceTree,
            topologyOps: restoredTopologyOps,
            sourceCategoryColors: restoredSourceColors,
            tree: activeTree,
            metadata,
            alignment,
            features,
            recombination,
            temporal: derived.temporal,
            parsimony: derived.parsimony,
            searchMatches: derived.searchMatches,
            searchRegexError: null,
            dateByTipName: derived.dateByTipName,
            scene: computed.scene,
            scopedCounts: computed.scopedCounts,
            preflightReport: computed.preflightReport,
            pendingJournalPreview: null,
            journalUndoSnapshot: null,
            savedSessionJournalMeta: savedJournalMeta,
            vphyRestoreWarnings: restoreWarnings,
            lastExportPdfBytes: null,
            branchUnitConfirmed,
            fullTreeSnapshot: hasEmbeddedTree ? restoredFullTreeSnapshot : prev.fullTreeSnapshot,
            rootHistory: hasEmbeddedTree ? [] : prev.rootHistory,
            rawTexts: embedded ? { ...embedded } : prev.rawTexts,
            viewState: restoredView,
            cameraResetNonce: embedded ? prev.cameraResetNonce + 1 : prev.cameraResetNonce,
            metrics: {
              lastWorkerParseMs: totalParseMs,
              lastLayoutMs: computed.layoutMs,
              lastOpLabel: focusFailed
                ? 'Restored source tree (saved focus unresolved)'
                : restoredFullTreeSnapshot
                  ? `Restored focused subtree (${activeTree.tipCount}/${sourceTree.tipCount} tips)`
                  : 'Restored .vphy',
            },
          }));

          // Honest fallback toast: NEVER emit an unqualified "Restored session" when saved view/annotations were lost
          if (focusFailed || restoreWarnings.length > 0) {
            showToast(
              `Loaded with ${restoreWarnings.length} unresolved item${restoreWarnings.length === 1 ? '' : 's'} — see restore notice`
            );
          } else if (restoredFullTreeSnapshot) {
            showToast(
              `Restored "${session.name}" (${activeTree.tipCount}/${sourceTree.tipCount} focused tips)`
            );
          } else {
            showToast(`Restored session "${session.name}"`);
          }
          return;
        }

        const prevState = get();
        const treeFile = classified.find((f) => f.kind === 'tree');
        const metaFile = classified.find((f) => f.kind === 'metadata');
        const fastaFile = classified.find((f) => f.kind === 'fasta');
        const gffFile = classified.find((f) => f.kind === 'gff3');
        const recombFile = classified.find((f) => f.kind === 'recombination');

        const isNewTree = Boolean(treeFile);
        let sourceTree = isNewTree ? null : (prevState.sourceTree ?? prevState.tree);
        let tree = prevState.tree;
        let metadata = isNewTree ? null : prevState.metadata;
        let alignment = isNewTree ? null : prevState.alignment;
        let features: readonly GenomeFeature[] = isNewTree ? [] : prevState.features;
        let recombination: readonly RecombinationInterval[] = isNewTree ? [] : prevState.recombination;
        let rawTexts: RawDatasetTexts | null = isNewTree
          ? null
          : prevState.rawTexts
            ? { ...prevState.rawTexts }
            : null;
        let totalParseMs = 0;

        if (treeFile) {
          const tr = await phyloWorker.call({ type: 'parseTree', text: treeFile.text });
          if (opToken !== latestTreeOpToken) return;
          tree = tr.data.tree;
          sourceTree = tr.data.tree;
          metadata = tr.data.autoMetadata;
          totalParseMs += tr.elapsedMs;
          rawTexts = {
            treeText: treeFile.text,
            treeFormat: tree.sourceFormat,
          };
        }

        if (metaFile) {
          // Join metadata against full sourceTree when available so source counts stay accurate even during focus!
          const mr = await phyloWorker.call({
            type: 'parseMetadata',
            text: metaFile.text,
            tree: sourceTree ?? tree,
          });
          if (opToken !== latestTreeOpToken) return;
          metadata = mr.data.metadata;
          totalParseMs += mr.elapsedMs;
          if (rawTexts) rawTexts.metadataText = metaFile.text;
        }

        if (fastaFile) {
          const fr = await phyloWorker.call({ type: 'parseFasta', text: fastaFile.text });
          if (opToken !== latestTreeOpToken) return;
          alignment = fr.data.alignment;
          totalParseMs += fr.elapsedMs;
          if (rawTexts) rawTexts.fastaText = fastaFile.text;
        }

        if (gffFile) {
          const gr = await phyloWorker.call({ type: 'parseGff3', text: gffFile.text });
          if (opToken !== latestTreeOpToken) return;
          features = gr.data.features;
          totalParseMs += gr.elapsedMs;
          if (rawTexts) rawTexts.gff3Text = gffFile.text;
        }

        if (recombFile) {
          const rr = await phyloWorker.call({ type: 'parseRecombination', text: recombFile.text });
          if (opToken !== latestTreeOpToken) return;
          recombination = rr.data.recombination;
          totalParseMs += rr.elapsedMs;
          if (rawTexts) rawTexts.recombinationText = recombFile.text;
        }

        if (!tree) {
          throw new Error('Please drop or open a phylogenetic tree (.nwk, .nexus, or Auspice .json) first.');
        }

        // Key invariant: HOT-RELOAD metadata WITHOUT resetting rooting, zoom, collapsed clades, or color maps!
        // Conversely, loading a NEW tree resets ALL dataset-scoped styling, pins, spotlight, and custom clades!
        let nextViewState: VphyViewState;
        let nextSourceCategoryColors = prevState.sourceCategoryColors;
        if (isNewTree) {
          const hasHpd = tree.annotations.some((a) => Boolean(a?.height95Hpd));
          const paletteId = DEFAULT_VIEW_STATE.palette ?? 'nature-editorial';
          const tracks = mergeTracksPreservingColors([], metadata, undefined, paletteId);
          nextSourceCategoryColors = metadata
            ? buildSourceCategoryColorMap(
                metadata.columns,
                paletteId,
                tracks.map((t) => t.column)
              )
            : {};
          const layoutMode: TreeLayoutMode =
            hasHpd || tree.branchUnit === 'years' ? 'time-scaled' : 'rectangular';
          const preset: JournalPresetId = alignment ? 'a4-landscape' : 'double-column';
          const pSpec = JOURNAL_PRESETS[preset];
          nextViewState = {
            ...DEFAULT_VIEW_STATE,
            layoutMode,
            journalPreset: preset,
            widthMm: pSpec.widthMm,
            heightMm: pSpec.heightMm,
            branchUnit: tree.branchUnit,
            calendarAnchor: tree.calendarAnchor ?? null,
            supportType: tree.defaultSupportType,
            supportScale: 'auto',
            supportDisplayMode: 'node-dots',
            tracks,
            showHpdBars: hasHpd,
            genomeTrackMode: alignment !== null ? 'snp-matrix' : 'off',
            showSnpTrack: alignment !== null,
            showGenomeMap: features.length > 0,
            showRecombination: recombination.length > 0,
            showCladeInspector: alignment !== null,
          };
        } else {
          const paletteId = prevState.viewState.palette ?? 'nature-editorial';
          const mergedTracks = mergeTracksPreservingColors(
            prevState.viewState.tracks,
            metadata,
            undefined,
            paletteId
          );
          if (metaFile && metadata) {
            nextSourceCategoryColors = buildSourceCategoryColorMap(
              metadata.columns,
              paletteId,
              mergedTracks.map((t) => t.column),
              prevState.sourceCategoryColors
            );
          }
          const prevGenomeMode =
            prevState.viewState.genomeTrackMode ??
            (prevState.viewState.showSnpTrack ? 'snp-matrix' : 'off');
          const nextGenomeMode: GenomeTrackMode = fastaFile
            ? prevGenomeMode === 'lollipop-strip'
              ? 'lollipop-strip'
              : 'snp-matrix'
            : prevGenomeMode;
          const prevRef = prevState.viewState.referenceTipName ?? null;
          const nextRef =
            prevRef && alignment && alignment.nameToIndex[prevRef] !== undefined ? prevRef : null;
          nextViewState = {
            ...prevState.viewState,
            tracks: mergedTracks,
            genomeTrackMode: nextGenomeMode,
            showSnpTrack: nextGenomeMode === 'snp-matrix',
            showGenomeMap: gffFile ? true : prevState.viewState.showGenomeMap,
            showRecombination: recombFile ? true : prevState.viewState.showRecombination,
            showCladeInspector: fastaFile ? true : prevState.viewState.showCladeInspector,
            referenceTipName: nextRef,
          };
        }

        const derived = await refreshDerivedForTree(tree, metadata, alignment, features, nextViewState);
        if (opToken !== latestTreeOpToken) return;
        const inferredUnit = inferBranchUnit(tree, derived.temporal);
        const resolvedBranchUnit: BranchUnit =
          !isNewTree && prevState.viewState.branchUnit === 'years'
            ? 'years'
            : inferredUnit.branchUnit;
        const resolvedCalendarAnchor =
          inferredUnit.calendarAnchor ?? nextViewState.calendarAnchor ?? tree.calendarAnchor ?? null;
        const resolvedLayoutMode: TreeLayoutMode =
          nextViewState.layoutMode === 'time-scaled' && resolvedBranchUnit !== 'years'
            ? 'rectangular'
            : nextViewState.layoutMode;

        const finalizedViewState: VphyViewState = {
          ...nextViewState,
          layoutMode: resolvedLayoutMode,
          branchUnit: resolvedBranchUnit,
          calendarAnchor: resolvedCalendarAnchor,
        };
        const branchUnitConfirmed = resolvedBranchUnit !== 'unknown';

        const computed = recomputeScene({
          sourceTree: sourceTree ?? tree,
          tree,
          metadata,
          alignment,
          features,
          recombination,
          parsimony: derived.parsimony,
          dateByTipName: derived.dateByTipName,
          searchMatches: derived.searchMatches,
          sourceCategoryColors: nextSourceCategoryColors,
          savedSessionJournalMeta: isNewTree ? null : prevState.savedSessionJournalMeta,
          branchUnitConfirmed,
          fullTreeSnapshot: isNewTree ? null : prevState.fullTreeSnapshot,
          viewState: finalizedViewState,
        });

        set((prev) => ({
          datasetName: treeFile ? treeFile.name.replace(/\.[^.]+$/, '') : prev.datasetName,
          activeDemoId: null,
          busy: false,
          busyMessage: '',
          viewRevision: prev.viewRevision + 1,
          sourceTree: sourceTree ?? tree,
          topologyOps: isNewTree ? [] : prev.topologyOps,
          sourceCategoryColors: nextSourceCategoryColors,
          tree,
          metadata,
          alignment,
          features,
          recombination,
          temporal: derived.temporal,
          parsimony: derived.parsimony,
          searchMatches: derived.searchMatches,
          searchRegexError: isNewTree ? null : prev.searchRegexError,
          dateByTipName: derived.dateByTipName,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          pendingJournalPreview: isNewTree ? null : prev.pendingJournalPreview,
          savedSessionJournalMeta: isNewTree ? null : prev.savedSessionJournalMeta,
          vphyRestoreWarnings: isNewTree ? [] : prev.vphyRestoreWarnings,
          lastExportPdfBytes: isNewTree ? null : prev.lastExportPdfBytes,
          branchUnitConfirmed,
          fullTreeSnapshot: isNewTree ? null : prev.fullTreeSnapshot,
          rootHistory: isNewTree ? [] : prev.rootHistory,
          rawTexts,
          viewState: finalizedViewState,
          // NEVER reset camera zoom/pan when hot-reloading metadata/tracks!
          cameraResetNonce: isNewTree ? prev.cameraResetNonce + 1 : prev.cameraResetNonce,
          metrics: {
            lastWorkerParseMs: totalParseMs,
            lastLayoutMs: computed.layoutMs,
            lastOpLabel: isNewTree
              ? `Parsed ${tree.tipCount.toLocaleString()} tips (${totalParseMs.toFixed(0)} ms)`
              : 'Hot-reloaded auxiliary data',
          },
        }));

        if (!isNewTree && metaFile && metadata) {
          showToast(
            `Hot-reloaded metadata (${computed.scopedCounts.active.matchedTips}/${computed.scopedCounts.active.totalTips} active tips matched — view preserved)`
          );
        } else {
          showToast(`Loaded ${files.map((f) => f.name).join(', ')} (${totalParseMs.toFixed(0)} ms)`);
        }
      } catch (err) {
        if (opToken !== latestTreeOpToken) return;
        set({
          busy: false,
          busyMessage: '',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },

    updateViewState: (patch) => {
      const s = get();
      const touchesPresetStyle =
        patch.editorialPreset === undefined &&
        PRESET_STYLE_KEYS.some((k) => patch[k] !== undefined);

      // Keep supportDisplayMode <-> showNodeSupports and genomeTrackMode <-> showSnpTrack in lockstep
      const syncedSupport: Partial<VphyViewState> =
        patch.supportDisplayMode !== undefined && patch.showNodeSupports === undefined
          ? { showNodeSupports: patch.supportDisplayMode !== 'off' }
          : patch.showNodeSupports !== undefined && patch.supportDisplayMode === undefined
            ? {
                supportDisplayMode: patch.showNodeSupports
                  ? s.viewState.supportDisplayMode && s.viewState.supportDisplayMode !== 'off'
                    ? s.viewState.supportDisplayMode
                    : 'node-dots'
                  : 'off',
              }
            : {};

      const syncedGenome: Partial<VphyViewState> =
        patch.genomeTrackMode !== undefined
          ? {
              ...(patch.showSnpTrack === undefined
                ? { showSnpTrack: patch.genomeTrackMode === 'snp-matrix' }
                : {}),
              ...(patch.showGenomeMutations === undefined
                ? { showGenomeMutations: patch.genomeTrackMode === 'lollipop-strip' && s.alignment !== null }
                : {}),
              ...(patch.genomeTrackMode === 'lollipop-strip' &&
              patch.showGenomeMap === undefined &&
              s.features.length > 0 &&
              !s.viewState.showGenomeMap
                ? { showGenomeMap: true }
                : {}),
            }
          : patch.showSnpTrack !== undefined && patch.genomeTrackMode === undefined
            ? {
                genomeTrackMode: patch.showSnpTrack
                  ? 'snp-matrix'
                  : s.viewState.genomeTrackMode === 'snp-matrix'
                    ? 'off'
                    : (s.viewState.genomeTrackMode ?? 'off'),
                ...(patch.showSnpTrack && patch.showGenomeMutations === undefined
                  ? { showGenomeMutations: false }
                  : {}),
              }
            : patch.showGenomeMutations === true && s.viewState.genomeTrackMode === 'snp-matrix'
              ? { genomeTrackMode: 'lollipop-strip', showSnpTrack: false }
              : {};

      const nextViewState: VphyViewState = {
        ...s.viewState,
        ...patch,
        ...syncedSupport,
        ...syncedGenome,
        ...(touchesPresetStyle ? { editorialPreset: 'custom' as const } : {}),
      };
      const branchUnitConfirmed =
        patch.branchUnit !== undefined ? patch.branchUnit !== 'unknown' : s.branchUnitConfirmed;
      const nextGenericDims =
        (nextViewState.journalProfileId ?? 'generic') === 'generic' &&
        (patch.widthMm !== undefined ||
          patch.heightMm !== undefined ||
          patch.journalPreset !== undefined)
          ? {
              journalPreset: nextViewState.journalPreset,
              widthMm: nextViewState.widthMm,
              heightMm: nextViewState.heightMm,
            }
          : s.genericCustomDimensions;

      const computed = recomputeScene({
        ...s,
        branchUnitConfirmed,
        lastExportPdfBytes: null,
        viewState: nextViewState,
      });
      const shouldRefit =
        (patch.autoFitHeight !== undefined && patch.autoFitHeight !== s.viewState.autoFitHeight) ||
        (patch.widthMm !== undefined && patch.widthMm !== s.viewState.widthMm) ||
        (patch.heightMm !== undefined && patch.heightMm !== s.viewState.heightMm);

      set({
        viewRevision: s.viewRevision + 1,
        branchUnitConfirmed,
        genericCustomDimensions: nextGenericDims,
        lastExportPdfBytes: null,
        viewState: nextViewState,
        scene: computed.scene,
        scopedCounts: computed.scopedCounts,
        preflightReport: computed.preflightReport,
        cameraResetNonce: shouldRefit ? s.cameraResetNonce + 1 : s.cameraResetNonce,
        metrics: { ...s.metrics, lastLayoutMs: computed.layoutMs },
      });
    },

    setPalette: (palette) => {
      const s = get();
      const tracks = mergeTracksPreservingColors(
        s.viewState.tracks,
        s.metadata,
        undefined,
        palette,
        true
      );
      const nextSourceColors = s.metadata
        ? buildSourceCategoryColorMap(
            s.metadata.columns,
            palette,
            tracks.map((t) => t.column)
          )
        : {};
      const nextViewState: VphyViewState = {
        ...s.viewState,
        palette,
        tracks,
        editorialPreset: 'custom',
      };
      const computed = recomputeScene({
        ...s,
        sourceCategoryColors: nextSourceColors,
        lastExportPdfBytes: null,
        viewState: nextViewState,
      });
      set({
        viewRevision: s.viewRevision + 1,
        sourceCategoryColors: nextSourceColors,
        lastExportPdfBytes: null,
        viewState: nextViewState,
        scene: computed.scene,
        scopedCounts: computed.scopedCounts,
        preflightReport: computed.preflightReport,
        metrics: { ...s.metrics, lastLayoutMs: computed.layoutMs },
      });
    },

    applyEditorialPreset: (preset) => {
      const s = get();
      if (!s.tree) return;
      const palette: EditorialPaletteId =
        preset === 'classic-monograph' ? 'monochrome-accent' : 'nature-editorial';
      const catCols = (s.metadata?.columns ?? []).filter((c) => c.kind === 'categorical');
      const lowCardCols = catCols.filter((c) => {
        const len = c.uniqueValues?.length ?? 0;
        return len >= 2 && len <= 12 && !isBinaryFlagColumn(c.name, c.uniqueValues ?? []);
      });
      const shapeCols = lowCardCols.filter((c) => (c.uniqueValues?.length ?? 0) <= 6);

      const baseTracks = mergeTracksPreservingColors(
        s.viewState.tracks,
        s.metadata,
        undefined,
        palette,
        true
      );
      const nextSourceColors = s.metadata
        ? buildSourceCategoryColorMap(
            s.metadata.columns,
            palette,
            baseTracks.map((t) => t.column),
            palette === (s.viewState.palette ?? 'nature-editorial') ? s.sourceCategoryColors : undefined
          )
        : {};

      const commitPreset = (patch: Partial<VphyViewState>, toastMsg: string) => {
        const nextViewState: VphyViewState = {
          ...s.viewState,
          ...patch,
        };
        const computed = recomputeScene({
          ...s,
          sourceCategoryColors: nextSourceColors,
          lastExportPdfBytes: null,
          viewState: nextViewState,
        });
        set({
          viewRevision: s.viewRevision + 1,
          sourceCategoryColors: nextSourceColors,
          lastExportPdfBytes: null,
          viewState: nextViewState,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          metrics: { ...s.metrics, lastLayoutMs: computed.layoutMs },
        });
        showToast(toastMsg);
      };

      const primaryCladeCol =
        lowCardCols.find((c) => /clade|lineage|subclade|genotype|subtype/i.test(c.name)) ??
        lowCardCols[0] ??
        null;

      if (preset === 'study-isolates') {
        const hiddenTracks = baseTracks.map((t) => ({ ...t, visible: false }));
        const nextLayout: TreeLayoutMode =
          s.viewState.layoutMode === 'circular' ? 'rectangular' : s.viewState.layoutMode;
        const shapeCol =
          shapeCols.find((c) => /host|species|source|state|region|country|shape/i.test(c.name)) ??
          shapeCols[0] ??
          null;
        commitPreset(
          {
            editorialPreset: 'study-isolates',
            layoutMode: nextLayout,
            palette,
            branchGeometry: 'orthogonal',
            branchStrokePt: 0.7,
            tipAlignment: 'aligned',
            branchColorMode: 'clade-consensus',
            colorBranchesBy: null,
            tipNodeColorBy: null,
            tipNodeShapeBy: shapeCol?.name ?? null,
            horizontalTrackHeaders: true,
            spotlight: null,
            supportDisplayMode: 'node-dots',
            showNodeSupports: true,
            showCladeWashes: false,
            branchMutationMode: 'off',
            genomeTrackMode: 'off',
            tipLabelMode: 'all',
            showTipLabels: true,
            showSnpTrack: false,
            showGenomeMap: false,
            showGenomeMutations: false,
            mutationGeneFilter: null,
            showRecombination: false,
            tracks: hiddenTracks,
            // Preserve explicit Study Isolates configuration — NEVER auto-infer from year, country, or search!
            studyIsolates: s.viewState.studyIsolates ?? { mode: 'off' },
          },
          'Applied Study Isolates preset (0.7 pt neutral branches, shape fallback, bold study isolates)'
        );
        return;
      }

      if (preset === 'editorial-minimal') {
        const shapeCol =
          shapeCols.find(
            (c) =>
              c.name !== primaryCladeCol?.name &&
              /host|species|source|state|region|country/i.test(c.name)
          ) ??
          shapeCols.find((c) => c.name !== primaryCladeCol?.name) ??
          null;
        const hiddenTracks = baseTracks.map((t) => ({ ...t, visible: false }));
        commitPreset(
          {
            editorialPreset: 'editorial-minimal',
            palette,
            branchGeometry: 'curved',
            tipAlignment: 'at-tips',
            branchColorMode: 'fitch-ancestral',
            colorBranchesBy: primaryCladeCol?.name ?? null,
            tipNodeColorBy: primaryCladeCol?.name ?? null,
            tipNodeShapeBy: shapeCol?.name ?? null,
            spotlight: null,
            supportDisplayMode: 'node-dots',
            showNodeSupports: true,
            showCladeWashes: false,
            branchMutationMode: 'off',
            genomeTrackMode: 'off',
            tipLabelMode: 'auto',
            showTipLabels: true,
            showSnpTrack: false,
            showGenomeMap: false,
            showGenomeMutations: false,
            mutationGeneFilter: null,
            showRecombination: false,
            tracks: hiddenTracks,
          },
          'Applied Editorial Minimal preset (curved branches + tip markers)'
        );
        return;
      }

      if (preset === 'spotlight-focus') {
        const hasSelection =
          s.searchMatches.length > 0 ||
          (s.viewState.focalTipIds?.length ?? 0) > 0 ||
          s.viewState.highlightedTipIds.length > 0;
        const focalCol =
          lowCardCols.find((c) => /season|year|wave|epoch|group|clade|lineage|subclade/i.test(c.name)) ??
          lowCardCols[0] ??
          null;
        const candidateVals = (focalCol?.uniqueValues ?? []).filter(
          (v) => !/^(outgroup|unknown|other|na|none|unassigned|context)$/i.test(v.trim())
        );
        const focalVal =
          candidateVals.length > 0
            ? candidateVals[candidateVals.length - 1]!
            : focalCol?.uniqueValues?.[0] ?? null;

        const spotlight = hasSelection
          ? ({ mode: 'selection' } as const)
          : focalCol && focalVal
            ? ({ mode: 'metadata', column: focalCol.name, values: [focalVal] } as const)
            : null;

        // Keep at most 2 compact categorical strips so Spotlight callout cells read cleanly
        const keptCols = new Set<string>();
        if (focalCol) keptCols.add(focalCol.name);
        for (const c of shapeCols) {
          if (keptCols.size >= 2) break;
          keptCols.add(c.name);
        }
        const spotlightTracks = baseTracks.map((t) => ({
          ...t,
          visible: keptCols.has(t.column),
        }));

        commitPreset(
          {
            editorialPreset: 'spotlight-focus',
            palette,
            branchGeometry: 'orthogonal',
            tipAlignment: 'aligned',
            branchColorMode: 'fitch-ancestral',
            colorBranchesBy: focalCol?.name ?? s.viewState.colorBranchesBy,
            tipNodeColorBy: focalCol?.name ?? null,
            tipNodeShapeBy: null,
            spotlight,
            spotlightTrackLayout: s.viewState.spotlightTrackLayout ?? 'callout-cells',
            supportDisplayMode: 'node-dots',
            showNodeSupports: true,
            showCladeWashes: false,
            branchMutationMode: 'off',
            genomeTrackMode: 'off',
            tipLabelMode: 'auto',
            showTipLabels: true,
            showSnpTrack: false,
            showGenomeMap: false,
            showGenomeMutations: false,
            mutationGeneFilter: null,
            showRecombination: false,
            tracks: spotlightTracks,
          },
          spotlight?.mode === 'metadata'
            ? `Spotlight Focus: ${spotlight.column} = ${spotlight.values.join(', ')}`
            : 'Applied Spotlight Focus preset'
        );
        return;
      }

      if (preset === 'lineage-mutations') {
        const hiddenTracks = baseTracks.map((t) => ({ ...t, visible: false }));
        const hasGenomeData = s.alignment !== null || s.features.length > 0;
        const nextLayout: TreeLayoutMode =
          s.viewState.layoutMode === 'circular' ? 'rectangular' : s.viewState.layoutMode;
        commitPreset(
          {
            editorialPreset: 'lineage-mutations',
            layoutMode: nextLayout,
            palette,
            branchGeometry: 'orthogonal',
            tipAlignment: 'aligned',
            branchColorMode: 'fitch-ancestral',
            colorBranchesBy: primaryCladeCol?.name ?? null,
            tipNodeColorBy: primaryCladeCol?.name ?? null,
            tipNodeShapeBy: null,
            spotlight: null,
            supportDisplayMode: 'node-dots',
            showNodeSupports: true,
            showCladeWashes: false,
            branchMutationMode: s.alignment ? 'major-clades' : 'off',
            branchMutationFilter:
              s.alignment?.alphabet === 'aa' || s.features.length > 0 ? 'nonsyn-aa' : 'all-nt',
            branchMutationSynapomorphiesOnly: true,
            branchMutationMaxPerBranch: 3,
            genomeTrackMode: hasGenomeData ? 'lollipop-strip' : 'off',
            lollipopPosition: 'top',
            tipLabelMode: 'auto',
            showTipLabels: true,
            showSnpTrack: false,
            showGenomeMap: s.features.length > 0,
            showGenomeMutations: s.alignment !== null,
            mutationGeneFilter: null,
            tracks: hiddenTracks,
          },
          hasGenomeData
            ? 'Applied Lineage Mutations preset (inline pills + top Genome Strip)'
            : 'Applied Lineage Mutations preset (load FASTA/GFF3 to display branch mutation callouts)'
        );
        return;
      }

      if (preset === 'classic-monograph') {
        const hiddenTracks = baseTracks.map((t) => ({ ...t, visible: false }));
        const nextLayout: TreeLayoutMode =
          s.viewState.layoutMode === 'circular' ? 'rectangular' : s.viewState.layoutMode;
        commitPreset(
          {
            editorialPreset: 'classic-monograph',
            layoutMode: nextLayout,
            palette: 'monochrome-accent',
            branchGeometry: 'orthogonal',
            tipAlignment: 'at-tips',
            branchColorMode: 'clade-consensus',
            colorBranchesBy: null,
            tipNodeColorBy: null,
            tipNodeShapeBy: null,
            spotlight: null,
            supportDisplayMode: 'branch-weight',
            showNodeSupports: true,
            supportLabelDisplay: 'off',
            showCladeWashes: true,
            branchMutationMode: 'off',
            genomeTrackMode: 'off',
            tipLabelMode: 'all',
            showTipLabels: true,
            showSnpTrack: false,
            showGenomeMap: false,
            showGenomeMutations: false,
            mutationGeneFilter: null,
            showRecombination: false,
            tracks: hiddenTracks,
          },
          'Applied Classic Monograph preset (Support-by-Weight + soft clade washes)'
        );
        return;
      }

      // surveillance-matrix: harmonized full workbench plate
      let autoCount = 0;
      const matrixTracks = baseTracks.map((t) => {
        const colMeta = s.metadata?.columns.find((c) => c.name === t.column);
        const allow = colMeta ? shouldAutoEnableMetadataColumn(colMeta) : false;
        const visible = allow && autoCount < 6;
        if (visible) autoCount++;
        return { ...t, visible };
      });
      commitPreset(
        {
          editorialPreset: 'surveillance-matrix',
          palette,
          branchGeometry: 'orthogonal',
          tipAlignment: 'aligned',
          branchColorMode: 'clade-consensus',
          tipNodeColorBy: null,
          tipNodeShapeBy: null,
          spotlight: null,
          supportDisplayMode: 'node-dots',
          showNodeSupports: true,
          showCladeWashes: false,
          branchMutationMode: 'off',
          genomeTrackMode: s.alignment !== null ? 'snp-matrix' : 'off',
          tipLabelMode: 'auto',
          showTipLabels: true,
          tracks: matrixTracks,
          showSnpTrack: s.alignment !== null,
          showGenomeMap: s.features.length > 0,
          showGenomeMutations: false,
          mutationGeneFilter: null,
          showRecombination: s.recombination.length > 0,
        },
        'Applied Surveillance Matrix preset'
      );
    },

    clearSelections: () => {
      const s = get();
      if (
        s.viewState.selectedNodeId === null &&
        s.viewState.highlightedTipIds.length === 0 &&
        s.searchMatches.length === 0 &&
        s.viewState.searchQuery === '' &&
        s.searchRegexError === null
      ) {
        return;
      }
      const nextViewState: VphyViewState = {
        ...s.viewState,
        selectedNodeId: null,
        highlightedTipIds: [],
        searchQuery: '',
      };
      const computed = recomputeScene({
        ...s,
        searchMatches: [],
        viewState: nextViewState,
      });
      set({
        viewRevision: s.viewRevision + 1,
        searchMatches: [],
        searchRegexError: null,
        viewState: nextViewState,
        scene: computed.scene,
        scopedCounts: computed.scopedCounts,
        preflightReport: computed.preflightReport,
        metrics: { ...s.metrics, lastLayoutMs: computed.layoutMs },
      });
    },

    setJournalPreset: (preset) => {
      const spec = JOURNAL_PRESETS[preset];
      get().updateViewState({
        journalPreset: preset,
        widthMm: spec.widthMm,
        heightMm: spec.heightMm,
      });
      set((prev) => ({ cameraResetNonce: prev.cameraResetNonce + 1 }));
    },

    selectJournalProfile: (profileId) => {
      const s = get();
      const prevProfileId = s.viewState.journalProfileId ?? 'generic';
      if (profileId === prevProfileId) {
        set({ pendingJournalPreview: null });
        return;
      }

      const undoSnapshot: Partial<VphyViewState> = {
        journalProfileId: prevProfileId,
        journalStage: s.viewState.journalStage ?? null,
        journalLayoutSource: s.viewState.journalLayoutSource ?? null,
        journalPreset: s.viewState.journalPreset,
        widthMm: s.viewState.widthMm,
        heightMm: s.viewState.heightMm,
        autoFitHeight: s.viewState.autoFitHeight ?? false,
        tipFontPtOverride: s.viewState.tipFontPtOverride ?? null,
        keyFontPtOverride: s.viewState.keyFontPtOverride ?? null,
        panelFontPtOverride: s.viewState.panelFontPtOverride ?? null,
        branchStrokePt: s.viewState.branchStrokePt ?? null,
        leaderStrokePtOverride: s.viewState.leaderStrokePtOverride ?? null,
        showTipLeaderLines: s.viewState.showTipLeaderLines ?? true,
        branchGeometry: s.viewState.branchGeometry ?? 'orthogonal',
        horizontalTrackHeaders: s.viewState.horizontalTrackHeaders ?? false,
        supportDisplayMode: s.viewState.supportDisplayMode ?? 'node-dots',
        showNodeSupports: s.viewState.showNodeSupports,
        exportPackaging: s.viewState.exportPackaging,
        tiffDpi: s.viewState.tiffDpi,
      };

      const savedGenericDims =
        prevProfileId === 'generic'
          ? {
              journalPreset: s.viewState.journalPreset,
              widthMm: s.viewState.widthMm,
              heightMm: s.viewState.heightMm,
            }
          : s.genericCustomDimensions;

      // Returning to Generic restores remembered custom dimensions and clears journal-only overrides
      // without touching source data, topology, focus membership, support semantics, or user pins.
      if (profileId === 'generic') {
        const restoredDims = savedGenericDims ?? {
          journalPreset: s.viewState.journalPreset,
          widthMm: s.viewState.widthMm,
          heightMm: s.viewState.heightMm,
        };
        const nextViewState: VphyViewState = {
          ...s.viewState,
          journalProfileId: 'generic',
          journalStage: null,
          journalLayoutSource: null,
          journalPreset: restoredDims.journalPreset,
          widthMm: restoredDims.widthMm,
          heightMm: restoredDims.heightMm,
          tipFontPtOverride: null,
          keyFontPtOverride: null,
          panelFontPtOverride: null,
          leaderStrokePtOverride: null,
          horizontalTrackHeaders: false,
        };
        const computed = recomputeScene({
          ...s,
          savedSessionJournalMeta: null,
          lastExportPdfBytes: null,
          lastExportRasterMetrics: null,
          viewState: nextViewState,
        });
        set({
          viewRevision: s.viewRevision + 1,
          pendingJournalPreview: null,
          journalUndoSnapshot: undoSnapshot,
          genericCustomDimensions: savedGenericDims,
          savedSessionJournalMeta: null,
          lastExportPdfBytes: null,
          lastExportRasterMetrics: null,
          viewState: nextViewState,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          cameraResetNonce: s.cameraResetNonce + 1,
          metrics: { ...s.metrics, lastLayoutMs: computed.layoutMs },
        });
        showToast('Publication target set to Generic (custom dimensions restored)');
        return;
      }

      const profile = getJournalProfile(profileId);
      const defaultStage = profile.defaultStage ?? null;
      const stageDelivery =
        defaultStage && profile.rules.deliveryPolicy.byStage?.[defaultStage]
          ? profile.rules.deliveryPolicy.byStage[defaultStage]!
          : profile.rules.deliveryPolicy;
      const defaultPkgMode = profile.rules.packagingDefault ?? 'composite';
      const nextViewState: VphyViewState = {
        ...s.viewState,
        journalProfileId: profileId,
        journalStage: defaultStage,
        // Never assume SC1 vs SC2 authoritative on Science selection — author explicitly chooses
        journalLayoutSource: profile.rules.layoutSources ? null : null,
        exportPackaging: {
          ...(s.viewState.exportPackaging ?? { figureNumber: 1 }),
          mode: defaultPkgMode,
        },
        tiffDpi: stageDelivery.defaultTiffDpi ?? profile.defaults.tiffDpi ?? s.viewState.tiffDpi ?? 300,
      };
      const computed = recomputeScene({
        ...s,
        savedSessionJournalMeta:
          s.savedSessionJournalMeta?.profileId === profileId ? s.savedSessionJournalMeta : null,
        lastExportRasterMetrics: null,
        viewState: nextViewState,
      });
      set({
        viewRevision: s.viewRevision + 1,
        pendingJournalPreview: { profileId, previousProfileId: prevProfileId },
        journalUndoSnapshot: undoSnapshot,
        genericCustomDimensions: savedGenericDims,
        savedSessionJournalMeta:
          s.savedSessionJournalMeta?.profileId === profileId ? s.savedSessionJournalMeta : null,
        lastExportRasterMetrics: null,
        viewState: nextViewState,
        scene: computed.scene,
        scopedCounts: computed.scopedCounts,
        preflightReport: computed.preflightReport,
        metrics: { ...s.metrics, lastLayoutMs: computed.layoutMs },
      });
    },

    applyJournalSuggestedSizes: () => {
      const s = get();
      const profile = resolveEffectiveJournalProfile(s);
      const d = profile.defaults;
      const prevW = s.viewState.widthMm;
      const prevH = s.viewState.heightMm;

      // Guardrail: If Support-by-Weight is active and the profile recommends >= 1.0 pt strokes (e.g., Nature Comms),
      // NEVER silently collapse distinct support branch weights to one uniform stroke without warning!
      const preserveSupportWeight =
        (s.viewState.supportDisplayMode ?? 'node-dots') === 'branch-weight' &&
        d.branchStrokePt !== undefined &&
        d.branchStrokePt >= 1.0;

      const selectedSource =
        profile.rules.layoutSources && s.viewState.journalLayoutSource
          ? profile.rules.layoutSources.find((src) => src.id === s.viewState.journalLayoutSource)
          : undefined;
      const targetWidthMm = selectedSource?.defaultWidthMm ?? d.widthMm;

      const nextMultiPanel =
        s.viewState.multiPanel && d.panelLetterStyle
          ? { ...s.viewState.multiPanel, panelLetterStyle: d.panelLetterStyle }
          : s.viewState.multiPanel;

      const nextViewState: VphyViewState = {
        ...s.viewState,
        ...(targetWidthMm !== undefined ? { widthMm: targetWidthMm } : {}),
        ...(d.heightMm !== undefined ? { heightMm: d.heightMm } : {}),
        autoFitHeight: false,
        tipFontPtOverride: d.tipFontPt ?? null,
        keyFontPtOverride: d.keyFontPt ?? null,
        panelFontPtOverride: d.panelFontPt ?? null,
        branchStrokePt: preserveSupportWeight
          ? (s.viewState.branchStrokePt ?? null)
          : (d.branchStrokePt ?? s.viewState.branchStrokePt ?? null),
        leaderStrokePtOverride: d.leaderStrokePt ?? null,
        ...(d.showTipLeaderLines !== undefined ? { showTipLeaderLines: d.showTipLeaderLines } : {}),
        ...(d.branchGeometry !== undefined ? { branchGeometry: d.branchGeometry } : {}),
        ...(d.horizontalTrackHeaders !== undefined
          ? { horizontalTrackHeaders: d.horizontalTrackHeaders }
          : {}),
        ...(d.packagingMode !== undefined
          ? {
              exportPackaging: {
                ...(s.viewState.exportPackaging ?? { figureNumber: 1 }),
                mode: d.packagingMode,
              },
            }
          : {}),
        ...(d.tiffDpi !== undefined ? { tiffDpi: d.tiffDpi } : {}),
        ...(nextMultiPanel !== undefined ? { multiPanel: nextMultiPanel } : {}),
      };
      const computed = recomputeScene({
        ...s,
        lastExportPdfBytes: null,
        lastExportRasterMetrics: null,
        viewState: nextViewState,
      });
      const sizeChanged = nextViewState.widthMm !== prevW || nextViewState.heightMm !== prevH;
      set({
        viewRevision: s.viewRevision + 1,
        pendingJournalPreview: null,
        lastExportPdfBytes: null,
        lastExportRasterMetrics: null,
        viewState: nextViewState,
        scene: computed.scene,
        scopedCounts: computed.scopedCounts,
        preflightReport: computed.preflightReport,
        cameraResetNonce: sizeChanged ? s.cameraResetNonce + 1 : s.cameraResetNonce,
        metrics: { ...s.metrics, lastLayoutMs: computed.layoutMs },
      });
      if (preserveSupportWeight) {
        showToast(
          `Applied ${profile.shortName} sizes — Support-by-Weight kept intact (switch to Node Dots or Numerals in Preflight for ≥1 pt uniform strokes)`
        );
      } else {
        showToast(`Applied ${profile.shortName} suggested layout & typography sizes`);
      }
    },

    keepJournalSettings: () => {
      const s = get();
      const profile = resolveEffectiveJournalProfile(s);
      set({ pendingJournalPreview: null });
      showToast(`Kept current dimensions & styles — Preflight reflects ${profile.shortName} rules`);
    },

    undoJournalProfileChange: () => {
      const s = get();
      if (!s.journalUndoSnapshot) {
        set({ pendingJournalPreview: null });
        return;
      }
      const nextViewState: VphyViewState = {
        ...s.viewState,
        ...s.journalUndoSnapshot,
      };
      const computed = recomputeScene({
        ...s,
        lastExportPdfBytes: null,
        lastExportRasterMetrics: null,
        viewState: nextViewState,
      });
      set({
        viewRevision: s.viewRevision + 1,
        pendingJournalPreview: null,
        journalUndoSnapshot: null,
        lastExportPdfBytes: null,
        lastExportRasterMetrics: null,
        viewState: nextViewState,
        scene: computed.scene,
        scopedCounts: computed.scopedCounts,
        preflightReport: computed.preflightReport,
        cameraResetNonce: s.cameraResetNonce + 1,
        metrics: { ...s.metrics, lastLayoutMs: computed.layoutMs },
      });
      showToast('Reverted publication profile change');
    },

    setJournalStage: (stageId) => {
      const s = get();
      const profile = resolveEffectiveJournalProfile(s);
      const stageDelivery =
        stageId && profile.rules.deliveryPolicy.byStage?.[stageId]
          ? profile.rules.deliveryPolicy.byStage[stageId]
          : undefined;
      s.updateViewState({
        journalStage: stageId,
        ...(stageDelivery?.defaultTiffDpi ? { tiffDpi: stageDelivery.defaultTiffDpi } : {}),
      });
    },

    setJournalLayoutSource: (sourceId) => {
      const s = get();
      const profile = resolveEffectiveJournalProfile(s);
      const matched = sourceId
        ? profile.rules.layoutSources?.find((src) => src.id === sourceId)
        : undefined;
      s.updateViewState({
        journalLayoutSource: sourceId,
        ...(matched ? { widthMm: matched.defaultWidthMm } : {}),
      });
      if (matched) {
        showToast(`Selected ${matched.label} (width set to ${matched.defaultWidthMm} mm)`);
      }
    },

    setExportPackaging: (patch) => {
      const s = get();
      const base: ExportPackagingConfig = s.viewState.exportPackaging ?? {
        mode: 'composite',
        figureNumber: 1,
      };
      s.updateViewState({
        exportPackaging: { ...base, ...patch },
      });
    },

    setJournalRuleOverride: (override) => {
      const s = get();
      const existing = s.viewState.journalRuleOverrides ?? [];
      const filtered = existing.filter((o) => o.ruleId !== override.ruleId);
      s.updateViewState({ journalRuleOverrides: [...filtered, override] });
      showToast(`Saved project-local override for "${override.ruleId}"`);
    },

    removeJournalRuleOverride: (ruleId) => {
      const s = get();
      const existing = s.viewState.journalRuleOverrides ?? [];
      s.updateViewState({
        journalRuleOverrides: existing.filter((o) => o.ruleId !== ruleId),
      });
    },

    getSavedJournalDiffs: () => {
      const s = get();
      const saved = s.savedSessionJournalMeta;
      if (!saved || !saved.savedProfileSpec) return [];
      const latest = getJournalProfile(saved.profileId);
      return compareJournalProfileSpecs(saved.savedProfileSpec, latest);
    },

    updateSavedJournalRulesToLatest: () => {
      const s = get();
      if (!s.savedSessionJournalMeta) return;
      const computed = recomputeScene({
        ...s,
        savedSessionJournalMeta: null,
      });
      set({
        viewRevision: s.viewRevision + 1,
        savedSessionJournalMeta: null,
        scene: computed.scene,
        scopedCounts: computed.scopedCounts,
        preflightReport: computed.preflightReport,
        metrics: { ...s.metrics, lastLayoutMs: computed.layoutMs },
      });
      showToast(`Updated journal rules to registry revision ${JOURNAL_REGISTRY_REVISION}`);
    },

    runPreflightQuickAction: (actionId) => {
      const s = get();
      switch (actionId) {
        case 'apply-journal-sizes':
          s.applyJournalSuggestedSizes();
          return;
        case 'disable-optional-leaders':
          s.updateViewState({ showTipLeaderLines: false, leaderStrokePtOverride: null });
          showToast('Disabled optional tip leader lines');
          return;
        case 'switch-support-dots':
          s.updateViewState({ supportDisplayMode: 'node-dots', showNodeSupports: true });
          showToast('Switched node supports to Node Dots');
          return;
        case 'switch-support-numerals':
          s.updateViewState({ supportDisplayMode: 'numerals-only', showNodeSupports: true });
          showToast('Switched node supports to Numerals');
          return;
        case 'enable-horizontal-headers':
          s.updateViewState({ horizontalTrackHeaders: true });
          showToast('Switched track headers to horizontal orientation');
          return;
        case 'enable-spotlight-focus':
          s.applyEditorialPreset('spotlight-focus');
          return;
        case 'enable-overview-inset':
          s.enableOverviewInset();
          return;
        case 'export-supplementary-atlas':
          void s.exportSupplementaryAtlas();
          return;
        case 'open-cvd-proofing':
          s.setProofingMode('deuteranopia');
          return;
        case 'enable-clade-brackets': {
          const catCol = (s.metadata?.columns ?? []).find(
            (c) =>
              c.kind === 'categorical' &&
              (c.uniqueValues?.length ?? 0) >= 2 &&
              (c.uniqueValues?.length ?? 0) <= 12
          );
          s.updateViewState({
            tipLabelMode: 'clade-brackets',
            bracketColumn: s.viewState.bracketColumn ?? catCol?.name ?? null,
          });
          showToast('Switched tip labels to Clade Brackets');
          return;
        }
        case 'enable-tall-atlas': {
          const minNeeded = s.preflightReport?.fitFeasibility.minRequiredPageHeightMm ?? 280;
          s.updateViewState({
            autoFitHeight: true,
            heightMm: Math.min(1200, Math.max(s.viewState.heightMm, minNeeded)),
          });
          showToast('Enabled tall Supplementary Atlas height');
          return;
        }
        case 'pin-transient-spotlight':
          s.pinTransientSpotlightSamples();
          return;
        case 'open-study-isolates':
          showToast('Configure Study Isolates under Label Format in the left sidebar');
          if (typeof document !== 'undefined') {
            document
              .querySelector('[data-testid="study-isolates-section"]')
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          return;
        case 'fix-panel-label-lowercase': {
          const current = (s.viewState.panelLabel ?? '').trim();
          const patch: Partial<VphyViewState> = {
            ...(current
              ? { panelLabel: current.toLowerCase().replace(/[^a-z]/g, '').slice(0, 1) || 'a' }
              : {}),
            ...(s.viewState.multiPanel?.mode === 'overview-inset'
              ? { multiPanel: { ...s.viewState.multiPanel, panelLetterStyle: 'lowercase' } }
              : {}),
          };
          if (Object.keys(patch).length > 0) {
            s.updateViewState(patch);
            showToast('Updated panel label(s) to lowercase (a, b)');
          }
          return;
        }
        case 'fix-panel-label-uppercase': {
          const current = (s.viewState.panelLabel ?? '').trim();
          const patch: Partial<VphyViewState> = {
            ...(current
              ? { panelLabel: current.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1) || 'A' }
              : {}),
            ...(s.viewState.multiPanel?.mode === 'overview-inset'
              ? { multiPanel: { ...s.viewState.multiPanel, panelLetterStyle: 'uppercase' } }
              : {}),
          };
          if (Object.keys(patch).length > 0) {
            s.updateViewState(patch);
            showToast('Updated panel label(s) to uppercase (A, B)');
          }
          return;
        }
      }
    },

    setLayoutMode: (layoutMode) => {
      const s = get();
      const effUnit =
        s.scene?.effectiveBranchUnit ?? s.viewState.branchUnit ?? s.tree?.branchUnit ?? 'unknown';
      if (layoutMode === 'time-scaled' && effUnit !== 'years') {
        showToast(
          'Time-Scaled layout requires a time-scaled tree (branch lengths in years, e.g., BEAST or TreeTime).'
        );
        return;
      }
      s.updateViewState({ layoutMode });
    },

    toggleTrackVisibility: (column) => {
      const s = get();
      const tracks = s.viewState.tracks.map((t) =>
        t.column === column ? { ...t, visible: !t.visible } : t
      );
      s.updateViewState({ tracks });
    },

    toggleTrackLegend: (column) => {
      const s = get();
      const tracks = s.viewState.tracks.map((t) =>
        t.column === column ? { ...t, hideLegend: !t.hideLegend } : t
      );
      s.updateViewState({ tracks });
    },

    setTrackPalette: (column, palette) => {
      const s = get();
      const tracks = s.viewState.tracks.map((t) =>
        t.column === column ? { ...t, palette } : t
      );
      s.updateViewState({ tracks });
    },

    reorderTrack: (column, direction) => {
      const s = get();
      const tracks = [...s.viewState.tracks];
      const idx = tracks.findIndex((t) => t.column === column);
      if (idx < 0) return;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= tracks.length) return;
      const tmp = tracks[idx]!;
      tracks[idx] = tracks[targetIdx]!;
      tracks[targetIdx] = tmp;
      s.updateViewState({ tracks });
    },

    setCategoryColorOverride: (column, value, color) => {
      const s = get();
      const prevOverrides = s.viewState.categoryColorOverrides ?? {};
      const colMap: Record<string, string> = { ...(prevOverrides[column] ?? {}) };
      if (color && color.trim()) {
        colMap[value] = color.trim();
      } else {
        delete colMap[value];
      }
      const nextOverrides: Record<string, Record<string, string>> = {};
      for (const [k, v] of Object.entries(prevOverrides)) {
        if (k !== column) nextOverrides[k] = { ...v };
      }
      if (Object.keys(colMap).length > 0) {
        nextOverrides[column] = colMap;
      }
      s.updateViewState({ categoryColorOverrides: nextOverrides });
    },

    resetCategoryColorOverrides: (column) => {
      const s = get();
      if (!column) {
        s.updateViewState({ categoryColorOverrides: {} });
        return;
      }
      const prevOverrides = s.viewState.categoryColorOverrides ?? {};
      if (!prevOverrides[column]) return;
      const nextOverrides: Record<string, Record<string, string>> = {};
      for (const [k, v] of Object.entries(prevOverrides)) {
        if (k !== column) nextOverrides[k] = { ...v };
      }
      s.updateViewState({ categoryColorOverrides: nextOverrides });
    },

    setReferenceTipName: async (tipName) => {
      const s = get();
      const cleaned = tipName && tipName.trim() ? tipName.trim() : null;
      const nextViewState: VphyViewState = {
        ...s.viewState,
        referenceTipName: cleaned,
      };
      if (!s.tree || !s.alignment) {
        s.updateViewState({ referenceTipName: cleaned });
        return;
      }
      const opToken = ++latestTreeOpToken;
      set({
        busy: true,
        busyMessage: cleaned ? `Re-indexing sites to ${cleaned}…` : 'Re-indexing alignment columns…',
      });
      try {
        const res = await phyloWorker.call({
          type: 'reconstructParsimony',
          tree: s.tree,
          alignment: s.alignment,
          features: s.features,
          referenceTipName: cleaned,
        });
        if (opToken !== latestTreeOpToken) return;
        const parsimony = res.data.parsimony;
        const computed = recomputeScene({
          ...s,
          parsimony,
          lastExportPdfBytes: null,
          viewState: nextViewState,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          viewRevision: prev.viewRevision + 1,
          parsimony,
          lastExportPdfBytes: null,
          viewState: nextViewState,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          metrics: { ...prev.metrics, lastWorkerParseMs: res.elapsedMs, lastLayoutMs: computed.layoutMs },
        }));
        showToast(
          cleaned
            ? `Site numbering anchored to ${cleaned}`
            : 'Site numbering reset to alignment columns'
        );
      } catch (err) {
        if (opToken !== latestTreeOpToken) return;
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    setSearchQuery: async (query) => {
      const s = get();
      const nextViewState: VphyViewState = { ...s.viewState, searchQuery: query };
      const check = validateSearchRegex(query);
      if (!check.valid) {
        // Distinguish invalid regex syntax from valid zero-hit queries while retaining the last valid selection
        set({
          viewState: nextViewState,
          searchRegexError: check.error ?? 'Invalid regular expression',
        });
        return;
      }

      const searchToken = ++latestSearchToken;
      const targetTree = s.tree;
      let searchMatches: readonly TreeSearchMatch[] = [];
      if (targetTree && query.trim()) {
        const res = await phyloWorker.call({
          type: 'searchTree',
          tree: targetTree,
          query,
          metadata: s.metadata,
        });
        // Discard stale search replies if a newer search OR tree mutation committed while worker was running
        if (searchToken !== latestSearchToken || get().tree !== targetTree) return;
        searchMatches = res.data.matches;
      }
      const cur = get();
      if (cur.tree !== targetTree) return;
      const committedView: VphyViewState = { ...cur.viewState, searchQuery: query };
      const computed = recomputeScene({
        ...cur,
        searchMatches,
        viewState: committedView,
      });
      set({
        viewRevision: cur.viewRevision + 1,
        searchMatches,
        searchRegexError: null,
        viewState: committedView,
        scene: computed.scene,
        scopedCounts: computed.scopedCounts,
        preflightReport: computed.preflightReport,
        metrics: { ...cur.metrics, lastLayoutMs: computed.layoutMs },
      });
    },

    setClickMode: (clickMode) => set({ clickMode }),

    selectNode: (nodeId, openInspector = false) => {
      const s = get();
      s.updateViewState({
        selectedNodeId: nodeId,
        showCladeInspector: openInspector && nodeId !== null ? true : s.viewState.showCladeInspector,
      });
    },

    setHighlightedTips: (tipIds) => {
      get().updateViewState({ highlightedTipIds: tipIds });
    },

    toggleCollapseNode: (nodeId) => {
      const s = get();
      if (!s.tree || s.tree.isTip[nodeId] || nodeId === s.tree.rootIndex) return;
      const cur = new Set(s.viewState.collapsedNodeIds);
      if (cur.has(nodeId)) cur.delete(nodeId);
      else cur.add(nodeId);
      s.updateViewState({ collapsedNodeIds: Array.from(cur) });
    },

    expandAllClades: () => {
      get().updateViewState({ collapsedNodeIds: [] });
    },

    togglePinFocalTip: (nodeId) => {
      const s = get();
      if (!s.tree || !s.tree.isTip[nodeId]) return;
      const cur = new Set(s.viewState.focalTipIds ?? []);
      if (cur.has(nodeId)) cur.delete(nodeId);
      else cur.add(nodeId);
      s.updateViewState({ focalTipIds: Array.from(cur) });
    },

    pinTransientSpotlightSamples: () => {
      const s = get();
      const transientIds = getTransientSpotlightTipIds(s);
      if (transientIds.length === 0) return;
      const merged = new Set<number>(s.viewState.focalTipIds ?? []);
      for (const id of transientIds) merged.add(id);
      const nextSpotlight =
        s.viewState.spotlight && s.viewState.spotlight.mode !== 'off'
          ? s.viewState.spotlight
          : ({ mode: 'selection' } as const);
      s.updateViewState({
        focalTipIds: Array.from(merged),
        spotlight: nextSpotlight,
      });
      showToast(
        `Pinned ${transientIds.length} sample${transientIds.length === 1 ? '' : 's'} into persistent Spotlight (preserved in Clean Figure)`
      );
    },

    togglePinStudyIsolate: (tipId) => {
      const s = get();
      const cleaned = tipId.trim();
      if (!cleaned) return;
      const cur = s.viewState.studyIsolates;
      const setIds = new Set<string>(cur?.mode === 'pinned' ? (cur.tipIds ?? []) : []);
      const wasPinned = setIds.has(cleaned);
      if (wasPinned) setIds.delete(cleaned);
      else setIds.add(cleaned);
      const nextArr = Array.from(setIds);
      s.updateViewState({
        studyIsolates: nextArr.length > 0 ? { mode: 'pinned', tipIds: nextArr } : { mode: 'off' },
      });
      showToast(
        wasPinned
          ? `Removed "${cleaned}" from Study Isolates`
          : `Marked "${cleaned}" as a Study Isolate (bold)`
      );
    },

    clearFocalTips: () => {
      get().updateViewState({ focalTipIds: [], focalCategoryFilter: null });
    },

    togglePinMutationBranch: (nodeId) => {
      const s = get();
      if (!s.tree || s.tree.isTip[nodeId] || nodeId === s.tree.rootIndex) return;
      const cur = new Set(s.viewState.pinnedMutationNodeIds ?? []);
      const wasPinned = cur.has(nodeId);
      if (wasPinned) cur.delete(nodeId);
      else cur.add(nodeId);
      const nextPinned = Array.from(cur);
      const curMode = s.viewState.branchMutationMode ?? 'off';
      const nextMode: BranchMutationCalloutMode =
        !wasPinned && curMode === 'off' ? 'pinned' : curMode;
      s.updateViewState({
        pinnedMutationNodeIds: nextPinned,
        branchMutationMode: nextMode,
      });
      showToast(
        wasPinned
          ? `Unpinned branch #${nodeId} mutations from figure`
          : `Pinned branch #${nodeId} mutations onto figure`
      );
    },

    setCustomCladeLabel: (nodeId, label) => {
      const s = get();
      if (!s.tree || s.tree.isTip[nodeId] || nodeId === s.tree.rootIndex) return;
      const nextLabels: Record<number, string> = { ...(s.viewState.customCladeLabels ?? {}) };
      const cleaned = label.trim();
      if (cleaned) {
        nextLabels[nodeId] = cleaned;
      } else {
        delete nextLabels[nodeId];
      }
      s.updateViewState({ customCladeLabels: nextLabels });
    },

    getStructuredCaption: () => {
      const s = get();
      if (!s.tree) {
        return { text: '', wordCount: 0, clauses: [], omittedPrompts: [] };
      }
      const exportScene = buildSceneForState(s, { forExport: true }) ?? s.scene;
      if (!exportScene) {
        return { text: '', wordCount: 0, clauses: [], omittedPrompts: [] };
      }
      return generateStructuredCaption(buildCaptionInputFromState(s, exportScene));
    },

    getGeneratedCaption: () => {
      return get().getStructuredCaption().text;
    },

    getGeneratedAltText: () => {
      const s = get();
      if (!s.tree) return '';
      const exportScene = buildSceneForState(s, { forExport: true }) ?? s.scene;
      if (!exportScene) return '';
      return generateAltText(buildCaptionInputFromState(s, exportScene));
    },

    copyFigureCaption: async () => {
      const caption = get().getGeneratedCaption();
      if (!caption) return '';
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(caption);
        }
      } catch {
        // Ignore clipboard permission errors in headless environments; caller still receives caption text
      }
      showToast('Copied structured figure caption');
      return caption;
    },

    copyAltText: async () => {
      const altText = get().getGeneratedAltText();
      if (!altText) return '';
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(altText);
        }
      } catch {
        // Ignore clipboard permission errors in headless environments
      }
      showToast('Copied concise alt-text draft');
      return altText;
    },

    copyTechReport: async () => {
      const s = get();
      const report = buildPrivacySafeTechReport({
        counts: s.scopedCounts,
        layoutMode: s.viewState.layoutMode,
        widthMm: s.scene?.widthMm ?? s.viewState.widthMm,
        heightMm: s.scene?.heightMm ?? s.viewState.heightMm,
        visibleTrackCount: s.viewState.tracks.filter((t) => t.visible).length,
        hasAlignment: s.alignment !== null,
        alignmentLength: s.alignment?.length ?? null,
        journalProfileId: s.viewState.journalProfileId ?? 'generic',
        journalStage: s.viewState.journalStage ?? null,
        journalRegistryRevision: s.savedSessionJournalMeta?.revision ?? JOURNAL_REGISTRY_REVISION,
        viewRevision: s.viewRevision,
        lastWorkerParseMs: s.metrics.lastWorkerParseMs,
        lastLayoutMs: s.metrics.lastLayoutMs,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
        viewportPx:
          typeof window !== 'undefined' ? [window.innerWidth, window.innerHeight] : null,
      });
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(report);
        }
      } catch {
        // Ignore clipboard permission errors in headless environments
      }
      showToast('Copied privacy-safe technical report (no sample IDs or paths)');
      return report;
    },

    getVphyDataScopeSummary: () => {
      const s = get();
      const base = estimateEmbeddedDataSummary(s.rawTexts);
      return {
        ...base,
        isSubset: s.scopedCounts.active.isSubset,
        activeTips: s.scopedCounts.active.totalTips,
        sourceTips: s.scopedCounts.source.totalTips,
      };
    },

    runMidpointRoot: async () => {
      const s = get();
      if (!s.tree) return;
      const opToken = ++latestTreeOpToken;
      const prevSnapshot: RootHistoryEntry = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
        topologyOps: s.topologyOps,
        label: 'Midpoint root',
        previousFullTreeSnapshot: s.fullTreeSnapshot,
      };
      const nextTopologyOps: readonly VphyTopologyOp[] = [...s.topologyOps, { op: 'midpoint-root' }];
      set({ busy: true, busyMessage: 'Midpoint rooting…' });
      try {
        const res = await phyloWorker.call({ type: 'midpointRoot', tree: s.tree });
        if (opToken !== latestTreeOpToken) return;
        const nextViewState: VphyViewState = {
          ...s.viewState,
          collapsedNodeIds: [],
          pinnedMutationNodeIds: [],
          customCladeLabels: {},
          selectedNodeId: null,
        };
        const derived = await refreshDerivedForTree(
          res.data.tree,
          s.metadata,
          s.alignment,
          s.features,
          nextViewState
        );
        if (opToken !== latestTreeOpToken) return;
        const inferred = inferBranchUnit(res.data.tree, derived.temporal);
        const preservedUnit: BranchUnit =
          s.viewState.branchUnit === 'years' ? 'years' : inferred.branchUnit;
        const finalView: VphyViewState = {
          ...nextViewState,
          branchUnit: preservedUnit,
          calendarAnchor:
            inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? res.data.tree.calendarAnchor ?? null,
        };
        const computed = recomputeScene({
          ...s,
          tree: res.data.tree,
          ...derived,
          lastExportPdfBytes: null,
          viewState: finalView,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          viewRevision: prev.viewRevision + 1,
          topologyOps: nextTopologyOps,
          tree: res.data.tree,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          lastExportPdfBytes: null,
          viewState: finalView,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          metrics: {
            lastWorkerParseMs: res.elapsedMs,
            lastLayoutMs: computed.layoutMs,
            lastOpLabel: 'Midpoint rooted',
          },
        }));
        showToast(`Midpoint rooted (${res.elapsedMs.toFixed(1)} ms)`);
      } catch (err) {
        if (opToken !== latestTreeOpToken) return;
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    runRerootAtBranch: async (childNodeIndex, fraction = 0.5) => {
      const s = get();
      if (!s.tree || childNodeIndex === s.tree.rootIndex) return;
      const opToken = ++latestTreeOpToken;
      const cladeTipIds = getDescendantTipIds(s.tree, childNodeIndex);
      const prevSnapshot: RootHistoryEntry = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
        topologyOps: s.topologyOps,
        label: `Branch #${childNodeIndex} reroot`,
        previousFullTreeSnapshot: s.fullTreeSnapshot,
      };
      const nextTopologyOps: readonly VphyTopologyOp[] = [
        ...s.topologyOps,
        { op: 'reroot-branch', cladeTipIds, fraction },
      ];
      set({ busy: true, busyMessage: 'Rerooting on selected branch…' });
      try {
        const res = await phyloWorker.call({
          type: 'rerootAtBranch',
          tree: s.tree,
          childNodeIndex,
          fraction,
        });
        if (opToken !== latestTreeOpToken) return;
        const nextViewState: VphyViewState = {
          ...s.viewState,
          collapsedNodeIds: [],
          pinnedMutationNodeIds: [],
          customCladeLabels: {},
          selectedNodeId: null,
        };
        const derived = await refreshDerivedForTree(
          res.data.tree,
          s.metadata,
          s.alignment,
          s.features,
          nextViewState
        );
        if (opToken !== latestTreeOpToken) return;
        const inferred = inferBranchUnit(res.data.tree, derived.temporal);
        const preservedUnit: BranchUnit =
          s.viewState.branchUnit === 'years' ? 'years' : inferred.branchUnit;
        const finalView: VphyViewState = {
          ...nextViewState,
          branchUnit: preservedUnit,
          calendarAnchor:
            inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? res.data.tree.calendarAnchor ?? null,
        };
        const computed = recomputeScene({
          ...s,
          tree: res.data.tree,
          ...derived,
          lastExportPdfBytes: null,
          viewState: finalView,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          viewRevision: prev.viewRevision + 1,
          topologyOps: nextTopologyOps,
          tree: res.data.tree,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          lastExportPdfBytes: null,
          viewState: finalView,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          metrics: {
            lastWorkerParseMs: res.elapsedMs,
            lastLayoutMs: computed.layoutMs,
            lastOpLabel: 'Rerooted branch',
          },
        }));
        showToast('Rerooted tree on selected branch');
      } catch (err) {
        if (opToken !== latestTreeOpToken) return;
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    extractCladeSubtree: async (nodeId) => {
      const s = get();
      if (!s.tree || s.tree.isTip[nodeId] || nodeId === s.tree.rootIndex) return;
      const opToken = ++latestTreeOpToken;
      const cladeTipIds = getDescendantTipIds(s.tree, nodeId);
      const currentSnap: FullTreeSnapshot = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
        topologyOps: s.topologyOps,
      };
      const prevSnapshot: RootHistoryEntry = {
        ...currentSnap,
        label: `Extract clade #${nodeId}`,
        previousFullTreeSnapshot: s.fullTreeSnapshot,
      };
      const nextFullTreeSnapshot = s.fullTreeSnapshot ?? currentSnap;
      const nextTopologyOps: readonly VphyTopologyOp[] = [
        ...s.topologyOps,
        { op: 'focus-subtree', cladeTipIds },
      ];
      set({ busy: true, busyMessage: 'Extracting clade subtree…' });
      try {
        const res = await phyloWorker.call({
          type: 'extractSubtree',
          tree: s.tree,
          cladeNodeIndex: nodeId,
        });
        if (opToken !== latestTreeOpToken) return;
        const subTree = res.data.tree;
        const nextViewState: VphyViewState = {
          ...s.viewState,
          collapsedNodeIds: [],
          pinnedMutationNodeIds: [],
          customCladeLabels: {},
          selectedNodeId: null,
          highlightedTipIds: [],
          focalTipIds: [],
        };
        const derived = await refreshDerivedForTree(
          subTree,
          s.metadata,
          s.alignment,
          s.features,
          nextViewState
        );
        if (opToken !== latestTreeOpToken) return;
        const inferred = inferBranchUnit(subTree, derived.temporal);
        const preservedUnit: BranchUnit =
          s.viewState.branchUnit === 'years' ? 'years' : inferred.branchUnit;
        const finalView: VphyViewState = {
          ...nextViewState,
          branchUnit: preservedUnit,
          calendarAnchor:
            inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? subTree.calendarAnchor ?? null,
        };
        const computed = recomputeScene({
          ...s,
          tree: subTree,
          fullTreeSnapshot: nextFullTreeSnapshot,
          ...derived,
          lastExportPdfBytes: null,
          viewState: finalView,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          viewRevision: prev.viewRevision + 1,
          topologyOps: nextTopologyOps,
          tree: subTree,
          fullTreeSnapshot: nextFullTreeSnapshot,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          lastExportPdfBytes: null,
          viewState: finalView,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          cameraResetNonce: prev.cameraResetNonce + 1,
          metrics: {
            lastWorkerParseMs: res.elapsedMs,
            lastLayoutMs: computed.layoutMs,
            lastOpLabel: `Focused subtree (${subTree.tipCount} tips)`,
          },
        }));
        showToast(
          `Focused subtree (${subTree.tipCount}/${nextFullTreeSnapshot.tree.tipCount} tips) — Return to Full Tree anytime`
        );
      } catch (err) {
        if (opToken !== latestTreeOpToken) return;
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    returnToFullTree: async () => {
      const s = get();
      if (!s.fullTreeSnapshot || !s.tree) return;
      const opToken = ++latestTreeOpToken;
      const target = s.fullTreeSnapshot;
      const prevSnapshot: RootHistoryEntry = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
        topologyOps: s.topologyOps,
        label: 'Return to full tree',
        previousFullTreeSnapshot: s.fullTreeSnapshot,
      };
      set({ busy: true, busyMessage: 'Restoring full tree…' });
      try {
        const nextViewState: VphyViewState = {
          ...s.viewState,
          collapsedNodeIds: target.collapsedNodeIds,
          pinnedMutationNodeIds: target.pinnedMutationNodeIds,
          customCladeLabels: target.customCladeLabels,
          branchUnit: target.branchUnit,
          calendarAnchor: target.calendarAnchor,
          selectedNodeId: null,
          highlightedTipIds: [],
          focalTipIds: [],
        };
        const derived = await refreshDerivedForTree(
          target.tree,
          s.metadata,
          s.alignment,
          s.features,
          nextViewState
        );
        if (opToken !== latestTreeOpToken) return;
        const computed = recomputeScene({
          ...s,
          tree: target.tree,
          fullTreeSnapshot: null,
          ...derived,
          lastExportPdfBytes: null,
          viewState: nextViewState,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          viewRevision: prev.viewRevision + 1,
          topologyOps: target.topologyOps,
          tree: target.tree,
          fullTreeSnapshot: null,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          lastExportPdfBytes: null,
          viewState: nextViewState,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          cameraResetNonce: prev.cameraResetNonce + 1,
          metrics: {
            lastWorkerParseMs: 0,
            lastLayoutMs: computed.layoutMs,
            lastOpLabel: `Returned to full tree (${target.tree.tipCount} tips)`,
          },
        }));
        showToast(`Returned to full tree (${target.tree.tipCount.toLocaleString()} tips)`);
      } catch (err) {
        if (opToken !== latestTreeOpToken) return;
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    pruneTipNodes: async (tipIds, reasonLabel) => {
      const s = get();
      if (!s.tree) return;
      const validTips = Array.from(
        new Set(tipIds.filter((id) => id >= 0 && id < s.tree!.nodeCount && s.tree!.isTip[id] === 1))
      );
      if (validTips.length === 0) return;
      if (s.tree.tipCount - validTips.length < 2) {
        showToast('Cannot prune — at least 2 tips must remain in the phylogeny');
        return;
      }
      const opToken = ++latestTreeOpToken;
      const prunedTipNames = validTips
        .map((id) => s.tree!.names[id] ?? '')
        .filter((n) => n.length > 0);
      const prevSnapshot: RootHistoryEntry = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
        topologyOps: s.topologyOps,
        label: reasonLabel ?? `Prune ${validTips.length} tip${validTips.length === 1 ? '' : 's'}`,
        previousFullTreeSnapshot: s.fullTreeSnapshot,
      };
      const nextTopologyOps: readonly VphyTopologyOp[] = [
        ...s.topologyOps,
        { op: 'prune-tips', tipIds: prunedTipNames, reason: reasonLabel },
      ];
      set({ busy: true, busyMessage: `Pruning ${validTips.length} tip(s)…` });
      try {
        const res = await phyloWorker.call({
          type: 'pruneTips',
          tree: s.tree,
          tipIndices: validTips,
        });
        if (opToken !== latestTreeOpToken) return;
        const prunedTree = res.data.tree;
        const nextViewState: VphyViewState = {
          ...s.viewState,
          collapsedNodeIds: [],
          pinnedMutationNodeIds: [],
          customCladeLabels: {},
          selectedNodeId: null,
          highlightedTipIds: [],
          focalTipIds: [],
        };
        const derived = await refreshDerivedForTree(
          prunedTree,
          s.metadata,
          s.alignment,
          s.features,
          nextViewState
        );
        if (opToken !== latestTreeOpToken) return;
        const inferred = inferBranchUnit(prunedTree, derived.temporal);
        const preservedUnit: BranchUnit =
          s.viewState.branchUnit === 'years' ? 'years' : inferred.branchUnit;
        const finalView: VphyViewState = {
          ...nextViewState,
          branchUnit: preservedUnit,
          calendarAnchor:
            inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? prunedTree.calendarAnchor ?? null,
        };
        const computed = recomputeScene({
          ...s,
          tree: prunedTree,
          ...derived,
          lastExportPdfBytes: null,
          viewState: finalView,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          viewRevision: prev.viewRevision + 1,
          topologyOps: nextTopologyOps,
          tree: prunedTree,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          lastExportPdfBytes: null,
          viewState: finalView,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          metrics: {
            lastWorkerParseMs: res.elapsedMs,
            lastLayoutMs: computed.layoutMs,
            lastOpLabel: `Pruned ${validTips.length} tip${validTips.length === 1 ? '' : 's'}`,
          },
        }));
        showToast(
          `Pruned ${validTips.length} tip${validTips.length === 1 ? '' : 's'} (${prunedTree.tipCount} remaining) — click Undo anytime`
        );
      } catch (err) {
        if (opToken !== latestTreeOpToken) return;
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    undoReroot: async () => {
      const s = get();
      if (s.rootHistory.length === 0) return;
      const opToken = ++latestTreeOpToken;
      const previous = s.rootHistory[s.rootHistory.length - 1]!;
      const remaining = s.rootHistory.slice(0, -1);
      const tipCountChanged = s.tree !== null && previous.tree.tipCount !== s.tree.tipCount;
      set({ busy: true, busyMessage: `Undoing ${previous.label.toLowerCase()}…` });
      try {
        const nextViewState: VphyViewState = {
          ...s.viewState,
          collapsedNodeIds: previous.collapsedNodeIds,
          pinnedMutationNodeIds: previous.pinnedMutationNodeIds,
          customCladeLabels: previous.customCladeLabels,
          branchUnit: previous.branchUnit,
          calendarAnchor: previous.calendarAnchor,
          selectedNodeId: null,
          highlightedTipIds: [],
          focalTipIds: [],
        };
        const derived = await refreshDerivedForTree(
          previous.tree,
          s.metadata,
          s.alignment,
          s.features,
          nextViewState
        );
        if (opToken !== latestTreeOpToken) return;
        const computed = recomputeScene({
          ...s,
          tree: previous.tree,
          fullTreeSnapshot: previous.previousFullTreeSnapshot ?? null,
          ...derived,
          lastExportPdfBytes: null,
          viewState: nextViewState,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          viewRevision: prev.viewRevision + 1,
          topologyOps: previous.topologyOps,
          tree: previous.tree,
          fullTreeSnapshot: previous.previousFullTreeSnapshot ?? null,
          rootHistory: remaining,
          ...derived,
          lastExportPdfBytes: null,
          viewState: nextViewState,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          cameraResetNonce: tipCountChanged ? prev.cameraResetNonce + 1 : prev.cameraResetNonce,
          metrics: {
            lastWorkerParseMs: 0,
            lastLayoutMs: computed.layoutMs,
            lastOpLabel: `Undid ${previous.label.toLowerCase()}`,
          },
        }));
        showToast(`Undid ${previous.label.toLowerCase()} (restored previous tree)`);
      } catch (err) {
        if (opToken !== latestTreeOpToken) return;
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    runLadderize: async (direction) => {
      const s = get();
      if (!s.tree) return;
      const opToken = ++latestTreeOpToken;
      // Extract stable tip-ID clade annotations before ladderize so collapsed clades, pinned branches,
      // custom clade labels, and pinned focal tips survive child reordering intact!
      const stableBefore = extractStableAnnotations(s.tree, {
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        focalTipIds: s.viewState.focalTipIds ?? [],
        studyIsolates: s.viewState.studyIsolates,
      });
      const nextTopologyOps: readonly VphyTopologyOp[] = [
        ...s.topologyOps,
        { op: 'ladderize', direction },
      ];
      set({ busy: true, busyMessage: `Ladderizing ${direction}…` });
      try {
        const res = await phyloWorker.call({ type: 'ladderize', tree: s.tree, direction });
        if (opToken !== latestTreeOpToken) return;
        const resolved = resolveStableAnnotations(res.data.tree, stableBefore);
        const nextViewState: VphyViewState = {
          ...s.viewState,
          ladderize: direction,
          collapsedNodeIds: resolved.collapsedNodeIds,
          pinnedMutationNodeIds: resolved.pinnedMutationNodeIds,
          customCladeLabels: resolved.customCladeLabels,
          focalTipIds: resolved.focalTipIds,
          selectedNodeId: null,
          branchUnit: s.viewState.branchUnit ?? res.data.tree.branchUnit,
          calendarAnchor: s.viewState.calendarAnchor ?? res.data.tree.calendarAnchor ?? null,
        };
        const derived = await refreshDerivedForTree(
          res.data.tree,
          s.metadata,
          s.alignment,
          s.features,
          nextViewState
        );
        if (opToken !== latestTreeOpToken) return;
        const computed = recomputeScene({
          ...s,
          tree: res.data.tree,
          ...derived,
          lastExportPdfBytes: null,
          viewState: nextViewState,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          viewRevision: prev.viewRevision + 1,
          topologyOps: nextTopologyOps,
          tree: res.data.tree,
          ...derived,
          lastExportPdfBytes: null,
          viewState: nextViewState,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          metrics: {
            lastWorkerParseMs: res.elapsedMs,
            lastLayoutMs: computed.layoutMs,
            lastOpLabel: `Ladderized ${direction}`,
          },
        }));
      } catch (err) {
        if (opToken !== latestTreeOpToken) return;
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    runBestFitRoot: async (objective) => {
      const s = get();
      if (!s.tree) return;
      const opToken = ++latestTreeOpToken;
      const prevSnapshot: RootHistoryEntry = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
        topologyOps: s.topologyOps,
        label: `Best-fit root (${objective})`,
        previousFullTreeSnapshot: s.fullTreeSnapshot,
      };
      set({ busy: true, busyMessage: `Optimizing Temporal root (${objective})…` });
      try {
        const res = await phyloWorker.call({
          type: 'optimizeBestFitRoot',
          tree: s.tree,
          dateByTipName: s.dateByTipName,
          objective,
        });
        if (opToken !== latestTreeOpToken) return;
        const opt = res.data.optimization;
        const bestCladeTipIds = getDescendantTipIds(s.tree, opt.bestEdgeChildIndex);
        const nextTopologyOps: readonly VphyTopologyOp[] = [
          ...s.topologyOps,
          {
            op: 'best-fit-root',
            objective,
            cladeTipIds: bestCladeTipIds,
            fraction: opt.bestEdgeFraction,
          },
        ];
        const nextViewState: VphyViewState = {
          ...s.viewState,
          collapsedNodeIds: [],
          pinnedMutationNodeIds: [],
          customCladeLabels: {},
          selectedNodeId: null,
        };
        const derived = await refreshDerivedForTree(
          opt.tree,
          s.metadata,
          s.alignment,
          s.features,
          nextViewState
        );
        if (opToken !== latestTreeOpToken) return;
        const inferred = inferBranchUnit(opt.tree, derived.temporal);
        const preservedUnit: BranchUnit =
          s.viewState.branchUnit === 'years' ? 'years' : inferred.branchUnit;
        const finalView: VphyViewState = {
          ...nextViewState,
          branchUnit: preservedUnit,
          calendarAnchor:
            inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? opt.tree.calendarAnchor ?? null,
        };
        const computed = recomputeScene({
          ...s,
          tree: opt.tree,
          ...derived,
          lastExportPdfBytes: null,
          viewState: finalView,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          viewRevision: prev.viewRevision + 1,
          topologyOps: nextTopologyOps,
          tree: opt.tree,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          lastExportPdfBytes: null,
          viewState: finalView,
          scene: computed.scene,
          scopedCounts: computed.scopedCounts,
          preflightReport: computed.preflightReport,
          metrics: {
            lastWorkerParseMs: res.elapsedMs,
            lastLayoutMs: computed.layoutMs,
            lastOpLabel: `Best-fit root (${objective})`,
          },
        }));
        showToast(
          `Best-fit root applied: R² = ${opt.regression.rSquared.toFixed(3)}, tMRCA = ${opt.regression.tmrca.toFixed(2)}`
        );
      } catch (err) {
        if (opToken !== latestTreeOpToken) return;
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    setDateColumn: async (dateColumn) => {
      const s = get();
      if (!s.tree) return;
      const opToken = ++latestTreeOpToken;
      const targetTree = s.tree;
      const dateByTipName = resolveTipDates(targetTree, s.metadata, dateColumn);
      const temporal =
        Object.keys(dateByTipName).length >= 2
          ? (await phyloWorker.call({ type: 'computeTemporal', tree: targetTree, dateByTipName })).data
              .temporal
          : null;
      if (opToken !== latestTreeOpToken || get().tree !== targetTree) return;
      const inferred = inferBranchUnit(targetTree, temporal);
      const nextBranchUnit: BranchUnit =
        targetTree.branchUnit === 'years' ? 'years' : inferred.branchUnit;
      const nextViewState: VphyViewState = {
        ...s.viewState,
        dateColumn,
        branchUnit: nextBranchUnit,
        calendarAnchor:
          inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? targetTree.calendarAnchor ?? null,
        layoutMode:
          s.viewState.layoutMode === 'time-scaled' && nextBranchUnit !== 'years'
            ? 'rectangular'
            : s.viewState.layoutMode,
      };
      const branchUnitConfirmed = nextBranchUnit !== 'unknown';
      const computed = recomputeScene({
        ...s,
        dateByTipName,
        branchUnitConfirmed,
        viewState: nextViewState,
      });
      set((prev) => ({
        viewRevision: prev.viewRevision + 1,
        branchUnitConfirmed,
        dateByTipName,
        temporal,
        viewState: nextViewState,
        scene: computed.scene,
        scopedCounts: computed.scopedCounts,
        preflightReport: computed.preflightReport,
        metrics: { ...prev.metrics, lastLayoutMs: computed.layoutMs },
      }));
    },

    zoomGenomeWindow: (genomeWindow) => {
      get().updateViewState({ genomeWindow });
    },

    exportPdf: async () => {
      const s = get();
      const layoutInput = buildLayoutInputForState(s, { forExport: true });
      if (!layoutInput) return;
      const isSeparateZip =
        s.viewState.multiPanel?.mode === 'overview-inset' &&
        s.viewState.exportPackaging?.mode === 'separate-zip';
      set({
        busy: true,
        busyMessage: isSeparateZip
          ? 'Generating separate-panel PDFs (.zip)…'
          : 'Generating editable vector PDF…',
      });
      try {
        const names = buildPublicationFilenames({
          formatExt: 'pdf',
          journalProfileId: s.viewState.journalProfileId ?? 'generic',
          packaging: s.viewState.exportPackaging ?? null,
          datasetName: s.datasetName,
        });

        if (isSeparateZip) {
          const { panelA, panelB } = buildSeparatePanels(layoutInput);
          const [pdfA, pdfB] = await Promise.all([
            exportSceneToPdf(panelA, { title: `${s.datasetName || 'viralphy-figure'} (Panel A)` }),
            exportSceneToPdf(panelB, { title: `${s.datasetName || 'viralphy-figure'} (Panel B)` }),
          ]);
          const compositeScene = buildSceneGraph(layoutInput);
          const caption = generateStructuredCaption(buildCaptionInputFromState(s, compositeScene));
          const manifest = {
            generator: VIRALPHY_BUILD_ID,
            journalProfileId: s.viewState.journalProfileId ?? 'generic',
            journalStage: s.viewState.journalStage ?? null,
            registryRevision: JOURNAL_REGISTRY_REVISION,
            packaging: 'separate-zip',
            format: 'pdf',
            panels: [
              {
                panel: panelA.panelLabel ?? 'A',
                filename: names.panelAFilename,
                widthMm: panelA.widthMm,
                heightMm: panelA.heightMm,
                tipCount: panelA.stats.renderedTips,
                scaleBarLengthValue: panelA.scaleBarLengthValue,
                bytes: pdfA.byteLength,
              },
              {
                panel: panelB.panelLabel ?? 'B',
                filename: names.panelBFilename,
                widthMm: panelB.widthMm,
                heightMm: panelB.heightMm,
                tipCount: panelB.stats.renderedTips,
                scaleBarLengthValue: panelB.scaleBarLengthValue,
                bytes: pdfB.byteLength,
              },
            ],
            captionFile: 'caption.txt',
          };
          const entries: ZipArchiveEntry[] = [
            { name: names.panelAFilename, data: pdfA },
            { name: names.panelBFilename, data: pdfB },
            { name: 'caption.txt', data: caption.text },
            { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
          ];
          const zipBytes = createZipArchive(entries);
          triggerBlobDownload(zipBytes, names.zipFilename, 'application/zip');
          const maxPanelBytes = Math.max(pdfA.byteLength, pdfB.byteLength);
          const cur = get();
          const refreshed = recomputeScene({
            ...cur,
            lastExportPdfBytes: maxPanelBytes,
            lastExportRasterMetrics: null,
          });
          set({
            busy: false,
            busyMessage: '',
            lastExportPdfBytes: maxPanelBytes,
            lastExportRasterMetrics: null,
            preflightReport: refreshed.preflightReport,
          });
          showToast(
            `Exported Separate Panels ZIP (${names.panelAFilename} + ${names.panelBFilename}, ${(zipBytes.byteLength / 1024).toFixed(1)} KB)`
          );
          return;
        }

        const exportScene = buildSceneGraph(layoutInput);
        const pdfBytes = await exportSceneToPdf(exportScene, {
          title: s.datasetName || 'viralphy-figure',
        });
        triggerBlobDownload(pdfBytes, names.compositeFilename, 'application/pdf');
        const cur = get();
        const refreshed = recomputeScene({
          ...cur,
          lastExportPdfBytes: pdfBytes.byteLength,
          lastExportRasterMetrics: null,
        });
        set({
          busy: false,
          busyMessage: '',
          lastExportPdfBytes: pdfBytes.byteLength,
          lastExportRasterMetrics: null,
          preflightReport: refreshed.preflightReport,
        });
        const modeTag = s.viewState.exportIncludeSelections ? 'Current View' : 'Clean Figure';
        showToast(`Exported ${modeTag} PDF (${(pdfBytes.byteLength / 1024).toFixed(1)} KB)`);
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    exportSvg: () => {
      const s = get();
      const layoutInput = buildLayoutInputForState(s, { forExport: true });
      if (!layoutInput) return;
      const isSeparateZip =
        s.viewState.multiPanel?.mode === 'overview-inset' &&
        s.viewState.exportPackaging?.mode === 'separate-zip';
      const names = buildPublicationFilenames({
        formatExt: 'svg',
        journalProfileId: s.viewState.journalProfileId ?? 'generic',
        packaging: s.viewState.exportPackaging ?? null,
        datasetName: s.datasetName,
      });

      if (isSeparateZip) {
        const { panelA, panelB } = buildSeparatePanels(layoutInput);
        const svgA = exportSceneToSvg(panelA);
        const svgB = exportSceneToSvg(panelB);
        const compositeScene = buildSceneGraph(layoutInput);
        const caption = generateStructuredCaption(buildCaptionInputFromState(s, compositeScene));
        const manifest = {
          generator: VIRALPHY_BUILD_ID,
          journalProfileId: s.viewState.journalProfileId ?? 'generic',
          registryRevision: JOURNAL_REGISTRY_REVISION,
          packaging: 'separate-zip',
          format: 'svg',
          panels: [
            { panel: panelA.panelLabel ?? 'A', filename: names.panelAFilename, widthMm: panelA.widthMm, heightMm: panelA.heightMm },
            { panel: panelB.panelLabel ?? 'B', filename: names.panelBFilename, widthMm: panelB.widthMm, heightMm: panelB.heightMm },
          ],
          captionFile: 'caption.txt',
        };
        const zipBytes = createZipArchive([
          { name: names.panelAFilename, data: svgA },
          { name: names.panelBFilename, data: svgB },
          { name: 'caption.txt', data: caption.text },
          { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
        ]);
        triggerBlobDownload(zipBytes, names.zipFilename, 'application/zip');
        showToast(`Exported Separate Panels SVG ZIP (${names.panelAFilename} + ${names.panelBFilename})`);
        return;
      }

      const exportScene = buildSceneGraph(layoutInput);
      const svg = exportSceneToSvg(exportScene);
      triggerBlobDownload(svg, names.compositeFilename, 'image/svg+xml;charset=utf-8');
      const modeTag = s.viewState.exportIncludeSelections ? 'Current View' : 'Clean Figure';
      showToast(`Exported ${modeTag} layered SVG 1.1`);
    },

    exportPng: async (dpi = 300) => {
      const s = get();
      const layoutInput = buildLayoutInputForState(s, { forExport: true });
      if (!layoutInput) return;
      const isSeparateZip =
        s.viewState.multiPanel?.mode === 'overview-inset' &&
        s.viewState.exportPackaging?.mode === 'separate-zip';
      set({ busy: true, busyMessage: `Rendering ${dpi} DPI PNG…` });
      try {
        const names = buildPublicationFilenames({
          formatExt: 'png',
          journalProfileId: s.viewState.journalProfileId ?? 'generic',
          packaging: s.viewState.exportPackaging ?? null,
          datasetName: s.datasetName,
        });
        const renderExactPhysical = (canvas: HTMLCanvasElement, sc: SceneGraph, d: number) =>
          renderSceneExactPage(canvas, sc, d, { exactPhysicalRounding: true });

        if (isSeparateZip) {
          const { panelA, panelB } = buildSeparatePanels(layoutInput);
          const pngA = await exportSceneToPngBytes(panelA, renderExactPhysical, dpi);
          const pngB = await exportSceneToPngBytes(panelB, renderExactPhysical, dpi);
          const dimsA = computePhysicalPixelDimensions(panelA.widthMm, panelA.heightMm, dpi);
          const dimsB = computePhysicalPixelDimensions(panelB.widthMm, panelB.heightMm, dpi);
          const compositeScene = buildSceneGraph(layoutInput);
          const caption = generateStructuredCaption(buildCaptionInputFromState(s, compositeScene));
          const manifest = {
            generator: VIRALPHY_BUILD_ID,
            journalProfileId: s.viewState.journalProfileId ?? 'generic',
            registryRevision: JOURNAL_REGISTRY_REVISION,
            packaging: 'separate-zip',
            format: 'png',
            dpi,
            panels: [
              { panel: panelA.panelLabel ?? 'A', filename: names.panelAFilename, widthPx: dimsA.widthPx, heightPx: dimsA.heightPx },
              { panel: panelB.panelLabel ?? 'B', filename: names.panelBFilename, widthPx: dimsB.widthPx, heightPx: dimsB.heightPx },
            ],
            captionFile: 'caption.txt',
          };
          const zipBytes = createZipArchive([
            { name: names.panelAFilename, data: pngA },
            { name: names.panelBFilename, data: pngB },
            { name: 'caption.txt', data: caption.text },
            { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
          ]);
          triggerBlobDownload(zipBytes, names.zipFilename, 'application/zip');
          set({ busy: false, busyMessage: '' });
          showToast(`Exported Separate Panels ${dpi} DPI PNG ZIP`);
          return;
        }

        const exportScene = buildSceneGraph(layoutInput);
        const pngBytes = await exportSceneToPngBytes(exportScene, renderExactPhysical, dpi);
        const dims = computePhysicalPixelDimensions(exportScene.widthMm, exportScene.heightMm, dpi);
        triggerBlobDownload(pngBytes, names.compositeFilename, 'image/png');
        const rasterMetrics: RasterExportMetrics = {
          format: 'png',
          dpi,
          pixelWidth: dims.widthPx,
          pixelHeight: dims.heightPx,
          placedWidthMm: exportScene.widthMm,
          placedHeightMm: exportScene.heightMm,
          bytes: pngBytes.byteLength,
        };
        const cur = get();
        const refreshed = recomputeScene({
          ...cur,
          lastExportRasterMetrics: rasterMetrics,
        });
        set({
          busy: false,
          busyMessage: '',
          lastExportRasterMetrics: rasterMetrics,
          preflightReport: refreshed.preflightReport,
        });
        const modeTag = s.viewState.exportIncludeSelections ? 'Current View' : 'Clean Figure';
        showToast(
          `Exported ${modeTag} ${dpi} DPI PNG (${dims.widthPx}×${dims.heightPx} px, ${(pngBytes.byteLength / 1024).toFixed(1)} KB)`
        );
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    exportTiff: async (options) => {
      const s = get();
      const layoutInput = buildLayoutInputForState(s, { forExport: true });
      if (!layoutInput) return;

      // Cancel any in-flight TIFF job before starting a new one
      if (activeTiffAbort) {
        activeTiffAbort.abort();
        activeTiffAbort = null;
      }
      const abortCtrl = new AbortController();
      activeTiffAbort = abortCtrl;

      const dpi = options?.dpi ?? s.viewState.tiffDpi ?? 300;
      const colorMode: TiffColorMode = options?.colorMode ?? s.viewState.tiffColorMode ?? 'rgb';
      const compression: TiffCompressionMode = options?.compression ?? 'lzw';
      const isSeparateZip =
        s.viewState.multiPanel?.mode === 'overview-inset' &&
        s.viewState.exportPackaging?.mode === 'separate-zip';

      set({
        busy: true,
        busyMessage: `Encoding ${dpi} DPI ${colorMode === 'greyscale' ? 'Greyscale' : 'RGB'} ${compression.toUpperCase()} TIFF…`,
        tiffExportProgress: { completedStrips: 0, totalStrips: 1, percent: 0, stage: 'rendering' },
      });

      try {
        const names = buildPublicationFilenames({
          formatExt: 'tif',
          journalProfileId: s.viewState.journalProfileId ?? 'generic',
          packaging: s.viewState.exportPackaging ?? null,
          datasetName: s.datasetName,
        });

        if (isSeparateZip) {
          const { panelA, panelB } = buildSeparatePanels(layoutInput);
          const resA = await exportSceneToTiff(panelA, createCanvasStripRasterizer(), {
            dpi,
            colorMode,
            compression,
            signal: abortCtrl.signal,
            onProgress: (p) =>
              set({
                tiffExportProgress: { ...p, percent: Math.round(p.percent * 0.5) },
              }),
          });
          const resB = await exportSceneToTiff(panelB, createCanvasStripRasterizer(), {
            dpi,
            colorMode,
            compression,
            signal: abortCtrl.signal,
            onProgress: (p) =>
              set({
                tiffExportProgress: { ...p, percent: 50 + Math.round(p.percent * 0.5) },
              }),
          });
          const compositeScene = buildSceneGraph(layoutInput);
          const caption = generateStructuredCaption(buildCaptionInputFromState(s, compositeScene));
          const manifest = {
            generator: VIRALPHY_BUILD_ID,
            journalProfileId: s.viewState.journalProfileId ?? 'generic',
            registryRevision: JOURNAL_REGISTRY_REVISION,
            packaging: 'separate-zip',
            format: 'tiff',
            compression,
            colorMode,
            dpi,
            panels: [
              {
                panel: panelA.panelLabel ?? 'A',
                filename: names.panelAFilename,
                widthPx: resA.widthPx,
                heightPx: resA.heightPx,
                bytes: resA.bytes.byteLength,
              },
              {
                panel: panelB.panelLabel ?? 'B',
                filename: names.panelBFilename,
                widthPx: resB.widthPx,
                heightPx: resB.heightPx,
                bytes: resB.bytes.byteLength,
              },
            ],
            captionFile: 'caption.txt',
          };
          const zipBytes = createZipArchive([
            { name: names.panelAFilename, data: resA.bytes },
            { name: names.panelBFilename, data: resB.bytes },
            { name: 'caption.txt', data: caption.text },
            { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
          ]);
          triggerBlobDownload(zipBytes, names.zipFilename, 'application/zip');
          activeTiffAbort = null;
          set({ busy: false, busyMessage: '', tiffExportProgress: null });
          showToast(
            `Exported Separate Panels ${dpi} DPI LZW TIFF ZIP (${names.panelAFilename} + ${names.panelBFilename})`
          );
          return;
        }

        const exportScene = buildSceneGraph(layoutInput);
        const res = await exportSceneToTiff(exportScene, createCanvasStripRasterizer(), {
          dpi,
          colorMode,
          compression,
          signal: abortCtrl.signal,
          onProgress: (progress) => set({ tiffExportProgress: progress }),
        });
        triggerBlobDownload(res.bytes, names.compositeFilename, 'image/tiff');
        activeTiffAbort = null;

        const rasterMetrics: RasterExportMetrics = {
          format: 'tiff',
          dpi: res.dpi,
          pixelWidth: res.widthPx,
          pixelHeight: res.heightPx,
          placedWidthMm: exportScene.widthMm,
          placedHeightMm: exportScene.heightMm,
          bytes: res.bytes.byteLength,
        };
        const cur = get();
        const refreshed = recomputeScene({
          ...cur,
          lastExportRasterMetrics: rasterMetrics,
        });
        set({
          busy: false,
          busyMessage: '',
          tiffExportProgress: null,
          lastExportRasterMetrics: rasterMetrics,
          preflightReport: refreshed.preflightReport,
        });
        const mbStr =
          res.bytes.byteLength >= 1024 * 1024
            ? `${(res.bytes.byteLength / (1024 * 1024)).toFixed(2)} MB`
            : `${(res.bytes.byteLength / 1024).toFixed(1)} KB`;
        showToast(
          `Exported ${names.compositeFilename} (${res.widthPx}×${res.heightPx} px @ ${res.dpi} DPI ${colorMode.toUpperCase()} LZW, ${mbStr})`
        );
      } catch (err) {
        activeTiffAbort = null;
        const isAbort = err instanceof Error && err.name === 'AbortError';
        set({
          busy: false,
          busyMessage: '',
          tiffExportProgress: null,
          ...(isAbort ? {} : { error: err instanceof Error ? err.message : String(err) }),
        });
        if (isAbort) {
          showToast('TIFF export cancelled (no partial file written)');
        }
      }
    },

    cancelTiffExport: () => {
      if (activeTiffAbort) {
        activeTiffAbort.abort();
        activeTiffAbort = null;
      }
      set({ busy: false, busyMessage: '', tiffExportProgress: null });
    },

    exportSupplementaryAtlas: async () => {
      const s = get();
      const layoutInput = buildLayoutInputForState(s, { forExport: true });
      if (!layoutInput) return;
      set({ busy: true, busyMessage: 'Generating 100%-label Supplementary Atlas PDF…' });
      try {
        // Builds full-coverage Auto-Fit Atlas WITHOUT mutating active main-figure page dimensions!
        const atlasScene = buildSupplementaryAtlas(layoutInput);
        const pdfBytes = await exportSceneToPdf(atlasScene, {
          title: `${s.datasetName || 'viralphy-figure'} — Supplementary Atlas`,
        });
        const safeName = (s.datasetName || 'viralphy-figure').replace(/[^a-zA-Z0-9_-]+/g, '_');
        triggerBlobDownload(pdfBytes, `${safeName}_supplementary_atlas.pdf`, 'application/pdf');
        set({ busy: false, busyMessage: '' });
        showToast(
          `Exported Supplementary Atlas PDF (${atlasScene.stats.visibleTipLabels}/${atlasScene.stats.renderedTips} labels, ${atlasScene.widthMm.toFixed(0)}×${atlasScene.heightMm.toFixed(0)} mm — main figure unchanged)`
        );
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    exportTreeFile: async (format) => {
      const s = get();
      if (!s.tree) return;
      const res = await phyloWorker.call({ type: 'serializeTree', tree: s.tree, format });
      const safeName = (s.datasetName || 'viralphy-tree').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const ext = format === 'nexus' ? 'nexus' : 'nwk';
      triggerBlobDownload(res.data.text, `${safeName}.${ext}`, 'text/plain;charset=utf-8');
      showToast(`Exported ${format.toUpperCase()} tree`);
    },

    saveSessionVphy: (embedData) => {
      const s = get();
      const shouldEmbed = embedData ?? s.embedDataInVphy;
      const stableAnnotations = s.tree
        ? extractStableAnnotations(s.tree, {
            collapsedNodeIds: s.viewState.collapsedNodeIds,
            pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
            customCladeLabels: s.viewState.customCladeLabels ?? {},
            focalTipIds: s.viewState.focalTipIds ?? [],
            studyIsolates: s.viewState.studyIsolates,
            insetCladeTipIds: s.viewState.multiPanel?.insetCladeTipIds,
            overviewHighlightTipIds: s.viewState.multiPanel?.overviewHighlightTipIds,
          })
        : {
            collapsedClades: [],
            pinnedMutationBranches: [],
            customCladeLabels: [],
            pinnedFocalTipIds: [],
            studyIsolateTipIds: [],
          };

      const sourceTreeForIds = s.sourceTree ?? s.fullTreeSnapshot?.tree ?? s.tree;
      const journalProfileId = s.viewState.journalProfileId ?? 'generic';
      const savedSpec = resolveEffectiveJournalProfile(s);
      const savedRevision =
        s.savedSessionJournalMeta?.profileId === journalProfileId
          ? s.savedSessionJournalMeta.revision
          : JOURNAL_REGISTRY_REVISION;

      const session = createVphySessionV2({
        name: s.datasetName || 'viralphy-session',
        viewState: s.viewState,
        embeddedData: shouldEmbed && s.rawTexts ? s.rawTexts : undefined,
        originalTipIds: sourceTreeForIds ? getOriginalTipIds(sourceTreeForIds) : undefined,
        topologyOps: s.topologyOps,
        stableAnnotations,
        persistentSearchQuery: s.viewState.searchQuery,
        sourceCategoryColors: s.sourceCategoryColors,
        journalProfile: {
          profileId: journalProfileId,
          revision: savedRevision,
          stage: s.viewState.journalStage ?? null,
          localOverrides: s.viewState.journalRuleOverrides ?? [],
          savedProfileSpec: savedSpec,
        },
      });
      const json = serializeVphySession(session);
      const safeName = (s.datasetName || 'viralphy-session').replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerBlobDownload(json, `${safeName}.vphy`, 'application/json;charset=utf-8');
      showToast(
        shouldEmbed
          ? 'Saved self-contained .vphy v2 session (full source + active view state)'
          : 'Saved lightweight .vphy v2 session (view state only)'
      );
    },

    saveStyleTemplateVphy: () => {
      const s = get();
      const journalProfileId = s.viewState.journalProfileId ?? 'generic';
      const savedSpec = resolveEffectiveJournalProfile(s);
      const savedRevision =
        s.savedSessionJournalMeta?.profileId === journalProfileId
          ? s.savedSessionJournalMeta.revision
          : JOURNAL_REGISTRY_REVISION;
      const session = createStyleTemplateVphy(s.datasetName || 'viralphy-style', s.viewState, {
        profileId: journalProfileId,
        revision: savedRevision,
        stage: s.viewState.journalStage ?? null,
        localOverrides: s.viewState.journalRuleOverrides ?? [],
        savedProfileSpec: savedSpec,
      });
      const json = serializeVphySession(session);
      const safeName = (s.datasetName || 'viralphy-style').replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerBlobDownload(json, `${safeName}_style_template.vphy`, 'application/json;charset=utf-8');
      showToast('Saved privacy-safe Style Template .vphy (zero sequences, topology, or sample IDs)');
    },
  };
});

export type { SnpTrackMode };
