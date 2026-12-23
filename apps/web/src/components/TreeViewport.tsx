import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize, MoveHorizontal, X, ArrowLeft, Eye, Layers, AlertTriangle } from 'lucide-react';
import {
  formatCompactRecombEventId,
  formatTipDisplayLabel,
  resolveNodeSupport,
  resolveRecombinationTaxonToCategory,
  supportTypeDisplayLabel,
  type ProofingMode,
} from '@viralphy/core';
import { PANEL_B_NODE_OFFSET, type BBox } from '@viralphy/scene-graph';
import {
  computeActualSizeCamera,
  computeFitCamera,
  computeFitWidthCamera,
  CVD_SVG_FE_MATRICES,
  PROOFING_MODE_LABELS,
  renderSceneToCanvas,
  SceneSpatialIndex,
  screenToScenePt,
  type SpatialHitItem,
  type ViewportCamera,
} from '@viralphy/renderer-canvas';
import { useWorkbenchStore } from '../store/workbenchStore.js';

interface TooltipState {
  x: number;
  y: number;
  lines: string[];
}

export const TreeViewport: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const spatialRef = useRef<SceneSpatialIndex>(new SceneSpatialIndex());
  const cameraRef = useRef<ViewportCamera>({ scale: 1, offsetX: 20, offsetY: 20 });
  const sizeRef = useRef<{ w: number; h: number }>({ w: 800, h: 600 });
  const dragStateRef = useRef<{
    mode: 'none' | 'pan' | 'brush';
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
    moved: boolean;
    brushStartPt: { xPt: number; yPt: number } | null;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
    moved: false,
    brushStartPt: null,
  });
  const brushRectRef = useRef<BBox | null>(null);
  const hoveredNodeRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const interactingRef = useRef(false);
  const manualCameraRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);

  const zoomLabelRef = useRef<HTMLSpanElement>(null);
  const [dragging, setDragging] = useState(false);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const updateZoomBadge = useCallback((scale: number) => {
    if (zoomLabelRef.current) {
      zoomLabelRef.current.textContent = `${Math.round((scale / (96 / 72)) * 100)}%`;
    }
  }, []);

  const scene = useWorkbenchStore((s) => s.scene);
  const tree = useWorkbenchStore((s) => s.tree);
  const sourceTree = useWorkbenchStore((s) => s.sourceTree);
  const metadata = useWorkbenchStore((s) => s.metadata);
  const alignment = useWorkbenchStore((s) => s.alignment);
  const features = useWorkbenchStore((s) => s.features);
  const recombination = useWorkbenchStore((s) => s.recombination);
  const parsimony = useWorkbenchStore((s) => s.parsimony);
  const fullTreeSnapshot = useWorkbenchStore((s) => s.fullTreeSnapshot);
  const scopedCounts = useWorkbenchStore((s) => s.scopedCounts);
  const searchMatches = useWorkbenchStore((s) => s.searchMatches);
  const clickMode = useWorkbenchStore((s) => s.clickMode);
  const viewportFitMode = useWorkbenchStore((s) => s.viewportFitMode);
  const proofingMode = useWorkbenchStore((s) => s.proofingMode);
  const insetSuggestionDismissed = useWorkbenchStore((s) => s.insetSuggestionDismissed);
  const viewState = useWorkbenchStore((s) => s.viewState);
  const tipLabelMode = viewState.tipLabelMode ?? 'auto';
  const toast = useWorkbenchStore((s) => s.toast);
  const cameraResetNonce = useWorkbenchStore((s) => s.cameraResetNonce);
  const setViewportFitMode = useWorkbenchStore((s) => s.setViewportFitMode);
  const setProofingMode = useWorkbenchStore((s) => s.setProofingMode);
  const dismissInsetSuggestion = useWorkbenchStore((s) => s.dismissInsetSuggestion);
  const enableOverviewInset = useWorkbenchStore((s) => s.enableOverviewInset);
  const exportTiff = useWorkbenchStore((s) => s.exportTiff);
  const updateViewState = useWorkbenchStore((s) => s.updateViewState);
  const selectNode = useWorkbenchStore((s) => s.selectNode);
  const clearSelections = useWorkbenchStore((s) => s.clearSelections);
  const returnToFullTree = useWorkbenchStore((s) => s.returnToFullTree);
  const runRerootAtBranch = useWorkbenchStore((s) => s.runRerootAtBranch);
  const toggleCollapseNode = useWorkbenchStore((s) => s.toggleCollapseNode);
  const setHighlightedTips = useWorkbenchStore((s) => s.setHighlightedTips);
  const zoomGenomeWindow = useWorkbenchStore((s) => s.zoomGenomeWindow);

  const tipIndexByName = useMemo(() => {
    const map = new Map<string, number>();
    if (!tree) return map;
    for (let i = 0; i < tree.nodeCount; i++) {
      if (tree.isTip[i] && tree.names[i]) {
        map.set(tree.names[i]!, i);
      }
    }
    return map;
  }, [tree]);

  const displayLabelByTipId = useMemo(() => {
    const map = new Map<string, string>();
    const fmt = viewState.tipLabelFormat ?? null;
    if (tree) {
      for (let u = 0; u < tree.nodeCount; u++) {
        if (!tree.isTip[u]) continue;
        const nm = tree.names[u];
        if (nm) map.set(nm, formatTipDisplayLabel(nm, fmt, metadata));
      }
    }
    if (metadata) {
      for (const rawTipId of Object.keys(metadata.rowsByTipName)) {
        if (!map.has(rawTipId)) {
          map.set(rawTipId, formatTipDisplayLabel(rawTipId, fmt, metadata));
        }
      }
    }
    return map;
  }, [tree, metadata, viewState.tipLabelFormat]);

  const resolveHitTreeNodeIndex = useCallback(
    (meta?: { readonly nodeIndex?: number; readonly tipName?: string; readonly panelId?: 'A' | 'B' }): number | undefined => {
      if (!meta || !tree) return undefined;
      if (meta.panelId === 'B' || (meta.nodeIndex !== undefined && meta.nodeIndex >= PANEL_B_NODE_OFFSET)) {
        if (meta.tipName) return tipIndexByName.get(meta.tipName);
        return undefined;
      }
      return meta.nodeIndex;
    },
    [tree, tipIndexByName]
  );

  const firstShapeEligibleCol = useMemo(() => {
    return (
      metadata?.columns.find(
        (c) => c.kind === 'categorical' && (c.uniqueValues?.length ?? 0) >= 2 && (c.uniqueValues?.length ?? 0) <= 6
      )?.name ?? null
    );
  }, [metadata]);

  const hasActiveSelections =
    viewState.selectedNodeId !== null ||
    viewState.highlightedTipIds.length > 0 ||
    searchMatches.length > 0;

  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const tipLabelModeRef = useRef(tipLabelMode);
  tipLabelModeRef.current = tipLabelMode;
  const fitModeRef = useRef(viewportFitMode);
  fitModeRef.current = viewportFitMode;

  const paintNow = useCallback(() => {
    const canvas = canvasRef.current;
    const sc = sceneRef.current;
    if (!canvas || !sc) return;
    const { w, h } = sizeRef.current;
    const isLarge = sc.stats.primitiveCount > 2000;
    const dpr = interactingRef.current && isLarge ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.max(1, Math.round(w * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    renderSceneToCanvas(ctx, sc, w, h, cameraRef.current, {
      dpr,
      showPageFrame: true,
      useBackingCache: isLarge && interactingRef.current,
      enableZoomRevealLabels: tipLabelModeRef.current === 'auto' && !sc.spotlightActive,
      hoveredNodeIndex: hoveredNodeRef.current,
      brushRectPt: brushRectRef.current,
    });
  }, []);

  const schedulePaint = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      paintNow();
    });
  }, [paintNow]);

  const markInteracting = useCallback(() => {
    interactingRef.current = true;
    manualCameraRef.current = true;
    if (fitModeRef.current !== 'custom') {
      setViewportFitMode('custom');
    }
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null;
      interactingRef.current = false;
      schedulePaint();
    }, 160);
  }, [schedulePaint, setViewportFitMode]);

  const applyFitPage = useCallback(() => {
    const sc = sceneRef.current;
    if (!sc) return;
    manualCameraRef.current = false;
    setViewportFitMode('fit-page');
    const { w, h } = sizeRef.current;
    const cam = computeFitCamera(sc, w, h, 24);
    cameraRef.current = cam;
    updateZoomBadge(cam.scale);
    schedulePaint();
  }, [schedulePaint, setViewportFitMode, updateZoomBadge]);

  const applyFitWidth = useCallback(() => {
    const sc = sceneRef.current;
    if (!sc) return;
    manualCameraRef.current = false;
    setViewportFitMode('fit-width');
    const { w } = sizeRef.current;
    const cam = computeFitWidthCamera(sc, w, 24);
    cameraRef.current = cam;
    updateZoomBadge(cam.scale);
    schedulePaint();
  }, [schedulePaint, setViewportFitMode, updateZoomBadge]);

  const applyActualSize = useCallback(() => {
    const sc = sceneRef.current;
    if (!sc) return;
    manualCameraRef.current = true;
    setViewportFitMode('actual-100');
    const { w, h } = sizeRef.current;
    const cam = computeActualSizeCamera(sc, w, h, 24);
    cameraRef.current = cam;
    updateZoomBadge(cam.scale);
    schedulePaint();
  }, [schedulePaint, setViewportFitMode, updateZoomBadge]);

  const applyAutoFit = useCallback(() => {
    const sc = sceneRef.current;
    if (!sc) return;
    // Automatically use top-anchored Fit Width when Auto-Fit Height produces a tall page (> 1.8x width)
    if (sc.heightPt > 1.8 * sc.widthPt) {
      applyFitWidth();
    } else {
      applyFitPage();
    }
  }, [applyFitPage, applyFitWidth]);

  // Rebuild rbush spatial index and repaint whenever SceneGraph changes
  useEffect(() => {
    if (!scene) return;
    spatialRef.current.rebuild(scene);
    schedulePaint();
  }, [scene, schedulePaint]);

  // Refit camera ONLY when a new tree/preset/Auto-Fit triggers cameraResetNonce (preserves zoom on metadata hot-reload!)
  useEffect(() => {
    if (!scene) return;
    applyAutoFit();
  }, [cameraResetNonce, applyAutoFit, scene !== null]);

  // ResizeObserver for crisp responsive viewport (auto-fits when bottom/side panels toggle unless user zoomed manually)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        sizeRef.current = { w: rect.width, h: rect.height };
        if (sceneRef.current && !manualCameraRef.current) {
          if (fitModeRef.current === 'fit-width') {
            applyFitWidth();
          } else {
            applyFitPage();
          }
        } else {
          schedulePaint();
        }
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    };
  }, [applyFitPage, applyFitWidth, schedulePaint]);

  // Design-tool wheel conventions:
  //   Wheel = vertical scroll (+ 2D trackpad deltaX)
  //   Shift + Wheel = horizontal scroll
  //   Cmd/Ctrl + Wheel (or trackpad pinch) = cursor-anchored zoom
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      markInteracting();
      const cam = cameraRef.current;

      if (e.ctrlKey || e.metaKey) {
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const clamped = Math.max(-120, Math.min(120, e.deltaY));
        const factor = clamped === 0 ? 1 : Math.pow(1.0018, -clamped);
        const nextScale = Math.max(0.25, Math.min(28, cam.scale * factor));
        const ratio = nextScale / cam.scale;
        cameraRef.current = {
          scale: nextScale,
          offsetX: mx - (mx - cam.offsetX) * ratio,
          offsetY: my - (my - cam.offsetY) * ratio,
        };
        updateZoomBadge(nextScale);
      } else if (e.shiftKey) {
        const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        cameraRef.current = {
          ...cam,
          offsetX: cam.offsetX - dx,
        };
      } else {
        cameraRef.current = {
          ...cam,
          offsetX: cam.offsetX - e.deltaX,
          offsetY: cam.offsetY - e.deltaY,
        };
      }
      schedulePaint();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [markInteracting, schedulePaint, updateZoomBadge]);

  const zoomBy = (factor: number) => {
    markInteracting();
    const { w, h } = sizeRef.current;
    const cx = w / 2;
    const cy = h / 2;
    const cam = cameraRef.current;
    const nextScale = Math.max(0.25, Math.min(28, cam.scale * factor));
    const ratio = nextScale / cam.scale;
    cameraRef.current = {
      scale: nextScale,
      offsetX: cx - (cx - cam.offsetX) * ratio,
      offsetY: cy - (cy - cam.offsetY) * ratio,
    };
    updateZoomBadge(nextScale);
    schedulePaint();
  };

  const describeHit = (hit: SpatialHitItem): string[] => {
    const meta = hit.node.meta;
    if (!meta) return [];
    const lines: string[] = [];
    if (meta.role === 'genome-orf') {
      const feat = features.find((f) => f.id === meta.featureId);
      lines.push(`ORF: ${String(meta.value ?? feat?.name ?? meta.featureId ?? '')}`);
      if (feat) {
        lines.push(`${feat.start.toLocaleString()}–${feat.end.toLocaleString()} bp (click to zoom)`);
      }
      return lines;
    }
    if (meta.role === 'mutation-pill' || meta.role === 'lollipop-dot' || meta.role === 'lollipop-stem' || meta.role === 'lollipop-label') {
      lines.push(`Mutation: ${String(meta.value ?? '')}`);
      const siteUnit = alignment?.alphabet === 'aa' ? 'aa' : 'bp';
      if (meta.genomeSite) lines.push(`${alignment?.alphabet === 'aa' ? 'Alignment site' : 'Genome site'}: ${meta.genomeSite.toLocaleString()} ${siteUnit}`);
      if (meta.nodeIndex !== undefined) lines.push(`Branch #${meta.nodeIndex} (click to inspect)`);
      return lines;
    }
    if (meta.role === 'recomb-bar') {
      const recIdx =
        meta.recombIndex !== undefined &&
        meta.recombIndex >= 0 &&
        meta.recombIndex < recombination.length
          ? meta.recombIndex
          : meta.featureId
            ? recombination.findIndex((r) => r.id === meta.featureId)
            : -1;
      const rec = recIdx >= 0 ? recombination[recIdx] : undefined;
      if (!rec) {
        lines.push(`Recombination: ${String(meta.value ?? meta.featureId ?? '')}`);
        if (meta.genomeSite) {
          lines.push(`Breakpoint: ${meta.genomeSite.toLocaleString()} bp`);
        }
        return lines;
      }

      const compactId = formatCompactRecombEventId(rec, recIdx);
      const idPart =
        compactId !== rec.id ? `Event ${compactId} (${rec.id})` : `Event ${rec.id}`;
      const methodPart = rec.method ? ` · ${rec.method}` : '';
      const pvalPart =
        rec.pValue !== undefined
          ? ` · p = ${rec.pValue < 1e-3 ? rec.pValue.toExponential(1) : rec.pValue.toPrecision(3)}`
          : '';
      lines.push(`${idPart}${methodPart}${pvalPart}`);

      const spanBp = Math.max(1, rec.end - rec.start + 1);
      const spanStr = spanBp >= 1000 ? `${(spanBp / 1000).toFixed(1)} kb` : `${spanBp} bp`;
      const hitOrfs = features
        .filter((f) => f.start <= rec.end && f.end >= rec.start)
        .map((f) => f.name);
      const orfSummary =
        hitOrfs.length > 5
          ? `${hitOrfs.slice(0, 5).join(', ')} +${hitOrfs.length - 5}`
          : hitOrfs.join(', ');
      lines.push(
        `Region: ${rec.start.toLocaleString()}–${rec.end.toLocaleString()} bp (${spanStr})${orfSummary ? ` · ${orfSummary}` : ''}`
      );

      if (meta.genomeSite) {
        const bpLabel =
          meta.recombEndKind === 'point'
            ? 'Breakpoint'
            : `${meta.recombEndKind ?? ''} breakpoint`.trim();
        lines.push(`${bpLabel}: ${meta.genomeSite.toLocaleString()} bp`);
      }

      const activeColorCol =
        scene?.recombinationColorSummary?.resolvedColumn ??
        viewState.recombinationColorColumn ??
        viewState.colorBranchesBy ??
        viewState.tipNodeColorBy ??
        null;
      const lookupCtx = {
        tree,
        metadata,
        column: activeColorCol,
        displayLabelByTipId,
      };

      if (rec.recombinant) {
        const res = resolveRecombinationTaxonToCategory(rec.recombinant, lookupCtx);
        const notes: string[] = [];
        if (res.matchedTipDisplay && res.matchedTipDisplay !== rec.recombinant) {
          notes.push(`tip ${res.matchedTipDisplay}`);
        }
        if (res.category && activeColorCol) {
          notes.push(`${activeColorCol}: ${res.category}`);
        }
        lines.push(`Recombinant: ${rec.recombinant}${notes.length > 0 ? ` (${notes.join(' · ')})` : ''}`);
      }
      if (rec.minorParent) {
        const res = resolveRecombinationTaxonToCategory(rec.minorParent, lookupCtx);
        const suffix = res.detail && res.detail !== rec.minorParent ? ` (${res.detail})` : '';
        lines.push(`Donor (minor): ${rec.minorParent}${suffix}`);
      }
      if (rec.majorParent) {
        const res = resolveRecombinationTaxonToCategory(rec.majorParent, lookupCtx);
        const suffix = res.detail && res.detail !== rec.majorParent ? ` (${res.detail})` : '';
        lines.push(`Major parent: ${rec.majorParent}${suffix}`);
      }
      if (rec.affectedTips && rec.affectedTips.length > 0) {
        const preview =
          rec.affectedTips.length > 3
            ? `${rec.affectedTips.slice(0, 3).join(', ')} +${rec.affectedTips.length - 3}`
            : rec.affectedTips.join(', ');
        lines.push(`Affected tips (${rec.affectedTips.length}): ${preview}`);
      }
      if (
        rec.label &&
        rec.label.trim() &&
        rec.label.trim() !== rec.id &&
        rec.label.trim() !== rec.recombinant
      ) {
        lines.push(`Note: ${rec.label.trim()}`);
      }
      return lines;
    }
    if (meta.tipName) {
      lines.push(meta.tipName);
    } else if (meta.nodeIndex !== undefined && tree) {
      const customLbl = viewState.customCladeLabels?.[meta.nodeIndex]?.trim();
      lines.push(
        tree.isTip[meta.nodeIndex]
          ? tree.names[meta.nodeIndex] || `Tip #${meta.nodeIndex}`
          : customLbl || `Internal Node #${meta.nodeIndex}`
      );
    }
    if (meta.column) {
      lines.push(`${meta.column}: ${meta.value ?? 'NA'}`);
    }
    if (meta.nodeIndex !== undefined && tree) {
      const ann = tree.annotations[meta.nodeIndex];
      if (!tree.isTip[meta.nodeIndex]) {
        const sup = resolveNodeSupport(tree, meta.nodeIndex, viewState.supportType, viewState.supportScale);
        if (sup.type === 'node-id' && sup.rawLabel) {
          lines.push(`Node ID: ${sup.rawLabel}`);
        } else if (sup.numericValue !== null && sup.displayDetail) {
          lines.push(`${supportTypeDisplayLabel(sup.type)}: ${sup.displayDetail}`);
        } else if (sup.isNonNumericId) {
          lines.push(`Node ID: ${sup.rawLabel}`);
        }
      }
      if (ann?.height95Hpd) {
        lines.push(`95% HPD height: [${ann.height95Hpd[0].toFixed(3)}, ${ann.height95Hpd[1].toFixed(3)}]`);
      }
      const muts = parsimony?.branchMutations[meta.nodeIndex];
      if (muts && muts.length > 0) {
        lines.push(`Branch mutations: ${muts.length} (click to inspect)`);
      }
    }
    return lines;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const pt = screenToScenePt(x, y, cameraRef.current);

    if (e.shiftKey) {
      dragStateRef.current = {
        mode: 'brush',
        startX: x,
        startY: y,
        origOffsetX: cameraRef.current.offsetX,
        origOffsetY: cameraRef.current.offsetY,
        moved: false,
        brushStartPt: pt,
      };
    } else {
      dragStateRef.current = {
        mode: 'pan',
        startX: x,
        startY: y,
        origOffsetX: cameraRef.current.offsetX,
        origOffsetY: cameraRef.current.offsetY,
        moved: false,
        brushStartPt: null,
      };
    }
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const ds = dragStateRef.current;

    if (ds.mode === 'pan') {
      markInteracting();
      const dx = x - ds.startX;
      const dy = y - ds.startY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) ds.moved = true;
      cameraRef.current = {
        ...cameraRef.current,
        offsetX: ds.origOffsetX + dx,
        offsetY: ds.origOffsetY + dy,
      };
      setTooltip(null);
      schedulePaint();
      return;
    }

    if (ds.mode === 'brush' && ds.brushStartPt) {
      ds.moved = true;
      const curPt = screenToScenePt(x, y, cameraRef.current);
      brushRectRef.current = {
        minX: Math.min(ds.brushStartPt.xPt, curPt.xPt),
        minY: Math.min(ds.brushStartPt.yPt, curPt.yPt),
        maxX: Math.max(ds.brushStartPt.xPt, curPt.xPt),
        maxY: Math.max(ds.brushStartPt.yPt, curPt.yPt),
      };
      schedulePaint();
      return;
    }

    // Idle hover hit-test via rbush
    const { xPt, yPt } = screenToScenePt(x, y, cameraRef.current);
    const tol = Math.max(1.5, 4 / cameraRef.current.scale);
    const hit = spatialRef.current.hitTestPoint(xPt, yPt, tol);
    const nextHover = hit?.node.meta?.nodeIndex ?? null;
    if (nextHover !== hoveredNodeRef.current) {
      hoveredNodeRef.current = nextHover;
      schedulePaint();
    }
    if (hit) {
      const lines = describeHit(hit);
      if (lines.length > 0) {
        const estH = Math.min(240, lines.length * 16 + 18);
        const clampedX = Math.max(8, Math.min(rect.width - 332, x + 12));
        const clampedY = Math.max(8, Math.min(rect.height - estH - 8, y - 10));
        setTooltip({ x: clampedX, y: clampedY, lines });
        return;
      }
    }
    setTooltip(null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ds = dragStateRef.current;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (ds.mode === 'brush' && brushRectRef.current) {
      const hits = spatialRef.current.searchBox(brushRectRef.current);
      const tipIds = new Set<number>();
      for (const h of hits) {
        const nid = resolveHitTreeNodeIndex(h.node.meta);
        if (nid !== undefined && tree?.isTip[nid]) tipIds.add(nid);
      }
      setHighlightedTips(Array.from(tipIds));
      brushRectRef.current = null;
      schedulePaint();
    } else if (ds.mode === 'pan' && !ds.moved) {
      // Crisp click interaction (including direct GFF3 ORF click-to-zoom & background clear!)
      const { xPt, yPt } = screenToScenePt(x, y, cameraRef.current);
      const tol = Math.max(2, 5 / cameraRef.current.scale);
      const hit = spatialRef.current.hitTestPoint(xPt, yPt, tol);
      if (hit?.node.meta?.role === 'genome-orf' && hit.node.meta.featureId) {
        const feat = features.find((f) => f.id === hit.node.meta?.featureId);
        if (feat) {
          zoomGenomeWindow([feat.start, feat.end]);
        }
      } else {
        const nid = resolveHitTreeNodeIndex(hit?.node.meta);
        if (nid !== undefined) {
          if (clickMode === 'reroot' && tree && nid !== tree.rootIndex) {
            void runRerootAtBranch(nid, 0.5);
          } else {
            selectNode(nid, true);
          }
        } else {
          clearSelections();
        }
      }
    }

    dragStateRef.current.mode = 'none';
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const { xPt, yPt } = screenToScenePt(e.clientX - rect.left, e.clientY - rect.top, cameraRef.current);
    const hit = spatialRef.current.hitTestPoint(xPt, yPt, Math.max(2.5, 6 / cameraRef.current.scale));
    const nid = resolveHitTreeNodeIndex(hit?.node.meta);
    if (nid !== undefined && tree && !tree.isTip[nid]) {
      toggleCollapseNode(nid);
    }
  };

  const showInsetSuggestion = Boolean(
    scene?.insetSuggestion?.suggested && !scene.multiPanel && !insetSuggestionDismissed
  );

  return (
    <div ref={containerRef} className="viewport-container">
      {/* Zero-egress inline linear-RGB SVG colour-vision & greyscale proofing filters */}
      <svg
        aria-hidden="true"
        style={{ position: 'absolute', width: 0, height: 0, pointerEvents: 'none', overflow: 'hidden' }}
      >
        <defs>
          {(Object.entries(CVD_SVG_FE_MATRICES) as Array<[Exclude<ProofingMode, 'normal'>, string]>).map(
            ([modeKey, values]) => (
              <filter
                key={modeKey}
                id={`viralphy-proofing-${modeKey}`}
                colorInterpolationFilters="linearRGB"
              >
                <feColorMatrix type="matrix" values={values} />
              </filter>
            )
          )}
        </defs>
      </svg>

      <canvas
        ref={canvasRef}
        id="tree-canvas"
        data-testid="tree-canvas"
        className={`viewport-canvas ${dragging ? 'dragging' : ''} ${clickMode === 'reroot' ? 'reroot-mode' : ''}`}
        style={proofingMode !== 'normal' ? { filter: `url(#viralphy-proofing-${proofingMode})` } : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setTooltip(null);
          if (hoveredNodeRef.current !== null) {
            hoveredNodeRef.current = null;
            schedulePaint();
          }
        }}
        onDoubleClick={handleDoubleClick}
      />

      {/* Active Colour-Vision / Greyscale Proofing Banner (preview-only notice + quick actions) */}
      {proofingMode !== 'normal' && (
        <div className="floating-proofing-banner" data-testid="proofing-active-banner" role="status">
          <Eye size={12} />
          <span>
            <strong>Proofing: {PROOFING_MODE_LABELS[proofingMode]}</strong> · preview only (exports keep original colours)
          </span>
          <button
            type="button"
            className="btn-proofing-action"
            data-testid="btn-proofing-greyscale-tiff"
            onClick={() => void exportTiff({ colorMode: 'greyscale' })}
            title="Export a true 8-bit Greyscale LZW TIFF directly"
          >
            8-bit Greyscale TIFF
          </button>
          {firstShapeEligibleCol && !viewState.tipNodeShapeBy && (
            <button
              type="button"
              className="btn-proofing-action"
              data-testid="btn-proofing-enable-shapes"
              onClick={() => updateViewState({ tipNodeShapeBy: firstShapeEligibleCol })}
              title={`Add secondary tip marker shapes using "${firstShapeEligibleCol}" so categories stay separable`}
            >
              Add Tip Shapes
            </button>
          )}
          <button
            type="button"
            className="btn-proofing-exit"
            data-testid="btn-proofing-exit"
            onClick={() => setProofingMode('normal')}
            aria-label="Exit proofing mode"
          >
            Normal <X size={11} />
          </button>
        </div>
      )}

      {/* Non-intrusive Automatic Overview + Inset Design Helper Pill */}
      {showInsetSuggestion && (
        <div className="floating-inset-suggestion" data-testid="inset-suggestion-pill" role="status">
          <Layers size={12} color="#0072B2" />
          <span>Dense focal cluster — try Overview + Inset (Panel A + B)</span>
          <button
            type="button"
            className="btn-inset-accept"
            data-testid="btn-accept-inset-suggestion"
            onClick={() => enableOverviewInset()}
          >
            Compose A + B
          </button>
          <button
            type="button"
            className="btn-inset-dismiss"
            data-testid="btn-dismiss-inset-suggestion"
            onClick={dismissInsetSuggestion}
            aria-label="Dismiss Overview + Inset suggestion"
          >
            <X size={11} />
          </button>
        </div>
      )}

      {(() => {
        const isCropped = Boolean(
          fullTreeSnapshot !== null || (sourceTree && tree && sourceTree.tipCount > tree.tipCount)
        );
        const refTipExcluded = Boolean(
          viewState.referenceTipName &&
            tree &&
            !tree.tipIndices.some((id) => tree.names[id] === viewState.referenceTipName)
        );
        const showAncestralWarn = Boolean((isCropped && parsimony) || refTipExcluded);
        if (!fullTreeSnapshot && !showAncestralWarn) return null;
        return (
          <div className="floating-subtree-banner" data-testid="subtree-banner" role="status">
            {fullTreeSnapshot && tree ? (
              <span>
                Subtree: <strong className="mono">{scopedCounts.active.totalTips.toLocaleString()}</strong> /{' '}
                <span className="mono">{scopedCounts.source.totalTips.toLocaleString()}</span> tips
              </span>
            ) : (
              <span>
                Pruned: <strong className="mono">{scopedCounts.active.totalTips.toLocaleString()}</strong> /{' '}
                <span className="mono">{scopedCounts.source.totalTips.toLocaleString()}</span> tips
              </span>
            )}
            {showAncestralWarn && (
              <span
                data-testid="crop-ancestral-warning"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  padding: '1px 6px',
                  borderRadius: 4,
                  background: '#FEF3C7',
                  color: '#92400E',
                  border: '1px solid #F59E0B',
                  fontSize: 10.5,
                  fontWeight: 500,
                }}
                title="Reconstructed parsimony mutations are polarized relative to the cropped subtree root; excluded outgroups no longer inform basal ancestral states."
              >
                <AlertTriangle size={11} />
                {refTipExcluded
                  ? `Ancestral root cropped · ref '${viewState.referenceTipName}' excluded`
                  : 'Ancestral states polarized to cropped root (outgroups excluded)'}
              </span>
            )}
            {fullTreeSnapshot && (
              <button
                type="button"
                className="btn-return-full"
                data-testid="btn-return-full-tree"
                onClick={() => void returnToFullTree()}
                title="Restore the full phylogeny with previous collapses, clade labels, and mutation pins"
              >
                <ArrowLeft size={11} />
                Return to Full Tree
              </button>
            )}
          </div>
        );
      })()}

      {hasActiveSelections && (
        <button
          type="button"
          className="floating-clear-pill"
          data-testid="btn-clear-selection"
          onClick={clearSelections}
          title="Clear active branch inspection, search highlights, and Temporal brush (Esc)"
        >
          <span>Clear selection</span>
          <X size={12} />
        </button>
      )}

      {toast && (
        <div className="toast-banner" role="status" data-testid="toast-banner">
          {toast}
        </div>
      )}

      {tooltip && (
        <div
          className="hover-tooltip"
          data-testid="hover-tooltip"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          {tooltip.lines.map((line, i) => (
            <div key={i} style={{ fontWeight: i === 0 ? 700 : 400 }}>
              {line}
            </div>
          ))}
        </div>
      )}

      <div className="viewport-controls">
        <button className="btn btn-xs" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out">
          <ZoomOut size={12} />
        </button>
        <span ref={zoomLabelRef} className="mono" style={{ minWidth: 38, textAlign: 'center' }}>
          100%
        </span>
        <button className="btn btn-xs" onClick={() => zoomBy(1.25)} aria-label="Zoom in">
          <ZoomIn size={12} />
        </button>
        <button
          data-testid="btn-fit-page"
          className={`btn btn-xs ${viewportFitMode === 'fit-page' ? 'btn-toggle active' : ''}`}
          onClick={applyFitPage}
          title="Fit full export page inside viewport"
        >
          <Maximize size={11} /> Fit Page
        </button>
        <button
          data-testid="btn-fit-width"
          className={`btn btn-xs ${viewportFitMode === 'fit-width' ? 'btn-toggle active' : ''}`}
          onClick={applyFitWidth}
          title="Fit page width anchored at top (ideal for tall Auto-Fit Height trees)"
        >
          <MoveHorizontal size={11} /> Fit Width
        </button>
        <button
          data-testid="btn-zoom-100"
          className={`btn btn-xs ${viewportFitMode === 'actual-100' ? 'btn-toggle active' : ''}`}
          onClick={applyActualSize}
          title="Actual physical print size (100%)"
        >
          100%
        </button>
        <span className="viewport-divider" aria-hidden="true" />
        <label className="viewport-proofing-select-wrap" title="Non-destructive Colour-Vision / Greyscale Proofing (preview only)">
          <Eye size={11} color={proofingMode === 'normal' ? 'var(--ink-muted)' : 'var(--accent)'} />
          <select
            data-testid="select-proofing-mode"
            className="select-compact"
            aria-label="Colour-vision and greyscale view proofing"
            style={{ height: 22, fontSize: 10.5, maxWidth: 112 }}
            value={proofingMode}
            onChange={(e) => setProofingMode(e.target.value as ProofingMode)}
          >
            <option value="normal">Proof: Normal</option>
            <option value="greyscale">Greyscale</option>
            <option value="deuteranopia">Deuteranopia</option>
            <option value="protanopia">Protanopia</option>
            <option value="tritanopia">Tritanopia</option>
          </select>
        </label>
      </div>

      {scene && (
        <div className="viewport-meta-pill" data-testid="viewport-meta-pill">
          <span>
            {scene.widthMm.toFixed(1).replace(/\.0$/, '')} × {scene.heightMm.toFixed(1).replace(/\.0$/, '')} mm ({scene.widthPt.toFixed(1)} × {scene.heightPt.toFixed(1)} pt)
          </span>
          <span data-testid="viewport-label-readout">
            {scene.multiPanel
              ? `Panel ${scene.multiPanel.panelA.label} (${scene.multiPanel.panelA.tipCount} tips) + Panel ${scene.multiPanel.panelB.label} (${scene.multiPanel.panelB.tipCount}-tip inset)${scene.multiPanel.hasIndependentScaleBars ? ' · dual scales' : ''}`
              : scene.resolvedTipLabelMode === 'clade-brackets' && scene.bracketSummary
                ? scene.bracketSummary.captionText
                : scene.resolvedTipLabelMode === 'focal'
                  ? `${scopedCounts.rendered.visibleLabels}/${scopedCounts.rendered.totalFocalCandidates} focal callouts`
                  : scene.resolvedTipLabelMode === 'off'
                    ? 'labels off'
                    : scopedCounts.rendered.collapsedCladeUnits > 0
                      ? `${scopedCounts.rendered.visibleTips} visible tips + ${scopedCounts.rendered.collapsedCladeUnits} collapsed (${scopedCounts.rendered.collapsedUnderlyingTips} tips) · ${scopedCounts.rendered.visibleLabels} labels`
                      : `${scopedCounts.rendered.visibleLabels}/${scopedCounts.rendered.visibleGraphicalUnits} labels shown`}
            {scene.circularRingCount > 0 ? ` · ${scene.circularRingCount} ring${scene.circularRingCount === 1 ? '' : 's'}` : ''}
          </span>
          <span>Scroll pan · Ctrl+Wheel zoom · Shift+Drag brush</span>
        </div>
      )}
    </div>
  );
};
