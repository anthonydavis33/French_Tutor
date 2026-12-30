"""A park in Paris on a mild afternoon, at a table by the gravel path. Run it with Blender, see docs/PLACES.md."""
import math, os, sys
import bmesh
sys.path.insert(0, os.path.dirname(__file__))
from place import *
from props import *

world = reset()
nodes = world.node_tree.nodes
nodes["Background"].inputs[0].default_value = (0.62, 0.8, 1, 1)
nodes["Background"].inputs[1].default_value = 0.85

gravel = material("gravel", (0.66, 0.48, 0.29), 0.95, noise=0.45, scale=60, bump=0.4)
grass = material("grass", (0.11, 0.23, 0.035), 0.9, noise=0.6, scale=30)
blade = material("blades", (0.17, 0.33, 0.05), 0.75, noise=0.3)
bark = material("bark", (0.16, 0.11, 0.075), 0.95, noise=0.9, scale=8, stretch=(6, 6, 1), bump=0.6)
stone = material("stone", (0.62, 0.55, 0.44), 0.85, noise=0.4, scale=6, bump=0.2)
paint = material("green paint", (0.02, 0.105, 0.06), 0.38, coat=0.3)
top = material("table top", (0.03, 0.12, 0.075), 0.5, noise=0.2, scale=12, coat=0.12)
hedge = [material(f"hedge {i}", c, 0.7) for i, c in enumerate([(0.04, 0.13, 0.025), (0.06, 0.18, 0.03), (0.09, 0.23, 0.04)])]
leaves = [material(f"leaves {i}", c, 0.6) for i, c in enumerate([(0.1, 0.25, 0.03), (0.16, 0.33, 0.04), (0.25, 0.4, 0.06), (0.07, 0.19, 0.03)])]
petals = [material(f"petals {i}", c, 0.6) for i, c in enumerate([(0.8, 0.12, 0.1), (0.9, 0.45, 0.5), (0.95, 0.8, 0.7), (0.9, 0.55, 0.08)])]
water = material("water", (0.12, 0.22, 0.24), 0.06, coat=1, bump=0.15, scale=14)
china = material("china", (0.9, 0.88, 0.84), 0.12, coat=0.6)
crema = material("crema", (0.23, 0.085, 0.022), 0.4)
pastry = material("biscuit", (0.6, 0.3, 0.09), 0.6, noise=0.7, scale=26)
linen = material("napkin", (0.75, 0.2, 0.16), 0.9)
house = material("far houses", (0.72, 0.62, 0.48), 0.9)
roof = material("far roofs", (0.2, 0.24, 0.3), 0.7)

box((0, 14, -0.05), (60, 44, 0.1), grass, 0)
# The path runs from her table to the fountain, and a second one crosses it
path = [(-1.9, -4), (2.3, -4), (2.0, 1), (1.45, 5), (1.2, 9), (0, 9), (-0.35, 5), (-1.2, 1)]
_ = [(x + 0.35, y) for x, y in path]
flat = bpy.data.meshes.new("path")
shape = bmesh.new()
shape.faces.new([shape.verts.new((x, y, 0.004)) for x, y in _])
shape.to_mesh(flat)
flat.materials.append(gravel)
bpy.context.collection.objects.link(bpy.data.objects.new("path", flat))
box((0, 10.6, -0.045), (40, 3.4, 0.1), gravel, 0)


def scatter(name, count, place, size, mats, upright=0.0):
    """Many small leaves in one mesh. `place` gives the position of each."""
    v, f, m = [], [], []
    for _ in range(count):
        p = Vector(place())
        a = Vector((RANDOM.gauss(0, 1), RANDOM.gauss(0, 1), RANDOM.gauss(0, 1) + upright)).normalized()
        b = a.cross(Vector((RANDOM.gauss(0, 1), RANDOM.gauss(0, 1), RANDOM.gauss(0, 1)))).normalized()
        s = RANDOM.uniform(*size)
        k = len(v)
        v += [tuple(p - a * s), tuple(p + b * s * 0.5), tuple(p + a * s), tuple(p - b * s * 0.5)]
        f.append((k, k + 1, k + 2, k + 3))
        m.append(RANDOM.randrange(len(mats)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(v, [], f)
    for mat in mats:
        mesh.materials.append(mat)
    mesh.polygons.foreach_set("material_index", m)
    mesh.update()
    thing = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(thing)
    return thing


def cloud(at, r, squash=0.75):
    """A random spot near the surface of a crown."""
    d = Vector((RANDOM.gauss(0, 1), RANDOM.gauss(0, 1), RANDOM.gauss(0, 1))).normalized() * r * RANDOM.uniform(0.55, 1) ** 0.5
    return (at[0] + d.x, at[1] + d.y, at[2] + d.z * squash)


def tree(x, y, high=3.3, r=1.7, thick=0.15):
    lathe((x, y, 0), [(thick * 1.7, 0), (thick * 1.15, 0.15), (thick, 0.6), (thick * 0.85, high * 0.7), (thick * 0.6, high)], bark, 20)
    for i in range(5):
        a = i * 1.257 + RANDOM.uniform(-0.3, 0.3)
        tube([(x, y, high * 0.62), (x + 0.4 * math.cos(a), y + 0.4 * math.sin(a), high * 0.8), (x + r * 0.7 * math.cos(a), y + r * 0.7 * math.sin(a), high)], thick * 0.28, bark)
    spots = [(x + RANDOM.uniform(-0.6, 0.6) * r, y + RANDOM.uniform(-0.6, 0.6) * r, high + RANDOM.uniform(-0.3, 0.5)) for _ in range(6)]
    scatter("crown", 2600, lambda: cloud(RANDOM.choice(spots), r * 0.55), (0.035, 0.075), leaves)


for x, y in ((-2.35, 3.6), (-2.5, 6.9), (3.15, 4.1), (2.9, 7.4), (-5.3, 5.4), (6.1, 5.8), (-4.3, 9), (5.2, 9.2)):
    tree(x, y, RANDOM.uniform(3, 3.6), RANDOM.uniform(1.6, 1.95), RANDOM.uniform(0.13, 0.18))


def shrub(at, size, mats=hedge, count=5200):
    x, y, z = at
    w, d, h = size
    box((x, y, h / 2), (w * 0.93, d * 0.9, h * 0.95), hedge[0], 0.05)
    def spot():
        p = [RANDOM.uniform(-1, 1) for _ in range(3)]
        k = RANDOM.choice((0, 1, 2, 2))
        p[k] = math.copysign(RANDOM.uniform(0.93, 1.06), p[k])
        return (x + p[0] * w / 2, y + p[1] * d / 2, max(0.01, h / 2 + p[2] * h / 2))
    scatter("hedge", count, spot, (0.018, 0.04), mats)


shrub((-4.4, 12.8, 0), (7.6, 0.9, 1.05), count=9000)
shrub((5.2, 12.8, 0), (7.4, 0.9, 1.05), count=9000)
shrub((-2.55, 2.0, 0), (1.3, 0.5, 0.42), count=4200)
shrub((3.4, 2.4, 0), (1.5, 0.5, 0.42), count=4200)

# Flower beds along the path
for cx, cy, w, d in ((-1.95, 4.7, 0.9, 2.4), (2.75, 5.6, 0.9, 2.2), (-2.1, 8.0, 1.2, 1.3), (3.1, 8.1, 1.2, 1.2)):
    spot = lambda up, cx=cx, cy=cy, w=w, d=d: (cx + RANDOM.uniform(-w, w) / 2, cy + RANDOM.uniform(-d, d) / 2, RANDOM.uniform(0.02, up))
    scatter("bed", 2600, lambda: spot(0.26), (0.03, 0.07), leaves, 1.2)
    for _ in range(130):
        x, y, z = spot(0.1)
        ball((x, y, 0.24 + z), RANDOM.uniform(0.018, 0.035), RANDOM.choice(petals), (1, 1, 0.7))

# Grass near the camera
def lawn():
    while True:
        x, y = RANDOM.uniform(-4.5, 5), RANDOM.uniform(0.4, 9)
        left, right = -0.92 + (y - 1) * (0.21 if y < 5 else 0.0875), 2.42 - (y - 1) * 0.12
        if x < left or x > right:
            return (x, y, 0.02)
scatter("lawn", 42000, lawn, (0.02, 0.05), [blade, grass], 2.5)

# The fountain
fx, fy = 0.75, 10.6
lathe((fx, fy, 0), [(1.45, 0), (1.45, 0.38), (1.52, 0.4), (1.52, 0.47), (1.3, 0.47), (1.3, 0.3)], stone, 72)
lathe((fx, fy, 0.36), [(0.001, 0), (1.3, 0)], water, 72)
lathe((fx, fy, 0), [(0.3, 0.2), (0.16, 0.5), (0.12, 0.85), (0.2, 0.95), (0.62, 1.1), (0.66, 1.16), (0.5, 1.13), (0.1, 1.08), (0.08, 1.45), (0.2, 1.52), (0.001, 1.55)], stone, 48)
drops = material("falling water", (0.85, 0.93, 1), 0.1, emit=0.35)
for i in range(26):
    a = 2 * math.pi * i / 26
    r = 0.66
    tube([(fx + (r + 0.05 * t) * math.cos(a), fy + (r + 0.05 * t) * math.sin(a), 1.14 - 0.78 * t * t) for t in (0, 0.35, 0.7, 1)], 0.006, drops)


def chair(x, y, turn):
    """The green metal chair of the Luxembourg gardens."""
    c, s = math.cos(turn), math.sin(turn)
    def p(a, b, z): return (x + a * c - b * s, y + a * s + b * c, z)
    for a in (-0.23, 0.23):
        tube([p(a, -0.24, 0), p(a, -0.23, 0.42), p(a, 0.2, 0.4), p(a * 0.97, 0.3, 0.86)], 0.013, paint)
        tube([p(a, 0.32, 0), p(a, 0.2, 0.4)], 0.013, paint)
        tube([p(a * 1.12, -0.2, 0.42), p(a * 1.2, -0.2, 0.62), p(a * 1.2, 0.05, 0.645), p(a * 1.05, 0.255, 0.63)], 0.012, paint)
    for i in range(8):
        a = -0.19 + i * 0.054
        tube([p(a, -0.24, 0.425), p(a, 0.0, 0.405), p(a, 0.2, 0.41), p(a, 0.27, 0.62), p(a, 0.31, 0.84)], 0.0085, paint)
    tube([p(-0.23, 0.305, 0.86), p(0, 0.325, 0.88), p(0.23, 0.305, 0.86)], 0.013, paint)


for x, y, turn in ((-1.02, 2.7, 0.75), (-0.55, 3.75, 0.2), (1.75, 3.0, -0.9), (1.5, 6.2, -0.5), (1.05, 6.8, 0.4), (-0.35, 7.3, 0.9)):
    chair(x, y, turn)
# A bench and a lamp post
for z, y in ((0.44, 0), (0.62, 0.2), (0.76, 0.235)):
    for k in range(3 if z < 0.5 else 1):
        box((2.15, 4.9 + y - k * 0.13, z), (1.35, 0.1, 0.035) if z < 0.5 else (1.35, 0.03, 0.1), paint, 0.008)
for x in (1.6, 2.7):
    tube([(x, 4.58, 0), (x, 4.62, 0.42), (x, 4.95, 0.42), (x, 5.12, 0.84)], 0.02, paint)
    tube([(x, 4.93, 0.42), (x, 5.05, 0)], 0.02, paint)
lathe((-1.32, 5.9, 0), [(0.13, 0), (0.12, 0.2), (0.06, 0.32), (0.04, 0.5), (0.03, 2.8), (0.07, 2.85)], paint, 24)

# Houses beyond the trees
for i in range(14):
    x, h = -24 + i * 3.6, RANDOM.uniform(6, 8)
    box((x, 30, h / 2), (3.5, 3, h), house, 0)
    box((x, 30, h + 0.7), (3.5, 2.6, 1.4), roof, 0.2)
scatter("far trees", 26000, lambda: (RANDOM.uniform(-15, 15), RANDOM.uniform(16, 19), RANDOM.uniform(0.6, 5)), (0.09, 0.2), leaves)

# Low sun from the left, through the leaves
sun = bpy.data.lights.new("sun", "SUN")
sun.energy, sun.color, sun.angle = 13, (1, 0.83, 0.58), 0.02
sunny = bpy.data.objects.new("sun", sun)
sunny.rotation_euler = Vector((1, -0.3, -0.95)).to_track_quat("-Z", "Y").to_euler()
bpy.context.collection.objects.link(sunny)
light((-3, -2.6, 3), (0, -0.3, 0.8), (2.5, 2.5), 55, (1, 0.94, 0.84), "open sky")

front = table(0, -0.62, 0.43, TABLE, top, paint, paint)
front.append(saucer(0.29, -0.40, TABLE, china))
front.append(box((-0.29, -0.43, TABLE + 0.002), (0.19, 0.19, 0.004), linen, 0.001, 0.35))
front.append(lathe((-0.29, -0.43, TABLE + 0.004), [(0.001, 0.003), (0.05, 0.003), (0.082, 0.012), (0.084, 0.015), (0.05, 0.007), (0.001, 0.007)], china, 64))
for i in range(5):  # biscuits
    a = i * 1.257
    cake = ball((-0.29 + 0.034 * math.cos(a), -0.43 + 0.034 * math.sin(a), TABLE + 0.025), 0.024, pastry, (1, 0.62, 0.5))
    cake.rotation_euler = (0, 0.25, a)
    front.append(cake)

finish(front, "Park", [3, 5, 7, 11, 14, 16, 18], lambda: cup(0, 0, 0, china, crema),
       key={"color": "#fff0d8", "intensity": 4.2, "from": [-2, 1.7, 1.4]}, rim={"color": "#fff2c8", "intensity": 3.4, "from": [-1.4, 2, -1.8]}, around=1.0, fill=0.25, hard_sun=True)
