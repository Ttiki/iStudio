#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -n "${IPATHWAY_DIR:-}" ]; then
  if [ ! -f "$IPATHWAY_DIR/ipathway-core/src/main/java/com/clementcombier/ipathway/PathwayCompiler.java" ]; then
    echo "IPATHWAY_DIR is not an iPathway checkout." >&2
    exit 1
  fi
  echo "Using iPathway checkout: $IPATHWAY_DIR"
  exit 0
fi
repo="https://github.com/Ttiki/iPathway.git"
dest="vendor/iPathway"
mkdir -p vendor
if [ -d "$dest/.git" ]; then
  git -C "$dest" fetch --depth 1 origin main
  git -C "$dest" checkout main
  git -C "$dest" pull --ff-only origin main
else
  git clone --depth 1 --branch main "$repo" "$dest"
fi
echo "iPathway revision updated."
