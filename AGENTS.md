# AGENTS.md — viralphy Architecture, Scientific Decisions & QA Gates

`viralphy` is a zero-upload, 100% client-side browser phylogenetics and viral genome workbench with publication-grade editable vector PDF export.

---

## 1. Core Architectural Invariants (Non-Negotiable)

1. **Zero Network Egress**
   - All parsing, phylogenetic operations, regression, parsimony reconstruction, layout, rendering, and PDF/SVG/PNG export execute strictly locally in the browser.
   - Production builds (`apps/web/dist/index.html`) MUST enforce a strict Content Security Policy with `connect-src 'none'`.
   - Zero `fetch()`, `XMLHttpRequest`, WebSocket, or external font/CDN requests are permitted anywhere in the application runtime. Bundled TrueType font bytes are embedded directly in the bundle (loaded via synchronous base64 decoding into `Uint8Array` and registered via `new FontFace(..., ArrayBuffer)` + `fontkit` + `PDFKit`), enabling both `connect-src 'none'` and offline `file://` execution.
   - Playwright QA fails immediately if any external network request is observed.

2. **Offline / Pinned Reproducibility**
   - Vite is configured with `base: './'` so any production `dist/` artifact deploys identically to Cloudflare Pages, GitHub Pages, or a local offline workshop directory.

3. **Single Headless Scene Graph IR (`@viralphy/scene-graph`)**
   - Never scrape DOM or SVG into a PDF and never use raster screenshots (`html2canvas`).
   - All coordinates are computed in exact print points (`pt`, where `1 mm = 72 / 25.4 pt ≈ 2.834645669 pt`) into a single immutable `SceneGraph` composed of:
     - Semantic layers (in exact paint/z-order): `background`, `grid-and-axes`, `hpd-bars`, `branches`, `node-supports`, `tip-labels`, `metadata-tracks`, `snp-highlighter`, `genome-map`, `legends`.
     - Primitives: `Line`, `Path`, `Rect`, `Circle`, `Text`, `Group`.
   - Every text primitive specifies its `y` coordinate as the exact typographic alphabetic baseline (`textBaseline = 'alphabetic'`) and precomputes exact glyph bounding boxes using `fontkit`.
   - Both `@viralphy/renderer-canvas` (60fps HTML5 Canvas 2D + `rbush` spatial index) and `@viralphy/exporter-vector` (direct `PDFKit` + layered SVG 1.1) consume the identical `SceneGraph`.

4. **True Editable Vector PDF (`pdf.fonttype = 42` Equivalent)**
   - Vendors `LiberationSans-Regular.ttf` and `LiberationSans-Bold.ttf` (SIL OFL 1.1, Arial-metric-identical TrueType fonts) under `packages/scene-graph/assets/`.
   - Measures all text using `fontkit` on the exact same bundled TrueType binaries used by Canvas 2D (`FontFace`) and `PDFKit` (`doc.registerFont`).
   - Every exported PDF MUST pass:
     - `pdffonts`: embedded TrueType (`emb: yes`, TrueType / CID TrueType).
     - `pdftotext`: 100% selectable, verbatim tip and axis text (never outlined).
     - `pypdf`: zero raster `/Image` XObjects anywhere in the document.

5. **Compute / UI Wall**
   - `packages/core` has zero DOM or React dependencies, uses pure TypeScript with TypedArrays (`Int32Array`, `Float64Array`, `Uint8Array`), and runs inside a Web Worker (`apps/web/src/worker/phylo.worker.ts`) behind a clean typed RPC boundary (`protocol.ts`) ready for future WASM drop-in replacement.

6. **Publication Aesthetic Defaults**
   - Crisp white figure surface (`#FFFFFF`), dark slate ink (`#1E293B`), hairline rules (`0.4–0.8 pt`), Liberation Sans / Arial typography, and colorblind-safe light palettes:
     - Categorical: Okabe-Ito 8-color palette (extended with muted publication tones if >8 categories).
     - Continuous heatmaps: Light-ground sequential ramps (`Blues`, `YlGnBu`, `ViridisSoft`) with light neutral `#F1F5F9` for missing (`NA`) values—never dark/neon heatmap backgrounds.
   - Exact journal dimension presets:
     - Single-column: `85 mm` width (`240.945 pt`), default `110 mm` height.
     - Double-column: `174 mm` width (`493.228 pt`), default `125 mm` height.
     - A4 Landscape: `297 mm × 210 mm` (`841.890 pt × 595.276 pt`).

---

## 2. Principled Scientific & Engineering Decisions

- **Tree Representation**: Flat parallel TypedArrays (`parent`, `firstChild`, `nextSibling`, `childCount`, `branchLength`, `isTip`) in preorder layout for O(N) traversals, zero-overhead Worker transfer, and sub-50ms parsing of 5,000+ tip trees.
- **Edge-Case Branch Lengths**: Raw parsed branch lengths are preserved in `PhyloTree.branchLength` (including `0.0` and negative values from NJ/LS trees). Layout clamps negative branch lengths to `0` for visual non-backtracking while reporting a diagnostic warning in `TreeDiagnostics` so scientists are notified rather than silently misled.
- **BEAST / NEXUS Annotations**: Parses `[&key=val,...]` comments on nodes and branches, extracting `posterior`, `height_95%_HPD={lo,hi}` (and `length_95%_HPD`, `rate_95%_HPD`), `height`, `height_median`, and arbitrary discrete/continuous traits (including quoted strings and `{a,b}` arrays), plus `Translate` blocks and quoted taxon labels with special characters.
- **Temporal Clock Regression & Best-Fit Root**:
  - Dates parsed from ISO (`YYYY-MM-DD`, `YYYY-MM`, `YYYY`) or decimal years accounting for exact leap-year day counts.
  - Root optimization scans all edges in O(N) using subtree moment sums, solving analytically for the optimal fractional placement along every branch for either `max-r2` (constrained to positive evolutionary rate `slope > 0`) or `min-rmse` (constrained to `slope > 0`).
- **Fitch Parsimony Mutation Mapping (Delphy-inspired)**:
  - Runs 2-pass bitmask Fitch parsimony across variable alignment sites only (`A=1, C=2, G=4, T/U=8`; full IUPAC ambiguity bitmasks; gaps `-` and `N` treated as missing `0xF` to prevent spurious frameshift artifacts).
  - Translates parent/child codons inside GFF3 CDS intervals (respecting `start`, `end`, `strand`, `phase`, Standard Genetic Code Table 1) to report both nucleotide (`C14408T`) and amino-acid (`ORF1b:P314L`) changes, distinguishing synapomorphies from homoplasies (`consistencyIndex < 1` or recurrent identical derived states across independent branches).
- **Collision-Aware Tip Label Placement**:
  - Computes exact `fontkit` vertical ascent/descent and advance widths. When tip spacing is dense (e.g., 5,000-tip trees on fixed journal pages), greedily places non-overlapping labels (prioritizing searched/selected tips, then evenly stratified representatives) so visible labels NEVER overlap. When zoomed or on sparser trees, all tips display verbatim without truncation where horizontal space allows, or cleanly ellipsized within exact margins so zero text clips outside the page box.
- **Canvas vs PDF Visual Parity**:
  - Canvas 2D renders the exact `[0, widthPt] × [0, heightPt]` SceneGraph page using the same bundled `LiberationSans` TTF loaded via `FontFace`, with batched path/rect drawing for 60fps pan/zoom and exact baseline alignment (`alphabetic`) matching PDFKit's font ascender baseline transform.

---

## 3. Repository Structure

```
viralphy/
├── AGENTS.md                   # Architecture rules, milestone gates, QA invariants
├── packages/
│   ├── core/                   # Parsers, tree ops, Temporal math, Fitch parsimony mutations
│   ├── scene-graph/            # Frozen IR types, bundled TTF + fontkit measurer, layout engine
│   ├── renderer-canvas/        # Canvas 2D renderer + rbush spatial index
│   └── exporter-vector/        # SceneGraph -> PDFKit (TTF subsetted) + layered SVG 1.1 + PNG
├── apps/
│   └── web/                    # React + Vite + Zustand UI, Web Worker, 3 built-in demo datasets
└── qa/
    ├── fixtures/               # Deterministic Python viral torture-test generator
    ├── playwright/             # E2E, CSP zero-egress, perf, & geometry collision specs
    ├── pdf-audit/              # pdffonts, pdftotext, pypdf stream audit, SSIM comparator
    └── reports/                # Rendered 300 DPI PNGs + QA_REPORT.md + summary JSON
```

---

## 4. Milestone Gates

- **Gate 0**: `pnpm typecheck` passes across all workspace packages and `python3 qa/fixtures/generate_fixtures.py` generates all 4 torture-test fixtures deterministically (verified identical SHA-256 across runs).
- **Gate 1**: Vitest unit test suite passes for all parsers (Newick, BEAST NEXUS, Auspice JSON, FASTA, GFF3, TSV/CSV metadata + fuzzy diagnostics, Recombination TSV), tree operations, Temporal regression + best-fit root, and Fitch parsimony NT/AA mutation mapping against all torture fixtures.
- **Gate 2**: Headless Node tests export PDFs + layered SVGs for all 4 fixtures and pass `pdffonts` (`emb: yes`, TrueType), `pdftotext` (100% verbatim visible tip & axis text), and `pypdf` (zero `/Image` XObjects).
- **Gate 3**: Production `pnpm build` succeeds with relative `./` asset paths and strict `connect-src 'none'` CSP in `apps/web/dist/index.html`.
- **Gate 4**: `bash qa/run_qa.sh` runs against the built production app served locally and passes:
  1. Zero external network requests across all 4 torture fixtures + 3 built-in demos.
  2. 5,000-tip Web Worker parse time `< 1.5 s` and pan/zoom median frame time `< 16.7 ms`.
  3. `window.__DEBUG_SCENE__` geometry invariants: 0 overlapping visible tip labels, 0 clipped HPD bars/labels outside page margins, metadata/heatmap row y-alignment within `0.01 pt` of tip y-coordinates, 0 legend overlaps with tree/tracks at `85 mm` and `174 mm`.
  4. Real browser PDF downloads pass `qa/pdf-audit/audit_pdf.py`.
  5. 300 DPI `pdftoppm` rasterized PDFs vs Canvas captures achieve `SSIM >= 0.95` and pass visual publication-quality inspection.
