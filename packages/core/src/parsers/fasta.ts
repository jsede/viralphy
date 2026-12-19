/**
 * Fast aligned FASTA parser using flat TypedArrays (Uint8Array).
 * Normalizes lowercase to uppercase and RNA 'U' to 'T', computes consensus and variable sites.
 */

import type { AlignmentData } from '../types.js';

const CODE_A = 65;
const CODE_C = 67;
const CODE_G = 71;
const CODE_T = 84;
const CODE_GAP = 45; // '-'

export function parseFasta(input: string): AlignmentData {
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
      // U -> T
      if (c === 85) c = CODE_T;
      sequences[offset + j] = c;
    }
  }

  // Compute majority consensus and variable sites in a single pass per column
  const consensus = new Uint8Array(length);
  const varSitesList: number[] = [];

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

  return {
    sequenceCount,
    length,
    names,
    nameToIndex,
    sequences,
    referenceIndex: 0,
    consensus,
    variableSites: Int32Array.from(varSitesList),
  };
}
