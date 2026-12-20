# viralphy v0.3 — Automated QA, Publication Label Modes & Vector Parity Report

All automated gates executed cleanly via `bash qa/run_qa.sh` against the production build (`apps/web/dist`) served locally on `http://127.0.0.1:4173`.

---

## 1. Gate Summary

| Gate | Status | Verified Metrics |
| --- | --- | --- |
| **Gate 0: Typecheck & Deterministic Fixtures** | PASS | 5/5 workspace packages pass `tsc --noEmit`; 10 fixture files verified identical SHA-256 across repeated runs |
| **Gate 1: Core & Demo Unit Tests** | PASS | **16/16** Vitest tests passed (`core.test.ts` 14 + `datasets.test.ts` 2): Newick, BEAST NEXUS, Auspice JSON, FASTA, GFF3, TSV/CSV + fuzzy diagnostics, recombination TSV, TempEst + O(N) best-fit root, Fitch parsimony NT/AA mutations, partial-codon gap/frameshift/IUPAC guard, and zero premature internal stop codons |
| **Gate 2: Headless Vector Export (`@viralphy/exporter-vector`)** | PASS | **9/9** Vitest tests passed: `Clade Brackets` grouping (pure + admixed blocks >= 2%), `Focal Callouts` 1D PAV non-overlap repulsion, density-aware branch stroke scaling, rotated 4-corner OBB page-bounds guard, SVG `font-family="Liberation Sans, Arial, Helvetica, sans-serif"` fallback stack, distinct 12-color categorical palettes, binary alert styling, and `pdffonts`/`pdftotext`/`pypdf` audits across all fixtures & label modes |
| **Gate 3: Production Build & CSP** | PASS | `vite build` with `base: './'`, relative `./assets/` paths, strict `connect-src 'none'` CSP in `apps/web/dist/index.html`, `36.98 kB` Web Worker bundle |
| **Gate 4a: Zero Network Egress & Runtime Cleanliness** | PASS | **0** external network requests across 3 built-in demos + 4 torture fixtures; **0** console errors; **0** uncaught page errors |
| **Gate 4b: 5,000-Tip Performance Gate** | PASS | Web Worker parse (`outbreak_5000.nwk` + `.tsv`): **119.6 ms** (`< 1,500 ms`); SceneGraph layout: **37.4 ms**; pan/zoom median frame time: **16.7 ms** (`< 16.7 ms` 60 Hz budget, p95 `21.3 ms`) |
| **Gate 4c: Geometry Invariant Gate (`window.__DEBUG_SCENE__`)** | PASS | **0** overlapping visible tip/bracket/callout labels (2D SAT OBB), **0** rotated 4-corner OBB clippings outside `[0, widthPt] × [0, heightPt]` or margins, **100%** of enabled track headers rendered (zero overlap vs. labels or `genomeMap`), **0** clipped HPD bars, max metadata/heatmap row y-alignment error **`5.7e-14 pt`** (`<= 0.01 pt`), **0** legend overlaps |
| **Gate 4d: Real Browser PDF/SVG Audit & 300 DPI SSIM Parity** | PASS | **9/9** browser-downloaded PDFs passed `pdffonts` (embedded CID TrueType Liberation Sans), hardened `pdftotext` (100% verbatim tips/brackets/callouts + axes + ALL enabled track headers + ALL legend strings), `pypdf` (**0** `/Image` XObjects), and `scikit-image` SSIM **`>= 0.95`** (`0.9548–0.9949`) |

---

## 2. Per-Fixture Real Browser PDF Audit & 300 DPI SSIM Results

| Fixture / Preset | Layout | Label Mode | Branch Width | Physical Size | PDF Size | `pdffonts` | `pdftotext` (All Visible) | Track Headers | `/Image` XObjects | 300 DPI SSIM | Mean RGB Diff |
| --- | --- | --- | :---: | --- | ---: | --- | :---: | :---: | :---: | :---: | ---: |
| `beast_mcc_80_174mm` | Time-scaled | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 45.9 KB | CID TrueType (`emb=yes`) | 59 / 59 | 4 / 4 | 0 | **0.9611** | 2.64 |
| `beast_mcc_80_174mm_autofit` | Time-scaled (Auto-Fit) | `all` (Auto) | `0.65 pt` | `174 × 294.87 mm` | 46.8 KB | CID TrueType (`emb=yes`) | **112 / 112** (80/80 tips) | 4 / 4 | 0 | **0.9653** | 2.66 |
| `beast_mcc_80_85mm` | Time-scaled | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 44.5 KB | CID TrueType (`emb=yes`) | 57 / 57 | 4 / 4 | 0 | **0.9548** | 2.78 |
| `outbreak_5000_174mm` | Rectangular | **`clade-brackets`** (Auto) | **`0.16 pt`** | `174 × 125 mm` | 228.9 KB | CID TrueType (`emb=yes`) | **40 / 40** (5/5 clades) | 6 / 6 | 0 | **0.9589** | 2.65 |
| `outbreak_5000_focal_174mm` | Rectangular | **`focal`** (Callouts) | **`0.16 pt`** | `174 × 125 mm` | 228.4 KB | CID TrueType (`emb=yes`) | **43 / 43** (8/8 70-char tips) | 6 / 6 | 0 | **0.9603** | 2.57 |
| `polytomy_edge_85mm` | Rectangular | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 23.8 KB | CID TrueType (`emb=yes`) | 21 / 21 | — | 0 | **0.9797** | 1.44 |
| `polytomy_edge_circular_174mm` | Circular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 16.9 KB | CID TrueType (`emb=yes`) | **18 / 18** (17/17 tips) | — | 0 | **0.9949** | 0.42 |
| `recomb_viral_30kb_174mm` | Rectangular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 41.2 KB | CID TrueType (`emb=yes`) | 76 / 76 | 4 / 4 | 0 | **0.9590** | 2.98 |
| `recomb_viral_30kb_a4` | Rectangular | `all` (Auto) | `0.75 pt` | `297 × 210 mm` | 40.7 KB | CID TrueType (`emb=yes`) | 79 / 79 | 4 / 4 | 0 | **0.9802** | 1.69 |

---

## 3. v0.2 → v0.3 Publication Polish Improvements

| Dimension | v0.2 Baseline | v0.3 Final Result |
| --- | --- | --- |
| Dense 5,000-tip labeling (`outbreak_5000_174mm`) | Binary tip-label toggle decimated to ~16 arbitrary accessions, wasting ~35% horizontal width (`treeWidth = 195 pt`) | 5 publication modes (`Auto`, `All`, `Focal Callouts`, `Clade Brackets`, `Off`) + `Bracket Column` picker + focal pin/filter; `Auto` switches `>150`-tip fixed-height trees to **`Clade Brackets`** (`BA.2.86 (n=936)` … `XEC.2 (n=931)`), reclaiming tree width to **`333.7 pt`** (+71%); interactive Canvas dynamically fades in local tip labels when zoomed to `>= 7 px` row spacing |
| Genomic epidemiology focal callouts (`outbreak_5000_focal_174mm`) | Not available | Dedicated **`Focal Callouts`** mode connects search/filter/pinned focal tips via crisp `0.35 pt` `#64748B` elbow lines with deterministic `O(K)` PAV 1D non-overlap repulsion — all 8 full 70-char GISAID names (including tightly clustered `S00001..S00003`) render 100% verbatim with 0 collisions and `SSIM = 0.9603` |
| Ultra-dense branch stroke density | Fixed `0.48–0.65 pt` fused dense 5,000-tip ladderized clades into thick ink wedges | Density-aware auto branch stroke tapers smoothly to **`0.16 pt`** at 5,000 tips while keeping `0.60–0.75 pt` for `<= 200` tips (or `Auto-Fit`), plus `Branch Width` (`Auto` + `0.10–1.50 pt` slider) in Figure Style |
| Rotated-header top margin & 4-corner clipping QA | Heuristic top margin; AABB-only clipping check | Exact dynamic top margin (`maxHeaderAdvancePt * sin(angle) + headerFontSizePt + 6` + genome-map height); `clippedLabels` & `clippedTrackHeaders` evaluate all 4 rotated OBB corners strictly inside `[0, widthPt] × [0, heightPt]` |
| SVG font compatibility | Verified visually | Explicitly emits `font-family="Liberation Sans, Arial, Helvetica, sans-serif"` on every SVG `<text>` node (asserted in Vitest across all exports) |

---

## 4. Inspectable Vector Proofs & Rendered Artifacts (`qa/reports/`)

### Downloadable Vector Proofs (`qa/reports/proofs/`)
- `qa/reports/proofs/beast_mcc_80_174mm_autofit.pdf` (47,908 B) & `qa/reports/proofs/beast_mcc_80_174mm_autofit.svg` (107,258 B)
- `qa/reports/proofs/recomb_viral_30kb_a4.pdf` (41,680 B) & `qa/reports/proofs/recomb_viral_30kb_a4.svg` (151,904 B)
- `qa/reports/proofs/outbreak_5000_174mm.pdf` (234,413 B)
- `qa/reports/proofs/outbreak_5000_focal_174mm.pdf` (233,930 B)

### 300 DPI Rendered PNGs & UI Captures (`qa/reports/`)
- `render_300dpi_beast_mcc_80_174mm_autofit.png`, `render_300dpi_beast_mcc_80_174mm.png`, `render_300dpi_beast_mcc_80_85mm.png`
- `render_300dpi_outbreak_5000_174mm.png`, `render_300dpi_outbreak_5000_focal_174mm.png`
- `render_300dpi_polytomy_edge_85mm.png`, `render_300dpi_polytomy_edge_circular_174mm.png`
- `render_300dpi_recomb_viral_30kb_a4.png`, `render_300dpi_recomb_viral_30kb_174mm.png`
- `ui_demo_outbreak.png`, `ui_demo_recomb.png`, `ui_fixture_recomb30kb.png`, `ui_outbreak_5000_focal.png`
- `qa_summary.json`
