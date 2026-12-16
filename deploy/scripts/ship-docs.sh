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
# The folder is created once by the edge's owner (docs/runbooks/docs-site.md); the deploy user only
# writes inside it.
if ! mkdir -p '$docs/releases' 2>/dev/null || [ ! -w '$docs' ] || [ ! -w '$docs/releases' ]; then
  cat >/dev/null
  echo \"ERROR: $docs is not writable by \$(id -un). As the edge's owner: mkdir -p '$docs/releases' && chown -R \$(id -un) '$docs'\" >&2
  exit 1
fi
cd '$docs'
if [ \"\$(readlink current 2>/dev/null)\" = 'releases/$version' ]; then
  # Re-running for the build already serving: never touch the live folder.
  cat >/dev/null
  echo 'Docs already serves $version; nothing changed.'
  exit 0
fi
rm -rf 'releases/$version.incoming'
mkdir 'releases/$version.incoming'
tar -C 'releases/$version.incoming' -xz
# Not serving (checked above), so an older copy of this version can go.
rm -rf 'releases/$version'
mv 'releases/$version.incoming' 'releases/$version'
ln -sfn 'releases/$version' current.tmp
# GNU mv -T (the server); BSD mv -h where -T does not exist. Either renames the link itself.
mv -Tf current.tmp current 2>/dev/null || mv -hf current.tmp current
# Keep the 3 newest releases, never the one now serving.
ls -1t releases | grep -v '\\.incoming\$' | tail -n +4 | while read -r old; do
  [ \"\$old\" = '$version' ] || rm -rf \"releases/\$old\"
done
echo \"Docs now serve \$(readlink current).\""
