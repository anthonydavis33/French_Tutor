"""What every place shares: the camera, the seat, helpers to model with, and the three files the app needs.

Units are metres and z is up. The teacher sits at the origin facing the camera (towards -y), with her eyes at EYE.
The app puts its own camera in exactly the same spot, so the picture and the live avatar line up.
"""
import bpy, json, math, os, random, sys
from mathutils import Matrix, Vector

EYE = 1.21
TABLE = 0.66  # as high as her elbows, so that her arms can hang
CAMERA = {"distance": 2.6, "above": 0.1, "down": 0.17, "fov": 22.6}  # metres, metres above her eyes, radians, degrees top to bottom
ASPECT = 2.4  # wider than any normal window, because the app cuts off the sides
RANDOM = random.Random(7)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    world = bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    return world


# ---- Materials

def material(name, color, rough=0.5, metal=0.0, emit=0.0, noise=0.0, scale=8.0, stretch=(1, 1, 1), bump=0.0, coat=0.0, glass=False, dark=0.55):
    """A surface. `noise` mixes in a darker shade, `stretch` turns that noise into wood grain."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    b = nodes["Principled BSDF"]
    rgb = [*color, 1]
    b.inputs["Base Color"].default_value = rgb
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    if emit:
        b.inputs["Emission Color"].default_value = rgb
        b.inputs["Emission Strength"].default_value = emit
    if glass:
        b.inputs["Transmission Weight"].default_value = 1
        b.inputs["IOR"].default_value = 1.3
    if noise or bump:
        where = nodes.new("ShaderNodeTexCoord")
        mapping = nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = stretch
        tex = nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = scale
        tex.inputs["Detail"].default_value = 8
        tex.inputs["Distortion"].default_value = 0.6
        links.new(where.outputs["Object"], mapping.inputs["Vector"])
        links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        if noise:
            ramp = nodes.new("ShaderNodeValToRGB")
            ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.35, 0.65
            ramp.color_ramp.elements[0].color = [*(c * (1 - noise * dark / 0.55 * 0.6) for c in color), 1]
            ramp.color_ramp.elements[1].color = rgb
            links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
            links.new(ramp.outputs["Color"], b.inputs["Base Color"])
        if bump:
            node = nodes.new("ShaderNodeBump")
            node.inputs["Strength"].default_value = bump
            node.inputs["Distance"].default_value = 0.01
            links.new(tex.outputs["Fac"], node.inputs["Height"])
            links.new(node.outputs["Normal"], b.inputs["Normal"])
    return m


# ---- Shapes

def _mesh(name, vertices, faces, mat, smooth=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    if smooth:
        for polygon in mesh.polygons:
            polygon.use_smooth = True
    thing = bpy.data.objects.new(name, mesh)
    if mat:
        mesh.materials.append(mat)
    bpy.context.collection.objects.link(thing)
    return thing


def box(at, size, mat, bevel=0.006, turn=0.0, name="box"):
    x, y, z = (n / 2 for n in size)
    v = [(i * x, j * y, k * z) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
    thing = _mesh(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat)
    thing.location, thing.rotation_euler = at, (0, 0, turn)
    if bevel:
        mod = thing.modifiers.new("bevel", "BEVEL")
        mod.width, mod.segments = bevel, 2 if bevel < 0.03 else 6
        if bevel >= 0.03:  # soft things such as cushions
            mod.harden_normals = True
            for polygon in thing.data.polygons:
                polygon.use_smooth = True
    return thing


def lathe(at, profile, mat, steps=48, name="lathe"):
    """Turns a line of (radius, height) points around the z axis."""
    v = [(r * math.cos(a), r * math.sin(a), h) for r, h in profile for a in (2 * math.pi * i / steps for i in range(steps))]
    f = [(k * steps + i, k * steps + (i + 1) % steps, (k + 1) * steps + (i + 1) % steps, (k + 1) * steps + i)
         for k in range(len(profile) - 1) for i in range(steps)]
    thing = _mesh(name, v, f, mat, True)
    thing.location = at
    thing.modifiers.new("edges", "EDGE_SPLIT").split_angle = math.radians(40)
    return thing


def ball(at, r, mat, squash=(1, 1, 1), name="ball"):
    n = 14
    thing = lathe(at, [(max(1e-4, r * math.sin(math.pi * i / n)), -r * math.cos(math.pi * i / n)) for i in range(n + 1)], mat, 28, name)
    thing.scale = squash
    return thing


def pillow(at, size, mat, square=0.4, turn=(0, 0, 0), name="pillow"):
    """A soft, round-edged cushion with a smooth surface. `square` is 1 for an egg and close to 0 for a box."""
    across, up = 48, 24
    def bulge(n): return math.copysign(abs(n) ** square, n)
    v = [(size[0] / 2 * bulge(math.cos(b)) * bulge(math.cos(a)), size[1] / 2 * bulge(math.cos(b)) * bulge(math.sin(a)), size[2] / 2 * bulge(math.sin(b)))
         for b in (math.pi * (j / up - 0.5) for j in range(1, up)) for a in (2 * math.pi * i / across for i in range(across))]
    f = [(j * across + i, j * across + (i + 1) % across, (j + 1) * across + (i + 1) % across, (j + 1) * across + i) for j in range(up - 2) for i in range(across)]
    f += [tuple(reversed(range(across))), tuple((up - 2) * across + i for i in range(across))]
    thing = _mesh(name, v, f, mat, True)
    thing.location, thing.rotation_euler = at, turn
    return thing


def tube(points, r, mat, closed=False, name="tube"):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions, curve.bevel_depth, curve.bevel_resolution = "3D", r, 4
    spline = curve.splines.new("NURBS" if len(points) > 3 else "POLY")
    spline.points.add(len(points) - 1)
    for point, p in zip(spline.points, points):
        point.co = (*p, 1)
    spline.use_endpoint_u, spline.use_cyclic_u, spline.order_u = True, closed, 4
    thing = bpy.data.objects.new(name, curve)
    curve.materials.append(mat)
    bpy.context.collection.objects.link(thing)
    return thing


def text(words, at, size, mat, turn=(math.pi / 2, 0, 0)):
    curve = bpy.data.curves.new("text", "FONT")
    curve.body, curve.size, curve.align_x = words, size, "CENTER"
    curve.materials.append(mat)
    thing = bpy.data.objects.new("text", curve)
    thing.location, thing.rotation_euler = at, turn
    bpy.context.collection.objects.link(thing)
    return thing


def light(at, to, size, power, color, name="light"):
    lamp = bpy.data.lights.new(name, "AREA")
    lamp.shape, lamp.size, lamp.size_y, lamp.energy, lamp.color = "RECTANGLE", *size, power, color
    thing = bpy.data.objects.new(name, lamp)
    thing.location = at
    thing.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    thing.visible_camera = False
    bpy.context.collection.objects.link(thing)
    return thing


def plant(at, height, spread, leaves, mat, pot):
    lathe(at, [(0.001, 0), (0.11, 0), (0.15, 0.26), (0.165, 0.27), (0.165, 0.3), (0.14, 0.3), (0.13, 0.26), (0.001, 0.26)], pot)
    v, f = [], []
    for _ in range(leaves):
        a, lean = RANDOM.uniform(0, 2 * math.pi), RANDOM.uniform(0.15, 1)
        out = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-math.sin(a), math.cos(a), 0))
        length, wide = height * RANDOM.uniform(0.6, 1), RANDOM.uniform(0.018, 0.04)
        base = len(v)
        for i in range(8):
            t = i / 7
            p = out * (spread * lean * t ** 1.5) + Vector((0, 0, length * (t - 0.45 * lean * t ** 2.4)))
            w = wide * math.sin(math.pi * min(1, 0.08 + t * 0.92)) + 0.002
            v += [tuple(p - side * w), tuple(p + Vector((0, 0, -w * 0.4))), tuple(p + side * w)]
            if i:
                k = base + i * 3
                f += [(k - 3, k - 2, k + 1, k), (k - 2, k - 1, k + 2, k + 1)]
    thing = _mesh("leaves", v, f, mat, True)
    thing.location = (at[0], at[1], at[2] + 0.26)
    return thing


# ---- Output

def _render(path, width, height, samples, file_format, **settings):
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = width, height, 100
    scene.cycles.samples = samples
    for key, value in {"file_format": file_format, **settings}.items():
        setattr(scene.render.image_settings, key, value)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def _export_glb(path, things, looks):
    bpy.ops.object.select_all(action="DESELECT")
    for thing in things:
        thing.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_apply=True, export_materials="EXPORT" if looks else "NONE",
                              export_normals=looks, export_texcoords=False, export_yup=True)


def export(folder, front, height=1440, samples=200, extras=None, cup=None, hard_sun=False):
    """Writes room.webp (the picture), light.hdr (the light around her head), front.glb (what stands in front of her) and
    cup.glb (built by `cup` at the origin, because she picks it up and it is not in the picture).
    In `hard_sun` her stand-in casts no shadow, because its outline would show on the table."""
    os.makedirs(folder, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    cycles = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
        try:
            cycles.compute_device_type = kind
        except TypeError:
            continue
        cycles.get_devices()
        if any(d.type == kind for d in cycles.devices):
            for d in cycles.devices:
                d.use = d.type == kind
            scene.cycles.device = "GPU"
            break
    scene.cycles.use_denoising = True
    scene.cycles.sample_clamp_indirect = 8
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"

    # Her body. The camera does not see it, but it gives the table her shadow and her reflection.
    skin = material("stand-in", (0.35, 0.12, 0.1), 0.8)
    body = [ball((0, 0.09, EYE + 0.02), 0.11, skin, (0.85, 1, 1.2)), ball((0, 0.09, EYE - 0.45), 0.2, skin, (0.95, 0.55, 1.35)),
            tube([(0.2, 0.09, EYE - 0.32), (0.27, -0.02, TABLE + 0.02), (0.05, -0.27, TABLE + 0.05)], 0.03, skin),
            tube([(-0.2, 0.09, EYE - 0.32), (-0.27, -0.02, TABLE + 0.02), (-0.05, -0.3, TABLE + 0.05)], 0.03, skin)]
    for part in body:
        part.visible_camera = False
        part.visible_shadow = not hard_sun
        part.visible_glossy = False  # her real hands lie elsewhere, so a shiny table would give her away

    lens = bpy.data.cameras.new("camera")
    camera = bpy.data.objects.new("camera", lens)
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.location = (0, -CAMERA["distance"], EYE + CAMERA["above"])
    camera.rotation_euler = (math.pi / 2 - CAMERA["down"], 0, 0)
    lens.sensor_fit, lens.angle_y = "VERTICAL", math.radians(CAMERA["fov"])
    lens.dof.use_dof, lens.dof.focus_distance, lens.dof.aperture_fstop = True, CAMERA["distance"] - 0.1, 2.4
    _render(os.path.join(folder, "room.webp"), round(height * ASPECT / 2) * 2, height, samples, "WEBP", quality=88, color_mode="RGB")

    if "--picture-only" not in sys.argv:
        for part in body:
            part.hide_render = True
        around = bpy.data.cameras.new("around")
        around.type = "PANO"
        around.panorama_type = "EQUIRECTANGULAR"
        ball_camera = bpy.data.objects.new("around", around)
        scene.collection.objects.link(ball_camera)
        ball_camera.location = (0, -0.12, EYE)
        ball_camera.rotation_euler = (math.pi / 2, 0, -math.pi / 2)  # the way three.js expects it
        scene.camera = ball_camera
        _render(os.path.join(folder, "light.hdr"), 512, 256, 256, "HDR")

        _export_glb(os.path.join(folder, "front.glb"), front, False)
        if cup:
            _export_glb(os.path.join(folder, "cup.glb"), cup(), True)
        with open(os.path.join(folder, "place.json"), "w", encoding="utf-8") as f:
            json.dump({"camera": CAMERA, "aspect": ASPECT, "eye": EYE, "table": TABLE, **(extras or {})}, f, indent=2, ensure_ascii=False)
            f.write("\n")
    if "--save" in sys.argv:
        bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index("--save") + 1])
