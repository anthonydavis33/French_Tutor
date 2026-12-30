# Places

A place is a folder in `public/places/` that Blender writes. The café is `public/places/cafe`.

| File | What it is |
| --- | --- |
| `room.webp` | The room and the table, rendered in Cycles. The app shows it as a plain picture |
| `cup.glb` | A cup she can drink from. It is not in the picture, because she picks it up |
| `front.glb` | The shape of the table and what is on it. It is invisible, and hides the parts of her that are behind it |
| `light.hdr` | The light around her head, so that she is lit like the room |
| `place.json` | The camera, the height of her eyes and the table, her lights, and where steam rises |
| `sound.ogg` | A background loop without a gap |

Only Camille, her cup, the shadows of her hands and the steam are drawn live. The live camera stands exactly where Blender's camera
stood, so they line up. The camera therefore cannot move.

## Build the café

You need Blender 5.2. In PowerShell, from this folder (about a minute on an RTX 3090 Ti):

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --python tools/places/cafe.py -- public/places/cafe
```

For a quick draft add `--height 720 --samples 64`. To open the scene in Blender and look around, add `--save cafe.blend`.

The sound is a real recording. This cuts a calm stretch out of a longer file and makes it loop:

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --python tools/places/loop.py -- recording.ogg public/places/cafe/sound.ogg
```

## Change things

- **Furniture, colours, light in the room:** `tools/places/cafe.py`. Units are metres.
- **Camera and heights:** the top of `tools/places/place.py`. Every place shares them.
- **Light on Camille:** `key`, `rim`, `around` and `fill` at the end of `cafe.py`. They are copied to `place.json`, where you can
  try values without rendering again. Keep the ones you like in `cafe.py`.
- **An avatar that looks too bright:** set `"light": 0.6` in its `avatar.json`.

## Rules for new places

- Keep the table as high as her elbows and about 19 cm in front of her eyes, so that her arms can hang by her sides.
- Keep the area behind the teacher calm and blurred, and put the brightest light on one side.
- A cup is optional. Set `cup` to the middle of its foot and the direction of its handle, about 29 cm to one side and 40 cm in front of her
  eyes. Leave its saucer in the picture. Its handle must have the size of the one in `cafe.py`, because two of her fingers go through it, and must point out to her side.
- Leave the middle of the table free for her hands, about 35 cm wide.
- Use only models, textures, sounds and fonts that may be shared, and list them here.

## What comes from elsewhere

| Where | What | License |
| --- | --- | --- |
| `cafe/sound.ogg` | ["Coffee Shop at the Capucins"](https://bigsoundbank.com/coffee-shop-at-the-capucins-s2561.html) by Joseph Sardin, BigSoundBank no. 2561, shortened and evened out | [CC0](https://bigsoundbank.com/licenses.html), no credit needed |
| `cafe/room.webp` | Blender's built-in font on the menu board | Free to use in pictures |

Everything else in the café was modelled for this app.
