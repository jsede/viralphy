import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ArrowUp,
  ArrowDown,
  GitFork,
  Maximize2,
  MousePointerClick,
  Crosshair,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Focus,
  LayoutGrid,
  Dna,
  BookOpen,
  Undo2,
  Palette,
  SlidersHorizontal,
  Bold,
} from 'lucide-react';
import {
  formatTipDisplayLabel,
  JOURNAL_REGISTRY_REVISION,
  type BracketGroupingRule,
  type BranchColorMode,
  type BranchGeometryStyle,
  type BranchMutationCalloutMode,
  type BranchMutationFilterMode,
  type ContinuousPaletteName,
  type EditorialPaletteId,
  type GenomeMutationDisplayStyle,
  type GenomeTrackMode,
  type LollipopPosition,
  type RecombinationColorBy,
  type RecombinationDisplayStyle,
  type RecombinationLabelMode,
  type SpotlightMode,
  type SpotlightTrackLayout,
  type StudyIsolatesMode,
  type SupportDisplayMode,
  type SupportLabelDisplay,
  type SupportScale,
  type SupportType,
  type TipAlignment,
  type TipFontSizePreset,
  type TipLabelFormatConfig,
  type TipLabelMode,
} from '@viralphy/core';
import {
  buildCategoryColorMap,
  computeMaxRecombinationOverlap,
  CURATED_SWATCH_COLORS,
} from '@viralphy/scene-graph';
import { getBuiltInDemos } from '../demos/datasets.js';
import { useWorkbenchStore } from '../store/workbenchStore.js';

const TIP_FONT_PRESETS: Array<{ id: TipFontSizePreset; label: string; title: string }> = [
  { id: 'auto', label: 'Auto', title: 'Automatic tip font size' },
  { id: 'xs', label: 'XS', title: 'Extra small (4.5 pt — fits denser trees)' },
  { id: 's', label: 'S', title: 'Small (5.5 pt)' },
  { id: 'm', label: 'M', title: 'Medium (7.0 pt)' },
  { id: 'l', label: 'L', title: 'Large (9.0 pt)' },
];

export const LeftSidebar: React.FC = () => {
  const demos = getBuiltInDemos();
  const activeDemoId = useWorkbenchStore((s) => s.activeDemoId);
  const tree = useWorkbenchStore((s) => s.tree);
  const scene = useWorkbenchStore((s) => s.scene);
  const metadata = useWorkbenchStore((s) => s.metadata);
  const alignment = useWorkbenchStore((s) => s.alignment);
  const parsimony = useWorkbenchStore((s) => s.parsimony);
  const features = useWorkbenchStore((s) => s.features);
  const recombination = useWorkbenchStore((s) => s.recombination);
  const searchMatches = useWorkbenchStore((s) => s.searchMatches);
  const searchRegexError = useWorkbenchStore((s) => s.searchRegexError);
  const scopedCounts = useWorkbenchStore((s) => s.scopedCounts);
  const viewRevision = useWorkbenchStore((s) => s.viewRevision);
  const sourceCategoryColors = useWorkbenchStore((s) => s.sourceCategoryColors);
  const rootHistory = useWorkbenchStore((s) => s.rootHistory);
  const viewState = useWorkbenchStore((s) => s.viewState);
  const clickMode = useWorkbenchStore((s) => s.clickMode);
  const metrics = useWorkbenchStore((s) => s.metrics);
  const busy = useWorkbenchStore((s) => s.busy);

  const loadDemo = useWorkbenchStore((s) => s.loadDemo);
  const setSearchQuery = useWorkbenchStore((s) => s.setSearchQuery);
  const updateViewState = useWorkbenchStore((s) => s.updateViewState);
  const setPalette = useWorkbenchStore((s) => s.setPalette);
  const applyEditorialPreset = useWorkbenchStore((s) => s.applyEditorialPreset);
  const toggleTrackVisibility = useWorkbenchStore((s) => s.toggleTrackVisibility);
  const toggleTrackLegend = useWorkbenchStore((s) => s.toggleTrackLegend);
  const setTrackPalette = useWorkbenchStore((s) => s.setTrackPalette);
  const reorderTrack = useWorkbenchStore((s) => s.reorderTrack);
  const setCategoryColorOverride = useWorkbenchStore((s) => s.setCategoryColorOverride);
  const resetCategoryColorOverrides = useWorkbenchStore((s) => s.resetCategoryColorOverrides);
  const setReferenceTipName = useWorkbenchStore((s) => s.setReferenceTipName);
  const setClickMode = useWorkbenchStore((s) => s.setClickMode);
  const runMidpointRoot = useWorkbenchStore((s) => s.runMidpointRoot);
  const undoReroot = useWorkbenchStore((s) => s.undoReroot);
  const runLadderize = useWorkbenchStore((s) => s.runLadderize);
  const expandAllClades = useWorkbenchStore((s) => s.expandAllClades);
  const clearFocalTips = useWorkbenchStore((s) => s.clearFocalTips);
  const pinTransientSpotlightSamples = useWorkbenchStore((s) => s.pinTransientSpotlightSamples);
  const zoomGenomeWindow = useWorkbenchStore((s) => s.zoomGenomeWindow);
  const selectNode = useWorkbenchStore((s) => s.selectNode);
  const setCustomCladeLabel = useWorkbenchStore((s) => s.setCustomCladeLabel);
  const enableOverviewInset = useWorkbenchStore((s) => s.enableOverviewInset);
  const disableOverviewInset = useWorkbenchStore((s) => s.disableOverviewInset);
  const updateMultiPanel = useWorkbenchStore((s) => s.updateMultiPanel);

  // Collapsible DEMO DATASETS accordion: auto-collapses once user files are loaded
  const [demoOpen, setDemoOpen] = useState(true);
  const [labelFmtOpen, setLabelFmtOpen] = useState(false);
  const [colorEditorCol, setColorEditorCol] = useState<string | null>(null);
  const [editingCatValue, setEditingCatValue] = useState<string | null>(null);

  useEffect(() => {
    if (activeDemoId === null && tree !== null) {
      setDemoOpen(false);
    }
  }, [activeDemoId, tree]);

  useEffect(() => {
    setColorEditorCol(null);
    setEditingCatValue(null);
  }, [metadata]);

  const categoricalCols = metadata?.columns.filter((c) => c.kind === 'categorical') ?? [];
  const allMetaCols = metadata?.columns ?? [];
  const traitCols =
    metadata?.columns.filter((c) => c.kind === 'categorical' || c.kind === 'continuous') ?? [];
  const shapeEligibleCols = categoricalCols.filter(
    (c) => (c.uniqueValues?.length ?? 0) >= 2 && (c.uniqueValues?.length ?? 0) <= 6
  );
  const colMetaByName = new Map(metadata?.columns.map((c) => [c.name, c]) ?? []);
  const win = viewState.genomeWindow ?? (alignment ? ([1, alignment.length] as const) : null);
  const isProteinAlignment = alignment?.alphabet === 'aa';
  const activeLabelMode: TipLabelMode = viewState.tipLabelMode ?? (viewState.showTipLabels ? 'auto' : 'off');
  const resolvedLabelMode = scene?.resolvedTipLabelMode ?? 'all';
  const activeTipAlignment: TipAlignment = viewState.tipAlignment ?? 'aligned';
  const activeTipFontSize: TipFontSizePreset = viewState.tipFontSize ?? 'auto';
  const activeBranchGeometry: BranchGeometryStyle = viewState.branchGeometry ?? 'orthogonal';
  const activeBranchColorMode: BranchColorMode = viewState.branchColorMode ?? 'clade-consensus';
  const activePalette: EditorialPaletteId = viewState.palette ?? 'nature-editorial';
  const activeSupportDisplay: SupportDisplayMode =
    viewState.supportDisplayMode ?? (viewState.showNodeSupports ? 'node-dots' : 'off');
  const activeSupportLabels: SupportLabelDisplay = viewState.supportLabelDisplay ?? 'off';
  const activeBranchMutationMode: BranchMutationCalloutMode = viewState.branchMutationMode ?? 'off';
  const activeBranchMutationFilter: BranchMutationFilterMode =
    viewState.branchMutationFilter ??
    (isProteinAlignment || features.length > 0 ? 'nonsyn-aa' : 'all-nt');
  const activeSynapomorphiesOnly = viewState.branchMutationSynapomorphiesOnly ?? true;
  const activeMaxMutPerBranch = viewState.branchMutationMaxPerBranch ?? 3;
  const pinnedMutationCount = viewState.pinnedMutationNodeIds?.length ?? 0;
  const activeGenomeTrackMode: GenomeTrackMode =
    viewState.genomeTrackMode ?? (viewState.showSnpTrack ? 'snp-matrix' : 'off');
  const activeShowGenomeMutations: boolean =
    viewState.showGenomeMutations !== undefined
      ? Boolean(viewState.showGenomeMutations)
      : activeGenomeTrackMode === 'lollipop-strip';
  const activeGenomeMutationStyle: GenomeMutationDisplayStyle =
    viewState.genomeMutationStyle ?? 'lollipops';
  const activeMutationGeneFilter: string | null = viewState.mutationGeneFilter ?? null;
  const activeLollipopPosition: LollipopPosition = viewState.lollipopPosition ?? 'top';
  const geneMutationCounts = scene?.geneMutationCounts ?? [];
  const totalQualifyingStripMutations = scene?.totalQualifyingStripMutations ?? 0;
  const activeSpotlightMode: SpotlightMode = viewState.spotlight?.mode ?? 'off';
  const activeSpotlightTrackLayout: SpotlightTrackLayout =
    viewState.spotlightTrackLayout ?? 'callout-cells';
  const spotlightColMeta =
    viewState.spotlight?.mode === 'metadata'
      ? categoricalCols.find((c) => c.name === viewState.spotlight?.column) ?? null
      : null;

  const activeStudyIsolatesMode: StudyIsolatesMode = viewState.studyIsolates?.mode ?? 'off';
  const studyIsolateColMeta =
    activeStudyIsolatesMode === 'metadata'
      ? categoricalCols.find((c) => c.name === viewState.studyIsolates?.column) ?? null
      : null;

  const labelFmt: TipLabelFormatConfig = viewState.tipLabelFormat ?? {};
  const hasCustomLabelFormat = Boolean(
    labelFmt.replaceUnderscores ||
      labelFmt.italic ||
      labelFmt.keepSuffixUpright ||
      labelFmt.displayColumn ||
      labelFmt.delimiter ||
      labelFmt.appendColumn
  );

  const sampleTipName = useMemo(() => {
    if (!tree) return '';
    for (let i = 0; i < tree.nodeCount; i++) {
      if (tree.isTip[i] && tree.names[i]) return tree.names[i]!;
    }
    return '';
  }, [tree]);

  const sampleFormattedLabel = useMemo(
    () => (sampleTipName ? formatTipDisplayLabel(sampleTipName, labelFmt, metadata) : ''),
    [sampleTipName, metadata, labelFmt]
  );

  const referenceTipOptions = useMemo(() => {
    if (!alignment) return [] as string[];
    const names = [...alignment.names].sort((a, b) => a.localeCompare(b));
    const capped = names.slice(0, 200);
    const activeRef = viewState.referenceTipName ?? null;
    if (activeRef && alignment.nameToIndex[activeRef] !== undefined && !capped.includes(activeRef)) {
      capped.unshift(activeRef);
    }
    return capped;
  }, [alignment, viewState.referenceTipName]);

  const updateLabelFormat = (patch: Partial<TipLabelFormatConfig>) => {
    const next: TipLabelFormatConfig = { ...labelFmt, ...patch };
    const isEmpty =
      !next.replaceUnderscores &&
      !next.italic &&
      !next.keepSuffixUpright &&
      !next.displayColumn &&
      !next.delimiter &&
      !next.appendColumn;
    updateViewState({ tipLabelFormat: isEmpty ? null : next });
  };

  const handleStudyIsolatesModeChange = (mode: StudyIsolatesMode) => {
    if (mode === 'off') {
      updateViewState({ studyIsolates: { mode: 'off' } });
      return;
    }
    if (mode === 'pinned') {
      updateViewState({
        studyIsolates: {
          mode: 'pinned',
          tipIds:
            viewState.studyIsolates?.mode === 'pinned'
              ? [...(viewState.studyIsolates.tipIds ?? [])]
              : [],
        },
      });
      return;
    }
    // Metadata mode: explicit user-selected column & value (never auto-inferred from year/country/search)
    const defaultCol =
      categoricalCols.find((c) => /study|isolate|focal|novel|this_study/i.test(c.name)) ??
      categoricalCols[0];
    if (!defaultCol) {
      updateViewState({ studyIsolates: { mode: 'off' } });
      return;
    }
    const vals = defaultCol.uniqueValues ?? [];
    const preferred =
      vals.find((v) => /^(yes|true|1|study|focal)$/i.test(v.trim())) ?? vals[0];
    updateViewState({
      studyIsolates: {
        mode: 'metadata',
        column: defaultCol.name,
        values: preferred ? [preferred] : [],
      },
    });
  };

  const toggleStudyIsolateValue = (val: string) => {
    if (viewState.studyIsolates?.mode !== 'metadata' || !viewState.studyIsolates.column) return;
    const current = new Set(viewState.studyIsolates.values ?? []);
    if (current.has(val)) {
      if (current.size > 1) current.delete(val);
    } else {
      current.add(val);
    }
    updateViewState({
      studyIsolates: {
        mode: 'metadata',
        column: viewState.studyIsolates.column,
        values: Array.from(current),
      },
    });
  };

  const toggleKeepToken = (tok: number) => {
    const cur = labelFmt.keepTokens && labelFmt.keepTokens.length > 0 ? [...labelFmt.keepTokens] : [1];
    const idx = cur.indexOf(tok);
    if (idx >= 0) {
      if (cur.length > 1) cur.splice(idx, 1);
    } else {
      cur.push(tok);
      cur.sort((a, b) => a - b);
    }
    updateLabelFormat({ keepTokens: cur });
  };

  const hasHpdData = Boolean(
    tree?.annotations.some((a) => Boolean(a?.height95Hpd || a?.length95Hpd))
  );
  const hasGenomeData = alignment !== null || features.length > 0;
  const customCladeEntries = Object.entries(viewState.customCladeLabels ?? {})
    .map(([k, v]) => [Number(k), (v ?? '').trim()] as const)
    .filter(([nid, lbl]) => Number.isInteger(nid) && Boolean(lbl));

  const showBracketPicker =
    categoricalCols.length > 0 &&
    viewState.layoutMode !== 'circular' &&
    (activeLabelMode === 'clade-brackets' || resolvedLabelMode === 'clade-brackets');
  const effectiveStroke = scene?.effectiveBranchStrokePt ?? 0.65;
  const isAutoStroke = viewState.branchStrokePt === null || viewState.branchStrokePt === undefined;
  const pinnedFocalCount = viewState.focalTipIds?.length ?? 0;
  const focalFilterCol = viewState.focalCategoryFilter?.column ?? '';
  const focalFilterColMeta = categoricalCols.find((c) => c.name === focalFilterCol) ?? null;

  const activeSupportType: SupportType =
    viewState.supportType ?? tree?.defaultSupportType ?? 'support';
  const activeSupportScale: SupportScale = viewState.supportScale ?? 'auto';
  const effectiveSupportScale =
    scene?.effectiveSupportScale ?? (activeSupportScale === '0-100' ? '0-100' : '0-1');
  const activeBracketRule: BracketGroupingRule = viewState.bracketRule ?? 'monophyletic';
  const overflowItems = scene?.legendOverflow ?? [];
  const overflowByCol = new Map(
    overflowItems.filter((o) => o.column).map((o) => [o.column!, o])
  );
  const effectiveBranchUnit =
    scene?.effectiveBranchUnit ?? viewState.branchUnit ?? tree?.branchUnit ?? 'unknown';

  const panGenome = (direction: -1 | 1) => {
    if (!alignment || !win) return;
    const span = win[1] - win[0];
    if (span >= alignment.length - 1) return;
    const step = Math.max(10, Math.round(span * 0.25)) * direction;
    let nextStart = win[0] + step;
    let nextEnd = win[1] + step;
    if (nextStart < 1) {
      nextEnd += 1 - nextStart;
      nextStart = 1;
    }
    if (nextEnd > alignment.length) {
      nextStart -= nextEnd - alignment.length;
      nextEnd = alignment.length;
    }
    zoomGenomeWindow([Math.max(1, nextStart), Math.min(alignment.length, nextEnd)]);
  };

  const zoomGenome = (factor: 0.5 | 2) => {
    if (!alignment || !win) return;
    const curSpan = win[1] - win[0];
    const nextSpan = Math.max(40, Math.round(curSpan * factor));
    if (nextSpan >= alignment.length - 1) {
      zoomGenomeWindow(null);
      return;
    }
    const mid = Math.floor((win[0] + win[1]) / 2);
    const half = Math.floor(nextSpan / 2);
    let nextStart = Math.max(1, mid - half);
    let nextEnd = nextStart + nextSpan;
    if (nextEnd > alignment.length) {
      nextEnd = alignment.length;
      nextStart = Math.max(1, nextEnd - nextSpan);
    }
    zoomGenomeWindow([nextStart, nextEnd]);
  };

  const handleSpotlightModeChange = (mode: SpotlightMode) => {
    if (mode === 'off') {
      updateViewState({ spotlight: null });
      return;
    }
    if (mode === 'selection') {
      updateViewState({ spotlight: { mode: 'selection' } });
      return;
    }
    const defaultCol =
      categoricalCols.find((c) => /season|year|wave|clade|lineage/i.test(c.name)) ??
      categoricalCols[0];
    if (!defaultCol) {
      updateViewState({ spotlight: null });
      return;
    }
    const vals = (defaultCol.uniqueValues ?? []).filter(
      (v) => !/^(outgroup|unknown|other|na|none)$/i.test(v.trim())
    );
    const pick = vals.length > 0 ? vals[vals.length - 1]! : defaultCol.uniqueValues?.[0];
    updateViewState({
      spotlight: {
        mode: 'metadata',
        column: defaultCol.name,
        values: pick ? [pick] : [],
      },
    });
  };

  const toggleSpotlightValue = (val: string) => {
    if (viewState.spotlight?.mode !== 'metadata' || !viewState.spotlight.column) return;
    const current = new Set(viewState.spotlight.values ?? []);
    if (current.has(val)) {
      if (current.size > 1) current.delete(val);
    } else {
      current.add(val);
    }
    updateViewState({
      spotlight: {
        mode: 'metadata',
        column: viewState.spotlight.column,
        values: Array.from(current),
      },
    });
  };

  return (
    <aside className="sidebar" aria-label="Workbench controls">
      {/* 1. Collapsible Demo Datasets Accordion + Pinned Import Diagnostics */}
      <section className="sidebar-section">
        <button
          type="button"
          className="accordion-header"
          data-testid="demo-accordion-toggle"
          aria-expanded={demoOpen}
          onClick={() => setDemoOpen((o) => !o)}
        >
          <span>
            DEMO DATASETS ({demos.length}) {demoOpen ? '▾' : '▸'}
          </span>
          <span className="mono" style={{ fontWeight: 400, fontSize: 10 }}>
            Offline
          </span>
        </button>

        {demoOpen && (
          <div className="demo-pills" data-testid="demo-accordion-body" style={{ marginTop: 7 }}>
            {demos.map((d) => (
              <button
                key={d.id}
                id={`demo-${d.id}`}
                data-testid={`demo-${d.id}`}
                className={`demo-btn ${activeDemoId === d.id ? 'active' : ''}`}
                onClick={() => void loadDemo(d.id)}
                disabled={busy}
              >
                <span className="demo-btn-title">{d.shortLabel}</span>
                <span className="demo-btn-sub">{d.subtitle}</span>
              </button>
            ))}
          </div>
        )}

        {tree && (
          <div className="import-diag-strip" data-testid="import-diagnostics-bar">
            <span className="mono">{scopedCounts.active.totalTips.toLocaleString()} tips</span>
            {metadata && (
              <span
                className={`mono ${scopedCounts.active.unmatchedTips > 0 ? 'diag-pill-warn' : 'diag-pill-ok'}`}
                data-testid="active-matched-badge"
                title={
                  scopedCounts.active.isSubset
                    ? `Active tree: ${scopedCounts.active.matchedTips}/${scopedCounts.active.totalTips} matched · Source: ${scopedCounts.source.matchedTips}/${scopedCounts.source.totalTips} source tips matched`
                    : 'Metadata rows matched to active tree tip labels'
                }
              >
                {scopedCounts.active.matchedTips}/{scopedCounts.active.totalTips} matched
              </span>
            )}
            {scopedCounts.active.datedTips > 0 && (
              <span className="mono" data-testid="active-dated-badge" title="Active tips with parseable collection dates">
                {scopedCounts.active.datedTips} dated
              </span>
            )}
            {scopedCounts.active.searchQuery && (
              <span className="mono" data-testid="active-search-hits-badge">
                {scopedCounts.active.searchHitCount} {scopedCounts.active.searchQuery} hit{scopedCounts.active.searchHitCount === 1 ? '' : 's'}
              </span>
            )}
            <span
              className={`mono ${scopedCounts.active.zeroLengthBranches > 0 ? 'diag-pill-warn' : ''}`}
              title="Count of branches with branch length = 0 in active tree"
            >
              {scopedCounts.active.zeroLengthBranches} zero-len
            </span>
            {scopedCounts.active.isSubset && metadata && (
              <div className="source-scope-subline mono" data-testid="source-scope-subline">
                Source: {scopedCounts.source.matchedTips}/{scopedCounts.source.totalTips} source tips matched
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Search & Tree Operations */}
      <section className="sidebar-section">
        <h2 className="section-title">
          <span>Search &amp; Tree Ops</span>
          {searchRegexError ? (
            <span className="mono" style={{ color: 'var(--danger)' }} data-testid="search-status-badge">
              Invalid regex
            </span>
          ) : viewState.searchQuery ? (
            <span className="mono" data-testid="search-status-badge">
              {searchMatches.length} hit{searchMatches.length === 1 ? '' : 's'}
            </span>
          ) : null}
        </h2>

        <div style={{ position: 'relative', marginBottom: searchRegexError ? 4 : 8 }}>
          <Search
            size={12}
            style={{ position: 'absolute', left: 8, top: 8, color: 'var(--ink-muted)', pointerEvents: 'none' }}
          />
          <input
            id="search-tips-input"
            data-testid="search-tips-input"
            type="text"
            className={`input-text ${searchRegexError ? 'input-error' : ''}`}
            style={{ paddingLeft: 26 }}
            placeholder="Regex search tips & metadata…"
            aria-invalid={Boolean(searchRegexError)}
            value={viewState.searchQuery}
            onChange={(e) => void setSearchQuery(e.target.value)}
            disabled={!tree}
          />
        </div>
        {searchRegexError && (
          <div className="search-error-msg" role="alert" data-testid="search-regex-error">
            Syntax error ({searchRegexError}) — keeping last valid selection
          </div>
        )}

        <div className="btn-row" style={{ marginBottom: 8 }}>
          <button
            id="btn-midpoint-root"
            data-testid="btn-midpoint-root"
            className="btn btn-xs"
            onClick={() => void runMidpointRoot()}
            disabled={!tree || busy}
          >
            <GitFork size={11} /> Midpoint Root
          </button>
          <button
            id="btn-undo-reroot"
            data-testid="btn-undo-reroot"
            className="btn btn-xs"
            onClick={() => void undoReroot()}
            disabled={!tree || busy || rootHistory.length === 0}
            title={
              rootHistory.length > 0
                ? `Undo: ${rootHistory[rootHistory.length - 1]!.label} (${rootHistory.length} step${rootHistory.length === 1 ? '' : 's'} in tree history)`
                : 'No rerooting, pruning, or subtree steps to undo'
            }
          >
            <Undo2 size={11} /> Undo{rootHistory.length > 0 ? ` (${rootHistory.length})` : ''}
          </button>
          <button
            id="btn-ladderize-down"
            data-testid="btn-ladderize-down"
            className="btn btn-xs"
            onClick={() => void runLadderize('down')}
            disabled={!tree || busy}
            title="Ladderize descending (largest clades at bottom)"
          >
            <ArrowDownWideNarrow size={11} /> Ladderize ↓
          </button>
          <button
            id="btn-ladderize-up"
            data-testid="btn-ladderize-up"
            className="btn btn-xs"
            onClick={() => void runLadderize('up')}
            disabled={!tree || busy}
            title="Ladderize ascending (largest clades at top)"
          >
            <ArrowUpNarrowWide size={11} /> Ladderize ↑
          </button>
          {viewState.collapsedNodeIds.length > 0 && (
            <button
              id="btn-expand-all"
              data-testid="btn-expand-all"
              className="btn btn-xs"
              onClick={expandAllClades}
            >
              <Maximize2 size={11} /> Expand ({viewState.collapsedNodeIds.length})
            </button>
          )}
        </div>

        <div className="segmented" style={{ width: '100%' }} role="group" aria-label="Canvas click mode">
          <button
            type="button"
            data-testid="click-mode-inspect"
            style={{ flex: 1 }}
            className={clickMode === 'inspect' ? 'active' : ''}
            onClick={() => setClickMode('inspect')}
            title="Clicking a branch or tip inspects support, metadata, and mutations"
          >
            <MousePointerClick size={11} style={{ verticalAlign: '-1.5px', marginRight: 4 }} />
            Inspect
          </button>
          <button
            type="button"
            data-testid="click-mode-reroot"
            style={{ flex: 1 }}
            className={clickMode === 'reroot' ? 'active' : ''}
            onClick={() => setClickMode('reroot')}
            title="Clicking any branch reroots the phylogeny at that branch midpoint"
          >
            <Crosshair size={11} style={{ verticalAlign: '-1.5px', marginRight: 4 }} />
            Reroot
          </button>
        </div>
      </section>

      {/* 3. Figure Style, Editorial Presets & Storytelling Modes */}
      <section className="sidebar-section">
        <h2 className="section-title">
          <span>Figure Style</span>
          <span className="mono">
            {scene ? `${scene.widthMm.toFixed(0)}×${scene.heightMm.toFixed(0)}` : `${viewState.widthMm}×${viewState.heightMm}`} mm
          </span>
        </h2>

        {/* One-click Editorial Figure Presets */}
        <div className="preset-strip-v6" role="group" aria-label="Editorial style presets">
          <button
            type="button"
            data-testid="preset-editorial-minimal"
            className={`preset-btn ${viewState.editorialPreset === 'editorial-minimal' ? 'active' : ''}`}
            onClick={() => applyEditorialPreset('editorial-minimal')}
            disabled={!tree}
            title="Nature Editorial palette, Curved branches, At Tips alignment, Tip Colour + Shape markers, zero side heatmaps"
          >
            <Sparkles size={11} />
            <span>Editorial Minimal</span>
          </button>
          <button
            type="button"
            data-testid="preset-spotlight-focus"
            className={`preset-btn ${viewState.editorialPreset === 'spotlight-focus' ? 'active' : ''}`}
            onClick={() => applyEditorialPreset('spotlight-focus')}
            disabled={!tree}
            title="Dim background lineages and highlight the most recent/focal category with focal-only tip labels"
          >
            <Focus size={11} />
            <span>Spotlight Focus</span>
          </button>
          <button
            type="button"
            data-testid="preset-lineage-mutations"
            className={`preset-btn ${viewState.editorialPreset === 'lineage-mutations' ? 'active' : ''}`}
            onClick={() => applyEditorialPreset('lineage-mutations')}
            disabled={!tree || !hasGenomeData}
            title={
              hasGenomeData
                ? 'Clean tree + inline branch mutation callout pills + top Genome Lollipop Strip with zero side heatmap clutter'
                : 'Requires a FASTA alignment (and optional GFF3) — drop a .fasta file or try the Recombinant Viral Genome demo'
            }
          >
            <Dna size={11} />
            <span>Lineage Mutations</span>
          </button>
          <button
            type="button"
            data-testid="preset-classic-monograph"
            className={`preset-btn ${viewState.editorialPreset === 'classic-monograph' ? 'active' : ''}`}
            onClick={() => applyEditorialPreset('classic-monograph')}
            disabled={!tree}
            title="Orthogonal phylogram, At Tips labels, Support-by-Weight, soft 8% clade shading with legend, minimal monochrome+accent styling"
          >
            <BookOpen size={11} />
            <span>Classic Monograph</span>
          </button>
          <button
            type="button"
            data-testid="preset-study-isolates"
            className={`preset-btn ${viewState.editorialPreset === 'study-isolates' ? 'active' : ''}`}
            onClick={() => applyEditorialPreset('study-isolates')}
            disabled={!tree}
            title="Orthogonal 0.7 pt neutral branches, horizontal labels, bold study isolates + regular references, shape fallback, no background washes"
          >
            <Bold size={11} />
            <span>Study Isolates</span>
          </button>
          <button
            type="button"
            data-testid="preset-surveillance-matrix"
            className={`preset-btn ${viewState.editorialPreset === 'surveillance-matrix' ? 'active' : ''}`}
            onClick={() => applyEditorialPreset('surveillance-matrix')}
            disabled={!tree}
            title="Orthogonal branches, Aligned tips, harmonized metadata strips & flat GFF3 ORF/SNP track"
          >
            <LayoutGrid size={11} />
            <span>Surveillance Matrix</span>
          </button>
        </div>

        {viewState.layoutMode === 'circular' && (
          <div className="field-hint" style={{ marginTop: 4 }} data-testid="circular-style-hint">
            Circular view: branch style, tip alignment, clade shading &amp; mutation pills apply to Rectangular views.
          </div>
        )}

        {/* Two-Panel Composition Mode (Single Panel | Overview + Inset) */}
        <div className="field-row" style={{ marginTop: 7 }}>
          <span>Composition</span>
          <div className="segmented" role="group" aria-label="Figure composition mode">
            <button
              type="button"
              data-testid="composition-single"
              style={{ padding: '2px 7px', fontSize: 10.5 }}
              className={viewState.multiPanel?.mode !== 'overview-inset' ? 'active' : ''}
              onClick={() => disableOverviewInset()}
              disabled={!tree}
            >
              Single Panel
            </button>
            <button
              type="button"
              data-testid="composition-overview-inset"
              style={{ padding: '2px 7px', fontSize: 10.5 }}
              className={viewState.multiPanel?.mode === 'overview-inset' ? 'active' : ''}
              onClick={() => enableOverviewInset()}
              disabled={!tree || (tree?.tipCount ?? 0) < 4}
              title="Linked Panel A (full overview) + Panel B (magnified inset) with shared key and independent scale bars"
            >
              Overview + Inset
            </button>
          </div>
        </div>

        {viewState.multiPanel?.mode === 'overview-inset' && (
          <div className="diag-box" style={{ marginTop: 5, gap: 5 }} data-testid="multipanel-controls">
            <div className="field-row" style={{ margin: 0 }}>
              <span style={{ fontSize: 11 }}>Layout</span>
              <div className="segmented" role="group" aria-label="Multi-panel orientation">
                <button
                  type="button"
                  data-testid="multipanel-orient-side-by-side"
                  style={{ padding: '2px 6px', fontSize: 10 }}
                  className={viewState.multiPanel.orientation === 'side-by-side' ? 'active' : ''}
                  onClick={() => updateMultiPanel({ orientation: 'side-by-side' })}
                >
                  Side-by-Side
                </button>
                <button
                  type="button"
                  data-testid="multipanel-orient-stacked"
                  style={{ padding: '2px 6px', fontSize: 10 }}
                  className={viewState.multiPanel.orientation === 'stacked' ? 'active' : ''}
                  onClick={() => updateMultiPanel({ orientation: 'stacked' })}
                >
                  Stacked
                </button>
              </div>
            </div>

            <div className="field-row" style={{ margin: 0 }}>
              <span style={{ fontSize: 11 }}>
                Panel A share ({Math.round((viewState.multiPanel.splitRatio ?? 0.38) * 100)}%)
              </span>
              <input
                type="range"
                data-testid="multipanel-split-slider"
                min={25}
                max={55}
                step={1}
                style={{ width: 92 }}
                value={Math.round((viewState.multiPanel.splitRatio ?? 0.38) * 100)}
                onChange={(e) =>
                  updateMultiPanel({ splitRatio: Number(e.target.value) / 100 })
                }
              />
            </div>

            <div className="field-row" style={{ margin: 0 }}>
              <span style={{ fontSize: 11 }}>Panel Letters</span>
              <select
                data-testid="multipanel-letter-style"
                className="select-compact"
                style={{ maxWidth: 104, height: 22, fontSize: 10.5 }}
                value={viewState.multiPanel.panelLetterStyle ?? 'auto'}
                onChange={(e) =>
                  updateMultiPanel({
                    panelLetterStyle: e.target.value as 'auto' | 'lowercase' | 'uppercase',
                  })
                }
              >
                <option value="auto">Auto (Journal)</option>
                <option value="lowercase">a, b (Nature)</option>
                <option value="uppercase">A, B (EMBO/Sci)</option>
              </select>
            </div>

            <label className="checkbox-row" style={{ padding: 0, fontSize: 11 }}>
              <span>Show Panel B metadata tracks</span>
              <input
                type="checkbox"
                data-testid="toggle-panelb-tracks"
                checked={viewState.multiPanel.insetShowTracks !== false}
                onChange={(e) => updateMultiPanel({ insetShowTracks: e.target.checked })}
              />
            </label>

            {alignment && (
              <label className="checkbox-row" style={{ padding: 0, fontSize: 11 }}>
                <span>Panel B inline branch mutations</span>
                <input
                  type="checkbox"
                  data-testid="toggle-panelb-mutations"
                  checked={Boolean(viewState.multiPanel.insetShowMutations)}
                  onChange={(e) => updateMultiPanel({ insetShowMutations: e.target.checked })}
                />
              </label>
            )}

            {scene?.multiPanel && (
              <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)', lineHeight: 1.35 }}>
                Panel {scene.multiPanel.panelA.label}: {scene.multiPanel.panelA.tipCount} tips · Panel{' '}
                {scene.multiPanel.panelB.label}: {scene.multiPanel.panelB.tipCount} tips
                {scene.multiPanel.hasIndependentScaleBars ? ' · independent scale bars' : ''}
                {scene.multiPanel.isScatteredFocal
                  ? ' · Scattered selection: all focal regions highlighted honestly in Panel A (no intervening tips dropped).'
                  : ''}
              </div>
            )}
          </div>
        )}

        {/* Editorial Palette */}
        <div className="field-row" style={{ marginTop: 6 }}>
          <span>Palette</span>
          <select
            id="palette-select"
            data-testid="palette-select"
            className="select-compact"
            style={{ maxWidth: 156, height: 24, fontSize: 11 }}
            value={activePalette}
            onChange={(e) => setPalette(e.target.value as EditorialPaletteId)}
            disabled={!tree}
          >
            <option value="nature-editorial">Nature Editorial</option>
            <option value="okabe-ito">Okabe-Ito</option>
            <option value="monochrome-accent">Monochrome + Accent</option>
            <option value="viridis-soft">Viridis Soft</option>
          </select>
        </div>

        {/* Branch Geometry Style */}
        <div className="field-row" style={{ marginTop: 6 }}>
          <span>Branch Style</span>
          <div className="segmented" role="group" aria-label="Branch geometry style">
            {(['orthogonal', 'curved', 'slanted'] as const).map((geom) => (
              <button
                key={geom}
                type="button"
                data-testid={`branch-style-${geom}`}
                style={{ padding: '2px 6px', fontSize: 10.5 }}
                className={activeBranchGeometry === geom ? 'active' : ''}
                onClick={() => updateViewState({ branchGeometry: geom })}
                disabled={!tree || viewState.layoutMode === 'circular'}
              >
                {geom === 'orthogonal' ? 'Ortho' : geom === 'curved' ? 'Curved' : 'Slanted'}
              </button>
            ))}
          </div>
        </div>

        {/* Tip Alignment */}
        <div className="field-row" style={{ marginTop: 6 }}>
          <span>Tip Alignment</span>
          <div className="segmented" role="group" aria-label="Tip label alignment">
            <button
              type="button"
              data-testid="tip-align-aligned"
              style={{ padding: '2px 7px', fontSize: 10.5 }}
              className={activeTipAlignment === 'aligned' ? 'active' : ''}
              onClick={() => updateViewState({ tipAlignment: 'aligned' })}
              disabled={!tree || viewState.layoutMode === 'circular'}
            >
              Aligned
            </button>
            <button
              type="button"
              data-testid="tip-align-at-tips"
              style={{ padding: '2px 7px', fontSize: 10.5 }}
              className={activeTipAlignment === 'at-tips' ? 'active' : ''}
              onClick={() => updateViewState({ tipAlignment: 'at-tips' })}
              disabled={!tree || viewState.layoutMode === 'circular'}
            >
              At Tips
            </button>
          </div>
        </div>

        {/* Tip Font Size Presets */}
        <div className="field-row" style={{ marginTop: 6 }}>
          <span>Tip Font Size</span>
          <div className="segmented" role="group" aria-label="Tip label font size">
            {TIP_FONT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                data-testid={`tip-font-${p.id}`}
                style={{ padding: '2px 5px', fontSize: 10 }}
                className={activeTipFontSize === p.id ? 'active' : ''}
                onClick={() => updateViewState({ tipFontSize: p.id })}
                disabled={!tree}
                title={p.title}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {viewState.journalPreset === 'custom' && (
          <div className="field-row" style={{ marginTop: 6, marginBottom: 6 }}>
            <label>
              W (mm)
              <input
                type="number"
                className="input-text"
                style={{ width: 64, marginLeft: 4 }}
                min={50}
                max={420}
                value={viewState.widthMm}
                onChange={(e) =>
                  updateViewState({ widthMm: Math.max(50, Math.min(420, Number(e.target.value) || 174)) })
                }
              />
            </label>
            <label>
              H (mm)
              <input
                type="number"
                className="input-text"
                style={{ width: 64, marginLeft: 4 }}
                min={50}
                max={420}
                value={viewState.heightMm}
                onChange={(e) =>
                  updateViewState({ heightMm: Math.max(50, Math.min(420, Number(e.target.value) || 125)) })
                }
              />
            </label>
          </div>
        )}

        <label
          className="checkbox-row"
          style={{ marginTop: 6 }}
          title={
            (tree?.tipCount ?? 0) > 350
              ? 'Disabled for massive trees (>350 tips); fixed journal height keeps figures compact'
              : 'Expand figure height dynamically so 100% of tips render 1:1 with metadata rows without culling'
          }
        >
          <span>Auto-Fit Height (Show All Tips)</span>
          <input
            id="toggle-autofit-height"
            data-testid="toggle-autofit-height"
            type="checkbox"
            checked={Boolean(viewState.autoFitHeight)}
            disabled={viewState.layoutMode === 'circular' || (tree?.tipCount ?? 0) > 350}
            onChange={(e) => updateViewState({ autoFitHeight: e.target.checked })}
          />
        </label>
        {(tree?.tipCount ?? 0) > 350 && viewState.layoutMode !== 'circular' && (
          <div className="field-hint" data-testid="autofit-disabled-hint">
            Disabled above 350 tips — use Clade Brackets or Focal Callouts
          </div>
        )}

        <div className="field-row" style={{ marginTop: 4, marginBottom: 4 }}>
          <span>Tip Label Mode</span>
          <select
            id="tip-label-mode-select"
            data-testid="tip-label-mode-select"
            className="select-compact"
            style={{ maxWidth: 132 }}
            value={activeLabelMode}
            onChange={(e) => {
              const mode = e.target.value as TipLabelMode;
              updateViewState({ tipLabelMode: mode, showTipLabels: mode !== 'off' });
            }}
            disabled={!tree}
          >
            <option value="auto">
              Auto
              {activeLabelMode === 'auto' && scene
                ? ` (${
                    scene.spotlightActive
                      ? 'Spotlight'
                      : resolvedLabelMode === 'clade-brackets'
                        ? 'Brackets'
                        : resolvedLabelMode === 'all'
                          ? 'All'
                          : 'Off'
                  })`
                : ''}
            </option>
            <option value="all">All</option>
            <option value="focal">Focal Callouts</option>
            <option value="clade-brackets" disabled={categoricalCols.length === 0 || viewState.layoutMode === 'circular'}>
              Clade Brackets
            </option>
            <option value="off">Off</option>
          </select>
        </div>

        {/* Collapsible non-destructive Tip Label Format disclosure */}
        {tree && activeLabelMode !== 'off' && (
          <div>
            <button
              type="button"
              className={`disclosure-btn ${hasCustomLabelFormat ? 'has-active' : ''}`}
              data-testid="label-format-toggle"
              aria-expanded={labelFmtOpen}
              onClick={() => setLabelFmtOpen((o) => !o)}
              title="Format displayed tip labels without altering underlying tip IDs (metadata/FASTA matching stays intact)"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <SlidersHorizontal size={11} />
                <span>Label Format {labelFmtOpen ? '▾' : '▸'}</span>
              </span>
              {hasCustomLabelFormat ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10 }}>
                  <span className="disclosure-dot" />
                  Active
                </span>
              ) : (
                <span style={{ fontSize: 10, color: 'var(--ink-muted)', fontWeight: 400 }}>
                  Clean / Italic
                </span>
              )}
            </button>

            {labelFmtOpen && (
              <div className="diag-box" style={{ marginBottom: 6, gap: 5 }} data-testid="label-format-panel">
                <label className="checkbox-row" style={{ padding: 0, fontSize: 11 }}>
                  <span>Replace &quot;_&quot; with spaces</span>
                  <input
                    type="checkbox"
                    data-testid="toggle-label-underscores"
                    checked={Boolean(labelFmt.replaceUnderscores)}
                    onChange={(e) => updateLabelFormat({ replaceUnderscores: e.target.checked })}
                  />
                </label>

                <label
                  className="checkbox-row"
                  style={{ padding: 0, fontSize: 11 }}
                  title="Renders tip labels in bundled vector Liberation Sans Italic (and BoldItalic for study isolates) across Canvas, SVG, and PDF"
                >
                  <span>
                    Italicize labels <span style={{ fontStyle: 'italic', color: 'var(--ink-muted)' }}>(species)</span>
                  </span>
                  <input
                    type="checkbox"
                    data-testid="toggle-label-italic"
                    checked={Boolean(labelFmt.italic)}
                    onChange={(e) => updateLabelFormat({ italic: e.target.checked })}
                  />
                </label>

                {labelFmt.italic && (
                  <label
                    className="checkbox-row"
                    style={{ padding: 0, fontSize: 11 }}
                    title="Keep appended accession/ID suffix upright while italicizing taxon/species span"
                  >
                    <span>Keep suffix upright</span>
                    <input
                      type="checkbox"
                      data-testid="toggle-label-keep-suffix-upright"
                      checked={Boolean(labelFmt.keepSuffixUpright)}
                      onChange={(e) => updateLabelFormat({ keepSuffixUpright: e.target.checked })}
                    />
                  </label>
                )}

                {allMetaCols.length > 0 && (
                  <div className="field-row" style={{ marginTop: 0 }}>
                    <span style={{ color: 'var(--ink-muted)' }}>Display Field</span>
                    <select
                      data-testid="select-label-display-column"
                      className="select-compact"
                      style={{ maxWidth: 118, height: 22, fontSize: 10.5, padding: '0 4px' }}
                      value={labelFmt.displayColumn ?? ''}
                      onChange={(e) => updateLabelFormat({ displayColumn: e.target.value || null })}
                    >
                      <option value="">Tip ID (default)</option>
                      {allMetaCols.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="field-row" style={{ marginTop: 0 }}>
                  <span style={{ color: 'var(--ink-muted)' }}>Split Header</span>
                  <select
                    data-testid="select-label-delimiter"
                    className="select-compact"
                    style={{ maxWidth: 118, height: 22, fontSize: 10.5, padding: '0 4px' }}
                    value={labelFmt.delimiter ?? ''}
                    onChange={(e) => {
                      const val = (e.target.value || null) as '|' | '/' | '_' | null;
                      updateLabelFormat({
                        delimiter: val,
                        keepTokens: val ? (labelFmt.keepTokens?.length ? labelFmt.keepTokens : [1]) : undefined,
                      });
                    }}
                  >
                    <option value="">None (full ID)</option>
                    <option value="|">Pipe (|)</option>
                    <option value="/">Slash (/)</option>
                    <option value="_">Underscore (_)</option>
                  </select>
                </div>

                {labelFmt.delimiter && (
                  <div className="field-row" style={{ marginTop: 0 }}>
                    <span style={{ color: 'var(--ink-muted)' }}>Keep Token #</span>
                    <div className="spotlight-chips">
                      {[1, 2, 3, 4, 5].map((tok) => {
                        const active = (labelFmt.keepTokens ?? [1]).includes(tok);
                        return (
                          <button
                            key={tok}
                            type="button"
                            data-testid={`label-token-${tok}`}
                            className={`spotlight-chip ${active ? 'active' : ''}`}
                            style={{ padding: '1px 6px' }}
                            onClick={() => toggleKeepToken(tok)}
                            title={`Include field #${tok} from split header`}
                          >
                            {tok}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {allMetaCols.length > 0 && (
                  <div className="field-row" style={{ marginTop: 0 }}>
                    <span style={{ color: 'var(--ink-muted)' }}>Append Field</span>
                    <select
                      data-testid="select-label-append"
                      className="select-compact"
                      style={{ maxWidth: 118, height: 22, fontSize: 10.5, padding: '0 4px' }}
                      value={labelFmt.appendColumn ?? ''}
                      onChange={(e) => updateLabelFormat({ appendColumn: e.target.value || null })}
                    >
                      <option value="">None</option>
                      {allMetaCols.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {sampleFormattedLabel && (
                  <div
                    style={{
                      fontSize: 10,
                      color: 'var(--ink-secondary)',
                      borderTop: '1px dashed var(--border)',
                      paddingTop: 4,
                      wordBreak: 'break-all',
                    }}
                    data-testid="label-format-preview"
                  >
                    <span style={{ color: 'var(--ink-muted)' }}>Preview: </span>
                    <span style={{ fontStyle: labelFmt.italic ? 'italic' : 'normal', fontWeight: 600 }}>
                      {sampleFormattedLabel}
                    </span>
                  </div>
                )}

                {hasCustomLabelFormat && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-xs"
                      data-testid="btn-reset-label-format"
                      style={{ padding: '1px 6px', fontSize: 10 }}
                      onClick={() => updateViewState({ tipLabelFormat: null })}
                    >
                      Reset format
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Explicit Study Isolates selector (renders matching tips in Bold / BoldItalic) */}
            <div data-testid="study-isolates-section" style={{ marginTop: 4, marginBottom: 4 }}>
              <div className="field-row" style={{ marginTop: 0 }}>
                <span title="Render explicitly designated study isolates in bold while keeping reference taxa regular (never auto-inferred)">
                  Study Isolates
                </span>
                <select
                  data-testid="select-study-isolates-mode"
                  className="select-compact"
                  style={{ maxWidth: 132, height: 22, fontSize: 11 }}
                  value={activeStudyIsolatesMode}
                  onChange={(e) => handleStudyIsolatesModeChange(e.target.value as StudyIsolatesMode)}
                  disabled={!tree}
                >
                  <option value="off">Off</option>
                  <option value="metadata" disabled={categoricalCols.length === 0}>
                    Metadata Value
                  </option>
                  <option value="pinned">Pinned Tips</option>
                </select>
              </div>

              {activeStudyIsolatesMode === 'metadata' && viewState.studyIsolates && (
                <div className="diag-box" style={{ marginTop: 4, gap: 5 }} data-testid="study-isolates-controls">
                  <div className="field-row" style={{ marginTop: 0 }}>
                    <span style={{ color: 'var(--ink-muted)' }}>Column</span>
                    <select
                      data-testid="select-study-isolates-column"
                      className="select-compact"
                      style={{ maxWidth: 126, height: 22, fontSize: 10.5 }}
                      value={viewState.studyIsolates.column ?? ''}
                      onChange={(e) => {
                        const colName = e.target.value;
                        const metaCol = categoricalCols.find((c) => c.name === colName);
                        const vals = metaCol?.uniqueValues ?? [];
                        const preferred =
                          vals.find((v) => /^(yes|true|1|study|focal)$/i.test(v.trim())) ?? vals[0];
                        updateViewState({
                          studyIsolates: {
                            mode: 'metadata',
                            column: colName,
                            values: preferred ? [preferred] : [],
                          },
                        });
                      }}
                    >
                      {categoricalCols.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {studyIsolateColMeta && (
                    <div className="spotlight-chips" data-testid="study-isolates-value-chips">
                      {(studyIsolateColMeta.uniqueValues ?? []).slice(0, 12).map((val) => {
                        const isActive = (viewState.studyIsolates?.values ?? []).includes(val);
                        return (
                          <button
                            key={val}
                            type="button"
                            data-testid={`study-isolate-value-${val}`}
                            className={`spotlight-chip ${isActive ? 'active' : ''}`}
                            onClick={() => toggleStudyIsolateValue(val)}
                          >
                            {val}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="mono" style={{ fontSize: 10, color: 'var(--ink-secondary)' }} data-testid="study-isolates-count">
                    {scene?.studyIsolateCount ?? 0} bold study isolate{(scene?.studyIsolateCount ?? 0) === 1 ? '' : 's'}
                  </div>
                </div>
              )}

              {activeStudyIsolatesMode === 'pinned' && (
                <div className="diag-box" style={{ marginTop: 4, gap: 4 }} data-testid="study-isolates-pinned-box">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="mono" style={{ fontSize: 10 }} data-testid="study-isolates-count">
                      {viewState.studyIsolates?.tipIds?.length ?? 0} pinned study isolate(s)
                    </span>
                    {(viewState.studyIsolates?.tipIds?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        className="btn btn-xs"
                        style={{ padding: '1px 5px', fontSize: 10 }}
                        onClick={() => updateViewState({ studyIsolates: { mode: 'off' } })}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                    Click any tip on the tree and press <strong>Mark Study</strong> in Inspector.
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {showBracketPicker && (
          <div className="diag-box" style={{ marginTop: 2, marginBottom: 6, gap: 5 }}>
            <div className="field-row" style={{ marginTop: 0 }}>
              <span style={{ color: 'var(--ink-muted)' }}>Bracket Column</span>
              <select
                id="bracket-column-select"
                data-testid="bracket-column-select"
                className="select-compact"
                style={{ maxWidth: 122, height: 22, fontSize: 11 }}
                value={viewState.bracketColumn ?? ''}
                onChange={(e) => updateViewState({ bracketColumn: e.target.value || null })}
              >
                <option value="">Auto (clade/1st)</option>
                {categoricalCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field-row" style={{ marginTop: 0 }}>
              <span style={{ color: 'var(--ink-muted)' }}>Bracket Rule</span>
              <select
                id="bracket-rule-select"
                data-testid="bracket-rule-select"
                className="select-compact"
                style={{ maxWidth: 142, height: 22, fontSize: 11 }}
                value={activeBracketRule}
                onChange={(e) => updateViewState({ bracketRule: e.target.value as BracketGroupingRule })}
              >
                <option value="monophyletic">Monophyletic Clades</option>
                <option value="contiguous-runs">Contiguous Runs</option>
              </select>
            </div>
            {scene?.bracketSummary && (
              <div className="mono" style={{ fontSize: 10, color: 'var(--ink-secondary)' }} data-testid="bracket-summary">
                {scene.bracketSummary.captionText}
              </div>
            )}
            <label className="checkbox-row" style={{ padding: 0, fontSize: 11 }}>
              <span>Show Caption on Figure</span>
              <input
                type="checkbox"
                data-testid="toggle-bracket-caption"
                checked={Boolean(viewState.showBracketCaption)}
                onChange={(e) => updateViewState({ showBracketCaption: e.target.checked })}
              />
            </label>
          </div>
        )}

        {activeLabelMode === 'focal' && (
          <div className="diag-box" style={{ marginTop: 4, marginBottom: 6, gap: 5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span data-testid="focal-callout-count">
                {scene
                  ? `${scene.stats.visibleTipLabels}/${scene.stats.totalFocalCandidates} focal callouts`
                  : 'Focal Callouts'}
              </span>
              {(pinnedFocalCount > 0 || viewState.focalCategoryFilter) && (
                <button className="btn btn-xs" style={{ padding: '1px 5px', fontSize: 10 }} onClick={clearFocalTips}>
                  Clear
                </button>
              )}
            </div>
            {categoricalCols.length > 0 && (
              <div style={{ display: 'flex', gap: 4 }}>
                <select
                  data-testid="focal-filter-column"
                  className="select-compact"
                  style={{ flex: 1, height: 22, fontSize: 10.5, padding: '0 4px' }}
                  value={focalFilterCol}
                  onChange={(e) => {
                    const colName = e.target.value;
                    if (!colName) {
                      updateViewState({ focalCategoryFilter: null });
                    } else {
                      const cMeta = categoricalCols.find((c) => c.name === colName);
                      const firstVal = cMeta?.uniqueValues?.[0] ?? '';
                      updateViewState({
                        focalCategoryFilter: firstVal ? { column: colName, value: firstVal } : null,
                      });
                    }
                  }}
                >
                  <option value="">Filter column…</option>
                  {categoricalCols.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {focalFilterColMeta && (
                  <select
                    data-testid="focal-filter-value"
                    className="select-compact"
                    style={{ flex: 1, height: 22, fontSize: 10.5, padding: '0 4px' }}
                    value={viewState.focalCategoryFilter?.value ?? ''}
                    onChange={(e) =>
                      updateViewState({
                        focalCategoryFilter: e.target.value
                          ? { column: focalFilterCol, value: e.target.value }
                          : null,
                      })
                    }
                  >
                    {(focalFilterColMeta.uniqueValues ?? []).map((val) => (
                      <option key={val} value={val}>
                        {val}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>
        )}

        <label className="checkbox-row">
          <span>Tip Leader Lines</span>
          <input
            id="toggle-leader-lines"
            data-testid="toggle-leader-lines"
            type="checkbox"
            checked={resolvedLabelMode === 'focal' ? true : (viewState.showTipLeaderLines ?? true)}
            disabled={
              viewState.layoutMode === 'circular' ||
              resolvedLabelMode === 'focal' ||
              activeTipAlignment === 'at-tips' ||
              resolvedLabelMode !== 'all'
            }
            onChange={(e) => updateViewState({ showTipLeaderLines: e.target.checked })}
          />
        </label>
        {resolvedLabelMode === 'focal' && viewState.layoutMode !== 'circular' && (
          <div className="field-hint" data-testid="leader-lines-hint">
            Always on for Focal Callouts
          </div>
        )}
        {resolvedLabelMode === 'all' && activeTipAlignment === 'at-tips' && viewState.layoutMode !== 'circular' && (
          <div className="field-hint" data-testid="leader-lines-at-tips-hint">
            Not used with At Tips alignment
          </div>
        )}

        {/* Always-accessible Clade Background Shading (8% Wash) + Shade By selector */}
        {viewState.layoutMode !== 'circular' && (categoricalCols.length > 0 || customCladeEntries.length > 0) && (
          <div style={{ marginTop: 2, marginBottom: 4 }}>
            <label
              className="checkbox-row"
              title="Shade monophyletic clades (or your custom-labeled clades) with a subtle 8% background tint"
            >
              <span>Clade Shading (8% Wash)</span>
              <input
                type="checkbox"
                data-testid="toggle-clade-washes"
                checked={Boolean(viewState.showCladeWashes)}
                onChange={(e) => updateViewState({ showCladeWashes: e.target.checked })}
              />
            </label>
            {viewState.showCladeWashes && (
              <div className="diag-box" style={{ marginTop: 3, gap: 4 }} data-testid="clade-wash-options">
                {customCladeEntries.length === 0 && !showBracketPicker && categoricalCols.length > 0 && (
                  <div className="field-row" style={{ marginTop: 0 }}>
                    <span style={{ color: 'var(--ink-muted)' }}>Shade By</span>
                    <select
                      id="clade-wash-column-select"
                      data-testid="clade-wash-column-select"
                      className="select-compact"
                      style={{ maxWidth: 132, height: 22, fontSize: 11 }}
                      value={viewState.bracketColumn ?? ''}
                      onChange={(e) => updateViewState({ bracketColumn: e.target.value || null })}
                    >
                      <option value="">
                        Auto{scene?.cladeWashSummary?.column ? ` (${scene.cladeWashSummary.column})` : ''}
                      </option>
                      {categoricalCols.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {scene?.cladeWashSummary && (
                  <div className="mono" style={{ fontSize: 10, color: 'var(--ink-secondary)' }} data-testid="clade-wash-summary">
                    {scene.cladeWashSummary.source === 'custom'
                      ? `Shading ${scene.cladeWashSummary.count} custom clade callout${scene.cladeWashSummary.count === 1 ? '' : 's'}`
                      : scene.cladeWashSummary.count > 0
                        ? `Shading ${scene.cladeWashSummary.count} ${
                            scene.cladeWashSummary.source === 'brackets' ? 'bracketed' : 'monophyletic'
                          } clade${scene.cladeWashSummary.count === 1 ? '' : 's'} by ${scene.cladeWashSummary.column}`
                        : `No monophyletic clades in "${scene.cladeWashSummary.column}" — choose another column or label a clade in Inspector`}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Active Custom Clade Callout Labels quick manager */}
        {customCladeEntries.length > 0 && (
          <div className="diag-box" style={{ marginTop: 2, marginBottom: 6, gap: 4 }} data-testid="custom-clade-chips">
            <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
              Custom Clade Labels ({customCladeEntries.length})
            </div>
            <div className="spotlight-chips">
              {customCladeEntries.map(([nid, lbl]) => (
                <span key={nid} className="spotlight-chip active" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    style={{ all: 'unset', cursor: 'pointer' }}
                    onClick={() => selectNode(nid, true)}
                    title="Inspect this clade"
                  >
                    {lbl}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove clade label ${lbl}`}
                    style={{ all: 'unset', cursor: 'pointer', fontWeight: 700, paddingLeft: 2 }}
                    onClick={() => setCustomCladeLabel(nid, '')}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Focus + Context Spotlight Mode */}
        <div className="field-row" style={{ marginTop: 6 }}>
          <span>Spotlight Focus</span>
          <select
            id="spotlight-mode-select"
            data-testid="spotlight-mode-select"
            className="select-compact"
            style={{ maxWidth: 136, height: 24, fontSize: 11 }}
            value={activeSpotlightMode}
            onChange={(e) => handleSpotlightModeChange(e.target.value as SpotlightMode)}
            disabled={!tree}
          >
            <option value="off">Off</option>
            <option value="metadata" disabled={categoricalCols.length === 0}>
              Metadata Value
            </option>
            <option value="selection">Active Search / Pinned</option>
          </select>
        </div>

        {activeSpotlightMode === 'metadata' && viewState.spotlight && (
          <div className="diag-box" style={{ marginTop: 4, marginBottom: 4, gap: 5 }} data-testid="spotlight-controls">
            <div className="field-row" style={{ marginTop: 0 }}>
              <span style={{ color: 'var(--ink-muted)' }}>Column</span>
              <select
                data-testid="spotlight-column-select"
                className="select-compact"
                style={{ maxWidth: 132, height: 22, fontSize: 11 }}
                value={viewState.spotlight.column ?? ''}
                onChange={(e) => {
                  const colName = e.target.value;
                  const metaCol = categoricalCols.find((c) => c.name === colName);
                  const firstVal = metaCol?.uniqueValues?.[0];
                  updateViewState({
                    spotlight: {
                      mode: 'metadata',
                      column: colName,
                      values: firstVal ? [firstVal] : [],
                    },
                  });
                }}
              >
                {categoricalCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            {spotlightColMeta && (
              <div className="spotlight-chips" data-testid="spotlight-value-chips">
                {(spotlightColMeta.uniqueValues ?? []).slice(0, 14).map((val) => {
                  const isActive = (viewState.spotlight?.values ?? []).includes(val);
                  return (
                    <button
                      key={val}
                      type="button"
                      data-testid={`spotlight-value-${val}`}
                      className={`spotlight-chip ${isActive ? 'active' : ''}`}
                      onClick={() => toggleSpotlightValue(val)}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeSpotlightMode === 'selection' && (
          <div className="diag-box" style={{ marginTop: 4, marginBottom: 4, gap: 4 }} data-testid="spotlight-selection-note">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span className="mono" style={{ fontSize: 10 }}>
                Spotlighted: {scene?.spotlightCount ?? 0} tip(s)
              </span>
              {(searchMatches.length > 0 || viewState.highlightedTipIds.length > 0) && (
                <button
                  type="button"
                  className="btn btn-xs"
                  data-testid="sidebar-pin-transient-spotlight"
                  style={{ padding: '1px 6px', fontSize: 10 }}
                  onClick={() => pinTransientSpotlightSamples()}
                  title="Pin transient search/brush samples so they persist in Clean Figure exports"
                >
                  Pin samples
                </button>
              )}
            </div>
          </div>
        )}

        {(activeSpotlightMode !== 'off' || activeLabelMode === 'focal') &&
          viewState.layoutMode !== 'circular' && (
            <div className="field-row" style={{ marginTop: 4, marginBottom: 4 }} data-testid="spotlight-track-layout-toggle">
              <span
                style={{ color: 'var(--ink-muted)' }}
                title="Callout cells attach compact tipId-matched metadata directly to each fanned focal label; Full context places full strips beside the tree before outer leader routing."
              >
                Spotlight Tracks
              </span>
              <div className="segmented" role="group" aria-label="Spotlight metadata track layout">
                <button
                  type="button"
                  data-testid="spotlight-layout-callout-cells"
                  style={{ padding: '2px 6px', fontSize: 10 }}
                  className={activeSpotlightTrackLayout === 'callout-cells' ? 'active' : ''}
                  onClick={() => updateViewState({ spotlightTrackLayout: 'callout-cells' })}
                >
                  Callout cells
                </button>
                <button
                  type="button"
                  data-testid="spotlight-layout-full-context"
                  style={{ padding: '2px 6px', fontSize: 10 }}
                  className={activeSpotlightTrackLayout === 'full-context' ? 'active' : ''}
                  onClick={() => updateViewState({ spotlightTrackLayout: 'full-context' })}
                >
                  Full context
                </button>
              </div>
            </div>
          )}

        {/* Tip-Node Colour & Shape Encoding */}
        {traitCols.length > 0 && (
          <div className="field-row" style={{ marginTop: 6 }}>
            <span>Tip Node Colour</span>
            <select
              id="tip-node-color-select"
              data-testid="tip-node-color-select"
              className="select-compact"
              style={{ maxWidth: 132, height: 24, fontSize: 11 }}
              value={viewState.tipNodeColorBy ?? ''}
              onChange={(e) => updateViewState({ tipNodeColorBy: e.target.value || null })}
              disabled={!tree}
            >
              <option value="">None</option>
              {traitCols.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {shapeEligibleCols.length > 0 && (
          <div className="field-row" style={{ marginTop: 4 }}>
            <span>Tip Node Shape</span>
            <select
              id="tip-node-shape-select"
              data-testid="tip-node-shape-select"
              className="select-compact"
              style={{ maxWidth: 132, height: 24, fontSize: 11 }}
              value={viewState.tipNodeShapeBy ?? ''}
              onChange={(e) => updateViewState({ tipNodeShapeBy: e.target.value || null })}
              disabled={!tree}
            >
              <option value="">None</option>
              {shapeEligibleCols.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.uniqueValues?.length})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Color Branches + Internal Branch Colouring Mode */}
        {categoricalCols.length > 0 && (
          <>
            <div className="field-row" style={{ marginTop: 4 }}>
              <span>Color Branches</span>
              <select
                id="color-branches-select"
                data-testid="color-branches-select"
                className="select-compact"
                style={{ maxWidth: 132, height: 24, fontSize: 11 }}
                value={viewState.colorBranchesBy ?? ''}
                onChange={(e) => updateViewState({ colorBranchesBy: e.target.value || null })}
              >
                <option value="">Uniform Slate</option>
                {categoricalCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            {viewState.colorBranchesBy && (
              <div className="field-row" style={{ marginTop: 4 }}>
                <span style={{ color: 'var(--ink-muted)' }}>Branch Colouring</span>
                <select
                  id="branch-color-mode-select"
                  data-testid="branch-color-mode-select"
                  className="select-compact"
                  style={{ maxWidth: 132, height: 22, fontSize: 10.5 }}
                  value={activeBranchColorMode}
                  onChange={(e) =>
                    updateViewState({ branchColorMode: e.target.value as BranchColorMode })
                  }
                >
                  <option value="clade-consensus">Exact Clade Consensus</option>
                  <option value="fitch-ancestral">Fitch Ancestral</option>
                </select>
              </div>
            )}
          </>
        )}

        <div style={{ marginTop: 6, marginBottom: 4 }}>
          <div className="field-row" style={{ marginTop: 0 }}>
            <span>Branch Width</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }} data-testid="branch-width-readout">
                {activeSupportDisplay === 'branch-weight'
                  ? 'By Support'
                  : isAutoStroke
                    ? `Auto (${effectiveStroke.toFixed(2)} pt)`
                    : `${effectiveStroke.toFixed(2)} pt`}
              </span>
              {!isAutoStroke && activeSupportDisplay !== 'branch-weight' && (
                <button
                  data-testid="branch-width-auto"
                  className="btn btn-xs"
                  style={{ padding: '1px 5px', fontSize: 10 }}
                  onClick={() => updateViewState({ branchStrokePt: null })}
                >
                  Auto
                </button>
              )}
            </div>
          </div>
          <input
            id="branch-width-slider"
            data-testid="branch-width-slider"
            type="range"
            min={0.1}
            max={1.5}
            step={0.02}
            value={Number(effectiveStroke.toFixed(2))}
            onChange={(e) => updateViewState({ branchStrokePt: Number(e.target.value) })}
            disabled={!tree || activeSupportDisplay === 'branch-weight'}
            title={
              activeSupportDisplay === 'branch-weight'
                ? 'Controlled by Support Display: Branch Weight (0.95 / 0.55 / 0.32 pt)'
                : 'Adjust branch stroke width in print points'
            }
            style={{ width: '100%', accentColor: 'var(--accent)', cursor: activeSupportDisplay === 'branch-weight' ? 'not-allowed' : 'pointer', marginTop: 2 }}
            aria-label="Branch stroke width in points"
          />
        </div>

        <label
          className="checkbox-row"
          title={
            !hasHpdData
              ? 'No 95% HPD annotations found in this tree (requires a BEAST MCC NEXUS tree)'
              : viewState.layoutMode === 'circular' || viewState.layoutMode === 'cladogram'
                ? '95% HPD bars apply to Rectangular / Time-Scaled phylograms'
                : 'Display horizontal 95% highest posterior density bars on internal nodes'
          }
        >
          <span>
            95% HPD Intervals
            {!hasHpdData && (
              <span className="track-count-tag"> · none</span>
            )}
          </span>
          <input
            type="checkbox"
            data-testid="toggle-hpd-bars"
            checked={hasHpdData && viewState.layoutMode !== 'circular' && viewState.layoutMode !== 'cladogram' ? viewState.showHpdBars : false}
            disabled={!hasHpdData || viewState.layoutMode === 'circular' || viewState.layoutMode === 'cladogram'}
            onChange={(e) => updateViewState({ showHpdBars: e.target.checked })}
          />
        </label>

        <div className="field-row" style={{ marginTop: 4, marginBottom: 2 }}>
          <span>Support Display</span>
          <select
            id="support-display-select"
            data-testid="support-display-select"
            className="select-compact"
            style={{ height: 22, fontSize: 11, padding: '0 4px', maxWidth: 132 }}
            value={activeSupportDisplay}
            onChange={(e) => {
              const mode = e.target.value as SupportDisplayMode;
              updateViewState({ supportDisplayMode: mode, showNodeSupports: mode !== 'off' });
            }}
            disabled={!tree}
          >
            <option value="node-dots">Node Dots</option>
            <option value="branch-weight">Branch Weight</option>
            <option value="numerals-only" disabled={viewState.layoutMode === 'circular'}>
              Numerals Only
            </option>
            <option value="off">Off</option>
          </select>
        </div>

        {activeSupportDisplay === 'branch-weight' && (
          <div className="field-hint" data-testid="support-weight-hint">
            Stroke weight: 0.95 pt (high) · 0.55 pt (mid) · 0.32 pt (low)
          </div>
        )}

        {activeSupportDisplay === 'node-dots' && (
          <div className="field-row" style={{ marginTop: 2, marginBottom: 2 }}>
            <span style={{ color: 'var(--ink-muted)' }}>Support Labels</span>
            <select
              id="support-labels-select"
              data-testid="support-labels-select"
              className="select-compact"
              style={{ height: 22, fontSize: 11, padding: '0 4px', maxWidth: 110 }}
              value={activeSupportLabels}
              onChange={(e) =>
                updateViewState({ supportLabelDisplay: e.target.value as SupportLabelDisplay })
              }
              disabled={!tree}
            >
              <option value="off">Off (Dots only)</option>
              <option value="thresholded">Thresholded</option>
            </select>
          </div>
        )}

        <div className="field-row" style={{ marginTop: 2, marginBottom: 2 }}>
          <span style={{ color: 'var(--ink-muted)' }}>Support Type</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <select
              id="support-type-select"
              data-testid="support-type-select"
              className="select-compact"
              style={{ height: 22, fontSize: 11, padding: '0 4px', maxWidth: 102 }}
              value={activeSupportType}
              onChange={(e) => updateViewState({ supportType: e.target.value as SupportType })}
              disabled={!tree}
              aria-label="Dataset node support type"
            >
              <option value="support">Support</option>
              <option value="posterior">Posterior</option>
              <option value="sh-alrt-ufboot">SH-aLRT / UFBoot</option>
              <option value="sh-alrt">SH-aLRT</option>
              <option value="bootstrap">Bootstrap</option>
              <option value="node-id">Node ID</option>
            </select>
            <select
              id="support-scale-select"
              data-testid="support-scale-select"
              className="select-compact"
              style={{ height: 22, fontSize: 11, padding: '0 4px', width: 54 }}
              value={activeSupportScale}
              onChange={(e) => updateViewState({ supportScale: e.target.value as SupportScale })}
              disabled={!tree || activeSupportType === 'node-id' || activeSupportType === 'sh-alrt-ufboot'}
              aria-label="Node support scale"
            >
              <option value="auto">Auto</option>
              <option value="0-1">0–1</option>
              <option value="0-100">0–100</option>
            </select>
          </div>
        </div>

        {activeSupportType === 'sh-alrt-ufboot' && activeSupportDisplay !== 'off' && (
          <div className="field-hint" data-testid="dual-support-hint">
            IQ-TREE compound tiers: Strong ≥80/95% · Mid ≥{Math.round((viewState.supportThreshold ?? 0.7) * 100)}/{Math.round((viewState.supportThreshold ?? 0.7) * 100)}%
          </div>
        )}

        {activeSupportDisplay !== 'off' && activeSupportType !== 'node-id' && (
          <div className="field-row" style={{ marginTop: 2, marginBottom: 4 }}>
            <span style={{ color: 'var(--ink-muted)' }}>Support Cutoff</span>
            <select
              id="support-threshold-select"
              data-testid="support-threshold-select"
              className="select-compact"
              style={{ height: 22, fontSize: 11, padding: '0 4px', maxWidth: 96 }}
              value={Number((viewState.supportThreshold ?? 0.7).toFixed(2))}
              onChange={(e) => updateViewState({ supportThreshold: Number(e.target.value) || 0.7 })}
              disabled={!tree}
              title="Minimum branch support threshold shown for moderate dots, weights, and numerals"
            >
              {[0.5, 0.7, 0.8, 0.9].map((v) => (
                <option key={v} value={v}>
                  {activeSupportType === 'sh-alrt-ufboot'
                    ? `≥ ${Math.round(v * 100)}/${Math.round(v * 100)}%`
                    : effectiveSupportScale === '0-100'
                      ? `≥ ${Math.round(v * 100)}${activeSupportType === 'bootstrap' ? '%' : ''}`
                      : `≥ ${v.toFixed(2)}`}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Inline Branch Mutation Pills (Fitch Parsimony Callouts) */}
        {alignment && (
          <div style={{ marginTop: 6, marginBottom: 4 }}>
            <div className="field-row" style={{ marginTop: 0 }}>
              <span>Branch Mutations</span>
              <select
                id="branch-mutation-mode-select"
                data-testid="branch-mutation-mode-select"
                className="select-compact"
                style={{ height: 22, fontSize: 11, padding: '0 4px', maxWidth: 132 }}
                value={activeBranchMutationMode}
                onChange={(e) =>
                  updateViewState({
                    branchMutationMode: e.target.value as BranchMutationCalloutMode,
                  })
                }
                disabled={!tree || viewState.layoutMode === 'circular'}
                title={
                  viewState.layoutMode === 'circular'
                    ? 'Switch to Rectangular/Time-Scaled layout to display inline branch mutation pills'
                    : 'Render compact vector mutation pills cleanly above internal branch midpoints'
                }
              >
                <option value="off">Off</option>
                <option value="major-clades">Major Clades</option>
                <option value="pinned">
                  Pinned Branches{pinnedMutationCount > 0 ? ` (${pinnedMutationCount})` : ''}
                </option>
              </select>
            </div>

            {(activeBranchMutationMode !== 'off' ||
              (activeGenomeTrackMode !== 'snp-matrix' && activeShowGenomeMutations)) &&
              viewState.layoutMode !== 'circular' && (
                <div className="diag-box" style={{ marginTop: 4, gap: 5 }} data-testid="branch-mutation-options">
                  {!isProteinAlignment && (
                    <div className="field-row" style={{ marginTop: 0 }}>
                      <span style={{ color: 'var(--ink-muted)' }}>Filter</span>
                      <select
                        id="branch-mutation-filter-select"
                        data-testid="branch-mutation-filter-select"
                        className="select-compact"
                        style={{ height: 22, fontSize: 10.5, padding: '0 4px', maxWidth: 130 }}
                        value={activeBranchMutationFilter}
                        onChange={(e) =>
                          updateViewState({
                            branchMutationFilter: e.target.value as BranchMutationFilterMode,
                          })
                        }
                      >
                        <option value="nonsyn-aa" disabled={features.length === 0}>
                          Non-synonymous AA
                        </option>
                        <option value="all-nt">All NT</option>
                      </select>
                    </div>
                  )}

                  <label className="checkbox-row" style={{ padding: 0, fontSize: 11 }}>
                    <span>CI = 1.0 synapomorphies only</span>
                    <input
                      type="checkbox"
                      data-testid="toggle-synapomorphies-only"
                      checked={activeSynapomorphiesOnly}
                      onChange={(e) =>
                        updateViewState({ branchMutationSynapomorphiesOnly: e.target.checked })
                      }
                    />
                  </label>

                  <div className="field-row" style={{ marginTop: 0 }}>
                    <span style={{ color: 'var(--ink-muted)' }}>Max labels / branch</span>
                    <select
                      id="branch-mutation-max-select"
                      data-testid="branch-mutation-max-select"
                      className="select-compact"
                      style={{ height: 22, fontSize: 10.5, padding: '0 4px', width: 54 }}
                      value={activeMaxMutPerBranch}
                      onChange={(e) =>
                        updateViewState({ branchMutationMaxPerBranch: Number(e.target.value) || 3 })
                      }
                    >
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>

                  {pinnedMutationCount > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-xs"
                        data-testid="btn-clear-pinned-mutations"
                        style={{ padding: '1px 6px', fontSize: 10 }}
                        onClick={() => updateViewState({ pinnedMutationNodeIds: [] })}
                      >
                        Clear pins ({pinnedMutationCount})
                      </button>
                    </div>
                  )}
                </div>
              )}
          </div>
        )}

        {/* Explicit Long-Branch Axis Break (//) */}
        <label
          className="checkbox-row"
          title="Shorten extreme outlier branches (>4× median branch length) with explicit // vector break marks and a legend disclosure. Never silently applied."
        >
          <span>Break Long Branches (//)</span>
          <input
            type="checkbox"
            data-testid="toggle-compress-long-branches"
            checked={
              viewState.layoutMode === 'circular' || viewState.layoutMode === 'cladogram'
                ? false
                : Boolean(viewState.compressLongBranches)
            }
            disabled={!tree || viewState.layoutMode === 'circular' || viewState.layoutMode === 'cladogram'}
            onChange={(e) => updateViewState({ compressLongBranches: e.target.checked })}
          />
        </label>
        {viewState.compressLongBranches &&
          viewState.layoutMode !== 'circular' &&
          viewState.layoutMode !== 'cladogram' && (
            <div className="field-hint" data-testid="long-branch-readout">
              {scene && scene.truncatedBranchCount > 0
                ? `Broken ${scene.truncatedBranchCount} extreme outlier branch${scene.truncatedBranchCount === 1 ? '' : 'es'} with //`
                : 'No extreme outlier branches (>4× median) detected'}
            </div>
          )}

        {/* Journal Panel Tag (e.g. a, b, A, B) */}
        <div className="field-row" style={{ marginTop: 2, marginBottom: 4 }}>
          <span>Panel Tag</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input
              type="text"
              data-testid="input-panel-label"
              className="input-text"
              style={{ width: 64, height: 22, fontSize: 11, padding: '0 6px' }}
              placeholder="a, A, b…"
              maxLength={6}
              disabled={!tree}
              value={viewState.panelLabel ?? ''}
              onChange={(e) => updateViewState({ panelLabel: e.target.value || null })}
              title="Optional bold journal multi-panel tag anchored cleanly at top-left (e.g. a, b, A, B)"
            />
            {viewState.panelLabel && (
              <button
                type="button"
                className="btn btn-xs"
                data-testid="btn-clear-panel-label"
                style={{ padding: '1px 5px', fontSize: 10 }}
                onClick={() => updateViewState({ panelLabel: null })}
                aria-label="Clear panel tag"
              >
                ×
              </button>
            )}
          </div>
        </div>

        <label
          className="checkbox-row"
          title={
            viewState.layoutMode === 'cladogram'
              ? 'Cladogram shows topology only (uniform branch lengths — no scale bar)'
              : 'Display horizontal branch-length scale bar or calendar axis'
          }
        >
          <span>
            Scale Bar / Axis
            {viewState.layoutMode === 'cladogram' && (
              <span className="track-count-tag"> · topology</span>
            )}
          </span>
          <input
            type="checkbox"
            checked={viewState.layoutMode === 'cladogram' ? false : viewState.showScaleBar}
            disabled={viewState.layoutMode === 'cladogram'}
            onChange={(e) => updateViewState({ showScaleBar: e.target.checked })}
          />
        </label>
        <label className="checkbox-row">
          <span>Figure Legends</span>
          <input
            type="checkbox"
            checked={viewState.showLegends}
            onChange={(e) => updateViewState({ showLegends: e.target.checked })}
          />
        </label>

        {viewState.showLegends && (
          <div className="field-row" style={{ marginTop: 2 }}>
            <span style={{ color: 'var(--ink-muted)' }}>Legend Density</span>
            <button
              type="button"
              className={`btn btn-xs ${viewState.expandLegendRows ? 'btn-toggle active' : ''}`}
              data-testid="btn-toggle-legend-expand"
              onClick={() => updateViewState({ expandLegendRows: !viewState.expandLegendRows })}
              disabled={!tree}
            >
              {viewState.expandLegendRows ? 'Compact legend' : 'Show all categories'}
            </button>
          </div>
        )}
      </section>

      {/* 4. Metadata Tracks & Fuzzy Match Diagnostics */}
      {metadata && (
        <section className="sidebar-section">
          <h2 className="section-title">
            <span>
              Metadata {viewState.layoutMode === 'circular' ? 'Rings' : 'Tracks'}
            </span>
            <span
              className="mono"
              data-testid="metadata-matched-count"
              title={
                scopedCounts.active.isSubset
                  ? `Active: ${scopedCounts.active.matchedTips}/${scopedCounts.active.totalTips} · Source: ${scopedCounts.source.matchedTips}/${scopedCounts.source.totalTips} source tips matched`
                  : 'Matched tips in active tree'
              }
            >
              {scopedCounts.active.matchedTips}/{scopedCounts.active.totalTips}
            </span>
          </h2>

          {viewState.layoutMode === 'circular' ? (
            <div className="field-hint" style={{ marginTop: -2, marginBottom: 5 }} data-testid="circular-rings-hint">
              Enabled tracks render as concentric outer vector rings ({scene?.circularRingCount ?? 0} active).
            </div>
          ) : (
            <label
              className="checkbox-row"
              style={{ marginTop: -2, marginBottom: 5 }}
              title="Render track column headers horizontally (0°) instead of angled (-58°), recommended for EID and strict horizontal-text journals"
            >
              <span>Horizontal Track Headers</span>
              <input
                type="checkbox"
                data-testid="toggle-horizontal-headers"
                checked={Boolean(viewState.horizontalTrackHeaders)}
                onChange={(e) => updateViewState({ horizontalTrackHeaders: e.target.checked })}
              />
            </label>
          )}

          {viewState.tracks.map((tr, trIdx) => {
            const colMeta = colMetaByName.get(tr.column);
            const isCoords = colMeta?.semanticRole === 'coordinates';
            const uniqueVals = colMeta?.uniqueValues ?? [];
            const uniqueCount = uniqueVals.length;
            const isHighCard = tr.kind === 'categorical' && uniqueCount > 12;
            const hasOverflow = overflowByCol.has(tr.column);
            const colOverrides = viewState.categoryColorOverrides?.[tr.column] ?? {};
            const hasOverrides = Object.keys(colOverrides).length > 0;
            const isColorEditorOpen = colorEditorCol === tr.column;
            const canEditColors = tr.kind === 'categorical' && uniqueCount >= 1 && uniqueCount <= 24;
            const lockedColColors = sourceCategoryColors[tr.column];
            const effectiveColorMap = canEditColors
              ? {
                  ...buildCategoryColorMap(
                    uniqueVals,
                    lockedColColors ?? tr.categoryColors,
                    0,
                    tr.column,
                    activePalette
                  ),
                  ...colOverrides,
                }
              : null;
            const activeEditVal =
              isColorEditorOpen && editingCatValue && uniqueVals.includes(editingCatValue)
                ? editingCatValue
                : uniqueVals[0] ?? null;

            return (
              <div key={tr.column} data-testid={`track-row-${tr.column}`}>
                <div className="track-item">
                  <label className="track-label">
                    <input
                      type="checkbox"
                      data-testid={`track-toggle-${tr.column}`}
                      checked={tr.visible}
                      onChange={() => toggleTrackVisibility(tr.column)}
                    />
                    <span
                      title={
                        isCoords
                          ? `${tr.column} (geographic coordinates detected — skipped by default to keep legends clean)`
                          : tr.kind === 'categorical'
                            ? `${tr.column} (${uniqueCount} unique values${isHighCard ? ' — skipped by default to avoid legend overflow' : ''})`
                            : `${tr.column} (continuous)`
                      }
                    >
                      {tr.column}
                      {tr.kind === 'categorical' && (
                        <span className="track-count-tag"> · {uniqueCount}</span>
                      )}
                    </span>
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                    {viewState.tracks.length > 1 && (
                      <>
                        <button
                          type="button"
                          className="icon-mini-btn"
                          data-testid={`track-up-${tr.column}`}
                          disabled={trIdx === 0}
                          onClick={() => reorderTrack(tr.column, 'up')}
                          title={
                            viewState.layoutMode === 'circular'
                              ? `Move ${tr.column} ring inward`
                              : `Move ${tr.column} track left`
                          }
                          aria-label={`Move ${tr.column} up`}
                        >
                          <ArrowUp size={10} />
                        </button>
                        <button
                          type="button"
                          className="icon-mini-btn"
                          data-testid={`track-down-${tr.column}`}
                          disabled={trIdx === viewState.tracks.length - 1}
                          onClick={() => reorderTrack(tr.column, 'down')}
                          title={
                            viewState.layoutMode === 'circular'
                              ? `Move ${tr.column} ring outward`
                              : `Move ${tr.column} track right`
                          }
                          aria-label={`Move ${tr.column} down`}
                        >
                          <ArrowDown size={10} />
                        </button>
                      </>
                    )}
                    {tr.kind === 'continuous' ? (
                      <>
                        {isCoords && (
                          <span
                            className="track-kind-pill"
                            data-testid={`track-coord-badge-${tr.column}`}
                            title="Geographic coordinates detected — auto-disabled by default"
                          >
                            coord
                          </span>
                        )}
                        <select
                          className="select-compact"
                          style={{ height: 22, fontSize: 10.5, padding: '0 4px' }}
                          value={tr.palette ?? 'Blues'}
                          onChange={(e) => setTrackPalette(tr.column, e.target.value as ContinuousPaletteName)}
                        >
                          <option value="Blues">Blues</option>
                          <option value="YlGnBu">YlGnBu</option>
                          <option value="ViridisSoft">ViridisSoft</option>
                        </select>
                      </>
                    ) : (
                      <>
                        {canEditColors && (
                          <button
                            type="button"
                            className={`icon-mini-btn ${isColorEditorOpen ? 'active' : ''}`}
                            data-testid={`track-colors-${tr.column}`}
                            onClick={() => {
                              if (isColorEditorOpen) {
                                setColorEditorCol(null);
                                setEditingCatValue(null);
                              } else {
                                setColorEditorCol(tr.column);
                                setEditingCatValue(uniqueVals[0] ?? null);
                              }
                            }}
                            title={`Customize category colors for ${tr.column} (applied across tracks, rings, branches & legends)`}
                            aria-label={`Customize colors for ${tr.column}`}
                          >
                            <Palette size={10} />
                            {hasOverrides && <span className="mini-active-dot" />}
                          </button>
                        )}
                        <span
                          className={`track-kind-pill ${hasOverflow ? 'track-kind-warn' : ''}`}
                          data-testid={isCoords ? `track-coord-badge-${tr.column}` : undefined}
                          title={
                            isCoords
                              ? 'Geographic coordinates detected — auto-disabled by default to keep legends clean'
                              : hasOverflow
                                ? 'Legend categories overflowed — expand legend or omit key'
                                : undefined
                          }
                        >
                          {isCoords ? 'coord' : tr.hideLegend ? 'no key' : isHighCard ? 'high' : 'cat'}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {isColorEditorOpen && effectiveColorMap && (
                  <div className="color-override-panel" data-testid={`color-override-panel-${tr.column}`}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                        Category colors ({tr.column})
                      </span>
                      {hasOverrides && (
                        <button
                          type="button"
                          className="btn btn-xs"
                          data-testid={`reset-colors-${tr.column}`}
                          style={{ padding: '1px 5px', fontSize: 9.5 }}
                          onClick={() => resetCategoryColorOverrides(tr.column)}
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <div className="cat-color-list">
                      {uniqueVals.map((val) => {
                        const swatchHex = effectiveColorMap[val] ?? '#64748B';
                        const isSelectedCat = activeEditVal === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            data-testid={`cat-color-pill-${tr.column}-${val}`}
                            className={`cat-color-pill ${isSelectedCat ? 'active' : ''}`}
                            onClick={() => setEditingCatValue(val)}
                            title={`${val}: ${swatchHex}`}
                          >
                            <span className="cat-swatch-circle" style={{ background: swatchHex }} />
                            <span className="cat-color-pill-text">{val}</span>
                          </button>
                        );
                      })}
                    </div>
                    {activeEditVal && (
                      <div className="swatch-grid">
                        {CURATED_SWATCH_COLORS.map((hex) => {
                          const curHex = (effectiveColorMap[activeEditVal] ?? '').toUpperCase();
                          return (
                            <button
                              key={hex}
                              type="button"
                              data-testid={`swatch-${tr.column}-${hex.slice(1)}`}
                              className={`swatch-dot ${curHex === hex.toUpperCase() ? 'selected' : ''}`}
                              style={{ background: hex }}
                              onClick={() => setCategoryColorOverride(tr.column, activeEditVal, hex)}
                              title={`Set "${activeEditVal}" to ${hex}`}
                              aria-label={`Set ${activeEditVal} to ${hex}`}
                            />
                          );
                        })}
                        <input
                          type="color"
                          data-testid={`custom-color-input-${tr.column}`}
                          value={effectiveColorMap[activeEditVal] ?? '#1E293B'}
                          onChange={(e) => setCategoryColorOverride(tr.column, activeEditVal, e.target.value)}
                          title={`Pick custom hex color for "${activeEditVal}"`}
                          style={{
                            width: 18,
                            height: 18,
                            padding: 0,
                            border: '1px solid var(--border-strong)',
                            borderRadius: 3,
                            background: 'transparent',
                            cursor: 'pointer',
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {overflowItems.length > 0 && (
            <div className="diag-box diag-warn" style={{ marginTop: 6 }} data-testid="sidebar-legend-overflow">
              <div>
                <AlertTriangle size={11} style={{ verticalAlign: '-1.5px', marginRight: 4 }} />
                Legend overflow ({overflowItems.map((o) => `${o.title} +${o.hiddenItems}`).join(', ')})
              </div>
              <div className="btn-row" style={{ marginTop: 2 }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  data-testid="sidebar-toggle-legend-expand"
                  onClick={() => updateViewState({ expandLegendRows: !viewState.expandLegendRows })}
                >
                  {viewState.expandLegendRows ? 'Compact legend' : 'Show all categories'}
                </button>
                {overflowItems[0]?.column && (
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => toggleTrackLegend(overflowItems[0]!.column!)}
                  >
                    Omit {overflowItems[0]!.column} Key
                  </button>
                )}
              </div>
            </div>
          )}

          {scopedCounts.source.duplicateMetadataCount > 0 && (
            <div className="diag-box diag-warn" style={{ marginTop: 8 }} data-testid="diag-duplicate-metadata">
              <div>
                <AlertTriangle size={11} style={{ verticalAlign: '-1.5px', marginRight: 4 }} />
                {scopedCounts.source.duplicateMetadataCount} duplicate metadata ID(s) (last row kept)
              </div>
              <div className="mono" style={{ fontSize: 10 }}>
                {metadata.matchReport.duplicateMetadataIds.slice(0, 4).join(', ')}
                {metadata.matchReport.duplicateMetadataIds.length > 4 ? '…' : ''}
              </div>
            </div>
          )}

          {scopedCounts.active.unmatchedTips > 0 && (
            <div className="diag-box diag-warn" style={{ marginTop: 8 }} data-testid="diag-unmatched-tips">
              <div>
                <AlertTriangle size={11} style={{ verticalAlign: '-1.5px', marginRight: 4 }} />
                {scopedCounts.active.unmatchedTips} active tip(s) unmatched
              </div>
              {metadata.matchReport.fuzzySuggestions
                .filter((sug) => scopedCounts.active.unmatchedTipNames.includes(sug.treeTip))
                .slice(0, 3)
                .map((s, idx) => (
                  <div key={idx} className="mono" style={{ fontSize: 10 }}>
                    {s.treeTip} ≈ {s.candidateMetadataId} (d={s.editDistance})
                  </div>
                ))}
            </div>
          )}
        </section>
      )}

      {/* 5. Genome & SNP Track / Protein Alignment Controls */}
      {(alignment || features.length > 0) && (
        <section className="sidebar-section">
          <h2 className="section-title">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span>{isProteinAlignment ? 'Protein Alignment' : 'Genome & SNP Track'}</span>
              {isProteinAlignment && (
                <span className="alphabet-pill" data-testid="protein-alphabet-badge">
                  AA
                </span>
              )}
            </span>
            {alignment && (
              <span className="mono">
                {isProteinAlignment
                  ? `${alignment.length.toLocaleString()} aa`
                  : `${(alignment.length / 1000).toFixed(1)} kb`}
              </span>
            )}
          </h2>

          {viewState.layoutMode === 'circular' && activeGenomeTrackMode !== 'off' && (
            <div className="circular-notice" data-testid="circular-snp-paused-notice">
              Linear {isProteinAlignment ? 'residue' : 'SNP'} matrix paused in Circular view — restored when returning to Rectangular
            </div>
          )}

          <div className="field-row" style={{ marginTop: 0, marginBottom: 6 }}>
            <span>{isProteinAlignment ? 'Alignment Track' : 'Genome Track Mode'}</span>
            <select
              id="genome-track-mode-select"
              data-testid="genome-track-mode-select"
              className="select-compact"
              style={{ height: 22, fontSize: 11, padding: '0 4px', maxWidth: 124 }}
              value={activeGenomeTrackMode}
              onChange={(e) => {
                const mode = e.target.value as GenomeTrackMode;
                updateViewState({
                  genomeTrackMode: mode,
                  showSnpTrack: mode === 'snp-matrix',
                });
              }}
              disabled={!tree || viewState.layoutMode === 'circular'}
            >
              <option value="snp-matrix" disabled={!alignment}>
                {isProteinAlignment ? 'Residue Matrix' : 'SNP Matrix'}
              </option>
              <option value="lollipop-strip">Genome Strip</option>
              <option value="off">Off</option>
            </select>
          </div>

          {alignment && referenceTipOptions.length > 0 && (
            <div className="field-row" style={{ marginTop: 0, marginBottom: 6 }}>
              <span
                style={{ color: 'var(--ink-muted)' }}
                title="Number alignment mutations relative to a reference sequence (skips gaps in reference; insertions appear as 144.1)"
              >
                Site Numbering
              </span>
              <select
                id="reference-tip-select"
                data-testid="select-reference-tip"
                className="select-compact"
                style={{ height: 22, fontSize: 10.5, padding: '0 4px', maxWidth: 132 }}
                value={viewState.referenceTipName ?? ''}
                onChange={(e) => void setReferenceTipName(e.target.value || null)}
                disabled={busy}
              >
                <option value="">Alignment cols</option>
                {referenceTipOptions.map((name) => (
                  <option key={name} value={name}>
                    Ref: {name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Independent horizontal Genome Strip / SNP Header layer toggles */}
          {viewState.layoutMode !== 'circular' && (!isProteinAlignment || features.length > 0) && (
            <label className="checkbox-row">
              <span>GFF3 Gene Map ({features.length})</span>
              <input
                type="checkbox"
                data-testid="toggle-show-genome-map"
                checked={viewState.showGenomeMap}
                onChange={(e) => updateViewState({ showGenomeMap: e.target.checked })}
                disabled={features.length === 0}
              />
            </label>
          )}

          {viewState.layoutMode !== 'circular' &&
            activeGenomeTrackMode !== 'snp-matrix' &&
            (alignment || parsimony) && (
              <>
                <label className="checkbox-row">
                  <span>
                    {isProteinAlignment ? 'Protein Substitutions' : 'Mutations / SNPs'}
                    {totalQualifyingStripMutations > 0 ? ` (${totalQualifyingStripMutations})` : ''}
                  </span>
                  <input
                    type="checkbox"
                    data-testid="toggle-show-genome-mutations"
                    checked={activeShowGenomeMutations}
                    onChange={(e) =>
                      updateViewState({
                        showGenomeMutations: e.target.checked,
                        ...(e.target.checked && activeGenomeTrackMode === 'off'
                          ? { genomeTrackMode: 'lollipop-strip', showSnpTrack: false }
                          : {}),
                      })
                    }
                  />
                </label>

                {activeShowGenomeMutations && (
                  <>
                    <div
                      className="field-row"
                      style={{
                        marginTop: 2,
                        marginBottom:
                          totalQualifyingStripMutations > 40 && activeGenomeMutationStyle === 'lollipops'
                            ? 3
                            : 6,
                      }}
                    >
                      <span>Mutation View</span>
                      <div className="segmented" role="group" aria-label="Genome mutation display style">
                        <button
                          type="button"
                          data-testid="mut-style-lollipops"
                          style={{ padding: '2px 5px', fontSize: 10 }}
                          className={activeGenomeMutationStyle === 'lollipops' ? 'active' : ''}
                          title="Labeled mutation lollipops stratified evenly across the entire genome"
                          onClick={() => updateViewState({ genomeMutationStyle: 'lollipops' })}
                        >
                          Lollipops
                        </button>
                        <button
                          type="button"
                          data-testid="mut-style-dots"
                          style={{ padding: '2px 5px', fontSize: 10 }}
                          className={activeGenomeMutationStyle === 'dots' ? 'active' : ''}
                          title="Unlabeled beeswarm dot plot across the full genome (hover to inspect site)"
                          onClick={() => updateViewState({ genomeMutationStyle: 'dots' })}
                        >
                          Dots
                        </button>
                        <button
                          type="button"
                          data-testid="mut-style-density"
                          style={{ padding: '2px 5px', fontSize: 10 }}
                          className={activeGenomeMutationStyle === 'density' ? 'active' : ''}
                          title="Full-genome binned histogram + smooth Gaussian KDE curve + rug ticks across 100% of qualifying mutations"
                          onClick={() => updateViewState({ genomeMutationStyle: 'density' })}
                        >
                          Density
                        </button>
                      </div>
                    </div>

                    {totalQualifyingStripMutations > 40 && activeGenomeMutationStyle === 'lollipops' && (
                      <div
                        className="field-hint"
                        style={{ marginTop: 0, marginBottom: 6 }}
                        data-testid="mut-dense-hint"
                      >
                        {totalQualifyingStripMutations} qualifying mutations (stratified across genome) — try{' '}
                        <button
                          type="button"
                          className="inline-link-btn"
                          style={{
                            padding: 0,
                            fontSize: 'inherit',
                            textDecoration: 'underline',
                            cursor: 'pointer',
                            background: 'none',
                            border: 'none',
                            color: 'var(--accent)',
                          }}
                          onClick={() => updateViewState({ genomeMutationStyle: 'density' })}
                        >
                          Density
                        </button>{' '}
                        or{' '}
                        <button
                          type="button"
                          className="inline-link-btn"
                          style={{
                            padding: 0,
                            fontSize: 'inherit',
                            textDecoration: 'underline',
                            cursor: 'pointer',
                            background: 'none',
                            border: 'none',
                            color: 'var(--accent)',
                          }}
                          onClick={() => updateViewState({ genomeMutationStyle: 'dots' })}
                        >
                          Dots
                        </button>
                        .
                      </div>
                    )}
                  </>
                )}
              </>
            )}

          {viewState.layoutMode !== 'circular' &&
            (activeShowGenomeMutations || activeBranchMutationMode !== 'off') &&
            geneMutationCounts.length > 0 && (
              <div style={{ marginBottom: 6 }} data-testid="gene-filter-chips">
                <div
                  style={{
                    fontSize: 10,
                    color: 'var(--ink-muted)',
                    marginBottom: 3,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span>Focus Gene</span>
                  {activeMutationGeneFilter && (
                    <button
                      type="button"
                      style={{
                        padding: 0,
                        fontSize: 9.5,
                        background: 'none',
                        border: 'none',
                        color: 'var(--accent)',
                        cursor: 'pointer',
                        textDecoration: 'underline',
                      }}
                      onClick={() => updateViewState({ mutationGeneFilter: null })}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                  <button
                    type="button"
                    data-testid="gene-filter-chip-all"
                    className={`btn btn-xs ${!activeMutationGeneFilter ? 'btn-toggle active' : ''}`}
                    style={{ padding: '1px 5px', fontSize: 9.5 }}
                    onClick={() => updateViewState({ mutationGeneFilter: null })}
                  >
                    All ({totalQualifyingStripMutations})
                  </button>
                  {geneMutationCounts.map((gm) => {
                    const isActive =
                      activeMutationGeneFilter?.toLowerCase() === gm.gene.toLowerCase();
                    return (
                      <button
                        key={gm.gene}
                        type="button"
                        data-testid={`gene-filter-chip-${gm.gene}`}
                        className={`btn btn-xs ${isActive ? 'btn-toggle active' : ''}`}
                        style={{ padding: '1px 5px', fontSize: 9.5 }}
                        title={`Filter genome mutations and branch pills to ${gm.gene} (${gm.count} qualifying mutations)`}
                        onClick={() =>
                          updateViewState({ mutationGeneFilter: isActive ? null : gm.gene })
                        }
                      >
                        {gm.gene}:{gm.count}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

          {(!isProteinAlignment || recombination.length > 0) && (
            <>
              <label className="checkbox-row">
                <span>Recombination ({recombination.length})</span>
                <input
                  type="checkbox"
                  data-testid="toggle-show-recombination"
                  checked={viewState.showRecombination}
                  onChange={(e) => updateViewState({ showRecombination: e.target.checked })}
                  disabled={recombination.length === 0 || viewState.layoutMode === 'circular'}
                />
              </label>

              {viewState.showRecombination &&
                recombination.length > 0 &&
                viewState.layoutMode !== 'circular' &&
                !isProteinAlignment && (() => {
                  const activeRecombStyle: RecombinationDisplayStyle =
                    viewState.recombinationStyle ?? 'intervals';
                  const activeRecombLabelMode: RecombinationLabelMode =
                    viewState.recombinationLabelMode ?? 'auto';
                  const activeRecombColorBy: RecombinationColorBy =
                    viewState.recombinationColorBy ?? 'fixed';
                  const maxOverlap = computeMaxRecombinationOverlap(recombination);
                  const recombColorSummary = scene?.recombinationColorSummary ?? null;
                  const hasMinorParents = recombination.some((r) => Boolean(r.minorParent?.trim()));
                  const hasMajorParents = recombination.some((r) => Boolean(r.majorParent?.trim()));
                  const showRecombColPicker =
                    activeRecombColorBy !== 'fixed' ||
                    ((activeRecombStyle === 'intervals' || activeRecombStyle === 'swimlanes') &&
                      activeRecombLabelMode === 'donor');
                  const colorRolePlural =
                    activeRecombColorBy === 'minor-parent'
                      ? 'donors'
                      : activeRecombColorBy === 'recombinant'
                        ? 'recombinants'
                        : 'major parents';
                  return (
                    <>
                      <div className="field-row" style={{ marginBottom: maxOverlap >= 3 && activeRecombStyle === 'intervals' ? 3 : 6 }}>
                        <span>Recomb View</span>
                        <div className="segmented" role="group" aria-label="Recombination display style">
                          <button
                            type="button"
                            data-testid="recomb-style-intervals"
                            style={{ padding: '2px 5px', fontSize: 9.5 }}
                            className={activeRecombStyle === 'intervals' ? 'active' : ''}
                            title="Horizontal filled span bars on a single row"
                            onClick={() => updateViewState({ recombinationStyle: 'intervals' })}
                          >
                            Regions
                          </button>
                          <button
                            type="button"
                            data-testid="recomb-style-swimlanes"
                            style={{ padding: '2px 5px', fontSize: 9.5 }}
                            className={activeRecombStyle === 'swimlanes' ? 'active' : ''}
                            title="Interval-graph swimlane packing separating overlapping recombination spans onto non-overlapping lanes"
                            onClick={() => updateViewState({ recombinationStyle: 'swimlanes' })}
                          >
                            Lanes
                          </button>
                          <button
                            type="button"
                            data-testid="recomb-style-breakpoints"
                            style={{ padding: '2px 5px', fontSize: 9.5 }}
                            className={activeRecombStyle === 'breakpoints' ? 'active' : ''}
                            title="Beeswarm-stacked dots at exact 5′ and 3′ breakpoint positions"
                            onClick={() => updateViewState({ recombinationStyle: 'breakpoints' })}
                          >
                            Dots
                          </button>
                          <button
                            type="button"
                            data-testid="recomb-style-density"
                            style={{ padding: '2px 5px', fontSize: 9.5 }}
                            className={activeRecombStyle === 'density' ? 'active' : ''}
                            title="Smooth Gaussian kernel breakpoint density curve + discrete breakpoint rug ticks"
                            onClick={() => updateViewState({ recombinationStyle: 'density' })}
                          >
                            Density
                          </button>
                        </div>
                      </div>
                      {maxOverlap >= 3 && activeRecombStyle === 'intervals' && (
                        <div
                          className="field-hint"
                          style={{ marginTop: 0, marginBottom: 6 }}
                          data-testid="recomb-overlap-hint"
                        >
                          Up to {maxOverlap} overlapping regions — try{' '}
                          <button
                            type="button"
                            className="inline-link-btn"
                            style={{ padding: 0, fontSize: 'inherit', textDecoration: 'underline', cursor: 'pointer', background: 'none', border: 'none', color: 'var(--accent)' }}
                            onClick={() => updateViewState({ recombinationStyle: 'swimlanes' })}
                          >
                            Lanes
                          </button>
                          ,{' '}
                          <button
                            type="button"
                            className="inline-link-btn"
                            style={{ padding: 0, fontSize: 'inherit', textDecoration: 'underline', cursor: 'pointer', background: 'none', border: 'none', color: 'var(--accent)' }}
                            onClick={() => updateViewState({ recombinationStyle: 'breakpoints' })}
                          >
                            Dots
                          </button>
                          , or{' '}
                          <button
                            type="button"
                            className="inline-link-btn"
                            style={{ padding: 0, fontSize: 'inherit', textDecoration: 'underline', cursor: 'pointer', background: 'none', border: 'none', color: 'var(--accent)' }}
                            onClick={() => updateViewState({ recombinationStyle: 'density' })}
                          >
                            Density
                          </button>
                          .
                        </div>
                      )}

                      {(activeRecombStyle === 'intervals' || activeRecombStyle === 'swimlanes') && (
                        <div className="field-row" style={{ marginTop: 0, marginBottom: 5 }}>
                          <span style={{ color: 'var(--ink-muted)' }}>Recomb Labels</span>
                          <select
                            data-testid="recomb-label-mode"
                            className="select-compact"
                            style={{ maxWidth: 136, height: 22, fontSize: 10.5 }}
                            value={activeRecombLabelMode}
                            title="Choose what labels appear on recombination bars (hover any bar for full parent/breakpoint details)"
                            onChange={(e) =>
                              updateViewState({
                                recombinationLabelMode: e.target.value as RecombinationLabelMode,
                              })
                            }
                          >
                            <option value="auto">Auto (smart fit)</option>
                            <option value="recombinant">Recombinant name</option>
                            <option value="event">Event ID (E1, E2…)</option>
                            <option value="donor">Donor clade / parent</option>
                            <option value="off">Off (unlabeled)</option>
                          </select>
                        </div>
                      )}

                      <div className="field-row" style={{ marginTop: 0, marginBottom: showRecombColPicker ? 4 : 6 }}>
                        <span style={{ color: 'var(--ink-muted)' }}>Recomb Colour</span>
                        <select
                          data-testid="recomb-color-by"
                          className="select-compact"
                          style={{ maxWidth: 136, height: 22, fontSize: 10.5 }}
                          value={activeRecombColorBy}
                          title="Colour recombination bars, dots, and rug ticks to match a parent or recombinant clade on the phylogeny"
                          onChange={(e) =>
                            updateViewState({
                              recombinationColorBy: e.target.value as RecombinationColorBy,
                            })
                          }
                        >
                          <option value="fixed">Fixed coral</option>
                          <option value="minor-parent" disabled={!hasMinorParents}>
                            Donor (minor parent){!hasMinorParents ? ' (none)' : ''}
                          </option>
                          <option value="recombinant">Recombinant</option>
                          <option value="major-parent" disabled={!hasMajorParents}>
                            Major parent{!hasMajorParents ? ' (none)' : ''}
                          </option>
                        </select>
                      </div>

                      {showRecombColPicker && (
                        <div className="field-row" style={{ marginTop: 0, marginBottom: activeRecombColorBy !== 'fixed' ? 3 : 6 }}>
                          <span style={{ color: 'var(--ink-muted)' }}>Match Tree Key</span>
                          <select
                            data-testid="recomb-color-column"
                            className="select-compact"
                            style={{ maxWidth: 136, height: 22, fontSize: 10.5 }}
                            value={viewState.recombinationColorColumn ?? ''}
                            title="Categorical metadata column used to match recombination colours 1:1 with the phylogeny"
                            onChange={(e) =>
                              updateViewState({
                                recombinationColorColumn: e.target.value || null,
                              })
                            }
                          >
                            <option value="">Auto (match tree)</option>
                            {categoricalCols.map((c) => (
                              <option key={c.name} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {activeRecombColorBy !== 'fixed' && recombColorSummary && (
                        <div
                          className="field-hint"
                          style={{ marginTop: 0, marginBottom: 6 }}
                          data-testid="recomb-color-summary"
                        >
                          {!recombColorSummary.resolvedColumn
                            ? 'No categorical colour key active — select Match Tree Key or colour tree branches.'
                            : `Matched ${recombColorSummary.matchedCount}/${recombColorSummary.totalCount} ${colorRolePlural} → ${recombColorSummary.resolvedColumn}${
                                recombColorSummary.proxyCount > 0
                                  ? ` (${recombColorSummary.proxyCount} proxy dashed)`
                                  : ''
                              }${
                                recombColorSummary.matchedCount < recombColorSummary.totalCount
                                  ? ` · ${recombColorSummary.totalCount - recombColorSummary.matchedCount} unmatched grey`
                                  : ''
                              }.`}
                        </div>
                      )}
                    </>
                  );
                })()}
            </>
          )}

          {activeGenomeTrackMode !== 'snp-matrix' &&
            viewState.layoutMode !== 'circular' &&
            (activeShowGenomeMutations ||
              (viewState.showGenomeMap && features.length > 0) ||
              (viewState.showRecombination && recombination.length > 0)) && (
              <div className="field-row" style={{ marginTop: 0, marginBottom: 6 }}>
                <span style={{ color: 'var(--ink-muted)' }}>Strip Anchor</span>
                <div className="segmented" role="group" aria-label="Genome strip anchor">
                  <button
                    type="button"
                    data-testid="lollipop-pos-top"
                    style={{ padding: '2px 7px', fontSize: 10.5 }}
                    className={activeLollipopPosition === 'top' ? 'active' : ''}
                    onClick={() => updateViewState({ lollipopPosition: 'top' })}
                  >
                    Top
                  </button>
                  <button
                    type="button"
                    data-testid="lollipop-pos-bottom"
                    style={{ padding: '2px 7px', fontSize: 10.5 }}
                    className={activeLollipopPosition === 'bottom' ? 'active' : ''}
                    onClick={() => updateViewState({ lollipopPosition: 'bottom' })}
                  >
                    Bottom
                  </button>
                </div>
              </div>
            )}

          {activeGenomeTrackMode === 'snp-matrix' &&
            viewState.layoutMode !== 'circular' &&
            !isProteinAlignment && (
              <div className="field-row" style={{ marginBottom: 6 }}>
                <span>Highlight Mode</span>
                <div className="segmented">
                  <button
                    className={viewState.snpTrackMode === 'nt' ? 'active' : ''}
                    onClick={() => updateViewState({ snpTrackMode: 'nt' })}
                  >
                    NT
                  </button>
                  <button
                    className={viewState.snpTrackMode === 'aa' ? 'active' : ''}
                    onClick={() => updateViewState({ snpTrackMode: 'aa' })}
                  >
                    AA / Codon
                  </button>
                </div>
              </div>
            )}

          {win && alignment && (
            <div>
              <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginBottom: 4 }} data-testid="genome-window-readout">
                Window:{' '}
                <span className="mono">
                  {win[0].toLocaleString()}–{win[1].toLocaleString()} {isProteinAlignment ? 'aa' : 'bp'}
                </span>
              </div>

              <div className="btn-row" style={{ marginBottom: 6 }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  data-testid="genome-full"
                  onClick={() => zoomGenomeWindow(null)}
                  title="Show full genome alignment"
                >
                  Full
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  data-testid="genome-pan-left"
                  onClick={() => panGenome(-1)}
                  disabled={win[0] <= 1}
                  title="Pan genome window left (~25%)"
                  aria-label="Pan genome window left"
                >
                  <ChevronLeft size={11} />
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  data-testid="genome-pan-right"
                  onClick={() => panGenome(1)}
                  disabled={win[1] >= alignment.length}
                  title="Pan genome window right (~25%)"
                  aria-label="Pan genome window right"
                >
                  <ChevronRight size={11} />
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  data-testid="genome-zoom-out"
                  onClick={() => zoomGenome(2)}
                  disabled={win[0] <= 1 && win[1] >= alignment.length}
                  title="Zoom out genome window (2× wider)"
                  aria-label="Zoom out genome window"
                >
                  −
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  data-testid="genome-zoom-in"
                  onClick={() => zoomGenome(0.5)}
                  title="Zoom in genome window (2× closer)"
                  aria-label="Zoom in genome window"
                >
                  +
                </button>
              </div>

              {features.length > 0 && features.length <= 14 && (
                <div className="orf-pills" data-testid="orf-pills">
                  {features.map((f) => {
                    const isActive = win[0] === f.start && win[1] === f.end;
                    return (
                      <button
                        key={f.id}
                        data-testid={`orf-btn-${f.name}`}
                        className={`btn btn-xs ${isActive ? 'btn-toggle active' : ''}`}
                        onClick={() => zoomGenomeWindow([f.start, f.end])}
                        title={`Zoom to ${f.name} (${f.start.toLocaleString()}..${f.end.toLocaleString()} bp)`}
                      >
                        {f.name}
                      </button>
                    );
                  })}
                </div>
              )}

              {features.length > 14 && (
                <select
                  data-testid="orf-jump-select"
                  className="select-compact"
                  style={{ width: '100%', height: 24, fontSize: 11 }}
                  value=""
                  onChange={(e) => {
                    const feat = features.find((f) => f.id === e.target.value);
                    if (feat) zoomGenomeWindow([feat.start, feat.end]);
                  }}
                >
                  <option value="">Jump to ORF ({features.length})…</option>
                  {features.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.start.toLocaleString()}–{f.end.toLocaleString()} bp)
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
        </section>
      )}

      {/* 6. Diagnostics Footer */}
      {tree && (
        <section className="sidebar-section" style={{ borderBottom: 'none' }}>
          <h2 className="section-title">
            <span>Diagnostics</span>
            <span className="mono">{tree.sourceFormat} · r{viewRevision}</span>
          </h2>
          <div className="diag-box">
            <div>
              Active: <strong className="mono">{scopedCounts.active.totalTips.toLocaleString()}</strong> tips
              {scopedCounts.active.isSubset ? (
                <span>
                  {' '}(of <span className="mono">{scopedCounts.source.totalTips.toLocaleString()}</span> source)
                </span>
              ) : null}{' '}
              · Nodes: <strong className="mono">{tree.nodeCount.toLocaleString()}</strong>
            </div>
            <div>
              Rendered: <strong className="mono">{scopedCounts.rendered.visibleTips}</strong> tips
              {scopedCounts.rendered.collapsedCladeUnits > 0
                ? ` + ${scopedCounts.rendered.collapsedCladeUnits} collapsed`
                : ''}{' '}
              · <strong className="mono">{scopedCounts.rendered.visibleLabels}</strong> labels
            </div>
            <div>
              Units:{' '}
              <strong className="mono">
                {effectiveBranchUnit === 'substitutions'
                  ? 'substitutions/site'
                  : effectiveBranchUnit === 'years'
                    ? 'years'
                    : 'unknown'}
              </strong>
            </div>
            <div>
              Worker: <span className="mono">{metrics.lastWorkerParseMs.toFixed(1)} ms</span> · Layout:{' '}
              <span className="mono">{metrics.lastLayoutMs.toFixed(1)} ms</span> · Reg:{' '}
              <span className="mono">{JOURNAL_REGISTRY_REVISION}</span>
            </div>
            {tree.diagnostics.warnings.map((w, i) => (
              <div key={i} style={{ color: 'var(--warn)', fontSize: 10.5 }}>
                ⚠ {w}
              </div>
            ))}
          </div>
        </section>
      )}
    </aside>
  );
};
