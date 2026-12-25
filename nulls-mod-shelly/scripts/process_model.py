#!/usr/bin/env python3
"""Nettoie SD-N_lM1C3W.blend, réduit le maillage sous le budget mobile et exporte un .glb Supercell.

Exécution (module bpy, Blender 5.2+) :
    python scripts/process_model.py \
        --input SD-N_lM1C3W.blend \
        --addon-root _vendor/gltf-Supercell-IO \
        --out build/sc3d/sd_n_geo.glb \
        --report build/process_report.json
"""

import argparse
import json
import sys
from pathlib import Path

import bpy

MAX_TRIANGLES = 8000  # budget strict : le total doit rester < 8 000
SAFETY_TARGET = 7900  # cible interne, marge sous la limite
DECIMATE_PASSES = 8
DECIMATE_NAME = "Decimate_Budget"

# Collections retirées entièrement (avec leurs sous-collections).
REMOVE_COLLECTIONS = (
    "Lights",       # lampes de scène
    "Weapons",      # Claw.L/R, Blade.L/R, SMG.L/R : variantes d'armes
    "Expression",   # expressions faciales secondaires (Blush, etc.)
    "Anchors",      # objets d'ancrage de la bouche
    "Clothes_Fur",  # fourrure du col : bloquant mobile
    "WGT",          # widgets de contrôle du rig
    "WGT_Face",     # widgets de contrôle du visage
)

# Préfixes d'objets de contrôle supprimés partout.
REMOVE_OBJECT_PREFIXES = ("WGT",)

LOG = []


def log(msg):
    print(f"[process_model] {msg}", flush=True)
    LOG.append(msg)


def walk_collections(coll):
    yield coll
    for child in coll.children:
        yield from walk_collections(child)


def remove_collection_tree(name):
    """Supprime une collection, ses sous-collections et leurs objets. Retourne le nombre d'objets retirés."""
    root = bpy.data.collections.get(name)
    if root is None:
        log(f"collection absente, ignorée : {name}")
        return 0
    colls = list(walk_collections(root))
    objs = {o for c in colls for o in c.objects}
    removed = 0
    for o in objs:
        if o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
            removed += 1
    for c in colls:
        if c.name in bpy.data.collections:
            bpy.data.collections.remove(c)
    log(f"collection retirée : {name} ({removed} objets)")
    return removed


def clear_bone_custom_shapes(removed_names):
    """Détache les widgets supprimés des os, sinon le rig garde des références mortes."""
    cleared = 0
    for arm in bpy.data.objects:
        if arm.type != "ARMATURE" or arm.pose is None:
            continue
        for pb in arm.pose.bones:
            if pb.custom_shape is not None and pb.custom_shape.name in removed_names:
                pb.custom_shape = None
                cleared += 1
    if cleared:
        log(f"formes personnalisées d'os détachées : {cleared}")


def remove_prefixed_objects():
    names = [o.name for o in bpy.data.objects if o.name.startswith(REMOVE_OBJECT_PREFIXES)]
    removed = set()
    for name in names:
        o = bpy.data.objects.get(name)
        if o is not None:
            bpy.data.objects.remove(o, do_unlink=True)
            removed.add(name)
    log(f"objets préfixés {REMOVE_OBJECT_PREFIXES} retirés : {len(removed)}")
    return removed


def referenced_objects():
    """Objets encore utilisés comme cible de contrainte, de parent ou de driver."""
    used = set()
    for o in bpy.data.objects:
        if o.parent is not None:
            used.add(o.parent.name)
        for c in o.constraints:
            if getattr(c, "target", None) is not None:
                used.add(c.target.name)
        if o.pose:
            for pb in o.pose.bones:
                for c in pb.constraints:
                    if getattr(c, "target", None) is not None:
                        used.add(c.target.name)
        ad = o.animation_data
        if ad:
            for fc in ad.drivers:
                for var in fc.driver.variables:
                    for t in var.targets:
                        if t.id is not None and hasattr(t.id, "name"):
                            used.add(t.id.name)
    return used


def remove_unused_empties():
    used = referenced_objects()
    removed = 0
    for o in list(bpy.data.objects):
        if o.type != "EMPTY" or o.name in used or o.children:
            continue
        bpy.data.objects.remove(o, do_unlink=True)
        removed += 1
    log(f"empties inutilisés retirés : {removed}")


def remove_cameras():
    removed = 0
    for o in list(bpy.data.objects):
        if o.type == "CAMERA":
            bpy.data.objects.remove(o, do_unlink=True)
            removed += 1
    log(f"caméras retirées : {removed}")


def strip_particle_systems():
    stripped = 0
    for o in bpy.data.objects:
        for m in list(o.modifiers):
            if m.type == "PARTICLE_SYSTEM":
                o.modifiers.remove(m)
                stripped += 1
    log(f"modificateurs PARTICLE_SYSTEM retirés : {stripped}")


def convert_material(mat):
    """Reconstruit un matériau Principled BSDF simple à partir du shader d'origine."""
    if not mat.use_nodes or mat.node_tree is None:
        return False
    nt = mat.node_tree
    out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output), None)
    if out is None:
        out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
    if out is None or not out.inputs["Surface"].is_linked:
        return False

    src = out.inputs["Surface"].links[0].from_node
    base_color = (0.8, 0.8, 0.8, 1.0)
    roughness, metallic = 0.5, 0.0
    emission_color, emission_strength = (0.0, 0.0, 0.0, 1.0), 0.0
    image = None

    if src.type == "EMISSION":
        emission_color = tuple(src.inputs["Color"].default_value)
        emission_strength = float(src.inputs["Strength"].default_value)
        base_color = emission_color
    elif src.type in ("BSDF_PRINCIPLED", "BSDF_DIFFUSE") or src.bl_idname == "ShaderNodeBsdfPrincipled":
        base_in = src.inputs.get("Base Color") or src.inputs.get("Color")
        if base_in is not None:
            if base_in.is_linked:
                from_node = base_in.links[0].from_node
                if from_node.type == "TEX_IMAGE":
                    image = from_node.image
                elif from_node.type == "RGB":
                    base_color = tuple(from_node.outputs[0].default_value)
            else:
                base_color = tuple(base_in.default_value)
        if "Roughness" in src.inputs and not src.inputs["Roughness"].is_linked:
            roughness = float(src.inputs["Roughness"].default_value)
        if "Metallic" in src.inputs and not src.inputs["Metallic"].is_linked:
            metallic = float(src.inputs["Metallic"].default_value)
    else:
        return False

    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = emission_color
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return True


def convert_all_materials():
    converted = 0
    skipped = []
    for mat in bpy.data.materials:
        if mat.users == 0:
            continue
        if convert_material(mat):
            converted += 1
        else:
            skipped.append(mat.name)
    log(f"matériaux convertis en Principled BSDF : {converted}")
    if skipped:
        log(f"matériaux laissés tels quels : {', '.join(skipped)}")


def pack_textures():
    packed = 0
    for img in bpy.data.images:
        if img.name in ("Render Result", "Viewer Node"):
            continue
        if not img.packed_file:
            try:
                img.pack()
                packed += 1
            except RuntimeError as exc:
                log(f"image non packée : {img.name} ({exc})")
    log(f"textures packées : {packed}")


def mesh_objects():
    return [o for o in bpy.data.objects if o.type == "MESH" and o.data is not None]


def evaluated_triangles():
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    total = 0
    for o in mesh_objects():
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        total += sum(max(len(p.vertices) - 2, 0) for p in me.polygons)
        ev.to_mesh_clear()
    return total


def set_decimate_ratio(ratio):
    """Pose un modificateur DECIMATE par objet. Non appliqué : marche aussi sur shape keys et données partagées."""
    for o in mesh_objects():
        for m in list(o.modifiers):
            if m.name == DECIMATE_NAME:
                o.modifiers.remove(m)
        if len(o.data.polygons) <= 3:
            continue
        m = o.modifiers.new(DECIMATE_NAME, "DECIMATE")
        m.decimate_type = "COLLAPSE"
        m.ratio = ratio
        m.use_collapse_triangulate = True


def decimate_to_budget():
    """Ajuste le ratio jusqu'à passer sous le budget. Retourne le total évalué final."""
    set_decimate_ratio(1.0)
    base = evaluated_triangles()
    log(f"triangles évalués avant décimation : {base}")
    ratio = min(1.0, SAFETY_TARGET / base)
    current = base
    for pass_index in range(1, DECIMATE_PASSES + 1):
        set_decimate_ratio(ratio)
        current = evaluated_triangles()
        log(f"passe {pass_index} : ratio {ratio:.4f} -> {current} triangles")
        if current < MAX_TRIANGLES:
            break
        ratio *= SAFETY_TARGET / current
    return base, current


def export_glb(out_path, addon_root):
    addon_root = Path(addon_root).resolve()
    if not (addon_root / "gltf_supercell_io").is_dir():
        raise SystemExit(f"addon introuvable dans {addon_root} (dossier gltf_supercell_io manquant)")
    sys.path.insert(0, str(addon_root))
    import gltf_supercell_io  # noqa: WPS433  (import dynamique, addon hors dépôt)

    gltf_supercell_io.register()
    scene = bpy.context.scene
    if not hasattr(scene, "glTFSupercellExporterProperties"):
        raise SystemExit("l'addon gltf_supercell_io ne s'est pas enregistré correctement")
    scene.glTFSupercellExporterProperties.enabled = True

    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_visible=True,
        export_animations=False,
        export_apply=True,  # évalue la pile (Decimate inclus), armature conservée
    )
    if not out_path.is_file() or out_path.stat().st_size == 0:
        raise SystemExit(f"export échoué : {out_path} absent ou vide")
    log(f"export glTF Supercell : {out_path} ({out_path.stat().st_size} octets)")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--addon-root", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--report", type=Path, default=None)
    args = parser.parse_args()

    bpy.ops.wm.open_mainfile(filepath=str(args.input.resolve()))
    log(f"fichier ouvert : {args.input.name} (Blender {bpy.app.version_string})")

    for name in REMOVE_COLLECTIONS:
        remove_collection_tree(name)
    removed_widgets = remove_prefixed_objects()
    clear_bone_custom_shapes(removed_widgets)
    remove_cameras()
    remove_unused_empties()
    strip_particle_systems()

    convert_all_materials()
    pack_textures()

    before, after = decimate_to_budget()
    log(f"triangles après décimation : {after} (budget strict < {MAX_TRIANGLES})")
    if after >= MAX_TRIANGLES:
        raise SystemExit(f"budget non atteint : {after} >= {MAX_TRIANGLES}")

    export_glb(args.out, args.addon_root)

    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(
            json.dumps(
                {
                    "input": args.input.name,
                    "blender": bpy.app.version_string,
                    "triangles_before_decimation": before,
                    "triangles_after_decimation": after,
                    "budget": MAX_TRIANGLES,
                    "output": str(args.out),
                    "log": LOG,
                },
                indent=2,
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
    log("terminé")


if __name__ == "__main__":
    main()
