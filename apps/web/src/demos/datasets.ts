/**
 * Three lightweight, realistic, 100% locally bundled viral phylogenetics demo datasets
 * for zero-upload offline exploration and university workshops.
 */

import type { JournalPresetId, TreeLayoutMode, TreeSourceFormat, VphyTrackConfig } from '@viralphy/core';

export interface BuiltInDemoDataset {
  readonly id: 'outbreak-beast' | 'wildlife-paramyxo' | 'recomb-viral';
  readonly name: string;
  readonly shortLabel: string;
  readonly subtitle: string;
  readonly treeFormat: TreeSourceFormat;
  readonly treeText: string;
  readonly metadataText: string;
  readonly fastaText?: string;
  readonly gff3Text?: string;
  readonly recombinationText?: string;
  readonly defaultLayout: TreeLayoutMode;
  readonly defaultPreset: JournalPresetId;
  readonly defaultTracks: readonly VphyTrackConfig[];
  readonly defaultColorBranchesBy: string | null;
  readonly openTemporal: boolean;
  readonly openCladeInspector: boolean;
}

// Deterministic tiny PRNG (Mulberry32) so bundled demo datasets are 100% identical every load
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildOutbreakBeastDemo(): BuiltInDemoDataset {
  // 28-tip BEAST MCC outbreak time-tree with 95% HPDs, posteriors, host traits, 3 undated tips, 2 clock outliers
  const tips = [
    { id: 1, name: 'AUS/NSW-01/2023-03-12', host: 'Human', region: 'Sydney', date: '2023-03-12', ct: 18.4, t: 2023.19 },
    { id: 2, name: 'AUS/NSW-02/2023-04-04', host: 'Human', region: 'Sydney', date: '2023-04-04', ct: 21.2, t: 2023.26 },
    { id: 3, name: 'AUS/NSW-03/2023-05-19', host: 'Human', region: 'Sydney', date: '2023-05-19', ct: 19.8, t: 2023.38 },
    { id: 4, name: 'AUS/NSW-04/2023-06-28', host: 'Human', region: 'Newcastle', date: '2023-06-28', ct: 24.5, t: 2023.49 },
    { id: 5, name: 'AUS/NSW-05/UNDATED', host: 'Human', region: 'Sydney', date: 'NA', ct: 22.0, t: 2023.62 },
    { id: 6, name: 'AUS/VIC-06/2023-08-14', host: 'Human', region: 'Melbourne', date: '2023-08-14', ct: 17.6, t: 2023.62 },
    { id: 7, name: 'AUS/VIC-07/2023-09-22', host: 'Human', region: 'Melbourne', date: '2023-09-22', ct: 26.1, t: 2023.73 },
    { id: 8, name: 'AUS/VIC-08/2023-10-30', host: 'Human', region: 'Melbourne', date: '2023-10-30', ct: 20.4, t: 2023.83, outlier: 1.55 },
    { id: 9, name: 'AUS/QLD-09/2023-07-05', host: 'Swine', region: 'Brisbane', date: '2023-07-05', ct: 23.8, t: 2023.51 },
    { id: 10, name: 'AUS/QLD-10/2023-08-29', host: 'Swine', region: 'Brisbane', date: '2023-08-29', ct: 25.4, t: 2023.66 },
    { id: 11, name: 'AUS/QLD-11/2023-10-12', host: 'Swine', region: 'Cairns', date: '2023-10-12', ct: 19.1, t: 2023.78 },
    { id: 12, name: 'AUS/QLD-12/2023-11-24', host: 'Human', region: 'Brisbane', date: '2023-11-24', ct: 16.9, t: 2023.90 },
    { id: 13, name: 'AUS/QLD-13/2024-01-18', host: 'Human', region: 'Brisbane', date: '2024-01-18', ct: 22.7, t: 2024.05 },
    { id: 14, name: 'AUS/QLD-14/UNDATED', host: 'Swine', region: 'Cairns', date: 'NA', ct: 28.9, t: 2024.12 },
    { id: 15, name: 'AUS/WA-15/2023-09-04', host: 'Avian', region: 'Perth', date: '2023-09-04', ct: 27.3, t: 2023.68 },
    { id: 16, name: 'AUS/WA-16/2023-11-08', host: 'Avian', region: 'Perth', date: '2023-11-08', ct: 24.0, t: 2023.85 },
    { id: 17, name: 'AUS/WA-17/2024-01-05', host: 'Avian', region: 'Perth', date: '2024-01-05', ct: 21.8, t: 2024.01 },
    { id: 18, name: 'AUS/WA-18/2024-02-19', host: 'Human', region: 'Perth', date: '2024-02-19', ct: 19.5, t: 2024.13 },
    { id: 19, name: 'AUS/WA-19/2024-04-02', host: 'Human', region: 'Perth', date: '2024-04-02', ct: 18.2, t: 2024.25, outlier: 1.45 },
    { id: 20, name: 'AUS/SA-20/2024-05-11', host: 'Human', region: 'Adelaide', date: '2024-05-11', ct: 23.1, t: 2024.36 },
    { id: 21, name: 'NZL/AKL-21/2023-12-03', host: 'Bat', region: 'Auckland', date: '2023-12-03', ct: 29.4, t: 2023.92 },
    { id: 22, name: 'NZL/AKL-22/2024-01-27', host: 'Bat', region: 'Auckland', date: '2024-01-27', ct: 30.1, t: 2024.07 },
    { id: 23, name: 'NZL/AKL-23/2024-03-14', host: 'Bat', region: 'Auckland', date: '2024-03-14', ct: 26.8, t: 2024.20 },
    { id: 24, name: 'NZL/AKL-24/2024-04-28', host: 'Human', region: 'Auckland', date: '2024-04-28', ct: 20.6, t: 2024.32 },
    { id: 25, name: 'NZL/WLG-25/2024-06-09', host: 'Human', region: 'Auckland', date: '2024-06-09', ct: 17.8, t: 2024.44 },
    { id: 26, name: 'NZL/WLG-26/2024-07-21', host: 'Human', region: 'Auckland', date: '2024-07-21', ct: 21.4, t: 2024.55 },
    { id: 27, name: 'NZL/WLG-27/UNDATED', host: 'Bat', region: 'Auckland', date: 'NA', ct: 31.2, t: 2024.64 },
    { id: 28, name: 'NZL/WLG-28/2024-09-15', host: 'Human', region: 'Auckland', date: '2024-09-15', ct: 19.0, t: 2024.71 },
  ];

  const maxDate = 2024.71;
  const rng = mulberry32(4211);

  interface N {
    id?: number;
    time: number;
    host: string;
    region: string;
    posterior: number;
    children: N[];
    outlier?: number;
  }

  const buildSubtree = (slice: typeof tips): N => {
    const pool: N[] = slice.map((x) => ({
      id: x.id,
      time: x.t,
      host: x.host,
      region: x.region,
      posterior: 1,
      children: [],
      outlier: x.outlier,
    }));
    while (pool.length > 1) {
      pool.sort((a, b) => b.time - a.time);
      const a = pool.shift()!;
      const b = pool.shift()!;
      const t = Math.min(a.time, b.time) - (0.11 + rng() * 0.19);
      pool.push({
        time: t,
        host: a.host,
        region: a.region,
        posterior: Number((0.76 + rng() * 0.24).toFixed(3)),
        children: [a, b],
      });
    }
    return pool[0]!;
  };

  const c1 = buildSubtree(tips.slice(0, 8));
  const c2 = buildSubtree(tips.slice(8, 14));
  const c3 = buildSubtree(tips.slice(14, 20));
  const c4 = buildSubtree(tips.slice(20, 28));

  const left: N = {
    time: Math.min(c1.time, c2.time) - 0.34,
    host: 'Human',
    region: 'Sydney',
    posterior: 0.992,
    children: [c1, c2],
  };
  const right: N = {
    time: Math.min(c3.time, c4.time) - 0.38,
    host: 'Bat',
    region: 'Auckland',
    posterior: 0.978,
    children: [c3, c4],
  };
  const root: N = {
    time: Math.min(left.time, right.time) - 0.45,
    host: 'Bat',
    region: 'Sydney',
    posterior: 1.0,
    children: [left, right],
  };

  const fmtNode = (nd: N, parentTime: number | null): string => {
    const height = Math.max(0, maxDate - nd.time);
    const bl = parentTime !== null ? Math.max(0.03, nd.time - parentTime) + (nd.outlier ?? 0) : 0;
    if (nd.children.length === 0) {
      const rate = nd.outlier ? 0.0044 : 0.00115;
      return `${nd.id}[&host="${nd.host}",location="${nd.region}",height=${height.toFixed(4)},rate=${rate.toFixed(5)}]:${bl.toFixed(5)}`;
    }
    const inner = nd.children.map((c) => fmtNode(c, nd.time)).join(',');
    const halfSpan = Math.max(0.14, height * 0.14);
    const hLo = Math.max(0, height - halfSpan);
    const hHi = height + halfSpan;
    const annot = `[&posterior=${nd.posterior.toFixed(3)},height=${height.toFixed(4)},height_95%_HPD={${hLo.toFixed(4)},${hHi.toFixed(4)}},host="${nd.host}"]`;
    return parentTime === null ? `(${inner})${annot}` : `(${inner})${annot}:${bl.toFixed(5)}`;
  };

  const nexus = [
    '#NEXUS',
    'Begin taxa;',
    `\tDimensions ntax=${tips.length};`,
    '\tTaxlabels',
    ...tips.map((t) => `\t\t'${t.name}'`),
    '\t\t;',
    'End;',
    '',
    'Begin trees;',
    '\tTranslate',
    ...tips.map((t, i) => `\t\t${t.id} '${t.name}'${i < tips.length - 1 ? ',' : ''}`),
    '\t\t;',
    `tree TREE1 = [&R] ${fmtNode(root, null)};`,
    'End;',
  ].join('\n');

  const meta = [
    'taxon\thost\tregion\tdate\tct_value',
    ...tips.map((t, i) => `${t.name}\t${t.host}\t${t.region}\t${t.date}\t${i === 6 || i === 18 ? 'NA' : t.ct}`),
  ].join('\n');

  return {
    id: 'outbreak-beast',
    name: 'Outbreak Time-Tree (BEAST MCC)',
    shortLabel: 'Outbreak BEAST',
    subtitle: '28-tip BEAST MCC time-tree with 95% HPDs, host spillovers, 10% undated tips, and 2 clock-rate outliers',
    treeFormat: 'nexus',
    treeText: nexus,
    metadataText: meta,
    defaultLayout: 'time-scaled',
    defaultPreset: 'double-column',
    defaultTracks: [
      { column: 'host', visible: true, kind: 'categorical' },
      { column: 'region', visible: true, kind: 'categorical' },
      { column: 'ct_value', visible: true, kind: 'continuous', palette: 'YlGnBu' },
    ],
    defaultColorBranchesBy: 'host',
    openTemporal: true,
    openCladeInspector: false,
  };
}

function buildWildlifeParamyxoDemo(): BuiltInDemoDataset {
  // 30-tip divergent wildlife paramyxovirus discovery phylogeny (Henipavirus, Jeilongvirus, Rubulavirus, Morbillivirus)
  const treeText =
    '(' +
    '(' +
    '(' +
    '(Hendra_Horse_QLD_1994:0.042,Hendra_FlyingFox_NSW_2011:0.038)99:0.055,' +
    '(Hendra_g2_GreyHeadedFF_2021:0.064,Cedar_Virus_Pteropus_2012:0.145)94:0.072' +
    ')100:0.115,' +
    '(' +
    '(Nipah_MY_Swine_1999:0.051,Nipah_BD_Human_2014:0.068)98:0.094,' +
    '(Ghana_Bat_Henipa_2012:0.195,(Langya_Shrew_CN_2022:0.142,Mojiang_Rat_CN_2012:0.128)96:0.112)88:0.085' +
    ')97:0.092' +
    ')100:0.165,' +
    '(' +
    '(' +
    '(J_Virus_Mouse_QLD_1972:0.088,Beilong_Rat_HK_2006:0.094)95:0.118,' +
    '(Tailam_Rat_HK_2011:0.105,(NSW_Microbat_Jeilong_01:0.074,NSW_Microbat_Jeilong_02:0.068)99:0.132)91:0.086' +
    ')96:0.142,' +
    '(' +
    '(WA_Rattus_Jeilong_2023:0.112,NT_Melomys_Jeilong_2024:0.124)93:0.108,' +
    '(TAS_Antechinus_Para_2024:0.168,VIC_Possum_Para_2023:0.155)85:0.115' +
    ')92:0.128' +
    ')99:0.148,' +
    '(' +
    '(' +
    '(Menangle_Pteropus_NSW_1997:0.076,Tioman_Bat_MY_2001:0.082)98:0.124,' +
    '(Tuhoko_Rousettus_CN_2010:0.138,Achimota_Eidolon_GH_2013:0.146)90:0.095' +
    ')97:0.152,' +
    '(' +
    '(Canine_Distemper_Dog_2019:0.064,Phocine_Distemper_Seal_2002:0.071)100:0.118,' +
    '(Measles_Human_Ref_1998:0.089,(Rinderpest_Cattle_1996:0.072,PPRV_Goat_2015:0.104)95:0.088)99:0.096' +
    ')100:0.175' +
    ')96:0.135' +
    ');';

  const rows: Array<[string, string, string, string, string, string]> = [
    ['Hendra_Horse_QLD_1994', 'Henipavirus', 'Equine', 'Australia', '99.4', '18.2'],
    ['Hendra_FlyingFox_NSW_2011', 'Henipavirus', 'Pteropid Bat', 'Australia', '98.9', '22.4'],
    ['Hendra_g2_GreyHeadedFF_2021', 'Henipavirus', 'Pteropid Bat', 'Australia', '84.2', '24.8'],
    ['Cedar_Virus_Pteropus_2012', 'Henipavirus', 'Pteropid Bat', 'Australia', '62.5', '27.1'],
    ['Nipah_MY_Swine_1999', 'Henipavirus', 'Swine', 'SE Asia', '79.1', '19.5'],
    ['Nipah_BD_Human_2014', 'Henipavirus', 'Human', 'South Asia', '78.4', '20.1'],
    ['Ghana_Bat_Henipa_2012', 'Henipavirus', 'Pteropid Bat', 'Africa', '58.3', 'NA'],
    ['Langya_Shrew_CN_2022', 'Parahenipavirus', 'Shrew', 'East Asia', '55.8', '25.6'],
    ['Mojiang_Rat_CN_2012', 'Parahenipavirus', 'Rodent', 'East Asia', '56.4', '28.9'],
    ['J_Virus_Mouse_QLD_1972', 'Jeilongvirus', 'Rodent', 'Australia', '68.7', '23.4'],
    ['Beilong_Rat_HK_2006', 'Jeilongvirus', 'Rodent', 'East Asia', '69.2', '26.2'],
    ['Tailam_Rat_HK_2011', 'Jeilongvirus', 'Rodent', 'East Asia', '66.1', 'NA'],
    ['NSW_Microbat_Jeilong_01', 'Jeilongvirus', 'Microbat', 'Australia', '61.8', '21.7'],
    ['NSW_Microbat_Jeilong_02', 'Jeilongvirus', 'Microbat', 'Australia', '62.3', '22.9'],
    ['WA_Rattus_Jeilong_2023', 'Jeilongvirus', 'Rodent', 'Australia', '64.5', '24.1'],
    ['NT_Melomys_Jeilong_2024', 'Jeilongvirus', 'Rodent', 'Australia', '63.9', '25.8'],
    ['TAS_Antechinus_Para_2024', 'Unclassified', 'Marsupial', 'Australia', '51.2', '29.5'],
    ['VIC_Possum_Para_2023', 'Unclassified', 'Marsupial', 'Australia', '52.6', '30.4'],
    ['Menangle_Pteropus_NSW_1997', 'Pararubulavirus', 'Pteropid Bat', 'Australia', '71.4', '23.0'],
    ['Tioman_Bat_MY_2001', 'Pararubulavirus', 'Pteropid Bat', 'SE Asia', '70.8', '25.1'],
    ['Tuhoko_Rousettus_CN_2010', 'Pararubulavirus', 'Pteropid Bat', 'East Asia', '64.2', 'NA'],
    ['Achimota_Eidolon_GH_2013', 'Pararubulavirus', 'Pteropid Bat', 'Africa', '61.5', '27.6'],
    ['Canine_Distemper_Dog_2019', 'Morbillivirus', 'Carnivore', 'Global', '76.3', '19.8'],
    ['Phocine_Distemper_Seal_2002', 'Morbillivirus', 'Marine', 'Europe', '75.9', '22.3'],
    ['Measles_Human_Ref_1998', 'Morbillivirus', 'Human', 'Global', '82.1', '17.4'],
    ['Rinderpest_Cattle_1996', 'Morbillivirus', 'Ruminant', 'Africa', '81.4', 'NA'],
    ['PPRV_Goat_2015', 'Morbillivirus', 'Ruminant', 'Africa', '74.2', '21.1'],
  ];

  const metadataText = [
    'taxon\tgenus\thost_order\tregion\taa_identity_pct\tct_value',
    ...rows.map((r) => r.join('\t')),
  ].join('\n');

  return {
    id: 'wildlife-paramyxo',
    name: 'Wildlife Paramyxovirus Discovery',
    shortLabel: 'Paramyxovirus',
    subtitle: '27-tip divergent wildlife paramyxoviruses across Australian bats, rodents, marsupials, and global genera',
    treeFormat: 'newick',
    treeText,
    metadataText,
    defaultLayout: 'rectangular',
    defaultPreset: 'double-column',
    defaultTracks: [
      { column: 'genus', visible: true, kind: 'categorical' },
      { column: 'host_order', visible: true, kind: 'categorical' },
      { column: 'aa_identity_pct', visible: true, kind: 'continuous', palette: 'Blues' },
    ],
    defaultColorBranchesBy: 'genus',
    openTemporal: false,
    openCladeInspector: true,
  };
}

function buildRecombViralDemo(): BuiltInDemoDataset {
  // 24-tip coronavirus recombination study with compact 6,000 bp aligned FASTA, GFF3 ORFs, and breakpoint TSV
  const rng = mulberry32(99006);
  const genomeLen = 6000;
  const bases = ['A', 'C', 'G', 'T'];
  const senseCodons = ['GCT', 'GCC', 'GAT', 'GAC', 'GAA', 'GAG', 'TTT', 'TTC', 'GGT', 'GGC', 'CAT', 'CAC', 'ATT', 'ATC', 'AAA', 'AAG', 'CTT', 'CTC', 'ATG', 'AAT', 'AAC', 'CCT', 'CCC', 'CAA', 'CAG', 'CGT', 'CGC', 'TCT', 'TCC', 'ACT', 'ACC', 'GTT', 'GTC', 'TGG', 'TAT', 'TAC'];

  const orfs: Array<[string, number, number, string]> = [
    ['ORF1a', 101, 1900, 'Replicase polyprotein 1a'],
    ['ORF1b', 1901, 3400, 'RNA-dependent RNA polymerase'],
    ['S', 3410, 4909, 'Surface spike glycoprotein'],
    ['E', 4931, 5110, 'Envelope protein'],
    ['M', 5126, 5485, 'Membrane protein'],
    ['N', 5501, 5950, 'Nucleocapsid phosphoprotein'],
  ];

  const codonTable: Readonly<Record<string, string>> = {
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

  const ref: string[] = Array.from({ length: genomeLen }, () => bases[Math.floor(rng() * 4)]!);
  for (const [, start, end] of orfs) {
    const nCodons = Math.floor((end - start + 1) / 3);
    ref.splice(start - 1, 3, 'A', 'T', 'G');
    for (let c = 1; c < nCodons - 1; c++) {
      const cod = senseCodons[Math.floor(rng() * senseCodons.length)]!;
      const p = start - 1 + c * 3;
      ref[p] = cod[0]!;
      ref[p + 1] = cod[1]!;
      ref[p + 2] = cod[2]!;
    }
    const stopP = start - 1 + (nCodons - 1) * 3;
    ref[stopP] = 'T';
    ref[stopP + 1] = 'A';
    ref[stopP + 2] = 'A';
  }

  const isSafeOrfBase = (seq: readonly string[], pos1: number, alt: string, requireNonsyn: boolean): boolean => {
    for (const [, start, end] of orfs) {
      if (pos1 < start || pos1 > end) continue;
      const nCodons = Math.floor((end - start + 1) / 3);
      const rel = pos1 - start;
      const cIdx = Math.floor(rel / 3);
      if (cIdx <= 0 || cIdx >= nCodons - 1) return false; // preserve start & terminal stop codons
      const cStart0 = start - 1 + cIdx * 3;
      const offset = rel % 3;
      const b0 = seq[cStart0]!;
      const b1 = seq[cStart0 + 1]!;
      const b2 = seq[cStart0 + 2]!;
      const origCodon = b0 + b1 + b2;
      const candCodon =
        (offset === 0 ? alt : b0) +
        (offset === 1 ? alt : b1) +
        (offset === 2 ? alt : b2);
      const origAa = codonTable[origCodon];
      const candAa = codonTable[candCodon];
      if (!origAa || !candAa || candAa === '*') return false;
      if (requireNonsyn && candAa === origAa) return false;
    }
    return true;
  };

  // Pick a non-stop mutation near targetPos1 (adjusting within the codon if needed to avoid stops)
  const pickSafeMutation = (
    seq: readonly string[],
    targetPos1: number,
    step: number,
    requireNonsyn: boolean
  ): { pos1: number; alt: string } | null => {
    const candidatePositions = [targetPos1, targetPos1 + 1, targetPos1 - 1, targetPos1 + 2, targetPos1 - 2];
    for (const pos1 of candidatePositions) {
      if (pos1 < 1 || pos1 > genomeLen) continue;
      const orig = seq[pos1 - 1]!;
      const idx = bases.indexOf(orig);
      if (idx < 0) continue;
      for (let s = 0; s < 3; s++) {
        const alt = bases[(idx + ((step + s - 1) % 3) + 1) % 4]!;
        if (alt === orig) continue;
        if (isSafeOrfBase(seq, pos1, alt, requireNonsyn)) {
          return { pos1, alt };
        }
      }
    }
    return null;
  };

  // Clade-defining non-synonymous codon-1/2 mutations (guaranteed non-stop)
  const cladeAMuts: Record<number, string> = {};
  const cladeBMuts: Record<number, string> = {};
  const cladeCMuts: Record<number, string> = {};
  for (const p of [251, 581, 1022, 1490, 2120, 2642, 3101, 3620, 4010, 4490, 5210, 5690]) {
    const m = pickSafeMutation(ref, p, 1, true);
    if (m) cladeAMuts[m.pos1] = m.alt;
  }
  for (const p of [341, 710, 1205, 1730, 2300, 2891, 3530, 3890, 4340, 4712, 5300, 5780]) {
    const m = pickSafeMutation(ref, p, 2, true);
    if (m) cladeBMuts[m.pos1] = m.alt;
  }
  for (const p of [422, 890, 1340, 1811, 2450, 2981, 3560, 3770, 3980, 4190, 4412, 4622, 4811, 5390, 5840]) {
    const m = pickSafeMutation(ref, p, 3, true);
    if (m) cladeCMuts[m.pos1] = m.alt;
  }
  // Convergent homoplasies shared independently by Clade A and Clade C (guaranteed non-stop)
  for (const p of [2510, 4121, 5612]) {
    const m = pickSafeMutation(ref, p, 1, true);
    if (m) {
      cladeAMuts[m.pos1] = m.alt;
      cladeCMuts[m.pos1] = m.alt;
    }
  }

  const recombPrivate1 = pickSafeMutation(ref, 5011, 2, true);
  const recombPrivate2 = pickSafeMutation(ref, 5421, 1, true);

  const clades: Array<{ name: string; host: string; region: string; muts: Record<number, string> }> = [
    { name: 'Clade_A', host: 'Human', region: 'NSW', muts: cladeAMuts },
    { name: 'Recomb_X', host: 'Human', region: 'VIC', muts: {} },
    { name: 'Clade_B', host: 'Bat', region: 'QLD', muts: cladeBMuts },
    { name: 'Clade_C', host: 'Swine', region: 'WA', muts: cladeCMuts },
  ];

  const tips: string[] = [];
  const fastaLines: string[] = [];
  const metaLines: string[] = ['taxon\tclade\thost\tregion\trecombinant'];

  const cladeStrings: string[] = [];
  for (let c = 0; c < clades.length; c++) {
    const cd = clades[c]!;
    const names: string[] = [];
    for (let j = 0; j < 6; j++) {
      const nm = `CoV_${cd.name}_0${j + 1}`;
      names.push(nm);
      tips.push(nm);

      const seq = [...ref];
      if (cd.name === 'Recomb_X') {
        for (const [k, v] of Object.entries(cladeAMuts)) {
          const pos = Number(k);
          if (pos < 3410 || pos > 4909) seq[pos - 1] = v;
        }
        // Recombinant Spike block acquired from Clade_C (3410..4909)
        for (const [k, v] of Object.entries(cladeCMuts)) {
          const pos = Number(k);
          if (pos >= 3410 && pos <= 4909) seq[pos - 1] = v;
        }
        // Private Recomb_X synapomorphies (guaranteed non-stop)
        if (recombPrivate1) seq[recombPrivate1.pos1 - 1] = recombPrivate1.alt;
        if (recombPrivate2) seq[recombPrivate2.pos1 - 1] = recombPrivate2.alt;
      } else {
        for (const [k, v] of Object.entries(cd.muts)) {
          seq[Number(k) - 1] = v;
        }
      }
      // 2 private tip SNPs (checked against current seq to prevent premature stops) + 1 IUPAC ambiguity
      for (let p = 0; p < 2; p++) {
        for (let attempt = 0; attempt < 25; attempt++) {
          const pos1 = 151 + Math.floor(rng() * 5700);
          const m = pickSafeMutation(seq, pos1, 1, false);
          if (m) {
            seq[m.pos1 - 1] = m.alt;
            break;
          }
        }
      }
      if (j === 2) seq[600 + c * 40] = 'R';
      if (j === 4) seq[1100 + c * 40] = '-';

      fastaLines.push(`>${nm}`, seq.join(''));
      metaLines.push(`${nm}\t${cd.name}\t${cd.host}\t${cd.region}\t${cd.name === 'Recomb_X' ? 'yes' : 'no'}`);
    }

    const left = `((${names[0]}:0.0004,${names[1]}:0.0005)92:0.0003,${names[2]}:0.0006)96:0.0004`;
    const right = `((${names[3]}:0.0005,${names[4]}:0.0004)89:0.0003,${names[5]}:0.0007)94:0.0005`;
    cladeStrings.push(`(${left},${right})99:0.0014`);
  }

  const treeText = `((${cladeStrings[0]},${cladeStrings[1]})97:0.0011,(${cladeStrings[2]},${cladeStrings[3]})99:0.0013);`;
  const gff3Text = [
    '##gff-version 3',
    `##sequence-region VPHY_DEMO_6KB 1 ${genomeLen}`,
    ...orfs.map(([name, start, end, prod]) => `VPHY_DEMO_6KB\tviralphy\tCDS\t${start}\t${end}\t.\t+\t0\tID=${name};Name=${name};product=${prod}`),
  ].join('\n');

  const recombinationText = [
    'id\tstart\tend\tmajor_parent\tminor_parent\trecombinant\tpvalue\tmethod\tlabel',
    'REC_SPIKE\t3410\t4909\tClade_A\tClade_C\tRecomb_X\t2.4e-16\tRDP5/3SEQ\tSpike glycoprotein swap (Clade_A x Clade_C)',
  ].join('\n');

  return {
    id: 'recomb-viral',
    name: 'Recombinant Viral Genome (FASTA + ORFs)',
    shortLabel: 'Recombinant Genome',
    subtitle: '24-tip phylogeny + 6 kb aligned viral FASTA + GFF3 ORFs + Spike recombination breakpoint + Fitch AA mutations',
    treeFormat: 'newick',
    treeText,
    metadataText: metaLines.join('\n'),
    fastaText: fastaLines.join('\n'),
    gff3Text,
    recombinationText,
    defaultLayout: 'rectangular',
    defaultPreset: 'a4-landscape',
    defaultTracks: [
      { column: 'clade', visible: true, kind: 'categorical' },
      { column: 'host', visible: true, kind: 'categorical' },
      { column: 'recombinant', visible: true, kind: 'categorical' },
    ],
    defaultColorBranchesBy: 'clade',
    openTemporal: false,
    openCladeInspector: true,
  };
}

let cachedDemos: readonly BuiltInDemoDataset[] | null = null;

export function getBuiltInDemos(): readonly BuiltInDemoDataset[] {
  if (!cachedDemos) {
    cachedDemos = [
      buildOutbreakBeastDemo(),
      buildWildlifeParamyxoDemo(),
      buildRecombViralDemo(),
    ];
  }
  return cachedDemos;
}
