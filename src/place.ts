interface Light { color: string; intensity: number; /** The direction it comes from. */ from: [number, number, number] }

/** Where a lesson happens. Each place is a folder in public/places, made with Blender (docs/PLACES.md). */
export interface Place {
  folder: string;
  /** What it is called, and the units of the path that happen here, counted from 1. */
  title: string; units: number[];
  /** `distance` from her and `above` her eyes in metres, `down` in radians, `fov` in degrees from top to bottom. */
  camera: { distance: number; above: number; down: number; fov: number };
  /** Width of the picture divided by its height. */
  aspect: number;
  eye: number; table: number; // metres above the floor
  /** How far in front of her eyes the round table begins, and its radius. */
  tableEdge: number; tableRadius: number;
  /** The main light on her, and one from behind that draws a bright edge. */
  key: Light;
  rim?: Light;
  /** Strength of the light from all sides: the picture in light.hdr, and an even glow. */
  around: number;
  fill: number;
  steam?: [number, number, number];
  /** A cup she can drink from (cup.glb): the middle of its foot, and where its handle points, in radians from x towards her. */
  cup?: { at: [number, number, number]; handle: number };
}

export type PlaceName = Pick<Place, "title" | "units"> & { name: string };

/** Every place there is. Blender writes the list, so a new folder is all that a new place needs. */
export async function listPlaces(): Promise<PlaceName[]> {
  const response = await fetch("/places/index.json");
  if (!response.ok) throw new Error("The list of places is missing");
  return response.json();
}

/** Where to go: the student's choice, or else the place that suits the unit, or else any place. */
export function choosePlace(places: PlaceName[], chosen: string, unit?: number, random = Math.random()): string | undefined {
  if (places.some(({ name }) => name === chosen)) return chosen;
  const suited = unit === undefined ? places : places.filter(({ units }) => units.includes(unit));
  return (suited.length ? suited : places)[Math.floor(random * (suited.length || places.length))]?.name;
}

export async function loadPlace(name: string): Promise<Place> {
  const folder = `/places/${name}`;
  const response = await fetch(`${folder}/place.json`);
  if (!response.ok) throw new Error(`No place called ${name}`);
  return { ...(await response.json()), folder };
}

/** Shows the picture of a place. It fills the height, so the live avatar always lines up with it. */
export function showPicture(element: HTMLElement, place: Place) {
  element.style.setProperty("--picture", `url("${place.folder}/room.webp")`);
  element.style.setProperty("--aspect", String(place.aspect));
}
