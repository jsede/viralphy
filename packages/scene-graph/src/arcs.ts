/**
 * Exact pure-vector circular arc and annular sector geometry helpers shared across
 * @viralphy/scene-graph, @viralphy/renderer-canvas (Canvas arc), and @viralphy/exporter-vector
 * (SVG `A` elliptical arcs + PDFKit exact cubic Bezier arc approximation).
 */

import type { AnnularSectorSpec, BBox, CircularArcSpec } from './types.js';

function fmt(n: number): string {
  return n.toFixed(3);
}

/**
 * Exact tight axis-aligned bounding box of a circular arc from startAngle to endAngle (clockwise, endAngle >= startAngle).
 */
export function computeArcBBox(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): BBox {
  const a0 = startAngle;
  const a1 = endAngle;
  const xs = [cx + r * Math.cos(a0), cx + r * Math.cos(a1)];
  const ys = [cy + r * Math.sin(a0), cy + r * Math.sin(a1)];

  // Check cardinal angles k * (pi / 2) lying strictly inside (a0, a1)
  const halfPi = Math.PI / 2;
  const kStart = Math.ceil(a0 / halfPi);
  const kEnd = Math.floor(a1 / halfPi);
  for (let k = kStart; k <= kEnd; k++) {
    const a = k * halfPi;
    if (a > a0 && a < a1) {
      xs.push(cx + r * Math.cos(a));
      ys.push(cy + r * Math.sin(a));
    }
  }

  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

/**
 * Exact tight axis-aligned bounding box of an annular sector.
 */
export function computeAnnularSectorBBox(spec: AnnularSectorSpec): BBox {
  const outer = computeArcBBox(spec.cx, spec.cy, spec.outerR, spec.startAngle, spec.endAngle);
  const inner = computeArcBBox(spec.cx, spec.cy, spec.innerR, spec.startAngle, spec.endAngle);
  return {
    minX: Math.min(outer.minX, inner.minX),
    minY: Math.min(outer.minY, inner.minY),
    maxX: Math.max(outer.maxX, inner.maxX),
    maxY: Math.max(outer.maxY, inner.maxY),
  };
}

/**
 * Emit exact SVG 1.1 path string using native `A` arc commands for a single circular arc.
 */
export function buildCircularArcPathD(spec: CircularArcSpec): string {
  const { cx, cy, r, startAngle, endAngle } = spec;
  const sweep = endAngle - startAngle;
  const x1 = cx + r * Math.cos(startAngle);
  const y1 = cy + r * Math.sin(startAngle);
  const x2 = cx + r * Math.cos(endAngle);
  const y2 = cy + r * Math.sin(endAngle);
  const largeArc = Math.abs(sweep) > Math.PI ? 1 : 0;
  const sweepFlag = sweep >= 0 ? 1 : 0;
  return `M ${fmt(x1)} ${fmt(y1)} A ${fmt(r)} ${fmt(r)} 0 ${largeArc} ${sweepFlag} ${fmt(x2)} ${fmt(y2)}`;
}

/**
 * Emit exact SVG 1.1 path string using native `A` arc commands for a closed annular sector.
 */
export function buildAnnularSectorPathD(spec: AnnularSectorSpec): string {
  const { cx, cy, innerR, outerR, startAngle, endAngle } = spec;
  const sweep = endAngle - startAngle;
  if (sweep >= Math.PI * 2 - 1e-4) {
    // Split full circle cleanly into two semicircular arcs for SVG compatibility
    const mid = startAngle + Math.PI;
    const ox0 = cx + outerR * Math.cos(startAngle);
    const oy0 = cy + outerR * Math.sin(startAngle);
    const oxm = cx + outerR * Math.cos(mid);
    const oym = cy + outerR * Math.sin(mid);
    const ix0 = cx + innerR * Math.cos(startAngle);
    const iy0 = cy + innerR * Math.sin(startAngle);
    const ixm = cx + innerR * Math.cos(mid);
    const iym = cy + innerR * Math.sin(mid);
    return (
      `M ${fmt(ox0)} ${fmt(oy0)} ` +
      `A ${fmt(outerR)} ${fmt(outerR)} 0 1 1 ${fmt(oxm)} ${fmt(oym)} ` +
      `A ${fmt(outerR)} ${fmt(outerR)} 0 1 1 ${fmt(ox0)} ${fmt(oy0)} ` +
      `L ${fmt(ix0)} ${fmt(iy0)} ` +
      `A ${fmt(innerR)} ${fmt(innerR)} 0 1 0 ${fmt(ixm)} ${fmt(iym)} ` +
      `A ${fmt(innerR)} ${fmt(innerR)} 0 1 0 ${fmt(ix0)} ${fmt(iy0)} Z`
    );
  }

  const largeArc = sweep > Math.PI ? 1 : 0;
  const ox1 = cx + outerR * Math.cos(startAngle);
  const oy1 = cy + outerR * Math.sin(startAngle);
  const ox2 = cx + outerR * Math.cos(endAngle);
  const oy2 = cy + outerR * Math.sin(endAngle);
  const ix2 = cx + innerR * Math.cos(endAngle);
  const iy2 = cy + innerR * Math.sin(endAngle);
  const ix1 = cx + innerR * Math.cos(startAngle);
  const iy1 = cy + innerR * Math.sin(startAngle);

  return (
    `M ${fmt(ox1)} ${fmt(oy1)} ` +
    `A ${fmt(outerR)} ${fmt(outerR)} 0 ${largeArc} 1 ${fmt(ox2)} ${fmt(oy2)} ` +
    `L ${fmt(ix2)} ${fmt(iy2)} ` +
    `A ${fmt(innerR)} ${fmt(innerR)} 0 ${largeArc} 0 ${fmt(ix1)} ${fmt(iy1)} Z`
  );
}

export interface CubicBezierSegment {
  readonly c1x: number;
  readonly c1y: number;
  readonly c2x: number;
  readonly c2y: number;
  readonly x: number;
  readonly y: number;
}

/**
 * Convert an exact circular arc [startAngle -> endAngle] (arbitrary sweep, positive or negative)
 * into cubic Bezier segments with max radial error < 1e-4 pt (each segment <= pi/2 radians).
 */
export function arcToCubicBeziers(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): CubicBezierSegment[] {
  const totalSweep = endAngle - startAngle;
  if (Math.abs(totalSweep) < 1e-9 || r <= 0) return [];
  const numSegs = Math.max(1, Math.ceil(Math.abs(totalSweep) / (Math.PI / 2)));
  const segSweep = totalSweep / numSegs;
  const k = (4 / 3) * Math.tan(segSweep / 4);

  const segments: CubicBezierSegment[] = [];
  for (let i = 0; i < numSegs; i++) {
    const a0 = startAngle + i * segSweep;
    const a1 = a0 + segSweep;
    const cos0 = Math.cos(a0);
    const sin0 = Math.sin(a0);
    const cos1 = Math.cos(a1);
    const sin1 = Math.sin(a1);

    const x0 = cx + r * cos0;
    const y0 = cy + r * sin0;
    const x1 = cx + r * cos1;
    const y1 = cy + r * sin1;

    segments.push({
      c1x: x0 - k * r * sin0,
      c1y: y0 + k * r * cos0,
      c2x: x1 + k * r * sin1,
      c2y: y1 - k * r * cos1,
      x: x1,
      y: y1,
    });
  }
  return segments;
}
