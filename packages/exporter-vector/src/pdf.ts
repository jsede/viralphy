/**
 * Direct vector PDFKit writer consuming the frozen SceneGraph IR.
 * Works identically in Node.js (vitest/CLI) and Browser (Vite ESM bundle).
 * - Embeds bundled LiberationSans-Regular.ttf & LiberationSans-Bold.ttf (TrueType, emb: yes)
 * - Preserves 100% verbatim selectable text using exact alphabetic baseline parity with Canvas 2D
 * - Zero raster /Image XObjects (100% pure vector primitives + TrueType glyphs)
 * - Emits PDF marked-content tags for all 10 named semantic layers
 */

import PDFDocument from 'pdfkit';
import {
  arcToCubicBeziers,
  getLiberationSansBytes,
  type SceneCircle,
  type SceneGraph,
  type SceneLine,
  type SceneNode,
  type ScenePath,
  type SceneRect,
  type SceneText,
} from '@viralphy/scene-graph';

export interface PdfExportOptions {
  readonly title?: string;
  readonly author?: string;
  readonly subject?: string;
}

type PdfDoc = InstanceType<typeof PDFDocument>;

function sanitizeLayerTag(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, '_');
}

function renderNodeToPdf(doc: PdfDoc, node: SceneNode): void {
  const opacity = node.opacity ?? 1;

  switch (node.kind) {
    case 'line': {
      const ln: SceneLine = node;
      doc.save();
      if (opacity < 1) doc.strokeOpacity(opacity);
      doc.lineWidth(ln.strokeWidth).lineCap(ln.lineCap ?? 'butt');
      if (ln.dash && ln.dash.length >= 2) {
        doc.dash(ln.dash[0]!, { space: ln.dash[1]! });
      }
      doc.moveTo(ln.x1, ln.y1).lineTo(ln.x2, ln.y2).stroke(ln.stroke);
      doc.restore();
      break;
    }

    case 'rect': {
      const rc: SceneRect = node;
      doc.save();
      if (opacity < 1) {
        doc.fillOpacity(opacity);
        doc.strokeOpacity(opacity);
      }
      if (rc.rx && rc.rx > 0) {
        const r = Math.min(rc.rx, rc.width / 2, rc.height / 2);
        doc.roundedRect(rc.x, rc.y, rc.width, rc.height, r);
      } else {
        doc.rect(rc.x, rc.y, rc.width, rc.height);
      }
      if (rc.fill && rc.stroke) {
        doc.lineWidth(rc.strokeWidth ?? 0.5).fillAndStroke(rc.fill, rc.stroke);
      } else if (rc.fill) {
        doc.fill(rc.fill);
      } else if (rc.stroke) {
        doc.lineWidth(rc.strokeWidth ?? 0.5).stroke(rc.stroke);
      }
      doc.restore();
      break;
    }

    case 'circle': {
      const c: SceneCircle = node;
      doc.save();
      if (opacity < 1) {
        doc.fillOpacity(opacity);
        doc.strokeOpacity(opacity);
      }
      doc.circle(c.cx, c.cy, c.r);
      if (c.fill && c.stroke) {
        doc.lineWidth(c.strokeWidth ?? 0.5).fillAndStroke(c.fill, c.stroke);
      } else if (c.fill) {
        doc.fill(c.fill);
      } else if (c.stroke) {
        doc.lineWidth(c.strokeWidth ?? 0.5).stroke(c.stroke);
      }
      doc.restore();
      break;
    }

    case 'path': {
      const p: ScenePath = node;
      doc.save();
      if (opacity < 1) {
        doc.fillOpacity(opacity);
        doc.strokeOpacity(opacity);
      }
      if (p.lineCap) doc.lineCap(p.lineCap);
      if (p.lineJoin) doc.lineJoin(p.lineJoin);
      if (p.dash && p.dash.length >= 2) {
        doc.dash(p.dash[0]!, { space: p.dash[1]! });
      }
      if (p.annularSector) {
        const { cx, cy, innerR, outerR, startAngle, endAngle } = p.annularSector;
        const ox0 = cx + outerR * Math.cos(startAngle);
        const oy0 = cy + outerR * Math.sin(startAngle);
        doc.moveTo(ox0, oy0);
        const outerSegs = arcToCubicBeziers(cx, cy, outerR, startAngle, endAngle);
        for (let i = 0; i < outerSegs.length; i++) {
          const s = outerSegs[i]!;
          doc.bezierCurveTo(s.c1x, s.c1y, s.c2x, s.c2y, s.x, s.y);
        }
        const ix1 = cx + innerR * Math.cos(endAngle);
        const iy1 = cy + innerR * Math.sin(endAngle);
        doc.lineTo(ix1, iy1);
        const innerSegs = arcToCubicBeziers(cx, cy, innerR, endAngle, startAngle);
        for (let i = 0; i < innerSegs.length; i++) {
          const s = innerSegs[i]!;
          doc.bezierCurveTo(s.c1x, s.c1y, s.c2x, s.c2y, s.x, s.y);
        }
        doc.closePath();
      } else if (p.circularArc) {
        const { cx, cy, r, startAngle, endAngle } = p.circularArc;
        const x0 = cx + r * Math.cos(startAngle);
        const y0 = cy + r * Math.sin(startAngle);
        doc.moveTo(x0, y0);
        const segs = arcToCubicBeziers(cx, cy, r, startAngle, endAngle);
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i]!;
          doc.bezierCurveTo(s.c1x, s.c1y, s.c2x, s.c2y, s.x, s.y);
        }
      } else if (p.cubicCurve) {
        const [x0, y0, c1x, c1y, c2x, c2y, x1, y1] = p.cubicCurve;
        doc.moveTo(x0, y0).bezierCurveTo(c1x, c1y, c2x, c2y, x1, y1);
      } else {
        doc.path(p.d);
      }
      if (p.fill && p.stroke) {
        doc.lineWidth(p.strokeWidth ?? 0.6).fillAndStroke(p.fill, p.stroke);
      } else if (p.fill) {
        doc.fill(p.fill);
      } else if (p.stroke) {
        doc.lineWidth(p.strokeWidth ?? 0.6).stroke(p.stroke);
      }
      doc.restore();
      break;
    }

    case 'text': {
      const t: SceneText = node;
      if (!t.text) break;
      doc.save();
      if (opacity < 1) doc.fillOpacity(opacity);
      const fontKey =
        t.fontStyle === 'italic' && t.fontWeight === 'bold'
          ? 'LiberationSans-BoldItalic'
          : t.fontStyle === 'italic'
            ? 'LiberationSans-Italic'
            : t.fontWeight === 'bold'
              ? 'LiberationSans-Bold'
              : 'LiberationSans-Regular';
      doc.font(fontKey).fontSize(t.fontSize).fillColor(t.fill);

      // Exact alphabetic baseline parity with Canvas 2D and SVG 1.1
      const textOpts = {
        lineBreak: false,
        baseline: 'alphabetic',
      } as unknown as PDFKit.Mixins.TextOptions;

      if (t.rotationDeg && Math.abs(t.rotationDeg) > 1e-4) {
        doc.translate(t.x, t.y);
        doc.rotate(t.rotationDeg, { origin: [0, 0] });
        doc.text(t.text, t.xStart - t.x, 0, textOpts);
      } else {
        doc.text(t.text, t.xStart, t.y, textOpts);
      }
      doc.restore();
      break;
    }

    case 'group': {
      doc.save();
      if (node.clipRect) {
        doc
          .rect(
            node.clipRect.minX,
            node.clipRect.minY,
            node.clipRect.maxX - node.clipRect.minX,
            node.clipRect.maxY - node.clipRect.minY
          )
          .clip();
      }
      for (const ch of node.children) {
        renderNodeToPdf(doc, ch);
      }
      doc.restore();
      break;
    }
  }
}

/**
 * Export a SceneGraph directly into an editable vector PDF binary (Uint8Array)
 * with embedded TrueType Liberation Sans fonts (Regular, Bold, Italic, BoldItalic) and zero raster /Image XObjects.
 */
export async function exportSceneToPdf(
  scene: SceneGraph,
  options: PdfExportOptions = {}
): Promise<Uint8Array> {
  const regularFont = getLiberationSansBytes('normal', 'normal');
  const boldFont = getLiberationSansBytes('bold', 'normal');
  const italicFont = getLiberationSansBytes('normal', 'italic');
  const boldItalicFont = getLiberationSansBytes('bold', 'italic');

  return new Promise<Uint8Array>((resolvePromise, rejectPromise) => {
    const doc = new PDFDocument({
      autoFirstPage: false,
      compress: true,
      pdfVersion: '1.5',
      // Empty string skips default 'Helvetica' lookup in pdfkit.browser.mjs so only
      // our embedded TrueType LiberationSans fonts are registered and embedded.
      font: '',
      info: {
        Title: options.title ?? 'viralphy Figure',
        Author: options.author ?? 'viralphy (client-side phylogenetics workbench)',
        Subject: options.subject ?? `${scene.layoutMode} (${scene.widthMm}x${scene.heightMm} mm)`,
        Creator: 'viralphy v0.8',
        Producer: 'viralphy SceneGraph -> PDFKit TrueType Vector Writer',
      },
    });

    const chunks: Uint8Array[] = [];
    doc.on('data', (chunk: Uint8Array) => {
      chunks.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
    });
    doc.on('error', (err: Error) => rejectPromise(err));
    doc.on('end', () => {
      let totalLen = 0;
      for (const c of chunks) totalLen += c.byteLength;
      const merged = new Uint8Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      resolvePromise(merged);
    });

    // Register bundled Arial-compatible TrueType fonts directly from Uint8Array (zero fetch/fs)
    doc.registerFont('LiberationSans-Regular', regularFont as unknown as Buffer);
    doc.registerFont('LiberationSans-Bold', boldFont as unknown as Buffer);
    doc.registerFont('LiberationSans-Italic', italicFont as unknown as Buffer);
    doc.registerFont('LiberationSans-BoldItalic', boldItalicFont as unknown as Buffer);

    doc.addPage({
      size: [scene.widthPt, scene.heightPt],
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });

    // Set default font immediately so PDFKit never embeds Helvetica standard font
    doc.font('LiberationSans-Regular').fontSize(7);

    // Emit all 10 named semantic layers in exact z-order with PDF marked content wrappers
    for (const layer of scene.layers) {
      if (layer.nodes.length === 0) continue;
      const tag = sanitizeLayerTag(layer.name);
      doc.markContent(tag);
      for (let i = 0; i < layer.nodes.length; i++) {
        renderNodeToPdf(doc, layer.nodes[i]!);
      }
      doc.endMarkedContent();
    }

    doc.end();
  });
}
