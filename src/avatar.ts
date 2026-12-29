import { TalkingHead } from "@met4citizen/talkinghead";
import type { Player } from "./audio/player";
import { type Arm, conjugate, fingerAngles, fromAngles, type Hand, type Quat, reach, rotate, times, type Vec } from "./arms";
import { ease } from "./lips/lips";
import { type Mood, Motion } from "./motion";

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
export async function createAvatar(element: HTMLElement, player: Player, mood: () => Mood = () => "idle"): Promise<Avatar> {
  const config = await avatarConfig();
  const head = new TalkingHead(element, {
    audioCtx: player.context,
    lipsyncModules: [],
    cameraView: "upper", // from the waist up, so that her hands show
    cameraDistance: 0,
    cameraY: 0.55,
    lightAmbientIntensity: 0.3,
    lightDirectColor: 0xfff0e0,
    lightDirectIntensity: 5,
    cameraRotateEnable: false,
    modelPixelRatio: 2 / window.devicePixelRatio, // always 2x: sharper on a PC, capped on phones
    modelFPS: 75, // as fast as a normal screen allows. The default of 30 makes quick lips look jerky
    avatarMute: true,
  });
  head.scene.environmentIntensity = 0.55; // the default washes out skin
  // The library moves the head, eyes and face at random. Only its breathing stays, because motion.ts ties the rest to the talk.
  for (const mood of Object.values(head.animMoods)) mood.anims = mood.anims.filter(({ name }) => name === "breathing");
  head.mtRandomized = ["browInnerUp"]; // may not be empty. Motion sets this one on every picture, so the random value never shows
  head.poseName = "straight";
  await head.showAvatar(config);
  // Even the straight pose holds the head at an angle. Motion adds its own angles, so start from level.
  const { straight } = head.poseTemplates;
  for (const part of ["Neck", "Head"]) straight.props[`${part}.rotation`] = { x: straight.props[`${part}.rotation`].x, y: 0, z: 0 };
  head.setPoseFromTemplate(straight, 0);

  const moveArms = arms(head);
  const motion = new Motion();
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

  return {
    hear: (pcm) => motion.hear(pcm),
    close() {
      head.stop();
      element.replaceChildren();
    },
  };
}

/** Prepares her arms. The result places both hands, and has to run on every picture because the library resets the pose. */
function arms(head: TalkingHead): (left: Hand, right: Hand) => void {
  const bone = (name: string) => head.armature.getObjectByName(name)!;
  const vec = ({ x, y, z }: { x: number; y: number; z: number }): Vec => [x, y, z];
  const length = (name: string) => Math.hypot(...vec(bone(name).position));
  const sides = ([["Left", 1], ["Right", -1]] as const).map(([name, side]) => ({
    name, side, upper: length(`${name}ForeArm`), fore: length(`${name}Hand`),
  }));
  const set = (name: string, q: Quat) => bone(name).quaternion.set(...q);
  return (...hands) => {
    const roots = sides.map(({ name }) => {
      const { position, quaternion: { x, y, z, w } } = bone(`${name}Shoulder`);
      const turn: Quat = [x, y, z, w];
      const [a, b] = [vec(position), rotate(turn, vec(bone(`${name}Arm`).position))];
      return { turn, at: a.map((n, i) => n + b[i]) as Vec };
    });
    const middle = roots[0].at.map((n, i) => (n + roots[1].at[i]) / 2);
    sides.forEach(({ name, side, upper, fore }, i) => {
      const arm: Arm = { side, upper, fore, shoulder: roots[i].at.map((n, k) => n - middle[k]) as Vec };
      const pose = reach(arm, hands[i]);
      set(`${name}Arm`, times(conjugate(roots[i].turn), pose.arm));
      set(`${name}ForeArm`, times(conjugate(pose.arm), pose.foreArm));
      set(`${name}Hand`, times(conjugate(pose.foreArm), pose.hand));
      for (const [joint, angles] of Object.entries(fingerAngles(side, hands[i]))) set(`${name}Hand${joint}`, fromAngles(angles));
    });
  };
}
