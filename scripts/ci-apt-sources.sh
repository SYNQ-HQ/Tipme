#!/usr/bin/env bash
# Adds a direct Ubuntu archive source to apt, unless one is already listed, before
# `playwright install --with-deps` asks apt for the browser's system packages.
#
# Why: on 10 Dec some GitHub ubuntu-26.04 runners (image 20261207.23.1) had no working Ubuntu source;
# apt fetched only packages.microsoft.com, could not find fonts-unifont, xfonts-scalable and the
# rest, and the install stopped with exit 100. Other runners list the archive only through a mirror
# list (mirror+file:/etc/apt/apt-mirrors.txt); there the direct source is a second route to the same
# archive, which costs one extra index fetch.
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
  echo "apt sources: a direct Ubuntu archive source is listed; nothing to do."
  exit 0
fi

echo "apt sources: no direct Ubuntu archive source on this runner; adding one. Listed now:"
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
