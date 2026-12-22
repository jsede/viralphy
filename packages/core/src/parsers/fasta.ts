/**
 * Fast aligned FASTA parser using flat TypedArrays (Uint8Array).
 * Auto-detects nucleotide ('nt') vs protein ('aa') alignments:
 * - Normalizes lowercase to uppercase (and RNA 'U' -> 'T' on nucleotide alignments only)
 * - Computes majority consensus and variable sites for both alphabets
 * - Provides reference-anchored coordinate mapping (skipping reference gaps, e.g. 144.1)
 */

import type { AlignmentAlphabet, AlignmentData } from '../types.js';

const CODE_A = 65;
const CODE_C = 67;
const CODE_G = 71;
const CODE_T = 84;
const CODE_GAP = 45; // '-'

// Unambiguous protein-only letters that never occur in standard IUPAC nucleotide alignments
const PROTEIN_ONLY_ASCII = new Uint8Array(128);
for (const ch of 'EFILPQXZJO*') {
  PROTEIN_ONLY_ASCII[ch.charCodeAt(0)] = 1;
}

const NT_CORE_ASCII = new Uint8Array(128);
for (const ch of 'ACGTUN') {
  NT_CORE_ASCII[ch.charCodeAt(0)] = 1;
}

// 21 canonical amino-acid states (20 standard AAs + stop '*')
const AA_VALID_ASCII = new Uint8Array(128);
const AA_CHARS = 'ACDEFGHIKLMNPQRSTVWY*';
for (let i = 0; i < AA_CHARS.length; i++) {
  AA_VALID_ASCII[AA_CHARS.charCodeAt(i)] = i + 1; // 1..21
}

export interface ParseFastaOptions {
  readonly alphabet?: AlignmentAlphabet;
}

export function detectAlignmentAlphabet(rawSeqs: readonly string[]): AlignmentAlphabet {
  let totalAlpha = 0;
  let proteinOnlyCount = 0;
  let ntCoreCount = 0;
  const maxSamples = 60_000;

  outer: for (let s = 0; s < rawSeqs.length; s++) {
    const str = rawSeqs[s]!;
    for (let j = 0; j < str.length; j++) {
      let c = str.charCodeAt(j);
      if (c >= 97 && c <= 122) c -= 32;
      if ((c >= 65 && c <= 90) || c === 42) {
        totalAlpha++;
        if (PROTEIN_ONLY_ASCII[c]) proteinOnlyCount++;
        if (NT_CORE_ASCII[c]) ntCoreCount++;
        if (totalAlpha >= maxSamples) break outer;
      }
    }
  }

  if (totalAlpha === 0 || proteinOnlyCount === 0) return 'nt';
  const protFrac = proteinOnlyCount / totalAlpha;
  const ntCoreFrac = ntCoreCount / totalAlpha;
  if (protFrac >= 0.05) return 'aa';
  if (proteinOnlyCount >= 2 && ntCoreFrac < 0.75) return 'aa';
  if (totalAlpha <= 25 && proteinOnlyCount >= 1 && ntCoreFrac < 0.85) return 'aa';
  return 'nt';
}

export function parseFasta(input: string, options?: ParseFastaOptions): AlignmentData {
  const names: string[] = [];
  const rawSeqs: string[] = [];

  let currentName: string | null = null;
  let chunks: string[] = [];

  const lines = input.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;
    if (line.charCodeAt(0) === 62) {
      // '>'
      if (currentName !== null) {
        names.push(currentName);
        rawSeqs.push(chunks.join(''));
      }
      // Keep full sequence header up to whitespace (or full header if matching GISAID/tip labels)
      const header = line.slice(1).trim();
      currentName = header.split(/\s+/)[0] ?? header;
      chunks = [];
    } else if (currentName !== null) {
      chunks.push(line);
    }
  }
  if (currentName !== null) {
    names.push(currentName);
    rawSeqs.push(chunks.join(''));
  }

  const sequenceCount = names.length;
  if (sequenceCount === 0) {
    throw new Error('FASTA input contains no sequences.');
  }

  let length = 0;
  for (let i = 0; i < sequenceCount; i++) {
    if (rawSeqs[i]!.length > length) length = rawSeqs[i]!.length;
  }
  if (length === 0) {
    throw new Error('FASTA sequences have zero length.');
  }

  const alphabet: AlignmentAlphabet = options?.alphabet ?? detectAlignmentAlphabet(rawSeqs);
  const sequences = new Uint8Array(sequenceCount * length);
  sequences.fill(CODE_GAP);
  const nameToIndex: Record<string, number> = {};

  for (let s = 0; s < sequenceCount; s++) {
    nameToIndex[names[s]!] = s;
    const str = rawSeqs[s]!;
    const offset = s * length;
    for (let j = 0; j < str.length; j++) {
      let c = str.charCodeAt(j);
      // lowercase a-z -> A-Z
      if (c >= 97 && c <= 122) c -= 32;
      // U -> T on nucleotide alignments only (preserve 'U' selenocysteine in protein alignments)
      if (alphabet === 'nt' && c === 85) c = CODE_T;
      sequences[offset + j] = c;
    }
  }

  // Compute majority consensus and variable sites in a single pass per column
  const consensus = new Uint8Array(length);
  const varSitesList: number[] = [];

  if (alphabet === 'nt') {
    for (let col = 0; col < length; col++) {
      let cA = 0;
      let cC = 0;
      let cG = 0;
      let cT = 0;
      let mask = 0;
      for (let s = 0; s < sequenceCount; s++) {
        const b = sequences[s * length + col]!;
        if (b === CODE_A) {
          cA++;
          mask |= 1;
        } else if (b === CODE_C) {
          cC++;
          mask |= 2;
        } else if (b === CODE_G) {
          cG++;
          mask |= 4;
        } else if (b === CODE_T) {
          cT++;
          mask |= 8;
        }
      }

      // Majority consensus among unambiguous A/C/G/T (fallback '-' if all gap/N)
      let bestCode = CODE_GAP;
      let bestCount = 0;
      if (cA > bestCount) {
        bestCount = cA;
        bestCode = CODE_A;
      }
      if (cC > bestCount) {
        bestCount = cC;
        bestCode = CODE_C;
      }
      if (cG > bestCount) {
        bestCount = cG;
        bestCode = CODE_G;
      }
      if (cT > bestCount) {
        bestCode = CODE_T;
      }
      consensus[col] = bestCode;

      // Variable site if >= 2 distinct unambiguous nucleotides present
      if ((mask & (mask - 1)) !== 0) {
        varSitesList.push(col);
      }
    }
  } else {
    const aaCounts = new Int32Array(21);
    for (let col = 0; col < length; col++) {
      aaCounts.fill(0);
      let mask = 0;
      for (let s = 0; s < sequenceCount; s++) {
        const b = sequences[s * length + col]!;
        const idx1 = b < 128 ? AA_VALID_ASCII[b]! : 0;
        if (idx1 > 0) {
          const idx0 = idx1 - 1;
          aaCounts[idx0]!++;
          mask |= 1 << idx0;
        }
      }

      let bestCode = CODE_GAP;
      let bestCount = 0;
      for (let k = 0; k < 21; k++) {
        const cnt = aaCounts[k]!;
        if (cnt > bestCount) {
          bestCount = cnt;
          bestCode = AA_CHARS.charCodeAt(k);
        }
      }
      consensus[col] = bestCode;

      if ((mask & (mask - 1)) !== 0) {
        varSitesList.push(col);
      }
    }
  }

  return {
    sequenceCount,
    length,
    alphabet,
    names,
    nameToIndex,
    sequences,
    referenceIndex: 0,
    consensus,
    variableSites: Int32Array.from(varSitesList),
  };
}

export interface ReferenceCoordinateMap {
  readonly referenceTipName: string;
  readonly referenceSeqIndex: number;
  /** Number of non-gap residues in the reference sequence */
  readonly referenceLength: number;
  /** Per 0-based alignment column: canonical reference coordinate string (e.g. "14408" or "144.1") */
  readonly colToLabel: readonly string[];
  /** Per 0-based alignment column: 1-based reference position (or preceding ref position for insertions) */
  readonly colToRefPos: Int32Array;
  /** 1 if column is a gap in the reference sequence (an insertion relative to reference) */
  readonly isInsertion: Uint8Array;
}

/**
 * Build a reference-anchored coordinate map from a named reference sequence in the alignment.
 * Non-gap reference positions advance 1, 2, 3, ...; gaps in the reference are formatted as
 * insertion offsets (e.g. "144.1", "144.2") relative to the preceding reference residue.
 */
export function buildReferenceCoordinateMap(
  alignment: AlignmentData,
  referenceTipName?: string | null
): ReferenceCoordinateMap | null {
  if (!referenceTipName) return null;
  const refIdx = alignment.nameToIndex[referenceTipName];
  if (refIdx === undefined) return null;

  const len = alignment.length;
  const colToLabel: string[] = new Array(len);
  const colToRefPos = new Int32Array(len);
  const isInsertion = new Uint8Array(len);
  const baseOffset = refIdx * len;

  let refPos = 0;
  let insOffset = 0;
  for (let col = 0; col < len; col++) {
    const code = alignment.sequences[baseOffset + col]!;
    // Treat '-', '.', '?' as gaps in the reference sequence
    if (code === 45 || code === 46 || code === 63) {
      insOffset++;
      isInsertion[col] = 1;
      colToRefPos[col] = refPos;
      colToLabel[col] = `${refPos}.${insOffset}`;
    } else {
      refPos++;
      insOffset = 0;
      isInsertion[col] = 0;
      colToRefPos[col] = refPos;
      colToLabel[col] = String(refPos);
    }
  }

  return {
    referenceTipName,
    referenceSeqIndex: refIdx,
    referenceLength: refPos,
    colToLabel,
    colToRefPos,
    isInsertion,
  };
}

