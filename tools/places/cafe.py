"""A Paris café on a bright morning. Run it with Blender, see docs/PLACES.md."""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from place import *

world = reset()
world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.86, 1, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.35

green = material("green paint", (0.018, 0.075, 0.055), 0.35, coat=0.3)
cream = material("plaster", (0.78, 0.66, 0.48), 0.8, noise=0.25, scale=2.5, bump=0.15)
wood = material("oak", (0.32, 0.15, 0.06), 0.42, noise=0.9, scale=3, stretch=(1, 14, 14), bump=0.1, coat=0.2)
dark = material("walnut", (0.13, 0.055, 0.025), 0.38, noise=0.8, scale=3, stretch=(14, 14, 1.2), coat=0.3)
floor = material("floor", (0.3, 0.16, 0.075), 0.4, noise=0.9, scale=2, stretch=(12, 1, 1), coat=0.25)
marble = material("marble", (0.66, 0.63, 0.58), 0.16, noise=0.55, scale=5, stretch=(1, 2.4, 1), coat=0.4)
brass = material("brass", (0.83, 0.55, 0.2), 0.24, 1)
steel = material("steel", (0.75, 0.75, 0.76), 0.18, 1)
china = material("china", (0.9, 0.88, 0.84), 0.12, coat=0.6)
coffee = material("coffee", (0.05, 0.016, 0.005), 0.12, coat=0.5)
crema = material("crema", (0.23, 0.085, 0.022), 0.4)
pastry = material("pastry", (0.62, 0.27, 0.07), 0.42, noise=0.9, scale=26, stretch=(3, 1, 1), bump=0.35, coat=0.15)
leaf = material("leaf", (0.05, 0.17, 0.035), 0.45, noise=0.4)
clay = material("clay", (0.5, 0.2, 0.1), 0.75, noise=0.3)
slate = material("slate", (0.018, 0.02, 0.02), 0.7, noise=0.4)
chalk = material("chalk", (0.85, 0.83, 0.75), 0.9, emit=0.25)
bulb = material("bulb", (1, 0.62, 0.27), 0.4, emit=26)
glow = material("shade", (1, 0.72, 0.4), 0.5, emit=1.6)
glass = material("glass", (0.95, 1, 0.98), 0.02, glass=True)
stone = material("street stone", (1, 0.9, 0.74), 0.9, emit=1.5)
pane = material("street window", (0.4, 0.5, 0.6), 0.2, emit=0.7)
leaf_outside = material("leaf in the sun", (0.32, 0.5, 0.12), 0.6, emit=0.75)
awning = material("awning", (0.75, 0.12, 0.08), 0.8, emit=0.8)
bottles = [material(f"bottle {i}", c, 0.08, coat=0.8) for i, c in enumerate(
    [(0.03, 0.12, 0.04), (0.3, 0.09, 0.02), (0.5, 0.33, 0.1), (0.12, 0.02, 0.02), (0.7, 0.72, 0.66), (0.04, 0.1, 0.16)])]

LEFT, RIGHT, BACK = -2.0, 5.2, 4.3

# The room
box((1.6, 0.7, -0.05), (7.4, 8, 0.1), floor, 0)
box((1.6, 0.7, 3.25), (7.4, 8, 0.1), cream, 0)
box((1.6, BACK + 0.05, 1.6), (7.4, 0.1, 3.2), cream, 0)
box((RIGHT + 0.05, 0.7, 1.6), (0.1, 8, 3.2), cream, 0)
box((1.6, BACK - 0.02, 0.55), (7.4, 0.05, 1.1), green, 0)
box((1.6, BACK - 0.05, 1.12), (7.4, 0.1, 0.05), green)
for i in range(14):
    box((-1.6 + i * 0.52, BACK - 0.05, 0.58), (0.4, 0.03, 0.75), green, 0.02)

# The window wall on the left, and the street behind it
box((LEFT, 0.7, 0.28), (0.12, 8, 0.56), green)
box((LEFT, 0.7, 2.95), (0.12, 8, 0.6), green)
for i in range(8):
    box((LEFT, -3 + i * 1.04, 1.6), (0.1, 0.085, 2.2), green)
box((LEFT, 0.7, 2.15), (0.08, 8, 0.05), green)
box((LEFT + 0.13, 0.7, 0.58), (0.3, 8, 0.045), dark)
inside = set(bpy.data.objects)
box((LEFT - 5.2, 3, 3), (0.3, 26, 9), stone, 0)
box((LEFT - 3, 3, -0.1), (5, 26, 0.1), material("street", (0.8, 0.76, 0.68), 0.8, emit=0.9), 0)
for i in range(14):
    for floor_height in (1.3, 4.2):
        box((LEFT - 5.03, -6 + i * 1.7, floor_height), (0.1, 0.85, 1.8), pane)
        for side in (-0.62, 0.62):
            box((LEFT - 5, -6 + i * 1.7 + side, floor_height), (0.08, 0.34, 1.85), material("shutter", (0.45, 0.62, 0.66), 0.7, emit=0.8), 0)
for i in range(4):
    box((LEFT - 4.5, -3 + i * 4.2, 2.5), (1, 2.6, 0.08), awning)
for i in range(5):  # trees
    y = 0.6 + i * 2.6
    tube([(LEFT - 2.4, y, 0), (LEFT - 2.35, y, 1), (LEFT - 2.45, y, 2)], 0.07, dark)
    for _ in range(90):
        ball((LEFT - 2.4 + RANDOM.uniform(-0.8, 0.8), y + RANDOM.uniform(-0.9, 0.9), 2.7 + RANDOM.uniform(-0.8, 0.9)), RANDOM.uniform(0.07, 0.2), leaf_outside)

for thing in set(bpy.data.objects) - inside:  # the street must not block the sun
    thing.visible_shadow = False

# Light: a bright soft window, sun across the floor, and warm lamps
light((LEFT - 0.4, 0.4, 1.7), (1, 0.2, 0.9), (5, 2.2), 230, (1, 0.93, 0.82), "window")
light((LEFT - 1.6, -2.6, 2.6), (0, 0, 1.1), (1.6, 1.6), 110, (1, 0.86, 0.68), "front window")
sun = bpy.data.lights.new("sun", "SUN")
sun.energy, sun.color, sun.angle = 9, (1, 0.82, 0.6), 0.02
sunny = bpy.data.objects.new("sun", sun)
sunny.rotation_euler = Vector((1, 0.55, -0.72)).to_track_quat("-Z", "Y").to_euler()
bpy.context.collection.objects.link(sunny)

# The counter on the right
CX, CY = 2.75, 2.95
box((CX, CY, 0.53), (4.2, 0.62, 1.06), dark, 0.01)
for i in range(8):
    box((CX - 1.84 + i * 0.525, CY - 0.32, 0.56), (0.42, 0.04, 0.78), green, 0.02)
box((CX, CY, 1.085), (4.35, 0.76, 0.05), marble, 0.012)
tube([(CX - 2.1, CY - 0.42, 0.2), (CX + 2.1, CY - 0.42, 0.2)], 0.018, brass)
# espresso machine
mx = 2.05
box((mx, CY + 0.02, 1.36), (0.78, 0.42, 0.34), steel, 0.04)
box((mx, CY - 0.04, 1.155), (0.8, 0.5, 0.07), steel, 0.02)
box((mx, CY + 0.02, 1.555), (0.8, 0.44, 0.05), brass, 0.02)
for dx in (-0.2, 0.2):
    lathe((mx + dx, CY - 0.24, 1.29), [(0.001, 0), (0.035, 0), (0.035, 0.06), (0.001, 0.06)], steel)
    tube([(mx + dx, CY - 0.25, 1.3), (mx + dx, CY - 0.42, 1.28)], 0.013, dark)
    ball((mx + dx * 1.5, CY - 0.21, 1.44), 0.028, brass)
for i in range(7):
    lathe((mx - 0.3 + i * 0.1, CY + 0.02, 1.58), [(0.02, 0), (0.036, 0.02), (0.042, 0.06), (0.038, 0.06), (0.03, 0.02), (0.001, 0.015)], china, 24)
# glass domes with pastries
for x in (3.0, 3.48):
    lathe((x, CY - 0.1, 1.11), [(0.001, 0), (0.09, 0), (0.03, 0.03), (0.03, 0.09), (0.17, 0.11), (0.17, 0.12), (0.001, 0.12)], china)
    lathe((x, CY - 0.1, 1.23), [(0.16, 0), (0.16, 0.1), (0.13, 0.18), (0.06, 0.22), (0.02, 0.225), (0.02, 0.25), (0.001, 0.255)], glass)
    for i in range(6):
        a = i * math.pi / 3
        ball((x + 0.08 * math.cos(a), CY - 0.1 + 0.08 * math.sin(a), 1.265), 0.05, pastry, (1, 0.7, 0.6))
# till, jar and a vase
box((4.1, CY, 1.24), (0.34, 0.3, 0.26), brass, 0.03)
lathe((1.3, CY - 0.12, 1.11), [(0.001, 0), (0.05, 0), (0.07, 0.1), (0.035, 0.19), (0.045, 0.24)], china)
for i in range(16):
    a, r = RANDOM.uniform(0, 6.28), RANDOM.uniform(0.02, 0.14)
    ball((1.3 + r * math.cos(a), CY - 0.12 + r * math.sin(a), 1.42 + RANDOM.uniform(-0.04, 0.1)), 0.034,
         material("petal", RANDOM.choice([(0.8, 0.3, 0.32), (0.9, 0.62, 0.5), (0.9, 0.85, 0.75)]), 0.6))
    tube([(1.3, CY - 0.12, 1.2), (1.3 + r * math.cos(a), CY - 0.12 + r * math.sin(a), 1.4)], 0.004, leaf)

# Shelves behind the counter
for z in (1.55, 1.98, 2.41):
    box((3.0, BACK - 0.16, z), (3.3, 0.28, 0.035), wood)
    x = 1.45
    while x < 4.55:
        if RANDOM.random() < 0.7:
            h, r = RANDOM.uniform(0.22, 0.32), RANDOM.uniform(0.032, 0.045)
            lathe((x, BACK - 0.16, z + 0.018), [(0.001, 0), (r, 0), (r, h * 0.6), (r * 0.35, h * 0.78), (r * 0.35, h), (0.001, h)], RANDOM.choice(bottles), 20)
            x += r * 2 + RANDOM.uniform(0.02, 0.06)
        else:
            for k in range(RANDOM.randint(2, 4)):
                lathe((x + 0.02, BACK - 0.16, z + 0.018 + k * 0.035), [(0.02, 0), (0.05, 0.03), (0.055, 0.06), (0.05, 0.06), (0.001, 0.01)], china, 20)
            x += 0.15
for x in (1.36, 4.64):
    box((x, BACK - 0.16, 2.0), (0.05, 0.3, 1.35), wood)
light((3, BACK - 0.5, 2.7), (3, BACK, 1.8), (3, 0.2), 26, (1, 0.72, 0.42), "shelf light")

# The menu board
box((0.42, BACK - 0.04, 1.85), (1.02, 0.05, 1.1), wood, 0.012)
box((0.42, BACK - 0.07, 1.85), (0.9, 0.03, 0.98), slate, 0)
for words, z, size in [("Café", 2.13, 0.2), ("expresso     2,00", 1.96, 0.085), ("café crème  3,20", 1.84, 0.085), ("croissant    1,60", 1.72, 0.085),
                       ("tartine       2,40", 1.60, 0.085), ("Bonne journée !", 1.45, 0.095)]:
    text(words, (0.42, BACK - 0.09, z), size, chalk)

# Framed pictures on the left of the back wall
for x, z, w, h, c in [(-1.5, 1.95, 0.42, 0.55, (0.55, 0.3, 0.2)), (-0.95, 2.1, 0.32, 0.4, (0.2, 0.32, 0.36)), (-0.93, 1.6, 0.36, 0.3, (0.6, 0.5, 0.25))]:
    box((x, BACK - 0.02, z), (w, 0.04, h), brass, 0.008)
    box((x, BACK - 0.045, z), (w - 0.07, 0.02, h - 0.07), material("picture", c, 0.6, noise=1, scale=5), 0)

# Hanging lamps
for x, y, z in [(1.05, 2.6, 1.74), (2.5, 2.6, 1.74), (3.75, 2.6, 1.74), (-1.1, 2.15, 1.7)]:
    tube([(x, y, z + 0.16), (x, y, 3.2)], 0.006, dark)
    lathe((x, y, z), [(0.155, 0), (0.15, 0.03), (0.09, 0.11), (0.03, 0.15), (0.025, 0.19), (0.001, 0.19)], brass)
    lathe((x, y, z + 0.004), [(0.148, 0), (0.143, 0.028), (0.085, 0.1), (0.001, 0.13)], glow)
    ball((x, y, z + 0.02), 0.042, bulb)
    lamp = bpy.data.lights.new("lamp", "POINT")
    lamp.energy, lamp.color, lamp.shadow_soft_size = 14, (1, 0.66, 0.34), 0.05
    hanging = bpy.data.objects.new("lamp", lamp)
    hanging.location = (x, y, z - 0.04)
    bpy.context.collection.objects.link(hanging)


def chair(x, y, turn):
    """A bentwood café chair."""
    c, s = math.cos(turn), math.sin(turn)
    def p(a, b, z): return (x + a * c - b * s, y + a * s + b * c, z)
    seat = lathe((x, y, 0.45), [(0.001, 0.012), (0.19, 0.012), (0.205, 0), (0.205, -0.03), (0.001, -0.03)], wood)
    for a, b in ((-0.15, -0.15), (0.15, -0.15)):
        tube([p(a, b, 0.44), p(a * 1.2, b * 1.25, 0)], 0.015, dark)
    tube([p(-0.21, 0.23, 0), p(-0.18, 0.18, 0.45), p(-0.185, 0.23, 0.75), p(-0.13, 0.26, 0.93), p(0, 0.27, 0.97),
          p(0.13, 0.26, 0.93), p(0.185, 0.23, 0.75), p(0.18, 0.18, 0.45), p(0.21, 0.23, 0)], 0.016, dark)
    tube([p(-0.1, 0.18, 0.46), p(-0.11, 0.235, 0.7), p(0, 0.26, 0.86), p(0.11, 0.235, 0.7), p(0.1, 0.18, 0.46)], 0.011, dark)
    return seat


def table(x, y, r, z, top=marble):
    parts = [lathe((x, y, z), [(0.001, -0.028), (r - 0.01, -0.028), (r, -0.02), (r, -0.006), (r - 0.006, 0), (0.001, 0)], top, 96),
             lathe((x, y, z), [(r + 0.001, -0.03), (r + 0.007, -0.03), (r + 0.007, -0.003), (r + 0.001, -0.003)], brass, 96)]
    lathe((x, y, 0), [(0.001, 0), (0.23, 0), (0.22, 0.03), (0.05, 0.06), (0.03, 0.12), (0.03, z - 0.08), (0.12, z - 0.03)], slate)
    return parts


SAUCER = 0.009  # the cup stands this high above the table


def saucer(x, y, z):
    return lathe((x, y, z), [(0.001, 0.004), (0.04, 0.004), (0.075, 0.014), (0.077, 0.017), (0.04, SAUCER), (0.001, SAUCER)], china, 64)


def cup(x, y, z, turn=0.0):
    """Its handle points along x. `turn` turns it from there."""
    out = Vector((math.cos(turn), math.sin(turn), 0))
    bowl = [(0.026 + 0.017 * math.sin(math.pi / 2 * i / 14) ** 0.7, 0.005 + 0.082 * (1 - math.cos(math.pi / 2 * i / 14)) ** 0.9) for i in range(15)]
    inside = [(max(0.001, r - 0.0025), h + 0.0035) for r, h in reversed(bowl[:-1])]
    return [lathe((x, y, z), [(0.001, 0), (0.022, 0), *bowl, (0.0425, 0.0882), (0.0412, 0.0882), *inside, (0.001, 0.0085)], china, 64),
            lathe((x, y, z + 0.074), [(0.001, 0), (0.034, 0), (0.0412, 0.0002)], crema, 64),
            tube([tuple(Vector((x, y, z)) + out * r + Vector((0, 0, h))) for r, h in
                  ((0.038, 0.074), (0.058, 0.078), (0.072, 0.063), (0.071, 0.043), (0.058, 0.028), (0.034, 0.03))], 0.0042, china)]


# Tables in the room
for x, y in ((-1.15, 2.15), (0.15, 3.1)):
    table(x, y, 0.3, 0.72)
    saucer(x + 0.08, y - 0.05, 0.72)
    cup(x + 0.08, y - 0.05, 0.72 + SAUCER)
chair(-1.55, 1.75, 2.4)
chair(-0.62, 2.3, -1.4)
chair(-1.3, 2.8, 0.2)
chair(0.55, 3.5, -0.4)
chair(-0.3, 3.3, 1.5)
plant((-1.62, 3.75, 0), 1.25, 0.6, 70, leaf, clay)
plant((-1.72, 1.0, 0.6), 0.45, 0.3, 45, leaf, clay)
plant((4.85, 3.9, 0), 1.7, 0.7, 70, leaf, clay)

# Her table. Everything here stands in front of her.
front = table(0, -0.62, 0.43, TABLE)  # leaves room for her elbows
front.append(saucer(0.29, -0.40, TABLE))  # the cup is hers to pick up, so the app draws it
tube([(0.235, -0.47, TABLE + 0.016), (0.255, -0.44, TABLE + 0.018), (0.3, -0.462, TABLE + 0.02), (0.34, -0.47, TABLE + 0.019)], 0.0028, steel)
px, py = -0.29, -0.42
front.append(lathe((px, py, TABLE), [(0.001, 0.003), (0.06, 0.003), (0.1, 0.014), (0.102, 0.017), (0.06, 0.008), (0.001, 0.008)], china, 64))
for i in range(11):  # a croissant is a row of rolls that shrink towards the ends
    t = (i - 5) / 5
    a = t * 1.15
    roll = ball((px + 0.062 * math.sin(a), py + 0.045 - 0.062 * math.cos(a) * 0.9, TABLE + 0.03 - 0.008 * t * t), 0.03 * (1 - 0.55 * abs(t) ** 1.6), pastry, (0.55, 1, 0.85))
    roll.rotation_euler = (0, 0, a)
    front.append(roll)

export(os.path.abspath(sys.argv[sys.argv.index("--") + 1]), front,
       height=int(sys.argv[sys.argv.index("--height") + 1]) if "--height" in sys.argv else 1440,
       samples=int(sys.argv[sys.argv.index("--samples") + 1]) if "--samples" in sys.argv else 200,
       extras={"tableEdge": 0.19, "tableRadius": 0.43, "steam": [0.29, -0.40, TABLE + 0.07], "key": {"color": "#fff1e0", "intensity": 3.6, "from": [-1.9, 1.1, 1.9]},
               "rim": {"color": "#ffdcae", "intensity": 3, "from": [-2, 1.3, -1.5]}, "around": 1.3, "fill": 0.2,
               "cup": {"at": [0.29, -0.40, TABLE + SAUCER], "handle": 0.35}},
       cup=lambda: cup(0, 0, 0))
