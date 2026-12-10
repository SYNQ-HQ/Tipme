#!/usr/bin/env bash
# Puts the Ubuntu archive back into apt's sources when a CI runner has none, before
# `playwright install --with-deps` asks apt for the browser's system packages.
#
# Why: GitHub's ubuntu-26.04 runner image 20261207.23.1 listed only packages.microsoft.com, so apt
# could not find fonts-unifont, xfonts-scalable and the rest, and the install stopped with exit 100
# on every job that landed on that image. Runners that already have the archive are left alone.
#
# Settings (for tests; CI uses the defaults): APT_ETC, OS_RELEASE, UBUNTU_KEYRING, SUDO, APT_UPDATE.
set -euo pipefail

apt_etc="${APT_ETC:-/etc/apt}"
os_release="${OS_RELEASE:-/etc/os-release}"
keyring="${UBUNTU_KEYRING:-/usr/share/keyrings/ubuntu-archive-keyring.gpg}"
sudo_cmd="${SUDO-sudo}"
apt_update="${APT_UPDATE:-apt-get update -q}"

if grep -rqsE 'archive\.ubuntu\.com|ports\.ubuntu\.com' \
  "$apt_etc/sources.list" "$apt_etc/sources.list.d"; then
  echo "apt sources: the Ubuntu archive is listed; nothing to do."
  exit 0
fi

echo "apt sources: no Ubuntu archive source on this runner; adding it. Listed now:"
ls -1 "$apt_etc/sources.list.d" 2>/dev/null || true

if [ ! -s "$keyring" ]; then
  echo "apt sources: the Ubuntu archive keyring ($keyring) is missing; not adding unsigned sources." >&2
  exit 1
fi

codename="$(. "$os_release" && echo "${VERSION_CODENAME:?no VERSION_CODENAME in $os_release}")"
components='main universe restricted multiverse'

$sudo_cmd tee "$apt_etc/sources.list.d/ubuntu-archive.sources" > /dev/null <<EOF
Types: deb
URIs: http://azure.archive.ubuntu.com/ubuntu/
Suites: $codename $codename-updates $codename-backports
Components: $components
Signed-By: $keyring

Types: deb
URIs: http://security.ubuntu.com/ubuntu/
Suites: $codename-security
Components: $components
Signed-By: $keyring
EOF

$sudo_cmd $apt_update
