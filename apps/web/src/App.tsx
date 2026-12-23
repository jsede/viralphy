import React, { useEffect, useMemo, useState } from 'react';
import { registerBrowserFonts } from '@viralphy/scene-graph';
import { JOURNAL_REGISTRY_REVISION } from '@viralphy/core';
import { useWorkbenchStore } from './store/workbenchStore.js';
import { TopBar } from './components/TopBar.js';
import { LeftSidebar } from './components/LeftSidebar.js';
import { TreeViewport } from './components/TreeViewport.js';
import { TemporalPanel } from './components/TemporalPanel.js';
import { CladeInspector } from './components/CladeInspector.js';
import { DropOverlay } from './components/DropOverlay.js';

export const App: React.FC = () => {
  const [dragActive, setDragActive] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);
  const [showJournalDiff, setShowJournalDiff] = useState(false);

  const busy = useWorkbenchStore((s) => s.busy);
  const error = useWorkbenchStore((s) => s.error);
  const vphyRestoreWarnings = useWorkbenchStore((s) => s.vphyRestoreWarnings);
  const savedSessionJournalMeta = useWorkbenchStore((s) => s.savedSessionJournalMeta);
  const loadDemo = useWorkbenchStore((s) => s.loadDemo);
  const ingestFiles = useWorkbenchStore((s) => s.ingestFiles);
  const clearError = useWorkbenchStore((s) => s.clearError);
  const dismissVphyWarnings = useWorkbenchStore((s) => s.dismissVphyWarnings);
  const getSavedJournalDiffs = useWorkbenchStore((s) => s.getSavedJournalDiffs);
  const updateSavedJournalRulesToLatest = useWorkbenchStore((s) => s.updateSavedJournalRulesToLatest);
  const clearSelections = useWorkbenchStore((s) => s.clearSelections);

  const savedJournalDiffs = useMemo(
    () => (showJournalDiff && savedSessionJournalMeta ? getSavedJournalDiffs() : []),
    [showJournalDiff, savedSessionJournalMeta, getSavedJournalDiffs]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        clearSelections();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearSelections]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await registerBrowserFonts();
      } catch {
        // Fallback safely in restricted environments
      }
      if (!cancelled) {
        setFontsReady(true);
        await loadDemo('outbreak-beast');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadDemo]);

  useEffect(() => {
    let dragCounter = 0;

    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      dragCounter++;
      setDragActive(true);
    };
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) setDragActive(false);
    };
    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      dragCounter = 0;
      setDragActive(false);
      const dt = e.dataTransfer;
      if (!dt || !dt.files || dt.files.length === 0) return;
      const loaded: Array<{ name: string; text: string }> = [];
      for (let i = 0; i < dt.files.length; i++) {
        const f = dt.files[i]!;
        loaded.push({ name: f.name, text: await f.text() });
      }
      await ingestFiles(loaded);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [ingestFiles]);

  return (
    <div className="workbench-root" data-fonts-ready={fontsReady ? 'true' : 'false'}>
      <TopBar />
      {busy && <div className="busy-bar" aria-label="Computing in local Web Worker" />}
      {error && (
        <div className="error-banner" role="alert" data-testid="error-banner">
          <span>{error}</span>
          <button className="btn btn-xs" onClick={clearError}>
            Dismiss
          </button>
        </div>
      )}

      {vphyRestoreWarnings.length > 0 && (
        <div className="warn-banner" role="status" data-testid="vphy-restore-warnings-banner">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <strong>Session restored with unresolved items:</strong>
            <ul style={{ margin: 0, paddingLeft: 16 }}>
              {vphyRestoreWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
          <button className="btn btn-xs" onClick={dismissVphyWarnings}>
            Dismiss
          </button>
        </div>
      )}

      {savedSessionJournalMeta && (
        <div className="info-banner" role="status" data-testid="journal-revision-banner">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span>
              Session uses saved journal rules (<code className="mono">{savedSessionJournalMeta.revision}</code>;
              current registry is <code className="mono">{JOURNAL_REGISTRY_REVISION}</code>).
            </span>
            {showJournalDiff && (
              <div className="mono" style={{ fontSize: 10.5 }} data-testid="journal-revision-diffs">
                {savedJournalDiffs.length === 0
                  ? 'No rule thresholds changed for this profile between revisions.'
                  : savedJournalDiffs.map((d) => (
                      <div key={d.field}>
                        {d.field}: {d.savedValue} → {d.latestValue}
                      </div>
                    ))}
              </div>
            )}
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-xs"
              data-testid="btn-compare-journal-rules"
              onClick={() => setShowJournalDiff((v) => !v)}
            >
              {showJournalDiff ? 'Hide diff' : 'Compare rules'}
            </button>
            <button
              type="button"
              className="btn btn-xs btn-primary"
              data-testid="btn-update-journal-rules"
              onClick={() => {
                setShowJournalDiff(false);
                updateSavedJournalRulesToLatest();
              }}
            >
              Update to latest journal rules
            </button>
          </div>
        </div>
      )}

      <main className="workbench-body">
        <LeftSidebar />
        <div className="center-column">
          <TreeViewport />
          <TemporalPanel />
        </div>
        <CladeInspector />
      </main>

      <DropOverlay visible={dragActive} />
    </div>
  );
};
