"""A French train in the late afternoon, waiting at a platform. Run it with Blender, see docs/PLACES.md."""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from place import *
from props import *

world = reset()
world.node_tree.nodes["Background"].inputs[0].default_value = (0.7, 0.84, 1, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.4

shell = material("panel", (0.55, 0.49, 0.4), 0.5, coat=0.15)
lower = material("lower panel", (0.2, 0.24, 0.29), 0.6)
carpet = material("carpet", (0.05, 0.07, 0.11), 0.97, noise=0.7, scale=60)
runner = material("aisle", (0.2, 0.055, 0.05), 0.97, noise=0.6, scale=60)
cloth = material("seat cloth", (0.02, 0.06, 0.1), 0.92, noise=0.45, scale=70, bump=0.12)
cloth2 = material("seat side", (0.17, 0.03, 0.035), 0.9, noise=0.35, scale=70, bump=0.1)
linen = material("head cloth", (0.45, 0.4, 0.33), 0.9)
hard = material("seat shell", (0.1, 0.105, 0.115), 0.45, coat=0.2)
alu = material("aluminium", (0.72, 0.72, 0.73), 0.28, 1)
top = material("table top", (0.34, 0.2, 0.1), 0.34, noise=0.7, scale=2.4, stretch=(1, 13, 1), coat=0.35)
china = material("china", (0.9, 0.88, 0.84), 0.12, coat=0.6)
crema = material("crema", (0.23, 0.085, 0.022), 0.4)
paper = material("paper", (0.82, 0.76, 0.64), 0.9)
ink = material("ink", (0.03, 0.05, 0.1), 0.7)
glow = material("ceiling light", (1, 0.86, 0.68), 0.6, emit=4)
bag = material("bag", (0.33, 0.15, 0.05), 0.5, noise=0.4, scale=9, coat=0.2)
case = material("case", (0.45, 0.32, 0.06), 0.4, coat=0.3)

LEFT, RIGHT, END = -1.35, 1.75, 9.6
long = END + 4
middle = END / 2 - 2
box((0.2, middle, -0.05), (3.1, long, 0.1), carpet, 0)
box((0.62, middle, 0.002), (0.56, long, 0.008), runner, 0.002)
box((0.2, middle, 2.5), (3.1, long, 0.1), shell, 0)
box((0.2, middle, 2.43), (0.5, long, 0.03), glow, 0.01)
for wall, inward in ((LEFT, 1), (RIGHT, -1)):
    box((wall, middle, 0.36), (0.1, long, 0.72), lower, 0)
    box((wall + inward * 0.05, middle, 0.74), (0.12, long, 0.04), alu, 0.01)
    box((wall, middle, 2.05), (0.1, long, 0.9), shell, 0)
    for i in range(8):  # between the windows
        box((wall, -3.1 + i * 1.72, 1.2), (0.1, 0.3, 0.95), shell, 0.03)
        box((wall + inward * 0.045, -3.1 + i * 1.72, 1.2), (0.03, 0.2, 0.9), lower, 0.012)
    # The rack for bags
    box((wall + inward * 0.27, middle, 1.98), (0.46, long, 0.025), alu, 0.008)
    tube([(wall + inward * 0.5, -3.5, 2.03), (wall + inward * 0.5, END, 2.03)], 0.014, alu)
# The far end, with a glass door
box((0.2, END, 1.2), (3.1, 0.08, 2.5), shell, 0)
box((0.62, END - 0.05, 1.02), (0.78, 0.04, 2.0), alu, 0.02)
box((0.62, END - 0.08, 1.2), (0.54, 0.02, 1.35), material("door glass", (0.35, 0.5, 0.6), 0.15, emit=0.5), 0.01)


def seat(x, y, facing=1, wide=0.5):
    """`facing` 1 looks at the camera."""
    def b(at, size, mat, bevel, lean=0.0):
        thing = box((x + at[0], y + at[1] * facing, at[2]), size, mat, bevel)
        thing.rotation_euler = (lean * facing, 0, 0)
        return thing
    def soft(at, size, mat, square, turn=(0, 0, 0)):
        pillow((x + at[0], y + at[1] * facing, at[2]), size, mat, square, (turn[0] * facing, turn[1], turn[2] * facing))
    soft((0, -0.05, 0.4), (wide, 0.52, 0.16), cloth, 0.3)
    soft((0, 0.245, 0.79), (wide, 0.16, 0.86), cloth, 0.24, (-0.13, 0, 0))
    for side in (-1, 1):  # the sides of the back hold her in
        soft((side * (wide / 2 - 0.045), 0.185, 0.72), (0.085, 0.13, 0.56), cloth, 0.5, (-0.13, 0, side * 0.35))
    b((0, 0.33, 0.8), (wide + 0.03, 0.035, 0.86), hard, 0.02, -0.13)
    for side in (-1, 1):
        soft((side * (wide / 2 - 0.04), 0.255, 1.12), (0.085, 0.2, 0.3), cloth2, 0.5, (-0.13, 0, side * 0.3))
        soft((side * (wide / 2 + 0.012), 0.0, 0.6), (0.055, 0.4, 0.045), hard, 0.45)
    soft((0, 0.262, 1.125), (wide - 0.12, 0.13, 0.25), cloth2, 0.36, (-0.13, 0, 0))
    soft((0, 0.25, 1.135), (wide - 0.15, 0.13, 0.2), linen, 0.3, (-0.13, 0, 0))
    b((0, 0.0, 0.16), (wide * 0.5, 0.35, 0.32), hard, 0.02)


# Her own seat stands behind her, in a group of four
for x in (-0.02, -0.95 + 0.4 - 0.02):
    seat(x, 0.42)
for i in range(6):
    y = 1.62 + i * 1.12
    for x in (-1.02 + 0.0, -0.49):
        seat(x, y, 1, 0.47)
    seat(1.36, y + 0.1, 1, 0.5)
seat(1.36, 0.55, 1, 0.5)
for y, x, size, mat in ((2.6, -1.05, (0.36, 0.55, 0.24), bag), (4.1, 1.45, (0.34, 0.5, 0.26), case), (0.9, 1.48, (0.32, 0.45, 0.22), bag)):
    box((x, y, 2.0 + size[2] / 2), size, mat, 0.04)
box((0.98, 3.2, 0.29), (0.22, 0.36, 0.55), case, 0.035)

# The station outside: a platform, columns, a train opposite, and a low sun
outside = set(bpy.data.objects)
slab = material("platform", (0.62, 0.58, 0.52), 0.9, emit=0.12, noise=0.3, scale=6)
cream = material("station wall", (0.85, 0.72, 0.52), 0.9, emit=0.4)
iron = material("columns", (0.06, 0.2, 0.17), 0.5, emit=0.06)
blue = material("sign", (0.02, 0.08, 0.35), 0.5, emit=0.6)
white = material("letters", (1, 1, 1), 0.6, emit=1.4)
bright = material("open sky", (0.8, 0.86, 0.9), 0.9, emit=1.3)
other = material("other train", (0.55, 0.58, 0.62), 0.35, emit=0.3)
panes = material("other windows", (0.04, 0.06, 0.09), 0.1, coat=1)
for side in (-1, 1):
    base = LEFT if side < 0 else RIGHT
    box((base + side * 1.9, 4, 0.1), (3, 26, 0.16), slab, 0)
    box((base + side * 7, 6, 3.4), (0.2, 40, 9), bright, 0)
    for i in range(7):
        y = 0.2 + i * 2.3
        lathe((base + side * 1.5, y, 0.18), [(0.13, 0), (0.12, 0.25), (0.055, 0.35), (0.05, 2.4), (0.14, 2.7)], iron, 24)
box((LEFT - 5.2, 6, 1.2), (0.3, 34, 2.7), cream, 0)
for i in range(16):
    box((LEFT - 5.02, -6 + i * 1.9, 1.25), (0.08, 1.0, 1.9), panes, 0.02)
for y in (2.3, 6.2):
    box((LEFT - 1.05, y, 1.42), (0.05, 1.5, 0.34), blue, 0.01)
    text("Lyon", (LEFT - 1.018, y, 1.33), 0.25, white, (math.pi / 2, 0, math.pi / 2))
box((RIGHT + 4.6, 5, 1.5), (0.4, 34, 2.9), other, 0.1)
for i in range(14):
    box((RIGHT + 4.38, -4 + i * 1.75, 1.65), (0.05, 1.25, 0.75), panes, 0.05)
box((RIGHT + 4.38, 5, 0.75), (0.05, 34, 0.25), material("stripe", (0.6, 0.05, 0.06), 0.4, emit=0.3), 0)
for thing in set(bpy.data.objects) - outside:
    thing.visible_shadow = False

light((LEFT - 0.25, 0.6, 1.25), (0.8, 0.6, 0.8), (5.5, 1.1), 78, (1, 0.93, 0.82), "window")
light((LEFT - 0.25, 5.5, 1.25), (0.8, 5.5, 0.8), (5, 1.1), 55, (1, 0.93, 0.82), "window")
light((RIGHT + 0.25, 3.4, 1.25), (-0.6, 3.4, 0.8), (9, 1.1), 30, (0.86, 0.93, 1), "window")
light((-1.0, -2.7, 2.1), (0, -0.2, 0.9), (1.4, 1.2), 42, (1, 0.9, 0.78), "front")
light((0.2, 2.5, 2.4), (0.2, 2.5, 0), (0.5, 9), 26, (1, 0.88, 0.72), "ceiling")
sun = bpy.data.lights.new("sun", "SUN")
sun.energy, sun.color, sun.angle = 7, (1, 0.8, 0.56), 0.02
sunny = bpy.data.objects.new("sun", sun)
sunny.rotation_euler = Vector((1, 0.35, -0.62)).to_track_quat("-Z", "Y").to_euler()
bpy.context.collection.objects.link(sunny)

# Her table reaches from the window to the aisle. For her arms its near edge is as good as straight.
front = [box((-0.38, -0.55, TABLE - 0.016), (1.8, 0.72, 0.032), top, 0.012), box((-0.38, -0.55, TABLE - 0.034), (1.76, 0.68, 0.012), alu, 0.005)]
lathe((-0.2, -0.62, 0), [(0.2, 0), (0.19, 0.02), (0.035, 0.05), (0.035, TABLE - 0.04)], alu)
front.append(saucer(0.29, -0.40, TABLE, china))
front += book((-0.3, -0.44, TABLE), (0.15, 0.215, 0.02), blue, paper, 0.2)
ticket = box((-0.285, -0.445, TABLE + 0.022), (0.075, 0.17, 0.0012), paper, 0, 0.05)
front.append(ticket)
for i, w in enumerate((0.05, 0.035, 0.045)):
    box((-0.285, -0.40 - i * 0.022, TABLE + 0.0229), (w, 0.007, 0.0004), ink, 0, 0.05)

finish(front, "Train", [8, 10], lambda: cup(0, 0, 0, china, crema), tableRadius=6,
       key={"color": "#fff0dc", "intensity": 3.4, "from": [-2, 0.8, 1.7]}, rim={"color": "#ffd9a8", "intensity": 3.2, "from": [-1.8, 1.2, -1.6]}, around=1.2, fill=0.22)
