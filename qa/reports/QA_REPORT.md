# viralphy v0.9 — Production Multi-Panel Composer, Lossless LZW TIFF 6.0, Separate-Panel Packaging, CVD Proofing & Complete 12-Title Journal Registry QA Report

All automated gates executed cleanly via `bash qa/run_qa.sh` against the production build (`apps/web/dist`) served locally on `http://127.0.0.1:4173`.

---

## 1. Gate Summary

| Gate | Status | Verified Metrics |
| --- | --- | --- |
| **Gate 0: Typecheck & Deterministic Fixtures** | PASS | 5/5 workspace packages pass `tsc --noEmit`; 10 torture fixtures (`qa/fixtures/generated/`) + 4 synthetic 205-tip ML 11-ORF fixtures (`qa/fixtures/ml_outbreak_205_11orf/`) + 3 synthetic v0.8/v0.9 fixtures (`v08_spotlight_identity_12`, `v08_ambiguous_support_6`, `v08_dense_205_stress`) verified identical SHA-256 across repeated runs |
| **Gate 1: Core, Scientific Oracle & Demo Unit Tests** | PASS | **42/42** Vitest tests passed (`core.test.ts` 40 + `datasets.test.ts` 2): static Journal Profile Registry bumped to `revision: 2026-12-22.2` with all **12 verified journal titles + Generic** (`nature-main`, `nature-comms`, `nature-micro`, `pnas`, `eid`, `bmc`, `asm`, `plos-pathogens`, `virus-evolution`, `embo`, `jem`, `science`), live TIFF support for PLOS/Virus Evolution/ASM, `analyzeFocalTipSelection` monophyletic vs. scattered honesty (never dropping intervening tips), ambiguity-safe recombination donor/recombinant taxon resolver (`resolveRecombinationEvents` across compound headers, cropped outgroups, RDP `Unknown (Proxy)`, safe delimiter-token fallback, and honest unknown/ambiguous handling), automatic geographic coordinate column detection (`detectCoordinateColumn` for DMS, decimal lat/lon pairs, and numeric latitude/longitude), decoupled ORF/Mutations/Recombination + density/swimlanes/donor-coloring/outgroup-crop caption clauses, `.vphy` v2 multi-panel round-trip + Style Template privacy strip, `J14` non-destructive replay/comparison of v0.8 `2026-12-22.1` rules, plus all v0.1–v0.8 scientific oracles |
| **Gate 2: Headless Vector, TIFF 6.0 LZW & ZIP Export (`@viralphy/exporter-vector`)** | PASS | **29/29** Vitest tests passed: pure-TS Baseline TIFF 6.0 + MSB-first LZW (`Compression = 5`, boundary code transitions `258 → 512 → 1024 → 2048 → 4096`) + 300/600 DPI RGB & Greyscale verified externally by Python `Pillow`, `RasterMemoryLimitError` upfront guardrail, `AbortSignal` cancellation without partial output, PNG `pHYs` DPI metadata verified by `Pillow`, Overview + Inset composition + Automatic Inset Suggestion (`>= 2.0×`) + Supplementary Atlas, decoupled horizontal Genome Strip (independent GFF3 ORFs, Mutations/SNPs, Recombination) with single non-redundant stacked header, full-genome unbiased mutation **Density** (binned histogram + Gaussian KDE + rug) / **Dots** beeswarm / genome-wide **stratified Lollipops** + per-gene filter & priority-gene branch pill sorting, staggered short-ORF external callouts (`E`, `NS6`, `NS7a`, `NS7b`, `ORFx`), dense recombination **Swimlanes** (adaptive inside-bar → open same-lane flank → `E#` fallback across `Auto`/`Recombinant`/`Event ID`/`Donor`/`Off` modes + donor/recombinant/major-parent tree-matched coloring with dashed RDP proxies & honest neutral unknowns) / **Breakpoint Dots** / **Gaussian Kernel Density + Rug**, `J10` EID Separate Panels `.zip` verified by Python `zipfile` + `audit_pdf.py` vs. PNAS Composite PDF, journal boundary gates (`J03`, `J04` Science SC1/SC2, `J05` EMBO caption budget, `J06`/`J18` PLOS pixel & 10 MB bounds, `J08` effective placed-bitmap PPI with zero warnings on pure vector artwork), and Viénot/Brettel CVD proofing matrices |
| **Gate 3: Production Build, CSP & `_headers`** | PASS | `vite build` with `base: './'`, relative `./assets/` paths, strict `connect-src 'none'` CSP in both `apps/web/dist/index.html` and `apps/web/dist/_headers`, `wrangler.jsonc` `"previews": {}` preserved, `78.01 kB` Web Worker bundle |
| **Gate 4a: Zero Network Egress, True Offline Proof & Runtime Cleanliness** | PASS | **0** external network requests across 3 built-in demos + 7 torture/regression fixtures + multi-panel/TIFF/ZIP/recombination/donor-coloring/hover-bubble/decoupled-strip/coord-detection/crop-warning/journal switches + fresh browser context `.vphy` reloads; **True Offline Proof (`context.setOffline(true)`):** full workflow (multi-file import → Overview + Inset → `.vphy` save & reload → Composite PDF → 300 DPI LZW TIFF → Separate-Panel `.zip`) completed with **0** failed requests, **0** external requests, **0** console errors, and **0** uncaught page errors |
| **Gate 4b: 5,000-Tip Performance Gate** | PASS | Web Worker parse (`outbreak_5000.nwk` + `.tsv`): **150.8 ms** (`< 1,500 ms`); SceneGraph layout: **56.5 ms**; scroll/Ctrl+Wheel zoom/pan median frame time: **16.6 ms** (p95 `20.2 ms`) |
| **Gate 4c: Geometry Invariant Gate (`window.__DEBUG_SCENE__`)** | PASS | **0** overlapping visible tip/bracket/callout labels (2D SAT OBB), **0** Spotlight callout cell vertical misalignments (`<= 0.5 pt`), **0** overlapping or clipped mutation pills / multi-tier lollipops / staggered short-ORF callouts / recombination swimlane bars & flanking labels, **0** rotated 4-corner OBB clippings outside margins, **100%** of enabled track headers & circular ring labels rendered verbatim across both Panel A & Panel B, **0** clipped HPD bars, max metadata/heatmap row y-alignment error **`<= 0.01 pt`**, **0** legend overlaps |
| **Gate 4d: Real Browser PDF/SVG/TIFF/ZIP Audits & 300 DPI SSIM** | PASS | **30/30** browser-downloaded PDFs passed `pdffonts` (embedded CID TrueType Liberation Sans **Regular, Bold, Italic, and BoldItalic**), hardened `pdftotext` (100% verbatim visible strings + zero `SENTINEL_EXCLUDED_999` leakage), `pypdf` (**0** `/Image` XObjects), and `scikit-image` SSIM **`>= 0.95`** (`0.9644–0.9941`); **3/3** real browser LZW TIFFs (`300 DPI RGB`, `300 DPI Greyscale`, `600 DPI RGB`) passed external Python `Pillow` audit + **300 DPI PDF-vs-TIFF SSIM = `0.9900`** (`J19`); EID Separate-Panels `.zip` (`Fig1a.pdf`, `Fig1b.pdf`, `caption.txt`, `manifest.json`) passed Python `zipfile` CRC + `audit_pdf.py`; Supplementary Atlas PDF passed `audit_pdf.py` (`0` `/Image` XObjects); fresh-context `.vphy` parity **`SSIM = 1.00000`** across v0.7, v0.8 focused-subtree, and v0.9 Overview + Inset |

---

## 2. Per-Fixture Real Browser PDF Audit & 300 DPI SSIM Results

| Fixture / Preset | Layout | Label Mode | Branch Width | Physical Size | PDF Size | `pdffonts` | `pdftotext` (All Visible) | Track Headers | `/Image` XObjects | 300 DPI SSIM |
| --- | --- | --- | :---: | --- | ---: | --- | :---: | :---: | :---: | :---: |
| `v09_overview_inset_nature_183mm` | **Overview + Inset (Nature `a, b`)** | Panel a (205 tips) + Panel b (37/37 aligned) | Dual scale bars (`0.005` / `0.002`) | `183 × 170 mm` | 47.7 KB | CID TrueType Reg + Bold (`emb=yes`) | **58 / 58** (`a`, `b`, `S081`–`S117`, key) | 2 / 2 | 0 | **0.9847** |
| `v09_plos_300dpi_rgb` | Rectangular (**PLOS Pathogens**, Tip Colour + Shape) | `all` (`8 pt` labels, 12/12 tips) | `0.65 pt` | `132 × 110 mm` | 20.6 KB | CID TrueType Reg + Bold (`emb=yes`) | **31 / 31** (`T01`–`T12`, key) | 2 / 2 | 0 | **0.9901** |
| `v09_recomb_donor_colored_lanes_174mm` | Rectangular (**Donor-Coloured Swimlanes + Mutation Density**) | Tree-matched donor clade hues + dashed RDP proxy + neutral grey unknown + single top header | `0.65 pt` | `174 × 155 mm` | 47.9 KB | CID TrueType Reg + Bold (`emb=yes`) | **57 / 57** (`Genome Map, Mutation Density & Recombination`, `Donor · clade, dashed = proxy`) | 4 / 4 | 0 | **0.9754** |
| `v09_mutations_density_recomb_swimlanes_174mm` | Rectangular (**Mutation Density + 11-ORF Callouts + Recomb Swimlanes**) | Full-genome histogram + KDE (168 AA) + 5 short-ORF callouts + 8 `5.4 pt` swimlanes | `0.65 pt` | `174 × 155 mm` | 47.4 KB | CID TrueType Reg + Bold (`emb=yes`) | **57 / 57** (`Genome Map, Mutation Density & Recombination`, `12/16 recomb (8 lanes)`) | 4 / 4 | 0 | **0.9750** |
| `v09_decoupled_orfs_recomb_only_174mm` | Rectangular (**Decoupled ORFs + Donor-Coloured Swimlanes**, Mutations OFF) | 11-ORF schematic + short-ORF callouts + 8 `5.4 pt` donor-coloured swimlanes (0 mutations) | `0.65 pt` | `174 × 155 mm` | 38.2 KB | CID TrueType Reg + Bold (`emb=yes`) | **55 / 55** (`Genome Map & Recombination`) | 4 / 4 | 0 | **0.9776** |
| `v09_recomb_breakpoints_dots_174mm` | Rectangular (**Recomb View: Dots**, 16 overlapping events) | Genome strip + 32 beeswarm breakpoint dots (single non-redundant header) | `0.65 pt` | `174 × 130 mm` | 46.6 KB | CID TrueType Reg + Bold (`emb=yes`) | **86 / 86** | 4 / 4 | 0 | **0.9657** |
| `v09_recomb_breakpoint_density_174mm` | Rectangular (**Recomb View: Density**, 16 overlapping events) | Genome strip + Gaussian KDE curve + 32 rug ticks (single non-redundant header) | `0.65 pt` | `174 × 130 mm` | 45.7 KB | CID TrueType Reg + Bold (`emb=yes`) | **86 / 86** (`Breakpoint density`) | 4 / 4 | 0 | **0.9697** |
| `v08_spotlight_identity_callout_cells` | Rectangular (`Spotlight Callout Cells`) | `focal` (`6/6` tipId-matched callout cells) | `0.65 pt` | `174 × 58 mm` | 24.3 KB | CID TrueType (`emb=yes`) | **28 / 28** (`Focal samples`, `Shared`, `T08` NA) | 2 / 2 | 0 | **0.9854** |
| `v08_spotlight_identity_full_context` | Rectangular (`Spotlight Full Context`) | `focal` (outer-edge leaders after tracks) | `0.65 pt` | `174 × 58 mm` | 23.8 KB | CID TrueType (`emb=yes`) | **28 / 28** | 2 / 2 | 0 | **0.9855** |
| `v08_study_isolates_bold_italic` | Rectangular (`Study Isolates` preset) | `all` (6 **BoldItalic** + 6 Italic + upright suffixes) | `0.70 pt` | `174 × 110 mm` | 32.2 KB | CID TrueType Reg + Bold + Italic + **BoldItalic** | **25 / 25** | — | 0 | **0.9875** |
| `v08_focused_subtree_clean` | Rectangular (37-tip Focused Subtree) | `all` (Clean Figure, **0 sentinel leakage**) | `0.65 pt` | `174 × 125 mm` | 30.4 KB | CID TrueType (`emb=yes`) | **67 / 67** (0 sentinel leakage) | 2 / 2 | 0 | **0.9822** |
| `v07_iqtree_protein_panel_a_174mm` | Rectangular (`IQ-TREE + .faa + // + Panel a`) | `all` (**Italic**, pipe-split, `_` cleaned) | `0.65 pt` | `174 × 125 mm` | 36.5 KB | CID TrueType Reg + Bold + **Italic** | **46 / 46** | 2 / 2 | 0 | **0.9889** |
| `demo2_wildlife_paramyxo_circular_v07_174mm` | Circular (`3 Rings`) | `all` (**27/27 verbatim, 0 `…`**) | `0.65 pt` | `174 × 125 mm` | 39.8 KB | CID TrueType (`emb=yes`) | **56 / 56** | 3 / 3 | 0 | **0.9878** |
| `demo3_recomb_multitier_lollipops_174mm` | Rectangular (`Lineage Mutations`) | `all` + 3-tier clustered `ORF1a` lollipops | `0.72 pt` | `297 × 210 mm` | 41.1 KB | CID TrueType (`emb=yes`) | **92 / 92** | — | 0 | **0.9861** |
| `beast_mcc_80_174mm` | Time-scaled | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 46.1 KB | CID TrueType (`emb=yes`) | 59 / 59 | 4 / 4 | 0 | **0.9724** |
| `beast_mcc_80_174mm_autofit` | Time-scaled (Auto-Fit) | `all` (Auto) | `0.65 pt` | `174 × 280.16 mm` | 46.8 KB | CID TrueType (`emb=yes`) | **112 / 112** (80/80 tips) | 4 / 4 | 0 | **0.9658** |
| `beast_mcc_80_85mm` | Time-scaled | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 44.7 KB | CID TrueType (`emb=yes`) | 57 / 57 | 4 / 4 | 0 | **0.9644** |
| `ml_outbreak_205_11orf_174mm` | Rectangular (`Surveillance Matrix`) | `clade-brackets` (`Monophyletic`) | `0.65 pt` | `174 × 125 mm` | 66.8 KB | CID TrueType (`emb=yes`) | **50 / 50** | 4 / 4 | 0 | **0.9866** |
| `ml_outbreak_205_11orf_collapsed_174mm` | Rectangular (Collapsed 203-tip clade) | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 28.3 KB | CID TrueType (`emb=yes`) | **40 / 40** | 4 / 4 | 0 | **0.9933** |
| `ml_outbreak_205_editorial_minimal_174mm` | Rectangular (`Editorial Minimal`) | `clade-brackets` | `0.65 pt` | `174 × 125 mm` | 53.3 KB | CID TrueType (`emb=yes`) | **30 / 30** | — | 0 | **0.9940** |
| `ml_outbreak_205_spotlight_focus_174mm` | Rectangular (`Spotlight Callout Cells: G6`) | `focal` (`31/31` callout cells) | `0.65 pt` | `174 × 125 mm` | 68.2 KB | CID TrueType (`emb=yes`) | **54 / 54** | 2 / 2 | 0 | **0.9858** |
| `ml_outbreak_205_lineage_mutations_174mm` | Rectangular (`Lineage Mutations`) | `clade-brackets` + inline pills + top genome strip | `0.65 pt` | `174 × 125 mm` | 65.3 KB | CID TrueType (`emb=yes`) | **75 / 75** | — | 0 | **0.9836** |
| `ml_outbreak_205_circular_rings_174mm` | Circular (`4 Concentric Rings`) | `all` (`69/205` radial tips) | `0.65 pt` | `174 × 125 mm` | 119.2 KB | CID TrueType (`emb=yes`) | **99 / 99** | 4 / 4 | 0 | **0.9825** |
| `ml_outbreak_205_classic_monograph_174mm` | Rectangular (`Classic Monograph`) | `all` (`At Tips`) + custom clade callout | `Support-by-Weight` | `174 × 125 mm` | 28.7 KB | CID TrueType (`emb=yes`) | **52 / 52** | — | 0 | **0.9826** |
| `outbreak_5000_174mm` | Rectangular | **`clade-brackets`** (`Monophyletic`) | **`0.16 pt`** | `174 × 125 mm` | 229.5 KB | CID TrueType (`emb=yes`) | **61 / 61** | 6 / 6 | 0 | **0.9727** |
| `outbreak_5000_focal_174mm` | Rectangular | **`focal`** (Callouts) | **`0.16 pt`** | `174 × 125 mm` | 226.8 KB | CID TrueType (`emb=yes`) | **35 / 35** | 6 / 6 | 0 | **0.9733** |
| `polytomy_edge_85mm` | Rectangular | `all` (Auto) | `0.60 pt` | `85 × 110 mm` | 23.1 KB | CID TrueType (`emb=yes`) | 21 / 21 | — | 0 | **0.9795** |
| `polytomy_edge_circular_174mm` | Circular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 23.7 KB | CID TrueType (`emb=yes`) | **21 / 21** | — | 0 | **0.9941** |
| `recomb_viral_30kb_174mm` | Rectangular | `all` (Auto) | `0.65 pt` | `174 × 125 mm` | 40.2 KB | CID TrueType (`emb=yes`) | 56 / 56 | 4 / 4 | 0 | **0.9735** |
| `recomb_viral_30kb_a4` | Rectangular | `all` (Auto) | `0.72 pt` | `297 × 210 mm` | 39.8 KB | CID TrueType (`emb=yes`) | 79 / 79 | 4 / 4 | 0 | **0.9792** |

---

## 3. Independent Python `Pillow` LZW TIFF 6.0 & `zipfile` Packaging Audits

### Real Browser Strip-Based Lossless LZW TIFF 6.0 Downloads (`132 × 110 mm`, PLOS Pathogens)

| Exported TIFF | Format / Compression | Pixel Bounds | Pillow Mode | Embedded DPI | Corners | File Size | 300 DPI PDF-vs-TIFF SSIM (`J19`) | Status |
| --- | --- | :---: | :---: | :---: | :---: | ---: | :---: | :---: |
| `v09_plos_300dpi_rgb.tif` | `TIFF` / `tiff_lzw` | `1,559 × 1,299 px` | `RGB` (no alpha) | `300 × 300` | `#FFFFFF` opaque | **94.4 KB** (`< 10 MB`) | **0.9900** (mean RGB diff `0.775`) | **PASS** |
| `v09_plos_300dpi_grey.tif` | `TIFF` / `tiff_lzw` | `1,559 × 1,299 px` | `L` (8-bit Greyscale) | `300 × 300` | `255` opaque | **46.1 KB** (`< 10 MB`) | — | **PASS** |
| `v09_plos_600dpi_rgb.tif` | `TIFF` / `tiff_lzw` | `3,118 × 2,598 px` | `RGB` (no alpha) | `600 × 600` | `#FFFFFF` opaque | **214.8 KB** (`< 10 MB`) | — | **PASS** |

### Real Browser Separate-Panels `.zip` & Supplementary Atlas Audits

| Artifact | Verification | Result |
| --- | --- | --- |
| `v09_eid_separate_panels.zip` (61.3 KB) | Python `zipfile.testzip() is None`, exact entries `['Fig1a.pdf', 'Fig1b.pdf', 'caption.txt', 'manifest.json']`; both `Fig1a.pdf` and `Fig1b.pdf` pass `audit_pdf.py` (embedded CID TrueType, **0** `/Image` XObjects) | **PASS** |
| `v09_supplementary_atlas.pdf` | One-click 100%-label Auto-Fit Supplementary Atlas generated without mutating active main-figure dimensions; passes `audit_pdf.py` (embedded CID TrueType, **0** `/Image` XObjects) | **PASS** |
| `v09_overview_inset.vphy` cold reload | Fresh browser context restore reproduces identical 205-tip Panel A + 37-tip Panel B layout, independent scale bars, and caption; 300 DPI Canvas parity **`SSIM = 1.00000`** (`>= 0.999`, mean RGB diff `0.000`) | **PASS** |

---

## 4. v0.9 Release Summary & Honesty Commitments

1. **Linked Overview + Magnified Inset Multi-Panel Composer & Supplementary Atlas**:
   - Automatic Inset Suggestion pill triggers cleanly whenever measured focal label height exceeds available focal vertical span (`>= 2.0×`), explicitly framed as a design helper.
   - Panel A (overview, rectangular or circular) marks true monophyletic focal clades cleanly or highlights each contiguous region honestly on scattered/polyphyletic selections — **never** dropping intervening tips to fabricate a fake clade.
   - Panel B (magnified inset) renders aligned tip labels, optional metadata tracks/branch mutations, and an independent scale bar whenever magnification differs from Panel A, linked 1:1 by immutable `tipId` membership with a single deduplicated shared legend and journal-compliant panel lettering (`a, b` for Nature; `A, B` for EMBO/Science).
   - One-click **Export Supplementary Atlas** emits a 100%-label Auto-Fit companion PDF without mutating active main-figure dimensions.
2. **100% Local Strip-Based Lossless LZW TIFF 6.0 Encoder & High-DPI PNG Parity**:
   - Direct vector-to-target-DPI strip rasterization (`256` scanlines/strip on a single reusable canvas) with pure-TS Baseline TIFF 6.0 + MSB-first LZW compression, strictly ascending IFD tags (`ResolutionUnit = 2`, exact `XResolution`/`YResolution`), opaque `#FFFFFF` flattening (8-bit RGB or 8-bit Greyscale, zero alpha), upfront peak-memory guardrail (`RasterMemoryLimitError`), progress bar, and clean `AbortSignal` cancellation.
   - High-DPI PNG export injects exact `pHYs` physical DPI metadata chunks.
3. **Separate vs. Composite Panel Packaging (`.zip`) & Colour-Vision / Greyscale Proofing**:
   - Local zero-dependency PKWARE ZIP 2.0 archiver packages `Fig1a.<ext>`, `Fig1b.<ext>`, `caption.txt`, and `manifest.json` (default suggestion for EID, user-overridable, enforcing clean alphanumeric no-space basenames for PLOS/JEM).
   - Non-destructive linear-RGB Viénot/Brettel CVD & Greyscale canvas proofing (`Normal` | `Greyscale` | `Deuteranopia` | `Protanopia` | `Tritanopia`) with explicit active-proofing banner and quick-links to 8-bit Greyscale TIFF and tip shapes.
4. **Decoupled Genome Strip (ORFs / Mutations / Recombination), Adaptive Swimlane Labeling & Donor-Parent Tree Colour Matching**:
   - **Independent Track Toggles & Single Non-Redundant Stacked Header:** GFF3 Gene Map, Genome Mutations/SNPs, and Recombination toggle independently in any combination; the single top header line stacks every active element (`Genome Map, Mutation Density & Recombination`, `Genome Map & Recombination`, `Genome Map & Mutations`, etc.) and right-hand counts (`0 kb–29.9 kb · 11 ORFs · 168 non-syn AA (CI=1.0) · peak 16/kb · 12/16 recomb (8 lanes)`) once without redundant sub-headers.
   - **Unbiased Full-Genome Mutation Display (`Lollipops` | `Dots` | `Density`):** Decoupled from per-branch 5′-end slicing; collects 100% of qualifying CI mutations across all internal branches for full-genome **Density** (binned histogram + smooth Gaussian KDE + rug ticks + `peak N/kb`), **Dots** (unlabeled 5-lane beeswarm), and genome-wide **stratified Lollipops**, paired with clickable **Gene-Summary Chips** and priority-gene sorting on deep branch pills.
   - **Adaptive Recombination Swimlane Labels (`Auto` | `Recombinant` | `Event ID` | `Donor` | `Off`) & Rich Hover Bubbles:** Long compound FASTA headers resolve cleanly to matched tree tip display labels; narrow bars place labels in open same-lane flanking corridors (zero overlaps) or fall back to crisp `E#` event badges; hovering any bar, flanking label, breakpoint dot, or rug tick opens a structured bubble detailing event ID, method, p-value, bp/kb span, overlapping ORFs, recombinant, minor (donor) parent, and major parent resolution.
   - **Donor / Recombinant / Major-Parent Tree Colour Matching (`Recomb Colour` + `Match Tree Key`):** Reuses the tree's exact categorical color map (`Auto (match tree)` or any chosen column) across compound headers, cropped outgroups (via `metadata.rowsByTipName`), and RDP `Unknown (Proxy)` wrappers (rendered with a crisp dashed vector border), while honestly rendering bare `Unknown`/ambiguous/unmatched events in neutral slate grey (`#F1F5F9` / `#94A3B8`) with live match-count diagnostics and a compact shared legend.
   - **Scientific Guardrails:** Staggered external callouts for narrow accessory ORFs (`E`, `NS3`, `NS6`, `NS7a`, `NS7b`, `ORFx`), automatic lat/lon coordinate column detection (`coord` badges excluded from auto-enable), and live ancestral-state / excluded-reference polarization warnings on cropped subtrees.
5. **Complete 12-Title Static Journal Registry (`revision: "2026-12-22.2"`)**:
   - Upgraded `plos-pathogens`, `virus-evolution`, and `asm` with live 300/600 DPI LZW TIFF export and pixel/size validation; added verified `embo` (`EM1`/`EM2` with caption-height estimator and editable override), `jem` (`JM1` with conservative metric gap review, `>= 8 pt` ordinary text, `0.5–1.0 pt` stroke range, alphanumeric basename), and `science` (`SC1`/`SC2` explicit Layout Source selector never averaged, `>= 5 pt` min + `6–9 pt` target, `10 pt` uppercase panel letters, red/green-only check).
   - Added effective placed-bitmap PPI calculation (zero bitmap warnings on pure vector artwork) and backward-compatible `2026-12-22.1` replay with non-destructive diff/update.
   - **Honesty over fake compliance:** Flattened TIFFs explicitly disclose that they do not satisfy layered/editable TIFF rules (`EMBO` layered TIFF, `ASM` editable TIFF), and EPS remains explicitly unsupported/deferred (never renaming PDF or rasterizing into fake `.eps`).

---

## 5. Inspectable Vector, TIFF & ZIP Proofs (`qa/reports/`)

### Downloadable Production Proofs (`qa/reports/proofs/`) — 50 Files
- **v0.9 New Proofs (17 Files)**:
  - `qa/reports/proofs/v09_overview_inset_nature_183mm.pdf` (48,844 B) & `.svg` (131,244 B)
  - `qa/reports/proofs/v09_plos_300dpi_rgb.pdf` (21,095 B) & `.svg` (17,384 B)
  - `qa/reports/proofs/v09_plos_300dpi_rgb.tif` (96,712 B — 300 DPI 8-bit RGB LZW TIFF)
  - `qa/reports/proofs/v09_plos_300dpi_grey.tif` (47,170 B — 300 DPI 8-bit Greyscale LZW TIFF)
  - `qa/reports/proofs/v09_eid_separate_panels.zip` (62,765 B — `Fig1a.pdf`, `Fig1b.pdf`, `caption.txt`, `manifest.json`)
  - `qa/reports/proofs/v09_recomb_breakpoints_dots_174mm.pdf` (47,681 B) & `.svg` (79,418 B — beeswarm breakpoint dots on 16 overlapping synthetic events)
  - `qa/reports/proofs/v09_recomb_breakpoint_density_174mm.pdf` (46,748 B) & `.svg` (81,847 B — Gaussian kernel density curve + breakpoint rug ticks)
  - `qa/reports/proofs/v09_mutations_density_recomb_swimlanes_174mm.pdf` (48,507 B) & `.svg` (89,605 B — single stacked header + 168 non-syn AA density histogram+KDE+rug, 11-ORF schematic with staggered callouts, and 8 `5.4 pt` swimlanes)
  - `qa/reports/proofs/v09_recomb_donor_colored_lanes_174mm.pdf` (49,041 B) & `.svg` (89,853 B — donor-parent clade-matched swimlanes with dashed RDP proxy border, neutral unknown bar, and shared clade legend)
  - `qa/reports/proofs/v09_decoupled_orfs_recomb_only_174mm.pdf` (39,082 B) & `.svg` (57,373 B — decoupled GFF3 Gene Map + 8 `5.4 pt` donor-coloured swimlanes with Mutations OFF)
- **v0.4–v0.8 Regression Proofs (33 Files)**:
  - `v08_spotlight_identity_callout_cells`, `v08_spotlight_identity_full_context`, `v08_study_isolates_bold_italic`, `v08_focused_subtree_clean`, `demo2_wildlife_paramyxo_circular_v07_174mm`, `demo3_recomb_multitier_lollipops_174mm`, `v07_iqtree_protein_panel_a_174mm`, `ml_outbreak_205_*` (7 modes), `beast_mcc_80_174mm_autofit`, `recomb_viral_30kb_a4`, `outbreak_5000_174mm`, `outbreak_5000_focal_174mm`.

### 300 DPI Rendered PNGs & UI Captures (`qa/reports/`)
- **v0.9 New Renders & UI**: `render_300dpi_v09_overview_inset_nature_183mm.png`, `render_300dpi_v09_plos_300dpi_rgb.png`, `render_300dpi_v09_recomb_breakpoints_dots_174mm.png`, `render_300dpi_v09_recomb_breakpoint_density_174mm.png`, `render_300dpi_v09_mutations_density_recomb_swimlanes_174mm.png`, `render_300dpi_v09_recomb_donor_colored_lanes_174mm.png`, `render_300dpi_v09_decoupled_orfs_recomb_only_174mm.png`, `ui_v09_overview_inset_nature.png`, `ui_v09_recomb_density.png`, `ui_v09_mutations_density_swimlanes.png`.
- **Regression Suite**: All 23 v0.4–v0.8 300 DPI PNGs + 12 UI screenshots + `qa_summary.json`.
