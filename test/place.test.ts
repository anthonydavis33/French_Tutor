import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { choosePlace, type Place, type PlaceName } from "../src/place.ts";
import { PATH } from "../worker/path.ts";

const PLACES = "public/places";
const NAMES = readdirSync(PLACES, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name);
describe.each(NAMES)("the %s", (name) => {
  const place: Place = JSON.parse(readFileSync(`${PLACES}/${name}/place.json`, "utf8"));
  it("has everything the app loads", () => {
    for (const file of ["room.webp", "light.hdr", "front.glb", "sound.ogg", ...(place.cup ? ["cup.glb"] : [])]) expect(existsSync(`${PLACES}/${name}/${file}`), file).toBe(true);
    for (const { from, intensity } of [place.key, ...(place.rim ? [place.rim] : [])]) { expect(from).toHaveLength(3); expect(intensity).toBeGreaterThan(0); }
    expect(place.around).toBeGreaterThan(0);
  });
  it("shows her head, and her hands on the table", () => {
    const { distance, above, down, fov } = place.camera;
    // Angle below the middle of the picture, as a part of half its height.
    const inPicture = (belowEyes: number, closer: number) => (Math.atan2(above + belowEyes, distance - closer) - down) / ((fov / 2) * (Math.PI / 180));
    expect(inPicture(-0.16, 0)).toBeGreaterThan(-1); // top of her hair
    expect(inPicture(place.eye - place.table, 0.36)).toBeLessThan(0.76); // hands stay above the buttons
  });
});

describe("the list of places", () => {
  const list: PlaceName[] = JSON.parse(readFileSync(`${PLACES}/index.json`, "utf8"));
  it("knows every folder", () => {
    expect(list).toEqual(NAMES.map((name) => {
      const { title, units } = JSON.parse(readFileSync(`${PLACES}/${name}/place.json`, "utf8"));
      return { name, title, units };
    }));
  });
  it("has one place for each unit of the path", () => {
    expect(list.flatMap(({ units }) => units).sort((a, b) => a - b)).toEqual(PATH.map((_, i) => i + 1));
  });
  it("follows the student's choice, then the unit, then chance", () => {
    expect(choosePlace(list, "park", 6)).toBe("park");
    expect(choosePlace(list, "", 6)).toBe("cafe");
    expect(choosePlace(list, "gone", 8)).toBe("train");
    expect(choosePlace(list, "", undefined, 0.99)).toBe(list.at(-1)!.name);
    expect(choosePlace(list, "", 99, 0)).toBe(list[0].name);
    expect(choosePlace([], "", 1)).toBeUndefined();
  });
});
