import React, { useEffect, useState } from 'react';
import { registerBrowserFonts } from '@viralphy/scene-graph';
import { useWorkbenchStore } from './store/workbenchStore.js';
import { TopBar } from './components/TopBar.js';
import { LeftSidebar } from './components/LeftSidebar.js';
import { TreeViewport } from './components/TreeViewport.js';
import { TempEstPanel } from './components/TempEstPanel.js';
import { CladeInspector } from './components/CladeInspector.js';
import { DropOverlay } from './components/DropOverlay.js';

export const App: React.FC = () => {
  const [dragActive, setDragActive] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);

  const busy = useWorkbenchStore((s) => s.busy);
  const error = useWorkbenchStore((s) => s.error);
  const loadDemo = useWorkbenchStore((s) => s.loadDemo);
  const ingestFiles = useWorkbenchStore((s) => s.ingestFiles);
  const clearError = useWorkbenchStore((s) => s.clearError);
  const clearSelections = useWorkbenchStore((s) => s.clearSelections);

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
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button className="btn btn-xs" onClick={clearError}>
            Dismiss
          </button>
        </div>
      )}

      <main className="workbench-body">
        <LeftSidebar />
        <div className="center-column">
          <TreeViewport />
          <TempEstPanel />
        </div>
        <CladeInspector />
      </main>

      <DropOverlay visible={dragActive} />
    </div>
  );
};
