#!/usr/bin/env bash
# Ships one build of the developer docs (apps/docs/out, a static export) to the server, where the
# edge Caddy serves it (deploy/edge/Caddyfile, DOCS_HOST). Run by the Deploy docs workflow after it
# has built and tested the site. Files only: nothing restarts, and the edge is never reloaded.
#
#   PRODUCTION_SSH=deploy@<server> deploy/scripts/ship-docs.sh <version> [out-dir]
#
# On the server: /srv/tipme-edge/docs/releases/<version>/ holds the files, and docs/current (a
# relative link, which resolves the same inside the edge container's read-only mount) is swapped to
# it in one rename, so a visitor never sees half a site. The last 3 releases are kept for a quick
# switch back: ln -sfn releases/<older> current.tmp && mv -Tf current.tmp current.
set -euo pipefail

version=${1:-}
[[ "$version" =~ ^[0-9a-f]{7,40}$ ]] || { echo "usage: ship-docs.sh <version (git sha)> [out-dir]" >&2; exit 2; }
here=$(cd "$(dirname "$0")/../.." && pwd)
out=${2:-$here/apps/docs/out}
[[ -f "$out/index.html" && -f "$out/404.html" ]] || { echo "No docs build in $out: run pnpm --filter @tipme/docs build first." >&2; exit 2; }
target=${PRODUCTION_SSH:?set PRODUCTION_SSH, e.g. deploy@203.0.113.10}
docs=${PRODUCTION_DOCS_HOME:-/srv/tipme-edge/docs}
ssh_opts=(-o BatchMode=yes -o StrictHostKeyChecking=yes)
[[ -n "${PRODUCTION_SSH_KEY_FILE:-}" ]] && ssh_opts+=(-i "$PRODUCTION_SSH_KEY_FILE")

echo "==> Copying the docs build $version"
tar -C "$out" -cz . |
  ssh "${ssh_opts[@]}" "$target" "set -e
rm -rf '$docs/releases/$version.incoming'
mkdir -p '$docs/releases/$version.incoming'
tar -C '$docs/releases/$version.incoming' -xz
rm -rf '$docs/releases/$version'
mv '$docs/releases/$version.incoming' '$docs/releases/$version'
cd '$docs'
ln -sfn 'releases/$version' current.tmp
# GNU mv -T (the server); BSD mv -h where -T does not exist. Either renames the link itself.
mv -Tf current.tmp current 2>/dev/null || mv -hf current.tmp current
# Keep the 3 newest releases, never the one now serving.
ls -1t releases | grep -v '\.incoming$' | tail -n +4 | while read -r old; do
  [ \"\$old\" = '$version' ] || rm -rf \"releases/\$old\"
done
echo \"Docs now serve \$(readlink current).\""
