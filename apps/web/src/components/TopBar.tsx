import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  GitBranch,
  Activity,
  Dna,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
  Save,
  Copy,
  Check,
  Lock,
  ExternalLink,
  FileCode2,
  ClipboardCheck,
} from 'lucide-react';
import {
  getJournalProfile,
  JOURNAL_REGISTRY_REVISION,
  listJournalProfiles,
  VIRALPHY_BUILD_ID,
  type JournalPreflightStatus,
  type JournalPresetId,
  type JournalProfileId,
  type ScienceLayoutSourceId,
  type TiffColorMode,
  type TreeLayoutMode,
} from '@viralphy/core';
import { computePhysicalPixelDimensions } from '@viralphy/exporter-vector';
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

function preflightStatusLabel(status: JournalPreflightStatus): string {
  switch (status) {
    case 'passed':
      return 'Passed';
    case 'advisory':
      return 'Advisory';
    case 'needs-review':
      return 'Needs author review';
    case 'working-master':
      return 'Working master';
    case 'failed':
      return 'Failed';
  }
}

export const TopBar: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const exportWrapRef = useRef<HTMLDivElement>(null);
  const privacyWrapRef = useRef<HTMLDivElement>(null);
  const vphyWrapRef = useRef<HTMLDivElement>(null);
  const journalWrapRef = useRef<HTMLDivElement>(null);

  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [vphyScopeOpen, setVphyScopeOpen] = useState(false);
  const [preflightExpanded, setPreflightExpanded] = useState(false);
  const [overrideEditorRuleId, setOverrideEditorRuleId] = useState<string | null>(null);
  const [overrideNoteInput, setOverrideNoteInput] = useState('');
  const [captionCopied, setCaptionCopied] = useState(false);
  const [altCopied, setAltCopied] = useState(false);
  const [techCopied, setTechCopied] = useState(false);

  const tree = useWorkbenchStore((s) => s.tree);
  const scene = useWorkbenchStore((s) => s.scene);
  const busy = useWorkbenchStore((s) => s.busy);
  const viewState = useWorkbenchStore((s) => s.viewState);
  const searchMatches = useWorkbenchStore((s) => s.searchMatches);
  const scopedCounts = useWorkbenchStore((s) => s.scopedCounts);
  const preflightReport = useWorkbenchStore((s) => s.preflightReport);
  const pendingJournalPreview = useWorkbenchStore((s) => s.pendingJournalPreview);
  const savedSessionJournalMeta = useWorkbenchStore((s) => s.savedSessionJournalMeta);
  const embedDataInVphy = useWorkbenchStore((s) => s.embedDataInVphy);
  const tiffExportProgress = useWorkbenchStore((s) => s.tiffExportProgress);

  const ingestFiles = useWorkbenchStore((s) => s.ingestFiles);
  const setLayoutMode = useWorkbenchStore((s) => s.setLayoutMode);
  const setJournalPreset = useWorkbenchStore((s) => s.setJournalPreset);
  const selectJournalProfile = useWorkbenchStore((s) => s.selectJournalProfile);
  const applyJournalSuggestedSizes = useWorkbenchStore((s) => s.applyJournalSuggestedSizes);
  const keepJournalSettings = useWorkbenchStore((s) => s.keepJournalSettings);
  const undoJournalProfileChange = useWorkbenchStore((s) => s.undoJournalProfileChange);
  const setJournalStage = useWorkbenchStore((s) => s.setJournalStage);
  const setJournalLayoutSource = useWorkbenchStore((s) => s.setJournalLayoutSource);
  const setExportPackaging = useWorkbenchStore((s) => s.setExportPackaging);
  const setJournalRuleOverride = useWorkbenchStore((s) => s.setJournalRuleOverride);
  const removeJournalRuleOverride = useWorkbenchStore((s) => s.removeJournalRuleOverride);
  const runPreflightQuickAction = useWorkbenchStore((s) => s.runPreflightQuickAction);
  const updateViewState = useWorkbenchStore((s) => s.updateViewState);
  const toggleTrackLegend = useWorkbenchStore((s) => s.toggleTrackLegend);
  const setEmbedDataInVphy = useWorkbenchStore((s) => s.setEmbedDataInVphy);
  const getStructuredCaption = useWorkbenchStore((s) => s.getStructuredCaption);
  const copyFigureCaption = useWorkbenchStore((s) => s.copyFigureCaption);
  const copyAltText = useWorkbenchStore((s) => s.copyAltText);
  const copyTechReport = useWorkbenchStore((s) => s.copyTechReport);
  const getVphyDataScopeSummary = useWorkbenchStore((s) => s.getVphyDataScopeSummary);
  const exportPdf = useWorkbenchStore((s) => s.exportPdf);
  const exportSvg = useWorkbenchStore((s) => s.exportSvg);
  const exportPng = useWorkbenchStore((s) => s.exportPng);
  const exportTiff = useWorkbenchStore((s) => s.exportTiff);
  const cancelTiffExport = useWorkbenchStore((s) => s.cancelTiffExport);
  const exportSupplementaryAtlas = useWorkbenchStore((s) => s.exportSupplementaryAtlas);
  const exportTreeFile = useWorkbenchStore((s) => s.exportTreeFile);
  const saveSessionVphy = useWorkbenchStore((s) => s.saveSessionVphy);
  const saveStyleTemplateVphy = useWorkbenchStore((s) => s.saveStyleTemplateVphy);

  const journalProfiles = useMemo(() => listJournalProfiles(), []);
  const activeJournalId: JournalProfileId = viewState.journalProfileId ?? 'generic';
  const activeProfile = useMemo(() => getJournalProfile(activeJournalId), [activeJournalId]);
  const primarySource = activeProfile.sources[0] ?? null;
  const isOverviewInset = viewState.multiPanel?.mode === 'overview-inset';
  const isSeparateZip = isOverviewInset && viewState.exportPackaging?.mode === 'separate-zip';
  const activeTiffDpi = viewState.tiffDpi ?? activeProfile.defaults.tiffDpi ?? 300;
  const activeTiffColorMode: TiffColorMode = viewState.tiffColorMode ?? 'rgb';
  const projectedTiffPx = scene
    ? computePhysicalPixelDimensions(scene.widthMm, scene.heightMm, activeTiffDpi)
    : null;

  useEffect(() => {
    if (!exportMenuOpen && !privacyOpen && !vphyScopeOpen) return;
    const onDocPointerDown = (e: MouseEvent) => {
      if (exportMenuOpen && exportWrapRef.current && !exportWrapRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
      if (privacyOpen && privacyWrapRef.current && !privacyWrapRef.current.contains(e.target as Node)) {
        setPrivacyOpen(false);
      }
      if (vphyScopeOpen && vphyWrapRef.current && !vphyWrapRef.current.contains(e.target as Node)) {
        setVphyScopeOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setExportMenuOpen(false);
        setPrivacyOpen(false);
        setVphyScopeOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [exportMenuOpen, privacyOpen, vphyScopeOpen]);

  // Auto-open preflight checklist in Export popover when a specific journal target is active or there are failures
  useEffect(() => {
    if (exportMenuOpen) {
      if (activeJournalId !== 'generic' || (preflightReport?.counts.failed ?? 0) > 0) {
        setPreflightExpanded(true);
      }
    }
  }, [exportMenuOpen, activeJournalId, preflightReport?.counts.failed]);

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

  const structuredCaption = useMemo(() => {
    if (!exportMenuOpen || !tree || !scene) return null;
    return getStructuredCaption();
  }, [exportMenuOpen, tree, scene, getStructuredCaption]);

  const dataScopeSummary = useMemo(() => {
    if (!vphyScopeOpen) return null;
    return getVphyDataScopeSummary();
  }, [vphyScopeOpen, getVphyDataScopeSummary]);

  const journalWidthPresets = activeProfile.rules.widthPresetsMm ?? [];
  const currentSizeValue = useMemo(() => {
    if (activeJournalId !== 'generic' && journalWidthPresets.length > 0) {
      const matched = journalWidthPresets.find((w) => Math.abs(w - viewState.widthMm) < 0.25);
      if (matched !== undefined) return `jw:${matched}`;
    }
    return viewState.journalPreset;
  }, [activeJournalId, journalWidthPresets, viewState.widthMm, viewState.journalPreset]);

  const handleSizeSelectChange = (val: string) => {
    if (val.startsWith('jw:')) {
      const mm = Number(val.slice(3));
      if (Number.isFinite(mm) && mm > 0) {
        updateViewState({ journalPreset: 'custom', widthMm: mm });
      }
      return;
    }
    setJournalPreset(val as JournalPresetId);
  };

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

  const handleCopyCaption = async () => {
    await copyFigureCaption();
    setCaptionCopied(true);
    window.setTimeout(() => setCaptionCopied(false), 1800);
  };

  const handleCopyAltText = async () => {
    await copyAltText();
    setAltCopied(true);
    window.setTimeout(() => setAltCopied(false), 1800);
  };

  const handleCopyTechReport = async () => {
    await copyTechReport();
    setTechCopied(true);
    window.setTimeout(() => setTechCopied(false), 1800);
  };

  const handleSaveVphyClick = () => {
    // Explicit Data-Scope Disclosure when saving a self-contained .vphy from a focused or pruned subset
    if (scopedCounts.active.isSubset && embedDataInVphy) {
      setVphyScopeOpen((o) => !o);
      return;
    }
    saveSessionVphy();
  };

  const hasExportWarningDot =
    overflowItems.length > 0 ||
    (preflightReport !== null &&
      (preflightReport.counts.failed > 0 ||
        (activeJournalId !== 'generic' && preflightReport.counts.advisory > 0)));

  const transientSpotlightCheck = preflightReport?.checks.find(
    (c) => c.id === 'spotlight-transient-guard'
  );

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <GitBranch size={14} />
          </div>
          <h1 className="brand-title">viralphy</h1>
          <div ref={privacyWrapRef} className="privacy-wrap">
            <button
              type="button"
              id="btn-privacy-badge"
              data-testid="btn-privacy-badge"
              className={`privacy-badge privacy-badge-btn ${privacyOpen ? 'active' : ''}`}
              aria-expanded={privacyOpen}
              aria-haspopup="dialog"
              onClick={() => setPrivacyOpen((o) => !o)}
              title="Click for local-execution privacy, build diagnostics & .vphy provenance details"
            >
              <ShieldCheck size={11} style={{ verticalAlign: '-1.5px', marginRight: 3 }} />
              100% Local
            </button>

            {privacyOpen && (
              <div
                className="privacy-popover"
                role="dialog"
                aria-label="Privacy and local provenance"
                data-testid="privacy-popover"
              >
                <div className="privacy-popover-title">
                  <Lock size={12} color="var(--ok)" />
                  <span>Zero-Upload Local Execution</span>
                </div>
                <ul className="privacy-list">
                  <li>
                    <strong>Strict CSP (<code className="mono">connect-src &apos;none&apos;</code>):</strong> zero
                    server uploads, zero external CDNs/fonts, and zero runtime publisher lookups.
                  </li>
                  <li>
                    <strong>Zero browser persistence:</strong> all trees, alignments, and metadata stay strictly in
                    ephemeral tab memory and vanish when this tab closes.
                  </li>
                  <li>
                    <strong>Portable <code className="mono">.vphy</code> v2 sessions:</strong> store styling,
                    focused subtree &amp; stable tip-ID annotations, journal overrides, and optionally full source data.
                  </li>
                </ul>

                <div className="privacy-meta-box" data-testid="diagnostics-version-row">
                  <div className="export-summary-row">
                    <span>Build</span>
                    <span className="mono">{VIRALPHY_BUILD_ID}</span>
                  </div>
                  <div className="export-summary-row">
                    <span>Journal registry</span>
                    <span className="mono">
                      {savedSessionJournalMeta?.revision ?? JOURNAL_REGISTRY_REVISION}
                    </span>
                  </div>
                </div>

                <label className="export-toggle-row" style={{ marginTop: 6 }}>
                  <input
                    type="checkbox"
                    data-testid="toggle-vphy-embed-data"
                    checked={embedDataInVphy}
                    onChange={(e) => setEmbedDataInVphy(e.target.checked)}
                  />
                  <span>
                    Embed local data in saved <code className="mono">.vphy</code> files
                    <span style={{ display: 'block', fontSize: 10, color: 'var(--ink-muted)' }}>
                      {embedDataInVphy
                        ? 'Self-contained bundle (full source + view state)'
                        : 'Lightweight recipe (view state without embedded files)'}
                    </span>
                  </span>
                </label>

                <div className="btn-row" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn-xs"
                    data-testid="btn-copy-tech-report"
                    onClick={() => void handleCopyTechReport()}
                    title="Copy aggregate technical diagnostics (zero sample IDs, sequences, or file paths)"
                  >
                    {techCopied ? <Check size={11} color="var(--ok)" /> : <ClipboardCheck size={11} />}
                    {techCopied ? 'Copied Report' : 'Copy technical report'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs"
                    data-testid="btn-privacy-style-template"
                    disabled={!tree}
                    onClick={() => {
                      setPrivacyOpen(false);
                      saveStyleTemplateVphy();
                    }}
                    title="Save a privacy-safe style template with all sequences, topology, and tip IDs stripped"
                  >
                    <FileCode2 size={11} />
                    Style template only
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <input
          ref={fileInputRef}
          id="viralphy-file-input"
          data-testid="file-input"
          type="file"
          multiple
          accept=".nwk,.newick,.tree,.tre,.treefile,.contree,.nex,.nexus,.json,.tsv,.csv,.fa,.fasta,.fna,.faa,.aln,.gff,.gff3,.vphy"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
        <button
          id="btn-open-files"
          className="btn"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          title="Open tree (.nwk/.treefile/.nexus/.json), metadata TSV/CSV, NT/protein FASTA (.fasta/.faa), GFF3, recombination TSV, or .vphy session"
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

        {/* Compact Publication Target (Journal Profile) selector decoupled from Editorial Style */}
        <div ref={journalWrapRef} className="journal-target-wrap">
          <select
            id="journal-profile-select"
            data-testid="select-journal-profile"
            className="select-compact"
            aria-label="Publication target journal profile"
            value={activeJournalId}
            onChange={(e) => selectJournalProfile(e.target.value as JournalProfileId)}
            disabled={!tree}
            title="Publication Target (journal preflight profile — never mutates tree topology or data)"
          >
            {journalProfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === 'generic'
                  ? 'Target: Generic'
                  : p.isAdvisoryPrepTarget
                    ? `${p.shortName} (Advisory)`
                    : p.shortName}
              </option>
            ))}
          </select>

          {activeProfile.supportedStages.length > 0 && (
            <select
              id="journal-stage-select"
              data-testid="select-journal-stage"
              className="select-compact"
              aria-label="Journal submission stage"
              value={viewState.journalStage ?? activeProfile.defaultStage ?? activeProfile.supportedStages[0]!.id}
              onChange={(e) => setJournalStage(e.target.value)}
              disabled={!tree}
              style={{ maxWidth: 108 }}
            >
              {activeProfile.supportedStages.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          )}

          {activeProfile.rules.layoutSources && activeProfile.rules.layoutSources.length > 0 && (
            <select
              id="journal-layout-source-select"
              data-testid="select-journal-layout-source"
              className="select-compact"
              aria-label="Journal documented layout source"
              value={viewState.journalLayoutSource ?? ''}
              onChange={(e) =>
                setJournalLayoutSource(
                  (e.target.value || null) as ScienceLayoutSourceId | null
                )
              }
              disabled={!tree}
              style={{ maxWidth: 152 }}
              title="Choose which official Science column-width table to validate against (never averaged)"
            >
              <option value="">Choose layout source…</option>
              {activeProfile.rules.layoutSources.map((src) => (
                <option key={src.id} value={src.id}>
                  {src.label}
                </option>
              ))}
            </select>
          )}

          {pendingJournalPreview && pendingJournalPreview.profileId === activeJournalId && (
            <div
              className="journal-preview-popover"
              role="dialog"
              aria-label="Journal target suggestion preview"
              data-testid="journal-preview-popover"
            >
              <div className="journal-preview-header">
                <div>
                  <div className="journal-preview-title">{activeProfile.name}</div>
                  <div className="journal-preview-sub">
                    {activeProfile.subtitle}
                    {primarySource ? ` · Last verified ${primarySource.checked}` : ''}
                  </div>
                </div>
                {primarySource && (
                  <a
                    href={primarySource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="journal-guide-link"
                    data-testid="link-journal-guide"
                    title={`Open publisher instructions (${primarySource.section}) in new tab`}
                  >
                    Open guide <ExternalLink size={10} />
                  </a>
                )}
              </div>

              <div className="journal-preview-specs">
                {activeProfile.defaults.widthMm && (
                  <div>
                    Width: <strong className="mono">{activeProfile.defaults.widthMm} mm</strong>
                    {activeProfile.rules.maxHeightMm?.max
                      ? ` · Max H: ≤ ${activeProfile.rules.maxHeightMm.max} mm`
                      : ''}
                  </div>
                )}
                {activeProfile.defaults.tipFontPt && (
                  <div>
                    Text: <strong className="mono">{activeProfile.defaults.tipFontPt} pt</strong>
                    {activeProfile.defaults.branchStrokePt
                      ? ` · Branches: ${activeProfile.defaults.branchStrokePt} pt`
                      : ''}
                  </div>
                )}
                <div style={{ color: 'var(--ink-muted)', fontSize: 10.5 }}>
                  {activeProfile.rules.deliveryPolicy.note}
                </div>
                <div style={{ color: 'var(--ink-muted)', fontSize: 10 }}>
                  Presentation only — never alters topology, root, focus, or sample membership.
                </div>
              </div>

              <div className="btn-row" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  data-testid="btn-journal-apply-sizes"
                  onClick={() => applyJournalSuggestedSizes()}
                >
                  Apply suggested sizes
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  data-testid="btn-journal-keep-settings"
                  onClick={() => keepJournalSettings()}
                >
                  Keep my settings
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  data-testid="btn-journal-undo-profile"
                  onClick={() => undoJournalProfileChange()}
                >
                  Undo profile change
                </button>
              </div>
            </div>
          )}
        </div>

        <select
          id="journal-preset-select"
          data-testid="journal-preset-select"
          className="select-compact"
          aria-label="Journal figure dimension preset"
          value={currentSizeValue}
          onChange={(e) => handleSizeSelectChange(e.target.value)}
          disabled={!tree}
        >
          {activeJournalId !== 'generic' && journalWidthPresets.length > 0 && (
            <optgroup label={`${activeProfile.shortName} widths`}>
              {journalWidthPresets.map((w) => (
                <option key={`jw-${w}`} value={`jw:${w}`}>
                  {w} mm ({activeProfile.shortName})
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Standard sizes">
            {PRESET_OPTIONS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </optgroup>
        </select>
      </div>

      <div className="topbar-right">
        <button
          id="btn-toggle-temporal"
          data-testid="btn-toggle-temporal"
          className={`btn btn-toggle ${viewState.showTemporalPanel ? 'active' : ''}`}
          onClick={() => updateViewState({ showTemporalPanel: !viewState.showTemporalPanel })}
          disabled={!tree}
          title="Toggle synchronized Temporal Root-to-Tip clock panel"
        >
          <Activity size={13} />
          Temporal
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

        <div ref={vphyWrapRef} className="vphy-save-wrap">
          <button
            id="btn-save-vphy"
            data-testid="btn-save-vphy"
            className="btn"
            onClick={handleSaveVphyClick}
            disabled={!tree || busy}
            title={
              scopedCounts.active.isSubset && embedDataInVphy
                ? 'Save .vphy v2 session (review embedded full-source scope before saving)'
                : embedDataInVphy
                  ? 'Save self-contained .vphy v2 session (styling + local data)'
                  : 'Save lightweight .vphy v2 session (styling only — change in 100% Local badge)'
            }
          >
            <Save size={13} />
            Save .vphy
          </button>

          {vphyScopeOpen && dataScopeSummary && (
            <div
              className="vphy-scope-popover"
              role="dialog"
              aria-label="Session data scope disclosure"
              data-testid="vphy-scope-disclosure"
            >
              <div className="privacy-popover-title">
                <AlertTriangle size={12} color="var(--warn)" />
                <span>Data-Scope Disclosure (Focused View)</span>
              </div>
              <p style={{ margin: '0 0 6px', fontSize: 11, lineHeight: 1.4, color: 'var(--ink-secondary)' }}>
                You are viewing <strong className="mono">{dataScopeSummary.activeTips}</strong> of{' '}
                <strong className="mono">{dataScopeSummary.sourceTips}</strong> source tips. A self-contained{' '}
                <code className="mono">.vphy</code> embeds the <strong>full source dataset</strong> so{' '}
                <em>Return to Full Tree</em> and locked colours stay reproducible.
              </p>
              <div className="privacy-meta-box">
                <div className="export-summary-row">
                  <span>Included files</span>
                  <span className="mono" style={{ textAlign: 'right' }}>
                    {dataScopeSummary.includedClasses.join(', ') || 'View state only'}
                  </span>
                </div>
                <div className="export-summary-row">
                  <span>Approx. embedded size</span>
                  <strong className="mono">{dataScopeSummary.formattedSize}</strong>
                </div>
              </div>
              <div className="btn-row" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  data-testid="btn-vphy-confirm-full"
                  onClick={() => {
                    setVphyScopeOpen(false);
                    saveSessionVphy(true);
                  }}
                >
                  Save Full Bundle (.vphy)
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  data-testid="btn-vphy-style-template"
                  onClick={() => {
                    setVphyScopeOpen(false);
                    saveStyleTemplateVphy();
                  }}
                  title="Strips all raw sequences, tree topology, and identifying tip records"
                >
                  Style template only
                </button>
              </div>
            </div>
          )}
        </div>

        <div ref={exportWrapRef} className="export-menu-wrap">
          {tiffExportProgress ? (
            <button
              type="button"
              id="btn-cancel-tiff-topbar"
              data-testid="btn-cancel-tiff"
              className="btn btn-danger-subtle"
              onClick={() => cancelTiffExport()}
              title="Cancel in-progress strip TIFF encoding cleanly"
            >
              Cancel TIFF ({tiffExportProgress.percent}%)
            </button>
          ) : (
            <button
              id="btn-export-pdf"
              data-testid="btn-export-pdf"
              className="btn btn-primary"
              onClick={() => void exportPdf()}
              disabled={!tree || busy}
              title={
                isSeparateZip
                  ? 'Export separate tightly-sized Panel A + Panel B PDFs with caption.txt and manifest.json (.zip)'
                  : includeSelections
                    ? 'Export Current View editable vector PDF (includes active selections & legend key)'
                    : 'Export Clean Figure editable vector PDF (omits transient highlights)'
              }
            >
              <Download size={13} />
              {isSeparateZip ? 'Export Panels (.zip)' : 'Export PDF'}
            </button>
          )}

          <button
            id="btn-export-more"
            data-testid="btn-export-more"
            className="btn"
            onClick={() => setExportMenuOpen((o) => !o)}
            disabled={!tree || (busy && !tiffExportProgress)}
            aria-label="Export options, preflight, and formats"
            title={
              hasExportWarningDot
                ? 'Export options & Preflight notices'
                : 'Export options, Preflight & additional formats'
            }
          >
            {hasExportWarningDot && <span className="warn-dot" aria-hidden="true" />}
            <ChevronDown size={13} />
          </button>

          {exportMenuOpen && (
            <div className="export-dropdown export-dropdown-v8" data-testid="export-popover">
              {/* Synced Publication Target row inside Export popover */}
              <div className="export-target-bar">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--ink-secondary)' }}>
                    Publication Target
                  </span>
                  {primarySource && (
                    <a
                      href={primarySource.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="journal-guide-link"
                      data-testid="export-link-journal-guide"
                    >
                      Open guide <ExternalLink size={9.5} />
                    </a>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                  <select
                    data-testid="export-journal-profile-select"
                    className="select-compact"
                    style={{ flex: 1, height: 24, fontSize: 11 }}
                    value={activeJournalId}
                    onChange={(e) => selectJournalProfile(e.target.value as JournalProfileId)}
                  >
                    {journalProfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  {activeProfile.supportedStages.length > 0 && (
                    <select
                      data-testid="export-journal-stage-select"
                      className="select-compact"
                      style={{ width: 98, height: 24, fontSize: 10.5 }}
                      value={
                        viewState.journalStage ??
                        activeProfile.defaultStage ??
                        activeProfile.supportedStages[0]!.id
                      }
                      onChange={(e) => setJournalStage(e.target.value)}
                    >
                      {activeProfile.supportedStages.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {activeProfile.rules.layoutSources && activeProfile.rules.layoutSources.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 5 }}>
                    <span style={{ fontSize: 10, color: 'var(--ink-secondary)', whiteSpace: 'nowrap' }}>
                      Layout Source
                    </span>
                    <select
                      data-testid="export-journal-layout-source-select"
                      className="select-compact"
                      style={{ flex: 1, height: 22, fontSize: 10.5 }}
                      value={viewState.journalLayoutSource ?? ''}
                      onChange={(e) =>
                        setJournalLayoutSource(
                          (e.target.value || null) as ScienceLayoutSourceId | null
                        )
                      }
                    >
                      <option value="">Choose SC1 or SC2…</option>
                      {activeProfile.rules.layoutSources.map((src) => (
                        <option key={src.id} value={src.id}>
                          {src.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {activeProfile.rules.maxHeightMm?.captionEstimator === 'embo' && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 5 }}>
                    <span style={{ fontSize: 10, color: 'var(--ink-secondary)' }}>
                      EMBO caption lines override
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={40}
                      data-testid="input-embo-caption-lines"
                      className="input-text"
                      style={{ width: 66, height: 21, fontSize: 10.5 }}
                      placeholder="Auto"
                      value={viewState.emboCaptionLinesOverride ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        updateViewState({
                          emboCaptionLinesOverride: raw === '' ? null : Math.max(1, Math.round(Number(raw) || 1)),
                        });
                      }}
                    />
                  </div>
                )}

                {primarySource && (
                  <div style={{ fontSize: 9.5, color: 'var(--ink-muted)', marginTop: 3 }}>
                    Last verified: {primarySource.checked} · Registry {JOURNAL_REGISTRY_REVISION}
                  </div>
                )}
              </div>

              {scene && (
                <div className="export-summary" data-testid="export-summary">
                  <div className="export-summary-row">
                    <span>Deliverable</span>
                    <strong className="mono" data-testid="export-scope-summary">
                      {scopedCounts.exportScope.summaryText}
                    </strong>
                  </div>
                  <div className="export-summary-row">
                    <span>Page size</span>
                    <strong className="mono">
                      {scene.widthMm.toFixed(1).replace(/\.0$/, '')} × {scene.heightMm.toFixed(1).replace(/\.0$/, '')} mm
                    </strong>
                  </div>
                  <div className="export-summary-row">
                    <span>Labels</span>
                    <strong className="mono" data-testid="export-label-summary">
                      {scene.multiPanel
                        ? `Panel ${scene.multiPanel.panelA.label} + ${scene.multiPanel.panelB.label} (${scene.multiPanel.panelB.tipCount}-tip inset)`
                        : scene.resolvedTipLabelMode === 'clade-brackets' && scene.bracketSummary
                          ? `${scene.bracketSummary.bracketCount} brackets (${scene.bracketSummary.coveredTips}/${scene.bracketSummary.totalTips})`
                          : scene.resolvedTipLabelMode === 'focal'
                            ? `${scene.stats.visibleTipLabels}/${scene.stats.totalFocalCandidates} focal callouts`
                            : scene.resolvedTipLabelMode === 'off'
                              ? 'Hidden'
                              : `${scene.stats.visibleTipLabels}/${scene.stats.renderedTips} labels shown`}
                    </strong>
                  </div>

                  {/* Separate vs Composite Export Packaging (when in Overview + Inset mode) */}
                  {isOverviewInset && (
                    <div className="export-sub-box" data-testid="export-packaging-box">
                      <div className="export-summary-row" style={{ marginBottom: 4 }}>
                        <span style={{ fontWeight: 700, color: 'var(--ink-secondary)' }}>Export Packaging</span>
                        <div className="segmented" role="group" aria-label="Export packaging mode">
                          <button
                            type="button"
                            data-testid="pkg-composite"
                            style={{ padding: '1px 6px', fontSize: 10 }}
                            className={!isSeparateZip ? 'active' : ''}
                            onClick={() => setExportPackaging({ mode: 'composite' })}
                          >
                            Composite
                          </button>
                          <button
                            type="button"
                            data-testid="pkg-separate-zip"
                            style={{ padding: '1px 6px', fontSize: 10 }}
                            className={isSeparateZip ? 'active' : ''}
                            onClick={() => setExportPackaging({ mode: 'separate-zip' })}
                            title="Export Panel A + Panel B as separate files plus caption.txt and manifest.json in a local .zip"
                          >
                            Separate (.zip)
                          </button>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <input
                          type="number"
                          min={1}
                          max={99}
                          data-testid="input-pkg-fignum"
                          className="input-text"
                          style={{ width: 52, height: 21, fontSize: 10 }}
                          title="Figure number (e.g. Fig1)"
                          value={viewState.exportPackaging?.figureNumber ?? 1}
                          onChange={(e) =>
                            setExportPackaging({ figureNumber: Math.max(1, Number(e.target.value) || 1) })
                          }
                        />
                        <input
                          type="text"
                          data-testid="input-pkg-msid"
                          className="input-text"
                          style={{ flex: 1, height: 21, fontSize: 10 }}
                          placeholder="Manuscript ID (optional)"
                          value={viewState.exportPackaging?.manuscriptId ?? ''}
                          onChange={(e) => setExportPackaging({ manuscriptId: e.target.value || undefined })}
                        />
                        <input
                          type="text"
                          data-testid="input-pkg-rev"
                          className="input-text"
                          style={{ width: 46, height: 21, fontSize: 10 }}
                          placeholder="Rev"
                          value={viewState.exportPackaging?.revisionSuffix ?? ''}
                          onChange={(e) => setExportPackaging({ revisionSuffix: e.target.value || undefined })}
                        />
                      </div>
                    </div>
                  )}

                  {/* Lossless LZW TIFF 6.0 Production Raster Export Panel */}
                  <div className="export-sub-box" data-testid="tiff-export-section">
                    <div className="export-summary-row" style={{ marginBottom: 4 }}>
                      <span style={{ fontWeight: 700, color: 'var(--ink-secondary)' }}>
                        Lossless LZW TIFF
                      </span>
                      {projectedTiffPx && (
                        <span className="mono" style={{ fontSize: 9.5, color: 'var(--ink-muted)' }} data-testid="tiff-projected-dims">
                          {projectedTiffPx.widthPx.toLocaleString()}×{projectedTiffPx.heightPx.toLocaleString()} px
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 4, alignItems: 'center', marginBottom: 4 }}>
                      <div className="segmented" role="group" aria-label="TIFF DPI">
                        <button
                          type="button"
                          data-testid="tiff-dpi-300"
                          style={{ padding: '1px 6px', fontSize: 10 }}
                          className={activeTiffDpi === 300 ? 'active' : ''}
                          onClick={() => updateViewState({ tiffDpi: 300 })}
                        >
                          300 DPI
                        </button>
                        <button
                          type="button"
                          data-testid="tiff-dpi-600"
                          style={{ padding: '1px 6px', fontSize: 10 }}
                          className={activeTiffDpi === 600 ? 'active' : ''}
                          onClick={() => updateViewState({ tiffDpi: 600 })}
                        >
                          600 DPI
                        </button>
                      </div>
                      <div className="segmented" role="group" aria-label="TIFF Colour Mode">
                        <button
                          type="button"
                          data-testid="tiff-mode-rgb"
                          style={{ padding: '1px 6px', fontSize: 10 }}
                          className={activeTiffColorMode === 'rgb' ? 'active' : ''}
                          onClick={() => updateViewState({ tiffColorMode: 'rgb' })}
                        >
                          8-bit RGB
                        </button>
                        <button
                          type="button"
                          data-testid="tiff-mode-greyscale"
                          style={{ padding: '1px 6px', fontSize: 10 }}
                          className={activeTiffColorMode === 'greyscale' ? 'active' : ''}
                          onClick={() => updateViewState({ tiffColorMode: 'greyscale' })}
                        >
                          Greyscale
                        </button>
                      </div>
                    </div>

                    {tiffExportProgress ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div className="tiff-progress-track">
                          <div
                            className="tiff-progress-fill"
                            style={{ width: `${tiffExportProgress.percent}%` }}
                          />
                        </div>
                        <button
                          type="button"
                          className="export-mini-btn"
                          data-testid="btn-cancel-tiff-popover"
                          onClick={() => cancelTiffExport()}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-xs"
                        style={{ width: '100%', justifyContent: 'space-between' }}
                        data-testid="btn-export-tiff"
                        disabled={busy}
                        onClick={() => void exportTiff({ dpi: activeTiffDpi, colorMode: activeTiffColorMode })}
                      >
                        <span>
                          {isSeparateZip
                            ? `Export Separate TIFFs (${activeTiffDpi} DPI .zip)`
                            : `Export ${activeTiffDpi} DPI ${activeTiffColorMode === 'greyscale' ? 'Greyscale' : 'RGB'} LZW TIFF`}
                        </span>
                        <span className="ext-tag">{isSeparateZip ? '.zip' : '.tif'}</span>
                      </button>
                    )}

                    {(activeProfile.rules.deliveryPolicy.flattenedTiffLimitationNote ||
                      activeProfile.rules.deliveryPolicy.byStage?.[viewState.journalStage ?? '']?.flattenedTiffLimitationNote) && (
                      <div style={{ fontSize: 9.5, color: 'var(--warn)', marginTop: 3, lineHeight: 1.3 }}>
                        {activeProfile.rules.deliveryPolicy.byStage?.[viewState.journalStage ?? '']?.flattenedTiffLimitationNote ??
                          activeProfile.rules.deliveryPolicy.flattenedTiffLimitationNote}
                      </div>
                    )}
                    {activeProfile.rules.deliveryPolicy.epsUnsupportedNote && (
                      <div style={{ fontSize: 9.5, color: 'var(--ink-muted)', marginTop: 2, lineHeight: 1.3 }}>
                        {activeProfile.rules.deliveryPolicy.epsUnsupportedNote}
                      </div>
                    )}
                  </div>

                  <label
                    className="export-toggle-row"
                    title="When unchecked (default), Clean Figure exports omit transient search/hover/brush highlights without clearing your workspace."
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

                  {/* Transient Spotlight warning + 1-click Pin N samples */}
                  {transientSpotlightCheck && (
                    <div className="export-overflow-warn" data-testid="transient-spotlight-warning">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700 }}>
                        <AlertTriangle size={11} />
                        <span>{transientSpotlightCheck.title}</span>
                      </div>
                      <div style={{ fontSize: 10 }}>{transientSpotlightCheck.message}</div>
                      {transientSpotlightCheck.quickActions?.map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          className="export-mini-btn"
                          data-testid="btn-pin-transient-spotlight"
                          onClick={() => runPreflightQuickAction(act.id)}
                        >
                          {act.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Fit-Feasibility Advisory */}
                  {preflightReport && !preflightReport.fitFeasibility.feasible && (
                    <div className="fit-feasibility-box" data-testid="fit-feasibility-advisory">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700 }}>
                        <AlertTriangle size={11} />
                        <span>Final-Size Label Fit Advisory</span>
                      </div>
                      <div style={{ fontSize: 10, lineHeight: 1.35 }}>
                        {preflightReport.fitFeasibility.message}
                      </div>
                      <div className="btn-row" style={{ marginTop: 4 }}>
                        {!isOverviewInset && (
                          <button
                            type="button"
                            className="export-mini-btn"
                            data-testid="fit-action-overview-inset"
                            onClick={() => runPreflightQuickAction('enable-overview-inset')}
                          >
                            Overview + Inset
                          </button>
                        )}
                        <button
                          type="button"
                          className="export-mini-btn"
                          data-testid="fit-action-spotlight"
                          onClick={() => runPreflightQuickAction('enable-spotlight-focus')}
                        >
                          Spotlight Focus
                        </button>
                        <button
                          type="button"
                          className="export-mini-btn"
                          data-testid="fit-action-brackets"
                          onClick={() => runPreflightQuickAction('enable-clade-brackets')}
                        >
                          Clade Brackets
                        </button>
                        <button
                          type="button"
                          className="export-mini-btn"
                          data-testid="fit-action-export-atlas"
                          onClick={() => {
                            setExportMenuOpen(false);
                            runPreflightQuickAction('export-supplementary-atlas');
                          }}
                        >
                          Export Atlas
                        </button>
                        <button
                          type="button"
                          className="export-mini-btn"
                          data-testid="fit-action-atlas"
                          onClick={() => runPreflightQuickAction('enable-tall-atlas')}
                        >
                          Tall Atlas
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Compact Export Preflight Summary Pills + Expandable Checklist */}
                  {preflightReport && (
                    <div className="preflight-box" data-testid="preflight-panel">
                      <button
                        type="button"
                        className="preflight-header-btn"
                        data-testid="preflight-toggle-checklist"
                        aria-expanded={preflightExpanded}
                        onClick={() => setPreflightExpanded((v) => !v)}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700 }}>
                          {preflightExpanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                          <span>Preflight</span>
                        </span>
                        <span className="preflight-pills" data-testid="preflight-summary-pills">
                          {preflightReport.counts.failed > 0 && (
                            <span className="pf-pill pf-failed">{preflightReport.counts.failed} fail</span>
                          )}
                          {preflightReport.counts.advisory > 0 && (
                            <span className="pf-pill pf-advisory">{preflightReport.counts.advisory} adv</span>
                          )}
                          {preflightReport.counts.workingMaster > 0 && (
                            <span className="pf-pill pf-working">working master</span>
                          )}
                          {preflightReport.counts.needsReview > 0 && (
                            <span className="pf-pill pf-review">{preflightReport.counts.needsReview} review</span>
                          )}
                          <span className="pf-pill pf-passed">{preflightReport.counts.passed} ok</span>
                        </span>
                      </button>

                      {preflightExpanded && (
                        <div className="preflight-checklist" data-testid="preflight-checklist">
                          {preflightReport.checks.map((chk) => {
                            const isOverriding = overrideEditorRuleId === chk.id;
                            const canOverride =
                              (chk.status === 'failed' || chk.status === 'advisory') &&
                              chk.category !== 'scope' &&
                              chk.category !== 'spotlight-identity';
                            return (
                              <div
                                key={chk.id}
                                className={`preflight-item pf-item-${chk.status}`}
                                data-testid={`preflight-check-${chk.id}`}
                              >
                                <div className="preflight-item-top">
                                  <span className="preflight-item-title">{chk.title}</span>
                                  <span className={`pf-pill pf-${chk.status === 'needs-review' ? 'review' : chk.status === 'working-master' ? 'working' : chk.status}`}>
                                    {preflightStatusLabel(chk.status)}
                                  </span>
                                </div>
                                <div className="preflight-item-metrics mono">
                                  Observed: {chk.observed} · Expected: {chk.expected}
                                  {chk.sourceId ? ` [${chk.sourceId}]` : ''}
                                </div>
                                <div className="preflight-item-msg">{chk.message}</div>
                                {chk.overridden && (
                                  <div className="preflight-override-tag">
                                    Local override{chk.overrideNote ? `: "${chk.overrideNote}"` : ''}
                                    <button
                                      type="button"
                                      className="export-mini-btn"
                                      style={{ marginLeft: 4 }}
                                      onClick={() => removeJournalRuleOverride(chk.id)}
                                    >
                                      Remove
                                    </button>
                                  </div>
                                )}
                                <div className="btn-row" style={{ marginTop: 3 }}>
                                  {chk.quickActions?.map((act) => (
                                    <button
                                      key={act.id}
                                      type="button"
                                      className="export-mini-btn"
                                      data-testid={`preflight-action-${act.id}`}
                                      onClick={() => runPreflightQuickAction(act.id)}
                                    >
                                      {act.label}
                                    </button>
                                  ))}
                                  {canOverride && !chk.overridden && (
                                    <button
                                      type="button"
                                      className="export-mini-btn"
                                      data-testid={`preflight-override-${chk.id}`}
                                      onClick={() => {
                                        setOverrideEditorRuleId(isOverriding ? null : chk.id);
                                        setOverrideNoteInput('');
                                      }}
                                    >
                                      Local override
                                    </button>
                                  )}
                                </div>
                                {isOverriding && (
                                  <div className="preflight-override-editor">
                                    <input
                                      type="text"
                                      className="input-text"
                                      style={{ height: 22, fontSize: 10 }}
                                      placeholder="Short note (e.g., editor acceptance letter)…"
                                      value={overrideNoteInput}
                                      onChange={(e) => setOverrideNoteInput(e.target.value)}
                                    />
                                    <button
                                      type="button"
                                      className="export-mini-btn"
                                      onClick={() => {
                                        setJournalRuleOverride({
                                          ruleId: chk.id,
                                          note: overrideNoteInput.trim() || 'Project-local override',
                                          waived: true,
                                        });
                                        setOverrideEditorRuleId(null);
                                        setOverrideNoteInput('');
                                      }}
                                    >
                                      Save
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {(overflowItems.length > 0 || viewState.expandLegendRows) && (
                    <div
                      className={overflowItems.length > 0 ? 'export-overflow-warn' : 'export-summary-row'}
                      data-testid="export-overflow-warning"
                      style={
                        overflowItems.length === 0
                          ? { paddingTop: 4, borderTop: '1px solid var(--border)' }
                          : undefined
                      }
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

              {structuredCaption && structuredCaption.omittedPrompts.length > 0 && (
                <div className="caption-omitted-note" data-testid="caption-omitted-prompts">
                  {structuredCaption.omittedPrompts.map((p, idx) => (
                    <div key={`${p.clauseId}-${idx}`}>
                      • <strong>{p.reason}:</strong> {p.suggestion}
                    </div>
                  ))}
                </div>
              )}

              <div className="export-actions-list">
                <button
                  type="button"
                  data-testid="btn-export-supplementary-atlas"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void exportSupplementaryAtlas();
                  }}
                  title="Generate a 100%-label Auto-Fit companion Supplementary Atlas PDF without changing your main figure dimensions"
                >
                  <span>Export Supplementary Atlas (100% labels)</span>
                  <span className="ext-tag">.pdf</span>
                </button>

                <button
                  type="button"
                  data-testid="btn-copy-caption"
                  onClick={() => void handleCopyCaption()}
                  title="Copy source-grounded clause-based figure caption reflecting the exact exported figure"
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    {captionCopied ? <Check size={12} color="var(--ok)" /> : <Copy size={12} color="var(--accent)" />}
                    <span>{captionCopied ? 'Copied Caption' : 'Copy Caption'}</span>
                  </span>
                  <span className="ext-tag">
                    {structuredCaption ? `${structuredCaption.wordCount}w` : 'methods'}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="btn-copy-alt-text"
                  onClick={() => void handleCopyAltText()}
                  title="Copy concise, purely visual alt-text description for journal accessibility"
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    {altCopied ? <Check size={12} color="var(--ok)" /> : <Copy size={12} color="var(--ink-secondary)" />}
                    <span>{altCopied ? 'Copied Alt Text' : 'Copy Alt Text'}</span>
                  </span>
                  <span className="ext-tag">a11y</span>
                </button>

                <button
                  data-testid="btn-export-svg"
                  onClick={() => {
                    setExportMenuOpen(false);
                    exportSvg();
                  }}
                >
                  <span>{isSeparateZip ? 'Separate Panels SVG (.zip)' : 'Layered Vector SVG'}</span>
                  <span className="ext-tag">{isSeparateZip ? '.zip' : '.svg'}</span>
                </button>
                <button
                  data-testid="btn-export-png"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void exportPng(300);
                  }}
                >
                  <span>{isSeparateZip ? 'Separate Panels PNG (300 DPI .zip)' : 'High-DPI PNG (300 DPI)'}</span>
                  <span className="ext-tag">{isSeparateZip ? '.zip' : '.png'}</span>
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
                <button
                  type="button"
                  data-testid="btn-export-style-template"
                  onClick={() => {
                    setExportMenuOpen(false);
                    saveStyleTemplateVphy();
                  }}
                  title="Save styling & journal rules only — strips all sequences, topology, and sample IDs"
                >
                  <span>Style Template Only</span>
                  <span className="ext-tag">.vphy</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
