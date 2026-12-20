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
  parseRecombinationTsv,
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
  computeTempEst,
  optimizeBestFitRoot,
  reconstructParsimonyMutations,
  createVphySession,
  serializeVphySession,
  parseVphySession,
  type PhyloTree,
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

describe('TempEst molecular clock engine & 1-click Best-Fit Root', () => {
  it('computes accurate clock regression, excludes 10% missing dates, and flags all 3 outliers', () => {
    const tree = parseNexus(readFixture('beast_mcc_80.nexus'));
    const dates = resolveTipDates(tree);
    const reg = computeTempEst(tree, dates);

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
    const badReg = computeTempEst(misrooted, dates);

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
  it('serializes and parses VphySession cleanly', () => {
    const session = createVphySession('Test Outbreak Session', {
      layoutMode: 'time-scaled',
      journalPreset: 'double-column',
      widthMm: 174,
      heightMm: 125,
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
      tracks: [],
      colorBranchesBy: 'host',
      dateColumn: null,
      searchQuery: '',
      selectedNodeId: null,
      highlightedTipIds: [],
      showTempEstPanel: true,
      showCladeInspector: false,
    });
    const raw = serializeVphySession(session);
    const restored = parseVphySession(raw);
    expect(restored.schemaVersion).toBe('1.0.0');
    expect(restored.viewState.collapsedNodeIds).toEqual([12, 44]);
    expect(restored.viewState.journalPreset).toBe('double-column');
  });
});
