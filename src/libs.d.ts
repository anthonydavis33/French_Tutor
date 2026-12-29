// These libraries ship without types. Only what the app uses is declared.
declare module "@met4citizen/talkinghead" {
  interface Point { x: number; y: number; z: number; clone(): Point }
  interface Thing {
    position: Point; quaternion: Point & { w: number; set(x: number, y: number, z: number, w: number): void };
    worldToLocal(point: Point): Point; getObjectByName(name: string): Thing | undefined }
  export class TalkingHead {
    constructor(node: HTMLElement, options: Record<string, unknown>);
    opt: { update: ((dt: number) => void) | null };
    mtAvatar: Record<string, object | undefined>;
    scene: { environmentIntensity: number };
    showAvatar(avatar: Record<string, unknown>): Promise<void>;
    animMoods: Record<string, { anims: { name: string }[] }>;
    mtRandomized: string[];
    poseName: string;
    poseTemplates: Record<string, { props: Record<string, { x: number; y: number; z: number }> }>;
    setPoseFromTemplate(template: object, ms: number): void;
    camera: Thing;
    armature: Thing;
    objectHead: Thing;
    stop(): void;
  }
}
