/**
 * Bundled Arial-metric-identical Liberation Sans TrueType fonts (SIL OFL 1.1)
 * and exact fontkit text metric measurer shared across Canvas 2D, SVG, and PDFKit.
 * Decodes synchronously from embedded base64 so zero network fetch() occurs under connect-src 'none'.
 */

import * as fontkit from 'fontkit';
import type { Font } from 'fontkit';
import {
  LIBERATION_SANS_BOLD_B64,
  LIBERATION_SANS_BOLD_ITALIC_B64,
  LIBERATION_SANS_ITALIC_B64,
  LIBERATION_SANS_REGULAR_B64,
} from './fontData.js';
import type { FontStyle, FontWeight } from './types.js';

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
let cachedItalicBytes: Uint8Array | null = null;
let cachedBoldItalicBytes: Uint8Array | null = null;
let cachedRegularFont: Font | null = null;
let cachedBoldFont: Font | null = null;
let cachedItalicFont: Font | null = null;
let cachedBoldItalicFont: Font | null = null;
let browserFontsPromise: Promise<void> | null = null;

export function getLiberationSansBytes(
  weight: FontWeight = 'normal',
  style: FontStyle = 'normal'
): Uint8Array {
  if (style === 'italic' && weight === 'bold') {
    if (!cachedBoldItalicBytes) cachedBoldItalicBytes = decodeBase64(LIBERATION_SANS_BOLD_ITALIC_B64);
    return cachedBoldItalicBytes;
  }
  if (style === 'italic') {
    if (!cachedItalicBytes) cachedItalicBytes = decodeBase64(LIBERATION_SANS_ITALIC_B64);
    return cachedItalicBytes;
  }
  if (weight === 'bold') {
    if (!cachedBoldBytes) cachedBoldBytes = decodeBase64(LIBERATION_SANS_BOLD_B64);
    return cachedBoldBytes;
  }
  if (!cachedRegularBytes) cachedRegularBytes = decodeBase64(LIBERATION_SANS_REGULAR_B64);
  return cachedRegularBytes;
}

export function getFontkitFont(
  weight: FontWeight = 'normal',
  style: FontStyle = 'normal'
): Font {
  if (style === 'italic' && weight === 'bold') {
    if (!cachedBoldItalicFont) {
      cachedBoldItalicFont = fontkit.create(getLiberationSansBytes('bold', 'italic')) as Font;
    }
    return cachedBoldItalicFont;
  }
  if (style === 'italic') {
    if (!cachedItalicFont) {
      cachedItalicFont = fontkit.create(getLiberationSansBytes('normal', 'italic')) as Font;
    }
    return cachedItalicFont;
  }
  if (weight === 'bold') {
    if (!cachedBoldFont) {
      cachedBoldFont = fontkit.create(getLiberationSansBytes('bold', 'normal')) as Font;
    }
    return cachedBoldFont;
  }
  if (!cachedRegularFont) {
    cachedRegularFont = fontkit.create(getLiberationSansBytes('normal', 'normal')) as Font;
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

export function measureTextPt(
  text: string,
  fontSizePt: number,
  weight: FontWeight = 'normal',
  style: FontStyle = 'normal'
): TextMetricsPt {
  const font = getFontkitFont(weight, style);
  const scale = fontSizePt / font.unitsPerEm;
  const ascent = font.ascent * scale;
  const descent = Math.abs(font.descent) * scale;
  const lineHeight = (font.ascent - font.descent) * scale;

  if (!text) {
    return { width: 0, ascent, descent, lineHeight };
  }

  const keyPrefix =
    style === 'italic' ? (weight === 'bold' ? 'BI' : 'I') : weight === 'bold' ? 'B' : 'R';
  const key = `${keyPrefix}|${text}`;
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
  weight: FontWeight = 'normal',
  style: FontStyle = 'normal'
): { text: string; metrics: TextMetricsPt } {
  const full = measureTextPt(text, fontSizePt, weight, style);
  if (full.width <= maxWidthPt || maxWidthPt <= 0) {
    return { text, metrics: full };
  }

  const ellipsis = '…';
  const ellW = measureTextPt(ellipsis, fontSizePt, weight, style).width;
  if (ellW >= maxWidthPt) {
    return { text: '', metrics: measureTextPt('', fontSizePt, weight, style) };
  }

  // Binary search longest prefix that fits with ellipsis
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const candidate = text.slice(0, mid) + ellipsis;
    if (measureTextPt(candidate, fontSizePt, weight, style).width <= maxWidthPt) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const fitted = lo > 0 ? text.slice(0, lo) + ellipsis : '';
  return { text: fitted, metrics: measureTextPt(fitted, fontSizePt, weight, style) };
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
 * Register the exact bundled Liberation Sans TTF binaries (Regular, Bold, Italic, BoldItalic) into
 * document.fonts in the browser using ArrayBuffer directly (zero network fetch; connect-src 'none').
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
      const regBytes = getLiberationSansBytes('normal', 'normal');
      const boldBytes = getLiberationSansBytes('bold', 'normal');
      const italBytes = getLiberationSansBytes('normal', 'italic');
      const boldItalBytes = getLiberationSansBytes('bold', 'italic');
      const regBuf = regBytes.slice().buffer;
      const boldBuf = boldBytes.slice().buffer;
      const italBuf = italBytes.slice().buffer;
      const boldItalBuf = boldItalBytes.slice().buffer;

      const regFace = new FontFaceCtor('Liberation Sans', regBuf, {
        weight: '400',
        style: 'normal',
      });
      const boldFace = new FontFaceCtor('Liberation Sans', boldBuf, {
        weight: '700',
        style: 'normal',
      });
      const italFace = new FontFaceCtor('Liberation Sans', italBuf, {
        weight: '400',
        style: 'italic',
      });
      const boldItalFace = new FontFaceCtor('Liberation Sans', boldItalBuf, {
        weight: '700',
        style: 'italic',
      });

      const [loadedReg, loadedBold, loadedItal, loadedBoldItal] = await Promise.all([
        regFace.load(),
        boldFace.load(),
        italFace.load(),
        boldItalFace.load(),
      ]);
      docFonts.add(loadedReg);
      docFonts.add(loadedBold);
      docFonts.add(loadedItal);
      docFonts.add(loadedBoldItal);
      await docFonts.ready;
    })();
  }
  return browserFontsPromise;
}
