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

/**
 * Render a SceneGraph onto an HTML5 Canvas 2D context using batched primitives and frustum culling.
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

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (showPageFrame) {
    // Calm archival desk backdrop around the crisp white publication figure page
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(0, 0, viewportWidthPx, viewportHeightPx);
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, viewportWidthPx, viewportHeightPx);
  }

  // Transform into exact print-point coordinate space
  ctx.translate(camera.offsetX, camera.offsetY);
  ctx.scale(camera.scale, camera.scale);

  if (showPageFrame) {
    // Subtle paper elevation border
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.10)';
    ctx.shadowBlur = 16 / camera.scale;
    ctx.shadowOffsetY = 4 / camera.scale;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, scene.widthPt, scene.heightPt);
    ctx.restore();

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 0.8 / camera.scale;
    ctx.strokeRect(0, 0, scene.widthPt, scene.heightPt);
  }

  // Compute visible scene bounds for frustum culling (small 4 pt margin)
  const viewMinX = -camera.offsetX / camera.scale - 4;
  const viewMinY = -camera.offsetY / camera.scale - 4;
  const viewMaxX = (viewportWidthPx - camera.offsetX) / camera.scale + 4;
  const viewMaxY = (viewportHeightPx - camera.offsetY) / camera.scale + 4;

  // Clip drawing to exact page boundaries
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, scene.widthPt, scene.heightPt);
  ctx.clip();

  // Style batching buffers for lines and unrounded solid rects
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

  let activeRectFillKey: string | null = null;
  let activeRectFillColor = '';
  let activeRectFillAlpha = 1;

  const flushRects = () => {
    if (activeRectFillKey !== null) {
      ctx.globalAlpha = activeRectFillAlpha;
      ctx.fillStyle = activeRectFillColor;
      ctx.fill();
      ctx.globalAlpha = 1;
      activeRectFillKey = null;
    }
  };

  const renderNode = (node: SceneNode): void => {
    if (!intersectsViewport(node.bbox, viewMinX, viewMinY, viewMaxX, viewMaxY)) {
      return;
    }

    switch (node.kind) {
      case 'line': {
        flushRects();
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
        const rc: SceneRect = node;
        const alpha = rc.opacity ?? 1;
        const isSimpleFilled = Boolean(rc.fill && !rc.stroke && (!rc.rx || rc.rx <= 0));
        if (isSimpleFilled) {
          flushLines();
          const key = `${rc.fill}|${alpha.toFixed(2)}`;
          if (key !== activeRectFillKey) {
            flushRects();
            activeRectFillKey = key;
            activeRectFillColor = rc.fill!;
            activeRectFillAlpha = alpha;
            ctx.beginPath();
          }
          ctx.rect(rc.x, rc.y, rc.width, rc.height);
        } else {
          flushLines();
          flushRects();
          ctx.globalAlpha = alpha;
          if (rc.rx && rc.rx > 0) {
            drawRoundedRectPath(ctx, rc.x, rc.y, rc.width, rc.height, rc.rx);
            if (rc.fill) {
              ctx.fillStyle = rc.fill;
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
              ctx.fillRect(rc.x, rc.y, rc.width, rc.height);
            }
            if (rc.stroke) {
              ctx.strokeStyle = rc.stroke;
              ctx.lineWidth = rc.strokeWidth ?? 0.5;
              ctx.strokeRect(rc.x, rc.y, rc.width, rc.height);
            }
          }
          ctx.globalAlpha = 1;
        }
        break;
      }

      case 'circle': {
        flushLines();
        flushRects();
        const c: SceneCircle = node;
        ctx.globalAlpha = c.opacity ?? 1;
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, c.r, 0, Math.PI * 2);
        if (c.fill) {
          ctx.fillStyle = c.fill;
          ctx.fill();
        }
        if (c.stroke) {
          ctx.strokeStyle = c.stroke;
          ctx.lineWidth = c.strokeWidth ?? 0.5;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'path': {
        flushLines();
        flushRects();
        const p: ScenePath = node;
        ctx.globalAlpha = p.opacity ?? 1;
        const p2d = new Path2D(p.d);
        if (p.fill) {
          ctx.fillStyle = p.fill;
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
        ctx.globalAlpha = 1;
        break;
      }

      case 'text': {
        flushLines();
        flushRects();
        const t: SceneText = node;
        ctx.globalAlpha = t.opacity ?? 1;
        const weightStr = t.fontWeight === 'bold' ? '700' : '400';
        ctx.font = `${weightStr} ${t.fontSize}px "Liberation Sans", Arial, sans-serif`;
        ctx.fillStyle = t.fill;
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';

        if (t.rotationDeg && Math.abs(t.rotationDeg) > 1e-4) {
          ctx.save();
          ctx.translate(t.x, t.y);
          ctx.rotate((t.rotationDeg * Math.PI) / 180);
          const localX = t.xStart - t.x;
          ctx.fillText(t.text, localX, 0);
          ctx.restore();
        } else {
          ctx.fillText(t.text, t.xStart, t.y);
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'group': {
        flushLines();
        flushRects();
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
        flushRects();
        ctx.restore();
        break;
      }
    }
  };

  for (const layer of scene.layers) {
    for (let i = 0; i < layer.nodes.length; i++) {
      renderNode(layer.nodes[i]!);
    }
    flushLines();
    flushRects();
  }

  // Optional interactive hover halo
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

  // Optional rectangular brush overlay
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

  ctx.restore(); // page clip
  ctx.restore(); // root transform
}

/**
 * Render a SceneGraph onto an exact-dimension page canvas at a target DPI (e.g. 300 DPI)
 * matching pdftoppm -r <dpi> pixel dimensions 1:1 for PNG export and SSIM parity audits.
 */
export function renderSceneExactPage(
  canvas: HTMLCanvasElement,
  scene: SceneGraph,
  dpi = 300
): void {
  const scale = dpi / 72;
  const pxW = Math.round(scene.widthPt * scale);
  const pxH = Math.round(scene.heightPt * scale);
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
