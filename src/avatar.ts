import { HeadAudio } from "@met4citizen/headaudio/dist/headaudio.min.mjs";
import modelUrl from "@met4citizen/headaudio/dist/model-en-mixed.bin?url&no-inline";
import workletUrl from "@met4citizen/headaudio/dist/headworklet.min.mjs?url&no-inline";
import { TalkingHead } from "@met4citizen/talkinghead";
import type { Player } from "./audio/player";

const LIP_SYNC_HEAD_START_S = 0.08; // HeadAudio needs 50 to 100 ms

/** avatar.local.json is for avatars that must not be committed. It wins over avatar.json when it exists. */
async function avatarConfig(): Promise<Record<string, unknown>> {
  for (const name of ["avatar.local.json", "avatar.json"]) {
    const response = await fetch(`/avatars/${name}`);
    // A missing file can come back as the app's HTML page, so check the type too.
    if (response.ok && response.headers.get("Content-Type")?.includes("json")) return response.json();
  }
  throw new Error("No avatar configuration found");
}

/** Loads the configured avatar and drives its mouth from the player's audio. */
export async function createAvatar(element: HTMLElement, player: Player): Promise<{ close(): void }> {
  const config = await avatarConfig();
  const head = new TalkingHead(element, {
    audioCtx: player.context,
    lipsyncModules: [],
    cameraView: "head",
    cameraDistance: 0.35,
    avatarIdleEyeContact: 0.7,
    avatarSpeakingEyeContact: 0.9,
    avatarIdleHeadMove: 0.3,
    avatarSpeakingHeadMove: 0.4,
    lightAmbientIntensity: 0.3,
    lightDirectColor: 0xfff0e0,
    lightDirectIntensity: 5,
    cameraRotateEnable: false,
    modelPixelRatio: 2 / window.devicePixelRatio, // always 2x: sharper on a PC, capped on phones
    avatarMute: true,
  });
  head.scene.environmentIntensity = 0.55; // the default washes out skin
  await head.showAvatar(config);

  await player.context.audioWorklet.addModule(workletUrl);
  const lips = new HeadAudio(player.context, { visemeMinMs: 120 });
  await lips.loadModel(modelUrl);
  player.speech.connect(lips);
  player.setHeadStart(LIP_SYNC_HEAD_START_S);
  lips.onvalue = (key: string, value: number) => {
    const target = head.mtAvatar[key];
    if (target) Object.assign(target, { newvalue: value, needsUpdate: true });
  };
  lips.onstarted = () => head.lookAtCamera(500);
  head.opt.update = lips.update.bind(lips);
  lips.start();
  if (import.meta.env.DEV) Object.assign(window, { head });

  return {
    close() {
      lips.stop();
      head.stop();
      element.replaceChildren();
    },
  };
}
