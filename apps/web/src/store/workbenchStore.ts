/**
 * Zustand state store for the viralphy workbench.
 * Orchestrates Web Worker compute, hot-reloadable metadata, SceneGraph rebuilds,
 * synchronized TempEst & Clade Inspector views, and .vphy / PDF / SVG / PNG exports.
 */

import { create } from 'zustand';
import {
  createVphySession,
  inferBranchUnit,
  parseVphySession,
  resolveTipDates,
  serializeVphySession,
  shouldAutoEnableMetadataColumn,
  validateSearchRegex,
  type AlignmentData,
  type BranchColorMode,
  type BranchGeometryStyle,
  type BranchUnit,
  type ContinuousPaletteName,
  type EditorialPaletteId,
  type EditorialPresetId,
  type GenomeFeature,
  type JournalPresetId,
  type MetadataTable,
  type ParsimonyResult,
  type PhyloTree,
  type RecombinationInterval,
  type RootOptimizationObjective,
  type SnpTrackMode,
  type SupportScale,
  type SupportType,
  type TempEstResult,
  type TipAlignment,
  type TipFontSizePreset,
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
  setSearchQuery: (query: string) => Promise<void>;
  setClickMode: (mode: ClickActionMode) => void;
  selectNode: (nodeId: number | null, openInspector?: boolean) => void;
  setHighlightedTips: (tipIds: number[]) => void;
  toggleCollapseNode: (nodeId: number) => void;
  expandAllClades: () => void;
  togglePinFocalTip: (nodeId: number) => void;
  clearFocalTips: () => void;
  runMidpointRoot: () => Promise<void>;
  runRerootAtBranch: (childNodeIndex: number, fraction?: number) => Promise<void>;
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
  branchGeometry: 'orthogonal',
  branchColorMode: 'clade-consensus',
  tipNodeColorBy: null,
  tipNodeShapeBy: null,
  spotlight: null,
  supportLabelDisplay: 'off',
  showCladeWashes: false,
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
        layoutMode: TreeLayoutMode;
        journalPreset: JournalPresetId;
        editorialPreset: EditorialPresetId;
        palette: EditorialPaletteId;
        branchGeometry: BranchGeometryStyle;
        branchColorMode: BranchColorMode;
        tipAlignment: TipAlignment;
        tipFontSize: TipFontSizePreset;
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
      toggleCollapseNode: (nodeId: number) => void;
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
    branchGeometry: vs.branchGeometry ?? 'orthogonal',
    branchColorMode: vs.branchColorMode ?? 'clade-consensus',
    tipNodeColorBy: vs.tipNodeColorBy ?? null,
    tipNodeShapeBy: vs.tipNodeShapeBy ?? null,
    spotlight: vs.spotlight ?? null,
    spotlightTipIds,
    supportLabelDisplay: vs.supportLabelDisplay ?? 'off',
    showCladeWashes: vs.showCladeWashes ?? false,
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
    showNodeSupports: vs.showNodeSupports,
    supportThreshold: vs.supportThreshold,
    showScaleBar: vs.showScaleBar,
    showLegends: vs.showLegends,
    tracks: vs.tracks,
    showSnpTrack: vs.showSnpTrack,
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
          layoutMode: s.viewState.layoutMode,
          journalPreset: s.viewState.journalPreset,
          editorialPreset: s.viewState.editorialPreset ?? 'custom',
          palette: s.viewState.palette ?? 'nature-editorial',
          branchGeometry: s.viewState.branchGeometry ?? 'orthogonal',
          branchColorMode: s.viewState.branchColorMode ?? 'clade-consensus',
          tipAlignment: s.viewState.tipAlignment ?? 'aligned',
          tipFontSize: s.viewState.tipFontSize ?? 'auto',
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
      toggleCollapseNode: (nodeId: number) => get().toggleCollapseNode(nodeId),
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
          .call({ type: 'reconstructParsimony', tree, alignment, features })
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
    viewState: DEFAULT_VIEW_STATE,
    clickMode: 'inspect',
    viewportFitMode: 'fit-page',
    cameraResetNonce: 0,
    metrics: { lastWorkerParseMs: 0, lastLayoutMs: 0, lastOpLabel: 'idle' },

    clearError: () => set({ error: null }),
    setViewportFitMode: (viewportFitMode) => set({ viewportFitMode }),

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
          tracks,
          colorBranchesBy: demo.defaultColorBranchesBy,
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
          let tree = get().tree;
          let metadata = get().metadata;
          let alignment = get().alignment;
          let features = get().features;
          let recombination = get().recombination;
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
          const restoredViewBase: VphyViewState = {
            ...DEFAULT_VIEW_STATE,
            ...session.viewState,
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
            tracks,
            showHpdBars: hasHpd,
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
          nextViewState = {
            ...prevState.viewState,
            tracks: mergedTracks,
            showSnpTrack: fastaFile ? true : prevState.viewState.showSnpTrack,
            showGenomeMap: gffFile ? true : prevState.viewState.showGenomeMap,
            showRecombination: recombFile ? true : prevState.viewState.showRecombination,
            showCladeInspector: fastaFile ? true : prevState.viewState.showCladeInspector,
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
      const nextViewState: VphyViewState = {
        ...s.viewState,
        ...patch,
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
      const palette: EditorialPaletteId = 'nature-editorial';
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

      if (preset === 'editorial-minimal') {
        const colorCol =
          lowCardCols.find((c) => /clade|lineage|subclade|genotype|subtype/i.test(c.name)) ??
          lowCardCols[0] ??
          null;
        const shapeCol =
          shapeCols.find(
            (c) => c.name !== colorCol?.name && /host|species|source|state|region|country/i.test(c.name)
          ) ??
          shapeCols.find((c) => c.name !== colorCol?.name) ??
          null;
        const hiddenTracks = baseTracks.map((t) => ({ ...t, visible: false }));
        s.updateViewState({
          editorialPreset: 'editorial-minimal',
          palette,
          branchGeometry: 'curved',
          tipAlignment: 'at-tips',
          branchColorMode: 'fitch-ancestral',
          colorBranchesBy: colorCol?.name ?? null,
          tipNodeColorBy: colorCol?.name ?? null,
          tipNodeShapeBy: shapeCol?.name ?? null,
          spotlight: null,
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

    runMidpointRoot: async () => {
      const s = get();
      if (!s.tree) return;
      set({ busy: true, busyMessage: 'Midpoint rooting…' });
      try {
        const res = await phyloWorker.call({ type: 'midpointRoot', tree: s.tree });
        const nextViewState: VphyViewState = {
          ...s.viewState,
          collapsedNodeIds: [],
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
        set({
          busy: false,
          busyMessage: '',
          tree: res.data.tree,
          ...derived,
          viewState: finalView,
          scene,
          metrics: { lastWorkerParseMs: res.elapsedMs, lastLayoutMs: layoutMs, lastOpLabel: 'Midpoint rooted' },
        });
        showToast(`Midpoint rooted (${res.elapsedMs.toFixed(1)} ms)`);
      } catch (err) {
        set({ busy: false, busyMessage: '', error: (err as Error).message });
      }
    },

    runRerootAtBranch: async (childNodeIndex, fraction = 0.5) => {
      const s = get();
      if (!s.tree || childNodeIndex === s.tree.rootIndex) return;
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
        set({
          busy: false,
          busyMessage: '',
          tree: res.data.tree,
          ...derived,
          viewState: finalView,
          scene,
          metrics: { lastWorkerParseMs: res.elapsedMs, lastLayoutMs: layoutMs, lastOpLabel: 'Rerooted branch' },
        });
        showToast('Rerooted tree on selected branch');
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
        set({
          busy: false,
          busyMessage: '',
          tree: opt.tree,
          ...derived,
          viewState: finalView,
          scene,
          metrics: {
            lastWorkerParseMs: res.elapsedMs,
            lastLayoutMs: layoutMs,
            lastOpLabel: `Best-fit root (${objective})`,
          },
        });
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

    saveSessionVphy: (embedData = true) => {
      const s = get();
      const session = createVphySession(
        s.datasetName || 'viralphy-session',
        s.viewState,
        embedData && s.rawTexts ? s.rawTexts : undefined
      );
      const json = serializeVphySession(session);
      const safeName = (s.datasetName || 'viralphy-session').replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerBlobDownload(json, `${safeName}.vphy`, 'application/json;charset=utf-8');
      showToast('Saved portable .vphy session');
    },
  };
});

export type { SnpTrackMode };
