#!/bin/sh
# Construit le rootfs Ruche : Debian bookworm armhf, minimal, avec apt à jour
# et aucun paquet supplémentaire.
#
# Exécution : sudo sh ruche/scripts/build-rootfs.sh
# Prérequis : root, debootstrap, et binfmt armv7 (qemu-user-static) sur l'hôte.
set -eu

HERE=$(cd "$(dirname "$0")/.." && pwd)
SUITE="${SUITE:-bookworm}"
ARCH="armhf"
MIRROR="${MIRROR:-http://deb.debian.org/debian}"
OUT="${OUT:-$HERE/dist}"
NAME="ruche-rootfs-${SUITE}-${ARCH}"
ARCHIVE="$NAME.tar.gz"
WORK=$(mktemp -d)
ROOT="$WORK/rootfs"

cleanup() {
    rm -rf "$WORK"
}
trap cleanup EXIT

[ "$(id -u)" -eq 0 ] || { echo "ce script doit tourner en root" >&2; exit 1; }
command -v debootstrap >/dev/null || { echo "debootstrap absent" >&2; exit 1; }

echo "== 1. debootstrap minbase ($SUITE, $ARCH)"
mkdir -p "$ROOT" "$OUT"
debootstrap --variant=minbase --arch="$ARCH" "$SUITE" "$ROOT" "$MIRROR"

echo "== 2. Overlay Ruche (sources, config apt/dpkg, ruche, identité)"
cp -a "$HERE/overlay/." "$ROOT/"
chmod 0755 "$ROOT/usr/local/bin/ruche"

echo "== 3. Réseau pour apt pendant la construction"
cp /etc/resolv.conf "$ROOT/etc/resolv.conf"

echo "== 4. apt update (seul « paquet » ajouté : l'index)"
chroot "$ROOT" /usr/bin/apt-get update

echo "== 5. Normalisation des permissions dans l'archive"
# Dossiers lisibles et traversables, /root reste privé.
find "$ROOT" -type d ! -path "$ROOT/root" -exec chmod 0755 {} +
chmod 0700 "$ROOT/root"
find "$ROOT" -type f -exec chmod u+rw,go+r {} +

echo "== 6. Vérifications"
chroot "$ROOT" /bin/sh -c 'grep PRETTY_NAME /etc/os-release'
chroot "$ROOT" /bin/sh -c 'dpkg --print-architecture'
chroot "$ROOT" /usr/bin/apt-get --version | head -n 1
# Régression : dpkg et apt doivent pouvoir écrire leur base.
chroot "$ROOT" /bin/sh -c 'touch /var/lib/dpkg/.write-test && rm /var/lib/dpkg/.write-test'
chroot "$ROOT" /usr/local/bin/ruche help >/dev/null
chroot "$ROOT" /usr/local/bin/ruche list
chroot "$ROOT" /usr/local/bin/ruche doctor

echo "== 7. Nettoyage (cache .deb, journaux, DNS de build)"
chroot "$ROOT" /usr/bin/apt-get clean
find "$ROOT/var/log" -type f -exec truncate -s 0 {} + 2>/dev/null || true
: > "$ROOT/etc/resolv.conf"

echo "== 8. Archive (propriétaires forcés à root)"
tar --numeric-owner --owner=0 --group=0 -C "$ROOT" -czf "$OUT/$ARCHIVE" .
(cd "$OUT" && sha256sum "$ARCHIVE" > "$ARCHIVE.sha256")
ls -la "$OUT"
cat "$OUT/$ARCHIVE.sha256"
