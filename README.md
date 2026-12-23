# viralphy

**Zero-upload, 100% client-side browser phylogenetics and viral genome workbench with publication-grade editable vector PDF and lossless LZW TIFF export.**

**Live Workbench:** [https://phy.viromics.group](https://phy.viromics.group) · **Release:** `v0.9.1` · **License:** [GNU GPLv3](./LICENSE)

![viralphy example figure generated from the built-in synthetic recombinant coronavirus demo dataset](./docs/example-recombinant.png)
*Example figure exported directly from `viralphy` using the built-in synthetic Recombinant Viral Genome demo dataset (Nature Microbiology profile: aligned phylogram, multi-tier amino-acid mutation lollipops, GFF3 gene diagram, recombination interval, and synchronized metadata tracks).*

---

## Why viralphy?

Public-health and academic virologists routinely work with unpublished surveillance genomes and embargoed outbreak datasets that cannot be uploaded to third-party servers, yet still need publication-ready figures that open cleanly for sharing, editing, or meeting strict journal production rules.

`viralphy` runs **100% locally in your browser** under a strict `connect-src 'none'` Content Security Policy—every tree parser, temporal molecular-clock regression, Fitch parsimony reconstruction, scene layout, interactive canvas render, and PDF / SVG / TIFF / PNG / `.zip` export executes inside local Web Workers with **zero network egress**.

---

## Key Features

### Zero-Upload Privacy & Offline Reproducibility
- **Strict Zero Egress:** Enforces `connect-src 'none'` in production (`apps/web/dist/index.html` and `_headers`), with zero external CDN requests or third-party font fetches.
- **Bundled Typography & Offline Builds:** Embeds Arial-metric-identical `Liberation Sans` TrueType fonts (Regular, Bold, Italic, BoldItalic) directly in the bundle (`base: './'`), so the production build runs identically on Cloudflare Static Assets, GitHub Pages, or an air-gapped local workshop directory.
- **Portable Sessions & Privacy-Safe Templates:** Save reproducible `.vphy` v2 session files (with optional embedded data or metadata-stripped Style Templates) that deterministically replay topology edits, styling, multi-panel layouts, and journal rules.

### Parsers & Phylogenetic Operations (`@viralphy/core` in Web Worker)
- **Tree & Genomic Formats:** Newick, BEAST/MrBayes NEXUS (`Translate` blocks and `[&posterior,height_95%_HPD,...]` annotations), Nextstrain Auspice JSON, aligned nucleotide or protein FASTA, GFF3 gene annotations, TSV/CSV metadata (with fuzzy Levenshtein mismatch diagnostics, automatic lat/lon coordinate detection, and hot-reloadable tracks), and recombination breakpoint tables (TSV/RDP).
- **Interactive Tree Editing:** Midpoint rooting, branch rerooting, 1-click analytical Best-Fit Root (`max-r2` / `min-rmse`), ladderizing, clade collapsing, subtree focus / outgroup cropping (with live ancestral-state polarization notices), tip pruning, and full undo history.
- **Temporal Root-to-Tip Analysis:** Live molecular-clock regression (`R²`, evolutionary rate, `tMRCA`, residuals) with linked scatter brushing and tip-date column resolution.
- **Built-in Demo Datasets:** Three self-contained synthetic viral datasets (Outbreak Surveillance, Wildlife Paramyxovirus, and Recombinant Viral Genome) ready to explore immediately with one click.

### Publication Layouts & Linked Multi-Panel Composition (`@viralphy/scene-graph`)
- **Single Headless Print-Unit Scene Graph:** Computes exact print coordinates (`pt` / `mm`) with `fontkit` glyph metrics, shared verbatim across HTML5 Canvas 2D (`@viralphy/renderer-canvas` + `rbush` spatial indexing at 60 fps for 5,000+ tips) and all vector/raster exporters.
- **Tree Geometries & Editorial Presets:** Rectangular phylogram, cladogram, BEAST time-scaled calendar axis with HPD bars, and circular/radial trees with concentric metadata rings—paired with curated presets (*Surveillance Matrix*, *Editorial Minimal*, *Spotlight Focus*, *Study Isolates*, *Lineage Mutations*, and *Classic Monograph*).
- **Linked Overview + Magnified Inset (`Panel A + Panel B`):**
  - Automatically detects dense focal clusters and suggests a two-panel composition (side-by-side or stacked).
  - Links Panel A (full overview with honest clade boxes or contiguous scattered-lineage highlights—never dropping intervening tips to fabricate a clade) and Panel B (magnified focal clade with aligned tip labels, metadata tracks, and an independent scale bar) strictly by immutable `tipId`.
  - Shared deduplicated figure key, journal-compliant panel lettering (`a, b` or `A, B`), and one-click **Supplementary Atlas** export (100% tip labels at Auto-Fit height without mutating main-figure dimensions).
- **Colour-Vision & Greyscale Proofing:** Non-destructive live canvas proofing (`Normal`, `Greyscale`, `Deuteranopia`, `Protanopia`, `Tritanopia`) with Okabe-Ito colorblind-safe default palettes.

### Viral Genome Strip, Mutations & Recombination
- **Decoupled Genome Strip Tracks:** Independently toggle the **GFF3 Gene Map** (with staggered external callouts for short accessory ORFs), **Genome Mutations/SNPs**, and **Recombination** tracks in any combination under a single clean stacked header.
- **Unbiased Genome-Wide Mutation Views:** Fitch parsimony NT/AA mutation reconstruction with homoplasy flags, displayed across the full genome as **Density** (binned histogram + Gaussian KDE + rug), **Dots** (beeswarm), or genome-wide **stratified Lollipops**, plus clickable per-gene summary chips, priority-gene inline branch pills, and a zoomable SNP/AA highlighter.
- **Recombination Breakpoints & Donor-Parent Tree Colouring:** Switch between non-overlapping **Swimlanes** (with adaptive inside-bar, open-flank, or `E#` labeling), **Breakpoint Dots**, and **Breakpoint Density** (KDE + rug); colour intervals by donor (minor parent), recombinant, or major parent using the tree's exact metadata colour map (with dashed borders for RDP proxy parents and neutral slate for unresolved/unknown taxa), backed by structured interactive hover tooltips.

### Editable Vector PDF, Lossless LZW TIFF 6.0 & 12-Title Journal Preflight (`@viralphy/exporter-vector`)
- **True Editable Vector PDF (`pdf.fonttype = 42` equivalent):** Direct `PDFKit` writer embedding subsetted `Liberation Sans` TrueType fonts (`emb: yes`), preserving 100% selectable verbatim text, semantic layers, and zero raster `/Image` XObjects—plus layered **SVG 1.1** and high-DPI **PNG** (with `pHYs` DPI metadata).
- **100% Local Strip-Based Lossless LZW TIFF 6.0:** Direct vector-to-physical-DPI strip rasterizer (`300` / `600` DPI, 8-bit RGB flattened onto opaque `#FFFFFF` or 8-bit Greyscale, MSB-first LZW `Compression = 5`, upfront memory guardrails, progress reporting, and cancellation).
- **Composite vs. Separate Panel Packaging (`.zip`):** Export either a unified composite figure or a locally built `.zip` archive containing individual panel files (`Fig1a`, `Fig1b`), `caption.txt`, and `manifest.json`.
- **12-Title Static Journal Preflight & Auto-Captioning:** Final-size dimension, font, stroke, pixel-bound, and file-size checks plus clause-based copyable figure captions and alt-text for *Nature*, *Nature Communications*, *Nature Microbiology*, *PNAS*, *Emerging Infectious Diseases*, *BMC*, *ASM Journals*, *PLOS Pathogens*, *Virus Evolution*, *The EMBO Journal*, *Journal of Experimental Medicine*, and *Science*.

---

## Local Development & Verification

```bash
# Install workspace dependencies
pnpm install

# Start interactive development server
pnpm dev

# Typecheck all workspace packages
pnpm typecheck

# Generate deterministic synthetic torture-test fixtures
pnpm fixtures

# Run Vitest unit & headless PDF/SVG/TIFF/ZIP audit suite
pnpm test

# Build production offline bundle (apps/web/dist/)
pnpm build

# Run full autonomous QA suite (fixtures, unit, build, CSP, Playwright E2E, perf, pdffonts/pdftotext/pypdf, Pillow TIFF audit, 300 DPI SSIM)
pnpm qa
```

---

## Deployment (Cloudflare)

Configured via [`wrangler.jsonc`](./wrangler.jsonc) and [`apps/web/public/_headers`](./apps/web/public/_headers) for Cloudflare Workers Static Assets / Pages hosting at `https://phy.viromics.group`:

- **Build command:** `pnpm install --frozen-lockfile && pnpm build`
- **Static assets / output directory:** `apps/web/dist`
- **Node / pnpm versions:** pinned via root [`package.json`](./package.json) (`engines.node >= 22`, `packageManager: pnpm@12.21.0`)
- **Zero-egress Cloudflare settings:** Keep **Cloudflare Web Analytics** and **Rocket Loader** **disabled** so third-party beacons or loader scripts are never injected and the strict `connect-src 'none'` Content Security Policy stays intact.

See [`AGENTS.md`](./AGENTS.md) for architecture invariants and [`qa/reports/QA_REPORT.md`](./qa/reports/QA_REPORT.md) for the automated QA summary (local `pnpm qa` regenerates all 300 DPI renders and vector/TIFF proofs under `qa/reports/`).

---

## Citation & License

If you use `viralphy` in published work, please cite it using the metadata in [`CITATION.cff`](./CITATION.cff) (or GitHub's *"Cite this repository"* button).

`viralphy` is free software released under the [GNU General Public License v3.0](./LICENSE). Bundled `Liberation Sans` fonts are licensed under the SIL Open Font License 1.1.
