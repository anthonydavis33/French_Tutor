import { HeadAudio } from "@met4citizen/headaudio/dist/headaudio.min.mjs";
import modelUrl from "@met4citizen/headaudio/dist/model-en-mixed.bin?url&no-inline";
import workletUrl from "@met4citizen/headaudio/dist/headworklet.min.mjs?url&no-inline";
import { TalkingHead } from "@met4citizen/talkinghead";
import type { Player } from "./audio/player";

const LIP_SYNC_HEAD_START_S = 0.08; // HeadAudio needs 50 to 100 ms

/** Loads the avatar named in avatar.json and drives its mouth from the player's audio. */
export async function createAvatar(element: HTMLElement, player: Player): Promise<{ close(): void }> {
  const config = await (await fetch("/avatars/avatar.json")).json();
  const head = new TalkingHead(element, {
    audioCtx: player.context,
    lipsyncModules: [],
    cameraView: "head",
    cameraDistance: 0.35,
    avatarIdleEyeContact: 0.7,
    avatarSpeakingEyeContact: 0.9,
    avatarIdleHeadMove: 0.3,
    avatarSpeakingHeadMove: 0.4,
    lightAmbientIntensity: 1.2,
    lightDirectIntensity: 8,
    cameraRotateEnable: false,
    modelPixelRatio: Math.min(1, 2 / window.devicePixelRatio), // phones report 3 or more
    avatarMute: true,
  });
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
