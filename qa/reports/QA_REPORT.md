# viralphy v0.5 — Editorial Design System, UX Ergonomics & Vector Storytelling QA Report

All automated gates executed cleanly via `bash qa/run_qa.sh` against the production build (`apps/web/dist`) served locally on `http://127.0.0.1:4173`.

---

## 1. Gate Summary

| Gate | Status | Verified Metrics |
| --- | --- | --- |
| **Gate 0: Typecheck & Deterministic Fixtures** | PASS | 5/5 workspace packages pass `tsc --noEmit`; 10 torture fixtures (`qa/fixtures/generated/`) + 4 synthetic 205-tip ML 11-ORF fixtures (`qa/fixtures/ml_outbreak_205_11orf/`) verified identical SHA-256 across repeated runs |
| **Gate 1: Core & Demo Unit Tests** | PASS | **23/23** Vitest tests passed (`core.test.ts` 21 + `datasets.test.ts` 2): Newick, BEAST NEXUS, Auspice JSON, FASTA, GFF3, TSV/CSV + fuzzy diagnostics, recombination TSV, TempEst + O(N) best-fit root, Fitch parsimony NT/AA mutations, `Autapomorphy` vs `Synapomorphy` vs `Homoplasy`, explicit `branchUnit` & dataset `SupportType`/`SupportScale`, `validateSearchRegex`, `reconstructBranchTraitStates` (`Exact Clade Consensus` vs `Fitch Ancestral`), and complete v0.5 `.vphy` session round-trip |
| **Gate 2: Headless Vector Export (`@viralphy/exporter-vector`)** | PASS | **14/14** Vitest tests passed: `At Tips` vs `Aligned` placement, `XS`/`S`/`M`/`L` dynamic tip visibility, non-overlapping right-hand bracket lane + `8%` clade washes, `Curved` Bezier & `Slanted` vector paths with verified native PDF `c` cubic Bezier operators (`> 200` curves), Tip-Node Colour + Shape markers (`0` `/Image` XObjects), `Spotlight Mode` background dimming & `Clean Figure` export preservation, collapsed-clade `#F1F5F9` NA stack parity & SNP `N sequences collapsed` caption + polymorphic rug ticks, harmonized flat GFF3 ORF schematic (`rx <= 1.0 pt`), and `pdffonts`/`pdftotext`/`pypdf` audits |
| **Gate 3: Production Build, CSP & `_headers`** | PASS | `vite build` with `base: './'`, relative `./assets/` paths, strict `connect-src 'none'` CSP in both `apps/web/dist/index.html` and `apps/web/dist/_headers`, `40.50 kB` Web Worker bundle |
| **Gate 4a: Zero Network Egress & Runtime Cleanliness** | PASS | **0** external network requests across 3 built-in demos + 5 torture/regression fixtures + v0.5 presets; **0** console errors; **0** uncaught page errors |
| **Gate 4b: 5,000-Tip Performance Gate** | PASS | Web Worker parse (`outbreak_5000.nwk` + `.tsv`): **98.7 ms** (`< 1,500 ms`); SceneGraph layout: **42.0 ms**; scroll/Ctrl+Wheel zoom/pan median frame time: **16.6 ms** (`< 16.7 ms` 60 Hz budget, p95 `16.9 ms`) |
| **Gate 4c: Geometry Invariant Gate (`window.__DEBUG_SCENE__`)** | PASS | **0** overlapping visible tip/bracket/callout labels (2D SAT OBB), **0** bracket lane overlaps with tree/tracks/SNP/legend, **0** rotated 4-corner OBB clippings outside `[0, widthPt] × [0, heightPt]` or margins, **100%** of enabled track headers rendered, **0** clipped HPD bars, max metadata/heatmap row y-alignment error **`5.7e-14 pt`** (`<= 0.01 pt`) including collapsed clade `[yTop, yBottom]` bands, **0** legend overlaps |
| **Gate 4d: Real Browser PDF/SVG Audit & 300 DPI SSIM Parity** | PASS | **13/13** browser-downloaded PDFs passed `pdffonts` (embedded CID TrueType Liberation Sans), hardened `pdftotext` (100% verbatim tips/brackets/callouts + axes + ALL enabled track headers + ALL legend strings), `pypdf` (**0** `/Image` XObjects), and `scikit-image` SSIM **`>= 0.95`** (`0.9521–0.9953`) |

---

## 2. Per-Fixture Real Browser PDF Audit & 300 DPI SSIM Results

| Fixture / Preset | Layout | Label Mode | Branch Width | Physical Size | PDF Size | `pdffonts` | `pdftotext` (All Visible) | Track Headers | `/Image` XObjects | 300 DPI SSIM | Mean RGB Diff |
| --- | --- | --- | :---: | --- | ---: | --- | :---: | :---: | :---: | :---: | ---: |
| `beast_mcc_80_174mm` | Time-scaled | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 46.0 KB | CID TrueType (`emb=yes`) | 59 / 59 | 4 / 4 | 0 | **0.9736** | 2.24 |
| `beast_mcc_80_174mm_autofit` | Time-scaled (Auto-Fit) | `all` (Auto) | `0.65 pt` | `174 × 280.16 mm` | 46.8 KB | CID TrueType (`emb=yes`) | **112 / 112** (80/80 tips) | 4 / 4 | 0 | **0.9697** | 2.46 |
| `beast_mcc_80_85mm` | Time-scaled | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 44.7 KB | CID TrueType (`emb=yes`) | 57 / 57 | 4 / 4 | 0 | **0.9521** | 3.27 |
| `ml_outbreak_205_11orf_174mm` | Rectangular (Surveillance Matrix) | `clade-brackets` (`Monophyletic`) | `0.65 pt` | `174 × 125 mm` | 66.8 KB | CID TrueType (`emb=yes`) | **50 / 50** (6/6 clades) | 4 / 4 | 0 | **0.9860** | 1.19 |
| `ml_outbreak_205_11orf_collapsed_174mm` | Rectangular (Collapsed 203-tip clade) | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 28.3 KB | CID TrueType (`emb=yes`) | **40 / 40** (`Collapsed clade (203 tips)`) | 4 / 4 | 0 | **0.9929** | 0.47 |
| `ml_outbreak_205_editorial_minimal_174mm` | Rectangular (`Curved` + Tip Markers) | `clade-brackets` (`Monophyletic`) | `0.65 pt` | `174 × 125 mm` | 53.3 KB | CID TrueType (`emb=yes`) | **30 / 30** (0 side heatmaps) | — | 0 | **0.9934** | 0.58 |
| `ml_outbreak_205_spotlight_focus_174mm` | Rectangular (`Spotlight: G6`) | `focal` (`31/31` callouts) | `0.65 pt` | `174 × 125 mm` | 64.8 KB | CID TrueType (`emb=yes`) | **53 / 53** (`Spotlight: G6`) | 2 / 2 | 0 | **0.9878** | 1.18 |
| `outbreak_5000_174mm` | Rectangular | **`clade-brackets`** (`Monophyletic`) | **`0.16 pt`** | `174 × 125 mm` | 229.4 KB | CID TrueType (`emb=yes`) | **61 / 61** (13 clades / 5 lineages) | 6 / 6 | 0 | **0.9717** | 2.54 |
| `outbreak_5000_focal_174mm` | Rectangular | **`focal`** (Callouts) | **`0.16 pt`** | `174 × 125 mm` | 228.9 KB | CID TrueType (`emb=yes`) | **43 / 43** (8/8 70-char tips) | 6 / 6 | 0 | **0.9785** | 2.02 |
| `polytomy_edge_85mm` | Rectangular | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 23.1 KB | CID TrueType (`emb=yes`) | 21 / 21 | — | 0 | **0.9759** | 1.55 |
| `polytomy_edge_circular_174mm` | Circular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 16.4 KB | CID TrueType (`emb=yes`) | **18 / 18** (17/17 tips) | — | 0 | **0.9953** | 0.37 |
| `recomb_viral_30kb_174mm` | Rectangular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 40.2 KB | CID TrueType (`emb=yes`) | 76 / 76 | 4 / 4 | 0 | **0.9650** | 2.59 |
| `recomb_viral_30kb_a4` | Rectangular | `all` (Auto) | `0.72 pt` | `297 × 210 mm` | 39.8 KB | CID TrueType (`emb=yes`) | 79 / 79 | 4 / 4 | 0 | **0.9802** | 1.54 |

---

## 3. v0.5 Editorial Design System, UX Ergonomics & Storytelling Verification Checklist

1. **Core UX Ergonomics & Reversible Controls**:
   - Promoted **`Save .vphy`** to a dedicated top-bar button beside `Export PDF`; verified real `.vphy` download + re-upload restores all v0.5 settings (`editorialPreset`, `palette`, `branchGeometry`, `branchColorMode`, `tipAlignment`, `tipFontSize`, `tipNodeColorBy`, `tipNodeShapeBy`, `spotlight`, `supportLabelDisplay`, `showCladeWashes`, `expandLegendRows`).
   - Verified **`Esc`**, empty canvas click, and floating **`Clear selection ×`** pill reset branch inspection, search highlights, and TempEst brush cleanly.
   - Verified reversible two-state legend expansion toggle (`Show all categories` ↔ `Compact legend`) in both Figure Style and overflow notices.
   - Switched mouse wheel to design-tool conventions (`Wheel` = vertical scroll, `Shift + Wheel` = horizontal scroll, `Cmd/Ctrl + Wheel` / trackpad pinch = cursor-anchored zoom) while maintaining `< 16.7 ms` median frame times on 5,000 tips.
   - Relabeled genome zoom buttons to universal **`Full`**, `◀`, `▶`, **`−`**, **`+`** (preserving 2× step).
   - Verified collapsible **`DEMO DATASETS (3) ▸`** accordion auto-collapsing on user file upload with pinned import diagnostics (`205/205 matched`, `14 zero-len`), inline invalid-regex feedback (`[`) retaining prior hits, clipped focal callout counts (`X/Y focal callouts`), and explicit TempEst `Rate (Slope)` units (`yr/yr` on time-trees, `subs/site/yr` on ML trees).
2. **Tip Alignment, Sizing & Non-Overlapping Right-Hand Brackets**:
   - Verified **`At Tips`** vs **`Aligned`** placement with zero collision against adjacent metadata tracks.
   - Verified **`Tip Font Size`** (`Auto`, `XS` 4.5 pt, `S` 5.5 pt, `M` 7.0 pt, `L` 9.0 pt) dynamically scaling vertical placement thresholds.
   - Dedicated non-overlapping right-hand bracket lane (`regions.brackets`) with editorial vertical rules, bold clade labels + muted count subtext, and optional `8%` tint full-width clade background washes strictly in `background`.
3. **Unified Publication Design System & Collapsed-Clade Polish**:
   - Strict Liberation Sans typographic ladder, curated editorial palettes (`Nature Editorial` default, `Okabe-Ito`, `Monochrome + Accent`, `Viridis Soft`), flat harmonized GFF3 genome backbone (`rx <= 1.0 pt`), borderless row-tightened SNP alignment, `#F1F5F9` NA fraction parity in collapsed categorical stacks, and centered `N sequences collapsed` caption + polymorphic rug ticks inside collapsed SNP bands.
   - Eliminated Canvas 2D sub-pixel moiré seams between adjacent `track-cell` rectangles, raising 300 DPI SSIM across multi-track figures by `+0.012` to `+0.019`.
4. **Editorial Visual Showpieces (1:1 Canvas / SVG / PDF Parity)**:
   - **`Editorial Minimal`** (`ml_outbreak_205_editorial_minimal_174mm`, **SSIM = 0.9934**): `Nature Editorial` palette, native cubic Bezier `Curved` branches (Canvas `bezierCurveTo`, SVG `C`, PDF `c`), `Fitch Ancestral` branch coloring, `Tip Node Colour` (`clade`) + `Tip Node Shape` (`state`, 5 vector shapes with `0.45 pt` `#FFFFFF` halo), zero side heatmaps.
   - **`Spotlight Focus`** (`ml_outbreak_205_spotlight_focus_174mm`, **SSIM = 0.9878**): dims non-focal background (`#CBD5E1`, `0.35 pt`) while highlighting focal clade `G6` + ancestral path at full weight with `31/31` focal tip callouts and `Spotlight: G6 · background dimmed` legend note, preserved cleanly in `Clean Figure` PDF/SVG exports.
   - **`Surveillance Matrix`** (`ml_outbreak_205_11orf_174mm`, **SSIM = 0.9860**): `Orthogonal` branches, `Aligned` layout, harmonized metadata strips, flat GFF3 ORF/SNP track, and right-hand editorial brackets.

---

## 4. Inspectable Vector Proofs & Rendered Artifacts (`qa/reports/`)

### Downloadable Vector Proofs (`qa/reports/proofs/`)
- `qa/reports/proofs/ml_outbreak_205_editorial_minimal_174mm.pdf` (54,570 B) & `qa/reports/proofs/ml_outbreak_205_editorial_minimal_174mm.svg` (115,274 B)
- `qa/reports/proofs/ml_outbreak_205_spotlight_focus_174mm.pdf` (66,372 B) & `qa/reports/proofs/ml_outbreak_205_spotlight_focus_174mm.svg` (173,574 B)
- `qa/reports/proofs/ml_outbreak_205_11orf_174mm.pdf` (68,397 B)
- `qa/reports/proofs/ml_outbreak_205_11orf_collapsed_174mm.pdf` (28,963 B) & `qa/reports/proofs/ml_outbreak_205_11orf_collapsed_174mm.svg` (23,702 B)
- `qa/reports/proofs/beast_mcc_80_174mm_autofit.pdf` (47,910 B) & `qa/reports/proofs/beast_mcc_80_174mm_autofit.svg` (107,115 B)
- `qa/reports/proofs/recomb_viral_30kb_a4.pdf` (40,751 B) & `qa/reports/proofs/recomb_viral_30kb_a4.svg` (145,192 B)
- `qa/reports/proofs/outbreak_5000_174mm.pdf` (234,950 B)
- `qa/reports/proofs/outbreak_5000_focal_174mm.pdf` (234,375 B)

### 300 DPI Rendered PNGs & UI Captures (`qa/reports/`)
- `render_300dpi_ml_outbreak_205_editorial_minimal_174mm.png`, `render_300dpi_ml_outbreak_205_spotlight_focus_174mm.png`
- `render_300dpi_ml_outbreak_205_11orf_174mm.png`, `render_300dpi_ml_outbreak_205_11orf_collapsed_174mm.png`
- `render_300dpi_beast_mcc_80_174mm_autofit.png`, `render_300dpi_beast_mcc_80_174mm.png`, `render_300dpi_beast_mcc_80_85mm.png`
- `render_300dpi_outbreak_5000_174mm.png`, `render_300dpi_outbreak_5000_focal_174mm.png`
- `render_300dpi_polytomy_edge_85mm.png`, `render_300dpi_polytomy_edge_circular_174mm.png`
- `render_300dpi_recomb_viral_30kb_a4.png`, `render_300dpi_recomb_viral_30kb_174mm.png`
- `ui_demo_outbreak.png`, `ui_demo_recomb.png`, `ui_fixture_recomb30kb.png`, `ui_outbreak_5000_focal.png`, `ui_ml_205_collapsed.png`, `ui_ml_205_editorial_minimal.png`, `ui_ml_205_spotlight_focus.png`
- `qa_summary.json`
