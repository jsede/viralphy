/**
 * Layered SVG 1.1 vector writer consuming the frozen SceneGraph IR.
 * Emits all 10 named semantic layers (<g id="background">, ..., <g id="legends">)
 * in exact physical mm dimensions and print-point viewBox for Illustrator/Inkscape editing.
 */

import type {
  SceneCircle,
  SceneGraph,
  SceneLine,
  SceneNode,
  ScenePath,
  SceneRect,
  SceneText,
} from '@viralphy/scene-graph';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmt(n: number): string {
  return Number(n.toFixed(3)).toString();
}

function renderNodeToSvg(node: SceneNode, clipCounter: { id: number }, defs: string[]): string {
  const opAttr = node.opacity !== undefined && node.opacity < 1 ? ` opacity="${fmt(node.opacity)}"` : '';

  switch (node.kind) {
    case 'line': {
      const ln: SceneLine = node;
      const cap = ln.lineCap ? ` stroke-linecap="${ln.lineCap}"` : '';
      const dash = ln.dash && ln.dash.length > 0 ? ` stroke-dasharray="${ln.dash.map(fmt).join(' ')}"` : '';
      return `    <line x1="${fmt(ln.x1)}" y1="${fmt(ln.y1)}" x2="${fmt(ln.x2)}" y2="${fmt(ln.y2)}" stroke="${escapeXml(ln.stroke)}" stroke-width="${fmt(ln.strokeWidth)}"${cap}${dash}${opAttr}/>`;
    }

    case 'rect': {
      const rc: SceneRect = node;
      const fill = rc.fill ? ` fill="${escapeXml(rc.fill)}"` : ' fill="none"';
      const stroke = rc.stroke
        ? ` stroke="${escapeXml(rc.stroke)}" stroke-width="${fmt(rc.strokeWidth ?? 0.5)}"`
        : '';
      const rx = rc.rx && rc.rx > 0 ? ` rx="${fmt(rc.rx)}" ry="${fmt(rc.rx)}"` : '';
      return `    <rect x="${fmt(rc.x)}" y="${fmt(rc.y)}" width="${fmt(rc.width)}" height="${fmt(rc.height)}"${rx}${fill}${stroke}${opAttr}/>`;
    }

    case 'circle': {
      const c: SceneCircle = node;
      const fill = c.fill ? ` fill="${escapeXml(c.fill)}"` : ' fill="none"';
      const stroke = c.stroke
        ? ` stroke="${escapeXml(c.stroke)}" stroke-width="${fmt(c.strokeWidth ?? 0.5)}"`
        : '';
      return `    <circle cx="${fmt(c.cx)}" cy="${fmt(c.cy)}" r="${fmt(c.r)}"${fill}${stroke}${opAttr}/>`;
    }

    case 'path': {
      const p: ScenePath = node;
      const fill = p.fill ? ` fill="${escapeXml(p.fill)}"` : ' fill="none"';
      const stroke = p.stroke
        ? ` stroke="${escapeXml(p.stroke)}" stroke-width="${fmt(p.strokeWidth ?? 0.6)}"`
        : '';
      const cap = p.lineCap ? ` stroke-linecap="${p.lineCap}"` : '';
      const join = p.lineJoin ? ` stroke-linejoin="${p.lineJoin}"` : '';
      const dash = p.dash && p.dash.length > 0 ? ` stroke-dasharray="${p.dash.map(fmt).join(' ')}"` : '';
      return `    <path d="${escapeXml(p.d)}"${fill}${stroke}${cap}${join}${dash}${opAttr}/>`;
    }

    case 'text': {
      const t: SceneText = node;
      if (!t.text) return '';
      const isItalic = t.fontStyle === 'italic';
      const weight = !isItalic && t.fontWeight === 'bold' ? ' font-weight="700"' : ' font-weight="400"';
      const style = isItalic ? ' font-style="italic"' : '';
      const font = ` font-family="Arial, 'Liberation Sans', Helvetica, sans-serif" font-size="${fmt(t.fontSize)}"${weight}${style}`;
      const transform =
        t.rotationDeg && Math.abs(t.rotationDeg) > 1e-4
          ? ` transform="translate(${fmt(t.x)},${fmt(t.y)}) rotate(${fmt(t.rotationDeg)})"`
          : '';
      const tx = transform ? fmt(t.xStart - t.x) : fmt(t.xStart);
      const ty = transform ? '0' : fmt(t.y);
      return `    <text x="${tx}" y="${ty}"${transform}${font} fill="${escapeXml(t.fill)}" text-anchor="start"${opAttr}>${escapeXml(t.text)}</text>`;
    }

    case 'group': {
      let clipAttr = '';
      if (node.clipRect) {
        const cid = `clip-${clipCounter.id++}`;
        const cr = node.clipRect;
        defs.push(
          `    <clipPath id="${cid}"><rect x="${fmt(cr.minX)}" y="${fmt(cr.minY)}" width="${fmt(cr.maxX - cr.minX)}" height="${fmt(cr.maxY - cr.minY)}"/></clipPath>`
        );
        clipAttr = ` clip-path="url(#${cid})"`;
      }
      const inner = node.children.map((ch) => renderNodeToSvg(ch, clipCounter, defs)).filter(Boolean).join('\n');
      return `    <g id="${escapeXml(node.id)}"${clipAttr}${opAttr}>\n${inner}\n    </g>`;
    }
  }
}

/**
 * Export a SceneGraph into a clean, layered SVG 1.1 document with all 10 named semantic layers.
 */
export function exportSceneToSvg(scene: SceneGraph): string {
  const defs: string[] = [];
  const clipCounter = { id: 0 };
  const layerXml: string[] = [];

  for (const layer of scene.layers) {
    const inner = layer.nodes
      .map((node) => renderNodeToSvg(node, clipCounter, defs))
      .filter(Boolean)
      .join('\n');
    const id = escapeXml(layer.name);
    if (inner) {
      layerXml.push(
        `  <g id="${id}" inkscape:groupmode="layer" inkscape:label="${id}">\n${inner}\n  </g>`
      );
    } else {
      layerXml.push(`  <g id="${id}" inkscape:groupmode="layer" inkscape:label="${id}"/>`);
    }
  }

  const defsBlock = defs.length > 0 ? `  <defs>\n${defs.join('\n')}\n  </defs>\n` : '';

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" version="1.1" width="${fmt(scene.widthMm)}mm" height="${fmt(scene.heightMm)}mm" viewBox="0 0 ${fmt(scene.widthPt)} ${fmt(scene.heightPt)}">`,
    `${defsBlock}${layerXml.join('\n')}`,
    '</svg>',
    '',
  ].join('\n');
}
