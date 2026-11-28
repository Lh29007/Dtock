#!/bin/sh
# Teste un rootfs Ruche : extrait l'archive dans un dossier temporaire,
# vérifie le sha256, installe fzf DANS LA COPIE avec apt, teste fzf,
# puis supprime le rootfs extrait (même en cas d'échec).
# L'archive d'origine n'est jamais modifiée.
#
# Usage : sudo sh ruche/scripts/test-rootfs.sh CHEMIN/ruche-rootfs-bookworm-armhf.tar.gz
# Prérequis : root et binfmt armv7 (qemu-user-static), comme pour le build.
set -eu

ARCHIVE="${1:?usage : test-rootfs.sh ARCHIVE.tar.gz}"
[ "$(id -u)" -eq 0 ] || { echo "ce script doit tourner en root" >&2; exit 1; }
[ -f "$ARCHIVE" ] || { echo "archive absente : $ARCHIVE" >&2; exit 1; }

WORK=$(mktemp -d)
ROOT="$WORK/rootfs"
cleanup() {
    rm -rf "$WORK"
    echo "== rootfs temporaire supprimé"
}
trap cleanup EXIT

echo "== 1. Vérification du sha256"
if [ -f "$ARCHIVE.sha256" ]; then
    (cd "$(dirname "$ARCHIVE")" && sha256sum -c "$(basename "$ARCHIVE").sha256")
else
    echo "pas de fichier .sha256 à côté, vérification ignorée"
fi

echo "== 2. Extraction dans un dossier temporaire"
mkdir -p "$ROOT"
tar -xzpf "$ARCHIVE" -C "$ROOT" --numeric-owner

echo "== 3. Identité et architecture"
chroot "$ROOT" /bin/sh -c 'grep PRETTY_NAME /etc/os-release; dpkg --print-architecture'

echo "== 4. apt installe fzf dans la copie (réseau requis)"
cp /etc/resolv.conf "$ROOT/etc/resolv.conf"
chroot "$ROOT" /usr/bin/apt-get update
chroot "$ROOT" /usr/bin/apt-get install -y --no-install-recommends fzf
chroot "$ROOT" /usr/bin/fzf --version

echo "== 5. Test fzf (mode filtre, sans terminal)"
expected="beta"
got=$(printf 'alpha\nbeta\ngamma\n' | chroot "$ROOT" /usr/bin/fzf --filter=bet | head -n 1)
if [ "$got" != "$expected" ]; then
    echo "ÉCHEC fzf : attendu '$expected', obtenu '$got'" >&2
    exit 1
fi
echo "OK fzf --filter : $got"

echo "== 6. ruche dans le rootfs"
chroot "$ROOT" /usr/local/bin/ruche list
chroot "$ROOT" /usr/local/bin/ruche doctor

echo "== Tous les tests sont passés"
