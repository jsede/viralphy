/// <reference path="./rbush.d.ts" />
/**
 * O(log N) R-tree spatial index (rbush) over SceneGraph interactive primitives
 * supporting hover hit-testing, click-to-reroot / click-to-inspect, and box brush selection.
 */

import RBush from 'rbush';
import type { BBox, SceneGraph, SceneLayerName, SceneNode } from '@viralphy/scene-graph';

export interface SpatialHitItem {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly layer: SceneLayerName;
  readonly node: SceneNode;
  readonly priority: number;
}

function rolePriority(role: string | undefined): number {
  switch (role) {
    case 'collapsed-clade':
      return 100;
    case 'mutation-pill':
    case 'lollipop-dot':
    case 'lollipop-label':
      return 94;
    case 'node-support':
      return 90;
    case 'tip-marker':
      return 88;
    case 'tip-label':
      return 85;
    case 'branch':
      return 80;
    case 'hpd-bar':
      return 65;
    case 'recomb-bar':
      return 60;
    case 'genome-orf':
      return 55;
    case 'track-cell':
    case 'ring-sector':
      return 45;
    default:
      return 10;
  }
}

export class SceneSpatialIndex {
  private readonly tree = new RBush<SpatialHitItem>();

  constructor(scene?: SceneGraph) {
    if (scene) {
      this.rebuild(scene);
    }
  }

  rebuild(scene: SceneGraph): void {
    this.tree.clear();
    const items: SpatialHitItem[] = [];

    for (const layer of scene.layers) {
      if (layer.name === 'background' || layer.name === 'grid-and-axes' || layer.name === 'legends') {
        continue;
      }
      for (const node of layer.nodes) {
        if (!node.meta?.interactive) continue;
        // Pad hairline branches & tip markers slightly so hovering/clicking feels effortless
        const pad =
          node.kind === 'line'
            ? 2.5
            : node.kind === 'circle'
              ? 2.0
              : node.kind === 'path' && (node.meta.role === 'branch' || node.meta.role === 'tip-marker')
                ? 2.0
                : 0.8;
        items.push({
          minX: node.bbox.minX - pad,
          minY: node.bbox.minY - pad,
          maxX: node.bbox.maxX + pad,
          maxY: node.bbox.maxY + pad,
          layer: layer.name,
          node,
          priority: rolePriority(node.meta.role),
        });
      }
    }

    if (items.length > 0) {
      this.tree.load(items);
    }
  }

  /**
   * Return the highest-priority interactive SceneNode at print-pt coordinate (xPt, yPt).
   */
  hitTestPoint(xPt: number, yPt: number, tolerancePt = 2.0): SpatialHitItem | null {
    const candidates = this.tree.search({
      minX: xPt - tolerancePt,
      minY: yPt - tolerancePt,
      maxX: xPt + tolerancePt,
      maxY: yPt + tolerancePt,
    });
    if (candidates.length === 0) return null;

    let best = candidates[0]!;
    let bestScore = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i]!;
      const cx = (c.node.bbox.minX + c.node.bbox.maxX) / 2;
      const cy = (c.node.bbox.minY + c.node.bbox.maxY) / 2;
      const dist = Math.hypot(xPt - cx, yPt - cy);
      const score = c.priority * 10 - dist;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  /**
   * Return all interactive elements intersecting a rectangular brush box in print-pt coordinates.
   */
  searchBox(box: BBox): SpatialHitItem[] {
    return this.tree.search({
      minX: Math.min(box.minX, box.maxX),
      minY: Math.min(box.minY, box.maxY),
      maxX: Math.max(box.minX, box.maxX),
      maxY: Math.max(box.minY, box.maxY),
    });
  }
}
