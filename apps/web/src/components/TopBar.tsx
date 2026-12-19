import React, { useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  GitBranch,
  Activity,
  Dna,
  ChevronDown,
  ShieldCheck,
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
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const tree = useWorkbenchStore((s) => s.tree);
  const busy = useWorkbenchStore((s) => s.busy);
  const viewState = useWorkbenchStore((s) => s.viewState);
  const ingestFiles = useWorkbenchStore((s) => s.ingestFiles);
  const setLayoutMode = useWorkbenchStore((s) => s.setLayoutMode);
  const setJournalPreset = useWorkbenchStore((s) => s.setJournalPreset);
  const updateViewState = useWorkbenchStore((s) => s.updateViewState);
  const exportPdf = useWorkbenchStore((s) => s.exportPdf);
  const exportSvg = useWorkbenchStore((s) => s.exportSvg);
  const exportPng = useWorkbenchStore((s) => s.exportPng);
  const exportTreeFile = useWorkbenchStore((s) => s.exportTreeFile);
  const saveSessionVphy = useWorkbenchStore((s) => s.saveSessionVphy);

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
          {LAYOUT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              id={`layout-${opt.id}`}
              data-testid={`layout-${opt.id}`}
              className={viewState.layoutMode === opt.id ? 'active' : ''}
              onClick={() => setLayoutMode(opt.id)}
              disabled={!tree}
            >
              {opt.label}
            </button>
          ))}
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

        <div className="export-menu-wrap">
          <button
            id="btn-export-pdf"
            data-testid="btn-export-pdf"
            className="btn btn-primary"
            onClick={() => exportPdf()}
            disabled={!tree || busy}
            title="Export true editable vector PDF with embedded TrueType Liberation Sans"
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
            aria-label="More export formats"
          >
            <ChevronDown size={13} />
          </button>

          {exportMenuOpen && (
            <div className="export-dropdown" onMouseLeave={() => setExportMenuOpen(false)}>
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
              <button
                data-testid="btn-save-vphy"
                onClick={() => {
                  setExportMenuOpen(false);
                  saveSessionVphy(true);
                }}
              >
                <span>Save Portable Session</span>
                <span className="ext-tag">.vphy</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
