#!/usr/bin/env bash
#
# sign-firefox.sh — Sign one or more extensions on AMO's *unlisted* channel
# (private: never published, only signed) so release Firefox installs them
# permanently. The signed .xpi lands in dist/ and is committed so every machine
# installs the same file without re-signing.
#
# Requires AMO API credentials in the environment (never commit them):
#   export WEB_EXT_API_KEY=user:12345:67   WEB_EXT_API_SECRET=...
# AMO refuses a version it has already signed: bump "version" in the manifest
# before re-signing a changed extension.
#
# Usage: ./sign-firefox.sh <extension-dir>...   e.g. ./sign-firefox.sh site-info

set -euo pipefail

readonly ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly DIST="${ROOT}/dist"

: "${WEB_EXT_API_KEY:?set WEB_EXT_API_KEY (addons.mozilla.org/developers/addon/api/key/)}"
: "${WEB_EXT_API_SECRET:?set WEB_EXT_API_SECRET}"
[[ $# -gt 0 ]] || { echo "usage: $0 <extension-dir>..." >&2; exit 1; }

mkdir -p "$DIST"
for ext in "$@"; do
  src="${ROOT}/${ext%/}"
  [[ -f "${src}/manifest.json" ]] || { echo "no manifest.json in ${src}" >&2; exit 1; }
  echo "signing ${ext}…"
  npx --yes web-ext sign \
    --channel=unlisted \
    --source-dir="$src" \
    --artifacts-dir="$DIST" \
    --ignore-files='icons/*.svg' 'icons/state/*.svg'
done
ls -l "$DIST"
