import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import type { Place } from "./place";
import { type CupMove, HANDLE } from "./sip";

/** What the live view needs from the avatar library. */
export interface Stage { scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer }
export interface Seat { /** Between her eyes. */ eye: THREE.Vector3; /** Her hands, measured on every picture. */ hands: { palm: THREE.Object3D; tips: THREE.Object3D[] }[] }

/** Lights her the way the room is lit. Do this before she loads: a new light makes the graphics card prepare her all over again. */
export async function lightUp({ scene, renderer }: Stage, place: Place) {
  const light = await new HDRLoader().loadAsync(`${place.folder}/light.hdr`);
  const maker = new THREE.PMREMGenerator(renderer);
  light.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = maker.fromEquirectangular(light).texture;
  light.dispose();
  maker.dispose();

  if (place.rim) {
    const rim = new THREE.DirectionalLight(place.rim.color, place.rim.intensity);
    rim.position.set(...place.rim.from);
    scene.add(rim);
  }
}

/** Puts the live camera and table where they were in Blender. Returns what has to run on every picture. */
export async function furnish({ scene, camera }: Stage, place: Place, { eye, hands }: Seat): Promise<(seconds: number, dt: number, cup?: CupMove & { hand: THREE.Object3D }) => void> {
  const front = await new GLTFLoader().loadAsync(`${place.folder}/front.glb`);
  const blender = new PlaceInApp(place, eye);

  // The table is already in the picture. Here it is invisible, and only hides the parts of her that are behind it.
  const hide = new THREE.MeshBasicMaterial({ colorWrite: false });
  front.scene.traverse((part) => { if (part instanceof THREE.Mesh) { part.material = hide; part.renderOrder = -1; } });
  front.scene.position.copy(blender.origin);
  scene.add(front.scene);

  const table = blender.point([0, -(place.tableEdge + place.tableRadius), 0]);
  const shadows = hands.map(({ tips }) => ({ palm: shadow(), tips: tips.map(() => shadow(0.9)) }));
  scene.add(...shadows.flatMap(({ palm, tips }) => [palm, ...tips]));
  const steam = place.steam && steamFrom(blender.point(place.steam));
  if (steam) scene.add(steam);
  const cup = place.cup && new LiveCup((await new GLTFLoader().loadAsync(`${place.folder}/cup.glb`)).scene, blender.point(place.cup.at), place.cup.handle);
  if (cup) scene.add(cup.model, cup.shade);
  const rises = steam && cup && steam.position.clone().add(cup.home.clone().multiplyScalar(-1));

  const { distance, above, down, fov } = place.camera;
  const spot = new THREE.Vector3();
  return (seconds, dt, move) => {
    camera.position.set(eye.x, eye.y + above, eye.z + distance);
    camera.rotation.set(-down, 0, 0);
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    const shade = (thing: ReturnType<typeof shadow>, size: number, grows: number, dark: number, reach: number) => {
      const height = Math.max(0, spot.y - blender.table);
      thing.position.set(spot.x, blender.table + 0.002, spot.z);
      thing.scale.setScalar(size + height * grows);
      const inside = place.tableRadius - Math.hypot(spot.x - table.x, spot.z - table.z); // no shadow in the air next to the table
      thing.material.opacity = dark * Math.max(0, 1 - height / reach) * Math.min(1, Math.max(0, inside / 0.03));
    };
    hands.forEach(({ palm, tips }, i) => {
      palm.getWorldPosition(spot);
      shade(shadows[i].palm, 0.14, 0.8, 0.75, 0.22);
      tips.forEach((tip, k) => { // a small dark one where each finger touches
        tip.localToWorld(spot.set(0, 0.012, 0));
        shade(shadows[i].tips[k], 0.03, 0.5, 0.8, 0.05);
      });
    });
    if (cup && move) cup.follow(move, move.hand, dt);
    if (cup && steam && rises) steam.position.copy(cup.model.position).add(rises);
    if (steam) { (steam.material as THREE.ShaderMaterial).uniforms.time.value = seconds; steam.quaternion.copy(camera.quaternion); }
  };
}

/** The cup she picks up. It hangs from her fingers by the middle of its handle, and stays as upright as the plan says. */
class LiveCup {
  readonly shade = shadow();
  private grip?: THREE.Vector3; // the handle, seen from her hand
  constructor(readonly model: THREE.Object3D, readonly home: THREE.Vector3, handle: number) {
    model.position.copy(home);
    model.rotation.set(0, handle, 0);
    this.shade.scale.setScalar(0.085);
    this.shade.position.copy(home).y += 0.001;
  }
  private handle() { return new THREE.Vector3(HANDLE.out, HANDLE.up, 0).applyQuaternion(this.model.quaternion); }

  follow({ held, turn, grip }: CupMove, hand: THREE.Object3D, dt: number) {
    const at = hand.getWorldPosition(new THREE.Vector3());
    const facing = hand.getWorldQuaternion(new THREE.Quaternion());
    if (held && !this.grip) {
      this.grip = this.handle().add(this.model.position).add(at.clone().multiplyScalar(-1)).applyQuaternion(facing.clone().invert());
    } else if (!held) this.grip = undefined;
    this.model.quaternion.set(...turn);
    const { position } = this.model;
    if (this.grip) {
      this.grip.lerp(new THREE.Vector3(...grip), 1 - Math.exp(-dt * 8)); // settles into her fingers
      position.copy(this.grip).applyQuaternion(facing).add(at).add(this.handle().multiplyScalar(-1));
      position.y = Math.max(position.y, this.home.y);
    } else position.lerp(this.home, 1 - Math.exp(-dt * 12)); // settles into its saucer
    const height = position.y - this.home.y;
    this.shade.material.opacity = 0.5 * Math.max(0, 1 - height / 0.1);
  }
}

/** Blender's z points up and the app's y does. Her eyes tie the two together, because avatars differ in height. */
class PlaceInApp {
  readonly origin: THREE.Vector3;
  readonly table: number;
  constructor(place: Place, eye: THREE.Vector3) {
    this.origin = new THREE.Vector3(eye.x, eye.y - place.eye, eye.z);
    this.table = this.origin.y + place.table;
  }
  point([x, y, z]: [number, number, number]) { return new THREE.Vector3(x, z, -y).add(this.origin); }
}

function shadow(black = 0) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const pen = canvas.getContext("2d")!;
  const fade = pen.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, dark] of [[0, 1], [0.35, 0.72], [0.7, 0.2], [1, 0]]) fade.addColorStop(at, `rgba(${[48, 26, 14].map((n) => Math.round(n * (1 - black)))},${dark})`);
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 64, 64);
  const material = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false, toneMapped: false });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1), material);
  plane.rotation.x = -Math.PI / 2;
  return plane;
}

function steamFrom(at: THREE.Vector3) {
  const height = 0.17;
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { time: { value: 0 } },
    vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      varying vec2 at; uniform float time;
      float random(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = smoothstep(0.0, 1.0, fract(p));
        return mix(mix(random(i), random(i + vec2(1, 0)), f.x), mix(random(i + vec2(0, 1)), random(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float drift = (noise(vec2(at.y * 2.5 - time * 0.35, 3.0)) - 0.5) * at.y * 0.9;
        float x = at.x - 0.5 + drift;
        float wisps = smoothstep(0.42, 0.85, noise(vec2(x * 9.0, at.y * 3.0 - time * 0.55)) * 0.65 + noise(vec2(x * 20.0, at.y * 6.0 - time * 0.9)) * 0.35);
        float shape = exp(-x * x / (0.008 + at.y * 0.035)) * smoothstep(0.0, 0.12, at.y) * pow(1.0 - at.y, 1.4);
        gl_FragColor = vec4(vec3(1.0, 0.98, 0.95), wisps * shape * 0.5);
      }`,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.13, height), material);
  plane.position.copy(at).y += height / 2 - 0.01;
  return plane;
}
