# viralphy

**Zero-upload, 100% client-side browser phylogenetics and viral genome workbench with publication-grade editable vector PDF export.**

**Live Workbench:** https://phy.viromics.group

All parsing, phylogenetic manipulation, TempEst molecular clock analysis, Fitch parsimony NT/AA mutation reconstruction, layout, rendering, and PDF/SVG/PNG export execute strictly locally inside the browser under a strict `connect-src 'none'` Content Security Policy.

---

## Highlights

- **Zero Network Egress & Offline Ready**: Built with Vite `base: './'` and strict `connect-src 'none'` CSP. Bundles Arial-metric-identical `Liberation Sans` TrueType fonts directly so the production `apps/web/dist/` folder deploys identically to Cloudflare Workers Static Assets / Pages, GitHub Pages, or an offline workshop directory.
- **Single Headless Print-Unit Scene Graph (`@viralphy/scene-graph`)**: All layouts (rectangular phylogram, cladogram, BEAST time-scaled calendar axis, circular/radial) compute coordinates in exact print points (`pt` / `mm`) with `fontkit` glyph metrics, shared verbatim by Canvas 2D (`@viralphy/renderer-canvas` + `rbush`) and vector export (`@viralphy/exporter-vector`).
- **True Editable Vector PDF (`pdf.fonttype = 42` Equivalent)**: Direct `PDFKit` writer embedding subsetted TrueType `Liberation Sans` (`emb: yes`), preserving 100% selectable verbatim text, emitting semantic layers, and containing zero raster `/Image` XObjects—plus layered SVG 1.1 and 300 DPI PNG export.
- **Viral Genomics & Molecular Clock Analysis (`@viralphy/core` in Web Worker)**:
  - Parsers for Newick, BEAST/MrBayes NEXUS (`Translate` + `[&posterior,height_95%_HPD,...]`), Nextstrain Auspice JSON, aligned FASTA, GFF3, TSV/CSV metadata (with fuzzy Levenshtein mismatch diagnostics & hot-reloadable tracks), and recombination breakpoint TSVs.
  - Live TempEst root-to-tip regression with linked scatter brushing and O(N) analytical 1-click Best-Fit Root (`max-r2` / `min-rmse`).
  - Delphy-inspired Fitch parsimony reconstruction mapping defining nucleotide & amino-acid substitutions (and homoplasy flags) onto internal branches, paired with a zoomable SNP/AA highlighter, GFF3 ORF diagram, and recombination breakpoint header.
  - Portable `.vphy` session files and 3 built-in offline viral demo datasets.

---

## Local Development & Verification

```bash
# Install workspace dependencies
pnpm install

# Start interactive development server
pnpm dev

# Typecheck all workspace packages
pnpm typecheck

# Generate deterministic torture-test fixtures
pnpm fixtures

# Run Vitest unit & headless PDF/SVG audit suite
pnpm test

# Build production offline bundle (apps/web/dist/)
pnpm build

# Run full autonomous QA suite (fixtures, unit, build, CSP, Playwright E2E, perf, pdffonts/pdftotext/pypdf, 300 DPI SSIM)
pnpm qa
```

---

## Deployment (Cloudflare)

Configured via [`wrangler.jsonc`](./wrangler.jsonc) and [`apps/web/public/_headers`](./apps/web/public/_headers) for Cloudflare Workers Static Assets / Pages hosting at `https://phy.viromics.group`:

- **Build command:** `pnpm install --frozen-lockfile && pnpm build`
- **Static assets / output directory:** `apps/web/dist`
- **Node / pnpm versions:** pinned via root `package.json` (`engines.node >= 22`, `packageManager: pnpm@12.21.0`)
- **Zero-egress Cloudflare settings:** Keep **Cloudflare Web Analytics** and **Rocket Loader** **disabled** for `phy.viromics.group` so Cloudflare does not inject third-party beacon or loader scripts and the strict `connect-src 'none'` Content Security Policy stays intact.

See [AGENTS.md](./AGENTS.md) for architecture invariants and [qa/reports/QA_REPORT.md](./qa/reports/QA_REPORT.md) for the latest automated QA results and 300 DPI rendered proofs.
