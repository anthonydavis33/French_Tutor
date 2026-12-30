"""A narrow old bookshop on a rainy afternoon, lit by lamps. Run it with Blender, see docs/PLACES.md."""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from place import *
from props import *

world = reset()
world.node_tree.nodes["Background"].inputs[0].default_value = (0.6, 0.75, 1, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.12

oak = material("oak", (0.2, 0.09, 0.035), 0.42, noise=0.9, scale=3, stretch=(14, 14, 1.2), coat=0.2)
plank = material("shelf", (0.23, 0.105, 0.042), 0.45, noise=0.8, scale=3, stretch=(1, 14, 14), coat=0.15)
floor = material("floor", (0.2, 0.1, 0.045), 0.38, noise=0.9, scale=2, stretch=(12, 1, 1), coat=0.25)
top = material("table top", (0.36, 0.17, 0.07), 0.3, noise=0.85, scale=2.6, stretch=(1, 11, 1), bump=0.06, coat=0.45)
brass = material("brass", (0.83, 0.55, 0.2), 0.24, 1)
iron = material("iron", (0.02, 0.02, 0.022), 0.5, 0.6)
wall = material("wall", (0.07, 0.13, 0.13), 0.75, noise=0.25, scale=2.5)
china = material("china", (0.86, 0.87, 0.85), 0.12, coat=0.6)
tea = material("tea", (0.3, 0.09, 0.012), 0.08, coat=0.6)
paper = material("paper", (0.8, 0.71, 0.55), 0.9, noise=0.3, scale=40, stretch=(1, 1, 12))
leather = material("leather", (0.22, 0.055, 0.03), 0.38, noise=0.5, scale=9, bump=0.08, coat=0.2)
green = material("lamp glass", (0.02, 0.3, 0.12), 0.15, emit=0.35, coat=0.8)
shade = material("lamp shade", (1, 0.68, 0.36), 0.8, emit=2.4)
wool = material("rug", (0.03, 0.075, 0.085), 0.95, noise=0.8, scale=14)
wool_edge = material("rug edge", (0.36, 0.2, 0.08), 0.95, noise=0.6, scale=20)
leaf = material("leaf", (0.05, 0.17, 0.035), 0.45, noise=0.4)
clay = material("clay", (0.5, 0.2, 0.1), 0.75, noise=0.3)
sky = material("rainy street", (0.62, 0.74, 0.88), 0.9, emit=1.5)
shop = material("street wall", (0.45, 0.5, 0.56), 0.9, emit=0.7)
covers = [material(f"cover {i}", c, 0.55, noise=0.3, scale=12) for i, c in enumerate(
    [(0.3, 0.03, 0.025), (0.03, 0.09, 0.17), (0.04, 0.14, 0.07), (0.32, 0.15, 0.05), (0.12, 0.04, 0.06), (0.55, 0.42, 0.24), (0.62, 0.55, 0.42),
     (0.06, 0.055, 0.05), (0.45, 0.2, 0.04), (0.1, 0.2, 0.22), (0.7, 0.5, 0.18)])]

LEFT, RIGHT, BACK = -2.3, 3.0, 4.4
box((0.35, 0.7, -0.05), (5.6, 8.4, 0.1), floor, 0)
box((0.35, 0.7, 3.05), (5.6, 8.4, 0.1), wall, 0)
box((0.35, BACK + 0.35, 1.5), (5.6, 0.1, 3.1), wall, 0)
box((RIGHT + 0.35, 0.7, 1.5), (0.1, 8.4, 3.1), wall, 0)


def shelves(at, along, length, out, rows=(0.12, 0.5, 0.86, 1.2, 1.53, 1.86, 2.19), deep=0.3, bay=0.95):
    """A bookcase from the floor to the ceiling. `at` is the left end of its front."""
    turn = math.atan2(along[1], along[0])
    def p(a, b, z): return (at[0] + along[0] * a - out[0] * b, at[1] + along[1] * a - out[1] * b, z)
    box(p(length / 2, deep, 1.3), (length, 0.03, 2.6), oak, 0, turn)
    box(p(length / 2, deep / 2 - 0.02, 0.06), (length + 0.04, deep + 0.05, 0.12), oak, 0.008, turn)
    box(p(length / 2, deep / 2 - 0.03, 2.6), (length + 0.08, deep + 0.1, 0.1), oak, 0.015, turn)
    bays = max(1, round(length / bay))
    for i in range(bays + 1):
        box(p(length * i / bays, deep / 2 - 0.01, 1.3), (0.045, deep + 0.02, 2.6), oak, 0.006, turn)
    for z, above in zip(rows, (*rows[1:], 2.55)):
        box(p(length / 2, deep / 2, z), (length, deep, 0.028), plank, 0.004, turn)
        for i in range(bays):
            books(p(length * i / bays + 0.03, 0.035 + RANDOM.uniform(0, 0.02), z + 0.014), along, length / bays - 0.06, above - z - 0.05, covers, out)


shelves((-1.35, BACK, 0), (1, 0), 1.9, (0, -1))
shelves((1.6, BACK, 0), (1, 0), 1.4, (0, -1))
shelves((RIGHT, BACK - 0.3, 0), (0, -1), 4.6, (-1, 0))
shelves((0.57, BACK + 0.09, 0), (1, 0), 1.02, (0, -1), deep=0.22)

# A ladder on a rail
for x in (-0.62, -0.24):
    tube([(x, BACK - 0.62, 0), (x, BACK - 0.08, 2.4)], 0.02, top)
for i in range(8):
    t = 0.09 + i * 0.115
    tube([(-0.62, BACK - 0.62 + 0.54 * t, 2.4 * t), (-0.24, BACK - 0.62 + 0.54 * t, 2.4 * t)], 0.013, top)
tube([(-1.35, BACK - 0.06, 2.3), (0.55, BACK - 0.06, 2.3)], 0.014, brass)

# The shop window on the left, and the grey street behind it
box((LEFT, 0.7, 0.25), (0.12, 8.4, 0.5), oak)
for i in range(9):
    box((LEFT, -3.1 + i * 0.96, 1.6), (0.09, 0.06, 2.4), oak)
box((LEFT, 0.7, 1.75), (0.07, 8.4, 0.045), oak)
box((LEFT + 0.2, 0.7, 0.51), (0.5, 8.4, 0.04), top)
outside = set(bpy.data.objects)
box((LEFT - 3.5, 1, 2), (0.2, 24, 8), sky, 0)
for i in range(12):
    box((LEFT - 3.3, -8 + i * 1.9, 1.2), (0.2, 1.1, 2.6), shop, 0)
for thing in set(bpy.data.objects) - outside:
    thing.visible_shadow = False
for i in range(9):  # books on show
    y = 0.6 + i * 0.4
    if i % 3 == 2:
        for k in range(RANDOM.randint(2, 5)):
            book((LEFT + 0.24, y, 0.53 + k * 0.035), (0.16, 0.23, 0.034), RANDOM.choice(covers), paper, RANDOM.uniform(-0.3, 0.3))
    else:
        stand = box((LEFT + 0.26, y, 0.66), (0.025, 0.18, 0.25), RANDOM.choice(covers), 0.002)
        stand.rotation_euler = (0, -0.25, 0)

# Armchair with a reading lamp, on a rug
ax, ay = -1.12, 2.75
box((0.1, 2.5, 0.006), (3.0, 2.3, 0.012), wool_edge, 0.004)
box((0.1, 2.5, 0.009), (2.75, 2.05, 0.014), wool, 0.004)
turn = 0.55
def seat(a, b, z): return (ax + a * math.cos(turn) - b * math.sin(turn), ay + a * math.sin(turn) + b * math.cos(turn), z)
box(seat(0, 0, 0.3), (0.72, 0.7, 0.26), leather, 0.06, turn)
box(seat(0, -0.03, 0.46), (0.5, 0.6, 0.14), leather, 0.06, turn)
box(seat(0, 0.31, 0.68), (0.72, 0.17, 0.78), leather, 0.08, turn)
for side in (-0.34, 0.34):
    box(seat(side, -0.02, 0.5), (0.14, 0.68, 0.36), leather, 0.065, turn)
    for b in (-0.28, 0.28):
        lathe(seat(side * 0.9, b, 0), [(0.012, 0), (0.024, 0.17), (0.001, 0.17)], oak, 16)
book(seat(0.02, -0.06, 0.535), (0.15, 0.22, 0.03), covers[1], paper, turn + 0.4)
lx, ly = -1.78, 3.35
lathe((lx, ly, 0), [(0.001, 0), (0.15, 0), (0.14, 0.02), (0.02, 0.04), (0.012, 0.06), (0.012, 1.3)], brass)
lathe((lx, ly, 1.16), [(0.2, 0), (0.13, 0.27)], shade)


def lamp(at, power, color=(1, 0.66, 0.34), size=0.05):
    data = bpy.data.lights.new("lamp", "POINT")
    data.energy, data.color, data.shadow_soft_size = power, color, size
    thing = bpy.data.objects.new("lamp", data)
    thing.location = at
    bpy.context.collection.objects.link(thing)


lamp((lx, ly, 1.24), 26)

# A table of new books on the right, with a banker's lamp
bx, by = 1.75, 2.55
box((bx, by, 0.72), (1.25, 0.72, 0.045), top, 0.01)
box((bx, by, 0.64), (1.13, 0.6, 0.11), oak, 0.006)
for dx in (-0.54, 0.54):
    for dy in (-0.28, 0.28):
        lathe((bx + dx, by + dy, 0), [(0.02, 0), (0.028, 0.1), (0.022, 0.3), (0.034, 0.6), (0.034, 0.7)], oak, 20)
for i in range(4):
    for j in range(2):
        x, y = bx - 0.47 + i * 0.235, by - 0.2 + j * 0.3
        if (i, j) == (2, 1):
            continue
        cover, z = RANDOM.choice(covers), 0.743
        for k in range(RANDOM.randint(1, 6)):
            thick = RANDOM.uniform(0.02, 0.036)
            book((x, y, z), (0.155, 0.225, thick), cover if RANDOM.random() < 0.7 else RANDOM.choice(covers), paper, RANDOM.uniform(-0.12, 0.12))
            z += thick
gx, gy = bx + 0.02, by + 0.1
lathe((gx, gy, 0.743), [(0.001, 0), (0.085, 0), (0.08, 0.018), (0.014, 0.03), (0.009, 0.05), (0.009, 0.32)], brass)
half = lathe((gx, gy, 1.05), [(0.001, 0.075), (0.05, 0.068), (0.085, 0.035), (0.095, 0)], green)
half.scale = (1.55, 0.8, 1)
lamp((gx, gy, 1.04), 7)

# Piles on the floor, a globe, a plant
for x, y, n in ((0.35, 3.7, 7), (0.62, 3.86, 4), (2.55, 1.75, 8), (-1.75, 1.7, 6), (-0.35, 3.75, 5)):
    z = 0.014
    for k in range(n):
        thick = RANDOM.uniform(0.025, 0.055)
        book((x, y, z), (RANDOM.uniform(0.15, 0.2), RANDOM.uniform(0.21, 0.28), thick), RANDOM.choice(covers), paper, RANDOM.uniform(-0.4, 0.4))
        z += thick
lathe((0.9, 3.3, 0), [(0.001, 0), (0.16, 0), (0.15, 0.03), (0.02, 0.06), (0.018, 0.55), (0.05, 0.6)], oak)
ball((0.9, 3.3, 0.8), 0.19, material("globe", (0.12, 0.3, 0.36), 0.35, noise=1, scale=3, coat=0.4))
ring = tube([(0.9 + 0.215 * math.cos(a), 3.3, 0.8 + 0.215 * math.sin(a)) for a in (2 * math.pi * i / 12 for i in range(12))], 0.008, brass, True)
plant((2.35, 3.75, 0), 1.1, 0.5, 60, leaf, clay)

# Light: grey daylight from the window, warm lamps under the ceiling
light((LEFT - 0.3, 0.6, 1.6), (0.6, 0.6, 0.8), (5, 2.2), 165, (0.8, 0.89, 1), "window")
light((LEFT - 0.6, -2.4, 2.3), (0, 0, 1), (1.6, 1.6), 75, (1, 0.9, 0.78), "front window")
for x, y in ((0.2, 3.4), (1.9, 2.9), (-1.2, 3.2), (0.6, 1.4)):
    light((x, y, 2.9), (x, y, 0), (0.7, 0.7), 24, (1, 0.7, 0.42), "ceiling")
light((0.4, BACK - 0.9, 2.7), (0.2, BACK, 1.1), (3.6, 0.2), 30, (1, 0.7, 0.4), "shelf light")
light((RIGHT - 1, 2, 2.7), (RIGHT, 2.2, 1), (0.2, 3.6), 24, (1, 0.7, 0.4), "shelf light")

# Her table
front = table(0, -0.62, 0.43, TABLE, top, brass, iron)
front.append(saucer(0.29, -0.40, TABLE, china))
z = TABLE
for size, cover, twist in (((0.16, 0.23, 0.032), covers[1], 0.22), ((0.145, 0.215, 0.026), covers[0], 0.05), ((0.125, 0.19, 0.022), covers[5], 0.38)):
    front += book((-0.285, -0.44, z), size, cover, paper, twist)
    z += size[2]
gold = material("reading glasses", (0.6, 0.36, 0.12), 0.25, 1)
for dx in (-0.031, 0.031):
    tube([(-0.285 + dx + 0.022 * math.cos(a), -0.45 + 0.018 * math.sin(a), z + 0.003) for a in (2 * math.pi * i / 10 for i in range(10))], 0.0014, gold, True)
tube([(-0.294, -0.45, z + 0.004), (-0.276, -0.45, z + 0.004)], 0.0014, gold)

finish(front, "Bookshop", [2, 4, 9, 12, 15, 17, 19, 20], lambda: cup(0, 0, 0, china, tea),
       key={"color": "#eef3ff", "intensity": 3.7, "from": [-1.6, 1.1, 2.2]}, rim={"color": "#ffc07a", "intensity": 3.4, "from": [1.8, 1.4, -1.5]}, around=2, fill=0.4)
