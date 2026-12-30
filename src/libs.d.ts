// These libraries ship without types. Only what the app uses is declared.
declare module "@met4citizen/talkinghead" {
  interface Point { x: number; y: number; z: number; clone(): Point }
  interface Turn { x: number; y: number; z: number; w: number; set(x: number, y: number, z: number, w: number): void; clone(): Turn }
  interface Thing {
    position: Point; quaternion: Turn;
    worldToLocal(point: Point): Point; localToWorld(point: Point): Point; getWorldPosition(into: Point): Point; getWorldQuaternion(into: Turn): Turn; getObjectByName(name: string): Thing | undefined }
  export class TalkingHead {
    constructor(node: HTMLElement, options: Record<string, unknown>);
    opt: { update: ((dt: number) => void) | null };
    mtAvatar: Record<string, object | undefined>;
    scene: { environmentIntensity: number };
    cameraClock: number | null;
    controls: { enabled: boolean; update(): void };
    lightDirect: { position: { set(x: number, y: number, z: number): void } };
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

declare module "three" {
  export class Vector3 {
    x: number; y: number; z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this; add(v: Vector3): this; copy(v: Vector3): this; clone(): Vector3; multiplyScalar(n: number): this;
    length(): number; applyMatrix4(m: Matrix4): this; applyQuaternion(q: Quaternion): this; fromBufferAttribute(from: BufferAttribute, i: number): this; lerp(to: Vector3, amount: number): this;
  }
  export class Quaternion { x: number; y: number; z: number; w: number; constructor(); clone(): Quaternion; invert(): this; copy(q: Quaternion): this; set(x: number, y: number, z: number, w: number): this }
  export class Object3D {
    name: string; matrixWorld: Matrix4;
    position: Vector3; scale: { setScalar(n: number): void }; quaternion: Quaternion; renderOrder: number;
    rotation: { x: number; set(x: number, y: number, z: number): void };
    add(...things: Object3D[]): this; traverse(each: (thing: Object3D) => void): void; getObjectByName(name: string): Object3D | undefined;
    localToWorld(point: Vector3): Vector3; getWorldPosition(into: Vector3): Vector3; getWorldQuaternion(into: Quaternion): Quaternion; updateMatrixWorld(force?: boolean): void;
  }
  export class Matrix4 {
    multiplyMatrices(a: Matrix4, b: Matrix4): this; premultiply(m: Matrix4): this; invert(): this;
    makeScale(x: number, y: number, z: number): this; setPosition(at: Vector3): this;
  }
  export class Vector4 { constructor(x: number, y: number, z: number, w: number) }
  export class Box3 { expandByPoint(point: Vector3): this; getCenter(into: Vector3): Vector3; getSize(into: Vector3): Vector3 }
  export interface Shader { uniforms: Record<string, { value: unknown }>; fragmentShader: string }
  export class Bone extends Object3D {}
  export class Skeleton { bones: Bone[]; boneInverses: Matrix4[]; constructor(bones: Bone[], inverses: Matrix4[]) }
  export class BufferAttribute { count: number; constructor(values: Uint16Array | Float32Array, size: number); getComponent(i: number, part: number): number }
  export class BufferGeometry { attributes: Record<string, BufferAttribute>; setAttribute(name: string, values: BufferAttribute): this; computeTangents(): void }
  export class Scene extends Object3D { environment: Texture | null }
  export class PerspectiveCamera extends Object3D { fov: number; matrixWorldInverse: Matrix4; updateProjectionMatrix(): void }
  export class WebGLRenderer { domElement: HTMLCanvasElement }
  export class Texture { mapping: number; dispose(): void }
  export class CanvasTexture extends Texture { constructor(canvas: HTMLCanvasElement) }
  export class Material {
    opacity: number; needsUpdate: boolean; userData: Record<string, unknown>; onBeforeCompile: (shader: Shader) => void;
    constructor(options?: Record<string, unknown>);
  }
  export class MeshBasicMaterial extends Material {}
  export class ShaderMaterial extends Material { uniforms: Record<string, { value: number }> }
  export class DirectionalLight extends Object3D { constructor(color: string, intensity: number) }
  export class PlaneGeometry { constructor(width: number, height: number) }
  export class Mesh<M extends Material = Material> extends Object3D { constructor(shape: PlaneGeometry, material: M); material: M }
  export class SkinnedMesh extends Mesh { isSkinnedMesh?: boolean; morphTargetDictionary?: Record<string, number>; getVertexPosition(i: number, into: Vector3): Vector3; geometry: BufferGeometry; skeleton: Skeleton; bindMatrix: Matrix4; bind(skeleton: Skeleton, matrix: Matrix4): void; onBeforeRender: (renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) => void }
  export class PMREMGenerator { constructor(renderer: WebGLRenderer); fromEquirectangular(map: Texture): { texture: Texture }; dispose(): void }
  export const EquirectangularReflectionMapping: number, CustomBlending: number, OneFactor: number, OneMinusSrcAlphaFactor: number;
}
declare module "three/addons/loaders/GLTFLoader.js" {
  import type { Object3D } from "three";
  export class GLTFLoader { loadAsync(url: string): Promise<{ scene: Object3D }> }
}
declare module "three/addons/loaders/HDRLoader.js" {
  import type { Texture } from "three";
  export class HDRLoader { loadAsync(url: string): Promise<Texture> }
}
