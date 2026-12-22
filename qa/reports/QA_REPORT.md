# viralphy v0.7 — Virology Workbench, Protein & IQ-TREE Support, Subtree/Pruning, Vector Italics & Publication Polish QA Report

All automated gates executed cleanly via `bash qa/run_qa.sh` against the production build (`apps/web/dist`) served locally on `http://127.0.0.1:4173`.

---

## 1. Gate Summary

| Gate | Status | Verified Metrics |
| --- | --- | --- |
| **Gate 0: Typecheck & Deterministic Fixtures** | PASS | 5/5 workspace packages pass `tsc --noEmit`; 10 torture fixtures (`qa/fixtures/generated/`) + 4 synthetic 205-tip ML 11-ORF fixtures (`qa/fixtures/ml_outbreak_205_11orf/`) verified identical SHA-256 across repeated runs |
| **Gate 1: Core, Scientific Oracle & Demo Unit Tests** | PASS | **32/32** Vitest tests passed (`core.test.ts` 30 + `datasets.test.ts` 2): Newick, BEAST NEXUS, Auspice JSON, NT + Protein-only FASTA (`detectAlignmentAlphabet`, preserving selenocysteine `U`), GFF3, TSV/CSV + fuzzy diagnostics, recombination TSV, native IQ-TREE dual-support (`SH-aLRT / UFBoot`) parsing + compound Guindon/Minh tiers (`≥80/95%` strong, `≥cutoff/cutoff` moderate), non-destructive `extractSubtree` + `pruneTips` with exact (`< 1e-12`) patristic distance invariance across degree-2 contraction, 20-state AA Fitch parsimony + reference-anchored coordinate mapping (`144.1` insertions), non-destructive GISAID/GenBank `formatTipDisplayLabel`, independent Python/NumPy closed-form TempEst OLS cross-check (`validate_science.py`, tolerance `< 1e-9`), dirty metadata resilience, Newick & NEXUS round-trip fidelity, plain-English figure caption disclosures, and full v0.7 `.vphy` session round-trip |
| **Gate 2: Headless Vector Export (`@viralphy/exporter-vector`)** | PASS | **20/20** Vitest tests passed: IQ-TREE `SH-aLRT / UFBoot` numerals (`95.4/98`) & compound legend keys (`≥80/95%`, `≥70/70%`), Protein-only FASTA inline AA pills + Protein Lollipop Strip (`aa` axis) + biochemical Protein AA matrix, 27-tip Wildlife Paramyxo Circular layout with **100% verbatim tip names (0 ellipsis)** & horizontal open-wedge ring headers, multi-tier clustered `ORF1a` lollipops (`≥ 2` vertical tiers, bounded horizontal leader drift), bundled vector `LiberationSans-Italic` TrueType (`emb: yes`) + SVG `font-style="italic"`, Journal Panel Tag (`a`), explicit Long-Branch Break (`//`) + legend disclosure, Custom Category Color Overrides, Track/Ring Reordering, plus all v0.4–v0.6 presets & `pdffonts`/`pdftotext`/`pypdf` audits |
| **Gate 3: Production Build, CSP & `_headers`** | PASS | `vite build` with `base: './'`, relative `./assets/` paths, strict `connect-src 'none'` CSP in both `apps/web/dist/index.html` and `apps/web/dist/_headers`, `wrangler.jsonc` `"previews": {}` preserved, `48.41 kB` Web Worker bundle |
| **Gate 4a: Zero Network Egress & Runtime Cleanliness** | PASS | **0** external network requests across 3 built-in demos + 5 torture/regression fixtures + synthetic IQ-TREE `.treefile`/`.faa` load + all 5 editorial presets + fresh browser context `.vphy` reload; **0** console errors; **0** uncaught page errors |
| **Gate 4b: 5,000-Tip Performance Gate** | PASS | Web Worker parse (`outbreak_5000.nwk` + `.tsv`): **114.0 ms** (`< 1,500 ms`); SceneGraph layout: **36.1 ms**; scroll/Ctrl+Wheel zoom/pan median frame time: **16.6 ms** (p95 `16.9 ms`) |
| **Gate 4c: Geometry Invariant Gate (`window.__DEBUG_SCENE__`)** | PASS | **0** overlapping visible tip/bracket/callout labels (2D SAT OBB), **0** overlapping or clipped inline branch mutation pills, **0** overlapping or clipped multi-tier genome/protein lollipop labels, **0** bracket lane overlaps with tree/tracks/SNP/legend, **0** rotated 4-corner OBB clippings outside `[0, widthPt] × [0, heightPt]` or margins, **100%** of enabled track headers & circular ring labels rendered verbatim, **0** clipped HPD bars, max metadata/heatmap row y-alignment error **`5.7e-14 pt`** (`<= 0.01 pt`) including collapsed clade `[yTop, yBottom]` bands, **0** legend overlaps |
| **Gate 4d: Real Browser PDF/SVG Audit, 300 DPI SSIM & `.vphy` Parity** | PASS | **19/19** browser-downloaded PDFs passed `pdffonts` (embedded CID TrueType Arial-metric Liberation Sans 2.1.5 Regular, Bold, and Italic), hardened `pdftotext` (100% verbatim tips/brackets/callouts + axes + panel tags + ALL enabled track headers + ALL legend strings + ALL mutation pills + ALL lollipop labels), `pypdf` (**0** `/Image` XObjects), and `scikit-image` SSIM **`>= 0.95`** (`0.9640–0.9941`); fresh-context `.vphy` round-trip canvas parity (including v0.7 `panelLabel: 'a'` and vector italic tips) achieved **`SSIM = 1.00000`** (`>= 0.99`, mean RGB diff `0.000`) |

---

## 2. Per-Fixture Real Browser PDF Audit & 300 DPI SSIM Results

| Fixture / Preset | Layout | Label Mode | Branch Width | Physical Size | PDF Size | `pdffonts` | `pdftotext` (All Visible) | Track Headers | `/Image` XObjects | 300 DPI SSIM |
| --- | --- | --- | :---: | --- | ---: | --- | :---: | :---: | :---: | :---: |
| `beast_mcc_80_174mm` | Time-scaled | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 46.0 KB | CID TrueType (`emb=yes`) | 59 / 59 | 4 / 4 | 0 | **0.9724** |
| `beast_mcc_80_174mm_autofit` | Time-scaled (Auto-Fit) | `all` (Auto) | `0.65 pt` | `174 × 280.16 mm` | 46.8 KB | CID TrueType (`emb=yes`) | **112 / 112** (80/80 tips) | 4 / 4 | 0 | **0.9658** |
| `beast_mcc_80_85mm` | Time-scaled | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 44.7 KB | CID TrueType (`emb=yes`) | 57 / 57 | 4 / 4 | 0 | **0.9644** |
| `demo2_wildlife_paramyxo_circular_v07_174mm` | Circular (`3 Rings`) | `all` (**27/27 verbatim, 0 `…`**) | `0.65 pt` | `174 × 125 mm` | 39.8 KB | CID TrueType (`emb=yes`) | **56 / 56** (27 tips + 3 ring headers + legend) | 3 / 3 | 0 | **0.9878** |
| `demo3_recomb_multitier_lollipops_174mm` | Rectangular (`Lineage Mutations`) | `all` + 3-tier clustered `ORF1a` lollipops | `0.72 pt` | `297 × 210 mm` | 36.9 KB | CID TrueType (`emb=yes`) | **79 / 79** (multi-tier lollipops + pills + tips) | — | 0 | **0.9889** |
| `ml_outbreak_205_11orf_174mm` | Rectangular (`Surveillance Matrix`) | `clade-brackets` (`Monophyletic`) | `0.65 pt` | `174 × 125 mm` | 66.8 KB | CID TrueType (`emb=yes`) | **50 / 50** (6/6 clades) | 4 / 4 | 0 | **0.9865** |
| `ml_outbreak_205_11orf_collapsed_174mm` | Rectangular (Collapsed 203-tip clade) | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 28.3 KB | CID TrueType (`emb=yes`) | **40 / 40** (`Collapsed clade (203 tips)`) | 4 / 4 | 0 | **0.9929** |
| `ml_outbreak_205_editorial_minimal_174mm` | Rectangular (`Editorial Minimal`) | `clade-brackets` (`Monophyletic`) | `0.65 pt` | `174 × 125 mm` | 53.3 KB | CID TrueType (`emb=yes`) | **30 / 30** (0 side heatmaps) | — | 0 | **0.9940** |
| `ml_outbreak_205_spotlight_focus_174mm` | Rectangular (`Spotlight Focus: G6`) | `focal` (`31/31` callouts) | `0.65 pt` | `174 × 125 mm` | 64.8 KB | CID TrueType (`emb=yes`) | **53 / 53** (`Spotlight: G6`) | 2 / 2 | 0 | **0.9865** |
| `ml_outbreak_205_lineage_mutations_174mm` | Rectangular (`Lineage Mutations`) | `clade-brackets` + inline pills + top lollipop | `0.65 pt` | `174 × 125 mm` | 65.3 KB | CID TrueType (`emb=yes`) | **55 / 55** (pills + lollipops + clades) | — | 0 | **0.9850** |
| `ml_outbreak_205_circular_rings_174mm` | Circular (`4 Concentric Rings`) | `all` (`69/205` radial tips) | `0.65 pt` | `174 × 125 mm` | 119.2 KB | CID TrueType (`emb=yes`) | **99 / 99** (tips + 4 horizontal ring labels + full legend) | 4 / 4 | 0 | **0.9825** |
| `ml_outbreak_205_classic_monograph_174mm` | Rectangular (`Classic Monograph`) | `all` (`At Tips`) + custom clade callout | `Support-by-Weight` | `174 × 125 mm` | 28.7 KB | CID TrueType (`emb=yes`) | **52 / 52** (`2024–25 Re-emergence Wave · n = 72 · ...`) | — | 0 | **0.9826** |
| `outbreak_5000_174mm` | Rectangular | **`clade-brackets`** (`Monophyletic`) | **`0.16 pt`** | `174 × 125 mm` | 229.4 KB | CID TrueType (`emb=yes`) | **61 / 61** (13 clades / 5 lineages) | 6 / 6 | 0 | **0.9727** |
| `outbreak_5000_focal_174mm` | Rectangular | **`focal`** (Callouts) | **`0.16 pt`** | `174 × 125 mm` | 228.9 KB | CID TrueType (`emb=yes`) | **43 / 43** (8/8 70-char tips) | 6 / 6 | 0 | **0.9786** |
| `polytomy_edge_85mm` | Rectangular | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 23.1 KB | CID TrueType (`emb=yes`) | 21 / 21 | — | 0 | **0.9795** |
| `polytomy_edge_circular_174mm` | Circular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 22.2 KB | CID TrueType (`emb=yes`) | **21 / 21** (17/17 tips + legend) | — | 0 | **0.9941** |
| `recomb_viral_30kb_174mm` | Rectangular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 40.2 KB | CID TrueType (`emb=yes`) | 76 / 76 | 4 / 4 | 0 | **0.9640** |
| `recomb_viral_30kb_a4` | Rectangular | `all` (Auto) | `0.72 pt` | `297 × 210 mm` | 39.8 KB | CID TrueType (`emb=yes`) | 79 / 79 | 4 / 4 | 0 | **0.9804** |
| `v07_iqtree_protein_panel_a_174mm` | Rectangular (`IQ-TREE + .faa + // + Panel a`) | `all` (**Italic**, pipe-split, `_` cleaned) | `0.65 pt` | `174 × 125 mm` | 36.5 KB | CID TrueType Reg + Bold + **Italic** (`emb=yes`) | **46 / 46** (`a`, `95.4/98`, `P8L..V71I`, `//`, italic tips) | 2 / 2 | 0 | **0.9891** |

---

## 3. v0.7 Virology Workbench Feature & Visual Polish Checklist

1. **Native IQ-TREE Dual-Support (`SH-aLRT / UFBoot`) & `.treefile`/`.contree` Detection**:
   - Auto-detects `SH-aLRT / UFBoot` (e.g., `95.4/98`, `99.1/100`) on `.treefile`/`.contree`/`.nwk` files, enforces compound Guindon/Minh tiers (`SH-aLRT ≥ 80% AND UFBoot ≥ 95%` strong; both `≥ cutoff` moderate), renders exact dual numerals (`95.4/98`) in `Numerals Only` mode, supports switching to individual `SH-aLRT` or `Bootstrap` components, and updates legend & `Copy Caption` automatically.
2. **Non-Destructive Subtree Extraction ("Focus Subtree / Panel B") & Taxon Pruning (Unified Undo Stack)**:
   - Added O(N) `extractSubtree` and `pruneTips` (with degree-2 internal and root contraction preserving surviving patristic distances within `< 1e-12`) in `@viralphy/core` and `phylo.worker.ts`.
   - Added **`Focus Subtree`** and **`Drop Clade` / `Prune Tip`** in Clade Inspector, one-click **`Prune Outliers (N)`** in TempEst Panel, a floating top-center **`Subtree: N / M tips · Return to Full Tree`** viewport banner, and a unified **`Undo`** history stack cleanly reversing rerooting, pruning, and subtree extractions.
3. **Protein-Only FASTA Alignments (`.faa`) & Reference-Anchored Site Numbering**:
   - Auto-detects `'nt' | 'aa'` alphabets in `parseFasta` (without converting selenocysteine `U` to `T` on proteins), runs exact 20-state AA Fitch parsimony (`Uint32Array` 21-bit bitmasks, zero GFF3 required), renders biochemical light-ground Protein AA residue matrices and `Protein Substitutions` (`aa` axis) lollipop strips, and lets scientists anchor site numbering to any reference sequence (`144.1` insertion labels) via **`Site Numbering`**.
4. **Non-Destructive Tip Label Formatting & Bundled Vector Italic TrueType Font**:
   - Added collapsible **`Label Format ▸`** disclosure (`Replace "_" with spaces`, `Italicize labels`, `Split Header` on `|` / `/` / `_` with clickable `Keep Token #` chips, `Append Field`, and live italicized preview) without mutating underlying `tree.names`.
   - Vendored SIL OFL 1.1 `LiberationSans-Italic.ttf` across `fontkit`, Canvas 2D (`FontFace`), SVG 1.1 (`font-style="italic"`), and PDFKit (`DZZZZZ+LiberationSans-Italic`, `emb: yes`, **SSIM = 0.9891**).
5. **Publication Visual Polish & Journal Controls**:
   - **Dynamic Circular Radial Label Budget & Open-Wedge Horizontal Ring Headers**: Sizes circular radii using `fontkit`-measured tip widths + per-angle directional reach and exact per-ring `tan(seamAngle)` open-wedge headers so 27-tip Wildlife Paramyxovirus circular plates render **27/27 verbatim names (0 ellipsis)** and all 3 ring headers crisply (`demo2_wildlife_paramyxo_circular_v07_174mm`, **SSIM = 0.9878**).
   - **Multi-Tier Clustered Genome Lollipop Strip**: Staggers dense hotspot mutations cleanly across up to 3 vertical tiers with compact elbow leaders directly above their true ORF coordinates (`demo3_recomb_multitier_lollipops_174mm`, **SSIM = 0.9889**).
   - **Explicit Long-Branch Axis Break (`//`), Journal Panel Tag (`a`), Per-Category Color Overrides & Track/Ring Reordering**: Opt-in `Break Long Branches (//)` with crisp vector `//` break marks + legend & caption disclosure, bold top-left `Panel Tag`, inline curated + hex category color swatch editor, and `↑`/`↓` track/ring reordering.

---

## 4. Inspectable Vector Proofs & Rendered Artifacts (`qa/reports/`)

### Downloadable Vector Proofs (`qa/reports/proofs/`) — 25 Files
- **v0.7 New Proofs**:
  - `qa/reports/proofs/demo2_wildlife_paramyxo_circular_v07_174mm.pdf` (40,723 B) & `.svg` (45,160 B)
  - `qa/reports/proofs/demo3_recomb_multitier_lollipops_174mm.pdf` (37,812 B) & `.svg` (45,385 B)
  - `qa/reports/proofs/v07_iqtree_protein_panel_a_174mm.pdf` (37,396 B) & `.svg` (21,887 B)
- **v0.4–v0.6 Regression Proofs**:
  - `ml_outbreak_205_lineage_mutations_174mm.pdf` & `.svg`, `ml_outbreak_205_circular_rings_174mm.pdf` & `.svg`, `ml_outbreak_205_classic_monograph_174mm.pdf` & `.svg`, `ml_outbreak_205_editorial_minimal_174mm.pdf` & `.svg`, `ml_outbreak_205_spotlight_focus_174mm.pdf` & `.svg`, `ml_outbreak_205_11orf_174mm.pdf`, `ml_outbreak_205_11orf_collapsed_174mm.pdf` & `.svg`, `beast_mcc_80_174mm_autofit.pdf` & `.svg`, `recomb_viral_30kb_a4.pdf` & `.svg`, `outbreak_5000_174mm.pdf`, `outbreak_5000_focal_174mm.pdf`.

### 300 DPI Rendered PNGs & UI Captures (`qa/reports/`)
- **v0.7 New Proofs & UI**: `render_300dpi_demo2_wildlife_paramyxo_circular_v07_174mm.png`, `render_300dpi_demo3_recomb_multitier_lollipops_174mm.png`, `render_300dpi_v07_iqtree_protein_panel_a_174mm.png`, `ui_v07_iqtree_protein_workbench.png`
- **Regression Suite**: All 16 v0.4–v0.6 300 DPI PNGs + 10 UI screenshots + `qa_summary.json`.
