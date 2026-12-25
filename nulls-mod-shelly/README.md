# SD-N (Murder Drones) : pipeline de build Null's Brawl

Pipeline qui nettoie `SD-N_lM1C3W.blend`, réduit le maillage sous 8 000 triangles, exporte un `.glb` via l'addon officiel `gltf-Supercell-IO`, puis assemble un mod conforme à `nulls-mods-community/docs` et publie l'archive en **artifact GitHub Actions privé** (30 jours, pas de Release publique).

## État actuel (à lire avant de lancer)

| Étape | État |
|---|---|
| Nettoyage de scène (Lights, Weapons, Expression, Anchors, Clothes_Fur, WGT) | OK en local |
| Shaders → Principled BSDF, textures packées | OK en local (32 matériaux convertis, 1 laissé tel quel : `DD_Hair_1`) |
| Décimation sous 8 000 triangles | OK en local : 450 278 → **7 994** triangles |
| Export `.glb` avec l'addon `gltf-Supercell-IO` | **BLOQUÉ** : l'exporteur Supercell lève une `AssertionError` dès qu'il est activé. Un export Blender standard, sans l'addon, fonctionne. La recherche du ou des meshes fautifs est en cours (`AUX_Bottom_Eyelid.L` est l'un d'eux, d'autres restent à identifier). |
| Métadonnées `content.json` validées contre `meta.schema.json` | OK |
| Remplacement du skin de Shelly (`shotgun_girl`) | **Non implémenté** : il faut les tables CSV (`skin_confs`, `skins`…). Le dossier `schema/generated/` du dépôt officiel, qui les décrit, n'est pas dans le dépôt cloné. |
| Liaison à l'armature officielle de Shelly | **Non prévue** : aucun asset Supercell n'entre dans ce pipeline. |

Tant que l'export bloqué n'est pas réglé, le workflow échoue à l'étape « Nettoyer et exporter ». C'est volontaire : je préfère un échec visible à un `.glb` silencieusement incorrect.

## Structure

```
nulls-mod-shelly/
├── README.md
├── .gitignore
├── patches/                 # optionnel : fichiers JSON de patches de tables (TablePatches)
└── scripts/
    ├── process_model.py     # nettoyage Blender + décimation + export .glb Supercell
    └── build_package.py     # content.json validé + archive .nullsbrawlassets
```

Le workflow est dans `.github/workflows/build_nulls_mod.yml` (la racine du dépôt, obligatoire pour GitHub Actions).

## Fichier source

Le `.blend` n'est **pas** versionné par ce pipeline. Il faut le placer à `nulls-mod-shelly/SD-N_lM1C3W.blend` pour que le workflow le trouve. Le fichier fait environ 20 Mo et ne doit pas entrer dans l'historique git sans ton accord explicite.

## Contraintes vérifiées dans la doc officielle

- L'addon `gltf-Supercell-IO` exige **Blender 5.2+** (le Blender 4.2 LTS initialement demandé ne convient pas). Le pipeline utilise le module `bpy==5.2.6` pour CI et local.
- Un mod non signé se teste avec le APK de développement de Null's Brawl (`docs/english/TestingGuide.md`). Une archive signée passe par le bot `@nulls_mods_bot` (JSON seul, valable 3 jours) ou par la revue manuelle « Pro » (`SigningGuide.md`).
- `@gv` est exigé par `Format.md` mais absent de `meta.schema.json`. Le script le garde et affiche l'écart. À vérifier avant toute soumission.
- Le budget « < 8 000 triangles » est une contrainte de ce pipeline, pas une règle du jeu documentée. Le résultat est très grossier : le maillage de départ fait 187 578 triangles de base et 450 278 une fois les modificateurs évalués.

## Lancer en local

```bash
python -m pip install "bpy==5.2.6" jsonschema referencing httpx anyio certifi httpcore attrs h11 flatbuffers Pillow
git clone --depth 1 https://github.com/nulls-mods-community/gltf-Supercell-IO _vendor/gltf-Supercell-IO
git clone --depth 1 https://github.com/nulls-mods-community/schema _vendor/schema
python -m pip install _vendor/gltf-Supercell-IO/gltf_supercell_io/vendor/neko_web_api_client-1.1.0-py3-none-any.whl
python scripts/process_model.py --input SD-N_lM1C3W.blend --addon-root _vendor/gltf-Supercell-IO --out build/sc3d/sd_n_geo.glb --report build/process_report.json
python scripts/build_package.py --build-dir build --schema-dir _vendor/schema --output Shelly_SD-N_MurderDrones.nullsbrawlassets
```

## Lancer sur GitHub Actions

Onglet **Actions** → **build-nulls-mod-sd-n** → **Run workflow**. Le résultat est dans l'artifact `Shelly_SD-N_MurderDrones`.
