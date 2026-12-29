import * as THREE from "three";

/**
 * A real forearm turns along its whole length, because two bones cross inside it. These skeletons have one forearm bone, so
 * all of the turn would land on the wrist and wring the skin. This adds two joints on the way to the wrist and shares the skin
 * out between them. Returns what turns them: the full angle at the wrist, half of it in the middle.
 */
export function addTwist(root: THREE.Object3D, side: "Left" | "Right"): (angle: number) => void {
  const elbow = root.getObjectByName(`${side}ForeArm`)!;
  const length = root.getObjectByName(`${side}Hand`)!.position.length();
  const [middle, end] = [0.5, 1].map(() => { const joint = new THREE.Bone(); elbow.add(joint); return joint; });
  const shared = new Map<THREE.Skeleton, THREE.Skeleton>();
  root.traverse((part) => {
    if (!(part instanceof THREE.SkinnedMesh)) return;
    const { skeleton, geometry } = part;
    const bone = skeleton.bones.indexOf(elbow as THREE.Bone);
    if (bone < 0) return;
    const inverse = skeleton.boneInverses[bone];
    const first = skeleton.bones.length; // the new joints come after the others
    if (!shared.has(skeleton)) shared.set(skeleton, new THREE.Skeleton([...skeleton.bones, middle, end], [...skeleton.boneInverses, inverse, inverse]));
    shareSkin(geometry, bone, first, new THREE.Matrix4().multiplyMatrices(inverse, part.bindMatrix), length);
    part.bind(shared.get(skeleton)!, part.bindMatrix);
  });
  return (angle) => {
    middle.rotation.set(0, angle / 2, 0);
    end.rotation.set(0, angle, 0);
  };
}

/** Splits the forearm's hold on each point between the elbow, the middle and the wrist, by how far along the point is. */
function shareSkin(geometry: THREE.BufferGeometry, bone: number, first: number, toForearm: THREE.Matrix4, length: number) {
  const { position } = geometry.attributes;
  const point = new THREE.Vector3();
  reskin(geometry, (v, holds) => {
    const forearm = holds.get(bone);
    if (!forearm) return;
    point.fromBufferAttribute(position, v).applyMatrix4(toForearm);
    const share = shares(point.y / length);
    [bone, first, first + 1].forEach((joint, i) => { if (share[i]) holds.set(joint, forearm * share[i]); else holds.delete(joint); });
  });
}

/** Lets `change` edit which joints hold each point, and how strongly. */
export function reskin(geometry: THREE.BufferGeometry, change: (v: number, holds: Map<number, number>) => void) {
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const [joints, weights] = [new Uint16Array(position.count * 4), new Float32Array(position.count * 4)];
  for (let v = 0; v < position.count; v++) {
    const holds = new Map<number, number>();
    for (let k = 0; k < 4; k++) {
      const [joint, weight] = [skinIndex.getComponent(v, k), skinWeight.getComponent(v, k)];
      if (weight) holds.set(joint, (holds.get(joint) ?? 0) + weight);
    }
    change(v, holds);
    const top = [...holds].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((n, [, weight]) => n + weight, 0) || 1;
    top.forEach(([joint, weight], k) => { joints[v * 4 + k] = joint; weights[v * 4 + k] = weight / sum; });
  }
  geometry.setAttribute("skinIndex", new THREE.BufferAttribute(joints, 4));
  geometry.setAttribute("skinWeight", new THREE.BufferAttribute(weights, 4));
}

/** How much the joints at the elbow, the middle and the wrist hold a point, for a point `along` the forearm from 0 to 1. */
export function shares(along: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, (along - 0.08) / 0.84)) * 2;
  return t < 1 ? [1 - t, t, 0] : [0, 2 - t, t - 1];
}
