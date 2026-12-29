"""Saves a MetaHuman's original skin textures, because the glTF export only keeps blurry copies.

UnrealEditor-Cmd.exe <project> -run=pythonscript -script=C:/tmp/mh/export_textures.py -AllowCommandletRendering -unattended
The result is in C:/tmp/mh/skin. Unreal cannot open a script whose path has spaces, so copy this file to C:/tmp/mh first.
"""
import os

import unreal

CHARACTER = "/Game/Camille"
OUT = "C:/tmp/mh/skin"

os.makedirs(OUT, exist_ok=True)
unreal.AssetRegistryHelpers.get_asset_registry().scan_paths_synchronous([CHARACTER], force_rescan=True)
for part, name in (("Face", "Head"), ("Body", "Body")):
    for kind in ("BC", "N", "SRMF"):
        task = unreal.AssetExportTask()
        task.object = unreal.load_asset(f"{CHARACTER}/{part}/Baked/T_{name}_{kind}_VT")
        task.filename = f"{OUT}/T_{name}_{kind}_VT.png"
        task.automated = task.replace_identical = True
        task.prompt = False
        if not task.object or not unreal.Exporter.run_asset_export_task(task):
            raise RuntimeError(f"Could not export T_{name}_{kind}_VT")
