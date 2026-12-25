#!/usr/bin/env python3
"""Assemble le mod N (build/) : content.json validé contre le schéma officiel, puis archive .nullsbrawlassets.

Usage :
    python scripts/build_package.py --build-dir build --schema-dir _vendor/schema \
        --output Shelly_SD-N_MurderDrones.nullsbrawlassets

Le contenu de build/ est zippé à la racine de l'archive (aucun dossier parent).
Les patches de tables éventuels (patches/*.json) sont fusionnés à la racine de content.json.
"""

import argparse
import json
import os
import sys
import zipfile
from pathlib import Path

from jsonschema import Draft7Validator
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT7

SCHEMA_BASE = "https://ext.nulls.gg/mods/schema/"

MOD_TITLE = {
    "EN": "SD-N (Murder Drones) test model",
    "FR": "Modèle de test SD-N (Murder Drones)",
}
MOD_DESCRIPTION = {
    "EN": "Serial Designation N model built from the author's own Blender file. "
          "Unsigned build for local testing only.",
    "FR": "Modèle de Serial Designation N construit depuis le fichier Blender de l'auteur. "
          "Build non signé, réservé aux tests locaux.",
}
MOD_AUTHOR = os.environ.get("NB_MOD_AUTHOR", "Lh2")
MOD_VERSION = os.environ.get("NB_MOD_VERSION", "0.1.0")
GAME_VERSION = int(os.environ.get("NB_GAME_VERSION", "65"))

REQUIRED_MODEL = "sc3d/sd_n_geo.glb"


def load_registry(schema_dir: Path) -> Registry:
    registry = Registry()
    for path in sorted(schema_dir.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        registry = registry.with_resource(SCHEMA_BASE + path.name, Resource.from_contents(data, default_specification=DRAFT7))
    return registry


def validate_metadata(meta: dict, schema_dir: Path) -> None:
    root_schema = json.loads((schema_dir / "meta.schema.json").read_text(encoding="utf-8"))
    validator = Draft7Validator(root_schema, registry=load_registry(schema_dir))
    errors = sorted(validator.iter_errors(meta), key=lambda e: list(e.path))
    if errors:
        for err in errors:
            print(f"[build_package] schéma : {'/'.join(map(str, err.path)) or '(racine)'} : {err.message}", file=sys.stderr)
        raise SystemExit("content.json invalide selon le schéma officiel")
    print("[build_package] content.json valide selon meta.schema.json")


def collect_patches(patches_dir: Path) -> dict:
    merged = {}
    if not patches_dir.is_dir():
        return merged
    for path in sorted(patches_dir.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        overlap = set(merged) & set(data)
        if overlap:
            raise SystemExit(f"tables patchées en double dans {path.name} : {sorted(overlap)}")
        merged.update(data)
        print(f"[build_package] patch ajouté : {path.name} ({len(data)} tables)")
    return merged


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--build-dir", type=Path, default=Path("build"))
    parser.add_argument("--schema-dir", type=Path, required=True)
    parser.add_argument("--patches-dir", type=Path, default=Path("patches"))
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    model = args.build_dir / REQUIRED_MODEL
    if not model.is_file() or model.stat().st_size == 0:
        raise SystemExit(f"modèle absent ou vide : {model}")

    patches = collect_patches(args.patches_dir)
    metadata = {
        "$schema": SCHEMA_BASE + "schema.json",
        "@title": MOD_TITLE,
        "@description": MOD_DESCRIPTION,
        "@author": MOD_AUTHOR,
        "@version": MOD_VERSION,
        "@gv": GAME_VERSION,
    }
    # Le schéma officiel interdit les clés hors méta tant que schema/generated n'est pas construit :
    # les tables ne peuvent donc pas être validées ici, seules les métadonnées le sont.
    # Écart connu : Format.md déclare @gv obligatoire, mais meta.schema.json (version actuelle du dépôt schema)
    # refuse cette clé. On valide le reste et on signale l'écart au lieu de le masquer.
    schema_view = {k: v for k, v in metadata.items() if k != "@gv"}
    print("[build_package] avertissement : @gv absent du schéma officiel, présent dans Format.md (exigé par le jeu)")
    validate_metadata(schema_view, args.schema_dir)
    if patches:
        print("[build_package] tables de patches non validées : schema/generated/ absent du dépôt officiel cloné")

    content = {**metadata, **patches}
    (args.build_dir / "content.json").write_text(json.dumps(content, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    files = sorted(p for p in args.build_dir.rglob("*") if p.is_file())
    with zipfile.ZipFile(args.output, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in files:
            zf.write(path, arcname=path.relative_to(args.build_dir).as_posix())
    print(f"[build_package] archive : {args.output} ({len(files)} fichiers)")


if __name__ == "__main__":
    main()
