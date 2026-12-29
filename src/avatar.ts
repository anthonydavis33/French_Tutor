import { TalkingHead } from "@met4citizen/talkinghead";
import type { Object3D } from "three";
import { lightHair } from "./strands";
import type { Player } from "./audio/player";
import { type Arm, conjugate, fingerAngles, fromAngles, type Hand, type Quat, reach, rotate, type Table, times, type Vec } from "./arms";
import { addTwist } from "./forearms";
import { hangHair } from "./hair";
import { ease } from "./lips/lips";
import { type Mood, Motion } from "./motion";
import type { Place } from "./place";
import { furnish, lightUp, type Stage } from "./stage";

/** avatar.local.json is for avatars that must not be committed. It wins over avatar.json when it exists. */
async function avatarConfig(): Promise<Record<string, unknown>> {
  for (const name of ["avatar.local.json", "avatar.json"]) {
    const response = await fetch(`/avatars/${name}`);
    // A missing file can come back as the app's HTML page, so check the type too.
    if (response.ok && response.headers.get("Content-Type")?.includes("json")) return response.json();
  }
  throw new Error("No avatar configuration found");
}

export interface Avatar { /** The student's voice, so that she can react to it. */ hear(pcm: Int16Array): void; close(): void }
const EYE_TURN = 0.65; // radians that a look shape at full strength turns the eye, measured on Camille
const EYE_TURN_UP = 0.45;

/** Loads the configured avatar and moves its mouth with the player's voice. */
export async function createAvatar(element: HTMLElement, player: Player, mood: () => Mood = () => "idle", place?: Place): Promise<Avatar> {
  const config = await avatarConfig();
  const light = Number(config.light ?? 1); // pale skin needs less
  const head = new TalkingHead(element, {
    audioCtx: player.context,
    lipsyncModules: [],
    cameraView: "upper", // from the waist up, so that her hands show
    cameraDistance: 0,
    cameraY: 0.55,
    lightAmbientIntensity: place?.fill ?? 0.3,
    lightDirectColor: place?.key.color ?? 0xfff0e0,
    lightDirectIntensity: (place?.key.intensity ?? 5) * light,
    cameraRotateEnable: false,
    modelPixelRatio: sharpness(element) / window.devicePixelRatio,
    modelFPS: 75, // as fast as a normal screen allows. The default of 30 makes quick lips look jerky
    avatarMute: true,
  });
  head.scene.environmentIntensity = (place?.around ?? 0.55) * light; // the default room washes out skin
  // The library moves the head, eyes and face at random. Only its breathing stays, because motion.ts ties the rest to the talk.
  for (const mood of Object.values(head.animMoods)) mood.anims = mood.anims.filter(({ name }) => name === "breathing");
  head.mtRandomized = ["browInnerUp"]; // may not be empty. Motion sets this one on every picture, so the random value never shows
  head.poseName = "straight";
  if (place) {
    head.lightDirect.position.set(...place.key.from);
    await lightUp(head as unknown as Stage, place);
  }
  await head.showAvatar(config);
  // Even the straight pose holds the head at an angle. Motion adds its own angles, so start from level.
  const { straight } = head.poseTemplates;
  for (const part of ["Neck", "Head"]) straight.props[`${part}.rotation`] = { x: straight.props[`${part}.rotation`].x, y: 0, z: 0 };
  head.setPoseFromTemplate(straight, 0);

  const { move: moveArms, sitAt } = arms(head);
  const motion = new Motion();
  const settle = place && await seat(head, place, (...seat) => motion.sitAt(sitAt(...seat)));
  lightHair(head.armature as unknown as Object3D);
  const swing = hangHair(head.armature as unknown as Object3D);
  let clock = 0;
  const mouth: Record<string, number> = {};
  const set = (name: string, value: number) => {
    const target = head.mtAvatar[name];
    if (target) Object.assign(target, { newvalue: value, needsUpdate: true });
  };
  head.opt.update = (ms) => {
    const dt = ms / 1000;
    const lips = player.mouth();
    for (const [name, value] of Object.entries(lips.mouth)) {
      mouth[name] = ease(mouth[name] ?? 0, value, dt);
      set(name, mouth[name] < 0.001 ? 0 : mouth[name]);
    }
    const { face, gaze, hands } = motion.update(dt, mood(), player.playing ? lips.speech : undefined);
    for (const [name, value] of Object.entries(face)) set(name, value);
    moveArms(hands.left, hands.right);
    swing?.(dt);
    settle?.((clock += dt));
    // Her eyes stay on the camera while her head moves, plus wherever she glances.
    const camera = head.objectHead.worldToLocal(head.camera.position.clone());
    const eye = head.armature.getObjectByName("LeftEye")!.position;
    const x = Math.atan2(camera.x, camera.z) + gaze.x;
    const y = Math.atan2(eye.y - camera.y, camera.z) + gaze.y; // down is positive
    set("eyeLookOutLeft", Math.max(0, x / EYE_TURN));
    set("eyeLookInRight", Math.max(0, x / EYE_TURN));
    set("eyeLookInLeft", Math.max(0, -x / EYE_TURN));
    set("eyeLookOutRight", Math.max(0, -x / EYE_TURN));
    set("eyesLookDown", Math.max(0, y / EYE_TURN));
    set("eyesLookUp", Math.max(0, -y / EYE_TURN_UP));
  };
  if (import.meta.env.DEV) Object.assign(window, { head });

  // The first pictures are slow, because the graphics card has to prepare everything. Get them done before she is shown.
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);

  return {
    hear: (pcm) => motion.hear(pcm),
    close() {
      head.stop();
      element.replaceChildren();
    },
  };
}

/** Draws at double size for sharp edges, but no more than about 6 million pixels, so that large screens stay smooth. */
const sharpness = ({ clientWidth, clientHeight }: HTMLElement) => Math.max(1, Math.min(2, Math.sqrt(6e6 / (clientWidth * clientHeight || 1))));

/** Puts her on a chair in a place. She really stands, but the table hides that. */
async function seat(head: TalkingHead, place: Place, sitAt: (table: Table, shoulders: Vec) => void) {
  const { scene, camera } = head as unknown as Stage;
  scene.updateMatrixWorld(true);
  const part = (name: string) => scene.getObjectByName(name)!;
  const at = (name: string) => part(name).getWorldPosition(camera.position.clone());
  const eye = at("LeftEye").add(at("RightEye")).multiplyScalar(0.5);
  eye.z = (at("LeftArm").z + at("RightArm").z) / 2 + 0.085; // shoulders sit in the same spot whatever the shape of the face
  head.cameraClock = null; // the place has its own camera
  head.controls.enabled = false;
  head.controls.update = () => {};
  const shoulders = at("LeftArm").add(at("RightArm")).multiplyScalar(0.5);
  sitAt({ height: eye.y - place.eye + place.table - shoulders.y, edge: eye.z + place.tableEdge - shoulders.z, radius: place.tableRadius }, [shoulders.x, shoulders.y, shoulders.z]);
  return furnish(head as unknown as Stage, place, { eye, hands: [part("LeftHandMiddle1"), part("RightHandMiddle1")] });
}

/** Prepares her arms. The result places both hands, and has to run on every picture because the library resets the pose. */
function arms(head: TalkingHead): { move(left: Hand, right: Hand): void; /** Keeps her arms clear of a table. Returns its height in the units of the hand shapes. */ sitAt(table: Table, shoulders: Vec): number } {
  const bone = (name: string) => head.armature.getObjectByName(name)!;
  const vec = ({ x, y, z }: { x: number; y: number; z: number }): Vec => [x, y, z];
  const length = (name: string) => Math.hypot(...vec(bone(name).position));
  const sides = ([["Left", 1], ["Right", -1]] as const).map(([name, side]) => ({
    name, side, upper: length(`${name}ForeArm`), fore: length(`${name}Hand`),
  }));
  const set = (name: string, q: Quat) => bone(name).quaternion.set(...q);
  const twist = sides.map(({ name }) => addTwist(head.armature as unknown as Object3D, name));
  const midpoint = (a: Vec, b: Vec) => a.map((n, i) => (n + b[i]) / 2) as Vec;
  let table: Table | undefined;
  let seat: Vec | undefined; // between her shoulders, at the moment she sat down
  const sitAt = (at: Table, shoulders: Vec) => { table = at; seat = shoulders; return (at.height * 0.5) / (sides[0].upper + sides[0].fore); };
  const move = (...hands: [Hand, Hand]) => {
    const roots = sides.map(({ name }) => {
      const shoulder = bone(`${name}Shoulder`);
      if (table) { // hands belong to the room, so they stay where they lie while she breathes and leans
        const { x, y, z, w } = shoulder.getWorldQuaternion(shoulder.quaternion.clone());
        return { turn: [x, y, z, w] as Quat, at: vec(bone(`${name}Arm`).getWorldPosition(shoulder.position.clone())) };
      }
      const { position, quaternion: { x, y, z, w } } = shoulder;
      const turn: Quat = [x, y, z, w];
      const [a, b] = [vec(position), rotate(turn, vec(bone(`${name}Arm`).position))];
      return { turn, at: a.map((n, i) => n + b[i]) as Vec };
    });
    const middle = seat ?? midpoint(roots[0].at, roots[1].at);
    sides.forEach(({ name, side, upper, fore }, i) => {
      const arm: Arm = { side, upper, fore, shoulder: roots[i].at.map((n, k) => n - middle[k]) as Vec };
      const pose = reach(arm, hands[i], table);
      twist[i](pose.twist);
      set(`${name}Arm`, times(conjugate(roots[i].turn), pose.arm));
      set(`${name}ForeArm`, times(conjugate(pose.arm), pose.foreArm));
      set(`${name}Hand`, times(conjugate(pose.foreArm), pose.hand));
      for (const [joint, angles] of Object.entries(fingerAngles(side, hands[i]))) set(`${name}Hand${joint}`, fromAngles(angles));
    });
  };
  return { move, sitAt };
}
