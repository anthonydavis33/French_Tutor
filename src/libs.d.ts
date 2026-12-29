// These libraries ship without types. Only what the app uses is declared.
declare module "@met4citizen/talkinghead" {
  export class TalkingHead {
    constructor(node: HTMLElement, options: Record<string, unknown>);
    opt: { update: ((dt: number) => void) | null };
    mtAvatar: Record<string, object | undefined>;
    scene: { environmentIntensity: number };
    showAvatar(avatar: Record<string, unknown>): Promise<void>;
    lookAtCamera(ms: number): void;
    stop(): void;
  }
}
declare module "@met4citizen/headaudio/dist/headaudio.min.mjs" {
  export class HeadAudio extends AudioWorkletNode {
    constructor(context: AudioContext, options: Record<string, unknown>);
    loadModel(url: string): Promise<void>;
    update(dt: number): void;
    start(): void;
    stop(): void;
    onvalue: ((key: string, value: number) => void) | null;
    onstarted: (() => void) | null;
  }
}
