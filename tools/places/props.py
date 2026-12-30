"""Things that more than one place needs: her table, her cup, chairs, books, and the values the app gets."""
import json, math, os, sys
from mathutils import Vector
from place import RANDOM, TABLE, ball, box, export, lathe, material, tube

SAUCER = 0.009  # the cup stands this high above the table


def table(x, y, r, z, top, edge, foot):
    parts = [lathe((x, y, z), [(0.001, -0.028), (r - 0.01, -0.028), (r, -0.02), (r, -0.006), (r - 0.006, 0), (0.001, 0)], top, 96),
             lathe((x, y, z), [(r + 0.001, -0.03), (r + 0.007, -0.03), (r + 0.007, -0.003), (r + 0.001, -0.003)], edge, 96)]
    lathe((x, y, 0), [(0.001, 0), (0.23, 0), (0.22, 0.03), (0.05, 0.06), (0.03, 0.12), (0.03, z - 0.08), (0.12, z - 0.03)], foot)
    return parts


def saucer(x, y, z, china):
    return lathe((x, y, z), [(0.001, 0.004), (0.04, 0.004), (0.075, 0.014), (0.077, 0.017), (0.04, SAUCER), (0.001, SAUCER)], china, 64)


def cup(x, y, z, china, drink, turn=0.0):
    """Its handle points along x. `turn` turns it from there. Two of her fingers go through it, so keep its size."""
    out = Vector((math.cos(turn), math.sin(turn), 0))
    bowl = [(0.026 + 0.017 * math.sin(math.pi / 2 * i / 14) ** 0.7, 0.005 + 0.082 * (1 - math.cos(math.pi / 2 * i / 14)) ** 0.9) for i in range(15)]
    inside = [(max(0.001, r - 0.0025), h + 0.0035) for r, h in reversed(bowl[:-1])]
    return [lathe((x, y, z), [(0.001, 0), (0.022, 0), *bowl, (0.0425, 0.0882), (0.0412, 0.0882), *inside, (0.001, 0.0085)], china, 64),
            lathe((x, y, z + 0.074), [(0.001, 0), (0.034, 0), (0.0412, 0.0002)], drink, 64),
            tube([tuple(Vector((x, y, z)) + out * r + Vector((0, 0, h))) for r, h in
                  ((0.038, 0.074), (0.058, 0.078), (0.072, 0.063), (0.071, 0.043), (0.058, 0.028), (0.034, 0.03))], 0.0042, china)]


def book(at, size, cover, paper, turn=0.0):
    """Lies flat. `at` is the middle of its underside, `size` is width, height and thickness."""
    (x, y, z), (w, h, t) = at, size
    c, s = math.cos(turn), math.sin(turn)
    def p(a, b, up): return (x + a * c - b * s, y + a * s + b * c, z + up)
    return [box(p(0, 0, 0.0015), (w, h, 0.003), cover, 0.001, turn), box(p(0, 0, t - 0.0015), (w, h, 0.003), cover, 0.001, turn),
            box(p(-w / 2 + 0.002, 0, t / 2), (0.004, h, t), cover, 0.001, turn), box(p(0.003, 0, t / 2), (w - 0.012, h - 0.01, t - 0.006), paper, 0, turn)]


def books(at, along, length, tall, covers, out=(0, -1), full=0.95):
    """A row of standing books. `along` is the direction of the shelf, `out` is where their backs face."""
    x = 0
    while x < length:
        thick, high, deep = RANDOM.uniform(0.018, 0.055), tall * RANDOM.uniform(0.66, 0.96), RANDOM.uniform(0.13, 0.18)
        if x + thick > length:
            break
        if RANDOM.random() < full:
            middle = x + thick / 2
            centre = (at[0] + along[0] * middle - out[0] * deep / 2, at[1] + along[1] * middle - out[1] * deep / 2, at[2] + high / 2)
            turn = math.atan2(along[1], along[0])
            box(centre, (thick * 0.94, deep, high), RANDOM.choice(covers), 0.003, turn)
            if RANDOM.random() < 0.5:  # a label or gilt bands on the back
                front = (centre[0] + out[0] * (deep / 2 + 0.0005), centre[1] + out[1] * (deep / 2 + 0.0005))
                for up in (0.28, 0.33) if RANDOM.random() < 0.6 else (0.2,):
                    box((*front, at[2] + high * (0.5 + up)), (thick * 0.95, 0.002, 0.006 if up != 0.2 else high * 0.16), covers[-1], 0, turn)
        x += thick + (RANDOM.uniform(0.02, 0.12) if RANDOM.random() < 0.05 else 0.001)


def option(name, usual):
    return int(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else usual


def finish(front, title, units, cup_parts=None, hard_sun=False, **look):
    """Renders the place and writes what the app needs to know about it. `units` are the lessons that happen here."""
    has_cup = {"steam": [0.29, -0.40, TABLE + 0.07], "cup": {"at": [0.29, -0.40, TABLE + SAUCER], "handle": 0.35}} if cup_parts else {}
    folder = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
    export(folder, front, height=option("--height", 1440), samples=option("--samples", 200),
           extras={"title": title, "units": units, "tableEdge": 0.19, "tableRadius": 0.43, **has_cup, **look}, cup=cup_parts, hard_sun=hard_sun)
    list_places(os.path.dirname(folder))


def list_places(home):
    """Writes index.json, where the app finds every place."""
    found = []
    for name in sorted(os.listdir(home)):
        about = os.path.join(home, name, "place.json")
        if os.path.exists(about):
            with open(about, encoding="utf-8") as f:
                place = json.load(f)
            found.append({"name": name, "title": place["title"], "units": place["units"]})
    with open(os.path.join(home, "index.json"), "w", encoding="utf-8") as f:
        json.dump(found, f, indent=2, ensure_ascii=False)
        f.write("\n")
