# viralphy v0.1 — Automated QA & Vector Parity Report

All automated gates executed cleanly via `bash qa/run_qa.sh` against the production build (`apps/web/dist`) served locally on `http://127.0.0.1:4173`.

---

## 1. Gate Summary

| Gate | Status | Verified Metrics |
| --- | --- | --- |
| **Gate 0: Typecheck & Deterministic Fixtures** | PASS | 5/5 workspace packages pass `tsc --noEmit`; 10 fixture files verified identical SHA-256 across repeated runs |
| **Gate 1: Core Unit Tests (`@viralphy/core`)** | PASS | 13/13 Vitest tests passed (`331 ms`) across Newick, BEAST NEXUS, Auspice JSON, FASTA, GFF3, TSV/CSV metadata + fuzzy diagnostics, recombination TSV, TempEst + O(N) best-fit root, Fitch parsimony NT/AA mutations |
| **Gate 2: Headless Vector Export (`@viralphy/exporter-vector`)** | PASS | 4/4 fixture suites (6 PDFs + layered SVGs with all 10 semantic `<g>` layers) passed `pdffonts`, `pdftotext`, `pypdf`, and geometry invariants |
| **Gate 3: Production Build & CSP** | PASS | `vite build` with `base: './'`, relative `./assets/` paths, strict `connect-src 'none'` CSP in `apps/web/dist/index.html`, `35.7 kB` Web Worker bundle |
| **Gate 4a: Zero Network Egress & Runtime Cleanliness** | PASS | **0** external network requests across 3 built-in demos + 4 torture fixtures; **0** console errors; **0** uncaught page errors |
| **Gate 4b: 5,000-Tip Performance Gate** | PASS | Web Worker parse (`outbreak_5000.nwk` + `.tsv`): **82.6 ms** (`< 1,500 ms`); SceneGraph layout: **119.3 ms**; pan/zoom median frame time: **16.65 ms** (`< 16.7 ms` budget, p95 `16.8 ms`) |
| **Gate 4c: Geometry Invariant Gate (`window.__DEBUG_SCENE__`)** | PASS | **0** overlapping visible tip labels, **0** clipped HPD bars or labels outside margins, max metadata/heatmap row y-alignment error **`5.7e-14 pt`** (`<= 0.01 pt`), **0** legend overlaps at 85 mm, 174 mm, and A4 |
| **Gate 4d: Real Browser PDF Audit & 300 DPI SSIM Parity** | PASS | **7/7** browser-downloaded PDFs passed `pdffonts` (embedded CID TrueType Liberation Sans), `pdftotext` (100% verbatim visible tip & axis text), `pypdf` (**0** `/Image` XObjects), and `scikit-image` SSIM **`>= 0.95`** (`0.9536–0.9969`) |

---

## 2. Per-Fixture Real Browser PDF Audit & 300 DPI SSIM Results

| Fixture / Preset | Layout | Physical Size | PDF Size | `pdffonts` | `pdftotext` | `/Image` XObjects | 300 DPI SSIM | Mean RGB Diff |
| --- | --- | --- | ---: | --- | :---: | :---: | :---: | ---: |
| `beast_mcc_80_174mm` | Time-scaled | `174 × 125 mm` | 45.0 KB | CID TrueType (`emb=yes`) | 32 / 32 | 0 | **0.9627** | 2.42 |
| `beast_mcc_80_85mm` | Time-scaled | `85 × 110 mm` | 43.8 KB | CID TrueType (`emb=yes`) | 30 / 30 | 0 | **0.9536** | 3.03 |
| `outbreak_5000_174mm` | Rectangular | `174 × 125 mm` | 225.6 KB | CID TrueType (`emb=yes`) | 18 / 18 | 0 | **0.9596** | 2.55 |
| `polytomy_edge_85mm` | Rectangular | `85 × 110 mm` | 17.8 KB | CID TrueType (`emb=yes`) | 18 / 18 | 0 | **0.9844** | 1.27 |
| `polytomy_edge_circular_174mm` | Circular | `174 × 125 mm` | 14.3 KB | CID TrueType (`emb=yes`) | 12 / 12 | 0 | **0.9969** | 0.26 |
| `recomb_viral_30kb_174mm` | Rectangular | `174 × 125 mm` | 39.8 KB | CID TrueType (`emb=yes`) | 44 / 44 | 0 | **0.9622** | 2.89 |
| `recomb_viral_30kb_a4` | Rectangular | `297 × 210 mm` | 39.3 KB | CID TrueType (`emb=yes`) | 47 / 47 | 0 | **0.9790** | 1.69 |

---

## 3. Self-Healing QA Iterations Performed

1. **Browser PDFKit Default Font Fix**: Caught `Standard font "Helvetica" is not registered` in `pdfkit.browser.mjs` during real Chromium export; passed `font: ''` in `PDFDocument` constructor so only bundled TrueType `LiberationSans-Regular.ttf` / `LiberationSans-Bold.ttf` are registered and embedded.
2. **5,000-Tip 60fps Pan/Zoom Optimization**: Profiled a `68.4 ms` interactive frame time on `outbreak_5000` (30,000 track cells + 15,000 branches) and reduced it to **16.65 ms median** (60 Hz vsync lock) via direct `fillRect` fast-path, removing software `shadowBlur`, bilinear backing-store blitting during active gestures (settling to crisp full-HiDPI vector on idle), and ref-backed zoom badge updates.
3. **Zero-Egress Console Cleanliness**: Added an inline SVG data-URI favicon to `apps/web/index.html` to eliminate browser `/favicon.ico` 404 console noise under offline static hosting.
4. **300 DPI Canvas-vs-PDF Parity & Visual Polish**:
   - Matched `renderSceneExactPage` dimensions to Poppler `pdftoppm` (`Math.ceil`), removing 1-pixel bilinear stretch blur.
   - Rendered Canvas 2D text at native device-pixel scaled font size to eliminate Skia low-res (5–7 px) glyph quantization drift.
   - Added odd-sized exact-center visual binning with run-length fill coalescing on ultra-dense (`>1,000`-tip) tracks, angled `-38°` column headers, adaptive small-decimal legend formatting (`0.0005–0.010`), clean `R1`/`R2` recombination badges, `6.0 pt` single-column legibility floor, and auto-refit when docking the TempEst panel.

---

## 4. Visual Artifacts Committed Under `qa/reports/`

- `render_300dpi_beast_mcc_80_174mm.png` & `render_300dpi_beast_mcc_80_85mm.png`
- `render_300dpi_outbreak_5000_174mm.png`
- `render_300dpi_polytomy_edge_85mm.png` & `render_300dpi_polytomy_edge_circular_174mm.png`
- `render_300dpi_recomb_viral_30kb_a4.png` & `render_300dpi_recomb_viral_30kb_174mm.png`
- `ui_demo_outbreak.png`, `ui_demo_recomb.png`, `ui_fixture_recomb30kb.png`
- `qa_summary.json`
