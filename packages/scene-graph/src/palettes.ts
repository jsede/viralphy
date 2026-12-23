/**
 * Curated publication-grade editorial palettes, typographic presets, binary alert styling,
 * and journal dimension presets for @viralphy/scene-graph.
 */

import type { ContinuousPaletteName, EditorialPaletteId, JournalPresetId } from '@viralphy/core';
import type { JournalPresetSpec } from './types.js';

export const JOURNAL_PRESETS: Readonly<Record<JournalPresetId, JournalPresetSpec>> = {
  'single-column': {
    id: 'single-column',
    label: 'Single Column (85 mm)',
    widthMm: 85,
    heightMm: 110,
    baseFontSizePt: 5.5,
    titleFontSizePt: 7.0,
    axisFontSizePt: 5.5,
    branchStrokePt: 0.6,
  },
  'double-column': {
    id: 'double-column',
    label: 'Double Column (174 mm)',
    widthMm: 174,
    heightMm: 125,
    baseFontSizePt: 6.0,
    titleFontSizePt: 7.5,
    axisFontSizePt: 5.5,
    branchStrokePt: 0.65,
  },
  'a4-landscape': {
    id: 'a4-landscape',
    label: 'A4 Landscape (297 × 210 mm)',
    widthMm: 297,
    heightMm: 210,
    baseFontSizePt: 6.5,
    titleFontSizePt: 7.5,
    axisFontSizePt: 5.5,
    branchStrokePt: 0.72,
  },
  custom: {
    id: 'custom',
    label: 'Custom Size',
    widthMm: 174,
    heightMm: 125,
    baseFontSizePt: 6.0,
    titleFontSizePt: 7.5,
    axisFontSizePt: 5.5,
    branchStrokePt: 0.65,
  },
};

/**
 * Default v0.5 Palette: Nature Editorial — refined desaturated mineral tones
 * for cohesive journal-grade figures across tree, tip nodes, tracks, and genome map.
 */
export const NATURE_EDITORIAL_PALETTE: readonly string[] = [
  '#3B6E8C', // Slate-blue
  '#C85A32', // Terracotta
  '#4A8B71', // Sage
  '#D49A3A', // Ochre
  '#7B5B8A', // Plum
  '#2F8A99', // Teal
  '#B85A77', // Rose
  '#7C8594', // Warm grey
  '#6E8450', // Moss olive
  '#4E6FA3', // Dusty cobalt
  '#A46648', // Clay sienna
  '#4D7C7E', // Deep slate-teal
];

export const NATURE_EDITORIAL_TRACK_B: readonly string[] = [
  '#5A6E9E', // Mineral indigo
  '#A85E44', // Rust clay
  '#598A7A', // Eucalyptus
  '#C29248', // Raw ochre
  '#8C5C7C', // Muted mauve
  '#467D8A', // Sea slate
  '#8E735B', // Taupe umber
  '#677B63', // Lichen green
  '#6E698C', // Heather slate
  '#B86E5C', // Warm coral-earth
  '#5C8299', // Steel mist
  '#737D8A', // Cool stone
];

export const NATURE_EDITORIAL_TRACK_C: readonly string[] = [
  '#2E7D6F', // Deep verdigris
  '#B5634A', // Burnt clay
  '#646A94', // Slate periwinkle
  '#BA8B3E', // Antique gold
  '#9C5873', // Berry rose
  '#4E7D96', // Nordic blue
  '#768254', // Dry sage
  '#856A78', // Dusty plum
  '#A6724E', // Cinnamon earth
  '#487A82', // Harbor teal
  '#7E6D5A', // Driftwood
  '#6D7A87', // Pewter
];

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

/**
 * Monochrome + Accent: crisp vermilion / cobalt lead accent paired with cool graduated slate greys.
 */
export const MONOCHROME_ACCENT_A: readonly string[] = [
  '#C84B31', // Crisp vermilion accent
  '#475569',
  '#64748B',
  '#94A3B8',
  '#334155',
  '#7B8797',
  '#B0BAC7',
  '#526071',
  '#8895A7',
  '#C2CBD6',
  '#1E293B',
  '#A0ABB8',
];

export const MONOCHROME_ACCENT_B: readonly string[] = [
  '#2B6299', // Crisp cobalt accent
  '#526071',
  '#7B8797',
  '#A0ABB8',
  '#334155',
  '#64748B',
  '#B0BAC7',
  '#475569',
  '#8895A7',
  '#C2CBD6',
  '#1E293B',
  '#94A3B8',
];

export const MONOCHROME_ACCENT_C: readonly string[] = [
  '#2D7A78', // Muted teal accent
  '#334155',
  '#64748B',
  '#94A3B8',
  '#475569',
  '#8895A7',
  '#B0BAC7',
  '#526071',
  '#7B8797',
  '#C2CBD6',
  '#1E293B',
  '#A0ABB8',
];

/**
 * Viridis Soft categorical/ordered palette sets (perceptual progression readable on white paper).
 */
export const VIRIDIS_SOFT_CAT_A: readonly string[] = [
  '#484D8E',
  '#3B7EA1',
  '#2E9E95',
  '#58B97F',
  '#A6CE63',
  '#D4C24C',
  '#5E4FA2',
  '#366996',
  '#2B8C8E',
  '#43AC8A',
  '#81C571',
  '#6E7F91',
];

export const VIRIDIS_SOFT_CAT_B: readonly string[] = [
  '#2E9E95',
  '#484D8E',
  '#A6CE63',
  '#3B7EA1',
  '#D4C24C',
  '#58B97F',
  '#366996',
  '#5E4FA2',
  '#81C571',
  '#2B8C8E',
  '#43AC8A',
  '#6E7F91',
];

export const VIRIDIS_SOFT_CAT_C: readonly string[] = [
  '#3B7EA1',
  '#58B97F',
  '#5E4FA2',
  '#D4C24C',
  '#2B8C8E',
  '#81C571',
  '#484D8E',
  '#43AC8A',
  '#366996',
  '#A6CE63',
  '#2E9E95',
  '#6E7F91',
];

export const CATEGORICAL_PALETTE_SETS: readonly (readonly string[])[] = [
  NATURE_EDITORIAL_PALETTE,
  NATURE_EDITORIAL_TRACK_B,
  NATURE_EDITORIAL_TRACK_C,
];

export interface EditorialPaletteSpec {
  readonly id: EditorialPaletteId;
  readonly label: string;
  readonly categoricalSets: readonly (readonly string[])[];
  readonly defaultContinuous: ContinuousPaletteName;
  readonly accent: string;
  readonly hpdColor: string;
  readonly ntColors: Readonly<Record<string, string>>;
  readonly aaNonSyn: string;
  readonly aaSyn: string;
  /** Harmonized low-chroma flat fills for GFF3 viral ORFs (zero rainbow outlines) */
  readonly orfFills: readonly string[];
  readonly orfStroke: string;
}

export const EDITORIAL_PALETTES: Readonly<Record<EditorialPaletteId, EditorialPaletteSpec>> = {
  'nature-editorial': {
    id: 'nature-editorial',
    label: 'Nature Editorial',
    categoricalSets: [NATURE_EDITORIAL_PALETTE, NATURE_EDITORIAL_TRACK_B, NATURE_EDITORIAL_TRACK_C],
    defaultContinuous: 'Blues',
    accent: '#3B6E8C',
    hpdColor: '#6A9EC0',
    ntColors: {
      A: '#4A8B71',
      C: '#3B6E8C',
      G: '#D49A3A',
      T: '#C85A32',
      '-': '#94A3B8',
      N: '#CBD5E1',
    },
    aaNonSyn: '#C85A32',
    aaSyn: '#3B6E8C',
    orfFills: ['#DCE7EE', '#DFECE7', '#EFE6D6', '#E6E1EC'],
    orfStroke: '#94A3B8',
  },
  'okabe-ito': {
    id: 'okabe-ito',
    label: 'Okabe-Ito',
    categoricalSets: [OKABE_ITO_PALETTE, TOL_MUTED_PALETTE, EDITORIAL_SAFE_PALETTE],
    defaultContinuous: 'YlGnBu',
    accent: '#0072B2',
    hpdColor: '#56B4E9',
    ntColors: {
      A: '#009E73',
      C: '#0072B2',
      G: '#E69F00',
      T: '#D55E00',
      '-': '#94A3B8',
      N: '#CBD5E1',
    },
    aaNonSyn: '#D55E00',
    aaSyn: '#56B4E9',
    orfFills: ['#DBEAF4', '#DCEFE8', '#F4EAD4', '#EFE0E9'],
    orfStroke: '#94A3B8',
  },
  'monochrome-accent': {
    id: 'monochrome-accent',
    label: 'Monochrome + Accent',
    categoricalSets: [MONOCHROME_ACCENT_A, MONOCHROME_ACCENT_B, MONOCHROME_ACCENT_C],
    defaultContinuous: 'Blues',
    accent: '#C84B31',
    hpdColor: '#94A3B8',
    ntColors: {
      A: '#475569',
      C: '#2B6299',
      G: '#94A3B8',
      T: '#C84B31',
      '-': '#CBD5E1',
      N: '#E2E8F0',
    },
    aaNonSyn: '#C84B31',
    aaSyn: '#64748B',
    orfFills: ['#E2E8F0', '#EDF2F7', '#D8E0EA', '#F1F5F9'],
    orfStroke: '#94A3B8',
  },
  'viridis-soft': {
    id: 'viridis-soft',
    label: 'Viridis Soft',
    categoricalSets: [VIRIDIS_SOFT_CAT_A, VIRIDIS_SOFT_CAT_B, VIRIDIS_SOFT_CAT_C],
    defaultContinuous: 'ViridisSoft',
    accent: '#3B7EA1',
    hpdColor: '#6BC5A8',
    ntColors: {
      A: '#35B779',
      C: '#31688E',
      G: '#D4B43A',
      T: '#484D8E',
      '-': '#94A3B8',
      N: '#CBD5E1',
    },
    aaNonSyn: '#484D8E',
    aaSyn: '#2E9E95',
    orfFills: ['#E2E4EE', '#DCECEB', '#E5EFE2', '#EFECE0'],
    orfStroke: '#94A3B8',
  },
};

export function getEditorialPalette(paletteId?: EditorialPaletteId): EditorialPaletteSpec {
  return EDITORIAL_PALETTES[paletteId ?? 'nature-editorial'] ?? EDITORIAL_PALETTES['nature-editorial'];
}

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

function isSixDigitHex(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex.trim());
}

/**
 * Blend a 6-digit hex color toward pure white (#FFFFFF) by `strength` in [0, 1]
 * (e.g., strength = 0.30 produces a clean editorial 30% tint over white).
 */
export function mixHexWithWhite(hex: string, strength: number): string {
  if (!isSixDigitHex(hex)) return '#FCA5A5';
  const s = Math.max(0, Math.min(1, strength));
  const { r, g, b } = hexToRgb(hex.trim());
  return rgbToHex(255 * (1 - s) + r * s, 255 * (1 - s) + g * s, 255 * (1 - s) + b * s);
}

/**
 * Derive a deep, high-contrast ink shade from a 6-digit category hex color so text centered
 * inside tinted recombination bars remains crisp and WCAG-readable in print.
 */
export function darkenHexForText(hex: string, factor = 0.44): string {
  if (!isSixDigitHex(hex)) return '#991B1B';
  const f = Math.max(0.15, Math.min(0.85, factor));
  const { r, g, b } = hexToRgb(hex.trim());
  return rgbToHex(r * f, g * f, b * f);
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
 * Assign up to 12 distinct colors from the active editorial palette set (or automatic binary alert styling).
 */
export function buildCategoryColorMap(
  values: readonly string[],
  overrides?: Readonly<Record<string, string>>,
  paletteSetIndex = 0,
  columnName?: string,
  paletteId: EditorialPaletteId = 'nature-editorial'
): Record<string, string> {
  if (columnName && isBinaryFlagColumn(columnName, values)) {
    return buildBinaryFlagColorMap(columnName, values, overrides);
  }
  const sets = getEditorialPalette(paletteId).categoricalSets;
  const palette = sets[paletteSetIndex % sets.length]!;
  const map: Record<string, string> = {};
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    map[v] = overrides?.[v] ?? palette[i % palette.length]!;
  }
  return map;
}

/**
 * Compute deterministic, locked category colors across every categorical column of the
 * full source metadata table keyed by (columnName, categoryValue) so Focus Subtree,
 * pruning, collapse, and .vphy reload never recolour categories when frequencies shift.
 */
export function buildSourceCategoryColorMap(
  columns: readonly { readonly name: string; readonly kind: string; readonly uniqueValues?: readonly string[] }[],
  paletteId: EditorialPaletteId = 'nature-editorial',
  trackOrder?: readonly string[],
  overrides?: Readonly<Record<string, Readonly<Record<string, string>>>>
): Record<string, Record<string, string>> {
  const locked: Record<string, Record<string, string>> = {};
  const orderedCols = [...columns].filter((c) => c.kind === 'categorical');
  if (trackOrder && trackOrder.length > 0) {
    const orderIdx = new Map<string, number>(trackOrder.map((name, i) => [name, i]));
    orderedCols.sort((a, b) => {
      const ia = orderIdx.get(a.name) ?? 9999;
      const ib = orderIdx.get(b.name) ?? 9999;
      if (ia !== ib) return ia - ib;
      return a.name.localeCompare(b.name);
    });
  }
  let catPaletteIdx = 0;
  for (let i = 0; i < orderedCols.length; i++) {
    const col = orderedCols[i]!;
    const vals = [...(col.uniqueValues ?? [])].sort();
    const isBin = isBinaryFlagColumn(col.name, vals);
    locked[col.name] = buildCategoryColorMap(
      vals,
      overrides?.[col.name],
      isBin ? 0 : catPaletteIdx,
      col.name,
      paletteId
    );
    if (!isBin) catPaletteIdx++;
  }
  return locked;
}

/** Default publication nucleotide colors (Nature Editorial) */
export const NT_COLORS: Readonly<Record<string, string>> = EDITORIAL_PALETTES['nature-editorial'].ntColors;

/** Harmonized low-chroma flat fills for GFF3 viral ORFs with crisp dark text legibility */
export const ORF_FILLS: readonly string[] = EDITORIAL_PALETTES['nature-editorial'].orfFills;

export const ORF_STROKES: readonly string[] = [
  '#94A3B8',
  '#94A3B8',
  '#94A3B8',
  '#94A3B8',
];

/**
 * Light-ground publication biochemical amino-acid colors (editorialized Zappo/Clustal):
 * Hydrophobic (slate-blue), Polar (sage-teal), Basic + (terracotta), Acidic - (plum),
 * Gly/Stop (ochre), Gap/Ambiguous (neutral slate).
 */
export const AA_BIOCHEM_COLORS: Readonly<Record<string, string>> = {
  // Hydrophobic
  A: '#3B6E8C',
  V: '#3B6E8C',
  I: '#3B6E8C',
  L: '#3B6E8C',
  M: '#3B6E8C',
  F: '#2F5D7C',
  W: '#2F5D7C',
  P: '#5A7D9A',
  // Polar uncharged
  S: '#4A8B71',
  T: '#4A8B71',
  N: '#4A8B71',
  Q: '#4A8B71',
  Y: '#2F8A99',
  C: '#2F8A99',
  // Basic (+)
  K: '#C85A32',
  R: '#C85A32',
  H: '#B85A77',
  // Acidic (-)
  D: '#7B5B8A',
  E: '#7B5B8A',
  // Glycine & Stop
  G: '#D49A3A',
  '*': '#DC2626',
  // Gaps & ambiguity
  '-': '#94A3B8',
  X: '#CBD5E1',
  B: '#CBD5E1',
  Z: '#CBD5E1',
  J: '#CBD5E1',
};

export const AA_BIOCHEM_LEGEND_ITEMS: readonly { readonly label: string; readonly color: string }[] = [
  { label: 'Hydrophobic', color: '#3B6E8C' },
  { label: 'Polar', color: '#4A8B71' },
  { label: 'Basic (+)', color: '#C85A32' },
  { label: 'Acidic (-)', color: '#7B5B8A' },
  { label: 'Gly / Stop', color: '#D49A3A' },
  { label: 'Gap', color: '#94A3B8' },
];

/** Curated 12-swatch publication color picker palette for per-category custom overrides */
export const CURATED_SWATCH_COLORS: readonly string[] = [
  '#3B6E8C', // Slate Blue
  '#C85A32', // Terracotta
  '#4A8B71', // Sage
  '#D49A3A', // Ochre
  '#7B5B8A', // Plum
  '#2F8A99', // Teal
  '#B85A77', // Rose
  '#0072B2', // Okabe Blue
  '#DC2626', // Alert Red
  '#009E73', // Okabe Green
  '#475569', // Dark Slate
  '#94A3B8', // Muted Grey
];

