/**
 * Zustand state store for the viralphy workbench.
 * Orchestrates Web Worker compute, hot-reloadable metadata, SceneGraph rebuilds,
 * synchronized TempEst & Clade Inspector views, and .vphy / PDF / SVG / PNG exports.
 */

import { create } from 'zustand';
import {
  createVphySession,
  generateFigureCaption,
  inferBranchUnit,
  parseVphySession,
  resolveTipDates,
  serializeVphySession,
  shouldAutoEnableMetadataColumn,
  validateSearchRegex,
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
  type GenomeFeature,
  type GenomeTrackMode,
  type JournalPresetId,
  type LollipopPosition,
  type MetadataTable,
  type ParsimonyResult,
  type PhyloTree,
  type RecombinationInterval,
  type RootOptimizationObjective,
  type SnpTrackMode,
  type SupportDisplayMode,
  type SupportScale,
  type SupportType,
  type TempEstResult,
  type TipAlignment,
  type TipFontSizePreset,
  type TipLabelFormatConfig,
  type TreeLayoutMode,
  type TreeSearchMatch,
  type TreeSourceFormat,
  type VphyTrackConfig,
  type VphyViewState,
} from '@viralphy/core';
import {
  buildCategoryColorMap,
  buildSceneGraph,
  extractDebugSceneSnapshot,
  isBinaryFlagColumn,
  JOURNAL_PRESETS,
  type DebugSceneSnapshot,
  type SceneGraph,
} from '@viralphy/scene-graph';
import { renderSceneExactPage } from '@viralphy/renderer-canvas';
import { exportSceneToPdf, exportSceneToPngBlob, exportSceneToSvg } from '@viralphy/exporter-vector';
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
}

interface RootHistoryEntry extends FullTreeSnapshot {
  readonly label: string;
  readonly previousFullTreeSnapshot?: FullTreeSnapshot | null;
}

export interface WorkbenchState {
  datasetName: string;
  activeDemoId: BuiltInDemoDataset['id'] | null;
  busy: boolean;
  busyMessage: string;
  error: string | null;
  toast: string | null;

  tree: PhyloTree | null;
  metadata: MetadataTable | null;
  alignment: AlignmentData | null;
  features: readonly GenomeFeature[];
  recombination: readonly RecombinationInterval[];
  tempEst: TempEstResult | null;
  parsimony: ParsimonyResult | null;
  searchMatches: readonly TreeSearchMatch[];
  searchRegexError: string | null;
  dateByTipName: Record<string, number>;
  scene: SceneGraph | null;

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
  setJournalPreset: (preset: JournalPresetId) => void;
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
  clearFocalTips: () => void;
  togglePinMutationBranch: (nodeId: number) => void;
  setCustomCladeLabel: (nodeId: number, label: string) => void;
  setEmbedDataInVphy: (embed: boolean) => void;
  getGeneratedCaption: () => string;
  copyFigureCaption: () => Promise<string>;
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
  exportTreeFile: (format: 'newick' | 'nexus') => Promise<void>;
  saveSessionVphy: (embedData?: boolean) => void;
  clearError: () => void;
}

const DEFAULT_VIEW_STATE: VphyViewState = {
  layoutMode: 'rectangular',
  journalPreset: 'double-column',
  widthMm: 174,
  heightMm: 125,
  autoFitHeight: false,
  editorialPreset: 'surveillance-matrix',
  palette: 'nature-editorial',
  tipAlignment: 'aligned',
  tipFontSize: 'auto',
  tipLabelFormat: null,
  categoryColorOverrides: {},
  panelLabel: null,
  compressLongBranches: false,
  referenceTipName: null,
  branchGeometry: 'orthogonal',
  branchColorMode: 'clade-consensus',
  tipNodeColorBy: null,
  tipNodeShapeBy: null,
  spotlight: null,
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
  showRecombination: false,
  tracks: [],
  colorBranchesBy: null,
  dateColumn: null,
  searchQuery: '',
  selectedNodeId: null,
  highlightedTipIds: [],
  showTempEstPanel: false,
  showCladeInspector: false,
};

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
        tempEstR2: number | null;
        parsimonyMutations: number;
        selectedNodeId: number | null;
        highlightedCount: number;
        searchMatchCount: number;
        collapsedNodeIds: readonly number[];
        genomeWindow: readonly [number, number] | null;
      };
      getExportSceneSnapshot: () => DebugSceneSnapshot | null;
      renderExactPageDataUrl: (dpi?: number) => string | null;
      getGeneratedCaption: () => string;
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
    };
  }
}

interface SceneSourceState {
  tree: PhyloTree | null;
  metadata: MetadataTable | null;
  alignment: AlignmentData | null;
  features: readonly GenomeFeature[];
  recombination: readonly RecombinationInterval[];
  parsimony: ParsimonyResult | null;
  dateByTipName: Record<string, number>;
  searchMatches: readonly TreeSearchMatch[];
  viewState: VphyViewState;
}

function buildSceneForState(
  state: SceneSourceState,
  options?: { forExport?: boolean; includeSelections?: boolean }
): SceneGraph | null {
  if (!state.tree) return null;
  const vs = state.viewState;
  const forExport = Boolean(options?.forExport);
  const includeSelections = forExport
    ? (options?.includeSelections ?? Boolean(vs.exportIncludeSelections))
    : true;

  const requestedLabelMode = vs.tipLabelMode ?? (vs.showTipLabels ? 'auto' : 'off');
  const selectedNodeId = includeSelections ? vs.selectedNodeId : null;
  const highlightedTipIds = includeSelections ? new Set(vs.highlightedTipIds) : new Set<number>();
  // In Clean Figure mode, preserve search matches ONLY when Focal Callouts mode explicitly uses them as focal targets
  const searchMatchedTipIds =
    includeSelections || requestedLabelMode === 'focal'
      ? new Set(state.searchMatches.map((m) => m.nodeIndex))
      : new Set<number>();

  // Spotlight Selection uses active search / pinned / brushed tips even in Clean Figure export
  // because Spotlight is deliberate figure styling rather than transient highlight UI.
  let spotlightTipIds: Set<number> | undefined;
  if (vs.spotlight?.mode === 'selection') {
    spotlightTipIds = new Set<number>();
    for (const m of state.searchMatches) spotlightTipIds.add(m.nodeIndex);
    for (const id of vs.focalTipIds ?? []) spotlightTipIds.add(id);
    for (const id of vs.highlightedTipIds) spotlightTipIds.add(id);
  }

  const effectiveSupportDisplay: SupportDisplayMode =
    vs.supportDisplayMode ?? (vs.showNodeSupports ? 'node-dots' : 'off');
  const effectiveGenomeTrack: GenomeTrackMode =
    vs.genomeTrackMode ?? (vs.showSnpTrack ? 'snp-matrix' : 'off');

  return buildSceneGraph({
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
    tipLabelFormat: vs.tipLabelFormat ?? null,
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
    showRecombination: vs.showRecombination,
    colorBranchesBy: vs.colorBranchesBy,
    selectedNodeId,
    highlightedTipIds,
    searchMatchedTipIds,
    dateByTipName: state.dateByTipName,
  });
}

function recomputeScene(state: SceneSourceState): { scene: SceneGraph | null; layoutMs: number } {
  if (!state.tree) {
    if (typeof window !== 'undefined') window.__DEBUG_SCENE__ = null;
    return { scene: null, layoutMs: 0 };
  }
  const t0 = performance.now();
  const scene = buildSceneForState(state, { forExport: false });
  const layoutMs = performance.now() - t0;

  if (typeof window !== 'undefined') {
    window.__DEBUG_SCENE__ = scene ? extractDebugSceneSnapshot(scene) : null;
  }
  return { scene, layoutMs };
}

export const useWorkbenchStore = create<WorkbenchState>((set, get) => {
  // Attach QA helper hooks once in browser
  if (typeof window !== 'undefined') {
    window.__VIRALPHY_QA__ = {
      getMetrics: () => get().metrics,
      getStateSummary: () => {
        const s = get();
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
          lollipopPosition: s.viewState.lollipopPosition ?? 'top',
          pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
          customCladeLabels: s.viewState.customCladeLabels ?? {},
          rootHistoryDepth: s.rootHistory.length,
          embedDataInVphy: s.embedDataInVphy,
          duplicateMetadataCount: s.metadata?.matchReport.duplicateMetadataIds.length ?? 0,
          unmatchedTipCount: s.metadata?.matchReport.unmatchedTreeTips.length ?? 0,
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
          tempEstR2: s.tempEst ? s.tempEst.rSquared : null,
          parsimonyMutations: s.parsimony?.totalMutations ?? 0,
          selectedNodeId: s.viewState.selectedNodeId,
          highlightedCount: s.viewState.highlightedTipIds.length,
          searchMatchCount: s.searchMatches.length,
          collapsedNodeIds: s.viewState.collapsedNodeIds,
          genomeWindow: s.viewState.genomeWindow,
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
    };
  }

  const showToast = (msg: string) => {
    set({ toast: msg });
    setTimeout(() => {
      if (get().toast === msg) set({ toast: null });
    }, 3200);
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
    const tempEstPromise =
      datedCount >= 2
        ? phyloWorker.call({ type: 'computeTempEst', tree, dateByTipName }).then((r) => r.data.tempEst)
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

    const [tempEst, parsimony, searchMatches] = await Promise.all([
      tempEstPromise,
      parsimonyPromise,
      searchPromise,
    ]);
    return { dateByTipName, tempEst, parsimony, searchMatches };
  };

  return {
    datasetName: '',
    activeDemoId: null,
    busy: false,
    busyMessage: '',
    error: null,
    toast: null,

    tree: null,
    metadata: null,
    alignment: null,
    features: [],
    recombination: [],
    tempEst: null,
    parsimony: null,
    searchMatches: [],
    searchRegexError: null,
    dateByTipName: {},
    scene: null,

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
    setViewportFitMode: (viewportFitMode) => set({ viewportFitMode }),
    setEmbedDataInVphy: (embedDataInVphy) => set({ embedDataInVphy }),

    loadDemo: async (demoId) => {
      const demo = getBuiltInDemos().find((d) => d.id === demoId);
      if (!demo) return;
      set({ busy: true, busyMessage: `Loading ${demo.name}…`, error: null, toast: null, searchRegexError: null });
      try {
        const treeRes = await phyloWorker.call({
          type: 'parseTree',
          text: demo.treeText,
          formatHint: demo.treeFormat,
        });
        const tree = treeRes.data.tree;
        let totalParseMs = treeRes.elapsedMs;

        const metaRes = await phyloWorker.call({
          type: 'parseMetadata',
          text: demo.metadataText,
          tree,
        });
        totalParseMs += metaRes.elapsedMs;
        const metadata = metaRes.data.metadata;

        let alignment: AlignmentData | null = null;
        let features: readonly GenomeFeature[] = [];
        let recombination: readonly RecombinationInterval[] = [];

        if (demo.fastaText) {
          const r = await phyloWorker.call({ type: 'parseFasta', text: demo.fastaText });
          alignment = r.data.alignment;
          totalParseMs += r.elapsedMs;
        }
        if (demo.gff3Text) {
          const r = await phyloWorker.call({ type: 'parseGff3', text: demo.gff3Text });
          features = r.data.features;
          totalParseMs += r.elapsedMs;
        }
        if (demo.recombinationText) {
          const r = await phyloWorker.call({ type: 'parseRecombination', text: demo.recombinationText });
          recombination = r.data.recombination;
          totalParseMs += r.elapsedMs;
        }

        const presetSpec = JOURNAL_PRESETS[demo.defaultPreset];
        const tracks = mergeTracksPreservingColors(
          [],
          metadata,
          demo.defaultTracks,
          DEFAULT_VIEW_STATE.palette ?? 'nature-editorial'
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
          showTempEstPanel: demo.openTempEst,
          showCladeInspector: demo.openCladeInspector,
        };

        const derived = await refreshDerivedForTree(tree, metadata, alignment, features, nextViewState);
        const inferredUnit = inferBranchUnit(tree, derived.tempEst);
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
        const { scene, layoutMs } = recomputeScene({
          tree,
          metadata,
          alignment,
          features,
          recombination,
          parsimony: derived.parsimony,
          dateByTipName: derived.dateByTipName,
          searchMatches: derived.searchMatches,
          viewState: finalViewState,
        });

        set((prev) => ({
          datasetName: demo.name,
          activeDemoId: demo.id,
          busy: false,
          busyMessage: '',
          tree,
          metadata,
          alignment,
          features,
          recombination,
          tempEst: derived.tempEst,
          parsimony: derived.parsimony,
          searchMatches: derived.searchMatches,
          searchRegexError: null,
          dateByTipName: derived.dateByTipName,
          scene,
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
            lastLayoutMs: layoutMs,
            lastOpLabel: `Loaded ${demo.shortLabel}`,
          },
        }));
      } catch (err) {
        set({
          busy: false,
          busyMessage: '',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },

    ingestFiles: async (files) => {
      if (files.length === 0) return;
      set({ busy: true, busyMessage: `Parsing ${files.length} local file(s)…`, error: null });
      try {
        const classified = files.map((f) => ({
          ...f,
          kind: detectDroppedFileKind(f.name, f.text),
        }));

        // Check for portable .vphy session bundle first
        const vphyFile = classified.find((f) => f.kind === 'vphy');
        if (vphyFile) {
          const session = parseVphySession(vphyFile.text);
          const embedded = session.embeddedData;
          const hasEmbeddedTree = Boolean(embedded?.treeText);
          let tree = hasEmbeddedTree ? null : get().tree;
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
            tree = tr.data.tree;
            metadata = tr.data.autoMetadata;
            totalParseMs += tr.elapsedMs;
          }
          if (embedded?.metadataText) {
            const mr = await phyloWorker.call({ type: 'parseMetadata', text: embedded.metadataText, tree });
            metadata = mr.data.metadata;
            totalParseMs += mr.elapsedMs;
          }
          if (embedded?.fastaText) {
            const fr = await phyloWorker.call({ type: 'parseFasta', text: embedded.fastaText });
            alignment = fr.data.alignment;
            totalParseMs += fr.elapsedMs;
          }
          if (embedded?.gff3Text) {
            const gr = await phyloWorker.call({ type: 'parseGff3', text: embedded.gff3Text });
            features = gr.data.features;
            totalParseMs += gr.elapsedMs;
          }
          if (embedded?.recombinationText) {
            const rr = await phyloWorker.call({
              type: 'parseRecombination',
              text: embedded.recombinationText,
            });
            recombination = rr.data.recombination;
            totalParseMs += rr.elapsedMs;
          }

          if (!tree) {
            throw new Error('This .vphy session contains view settings only — please load a tree first.');
          }
          const restoredSupportMode: SupportDisplayMode =
            session.viewState.supportDisplayMode ??
            (session.viewState.showNodeSupports === false ? 'off' : 'node-dots');
          const restoredGenomeMode: GenomeTrackMode =
            session.viewState.genomeTrackMode ??
            (session.viewState.showSnpTrack ? 'snp-matrix' : 'off');
          const restoredViewBase: VphyViewState = {
            ...DEFAULT_VIEW_STATE,
            ...session.viewState,
            supportDisplayMode: restoredSupportMode,
            showNodeSupports: restoredSupportMode !== 'off',
            genomeTrackMode: restoredGenomeMode,
            showSnpTrack: restoredGenomeMode === 'snp-matrix',
            branchUnit: session.viewState.branchUnit ?? tree.branchUnit,
            calendarAnchor: session.viewState.calendarAnchor ?? tree.calendarAnchor ?? null,
            supportType: session.viewState.supportType ?? tree.defaultSupportType,
            supportScale: session.viewState.supportScale ?? 'auto',
          };
          const derived = await refreshDerivedForTree(tree, metadata, alignment, features, restoredViewBase);
          const inferredUnit = inferBranchUnit(tree, derived.tempEst);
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
          const { scene, layoutMs } = recomputeScene({
            tree,
            metadata,
            alignment,
            features,
            recombination,
            parsimony: derived.parsimony,
            dateByTipName: derived.dateByTipName,
            searchMatches: derived.searchMatches,
            viewState: restoredView,
          });
          set((prev) => ({
            datasetName: session.name,
            activeDemoId: null,
            busy: false,
            busyMessage: '',
            tree,
            metadata,
            alignment,
            features,
            recombination,
            tempEst: derived.tempEst,
            parsimony: derived.parsimony,
            searchMatches: derived.searchMatches,
            searchRegexError: null,
            dateByTipName: derived.dateByTipName,
            scene,
            fullTreeSnapshot: hasEmbeddedTree ? null : prev.fullTreeSnapshot,
            rootHistory: hasEmbeddedTree ? [] : prev.rootHistory,
            rawTexts: embedded ? { ...embedded } : prev.rawTexts,
            viewState: restoredView,
            cameraResetNonce: embedded ? prev.cameraResetNonce + 1 : prev.cameraResetNonce,
            metrics: { lastWorkerParseMs: totalParseMs, lastLayoutMs: layoutMs, lastOpLabel: 'Restored .vphy' },
          }));
          showToast(`Restored session "${session.name}"`);
          return;
        }

        const prevState = get();
        const treeFile = classified.find((f) => f.kind === 'tree');
        const metaFile = classified.find((f) => f.kind === 'metadata');
        const fastaFile = classified.find((f) => f.kind === 'fasta');
        const gffFile = classified.find((f) => f.kind === 'gff3');
        const recombFile = classified.find((f) => f.kind === 'recombination');

        const isNewTree = Boolean(treeFile);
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
          tree = tr.data.tree;
          metadata = tr.data.autoMetadata;
          totalParseMs += tr.elapsedMs;
          rawTexts = {
            treeText: treeFile.text,
            treeFormat: tree.sourceFormat,
          };
        }

        if (metaFile) {
          const mr = await phyloWorker.call({ type: 'parseMetadata', text: metaFile.text, tree });
          metadata = mr.data.metadata;
          totalParseMs += mr.elapsedMs;
          if (rawTexts) rawTexts.metadataText = metaFile.text;
        }

        if (fastaFile) {
          const fr = await phyloWorker.call({ type: 'parseFasta', text: fastaFile.text });
          alignment = fr.data.alignment;
          totalParseMs += fr.elapsedMs;
          if (rawTexts) rawTexts.fastaText = fastaFile.text;
        }

        if (gffFile) {
          const gr = await phyloWorker.call({ type: 'parseGff3', text: gffFile.text });
          features = gr.data.features;
          totalParseMs += gr.elapsedMs;
          if (rawTexts) rawTexts.gff3Text = gffFile.text;
        }

        if (recombFile) {
          const rr = await phyloWorker.call({ type: 'parseRecombination', text: recombFile.text });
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
        if (isNewTree) {
          const hasHpd = tree.annotations.some((a) => Boolean(a?.height95Hpd));
          const tracks = mergeTracksPreservingColors(
            [],
            metadata,
            undefined,
            DEFAULT_VIEW_STATE.palette ?? 'nature-editorial'
          );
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
          // Preserve ALL existing view state (rooting, zoom, collapsed clades, existing color maps!)
          const mergedTracks = mergeTracksPreservingColors(
            prevState.viewState.tracks,
            metadata,
            undefined,
            prevState.viewState.palette ?? 'nature-editorial'
          );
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
        const inferredUnit = inferBranchUnit(tree, derived.tempEst);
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

        const { scene, layoutMs } = recomputeScene({
          tree,
          metadata,
          alignment,
          features,
          recombination,
          parsimony: derived.parsimony,
          dateByTipName: derived.dateByTipName,
          searchMatches: derived.searchMatches,
          viewState: finalizedViewState,
        });

        set((prev) => ({
          datasetName: treeFile ? treeFile.name.replace(/\.[^.]+$/, '') : prev.datasetName,
          activeDemoId: null,
          busy: false,
          busyMessage: '',
          tree,
          metadata,
          alignment,
          features,
          recombination,
          tempEst: derived.tempEst,
          parsimony: derived.parsimony,
          searchMatches: derived.searchMatches,
          searchRegexError: isNewTree ? null : prev.searchRegexError,
          dateByTipName: derived.dateByTipName,
          scene,
          fullTreeSnapshot: isNewTree ? null : prev.fullTreeSnapshot,
          rootHistory: isNewTree ? [] : prev.rootHistory,
          rawTexts,
          viewState: finalizedViewState,
          // NEVER reset camera zoom/pan when hot-reloading metadata/tracks!
          cameraResetNonce: isNewTree ? prev.cameraResetNonce + 1 : prev.cameraResetNonce,
          metrics: {
            lastWorkerParseMs: totalParseMs,
            lastLayoutMs: layoutMs,
            lastOpLabel: isNewTree
              ? `Parsed ${tree.tipCount.toLocaleString()} tips (${totalParseMs.toFixed(0)} ms)`
              : 'Hot-reloaded auxiliary data',
          },
        }));

        if (!isNewTree && metaFile && metadata) {
          showToast(
            `Hot-reloaded metadata (${metadata.matchReport.matchedCount}/${metadata.matchReport.totalTreeTips} tips matched — view preserved)`
          );
        } else {
          showToast(`Loaded ${files.map((f) => f.name).join(', ')} (${totalParseMs.toFixed(0)} ms)`);
        }
      } catch (err) {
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
        patch.genomeTrackMode !== undefined && patch.showSnpTrack === undefined
          ? { showSnpTrack: patch.genomeTrackMode === 'snp-matrix' }
          : patch.showSnpTrack !== undefined && patch.genomeTrackMode === undefined
            ? {
                genomeTrackMode: patch.showSnpTrack
                  ? 'snp-matrix'
                  : s.viewState.genomeTrackMode === 'snp-matrix'
                    ? 'off'
                    : (s.viewState.genomeTrackMode ?? 'off'),
              }
            : {};

      const nextViewState: VphyViewState = {
        ...s.viewState,
        ...patch,
        ...syncedSupport,
        ...syncedGenome,
        ...(touchesPresetStyle ? { editorialPreset: 'custom' as const } : {}),
      };
      const { scene, layoutMs } = recomputeScene({ ...s, viewState: nextViewState });
      const shouldRefit =
        patch.autoFitHeight !== undefined && patch.autoFitHeight !== s.viewState.autoFitHeight;
      set({
        viewState: nextViewState,
        scene,
        cameraResetNonce: shouldRefit ? s.cameraResetNonce + 1 : s.cameraResetNonce,
        metrics: { ...s.metrics, lastLayoutMs: layoutMs },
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
      s.updateViewState({ palette, tracks, editorialPreset: 'custom' });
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
      const primaryCladeCol =
        lowCardCols.find((c) => /clade|lineage|subclade|genotype|subtype/i.test(c.name)) ??
        lowCardCols[0] ??
        null;

      if (preset === 'editorial-minimal') {
        const shapeCol =
          shapeCols.find(
            (c) => c.name !== primaryCladeCol?.name && /host|species|source|state|region|country/i.test(c.name)
          ) ??
          shapeCols.find((c) => c.name !== primaryCladeCol?.name) ??
          null;
        const hiddenTracks = baseTracks.map((t) => ({ ...t, visible: false }));
        s.updateViewState({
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
          tracks: hiddenTracks,
        });
        showToast('Applied Editorial Minimal preset (curved branches + tip markers)');
        return;
      }

      if (preset === 'spotlight-focus') {
        const hasSelection =
          s.searchMatches.length > 0 ||
          (s.viewState.focalTipIds?.length ?? 0) > 0 ||
          s.viewState.highlightedTipIds.length > 0;
        const focalCol =
          lowCardCols.find((c) => /season|year|wave|epoch|clade|lineage|subclade/i.test(c.name)) ??
          lowCardCols[0] ??
          null;
        const candidateVals = (focalCol?.uniqueValues ?? []).filter(
          (v) => !/^(outgroup|unknown|other|na|none|unassigned)$/i.test(v.trim())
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

        // Keep at most 2 compact categorical strips so Spotlight dimming reads cleanly without crowding focal labels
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

        s.updateViewState({
          editorialPreset: 'spotlight-focus',
          palette,
          branchGeometry: 'orthogonal',
          tipAlignment: 'aligned',
          branchColorMode: 'fitch-ancestral',
          colorBranchesBy: focalCol?.name ?? s.viewState.colorBranchesBy,
          tipNodeColorBy: focalCol?.name ?? null,
          tipNodeShapeBy: null,
          spotlight,
          supportDisplayMode: 'node-dots',
          showNodeSupports: true,
          showCladeWashes: false,
          branchMutationMode: 'off',
          genomeTrackMode: 'off',
          tipLabelMode: 'auto',
          showTipLabels: true,
          showSnpTrack: false,
          showGenomeMap: false,
          tracks: spotlightTracks,
        });
        showToast(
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
        s.updateViewState({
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
          showGenomeMap: false,
          tracks: hiddenTracks,
        });
        showToast(
          hasGenomeData
            ? 'Applied Lineage Mutations preset (inline pills + top Genome Lollipop Strip)'
            : 'Applied Lineage Mutations preset (load FASTA/GFF3 to display branch mutation callouts)'
        );
        return;
      }

      if (preset === 'classic-monograph') {
        const hiddenTracks = baseTracks.map((t) => ({ ...t, visible: false }));
        const nextLayout: TreeLayoutMode =
          s.viewState.layoutMode === 'circular' ? 'rectangular' : s.viewState.layoutMode;
        s.updateViewState({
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
          tracks: hiddenTracks,
        });
        showToast('Applied Classic Monograph preset (Support-by-Weight + soft clade washes)');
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
      s.updateViewState({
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
      });
      showToast('Applied Surveillance Matrix preset');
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
      const { scene, layoutMs } = recomputeScene({
        ...s,
        searchMatches: [],
        viewState: nextViewState,
      });
      set({
        searchMatches: [],
        searchRegexError: null,
        viewState: nextViewState,
        scene,
        metrics: { ...s.metrics, lastLayoutMs: layoutMs },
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

    setLayoutMode: (layoutMode) => {
      const s = get();
      const effUnit = s.scene?.effectiveBranchUnit ?? s.viewState.branchUnit ?? s.tree?.branchUnit ?? 'unknown';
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
      set({ busy: true, busyMessage: cleaned ? `Re-indexing sites to ${cleaned}…` : 'Re-indexing alignment columns…' });
      try {
        const res = await phyloWorker.call({
          type: 'reconstructParsimony',
          tree: s.tree,
          alignment: s.alignment,
          features: s.features,
          referenceTipName: cleaned,
        });
        const parsimony = res.data.parsimony;
        const { scene, layoutMs } = recomputeScene({
          ...s,
          parsimony,
          viewState: nextViewState,
        });
        set({
          busy: false,
          busyMessage: '',
          parsimony,
          viewState: nextViewState,
          scene,
          metrics: { ...s.metrics, lastWorkerParseMs: res.elapsedMs, lastLayoutMs: layoutMs },
        });
        showToast(
          cleaned
            ? `Site numbering anchored to ${cleaned}`
            : 'Site numbering reset to alignment columns'
        );
      } catch (err) {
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

      let searchMatches: readonly TreeSearchMatch[] = [];
      if (s.tree && query.trim()) {
        const res = await phyloWorker.call({
          type: 'searchTree',
          tree: s.tree,
          query,
          metadata: s.metadata,
        });
        searchMatches = res.data.matches;
      }
      const { scene, layoutMs } = recomputeScene({
        ...s,
        searchMatches,
        viewState: nextViewState,
      });
      set({
        searchMatches,
        searchRegexError: null,
        viewState: nextViewState,
        scene,
        metrics: { ...s.metrics, lastLayoutMs: layoutMs },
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

    getGeneratedCaption: () => {
      const s = get();
      if (!s.tree || !s.scene) return '';
      const vs = s.viewState;
      const sc = s.scene;
      const hasBeastHpd = s.tree.annotations.some((a) => Boolean(a?.height95Hpd));
      return generateFigureCaption({
        tipCount: s.tree.tipCount,
        collapsedCladeCount: sc.stats.collapsedClades,
        layoutMode: sc.layoutMode,
        branchGeometry: sc.branchGeometry,
        widthMm: sc.widthMm,
        heightMm: sc.heightMm,
        branchUnit: sc.effectiveBranchUnit,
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
        branchMutationMode: sc.branchMutationMode,
        branchMutationFilter:
          vs.branchMutationFilter ??
          (s.alignment?.alphabet === 'aa' || s.features.length > 0 ? 'nonsyn-aa' : 'all-nt'),
        branchMutationSynapomorphiesOnly: vs.branchMutationSynapomorphiesOnly ?? true,
        branchMutationMaxPerBranch: vs.branchMutationMaxPerBranch ?? 3,
        displayedMutationPillCount: sc.stats.mutationPillCount,
        genomeTrackMode: sc.genomeTrackMode,
        snpTrackMode: vs.snpTrackMode,
        genomeLengthBp: s.alignment?.length ?? null,
        genomeWindow: vs.genomeWindow,
        hasGff3Features: s.features.length > 0,
        alignmentAlphabet: s.alignment?.alphabet,
        compressLongBranches: Boolean(vs.compressLongBranches),
        truncatedBranchCount: sc.truncatedBranchCount,
        referenceTipName: vs.referenceTipName ?? null,
        subtreeInfo: s.fullTreeSnapshot
          ? {
              extractedTips: s.tree.tipCount,
              fullTreeTips: s.fullTreeSnapshot.tree.tipCount,
            }
          : null,
      });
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
      showToast('Copied figure caption & methods snippet');
      return caption;
    },

    runMidpointRoot: async () => {
      const s = get();
      if (!s.tree) return;
      const prevSnapshot: RootHistoryEntry = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
        label: 'Midpoint root',
        previousFullTreeSnapshot: s.fullTreeSnapshot,
      };
      set({ busy: true, busyMessage: 'Midpoint rooting…' });
      try {
        const res = await phyloWorker.call({ type: 'midpointRoot', tree: s.tree });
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
        const inferred = inferBranchUnit(res.data.tree, derived.tempEst);
        const preservedUnit: BranchUnit =
          s.viewState.branchUnit === 'years' ? 'years' : inferred.branchUnit;
        const finalView: VphyViewState = {
          ...nextViewState,
          branchUnit: preservedUnit,
          calendarAnchor: inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? res.data.tree.calendarAnchor ?? null,
        };
        const { scene, layoutMs } = recomputeScene({
          ...s,
          tree: res.data.tree,
          ...derived,
          viewState: finalView,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          tree: res.data.tree,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          viewState: finalView,
          scene,
          metrics: { lastWorkerParseMs: res.elapsedMs, lastLayoutMs: layoutMs, lastOpLabel: 'Midpoint rooted' },
        }));
        showToast(`Midpoint rooted (${res.elapsedMs.toFixed(1)} ms)`);
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    runRerootAtBranch: async (childNodeIndex, fraction = 0.5) => {
      const s = get();
      if (!s.tree || childNodeIndex === s.tree.rootIndex) return;
      const prevSnapshot: RootHistoryEntry = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
        label: `Branch #${childNodeIndex} reroot`,
        previousFullTreeSnapshot: s.fullTreeSnapshot,
      };
      set({ busy: true, busyMessage: 'Rerooting on selected branch…' });
      try {
        const res = await phyloWorker.call({
          type: 'rerootAtBranch',
          tree: s.tree,
          childNodeIndex,
          fraction,
        });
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
        const inferred = inferBranchUnit(res.data.tree, derived.tempEst);
        const preservedUnit: BranchUnit =
          s.viewState.branchUnit === 'years' ? 'years' : inferred.branchUnit;
        const finalView: VphyViewState = {
          ...nextViewState,
          branchUnit: preservedUnit,
          calendarAnchor: inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? res.data.tree.calendarAnchor ?? null,
        };
        const { scene, layoutMs } = recomputeScene({
          ...s,
          tree: res.data.tree,
          ...derived,
          viewState: finalView,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          tree: res.data.tree,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          viewState: finalView,
          scene,
          metrics: { lastWorkerParseMs: res.elapsedMs, lastLayoutMs: layoutMs, lastOpLabel: 'Rerooted branch' },
        }));
        showToast('Rerooted tree on selected branch');
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    extractCladeSubtree: async (nodeId) => {
      const s = get();
      if (!s.tree || s.tree.isTip[nodeId] || nodeId === s.tree.rootIndex) return;
      const currentSnap: FullTreeSnapshot = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
      };
      const prevSnapshot: RootHistoryEntry = {
        ...currentSnap,
        label: `Extract clade #${nodeId}`,
        previousFullTreeSnapshot: s.fullTreeSnapshot,
      };
      const nextFullTreeSnapshot = s.fullTreeSnapshot ?? currentSnap;
      set({ busy: true, busyMessage: 'Extracting clade subtree…' });
      try {
        const res = await phyloWorker.call({
          type: 'extractSubtree',
          tree: s.tree,
          cladeNodeIndex: nodeId,
        });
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
        const inferred = inferBranchUnit(subTree, derived.tempEst);
        const preservedUnit: BranchUnit =
          s.viewState.branchUnit === 'years' ? 'years' : inferred.branchUnit;
        const finalView: VphyViewState = {
          ...nextViewState,
          branchUnit: preservedUnit,
          calendarAnchor:
            inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? subTree.calendarAnchor ?? null,
        };
        const { scene, layoutMs } = recomputeScene({
          ...s,
          tree: subTree,
          ...derived,
          viewState: finalView,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          tree: subTree,
          fullTreeSnapshot: nextFullTreeSnapshot,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          viewState: finalView,
          scene,
          cameraResetNonce: prev.cameraResetNonce + 1,
          metrics: {
            lastWorkerParseMs: res.elapsedMs,
            lastLayoutMs: layoutMs,
            lastOpLabel: `Focused subtree (${subTree.tipCount} tips)`,
          },
        }));
        showToast(
          `Focused subtree (${subTree.tipCount}/${nextFullTreeSnapshot.tree.tipCount} tips) — Return to Full Tree anytime`
        );
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    returnToFullTree: async () => {
      const s = get();
      if (!s.fullTreeSnapshot || !s.tree) return;
      const target = s.fullTreeSnapshot;
      const prevSnapshot: RootHistoryEntry = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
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
        const { scene, layoutMs } = recomputeScene({
          ...s,
          tree: target.tree,
          ...derived,
          viewState: nextViewState,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          tree: target.tree,
          fullTreeSnapshot: null,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          viewState: nextViewState,
          scene,
          cameraResetNonce: prev.cameraResetNonce + 1,
          metrics: {
            lastWorkerParseMs: 0,
            lastLayoutMs: layoutMs,
            lastOpLabel: `Returned to full tree (${target.tree.tipCount} tips)`,
          },
        }));
        showToast(`Returned to full tree (${target.tree.tipCount.toLocaleString()} tips)`);
      } catch (err) {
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
      const prevSnapshot: RootHistoryEntry = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
        label: reasonLabel ?? `Prune ${validTips.length} tip${validTips.length === 1 ? '' : 's'}`,
        previousFullTreeSnapshot: s.fullTreeSnapshot,
      };
      set({ busy: true, busyMessage: `Pruning ${validTips.length} tip(s)…` });
      try {
        const res = await phyloWorker.call({
          type: 'pruneTips',
          tree: s.tree,
          tipIndices: validTips,
        });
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
        const inferred = inferBranchUnit(prunedTree, derived.tempEst);
        const preservedUnit: BranchUnit =
          s.viewState.branchUnit === 'years' ? 'years' : inferred.branchUnit;
        const finalView: VphyViewState = {
          ...nextViewState,
          branchUnit: preservedUnit,
          calendarAnchor:
            inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? prunedTree.calendarAnchor ?? null,
        };
        const { scene, layoutMs } = recomputeScene({
          ...s,
          tree: prunedTree,
          ...derived,
          viewState: finalView,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          tree: prunedTree,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          viewState: finalView,
          scene,
          metrics: {
            lastWorkerParseMs: res.elapsedMs,
            lastLayoutMs: layoutMs,
            lastOpLabel: `Pruned ${validTips.length} tip${validTips.length === 1 ? '' : 's'}`,
          },
        }));
        showToast(
          `Pruned ${validTips.length} tip${validTips.length === 1 ? '' : 's'} (${prunedTree.tipCount} remaining) — click Undo anytime`
        );
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    undoReroot: async () => {
      const s = get();
      if (s.rootHistory.length === 0) return;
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
        const { scene, layoutMs } = recomputeScene({
          ...s,
          tree: previous.tree,
          ...derived,
          viewState: nextViewState,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          tree: previous.tree,
          fullTreeSnapshot: previous.previousFullTreeSnapshot ?? null,
          rootHistory: remaining,
          ...derived,
          viewState: nextViewState,
          scene,
          cameraResetNonce: tipCountChanged ? prev.cameraResetNonce + 1 : prev.cameraResetNonce,
          metrics: { lastWorkerParseMs: 0, lastLayoutMs: layoutMs, lastOpLabel: `Undid ${previous.label.toLowerCase()}` },
        }));
        showToast(`Undid ${previous.label.toLowerCase()} (restored previous tree)`);
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    runLadderize: async (direction) => {
      const s = get();
      if (!s.tree) return;
      set({ busy: true, busyMessage: `Ladderizing ${direction}…` });
      try {
        const res = await phyloWorker.call({ type: 'ladderize', tree: s.tree, direction });
        const nextViewState: VphyViewState = {
          ...s.viewState,
          ladderize: direction,
          collapsedNodeIds: [],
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
        const { scene, layoutMs } = recomputeScene({
          ...s,
          tree: res.data.tree,
          ...derived,
          viewState: nextViewState,
        });
        set({
          busy: false,
          busyMessage: '',
          tree: res.data.tree,
          ...derived,
          viewState: nextViewState,
          scene,
          metrics: { lastWorkerParseMs: res.elapsedMs, lastLayoutMs: layoutMs, lastOpLabel: `Ladderized ${direction}` },
        });
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    runBestFitRoot: async (objective) => {
      const s = get();
      if (!s.tree) return;
      const prevSnapshot: RootHistoryEntry = {
        tree: s.tree,
        collapsedNodeIds: s.viewState.collapsedNodeIds,
        pinnedMutationNodeIds: s.viewState.pinnedMutationNodeIds ?? [],
        customCladeLabels: s.viewState.customCladeLabels ?? {},
        branchUnit: s.viewState.branchUnit ?? s.tree.branchUnit,
        calendarAnchor: s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
        label: `Best-fit root (${objective})`,
        previousFullTreeSnapshot: s.fullTreeSnapshot,
      };
      set({ busy: true, busyMessage: `Optimizing TempEst root (${objective})…` });
      try {
        const res = await phyloWorker.call({
          type: 'optimizeBestFitRoot',
          tree: s.tree,
          dateByTipName: s.dateByTipName,
          objective,
        });
        const opt = res.data.optimization;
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
        const inferred = inferBranchUnit(opt.tree, derived.tempEst);
        const preservedUnit: BranchUnit =
          s.viewState.branchUnit === 'years' ? 'years' : inferred.branchUnit;
        const finalView: VphyViewState = {
          ...nextViewState,
          branchUnit: preservedUnit,
          calendarAnchor: inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? opt.tree.calendarAnchor ?? null,
        };
        const { scene, layoutMs } = recomputeScene({
          ...s,
          tree: opt.tree,
          ...derived,
          viewState: finalView,
        });
        set((prev) => ({
          busy: false,
          busyMessage: '',
          tree: opt.tree,
          rootHistory: [...prev.rootHistory.slice(-14), prevSnapshot],
          ...derived,
          viewState: finalView,
          scene,
          metrics: {
            lastWorkerParseMs: res.elapsedMs,
            lastLayoutMs: layoutMs,
            lastOpLabel: `Best-fit root (${objective})`,
          },
        }));
        showToast(
          `Best-fit root applied: R² = ${opt.regression.rSquared.toFixed(3)}, tMRCA = ${opt.regression.tmrca.toFixed(2)}`
        );
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    setDateColumn: async (dateColumn) => {
      const s = get();
      if (!s.tree) return;
      const dateByTipName = resolveTipDates(s.tree, s.metadata, dateColumn);
      const tempEst =
        Object.keys(dateByTipName).length >= 2
          ? (await phyloWorker.call({ type: 'computeTempEst', tree: s.tree, dateByTipName })).data.tempEst
          : null;
      const inferred = inferBranchUnit(s.tree, tempEst);
      const nextBranchUnit: BranchUnit =
        s.tree.branchUnit === 'years' ? 'years' : inferred.branchUnit;
      const nextViewState: VphyViewState = {
        ...s.viewState,
        dateColumn,
        branchUnit: nextBranchUnit,
        calendarAnchor: inferred.calendarAnchor ?? s.viewState.calendarAnchor ?? s.tree.calendarAnchor ?? null,
        layoutMode:
          s.viewState.layoutMode === 'time-scaled' && nextBranchUnit !== 'years'
            ? 'rectangular'
            : s.viewState.layoutMode,
      };
      const { scene, layoutMs } = recomputeScene({
        ...s,
        dateByTipName,
        viewState: nextViewState,
      });
      set({
        dateByTipName,
        tempEst,
        viewState: nextViewState,
        scene,
        metrics: { ...s.metrics, lastLayoutMs: layoutMs },
      });
    },

    zoomGenomeWindow: (genomeWindow) => {
      get().updateViewState({ genomeWindow });
    },

    exportPdf: async () => {
      const s = get();
      const exportScene = buildSceneForState(s, { forExport: true });
      if (!exportScene) return;
      set({ busy: true, busyMessage: 'Generating editable vector PDF…' });
      try {
        const pdfBytes = await exportSceneToPdf(exportScene, {
          title: s.datasetName || 'viralphy-figure',
        });
        const safeName = (s.datasetName || 'viralphy-figure').replace(/[^a-zA-Z0-9_-]+/g, '_');
        triggerBlobDownload(pdfBytes, `${safeName}_${s.viewState.journalPreset}.pdf`, 'application/pdf');
        set({ busy: false, busyMessage: '' });
        const modeTag = s.viewState.exportIncludeSelections ? 'Current View' : 'Clean Figure';
        showToast(`Exported ${modeTag} PDF (${(pdfBytes.byteLength / 1024).toFixed(1)} KB)`);
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    exportSvg: () => {
      const s = get();
      const exportScene = buildSceneForState(s, { forExport: true });
      if (!exportScene) return;
      const svg = exportSceneToSvg(exportScene);
      const safeName = (s.datasetName || 'viralphy-figure').replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerBlobDownload(svg, `${safeName}_${s.viewState.journalPreset}.svg`, 'image/svg+xml;charset=utf-8');
      const modeTag = s.viewState.exportIncludeSelections ? 'Current View' : 'Clean Figure';
      showToast(`Exported ${modeTag} layered SVG 1.1`);
    },

    exportPng: async (dpi = 300) => {
      const s = get();
      const exportScene = buildSceneForState(s, { forExport: true });
      if (!exportScene) return;
      set({ busy: true, busyMessage: `Rendering ${dpi} DPI PNG…` });
      try {
        const blob = await exportSceneToPngBlob(exportScene, renderSceneExactPage, dpi);
        const safeName = (s.datasetName || 'viralphy-figure').replace(/[^a-zA-Z0-9_-]+/g, '_');
        triggerBlobDownload(blob, `${safeName}_${dpi}dpi.png`, 'image/png');
        set({ busy: false, busyMessage: '' });
        const modeTag = s.viewState.exportIncludeSelections ? 'Current View' : 'Clean Figure';
        showToast(`Exported ${modeTag} ${dpi} DPI PNG`);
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
      const session = createVphySession(
        s.datasetName || 'viralphy-session',
        s.viewState,
        shouldEmbed && s.rawTexts ? s.rawTexts : undefined
      );
      const json = serializeVphySession(session);
      const safeName = (s.datasetName || 'viralphy-session').replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerBlobDownload(json, `${safeName}.vphy`, 'application/json;charset=utf-8');
      showToast(
        shouldEmbed
          ? 'Saved portable .vphy session (styling + local data)'
          : 'Saved lightweight .vphy session (styling only)'
      );
    },
  };
});

export type { SnpTrackMode };
