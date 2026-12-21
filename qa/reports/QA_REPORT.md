# viralphy v0.4 — Publication Integrity, Scientific Accuracy & Vector Parity QA Report

All automated gates executed cleanly via `bash qa/run_qa.sh` against the production build (`apps/web/dist`) served locally on `http://127.0.0.1:4173`.

---

## 1. Gate Summary

| Gate | Status | Verified Metrics |
| --- | --- | --- |
| **Gate 0: Typecheck & Deterministic Fixtures** | PASS | 5/5 workspace packages pass `tsc --noEmit`; 10 torture fixtures (`qa/fixtures/generated/`) + 4 synthetic 205-tip ML 11-ORF regression fixtures (`qa/fixtures/ml_outbreak_205_11orf/`) verified identical SHA-256 across repeated runs |
| **Gate 1: Core & Demo Unit Tests** | PASS | **20/20** Vitest tests passed (`core.test.ts` 18 + `datasets.test.ts` 2): Newick, BEAST NEXUS, Auspice JSON, FASTA, GFF3, TSV/CSV + fuzzy diagnostics, recombination TSV, TempEst + O(N) best-fit root, Fitch parsimony NT/AA mutations, `Autapomorphy` vs `Synapomorphy` vs `Homoplasy`, explicit `branchUnit` inference & preservation, conservative dataset `SupportType`/`SupportScale` (distinguishing `0`, missing, and non-numeric Node IDs), high-cardinality (`> 12`) track auto-skip, collapsed clade non-numeric naming, partial-codon gap/frameshift/IUPAC guard, and v0.4 `.vphy` session round-trip |
| **Gate 2: Headless Vector Export (`@viralphy/exporter-vector`)** | PASS | **10/10** Vitest tests passed: `Monophyletic Clades` (ladderize-invariant) vs `Contiguous Runs` bracket grouping, `Time-Scaled` ML substitution guard (zero duplicate year ticks), `Support` / `SH-aLRT` / `Node ID` legend propagation, collapsed-clade unified `[yTop, yBottom]` synchronization across wedge/metadata/SNP tracks, high-cardinality legend overflow detection + `Expand Legend` / `Omit Key` resolution, `Clean Figure` vs `Current View` selection legend, `Focal Callouts` 1D PAV non-overlap repulsion, density-aware branch stroke scaling, rotated 4-corner OBB clipping guard, and `pdffonts`/`pdftotext`/`pypdf` audits |
| **Gate 3: Production Build, CSP & `_headers`** | PASS | `vite build` with `base: './'`, relative `./assets/` paths, strict `connect-src 'none'` CSP in both `apps/web/dist/index.html` and `apps/web/dist/_headers`, `40.17 kB` Web Worker bundle |
| **Gate 4a: Zero Network Egress & Runtime Cleanliness** | PASS | **0** external network requests across 3 built-in demos + 5 torture/regression fixtures; **0** console errors; **0** uncaught page errors |
| **Gate 4b: 5,000-Tip Performance Gate** | PASS | Web Worker parse (`outbreak_5000.nwk` + `.tsv`): **96.8 ms** (`< 1,500 ms`); SceneGraph layout: **36.6 ms**; pan/zoom median frame time: **16.7 ms** (`< 16.7 ms` 60 Hz budget, p95 `16.9 ms`) |
| **Gate 4c: Geometry Invariant Gate (`window.__DEBUG_SCENE__`)** | PASS | **0** overlapping visible tip/bracket/callout labels (2D SAT OBB), **0** rotated 4-corner OBB clippings outside `[0, widthPt] × [0, heightPt]` or margins, **100%** of enabled track headers rendered (zero overlap vs. labels or `genomeMap`), **0** clipped HPD bars, max metadata/heatmap row y-alignment error **`5.7e-14 pt`** (`<= 0.01 pt`) including collapsed clade `[yTop, yBottom]` bands, **0** legend overlaps |
| **Gate 4d: Real Browser PDF/SVG Audit & 300 DPI SSIM Parity** | PASS | **11/11** browser-downloaded PDFs passed `pdffonts` (embedded CID TrueType Liberation Sans), hardened `pdftotext` (100% verbatim tips/brackets/callouts + axes + ALL enabled track headers + ALL legend strings), `pypdf` (**0** `/Image` XObjects), and `scikit-image` SSIM **`>= 0.95`** (`0.9548–0.9949`) |

---

## 2. Per-Fixture Real Browser PDF Audit & 300 DPI SSIM Results

| Fixture / Preset | Layout | Label Mode | Branch Width | Physical Size | PDF Size | `pdffonts` | `pdftotext` (All Visible) | Track Headers | `/Image` XObjects | 300 DPI SSIM | Mean RGB Diff |
| --- | --- | --- | :---: | --- | ---: | --- | :---: | :---: | :---: | :---: | ---: |
| `beast_mcc_80_174mm` | Time-scaled | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 47.0 KB | CID TrueType (`emb=yes`) | 59 / 59 | 4 / 4 | 0 | **0.9611** | 2.64 |
| `beast_mcc_80_174mm_autofit` | Time-scaled (Auto-Fit) | `all` (Auto) | `0.65 pt` | `174 × 294.87 mm` | 47.9 KB | CID TrueType (`emb=yes`) | **112 / 112** (80/80 tips) | 4 / 4 | 0 | **0.9653** | 2.66 |
| `beast_mcc_80_85mm` | Time-scaled | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 45.6 KB | CID TrueType (`emb=yes`) | 57 / 57 | 4 / 4 | 0 | **0.9548** | 2.78 |
| `ml_outbreak_205_11orf_174mm` | Rectangular (Clean Figure) | `clade-brackets` (`Monophyletic`) | `0.65 pt` | `174 × 125 mm` | 68.1 KB | CID TrueType (`emb=yes`) | **44 / 44** (6/6 clades) | 4 / 4 | 0 | **0.9675** | 1.69 |
| `ml_outbreak_205_11orf_collapsed_174mm` | Rectangular (Collapsed 203-tip clade) | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 28.1 KB | CID TrueType (`emb=yes`) | **40 / 40** (`Collapsed clade (203 tips)`) | 4 / 4 | 0 | **0.9907** | 0.58 |
| `outbreak_5000_174mm` | Rectangular | **`clade-brackets`** (`Monophyletic`) | **`0.16 pt`** | `174 × 125 mm` | 235.1 KB | CID TrueType (`emb=yes`) | **48 / 48** (13 pure clades across 5 lineages) | 6 / 6 | 0 | **0.9580** | 2.77 |
| `outbreak_5000_focal_174mm` | Rectangular | **`focal`** (Callouts) | **`0.16 pt`** | `174 × 125 mm` | 233.9 KB | CID TrueType (`emb=yes`) | **43 / 43** (8/8 70-char tips) | 6 / 6 | 0 | **0.9603** | 2.57 |
| `polytomy_edge_85mm` | Rectangular | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 23.8 KB | CID TrueType (`emb=yes`) | 21 / 21 | — | 0 | **0.9802** | 1.41 |
| `polytomy_edge_circular_174mm` | Circular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 17.3 KB | CID TrueType (`emb=yes`) | **18 / 18** (17/17 tips) | — | 0 | **0.9949** | 0.42 |
| `recomb_viral_30kb_174mm` | Rectangular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 41.9 KB | CID TrueType (`emb=yes`) | 76 / 76 | 4 / 4 | 0 | **0.9592** | 2.97 |
| `recomb_viral_30kb_a4` | Rectangular | `all` (Auto) | `0.75 pt` | `297 × 210 mm` | 41.4 KB | CID TrueType (`emb=yes`) | 79 / 79 | 4 / 4 | 0 | **0.9802** | 1.68 |

---

## 3. v0.4 Publication Integrity Verification Checklist

1. **Explicit Branch-Length Units & `Time-Scaled` Axis Guard**: ML substitution trees (`ml_outbreak_205_11orf`) infer `branchUnit = 'substitutions'`, disable `Time-Scaled` with explicit tooltip, and render non-duplicate substitution scale bars (`0.002`). BEAST time-scaled trees (`Outbreak BEAST`, `beast_mcc_80`) keep `branchUnit = 'years'` across ladderize/reroot and emit strictly distinct ordered calendar ticks (`2020–2024`).
2. **Dataset-Level Support Semantics**: Generic numeric Newick trees default conservatively to `Support` (`0–1` or `0–100`) instead of `Posterior`, strictly distinguishing `0`, unlabeled `""`, and non-numeric Node IDs. Switching `Support Type` (`Support` / `Posterior` / `SH-aLRT` / `Bootstrap` / `Node ID`) and `Support Scale` propagates across Branch Inspector, tooltips, legend, `.vphy`, and PDF/SVG exports (`Node ID` hides support dots & legend entries).
3. **`Autapomorphy` vs `Synapomorphy`**: Single-tip `CI === 1.0` mutations display `Autapomorphy`; internal clade `CI === 1.0` mutations display `Synapomorphy`; `CI < 1.0` mutations display `Homoplasy ×N`.
4. **Collapsed Clade Row Synchronization & Naming**: Collapsing the 203-tip sister clade (raw Newick label `"1"`) renders 3 visible rows (`2 tips + 1 collapsed`), labels the wedge **`Collapsed clade (203 tips)`**, and locks the wedge triangle, categorical vertical proportion stacks, continuous clade median block, and shaded SNP clade consensus band to identical `[yTop, yBottom]` coordinates (`SSIM = 0.9907`).
5. **`Clean Figure` vs `Current View` Exports**: Default PDF/SVG/PNG export strips active TempEst orange selections without clearing the interactive workspace; toggling `Include Active Selections (Current View)` retains selections and adds `Highlight: ● Selected / Outliers` to the legend.
6. **Honest Bracket Grouping (`Monophyletic Clades` vs `Contiguous Runs`)**: Default `Monophyletic Clades` groups only maximal pure monophyletic internal nodes (invariant under ladderize `up`/`down`); `Contiguous Runs` is explicitly selectable with live coverage summaries (`13 monophyletic clades · ...`) and optional figure caption.
7. **High-Cardinality Metadata Guard & Legend Overflow Transparency**: Categorical columns with `> 12` unique values (e.g., `division · 22`) are auto-skipped on load (zero default overflow), with unique counts shown in the sidebar and explicit overflow warnings + 1-click `Expand Legend` / `Omit Key` actions when manually enabled.
8. **Full GFF3 ORF Navigation & Genome Zoom/Pan**: All 11 GFF3 ORFs (`C`, `prM`, `E`, `NS1`–`NS5`) render as interactive pills (or `Jump to ORF…` dropdown when `> 14`), direct canvas ORF clicks zoom straight to the ORF, and `◀` / `▶` pan + `Zoom ÷2` / `Zoom ×2` + `Full Genome` work cleanly.
9. **`Fit Width` Viewport Mode**: `Fit Page`, `Fit Width`, and `100%` toolbar buttons decouple viewport navigation from export page size, auto-switching to top-anchored `Fit Width` when `Auto-Fit Height` produces a tall page (`heightPt > 1.8 × widthPt`).

---

## 4. Inspectable Vector Proofs & Rendered Artifacts (`qa/reports/`)

### Downloadable Vector Proofs (`qa/reports/proofs/`)
- `qa/reports/proofs/beast_mcc_80_174mm_autofit.pdf` (47,908 B) & `qa/reports/proofs/beast_mcc_80_174mm_autofit.svg` (107,258 B)
- `qa/reports/proofs/ml_outbreak_205_11orf_174mm.pdf` (68,107 B)
- `qa/reports/proofs/ml_outbreak_205_11orf_collapsed_174mm.pdf` (28,060 B) & `qa/reports/proofs/ml_outbreak_205_11orf_collapsed_174mm.svg` (19,205 B)
- `qa/reports/proofs/recomb_viral_30kb_a4.pdf` (41,395 B) & `qa/reports/proofs/recomb_viral_30kb_a4.svg` (151,900 B)
- `qa/reports/proofs/outbreak_5000_174mm.pdf` (235,142 B)
- `qa/reports/proofs/outbreak_5000_focal_174mm.pdf` (233,930 B)

### 300 DPI Rendered PNGs & UI Captures (`qa/reports/`)
- `render_300dpi_ml_outbreak_205_11orf_174mm.png`, `render_300dpi_ml_outbreak_205_11orf_collapsed_174mm.png`
- `render_300dpi_beast_mcc_80_174mm_autofit.png`, `render_300dpi_beast_mcc_80_174mm.png`, `render_300dpi_beast_mcc_80_85mm.png`
- `render_300dpi_outbreak_5000_174mm.png`, `render_300dpi_outbreak_5000_focal_174mm.png`
- `render_300dpi_polytomy_edge_85mm.png`, `render_300dpi_polytomy_edge_circular_174mm.png`
- `render_300dpi_recomb_viral_30kb_a4.png`, `render_300dpi_recomb_viral_30kb_174mm.png`
- `ui_demo_outbreak.png`, `ui_demo_recomb.png`, `ui_fixture_recomb30kb.png`, `ui_outbreak_5000_focal.png`, `ui_ml_205_collapsed.png`
- `qa_summary.json`
