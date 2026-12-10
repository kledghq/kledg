#!/bin/sh
# Regenerates lib/tax-rules/generated and lib/tax-rules/runtime from the
# Catala sources in lib/tax-rules/catala, with the TypeScript backend of the
# Catala fork (https://github.com/kledghq/catala, branch typescript-backend).
#
# Needs a checkout of the fork (CATALA_REPO, default ../catala next to this
# repository) built in its dev image (kledg/README.md there). The rules are
# compiled with --autotest: each #[test] scope of the sources is run by the
# Catala interpreter and its results become assertions in the generated code,
# which lib/tax-rules/__tests__ executes.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
catala_repo=${CATALA_REPO:-$(cd "$root/.." && pwd)/catala}
image=${CATALA_IMAGE:-kledg-catala-dev}
rules=$root/lib/tax-rules
out=$rules/generated
rt=$rules/runtime

rm -rf "$out" "$rt"
mkdir -p "$out" "$rt"

docker run --rm -v "$catala_repo":/src -v "$root":/kledg "$image" sh -ec '
  export PATH=/src/_install/bin:$PATH
  plugins=/src/_build/default/compiler/plugins
  opts="--plugin-dir=$plugins --runtime ../runtime --import-ext="
  cd /kledg/lib/tax-rules/catala
  # The interpreter (--autotest) needs the stdlib compiled for OCaml.
  rm -rf _build && clerk run franchise_tva.catala_fr >/dev/null
  for f in *.catala_fr; do
    m=$(grep -m1 "^> Module" "$f" | sed -E "s/> Module ([A-Za-z0-9_]+).*/\1/")
    catala typescript $opts --stdlib=_build/libcatala -I . --autotest "$f" -o /kledg/lib/tax-rules/generated/$m.ts
  done
  rm -rf _build
  cd /src/stdlib
  for f in *_fr.catala_fr; do
    m=$(grep -m1 "^> Module" "$f" | sed -E "s/> Module ([A-Za-z0-9_]+).*/\1/")
    catala typescript $opts --no-stdlib -I . "$f" -o /kledg/lib/tax-rules/generated/$m.ts
  done
'

# Hand-written parts, imported with Kledg's conventions (no extension).
for f in "$catala_repo"/stdlib/typescript/*.ts; do
  sed "s#from '@kledg/catala-runtime'#from '../runtime'#" "$f" > "$out/$(basename "$f")"
done
for f in dates.ts runtime.ts index.ts; do
  sed "s#from './\([a-z]*\)\.js'#from './\1'#g" "$catala_repo/runtimes/typescript/src/$f" > "$rt/$f"
done

# Generated files carry no host paths: positions name the source file only.
commit=$(git -C "$catala_repo" rev-parse --short HEAD)
node "$root/scripts/tax-rules/manifest.mjs" write "$commit"
echo "Generated with kledghq/catala@$commit"
