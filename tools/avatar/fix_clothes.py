"""Restores the bone weights of MetaHuman clothes, which Unreal's glTF exporter loses. Its FBX export keeps them.

blender --background camille.blend --python fix_clothes.py -- <outfits.fbx>
"""
import sys

import bpy
from mathutils.kdtree import KDTree

fbx = sys.argv[sys.argv.index("--") + 1]
cloth = next(o for o in bpy.data.objects if o.type == "MESH" and "outfit" in o.name.lower())
before = set(bpy.data.objects)
bpy.ops.import_scene.fbx(filepath=fbx)
added = [o for o in bpy.data.objects if o not in before]
source = next(o for o in added if o.type == "MESH" and "lod" not in o.name.lower() or o.name.lower().endswith("lod0"))

tree = KDTree(len(source.data.vertices))
for v in source.data.vertices:
    tree.insert(source.matrix_world @ v.co, v.index)
tree.balance()
matches = [tree.find(cloth.matrix_world @ v.co) for v in cloth.data.vertices]
worst = max(distance for _, _, distance in matches)
print(f"[fix_clothes] {source.name} -> {cloth.name}: {len(matches)} vertices, worst match {worst * 1000:.2f} mm")
if worst > 0.002:
    sys.exit("[fix_clothes] FAILED: the FBX is not the same garment, or not in the same pose.")

names = [group.name for group in source.vertex_groups]
weights = [[(names[g.group], g.weight) for g in v.groups if g.weight > 0] for v in source.data.vertices]
sums = [sum(w for _, w in ws) for ws in weights]
print(f"[fix_clothes] weight totals in the FBX: {min(sums):.3f} to {max(sums):.3f}")
cloth.vertex_groups.clear()
for name in names:
    cloth.vertex_groups.new(name=name)
for vertex, (_, index, _) in enumerate(matches):
    for name, weight in weights[index]:
        cloth.vertex_groups[name].add([vertex], weight / sums[index], "REPLACE")
for o in added:
    bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.wm.save_mainfile()
print("[fix_clothes] saved")
