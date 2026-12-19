/**
 * Publication-grade colorblind-safe light palettes and journal dimension presets.
 * Zero dark/neon heatmap backgrounds; Okabe-Ito categorical & light sequential ramps.
 */

import type { ContinuousPaletteName, JournalPresetId } from '@viralphy/core';
import type { JournalPresetSpec } from './types.js';

export const JOURNAL_PRESETS: Readonly<Record<JournalPresetId, JournalPresetSpec>> = {
  'single-column': {
    id: 'single-column',
    label: 'Single Column (85 mm)',
    widthMm: 85,
    heightMm: 110,
    baseFontSizePt: 5.5,
    titleFontSizePt: 6.5,
    axisFontSizePt: 5.5,
    branchStrokePt: 0.55,
  },
  'double-column': {
    id: 'double-column',
    label: 'Double Column (174 mm)',
    widthMm: 174,
    heightMm: 125,
    baseFontSizePt: 6.5,
    titleFontSizePt: 7.5,
    axisFontSizePt: 6.2,
    branchStrokePt: 0.65,
  },
  'a4-landscape': {
    id: 'a4-landscape',
    label: 'A4 Landscape (297 × 210 mm)',
    widthMm: 297,
    heightMm: 210,
    baseFontSizePt: 7.5,
    titleFontSizePt: 8.5,
    axisFontSizePt: 7.0,
    branchStrokePt: 0.75,
  },
  custom: {
    id: 'custom',
    label: 'Custom Size',
    widthMm: 174,
    heightMm: 125,
    baseFontSizePt: 6.5,
    titleFontSizePt: 7.5,
    axisFontSizePt: 6.2,
    branchStrokePt: 0.65,
  },
};

/**
 * Okabe-Ito colorblind-safe categorical palette (deepened yellow for crisp contrast on white paper)
 * extended with harmonious publication tones.
 */
export const OKABE_ITO_PALETTE: readonly string[] = [
  '#0072B2', // Blue
  '#E69F00', // Orange
  '#009E73', // Bluish Green
  '#CC79A7', // Reddish Purple
  '#56B4E9', // Sky Blue
  '#D55E00', // Vermilion
  '#C9A200', // Warm Ochre (high-contrast white-bg yellow)
  '#64748B', // Slate
  '#2563EB', // Cobalt
  '#16A34A', // Leaf
  '#9333EA', // Plum
  '#0D9488', // Teal
];

export const NA_CELL_FILL = '#F1F5F9';
export const NA_CELL_STROKE = '#CBD5E1';

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    clamp(r).toString(16).padStart(2, '0') +
    clamp(g).toString(16).padStart(2, '0') +
    clamp(b).toString(16).padStart(2, '0')
  ).toUpperCase();
}

/**
 * Light-ground publication sequential ramps (low values are airy light tints; high values are rich mid-deep hues).
 */
export const CONTINUOUS_PALETTES: Readonly<Record<ContinuousPaletteName, readonly string[]>> = {
  Blues: ['#EFF6FF', '#BFDBFE', '#60A5FA', '#2563EB', '#1E40AF'],
  YlGnBu: ['#F7FCE8', '#C7E9B4', '#7FCDBB', '#2C92B8', '#1D4E89'],
  ViridisSoft: ['#F7F4D4', '#BCE0A4', '#6BC5A8', '#3B8BB0', '#484D8E'],
};

export function sampleContinuousPalette(palette: ContinuousPaletteName, tRaw: number): string {
  const stops = CONTINUOUS_PALETTES[palette] ?? CONTINUOUS_PALETTES.Blues;
  const t = Math.max(0, Math.min(1, Number.isFinite(tRaw) ? tRaw : 0));
  const scaled = t * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const c0 = hexToRgb(stops[idx]!);
  const c1 = hexToRgb(stops[idx + 1]!);
  return rgbToHex(
    c0.r + (c1.r - c0.r) * frac,
    c0.g + (c1.g - c0.g) * frac,
    c0.b + (c1.b - c0.b) * frac
  );
}

export function buildCategoryColorMap(
  values: readonly string[],
  overrides?: Readonly<Record<string, string>>
): Record<string, string> {
  const map: Record<string, string> = {};
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    map[v] = overrides?.[v] ?? OKABE_ITO_PALETTE[i % OKABE_ITO_PALETTE.length]!;
  }
  return map;
}

/** Publication nucleotide colors (clear on crisp white paper) */
export const NT_COLORS: Readonly<Record<string, string>> = {
  A: '#009E73', // Okabe-Ito green
  C: '#0072B2', // Okabe-Ito blue
  G: '#E69F00', // Okabe-Ito amber
  T: '#D55E00', // Okabe-Ito vermilion
  '-': '#94A3B8', // Slate gap
  N: '#CBD5E1', // Light slate ambiguity
};

/** Soft pastel fills for GFF3 viral ORFs with crisp dark text legibility */
export const ORF_FILLS: readonly string[] = [
  '#DBEAFE',
  '#FEF3C7',
  '#D1FAE5',
  '#FCE7F3',
  '#E0E7FF',
  '#FFEDD5',
  '#CCFBF1',
  '#F3E8FF',
];

export const ORF_STROKES: readonly string[] = [
  '#2563EB',
  '#D97706',
  '#059669',
  '#DB2777',
  '#4F46E5',
  '#EA580C',
  '#0D9488',
  '#7C3AED',
];
