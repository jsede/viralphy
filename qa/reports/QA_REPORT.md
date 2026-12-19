# viralphy v0.2 — Automated QA, Publication Polish & Vector Parity Report

All automated gates executed cleanly via `bash qa/run_qa.sh` against the production build (`apps/web/dist`) served locally on `http://127.0.0.1:4173`.

---

## 1. Gate Summary

| Gate | Status | Verified Metrics |
| --- | --- | --- |
| **Gate 0: Typecheck & Deterministic Fixtures** | PASS | 5/5 workspace packages pass `tsc --noEmit`; 10 fixture files verified identical SHA-256 across repeated runs |
| **Gate 1: Core & Demo Unit Tests** | PASS | **16/16** Vitest tests passed (`core.test.ts` 14 + `datasets.test.ts` 2): Newick, BEAST NEXUS, Auspice JSON, FASTA, GFF3, TSV/CSV + fuzzy diagnostics, recombination TSV, TempEst + O(N) best-fit root, Fitch parsimony NT/AA mutations, partial-codon gap/frameshift/IUPAC guard, and zero premature internal stop codons |
| **Gate 2: Headless Vector Export (`@viralphy/exporter-vector`)** | PASS | **5/5** Vitest suites (8 PDFs + layered SVGs with all 10 semantic `<g>` layers) passed `pdffonts`, `pdftotext` (tips + axes + all enabled track headers + legends), `pypdf` (0 `/Image` XObjects), distinct 12-color categorical palettes, binary alert styling, `autoFitHeight` 80/80 tips, and 2D SAT OBB collision checks |
| **Gate 3: Production Build & CSP** | PASS | `vite build` with `base: './'`, relative `./assets/` paths, strict `connect-src 'none'` CSP in `apps/web/dist/index.html`, `37.0 kB` Web Worker bundle |
| **Gate 4a: Zero Network Egress & Runtime Cleanliness** | PASS | **0** external network requests across 3 built-in demos + 4 torture fixtures; **0** console errors; **0** uncaught page errors |
| **Gate 4b: 5,000-Tip Performance Gate** | PASS | Web Worker parse (`outbreak_5000.nwk` + `.tsv`): **85.7 ms** (`< 1,500 ms`); SceneGraph layout: **145.9 ms**; pan/zoom median frame time: **16.6 ms** (`< 16.7 ms` budget, p95 `17.0 ms`) |
| **Gate 4c: Geometry Invariant Gate (`window.__DEBUG_SCENE__`)** | PASS | **0** overlapping visible tip labels (2D SAT OBB), **0** overlapping/clipped track headers (including vs. `genomeMap`), **100%** of enabled track headers rendered, **0** clipped HPD bars or labels outside margins, max metadata/heatmap row y-alignment error **`5.7e-14 pt`** (`<= 0.01 pt`), **0** legend overlaps |
| **Gate 4d: Real Browser PDF/SVG Audit & 300 DPI SSIM Parity** | PASS | **8/8** browser-downloaded PDFs passed `pdffonts` (embedded CID TrueType Liberation Sans), hardened `pdftotext` (100% verbatim tips + axes + ALL enabled track headers + ALL legend strings), `pypdf` (**0** `/Image` XObjects), and `scikit-image` SSIM **`>= 0.95`** (`0.9548–0.9949`) |

---

## 2. Per-Fixture Real Browser PDF Audit & 300 DPI SSIM Results

| Fixture / Preset | Layout | Physical Size | PDF Size | `pdffonts` | `pdftotext` (All Visible) | Track Headers | `/Image` XObjects | 300 DPI SSIM | Mean RGB Diff |
| --- | --- | --- | ---: | --- | :---: | :---: | :---: | :---: | ---: |
| `beast_mcc_80_174mm` | Time-scaled | `174 × 125 mm` | 45.9 KB | CID TrueType (`emb=yes`) | 59 / 59 | 4 / 4 | 0 | **0.9606** | 2.68 |
| `beast_mcc_80_174mm_autofit` | Time-scaled (Auto-Fit) | `174 × 294.17 mm` | 46.7 KB | CID TrueType (`emb=yes`) | **112 / 112** (80/80 tips) | 4 / 4 | 0 | **0.9647** | 2.68 |
| `beast_mcc_80_85mm` | Time-scaled | `85 × 110 mm` | 44.5 KB | CID TrueType (`emb=yes`) | 57 / 57 | 4 / 4 | 0 | **0.9548** | 2.77 |
| `outbreak_5000_174mm` | Rectangular | `174 × 125 mm` | 225.7 KB | CID TrueType (`emb=yes`) | 51 / 51 | 6 / 6 | 0 | **0.9602** | 2.49 |
| `polytomy_edge_85mm` | Rectangular | `85 × 110 mm` | 23.8 KB | CID TrueType (`emb=yes`) | 21 / 21 | — | 0 | **0.9797** | 1.44 |
| `polytomy_edge_circular_174mm` | Circular | `174 × 125 mm` | 16.9 KB | CID TrueType (`emb=yes`) | **18 / 18** (17/17 tips) | — | 0 | **0.9949** | 0.42 |
| `recomb_viral_30kb_174mm` | Rectangular | `174 × 125 mm` | 41.2 KB | CID TrueType (`emb=yes`) | 76 / 76 | 4 / 4 | 0 | **0.9590** | 2.98 |
| `recomb_viral_30kb_a4` | Rectangular | `297 × 210 mm` | 40.7 KB | CID TrueType (`emb=yes`) | 79 / 79 | 4 / 4 | 0 | **0.9802** | 1.69 |

---

## 3. v0.1 → v0.2 Publication Polish & QA Hardening Improvements

| Dimension | v0.1 Baseline | v0.2 Hardened Result |
| --- | --- | --- |
| Enabled metadata track headers rendered | Alternating headers culled on collisions (e.g., 2/4 on `beast_mcc_80`, 2/4 on `recomb_viral_30kb`) | **100% uncullable** (`4/4` on `beast_mcc_80` & `recomb_viral_30kb`, `6/6` on `outbreak_5000`) at `-58°` with exact overhang & genome-map clearance |
| Categorical & binary track palettes | Identical Okabe-Ito color order reused across adjacent tracks; duplicates >7 categories | 3 distinct 12-color publication palettes (Okabe-Ito, Tol Muted, Editorial Safe) across adjacent tracks; auto-detected binary alert styling (`#F1F5F9` / `#DC2626`) |
| Manuscript "Show All Tips" & leader lines | Fixed height only (`27/80` tips on `beast_mcc_80_174mm`); no tip-to-label guides | `Auto-Fit Height` renders **80/80 tips** 1:1 (`174 × 294.17 mm`, SSIM `0.9647`); subtle hairline dashed leader lines (`0.3 pt`, `#CBD5E1`) + reclaimed horizontal margins |
| Node-support legend & circular label density | No support circle legend; `11/17` labels on `polytomy_edge_circular_174mm` | Explicit `Posterior:` / `Bootstrap:` filled (`≥0.95`/`≥95%`) & open (`0.70–0.95`/`70–95%`) legend items; **17/17** labels on `polytomy_edge_circular_174mm` (0 OBB overlaps) |
| Biological fidelity & teaching cues | Premature stop codons (`Q81*`, `Q204*`, `Q134*`) in recombinant demo; no time-scaled TempEst warning | **0 premature stop codons** across demos & 30 kb fixture; strict partial-codon gap/frameshift/IUPAC AA guard; subtle TempEst time-scaled tree notice badge |
| UI toast & PDF audit coverage | Bottom-center toast overlapped status bar; `pdftotext` only checked tips & axis ticks | Non-overlapping top-right floating toast inside viewport; `pdftotext` verifies **100%** of tips, axes, enabled track headers, and legend titles/labels |

---

## 4. Inspectable Vector Proofs & Rendered Artifacts (`qa/reports/`)

### Downloadable Vector Proofs (`qa/reports/proofs/`)
- `qa/reports/proofs/beast_mcc_80_174mm_autofit.pdf` (47,862 B) & `qa/reports/proofs/beast_mcc_80_174mm_autofit.svg` (107,254 B)
- `qa/reports/proofs/recomb_viral_30kb_a4.pdf` (41,680 B) & `qa/reports/proofs/recomb_viral_30kb_a4.svg` (151,904 B)
- `qa/reports/proofs/outbreak_5000_174mm.pdf` (231,133 B)

### 300 DPI Rendered PNGs & UI Captures (`qa/reports/`)
- `render_300dpi_beast_mcc_80_174mm_autofit.png`, `render_300dpi_beast_mcc_80_174mm.png`, `render_300dpi_beast_mcc_80_85mm.png`
- `render_300dpi_outbreak_5000_174mm.png`
- `render_300dpi_polytomy_edge_85mm.png`, `render_300dpi_polytomy_edge_circular_174mm.png`
- `render_300dpi_recomb_viral_30kb_a4.png`, `render_300dpi_recomb_viral_30kb_174mm.png`
- `ui_demo_outbreak.png`, `ui_demo_recomb.png`, `ui_fixture_recomb30kb.png`
- `qa_summary.json`
