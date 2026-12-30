`mpfb.glb` comes from https://github.com/met4citizen/TalkingHead (CC0, made with MPFB),
compressed with `gltf-transform optimize --compress meshopt --texture-compress webp --texture-size 4096 --simplify false`,
and then run through `npm run avatar -- convert`, which adds the tongue shapes.

To swap avatars, add a GLB here and point `avatar.json` at it. `npm run avatar -- check <file.glb>` says whether it will work,
and [docs/AVATAR.md](../../docs/AVATAR.md) explains how to make your own.

If the avatar may not be redistributed, name the files `something.local.glb` and `avatar.local.json`.
Git ignores them, and `avatar.local.json` is used instead of `avatar.json` when it exists.
The app only serves this folder after sign-in.

If the config has a `retarget` section, do not compress the mesh: use `--compress false`. Mesh compression
rescales the skeleton's bind data, and retargeting then blows the avatar up to several times its size.
