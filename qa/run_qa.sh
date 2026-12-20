#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

echo "=== [1/6] Generating deterministic torture-test fixtures ==="
python3 qa/fixtures/generate_fixtures.py

echo "=== [2/6] Running TypeScript typecheck & Vitest unit/vector gates ==="
pnpm typecheck
pnpm test

echo "=== [3/6] Building production bundle (base './', strict connect-src 'none' CSP) ==="
pnpm build

echo "=== [4/6] Verifying production index.html CSP, _headers & relative asset paths ==="
grep -q "connect-src 'none'" apps/web/dist/index.html || {
  echo "FAIL: apps/web/dist/index.html missing connect-src 'none' CSP!" >&2
  exit 1
}
grep -q 'src="./assets/' apps/web/dist/index.html || {
  echo "FAIL: apps/web/dist/index.html missing relative ./assets/ script path!" >&2
  exit 1
}
test -f apps/web/dist/_headers && grep -q "connect-src 'none'" apps/web/dist/_headers || {
  echo "FAIL: apps/web/dist/_headers missing or lacking connect-src 'none' CSP!" >&2
  exit 1
}
echo "CSP, _headers, and relative ./ asset paths verified."

echo "=== [5/6] Serving production dist/ locally and running Playwright E2E + Zero-Egress + Perf + Geometry Gates ==="
rm -rf qa/reports/tmp/e2e
mkdir -p qa/reports/tmp/e2e

python3 -m http.server 4173 --bind 127.0.0.1 --directory apps/web/dist >/tmp/viralphy_qa_http.log 2>&1 &
SERVER_PID=$!
cleanup() {
  kill "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT

# Wait up to 10s for static server readiness
for _ in $(seq 1 40); do
  if curl -sSf http://127.0.0.1:4173/ >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done

pnpm exec playwright test

echo "=== [6/6] Running pdffonts, pdftotext, pypdf /Image audit & 300 DPI Canvas-vs-PDF SSIM Parity ==="
python3 qa/pdf-audit/compare_ssim.py

echo "=== ALL AUTOMATED QA GATES PASSED ==="
