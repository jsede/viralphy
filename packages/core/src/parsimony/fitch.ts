/**
 * Delphy-inspired Fitch Parsimony Mutation Mapper.
 * Reconstructs ancestral nucleotide states across all variable alignment sites in 2 iterative passes,
 * maps defining nucleotide & amino-acid substitutions (using GFF3 CDS intervals) onto internal &
 * terminal branches, and flags homoplasies (recurrent/convergent changes).
 */

import type {
  AlignmentData,
  BranchMutation,
  GenomeFeature,
  ParsimonyResult,
  PhyloTree,
  SiteParsimonyStats,
} from '../types.js';
import { getPostorderIndices, getSubtreeTipCounts } from '../tree/ops.js';
import { classifyBranchMutation } from '../tree/semantics.js';

// Nucleotide bitmasks: A=1, C=2, G=4, T=8
const BIT_A = 1;
const BIT_C = 2;
const BIT_G = 4;
const BIT_T = 8;
const BIT_ANY = 15;

const ASCII_TO_MASK = new Uint8Array(128).fill(BIT_ANY);
ASCII_TO_MASK[65] = BIT_A; // A
ASCII_TO_MASK[67] = BIT_C; // C
ASCII_TO_MASK[71] = BIT_G; // G
ASCII_TO_MASK[84] = BIT_T; // T
ASCII_TO_MASK[85] = BIT_T; // U
// IUPAC ambiguity codes
ASCII_TO_MASK[82] = BIT_A | BIT_G; // R
ASCII_TO_MASK[89] = BIT_C | BIT_T; // Y
ASCII_TO_MASK[83] = BIT_G | BIT_C; // S
ASCII_TO_MASK[87] = BIT_A | BIT_T; // W
ASCII_TO_MASK[75] = BIT_G | BIT_T; // K
ASCII_TO_MASK[77] = BIT_A | BIT_C; // M
ASCII_TO_MASK[66] = BIT_C | BIT_G | BIT_T; // B
ASCII_TO_MASK[68] = BIT_A | BIT_G | BIT_T; // D
ASCII_TO_MASK[72] = BIT_A | BIT_C | BIT_T; // H
ASCII_TO_MASK[86] = BIT_A | BIT_C | BIT_G; // V
// Gaps '-' (45), 'N' (78), '?' (63) remain BIT_ANY so frameshift gaps never hallucinate mutations

const MASK_TO_BASE: readonly string[] = ['', 'A', 'C', '', 'G', '', '', '', 'T'];
const MASK_TO_ASCII = new Uint8Array([78, 65, 67, 78, 71, 78, 78, 78, 84]);

function pickSingleBit(mask: number, preferredBit: number): number {
  if ((mask & preferredBit) !== 0) return preferredBit;
  if ((mask & BIT_A) !== 0) return BIT_A;
  if ((mask & BIT_C) !== 0) return BIT_C;
  if ((mask & BIT_G) !== 0) return BIT_G;
  return BIT_T;
}

const CODON_TABLE: Readonly<Record<string, string>> = {
  TTT: 'F', TTC: 'F', TTA: 'L', TTG: 'L',
  TCT: 'S', TCC: 'S', TCA: 'S', TCG: 'S',
  TAT: 'Y', TAC: 'Y', TAA: '*', TAG: '*',
  TGT: 'C', TGC: 'C', TGA: '*', TGG: 'W',
  CTT: 'L', CTC: 'L', CTA: 'L', CTG: 'L',
  CCT: 'P', CCC: 'P', CCA: 'P', CCG: 'P',
  CAT: 'H', CAC: 'H', CAA: 'Q', CAG: 'Q',
  CGT: 'R', CGC: 'R', CGA: 'R', CGG: 'R',
  ATT: 'I', ATC: 'I', ATA: 'I', ATG: 'M',
  ACT: 'T', ACC: 'T', ACA: 'T', ACG: 'T',
  AAT: 'N', AAC: 'N', AAA: 'K', AAG: 'K',
  AGT: 'S', AGC: 'S', AGA: 'R', AGG: 'R',
  GTT: 'V', GTC: 'V', GTA: 'V', GTG: 'V',
  GCT: 'A', GCC: 'A', GCA: 'A', GCG: 'A',
  GAT: 'D', GAC: 'D', GAA: 'E', GAG: 'E',
  GGT: 'G', GGC: 'G', GGA: 'G', GGG: 'G',
};

// Strict raw ASCII -> codon nucleotide mask: returns 0 for gaps ('-'), '?', or invalid symbols
const RAW_CODON_MASK = new Uint8Array(128).fill(0);
RAW_CODON_MASK[65] = BIT_A; // A
RAW_CODON_MASK[67] = BIT_C; // C
RAW_CODON_MASK[71] = BIT_G; // G
RAW_CODON_MASK[84] = BIT_T; // T
RAW_CODON_MASK[85] = BIT_T; // U
RAW_CODON_MASK[82] = BIT_A | BIT_G; // R
RAW_CODON_MASK[89] = BIT_C | BIT_T; // Y
RAW_CODON_MASK[83] = BIT_G | BIT_C; // S
RAW_CODON_MASK[87] = BIT_A | BIT_T; // W
RAW_CODON_MASK[75] = BIT_G | BIT_T; // K
RAW_CODON_MASK[77] = BIT_A | BIT_C; // M
RAW_CODON_MASK[66] = BIT_C | BIT_G | BIT_T; // B
RAW_CODON_MASK[68] = BIT_A | BIT_G | BIT_T; // D
RAW_CODON_MASK[72] = BIT_A | BIT_C | BIT_T; // H
RAW_CODON_MASK[86] = BIT_A | BIT_C | BIT_G; // V
RAW_CODON_MASK[78] = BIT_ANY; // N
// Lowercase fallback just in case
for (let c = 97; c <= 122; c++) {
  RAW_CODON_MASK[c] = RAW_CODON_MASK[c - 32]!;
}

const SINGLE_BITS: readonly number[] = [BIT_A, BIT_C, BIT_G, BIT_T];

function rawAsciiToCodonMask(code: number): number {
  return code >= 0 && code < 128 ? RAW_CODON_MASK[code]! : 0;
}

function complementMask(m: number): number {
  if (m === 0) return 0;
  let out = 0;
  if (m & BIT_A) out |= BIT_T;
  if (m & BIT_T) out |= BIT_A;
  if (m & BIT_C) out |= BIT_G;
  if (m & BIT_G) out |= BIT_C;
  return out;
}

/**
 * Translates a 3-position nucleotide bitmask codon into an unambiguous amino acid.
 * Returns null whenever any position is a gap (mask === 0) or when IUPAC ambiguity
 * expands to more than one distinct amino acid.
 */
export function translateCodonMasks(m0: number, m1: number, m2: number): string | null {
  if (m0 === 0 || m1 === 0 || m2 === 0) return null;
  let resolved: string | null = null;
  for (let i = 0; i < 4; i++) {
    const b0 = SINGLE_BITS[i]!;
    if ((m0 & b0) === 0) continue;
    const ch0 = MASK_TO_BASE[b0]!;
    for (let j = 0; j < 4; j++) {
      const b1 = SINGLE_BITS[j]!;
      if ((m1 & b1) === 0) continue;
      const ch1 = MASK_TO_BASE[b1]!;
      for (let k = 0; k < 4; k++) {
        const b2 = SINGLE_BITS[k]!;
        if ((m2 & b2) === 0) continue;
        const aa = CODON_TABLE[ch0 + ch1 + MASK_TO_BASE[b2]!];
        if (!aa) return null;
        if (resolved === null) {
          resolved = aa;
        } else if (resolved !== aa) {
          return null;
        }
      }
    }
  }
  return resolved;
}

export function translateCodon(codon: string): string {
  if (codon.length !== 3) return 'X';
  const aa = translateCodonMasks(
    rawAsciiToCodonMask(codon.charCodeAt(0)),
    rawAsciiToCodonMask(codon.charCodeAt(1)),
    rawAsciiToCodonMask(codon.charCodeAt(2))
  );
  return aa ?? 'X';
}

interface CdsEntry {
  readonly name: string;
  readonly start0: number; // 0-based inclusive
  readonly end0: number;   // 0-based inclusive
  readonly strand: '+' | '-' | '.';
  readonly phase: 0 | 1 | 2;
}

function buildCdsList(features?: readonly GenomeFeature[]): CdsEntry[] {
  if (!features || features.length === 0) return [];
  const cds = features.filter((f) => {
    const t = f.type.toUpperCase();
    return t === 'CDS' || t === 'ORF';
  });
  return cds.map((f) => ({
    name: f.name,
    start0: f.start - 1,
    end0: f.end - 1,
    strand: f.strand,
    phase: f.phase,
  }));
}

function findOverlappingCds(site0: number, cdsList: readonly CdsEntry[]): CdsEntry | null {
  for (let i = 0; i < cdsList.length; i++) {
    const c = cdsList[i]!;
    if (site0 >= c.start0 && site0 <= c.end0) return c;
  }
  return null;
}

export function reconstructParsimonyMutations(
  tree: PhyloTree,
  alignment: AlignmentData,
  features?: readonly GenomeFeature[]
): ParsimonyResult {
  const n = tree.nodeCount;
  const seqLen = alignment.length;
  const varSites = alignment.variableSites;
  const numVar = varSites.length;

  // Map tree tips -> alignment sequence index (-1 if absent)
  const tipToSeqIdx = new Int32Array(n).fill(-1);
  let mappedTipCount = 0;
  for (let i = 0; i < tree.tipIndices.length; i++) {
    const nodeIdx = tree.tipIndices[i]!;
    const nm = tree.names[nodeIdx] ?? '';
    const seqIdx = alignment.nameToIndex[nm];
    if (seqIdx !== undefined) {
      tipToSeqIdx[nodeIdx] = seqIdx;
      mappedTipCount++;
    }
  }

  if (mappedTipCount < 2 || numVar === 0) {
    return {
      branchMutations: {},
      siteStats: {},
      totalMutations: 0,
      homoplasicMutationCount: 0,
      mappedTipCount,
      variableSites: varSites,
      rootVariableStates: new Uint8Array(numVar),
    };
  }

  const post = getPostorderIndices(tree);
  // Preorder order: root down
  const pre = new Int32Array(n);
  {
    const st: number[] = [tree.rootIndex];
    let cur = 0;
    while (st.length > 0) {
      const u = st.pop()!;
      pre[cur++] = u;
      const ch: number[] = [];
      for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) ch.push(c);
      for (let k = ch.length - 1; k >= 0; k--) st.push(ch[k]!);
    }
  }

  const fitchMask = new Uint8Array(n);
  const assignedState = new Uint8Array(n);
  // Store reconstructed states for all nodes across variable sites only when needed for codon lookup
  // Flat matrix: varIndex * n + nodeIdx -> single bit (1, 2, 4, 8)
  const reconstructedStates = new Uint8Array(numVar * n);
  const varSiteToIndex = new Map<number, number>();
  for (let v = 0; v < numVar; v++) {
    varSiteToIndex.set(varSites[v]!, v);
  }

  const rawBranchMuts: Map<
    number,
    Array<{ site0: number; fromBit: number; toBit: number; varIdx: number }>
  > = new Map();
  const siteStats: Record<number, SiteParsimonyStats> = {};
  const rootVariableStates = new Uint8Array(numVar);

  // Track identical derived mutations across independent branches: key = `${site0}:${toBit}` -> count
  const derivedCounts = new Map<string, number>();

  for (let v = 0; v < numVar; v++) {
    const site0 = varSites[v]!;
    let observedMask = 0;

    // 1. Bottom-up Fitch pass
    for (let i = 0; i < n; i++) {
      const u = post[i]!;
      if (tree.isTip[u]) {
        const sIdx = tipToSeqIdx[u]!;
        if (sIdx >= 0) {
          const code = alignment.sequences[sIdx * seqLen + site0]!;
          const m = code < 128 ? ASCII_TO_MASK[code]! : BIT_ANY;
          fitchMask[u] = m;
          // Count unambiguous bases present across mapped tips for minSteps
          if (m === BIT_A || m === BIT_C || m === BIT_G || m === BIT_T) {
            observedMask |= m;
          }
        } else {
          fitchMask[u] = BIT_ANY;
        }
      } else {
        let inter = BIT_ANY;
        let union = 0;
        let first = true;
        for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
          const cm = fitchMask[c]!;
          if (first) {
            inter = cm;
            union = cm;
            first = false;
          } else {
            const nextInter = inter & cm;
            if (nextInter !== 0) {
              inter = nextInter;
            } else {
              inter = inter | cm;
            }
            union |= cm;
          }
        }
        fitchMask[u] = inter !== 0 ? inter : union || BIT_ANY;
      }
    }

    // Count distinct unambiguous observed states at this site
    let distinctStates = 0;
    if (observedMask & BIT_A) distinctStates++;
    if (observedMask & BIT_C) distinctStates++;
    if (observedMask & BIT_G) distinctStates++;
    if (observedMask & BIT_T) distinctStates++;
    const minSteps = Math.max(0, distinctStates - 1);

    // 2. Top-down assignment pass
    // Prefer consensus base at root if compatible with root Fitch mask
    const consCode = alignment.consensus[site0]!;
    const consMask = consCode < 128 ? ASCII_TO_MASK[consCode]! : BIT_A;
    const rootState = pickSingleBit(fitchMask[tree.rootIndex]!, consMask);
    assignedState[tree.rootIndex] = rootState;
    rootVariableStates[v] = MASK_TO_ASCII[rootState]!;

    let totalSteps = 0;
    const vOffset = v * n;
    reconstructedStates[vOffset + tree.rootIndex] = rootState;

    for (let i = 1; i < n; i++) {
      const u = pre[i]!;
      const p = tree.parent[u]!;
      const pState = assignedState[p]!;
      const uMask = fitchMask[u]!;
      const uState = pickSingleBit(uMask, pState);
      assignedState[u] = uState;
      reconstructedStates[vOffset + u] = uState;

      if (uState !== pState) {
        totalSteps++;
        let list = rawBranchMuts.get(u);
        if (!list) {
          list = [];
          rawBranchMuts.set(u, list);
        }
        list.push({ site0, fromBit: pState, toBit: uState, varIdx: v });

        const key = `${site0}:${uState}`;
        derivedCounts.set(key, (derivedCounts.get(key) ?? 0) + 1);
      }
    }

    const ci = totalSteps > 0 ? Math.min(1, minSteps / totalSteps) : 1;
    siteStats[site0 + 1] = {
      site: site0 + 1,
      minSteps,
      totalSteps,
      consistencyIndex: ci,
    };
  }

  // Lazily memoize whether a site contains any gap ('-') or non-ACGT IUPAC ambiguity in the alignment
  const siteHasGapOrAmbig = new Map<number, boolean>();
  const checkSiteHasGapOrAmbig = (pos0: number): boolean => {
    const cached = siteHasGapOrAmbig.get(pos0);
    if (cached !== undefined) return cached;
    let flagged = false;
    for (let s = 0; s < alignment.sequenceCount; s++) {
      const m = rawAsciiToCodonMask(alignment.sequences[s * seqLen + pos0]!);
      if (m !== BIT_A && m !== BIT_C && m !== BIT_G && m !== BIT_T) {
        flagged = true;
        break;
      }
    }
    siteHasGapOrAmbig.set(pos0, flagged);
    return flagged;
  };

  // Return strict 4-bit nucleotide mask for nodeIdx at 0-based pos0 (0 = gap/missing, multi-bit = unresolved IUPAC)
  const getNodeCodonMask = (nodeIdx: number, pos0: number): number => {
    if (tree.isTip[nodeIdx]) {
      const sIdx = tipToSeqIdx[nodeIdx]!;
      if (sIdx >= 0) {
        return rawAsciiToCodonMask(alignment.sequences[sIdx * seqLen + pos0]!);
      }
    } else if (checkSiteHasGapOrAmbig(pos0)) {
      let mapped = 0;
      let gapped = 0;
      let concrete = 0;
      let unionMask = 0;
      const stack: number[] = [nodeIdx];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        if (tree.isTip[cur]) {
          const sIdx = tipToSeqIdx[cur]!;
          if (sIdx >= 0) {
            mapped++;
            const m = rawAsciiToCodonMask(alignment.sequences[sIdx * seqLen + pos0]!);
            if (m === 0) {
              gapped++;
            } else {
              unionMask |= m;
              if (m === BIT_A || m === BIT_C || m === BIT_G || m === BIT_T) {
                concrete++;
              }
            }
          }
        } else {
          for (let c = tree.firstChild[cur]!; c !== -1; c = tree.nextSibling[c]!) {
            stack.push(c);
          }
        }
      }
      if (mapped > 0) {
        // Clade-defining deletion / frameshift or completely non-concrete site in this clade
        if (gapped === mapped || (gapped > 0 && concrete === 0)) return 0;
        if (concrete === 0 && unionMask !== 0) return unionMask;
      }
    }

    const vIdx = varSiteToIndex.get(pos0);
    if (vIdx !== undefined) {
      return reconstructedStates[vIdx * n + nodeIdx]!;
    }
    return rawAsciiToCodonMask(alignment.consensus[pos0]!);
  };

  const cdsList = buildCdsList(features);
  const subTipCounts = getSubtreeTipCounts(tree);
  const branchMutations: Record<number, BranchMutation[]> = {};
  let totalMutations = 0;
  let homoplasicMutationCount = 0;

  for (const [nodeIdx, muts] of rawBranchMuts.entries()) {
    const parentIdx = tree.parent[nodeIdx]!;
    const descendantTipCount = subTipCounts[nodeIdx] ?? (tree.isTip[nodeIdx] ? 1 : 2);
    const out: BranchMutation[] = [];

    for (let k = 0; k < muts.length; k++) {
      const m = muts[k]!;
      const site1 = m.site0 + 1;
      const fromNt = MASK_TO_BASE[m.fromBit]!;
      const toNt = MASK_TO_BASE[m.toBit]!;
      const ntLabel = `${fromNt}${site1}${toNt}`;
      const occ = derivedCounts.get(`${m.site0}:${m.toBit}`) ?? 1;
      const stats = siteStats[site1]!;
      const isHomoplasy = occ > 1 || stats.consistencyIndex < 0.9999;

      let gene: string | undefined;
      let codonPosition: number | undefined;
      let fromAa: string | undefined;
      let toAa: string | undefined;
      let aaLabel: string | undefined;
      let isSynonymous: boolean | undefined;

      const cds = findOverlappingCds(m.site0, cdsList);
      if (cds && parentIdx >= 0) {
        gene = cds.name;
        if (cds.strand !== '-') {
          const rel = m.site0 - (cds.start0 + cds.phase);
          if (rel >= 0) {
            const cIdx = Math.floor(rel / 3);
            const cStart = cds.start0 + cds.phase + cIdx * 3;
            if (cStart + 2 <= cds.end0 && cStart + 2 < seqLen) {
              const pAa = translateCodonMasks(
                getNodeCodonMask(parentIdx, cStart),
                getNodeCodonMask(parentIdx, cStart + 1),
                getNodeCodonMask(parentIdx, cStart + 2)
              );
              const uAa = translateCodonMasks(
                getNodeCodonMask(nodeIdx, cStart),
                getNodeCodonMask(nodeIdx, cStart + 1),
                getNodeCodonMask(nodeIdx, cStart + 2)
              );
              if (pAa !== null && uAa !== null) {
                codonPosition = cIdx + 1;
                fromAa = pAa;
                toAa = uAa;
                isSynonymous = pAa === uAa;
                aaLabel = `${gene}:${pAa}${codonPosition}${uAa}`;
              }
            }
          }
        } else {
          // Reverse strand CDS
          const rel = cds.end0 - cds.phase - m.site0;
          if (rel >= 0) {
            const cIdx = Math.floor(rel / 3);
            const cEnd = cds.end0 - cds.phase - cIdx * 3;
            if (cEnd - 2 >= cds.start0 && cEnd < seqLen) {
              const pAa = translateCodonMasks(
                complementMask(getNodeCodonMask(parentIdx, cEnd)),
                complementMask(getNodeCodonMask(parentIdx, cEnd - 1)),
                complementMask(getNodeCodonMask(parentIdx, cEnd - 2))
              );
              const uAa = translateCodonMasks(
                complementMask(getNodeCodonMask(nodeIdx, cEnd)),
                complementMask(getNodeCodonMask(nodeIdx, cEnd - 1)),
                complementMask(getNodeCodonMask(nodeIdx, cEnd - 2))
              );
              if (pAa !== null && uAa !== null) {
                codonPosition = cIdx + 1;
                fromAa = pAa;
                toAa = uAa;
                isSynonymous = pAa === uAa;
                aaLabel = `${gene}:${pAa}${codonPosition}${uAa}`;
              }
            }
          }
        }
      }

      if (isHomoplasy) homoplasicMutationCount++;
      totalMutations++;

      const classification = classifyBranchMutation(
        { isHomoplasy, consistencyIndex: stats.consistencyIndex },
        descendantTipCount
      );

      out.push({
        site: site1,
        fromNt,
        toNt,
        ntLabel,
        gene,
        codonPosition,
        fromAa,
        toAa,
        aaLabel,
        isSynonymous,
        isHomoplasy,
        occurrenceCount: occ,
        consistencyIndex: stats.consistencyIndex,
        descendantTipCount,
        classification,
      });
    }

    out.sort((a, b) => a.site - b.site);
    branchMutations[nodeIdx] = out;
  }

  return {
    branchMutations,
    siteStats,
    totalMutations,
    homoplasicMutationCount,
    mappedTipCount,
    variableSites: varSites,
    rootVariableStates,
  };
}
