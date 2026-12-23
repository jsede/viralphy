/**
 * 100% Local Strip-Based Baseline TIFF 6.0 Encoder with Lossless LZW Compression.
 * - True vector-to-target-DPI rasterization (300 / 600 DPI / custom DPI)
 * - 8-bit RGB (3 samples/pixel, opaque #FFFFFF background, zero alpha) & 8-bit Greyscale (1 sample/pixel, BlackIsZero)
 * - Strictly ascending Baseline TIFF 6.0 IFD tags (ImageWidth..Software/Predictor)
 * - Strip-by-strip rendering for low peak memory, progress updates, and AbortSignal cancellation
 * - Never silently downsamples DPI; throws RasterMemoryLimitError with concrete alternatives
 */

import type { TiffColorMode, TiffCompressionMode } from '@viralphy/core';
import type { SceneGraph } from '@viralphy/scene-graph';
import { applyHorizontalPredictor, compressTiffLzw } from './lzw.js';

export interface PhysicalPixelDimensions {
  readonly widthPx: number;
  readonly heightPx: number;
}

/**
 * Compute exact integer pixel bounds from physical print millimetres and DPI.
 * Matches published exact bounds (e.g. PLOS 66.8–190.5 mm at 300 DPI = 789–2,250 px).
 */
export function computePhysicalPixelDimensions(
  widthMm: number,
  heightMm: number,
  dpi: number
): PhysicalPixelDimensions {
  const safeDpi = Math.max(72, Math.round(dpi));
  return {
    widthPx: Math.max(1, Math.round((widthMm * safeDpi) / 25.4)),
    heightPx: Math.max(1, Math.round((heightMm * safeDpi) / 25.4)),
  };
}

/**
 * Estimate full-page raw 32-bit RGBA buffer size in bytes (for upfront memory guardrails).
 */
export function estimateRasterRawBytes(widthPx: number, heightPx: number): number {
  return widthPx * heightPx * 4;
}

export class RasterMemoryLimitError extends Error {
  readonly estimatedRawBytes: number;
  readonly maxRawBytes: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly dpi: number;

  constructor(params: {
    widthPx: number;
    heightPx: number;
    dpi: number;
    estimatedRawBytes: number;
    maxRawBytes: number;
  }) {
    const estMiB = (params.estimatedRawBytes / (1024 * 1024)).toFixed(1);
    const maxMiB = (params.maxRawBytes / (1024 * 1024)).toFixed(0);
    super(
      `Requested ${params.dpi} DPI raster (${params.widthPx.toLocaleString()} × ${params.heightPx.toLocaleString()} px, ~${estMiB} MiB raw) exceeds the ${maxMiB} MiB browser safety limit. ` +
        `Try exporting at 300 DPI or use Editable Vector PDF instead (viralphy never silently lowers DPI).`
    );
    this.name = 'RasterMemoryLimitError';
    this.estimatedRawBytes = params.estimatedRawBytes;
    this.maxRawBytes = params.maxRawBytes;
    this.widthPx = params.widthPx;
    this.heightPx = params.heightPx;
    this.dpi = params.dpi;
  }
}

/**
 * Flatten an RGBA canvas pixel buffer cleanly onto opaque #FFFFFF white (zero alpha channel),
 * emitting either 8-bit RGB (3 bytes/px) or 8-bit luminance Greyscale (1 byte/px, Rec. 709).
 */
export function rgbaStripToTiffPixels(
  rgba: Uint8ClampedArray | Uint8Array,
  pixelCount: number,
  colorMode: TiffColorMode
): Uint8Array {
  if (colorMode === 'greyscale') {
    const out = new Uint8Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      const o = i * 4;
      const a = rgba[o + 3]!;
      let r = rgba[o]!;
      let g = rgba[o + 1]!;
      let b = rgba[o + 2]!;
      if (a < 255) {
        const af = a / 255;
        const inv = 255 * (1 - af);
        r = Math.round(r * af + inv);
        g = Math.round(g * af + inv);
        b = Math.round(b * af + inv);
      }
      out[i] = Math.max(0, Math.min(255, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)));
    }
    return out;
  }

  const out = new Uint8Array(pixelCount * 3);
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    const d = i * 3;
    const a = rgba[o + 3]!;
    if (a === 255) {
      out[d] = rgba[o]!;
      out[d + 1] = rgba[o + 1]!;
      out[d + 2] = rgba[o + 2]!;
    } else {
      const af = a / 255;
      const inv = 255 * (1 - af);
      out[d] = Math.round(rgba[o]! * af + inv);
      out[d + 1] = Math.round(rgba[o + 1]! * af + inv);
      out[d + 2] = Math.round(rgba[o + 2]! * af + inv);
    }
  }
  return out;
}

export interface EncodeTiffStripsInput {
  readonly width: number;
  readonly height: number;
  readonly dpi: number;
  readonly colorMode: TiffColorMode;
  readonly compression: TiffCompressionMode;
  /** Optional LZW predictor (1 = None default for universal compatibility; 2 = Horizontal Differencing) */
  readonly predictor?: 1 | 2;
  readonly rowsPerStrip: number;
  /** Uncompressed per-strip pixel buffers (already RGB 3-byte or Greyscale 1-byte per pixel) */
  readonly rawStrips: readonly Uint8Array[];
  readonly software?: string;
}

interface IfdEntry {
  readonly tag: number;
  readonly type: number; // 2=ASCII, 3=SHORT, 4=LONG, 5=RATIONAL
  readonly count: number;
  readonly inlineValue?: number;
  readonly externalBytes?: Uint8Array;
}

const TIFF_TYPE_ASCII = 2;
const TIFF_TYPE_SHORT = 3;
const TIFF_TYPE_LONG = 4;
const TIFF_TYPE_RATIONAL = 5;

function u16ArrayLE(values: readonly number[]): Uint8Array {
  const buf = new Uint8Array(values.length * 2);
  const dv = new DataView(buf.buffer);
  for (let i = 0; i < values.length; i++) {
    dv.setUint16(i * 2, values[i]!, true);
  }
  return buf;
}

function u32ArrayLE(values: readonly number[]): Uint8Array {
  const buf = new Uint8Array(values.length * 4);
  const dv = new DataView(buf.buffer);
  for (let i = 0; i < values.length; i++) {
    dv.setUint32(i * 4, values[i]!, true);
  }
  return buf;
}

function rationalLE(numerator: number, denominator: number): Uint8Array {
  const buf = new Uint8Array(8);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, numerator >>> 0, true);
  dv.setUint32(4, denominator >>> 0, true);
  return buf;
}

function asciiBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length + 1);
  for (let i = 0; i < text.length; i++) {
    bytes[i] = text.charCodeAt(i) & 0x7f;
  }
  bytes[text.length] = 0; // NUL terminator
  return bytes;
}

/**
 * Encode pre-flattened RGB or Greyscale pixel strips into a strict Baseline TIFF 6.0 binary.
 * Emits all required IFD tags in strictly ascending tag-ID order.
 */
export function encodeStripsToTiff6(input: EncodeTiffStripsInput): Uint8Array {
  const { width, height, colorMode, compression, rowsPerStrip, rawStrips } = input;
  const dpi = Math.max(1, Math.round(input.dpi));
  const samplesPerPixel = colorMode === 'greyscale' ? 1 : 3;
  const photometric = colorMode === 'greyscale' ? 1 : 2; // 1=BlackIsZero, 2=RGB
  const compressionTag = compression === 'lzw' ? 5 : 1;
  const predictor: 1 | 2 = compression === 'lzw' ? (input.predictor ?? 1) : 1;
  const softwareStr = input.software ?? 'viralphy v0.9';

  const encodedStrips: Uint8Array[] = [];
  for (let s = 0; s < rawStrips.length; s++) {
    const raw = rawStrips[s]!;
    const stripRows = Math.min(rowsPerStrip, height - s * rowsPerStrip);
    if (compression === 'lzw') {
      const prepared =
        predictor === 2
          ? applyHorizontalPredictor(raw, width, stripRows, samplesPerPixel)
          : raw;
      encodedStrips.push(compressTiffLzw(prepared));
    } else {
      encodedStrips.push(raw);
    }
  }

  const numStrips = encodedStrips.length;
  const stripByteCounts = encodedStrips.map((st) => st.byteLength);

  // Layout:
  // [0..7]     TIFF Header ("II", 42, ifdOffset = 8)
  // [8..]      IFD (2-byte count + 12*N entries + 4-byte nextIfd=0)
  // [extBase]  External IFD values (word-aligned)
  // [dataBase] Strip pixel payloads (word-aligned)
  const softwareData = asciiBytes(softwareStr);
  const bpsData = colorMode === 'rgb' ? u16ArrayLE([8, 8, 8]) : undefined;
  const xResData = rationalLE(dpi, 1);
  const yResData = rationalLE(dpi, 1);

  // Placeholder stripOffsets (filled once exact dataBase is known)
  const stripOffsetsPlaceholder = new Array<number>(numStrips).fill(0);

  const buildEntries = (stripOffsets: readonly number[]): IfdEntry[] => {
    const list: IfdEntry[] = [
      { tag: 256, type: TIFF_TYPE_LONG, count: 1, inlineValue: width },
      { tag: 257, type: TIFF_TYPE_LONG, count: 1, inlineValue: height },
      colorMode === 'rgb'
        ? { tag: 258, type: TIFF_TYPE_SHORT, count: 3, externalBytes: bpsData }
        : { tag: 258, type: TIFF_TYPE_SHORT, count: 1, inlineValue: 8 },
      { tag: 259, type: TIFF_TYPE_SHORT, count: 1, inlineValue: compressionTag },
      { tag: 262, type: TIFF_TYPE_SHORT, count: 1, inlineValue: photometric },
      numStrips === 1
        ? { tag: 273, type: TIFF_TYPE_LONG, count: 1, inlineValue: stripOffsets[0]! }
        : { tag: 273, type: TIFF_TYPE_LONG, count: numStrips, externalBytes: u32ArrayLE(stripOffsets) },
      { tag: 274, type: TIFF_TYPE_SHORT, count: 1, inlineValue: 1 }, // Orientation: TopLeft
      { tag: 277, type: TIFF_TYPE_SHORT, count: 1, inlineValue: samplesPerPixel },
      { tag: 278, type: TIFF_TYPE_LONG, count: 1, inlineValue: rowsPerStrip },
      numStrips === 1
        ? { tag: 279, type: TIFF_TYPE_LONG, count: 1, inlineValue: stripByteCounts[0]! }
        : { tag: 279, type: TIFF_TYPE_LONG, count: numStrips, externalBytes: u32ArrayLE(stripByteCounts) },
      { tag: 282, type: TIFF_TYPE_RATIONAL, count: 1, externalBytes: xResData },
      { tag: 283, type: TIFF_TYPE_RATIONAL, count: 1, externalBytes: yResData },
    ];
    if (colorMode === 'rgb') {
      list.push({ tag: 284, type: TIFF_TYPE_SHORT, count: 1, inlineValue: 1 }); // PlanarConfiguration: Chunky
    }
    list.push({ tag: 296, type: TIFF_TYPE_SHORT, count: 1, inlineValue: 2 }); // ResolutionUnit: Inch
    list.push(
      softwareData.byteLength <= 4
        ? {
            tag: 305,
            type: TIFF_TYPE_ASCII,
            count: softwareData.byteLength,
            inlineValue:
              (softwareData[0] ?? 0) |
              ((softwareData[1] ?? 0) << 8) |
              ((softwareData[2] ?? 0) << 16) |
              ((softwareData[3] ?? 0) << 24),
          }
        : { tag: 305, type: TIFF_TYPE_ASCII, count: softwareData.byteLength, externalBytes: softwareData }
    );
    if (compression === 'lzw') {
      list.push({ tag: 317, type: TIFF_TYPE_SHORT, count: 1, inlineValue: predictor });
    }
    return list;
  };

  const probeEntries = buildEntries(stripOffsetsPlaceholder);
  // Assert strictly ascending tag order (TIFF 6.0 invariant)
  for (let i = 1; i < probeEntries.length; i++) {
    if (probeEntries[i]!.tag <= probeEntries[i - 1]!.tag) {
      throw new Error(`Internal TIFF IFD tag ordering bug: ${probeEntries[i - 1]!.tag} >= ${probeEntries[i]!.tag}`);
    }
  }

  const ifdOffset = 8;
  const ifdBytes = 2 + probeEntries.length * 12 + 4;
  let extCursor = ifdOffset + ifdBytes;
  if (extCursor & 1) extCursor++;

  for (const e of probeEntries) {
    if (e.externalBytes) {
      extCursor += e.externalBytes.byteLength;
      if (extCursor & 1) extCursor++;
    }
  }

  let dataCursor = extCursor;
  const stripOffsets: number[] = [];
  for (let s = 0; s < numStrips; s++) {
    stripOffsets.push(dataCursor);
    dataCursor += encodedStrips[s]!.byteLength;
    if (dataCursor & 1) dataCursor++;
  }

  const totalBytes = dataCursor;
  const finalEntries = buildEntries(stripOffsets);
  const out = new Uint8Array(totalBytes);
  const dv = new DataView(out.buffer);

  // Header: Little-Endian ("II"), magic 42, first IFD offset
  out[0] = 0x49; // 'I'
  out[1] = 0x49; // 'I'
  dv.setUint16(2, 42, true);
  dv.setUint32(4, ifdOffset, true);

  // Write IFD
  dv.setUint16(ifdOffset, finalEntries.length, true);
  let entryPos = ifdOffset + 2;
  let writeExtPos = ifdOffset + ifdBytes;
  if (writeExtPos & 1) writeExtPos++;

  for (const e of finalEntries) {
    dv.setUint16(entryPos, e.tag, true);
    dv.setUint16(entryPos + 2, e.type, true);
    dv.setUint32(entryPos + 4, e.count, true);
    if (e.externalBytes) {
      dv.setUint32(entryPos + 8, writeExtPos, true);
      out.set(e.externalBytes, writeExtPos);
      writeExtPos += e.externalBytes.byteLength;
      if (writeExtPos & 1) writeExtPos++;
    } else if (e.type === TIFF_TYPE_SHORT && e.count === 1) {
      dv.setUint16(entryPos + 8, e.inlineValue ?? 0, true);
      dv.setUint16(entryPos + 10, 0, true);
    } else {
      dv.setUint32(entryPos + 8, (e.inlineValue ?? 0) >>> 0, true);
    }
    entryPos += 12;
  }
  dv.setUint32(entryPos, 0, true); // Next IFD offset = 0 (single-page TIFF)

  // Write strip payloads
  for (let s = 0; s < numStrips; s++) {
    out.set(encodedStrips[s]!, stripOffsets[s]!);
  }

  return out;
}

export interface ParsedTiff6Header {
  readonly byteOrder: 'II' | 'MM';
  readonly magic: number;
  readonly tagIds: readonly number[];
  readonly width: number;
  readonly height: number;
  readonly bitsPerSample: readonly number[];
  readonly compression: number;
  readonly photometric: number;
  readonly orientation: number;
  readonly samplesPerPixel: number;
  readonly rowsPerStrip: number;
  readonly xResolution: readonly [number, number];
  readonly yResolution: readonly [number, number];
  readonly resolutionUnit: number;
  readonly software: string;
  readonly predictor: number | null;
  readonly stripOffsets: readonly number[];
  readonly stripByteCounts: readonly number[];
}

/**
 * Lightweight Baseline TIFF 6.0 IFD inspector for deterministic unit tests.
 */
export function parseTiff6Header(bytes: Uint8Array): ParsedTiff6Header {
  if (bytes.byteLength < 16) throw new Error('Invalid TIFF: file too short.');
  const b0 = String.fromCharCode(bytes[0]!);
  const b1 = String.fromCharCode(bytes[1]!);
  const order = `${b0}${b1}`;
  if (order !== 'II' && order !== 'MM') throw new Error(`Invalid TIFF byte order: ${order}`);
  const le = order === 'II';
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = dv.getUint16(2, le);
  if (magic !== 42) throw new Error(`Invalid TIFF magic: ${magic}`);
  const ifdOff = dv.getUint32(4, le);
  const numEntries = dv.getUint16(ifdOff, le);

  const tagIds: number[] = [];
  let width = 0;
  let height = 0;
  let bitsPerSample: number[] = [];
  let compression = 0;
  let photometric = 0;
  let orientation = 0;
  let samplesPerPixel = 0;
  let rowsPerStrip = 0;
  let xResolution: [number, number] = [0, 1];
  let yResolution: [number, number] = [0, 1];
  let resolutionUnit = 0;
  let software = '';
  let predictor: number | null = null;
  let stripOffsets: number[] = [];
  let stripByteCounts: number[] = [];

  for (let i = 0; i < numEntries; i++) {
    const pos = ifdOff + 2 + i * 12;
    const tag = dv.getUint16(pos, le);
    const type = dv.getUint16(pos + 2, le);
    const count = dv.getUint32(pos + 4, le);
    const valOff = pos + 8;
    tagIds.push(tag);

    const readShort = () => dv.getUint16(valOff, le);
    const readLong = () => dv.getUint32(valOff, le);
    const readLongArray = (): number[] => {
      if (count === 1) return [readLong()];
      const off = readLong();
      const arr: number[] = [];
      for (let k = 0; k < count; k++) arr.push(dv.getUint32(off + k * 4, le));
      return arr;
    };
    const readShortArray = (): number[] => {
      if (count === 1) return [readShort()];
      if (count === 2) return [dv.getUint16(valOff, le), dv.getUint16(valOff + 2, le)];
      const off = readLong();
      const arr: number[] = [];
      for (let k = 0; k < count; k++) arr.push(dv.getUint16(off + k * 2, le));
      return arr;
    };
    const readRational = (): [number, number] => {
      const off = readLong();
      return [dv.getUint32(off, le), dv.getUint32(off + 4, le)];
    };

    switch (tag) {
      case 256:
        width = type === TIFF_TYPE_SHORT ? readShort() : readLong();
        break;
      case 257:
        height = type === TIFF_TYPE_SHORT ? readShort() : readLong();
        break;
      case 258:
        bitsPerSample = readShortArray();
        break;
      case 259:
        compression = readShort();
        break;
      case 262:
        photometric = readShort();
        break;
      case 273:
        stripOffsets = readLongArray();
        break;
      case 274:
        orientation = readShort();
        break;
      case 277:
        samplesPerPixel = readShort();
        break;
      case 278:
        rowsPerStrip = type === TIFF_TYPE_SHORT ? readShort() : readLong();
        break;
      case 279:
        stripByteCounts = readLongArray();
        break;
      case 282:
        xResolution = readRational();
        break;
      case 283:
        yResolution = readRational();
        break;
      case 296:
        resolutionUnit = readShort();
        break;
      case 305: {
        const start = count <= 4 ? valOff : readLong();
        let s = '';
        for (let k = 0; k < count; k++) {
          const ch = bytes[start + k]!;
          if (ch === 0) break;
          s += String.fromCharCode(ch);
        }
        software = s;
        break;
      }
      case 317:
        predictor = readShort();
        break;
    }
  }

  return {
    byteOrder: order,
    magic,
    tagIds,
    width,
    height,
    bitsPerSample,
    compression,
    photometric,
    orientation,
    samplesPerPixel,
    rowsPerStrip,
    xResolution,
    yResolution,
    resolutionUnit,
    software,
    predictor,
    stripOffsets,
    stripByteCounts,
  };
}

export interface TiffExportProgress {
  readonly completedStrips: number;
  readonly totalStrips: number;
  readonly percent: number;
  readonly stage: 'rendering' | 'encoding' | 'done';
}

export interface TiffExportOptions {
  readonly dpi?: number;
  readonly colorMode?: TiffColorMode;
  readonly compression?: TiffCompressionMode;
  readonly predictor?: 1 | 2;
  readonly rowsPerStrip?: number;
  /** Upfront peak raw full-page RGBA guardrail (default 180 MiB) */
  readonly maxRawBytes?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: TiffExportProgress) => void;
  readonly software?: string;
}

export interface TiffExportResult {
  readonly bytes: Uint8Array;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly dpi: number;
  readonly colorMode: TiffColorMode;
  readonly compression: TiffCompressionMode;
  readonly stripCount: number;
  readonly estimatedRawBytes: number;
}

export type StripRasterizerFn = (
  scene: SceneGraph,
  stripY: number,
  stripHeight: number,
  widthPx: number,
  heightPx: number,
  dpi: number
) => Uint8ClampedArray | Uint8Array;

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('TIFF export cancelled by user.');
    err.name = 'AbortError';
    throw err;
  }
}

/**
 * Strip-based SceneGraph -> Baseline TIFF 6.0 async exporter.
 * Works in Browser (via Canvas 2D strip rasterizer) and Node.js (via custom strip rasterizer in tests).
 */
export async function exportSceneToTiff(
  scene: SceneGraph,
  renderStripRgba: StripRasterizerFn,
  options: TiffExportOptions = {}
): Promise<TiffExportResult> {
  const dpi = Math.max(72, Math.round(options.dpi ?? 300));
  const colorMode: TiffColorMode = options.colorMode ?? 'rgb';
  const compression: TiffCompressionMode = options.compression ?? 'lzw';
  const rowsPerStrip = Math.max(16, Math.min(1024, Math.round(options.rowsPerStrip ?? 256)));
  const maxRawBytes = options.maxRawBytes ?? 180 * 1024 * 1024; // ~180 MiB raw RGBA (~45 MP)

  const { widthPx, heightPx } = computePhysicalPixelDimensions(scene.widthMm, scene.heightMm, dpi);
  const estimatedRawBytes = estimateRasterRawBytes(widthPx, heightPx);

  if (estimatedRawBytes > maxRawBytes) {
    throw new RasterMemoryLimitError({
      widthPx,
      heightPx,
      dpi,
      estimatedRawBytes,
      maxRawBytes,
    });
  }

  throwIfAborted(options.signal);

  const totalStrips = Math.ceil(heightPx / rowsPerStrip);
  const rawStrips: Uint8Array[] = [];

  for (let s = 0; s < totalStrips; s++) {
    throwIfAborted(options.signal);
    const stripY = s * rowsPerStrip;
    const stripH = Math.min(rowsPerStrip, heightPx - stripY);
    const rgba = renderStripRgba(scene, stripY, stripH, widthPx, heightPx, dpi);
    const pixelCount = widthPx * stripH;
    rawStrips.push(rgbaStripToTiffPixels(rgba, pixelCount, colorMode));

    const completedStrips = s + 1;
    options.onProgress?.({
      completedStrips,
      totalStrips,
      percent: Math.min(92, Math.round((completedStrips / totalStrips) * 90)),
      stage: 'rendering',
    });

    // Yield to browser event loop between strips so Cancel buttons and progress remain responsive
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  throwIfAborted(options.signal);
  options.onProgress?.({
    completedStrips: totalStrips,
    totalStrips,
    percent: 95,
    stage: 'encoding',
  });

  const bytes = encodeStripsToTiff6({
    width: widthPx,
    height: heightPx,
    dpi,
    colorMode,
    compression,
    predictor: options.predictor ?? 1,
    rowsPerStrip,
    rawStrips,
    software: options.software ?? 'viralphy v0.9',
  });

  throwIfAborted(options.signal);
  options.onProgress?.({
    completedStrips: totalStrips,
    totalStrips,
    percent: 100,
    stage: 'done',
  });

  return {
    bytes,
    widthPx,
    heightPx,
    dpi,
    colorMode,
    compression,
    stripCount: totalStrips,
    estimatedRawBytes,
  };
}
