#!/usr/bin/env bash
# Read a scanned PDF (no text layer) into text with OCR, page by page, for scripts/law/parse_act_pdf.py.
#   scripts/law/ocr_pdf.sh act959.pdf act959.txt
# Needs poppler-utils (pdftoppm) and tesseract-ocr. One thread per page process keeps a small machine responsive.
set -euo pipefail
pdf="$1"; out="$2"; dir="$(mktemp -d)"
pdftoppm -r 300 -gray "$pdf" "$dir/p"
ls "$dir"/p-*.pgm | OMP_THREAD_LIMIT=1 xargs -P "$(nproc)" -I{} sh -c 'OMP_THREAD_LIMIT=1 tesseract "{}" "{}" --psm 4 >/dev/null 2>&1'
for f in $(ls "$dir"/p-*.pgm.txt | sort); do cat "$f"; printf '\f\n'; done > "$out"
rm -rf "$dir"
