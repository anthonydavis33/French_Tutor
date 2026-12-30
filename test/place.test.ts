import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Place } from "../src/place.ts";

const PLACES = "public/places";
describe.each(readdirSync(PLACES))("the %s", (name) => {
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
