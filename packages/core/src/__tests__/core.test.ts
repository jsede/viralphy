import { describe, expect, it, beforeAll } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  parseNewick,
  serializeNewick,
  parseNexus,
  serializeNexus,
  parseAuspiceJson,
  parseTree,
  extractAnnotationMetadata,
  parseFasta,
  parseGff3,
  parseMetadataTable,
  detectCoordinateColumn,
  parseRecombinationTsv,
  formatCompactRecombEventId,
  resolveRecombinationEvents,
  resolveRecombinationTaxonToCategory,
  parseDecimalDate,
  extractDateFromLabel,
  formatDecimalDateISO,
  midpointRoot,
  rerootAtBranch,
  ladderizeTree,
  searchTree,
  resolveTipDates,
  getRootToTipDistances,
  getSubtreeTipCounts,
  getChildren,
  computeTemporalRegression,
  optimizeBestFitRoot,
  reconstructParsimonyMutations,
  createVphySession,
  serializeVphySession,
  parseVphySession,
  inferBranchUnit,
  inferSupportDefaults,
  resolveNodeSupport,
  parseDualSupportLabel,
  evaluateSupportTier,
  extractSubtree,
  pruneTips,
  formatTipDisplayLabel,
  detectAlignmentAlphabet,
  buildReferenceCoordinateMap,
  classifyBranchMutation,
  shouldAutoEnableMetadataColumn,
  formatCollapsedCladeLabel,
  formatCladeEpidemiologicalSubtext,
  generateFigureCaption,
  generateStructuredCaption,
  generateAltText,
  buildPrivacySafeTechReport,
  computeScopedCounts,
  JOURNAL_REGISTRY,
  JOURNAL_REGISTRY_REVISION,
  VIRALPHY_BUILD_ID,
  getJournalProfile,
  listJournalProfiles,
  compareJournalProfileSpecs,
  validateJournalRegistry,
  getDescendantTipIds,
  getOriginalTipIds,
  findNodeByDescendantTipIds,
  replayTopologyOps,
  extractStableAnnotations,
  resolveStableAnnotations,
  createVphySessionV2,
  createStyleTemplateVphy,
  estimateEmbeddedDataSummary,
  isVphySessionV2,
  translateCodon,
  validateSearchRegex,
  reconstructBranchTraitStates,
  analyzeFocalTipSelection,
  type PhyloTree,
  type VphyViewState,
} from '../index.js';

const REPO_ROOT = resolve(process.cwd());
const FIXTURES_DIR = resolve(REPO_ROOT, 'qa/fixtures/generated');

function readFixture(relPath: string): string {
  return readFileSync(resolve(FIXTURES_DIR, relPath), 'utf-8');
}

function pairwiseTipDistance(tree: PhyloTree, tipA: string, tipB: string): number {
  const idxA = tree.names.indexOf(tipA);
  const idxB = tree.names.indexOf(tipB);
  if (idxA < 0 || idxB < 0) throw new Error(`Tip not found: ${tipA} or ${tipB}`);
  const distToAnc = new Map<number, number>();
  let cur = idxA;
  let d = 0;
  while (cur !== -1) {
    distToAnc.set(cur, d);
    const bl = tree.branchLength[cur]!;
    d += Number.isFinite(bl) && bl > 0 ? bl : 0;
    cur = tree.parent[cur]!;
  }
  cur = idxB;
  d = 0;
  while (cur !== -1) {
    if (distToAnc.has(cur)) {
      return d + distToAnc.get(cur)!;
    }
    const bl = tree.branchLength[cur]!;
    d += Number.isFinite(bl) && bl > 0 ? bl : 0;
    cur = tree.parent[cur]!;
  }
  return d;
}

beforeAll(() => {
  if (!existsSync(resolve(FIXTURES_DIR, 'beast_mcc_80.nexus'))) {
    execFileSync('python3', [resolve(REPO_ROOT, 'qa/fixtures/generate_fixtures.py')], {
      stdio: 'inherit',
    });
  }
});

describe('Date parsing utilities', () => {
  it('parses YYYY-MM-DD, YYYY-MM, YYYY, decimal years, and leap years accurately', () => {
    expect(parseDecimalDate('2024-01-01')).toBeCloseTo(2024.0, 6);
    expect(parseDecimalDate('2024-02-29')).toBeCloseTo(2024 + 59 / 366, 6);
    expect(parseDecimalDate('2023-02-29')).toBeNull(); // invalid non-leap date
    expect(parseDecimalDate('2023-07')).toBeCloseTo(2023 + (181 + 15.5) / 365, 4);
    expect(parseDecimalDate('2022')).toBeCloseTo(2022.5, 6);
    expect(parseDecimalDate('2024.315')).toBeCloseTo(2024.315, 6);
    expect(parseDecimalDate('NA')).toBeNull();
    expect(parseDecimalDate('UNDATED')).toBeNull();
    expect(formatDecimalDateISO(2024.0)).toBe('2024-01-01');
  });

  it('extracts dates from GISAID and BEAST style labels', () => {
    expect(extractDateFromLabel('VPHY_MCC_001|Human|Sydney|2023-05-14')).toBeCloseTo(
      parseDecimalDate('2023-05-14')!,
      6
    );
    expect(extractDateFromLabel('VPHY_MCC_010|Bat|Perth|UNDATED')).toBeNull();
    expect(
      extractDateFromLabel('hCoV-19/Australia/NSW-ICPMR-S00001/2024|EPI_ISL_19000001|2024-03-15')
    ).toBeCloseTo(parseDecimalDate('2024-03-15')!, 6);
  });
});

describe('BEAST NEXUS parser & serializer (beast_mcc_80.nexus)', () => {
  it('parses 80 tips, Translate map, posterior supports, 95% HPDs, and traits', () => {
    const raw = readFixture('beast_mcc_80.nexus');
    const tree = parseTree(raw);
    expect(tree.sourceFormat).toBe('nexus');
    expect(tree.tipCount).toBe(80);
    expect(tree.nodeCount).toBe(159); // rooted binary 80 tips -> 2*80 - 1 = 159

    let hpdCount = 0;
    let posteriorCount = 0;
    let hostTraitCount = 0;
    for (let u = 0; u < tree.nodeCount; u++) {
      const ann = tree.annotations[u];
      if (!ann) continue;
      if (ann.height95Hpd) {
        hpdCount++;
        expect(ann.height95Hpd[0]).toBeLessThanOrEqual(ann.height95Hpd[1]);
      }
      if (ann.posterior !== undefined) {
        posteriorCount++;
        expect(ann.posterior).toBeGreaterThanOrEqual(0);
        expect(ann.posterior).toBeLessThanOrEqual(1);
      }
      if (typeof ann.traits['host'] === 'string') hostTraitCount++;
    }
    expect(hpdCount).toBe(79); // all 79 internal nodes have 95% HPD
    expect(posteriorCount).toBe(79);
    expect(hostTraitCount).toBe(159);

    // Extract annotation metadata without separate TSV
    const autoMeta = extractAnnotationMetadata(tree);
    expect(autoMeta).not.toBeNull();
    expect(autoMeta!.columns.map((c) => c.name)).toContain('host');
    expect(autoMeta!.matchReport.matchedCount).toBe(80);

    // Round-trip NEXUS serialization
    const exported = serializeNexus(tree);
    const reparsed = parseNexus(exported);
    expect(reparsed.tipCount).toBe(80);
    expect(reparsed.annotations[0]?.height95Hpd).toBeDefined();
  });
});

describe('5,000-tip deeply ladderized torture test (outbreak_5000)', () => {
  it('parses 5,000-tip Newick + 6-column TSV rapidly without stack overflow', () => {
    const nwk = readFixture('outbreak_5000.nwk');
    const tsv = readFixture('outbreak_5000.tsv');

    const t0 = performance.now();
    const tree = parseNewick(nwk);
    const parseTreeMs = performance.now() - t0;

    expect(tree.tipCount).toBe(5000);
    expect(parseTreeMs).toBeLessThan(500);

    // Verify 70-char GISAID tip names preserved verbatim
    const firstTipName = tree.names[tree.tipIndices[0]!]!;
    expect(firstTipName.length).toBeGreaterThanOrEqual(70);
    expect(firstTipName).toContain('EPI_ISL_');

    const t1 = performance.now();
    const meta = parseMetadataTable(tsv, tree);
    const parseMetaMs = performance.now() - t1;
    expect(parseMetaMs).toBeLessThan(500);

    expect(meta.idColumn).toBe('strain');
    expect(meta.matchReport.matchedCount).toBe(5000);
    expect(meta.matchReport.unmatchedTreeTips.length).toBe(0);
    expect(meta.columns.length).toBe(6);

    const catCols = meta.columns.filter((c) => c.kind === 'categorical');
    const contCols = meta.columns.filter((c) => c.kind === 'continuous');
    expect(catCols.length).toBe(3);
    expect(contCols.length).toBe(3);
    // Continuous columns contain NA values parsed as null
    expect(contCols.every((c) => c.missingCount > 0)).toBe(true);

    // Ladderize & midpoint root on 5,000 tips cleanly without recursion overflow
    const ladd = ladderizeTree(tree, 'down');
    expect(ladd.tipCount).toBe(5000);
    const mid = midpointRoot(tree);
    expect(mid.tipCount).toBe(5000);
  });
});

describe('Polytomy, zero/negative branch lengths & special labels (polytomy_edge.nwk)', () => {
  it('handles hard polytomies, 0.0 and negative branch lengths, and quoted special chars', () => {
    const raw = readFixture('polytomy_edge.nwk');
    const tree = parseNewick(raw);

    expect(tree.tipCount).toBe(17);
    expect(tree.diagnostics.polytomyCount).toBeGreaterThanOrEqual(4);
    expect(tree.diagnostics.maxOutDegree).toBe(7);
    expect(tree.diagnostics.zeroLengthBranchCount).toBeGreaterThanOrEqual(5);
    expect(tree.diagnostics.negativeBranchCount).toBeGreaterThanOrEqual(4);
    expect(tree.diagnostics.warnings.length).toBeGreaterThanOrEqual(3);

    const tipNames = Array.from(tree.tipIndices).map((idx) => tree.names[idx]!);
    expect(tipNames).toContain('Virus_A (strain #1) [2024/01]');
    expect(tipNames).toContain('Bat: CoV/HKU-4; isolate "beta"');
    expect(tipNames).toContain('Sample, with: commas & (parens)');
    expect(tipNames).toContain("It's a single-quoted tip");
    expect(tipNames).toContain('São_Paulo/01/2024 | clade-α');
    expect(tipNames).toContain('Tip with   multiple spaces');

    // Negative branch lengths preserved verbatim in raw data
    const negLeafIdx = tree.names.indexOf('Negative_NJ_Leaf');
    expect(tree.branchLength[negLeafIdx]).toBeCloseTo(-0.0118, 6);

    // Round-trip Newick serialization preserves all special labels
    const exported = serializeNewick(tree);
    const reparsed = parseNewick(exported);
    expect(reparsed.tipCount).toBe(17);
    const reparsedNames = Array.from(reparsed.tipIndices).map((idx) => reparsed.names[idx]!);
    expect(reparsedNames).toEqual(tipNames);
  });
});

describe('Nextstrain Auspice v2 JSON parser', () => {
  it('parses Auspice JSON tree with div branch lengths, num_date, and confidence HPDs', () => {
    const auspice = JSON.stringify({
      version: 'v2',
      tree: {
        name: 'NODE_0000000',
        node_attrs: {
          div: 0.0,
          num_date: { value: 2020.1, confidence: [2019.9, 2020.3] },
          clade_membership: { value: '19A' },
        },
        children: [
          {
            name: 'Strain_A/2021',
            node_attrs: {
              div: 0.0012,
              num_date: { value: 2021.2 },
              country: { value: 'Australia' },
            },
          },
          {
            name: 'Strain_B/2022',
            node_attrs: {
              div: 0.0028,
              num_date: { value: 2022.4 },
              country: { value: 'New Zealand' },
            },
          },
        ],
      },
    });
    const tree = parseTree(auspice);
    expect(tree.sourceFormat).toBe('auspice');
    expect(tree.tipCount).toBe(2);
    expect(tree.maxTipDate).toBeCloseTo(2022.4, 5);
    expect(tree.annotations[0]?.height95Hpd).toBeDefined();
    expect(tree.annotations[1]?.traits['country']).toBe('Australia');
    expect(tree.branchLength[1]).toBeCloseTo(0.0012, 6);
    expect(tree.branchLength[2]).toBeCloseTo(0.0028, 6);
  });
});

describe('Tree operations: rerooting, midpoint rooting, ladderize, search, fuzzy metadata', () => {
  it('preserves all pairwise patristic distances across arbitrary branch rerooting', () => {
    const tree = parseNexus(readFixture('beast_mcc_80.nexus'));
    const sampleTips = [
      tree.names[tree.tipIndices[0]!]!,
      tree.names[tree.tipIndices[15]!]!,
      tree.names[tree.tipIndices[40]!]!,
      tree.names[tree.tipIndices[79]!]!,
    ];

    const origPairs: number[] = [];
    for (let i = 0; i < sampleTips.length; i++) {
      for (let j = i + 1; j < sampleTips.length; j++) {
        origPairs.push(pairwiseTipDistance(tree, sampleTips[i]!, sampleTips[j]!));
      }
    }

    // Reroot on an internal branch deep inside the tree
    const rerooted = rerootAtBranch(tree, 25, 0.35);
    expect(rerooted.tipCount).toBe(tree.tipCount);

    let k = 0;
    for (let i = 0; i < sampleTips.length; i++) {
      for (let j = i + 1; j < sampleTips.length; j++) {
        expect(pairwiseTipDistance(rerooted, sampleTips[i]!, sampleTips[j]!)).toBeCloseTo(
          origPairs[k++]!,
          5
        );
      }
    }

    // Midpoint root balances farthest two tips
    const mid = midpointRoot(rerooted);
    const dists = getRootToTipDistances(mid);
    const ch = getChildren(mid, mid.rootIndex);
    expect(ch.length).toBe(2);
    // Max root-to-tip distance in left subtree should equal max in right subtree!
    const maxSub = (start: number): number => {
      let mx = 0;
      const st = [start];
      while (st.length > 0) {
        const u = st.pop()!;
        if (mid.isTip[u]) mx = Math.max(mx, dists[u]!);
        else for (const c of getChildren(mid, u)) st.push(c);
      }
      return mx;
    };
    expect(maxSub(ch[0]!)).toBeCloseTo(maxSub(ch[1]!), 5);
  });

  it('ladderizes siblings strictly by subtree tip counts', () => {
    const tree = parseNexus(readFixture('beast_mcc_80.nexus'));
    const up = ladderizeTree(tree, 'up');
    const countsUp = getSubtreeTipCounts(up);
    for (let u = 0; u < up.nodeCount; u++) {
      const ch = getChildren(up, u);
      for (let k = 1; k < ch.length; k++) {
        expect(countsUp[ch[k]!]!).toBeGreaterThanOrEqual(countsUp[ch[k - 1]!]!);
      }
    }

    const down = ladderizeTree(tree, 'down');
    const countsDown = getSubtreeTipCounts(down);
    for (let u = 0; u < down.nodeCount; u++) {
      const ch = getChildren(down, u);
      for (let k = 1; k < ch.length; k++) {
        expect(countsDown[ch[k]!]!).toBeLessThanOrEqual(countsDown[ch[k - 1]!]!);
      }
    }
  });

  it('detects fuzzy tip-ID mismatches via Levenshtein diagnostics and supports regex search', () => {
    const tree = parseNewick('(Alpha_01:0.1,Beta_02:0.2,Gamma_03:0.3);');
    const tsv = [
      'taxon\thost\tct',
      'Alpha_01\tHuman\t21.5',
      'Beta_03\tBat\t28.0', // typo! 1 edit away from Beta_02
      'Gamma_03\tSwine\tNA',
    ].join('\n');

    const meta = parseMetadataTable(tsv, tree);
    expect(meta.matchReport.matchedCount).toBe(2);
    expect(meta.matchReport.unmatchedTreeTips).toEqual(['Beta_02']);
    expect(meta.matchReport.fuzzySuggestions.length).toBe(1);
    expect(meta.matchReport.fuzzySuggestions[0]).toEqual({
      treeTip: 'Beta_02',
      candidateMetadataId: 'Beta_03',
      editDistance: 1,
    });

    expect(searchTree(tree, '^Alpha|Swine', meta).map((m) => m.tipName)).toEqual([
      'Alpha_01',
      'Gamma_03',
    ]);
    // Invalid regex falls back cleanly without throwing
    expect(searchTree(tree, '[unclosed', meta)).toEqual([]);
  });
});

describe('Temporal molecular clock engine & 1-click Best-Fit Root', () => {
  it('computes accurate clock regression, excludes 10% missing dates, and flags all 3 outliers', () => {
    const tree = parseNexus(readFixture('beast_mcc_80.nexus'));
    const dates = resolveTipDates(tree);
    const reg = computeTemporalRegression(tree, dates);

    expect(reg.validPointCount).toBe(72); // 80 - 8 (10% missing)
    expect(reg.missingDateTips.length).toBe(8);
    expect(reg.slope).toBeGreaterThan(0.5);
    expect(reg.rSquared).toBeGreaterThan(0.55);
    expect(reg.tmrca).toBeGreaterThan(2015);
    expect(reg.tmrca).toBeLessThan(2022);

    // Check that all 3 injected clock-rate outliers (008, 035, 063) are flagged as outliers!
    const outlierNames = reg.points.filter((p) => p.isOutlier).map((p) => p.tipName);
    expect(outlierNames.some((n) => n.startsWith('VPHY_MCC_008|'))).toBe(true);
    expect(outlierNames.some((n) => n.startsWith('VPHY_MCC_035|'))).toBe(true);
    expect(outlierNames.some((n) => n.startsWith('VPHY_MCC_063|'))).toBe(true);
  });

  it('recovers optimal root from a deliberately mis-rooted tree via O(N) optimization', () => {
    const tree = parseNexus(readFixture('beast_mcc_80.nexus'));
    const dates = resolveTipDates(tree);

    // Deliberately mis-root on a recent tip branch so R^2 drops severely
    const misrooted = rerootAtBranch(tree, tree.tipIndices[79]!, 0.5);
    const badReg = computeTemporalRegression(misrooted, dates);

    const optR2 = optimizeBestFitRoot(misrooted, dates, 'max-r2');
    expect(optR2.evaluatedBranches).toBe(misrooted.nodeCount - 1);
    expect(optR2.regression.slope).toBeGreaterThan(0);
    expect(optR2.regression.rSquared).toBeGreaterThan(badReg.rSquared + 0.25);

    const optRmse = optimizeBestFitRoot(misrooted, dates, 'min-rmse');
    expect(optRmse.regression.slope).toBeGreaterThan(0);
    expect(optRmse.regression.rmse).toBeLessThan(badReg.rmse);
  });
});

describe('Delphy-inspired Fitch Parsimony Mutation Mapper (recomb_viral_30kb)', () => {
  it('parses 30 kb FASTA, GFF3, recombination TSV and maps NT/AA mutations + homoplasies', () => {
    const tree = parseNewick(readFixture('recomb_viral_30kb/tree.nwk'));
    const alignment = parseFasta(readFixture('recomb_viral_30kb/alignment.fasta'));
    const features = parseGff3(readFixture('recomb_viral_30kb/genome.gff3'));
    const recomb = parseRecombinationTsv(readFixture('recomb_viral_30kb/recombination.tsv'));

    expect(tree.tipCount).toBe(40);
    expect(alignment.sequenceCount).toBe(40);
    expect(alignment.length).toBe(30000);
    expect(features.length).toBe(11);
    expect(features.map((f) => f.name)).toContain('S');
    expect(recomb.length).toBe(2);
    expect(recomb[0]!.start).toBe(13800);
    expect(recomb[0]!.end).toBe(16200);
    expect(recomb[1]!.start).toBe(21551);
    expect(recomb[1]!.end).toBe(25400);

    const t0 = performance.now();
    const pars = reconstructParsimonyMutations(tree, alignment, features);
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(200);
    expect(pars.mappedTipCount).toBe(40);
    expect(pars.totalMutations).toBeGreaterThan(50);
    // Convergent homoplasies + recombinant Spike block create clear homoplasic mutations
    expect(pars.homoplasicMutationCount).toBeGreaterThanOrEqual(6);

    // Ensure no frameshift gap ('-') or ambiguity ('N','R','Y') was hallucinated as a nucleotide mutation
    const allMuts = Object.values(pars.branchMutations).flat();
    expect(allMuts.every((m) => /^[ACGT]$/.test(m.fromNt) && /^[ACGT]$/.test(m.toNt))).toBe(true);

    // Collect all internal-branch non-synonymous amino-acid mutations
    const internalAaMuts = Object.entries(pars.branchMutations)
      .filter(([nodeId]) => !tree.isTip[Number(nodeId)])
      .flatMap(([, muts]) => muts)
      .filter((m) => m.aaLabel && !m.isSynonymous);

    expect(internalAaMuts.length).toBeGreaterThan(20);
    // Verify Spike and ORF1b mutations were translated properly
    expect(internalAaMuts.some((m) => m.gene === 'S')).toBe(true);
    expect(internalAaMuts.some((m) => m.gene === 'ORF1b')).toBe(true);
    expect(internalAaMuts.some((m) => m.isHomoplasy)).toBe(true);

    // Zero premature internal stop codons ('*') and zero bogus 'X' AA calls across all branches
    for (const mut of allMuts) {
      expect(mut.fromAa).not.toBe('X');
      expect(mut.toAa).not.toBe('X');
      expect(mut.toAa).not.toBe('*');
      expect(mut.fromAa).not.toBe('*');
    }
  });

  it('safely skips AA translation for partial-codon gaps, frameshift indels, and unresolved IUPAC codons', () => {
    // 5-tip tree: ((A, B), ((C, D), E))
    // 18 bp synthetic CDS (6 codons, 1-based 1..18):
    //   Codon 1 (1..3):   ATG (M) - conserved start
    //   Codon 2 (4..6):   GCT (A) -> tip A has 'A-T' (1-nt frameshift gap + pos4 G->A) -> MUST skip AA!
    //   Codon 3 (7..9):   AAA (K) -> clade (C,D) both have 'C--' (2-nt clade frameshift gap + pos7 A->C) -> MUST skip AA!
    //   Codon 4 (10..12): AAC (N) -> tip B has 'CAN' (pos10 A->C + unresolved N at pos12: CAA/CAG=Q vs CAC/CAT=H) -> MUST skip AA!
    //   Codon 5 (13..15): GCT (A) -> clade (C,D) has 'ACT' (A->T clean nonsynonymous) -> MUST translate ORF1:A5T!
    //   Codon 6 (16..18): TAA (*) - conserved terminal stop
    const nwk = '((A:0.01,B:0.01):0.01,((C:0.01,D:0.01):0.01,E:0.01):0.01);';
    const fasta = [
      '>A',
      'ATGA-TAAAAACGCTTAA',
      '>B',
      'ATGGCTAAACANGCTTAA',
      '>C',
      'ATGGCTC--AACACTTAA',
      '>D',
      'ATGGCTC--AACACTTAA',
      '>E',
      'ATGGCTAAAAACGCTTAA',
    ].join('\n');
    const gff3 = [
      '##gff-version 3',
      'SYN\tviralphy\tCDS\t1\t18\t.\t+\t0\tID=ORF1;Name=ORF1;product=Synthetic test CDS',
    ].join('\n');

    const tree = parseNewick(nwk);
    const alignment = parseFasta(fasta);
    const features = parseGff3(gff3);
    const pars = reconstructParsimonyMutations(tree, alignment, features);
    const allMuts = Object.values(pars.branchMutations).flat();

    // Never emit 'X' as an amino acid
    expect(allMuts.every((m) => m.fromAa !== 'X' && m.toAa !== 'X')).toBe(true);

    // Site 4 (G4A on tip A inside partial-codon gap A-T): NT mutation kept, AA translation skipped!
    const mutSite4 = allMuts.find((m) => m.site === 4);
    expect(mutSite4).toBeDefined();
    expect(mutSite4!.ntLabel).toBe('G4A');
    expect(mutSite4!.gene).toBe('ORF1');
    expect(mutSite4!.aaLabel).toBeUndefined();
    expect(mutSite4!.fromAa).toBeUndefined();
    expect(mutSite4!.toAa).toBeUndefined();

    // Site 7 (A7C on clade (C,D) inside 2-nt frameshift gap C--): NT mutation kept, AA translation skipped!
    const mutSite7 = allMuts.find((m) => m.site === 7);
    expect(mutSite7).toBeDefined();
    expect(mutSite7!.ntLabel).toBe('A7C');
    expect(mutSite7!.gene).toBe('ORF1');
    expect(mutSite7!.aaLabel).toBeUndefined();

    // Site 10 (A10C on tip B inside unresolved IUPAC codon CAN): NT mutation kept, AA translation skipped!
    const mutSite10 = allMuts.find((m) => m.site === 10);
    expect(mutSite10).toBeDefined();
    expect(mutSite10!.ntLabel).toBe('A10C');
    expect(mutSite10!.gene).toBe('ORF1');
    expect(mutSite10!.aaLabel).toBeUndefined();

    // Site 13 (G13A on clade (C,D) inside clean codon GCT->ACT): translates accurately to ORF1:A5T!
    const mutSite13 = allMuts.find((m) => m.site === 13);
    expect(mutSite13).toBeDefined();
    expect(mutSite13!.ntLabel).toBe('G13A');
    expect(mutSite13!.aaLabel).toBe('ORF1:A5T');
    expect(mutSite13!.fromAa).toBe('A');
    expect(mutSite13!.toAa).toBe('T');
    expect(mutSite13!.isSynonymous).toBe(false);
  });
});

describe('.vphy session bundle round-trip', () => {
  it('serializes and parses VphySession cleanly including v0.4 semantic fields', () => {
    const session = createVphySession('Test Outbreak Session', {
      layoutMode: 'time-scaled',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 125,
      branchUnit: 'years',
      calendarAnchor: 2024.5,
      supportType: 'sh-alrt',
      supportScale: '0-100',
      bracketRule: 'monophyletic',
      bracketMinSize: 4,
      showBracketCaption: true,
      expandLegendRows: true,
      exportIncludeSelections: false,
      ladderize: 'down',
      collapsedNodeIds: [12, 44],
      showTipLabels: true,
      showHpdBars: true,
      showNodeSupports: true,
      showScaleBar: true,
      showLegends: true,
      supportThreshold: 0.7,
      showSnpTrack: false,
      snpTrackMode: 'nt',
      genomeWindow: null,
      showGenomeMap: false,
      showRecombination: false,
      tracks: [{ column: 'division', visible: true, kind: 'categorical', hideLegend: true }],
      colorBranchesBy: 'host',
      dateColumn: null,
      searchQuery: '',
      selectedNodeId: null,
      highlightedTipIds: [],
      showTemporalPanel: true,
      showCladeInspector: false,
    });
    const raw = serializeVphySession(session);
    const restored = parseVphySession(raw);
    expect(restored.schemaVersion).toBe('1.0.0');
    expect(restored.viewState.collapsedNodeIds).toEqual([12, 44]);
    expect(restored.viewState.journalPreset).toBe('double-column');
    expect(restored.viewState.branchUnit).toBe('years');
    expect(restored.viewState.calendarAnchor).toBeCloseTo(2024.5, 6);
    expect(restored.viewState.supportType).toBe('sh-alrt');
    expect(restored.viewState.supportScale).toBe('0-100');
    expect(restored.viewState.bracketRule).toBe('monophyletic');
    expect(restored.viewState.expandLegendRows).toBe(true);
    expect(restored.viewState.tracks[0]?.hideLegend).toBe(true);
  });
});

describe('v0.4 Publication Integrity: Branch Units, Support Semantics, Autapomorphy & ML 205-tip Fixture', () => {
  const ML_DIR = resolve(REPO_ROOT, 'qa/fixtures/ml_outbreak_205_11orf');
  const readMl = (name: string) => readFileSync(resolve(ML_DIR, name), 'utf-8');

  it('infers explicit branchUnit (years vs substitutions) and preserves it across ladderize & reroot', () => {
    const beast = parseNexus(readFixture('beast_mcc_80.nexus'));
    expect(beast.branchUnit).toBe('years');
    expect(beast.calendarAnchor).toBeGreaterThan(2022);

    const beastLad = ladderizeTree(beast, 'down');
    expect(beastLad.branchUnit).toBe('years');
    expect(beastLad.calendarAnchor).toBeCloseTo(beast.calendarAnchor!, 5);

    const beastReroot = rerootAtBranch(beast, 10, 0.4);
    expect(beastReroot.branchUnit).toBe('years');

    const mlTree = parseNewick(readMl('tree.nwk'));
    const mlMeta = parseMetadataTable(readMl('metadata.tsv'), mlTree);
    const mlDates = resolveTipDates(mlTree, mlMeta, 'date');
    const mlTemporal = computeTemporalRegression(mlTree, mlDates);

    expect(mlTree.tipCount).toBe(205);
    expect(mlTree.branchUnit).toBe('substitutions');
    expect(inferBranchUnit(mlTree, mlTemporal).branchUnit).toBe('substitutions');
    expect(mlTemporal.slope).toBeLessThan(0.01);
    expect(mlTemporal.points.filter((p) => p.isOutlier).length).toBeGreaterThanOrEqual(2);

    // Auspice tree with num_date defaults to 'years'
    const auspice = parseAuspiceJson(
      JSON.stringify({
        tree: {
          name: 'root',
          node_attrs: { num_date: { value: 2021.0 } },
          children: [
            { name: 'A', node_attrs: { num_date: { value: 2022.5 } } },
            { name: 'B', node_attrs: { num_date: { value: 2024.0 } } },
          ],
        },
      })
    );
    expect(auspice.branchUnit).toBe('years');
  });

  it('infers conservative support defaults and strictly distinguishes 0, missing, and non-numeric Node IDs', () => {
    const beast = parseNexus(readFixture('beast_mcc_80.nexus'));
    expect(beast.defaultSupportType).toBe('posterior');
    expect(beast.defaultSupportScale).toBe('0-1');

    const mlTree = parseNewick(readMl('tree.nwk'));
    // Generic Newick with 0, 0.732, 0.924, 1 must NOT be hardcoded as Posterior
    expect(mlTree.defaultSupportType).toBe('support');
    expect(mlTree.defaultSupportScale).toBe('0-1');

    // Verify 0, 0.732, 0.924, 1, and unlabeled "" are all cleanly distinguished!
    const internalLabels = new Set<string>();
    let zeroNode = -1;
    let unlabeledNode = -1;
    let strongNode = -1;
    for (let u = 0; u < mlTree.nodeCount; u++) {
      if (mlTree.isTip[u] || u === mlTree.rootIndex) continue;
      const lbl = (mlTree.names[u] ?? '').trim();
      internalLabels.add(lbl);
      if (lbl === '0' && zeroNode === -1) zeroNode = u;
      if (lbl === '' && unlabeledNode === -1) unlabeledNode = u;
      if (lbl === '1' && strongNode === -1) strongNode = u;
    }
    expect(internalLabels.has('0')).toBe(true);
    expect(internalLabels.has('0.732')).toBe(true);
    expect(internalLabels.has('0.924')).toBe(true);
    expect(internalLabels.has('1')).toBe(true);
    expect(zeroNode).toBeGreaterThan(-1);
    expect(unlabeledNode).toBeGreaterThan(-1);

    const resZero = resolveNodeSupport(mlTree, zeroNode, 'support', 'auto');
    expect(resZero.numericValue).toBe(0);
    expect(resZero.normalized01).toBe(0);
    expect(resZero.isMissing).toBe(false);

    const resUnlabeled = resolveNodeSupport(mlTree, unlabeledNode, 'support', 'auto');
    expect(resUnlabeled.numericValue).toBeNull();
    expect(resUnlabeled.normalized01).toBeNull();
    expect(resUnlabeled.isMissing).toBe(true);

    const resStrongShAlrt = resolveNodeSupport(mlTree, strongNode, 'sh-alrt', '0-1');
    expect(resStrongShAlrt.numericValue).toBe(1);
    expect(resStrongShAlrt.normalized01).toBe(1);

    // Non-numeric internal node IDs must stay distinct from numeric supports
    const namedTree = parseNewick('((A:0.01,B:0.01)Clade_Alpha:0.02,(C:0.01,D:0.01)Clade_Beta:0.02);');
    expect(namedTree.defaultSupportType).toBe('node-id');
    expect(
      inferSupportDefaults(
        namedTree.annotations,
        namedTree.names,
        namedTree.isTip,
        namedTree.rootIndex,
        namedTree.sourceFormat
      ).defaultSupportType
    ).toBe('node-id');
    const alphaIdx = namedTree.names.indexOf('Clade_Alpha');
    const resAlpha = resolveNodeSupport(namedTree, alphaIdx, 'support', 'auto');
    expect(resAlpha.numericValue).toBeNull();
    expect(resAlpha.isNonNumericId).toBe(true);
    expect(resAlpha.rawLabel).toBe('Clade_Alpha');

    // 0-100 scale detection on bootstrap Newick
    const pctTree = parseNewick('((A:0.01,B:0.01)98:0.02,(C:0.01,D:0.01)74:0.02);');
    expect(pctTree.defaultSupportType).toBe('support');
    expect(pctTree.defaultSupportScale).toBe('0-100');
    const n98 = pctTree.names.indexOf('98');
    expect(resolveNodeSupport(pctTree, n98, 'bootstrap', 'auto').normalized01).toBeCloseTo(0.98, 5);
  });

  it('classifies terminal CI=1 mutations as Autapomorphy, internal CI=1 as Synapomorphy, and CI<1 as Homoplasy', () => {
    const mlTree = parseNewick(readMl('tree.nwk'));
    const aln = parseFasta(readMl('alignment.fasta'));
    const gff = parseGff3(readMl('genome.gff3'));

    expect(aln.sequenceCount).toBe(205);
    expect(aln.length).toBe(11000);
    expect(gff.map((f) => f.name)).toEqual([
      'C',
      'prM',
      'E',
      'NS1',
      'NS2A',
      'NS2B',
      'NS3',
      'NS4A',
      '2K',
      'NS4B',
      'NS5',
    ]);

    const pars = reconstructParsimonyMutations(mlTree, aln, gff);
    let synapCount = 0;
    let autapCount = 0;
    let homoCount = 0;

    for (const [nidStr, muts] of Object.entries(pars.branchMutations)) {
      const nid = Number(nidStr);
      const isTip = mlTree.isTip[nid] === 1;
      for (const m of muts) {
        expect(m.toAa).not.toBe('*');
        expect(m.fromAa).not.toBe('*');
        expect(m.toAa).not.toBe('X');
        if (m.isHomoplasy || m.consistencyIndex < 1) {
          expect(m.classification).toBe('homoplasy');
          expect(classifyBranchMutation(m, isTip ? 1 : 2)).toBe('homoplasy');
          homoCount++;
        } else if (isTip) {
          expect(m.descendantTipCount).toBe(1);
          expect(m.classification).toBe('autapomorphy');
          expect(classifyBranchMutation(m, 1)).toBe('autapomorphy');
          autapCount++;
        } else {
          expect(m.descendantTipCount).toBeGreaterThanOrEqual(2);
          expect(m.classification).toBe('synapomorphy');
          expect(classifyBranchMutation(m, m.descendantTipCount)).toBe('synapomorphy');
          synapCount++;
        }
      }
    }

    expect(synapCount).toBeGreaterThan(20);
    expect(autapCount).toBeGreaterThan(10);
    expect(homoCount).toBeGreaterThanOrEqual(4);
  });

  it('auto-skips high-cardinality (>12) categorical tracks and ignores raw numeric support labels on collapsed clades', () => {
    const mlTree = parseNewick(readMl('tree.nwk'));
    const mlMeta = parseMetadataTable(readMl('metadata.tsv'), mlTree);
    expect(mlMeta.matchReport.matchedCount).toBe(205);

    const divCol = mlMeta.columns.find((c) => c.name === 'division')!;
    const stateCol = mlMeta.columns.find((c) => c.name === 'state')!;
    const ctCol = mlMeta.columns.find((c) => c.name === 'ct_value')!;

    expect(divCol.uniqueValues?.length).toBe(22);
    expect(shouldAutoEnableMetadataColumn(divCol)).toBe(false);
    expect(stateCol.uniqueValues?.length).toBe(5);
    expect(shouldAutoEnableMetadataColumn(stateCol)).toBe(true);
    expect(shouldAutoEnableMetadataColumn(ctCol)).toBe(true);

    // Collapsed clade naming guard
    expect(formatCollapsedCladeLabel('1', 203)).toBe('Collapsed clade (203 tips)');
    expect(formatCollapsedCladeLabel('0.924', 45)).toBe('Collapsed clade (45 tips)');
    expect(formatCollapsedCladeLabel('100', 18)).toBe('Collapsed clade (18 tips)');
    expect(formatCollapsedCladeLabel('95/100', 12)).toBe('Collapsed clade (12 tips)');
    expect(formatCollapsedCladeLabel('', 50)).toBe('Collapsed clade (50 tips)');
    expect(formatCollapsedCladeLabel('Clade_G1', 34)).toBe('Clade_G1 (34 tips)');
  });
});

describe('v0.5 Editorial Storytelling, Regex Validation & Session Persistence', () => {
  it('distinguishes invalid regex syntax from valid empty/non-matching queries', () => {
    expect(validateSearchRegex('')).toMatchObject({ valid: true, error: null });
    expect(validateSearchRegex('SYN_G6_\\d+')).toMatchObject({ valid: true, error: null });
    expect(validateSearchRegex('^Alpha|Beta$')).toMatchObject({ valid: true, error: null });

    const unclosedBracket = validateSearchRegex('[');
    expect(unclosedBracket.valid).toBe(false);
    expect(unclosedBracket.error).toBeTruthy();

    const unclosedParen = validateSearchRegex('(G1|G2');
    expect(unclosedParen.valid).toBe(false);
    expect(unclosedParen.error).toBeTruthy();
  });

  it('reconstructs internal branch states via Exact Clade Consensus vs Fitch Ancestral parsimony', () => {
    // ((A, B), (C, D)) where A=Red, B=Red, C=Red, D=Blue
    const tree = parseNewick('((A:0.01,B:0.01)N1:0.02,(C:0.01,D:0.01)N2:0.02)Root;');
    const meta = parseMetadataTable(
      'taxon\tclade\nA\tRed\nB\tRed\nC\tRed\nD\tBlue\n',
      tree
    );
    const n1 = tree.names.indexOf('N1');
    const n2 = tree.names.indexOf('N2');
    const root = tree.rootIndex;

    const consensus = reconstructBranchTraitStates(tree, 'clade', meta, 'clade-consensus');
    expect(consensus[n1]).toBe('Red');
    expect(consensus[n2]).toBeNull(); // mixed clade {Red, Blue}
    expect(consensus[root]).toBeNull();

    const fitch = reconstructBranchTraitStates(tree, 'clade', meta, 'fitch-ancestral');
    expect(fitch[n1]).toBe('Red');
    // Intersection of {Red} and {Red, Blue} at root is unambiguously {Red}, resolving N2 as Red too!
    expect(fitch[root]).toBe('Red');
    expect(fitch[n2]).toBe('Red');
    expect(fitch[tree.names.indexOf('D')]).toBe('Blue');

    // Polytomy test: (P1=Red, P2=Red, P3=Blue) -> Fitch majority picks Red
    const polyTree = parseNewick('(P1:0.01,P2:0.01,P3:0.01)PolyRoot;');
    const polyMeta = parseMetadataTable('taxon\tstate\nP1\tRed\nP2\tRed\nP3\tBlue\n', polyTree);
    const polyFitch = reconstructBranchTraitStates(polyTree, 'state', polyMeta, 'fitch-ancestral');
    expect(polyFitch[polyTree.rootIndex]).toBe('Red');
  });

  it('preserves all v0.5 editorial style properties through .vphy round-trip', () => {
    const session = createVphySession('Editorial v0.5 Session', {
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 125,
      editorialPreset: 'editorial-minimal',
      palette: 'monochrome-accent',
      tipAlignment: 'at-tips',
      tipFontSize: 'xs',
      branchGeometry: 'curved',
      branchColorMode: 'fitch-ancestral',
      tipNodeColorBy: 'clade',
      tipNodeShapeBy: 'host',
      spotlight: { mode: 'metadata', column: 'clade', values: ['G6'] },
      supportLabelDisplay: 'off',
      showCladeWashes: true,
      expandLegendRows: true,
      ladderize: 'down',
      collapsedNodeIds: [],
      showTipLabels: true,
      showHpdBars: false,
      showNodeSupports: true,
      showScaleBar: true,
      showLegends: true,
      supportThreshold: 0.7,
      showSnpTrack: false,
      snpTrackMode: 'nt',
      genomeWindow: null,
      showGenomeMap: false,
      showRecombination: false,
      tracks: [],
      colorBranchesBy: 'clade',
      dateColumn: null,
      searchQuery: '',
      selectedNodeId: null,
      highlightedTipIds: [],
      showTemporalPanel: false,
      showCladeInspector: false,
    });
    const raw = serializeVphySession(session);
    const restored = parseVphySession(raw);
    expect(restored.viewState.editorialPreset).toBe('editorial-minimal');
    expect(restored.viewState.palette).toBe('monochrome-accent');
    expect(restored.viewState.tipAlignment).toBe('at-tips');
    expect(restored.viewState.tipFontSize).toBe('xs');
    expect(restored.viewState.branchGeometry).toBe('curved');
    expect(restored.viewState.branchColorMode).toBe('fitch-ancestral');
    expect(restored.viewState.tipNodeColorBy).toBe('clade');
    expect(restored.viewState.tipNodeShapeBy).toBe('host');
    expect(restored.viewState.spotlight).toEqual({
      mode: 'metadata',
      column: 'clade',
      values: ['G6'],
    });
    expect(restored.viewState.supportLabelDisplay).toBe('off');
    expect(restored.viewState.showCladeWashes).toBe(true);
    expect(restored.viewState.expandLegendRows).toBe(true);
  });
});

describe('v0.6 Deep Scientific Validation, Dirty Import Resilience & Cross-Format Round-Trip', () => {
  const VALIDATOR_SCRIPT = resolve(REPO_ROOT, 'qa/pdf-audit/validate_science.py');

  function runPythonOlsOracle(
    points: ReadonlyArray<{ tipName: string; date: number; dist: number }>,
    outlierZThreshold = 2.2
  ): {
    validPointCount: number;
    slope: number;
    intercept: number;
    correlationR: number;
    rSquared: number;
    tmrca: number | null;
    rmse: number;
    outliers: string[];
  } {
    const out = execFileSync('python3', [VALIDATOR_SCRIPT], {
      input: JSON.stringify({ points, outlierZThreshold }),
      encoding: 'utf-8',
    });
    return JSON.parse(out);
  }

  it('matches independent Python/NumPy closed-form OLS within 1e-9 on BEAST, ML outbreak, and synthetic clock+outlier trees', () => {
    // 1. beast_mcc_80.nexus
    const beastTree = parseNexus(readFixture('beast_mcc_80.nexus'));
    const beastDates = resolveTipDates(beastTree);
    const beastReg = computeTemporalRegression(beastTree, beastDates);
    const beastRef = runPythonOlsOracle(
      beastReg.points.map((p) => ({ tipName: p.tipName, date: p.date, dist: p.rootToTipDistance }))
    );

    expect(beastReg.validPointCount).toBe(beastRef.validPointCount);
    expect(Math.abs(beastReg.slope - beastRef.slope)).toBeLessThan(1e-9);
    expect(Math.abs(beastReg.intercept - beastRef.intercept)).toBeLessThan(1e-9);
    expect(Math.abs(beastReg.correlationR - beastRef.correlationR)).toBeLessThan(1e-9);
    expect(Math.abs(beastReg.rSquared - beastRef.rSquared)).toBeLessThan(1e-9);
    expect(Math.abs(beastReg.tmrca - beastRef.tmrca!)).toBeLessThan(1e-9);
    expect(Math.abs(beastReg.rmse - beastRef.rmse)).toBeLessThan(1e-9);
    expect(beastReg.points.filter((p) => p.isOutlier).map((p) => p.tipName).sort()).toEqual(beastRef.outliers);

    // 2. ml_outbreak_205_11orf
    const mlDir = resolve(REPO_ROOT, 'qa/fixtures/ml_outbreak_205_11orf');
    const mlTree = parseNewick(readFileSync(resolve(mlDir, 'tree.nwk'), 'utf-8'));
    const mlMeta = parseMetadataTable(readFileSync(resolve(mlDir, 'metadata.tsv'), 'utf-8'), mlTree);
    const mlDates = resolveTipDates(mlTree, mlMeta);
    const mlReg = computeTemporalRegression(mlTree, mlDates);
    const mlRef = runPythonOlsOracle(
      mlReg.points.map((p) => ({ tipName: p.tipName, date: p.date, dist: p.rootToTipDistance }))
    );

    expect(mlReg.validPointCount).toBe(mlRef.validPointCount);
    expect(Math.abs(mlReg.slope - mlRef.slope)).toBeLessThan(1e-9);
    expect(Math.abs(mlReg.intercept - mlRef.intercept)).toBeLessThan(1e-9);
    expect(Math.abs(mlReg.rSquared - mlRef.rSquared)).toBeLessThan(1e-9);
    expect(Math.abs(mlReg.tmrca - mlRef.tmrca!)).toBeLessThan(1e-9);
    expect(Math.abs(mlReg.rmse - mlRef.rmse)).toBeLessThan(1e-9);
    expect(mlReg.points.filter((p) => p.isOutlier).map((p) => p.tipName).sort()).toEqual(mlRef.outliers);

    // 3. Synthetic exact molecular clock (rate = 0.001 subs/site/year, tMRCA = 2020.0) + 1 extreme outlier
    const synTree = parseNewick(
      '((T1:0.001,T2:0.002):0.0,(T3:0.003,T4:0.004,T5:0.005,T6:0.006,OUT:0.025):0.0);'
    );
    const synDates: Record<string, number> = {
      T1: 2021.0,
      T2: 2022.0,
      T3: 2023.0,
      T4: 2024.0,
      T5: 2025.0,
      T6: 2026.0,
      OUT: 2023.0,
    };
    const synReg = computeTemporalRegression(synTree, synDates);
    const synRef = runPythonOlsOracle(
      synReg.points.map((p) => ({ tipName: p.tipName, date: p.date, dist: p.rootToTipDistance }))
    );

    expect(Math.abs(synReg.slope - synRef.slope)).toBeLessThan(1e-9);
    expect(Math.abs(synReg.intercept - synRef.intercept)).toBeLessThan(1e-9);
    expect(Math.abs(synReg.rSquared - synRef.rSquared)).toBeLessThan(1e-9);
    expect(Math.abs(synReg.tmrca - synRef.tmrca!)).toBeLessThan(1e-9);
    expect(Math.abs(synReg.rmse - synRef.rmse)).toBeLessThan(1e-9);
    expect(synReg.points.filter((p) => p.isOutlier).map((p) => p.tipName)).toEqual(['OUT']);
    expect(synRef.outliers).toEqual(['OUT']);
  });

  it('verifies hand-computed Fitch ASR, CI, Synapomorphy/Autapomorphy/Homoplasy, +/- strand GFF3 phase offsets, and internal stop codons', () => {
    const tree = parseNewick(
      '((((A:0.01,B:0.01)Clade1:0.02,C:0.01)Clade12:0.02,((D:0.01,E:0.01)Clade2:0.02,F:0.01)Clade22:0.02)Ingroup:0.02,(G:0.01,H:0.01,I:0.01)Outgroup:0.02)Root;'
    );
    // 30-bp reference ancestral sequence:
    //  1..12 (+ phase 0, GenePlus):   ATG GCT AAG CCT
    // 13..20 (+ phase 1, GenePhase1): A | GAT CAG | C
    // 21..23 (+ phase 0, GeneStop):   TAA
    // 24..30 (- phase 1, GeneRev):    TTT ATG | G   (revcomp of 29..27 = CAT -> H; pos 28 T->C gives revcomp CGT -> R)
    const ref = 'ATGGCTAAGCCTAGATCAGCTAATTTATGG';
    expect(ref.length).toBe(30);

    const mutate = (seq: string, edits: Array<[number, string]>): string => {
      const arr = seq.split('');
      for (const [pos1, base] of edits) arr[pos1 - 1] = base;
      return arr.join('');
    };

    // Clade1 (A, B): site 5 C->T (GenePlus:A2V synap), site 7 A->G (GenePlus:K3E homoplasy),
    //                site 17 C->T (GenePhase1:Q2* internal stop), site 28 T->C (GeneRev:H1R reverse strand phase 1)
    const seqClade1 = mutate(ref, [
      [5, 'T'],
      [7, 'G'],
      [17, 'T'],
      [28, 'C'],
    ]);
    // Tip C: site 6 T->C (GenePlus:A2A synonymous autapomorphy), site 10 gap '-' (must not hallucinate mutation)
    const seqC = mutate(ref, [
      [6, 'C'],
      [10, '-'],
    ]);
    // Clade2 (D, E): site 7 A->G (homoplasy matching Clade1!), site 14 G->A (GenePhase1:D1N phase 1 synap),
    //                site 23 A->G (GeneStop:*1* synonymous stop)
    const seqClade2 = mutate(ref, [
      [7, 'G'],
      [14, 'A'],
      [23, 'G'],
    ]);
    // Tip F: identical to ref except 'N' at site 11 (must not hallucinate mutation)
    const seqF = mutate(ref, [[11, 'N']]);

    const fasta = [
      '>A', seqClade1,
      '>B', seqClade1,
      '>C', seqC,
      '>D', seqClade2,
      '>E', seqClade2,
      '>F', seqF,
      '>G', ref,
      '>H', ref,
      '>I', ref,
    ].join('\n');

    const gff3 = [
      '##gff-version 3',
      'chr1\tsyn\tCDS\t1\t12\t.\t+\t0\tID=gp;gene=GenePlus',
      'chr1\tsyn\tCDS\t13\t20\t.\t+\t1\tID=gp1;gene=GenePhase1',
      'chr1\tsyn\tCDS\t21\t23\t.\t+\t0\tID=gst;gene=GeneStop',
      'chr1\tsyn\tCDS\t24\t30\t.\t-\t1\tID=grev;gene=GeneRev',
    ].join('\n');

    const aln = parseFasta(fasta);
    const feats = parseGff3(gff3);
    const res = reconstructParsimonyMutations(tree, aln, feats);

    const clade1Id = tree.names.indexOf('Clade1');
    const clade2Id = tree.names.indexOf('Clade2');
    const tipCId = tree.names.indexOf('C');
    const tipFId = tree.names.indexOf('F');

    const c1Muts = res.branchMutations[clade1Id] ?? [];
    const c2Muts = res.branchMutations[clade2Id] ?? [];
    const cMuts = res.branchMutations[tipCId] ?? [];
    const fMuts = res.branchMutations[tipFId] ?? [];

    // Zero hallucinated mutations on gap/N sites
    expect(fMuts).toHaveLength(0);
    expect(cMuts.find((m) => m.site === 10)).toBeUndefined();

    // 1. Synapomorphy (+ strand phase 0 non-synonymous)
    const mA2V = c1Muts.find((m) => m.site === 5)!;
    expect(mA2V).toBeDefined();
    expect(mA2V.ntLabel).toBe('C5T');
    expect(mA2V.aaLabel).toBe('GenePlus:A2V');
    expect(mA2V.isSynonymous).toBe(false);
    expect(mA2V.consistencyIndex).toBeCloseTo(1.0, 9);
    expect(mA2V.classification).toBe('synapomorphy');

    // 2. Autapomorphy (+ strand phase 0 synonymous on terminal tip C)
    const mA2A = cMuts.find((m) => m.site === 6)!;
    expect(mA2A).toBeDefined();
    expect(mA2A.ntLabel).toBe('T6C');
    expect(mA2A.aaLabel).toBe('GenePlus:A2A');
    expect(mA2A.isSynonymous).toBe(true);
    expect(mA2A.consistencyIndex).toBeCloseTo(1.0, 9);
    expect(mA2A.classification).toBe('autapomorphy');

    // 3. Homoplasy (recurrent A7G independently on Clade1 and Clade2 -> CI = 1/2 = 0.5)
    const mHomo1 = c1Muts.find((m) => m.site === 7)!;
    const mHomo2 = c2Muts.find((m) => m.site === 7)!;
    expect(mHomo1.ntLabel).toBe('A7G');
    expect(mHomo1.aaLabel).toBe('GenePlus:K3E');
    expect(mHomo1.consistencyIndex).toBeCloseTo(0.5, 9);
    expect(mHomo1.occurrenceCount).toBe(2);
    expect(mHomo1.isHomoplasy).toBe(true);
    expect(mHomo1.classification).toBe('homoplasy');
    expect(mHomo2.classification).toBe('homoplasy');
    expect(res.siteStats[7]).toMatchObject({ minSteps: 1, totalSteps: 2, consistencyIndex: 0.5 });

    // 4. + strand phase=1 offset (GenePhase1:D1N) and internal stop codon (GenePhase1:Q2*)
    const mD1N = c2Muts.find((m) => m.site === 14)!;
    expect(mD1N.aaLabel).toBe('GenePhase1:D1N');
    expect(mD1N.codonPosition).toBe(1);
    expect(mD1N.isSynonymous).toBe(false);

    const mStop = c1Muts.find((m) => m.site === 17)!;
    expect(mStop.aaLabel).toBe('GenePhase1:Q2*');
    expect(mStop.fromAa).toBe('Q');
    expect(mStop.toAa).toBe('*');
    expect(mStop.isSynonymous).toBe(false);
    expect(translateCodon('TAG')).toBe('*');

    // 5. Synonymous stop codon (TAA -> TAG: *1*)
    const mSynStop = c2Muts.find((m) => m.site === 23)!;
    expect(mSynStop.aaLabel).toBe('GeneStop:*1*');
    expect(mSynStop.isSynonymous).toBe(true);

    // 6. Reverse strand ('-') with phase=1 offset (GeneRev:H1R)
    const mRev = c1Muts.find((m) => m.site === 28)!;
    expect(mRev.ntLabel).toBe('T28C');
    expect(mRev.aaLabel).toBe('GeneRev:H1R');
    expect(mRev.codonPosition).toBe(1);
    expect(mRev.fromAa).toBe('H');
    expect(mRev.toAa).toBe('R');
    expect(mRev.isSynonymous).toBe(false);
  });

  it('reports duplicate metadata IDs, unmatched tips, trailing whitespace, and mixed/missing dates accurately', () => {
    const tree = parseNewick('(Tip_A:0.01,Tip_B:0.02,Tip_C:0.03,Tip_D:0.04,Tip_E:0.05);');
    const dirtyTsv = [
      'taxon \t state \t collection_date \t ct_val ',
      'Tip_A \t NSW \t 2024-03-15 \t 19.5 ',
      'Tip_A\tQLD\t2024-03-20\t21.0', // duplicate ID! last row kept, reported in duplicateMetadataIds
      'Tip_B\tVIC\t2024-07\tNA', // YYYY-MM date + NA numeric
      'Tip_C\tNT\t2024\t24.1', // YYYY date
      'Tip_D\tWA\tUNDATED\t26.0', // missing date
      'Tip_F\tSA\tnot-a-date\t18.0', // unmatched metadata row (1 edit from Tip_E!)
    ].join('\n');

    const meta = parseMetadataTable(dirtyTsv, tree);
    expect(meta.matchReport.duplicateMetadataIds).toEqual(['Tip_A']);
    expect(meta.matchReport.matchedCount).toBe(4);
    expect(meta.matchReport.unmatchedTreeTips).toEqual(['Tip_E']);
    expect(meta.matchReport.unmatchedMetadataRows).toEqual(['Tip_F']);
    expect(meta.matchReport.fuzzySuggestions[0]).toMatchObject({
      treeTip: 'Tip_E',
      candidateMetadataId: 'Tip_F',
      editDistance: 1,
    });
    // Last row kept & whitespace trimmed
    expect(meta.rowsByTipName['Tip_A']?.['state']).toBe('QLD');
    expect(meta.rowsByTipName['Tip_A']?.['ct_val']).toBe(21.0);

    const dates = resolveTipDates(tree, meta);
    expect(dates['Tip_A']).toBeCloseTo(parseDecimalDate('2024-03-20')!, 6);
    expect(dates['Tip_B']).toBeCloseTo(parseDecimalDate('2024-07')!, 6);
    expect(dates['Tip_C']).toBeCloseTo(2024.5, 6);
    expect(dates['Tip_D']).toBeUndefined();
    expect(dates['Tip_E']).toBeUndefined();
  });

  it('preserves node supports, rerooting, and exact branch lengths across Newick & NEXUS export round-trips', () => {
    const mlDir = resolve(REPO_ROOT, 'qa/fixtures/ml_outbreak_205_11orf');
    const orig = parseNewick(readFileSync(resolve(mlDir, 'tree.nwk'), 'utf-8'));
    const mid = midpointRoot(orig);

    const nwkText = serializeNewick(mid);
    const nexText = serializeNexus(mid);

    const fromNwk = parseNewick(nwkText);
    const fromNex = parseNexus(nexText);

    expect(fromNwk.tipCount).toBe(mid.tipCount);
    expect(fromNex.tipCount).toBe(mid.tipCount);

    // Compare root-to-tip distances & internal support labels across both formats
    const origDists = getRootToTipDistances(mid);
    const nwkDists = getRootToTipDistances(fromNwk);
    const nexDists = getRootToTipDistances(fromNex);

    const distMap = (t: PhyloTree, d: Float64Array) =>
      new Map(Array.from(t.tipIndices).map((u) => [t.names[u]!, d[u]!]));
    const origMap = distMap(mid, origDists);
    const nwkMap = distMap(fromNwk, nwkDists);
    const nexMap = distMap(fromNex, nexDists);

    for (const [tip, d] of origMap.entries()) {
      expect(Math.abs((nwkMap.get(tip) ?? -1) - d)).toBeLessThan(1e-6);
      expect(Math.abs((nexMap.get(tip) ?? -1) - d)).toBeLessThan(1e-6);
    }

    // Internal numeric support labels preserved identically in both Newick and NEXUS
    const collectSupports = (t: PhyloTree) => {
      const vals: string[] = [];
      for (let u = 0; u < t.nodeCount; u++) {
        if (!t.isTip[u] && u !== t.rootIndex && t.names[u]) vals.push(t.names[u]!);
      }
      return vals.sort();
    };
    const origSups = collectSupports(mid);
    expect(origSups.length).toBeGreaterThan(50);
    expect(collectSupports(fromNwk)).toEqual(origSups);
    expect(collectSupports(fromNex)).toEqual(origSups);
  });

  it('generates accurate epidemiological clade subtexts, methods captions, and preserves v0.6 .vphy state', () => {
    const tree = parseNewick('(T1:0.01,T2:0.01,T3:0.01,T4:0.01,T5:0.01);');
    const meta = parseMetadataTable(
      'taxon\tstate\nT1\tNSW\nT2\tNSW\nT3\tQLD\nT4\tNT\nT5\tVIC\n',
      tree
    );
    const sub = formatCladeEpidemiologicalSubtext(['T1', 'T2', 'T3', 'T4', 'T5'], meta);
    expect(sub).toBe('n = 5 · NSW / NT / QLD / +1');
    expect(formatCladeEpidemiologicalSubtext(['T1', 'T2'], null)).toBe('n = 2');

    const caption = generateFigureCaption({
      tipCount: 205,
      collapsedCladeCount: 1,
      layoutMode: 'rectangular',
      branchGeometry: 'orthogonal',
      widthMm: 174,
      heightMm: 125,
      branchUnit: 'substitutions',
      supportDisplayMode: 'branch-weight',
      supportType: 'sh-alrt',
      supportScale: '0-1',
      supportThreshold: 0.7,
      hasHpdBars: false,
      palette: 'nature-editorial',
      colorBranchesBy: 'clade',
      branchColorMode: 'fitch-ancestral',
      tipNodeColorBy: 'clade',
      visibleTrackColumns: ['state', 'host'],
      bracketSummary: {
        rule: 'monophyletic',
        column: 'clade',
        bracketCount: 4,
        coveredTips: 192,
        totalTips: 205,
        minSize: 5,
      },
      spotlight: { mode: 'metadata', column: 'clade', values: ['G6'] },
      spotlightCount: 24,
      branchMutationMode: 'major-clades',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      branchMutationMaxPerBranch: 3,
      displayedMutationPillCount: 12,
      genomeTrackMode: 'lollipop-strip',
      genomeLengthBp: 10965,
      hasGff3Features: true,
    });
    expect(caption).toContain('205 tips');
    expect(caption).toContain('substitutions per site');
    expect(caption).toContain('SH-aLRT');
    expect(caption).toContain('0.95 pt');
    expect(caption).toContain('monophyletic clades');
    expect(caption).toContain('192/205 tips');
    expect(caption).toContain('G6');
    expect(caption).toContain('Fitch parsimony');
    expect(caption).toContain('CI = 1.0');
    expect(caption).toContain('lollipop strip');
    expect(caption).toContain('Nature Editorial');

    // v0.6 .vphy round-trip
    const session = createVphySession('v0.6 Figure Studio', {
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 125,
      editorialPreset: 'lineage-mutations',
      supportDisplayMode: 'branch-weight',
      branchMutationMode: 'pinned',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      branchMutationMaxPerBranch: 4,
      pinnedMutationNodeIds: [5, 19],
      genomeTrackMode: 'lollipop-strip',
      lollipopPosition: 'bottom',
      customCladeLabels: { 19: '2024–25 Re-emergence Wave' },
      ladderize: 'down',
      collapsedNodeIds: [],
      showTipLabels: true,
      showHpdBars: false,
      showNodeSupports: true,
      showScaleBar: true,
      showLegends: true,
      supportThreshold: 0.7,
      showSnpTrack: false,
      snpTrackMode: 'nt',
      genomeWindow: null,
      showGenomeMap: false,
      showRecombination: false,
      tracks: [],
      colorBranchesBy: 'clade',
      dateColumn: null,
      searchQuery: '',
      selectedNodeId: null,
      highlightedTipIds: [],
      showTemporalPanel: false,
      showCladeInspector: false,
    });
    const restored = parseVphySession(serializeVphySession(session));
    expect(restored.viewState.supportDisplayMode).toBe('branch-weight');
    expect(restored.viewState.branchMutationMode).toBe('pinned');
    expect(restored.viewState.branchMutationMaxPerBranch).toBe(4);
    expect(restored.viewState.pinnedMutationNodeIds).toEqual([5, 19]);
    expect(restored.viewState.genomeTrackMode).toBe('lollipop-strip');
    expect(restored.viewState.lollipopPosition).toBe('bottom');
    expect(restored.viewState.customCladeLabels).toEqual({ 19: '2024–25 Re-emergence Wave' });
  });
});

describe('v0.7 Virology Workbench: IQ-TREE Dual Support, Subtree/Prune, Protein Fitch, Ref Numbering & Label Formatting', () => {
  it('parses IQ-TREE dual SH-aLRT / UFBoot labels, auto-detects sh-alrt-ufboot, and evaluates compound Guindon/Minh tiers', () => {
    expect(parseDualSupportLabel('95.4/98')).toEqual([95.4, 98]);
    expect(parseDualSupportLabel('80/95')).toEqual([80, 95]);
    expect(parseDualSupportLabel('0/100')).toEqual([0, 100]);
    expect(parseDualSupportLabel('120/95')).toBeNull();
    expect(parseDualSupportLabel('Clade/Alpha')).toBeNull();

    const tree = parseNewick(
      '((A:0.01,B:0.01)95.4/98:0.02,((C:0.01,D:0.01)78.5/99:0.02,(E:0.01,F:0.01)82/65:0.02)80/95:0.03);'
    );
    expect(tree.defaultSupportType).toBe('sh-alrt-ufboot');
    expect(tree.defaultSupportScale).toBe('0-100');

    const nStrong = tree.names.indexOf('95.4/98');
    const nEdgeStrong = tree.names.indexOf('80/95');
    const nMod = tree.names.indexOf('78.5/99');
    const nWeak = tree.names.indexOf('82/65');
    expect(tree.annotations[nStrong]?.dualSupport).toEqual([95.4, 98]);

    const rStrong = resolveNodeSupport(tree, nStrong, 'sh-alrt-ufboot', 'auto');
    expect(rStrong.displayShort).toBe('95.4/98');
    expect(rStrong.displayDetail).toBe('95.4% / 98%');
    expect(evaluateSupportTier(rStrong, 0.7)).toBe('strong');

    const rEdgeStrong = resolveNodeSupport(tree, nEdgeStrong, 'sh-alrt-ufboot', 'auto');
    expect(evaluateSupportTier(rEdgeStrong, 0.7)).toBe('strong');

    // 78.5/99 fails SH-aLRT >= 80 for strong, passes both >= 70 for moderate!
    const rMod = resolveNodeSupport(tree, nMod, 'sh-alrt-ufboot', 'auto');
    expect(evaluateSupportTier(rMod, 0.7)).toBe('moderate');
    expect(evaluateSupportTier(rMod, 0.8)).toBe('low');

    // 82/65 fails UFBoot >= 70!
    const rWeak = resolveNodeSupport(tree, nWeak, 'sh-alrt-ufboot', 'auto');
    expect(evaluateSupportTier(rWeak, 0.7)).toBe('low');

    // Component switching extracts SH-aLRT (95.4) or UFBoot (98) cleanly
    const rShOnly = resolveNodeSupport(tree, nStrong, 'sh-alrt', 'auto');
    expect(rShOnly.numericValue).toBeCloseTo(95.4, 5);
    expect(rShOnly.normalized01).toBeCloseTo(0.954, 5);

    const rUfOnly = resolveNodeSupport(tree, nStrong, 'bootstrap', 'auto');
    expect(rUfOnly.numericValue).toBeCloseTo(98, 5);
    expect(rUfOnly.normalized01).toBeCloseTo(0.98, 5);
  });

  it('extracts clades non-destructively and prunes tips with exact (< 1e-12) patristic distance invariance', () => {
    // 1. Hand-crafted tree with known branch lengths including root contraction when basal outgroup is pruned
    const tree = parseNewick(
      '(((A:0.015,B:0.025)0.98:0.040,(C:0.030,D:0.010)0.91:0.050)0.99:0.060,(E:0.080,F:0.070)0.88:0.035);'
    );
    const abClade = tree.names.indexOf('0.98');
    const abcdClade = tree.names.indexOf('0.99');

    // Extract 4-tip clade (A,B,C,D)
    const sub = extractSubtree(tree, abcdClade);
    expect(sub.tipCount).toBe(4);
    expect(sub.names.filter((_, i) => sub.isTip[i]).sort()).toEqual(['A', 'B', 'C', 'D']);
    const subTips = ['A', 'B', 'C', 'D'];
    for (let i = 0; i < subTips.length; i++) {
      for (let j = i + 1; j < subTips.length; j++) {
        const dOrig = pairwiseTipDistance(tree, subTips[i]!, subTips[j]!);
        const dSub = pairwiseTipDistance(sub, subTips[i]!, subTips[j]!);
        expect(Math.abs(dOrig - dSub)).toBeLessThan(1e-12);
      }
    }
    expect(abClade).toBeGreaterThan(-1);

    // Prune E, F (entire right basal clade!) + B (internal degree-2 contraction!) -> leaves A, C, D
    const pruneIndices = [
      tree.names.indexOf('E'),
      tree.names.indexOf('F'),
      tree.names.indexOf('B'),
    ];
    const pruned = pruneTips(tree, pruneIndices);
    expect(pruned.tipCount).toBe(3);
    const survivors = ['A', 'C', 'D'];
    expect(pruned.names.filter((_, i) => pruned.isTip[i]).sort()).toEqual(survivors);

    // Zero degree-2 internal nodes left behind
    for (let u = 0; u < pruned.nodeCount; u++) {
      if (!pruned.isTip[u]) {
        expect(pruned.childCount[u]).toBeGreaterThanOrEqual(2);
      }
    }
    // Exact patristic distance preservation across every surviving tip pair!
    for (let i = 0; i < survivors.length; i++) {
      for (let j = i + 1; j < survivors.length; j++) {
        const dOrig = pairwiseTipDistance(tree, survivors[i]!, survivors[j]!);
        const dPruned = pairwiseTipDistance(pruned, survivors[i]!, survivors[j]!);
        expect(Math.abs(dOrig - dPruned)).toBeLessThan(1e-12);
      }
    }

    // Also test pruning 5 tips on realistic 80-tip BEAST MCC fixture
    const beast = parseNexus(readFixture('beast_mcc_80.nexus'));
    const drop5 = Array.from(beast.tipIndices).slice(0, 5);
    const keptNames = Array.from(beast.tipIndices)
      .slice(5, 20)
      .map((u) => beast.names[u]!);
    const prunedBeast = pruneTips(beast, drop5);
    expect(prunedBeast.tipCount).toBe(75);
    for (let i = 0; i < keptNames.length; i++) {
      for (let j = i + 1; j < keptNames.length; j++) {
        const dOrig = pairwiseTipDistance(beast, keptNames[i]!, keptNames[j]!);
        const dPruned = pairwiseTipDistance(prunedBeast, keptNames[i]!, keptNames[j]!);
        expect(Math.abs(dOrig - dPruned)).toBeLessThan(1e-12);
      }
    }

    // Guardrail: cannot prune down to < 2 tips
    expect(() =>
      pruneTips(tree, [
        tree.names.indexOf('A'),
        tree.names.indexOf('B'),
        tree.names.indexOf('C'),
        tree.names.indexOf('D'),
        tree.names.indexOf('E'),
      ])
    ).toThrow(/below 2 remaining tips/i);
  });

  it('auto-detects protein FASTA (preserving U), runs 20-state AA Fitch parsimony, and maps reference coordinates with .1/.2 insertions', () => {
    const protFasta = [
      '>Ref_Tip',
      'M-A--KPWDUF',
      '>T1',
      'MDAWPKPWDUF',
      '>T2',
      'MDAWPKLWDUF',
      '>T3',
      'M-A--KLWYUF',
      '>T4',
      'M-A--KPWYUF',
    ].join('\n');

    expect(detectAlignmentAlphabet(['MKDEVLPWQF', 'MKDEVLPWYF'])).toBe('aa');
    expect(detectAlignmentAlphabet(['ACGTACGTNN---', 'ACGUACGU'])).toBe('nt');

    const aln = parseFasta(protFasta);
    expect(aln.alphabet).toBe('aa');
    expect(aln.length).toBe(11);
    // Crucial: U (selenocysteine) in protein alignment must NOT be converted to T!
    const refOffset = aln.nameToIndex['Ref_Tip']! * aln.length;
    expect(String.fromCharCode(aln.sequences[refOffset + 9]!)).toBe('U');

    // Reference coordinate map skips gaps in Ref_Tip and labels insertions as 1.1, 2.1, 2.2
    const coordMap = buildReferenceCoordinateMap(aln, 'Ref_Tip');
    expect(coordMap).not.toBeNull();
    expect(coordMap!.referenceLength).toBe(8);
    expect(coordMap!.colToLabel).toEqual(['1', '1.1', '2', '2.1', '2.2', '3', '4', '5', '6', '7', '8']);

    // Tree with ((T1,T2)C1, (T3,T4)C2) + Ref_Tip
    // Site 7 (ref site 4): Ref=P, T1=P, T2=L, T3=L, T4=P -> homoplasy P4L on T2 and T3!
    // Site 9 (ref site 6): Ref=D, T1=D, T2=D, T3=Y, T4=Y -> synapomorphy D6Y on C2!
    const tree = parseNewick('(((T1:0.01,T2:0.01)C1:0.02,(T3:0.01,T4:0.01)C2:0.02)In:0.02,Ref_Tip:0.03);');
    const pars = reconstructParsimonyMutations(tree, aln, [], 'Ref_Tip');
    const c2 = tree.names.indexOf('C2');
    const c2Muts = pars.branchMutations[c2] ?? [];
    const d6y = c2Muts.find((m) => m.fromAa === 'D' && m.toAa === 'Y');
    expect(d6y).toBeDefined();
    expect(d6y!.site).toBe(9);
    expect(d6y!.refSiteLabel).toBe('6');
    expect(d6y!.aaLabel).toBe('D6Y');
    expect(d6y!.consistencyIndex).toBe(1);
    expect(d6y!.isHomoplasy).toBe(false);
    expect(d6y!.classification).toBe('synapomorphy');

    // Homoplasy at alignment site 7 (ref site 4): P4L occurs twice independently (T2 & T3)
    const t2Muts = pars.branchMutations[tree.names.indexOf('T2')] ?? [];
    const p4l = t2Muts.find((m) => m.site === 7);
    expect(p4l).toBeDefined();
    expect(p4l!.refSiteLabel).toBe('4');
    expect(p4l!.aaLabel).toBe('P4L');
    expect(p4l!.isHomoplasy).toBe(true);
    expect(p4l!.consistencyIndex).toBeCloseTo(0.5, 5);
  });

  it('formats GISAID/GenBank tip labels non-destructively and preserves v0.7 state + caption disclosures', () => {
    const raw = 'hCoV-19/Australia/VIC1234/2024|EPI_ISL_12345678|2024-03-14';
    const tree = parseNewick(`(${raw}:0.01,Ref_Sample_02:0.02);`);
    const meta = parseMetadataTable(`taxon\thost\n${raw}\tHuman\nRef_Sample_02\tBat\n`, tree);

    expect(
      formatTipDisplayLabel(
        raw,
        { delimiter: '|', keepTokens: [1], replaceUnderscores: true, appendColumn: 'host' },
        meta
      )
    ).toBe('hCoV-19/Australia/VIC1234/2024 (Human)');
    expect(
      formatTipDisplayLabel(
        'Ref_Sample_02',
        { delimiter: '|', keepTokens: [1], replaceUnderscores: true, appendColumn: 'host' },
        meta
      )
    ).toBe('Ref Sample 02 (Bat)');
    // Underlying tree.names MUST remain untouched
    expect(tree.names[tree.tipIndices[0]!]).toBe(raw);

    // v0.7 caption disclosures
    const caption = generateFigureCaption({
      tipCount: 42,
      collapsedCladeCount: 0,
      layoutMode: 'rectangular',
      branchGeometry: 'orthogonal',
      widthMm: 174,
      heightMm: 125,
      branchUnit: 'substitutions',
      supportDisplayMode: 'numerals-only',
      supportType: 'sh-alrt-ufboot',
      supportScale: '0-100',
      supportThreshold: 0.7,
      hasHpdBars: false,
      palette: 'nature-editorial',
      visibleTrackColumns: [],
      branchMutationMode: 'major-clades',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      branchMutationMaxPerBranch: 3,
      displayedMutationPillCount: 6,
      genomeTrackMode: 'lollipop-strip',
      genomeLengthBp: 480,
      alignmentAlphabet: 'aa',
      compressLongBranches: true,
      truncatedBranchCount: 2,
      referenceTipName: 'Ref_RdRp',
      subtreeInfo: { extractedTips: 42, fullTreeTips: 205 },
    });
    expect(caption).toContain('from a 205-tip phylogeny');
    expect(caption).toContain('SH-aLRT / UFBoot');
    expect(caption).toContain('2 extreme outlier branches are visually truncated (//)');
    expect(caption).toContain('480 aa');
    expect(caption).toContain('Ref_RdRp');

    // v0.7 .vphy round-trip
    const session = createVphySession('v0.7 Virology Workbench', {
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 125,
      tipLabelFormat: { delimiter: '|', keepTokens: [1, 3], replaceUnderscores: true, italic: true },
      categoryColorOverrides: { host: { Human: '#112233' } },
      panelLabel: 'b',
      compressLongBranches: true,
      referenceTipName: 'Ref_RdRp',
      ladderize: 'none',
      collapsedNodeIds: [],
      showTipLabels: true,
      showHpdBars: false,
      showNodeSupports: true,
      showScaleBar: true,
      showLegends: true,
      supportThreshold: 0.7,
      showSnpTrack: false,
      snpTrackMode: 'nt',
      genomeWindow: null,
      showGenomeMap: false,
      showRecombination: false,
      tracks: [],
      searchQuery: '',
      selectedNodeId: null,
      highlightedTipIds: [],
      showTemporalPanel: false,
      showCladeInspector: false,
    });
    const restored = parseVphySession(serializeVphySession(session));
    expect(restored.viewState.tipLabelFormat).toEqual({
      delimiter: '|',
      keepTokens: [1, 3],
      replaceUnderscores: true,
      italic: true,
    });
    expect(restored.viewState.categoryColorOverrides).toEqual({ host: { Human: '#112233' } });
    expect(restored.viewState.panelLabel).toBe('b');
    expect(restored.viewState.compressLongBranches).toBe(true);
    expect(restored.viewState.referenceTipName).toBe('Ref_RdRp');
  });
});

describe('v0.8 Integrity, .vphy v2 Stable Clades, Scoped Counts, Journal Registry & Structured Captions', () => {
  const FIX_A_DIR = resolve(REPO_ROOT, 'qa/fixtures/v08_spotlight_identity_12');
  const FIX_B_DIR = resolve(REPO_ROOT, 'qa/fixtures/v08_ambiguous_support_6');
  const FIX_C_DIR = resolve(REPO_ROOT, 'qa/fixtures/v08_dense_205_stress');

  it('validates the static versioned Journal Registry (schemaVersion 1, revision 2026-12-22.2, Generic + 12 verified profiles)', () => {
    expect(JOURNAL_REGISTRY.schemaVersion).toBe(1);
    expect(JOURNAL_REGISTRY.revision).toBe('2026-12-22.2');
    expect(JOURNAL_REGISTRY_REVISION).toBe('2026-12-22.2');
    expect(validateJournalRegistry(JOURNAL_REGISTRY).profiles.length).toBe(13);

    const ids = listJournalProfiles().map((p) => p.id);
    expect(ids).toEqual([
      'generic',
      'nature-main',
      'nature-comms',
      'nature-micro',
      'pnas',
      'eid',
      'bmc',
      'asm',
      'plos-pathogens',
      'virus-evolution',
      'embo',
      'jem',
      'science',
    ]);

    // Verify key publisher constraints & source verification dates
    for (const p of listJournalProfiles()) {
      if (p.id === 'generic') continue;
      expect(p.sources.length).toBeGreaterThanOrEqual(1);
      for (const s of p.sources) {
        expect(s.checked).toBe('2026-12-22');
        expect(s.url.startsWith('https://')).toBe(true);
      }
    }

    const natureMain = getJournalProfile('nature-main');
    expect(natureMain.rules.widthPresetsMm).toEqual([89, 183]);
    expect(natureMain.rules.maxHeightMm?.max).toBe(170);
    expect(natureMain.rules.panelIdRule?.exactPt).toBe(8);

    // Nature Microbiology must NOT inherit Nature flagship 170 mm cap or 8 pt panel rule, and caps width at 180 mm
    const natureMicro = getJournalProfile('nature-micro');
    expect(natureMicro.rules.widthRangeMm?.max).toBe(180);
    expect(natureMicro.rules.maxHeightMm).toBeUndefined();
    expect(natureMicro.rules.panelIdRule).toBeUndefined();

    // PNAS exposes 114 mm middle width as first-class preset
    expect(getJournalProfile('pnas').rules.widthPresetsMm).toEqual([87, 114, 178]);

    // BMC enforces strict open lower bound (> 0.25 pt)
    const bmc = getJournalProfile('bmc');
    expect(bmc.rules.strokePt?.min).toBe(0.25);
    expect(bmc.rules.strokePt?.minExclusive).toBe(true);

    // ASM, Virus Evolution, and PLOS Pathogens expose stage toggles & v0.9 live LZW TIFF production support
    expect(getJournalProfile('asm').supportedStages.map((s) => s.id)).toEqual(['initial-review', 'revision']);
    expect(getJournalProfile('virus-evolution').supportedStages.map((s) => s.id)).toEqual(['review', 'production']);
    expect(getJournalProfile('virus-evolution').rules.widthPresetsMm).toBeUndefined();
    expect(getJournalProfile('virus-evolution').rules.ordinaryTextPt).toBeUndefined();
    expect(getJournalProfile('plos-pathogens').isAdvisoryPrepTarget).toBe(false);
    expect(getJournalProfile('plos-pathogens').rules.deliveryPolicy.supportsDirectTiff).toBe(true);

    // Profile spec diff helper detects rule updates
    const modifiedSpec = {
      ...natureMain,
      rules: { ...natureMain.rules, maxHeightMm: { max: 165, level: 'requirement' as const, sourceId: 'N2' } },
    };
    const diffs = compareJournalProfileSpecs(modifiedSpec, natureMain);
    expect(diffs.some((d) => d.field === 'maxHeightMm')).toBe(true);
  });

  it('Fixture B: preserves 0, 1, 0.732, and unlabeled (E,F) as 4 distinct support states, single zero-length branch, Node ID & dual SH-aLRT/UFBoot variants', () => {
    const tree = parseNewick(readFileSync(resolve(FIX_B_DIR, 'tree.nwk'), 'utf-8'));
    expect(tree.tipCount).toBe(6);
    expect(tree.defaultSupportType).toBe('support'); // NEVER Posterior!
    expect(tree.defaultSupportScale).toBe('0-1');
    expect(tree.diagnostics.zeroLengthBranchCount).toBe(1);
    const tipA = tree.names.indexOf('A');
    expect(tree.branchLength[tipA]).toBe(0);

    const nodeAB = findNodeByDescendantTipIds(tree, ['A', 'B'])!;
    const nodeCD = findNodeByDescendantTipIds(tree, ['C', 'D'])!;
    const nodeABCD = findNodeByDescendantTipIds(tree, ['A', 'B', 'C', 'D'])!;
    const nodeEF = findNodeByDescendantTipIds(tree, ['E', 'F'])!;
    expect(nodeAB).toBeGreaterThan(0);
    expect(nodeCD).toBeGreaterThan(0);
    expect(nodeABCD).toBeGreaterThan(0);
    expect(nodeEF).toBeGreaterThan(0);

    const supAB = resolveNodeSupport(tree, nodeAB, 'support', 'auto');
    const supCD = resolveNodeSupport(tree, nodeCD, 'support', 'auto');
    const supABCD = resolveNodeSupport(tree, nodeABCD, 'support', 'auto');
    const supEF = resolveNodeSupport(tree, nodeEF, 'support', 'auto');

    expect(supAB.numericValue).toBe(0);
    expect(supAB.isMissing).toBe(false);
    expect(supCD.numericValue).toBe(1);
    expect(supCD.isMissing).toBe(false);
    expect(supABCD.numericValue).toBeCloseTo(0.732, 6);
    expect(supEF.numericValue).toBeNull();
    expect(supEF.isMissing).toBe(true);

    // Non-numeric text Node ID variant
    const nodeIdTree = parseNewick(readFileSync(resolve(FIX_B_DIR, 'tree_node_ids.nwk'), 'utf-8'));
    expect(nodeIdTree.defaultSupportType).toBe('node-id');
    const idAB = findNodeByDescendantTipIds(nodeIdTree, ['A', 'B'])!;
    const resId = resolveNodeSupport(nodeIdTree, idAB, 'support', 'auto');
    expect(resId.isNonNumericId).toBe(true);
    expect(resId.numericValue).toBeNull();
    expect(resId.rawLabel).toBe('Node_AB');

    // Dual SH-aLRT/UFBoot variant preserves exact dual order
    const dualTree = parseNewick(readFileSync(resolve(FIX_B_DIR, 'tree_dual_support.nwk'), 'utf-8'));
    expect(dualTree.defaultSupportType).toBe('sh-alrt-ufboot');
    const dualABCD = findNodeByDescendantTipIds(dualTree, ['A', 'B', 'C', 'D'])!;
    const resDual = resolveNodeSupport(dualTree, dualABCD, 'sh-alrt-ufboot', 'auto');
    expect(resDual.dualValues?.[0]).toBeCloseTo(81.4, 3);
    expect(resDual.dualValues?.[1]).toBeCloseTo(95, 3);
    expect(resDual.displayDetail).toContain('81.4');
    expect(resDual.displayDetail).toContain('95');
  });

  it('Fixture A: .vphy v2 restores focused subtree, nested focus stack, Return to Full Tree, stable clades across ladderize, honest fallback, and stripped style template', () => {
    const nwkText = readFileSync(resolve(FIX_A_DIR, 'tree.nwk'), 'utf-8');
    const metaText = readFileSync(resolve(FIX_A_DIR, 'metadata.tsv'), 'utf-8');
    const fullTree = parseNewick(nwkText);
    const meta = parseMetadataTable(metaText, fullTree);

    // Nested focus: first focus T04..T09 (6 tips), then focus T06..T09 (4 tips), then ladderize up
    const clade49 = findNodeByDescendantTipIds(fullTree, ['T04', 'T05', 'T06', 'T07', 'T08', 'T09'])!;
    expect(clade49).toBeGreaterThan(0);
    const sub49 = extractSubtree(fullTree, clade49);
    const clade69In49 = findNodeByDescendantTipIds(sub49, ['T06', 'T07', 'T08', 'T09'])!;
    expect(clade69In49).toBeGreaterThan(0);
    const sub69 = ladderizeTree(extractSubtree(sub49, clade69In49), 'up');
    expect(sub69.tipCount).toBe(4);

    const sub67 = findNodeByDescendantTipIds(sub69, ['T06', 'T07'])!;
    const t08Idx = sub69.names.indexOf('T08');
    expect(sub67).toBeGreaterThan(0);
    expect(t08Idx).toBeGreaterThan(0);

    const baseView: VphyViewState = {
      layoutMode: 'rectangular',
      journalPreset: 'double-column',
      journalProfileId: 'nature-main',
      journalStage: null,
      journalRuleOverrides: [{ ruleId: 'width-preset', note: 'Editor approved 160 mm', waived: true }],
      widthMm: 160,
      heightMm: 110,
      studyIsolates: { mode: 'metadata', column: 'study', values: ['yes'] },
      ladderize: 'up',
      collapsedNodeIds: [sub67],
      customCladeLabels: { [sub67]: 'Focal Pair 67' },
      focalTipIds: [t08Idx],
      showTipLabels: true,
      showHpdBars: false,
      showNodeSupports: true,
      showScaleBar: true,
      showLegends: true,
      supportThreshold: 0.7,
      showSnpTrack: false,
      snpTrackMode: 'nt',
      genomeWindow: null,
      showGenomeMap: false,
      showRecombination: false,
      tracks: [{ column: 'state', visible: true, kind: 'categorical' }],
      searchQuery: 'Focus',
      selectedNodeId: t08Idx,
      highlightedTipIds: [t08Idx],
      showTemporalPanel: false,
      showCladeInspector: false,
    };

    const stableAnn = extractStableAnnotations(sub69, {
      collapsedNodeIds: baseView.collapsedNodeIds,
      pinnedMutationNodeIds: [],
      customCladeLabels: baseView.customCladeLabels ?? {},
      focalTipIds: baseView.focalTipIds ?? [],
      studyIsolates: baseView.studyIsolates,
    });

    const v2 = createVphySessionV2({
      name: 'FixtureA_Focused',
      viewState: baseView,
      embeddedData: { treeText: nwkText, treeFormat: 'newick', metadataText: metaText },
      originalTipIds: getOriginalTipIds(fullTree),
      topologyOps: [
        { op: 'focus-subtree', cladeTipIds: ['T04', 'T05', 'T06', 'T07', 'T08', 'T09'] },
        { op: 'focus-subtree', cladeTipIds: ['T06', 'T07', 'T08', 'T09'] },
        { op: 'ladderize', direction: 'up' },
      ],
      stableAnnotations: stableAnn,
      persistentSearchQuery: 'Focus',
      journalProfile: {
        profileId: 'nature-main',
        revision: JOURNAL_REGISTRY_REVISION,
        stage: null,
        localOverrides: baseView.journalRuleOverrides ?? [],
      },
    });

    const parsed = parseVphySession(serializeVphySession(v2));
    expect(isVphySessionV2(parsed)).toBe(true);
    if (!isVphySessionV2(parsed)) throw new Error('Expected v2');
    // Transient hover/brush/selectedNodeId must NEVER be persisted as authoritative
    expect(parsed.viewState.selectedNodeId).toBeNull();
    expect(parsed.viewState.highlightedTipIds).toEqual([]);
    expect(parsed.persistentSearchQuery).toBe('Focus');
    expect(parsed.sourceFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);

    // Deterministic replay from source tree restores exact 4-tip subtree + pre-focus 12-tip tree for Return to Full Tree
    const replay = replayTopologyOps(fullTree, parsed.topologyOps);
    expect(replay.focusResolutionFailed).toBe(false);
    expect(replay.unresolved).toEqual([]);
    expect(replay.activeTree.tipCount).toBe(4);
    expect(getOriginalTipIds(replay.activeTree)).toEqual(['T06', 'T07', 'T08', 'T09']);
    expect(replay.fullTreeBeforeFocus?.tipCount).toBe(12);

    // Stable annotations re-resolve accurately by tip-ID sets even after ladderize
    const resolvedAnn = resolveStableAnnotations(replay.activeTree, parsed.stableAnnotations);
    expect(resolvedAnn.unresolved).toEqual([]);
    expect(resolvedAnn.collapsedNodeIds).toHaveLength(1);
    expect(getDescendantTipIds(replay.activeTree, resolvedAnn.collapsedNodeIds[0]!)).toEqual(['T06', 'T07']);
    expect(Object.values(resolvedAnn.customCladeLabels)).toEqual(['Focal Pair 67']);
    expect(resolvedAnn.focalTipIds.map((id) => replay.activeTree.names[id])).toEqual(['T08']);

    // Honest fallback when a saved focus clade cannot be resolved
    const brokenReplay = replayTopologyOps(fullTree, [
      { op: 'focus-subtree', cladeTipIds: ['T06', 'T07', 'NONEXISTENT_TIP'] },
    ]);
    expect(brokenReplay.focusResolutionFailed).toBe(true);
    expect(brokenReplay.activeTree.tipCount).toBe(12);
    expect(brokenReplay.unresolved.length).toBeGreaterThan(0);

    // Embedded data disclosure summary
    const disclosure = estimateEmbeddedDataSummary(v2.embeddedData);
    expect(disclosure.includedClasses).toContain('Tree (NEWICK)');
    expect(disclosure.includedClasses).toContain('Metadata table');
    expect(disclosure.approxBytes).toBeGreaterThan(500);

    // Privacy-safe Style Template strips ALL sequences, topology, metadata, and identifying tip IDs
    const tpl = createStyleTemplateVphy('FixtureA_Focused', {
      ...baseView,
      referenceTipName: 'T06',
      studyIsolates: { mode: 'pinned', tipIds: ['T06', 'T07'] },
    });
    const tplJson = serializeVphySession(tpl);
    expect(tpl.mode).toBe('style-template');
    expect(tpl.embeddedData).toBeUndefined();
    expect(tpl.topologyOps).toEqual([]);
    expect(tpl.viewState.referenceTipName).toBeNull();
    expect(tpl.viewState.focalTipIds).toEqual([]);
    expect(tpl.viewState.customCladeLabels).toEqual({});
    expect(tpl.viewState.studyIsolates).toEqual({ mode: 'off' });
    expect(tplJson).not.toContain('T06');
    expect(tplJson).not.toContain('T08');
    expect(tplJson).not.toContain('Focal Pair 67');

    // Scoped View Counts on focused 4-tip subtree (4/4 matched) vs dropping T08 from metadata (3/4 matched!)
    const countsFull = computeScopedCounts({
      sourceTree: fullTree,
      activeTree: replay.activeTree,
      metadata: meta,
      dateByTipName: {},
      searchQuery: '',
      searchMatches: [],
      renderedStats: {
        renderedTips: 3,
        visibleTipLabels: 3,
        totalFocalCandidates: 0,
        collapsedClades: 1,
        collapsedUnderlyingTips: 2,
      },
      exportStats: { renderedTips: 3, visibleTipLabels: 3, includeSelections: false },
    });
    expect(countsFull.source.matchedTips).toBe(12);
    expect(countsFull.source.totalTips).toBe(12);
    expect(countsFull.active.matchedTips).toBe(4);
    expect(countsFull.active.totalTips).toBe(4);
    expect(countsFull.active.isSubset).toBe(true);
    expect(countsFull.rendered.visibleTips).toBe(2);
    expect(countsFull.rendered.collapsedCladeUnits).toBe(1);
    expect(countsFull.rendered.collapsedUnderlyingTips).toBe(2);
    expect(countsFull.exportScope.summaryText).toBe('4 tips · 3 labels · Clean Figure');

    // Drop T08 from metadata: active badge MUST read 3/4 matched even though source has 11/12 matched!
    const metaWithoutT08 = parseMetadataTable(
      metaText
        .split('\n')
        .filter((line) => !line.startsWith('T08\t'))
        .join('\n'),
      fullTree
    );
    const countsDropped = computeScopedCounts({
      sourceTree: fullTree,
      activeTree: replay.activeTree,
      metadata: metaWithoutT08,
      dateByTipName: {},
      searchQuery: '',
      searchMatches: [],
    });
    expect(countsDropped.source.matchedTips).toBe(11);
    expect(countsDropped.source.totalTips).toBe(12);
    expect(countsDropped.active.matchedTips).toBe(3);
    expect(countsDropped.active.totalTips).toBe(4);
    expect(countsDropped.active.unmatchedTipNames).toEqual(['T08']);
  });

  it('generates structured source-grounded caption clauses, omitted prompts, purely visual alt-text, and privacy-safe technical report', () => {
    const unknownCap = generateStructuredCaption({
      tipCount: 12,
      collapsedCladeCount: 0,
      layoutMode: 'rectangular',
      branchGeometry: 'orthogonal',
      widthMm: 170,
      heightMm: 120,
      branchUnit: 'unknown',
      branchUnitConfirmed: false,
      supportDisplayMode: 'node-dots',
      supportType: 'support',
      supportScale: '0-1',
      supportThreshold: 0.7,
      hasHpdBars: false,
      palette: 'nature-editorial',
      visibleTrackColumns: ['state'],
      branchMutationMode: 'off',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      branchMutationMaxPerBranch: 3,
      genomeTrackMode: 'off',
      studyIsolateCount: 6,
      studyIsolateTotalTips: 12,
      hasMissingRenderedValues: true,
    });
    // Unknown branch units must emit an omitted prompt and NEVER fabricate substitutions/site or inference software
    expect(unknownCap.omittedPrompts.some((p) => p.clauseId === 'scale-units')).toBe(true);
    expect(unknownCap.text).not.toMatch(/IQ-TREE|RAxML|BEAST|substitutions per site/i);
    // Generic support stays generic (never claims Posterior)
    expect(unknownCap.text).not.toMatch(/posterior/i);
    // No unrequested genomics clause emitted when branchMutationMode is unset!
    expect(unknownCap.text).not.toContain('Fitch parsimony');
    // Study isolates bolding & missing values key are grounded
    expect(unknownCap.text).toContain('Study isolates (n = 6)');
    expect(unknownCap.text).toContain('bold');
    expect(unknownCap.text).toContain('Missing or unavailable metadata values');

    // Alt-text is concise & purely visual (never infers transmission, emergence, or causality)
    const alt = generateAltText({
      tipCount: 12,
      collapsedCladeCount: 0,
      layoutMode: 'rectangular',
      branchGeometry: 'orthogonal',
      widthMm: 170,
      heightMm: 120,
      branchUnit: 'substitutions',
      branchUnitConfirmed: true,
      supportDisplayMode: 'node-dots',
      supportType: 'support',
      supportScale: '0-1',
      supportThreshold: 0.7,
      hasHpdBars: false,
      palette: 'nature-editorial',
      visibleTrackColumns: ['state', 'shape'],
      branchMutationMode: 'off',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      branchMutationMaxPerBranch: 3,
      genomeTrackMode: 'off',
      studyIsolateCount: 6,
      studyIsolateTotalTips: 12,
    });
    expect(alt).toContain('12 tips');
    expect(alt).toContain('6 bold tip labels distinguishing study isolates');
    expect(alt).not.toMatch(/transmission|outbreak origin|caused|spread from/i);

    // Privacy-safe tech report contains build/registry metadata and ZERO tip names or file paths
    const stressTree = parseNewick(readFileSync(resolve(FIX_C_DIR, 'tree.nwk'), 'utf-8'));
    const stressMeta = parseMetadataTable(readFileSync(resolve(FIX_C_DIR, 'metadata.tsv'), 'utf-8'), stressTree);
    const scoped = computeScopedCounts({
      sourceTree: stressTree,
      activeTree: stressTree,
      metadata: stressMeta,
      dateByTipName: {},
      searchQuery: '',
      searchMatches: [],
    });
    const techReport = buildPrivacySafeTechReport({
      counts: scoped,
      layoutMode: 'rectangular',
      widthMm: 183,
      heightMm: 170,
      visibleTrackCount: 2,
      hasAlignment: false,
      journalProfileId: 'nature-main',
      journalStage: null,
      viewRevision: 7,
      lastWorkerParseMs: 12.3,
      lastLayoutMs: 8.4,
    });
    expect(techReport).toContain(VIRALPHY_BUILD_ID);
    expect(techReport).toContain('2026-12-22.2');
    expect(techReport).toContain('205');
    expect(techReport).not.toContain('SENTINEL_EXCLUDED_999');
    expect(techReport).not.toContain('S001');
    expect(techReport).not.toContain('/home/');
  });
});

describe('v0.9 12-Title Journal Registry, Focal Selection Honesty, Multi-Panel Captions & J14 Replay', () => {
  const FIX_C_DIR = resolve(REPO_ROOT, 'qa/fixtures/v08_dense_205_stress');

  it('verifies EMBO, JEM, Science, PLOS, Virus Evolution, and ASM v0.9 registry profiles & honest disclosures', () => {
    const embo = getJournalProfile('embo');
    expect(embo.sources.map((s) => s.id)).toEqual(['EM1', 'EM2']);
    expect(embo.rules.widthPresetsMm).toEqual([87, 180]);
    expect(embo.rules.maxHeightMm?.max).toBe(230);
    expect(embo.rules.maxHeightMm?.captionEstimator).toBe('embo');
    expect(embo.rules.panelIdRule?.uppercase).toBe(true);
    expect(embo.rules.panelIdRule?.bold).toBe(true);
    expect(embo.rules.strokePt?.min).toBe(0.3);
    expect(embo.rules.strokePt?.lightOnDarkMinPt).toBe(0.4);
    expect(embo.rules.deliveryPolicy.supportsDirectTiff).toBe(false);
    expect(embo.rules.deliveryPolicy.flattenedTiffLimitationNote).toMatch(/layered Photoshop\/TIFF/i);

    const jem = getJournalProfile('jem');
    expect(jem.sources.map((s) => s.id)).toEqual(['JM1']);
    expect(jem.rules.widthRangeMm?.max).toBe(177.8);
    expect(jem.rules.widthRangeMm?.conservativeMetricMax).toBe(175);
    expect(jem.rules.maxHeightMm?.max).toBe(228.6);
    expect(jem.rules.maxHeightMm?.conservativeMetricMax).toBe(228);
    expect(jem.rules.ordinaryTextPt?.min).toBe(8);
    expect(jem.rules.ordinaryTextPt?.subscriptMinPt).toBe(5);
    expect(jem.rules.strokePt?.min).toBe(0.5);
    expect(jem.rules.strokePt?.max).toBe(1.0);
    expect(jem.rules.strokePt?.appliesToLeaders).toBe(true);
    expect(jem.rules.strokePt?.appliesToKeyBorders).toBe(true);
    expect(jem.rules.basenamePolicy?.alphanumericOnly).toBe(true);
    expect(jem.rules.deliveryPolicy.supportsDirectTiff).toBe(true);

    const science = getJournalProfile('science');
    expect(science.sources.map((s) => s.id)).toEqual(['SC1', 'SC2']);
    expect(science.rules.layoutSources?.map((s) => s.id)).toEqual(['sc1', 'sc2']);
    expect(science.rules.layoutSources?.[0]?.widthPresetsMm).toEqual([57, 121, 184]);
    expect(science.rules.layoutSources?.[1]?.widthPresetsMm).toEqual([90, 183]);
    expect(science.rules.ordinaryTextPt?.min).toBe(5);
    expect(science.rules.ordinaryTextPt?.targetPt).toEqual([6, 9]);
    expect(science.rules.panelIdRule?.exactPt).toBe(10);
    expect(science.rules.panelIdRule?.uppercase).toBe(true);
    expect(science.rules.strokePt?.min).toBe(0.28);
    expect(science.rules.colorblindRedGreenCheck).toBeDefined();

    // PLOS Pathogens & Virus Evolution live TIFF + ASM honest flattened TIFF / EPS disclosures
    const plos = getJournalProfile('plos-pathogens');
    expect(plos.rules.rasterPolicy?.bounds300).toEqual({ minWidthPx: 789, maxWidthPx: 2250, maxHeightPx: 2625 });
    expect(plos.rules.rasterPolicy?.bounds600).toEqual({ minWidthPx: 1578, maxWidthPx: 4500, maxHeightPx: 5250 });
    expect(plos.rules.maxFileSizeMb?.exactBoundaryReview).toBe(true);

    const ve = getJournalProfile('virus-evolution');
    expect(ve.rules.deliveryPolicy.byStage?.production?.status).toBe('passed');
    expect(ve.rules.deliveryPolicy.byStage?.production?.defaultTiffDpi).toBe(600);

    const asm = getJournalProfile('asm');
    expect(asm.rules.deliveryPolicy.byStage?.revision?.status).toBe('working-master');
    expect(asm.rules.deliveryPolicy.byStage?.revision?.flattenedTiffLimitationNote).toMatch(/does NOT preserve live editable text/i);
    expect(asm.rules.deliveryPolicy.epsUnsupportedNote).toMatch(/EPS/i);

    // EID defaults to Separate Panels (.zip)
    expect(getJournalProfile('eid').rules.packagingDefault).toBe('separate-zip');
  });

  it('analyzeFocalTipSelection detects monophyly accurately and NEVER drops intervening tips for scattered selections', () => {
    const tree = parseNewick(readFileSync(resolve(FIX_C_DIR, 'tree.nwk'), 'utf-8'));
    const meta = parseMetadataTable(readFileSync(resolve(FIX_C_DIR, 'metadata.tsv'), 'utf-8'), tree);

    // Monophyletic 37-tip clade S081..S117
    const monoTips = Array.from({ length: 37 }, (_, k) => `S${String(81 + k).padStart(3, '0')}`);
    const monoAnalysis = analyzeFocalTipSelection(tree, monoTips);
    expect(monoAnalysis.isMonophyletic).toBe(true);
    expect(monoAnalysis.monophyleticNodeIndex).not.toBeNull();
    expect(monoAnalysis.mrcaContainsInterveningTips).toBe(false);
    expect(monoAnalysis.recommendedInsetTipIds).toHaveLength(37);

    // Scattered paraphyletic/polyphyletic selection (e.g., all NSW tips across multiple clades)
    const nswTips: string[] = [];
    for (const idx of tree.tipIndices) {
      const name = tree.names[idx]!;
      if (meta.rowsByTipName[name]?.state === 'NSW') nswTips.push(name);
    }
    expect(nswTips.length).toBeGreaterThan(10);
    const scattered = analyzeFocalTipSelection(tree, nswTips);
    expect(scattered.isMonophyletic).toBe(false);
    expect(scattered.monophyleticNodeIndex).toBeNull();
    expect(scattered.mrcaContainsInterveningTips).toBe(true);
    // MRCA MUST retain ALL intervening non-focal tips (strictly larger than nswTips alone!)
    expect(scattered.mrcaDescendantTipNames.length).toBeGreaterThan(nswTips.length);
  });

  it('generates multi-panel Overview+Inset caption clauses, persists multiPanel in .vphy v2, strips identifying fields in Style Template, and supports J14 2026-12-22.1 replay', () => {
    const cap = generateStructuredCaption({
      tipCount: 205,
      collapsedCladeCount: 0,
      layoutMode: 'rectangular',
      branchGeometry: 'orthogonal',
      widthMm: 183,
      heightMm: 170,
      branchUnit: 'substitutions',
      branchUnitConfirmed: true,
      showScaleBar: true,
      scaleBarLengthValue: 0.01,
      supportDisplayMode: 'node-dots',
      supportType: 'bootstrap',
      supportScale: '0-100',
      supportThreshold: 70,
      hasHpdBars: false,
      palette: 'nature-editorial',
      visibleTrackColumns: ['state'],
      branchMutationMode: 'off',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      branchMutationMaxPerBranch: 3,
      genomeTrackMode: 'off',
      multiPanelInfo: {
        panelALabel: 'a',
        panelBLabel: 'b',
        panelATipCount: 205,
        panelBTipCount: 37,
        panelAScaleBar: 0.01,
        panelBScaleBar: 0.002,
        hasIndependentScaleBars: true,
        focalLabel: 'λ-Focal',
        isScatteredFocal: false,
      },
    });
    expect(cap.text).toContain('Panel a');
    expect(cap.text).toContain('Panel b');
    expect(cap.text).toContain('205');
    expect(cap.text).toContain('37');
    expect(cap.text).toContain('independent scale bar');

    // .vphy v2 multiPanel round-trip & Style Template stripping
    const rawTreeText = readFileSync(resolve(FIX_C_DIR, 'tree.nwk'), 'utf-8');
    const tree = parseNewick(rawTreeText);
    const focalTips = Array.from({ length: 37 }, (_, k) => `S${String(81 + k).padStart(3, '0')}`);
    const mpView: VphyViewState = {
      layoutMode: 'rectangular',
      journalPreset: 'custom',
      journalProfileId: 'plos-pathogens',
      journalStage: null,
      journalLayoutSource: null,
      widthMm: 132,
      heightMm: 145,
      multiPanel: {
        mode: 'overview-inset',
        orientation: 'side-by-side',
        splitRatio: 0.38,
        panelLetterStyle: 'lowercase',
        insetCladeTipIds: focalTips,
        overviewHighlightTipIds: focalTips,
        focalLabel: 'λ-Focal',
        insetShowTracks: true,
        insetShowMutations: false,
      },
      exportPackaging: {
        mode: 'separate-zip',
        figureNumber: 2,
        manuscriptId: 'EID-26-0123',
        revisionSuffix: 'R1',
      },
      ladderize: 'none',
      collapsedNodeIds: [],
      showTipLabels: true,
      showHpdBars: false,
      showNodeSupports: true,
      showScaleBar: true,
      showLegends: true,
      supportThreshold: 0.7,
      showSnpTrack: false,
      snpTrackMode: 'nt',
      genomeWindow: null,
      showGenomeMap: false,
      showRecombination: false,
      tracks: [],
      searchQuery: '',
      selectedNodeId: null,
      highlightedTipIds: [],
      showTemporalPanel: false,
      showCladeInspector: false,
    };

    const stable = extractStableAnnotations(tree, {
      collapsedNodeIds: [],
      pinnedMutationNodeIds: [],
      customCladeLabels: {},
      focalTipIds: [],
      insetCladeTipIds: focalTips,
      overviewHighlightTipIds: focalTips,
    });
    expect(stable.insetCladeTipIds).toHaveLength(37);

    // J14: Simulate a v0.8 session saved under revision '2026-12-22.1' with old PLOS working-master spec
    const latestPlos = getJournalProfile('plos-pathogens');
    const savedV08PlosSpec = {
      ...latestPlos,
      isAdvisoryPrepTarget: true,
      rules: {
        ...latestPlos.rules,
        rasterPolicy: undefined,
        basenamePolicy: undefined,
        deliveryPolicy: {
          preferredRoute: 'TIFF / EPS (external conversion required)',
          status: 'working-master' as const,
          note: 'v0.8 advisory working master',
          sourceId: 'PP1',
        },
      },
    };
    const v08Saved = createVphySessionV2({
      name: 'Legacy_v08_PLOS',
      viewState: mpView,
      originalTipIds: getOriginalTipIds(tree),
      topologyOps: [],
      stableAnnotations: stable,
      embeddedData: { treeText: rawTreeText, treeFormat: 'newick' },
      journalProfile: {
        profileId: 'plos-pathogens',
        revision: '2026-12-22.1',
        stage: null,
        localOverrides: [],
        savedProfileSpec: savedV08PlosSpec,
      },
    });
    const parsedLegacy = parseVphySession(serializeVphySession(v08Saved));
    expect(isVphySessionV2(parsedLegacy)).toBe(true);
    if (!isVphySessionV2(parsedLegacy)) throw new Error('Expected v2');
    expect(parsedLegacy.journalProfile?.revision).toBe('2026-12-22.1');
    expect(parsedLegacy.journalProfile?.savedProfileSpec?.rules.deliveryPolicy.status).toBe('working-master');
    expect(parsedLegacy.viewState.multiPanel?.mode).toBe('overview-inset');
    expect(parsedLegacy.stableAnnotations.insetCladeTipIds).toHaveLength(37);

    // Compare saved 2026-12-22.1 rules against live 2026-12-22.2 registry: surfaces exact non-destructive diffs!
    const diffs = compareJournalProfileSpecs(parsedLegacy.journalProfile!.savedProfileSpec!, latestPlos);
    expect(diffs.some((d) => d.field === 'deliveryPolicy')).toBe(true);
    expect(diffs.some((d) => d.field === 'rasterPolicy')).toBe(true);
    expect(diffs.some((d) => d.field === 'basenamePolicy')).toBe(true);

    // Style template strips all identifying inset tip IDs, focalLabel, and manuscript IDs
    const tpl = createStyleTemplateVphy('Legacy_v08_PLOS', mpView);
    const tplJson = serializeVphySession(tpl);
    expect(tpl.viewState.multiPanel?.insetCladeTipIds).toEqual([]);
    expect(tpl.viewState.multiPanel?.focalLabel).toBeNull();
    expect(tpl.viewState.exportPackaging?.manuscriptId).toBeNull();
    expect(tplJson).not.toContain('S081');
    expect(tplJson).not.toContain('EID-26-0123');
    expect(tplJson).not.toContain('λ-Focal');
  });

  it('auto-detects geographic coordinate columns (DMS, decimal pairs, lat/lon numeric) and excludes them from default auto-enable', () => {
    const t = parseNewick('((T1:0.1,T2:0.1):0.1,(T3:0.1,T4:0.1):0.1);');
    const tsv = [
      'taxon\tstate\tcoordinates\tlat_lon\tlatitude\tlongitude\tct_value',
      'T1\tQLD\t27.23°S, 153.10°E\t-27.23, 153.10\t-27.23\t153.10\t19.4',
      'T2\tNSW\t33.86°S, 151.20°E\t-33.86, 151.20\t-33.86\t151.20\t22.1',
      'T3\tVIC\t37.81°S, 144.96°E\t-37.81, 144.96\t-37.81\t144.96\t25.7',
      'T4\tQLD\t16.92°S, 145.77°E\t-16.92, 145.77\t-16.92\t145.77\t18.2',
    ].join('\n');
    const meta = parseMetadataTable(tsv, t);
    const byName = new Map(meta.columns.map((c) => [c.name, c]));

    expect(byName.get('coordinates')?.semanticRole).toBe('coordinates');
    expect(byName.get('lat_lon')?.semanticRole).toBe('coordinates');
    expect(byName.get('latitude')?.semanticRole).toBe('coordinates');
    expect(byName.get('longitude')?.semanticRole).toBe('coordinates');
    expect(byName.get('state')?.semanticRole).toBeUndefined();
    expect(byName.get('ct_value')?.semanticRole).toBeUndefined();

    expect(shouldAutoEnableMetadataColumn(byName.get('coordinates')!)).toBe(false);
    expect(shouldAutoEnableMetadataColumn(byName.get('lat_lon')!)).toBe(false);
    expect(shouldAutoEnableMetadataColumn(byName.get('latitude')!)).toBe(false);
    expect(shouldAutoEnableMetadataColumn(byName.get('longitude')!)).toBe(false);
    expect(shouldAutoEnableMetadataColumn(byName.get('state')!)).toBe(true);
    expect(shouldAutoEnableMetadataColumn(byName.get('ct_value')!)).toBe(true);

    // Direct helper unit checks
    expect(detectCoordinateColumn('gps', ['27.23°S, 153.10°E', '16.92°S, 145.77°E'])).toBe(true);
    expect(detectCoordinateColumn('site_name', ['Brisbane', 'Sydney', 'Melbourne'])).toBe(false);
  });

  it('generates honest captions for decoupled ORF+Recombination strips, mutation density + gene focus, swimlanes, and cropped ancestral polarization', () => {
    // 1. Decoupled ORF + Recombination strip with Mutations OFF
    const capOrfRec = generateStructuredCaption({
      tipCount: 40,
      collapsedCladeCount: 0,
      layoutMode: 'rectangular',
      branchGeometry: 'orthogonal',
      widthMm: 174,
      heightMm: 130,
      branchUnit: 'substitutions',
      supportDisplayMode: 'node-dots',
      supportType: 'bootstrap',
      supportScale: '0-1',
      supportThreshold: 0.7,
      hasHpdBars: false,
      palette: 'nature-editorial',
      visibleTrackColumns: ['clade'],
      branchMutationMode: 'off',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      branchMutationMaxPerBranch: 3,
      genomeTrackMode: 'off',
      showGenomeMap: true,
      showGenomeMutations: false,
      hasGff3Features: true,
      recombinationCount: 16,
      recombinationStyle: 'swimlanes',
    });
    expect(capOrfRec.text).toContain('GFF3 viral genome organization');
    expect(capOrfRec.text).toContain('non-overlapping swimlanes');
    expect(capOrfRec.text).not.toContain('lollipop');

    // 2. Genome Mutation Density + Gene Focus ('S') + Outgroup Crop Polarization Notice
    const capDensCrop = generateStructuredCaption({
      tipCount: 24,
      collapsedCladeCount: 0,
      layoutMode: 'rectangular',
      branchGeometry: 'orthogonal',
      widthMm: 174,
      heightMm: 130,
      branchUnit: 'substitutions',
      supportDisplayMode: 'node-dots',
      supportType: 'bootstrap',
      supportScale: '0-1',
      supportThreshold: 0.7,
      hasHpdBars: false,
      palette: 'nature-editorial',
      visibleTrackColumns: ['clade'],
      branchMutationMode: 'major-clades',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      branchMutationMaxPerBranch: 3,
      genomeTrackMode: 'lollipop-strip',
      showGenomeMap: true,
      showGenomeMutations: true,
      genomeMutationStyle: 'density',
      mutationGeneFilter: 'S',
      hasGff3Features: true,
      recombinationCount: 0,
      isOutgroupCropped: true,
    });
    expect(capDensCrop.text).toContain('genome-wide mutation density profile');
    expect(capDensCrop.text).toContain('within S');
    expect(capDensCrop.text).toContain('without cropped context lineages');
  });

  it('resolves recombination donors/recombinants accurately across compound headers, cropped outgroups, RDP proxies, and ambiguous conflicts', () => {
    // Tree cropped to ingroup (SYN010_53, SYN010, SYN010_7-50-12, SYN004); metadata also includes cropped outgroup OUT_99_CROPPED
    const tree = parseNewick('((SYN010_53:0.05,(SYN010:0.02,SYN010_7-50-12:0.03):0.04):0.06,SYN004:0.09);');
    const metaTsv = [
      'id\tLineage',
      'SYN010_53\tL1-b',
      'SYN010\tL1',
      'SYN010_7-50-12\tL1-c',
      'SYN004\tL1-d',
      'OUT_99_CROPPED\tL1-a',
    ].join('\n');
    const meta = parseMetadataTable(metaTsv, tree);

    // Parse TSV using donor_parent & backbone_parent synonyms
    const recTsv = [
      'id\tstart\tend\tbackbone_parent\tdonor_parent\tisolate\tpvalue\tmethod',
      '1\t13800\t27400\tSynCoV_L1-b_SYN010_53_S01\tSynCoV_L1-d_SYN004_S02\tSynCoV_L1-b_SYN010_53_S01\t1.2e-18\tRDP5',
      'REC_CROPPED\t20400\t24600\tSYN010_53\tSynCoV_L1-a_OUT_99_CROPPED_S03\tSYN010_53\t3.4e-12\t3SEQ',
      'REC_PROXY\t20600\t22800\tSYN010_53\tUnknown (SynCoV_L1-c_SYN010_7-50-12_S04)\tSYN004\t8.1e-09\tRDP5',
      'REC_TOKEN\t26600\t28400\tSYN010\tSynCoV_L1-b_UNSAMPLED_999\tSYN004\t4.2e-07\tGARD',
      'REC_UNK\t27400\t29800\tSYN010\tUnknown\tSYN010\t1.0e-05\tRDP5',
      'REC_AMBIG\t28000\t29200\tSYN010\tSYN010_53;SYN004\tSYN010\t2.0e-05\tRDP5',
    ].join('\n');
    const intervals = parseRecombinationTsv(recTsv);
    expect(intervals.length).toBe(6);
    expect(formatCompactRecombEventId(intervals[0]!, 0)).toBe('E1');
    expect(formatCompactRecombEventId(intervals[1]!, 1)).toBe('E2');

    const batch = resolveRecombinationEvents(intervals, 'minor-parent', {
      tree,
      metadata: meta,
      column: 'Lineage',
      validCategories: ['L1', 'L1-a', 'L1-b', 'L1-c', 'L1-d'],
    });

    // 1. Compound header -> matched short tip SYN004 -> L1-d (and recombinant -> SYN010_53!)
    expect(batch.events[0]!.recombinantDisplay).toBe('SYN010_53');
    expect(batch.events[0]!.minorParentMatch.category).toBe('L1-d');
    expect(batch.events[0]!.minorParentMatch.matchedTipId).toBe('SYN004');
    expect(batch.events[0]!.minorParentMatch.isProxyUnknown).toBe(false);

    // 2. Cropped outgroup donor still resolves via full metadata.rowsByTipName!
    expect(batch.events[1]!.minorParentMatch.category).toBe('L1-a');
    expect(batch.events[1]!.minorParentMatch.matchedTipId).toBe('OUT_99_CROPPED');

    // 3. RDP "Unknown (ClosestSeq)" resolves longest tip SYN010_7-50-12 (NOT shorter SYN010!) and flags isProxyUnknown
    expect(batch.events[2]!.minorParentMatch.category).toBe('L1-c');
    expect(batch.events[2]!.minorParentMatch.matchedTipId).toBe('SYN010_7-50-12');
    expect(batch.events[2]!.minorParentMatch.isProxyUnknown).toBe(true);

    // 4. Unsampled header token matches "L1-b" cleanly (does NOT mis-split on "-" to match "L1"!)
    expect(batch.events[3]!.minorParentMatch.category).toBe('L1-b');
    expect(batch.events[3]!.minorParentMatch.status).toBe('matched-token-cat');

    // 5. Bare "Unknown" stays honestly unknown (never guessed!)
    expect(batch.events[4]!.minorParentMatch.status).toBe('unknown');
    expect(batch.events[4]!.minorParentMatch.category).toBeNull();

    // 6. Conflicting multi-candidate list stays honestly ambiguous (never guessed!)
    expect(batch.events[5]!.minorParentMatch.status).toBe('ambiguous');
    expect(batch.events[5]!.minorParentMatch.category).toBeNull();

    expect(batch.matchedCount).toBe(4);
    expect(batch.proxyCount).toBe(1);
    expect(batch.unknownCount).toBe(1);
    expect(batch.ambiguousCount).toBe(1);

    // Exact category string still resolves directly
    const directCat = resolveRecombinationTaxonToCategory('L1-d', {
      tree,
      metadata: meta,
      column: 'Lineage',
    });
    expect(directCat.status).toBe('matched-category');
    expect(directCat.category).toBe('L1-d');

    // Caption builder mentions donor-parent coloring when enabled
    const donorCap = generateStructuredCaption({
      tipCount: 4,
      collapsedCladeCount: 0,
      layoutMode: 'rectangular',
      branchGeometry: 'orthogonal',
      widthMm: 174,
      heightMm: 130,
      branchUnit: 'substitutions',
      supportDisplayMode: 'node-dots',
      supportType: 'bootstrap',
      supportScale: '0-1',
      supportThreshold: 0.7,
      hasHpdBars: false,
      palette: 'nature-editorial',
      visibleTrackColumns: [],
      colorBranchesBy: 'Lineage',
      branchMutationMode: 'off',
      branchMutationFilter: 'nonsyn-aa',
      branchMutationSynapomorphiesOnly: true,
      branchMutationMaxPerBranch: 3,
      genomeTrackMode: 'off',
      showGenomeMap: true,
      showGenomeMutations: false,
      hasGff3Features: true,
      recombinationCount: 6,
      recombinationStyle: 'swimlanes',
      recombinationColorBy: 'minor-parent',
      recombinationColorColumn: 'Lineage',
    });
    expect(donorCap.text).toContain('coloured by minor (donor) parent Lineage matching the phylogeny');
  });
});

