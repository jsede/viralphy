/**
 * Pure vector tip-node shape builders shared identically across Canvas 2D, SVG 1.1, and PDFKit.
 * Supports up to 6 distinct publication-grade geometric states with crisp white halo separation.
 */

import type { TipNodeShapeKind } from '@viralphy/core';
import type { BBox, SceneCircle, SceneMetadataTag, ScenePath } from './types.js';

export const TIP_NODE_SHAPES: readonly TipNodeShapeKind[] = [
  'circle',
  'diamond',
  'triangle',
  'square',
  'inverted-triangle',
  'pentagon',
];

export function buildCategoryShapeMap(values: readonly string[]): Record<string, TipNodeShapeKind> {
  const map: Record<string, TipNodeShapeKind> = {};
  for (let i = 0; i < values.length; i++) {
    map[values[i]!] = TIP_NODE_SHAPES[i % TIP_NODE_SHAPES.length]!;
  }
  return map;
}

function fmt(n: number): string {
  return n.toFixed(3);
}

/**
 * Emit exact SVG path string (absolute M/L/Z) for a centered geometric marker of radius r in print pt.
 */
export function buildTipShapePathD(
  shape: Exclude<TipNodeShapeKind, 'circle'>,
  cx: number,
  cy: number,
  r: number
): string {
  switch (shape) {
    case 'diamond': {
      const rx = r * 1.12;
      const ry = r * 1.18;
      return `M ${fmt(cx)} ${fmt(cy - ry)} L ${fmt(cx + rx)} ${fmt(cy)} L ${fmt(cx)} ${fmt(cy + ry)} L ${fmt(cx - rx)} ${fmt(cy)} Z`;
    }
    case 'triangle': {
      const rx = r * 1.12;
      const topY = cy - r * 1.12;
      const botY = cy + r * 0.86;
      return `M ${fmt(cx)} ${fmt(topY)} L ${fmt(cx + rx)} ${fmt(botY)} L ${fmt(cx - rx)} ${fmt(botY)} Z`;
    }
    case 'inverted-triangle': {
      const rx = r * 1.12;
      const topY = cy - r * 0.86;
      const botY = cy + r * 1.12;
      return `M ${fmt(cx - rx)} ${fmt(topY)} L ${fmt(cx + rx)} ${fmt(topY)} L ${fmt(cx)} ${fmt(botY)} Z`;
    }
    case 'square': {
      const s = r * 0.88;
      return `M ${fmt(cx - s)} ${fmt(cy - s)} L ${fmt(cx + s)} ${fmt(cy - s)} L ${fmt(cx + s)} ${fmt(cy + s)} L ${fmt(cx - s)} ${fmt(cy + s)} Z`;
    }
    case 'pentagon': {
      const rp = r * 1.12;
      const pts: string[] = [];
      for (let k = 0; k < 5; k++) {
        const angle = -Math.PI / 2 + (k * 2 * Math.PI) / 5;
        const px = cx + rp * Math.cos(angle);
        const py = cy + rp * Math.sin(angle);
        pts.push(`${k === 0 ? 'M' : 'L'} ${fmt(px)} ${fmt(py)}`);
      }
      return `${pts.join(' ')} Z`;
    }
  }
}

export function makeTipShapePrimitive(params: {
  readonly id: string;
  readonly shape: TipNodeShapeKind;
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly fill: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly opacity?: number;
  readonly meta?: SceneMetadataTag;
}): SceneCircle | ScenePath {
  const { id, shape, cx, cy, r, fill, stroke = '#FFFFFF', strokeWidth = 0.45, opacity, meta } = params;
  const padR = r * 1.18 + strokeWidth * 0.5;
  const bbox: BBox = {
    minX: cx - padR,
    minY: cy - padR,
    maxX: cx + padR,
    maxY: cy + padR,
  };

  if (shape === 'circle') {
    return {
      kind: 'circle',
      id,
      cx,
      cy,
      r,
      fill,
      stroke,
      strokeWidth,
      opacity,
      bbox,
      meta,
    };
  }

  return {
    kind: 'path',
    id,
    d: buildTipShapePathD(shape, cx, cy, r),
    fill,
    stroke,
    strokeWidth,
    lineJoin: 'round',
    opacity,
    bbox,
    meta,
  };
}
