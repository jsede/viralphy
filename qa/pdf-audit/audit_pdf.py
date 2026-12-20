#!/usr/bin/env python3
"""
PDF vector & typography auditor for viralphy QA gates (Gate 2 & Gate 4).

Checks:
  1. pdffonts: verifies every embedded font is TrueType (or CID TrueType) with emb=yes (zero unembedded fallbacks).
  2. pdftotext: verifies 100% verbatim presence of all expected visible tip labels and axis labels.
  3. pypdf: inspects every page and recursive Form XObject resource tree to assert ZERO /Image XObjects.
  4. Physical page dimensions (pt/mm) match the expected journal preset if provided.

Exits 0 on PASS, 1 on FAIL, printing structured JSON to stdout.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Set

from pypdf import PdfReader


def run_pdffonts(pdf_path: Path) -> List[Dict[str, str]]:
    proc = subprocess.run(
        ["pdffonts", str(pdf_path)],
        check=True,
        capture_output=True,
        text=True,
    )
    lines = [ln for ln in proc.stdout.splitlines() if ln.strip()]
    if len(lines) < 3:
        return []
    fonts: List[Dict[str, str]] = []
    # Parse columns from pdffonts tabular output:
    # name | type | encoding | emb | sub | uni | object ID
    for line in lines[2:]:
        m = re.match(
            r"^(?P<name>\S+)\s+(?P<type>.+?)\s+(?P<enc>Identity-H|WinAnsi|MacRoman|Standard|Custom|Builtin|\S+)\s+"
            r"(?P<emb>yes|no)\s+(?P<sub>yes|no)\s+(?P<uni>yes|no)\s+(?P<obj>\d+\s+\d+)\s*$",
            line.strip(),
        )
        if m:
            fonts.append(
                {
                    "name": m.group("name"),
                    "type": m.group("type").strip(),
                    "encoding": m.group("enc"),
                    "emb": m.group("emb"),
                    "sub": m.group("sub"),
                    "uni": m.group("uni"),
                }
            )
    return fonts


def run_pdftotext(pdf_path: Path) -> str:
    proc = subprocess.run(
        ["pdftotext", "-raw", str(pdf_path), "-"],
        check=True,
        capture_output=True,
        text=True,
    )
    return proc.stdout


def count_image_xobjects(pdf_path: Path) -> Dict[str, Any]:
    reader = PdfReader(str(pdf_path))
    image_count = 0
    page_sizes_pt: List[List[float]] = []
    visited: Set[int] = set()

    def scan_resources(res: Any) -> None:
        nonlocal image_count
        if res is None:
            return
        if hasattr(res, "get_object"):
            res = res.get_object()
        if not isinstance(res, dict):
            return
        xobj = res.get("/XObject")
        if xobj is None:
            return
        if hasattr(xobj, "get_object"):
            xobj = xobj.get_object()
        if not isinstance(xobj, dict):
            return
        for _, ref in xobj.items():
            obj_id = id(ref)
            if obj_id in visited:
                continue
            visited.add(obj_id)
            obj = ref.get_object() if hasattr(ref, "get_object") else ref
            if not isinstance(obj, dict):
                continue
            subtype = str(obj.get("/Subtype", ""))
            if subtype == "/Image":
                image_count += 1
            elif subtype == "/Form":
                scan_resources(obj.get("/Resources"))

    for page in reader.pages:
        mb = page.mediabox
        page_sizes_pt.append([round(float(mb.width), 3), round(float(mb.height), 3)])
        scan_resources(page.get("/Resources"))

    return {
        "pageCount": len(reader.pages),
        "pageSizesPt": page_sizes_pt,
        "imageXObjectCount": image_count,
    }


def normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def run_pypdf_text(pdf_path: Path) -> str:
    reader = PdfReader(str(pdf_path))
    return "\n".join(page.extract_text() or "" for page in reader.pages)


def audit_pdf(
    pdf_path: Path,
    expected_texts: List[str],
    expected_width_pt: float | None = None,
    expected_height_pt: float | None = None,
    required_track_headers: List[str] | None = None,
) -> Dict[str, Any]:
    errors: List[str] = []

    fonts = run_pdffonts(pdf_path)
    if len(fonts) == 0:
        errors.append("pdffonts reported 0 embedded fonts; expected embedded TrueType Liberation Sans.")
    for f in fonts:
        if f["emb"] != "yes":
            errors.append(f"Font {f['name']} is NOT embedded (emb={f['emb']}).")
        if "truetype" not in f["type"].lower():
            errors.append(f"Font {f['name']} is not TrueType (type={f['type']}).")

    extracted_raw = run_pdftotext(pdf_path)
    extracted_norm = normalize_ws(extracted_raw)
    extracted_compact = re.sub(r"\s+", "", extracted_raw)
    extracted_pypdf = run_pypdf_text(pdf_path)
    extracted_pypdf_norm = normalize_ws(extracted_pypdf)
    extracted_pypdf_compact = re.sub(r"\s+", "", extracted_pypdf)

    def text_present(txt: str) -> bool:
        if not txt:
            return True
        txt_norm = normalize_ws(txt)
        txt_compact = re.sub(r"\s+", "", txt)
        in_pdftotext = txt in extracted_raw or txt_norm in extracted_norm
        # Steeply rotated text runs (e.g. -58 deg track headers or circular tip labels) can be split
        # character-by-character across lines by Poppler's geometric line breaker (dropping inline spaces);
        # accept only if present BOTH in pypdf's exact TJ text stream AND in pdftotext's compact stream.
        in_rotated_both = (
            (txt in extracted_pypdf or txt_norm in extracted_pypdf_norm or txt_compact in extracted_pypdf_compact)
            and txt_compact in extracted_compact
        )
        return in_pdftotext or in_rotated_both

    missing_texts: List[str] = []
    for txt in expected_texts:
        if not txt:
            continue
        if not text_present(txt):
            missing_texts.append(txt)

    if missing_texts:
        errors.append(
            f"pdftotext missing {len(missing_texts)}/{len(expected_texts)} expected verbatim texts: {missing_texts[:8]}"
        )

    req_headers = list(required_track_headers or [])
    missing_track_headers = [h for h in req_headers if h and not text_present(h)]
    if missing_track_headers:
        errors.append(
            f"Missing {len(missing_track_headers)}/{len(req_headers)} enabled track header(s) in PDF: {missing_track_headers}"
        )

    stream_info = count_image_xobjects(pdf_path)
    if stream_info["imageXObjectCount"] != 0:
        errors.append(f"Found {stream_info['imageXObjectCount']} raster /Image XObject(s); expected 0.")

    if expected_width_pt is not None and expected_height_pt is not None and stream_info["pageSizesPt"]:
        w, h = stream_info["pageSizesPt"][0]
        if abs(w - expected_width_pt) > 0.25 or abs(h - expected_height_pt) > 0.25:
            errors.append(
                f"Page size mismatch: got {w}x{h} pt, expected {expected_width_pt:.3f}x{expected_height_pt:.3f} pt."
            )

    return {
        "pdf": str(pdf_path),
        "passed": len(errors) == 0,
        "fonts": fonts,
        "imageXObjectCount": stream_info["imageXObjectCount"],
        "pageCount": stream_info["pageCount"],
        "pageSizesPt": stream_info["pageSizesPt"],
        "expectedTextCount": len(expected_texts),
        "missingTextCount": len(missing_texts),
        "missingTextsSample": missing_texts[:10],
        "requiredTrackHeaderCount": len(req_headers),
        "missingTrackHeaders": missing_track_headers,
        "errors": errors,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Audit exported viralphy vector PDF.")
    parser.add_argument("pdf", type=Path, help="Path to exported PDF file")
    parser.add_argument(
        "--expected-json",
        type=Path,
        default=None,
        help="Optional JSON file with { expectedTexts: [...], requiredTrackHeaders: [...], widthPt, heightPt }",
    )
    args = parser.parse_args()

    expected_texts: List[str] = []
    required_track_headers: List[str] = []
    expected_w = None
    expected_h = None
    if args.expected_json and args.expected_json.exists():
        meta = json.loads(args.expected_json.read_text(encoding="utf-8"))
        expected_texts = list(meta.get("expectedTexts", []))
        required_track_headers = list(meta.get("requiredTrackHeaders", []))
        expected_w = meta.get("widthPt")
        expected_h = meta.get("heightPt")

    result = audit_pdf(args.pdf, expected_texts, expected_w, expected_h, required_track_headers)
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["passed"] else 1)


if __name__ == "__main__":
    main()
