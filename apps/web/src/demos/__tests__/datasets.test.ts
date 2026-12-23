import { describe, expect, it } from 'vitest';
import {
  computeTemporalRegression,
  parseFasta,
  parseGff3,
  parseMetadataTable,
  parseRecombinationTsv,
  parseTree,
  reconstructParsimonyMutations,
  resolveTipDates,
} from '@viralphy/core';
import { getBuiltInDemos } from '../datasets.js';

describe('Built-in teaching demo datasets', () => {
  it('reconstructs Recombinant Viral Genome demo with zero premature internal stop codons', () => {
    const demo = getBuiltInDemos().find((d) => d.id === 'recomb-viral')!;
    expect(demo).toBeDefined();

    const tree = parseTree(demo.treeText, demo.treeFormat);
    const meta = parseMetadataTable(demo.metadataText, tree);
    const aln = parseFasta(demo.fastaText!);
    const features = parseGff3(demo.gff3Text!);
    const recomb = parseRecombinationTsv(demo.recombinationText!);

    expect(tree.tipCount).toBe(24);
    expect(meta.matchReport.matchedCount).toBe(24);
    expect(aln.sequenceCount).toBe(24);
    expect(features.length).toBe(6);
    expect(recomb.length).toBe(1);

    const pars = reconstructParsimonyMutations(tree, aln, features);
    const allMuts = Object.values(pars.branchMutations).flat();
    expect(allMuts.length).toBeGreaterThan(25);

    const aaMuts = allMuts.filter((m) => m.aaLabel !== undefined);
    expect(aaMuts.length).toBeGreaterThan(15);

    // Zero premature stop codons ('*') and zero bogus 'X' amino acids anywhere
    for (const m of allMuts) {
      expect(m.fromAa).not.toBe('*');
      expect(m.toAa).not.toBe('*');
      expect(m.fromAa).not.toBe('X');
      expect(m.toAa).not.toBe('X');
      if (m.aaLabel) {
        expect(m.aaLabel).not.toContain('*');
      }
    }
  });

  it('produces a valid time-scaled Temporal regression on the Outbreak BEAST demo', () => {
    const demo = getBuiltInDemos().find((d) => d.id === 'outbreak-beast')!;
    const tree = parseTree(demo.treeText, demo.treeFormat);
    const meta = parseMetadataTable(demo.metadataText, tree);
    const dates = resolveTipDates(tree, meta);
    const reg = computeTemporalRegression(tree, dates);

    expect(tree.tipCount).toBe(28);
    expect(reg.validPointCount).toBe(25);
    expect(reg.slope).toBeGreaterThan(0.65);
    expect(reg.slope).toBeLessThan(1.65);
  });
});
