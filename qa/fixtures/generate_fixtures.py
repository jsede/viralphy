#!/usr/bin/env python3
"""
Deterministic viral phylogenetics torture-test fixture generator for viralphy QA.

Generates four reproducible datasets under qa/fixtures/generated/:
  1. beast_mcc_80.nexus (+ beast_mcc_80.tsv)
  2. outbreak_5000.nwk + outbreak_5000.tsv
  3. polytomy_edge.nwk
  4. recomb_viral_30kb/ (tree.nwk, alignment.fasta, genome.gff3, recombination.tsv, metadata.tsv)

Uses strictly seeded Python PRNG (random.Random) and deterministic dates/ordering so
identical SHA-256 digests are produced on every run.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import math
import os
import random
from pathlib import Path
from typing import Dict, List, Optional, Tuple

OUT_DIR = Path(__file__).resolve().parent / "generated"

CODON_TABLE = {
    "TTT": "F", "TTC": "F", "TTA": "L", "TTG": "L",
    "TCT": "S", "TCC": "S", "TCA": "S", "TCG": "S",
    "TAT": "Y", "TAC": "Y", "TAA": "*", "TAG": "*",
    "TGT": "C", "TGC": "C", "TGA": "*", "TGG": "W",
    "CTT": "L", "CTC": "L", "CTA": "L", "CTG": "L",
    "CCT": "P", "CCC": "P", "CCA": "P", "CCG": "P",
    "CAT": "H", "CAC": "H", "CAA": "Q", "CAG": "Q",
    "CGT": "R", "CGC": "R", "CGA": "R", "CGG": "R",
    "ATT": "I", "ATC": "I", "ATA": "I", "ATG": "M",
    "ACT": "T", "ACC": "T", "ACA": "T", "ACG": "T",
    "AAT": "N", "AAC": "N", "AAA": "K", "AAG": "K",
    "AGT": "S", "AGC": "S", "AGA": "R", "AGG": "R",
    "GTT": "V", "GTC": "V", "GTA": "V", "GTG": "V",
    "GCT": "A", "GCC": "A", "GCA": "A", "GCG": "A",
    "GAT": "D", "GAC": "D", "GAA": "E", "GAG": "E",
    "GGT": "G", "GGC": "G", "GGA": "G", "GGG": "G",
}

SENSE_CODONS = [c for c, aa in CODON_TABLE.items() if aa != "*"]


def decimal_to_iso(dec_year: float) -> str:
    year = int(math.floor(dec_year))
    is_leap = (year % 4 == 0 and year % 100 != 0) or (year % 400 == 0)
    days_in_year = 366 if is_leap else 365
    day_offset = int(round((dec_year - year) * days_in_year))
    day_offset = max(0, min(days_in_year - 1, day_offset))
    d = dt.date(year, 1, 1) + dt.timedelta(days=day_offset)
    return d.isoformat()


def generate_beast_mcc_80() -> None:
    """80-tip BEAST MCC time-tree with [&posterior, height_95%_HPD, host], 10% missing dates, 3 clock outliers."""
    rng = random.Random(20260101)
    n_tips = 80
    hosts = ["Human", "Bat", "Swine", "Avian", "Camelid"]
    regions = ["Sydney", "Melbourne", "Brisbane", "Perth", "Auckland"]

    # Build a heterochronous coalescent-like binary tree with sampling times in [2021.1, 2024.9]
    max_date = 2024.90
    missing_date_indices = set(sorted(rng.sample(range(n_tips), 8)))  # exact 10% missing
    outlier_indices = {7, 34, 62}  # 3 clock-rate outliers (none in missing set if adjusted)
    missing_date_indices -= outlier_indices
    while len(missing_date_indices) < 8:
        cand = rng.randrange(n_tips)
        if cand not in outlier_indices:
            missing_date_indices.add(cand)

    class Node:
        def __init__(self, node_id: int, time: float, name: str = "", host: str = "Human", region: str = "Sydney"):
            self.id = node_id
            self.time = time  # calendar year
            self.name = name
            self.host = host
            self.region = region
            self.children: List[Node] = []
            self.posterior: float = 1.0
            self.hpd_lo: float = 0.0
            self.hpd_hi: float = 0.0
            self.rate: float = 0.0011
            self.branch_length: float = 0.0
            self.has_date: bool = True
            self.date_str: str = ""
            self.is_outlier: bool = False

    # Create 4 major host-associated clades with realistic sampling times
    active: List[Node] = []
    tips: List[Node] = []
    for i in range(n_tips):
        clade = i // 20
        host = hosts[clade % len(hosts)] if rng.random() < 0.82 else rng.choice(hosts)
        region = regions[(clade + (i % 2)) % len(regions)]
        # Sampling times spread across 2021.2 - 2024.9, slightly staggered by clade
        t = 2021.3 + 0.55 * clade + rng.uniform(0.0, 1.95)
        t = min(max_date, round(t, 4))
        has_date = i not in missing_date_indices
        if i == n_tips - 1:
            t = max_date
            has_date = True
        iso = decimal_to_iso(t)
        if has_date:
            # Mix YYYY-MM-DD, YYYY-MM, and YYYY formats for parser robustness
            if i % 15 == 0:
                date_token = iso[:7]
            elif i % 23 == 0:
                date_token = iso[:4]
            else:
                date_token = iso
            tip_name = f"VPHY_MCC_{i+1:03d}|{host}|{region}|{date_token}"
        else:
            date_token = ""
            tip_name = f"VPHY_MCC_{i+1:03d}|{host}|{region}|UNDATED"
        node = Node(i + 1, t, tip_name, host, region)
        node.has_date = has_date
        node.date_str = date_token
        node.is_outlier = i in outlier_indices
        active.append(node)
        tips.append(node)

    # Bottom-up coalescent clustering biased within clade to form clear structure
    next_id = n_tips + 1
    def coalesce_group(group: List[Node], floor_offset: float) -> Node:
        nonlocal next_id
        pool = list(group)
        while len(pool) > 1:
            pool.sort(key=lambda nd: nd.time, reverse=True)
            # Pick two nodes with relatively recent times
            idx1 = 0
            idx2 = rng.randint(1, min(4, len(pool) - 1))
            a = pool.pop(idx2)
            b = pool.pop(idx1)
            coal_time = min(a.time, b.time) - rng.uniform(0.08, 0.35)
            parent_host = a.host if rng.random() < 0.5 else b.host
            p = Node(next_id, coal_time, "", parent_host, a.region)
            next_id += 1
            p.children = [a, b]
            p.posterior = round(min(1.0, max(0.45, rng.gauss(0.91, 0.14))), 4)
            if rng.random() < 0.45:
                p.posterior = 1.0
            p.rate = round(rng.uniform(0.00085, 0.00145), 6)
            pool.append(p)
        return pool[0]

    clade_roots = []
    for c in range(4):
        clade_roots.append(coalesce_group(active[c * 20 : (c + 1) * 20], 0.2))

    # Join the 4 clade roots into the final root
    while len(clade_roots) > 1:
        a = clade_roots.pop(0)
        b = clade_roots.pop(0)
        coal_time = min(a.time, b.time) - rng.uniform(0.35, 0.75)
        p = Node(next_id, coal_time, "", a.host, a.region)
        next_id += 1
        p.children = [a, b]
        p.posterior = round(rng.uniform(0.88, 1.0), 4)
        p.rate = round(rng.uniform(0.00095, 0.00125), 6)
        clade_roots.append(p)

    root = clade_roots[0]

    # Assign branch lengths (in years) + HPD intervals + inject 3 clock-rate outliers
    def assign_metrics(nd: Node, parent: Optional[Node]) -> None:
        height = max(0.0, max_date - nd.time)
        if nd.children:
            span = max(0.12, height * rng.uniform(0.08, 0.22))
            nd.hpd_lo = round(max(0.0, height - span * 0.48), 5)
            nd.hpd_hi = round(height + span * 0.52, 5)
        if parent is not None:
            bl = max(0.02, nd.time - parent.time)
            # Inject strong clock-rate outliers on the 3 designated tips
            if nd.is_outlier:
                if nd.id == 8:
                    bl += 2.35  # fast-evolving / hypermutated outlier
                    nd.rate = 0.0049
                elif nd.id == 35:
                    bl += 1.95
                    nd.rate = 0.0042
                else:
                    bl += 2.15
                    nd.rate = 0.0046
            nd.branch_length = round(bl, 6)
        for ch in nd.children:
            assign_metrics(ch, nd)

    assign_metrics(root, None)

    # Serialize NEXUS with Translate block and [&...] BEAST annotations
    def to_nexus_str(nd: Node, is_root: bool = False) -> str:
        height = round(max(0.0, max_date - nd.time), 5)
        if not nd.children:
            annot = f'[&host="{nd.host}",location="{nd.region}",rate={nd.rate:.6f},height={height:.5f}]'
            return f"{nd.id}{annot}:{nd.branch_length:.6f}"
        inner = ",".join(to_nexus_str(ch, False) for ch in nd.children)
        annot = (
            f'[&posterior={nd.posterior:.4f},height={height:.5f},'
            f'height_median={height:.5f},height_95%_HPD={{{nd.hpd_lo:.5f},{nd.hpd_hi:.5f}}},'
            f'rate={nd.rate:.6f},host="{nd.host}"]'
        )
        if is_root:
            return f"({inner}){annot}"
        return f"({inner}){annot}:{nd.branch_length:.6f}"

    lines = [
        "#NEXUS",
        "Begin taxa;",
        f"\tDimensions ntax={n_tips};",
        "\tTaxlabels",
    ]
    for t in tips:
        lines.append(f"\t\t'{t.name}'")
    lines.extend([
        "\t\t;",
        "End;",
        "",
        "Begin trees;",
        "\tTranslate",
    ])
    for idx, t in enumerate(tips):
        sep = "," if idx < len(tips) - 1 else ""
        lines.append(f"\t\t{t.id} '{t.name}'{sep}")
    lines.extend([
        "\t\t;",
        f"tree TREE1 = [&R] {to_nexus_str(root, True)};",
        "End;",
        "",
    ])

    (OUT_DIR / "beast_mcc_80.nexus").write_text("\n".join(lines), encoding="utf-8")

    # Companion TSV for beast_mcc_80
    tsv_lines = ["taxon\thost\tlocation\tdate\tct_value\tclock_outlier"]
    for t in tips:
        ct = round(rng.uniform(16.5, 34.0), 1) if rng.random() > 0.08 else "NA"
        date_val = t.date_str if t.has_date else "NA"
        tsv_lines.append(f"{t.name}\t{t.host}\t{t.region}\t{date_val}\t{ct}\t{'yes' if t.is_outlier else 'no'}")
    (OUT_DIR / "beast_mcc_80.tsv").write_text("\n".join(tsv_lines) + "\n", encoding="utf-8")


def generate_outbreak_5000() -> None:
    """5,000-tip deeply ladderized tree with 70-char GISAID names + 6 metadata columns (3 cat, 3 cont w/ NA)."""
    rng = random.Random(202605000)
    n_tips = 5000
    lineages = ["BA.2.86", "JN.1.1", "KP.2.3", "KP.3.1.1", "XEC.2"]
    regions = ["NSW", "VIC", "QLD", "WA", "SA", "TAS"]
    settings = ["Community", "Hospital", "AgedCare", "Wastewater", "Traveler"]

    # Build 70-char GISAID-style tip names
    tip_names: List[str] = []
    meta_rows: List[str] = ["strain\tlineage\tregion\thost_setting\tct_value\tdivergence\tcoverage_pct"]

    start_date = dt.date(2023, 6, 1)
    for i in range(n_tips):
        lin_idx = min(len(lineages) - 1, int((i / n_tips) * len(lineages)))
        if rng.random() < 0.08:
            lin_idx = rng.randrange(len(lineages))
        lin = lineages[lin_idx]
        reg = regions[(i // 13 + rng.randrange(2)) % len(regions)]
        setting = settings[rng.randrange(len(settings))]
        sample_date = start_date + dt.timedelta(days=int((i / n_tips) * 480 + rng.randint(0, 18)))
        iso = sample_date.isoformat()
        # Construct deterministic ~70-char GISAID-style identifier
        # e.g. hCoV-19/Australia/NSW-ICPMR-00001/2024|EPI_ISL_19000001|2024-03-15 (len 66-70)
        lab_code = f"{reg}-ICPMR-S{i+1:05d}"
        name = f"hCoV-19/Australia/{lab_code}/{sample_date.year}|EPI_ISL_{19000001 + i}|{iso}"
        # Pad lab code slightly to hit exact 70 chars
        if len(name) < 70:
            pad = "X" * (70 - len(name))
            name = f"hCoV-19/Australia/{lab_code}{pad}/{sample_date.year}|EPI_ISL_{19000001 + i}|{iso}"
        tip_names.append(name)

        ct_val = "NA" if rng.random() < 0.08 else f"{rng.uniform(14.2, 36.8):.1f}"
        div_val = "NA" if rng.random() < 0.05 else f"{0.0004 + (i / n_tips) * 0.0085 + rng.uniform(0, 0.0012):.5f}"
        cov_val = "NA" if rng.random() < 0.07 else f"{rng.uniform(86.5, 99.9):.2f}"
        meta_rows.append(f"{name}\t{lin}\t{reg}\t{setting}\t{ct_val}\t{div_val}\t{cov_val}")

    # Build a deeply ladderized tree iteratively (no recursion limit issues in Python)
    # Structure: 50 ladderized backbone waves, each attaching a pectinate sub-clade of 100 tips.
    def build_pectinate_clade(names: List[str]) -> str:
        # Deeply ladderized chain with occasional balanced cherry
        expr = f"{names[0]}:{rng.uniform(0.0001, 0.0009):.6f}"
        i = 1
        while i < len(names):
            bl_tip = rng.uniform(0.00008, 0.00085)
            bl_int = rng.uniform(0.00005, 0.00045)
            sup = rng.randint(68, 100)
            if i + 1 < len(names) and rng.random() < 0.25:
                bl_tip2 = rng.uniform(0.00008, 0.00085)
                cherry = f"({names[i]}:{bl_tip:.6f},{names[i+1]}:{bl_tip2:.6f}){rng.randint(75, 100)}:{bl_int:.6f}"
                expr = f"({expr},{cherry}){sup}:{bl_int:.6f}"
                i += 2
            else:
                expr = f"({expr},{names[i]}:{bl_tip:.6f}){sup}:{bl_int:.6f}"
                i += 1
        return expr

    chunk_size = 100
    clades = [build_pectinate_clade(tip_names[k : k + chunk_size]) for k in range(0, n_tips, chunk_size)]
    # Combine the 50 clades into a deeply ladderized outbreak backbone
    tree_expr = clades[0]
    for idx in range(1, len(clades)):
        bl_backbone = rng.uniform(0.00015, 0.00065)
        sup = rng.randint(80, 100)
        tree_expr = f"({tree_expr},{clades[idx]}){sup}:{bl_backbone:.6f}"

    (OUT_DIR / "outbreak_5000.nwk").write_text(tree_expr + ";\n", encoding="utf-8")
    (OUT_DIR / "outbreak_5000.tsv").write_text("\n".join(meta_rows) + "\n", encoding="utf-8")


def generate_polytomy_edge() -> None:
    """Hard polytomies, zero-length branches, negative branch lengths, special characters in quoted labels."""
    newick = (
        "("
        "("
        "'Virus_A (strain #1) [2024/01]':0.0,"
        "'Bat: CoV/HKU-4; isolate \"beta\"':0.00000,"
        "'Sample, with: commas & (parens)':-0.0042,"
        "'It''s a single-quoted tip':0.0125,"
        "'São_Paulo/01/2024 | clade-α':0.0081"
        ")98:0.015,"
        "("
        "'Zero_Branch_1':0,"
        "'Zero_Branch_2':0.0,"
        "'Negative_NJ_Leaf':-0.0118,"
        "'Tip with   multiple spaces':0.0064"
        ")72:0.0,"
        "("
        "'Poly7_1':0.0031,"
        "'Poly7_2':0.0045,"
        "'Poly7_3':0.0,"
        "'Poly7_4':-0.0015,"
        "'Poly7_5':0.0092,"
        "'Poly7_6':0.0028,"
        "'Poly7_7':0.0077"
        ")100:-0.0020,"
        "'Outgroup_Ref/2019 (root_check)':0.0310"
        ");\n"
    )
    (OUT_DIR / "polytomy_edge.nwk").write_text(newick, encoding="utf-8")


def generate_recomb_viral_30kb() -> None:
    """40-tip tree + 30 kb aligned viral FASTA (frameshift gaps, IUPAC N/R/Y, clade SNPs/AAs, homoplasies) + GFF3 + recomb TSV."""
    rng = random.Random(202630000)
    sub = OUT_DIR / "recomb_viral_30kb"
    sub.mkdir(parents=True, exist_ok=True)

    genome_len = 30000
    # Coronavirus-like 30 kb ORF architecture (1-based inclusive, lengths divisible by 3)
    orfs: List[Tuple[str, str, int, int, str]] = [
        ("ORF1a", "ORF1a", 266, 13483, "pp1a polyprotein"),
        ("ORF1b", "ORF1b", 13468, 21555, "RNA-dependent RNA polymerase polyprotein"),
        ("S", "S", 21563, 25384, "Surface spike glycoprotein"),
        ("ORF3a", "ORF3a", 25393, 26220, "ORF3a viroporin protein"),
        ("E", "E", 26245, 26472, "Envelope protein"),
        ("M", "M", 26523, 27191, "Membrane glycoprotein"),
        ("ORF6", "ORF6", 27202, 27387, "ORF6 accessory protein"),
        ("ORF7a", "ORF7a", 27394, 27759, "ORF7a accessory protein"),
        ("ORF8", "ORF8", 27894, 28259, "ORF8 accessory protein"),
        ("N", "N", 28274, 29533, "Nucleocapsid phosphoprotein"),
        ("ORF10", "ORF10", 29558, 29674, "ORF10 protein"),
    ]

    # Construct a realistic 30 kb reference genome with valid ATG start & TAA stop codons on every ORF
    bases = ["A", "C", "G", "T"]
    ref = [rng.choice(bases) for _ in range(genome_len)]
    for _, _, start, end, _ in orfs:
        s0 = start - 1
        e0 = end  # exclusive
        length = e0 - s0
        n_codons = length // 3
        ref[s0 : s0 + 3] = list("ATG")
        for c_idx in range(1, n_codons - 1):
            cod = rng.choice(SENSE_CODONS)
            p = s0 + c_idx * 3
            ref[p : p + 3] = list(cod)
        ref[s0 + (n_codons - 1) * 3 : s0 + n_codons * 3] = list("TAA")

    def pick_diff_base(orig: str) -> str:
        opts = [b for b in bases if b != orig]
        return rng.choice(opts)

    def is_safe_orf_mutation(seq: List[str], pos1: int, alt: str) -> bool:
        """Return True iff mutating 1-based pos1 to alt preserves start/terminal stops and never creates an internal stop codon."""
        for _, _, start, end, _ in orfs:
            if pos1 < start or pos1 > end:
                continue
            n_codons = (end - start + 1) // 3
            rel = pos1 - start
            c_idx = rel // 3
            if c_idx <= 0 or c_idx >= n_codons - 1:
                return False
            c_start0 = (start - 1) + c_idx * 3
            offset = rel % 3
            orig_cod = "".join(seq[c_start0 : c_start0 + 3])
            if len(orig_cod) != 3 or any(ch not in bases for ch in orig_cod):
                return False
            cand_cod = orig_cod[:offset] + alt + orig_cod[offset + 1 :]
            if CODON_TABLE.get(cand_cod) == "*":
                return False
        return True

    def pick_safe_diff_base(seq: List[str], pos1: int) -> Optional[str]:
        orig = seq[pos1 - 1]
        if orig not in bases:
            return None
        opts = [b for b in bases if b != orig and is_safe_orf_mutation(seq, pos1, b)]
        return rng.choice(opts) if opts else None

    def make_nonsyn_mutation(orf_start_1: int, codon_1: int, seq: List[str]) -> Tuple[int, str]:
        """Choose a codon mutation guaranteed to change amino acid without creating a stop codon in any overlapping ORF."""
        p0 = (orf_start_1 - 1) + (codon_1 - 1) * 3
        orig_codon = "".join(seq[p0 : p0 + 3])
        orig_aa = CODON_TABLE.get(orig_codon, "X")
        for offset in (0, 1, 2):
            pos1 = p0 + offset + 1
            for alt in bases:
                if alt == orig_codon[offset]:
                    continue
                cand = orig_codon[:offset] + alt + orig_codon[offset + 1 :]
                cand_aa = CODON_TABLE[cand]
                if cand_aa != orig_aa and cand_aa != "*" and is_safe_orf_mutation(seq, pos1, alt):
                    return (pos1, alt)  # 1-based site
        safe = pick_safe_diff_base(seq, p0 + 1)
        return (p0 + 1, safe if safe is not None else pick_diff_base(seq[p0]))

    # Define deterministic clade-defining synapomorphies (1-based site -> alt base)
    # 4 clades of 10 tips each: Clade_A (0..9), Clade_B (10..19), Clade_C (20..29), Recomb_R (30..39)
    clade_a_muts: Dict[int, str] = {}
    clade_b_muts: Dict[int, str] = {}
    clade_c_muts: Dict[int, str] = {}
    recomb_own_muts: Dict[int, str] = {}

    # Seed key ORF nonsynonymous mutations for each clade
    for c_idx in [120, 450, 980, 1650, 2400, 3100]:
        site, alt = make_nonsyn_mutation(266, c_idx, ref)  # ORF1a
        clade_a_muts[site] = alt
    for c_idx in [80, 314, 720, 1150, 1800]:
        site, alt = make_nonsyn_mutation(13468, c_idx, ref)  # ORF1b
        clade_a_muts[site] = alt
    for c_idx in [65, 240, 484, 614, 950]:
        site, alt = make_nonsyn_mutation(21563, c_idx, ref)  # S
        clade_a_muts[site] = alt
    for c_idx in [50, 203, 340]:
        site, alt = make_nonsyn_mutation(28274, c_idx, ref)  # N
        clade_a_muts[site] = alt

    # Clade B mutations
    for c_idx in [200, 610, 1200, 2100, 3400]:
        site, alt = make_nonsyn_mutation(266, c_idx, ref)
        clade_b_muts[site] = alt
    for c_idx in [150, 520, 990, 1600]:
        site, alt = make_nonsyn_mutation(13468, c_idx, ref)
        clade_b_muts[site] = alt
    for c_idx in [142, 346, 501, 681, 1100]:
        site, alt = make_nonsyn_mutation(21563, c_idx, ref)
        clade_b_muts[site] = alt
    for c_idx in [30, 180, 290]:
        site, alt = make_nonsyn_mutation(28274, c_idx, ref)
        clade_b_muts[site] = alt

    # Clade C mutations (including Spike donor mutations that appear in Recomb_R!)
    for c_idx in [310, 820, 1500, 2700, 3800]:
        site, alt = make_nonsyn_mutation(266, c_idx, ref)
        clade_c_muts[site] = alt
    for c_idx in [220, 610, 1080, 1950]:
        site, alt = make_nonsyn_mutation(13468, c_idx, ref)
        clade_c_muts[site] = alt
    for c_idx in [95, 339, 417, 452, 478, 655, 764, 981]:
        site, alt = make_nonsyn_mutation(21563, c_idx, ref)
        clade_c_muts[site] = alt
    for c_idx in [13, 199, 377]:
        site, alt = make_nonsyn_mutation(28274, c_idx, ref)
        clade_c_muts[site] = alt

    # Recomb_R private mutations outside Spike
    for c_idx in [110, 500]:
        site, alt = make_nonsyn_mutation(25393, c_idx if c_idx < 250 else 180, ref)  # ORF3a
        recomb_own_muts[site] = alt
    for c_idx in [40, 150]:
        site, alt = make_nonsyn_mutation(26523, c_idx, ref)  # M
        recomb_own_muts[site] = alt

    # 3 deliberate HOMOPLASIES shared independently by Clade A and Clade C (convergent evolution!)
    homoplasy_sites: List[Tuple[int, str]] = []
    for orf_start, codon_idx in [(21563, 493), (13468, 660), (28274, 235)]:
        site, alt = make_nonsyn_mutation(orf_start, codon_idx, ref)
        homoplasy_sites.append((site, alt))
        clade_a_muts[site] = alt
        clade_c_muts[site] = alt

    # Build 40 tips: 10 per clade, with sub-clade mutations and private tip SNPs
    clade_defs = [
        ("Clade_A", "Human", "Sydney", clade_a_muts),
        ("Clade_B", "Bat", "Cairns", clade_b_muts),
        ("Clade_C", "Swine", "Brisbane", clade_c_muts),
        ("Recomb_R", "Human", "Melbourne", {}),
    ]

    tip_names: List[str] = []
    tip_seqs: Dict[str, List[str]] = {}
    meta_lines = ["taxon\tclade\thost\tlocation\tdate\trecombinant"]

    for c_idx, (clade_name, host, loc, base_muts) in enumerate(clade_defs):
        # Build clade consensus sequence first so sub-clade mutations never combine into a stop codon
        clade_seq = list(ref)
        if clade_name == "Recomb_R":
            for s, alt in clade_a_muts.items():
                if s < 21551 or s > 25400:
                    clade_seq[s - 1] = alt
            for s, alt in clade_c_muts.items():
                if 21551 <= s <= 25400:
                    clade_seq[s - 1] = alt
            for s, alt in recomb_own_muts.items():
                clade_seq[s - 1] = alt
        else:
            for s, alt in base_muts.items():
                clade_seq[s - 1] = alt

        # Sub-clade mutations on half of each clade (tips 5..9), guaranteed non-stop
        sub_muts: Dict[int, str] = {}
        sub_seq = list(clade_seq)
        for _ in range(3):
            for _attempt in range(40):
                pos = rng.randint(400, 29400)
                if pos in sub_muts:
                    continue
                alt = pick_safe_diff_base(sub_seq, pos)
                if alt is not None:
                    sub_muts[pos] = alt
                    sub_seq[pos - 1] = alt
                    break

        for j in range(10):
            tip_num = c_idx * 10 + j + 1
            sample_date = dt.date(2024, 1, 10) + dt.timedelta(days=c_idx * 25 + j * 9)
            tname = f"CoV30K_{clade_name}_{j+1:02d}|{sample_date.isoformat()}"
            tip_names.append(tname)

            seq = list(clade_seq)
            if j >= 5:
                for s, alt in sub_muts.items():
                    seq[s - 1] = alt

            # Add 2-4 private tip mutations (guaranteed non-stop in any overlapping ORF)
            for _ in range(rng.randint(2, 4)):
                for _attempt in range(40):
                    pos = rng.randint(300, 29600)
                    alt = pick_safe_diff_base(seq, pos)
                    if alt is not None:
                        seq[pos - 1] = alt
                        break

            # Inject IUPAC ambiguities (N, R, Y, W, S, K, M)
            iupac_chars = ["N", "R", "Y", "W", "S", "K", "M"]
            for _ in range(8):
                pos = rng.randint(500, 29000)
                seq[pos - 1] = rng.choice(iupac_chars)

            # Inject frameshift gaps (1-nt, 2-nt, 4-nt) on selected tips
            if j in (2, 7):
                gap_start = 1000 + tip_num * 37
                gap_len = 1 if j == 2 else 2
                for g in range(gap_len):
                    seq[gap_start + g] = "-"
            if c_idx == 3 and j == 4:
                # 4-nt frameshift gap in ORF3a
                for g in range(4):
                    seq[25600 + g] = "-"

            tip_seqs[tname] = seq
            is_rec = "yes" if clade_name == "Recomb_R" else "no"
            meta_lines.append(f"{tname}\t{clade_name}\t{host}\t{loc}\t{sample_date.isoformat()}\t{is_rec}")

    # Build 40-tip Newick tree reflecting the 4 clades (Recomb_R nests near Clade_A on whole genome)
    def build_clade_nwk(names: List[str], rng_local: random.Random) -> str:
        # Split into 2 sub-clades (0..4 and 5..9) to match sub_muts!
        def chain(items: List[str]) -> str:
            cur = f"{items[0]}:{rng_local.uniform(0.00015, 0.00045):.6f}"
            for nm in items[1:]:
                cur = f"({cur},{nm}:{rng_local.uniform(0.00015, 0.00045):.6f}){rng_local.randint(78, 99)}:{rng_local.uniform(0.00008, 0.00025):.6f}"
            return cur

        left = chain(names[:5])
        right = chain(names[5:])
        return f"({left},{right}){rng_local.randint(92, 100)}:{rng_local.uniform(0.0008, 0.0014):.6f}"

    clade_nwks = [build_clade_nwk(tip_names[c * 10 : (c + 1) * 10], rng) for c in range(4)]
    # ((Clade_A, Recomb_R), (Clade_B, Clade_C))
    full_nwk = (
        f"(({clade_nwks[0]},{clade_nwks[3]})96:0.000900,"
        f"({clade_nwks[1]},{clade_nwks[2]})99:0.001100);\n"
    )
    (sub / "tree.nwk").write_text(full_nwk, encoding="utf-8")

    # Write 30 kb aligned FASTA (80-char wrapped)
    fasta_chunks: List[str] = []
    for tname in tip_names:
        fasta_chunks.append(f">{tname}")
        seq_str = "".join(tip_seqs[tname])
        for k in range(0, len(seq_str), 80):
            fasta_chunks.append(seq_str[k : k + 80])
    (sub / "alignment.fasta").write_text("\n".join(fasta_chunks) + "\n", encoding="utf-8")

    # Write GFF3 ORF map
    gff_lines = [
        "##gff-version 3",
        f"##sequence-region VPHY_COV30K 1 {genome_len}",
    ]
    for fid, name, start, end, prod in orfs:
        gff_lines.append(
            f"VPHY_COV30K\tviralphy\tCDS\t{start}\t{end}\t.\t+\t0\tID={fid};Name={name};product={prod}"
        )
    (sub / "genome.gff3").write_text("\n".join(gff_lines) + "\n", encoding="utf-8")

    # Write Recombination breakpoint TSV
    recomb_lines = [
        "id\tstart\tend\tmajor_parent\tminor_parent\trecombinant\tpvalue\tmethod\tlabel",
        "REC_SPIKE_01\t21551\t25400\tClade_A\tClade_C\tRecomb_R\t1.2e-18\tRDP5/3SEQ\tSpike RBD-S2 swap (Clade_A x Clade_C)",
        "REC_ORF1B_02\t13800\t16200\tClade_A\tClade_B\tRecomb_R\t4.7e-06\tGARD\tPutative RdRp breakpoint",
    ]
    (sub / "recombination.tsv").write_text("\n".join(recomb_lines) + "\n", encoding="utf-8")
    (sub / "metadata.tsv").write_text("\n".join(meta_lines) + "\n", encoding="utf-8")


def generate_ml_outbreak_205_11orf() -> None:
    """
    Synthetic 205-tip substitution-rate ML regression fixture under qa/fixtures/ml_outbreak_205_11orf/.
    Mirrors a real-world flavivirus stress profile without using any real surveillance sequences:
      - 205-tip Newick ML tree (2 outgroup tips + 203-tip major sister clade labeled numeric '1')
      - Numeric internal node supports on 0..1 scale including exact 0, 0.732, 0.924, 1 + unlabeled nodes
      - Explicit zero-length (0.0) branches & realistic 0.0001-0.006 subs/site ML branch lengths
      - 2021-2025 sampling dates (~8.5e-4 subs/site/yr clock signal + 3 clock outliers + missing dates)
      - 11-kb aligned FASTA with zero internal stop codons, synapomorphies, autapomorphies & homoplasies
      - 11-gene GFF3 (C, prM, E, NS1, NS2A, NS2B, NS3, NS4A, 2K, NS4B, NS5)
      - Metadata TSV with 6 clades, 5 states, 4 hosts, 22-category division column, dates, and ct_value
    """
    rng = random.Random(202604205)
    sub = Path(__file__).resolve().parent / "ml_outbreak_205_11orf"
    sub.mkdir(parents=True, exist_ok=True)

    genome_len = 11000
    orfs: List[Tuple[str, str, int, int, str]] = [
        ("CDS_C", "C", 97, 438, "Capsid protein"),
        ("CDS_prM", "prM", 439, 939, "Pre-membrane protein"),
        ("CDS_E", "E", 940, 2442, "Envelope glycoprotein"),
        ("CDS_NS1", "NS1", 2443, 3498, "Non-structural protein 1"),
        ("CDS_NS2A", "NS2A", 3499, 4179, "Non-structural protein 2A"),
        ("CDS_NS2B", "NS2B", 4180, 4572, "Non-structural protein 2B"),
        ("CDS_NS3", "NS3", 4573, 6429, "Serine protease / helicase NS3"),
        ("CDS_NS4A", "NS4A", 6430, 6810, "Non-structural protein 4A"),
        ("CDS_2K", "2K", 6811, 6879, "Peptide 2K"),
        ("CDS_NS4B", "NS4B", 6880, 7644, "Non-structural protein 4B"),
        ("CDS_NS5", "NS5", 7645, 10359, "RNA-dependent RNA polymerase NS5"),
    ]
    cds_ranges: List[Tuple[int, int]] = [(s - 1, e - 1) for _, _, s, e, _ in orfs]

    def find_cds(pos0: int) -> Optional[Tuple[int, int]]:
        for s0, e0 in cds_ranges:
            if s0 <= pos0 <= e0:
                return (s0, e0)
        return None

    def pick_safe_alt(seq: List[str], pos0: int) -> str:
        orig = seq[pos0]
        alts = [b for b in ("A", "C", "G", "T") if b != orig]
        rng.shuffle(alts)
        cds = find_cds(pos0)
        if cds is None:
            return alts[0]
        s0, e0 = cds
        c_start = s0 + ((pos0 - s0) // 3) * 3
        if c_start + 2 > e0:
            return alts[0]
        offset = pos0 - c_start
        codon = [seq[c_start], seq[c_start + 1], seq[c_start + 2]]
        for cand in alts:
            codon[offset] = cand
            if CODON_TABLE.get("".join(codon), "*") != "*":
                return cand
        return orig

    # Construct stop-free synthetic root sequence (11,000 bp)
    root_seq: List[str] = [rng.choice("ACGT") for _ in range(genome_len)]
    for s0, e0 in cds_ranges:
        for c_start in range(s0, e0 - 1, 3):
            cod = rng.choice(SENSE_CODONS)
            root_seq[c_start] = cod[0]
            root_seq[c_start + 1] = cod[1]
            root_seq[c_start + 2] = cod[2]

    # 2 outgroup tips + 203-tip ingroup across 6 monophyletic genotypes (G1..G6)
    clade_sizes = [
        ("Outgroup", 2),
        ("G1", 34),
        ("G2", 38),
        ("G3", 31),
        ("G4", 36),
        ("G5", 33),
        ("G6", 31),
    ]
    assert sum(sz for _, sz in clade_sizes) == 205

    states = ["NSW", "VIC", "QLD", "WA", "SA"]
    hosts = ["Human", "Mosquito", "Avian", "Swine"]
    divisions = [f"Div_{i:02d}" for i in range(1, 23)]  # 22 high-cardinality categories

    # Build explicit tree structure so branch lengths, supports, dates & sequence evolution stay 100% consistent
    class SynNode:
        def __init__(self, name: str = "", support: str = "", bl: float = 0.0, clade: str = "") -> None:
            self.name = name
            self.support = support
            self.bl = bl
            self.clade = clade
            self.children: List[SynNode] = []
            self.date: Optional[float] = None
            self.date_str: str = "NA"
            self.state: str = "NSW"
            self.host: str = "Mosquito"
            self.division: str = "Div_01"
            self.ct_val: str = "NA"
            self.is_outlier: bool = False
            self.seq: List[str] = []

    required_supports = ["0", "0.732", "0.924", "1", "", "0.518", "0.845", "0.976", "0.992", "1"]
    sup_cursor = [0]

    def next_support(is_major: bool = False) -> str:
        if is_major:
            return "1"
        idx = sup_cursor[0]
        sup_cursor[0] += 1
        if idx < len(required_supports):
            return required_supports[idx]
        r = rng.random()
        if r < 0.08:
            return "0"
        if r < 0.14:
            return ""
        if r < 0.30:
            return f"{rng.uniform(0.45, 0.78):.3f}"
        if r < 0.62:
            return f"{rng.uniform(0.78, 0.949):.3f}"
        if r < 0.84:
            return f"{rng.uniform(0.95, 0.999):.3f}"
        return "1"

    all_tips: List[SynNode] = []
    tip_counter = [0]
    clock_rate = 0.00085  # realistic ~8.5e-4 subs/site/year

    def make_tip(clade: str, base_year: float, state_bias: int, div_base: int) -> SynNode:
        tip_counter[0] += 1
        idx = tip_counter[0]
        if clade == "Outgroup":
            t_date = 2021.05 + (idx - 1) * 0.12
            name = f"SYN_OUT_{idx:03d}"
            st = states[0]
            host = "Mosquito"
            div = divisions[0]
        else:
            t_date = min(2025.82, max(2021.25, base_year + rng.uniform(-0.18, 0.45)))
            st = states[state_bias] if rng.random() < 0.68 else states[(state_bias + rng.randint(1, 4)) % 5]
            host = hosts[0] if rng.random() < 0.42 else hosts[rng.randint(1, 3)]
            div = divisions[(div_base + (idx % 4) + (1 if rng.random() < 0.25 else 0)) % len(divisions)]
            name = f"SYN_{clade}_{idx:03d}"
        nd = SynNode(name=name, clade=clade)
        if clade != "Outgroup" and idx in (25, 97, 168):
            nd.is_outlier = True
        if clade != "Outgroup" and rng.random() < 0.05 and not nd.is_outlier:
            nd.date = None
            nd.date_str = "NA"
        else:
            nd.date = t_date
            nd.date_str = decimal_to_iso(t_date)
        nd.state = st
        nd.host = host
        nd.division = div
        nd.ct_val = "NA" if rng.random() < 0.07 else f"{rng.uniform(16.2, 35.4):.1f}"
        all_tips.append(nd)
        return nd

    def build_balanced_clade(
        tips_list: List[SynNode],
        clade: str,
        parent_date: float,
        zero_budget: List[int],
    ) -> SynNode:
        if len(tips_list) == 1:
            t = tips_list[0]
            eff_date = t.date if t.date is not None else parent_date + 0.35
            dt_yr = max(0.02, eff_date - parent_date)
            if zero_budget[0] > 0 and not t.is_outlier and rng.random() < 0.14:
                t.bl = 0.0
                zero_budget[0] -= 1
            else:
                bl = dt_yr * clock_rate * rng.uniform(0.82, 1.18)
                if t.is_outlier:
                    bl += 0.0042  # clear Temporal clock outlier
                t.bl = max(0.00009, bl)
            return t
        split = max(1, min(len(tips_list) - 1, len(tips_list) // 2 + rng.randint(-1, 1)))
        left_tips = tips_list[:split]
        right_tips = tips_list[split:]
        left_min = min((x.date for x in left_tips if x.date is not None), default=parent_date + 0.5)
        right_min = min((x.date for x in right_tips if x.date is not None), default=parent_date + 0.5)
        node_date = max(parent_date + 0.05, min(left_min, right_min) - rng.uniform(0.08, 0.28))
        internal = SynNode(support=next_support(), clade=clade)
        internal.date = node_date
        if zero_budget[0] > 0 and len(tips_list) <= 5 and rng.random() < 0.18:
            internal.bl = 0.0
            zero_budget[0] -= 1
        else:
            internal.bl = max(0.00008, (node_date - parent_date) * clock_rate * rng.uniform(0.85, 1.15))
        internal.children = [
            build_balanced_clade(left_tips, clade, node_date, zero_budget),
            build_balanced_clade(right_tips, clade, node_date, zero_budget),
        ]
        return internal

    zero_budget = [14]
    outgroup_tips = [make_tip("Outgroup", 2021.05, 0, 0) for _ in range(2)]
    outgroup_node = SynNode(support="0.998", bl=0.00045, clade="Outgroup")
    outgroup_node.date = 2020.6
    outgroup_tips[0].bl = 0.00038
    outgroup_tips[1].bl = 0.00049
    outgroup_node.children = outgroup_tips

    # Major 203-tip ingroup node intentionally has numeric label "1" (tests non-numeric collapsed clade naming!)
    ingroup_root = SynNode(support="1", bl=0.00092, clade="Ingroup")
    ingroup_root.date = 2021.0

    clade_nodes: List[SynNode] = []
    clade_start_years = [2021.6, 2022.1, 2022.8, 2023.4, 2024.1, 2024.8]
    for ci, (cname, sz) in enumerate(clade_sizes[1:]):
        by = clade_start_years[ci]
        ctips = [make_tip(cname, by + (k / max(1, sz - 1)) * 0.95, ci % 5, (ci * 4) % 22) for k in range(sz)]
        c_root = build_balanced_clade(ctips, cname, by - 0.35, zero_budget)
        c_root.support = next_support(is_major=(ci % 2 == 0))
        c_root.bl = max(0.00045, (by - 0.35 - 2021.0) * clock_rate * 0.45 + 0.00045)
        clade_nodes.append(c_root)

    # Nest the 6 clades cleanly inside ingroup_root: ((G1, G2), ((G3, G4), (G5, G6)))
    n12 = SynNode(support="0.924", bl=0.00036)
    n12.children = [clade_nodes[0], clade_nodes[1]]
    n34 = SynNode(support="0.732", bl=0.00042)
    n34.children = [clade_nodes[2], clade_nodes[3]]
    n56 = SynNode(support="1", bl=0.00055)
    n56.children = [clade_nodes[4], clade_nodes[5]]
    n3456 = SynNode(support="0.964", bl=0.00048)
    n3456.children = [n34, n56]
    ingroup_root.children = [n12, n3456]

    root = SynNode()
    root.children = [outgroup_node, ingroup_root]

    # Evolve stop-free nucleotide substitutions down the tree so internal branches carry synapomorphies,
    # terminal branches carry autapomorphies, and 4 recurrent sites create genuine homoplasies
    used_sites: set[int] = set()
    homoplasy_sites = [1203, 2890, 5112, 8421]
    for hs in homoplasy_sites:
        used_sites.add(hs)

    def pick_fresh_sites(count: int) -> List[int]:
        out_s: List[int] = []
        tries = 0
        while len(out_s) < count and tries < count * 20:
            tries += 1
            pos0 = rng.randint(120, 10200)
            if pos0 not in used_sites:
                used_sites.add(pos0)
                out_s.append(pos0)
        return out_s

    def evolve_node(nd: SynNode, parent_seq: List[str], depth: int) -> None:
        seq = list(parent_seq)
        if depth > 0 and nd.bl > 0:
            # Map branch length to clean discrete substitution count (1..8)
            n_mut = max(1, min(8, int(round(nd.bl * 3200))))
            if not nd.children:
                # Guarantee terminal tips with bl > 0 have at least 1 autapomorphy
                n_mut = max(1, min(3, n_mut))
            for pos0 in pick_fresh_sites(n_mut):
                seq[pos0] = pick_safe_alt(seq, pos0)
        # Inject clean homoplasy on 2 clade roots (G2 and G5) at the same site
        if nd is clade_nodes[1]:
            seq[homoplasy_sites[0]] = pick_safe_alt(root_seq, homoplasy_sites[0])
            seq[homoplasy_sites[1]] = pick_safe_alt(root_seq, homoplasy_sites[1])
        elif nd is clade_nodes[4]:
            seq[homoplasy_sites[0]] = clade_nodes[1].seq[homoplasy_sites[0]] if clade_nodes[1].seq else pick_safe_alt(root_seq, homoplasy_sites[0])
        elif nd is clade_nodes[2]:
            seq[homoplasy_sites[2]] = pick_safe_alt(root_seq, homoplasy_sites[2])
        elif nd is clade_nodes[5]:
            seq[homoplasy_sites[2]] = clade_nodes[2].seq[homoplasy_sites[2]] if clade_nodes[2].seq else pick_safe_alt(root_seq, homoplasy_sites[2])
        nd.seq = seq
        for ch in nd.children:
            evolve_node(ch, seq, depth + 1)

    evolve_node(root, root_seq, 0)

    # Add a few realistic N / gap masks on non-defining UTR/edge sites on 5 tips
    for t_idx in (5, 42, 88, 134, 190):
        t = all_tips[t_idx]
        for p in range(0, 18):
            t.seq[p] = "N"
        t.seq[10980] = "-"
        t.seq[10981] = "-"

    # Serialize Newick iteratively
    def to_nwk(nd: SynNode, is_root: bool = False) -> str:
        if not nd.children:
            return f"{nd.name}:{nd.bl:.6f}"
        inner = ",".join(to_nwk(ch, False) for ch in nd.children)
        if is_root:
            return f"({inner})"
        lbl = nd.support
        return f"({inner}){lbl}:{nd.bl:.6f}"

    (sub / "tree.nwk").write_text(to_nwk(root, True) + ";\n", encoding="utf-8")

    # Write metadata.tsv
    meta_lines = ["taxon\tclade\tstate\thost\tdivision\tdate\tct_value"]
    for t in all_tips:
        meta_lines.append(f"{t.name}\t{t.clade}\t{t.state}\t{t.host}\t{t.division}\t{t.date_str}\t{t.ct_val}")
    (sub / "metadata.tsv").write_text("\n".join(meta_lines) + "\n", encoding="utf-8")

    # Write 11-kb aligned FASTA (80-char wrapped)
    fasta_lines: List[str] = []
    for t in all_tips:
        fasta_lines.append(f">{t.name}")
        s = "".join(t.seq)
        for k in range(0, len(s), 80):
            fasta_lines.append(s[k : k + 80])
    (sub / "alignment.fasta").write_text("\n".join(fasta_lines) + "\n", encoding="utf-8")

    # Write 11-gene GFF3
    gff_lines = [
        "##gff-version 3",
        f"##sequence-region VPHY_FLAVI11K 1 {genome_len}",
    ]
    for fid, name, start, end, prod in orfs:
        gff_lines.append(
            f"VPHY_FLAVI11K\tviralphy\tCDS\t{start}\t{end}\t.\t+\t0\tID={fid};Name={name};gene={name};product={prod}"
        )
    (sub / "genome.gff3").write_text("\n".join(gff_lines) + "\n", encoding="utf-8")


def generate_v08_spotlight_identity_12() -> None:
    """Fixture A: 12-tip Spotlight callout-to-metadata identity, duplicate display names, missing shape, Study Isolates."""
    sub = Path(__file__).resolve().parent / "v08_spotlight_identity_12"
    sub.mkdir(parents=True, exist_ok=True)

    newick = (
        "(((T01:0.1,T02:0.1):0.1,T03:0.2):0.1,"
        "(((T04:0.1,T05:0.1)0.92:0.1,((T06:0.1,T07:0.1):0.1,(T08:0.1,T09:0.1):0.1):0.1)1:0.1,"
        "(T10:0.1,(T11:0.1,T12:0.1):0.1):0.1):0.1);\n"
    )
    (sub / "tree.nwk").write_text(newick, encoding="utf-8")

    rows = [
        "taxon\tdisplay\tgroup\tstate\tshape\tstudy",
        "T01\tRef-01\tcontext\tA\tcircle\tno",
        "T02\tRef-02\tcontext\tB\tsquare\tno",
        "T03\tRef-03\tcontext\tC\tcircle\tno",
        "T04\tFocus-04\tfocal\tA\tsquare\tyes",
        "T05\tFocus-05\tfocal\tB\tcircle\tyes",
        "T06\tShared\tfocal\tC\tsquare\tyes",
        "T07\tShared\tfocal\tD\tcircle\tyes",
        "T08\tFocus-08\tfocal\tE\t\tyes",
        "T09\tFocus-09\tfocal\tF\tcircle\tyes",
        "T10\tRef-10\tcontext\tD\tsquare\tno",
        "T11\tRef-11\tcontext\tE\tcircle\tno",
        "T12\tRef-12\tcontext\tF\tsquare\tno",
    ]
    (sub / "metadata.tsv").write_text("\n".join(rows) + "\n", encoding="utf-8")


def generate_v08_ambiguous_support_6() -> None:
    """Fixture B: 6-tip ambiguous support preservation (0, 1, 0.732, unlabeled), single zero-len branch, plus Node ID & dual SH-aLRT/UFBoot variants."""
    sub = Path(__file__).resolve().parent / "v08_ambiguous_support_6"
    sub.mkdir(parents=True, exist_ok=True)

    (sub / "tree.nwk").write_text(
        "(((A:0,B:0.01)0:0.02,(C:0.01,D:0.01)1:0.02)0.732:0.01,(E:0.01,F:0.02):0.01);\n",
        encoding="utf-8",
    )
    (sub / "tree_node_ids.nwk").write_text(
        "(((A:0,B:0.01)Node_AB:0.02,(C:0.01,D:0.01)Node_CD:0.02)Clade_Alpha:0.01,(E:0.01,F:0.02)Outgroup_EF:0.01);\n",
        encoding="utf-8",
    )
    (sub / "tree_dual_support.nwk").write_text(
        "(((A:0,B:0.01)42.5/51:0.02,(C:0.01,D:0.01)99.2/100:0.02)81.4/95:0.01,(E:0.01,F:0.02):0.01);\n",
        encoding="utf-8",
    )


def generate_v08_dense_205_stress() -> None:
    """Fixture C: Deterministic synthetic 205-tip stress tree (37 contiguous focal tips, 22 legend categories, long label, repeated aliases, Greek/Unicode, NA values, SENTINEL_EXCLUDED_999)."""
    rng = random.Random(202608205)
    sub = Path(__file__).resolve().parent / "v08_dense_205_stress"
    sub.mkdir(parents=True, exist_ok=True)

    clades_greek = ["α-Clade", "β-Clade", "γ-Clade", "δ-Clade", "λ-Focal"]
    states = ["NSW", "VIC", "QLD", "WA", "SA"]
    hosts = ["Human", "Swine", "Avian", "Bat"]
    divisions = [f"Div_{i:02d}" for i in range(1, 22)]  # 21 regular divisions + 1 sentinel division = 22 categories

    # Build 205 tip specs:
    # - Indices 0..79 (80 tips): background clades α & β (context)
    # - Indices 80..116 (37 tips): contiguous focal monophyletic clade λ-Focal (group=focal, study=yes)
    # - Indices 117..203 (87 tips): background clades γ & δ (context)
    # - Index 204 (1 tip): outgroup SENTINEL_EXCLUDED_999 with unique division SENTINEL_CAT_999
    tip_ids: List[str] = []
    meta_rows: List[str] = ["taxon\tdisplay\tgroup\tclade\tstate\thost\tdivision\tdate\tct_value\tstudy"]
    base_date = dt.date(2022, 1, 15)

    for i in range(205):
        if i == 204:
            taxon = "SENTINEL_EXCLUDED_999"
            display = "SENTINEL_EXCLUDED_999_Outgroup"
            group = "context"
            clade = "α-Clade"
            state = "SA"
            host = "Bat"
            division = "SENTINEL_CAT_999"
            date_str = "2020-02-01"
            ct_val = "28.4"
            study = "no"
        else:
            taxon = f"S{i + 1:03d}"
            is_focal = 80 <= i < 117  # exactly 37 contiguous focal tips
            group = "focal" if is_focal else "context"
            study = "yes" if is_focal else "no"
            if is_focal:
                clade = "λ-Focal"
            elif i < 40:
                clade = clades_greek[0]
            elif i < 80:
                clade = clades_greek[1]
            elif i < 160:
                clade = clades_greek[2]
            else:
                clade = clades_greek[3]

            # Long label, repeated display aliases, and Greek/Unicode characters
            if i == 41:
                display = "Synthetic_Very_Long_Viral_Surveillance_Isolate_Alpha_Beta_Gamma_2025_S042"
            elif i in (85, 86):
                display = "Duplicate_Focal_Alias_α"
            elif i in (95, 96):
                display = "Duplicate_Focal_Alias_β"
            elif i % 19 == 0:
                display = f"São_Paulo_μ-{i + 1:03d}"
            else:
                display = f"Iso-{i + 1:03d}"

            state = "" if i in (12, 88, 150) else states[i % len(states)]
            host = "NA" if i in (25, 92, 175) else hosts[(i // 3) % len(hosts)]
            division = divisions[i % len(divisions)]
            sample_day = base_date + dt.timedelta(days=int(i * 5.2 + rng.randint(0, 12)))
            date_str = "" if i in (14, 140) else sample_day.isoformat()
            ct_val = "NA" if i in (9, 89, 130) else f"{rng.uniform(16.0, 35.5):.1f}"

        tip_ids.append(taxon)
        meta_rows.append(
            f"{taxon}\t{display}\t{group}\t{clade}\t{state}\t{host}\t{division}\t{date_str}\t{ct_val}\t{study}"
        )

    def build_balanced_nwk(names: List[str], base_bl: float) -> str:
        if len(names) == 1:
            return f"{names[0]}:{base_bl + rng.uniform(0.0002, 0.0018):.6f}"
        mid = len(names) // 2
        left = build_balanced_nwk(names[:mid], base_bl * 0.92)
        right = build_balanced_nwk(names[mid:], base_bl * 0.92)
        sup_choices = ["0.98", "0.95", "0.87", "0.74", "1", "0.62", ""]
        sup = sup_choices[len(names) % len(sup_choices)]
        bl = rng.uniform(0.0004, 0.0022)
        return f"({left},{right}){sup}:{bl:.6f}"

    clade_alpha = build_balanced_nwk(tip_ids[0:40], 0.0020)
    clade_beta = build_balanced_nwk(tip_ids[40:80], 0.0020)
    clade_focal = build_balanced_nwk(tip_ids[80:117], 0.0016)  # exact 37-tip monophyletic focal clade
    clade_gamma = build_balanced_nwk(tip_ids[117:160], 0.0020)
    clade_delta = build_balanced_nwk(tip_ids[160:204], 0.0020)
    sentinel_tip = f"{tip_ids[204]}:0.018000"

    ingroup = (
        f"(({clade_alpha},{clade_beta})0.97:0.003100,"
        f"({clade_focal},({clade_gamma},{clade_delta})0.94:0.002700)0.99:0.002900)1:0.004200"
    )
    full_nwk = f"({ingroup},{sentinel_tip});\n"

    (sub / "tree.nwk").write_text(full_nwk, encoding="utf-8")
    (sub / "metadata.tsv").write_text("\n".join(meta_rows) + "\n", encoding="utf-8")


def compute_manifest(root: Path) -> Dict[str, str]:
    manifest: Dict[str, str] = {}
    for p in sorted(root.rglob("*")):
        if p.is_file():
            rel = str(p.relative_to(root))
            manifest[rel] = hashlib.sha256(p.read_bytes()).hexdigest()
    return manifest


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    generate_beast_mcc_80()
    generate_outbreak_5000()
    generate_polytomy_edge()
    generate_recomb_viral_30kb()
    generate_ml_outbreak_205_11orf()
    generate_v08_spotlight_identity_12()
    generate_v08_ambiguous_support_6()
    generate_v08_dense_205_stress()

    manifest = compute_manifest(OUT_DIR)
    print(f"Generated {len(manifest)} fixture files under {OUT_DIR}:")
    for rel, digest in manifest.items():
        size = (OUT_DIR / rel).stat().st_size
        print(f"  {rel:42s} {size:10d} B  sha256:{digest[:16]}")

    for reg_name in (
        "ml_outbreak_205_11orf",
        "v08_spotlight_identity_12",
        "v08_ambiguous_support_6",
        "v08_dense_205_stress",
    ):
        reg_dir = Path(__file__).resolve().parent / reg_name
        reg_manifest = compute_manifest(reg_dir)
        print(f"Generated {len(reg_manifest)} synthetic regression fixture files under {reg_dir}:")
        for rel, digest in reg_manifest.items():
            size = (reg_dir / rel).stat().st_size
            print(f"  {rel:42s} {size:10d} B  sha256:{digest[:16]}")


if __name__ == "__main__":
    main()
