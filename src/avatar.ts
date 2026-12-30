import { TalkingHead } from "@met4citizen/talkinghead";
import type { Object3D, SkinnedMesh, Vector3 } from "three";
import { lightHair } from "./strands";
import type { Player } from "./audio/player";
import { type Arm, conjugate, crook, drop, fingerAngles, fromAngles, type Hand, type Quat, reach, rotate, type Table, times, type Vec } from "./arms";
import { addTwist } from "./forearms";
import { hangHair } from "./hair";
import { ease } from "./lips/lips";
import { type Mood, Motion, type Verdict } from "./motion";
import type { Place } from "./place";
import { outermost, palmGap, settle as layDown, type Skin } from "./touch";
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

export interface Avatar { /** The student's voice, so that she can react to it. */ hear(pcm: Int16Array): void; /** Shows on her face how an answer went. */ react(verdict: Verdict): void; close(): void }
const EYE_TURN = 0.65; // radians that a look shape at full strength turns the eye, measured on Camille
const EYE_TURN_UP = 0.45;
const SHRUG = 0.05; // radians that a full breath lifts her shoulders
const LIPS = 0.068; // metres from her eyes down to where her lips meet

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
  // The library moves the head, eyes and face at random. None of that stays, because motion.ts ties it to the talk.
  for (const mood of Object.values(head.animMoods)) mood.anims = [];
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
  let lips: (() => Vec) | undefined; // for the cup
  const settle = place && await seat(head, place, (table, shoulders, eye) => {
    const { height, size, seen } = sitAt(table, shoulders);
    if (!place.cup) return motion.sitAt(height);
    const [x, y, z] = place.cup.at;
    const side = x > 0 ? "left" : "right";
    const at = ([x, y, z]: Vec) => Object.assign(head.camera.position.clone(), { x, y, z });
    const outwards = ([x, y, z]: Vec): Vec => [side === "left" ? x : -x, y, z];
    const face = head.armature.getObjectByName("Head")!;
    const mouth = face.worldToLocal(at(lipsOf(head, eye)));
    lips = () => { const { x, y, z } = face.localToWorld(mouth.clone()); return outwards(seen([x, y, z])); };
    motion.sitAt(height, {
      side, handle: side === "left" ? place.cup.handle : Math.PI - place.cup.handle,
      home: outwards(seen([eye[0] + x, eye[1] - place.eye + z, eye[2] - y])), mouth: lips(), size, crook: crookOf(head, side === "left" ? "Left" : "Right"),
    });
  });
  const cupHand = head.armature.getObjectByName(place?.cup && place.cup.at[0] < 0 ? "RightHand" : "LeftHand")! as unknown as Object3D;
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
    const voice = player.mouth();
    for (const [name, value] of Object.entries(voice.mouth)) {
      mouth[name] = ease(mouth[name] ?? 0, value, dt);
      set(name, mouth[name] < 0.001 ? 0 : mouth[name]);
    }
    if (lips) motion.mouthAt(lips());
    const { face, gaze, hands, breath, cup } = motion.update(dt, mood(), player.playing ? voice.speech : undefined);
    for (const [name, value] of Object.entries(face)) set(name, value + (mouth[name] ?? 0));
    set("chestInhale", breath);
    moveArms(hands.left, hands.right, breath);
    swing?.(dt);
    settle?.((clock += dt), dt, cup && { ...cup, hand: cupHand });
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
  if (import.meta.env.DEV) Object.assign(window, { head, motion });

  // The first pictures are slow, because the graphics card has to prepare everything. Get them done before she is shown.
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);

  return {
    hear: (pcm) => motion.hear(pcm),
    react: (verdict) => motion.react(verdict),
    close() {
      head.stop();
      element.replaceChildren();
    },
  };
}

/** Draws at double size for sharp edges, but no more than about 6 million pixels, so that large screens stay smooth. */
const sharpness = ({ clientWidth, clientHeight }: HTMLElement) => Math.max(1, Math.min(2, Math.sqrt(6e6 / (clientWidth * clientHeight || 1))));

/** Puts her on a chair in a place. She really stands, but the table hides that. */
async function seat(head: TalkingHead, place: Place, sitAt: (table: Table, shoulders: Vec, eye: Vec) => void) {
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
  sitAt({ height: eye.y - place.eye + place.table - shoulders.y, edge: eye.z + place.tableEdge - shoulders.z, radius: place.tableRadius }, [shoulders.x, shoulders.y, shoulders.z], [eye.x, eye.y, eye.z]);
  return furnish(head as unknown as Stage, place, { eye, hands: ["Left", "Right"].map((name) => ({ palm: part(`${name}HandMiddle1`), tips: FINGERS.map((finger) => part(`${name}Hand${finger}3`)) })) });
}

/** The front of her lips. Faces differ, so it is measured on the skin. */
function lipsOf(head: TalkingHead, eye: Vec): Vec {
  const at: Vec = [eye[0], eye[1] - LIPS, -Infinity];
  const spot = head.camera.position.clone() as Vector3;
  (head.armature as unknown as Object3D).traverse((thing) => {
    const mesh = thing as SkinnedMesh;
    if (!mesh.isSkinnedMesh || mesh.morphTargetDictionary?.mouthPucker === undefined) return;
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      const { x, y, z } = mesh.localToWorld(mesh.getVertexPosition(i, spot));
      if (Math.abs(x - at[0]) < 0.008 && Math.abs(y - at[1]) < 0.007 && z > at[2]) at[2] = z;
    }
  });
  return Number.isFinite(at[2]) ? at : [at[0], at[1], eye[2] + 0.04];
}

const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"];
/** The skin of both hands, as each bone sees it. */
function skinOf(head: TalkingHead): Skin[] {
  const root = head.armature as unknown as Object3D;
  const bone = (name: string) => root.getObjectByName(name)!;
  const spot = head.camera.position.clone() as Vector3;
  const seenFrom = (from: Object3D, { x: a, y: b, z: c }: Vector3): Vec => {
    const { x, y, z, w } = from.getWorldQuaternion(from.quaternion.clone());
    const o = from.getWorldPosition(from.position.clone());
    return rotate([-x, -y, -z, w], [a - o.x, b - o.y, c - o.z]);
  };
  const found = new Map<string, Vec[]>();
  for (const side of ["Left", "Right"]) for (const part of ["", ...FINGERS.flatMap((finger) => [1, 2, 3].map((n) => finger + n))]) found.set(`${side}Hand${part}`, []);
  root.traverse((thing) => {
    const mesh = thing as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    for (let i = 0; i < skinIndex.count; i++) {
      let most = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, most)) most = k;
      const owner = mesh.skeleton.bones[skinIndex.getComponent(i, most)];
      found.get(owner.name)?.push(seenFrom(owner, mesh.localToWorld(mesh.getVertexPosition(i, spot))));
    }
  });
  return ["Left", "Right"].map((side) => {
    const skin = (part: string) => outermost(found.get(`${side}Hand${part}`)!);
    return { palm: skin(""), fingers: FINGERS.map((name) => {
      const joints = ["", `${name}1`, `${name}2`, `${name}3`].map((part) => bone(`${side}Hand${part}`));
      // The first part of a finger, and most of all the base of the thumb, belongs to the palm. It must not stop the tip.
      const step = (n: number) => seenFrom(joints[n], joints[n + 1].getWorldPosition(spot));
      return { name, bones: [step(0), step(1), step(2)], skin: [[], skin(`${name}2`), skin(`${name}3`)] };
    }) };
  });
}

/** Where a handle lies in her hand. Outwards is to the side of her little finger, for both hands. */
function crookOf(head: TalkingHead, name: "Left" | "Right"): Vec {
  const [knuckle, next] = [1, 2].map((i) => head.armature.getObjectByName(`${name}HandIndex${i}`)!.position);
  return crook([name === "Left" ? knuckle.x : -knuckle.x, knuckle.y, knuckle.z], next.y);
}

/** Prepares her arms. The result places both hands, and has to run on every picture because the library resets the pose. */
function arms(head: TalkingHead): { move(left: Hand, right: Hand, breath: number): void; /** Keeps her arms clear of a table. Returns its height in the units of the hand shapes, and how to turn places into them. */ sitAt(table: Table, shoulders: Vec): { height: number; /** Metres in one of those units. */ size: number; seen(at: Vec): Vec } } {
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
  let skin: Skin[] | undefined;
  let seat: Vec | undefined; // between her shoulders, at the moment she sat down
  const sitAt = (at: Table, shoulders: Vec) => {
    table = at;
    skin = skinOf(head);
    if (skin.some(({ palm }) => !palm.length)) skin = undefined; // an avatar without separate hands
    seat = shoulders;
    const size = (sides[0].upper + sides[0].fore) / 0.5;
    return { height: at.height / size, size, seen: (place: Vec) => place.map((n, i) => (n - shoulders[i]) / size) as Vec };
  };
  const move = (left: Hand, right: Hand, breath: number) => {
    const hands = [left, right];
    const roots = sides.map(({ name, side }) => {
      const shoulder = bone(`${name}Shoulder`);
      const rest = shoulder.quaternion;
      set(`${name}Shoulder`, times(fromAngles([0, 0, side * SHRUG * breath]), [rest.x, rest.y, rest.z, rest.w])); // shoulders rise with a breath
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
      let pose = reach(arm, hands[i], table);
      const fingers = fingerAngles(side, hands[i]);
      const { lay = 0 } = hands[i];
      if (table && skin && lay > 0.01) {
        const size = (upper + fore) / 0.5;
        const { at: [x, y, z] } = hands[i];
        const lifted = Math.max(0, y * size - table.height - drop(hands[i]) * size); // when she moves her hands
        const down = (by: number) => { pose = reach(arm, { ...hands[i], at: [x, y - by / size, z] }, table); };
        let by = 0;
        const under = table.height + lifted; // fingers keep their bend while the hand lifts, instead of clinging to the table
        for (let n = 0; n < 4; n++) { by += palmGap(skin[i], pose.wrist, pose.hand, under); down(by); }
        for (const finger of skin[i].fingers) {
          const joints = [1, 2, 3].map((n) => finger.name + n);
          layDown(finger, pose.wrist, pose.hand, joints.map((joint) => fingers[joint]), under, lay ** 2).forEach((angles, n) => { fingers[joints[n]] = angles; });
        }
        if (lay < 1) down(by * lay);
      }
      twist[i](pose.twist);
      set(`${name}Arm`, times(conjugate(roots[i].turn), pose.arm));
      set(`${name}ForeArm`, times(conjugate(pose.arm), pose.foreArm));
      set(`${name}Hand`, times(conjugate(pose.foreArm), pose.hand));
      for (const [joint, angles] of Object.entries(fingers)) set(`${name}Hand${joint}`, fromAngles(angles));
    });
  };
  return { move, sitAt };
}
