/**
 * High-DPI PNG exporter rendering the SceneGraph at exact physical print DPI
 * and writing an exact PNG `pHYs` physical pixel-density metadata chunk.
 */

import type { SceneGraph } from '@viralphy/scene-graph';
import { computeCrc32 } from './zip.js';

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/**
 * Inject (or replace) the PNG `pHYs` chunk immediately after `IHDR` with exact DPI metadata
 * (`pixelsPerMeter = Math.round(dpi / 0.0254)`, `unitSpecifier = 1` = meter).
 */
export function injectPngPhysChunk(pngBytes: Uint8Array, dpi: number): Uint8Array {
  if (pngBytes.byteLength < 33) return pngBytes;
  for (let i = 0; i < 8; i++) {
    if (pngBytes[i] !== PNG_SIGNATURE[i]) return pngBytes;
  }

  const dv = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  const ihdrDataLen = dv.getUint32(8, false);
  const ihdrEnd = 8 + 12 + ihdrDataLen;
  if (ihdrEnd > pngBytes.byteLength) return pngBytes;

  // Build 9-byte pHYs payload + 12-byte chunk wrapper (total 21 bytes)
  const ppm = Math.max(1, Math.round(dpi / 0.0254));
  const physChunk = new Uint8Array(21);
  const pdv = new DataView(physChunk.buffer);
  pdv.setUint32(0, 9, false); // chunk data length
  physChunk[4] = 0x70; // 'p'
  physChunk[5] = 0x48; // 'H'
  physChunk[6] = 0x59; // 'Y'
  physChunk[7] = 0x73; // 's'
  pdv.setUint32(8, ppm, false); // pixels per unit X
  pdv.setUint32(12, ppm, false); // pixels per unit Y
  physChunk[16] = 1; // unit specifier: 1 = meters
  const crc = computeCrc32(physChunk.subarray(4, 17));
  pdv.setUint32(17, crc, false);

  // Strip any existing pHYs chunk while preserving all other chunks verbatim
  const parts: Uint8Array[] = [pngBytes.subarray(0, ihdrEnd), physChunk];
  let pos = ihdrEnd;
  while (pos + 12 <= pngBytes.byteLength) {
    const chunkLen = dv.getUint32(pos, false);
    const totalChunk = 12 + chunkLen;
    if (pos + totalChunk > pngBytes.byteLength) {
      parts.push(pngBytes.subarray(pos));
      break;
    }
    const isPhys =
      pngBytes[pos + 4] === 0x70 &&
      pngBytes[pos + 5] === 0x48 &&
      pngBytes[pos + 6] === 0x59 &&
      pngBytes[pos + 7] === 0x73;
    if (!isPhys) {
      parts.push(pngBytes.subarray(pos, pos + totalChunk));
    }
    pos += totalChunk;
  }

  let mergedLen = 0;
  for (const p of parts) mergedLen += p.byteLength;
  const out = new Uint8Array(mergedLen);
  let cursor = 0;
  for (const p of parts) {
    out.set(p, cursor);
    cursor += p.byteLength;
  }
  return out;
}

export async function exportSceneToPngBytes(
  scene: SceneGraph,
  renderExact: (canvas: HTMLCanvasElement, scene: SceneGraph, dpi: number) => void,
  dpi = 300
): Promise<Uint8Array> {
  if (typeof document === 'undefined') {
    throw new Error('exportSceneToPngBytes requires a browser DOM canvas.');
  }
  const canvas = document.createElement('canvas');
  renderExact(canvas, scene, dpi);
  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode high-DPI PNG blob.'));
    }, 'image/png');
  });
  const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
  return injectPngPhysChunk(rawBytes, dpi);
}

export async function exportSceneToPngBlob(
  scene: SceneGraph,
  renderExact: (canvas: HTMLCanvasElement, scene: SceneGraph, dpi: number) => void,
  dpi = 300
): Promise<Blob> {
  const bytes = await exportSceneToPngBytes(scene, renderExact, dpi);
  return new Blob([new Uint8Array(bytes)], { type: 'image/png' });
}
