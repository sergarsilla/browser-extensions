#!/usr/bin/env bash
# Renders the SVG icon sources into the PNG sizes the manifests use
# (Chromium does not accept SVG manifest icons). Requires rsvg-convert.
# Country flags are generated separately by tools/update-data.py.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
render() {
  local svg="$1" base="$2"; shift 2
  for size in "$@"; do
    rsvg-convert -w "$size" -h "$size" "$svg" -o "${base}-${size}.png"
  done
}
for svg in */icons/icon.svg; do
  render "$svg" "$(dirname "$svg")/icon" 16 32 48 128
done
for svg in site-info/icons/state/*.svg; do
  render "$svg" "${svg%.svg}" 16 32
done
echo "icons rendered"
