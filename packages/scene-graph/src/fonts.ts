/**
 * Bundled Arial-metric-identical Liberation Sans TrueType fonts (SIL OFL 1.1)
 * and exact fontkit text metric measurer shared across Canvas 2D, SVG, and PDFKit.
 * Decodes synchronously from embedded base64 so zero network fetch() occurs under connect-src 'none'.
 */

import * as fontkit from 'fontkit';
import type { Font } from 'fontkit';
import { LIBERATION_SANS_BOLD_B64, LIBERATION_SANS_REGULAR_B64 } from './fontData.js';
import type { FontWeight } from './types.js';

function decodeBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(b64);
  const len = binary.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

let cachedRegularBytes: Uint8Array | null = null;
let cachedBoldBytes: Uint8Array | null = null;
let cachedRegularFont: Font | null = null;
let cachedBoldFont: Font | null = null;
let browserFontsPromise: Promise<void> | null = null;

export function getLiberationSansBytes(weight: FontWeight = 'normal'): Uint8Array {
  if (weight === 'bold') {
    if (!cachedBoldBytes) cachedBoldBytes = decodeBase64(LIBERATION_SANS_BOLD_B64);
    return cachedBoldBytes;
  }
  if (!cachedRegularBytes) cachedRegularBytes = decodeBase64(LIBERATION_SANS_REGULAR_B64);
  return cachedRegularBytes;
}

export function getFontkitFont(weight: FontWeight = 'normal'): Font {
  if (weight === 'bold') {
    if (!cachedBoldFont) {
      cachedBoldFont = fontkit.create(getLiberationSansBytes('bold')) as Font;
    }
    return cachedBoldFont;
  }
  if (!cachedRegularFont) {
    cachedRegularFont = fontkit.create(getLiberationSansBytes('normal')) as Font;
  }
  return cachedRegularFont;
}

export interface TextMetricsPt {
  readonly width: number;
  readonly ascent: number;
  readonly descent: number;
  readonly lineHeight: number;
}

// Lightweight LRU-bounded measurement cache for rapid 5,000-tip layout recomputation
const measureCache = new Map<string, number>();
const MAX_CACHE_ENTRIES = 12_000;

export function measureTextPt(text: string, fontSizePt: number, weight: FontWeight = 'normal'): TextMetricsPt {
  const font = getFontkitFont(weight);
  const scale = fontSizePt / font.unitsPerEm;
  const ascent = font.ascent * scale;
  const descent = Math.abs(font.descent) * scale;
  const lineHeight = (font.ascent - font.descent) * scale;

  if (!text) {
    return { width: 0, ascent, descent, lineHeight };
  }

  const key = `${weight === 'bold' ? 'B' : 'R'}|${text}`;
  let advanceUnits = measureCache.get(key);
  if (advanceUnits === undefined) {
    const run = font.layout(text);
    advanceUnits = run.advanceWidth;
    if (measureCache.size >= MAX_CACHE_ENTRIES) {
      measureCache.clear();
    }
    measureCache.set(key, advanceUnits);
  }

  return {
    width: advanceUnits * scale,
    ascent,
    descent,
    lineHeight,
  };
}

/**
 * Truncate text cleanly with an ellipsis ('…') so its exact fontkit width never exceeds maxWidthPt.
 */
export function fitTextToWidth(
  text: string,
  maxWidthPt: number,
  fontSizePt: number,
  weight: FontWeight = 'normal'
): { text: string; metrics: TextMetricsPt } {
  const full = measureTextPt(text, fontSizePt, weight);
  if (full.width <= maxWidthPt || maxWidthPt <= 0) {
    return { text, metrics: full };
  }

  const ellipsis = '…';
  const ellW = measureTextPt(ellipsis, fontSizePt, weight).width;
  if (ellW >= maxWidthPt) {
    return { text: '', metrics: measureTextPt('', fontSizePt, weight) };
  }

  // Binary search longest prefix that fits with ellipsis
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const candidate = text.slice(0, mid) + ellipsis;
    if (measureTextPt(candidate, fontSizePt, weight).width <= maxWidthPt) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const fitted = lo > 0 ? text.slice(0, lo) + ellipsis : '';
  return { text: fitted, metrics: measureTextPt(fitted, fontSizePt, weight) };
}

interface BrowserFontFaceCtor {
  new (family: string, source: ArrayBuffer, descriptors?: { weight?: string; style?: string }): {
    load(): Promise<unknown>;
  };
}

interface BrowserDocumentFonts {
  fonts?: {
    add(face: unknown): void;
    ready: Promise<unknown>;
  };
}

/**
 * Register the exact bundled Liberation Sans TTF binaries into document.fonts in the browser
 * using ArrayBuffer directly (zero network fetch; compliant with connect-src 'none').
 */
export function registerBrowserFonts(): Promise<void> {
  const g = globalThis as unknown as {
    document?: BrowserDocumentFonts;
    FontFace?: BrowserFontFaceCtor;
  };
  if (!g.document?.fonts || !g.FontFace) {
    return Promise.resolve();
  }
  const FontFaceCtor = g.FontFace;
  const docFonts = g.document.fonts;
  if (!browserFontsPromise) {
    browserFontsPromise = (async () => {
      const regBytes = getLiberationSansBytes('normal');
      const boldBytes = getLiberationSansBytes('bold');
      const regBuf = regBytes.slice().buffer;
      const boldBuf = boldBytes.slice().buffer;

      const regFace = new FontFaceCtor('Liberation Sans', regBuf, {
        weight: '400',
        style: 'normal',
      });
      const boldFace = new FontFaceCtor('Liberation Sans', boldBuf, {
        weight: '700',
        style: 'normal',
      });

      const [loadedReg, loadedBold] = await Promise.all([regFace.load(), boldFace.load()]);
      docFonts.add(loadedReg);
      docFonts.add(loadedBold);
      await docFonts.ready;
    })();
  }
  return browserFontsPromise;
}
