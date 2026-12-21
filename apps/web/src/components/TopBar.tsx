import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  GitBranch,
  Activity,
  Dna,
  ChevronDown,
  ShieldCheck,
  AlertTriangle,
  Save,
} from 'lucide-react';
import type { JournalPresetId, TreeLayoutMode } from '@viralphy/core';
import { useWorkbenchStore } from '../store/workbenchStore.js';

const LAYOUT_OPTIONS: Array<{ id: TreeLayoutMode; label: string }> = [
  { id: 'rectangular', label: 'Phylogram' },
  { id: 'cladogram', label: 'Cladogram' },
  { id: 'time-scaled', label: 'Time-Scaled' },
  { id: 'circular', label: 'Circular' },
];

const PRESET_OPTIONS: Array<{ id: JournalPresetId; label: string }> = [
  { id: 'single-column', label: '85 mm (1-col)' },
  { id: 'double-column', label: '174 mm (2-col)' },
  { id: 'a4-landscape', label: 'A4 Landscape' },
  { id: 'custom', label: 'Custom mm' },
];

export const TopBar: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const exportWrapRef = useRef<HTMLDivElement>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const tree = useWorkbenchStore((s) => s.tree);
  const scene = useWorkbenchStore((s) => s.scene);
  const busy = useWorkbenchStore((s) => s.busy);
  const viewState = useWorkbenchStore((s) => s.viewState);
  const searchMatches = useWorkbenchStore((s) => s.searchMatches);
  const ingestFiles = useWorkbenchStore((s) => s.ingestFiles);
  const setLayoutMode = useWorkbenchStore((s) => s.setLayoutMode);
  const setJournalPreset = useWorkbenchStore((s) => s.setJournalPreset);
  const updateViewState = useWorkbenchStore((s) => s.updateViewState);
  const toggleTrackLegend = useWorkbenchStore((s) => s.toggleTrackLegend);
  const exportPdf = useWorkbenchStore((s) => s.exportPdf);
  const exportSvg = useWorkbenchStore((s) => s.exportSvg);
  const exportPng = useWorkbenchStore((s) => s.exportPng);
  const exportTreeFile = useWorkbenchStore((s) => s.exportTreeFile);
  const saveSessionVphy = useWorkbenchStore((s) => s.saveSessionVphy);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onDocPointerDown = (e: MouseEvent) => {
      if (exportWrapRef.current && !exportWrapRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [exportMenuOpen]);

  const effectiveBranchUnit =
    scene?.effectiveBranchUnit ?? viewState.branchUnit ?? tree?.branchUnit ?? 'unknown';
  const timeScaledAllowed = effectiveBranchUnit === 'years';
  const timeScaledTooltip =
    effectiveBranchUnit === 'substitutions'
      ? 'Requires a time-scaled tree (branch lengths in years, e.g., BEAST or TreeTime). Current tree uses substitutions/site.'
      : 'Requires a time-scaled tree (branch lengths in years, e.g., BEAST or TreeTime).';

  const hasActiveSelections =
    viewState.selectedNodeId !== null ||
    viewState.highlightedTipIds.length > 0 ||
    searchMatches.length > 0;
  const includeSelections = Boolean(viewState.exportIncludeSelections);
  const overflowItems = scene?.legendOverflow ?? [];

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const loaded: Array<{ name: string; text: string }> = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i]!;
      loaded.push({ name: f.name, text: await f.text() });
    }
    await ingestFiles(loaded);
    e.target.value = '';
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <GitBranch size={14} />
          </div>
          <h1 className="brand-title">viralphy</h1>
          <span className="privacy-badge" title="Strict CSP connect-src 'none' — zero data leaves your browser">
            <ShieldCheck size={11} style={{ verticalAlign: '-1.5px', marginRight: 3 }} />
            100% Local
          </span>
        </div>

        <input
          ref={fileInputRef}
          id="viralphy-file-input"
          data-testid="file-input"
          type="file"
          multiple
          accept=".nwk,.newick,.tree,.tre,.nex,.nexus,.json,.tsv,.csv,.fa,.fasta,.fna,.aln,.gff,.gff3,.vphy"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
        <button
          id="btn-open-files"
          className="btn"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          title="Open tree, metadata TSV/CSV, FASTA alignment, GFF3, recombination TSV, or .vphy session"
        >
          <FolderOpen size={13} />
          Open Files
        </button>
      </div>

      <div className="topbar-center">
        <div className="segmented" role="group" aria-label="Tree layout mode">
          {LAYOUT_OPTIONS.map((opt) => {
            const isTimeDisabled = opt.id === 'time-scaled' && Boolean(tree) && !timeScaledAllowed;
            return (
              <button
                key={opt.id}
                id={`layout-${opt.id}`}
                data-testid={`layout-${opt.id}`}
                className={viewState.layoutMode === opt.id ? 'active' : ''}
                onClick={() => setLayoutMode(opt.id)}
                disabled={!tree || isTimeDisabled}
                title={isTimeDisabled ? timeScaledTooltip : undefined}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <select
          id="journal-preset-select"
          data-testid="journal-preset-select"
          className="select-compact"
          aria-label="Journal figure dimension preset"
          value={viewState.journalPreset}
          onChange={(e) => setJournalPreset(e.target.value as JournalPresetId)}
          disabled={!tree}
        >
          {PRESET_OPTIONS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      <div className="topbar-right">
        <button
          id="btn-toggle-tempest"
          data-testid="btn-toggle-tempest"
          className={`btn btn-toggle ${viewState.showTempEstPanel ? 'active' : ''}`}
          onClick={() => updateViewState({ showTempEstPanel: !viewState.showTempEstPanel })}
          disabled={!tree}
          title="Toggle synchronized TempEst Root-to-Tip clock panel"
        >
          <Activity size={13} />
          TempEst
        </button>

        <button
          id="btn-toggle-inspector"
          data-testid="btn-toggle-inspector"
          className={`btn btn-toggle ${viewState.showCladeInspector ? 'active' : ''}`}
          onClick={() => updateViewState({ showCladeInspector: !viewState.showCladeInspector })}
          disabled={!tree}
          title="Toggle Clade & Mutations Inspector"
        >
          <Dna size={13} />
          Mutations
        </button>

        <button
          id="btn-save-vphy"
          data-testid="btn-save-vphy"
          className="btn"
          onClick={() => saveSessionVphy(true)}
          disabled={!tree || busy}
          title="Save portable local .vphy session (preserves tree, data, palette, layout, and editorial styling)"
        >
          <Save size={13} />
          Save .vphy
        </button>

        <div ref={exportWrapRef} className="export-menu-wrap">
          <button
            id="btn-export-pdf"
            data-testid="btn-export-pdf"
            className="btn btn-primary"
            onClick={() => exportPdf()}
            disabled={!tree || busy}
            title={
              includeSelections
                ? 'Export Current View editable vector PDF (includes active selections & legend key)'
                : 'Export Clean Figure editable vector PDF (omits transient highlights)'
            }
          >
            <Download size={13} />
            Export PDF
          </button>

          <button
            id="btn-export-more"
            data-testid="btn-export-more"
            className="btn"
            onClick={() => setExportMenuOpen((o) => !o)}
            disabled={!tree || busy}
            aria-label="Export options and formats"
            title={
              overflowItems.length > 0
                ? `Export options (${overflowItems.length} legend overflow warning)`
                : 'Export options & additional formats'
            }
          >
            {overflowItems.length > 0 && <span className="warn-dot" aria-hidden="true" />}
            <ChevronDown size={13} />
          </button>

          {exportMenuOpen && (
            <div className="export-dropdown" data-testid="export-popover">
              {scene && (
                <div className="export-summary" data-testid="export-summary">
                  <div className="export-summary-row">
                    <span>Page size</span>
                    <strong className="mono">
                      {scene.widthMm.toFixed(0)} × {scene.heightMm.toFixed(0)} mm
                    </strong>
                  </div>
                  <div className="export-summary-row">
                    <span>Labels</span>
                    <strong className="mono">
                      {scene.resolvedTipLabelMode === 'clade-brackets' && scene.bracketSummary
                        ? `${scene.bracketSummary.bracketCount} brackets (${scene.bracketSummary.coveredTips}/${scene.bracketSummary.totalTips})`
                        : scene.resolvedTipLabelMode === 'focal'
                          ? `${scene.stats.visibleTipLabels}/${scene.stats.totalFocalCandidates} focal callouts`
                          : scene.resolvedTipLabelMode === 'off'
                            ? 'Hidden'
                            : `${scene.stats.visibleTipLabels}/${scene.stats.renderedTips} visible`}
                    </strong>
                  </div>
                  <div className="export-summary-row">
                    <span>Export mode</span>
                    <strong style={{ color: includeSelections ? 'var(--warn)' : 'var(--ok)' }}>
                      {includeSelections ? 'Current View' : 'Clean Figure'}
                    </strong>
                  </div>

                  <label
                    className="export-toggle-row"
                    title="When unchecked (default), exports omit transient TempEst/search/inspector highlights without clearing your workspace."
                  >
                    <input
                      type="checkbox"
                      data-testid="toggle-export-current-view"
                      checked={includeSelections}
                      onChange={(e) => updateViewState({ exportIncludeSelections: e.target.checked })}
                    />
                    <span>
                      Include Active Selections (Current View)
                      {hasActiveSelections && !includeSelections ? ' · omitted in Clean' : ''}
                    </span>
                  </label>

                  {(overflowItems.length > 0 || viewState.expandLegendRows) && (
                    <div
                      className={overflowItems.length > 0 ? 'export-overflow-warn' : 'export-summary-row'}
                      data-testid="export-overflow-warning"
                      style={overflowItems.length === 0 ? { paddingTop: 4, borderTop: '1px solid var(--border)' } : undefined}
                    >
                      {overflowItems.length > 0 && (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700 }}>
                            <AlertTriangle size={11} />
                            <span>
                              Legend overflow ({overflowItems.length} track{overflowItems.length === 1 ? '' : 's'})
                            </span>
                          </div>
                          {overflowItems.map((ov, i) => (
                            <div key={`${ov.title}-${i}`} className="export-overflow-item">
                              <span className="mono">
                                {ov.title}: +{ov.hiddenItems} hidden
                              </span>
                              {ov.column && (
                                <button
                                  type="button"
                                  className="export-mini-btn"
                                  data-testid={`btn-omit-legend-${ov.column}`}
                                  onClick={() => toggleTrackLegend(ov.column!)}
                                >
                                  Omit key
                                </button>
                              )}
                            </div>
                          ))}
                        </>
                      )}
                      {overflowItems.length === 0 && <span>Legend layout</span>}
                      <button
                        type="button"
                        className="export-mini-btn"
                        data-testid="btn-expand-legend-rows"
                        onClick={() => updateViewState({ expandLegendRows: !viewState.expandLegendRows })}
                      >
                        {viewState.expandLegendRows ? 'Compact legend' : 'Show all categories'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <button
                data-testid="btn-export-svg"
                onClick={() => {
                  setExportMenuOpen(false);
                  exportSvg();
                }}
              >
                <span>Layered Vector SVG</span>
                <span className="ext-tag">.svg</span>
              </button>
              <button
                data-testid="btn-export-png"
                onClick={() => {
                  setExportMenuOpen(false);
                  void exportPng(300);
                }}
              >
                <span>High-DPI PNG (300 DPI)</span>
                <span className="ext-tag">.png</span>
              </button>
              <button
                data-testid="btn-export-newick"
                onClick={() => {
                  setExportMenuOpen(false);
                  void exportTreeFile('newick');
                }}
              >
                <span>Export Newick Tree</span>
                <span className="ext-tag">.nwk</span>
              </button>
              <button
                data-testid="btn-export-nexus"
                onClick={() => {
                  setExportMenuOpen(false);
                  void exportTreeFile('nexus');
                }}
              >
                <span>Export BEAST NEXUS</span>
                <span className="ext-tag">.nexus</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
