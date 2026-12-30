# Making your own Camille

You design her in MetaHuman Creator. Scripts then turn her into a file the app can load.

**Status:** done once from start to finish, with Unreal 5.8, Blender 5.0 and one MetaHuman (card hair, default shirt and shorts).
Step 2 uses someone else's scripts plus my fixes for 5.8.

## 1. Design her (you, in Unreal 5.8)

1. Install the MetaHuman content if it is missing. Close Unreal. In the Epic Games Launcher, go to Unreal Engine > Library,
   click the arrow beside **Launch** on 5.8, choose **Options**, tick **MetaHuman Creator Core Data** and click **Apply**.
   It takes about 6 GB. Without it there are no presets, hairstyles or clothes.
2. Create a blank project called `Camille`. In Edit > Plugins, enable **MetaHuman Creator**, **glTF Exporter** and
   **Python Editor Script Plugin**, then restart the editor.
3. In the top-level **Content** folder, create a **MetaHuman Character** named exactly `Camille`. Do not put it in a folder
   or add a prefix, or the export scripts will not find it.
4. Design her, starting from a preset. A few choices matter for the web version:
   - **Hair:** pick a style that has hair cards. Buzz cuts, stubble and `360Waves` have none. Shorter or tied-back hair is safer.
   - **Clothes:** plain, solid colours. The scripts are known to get some clothing colours wrong.
   - **Make-up and lashes:** keep them simple, since fine lashes lose detail.
5. Click **Create Full Rig**, then **Download Texture Sources**. Both use Epic's servers, so sign in if asked. Rigging locks
   her face, body and materials until you click **Remove Rig**.
6. Save and **close the editor**. The scripts need the project to themselves.

## 2. Export her (scripts)

[metahuman-to-glb](https://github.com/creategamecharacters/metahuman-to-glb) (MIT) assembles her in Unreal, records the
51 ARKit face shapes and builds a GLB in Blender. The author estimates about 5 minutes.

Get the scripts without the demo characters, whose license is unclear:

```powershell
git clone --filter=blob:none --sparse https://github.com/creategamecharacters/metahuman-to-glb.git
cd metahuman-to-glb
git sparse-checkout set _config 5.7/native-glb/tools 5.7/native-glb/stages 5.7/native-glb/skills 5.7/native-glb/characters
```

Copy `_config/pipeline.example.yaml` to `_config/pipeline.yaml`. Fill in the paths to `Camille.uproject`, UE 5.8's
`UnrealEditor-Cmd.exe` and Blender 5.0's `blender.exe`, and raise `max_texture_px` to 2048. Delete any comment that follows
a value, because the scripts read it as part of the path. Then copy the finished file to `5.7/native-glb/_config/` too:
the last script only looks there.

The scripts were written for 5.7. Keep the `"5.7"` key in the config but give it 5.8's path, and apply the fixes for 5.8. They skip
a removed setting, save her where the next script looks, and load the face shape list that 5.8 does not find by itself:

```powershell
git apply --ignore-whitespace C:\path\to\French_Tutor\tools\avatar\metahuman-5.8.patch
```

Close Unreal, then run these. The first two exports open Unreal by themselves: **leave that window alone** until it closes.

```powershell
python 5.7/native-glb/tools/bootstrap_character.py --asset /Game/Camille
./5.7/native-glb/stages/00-unreal-assemble/tools/run_assemble.ps1 -Char camille
./5.7/native-glb/stages/01-unreal-glb-export/tools/run_export.ps1 -Char camille
./5.7/native-glb/stages/02-blender-assemble/tools/run_assemble.ps1 -Char camille
& "C:\Program Files\Blender Foundation\Blender 5.0\blender.exe" --background 5.7/native-glb/characters/camille/02-blend/camille.blend --python-exit-code 1 --python C:\path\to\French_Tutor\tools\avatar\fix_clothes.py -- C:/tmp/mh/out/meshes/camille_outfits.fbx
./5.7/native-glb/stages/03-export-to-glb/tools/run_export.ps1 -Char camille
```

The Blender line repairs her clothes. Unreal's GLB export loses most of their bone weights, which tears them as soon as she moves,
but its FBX export keeps them.

Unreal's GLB export only keeps blurry copies of her skin, without freckles or pores. Save the originals and put them beside the GLB:

```powershell
Copy-Item C:\path\to\French_Tutor\tools\avatar\export_textures.py C:\tmp\mh\
& "C:\Program Files\Epic Games\UE_5.8\Engine\Binaries\Win64\UnrealEditor-Cmd.exe" C:\path\to\Camille.uproject -run=pythonscript -script=C:/tmp/mh/export_textures.py -AllowCommandletRendering -unattended
Copy-Item -Recurse -Force C:\tmp\mh\skin 5.7\native-glb\characters\camille\03-glb\
```

The result is `5.7/native-glb/characters/camille/03-glb/camille.glb`. Skip their stage 04, which only builds a demo page.
The scripts use `C:\tmp\mh` as a work folder and empty `C:\tmp\mh\out` on each run.

## 3. Convert her for the app

```powershell
npm run avatar -- convert C:\path\to\camille.glb public/avatars/camille.local.glb
```

This rebuilds the skeleton with the names and bone axes the app animates, builds the 15 speech shapes from the ARKit
ones, attaches loose hair to the head, gives hair, brows and lashes their transparency back, restores the original skin, fixes size and direction, and compresses the file. It then checks the result.
Convert the file where the scripts left it, because the hair and skin need the files beside it. Add `1024` at the end for smaller textures.

Put this in `public/avatars/avatar.local.json`, after keeping a copy of the old one:

```json
{ "url": "/avatars/camille.local.glb", "body": "F", "avatarMood": "happy", "baseline": { "headRotateX": 0 } }
```

Reload the app. Files named `.local.` stay out of Git. Do not add a `retarget` section: the converter has already done that job.

To check any avatar without changing it, run `npm run avatar -- check <file.glb>`.

## What will look different from Unreal

- Skin and eyes use simpler web materials, so expect a good game character rather than Unreal's close-up quality.
- Fine wrinkles and lip corrections are lost.
- The joints of her tongue are lost too, so the converter adds three shapes of its own: `tongueTip`, `tongueTeeth` and `tongueBack`.
  An avatar without them still works, but its tongue stays still.
- Hair is made of flat cards, so fine strands still look slightly rough up close. It is lit as strands, like in Unreal, but its shadow on itself is estimated from an egg shape instead of traced.
- That lighting needs the `_Tangent` picture of the hair in `01-glb/textures`, and takes the hair colour from `01-glb/mh_manifest.json`. Without the picture, the converter says so and the hair is lit like cloth.
- MetaHuman lips part when they roll in, so the converter uses its own speech shapes on MetaHumans.

## Any other avatar

The converter accepts any GLB with a full body, fingers, Mixamo or Unreal bone names and ARKit face shapes.
