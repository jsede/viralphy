/**
 * 60fps HiDPI HTML5 Canvas 2D renderer consuming the frozen SceneGraph IR.
 * Uses style-batched Line/Rect paths + viewport frustum culling so 5,000-tip trees pan/zoom
 * well within the 16.7 ms frame budget while preserving sub-pixel Liberation Sans parity with PDFKit.
 */

import type {
  BBox,
  SceneCircle,
  SceneGraph,
  SceneLine,
  SceneNode,
  ScenePath,
  SceneRect,
  SceneText,
} from '@viralphy/scene-graph';

export interface ViewportCamera {
  /** Scale multiplier from print points (pt) to CSS pixels (px) */
  readonly scale: number;
  /** Horizontal offset of page origin (0,0) in CSS pixels */
  readonly offsetX: number;
  /** Vertical offset of page origin (0,0) in CSS pixels */
  readonly offsetY: number;
}

export interface CanvasRenderOptions {
  /** Device pixel ratio for HiDPI sharpness */
  readonly dpr?: number;
  /** Draw subtle paper drop shadow / desk surround (set false for exact page export / SSIM capture) */
  readonly showPageFrame?: boolean;
  /** Optional hovered node index to outline */
  readonly hoveredNodeIndex?: number | null;
  /** Optional active brush selection rectangle in print-pt coordinates */
  readonly brushRectPt?: BBox | null;
  /**
   * When true (interactive pan/zoom), use an immutable HiDPI backing canvas cached per SceneGraph
   * for sub-2ms 60fps pan/zoom on 5,000+ tip / 30,000+ track-cell figures.
   */
  readonly useBackingCache?: boolean;
  /**
   * Interactive viewport only: dynamically fade in local tip labels when zoomed in
   * far enough that on-screen row spacing >= 7 px (never alters fixed-page exports).
   */
  readonly enableZoomRevealLabels?: boolean;
}

interface BackingCacheEntry {
  readonly canvas: HTMLCanvasElement;
  readonly scale: number;
}

const sceneBackingCache = new WeakMap<SceneGraph, BackingCacheEntry>();

function getOrBuildBackingCache(scene: SceneGraph): BackingCacheEntry | null {
  if (typeof document === 'undefined') return null;
  const existing = sceneBackingCache.get(scene);
  if (existing) return existing;

  // Render immutable SceneGraph once at crisp resolution (capped at 1400 px for fast blitting)
  const targetMaxDim = 1400;
  const maxPt = Math.max(scene.widthPt, scene.heightPt, 1);
  const scale = Math.max(1.2, Math.min(2.5, targetMaxDim / maxPt));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(scene.widthPt * scale));
  canvas.height = Math.max(1, Math.round(scene.heightPt * scale));
  const cctx = canvas.getContext('2d');
  if (!cctx) return null;

  renderSceneDirectVector(cctx, scene, canvas.width, canvas.height, { scale, offsetX: 0, offsetY: 0 }, 1, false);
  const entry: BackingCacheEntry = { canvas, scale };
  sceneBackingCache.set(scene, entry);
  return entry;
}

function intersectsViewport(b: BBox, viewMinX: number, viewMinY: number, viewMaxX: number, viewMaxY: number): boolean {
  return b.maxX >= viewMinX && b.minX <= viewMaxX && b.maxY >= viewMinY && b.minY <= viewMaxY;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rRaw: number
): void {
  const r = Math.min(rRaw, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function computeFitCamera(
  scene: SceneGraph,
  viewportWidthPx: number,
  viewportHeightPx: number,
  paddingPx = 24
): ViewportCamera {
  const availW = Math.max(40, viewportWidthPx - paddingPx * 2);
  const availH = Math.max(40, viewportHeightPx - paddingPx * 2);
  const scale = Math.min(availW / scene.widthPt, availH / scene.heightPt);
  const offsetX = (viewportWidthPx - scene.widthPt * scale) / 2;
  const offsetY = (viewportHeightPx - scene.heightPt * scale) / 2;
  return { scale, offsetX, offsetY };
}

/**
 * Fit-Width viewport camera anchored cleanly to the top of the page for smooth vertical scrolling
 * on tall Auto-Fit Height pages without modifying exported page dimensions.
 */
export function computeFitWidthCamera(
  scene: SceneGraph,
  viewportWidthPx: number,
  viewportHeightPx: number,
  paddingPx = 24
): ViewportCamera {
  const availW = Math.max(40, viewportWidthPx - paddingPx * 2);
  const scale = Math.max(0.25, Math.min(28, availW / Math.max(1, scene.widthPt)));
  const scaledH = scene.heightPt * scale;
  const offsetX = (viewportWidthPx - scene.widthPt * scale) / 2;
  const offsetY = scaledH + paddingPx * 2 <= viewportHeightPx ? (viewportHeightPx - scaledH) / 2 : paddingPx;
  return { scale, offsetX, offsetY };
}

/**
 * Exact 100% physical print size camera (96 CSS px / 72 pt) anchored at top when taller than viewport.
 */
export function computeActualSizeCamera(
  scene: SceneGraph,
  viewportWidthPx: number,
  viewportHeightPx: number,
  paddingPx = 24
): ViewportCamera {
  const scale = 96 / 72;
  const scaledW = scene.widthPt * scale;
  const scaledH = scene.heightPt * scale;
  const offsetX = scaledW + paddingPx * 2 <= viewportWidthPx ? (viewportWidthPx - scaledW) / 2 : paddingPx;
  const offsetY = scaledH + paddingPx * 2 <= viewportHeightPx ? (viewportHeightPx - scaledH) / 2 : paddingPx;
  return { scale, offsetX, offsetY };
}

export function screenToScenePt(
  clientX: number,
  clientY: number,
  camera: ViewportCamera
): { xPt: number; yPt: number } {
  return {
    xPt: (clientX - camera.offsetX) / camera.scale,
    yPt: (clientY - camera.offsetY) / camera.scale,
  };
}

function renderSceneDirectVector(
  ctx: CanvasRenderingContext2D,
  scene: SceneGraph,
  viewportWidthPx: number,
  viewportHeightPx: number,
  camera: ViewportCamera,
  dpr: number,
  showPageFrame: boolean
): void {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (showPageFrame) {
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(0, 0, viewportWidthPx, viewportHeightPx);
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, viewportWidthPx, viewportHeightPx);
  }

  ctx.translate(camera.offsetX, camera.offsetY);
  ctx.scale(camera.scale, camera.scale);

  if (showPageFrame) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, scene.widthPt, scene.heightPt);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 0.8 / camera.scale;
    ctx.strokeRect(0, 0, scene.widthPt, scene.heightPt);
  }

  const viewMinX = -camera.offsetX / camera.scale - 4;
  const viewMinY = -camera.offsetY / camera.scale - 4;
  const viewMaxX = (viewportWidthPx - camera.offsetX) / camera.scale + 4;
  const viewMaxY = (viewportHeightPx - camera.offsetY) / camera.scale + 4;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, scene.widthPt, scene.heightPt);
  ctx.clip();

  let activeLineKey: string | null = null;
  let activeLineDash: readonly number[] | undefined;
  let activeLineColor = '';
  let activeLineWidth = 0;
  let activeLineCap: CanvasLineCap = 'butt';
  let activeLineAlpha = 1;

  const flushLines = () => {
    if (activeLineKey !== null) {
      ctx.globalAlpha = activeLineAlpha;
      ctx.strokeStyle = activeLineColor;
      ctx.lineWidth = activeLineWidth;
      ctx.lineCap = activeLineCap;
      ctx.setLineDash(activeLineDash ? [...activeLineDash] : []);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      activeLineKey = null;
    }
  };

  let lastFillStyle = '';
  let lastFillAlpha = 1;

  const renderNode = (node: SceneNode): void => {
    if (!intersectsViewport(node.bbox, viewMinX, viewMinY, viewMaxX, viewMaxY)) {
      return;
    }

    switch (node.kind) {
      case 'line': {
        const ln: SceneLine = node;
        const alpha = ln.opacity ?? 1;
        const cap = ln.lineCap ?? 'butt';
        const dashStr = ln.dash ? ln.dash.join(',') : '';
        const key = `${ln.stroke}|${ln.strokeWidth.toFixed(3)}|${cap}|${dashStr}|${alpha.toFixed(2)}`;
        if (key !== activeLineKey) {
          flushLines();
          activeLineKey = key;
          activeLineColor = ln.stroke;
          activeLineWidth = ln.strokeWidth;
          activeLineCap = cap;
          activeLineDash = ln.dash;
          activeLineAlpha = alpha;
          ctx.beginPath();
        }
        ctx.moveTo(ln.x1, ln.y1);
        ctx.lineTo(ln.x2, ln.y2);
        break;
      }

      case 'rect': {
        flushLines();
        const rc: SceneRect = node;
        const alpha = rc.opacity ?? 1;
        const isSimpleFilled = Boolean(rc.fill && !rc.stroke && (!rc.rx || rc.rx <= 0));
        if (isSimpleFilled) {
          // Direct fillRect fast-path avoids Path2D allocation for 30,000+ heatmap cells
          if (alpha !== lastFillAlpha) {
            ctx.globalAlpha = alpha;
            lastFillAlpha = alpha;
          }
          if (rc.fill !== lastFillStyle) {
            ctx.fillStyle = rc.fill!;
            lastFillStyle = rc.fill!;
          }
          if (rc.meta?.role === 'track-cell') {
            const totalScale = camera.scale * dpr;
            if (rc.width * totalScale >= 1.5 && rc.height * totalScale >= 1.5) {
              // Snap shared cell edges to exact device pixels so adjacent heatmap rows
              // never bleed white sub-pixel anti-aliasing seams on Canvas 2D (matching PDF parity)
              const px0 = Math.round((rc.x * camera.scale + camera.offsetX) * dpr);
              const px1 = Math.round(((rc.x + rc.width) * camera.scale + camera.offsetX) * dpr);
              const py0 = Math.round((rc.y * camera.scale + camera.offsetY) * dpr);
              const py1 = Math.round(((rc.y + rc.height) * camera.scale + camera.offsetY) * dpr);
              const sx = (px0 / dpr - camera.offsetX) / camera.scale;
              const sy = (py0 / dpr - camera.offsetY) / camera.scale;
              const sw = Math.max(1, px1 - px0) / totalScale;
              const sh = Math.max(1, py1 - py0) / totalScale;
              ctx.fillRect(sx, sy, sw, sh);
              break;
            }
          }
          ctx.fillRect(rc.x, rc.y, rc.width, rc.height);
        } else {
          ctx.globalAlpha = alpha;
          lastFillAlpha = alpha;
          if (rc.rx && rc.rx > 0) {
            drawRoundedRectPath(ctx, rc.x, rc.y, rc.width, rc.height, rc.rx);
            if (rc.fill) {
              ctx.fillStyle = rc.fill;
              lastFillStyle = rc.fill;
              ctx.fill();
            }
            if (rc.stroke) {
              ctx.strokeStyle = rc.stroke;
              ctx.lineWidth = rc.strokeWidth ?? 0.5;
              ctx.stroke();
            }
          } else {
            if (rc.fill) {
              ctx.fillStyle = rc.fill;
              lastFillStyle = rc.fill;
              ctx.fillRect(rc.x, rc.y, rc.width, rc.height);
            }
            if (rc.stroke) {
              ctx.strokeStyle = rc.stroke;
              ctx.lineWidth = rc.strokeWidth ?? 0.5;
              ctx.strokeRect(rc.x, rc.y, rc.width, rc.height);
            }
          }
          if (alpha !== 1) {
            ctx.globalAlpha = 1;
            lastFillAlpha = 1;
          }
        }
        break;
      }

      case 'circle': {
        flushLines();
        const c: SceneCircle = node;
        ctx.globalAlpha = c.opacity ?? 1;
        lastFillAlpha = ctx.globalAlpha;
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, c.r, 0, Math.PI * 2);
        if (c.fill) {
          ctx.fillStyle = c.fill;
          lastFillStyle = c.fill;
          ctx.fill();
        }
        if (c.stroke) {
          ctx.strokeStyle = c.stroke;
          ctx.lineWidth = c.strokeWidth ?? 0.5;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        lastFillAlpha = 1;
        break;
      }

      case 'path': {
        const p: ScenePath = node;
        if (p.cubicCurve && !p.fill && p.stroke) {
          const [x0, y0, c1x, c1y, c2x, c2y, x1, y1] = p.cubicCurve;
          const alpha = p.opacity ?? 1;
          const cap = p.lineCap ?? 'butt';
          const sw = p.strokeWidth ?? 0.6;
          const dashStr = p.dash ? p.dash.join(',') : '';
          const key = `${p.stroke}|${sw.toFixed(3)}|${cap}|${dashStr}|${alpha.toFixed(2)}`;
          if (key !== activeLineKey) {
            flushLines();
            activeLineKey = key;
            activeLineColor = p.stroke;
            activeLineWidth = sw;
            activeLineCap = cap;
            activeLineDash = p.dash;
            activeLineAlpha = alpha;
            ctx.beginPath();
          }
          ctx.moveTo(x0, y0);
          ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x1, y1);
          break;
        }
        flushLines();
        ctx.globalAlpha = p.opacity ?? 1;
        lastFillAlpha = ctx.globalAlpha;
        if (p.annularSector) {
          const { cx, cy, innerR, outerR, startAngle, endAngle } = p.annularSector;
          ctx.beginPath();
          ctx.arc(cx, cy, outerR, startAngle, endAngle, false);
          ctx.arc(cx, cy, innerR, endAngle, startAngle, true);
          ctx.closePath();
          if (p.fill) {
            ctx.fillStyle = p.fill;
            lastFillStyle = p.fill;
            ctx.fill();
          }
          if (p.stroke) {
            ctx.strokeStyle = p.stroke;
            ctx.lineWidth = p.strokeWidth ?? 0.6;
            ctx.lineCap = p.lineCap ?? 'butt';
            ctx.lineJoin = p.lineJoin ?? 'miter';
            ctx.setLineDash(p.dash ? [...p.dash] : []);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        } else if (p.circularArc) {
          const { cx, cy, r, startAngle, endAngle } = p.circularArc;
          ctx.beginPath();
          ctx.arc(cx, cy, r, startAngle, endAngle, endAngle < startAngle);
          if (p.fill) {
            ctx.fillStyle = p.fill;
            lastFillStyle = p.fill;
            ctx.fill();
          }
          if (p.stroke) {
            ctx.strokeStyle = p.stroke;
            ctx.lineWidth = p.strokeWidth ?? 0.6;
            ctx.lineCap = p.lineCap ?? 'butt';
            ctx.lineJoin = p.lineJoin ?? 'miter';
            ctx.setLineDash(p.dash ? [...p.dash] : []);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        } else if (p.cubicCurve) {
          const [x0, y0, c1x, c1y, c2x, c2y, x1, y1] = p.cubicCurve;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x1, y1);
          if (p.fill) {
            ctx.fillStyle = p.fill;
            lastFillStyle = p.fill;
            ctx.fill();
          }
          if (p.stroke) {
            ctx.strokeStyle = p.stroke;
            ctx.lineWidth = p.strokeWidth ?? 0.6;
            ctx.lineCap = p.lineCap ?? 'butt';
            ctx.lineJoin = p.lineJoin ?? 'miter';
            ctx.setLineDash(p.dash ? [...p.dash] : []);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        } else {
          const p2d = new Path2D(p.d);
          if (p.fill) {
            ctx.fillStyle = p.fill;
            lastFillStyle = p.fill;
            ctx.fill(p2d);
          }
          if (p.stroke) {
            ctx.strokeStyle = p.stroke;
            ctx.lineWidth = p.strokeWidth ?? 0.6;
            ctx.lineCap = p.lineCap ?? 'butt';
            ctx.lineJoin = p.lineJoin ?? 'miter';
            ctx.setLineDash(p.dash ? [...p.dash] : []);
            ctx.stroke(p2d);
            ctx.setLineDash([]);
          }
        }
        ctx.globalAlpha = 1;
        lastFillAlpha = 1;
        break;
      }

      case 'text': {
        flushLines();
        const t: SceneText = node;
        ctx.globalAlpha = t.opacity ?? 1;
        lastFillAlpha = ctx.globalAlpha;
        const styleStr = t.fontStyle === 'italic' ? 'italic ' : '';
        const weightStr = t.fontWeight === 'bold' ? '700' : '400';
        ctx.fillStyle = t.fill;
        lastFillStyle = t.fill;
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';

        // Render text at exact device-pixel scaled font size to prevent Skia low-res (5-7px)
        // glyph advance quantization before upscaling, matching FreeType/PDFKit sub-pixel parity.
        const totalScale = camera.scale * dpr;
        const scaledFontPx = t.fontSize * totalScale;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.font = `${styleStr}${weightStr} ${scaledFontPx}px Arial, "Liberation Sans", Helvetica, sans-serif`;

        if (t.rotationDeg && Math.abs(t.rotationDeg) > 1e-4) {
          const px = (t.x * camera.scale + camera.offsetX) * dpr;
          const py = (t.y * camera.scale + camera.offsetY) * dpr;
          ctx.translate(px, py);
          ctx.rotate((t.rotationDeg * Math.PI) / 180);
          ctx.fillText(t.text, (t.xStart - t.x) * totalScale, 0);
        } else {
          const px = (t.xStart * camera.scale + camera.offsetX) * dpr;
          const py = (t.y * camera.scale + camera.offsetY) * dpr;
          ctx.fillText(t.text, px, py);
        }
        ctx.restore();
        ctx.globalAlpha = 1;
        lastFillAlpha = 1;
        break;
      }

      case 'group': {
        flushLines();
        ctx.save();
        if (node.clipRect) {
          ctx.beginPath();
          ctx.rect(
            node.clipRect.minX,
            node.clipRect.minY,
            node.clipRect.maxX - node.clipRect.minX,
            node.clipRect.maxY - node.clipRect.minY
          );
          ctx.clip();
        }
        for (const ch of node.children) renderNode(ch);
        flushLines();
        ctx.restore();
        lastFillStyle = '';
        lastFillAlpha = 1;
        break;
      }
    }
  };

  for (const layer of scene.layers) {
    for (let i = 0; i < layer.nodes.length; i++) {
      renderNode(layer.nodes[i]!);
    }
    flushLines();
  }
  ctx.globalAlpha = 1;
  ctx.restore(); // page clip
  ctx.restore(); // root transform
}

/**
 * Render a SceneGraph onto an HTML5 Canvas 2D context.
 * Uses a cached HiDPI page surface during interactive pan/zoom on large scenes (>2,000 primitives)
 * for guaranteed 60fps (<16.7 ms), while rendering pure direct vector on small scenes, settled high-zoom,
 * and exact-page exports.
 */
export function renderSceneToCanvas(
  ctx: CanvasRenderingContext2D,
  scene: SceneGraph,
  viewportWidthPx: number,
  viewportHeightPx: number,
  camera: ViewportCamera,
  options: CanvasRenderOptions = {}
): void {
  const dpr = options.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const showPageFrame = options.showPageFrame ?? true;
  const shouldUseCache = Boolean(options.useBackingCache && scene.stats.primitiveCount > 2000);

  if (shouldUseCache) {
    const cached = getOrBuildBackingCache(scene);
    if (cached) {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = showPageFrame ? '#F1F5F9' : '#FFFFFF';
      ctx.fillRect(0, 0, viewportWidthPx, viewportHeightPx);

      ctx.translate(camera.offsetX, camera.offsetY);
      ctx.scale(camera.scale, camera.scale);

      if (showPageFrame) {
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 0.8 / camera.scale;
        ctx.strokeRect(0, 0, scene.widthPt, scene.heightPt);
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'low';
      ctx.drawImage(cached.canvas, 0, 0, scene.widthPt, scene.heightPt);
      ctx.restore();
    } else {
      renderSceneDirectVector(ctx, scene, viewportWidthPx, viewportHeightPx, camera, dpr, showPageFrame);
    }
  } else {
    renderSceneDirectVector(ctx, scene, viewportWidthPx, viewportHeightPx, camera, dpr, showPageFrame);
  }

  // Interactive Canvas zoom-reveal: fade in local tip labels when zoomed so row spacing >= 7 px
  if (
    options.enableZoomRevealLabels &&
    scene.layoutMode !== 'circular' &&
    scene.resolvedTipLabelMode !== 'all' &&
    scene.tipRows.length > 0
  ) {
    const rows = scene.tipRows;
    const rowSpacingPx = rows[0]!.rowHeight * camera.scale;
    if (rowSpacingPx >= 7) {
      const fadeAlpha = Math.min(1, 0.28 + ((rowSpacingPx - 7) / 4) * 0.72);
      const viewMinY = -camera.offsetY / camera.scale - 6;
      const viewMaxY = (viewportHeightPx - camera.offsetY) / camera.scale + 6;
      const pageMinX = camera.offsetX;
      const pageMaxX = camera.offsetX + scene.widthPt * camera.scale;
      const pageMinY = camera.offsetY;
      const pageMaxY = camera.offsetY + scene.heightPt * camera.scale;

      // Binary search sorted tipRows for visible vertical frustum (O(log N + K))
      let lo = 0;
      let hi = rows.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (rows[mid]!.y < viewMinY) lo = mid + 1;
        else hi = mid;
      }

      const fontPx = Math.max(7, Math.min(11, rowSpacingPx * 0.72));
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.beginPath();
      ctx.rect(pageMinX, pageMinY, pageMaxX - pageMinX, pageMaxY - pageMinY);
      ctx.clip();
      ctx.globalAlpha = fadeAlpha;
      ctx.font = `400 ${fontPx.toFixed(1)}px Arial, "Liberation Sans", Helvetica, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';

      let drawn = 0;
      for (let i = lo; i < rows.length && drawn < 160; i++) {
        const row = rows[i]!;
        if (row.y > viewMaxY) break;
        if (row.labelVisible) continue;
        const sx = row.x * camera.scale + camera.offsetX + 5;
        const sy = row.y * camera.scale + camera.offsetY;
        if (sx > viewportWidthPx || sx + 260 < 0) continue;
        const label = row.tipName;
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
        ctx.fillRect(sx - 2, sy - fontPx * 0.62, tw + 4, fontPx * 1.24);
        ctx.fillStyle = '#1E293B';
        ctx.fillText(label, sx, sy);
        drawn++;
      }
      ctx.restore();
    }
  }

  // Draw lightweight interactive overlays (hover halo & brush rectangle) on top
  if (
    (options.hoveredNodeIndex !== undefined && options.hoveredNodeIndex !== null) ||
    options.brushRectPt
  ) {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.translate(camera.offsetX, camera.offsetY);
    ctx.scale(camera.scale, camera.scale);

    if (options.hoveredNodeIndex !== undefined && options.hoveredNodeIndex !== null) {
      const row = scene.tipRows.find((r) => r.nodeIndex === options.hoveredNodeIndex);
      if (row) {
        ctx.beginPath();
        ctx.arc(row.x, row.y, 3.0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 114, 178, 0.22)';
        ctx.fill();
        ctx.strokeStyle = '#0072B2';
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    }

    if (options.brushRectPt) {
      const b = options.brushRectPt;
      const x = Math.min(b.minX, b.maxX);
      const y = Math.min(b.minY, b.maxY);
      const w = Math.abs(b.maxX - b.minX);
      const h = Math.abs(b.maxY - b.minY);
      ctx.fillStyle = 'rgba(0, 114, 178, 0.10)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#0072B2';
      ctx.lineWidth = 0.8 / camera.scale;
      ctx.setLineDash([3 / camera.scale, 2 / camera.scale]);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
    }

    ctx.restore();
  }
}

/**
 * Render a SceneGraph onto an exact-dimension page canvas at a target DPI (e.g. 300 DPI).
 * Set `exactPhysicalRounding = true` to match physical `Math.round(widthMm * dpi / 25.4)` bounds
 * identically with TIFF exports; default `false` uses `Math.ceil(widthPt * dpi / 72)` to match `pdftoppm`.
 */
export function renderSceneExactPage(
  canvas: HTMLCanvasElement,
  scene: SceneGraph,
  dpi = 300,
  options?: { readonly exactPhysicalRounding?: boolean }
): void {
  const scale = dpi / 72;
  const pxW = options?.exactPhysicalRounding
    ? Math.max(1, Math.round((scene.widthMm * dpi) / 25.4))
    : Math.ceil(scene.widthPt * scale);
  const pxH = options?.exactPhysicalRounding
    ? Math.max(1, Math.round((scene.heightMm * dpi) / 25.4))
    : Math.ceil(scene.heightPt * scale);
  canvas.width = pxW;
  canvas.height = pxH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context.');
  }
  renderSceneToCanvas(
    ctx,
    scene,
    pxW,
    pxH,
    { scale, offsetX: 0, offsetY: 0 },
    { dpr: 1, showPageFrame: false }
  );
}

/**
 * Create a low-memory strip-by-strip Canvas 2D rasterizer compatible with `exportSceneToTiff`.
 * Allocates at most ONE reusable strip canvas (`widthPx × maxStripHeight`) so 600 DPI exports
 * never allocate multiple full-page canvases simultaneously in browser memory.
 */
export function createCanvasStripRasterizer(): (
  scene: SceneGraph,
  stripY: number,
  stripHeight: number,
  widthPx: number,
  heightPx: number,
  dpi: number
) => Uint8ClampedArray {
  let reusableCanvas: HTMLCanvasElement | null = null;
  let reusableCtx: CanvasRenderingContext2D | null = null;

  return (
    scene: SceneGraph,
    stripY: number,
    stripHeight: number,
    widthPx: number,
    _heightPx: number,
    dpi: number
  ): Uint8ClampedArray => {
    if (typeof document === 'undefined') {
      throw new Error('Canvas strip rasterizer requires a browser DOM environment.');
    }
    if (!reusableCanvas) {
      reusableCanvas = document.createElement('canvas');
    }
    if (reusableCanvas.width !== widthPx || reusableCanvas.height < stripHeight) {
      reusableCanvas.width = widthPx;
      reusableCanvas.height = stripHeight;
      reusableCtx = reusableCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!reusableCtx) {
      reusableCtx = reusableCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!reusableCtx) {
      throw new Error('Could not acquire 2D canvas context for strip rasterization.');
    }

    const scale = dpi / 72;
    renderSceneToCanvas(
      reusableCtx,
      scene,
      widthPx,
      stripHeight,
      { scale, offsetX: 0, offsetY: -stripY },
      { dpr: 1, showPageFrame: false }
    );
    return reusableCtx.getImageData(0, 0, widthPx, stripHeight).data;
  };
}

