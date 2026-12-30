# Places

A place is a folder in `public/places/` that Blender writes. There are four: `cafe`, `bookshop`, `park` and `train`.
A lesson happens in the place whose `units` list its unit. In a free conversation the student can choose.

| File | What it is |
| --- | --- |
| `room.webp` | The room and the table, rendered in Cycles. The app shows it as a plain picture |
| `cup.glb` | A cup she can drink from. It is not in the picture, because she picks it up |
| `front.glb` | The shape of the table and what is on it. It is invisible, and hides the parts of her that are behind it |
| `light.hdr` | The light around her head, so that she is lit like the room |
| `place.json` | Its title, the units that happen there, the camera, the height of her eyes and the table, her lights, and where steam rises |
| `sound.ogg` | A background loop without a gap |

`public/places/index.json` lists every place. Blender writes it again after each build, so a new place needs no change in the app.

Only Camille, her cup, the shadows of her hands and the steam are drawn live. The live camera stands exactly where Blender's camera
stood, so they line up. The camera therefore cannot move.

## Build a place

You need Blender 5.2. In PowerShell, from this folder (about a minute on an RTX 3090 Ti):

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --python tools/places/cafe.py -- public/places/cafe
```

The other places work the same way: put their name in both spots. For a quick draft add `--height 720 --samples 64`. To open the scene in Blender and look around, add `--save cafe.blend`.

The sound is a real recording. This cuts a calm stretch out of a longer file and makes it loop.
The number at the end is the loudness: 0.1 for the café, 0.075 for the train, 0.045 for the birds in the park and 0.03 for the quiet bookshop.

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --python tools/places/loop.py -- recording.ogg public/places/cafe/sound.ogg 0.1
```

## Change things

- **Furniture, colours, light in the room:** the script of that place, such as `tools/places/cafe.py`. Units are metres.
- **Table, saucer, cup and books:** `tools/places/props.py`, shared by all places.
- **Which units happen there:** the list after the title in `finish(...)`, at the end of the script. Each unit belongs to one place.
- **Camera and heights:** the top of `tools/places/place.py`. Every place shares them.
- **Light on Camille:** `key`, `rim`, `around` and `fill` at the end of the script. They are copied to `place.json`, where you can
  try values without rendering again. Keep the ones you like in the script.
- **An avatar that looks too bright:** set `"light": 0.6` in its `avatar.json`.

## Rules for new places

- Copy the script that comes closest, and give each unit to one place only. `npm test` checks this.
- Keep the table as high as her elbows and about 19 cm in front of her eyes, so that her arms can hang by her sides.
- Keep the area behind the teacher calm and blurred, and put the brightest light on one side.
- A cup is optional. Set `cup` to the middle of its foot and the direction of its handle, about 29 cm to one side and 40 cm in front of her
  eyes. Leave its saucer in the picture. Its handle must have the size of the one in `props.py`, because two of her fingers go through it, and must point out to her side.
- For a table with a straight edge, set `tableRadius` to 6, as the train does. In direct sun, set `hard_sun`, as the park does.
- Leave the middle of the table free for her hands, about 35 cm wide.
- Use only models, textures, sounds and fonts that may be shared, and list them here.

## What comes from elsewhere

| Where | What | License |
| --- | --- | --- |
| `cafe/sound.ogg` | ["Coffee Shop at the Capucins"](https://bigsoundbank.com/coffee-shop-at-the-capucins-s2561.html) by Joseph Sardin, BigSoundBank no. 2561, shortened and evened out | [CC0](https://bigsoundbank.com/licenses.html), no credit needed |
| `park/sound.ogg` | ["Birds in the City #1"](https://bigsoundbank.com/birds-in-the-city-1-s3575.html) by Joseph Sardin, BigSoundBank no. 3575, shortened and evened out | CC0 |
| `train/sound.ogg` | ["Train car"](https://bigsoundbank.com/wagon-de-train-s2727.html) by Joseph Sardin, BigSoundBank no. 2727, shortened and evened out | CC0 |
| `bookshop/sound.ogg` | ["Sound Atmosphere in a House"](https://bigsoundbank.com/sound-atmosphere-in-a-house-s2458.html) by Joseph Sardin, BigSoundBank no. 2458, shortened and evened out | CC0 |
| `cafe/room.webp` | Blender's built-in font on the menu board, and on the station sign in `train/room.webp` | Free to use in pictures |

Everything else was modelled for this app.
