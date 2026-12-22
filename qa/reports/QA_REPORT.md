# viralphy v0.8 — Figure Integrity, `.vphy` v2 Session Reproducibility, Study Isolates & Decoupled Journal Profiles QA Report

All automated gates executed cleanly via `bash qa/run_qa.sh` against the production build (`apps/web/dist`) served locally on `http://127.0.0.1:4173`.

---

## 1. Gate Summary

| Gate | Status | Verified Metrics |
| --- | --- | --- |
| **Gate 0: Typecheck & Deterministic Fixtures** | PASS | 5/5 workspace packages pass `tsc --noEmit`; 10 torture fixtures (`qa/fixtures/generated/`) + 4 synthetic 205-tip ML 11-ORF fixtures (`qa/fixtures/ml_outbreak_205_11orf/`) + 3 new synthetic v0.8 fixtures (`v08_spotlight_identity_12`, `v08_ambiguous_support_6`, `v08_dense_205_stress`) verified identical SHA-256 across repeated runs |
| **Gate 1: Core, Scientific Oracle & Demo Unit Tests** | PASS | **36/36** Vitest tests passed (`core.test.ts` 34 + `datasets.test.ts` 2): v0.8 static Journal Profile Registry (`schemaVersion: 1`, `revision: 2026-12-22.1`, Generic + 9 verified profiles, source URLs & `checked: 2026-12-22`), Fixture B ambiguous support (`0`, `1`, `0.732`, unlabeled, non-numeric node IDs, dual `SH-aLRT/UFBoot`), Fixture A `.vphy` v2 stable tip-ID clade identity across ladderize/reroot/nested focus + `Return to Full Tree` + legacy v1 fallback + Style Template privacy strip, 4-scope count algebra (`source`, `active`, `rendered`, `exportScope`, `3/4 matched` drop-T08 test), clause-based `generateStructuredCaption`, purely visual `generateAltText`, privacy-safe technical report, plus all v0.1–v0.7 scientific oracles |
| **Gate 2: Headless Vector Export (`@viralphy/exporter-vector`)** | PASS | **22/22** Vitest tests passed: Fixture A Spotlight Callout-Attached Cells (`callout-cells`, `<= 0.5 pt` alignment, duplicate `Shared` names, missing `T08` shape hollow ring, `'Focal samples'` title) & Full-Context Tracks (`full-context`, outer-edge leaders), Study Isolates BoldItalic (`LiberationSans-BoldItalic.ttf`, `emb: yes`) + upright suffixes, non-monophyletic `T03+T04` Contiguous Runs vs Monophyletic Clades; Fixture C 205-tip stress Fit-Feasibility (`~434 mm` at `5 pt` without pruning), sequential journal profile switching (`nature-main → nature-comms → nature-micro`), strict numeric boundary matrix (`0.25 pt` Nature vs BMC, `8 pt` panel vs ordinary text, `7.99/8.00/12.00/12.01 pt` PLOS + Liberation Sans advisory + working master, `17 MB` vs `14 MB` ASM Initial Review), locked full-source category colours, and zero `SENTINEL_EXCLUDED_999` / `SENTINEL_CAT_999` SVG/PDF leakage |
| **Gate 3: Production Build, CSP & `_headers`** | PASS | `vite build` with `base: './'`, relative `./assets/` paths, strict `connect-src 'none'` CSP in both `apps/web/dist/index.html` and `apps/web/dist/_headers`, `wrangler.jsonc` `"previews": {}` preserved, `65.31 kB` Web Worker bundle |
| **Gate 4a: Zero Network Egress & Runtime Cleanliness** | PASS | **0** external network requests across 3 built-in demos + 7 torture/regression fixtures + all 6 editorial presets + journal profile switches + fresh browser context `.vphy` v1 & v2 reloads; **0** console errors; **0** uncaught page errors |
| **Gate 4b: 5,000-Tip Performance Gate** | PASS | Web Worker parse (`outbreak_5000.nwk` + `.tsv`): **107.7 ms** (`< 1,500 ms`); SceneGraph layout: **67.2 ms**; scroll/Ctrl+Wheel zoom/pan median frame time: **16.6 ms** (p95 `17.1 ms`) |
| **Gate 4c: Geometry Invariant Gate (`window.__DEBUG_SCENE__`)** | PASS | **0** overlapping visible tip/bracket/callout labels (2D SAT OBB), **0** Spotlight callout cell vertical misalignments (`<= 0.5 pt`), **0** unaligned full-height metadata strips beyond displaced focal labels, **0** overlapping or clipped mutation pills / multi-tier lollipops, **0** rotated 4-corner OBB clippings outside margins, **100%** of enabled track headers & circular ring labels rendered verbatim, **0** clipped HPD bars, max metadata/heatmap row y-alignment error **`5.7e-14 pt`** (`<= 0.01 pt`), **0** legend overlaps |
| **Gate 4d: Real Browser PDF/SVG Audit, 300 DPI SSIM & `.vphy` Parity** | PASS | **23/23** browser-downloaded PDFs passed `pdffonts` (embedded CID TrueType Arial-metric Liberation Sans 2.1.5 **Regular, Bold, Italic, and BoldItalic**), hardened `pdftotext` (100% verbatim visible strings + zero `SENTINEL_EXCLUDED_999` leakage), `pypdf` (**0** `/Image` XObjects), and `scikit-image` SSIM **`>= 0.95`** (`0.9640–0.9941`); fresh-context `.vphy` v0.7 parity **`SSIM = 1.00000`** (`>= 0.99`); fresh-context v0.8 focused-subtree `.vphy` v2 parity **`SSIM = 1.00000`** (`>= 0.999`, mean RGB diff `0.000`) |

---

## 2. Per-Fixture Real Browser PDF Audit & 300 DPI SSIM Results

| Fixture / Preset | Layout | Label Mode | Branch Width | Physical Size | PDF Size | `pdffonts` | `pdftotext` (All Visible) | Track Headers | `/Image` XObjects | 300 DPI SSIM |
| --- | --- | --- | :---: | --- | ---: | --- | :---: | :---: | :---: | :---: |
| `beast_mcc_80_174mm` | Time-scaled | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 46.1 KB | CID TrueType (`emb=yes`) | 59 / 59 | 4 / 4 | 0 | **0.9724** |
| `beast_mcc_80_174mm_autofit` | Time-scaled (Auto-Fit) | `all` (Auto) | `0.65 pt` | `174 × 280.16 mm` | 46.8 KB | CID TrueType (`emb=yes`) | **112 / 112** (80/80 tips) | 4 / 4 | 0 | **0.9658** |
| `beast_mcc_80_85mm` | Time-scaled | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 44.7 KB | CID TrueType (`emb=yes`) | 57 / 57 | 4 / 4 | 0 | **0.9644** |
| `demo2_wildlife_paramyxo_circular_v07_174mm` | Circular (`3 Rings`) | `all` (**27/27 verbatim, 0 `…`**) | `0.65 pt` | `174 × 125 mm` | 39.8 KB | CID TrueType (`emb=yes`) | **56 / 56** | 3 / 3 | 0 | **0.9878** |
| `demo3_recomb_multitier_lollipops_174mm` | Rectangular (`Lineage Mutations`) | `all` + 3-tier clustered `ORF1a` lollipops | `0.72 pt` | `297 × 210 mm` | 36.9 KB | CID TrueType (`emb=yes`) | **79 / 79** | — | 0 | **0.9889** |
| `ml_outbreak_205_11orf_174mm` | Rectangular (`Surveillance Matrix`) | `clade-brackets` (`Monophyletic`) | `0.65 pt` | `174 × 125 mm` | 66.8 KB | CID TrueType (`emb=yes`) | **50 / 50** (6/6 clades) | 4 / 4 | 0 | **0.9865** |
| `ml_outbreak_205_11orf_collapsed_174mm` | Rectangular (Collapsed 203-tip clade) | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 28.3 KB | CID TrueType (`emb=yes`) | **40 / 40** | 4 / 4 | 0 | **0.9929** |
| `ml_outbreak_205_editorial_minimal_174mm` | Rectangular (`Editorial Minimal`) | `clade-brackets` (`Monophyletic`) | `0.65 pt` | `174 × 125 mm` | 53.3 KB | CID TrueType (`emb=yes`) | **30 / 30** | — | 0 | **0.9940** |
| `ml_outbreak_205_spotlight_focus_174mm` | Rectangular (`Spotlight Callout Cells: G6`) | `focal` (`31/31` callout-attached cells) | `0.65 pt` | `174 × 125 mm` | 68.2 KB | CID TrueType (`emb=yes`) | **54 / 54** (`Focal samples` + `Spotlight: G6`) | 2 / 2 | 0 | **0.9858** |
| `ml_outbreak_205_lineage_mutations_174mm` | Rectangular (`Lineage Mutations`) | `clade-brackets` + inline pills + top lollipop | `0.65 pt` | `174 × 125 mm` | 65.3 KB | CID TrueType (`emb=yes`) | **55 / 55** | — | 0 | **0.9850** |
| `ml_outbreak_205_circular_rings_174mm` | Circular (`4 Concentric Rings`) | `all` (`69/205` radial tips) | `0.65 pt` | `174 × 125 mm` | 119.2 KB | CID TrueType (`emb=yes`) | **99 / 99** | 4 / 4 | 0 | **0.9825** |
| `ml_outbreak_205_classic_monograph_174mm` | Rectangular (`Classic Monograph`) | `all` (`At Tips`) + custom clade callout | `Support-by-Weight` | `174 × 125 mm` | 28.7 KB | CID TrueType (`emb=yes`) | **52 / 52** | — | 0 | **0.9826** |
| `outbreak_5000_174mm` | Rectangular | **`clade-brackets`** (`Monophyletic`) | **`0.16 pt`** | `174 × 125 mm` | 229.5 KB | CID TrueType (`emb=yes`) | **61 / 61** (13 clades / 5 lineages) | 6 / 6 | 0 | **0.9727** |
| `outbreak_5000_focal_174mm` | Rectangular | **`focal`** (Callouts) | **`0.16 pt`** | `174 × 125 mm` | 226.8 KB | CID TrueType (`emb=yes`) | **35 / 35** | 6 / 6 | 0 | **0.9733** |
| `polytomy_edge_85mm` | Rectangular | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 23.1 KB | CID TrueType (`emb=yes`) | 21 / 21 | — | 0 | **0.9795** |
| `polytomy_edge_circular_174mm` | Circular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 23.7 KB | CID TrueType (`emb=yes`) | **21 / 21** | — | 0 | **0.9941** |
| `recomb_viral_30kb_174mm` | Rectangular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 40.2 KB | CID TrueType (`emb=yes`) | 76 / 76 | 4 / 4 | 0 | **0.9640** |
| `recomb_viral_30kb_a4` | Rectangular | `all` (Auto) | `0.72 pt` | `297 × 210 mm` | 39.8 KB | CID TrueType (`emb=yes`) | 79 / 79 | 4 / 4 | 0 | **0.9804** |
| `v07_iqtree_protein_panel_a_174mm` | Rectangular (`IQ-TREE + .faa + // + Panel a`) | `all` (**Italic**, pipe-split, `_` cleaned) | `0.65 pt` | `174 × 125 mm` | 36.5 KB | CID TrueType Reg + Bold + **Italic** (`emb=yes`) | **46 / 46** | 2 / 2 | 0 | **0.9891** |
| `v08_spotlight_identity_callout_cells` | Rectangular (`Spotlight Callout Cells`) | `focal` (`6/6` tipId-matched callout cells) | `0.65 pt` | `174 × 58 mm` | 24.3 KB | CID TrueType (`emb=yes`) | **28 / 28** (`Focal samples`, `Shared`, `T08` NA) | 2 / 2 | 0 | **0.9854** |
| `v08_spotlight_identity_full_context` | Rectangular (`Spotlight Full Context`) | `focal` (outer-edge leaders after tracks) | `0.65 pt` | `174 × 58 mm` | 23.8 KB | CID TrueType (`emb=yes`) | **28 / 28** (`Focal samples`, full strip before labels) | 2 / 2 | 0 | **0.9855** |
| `v08_study_isolates_bold_italic` | Rectangular (`Study Isolates` preset) | `all` (6 **BoldItalic** + 6 Italic + upright `(A)–(F)`) | `0.70 pt` | `174 × 110 mm` | 32.2 KB | CID TrueType Reg + Bold + Italic + **BoldItalic** (`emb=yes`) | **25 / 25** (`Focus-04 (A)`, `Ref-01 (A)`, key) | — | 0 | **0.9875** |
| `v08_focused_subtree_clean` | Rectangular (37-tip Focused Subtree) | `all` (Clean Figure, **0 sentinel leakage**) | `0.65 pt` | `174 × 125 mm` | 30.4 KB | CID TrueType (`emb=yes`) | **67 / 67** (0 `SENTINEL_EXCLUDED_999` / `SENTINEL_CAT_999`) | 2 / 2 | 0 | **0.9822** |

---

## 3. v0.8 Release Checklist & Explicit v0.9 Deferrals

1. **P0 · Spotlight Callout-to-Metadata Association**:
   - Callout-attached metadata cells (`callout-cells`, default) key every cell strictly by immutable `tipId`, render aligned within `<= 0.5 pt` of `labelY`, title cleanly (`Focal samples` + track headers), and omit unaligned full-height strips.
   - `Full context tracks` (`full-context`) places full strips immediately adjacent to the tree at true `sourceY` and routes leader lines from the outer track edge to outer focal labels.
   - Clean Figure omits transient search/hover/brush states and warns before export with a 1-click **`Pin N samples`** action.
2. **P1 · `.vphy` v2 Session Reproducibility & Focused Subtree Restore**:
   - Persists `schemaVersion: 2`, `sourceFingerprint`, `originalTipIds`, ordered `topologyOps` (rooting, ladderize, prune, nested focus stack), stable clade identity by sorted complete descendant tip-ID sets, explicit Data-Scope Disclosure on subset saves, `"Style template only"` export stripping all sequences/topology/identifying records, legacy v1 compatibility, honest fallback with unresolved-annotation disclosure, and older journal-revision retention + `"Compare / update to latest journal rules"`.
   - Fresh-context cold reload of a focused 4-tip subtree achieves **`SSIM = 1.00000`** (`>= 0.999`) and restores all 12 source tips via **`Return to Full Tree`**.
3. **P1 · Scoped View Counts & Stale-Worker Revision Guard**:
   - Synchronizes `source`, `active`, `rendered`, and `exportScope` counts to monotonic `viewRevision` with async worker token guards across top badge, metadata panel, Branch Inspector, TempEst panel, caption builder, and export menu (`3/4 matched` verified when dropping `T08`).
4. **Study Isolates Typography & Category Colour Stability**:
   - Vendored SIL OFL 1.1 `LiberationSans-BoldItalic.ttf` across `fontkit`, Canvas 2D, SVG 1.1, and PDFKit (`emb: yes`), explicit `Study Isolates` selector (never auto-inferred), upright accession/field suffixes, `Study Isolates` editorial preset, and deterministic full-source category colours locked across focus/prune/collapse/reload.
5. **Decoupled Journal Profiles, Fit-Feasibility & Export Preflight**:
   - Static versioned JSON registry (`schemaVersion: 1`, `revision: 2026-12-22.1`, `checked: 2026-12-22`) covering `Generic` + 9 verified profiles (`nature-main`, `nature-comms`, `nature-micro`, `pnas`, `eid`, `bmc`, `asm`, `plos-pathogens`, `virus-evolution`) with `Apply suggested sizes` / `Keep my settings` / `Undo profile change`, project-local overrides, Fit-Feasibility Estimator, compact Export Preflight checklist, and verified hidden-data export privacy (zero `SENTINEL_EXCLUDED_999` / `SENTINEL_CAT_999` leakage).
6. **Clause-Based `Copy Caption`, Alt-Text Draft & Diagnostics**:
   - Independent source-grounded caption clauses with omitted-clause prompts, purely visual `Copy Alt Text`, and build/registry diagnostics + privacy-safe `Copy technical report` in the `100% Local` popover.
7. **Explicitly Deferred to v0.9**:
   - TIFF/EPS raster/vector encoders (PLOS Pathogens, Virus Evolution Production, and ASM Revision honestly report PDF as an editable working master with TIFF planned for v0.9).
   - Multi-panel Overview + Inset figure composer.

---

## 4. Inspectable Vector Proofs & Rendered Artifacts (`qa/reports/`)

### Downloadable Vector Proofs (`qa/reports/proofs/`) — 33 Files
- **v0.8 New Proofs**:
  - `qa/reports/proofs/v08_spotlight_identity_callout_cells.pdf` (24,854 B) & `.svg` (17,542 B)
  - `qa/reports/proofs/v08_spotlight_identity_full_context.pdf` (24,325 B) & `.svg` (18,434 B)
  - `qa/reports/proofs/v08_study_isolates_bold_italic.pdf` (32,964 B) & `.svg` (17,018 B)
  - `qa/reports/proofs/v08_focused_subtree_clean.pdf` (31,101 B) & `.svg` (54,101 B)
- **v0.4–v0.7 Regression Proofs (25 Files)**:
  - `demo2_wildlife_paramyxo_circular_v07_174mm`, `demo3_recomb_multitier_lollipops_174mm`, `v07_iqtree_protein_panel_a_174mm`, `ml_outbreak_205_*` (7 modes), `beast_mcc_80_174mm_autofit`, `recomb_viral_30kb_a4`, `outbreak_5000_174mm`, `outbreak_5000_focal_174mm`.

### 300 DPI Rendered PNGs & UI Captures (`qa/reports/`)
- **v0.8 New Proofs & UI**: `render_300dpi_v08_spotlight_identity_callout_cells.png`, `render_300dpi_v08_spotlight_identity_full_context.png`, `render_300dpi_v08_study_isolates_bold_italic.png`, `render_300dpi_v08_focused_subtree_clean.png`, `ui_v08_spotlight_callout_cells.png`.
- **Regression Suite**: All 19 v0.4–v0.7 300 DPI PNGs + 11 UI screenshots + `qa_summary.json`.
