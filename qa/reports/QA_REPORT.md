# viralphy v0.6 — Editorial Figure Studio, Trust Polish & Deep Scientific Validation QA Report

All automated gates executed cleanly via `bash qa/run_qa.sh` against the production build (`apps/web/dist`) served locally on `http://127.0.0.1:4173`.

---

## 1. Gate Summary

| Gate | Status | Verified Metrics |
| --- | --- | --- |
| **Gate 0: Typecheck & Deterministic Fixtures** | PASS | 5/5 workspace packages pass `tsc --noEmit`; 10 torture fixtures (`qa/fixtures/generated/`) + 4 synthetic 205-tip ML 11-ORF fixtures (`qa/fixtures/ml_outbreak_205_11orf/`) verified identical SHA-256 across repeated runs |
| **Gate 1: Core, Scientific Oracle & Demo Unit Tests** | PASS | **28/28** Vitest tests passed (`core.test.ts` 26 + `datasets.test.ts` 2): Newick, BEAST NEXUS, Auspice JSON, FASTA, GFF3, TSV/CSV + fuzzy diagnostics, recombination TSV, independent Python/NumPy closed-form TempEst OLS cross-check (`validate_science.py`, tolerance `< 1e-9` across BEAST, ML outbreak, and synthetic clock+outlier trees), hand-verified Fitch ASR + `CI` + `Synapomorphy`/`Autapomorphy`/`Homoplasy` + `+/-` strand GFF3 phase offsets + internal stop codons, dirty metadata diagnostics (`duplicateMetadataIds`, unmatched tips, trailing whitespace, mixed/missing dates), Newick & NEXUS export round-trip support/branch-length fidelity, epidemiological clade subtext + plain-English figure caption generator, and full v0.6 `.vphy` session round-trip |
| **Gate 2: Headless Vector Export (`@viralphy/exporter-vector`)** | PASS | **17/17** Vitest tests passed: Inline Branch Mutation Pills (`Major Clades` & `Pinned Branches`) + Top/Bottom Genome Lollipop Strip, Circular Concentric Vector Metadata Rings (native SVG `A` arcs & exact PDFKit cubic-Bezier arcs, `0` `/Image` XObjects) + complete bottom legend, `Support-by-Weight` (`0.95 / 0.55 / 0.32 pt` + 3-line legend key), `Numerals Only`, editable Custom Clade Callout Labels + epidemiological subtext, `Classic Monograph`, `Editorial Minimal` (`Curved` Bezier & `Slanted`), `Spotlight Focus`, `Auto-Fit Height`, and `pdffonts`/`pdftotext`/`pypdf` audits |
| **Gate 3: Production Build, CSP & `_headers`** | PASS | `vite build` with `base: './'`, relative `./assets/` paths, strict `connect-src 'none'` CSP in both `apps/web/dist/index.html` and `apps/web/dist/_headers`, `wrangler.jsonc` `"previews": {}` preserved, `40.74 kB` Web Worker bundle |
| **Gate 4a: Zero Network Egress & Runtime Cleanliness** | PASS | **0** external network requests across 3 built-in demos + 5 torture/regression fixtures + all 5 editorial presets + fresh browser context `.vphy` reload; **0** console errors; **0** uncaught page errors |
| **Gate 4b: 5,000-Tip Performance Gate** | PASS | Web Worker parse (`outbreak_5000.nwk` + `.tsv`): **100.6 ms** (`< 1,500 ms`); SceneGraph layout: **38.1 ms**; scroll/Ctrl+Wheel zoom/pan median frame time: **16.7 ms** (p95 `16.8 ms`) |
| **Gate 4c: Geometry Invariant Gate (`window.__DEBUG_SCENE__`)** | PASS | **0** overlapping visible tip/bracket/callout labels (2D SAT OBB), **0** overlapping or clipped inline branch mutation pills, **0** overlapping or clipped genome lollipop labels, **0** bracket lane overlaps with tree/tracks/SNP/legend, **0** rotated 4-corner OBB clippings outside `[0, widthPt] × [0, heightPt]` or margins, **100%** of enabled track headers & circular ring labels rendered, **0** clipped HPD bars, max metadata/heatmap row y-alignment error **`5.7e-14 pt`** (`<= 0.01 pt`) including collapsed clade `[yTop, yBottom]` bands, **0** legend overlaps |
| **Gate 4d: Real Browser PDF/SVG Audit, 300 DPI SSIM & `.vphy` Parity** | PASS | **16/16** browser-downloaded PDFs passed `pdffonts` (embedded CID TrueType Liberation Sans), hardened `pdftotext` (100% verbatim tips/brackets/callouts + axes + ALL enabled track headers + ALL legend strings + ALL mutation pills + ALL lollipop labels), `pypdf` (**0** `/Image` XObjects), and `scikit-image` SSIM **`>= 0.95`** (`0.9521–0.9954`); fresh-context `.vphy` round-trip canvas parity achieved **`SSIM = 1.00000`** (`>= 0.99`, mean RGB diff `0.000`) |

---

## 2. Per-Fixture Real Browser PDF Audit & 300 DPI SSIM Results

| Fixture / Preset | Layout | Label Mode | Branch Width | Physical Size | PDF Size | `pdffonts` | `pdftotext` (All Visible) | Track Headers | `/Image` XObjects | 300 DPI SSIM | Mean RGB Diff |
| --- | --- | --- | :---: | --- | ---: | --- | :---: | :---: | :---: | :---: | ---: |
| `beast_mcc_80_174mm` | Time-scaled | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 46.0 KB | CID TrueType (`emb=yes`) | 59 / 59 | 4 / 4 | 0 | **0.9736** | 2.24 |
| `beast_mcc_80_174mm_autofit` | Time-scaled (Auto-Fit) | `all` (Auto) | `0.65 pt` | `174 × 280.16 mm` | 46.8 KB | CID TrueType (`emb=yes`) | **112 / 112** (80/80 tips) | 4 / 4 | 0 | **0.9697** | 2.46 |
| `beast_mcc_80_85mm` | Time-scaled | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 44.7 KB | CID TrueType (`emb=yes`) | 57 / 57 | 4 / 4 | 0 | **0.9521** | 3.28 |
| `ml_outbreak_205_11orf_174mm` | Rectangular (`Surveillance Matrix`) | `clade-brackets` (`Monophyletic`) | `0.65 pt` | `174 × 125 mm` | 66.8 KB | CID TrueType (`emb=yes`) | **50 / 50** (6/6 clades) | 4 / 4 | 0 | **0.9860** | 1.19 |
| `ml_outbreak_205_11orf_collapsed_174mm` | Rectangular (Collapsed 203-tip clade) | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 28.3 KB | CID TrueType (`emb=yes`) | **40 / 40** (`Collapsed clade (203 tips)`) | 4 / 4 | 0 | **0.9929** | 0.47 |
| `ml_outbreak_205_editorial_minimal_174mm` | Rectangular (`Editorial Minimal`) | `clade-brackets` (`Monophyletic`) | `0.65 pt` | `174 × 125 mm` | 53.3 KB | CID TrueType (`emb=yes`) | **30 / 30** (0 side heatmaps) | — | 0 | **0.9934** | 0.58 |
| `ml_outbreak_205_spotlight_focus_174mm` | Rectangular (`Spotlight Focus: G6`) | `focal` (`31/31` callouts) | `0.65 pt` | `174 × 125 mm` | 64.8 KB | CID TrueType (`emb=yes`) | **53 / 53** (`Spotlight: G6`) | 2 / 2 | 0 | **0.9878** | 1.18 |
| `ml_outbreak_205_lineage_mutations_174mm` | Rectangular (`Lineage Mutations`) | `clade-brackets` + inline pills + top lollipop | `0.65 pt` | `174 × 125 mm` | 64.3 KB | CID TrueType (`emb=yes`) | **57 / 57** (pills + lollipops + clades) | — | 0 | **0.9838** | 1.27 |
| `ml_outbreak_205_circular_rings_174mm` | Circular (`4 Concentric Rings`) | `all` (`69/205` radial tips) | `0.65 pt` | `174 × 125 mm` | 120.2 KB | CID TrueType (`emb=yes`) | **99 / 99** (tips + 4 ring labels + full legend) | 4 / 4 | 0 | **0.9822** | 1.58 |
| `ml_outbreak_205_classic_monograph_174mm` | Rectangular (`Classic Monograph`) | `all` (`At Tips`) + custom clade callout | `Support-by-Weight` | `174 × 125 mm` | 28.7 KB | CID TrueType (`emb=yes`) | **52 / 52** (`2024–25 Re-emergence Wave · n = 72 · ...`) | — | 0 | **0.9840** | 1.62 |
| `outbreak_5000_174mm` | Rectangular | **`clade-brackets`** (`Monophyletic`) | **`0.16 pt`** | `174 × 125 mm` | 229.4 KB | CID TrueType (`emb=yes`) | **61 / 61** (13 clades / 5 lineages) | 6 / 6 | 0 | **0.9717** | 2.54 |
| `outbreak_5000_focal_174mm` | Rectangular | **`focal`** (Callouts) | **`0.16 pt`** | `174 × 125 mm` | 228.9 KB | CID TrueType (`emb=yes`) | **43 / 43** (8/8 70-char tips) | 6 / 6 | 0 | **0.9785** | 2.02 |
| `polytomy_edge_85mm` | Rectangular | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 23.1 KB | CID TrueType (`emb=yes`) | 21 / 21 | — | 0 | **0.9759** | 1.55 |
| `polytomy_edge_circular_174mm` | Circular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 22.2 KB | CID TrueType (`emb=yes`) | **21 / 21** (17/17 tips + legend) | — | 0 | **0.9954** | 0.36 |
| `recomb_viral_30kb_174mm` | Rectangular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 40.2 KB | CID TrueType (`emb=yes`) | 76 / 76 | 4 / 4 | 0 | **0.9650** | 2.59 |
| `recomb_viral_30kb_a4` | Rectangular | `all` (Auto) | `0.72 pt` | `297 × 210 mm` | 39.8 KB | CID TrueType (`emb=yes`) | 79 / 79 | 4 / 4 | 0 | **0.9802** | 1.54 |

---

## 3. v0.6 Editorial Figure Studio, Trust Polish & Deep Validation Checklist

1. **Inline Branch Mutation Callouts & Compact Genome Lollipop Strip**:
   - Added **`Branch Mutations`** (`Off` / `Major Clades` / `Pinned Branches`), `Non-synonymous AA` vs `All NT` filter, `CI = 1.0 synapomorphies only` toggle, `Max labels / branch` cap (default `3`, `+N more` overflow chip), deterministic collision-free placement, and per-branch **`Pin Mutations`** toggle in Clade Inspector.
   - Added **`Genome Track Mode`** (`SNP Matrix` / `Lollipop Strip` / `Off`) with `Top` | `Bottom` anchor rendering a flat GFF3 ORF schematic paired with clade-colored vertical stem-and-dot lollipops and non-overlapping leader-separated labels.
   - Added one-click **`Lineage Mutations`** preset (`ml_outbreak_205_lineage_mutations_174mm`, **SSIM = 0.9838**, `57/57` verbatim texts, `0` `/Image` XObjects).
2. **Circular Layout Upgrade: Concentric Vector Metadata Rings**:
   - Implemented true vector annular sector & circular arc primitives (`AnnularSectorSpec`, `CircularArcSpec`) across Canvas 2D (`ctx.arc`), layered SVG 1.1 (`A` path arcs), and PDFKit (`arcToCubicBeziers` exact cubic Beziers, `0` raster images).
   - Verified 4 concentric rings (`clade`, `state`, `host`, `ct_value`) with subtle white radial hairlines, inter-ring gaps, rotated `5.5 pt` ring labels in the 12 o'clock seam, complete bottom legend, transparent `69/205 labels shown · 4 rings` status reporting, and automatic pause/restore notice for the linear SNP matrix (`ml_outbreak_205_circular_rings_174mm`, **SSIM = 0.9822**, `99/99` verbatim texts).
3. **Support-by-Weight, Custom Clade Callouts & Copyable Figure Caption**:
   - Added **`Support Display`** (`Node Dots` / `Branch Weight` [`0.95 / 0.55 / 0.32 pt` + 3-line legend key] / `Numerals Only` / `Off`).
   - Added editable **`Clade Callout Label`** in Branch Inspector with live muted epidemiological subtext (`n = 72 · VIC / NSW / SA / +2`), persisted in `.vphy`, and one-click **`Classic Monograph`** preset (`ml_outbreak_205_classic_monograph_174mm`, **SSIM = 0.9840**, `52/52` verbatim texts).
   - Added **`Copy Caption`** in the Export popover generating a plain-English 2–3 sentence figure legend & methods snippet reflecting exact active state.
4. **Final Audit Ergonomics & Privacy Provenance**:
   - Replaced cryptic tree-op controls with **`Ladderize ↓`** / **`Ladderize ↑`**, segmented **`Inspect`** | **`Reroot`**, visible **`Undo Reroot`** stack button, and muted `Always on for Focal Callouts` hint on `Tip Leader Lines`.
   - Made top-bar **`100% Local`** badge clickable, opening a privacy & `.vphy` provenance popover explaining `connect-src 'none'`, ephemeral zero-persistence memory, and toggling `Embed local data in saved .vphy files`.
5. **Deep Scientific Validation & Regression QA Suite**:
   - Verified TempEst OLS slope, intercept, $R^2$, TMRCA, RMSE, and outlier flagging against independent Python/NumPy closed-form OLS (`qa/pdf-audit/validate_science.py`) within **`1e-9`**.
   - Verified hand-computed Fitch parsimony ASR, `CI`, `Synapomorphy`/`Autapomorphy`/`Homoplasy`, `+` and `-` strand GFF3 phase offsets, internal/synonymous stop codons, and gap/`N` safety.
   - Verified dirty metadata diagnostics (`1` duplicate ID, `1` unmatched tip with `d=1` fuzzy suggestion), zero-bleed dataset switching (`ml_outbreak_205` → `beast_mcc_80`), Newick/NEXUS export fidelity, and fresh browser context `.vphy` round-trip parity (**`SSIM = 1.00000`**, `>= 0.99`).

---

## 4. Inspectable Vector Proofs & Rendered Artifacts (`qa/reports/`)

### Downloadable Vector Proofs (`qa/reports/proofs/`) — 19 Files
- `qa/reports/proofs/ml_outbreak_205_lineage_mutations_174mm.pdf` (65,800 B) & `qa/reports/proofs/ml_outbreak_205_lineage_mutations_174mm.svg` (133,633 B)
- `qa/reports/proofs/ml_outbreak_205_circular_rings_174mm.pdf` (123,064 B) & `qa/reports/proofs/ml_outbreak_205_circular_rings_174mm.svg` (277,012 B)
- `qa/reports/proofs/ml_outbreak_205_classic_monograph_174mm.pdf` (29,338 B) & `qa/reports/proofs/ml_outbreak_205_classic_monograph_174mm.svg` (86,433 B)
- `qa/reports/proofs/ml_outbreak_205_editorial_minimal_174mm.pdf` (54,570 B) & `qa/reports/proofs/ml_outbreak_205_editorial_minimal_174mm.svg` (115,274 B)
- `qa/reports/proofs/ml_outbreak_205_spotlight_focus_174mm.pdf` (66,372 B) & `qa/reports/proofs/ml_outbreak_205_spotlight_focus_174mm.svg` (173,574 B)
- `qa/reports/proofs/ml_outbreak_205_11orf_174mm.pdf` (68,397 B)
- `qa/reports/proofs/ml_outbreak_205_11orf_collapsed_174mm.pdf` (28,963 B) & `qa/reports/proofs/ml_outbreak_205_11orf_collapsed_174mm.svg` (23,702 B)
- `qa/reports/proofs/beast_mcc_80_174mm_autofit.pdf` (47,910 B) & `qa/reports/proofs/beast_mcc_80_174mm_autofit.svg` (107,115 B)
- `qa/reports/proofs/recomb_viral_30kb_a4.pdf` (40,751 B) & `qa/reports/proofs/recomb_viral_30kb_a4.svg` (145,192 B)
- `qa/reports/proofs/outbreak_5000_174mm.pdf` (234,950 B)
- `qa/reports/proofs/outbreak_5000_focal_174mm.pdf` (234,375 B)

### 300 DPI Rendered PNGs & UI Captures (`qa/reports/`)
- **v0.6 New Proofs**: `render_300dpi_ml_outbreak_205_lineage_mutations_174mm.png`, `render_300dpi_ml_outbreak_205_circular_rings_174mm.png`, `render_300dpi_ml_outbreak_205_classic_monograph_174mm.png`
- **v0.6 New UI Captures**: `ui_ml_205_lineage_mutations.png`, `ui_ml_205_circular_rings.png`, `ui_ml_205_classic_monograph.png`
- **Regression Suite**: `render_300dpi_ml_outbreak_205_editorial_minimal_174mm.png`, `render_300dpi_ml_outbreak_205_spotlight_focus_174mm.png`, `render_300dpi_ml_outbreak_205_11orf_174mm.png`, `render_300dpi_ml_outbreak_205_11orf_collapsed_174mm.png`, `render_300dpi_beast_mcc_80_174mm_autofit.png`, `render_300dpi_beast_mcc_80_174mm.png`, `render_300dpi_beast_mcc_80_85mm.png`, `render_300dpi_outbreak_5000_174mm.png`, `render_300dpi_outbreak_5000_focal_174mm.png`, `render_300dpi_polytomy_edge_85mm.png`, `render_300dpi_polytomy_edge_circular_174mm.png`, `render_300dpi_recomb_viral_30kb_a4.png`, `render_300dpi_recomb_viral_30kb_174mm.png`, `ui_demo_outbreak.png`, `ui_demo_recomb.png`, `ui_fixture_recomb30kb.png`, `ui_outbreak_5000_focal.png`, `ui_ml_205_collapsed.png`, `ui_ml_205_editorial_minimal.png`, `ui_ml_205_spotlight_focus.png`, `qa_summary.json`
