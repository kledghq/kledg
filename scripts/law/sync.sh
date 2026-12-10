#!/bin/sh
# Copies the TypeScript package of the law repository (kledghq/law: Catala
# rules next to the text of the law, compiled to TypeScript) into lib/law,
# and records its commit and file hashes in lib/law/vendor.json. Never edit
# lib/law by hand: change the law repository, then run this script
# (LAW_REPO, default ../kledg-law next to this repository).
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
law=${LAW_REPO:-$(cd "$root/.." && pwd)/kledg-law}
dest=$root/lib/law

if [ -n "$(git -C "$law" status --porcelain -- src droit manifest.json)" ]; then
  echo "kledg-law has uncommitted changes in src, droit or manifest.json: commit them first" >&2
  exit 1
fi
mkdir -p "$dest"
find "$dest" -mindepth 1 -maxdepth 1 ! -name __tests__ -exec rm -rf {} +
cp -R "$law/src/." "$dest/"
commit=$(git -C "$law" rev-parse --short HEAD)
compiler=$(node -e "console.log(require('$law/manifest.json').compiler)")
node "$root/scripts/law/vendor.mjs" write "kledghq/law@$commit" "$compiler"
echo "lib/law synced from kledghq/law@$commit ($compiler)"
