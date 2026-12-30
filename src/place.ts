interface Light { color: string; intensity: number; /** The direction it comes from. */ from: [number, number, number] }

/** Where a lesson happens. Each place is a folder in public/places, made with Blender (docs/PLACES.md). */
export interface Place {
  folder: string;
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
