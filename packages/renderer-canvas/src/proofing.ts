/**
 * Non-destructive Colour-Vision Deficiency (CVD) & Greyscale proofing utilities.
 * Uses Viénot, Brettel & Mollon (1999) linear-sRGB simulation matrices for Protanopia,
 * Deuteranopia, and Tritanopia, plus ITU-R BT.709 luminance for Greyscale proofing.
 *
 * Strictly for interactive canvas previewing—never mutates exported vector/raster colours.
 */

export type CanvasProofingMode =
  | 'normal'
  | 'greyscale'
  | 'deuteranopia'
  | 'protanopia'
  | 'tritanopia';

export const PROOFING_MODE_LABELS: Readonly<Record<CanvasProofingMode, string>> = {
  normal: 'Normal (Full Colour)',
  greyscale: 'Greyscale (BT.709)',
  deuteranopia: 'Deuteranopia (Red-Green)',
  protanopia: 'Protanopia (Red-Weak)',
  tritanopia: 'Tritanopia (Blue-Yellow)',
};

/**
 * 3×3 row-major simulation matrices in linear-sRGB space (row sums = 1.0 to preserve #FFFFFF/#000000).
 * Sources:
 *  - Viénot, Brettel & Mollon (1999), Color Research & Application 24(4):243-252
 *  - ITU-R BT.709 luma coefficients for Greyscale
 */
export const CVD_LINEAR_MATRICES: Readonly<
  Record<Exclude<CanvasProofingMode, 'normal'>, readonly number[]>
> = {
  greyscale: [
    0.2126, 0.7152, 0.0722,
    0.2126, 0.7152, 0.0722,
    0.2126, 0.7152, 0.0722,
  ],
  deuteranopia: [
    0.367322, 0.860646, -0.227968,
    0.280085, 0.672501, 0.047413,
    -0.011820, 0.042940, 0.968881,
  ],
  protanopia: [
    0.152286, 1.052583, -0.204868,
    0.114503, 0.786281, 0.099216,
    -0.003882, -0.048116, 1.051998,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779,
    -0.078411, 0.930809, 0.147602,
    0.004733, 0.691367, 0.303900,
  ],
};

function matrix3x3ToSvgFeValues(m: readonly number[]): string {
  return [
    m[0]!.toFixed(6), m[1]!.toFixed(6), m[2]!.toFixed(6), '0', '0',
    m[3]!.toFixed(6), m[4]!.toFixed(6), m[5]!.toFixed(6), '0', '0',
    m[6]!.toFixed(6), m[7]!.toFixed(6), m[8]!.toFixed(6), '0', '0',
    '0', '0', '0', '1', '0',
  ].join(' ');
}

/**
 * 20-value `<feColorMatrix type="matrix" values="...">` strings for GPU-accelerated
 * inline SVG `<filter color-interpolation-filters="linearRGB">` proofing on the preview canvas.
 */
export const CVD_SVG_FE_MATRICES: Readonly<
  Record<Exclude<CanvasProofingMode, 'normal'>, string>
> = {
  greyscale: matrix3x3ToSvgFeValues(CVD_LINEAR_MATRICES.greyscale),
  deuteranopia: matrix3x3ToSvgFeValues(CVD_LINEAR_MATRICES.deuteranopia),
  protanopia: matrix3x3ToSvgFeValues(CVD_LINEAR_MATRICES.protanopia),
  tritanopia: matrix3x3ToSvgFeValues(CVD_LINEAR_MATRICES.tritanopia),
};

export function srgbChannelToLinear(c8: number): number {
  const c = Math.max(0, Math.min(255, c8)) / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearChannelToSrgb(lin: number): number {
  const cl = Math.max(0, Math.min(1, lin));
  const s = cl <= 0.0031308 ? cl * 12.92 : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

/**
 * Simulate an 8-bit sRGB triplet under the chosen colour-vision proofing mode.
 */
export function simulateColorVisionRgb(
  r: number,
  g: number,
  b: number,
  mode: CanvasProofingMode
): [number, number, number] {
  if (mode === 'normal') return [r, g, b];
  const m = CVD_LINEAR_MATRICES[mode];
  const lr = srgbChannelToLinear(r);
  const lg = srgbChannelToLinear(g);
  const lb = srgbChannelToLinear(b);
  const outR = m[0]! * lr + m[1]! * lg + m[2]! * lb;
  const outG = m[3]! * lr + m[4]! * lg + m[5]! * lb;
  const outB = m[6]! * lr + m[7]! * lg + m[8]! * lb;
  return [
    linearChannelToSrgb(outR),
    linearChannelToSrgb(outG),
    linearChannelToSrgb(outB),
  ];
}

/**
 * Simulate a `#RRGGBB` hex string under the chosen colour-vision proofing mode.
 */
export function simulateHexColor(hex: string, mode: CanvasProofingMode): string {
  if (mode === 'normal') return hex;
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) return hex;
  const n = parseInt(match[1]!, 16);
  const [sr, sg, sb] = simulateColorVisionRgb((n >> 16) & 255, (n >> 8) & 255, n & 255, mode);
  return `#${sr.toString(16).padStart(2, '0')}${sg.toString(16).padStart(2, '0')}${sb.toString(16).padStart(2, '0')}`.toUpperCase();
}

export interface ProofingColorCollision {
  readonly labelA: string;
  readonly labelB: string;
  readonly deltaRgb: number;
}

/**
 * Detect pairs of named category colours whose simulated RGB distance drops below a
 * perceptual separability threshold under the active proofing mode.
 */
export function detectProofingColorCollisions(
  entries: readonly { readonly label: string; readonly color: string }[],
  mode: CanvasProofingMode,
  minDeltaRgb = 28
): readonly ProofingColorCollision[] {
  if (mode === 'normal' || entries.length < 2) return [];
  const simulated = entries
    .map((e) => {
      const m = /^#([0-9a-fA-F]{6})$/.exec(e.color.trim());
      if (!m) return null;
      const n = parseInt(m[1]!, 16);
      const rgb = simulateColorVisionRgb((n >> 16) & 255, (n >> 8) & 255, n & 255, mode);
      return { label: e.label, rgb };
    })
    .filter((x): x is { label: string; rgb: [number, number, number] } => x !== null);

  const collisions: ProofingColorCollision[] = [];
  for (let i = 0; i < simulated.length; i++) {
    for (let j = i + 1; j < simulated.length; j++) {
      const a = simulated[i]!;
      const b = simulated[j]!;
      const dr = a.rgb[0] - b.rgb[0];
      const dg = a.rgb[1] - b.rgb[1];
      const db = a.rgb[2] - b.rgb[2];
      const deltaRgb = Math.sqrt(dr * dr + dg * dg + db * db);
      if (deltaRgb < minDeltaRgb) {
        collisions.push({ labelA: a.label, labelB: b.label, deltaRgb });
      }
    }
  }
  return collisions;
}
