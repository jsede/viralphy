/**
 * Publication-grade colorblind-safe light palettes, binary alert styling, and journal dimension presets.
 * Zero dark/neon heatmap backgrounds; 3 distinct 12-color categorical palettes for adjacent tracks.
 */

import type { ContinuousPaletteName, JournalPresetId } from '@viralphy/core';
import type { JournalPresetSpec } from './types.js';

export const JOURNAL_PRESETS: Readonly<Record<JournalPresetId, JournalPresetSpec>> = {
  'single-column': {
    id: 'single-column',
    label: 'Single Column (85 mm)',
    widthMm: 85,
    heightMm: 110,
    baseFontSizePt: 6.0,
    titleFontSizePt: 6.8,
    axisFontSizePt: 5.8,
    branchStrokePt: 0.6,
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
 * Palette A: Okabe-Ito colorblind-safe categorical palette (deepened ochre for white-paper contrast)
 * extended cleanly to 12 distinct publication tones.
 */
export const OKABE_ITO_PALETTE: readonly string[] = [
  '#0072B2', // Blue
  '#E69F00', // Orange
  '#009E73', // Bluish Green
  '#CC79A7', // Reddish Purple
  '#56B4E9', // Sky Blue
  '#D55E00', // Vermilion
  '#B89B00', // Deep Ochre
  '#475569', // Slate
  '#2563EB', // Cobalt
  '#65A30D', // Olive Lime
  '#9333EA', // Violet
  '#0D9488', // Deep Teal
];

/**
 * Palette B: Paul Tol Muted / Editorial (12 distinct colorblind-safe tones) for 2nd adjacent categorical track.
 */
export const TOL_MUTED_PALETTE: readonly string[] = [
  '#332288', // Indigo
  '#44AA99', // Sea Teal
  '#DDCC77', // Warm Sand
  '#882255', // Wine
  '#88CCEE', // Ice Cyan
  '#117733', // Forest
  '#CC6677', // Dusty Rose
  '#999933', // Olive
  '#AA4499', // Orchid
  '#6699CC', // Steel Blue
  '#8C564B', // Umber
  '#64748B', // Cool Gray
];

/**
 * Palette C: Carto / ColorBrewer Safe Editorial (12 distinct colorblind-safe tones) for 3rd+ categorical track.
 */
export const EDITORIAL_SAFE_PALETTE: readonly string[] = [
  '#1B9E77', // Emerald
  '#D95F02', // Burnt Sienna
  '#7570B3', // Periwinkle
  '#E7298A', // Magenta
  '#66A61E', // Moss Green
  '#E6AB02', // Mustard
  '#A6761D', // Chestnut
  '#386CB0', // Denim
  '#38A6A5', // Lagoon
  '#F06292', // Coral Pink
  '#5C6BC0', // Cornflower
  '#78909C', // Blue Gray
];

export const CATEGORICAL_PALETTE_SETS: readonly (readonly string[])[] = [
  OKABE_ITO_PALETTE,
  TOL_MUTED_PALETTE,
  EDITORIAL_SAFE_PALETTE,
];

export const NA_CELL_FILL = '#F1F5F9';
export const NA_CELL_STROKE = '#CBD5E1';

export const BINARY_NEGATIVE_FILL = '#F1F5F9';
export const BINARY_ALERT_POSITIVE_FILL = '#DC2626';
export const BINARY_NEUTRAL_POSITIVE_FILL = '#0F172A';

const BINARY_NEG_VALUES = new Set(['no', 'false', '0', 'neg', 'negative', 'absent', 'n', 'none']);
const BINARY_POS_VALUES = new Set(['yes', 'true', '1', 'pos', 'positive', 'present', 'y']);
const ALERT_COL_PATTERN = /outlier|recomb|alert|warn|risk|resistance|escape|flag/i;
const BINARY_COL_PATTERN = /outlier|recomb|flag|alert|is_|has_/i;

/**
 * Detect binary/boolean flag metadata columns (e.g., yes/no, true/false, 0/1, clock_outlier, recombinant).
 */
export function isBinaryFlagColumn(columnName: string, uniqueValues?: readonly string[]): boolean {
  const vals = (uniqueValues ?? []).map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (vals.length === 0 || vals.length > 2) return false;
  const allKnownBool = vals.every((v) => BINARY_NEG_VALUES.has(v) || BINARY_POS_VALUES.has(v));
  if (allKnownBool) return true;
  return BINARY_COL_PATTERN.test(columnName) && vals.length <= 2;
}

export function buildBinaryFlagColorMap(
  columnName: string,
  values: readonly string[],
  overrides?: Readonly<Record<string, string>>
): Record<string, string> {
  const posAccent = ALERT_COL_PATTERN.test(columnName)
    ? BINARY_ALERT_POSITIVE_FILL
    : BINARY_NEUTRAL_POSITIVE_FILL;
  const map: Record<string, string> = {};
  for (let i = 0; i < values.length; i++) {
    const raw = values[i]!;
    if (overrides?.[raw]) {
      map[raw] = overrides[raw]!;
      continue;
    }
    const low = raw.trim().toLowerCase();
    if (BINARY_NEG_VALUES.has(low)) {
      map[raw] = BINARY_NEGATIVE_FILL;
    } else if (BINARY_POS_VALUES.has(low)) {
      map[raw] = posAccent;
    } else {
      map[raw] = i === 0 ? BINARY_NEGATIVE_FILL : posAccent;
    }
  }
  return map;
}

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

/**
 * Assign up to 12 distinct colors from a selected categorical palette set (or automatic binary alert styling).
 */
export function buildCategoryColorMap(
  values: readonly string[],
  overrides?: Readonly<Record<string, string>>,
  paletteSetIndex = 0,
  columnName?: string
): Record<string, string> {
  if (columnName && isBinaryFlagColumn(columnName, values)) {
    return buildBinaryFlagColorMap(columnName, values, overrides);
  }
  const palette = CATEGORICAL_PALETTE_SETS[paletteSetIndex % CATEGORICAL_PALETTE_SETS.length]!;
  const map: Record<string, string> = {};
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    map[v] = overrides?.[v] ?? palette[i % palette.length]!;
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
