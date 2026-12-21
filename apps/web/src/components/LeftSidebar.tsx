import React from 'react';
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
} from 'lucide-react';
import type {
  BracketGroupingRule,
  ContinuousPaletteName,
  SupportScale,
  SupportType,
  TipLabelMode,
} from '@viralphy/core';
import { getBuiltInDemos } from '../demos/datasets.js';
import { useWorkbenchStore } from '../store/workbenchStore.js';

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
  const viewState = useWorkbenchStore((s) => s.viewState);
  const clickMode = useWorkbenchStore((s) => s.clickMode);
  const metrics = useWorkbenchStore((s) => s.metrics);
  const busy = useWorkbenchStore((s) => s.busy);

  const loadDemo = useWorkbenchStore((s) => s.loadDemo);
  const setSearchQuery = useWorkbenchStore((s) => s.setSearchQuery);
  const updateViewState = useWorkbenchStore((s) => s.updateViewState);
  const toggleTrackVisibility = useWorkbenchStore((s) => s.toggleTrackVisibility);
  const toggleTrackLegend = useWorkbenchStore((s) => s.toggleTrackLegend);
  const setTrackPalette = useWorkbenchStore((s) => s.setTrackPalette);
  const setClickMode = useWorkbenchStore((s) => s.setClickMode);
  const runMidpointRoot = useWorkbenchStore((s) => s.runMidpointRoot);
  const runLadderize = useWorkbenchStore((s) => s.runLadderize);
  const expandAllClades = useWorkbenchStore((s) => s.expandAllClades);
  const clearFocalTips = useWorkbenchStore((s) => s.clearFocalTips);
  const zoomGenomeWindow = useWorkbenchStore((s) => s.zoomGenomeWindow);

  const categoricalCols = metadata?.columns.filter((c) => c.kind === 'categorical') ?? [];
  const colMetaByName = new Map(metadata?.columns.map((c) => [c.name, c]) ?? []);
  const win = viewState.genomeWindow ?? (alignment ? ([1, alignment.length] as const) : null);
  const activeLabelMode: TipLabelMode = viewState.tipLabelMode ?? (viewState.showTipLabels ? 'auto' : 'off');
  const resolvedLabelMode = scene?.resolvedTipLabelMode ?? 'all';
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

  return (
    <aside className="sidebar" aria-label="Workbench controls">
      {/* 1. Built-in One-Click Demo Datasets */}
      <section className="sidebar-section">
        <h2 className="section-title">
          <span>Demo Datasets</span>
          <span className="mono" style={{ fontWeight: 400 }}>Offline</span>
        </h2>
        <div className="demo-pills">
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
      </section>

      {/* 2. Search & Tree Operations */}
      <section className="sidebar-section">
        <h2 className="section-title">
          <span>Search &amp; Tree Ops</span>
          {viewState.searchQuery && (
            <span className="mono">{searchMatches.length} hit{searchMatches.length === 1 ? '' : 's'}</span>
          )}
        </h2>

        <div style={{ position: 'relative', marginBottom: 8 }}>
          <Search
            size={12}
            style={{ position: 'absolute', left: 8, top: 8, color: 'var(--ink-muted)', pointerEvents: 'none' }}
          />
          <input
            id="search-tips-input"
            data-testid="search-tips-input"
            type="text"
            className="input-text"
            style={{ paddingLeft: 26 }}
            placeholder="Regex search tips & metadata…"
            value={viewState.searchQuery}
            onChange={(e) => void setSearchQuery(e.target.value)}
            disabled={!tree}
          />
        </div>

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
            id="btn-ladderize-down"
            data-testid="btn-ladderize-down"
            className="btn btn-xs"
            onClick={() => void runLadderize('down')}
            disabled={!tree || busy}
            title="Ladderize descending"
          >
            <ArrowDownWideNarrow size={11} /> Lad ↓
          </button>
          <button
            id="btn-ladderize-up"
            data-testid="btn-ladderize-up"
            className="btn btn-xs"
            onClick={() => void runLadderize('up')}
            disabled={!tree || busy}
            title="Ladderize ascending"
          >
            <ArrowUpNarrowWide size={11} /> Lad ↑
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

        <div className="segmented" style={{ width: '100%' }}>
          <button
            style={{ flex: 1 }}
            className={clickMode === 'inspect' ? 'active' : ''}
            onClick={() => setClickMode('inspect')}
          >
            <MousePointerClick size={11} style={{ verticalAlign: '-1.5px', marginRight: 3 }} />
            Inspect Click
          </button>
          <button
            style={{ flex: 1 }}
            className={clickMode === 'reroot' ? 'active' : ''}
            onClick={() => setClickMode('reroot')}
          >
            <Crosshair size={11} style={{ verticalAlign: '-1.5px', marginRight: 3 }} />
            Reroot Click
          </button>
        </div>
      </section>

      {/* 3. Figure Layers & Dimensions */}
      <section className="sidebar-section">
        <h2 className="section-title">
          <span>Figure Style</span>
          <span className="mono">
            {scene ? `${scene.widthMm.toFixed(0)}×${scene.heightMm.toFixed(0)}` : `${viewState.widthMm}×${viewState.heightMm}`} mm
          </span>
        </h2>

        {viewState.journalPreset === 'custom' && (
          <div className="field-row" style={{ marginBottom: 6 }}>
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
                ? ` (${resolvedLabelMode === 'clade-brackets' ? 'Brackets' : resolvedLabelMode === 'all' ? 'All' : 'Off'})`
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
                <option value="">Auto (1st track)</option>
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
                style={{ maxWidth: 122, height: 22, fontSize: 11 }}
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
              <span>Focal Callouts (Search / Filter / Pin)</span>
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
            checked={viewState.showTipLeaderLines ?? true}
            disabled={viewState.layoutMode === 'circular' || resolvedLabelMode !== 'all'}
            onChange={(e) => updateViewState({ showTipLeaderLines: e.target.checked })}
          />
        </label>

        <div style={{ marginTop: 4, marginBottom: 4 }}>
          <div className="field-row" style={{ marginTop: 0 }}>
            <span>Branch Width</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }} data-testid="branch-width-readout">
                {isAutoStroke ? `Auto (${effectiveStroke.toFixed(2)} pt)` : `${effectiveStroke.toFixed(2)} pt`}
              </span>
              {!isAutoStroke && (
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
            disabled={!tree}
            style={{ width: '100%', accentColor: 'var(--accent)', cursor: 'pointer', marginTop: 2 }}
            aria-label="Branch stroke width in points"
          />
        </div>

        <label className="checkbox-row">
          <span>95% HPD Intervals</span>
          <input
            type="checkbox"
            checked={viewState.showHpdBars}
            onChange={(e) => updateViewState({ showHpdBars: e.target.checked })}
          />
        </label>
        <label className="checkbox-row">
          <span>Node Supports</span>
          <input
            type="checkbox"
            checked={viewState.showNodeSupports}
            onChange={(e) => updateViewState({ showNodeSupports: e.target.checked })}
          />
        </label>

        <div className="field-row" style={{ marginTop: 2, marginBottom: 4 }}>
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

        <label className="checkbox-row">
          <span>Scale Bar / Axis</span>
          <input
            type="checkbox"
            checked={viewState.showScaleBar}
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

        {categoricalCols.length > 0 && (
          <div className="field-row">
            <span>Color Branches</span>
            <select
              className="select-compact"
              style={{ maxWidth: 130 }}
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
        )}
      </section>

      {/* 4. Metadata Tracks & Fuzzy Match Diagnostics */}
      {metadata && (
        <section className="sidebar-section">
          <h2 className="section-title">
            <span>Metadata Tracks</span>
            <span className="mono">
              {metadata.matchReport.matchedCount}/{metadata.matchReport.totalTreeTips}
            </span>
          </h2>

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
                  className="btn btn-xs"
                  onClick={() => updateViewState({ expandLegendRows: !viewState.expandLegendRows })}
                >
                  {viewState.expandLegendRows ? 'Compact Legend' : 'Expand Legend'}
                </button>
                {overflowItems[0]?.column && (
                  <button
                    className="btn btn-xs"
                    onClick={() => toggleTrackLegend(overflowItems[0]!.column!)}
                  >
                    Omit {overflowItems[0]!.column} Key
                  </button>
                )}
              </div>
            </div>
          )}

          {metadata.matchReport.unmatchedTreeTips.length > 0 && (
            <div className="diag-box diag-warn" style={{ marginTop: 8 }}>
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

      {/* 5. Genome & SNP Highlighter Controls */}
      {alignment && (
        <section className="sidebar-section">
          <h2 className="section-title">
            <span>Genome &amp; SNP Track</span>
            <span className="mono">{(alignment.length / 1000).toFixed(1)} kb</span>
          </h2>

          <label className="checkbox-row">
            <span>SNP / AA Highlighter</span>
            <input
              type="checkbox"
              checked={viewState.showSnpTrack}
              onChange={(e) => updateViewState({ showSnpTrack: e.target.checked })}
            />
          </label>
          <label className="checkbox-row">
            <span>GFF3 ORF Map ({features.length})</span>
            <input
              type="checkbox"
              checked={viewState.showGenomeMap}
              onChange={(e) => updateViewState({ showGenomeMap: e.target.checked })}
              disabled={features.length === 0}
            />
          </label>
          <label className="checkbox-row">
            <span>Recombination ({recombination.length})</span>
            <input
              type="checkbox"
              checked={viewState.showRecombination}
              onChange={(e) => updateViewState({ showRecombination: e.target.checked })}
              disabled={recombination.length === 0}
            />
          </label>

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

          {win && (
            <div>
              <div style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginBottom: 4 }} data-testid="genome-window-readout">
                Window: <span className="mono">{win[0].toLocaleString()}–{win[1].toLocaleString()} bp</span>
              </div>

              <div className="btn-row" style={{ marginBottom: 6 }}>
                <button
                  className="btn btn-xs"
                  data-testid="genome-full"
                  onClick={() => zoomGenomeWindow(null)}
                >
                  Full Genome
                </button>
                <button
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
                  className="btn btn-xs"
                  data-testid="genome-zoom-out"
                  onClick={() => zoomGenome(2)}
                  disabled={win[0] <= 1 && win[1] >= alignment.length}
                  title="Zoom out genome window (×0.5)"
                >
                  Zoom ÷2
                </button>
                <button
                  className="btn btn-xs"
                  data-testid="genome-zoom-in"
                  onClick={() => zoomGenome(0.5)}
                  title="Zoom in genome window (×2)"
                >
                  Zoom ×2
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
