/**
 * High-DPI PNG exporter for browser environments rendering the SceneGraph at exact print DPI.
 */

import type { SceneGraph } from '@viralphy/scene-graph';

export async function exportSceneToPngBlob(
  scene: SceneGraph,
  renderExact: (canvas: HTMLCanvasElement, scene: SceneGraph, dpi: number) => void,
  dpi = 300
): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('exportSceneToPngBlob requires a browser DOM canvas.');
  }
  const canvas = document.createElement('canvas');
  renderExact(canvas, scene, dpi);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode high-DPI PNG blob.'));
    }, 'image/png');
  });
}
