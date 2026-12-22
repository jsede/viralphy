#!/usr/bin/env python3
"""
Milestone 4 PDF Vector Audit + 300 DPI Canvas-vs-PDF SSIM Parity Comparator.

For every browser-downloaded PDF in qa/reports/tmp/e2e/*.pdf:
  1. Runs audit_pdf.py (pdffonts TrueType emb=yes, pdftotext 100% verbatim, pypdf 0 /Image XObjects).
  2. Rasterizes the PDF at 300 DPI via `pdftoppm -png -r 300 -singlefile`.
  3. Compares the 300 DPI PDF PNG against the matching 300 DPI Canvas capture using scikit-image SSIM
     (target SSIM >= 0.95).
  4. Copies key 300 DPI rendered PNGs into qa/reports/ and emits qa/reports/qa_summary.json.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
from PIL import Image
from skimage.metrics import structural_similarity as ssim

from audit_pdf import audit_pdf

REPO_ROOT = Path(__file__).resolve().parents[2]
E2E_DIR = REPO_ROOT / "qa" / "reports" / "tmp" / "e2e"
REPORTS_DIR = REPO_ROOT / "qa" / "reports"
SSIM_THRESHOLD = 0.95


def rasterize_pdf_300dpi(pdf_path: Path, out_png_no_ext: Path) -> Path:
    subprocess.run(
        ["pdftoppm", "-png", "-r", "300", "-singlefile", str(pdf_path), str(out_png_no_ext)],
        check=True,
    )
    return Path(f"{out_png_no_ext}.png")


def compute_ssim(pdf_png: Path, canvas_png: Path) -> Dict[str, Any]:
    im_pdf = Image.open(pdf_png).convert("RGB")
    im_can = Image.open(canvas_png).convert("RGB")

    # Match exact pixel bounds without introducing whole-image bilinear blur on <=2 px rounding diffs
    if im_pdf.size != im_can.size:
        dw = abs(im_pdf.size[0] - im_can.size[0])
        dh = abs(im_pdf.size[1] - im_can.size[1])
        if dw <= 2 and dh <= 2:
            w = min(im_pdf.size[0], im_can.size[0])
            h = min(im_pdf.size[1], im_can.size[1])
            im_pdf = im_pdf.crop((0, 0, w, h))
            im_can = im_can.crop((0, 0, w, h))
        else:
            im_can = im_can.resize(im_pdf.size, Image.Resampling.LANCZOS)

    arr_pdf = np.asarray(im_pdf, dtype=np.uint8)
    arr_can = np.asarray(im_can, dtype=np.uint8)

    score = float(ssim(arr_pdf, arr_can, channel_axis=2, data_range=255))
    mean_abs_diff = float(np.mean(np.abs(arr_pdf.astype(np.float32) - arr_can.astype(np.float32))))

    return {
        "ssim": round(score, 5),
        "meanAbsDiffRgb": round(mean_abs_diff, 3),
        "pdfResolution": list(im_pdf.size),
        "canvasResolution": list(im_can.size),
    }


def main() -> None:
    if not E2E_DIR.exists():
        print(f"ERROR: {E2E_DIR} does not exist. Run Playwright E2E first.", file=sys.stderr)
        sys.exit(1)

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    pdfs = sorted(E2E_DIR.glob("*.pdf"))
    if not pdfs:
        print("ERROR: No exported PDFs found in E2E output.", file=sys.stderr)
        sys.exit(1)

    e2e_metrics_path = E2E_DIR / "e2e_metrics.json"
    e2e_metrics = json.loads(e2e_metrics_path.read_text(encoding="utf-8")) if e2e_metrics_path.exists() else {}

    all_passed = True
    results: List[Dict[str, Any]] = []

    PROOFS_DIR = REPORTS_DIR / "proofs"
    PROOFS_DIR.mkdir(parents=True, exist_ok=True)
    REQUIRED_PROOFS = [
        "beast_mcc_80_174mm_autofit.pdf",
        "beast_mcc_80_174mm_autofit.svg",
        "recomb_viral_30kb_a4.pdf",
        "recomb_viral_30kb_a4.svg",
        "outbreak_5000_174mm.pdf",
        "outbreak_5000_focal_174mm.pdf",
        "ml_outbreak_205_11orf_174mm.pdf",
        "ml_outbreak_205_11orf_collapsed_174mm.pdf",
        "ml_outbreak_205_11orf_collapsed_174mm.svg",
        "ml_outbreak_205_editorial_minimal_174mm.pdf",
        "ml_outbreak_205_editorial_minimal_174mm.svg",
        "ml_outbreak_205_spotlight_focus_174mm.pdf",
        "ml_outbreak_205_spotlight_focus_174mm.svg",
        "ml_outbreak_205_lineage_mutations_174mm.pdf",
        "ml_outbreak_205_lineage_mutations_174mm.svg",
        "ml_outbreak_205_circular_rings_174mm.pdf",
        "ml_outbreak_205_circular_rings_174mm.svg",
        "ml_outbreak_205_classic_monograph_174mm.pdf",
        "ml_outbreak_205_classic_monograph_174mm.svg",
        "demo2_wildlife_paramyxo_circular_v07_174mm.pdf",
        "demo2_wildlife_paramyxo_circular_v07_174mm.svg",
        "demo3_recomb_multitier_lollipops_174mm.pdf",
        "demo3_recomb_multitier_lollipops_174mm.svg",
        "v07_iqtree_protein_panel_a_174mm.pdf",
        "v07_iqtree_protein_panel_a_174mm.svg",
        "v08_spotlight_identity_callout_cells.pdf",
        "v08_spotlight_identity_callout_cells.svg",
        "v08_spotlight_identity_full_context.pdf",
        "v08_spotlight_identity_full_context.svg",
        "v08_study_isolates_bold_italic.pdf",
        "v08_study_isolates_bold_italic.svg",
        "v08_focused_subtree_clean.pdf",
        "v08_focused_subtree_clean.svg",
    ]

    for pdf_path in pdfs:
        slug = pdf_path.stem
        expected_path = E2E_DIR / f"{slug}.expected.json"
        canvas_png = E2E_DIR / f"{slug}.canvas.png"

        expected_meta = json.loads(expected_path.read_text(encoding="utf-8")) if expected_path.exists() else {}
        expected_texts = expected_meta.get("expectedTexts", [])
        required_track_headers = expected_meta.get("requiredTrackHeaders", [])
        expected_w = expected_meta.get("widthPt")
        expected_h = expected_meta.get("heightPt")

        audit = audit_pdf(pdf_path, expected_texts, expected_w, expected_h, required_track_headers)
        pdf_png = rasterize_pdf_300dpi(pdf_path, E2E_DIR / f"{slug}.pdf_300dpi")

        parity = compute_ssim(pdf_png, canvas_png)
        ssim_ok = parity["ssim"] >= SSIM_THRESHOLD

        extra_errors: List[str] = []
        # Hidden-data export privacy audit: excluded sentinel taxon & category MUST NOT appear in PDF text
        if slug == "v08_focused_subtree_clean":
            pdf_text = subprocess.check_output(["pdftotext", str(pdf_path), "-"], text=True)
            if "SENTINEL_EXCLUDED_999" in pdf_text or "SENTINEL_CAT_999" in pdf_text:
                extra_errors.append("Privacy leak: SENTINEL_EXCLUDED_999 or SENTINEL_CAT_999 found in focused PDF text!")
        if slug == "v08_study_isolates_bold_italic":
            font_names_concat = " ".join(f["name"] for f in audit["fonts"])
            if "BoldItalic" not in font_names_concat:
                extra_errors.append(f"Expected embedded LiberationSans-BoldItalic font, got: {font_names_concat}")

        fixture_passed = bool(audit["passed"]) and ssim_ok and len(extra_errors) == 0
        if not fixture_passed:
            all_passed = False

        # Copy 300 DPI PDF raster to qa/reports/ for human/visual inspection & PR artifact
        report_png = REPORTS_DIR / f"render_300dpi_{slug}.png"
        shutil.copy2(pdf_png, report_png)

        results.append(
            {
                "slug": slug,
                "passed": fixture_passed,
                "widthMm": expected_meta.get("widthMm"),
                "heightMm": expected_meta.get("heightMm"),
                "layoutMode": expected_meta.get("layoutMode"),
                "journalPreset": expected_meta.get("journalPreset"),
                "resolvedTipLabelMode": expected_meta.get("resolvedTipLabelMode"),
                "effectiveBranchStrokePt": expected_meta.get("effectiveBranchStrokePt"),
                "treeWidthPt": expected_meta.get("treeWidthPt"),
                "pdfBytes": pdf_path.stat().st_size,
                "fonts": audit["fonts"],
                "imageXObjectCount": audit["imageXObjectCount"],
                "expectedTextCount": audit["expectedTextCount"],
                "missingTextCount": audit["missingTextCount"],
                "requiredTrackHeaderCount": audit["requiredTrackHeaderCount"],
                "missingTrackHeaders": audit["missingTrackHeaders"],
                "ssim": parity["ssim"],
                "ssimPassed": ssim_ok,
                "meanAbsDiffRgb": parity["meanAbsDiffRgb"],
                "resolutionPx": parity["pdfResolution"],
                "renderedPng": str(report_png.relative_to(REPO_ROOT)),
                "errors": audit["errors"]
                + extra_errors
                + ([] if ssim_ok else [f"SSIM {parity['ssim']:.4f} < {SSIM_THRESHOLD}"]),
            }
        )

    # Copy inspectable vector proof artifacts (PDF + SVG) to qa/reports/proofs/
    staged_proofs: List[Dict[str, Any]] = []
    missing_proofs: List[str] = []
    for fname in REQUIRED_PROOFS:
        src = E2E_DIR / fname
        dst = PROOFS_DIR / fname
        if src.exists():
            shutil.copy2(src, dst)
            staged_proofs.append(
                {
                    "file": str(dst.relative_to(REPO_ROOT)),
                    "bytes": dst.stat().st_size,
                }
            )
        else:
            missing_proofs.append(fname)
            all_passed = False

    # Verify fresh-context .vphy round-trip canvas parity (target SSIM >= 0.99)
    vphy_before = E2E_DIR / "vphy_roundtrip_before.png"
    vphy_after = E2E_DIR / "vphy_roundtrip_after.png"
    vphy_roundtrip: Dict[str, Any]
    if vphy_before.exists() and vphy_after.exists():
        rt_parity = compute_ssim(vphy_before, vphy_after)
        rt_ok = rt_parity["ssim"] >= 0.99
        if not rt_ok:
            all_passed = False
        vphy_roundtrip = {
            "passed": rt_ok,
            "threshold": 0.99,
            "ssim": rt_parity["ssim"],
            "meanAbsDiffRgb": rt_parity["meanAbsDiffRgb"],
            "resolutionPx": rt_parity["pdfResolution"],
        }
    else:
        all_passed = False
        vphy_roundtrip = {
            "passed": False,
            "threshold": 0.99,
            "error": "Missing vphy_roundtrip_before.png or vphy_roundtrip_after.png",
        }

    # Verify v0.8 fresh-context focused-subtree .vphy v2 round-trip canvas parity (target SSIM >= 0.999)
    v08_sub_before = E2E_DIR / "vphy_v08_subtree_before.png"
    v08_sub_after = E2E_DIR / "vphy_v08_subtree_after.png"
    vphy_subtree_roundtrip: Dict[str, Any]
    if v08_sub_before.exists() and v08_sub_after.exists():
        sub_parity = compute_ssim(v08_sub_before, v08_sub_after)
        sub_ok = sub_parity["ssim"] >= 0.999
        if not sub_ok:
            all_passed = False
        vphy_subtree_roundtrip = {
            "passed": sub_ok,
            "threshold": 0.999,
            "ssim": sub_parity["ssim"],
            "meanAbsDiffRgb": sub_parity["meanAbsDiffRgb"],
            "resolutionPx": sub_parity["pdfResolution"],
        }
    else:
        all_passed = False
        vphy_subtree_roundtrip = {
            "passed": False,
            "threshold": 0.999,
            "error": "Missing vphy_v08_subtree_before.png or vphy_v08_subtree_after.png",
        }

    # Also copy key UI screenshots for visual verification
    for ui_png in sorted(E2E_DIR.glob("ui_*.png")):
        shutil.copy2(ui_png, REPORTS_DIR / ui_png.name)

    summary = {
        "allPassed": all_passed,
        "ssimThreshold": SSIM_THRESHOLD,
        "e2e": e2e_metrics,
        "pdfAudits": results,
        "vphyRoundTrip": vphy_roundtrip,
        "vphySubtreeRoundTrip": vphy_subtree_roundtrip,
        "vectorProofs": staged_proofs,
        "missingProofs": missing_proofs,
    }

    summary_path = REPORTS_DIR / "qa_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    print("=== viralphy Vector PDF & 300 DPI SSIM Parity Summary ===")
    for r in results:
        status = "PASS" if r["passed"] else "FAIL"
        font_names = ",".join(f"{f['name']}({f['type']},emb={f['emb']})" for f in r["fonts"])
        print(
            f"  [{status}] {r['slug']:38s}  SSIM={r['ssim']:.4f}  imgs={r['imageXObjectCount']}  "
            f"txt={r['expectedTextCount'] - r['missingTextCount']}/{r['expectedTextCount']}  "
            f"hdrs={r['requiredTrackHeaderCount'] - len(r['missingTrackHeaders'])}/{r['requiredTrackHeaderCount']}  "
            f"fonts=[{font_names}]"
        )
        for err in r["errors"]:
            print(f"         ERROR: {err}")

    if vphy_roundtrip.get("passed"):
        print(
            f"  [PASS] Fresh-context .vphy round-trip canvas parity: SSIM={vphy_roundtrip['ssim']:.5f} (>= 0.99)"
        )
    else:
        print(f"  [FAIL] Fresh-context .vphy round-trip canvas parity failed: {vphy_roundtrip}")

    if vphy_subtree_roundtrip.get("passed"):
        print(
            f"  [PASS] Fresh-context v0.8 focused-subtree .vphy v2 parity: SSIM={vphy_subtree_roundtrip['ssim']:.5f} (>= 0.999)"
        )
    else:
        print(f"  [FAIL] Fresh-context v0.8 focused-subtree .vphy v2 parity failed: {vphy_subtree_roundtrip}")

    if missing_proofs:
        print(f"  [FAIL] Missing required vector proofs: {missing_proofs}")
    else:
        print(f"  [PASS] Staged {len(staged_proofs)} inspectable vector proofs in qa/reports/proofs/")

    if not all_passed:
        sys.exit(1)


if __name__ == "__main__":
    main()
