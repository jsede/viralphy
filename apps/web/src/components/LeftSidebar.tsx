import React, { useEffect, useState } from 'react';
import {
  Search,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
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
} from 'lucide-react';
import type {
  BracketGroupingRule,
  BranchColorMode,
  BranchGeometryStyle,
  BranchMutationCalloutMode,
  BranchMutationFilterMode,
  ContinuousPaletteName,
  EditorialPaletteId,
  GenomeTrackMode,
  LollipopPosition,
  SpotlightMode,
  SupportDisplayMode,
  SupportLabelDisplay,
  SupportScale,
  SupportType,
  TipAlignment,
  TipFontSizePreset,
  TipLabelMode,
} from '@viralphy/core';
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
  const features = useWorkbenchStore((s) => s.features);
  const recombination = useWorkbenchStore((s) => s.recombination);
  const searchMatches = useWorkbenchStore((s) => s.searchMatches);
  const searchRegexError = useWorkbenchStore((s) => s.searchRegexError);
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
  const setClickMode = useWorkbenchStore((s) => s.setClickMode);
  const runMidpointRoot = useWorkbenchStore((s) => s.runMidpointRoot);
  const undoReroot = useWorkbenchStore((s) => s.undoReroot);
  const runLadderize = useWorkbenchStore((s) => s.runLadderize);
  const expandAllClades = useWorkbenchStore((s) => s.expandAllClades);
  const clearFocalTips = useWorkbenchStore((s) => s.clearFocalTips);
  const zoomGenomeWindow = useWorkbenchStore((s) => s.zoomGenomeWindow);
  const selectNode = useWorkbenchStore((s) => s.selectNode);
  const setCustomCladeLabel = useWorkbenchStore((s) => s.setCustomCladeLabel);

  // Collapsible DEMO DATASETS accordion: auto-collapses once user files are loaded
  const [demoOpen, setDemoOpen] = useState(true);
  useEffect(() => {
    if (activeDemoId === null && tree !== null) {
      setDemoOpen(false);
    }
  }, [activeDemoId, tree]);

  const categoricalCols = metadata?.columns.filter((c) => c.kind === 'categorical') ?? [];
  const traitCols =
    metadata?.columns.filter((c) => c.kind === 'categorical' || c.kind === 'continuous') ?? [];
  const shapeEligibleCols = categoricalCols.filter(
    (c) => (c.uniqueValues?.length ?? 0) >= 2 && (c.uniqueValues?.length ?? 0) <= 6
  );
  const colMetaByName = new Map(metadata?.columns.map((c) => [c.name, c]) ?? []);
  const win = viewState.genomeWindow ?? (alignment ? ([1, alignment.length] as const) : null);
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
    viewState.branchMutationFilter ?? (features.length > 0 ? 'nonsyn-aa' : 'all-nt');
  const activeSynapomorphiesOnly = viewState.branchMutationSynapomorphiesOnly ?? true;
  const activeMaxMutPerBranch = viewState.branchMutationMaxPerBranch ?? 3;
  const pinnedMutationCount = viewState.pinnedMutationNodeIds?.length ?? 0;
  const activeGenomeTrackMode: GenomeTrackMode =
    viewState.genomeTrackMode ?? (viewState.showSnpTrack ? 'snp-matrix' : 'off');
  const activeLollipopPosition: LollipopPosition = viewState.lollipopPosition ?? 'top';
  const activeSpotlightMode: SpotlightMode = viewState.spotlight?.mode ?? 'off';
  const spotlightColMeta =
    viewState.spotlight?.mode === 'metadata'
      ? categoricalCols.find((c) => c.name === viewState.spotlight?.column) ?? null
      : null;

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
            <span className="mono">{tree.tipCount.toLocaleString()} tips</span>
            {metadata && (
              <span
                className={`mono ${metadata.matchReport.unmatchedTreeTips.length > 0 ? 'diag-pill-warn' : 'diag-pill-ok'}`}
                title="Metadata rows matched to tree tip labels"
              >
                {metadata.matchReport.matchedCount}/{metadata.matchReport.totalTreeTips} matched
              </span>
            )}
            <span
              className={`mono ${tree.diagnostics.zeroLengthBranchCount > 0 ? 'diag-pill-warn' : ''}`}
              title="Count of branches with branch length = 0"
            >
              {tree.diagnostics.zeroLengthBranchCount} zero-len
            </span>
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
                ? `Restore previous rooting (${rootHistory.length} step${rootHistory.length === 1 ? '' : 's'} in stack)`
                : 'No rerooting steps to undo'
            }
          >
            <Undo2 size={11} /> Undo Reroot{rootHistory.length > 0 ? ` (${rootHistory.length})` : ''}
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
            data-testid="preset-surveillance-matrix"
            className={`preset-btn preset-btn-wide ${viewState.editorialPreset === 'surveillance-matrix' ? 'active' : ''}`}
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
          <div className="diag-box" style={{ marginTop: 4, marginBottom: 4 }} data-testid="spotlight-selection-note">
            <span className="mono" style={{ fontSize: 10 }}>
              Spotlighted: {scene?.spotlightCount ?? 0} tip(s) from search / pinned / brush
            </span>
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
              style={{ height: 22, fontSize: 11, padding: '0 4px', maxWidth: 88 }}
              value={activeSupportType}
              onChange={(e) => updateViewState({ supportType: e.target.value as SupportType })}
              disabled={!tree}
              aria-label="Dataset node support type"
            >
              <option value="support">Support</option>
              <option value="posterior">Posterior</option>
              <option value="sh-alrt">SH-aLRT</option>
              <option value="bootstrap">Bootstrap</option>
              <option value="node-id">Node ID</option>
            </select>
            <select
              id="support-scale-select"
              data-testid="support-scale-select"
              className="select-compact"
              style={{ height: 22, fontSize: 11, padding: '0 4px', width: 58 }}
              value={activeSupportScale}
              onChange={(e) => updateViewState({ supportScale: e.target.value as SupportScale })}
              disabled={!tree || activeSupportType === 'node-id'}
              aria-label="Node support scale"
            >
              <option value="auto">Auto</option>
              <option value="0-1">0–1</option>
              <option value="0-100">0–100</option>
            </select>
          </div>
        </div>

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
                  {effectiveSupportScale === '0-100'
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

            {(activeBranchMutationMode !== 'off' || activeGenomeTrackMode === 'lollipop-strip') &&
              viewState.layoutMode !== 'circular' && (
                <div className="diag-box" style={{ marginTop: 4, gap: 5 }} data-testid="branch-mutation-options">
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
            <span className="mono">
              {metadata.matchReport.matchedCount}/{metadata.matchReport.totalTreeTips}
            </span>
          </h2>

          {viewState.layoutMode === 'circular' && (
            <div className="field-hint" style={{ marginTop: -2, marginBottom: 5 }} data-testid="circular-rings-hint">
              Enabled tracks render as concentric outer vector rings ({scene?.circularRingCount ?? 0} active).
            </div>
          )}

          {viewState.tracks.map((tr) => {
            const colMeta = colMetaByName.get(tr.column);
            const uniqueCount = colMeta?.uniqueValues?.length ?? 0;
            const isHighCard = tr.kind === 'categorical' && uniqueCount > 12;
            const hasOverflow = overflowByCol.has(tr.column);
            return (
              <div key={tr.column} className="track-item" data-testid={`track-row-${tr.column}`}>
                <label className="track-label">
                  <input
                    type="checkbox"
                    data-testid={`track-toggle-${tr.column}`}
                    checked={tr.visible}
                    onChange={() => toggleTrackVisibility(tr.column)}
                  />
                  <span
                    title={
                      tr.kind === 'categorical'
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
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {tr.kind === 'continuous' ? (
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
                  ) : (
                    <span
                      className={`track-kind-pill ${hasOverflow ? 'track-kind-warn' : ''}`}
                      title={hasOverflow ? 'Legend categories overflowed — expand legend or omit key' : undefined}
                    >
                      {tr.hideLegend ? 'no key' : isHighCard ? 'high' : 'cat'}
                    </span>
                  )}
                </div>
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

          {metadata.matchReport.duplicateMetadataIds.length > 0 && (
            <div className="diag-box diag-warn" style={{ marginTop: 8 }} data-testid="diag-duplicate-metadata">
              <div>
                <AlertTriangle size={11} style={{ verticalAlign: '-1.5px', marginRight: 4 }} />
                {metadata.matchReport.duplicateMetadataIds.length} duplicate metadata ID(s) (last row kept)
              </div>
              <div className="mono" style={{ fontSize: 10 }}>
                {metadata.matchReport.duplicateMetadataIds.slice(0, 4).join(', ')}
                {metadata.matchReport.duplicateMetadataIds.length > 4 ? '…' : ''}
              </div>
            </div>
          )}

          {metadata.matchReport.unmatchedTreeTips.length > 0 && (
            <div className="diag-box diag-warn" style={{ marginTop: 8 }} data-testid="diag-unmatched-tips">
              <div>
                <AlertTriangle size={11} style={{ verticalAlign: '-1.5px', marginRight: 4 }} />
                {metadata.matchReport.unmatchedTreeTips.length} tree tip(s) unmatched
              </div>
              {metadata.matchReport.fuzzySuggestions.slice(0, 3).map((s, idx) => (
                <div key={idx} className="mono" style={{ fontSize: 10 }}>
                  {s.treeTip} ≈ {s.candidateMetadataId} (d={s.editDistance})
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 5. Genome & SNP Track Controls */}
      {(alignment || features.length > 0) && (
        <section className="sidebar-section">
          <h2 className="section-title">
            <span>Genome &amp; SNP Track</span>
            {alignment && <span className="mono">{(alignment.length / 1000).toFixed(1)} kb</span>}
          </h2>

          {viewState.layoutMode === 'circular' && activeGenomeTrackMode !== 'off' && (
            <div className="circular-notice" data-testid="circular-snp-paused-notice">
              Linear SNP matrix paused in Circular view — restored when returning to Rectangular
            </div>
          )}

          <div className="field-row" style={{ marginTop: 0, marginBottom: 6 }}>
            <span>Genome Track Mode</span>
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
                SNP Matrix
              </option>
              <option value="lollipop-strip">Lollipop Strip</option>
              <option value="off">Off</option>
            </select>
          </div>

          {activeGenomeTrackMode === 'lollipop-strip' && viewState.layoutMode !== 'circular' && (
            <div className="field-row" style={{ marginTop: 0, marginBottom: 6 }}>
              <span style={{ color: 'var(--ink-muted)' }}>Lollipop Anchor</span>
              <div className="segmented" role="group" aria-label="Genome lollipop strip anchor">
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

          {activeGenomeTrackMode === 'snp-matrix' && viewState.layoutMode !== 'circular' && (
            <label className="checkbox-row">
              <span>GFF3 ORF Map ({features.length})</span>
              <input
                type="checkbox"
                checked={viewState.showGenomeMap}
                onChange={(e) => updateViewState({ showGenomeMap: e.target.checked })}
                disabled={features.length === 0}
              />
            </label>
          )}

          <label className="checkbox-row">
            <span>Recombination ({recombination.length})</span>
            <input
              type="checkbox"
              checked={viewState.showRecombination}
              onChange={(e) => updateViewState({ showRecombination: e.target.checked })}
              disabled={recombination.length === 0 || viewState.layoutMode === 'circular'}
            />
          </label>

          {activeGenomeTrackMode === 'snp-matrix' && viewState.layoutMode !== 'circular' && (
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
                Window: <span className="mono">{win[0].toLocaleString()}–{win[1].toLocaleString()} bp</span>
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
            <span className="mono">{tree.sourceFormat}</span>
          </h2>
          <div className="diag-box">
            <div>
              Tips: <strong className="mono">{tree.tipCount.toLocaleString()}</strong> · Nodes:{' '}
              <strong className="mono">{tree.nodeCount.toLocaleString()}</strong>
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
              <span className="mono">{metrics.lastLayoutMs.toFixed(1)} ms</span>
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
