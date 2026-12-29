import * as THREE from "three";
import type { Vec } from "./arms";
import { reskin } from "./forearms";
import { fromTo, Locks } from "./locks";

const LOCKS = 14, JOINTS = 3;

/**
 * Lets long hair swing. Most avatars have their hair fixed to the head bone. This hangs the part below her eyes on locks of
 * three joints each. Returns what moves them, or nothing when her hair is too short to swing.
 */
export function hangHair(root: THREE.Object3D): ((dt: number) => void) | undefined {
  const head = root.getObjectByName("Head"), eye = root.getObjectByName("LeftEye");
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((part) => { if (part instanceof THREE.SkinnedMesh && /hair/i.test(part.name)) meshes.push(part); });
  if (!head || !eye || !meshes.length) return;

  // All points of the hair, as seen from the head.
  const found = meshes.map((mesh) => {
    const bone = mesh.skeleton.bones.indexOf(head as THREE.Bone);
    if (bone < 0) return { mesh, bone, points: [] };
    const toHead = new THREE.Matrix4().multiplyMatrices(mesh.skeleton.boneInverses[bone], mesh.bindMatrix);
    const { position } = mesh.geometry.attributes;
    const points = Array.from({ length: position.count }, (_, v): Vec => {
      const { x, y, z } = new THREE.Vector3().fromBufferAttribute(position, v).applyMatrix4(toHead);
      return [x, y, z];
    });
    return { mesh, bone, points };
  }).filter(({ points }) => points.length);
  const all = found.flatMap(({ points }) => points);
  const top = eye.position.y;
  const heights = all.map(([, y]) => y).sort((a, b) => a - b);
  const bottom = heights[Math.floor(heights.length * 0.01)];
  if (!(top - bottom > 0.06)) return;

  /** Which lock and joint hold a point: whole numbers are the locks and joints themselves. */
  const place = ([x, y, z]: Vec) => ({
    around: ((Math.atan2(x, z) / (2 * Math.PI) + 1) % 1) * LOCKS,
    down: Math.min(1, Math.max(0, (top - y) / (top - bottom))) * JOINTS,
  });
  const sums = Array.from({ length: LOCKS }, () => Array.from({ length: JOINTS + 1 }, () => ({ out: 0, n: 0 })));
  for (const point of all) {
    const { around, down } = place(point);
    const sum = sums[Math.round(around) % LOCKS][Math.round(down)];
    sum.out += Math.hypot(point[0], point[2]);
    sum.n++;
  }
  const rest = sums.map((lock, i) => lock.map((sum, k): Vec => {
    const angle = (i / LOCKS) * 2 * Math.PI;
    const out = sum.n ? sum.out / sum.n : 0.1; // no hair here, such as in front of her face
    return [Math.sin(angle) * out, top - ((top - bottom) * k) / JOINTS, Math.cos(angle) * out];
  }));

  const bones = rest.map(() => Array.from({ length: JOINTS }, () => { const bone = new THREE.Bone(); head.add(bone); return bone; }));
  for (const { mesh, bone, points } of found) {
    const { skeleton } = mesh;
    const first = skeleton.bones.length;
    const added = bones.flat();
    reskin(mesh.geometry, (v, holds) => {
      const hold = holds.get(bone);
      if (!hold) return;
      const { around, down } = place(points[v]);
      const [lock, joint] = [Math.floor(around), Math.min(JOINTS - 1, Math.floor(down))];
      const [side, low] = [around - lock, down - joint];
      holds.delete(bone);
      for (const [l, a] of [[lock % LOCKS, 1 - side], [(lock + 1) % LOCKS, side]]) for (const [j, b] of [[joint, 1 - low], [joint + 1, low]]) {
        const to = j === 0 ? bone : first + l * JOINTS + j - 1; // joint 0 is fixed to the head
        if (a * b > 0) holds.set(to, (holds.get(to) ?? 0) + hold * a * b);
      }
    });
    mesh.bind(new THREE.Skeleton([...skeleton.bones, ...added], [...skeleton.boneInverses, ...added.map(() => skeleton.boneInverses[bone])]), mesh.bindMatrix);
  }

  const locks = new Locks(rest);
  const [at, turn, pivot] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
  return (dt) => {
    head.getWorldPosition(at);
    head.getWorldQuaternion(turn);
    locks.update(dt, { at: [at.x, at.y, at.z], turn: [turn.x, turn.y, turn.z, turn.w] }).forEach((points, i) => {
      for (let k = 1; k <= JOINTS; k++) {
        const [was, is] = [rest[i], points].map((lock) => lock[k].map((n, axis) => n - lock[k - 1][axis]) as Vec);
        const bone = bones[i][k - 1];
        bone.quaternion.set(...fromTo(was, is));
        // Turns around its joint, so that hair at the joint goes exactly where the joint goes.
        pivot.set(...rest[i][k]).applyQuaternion(bone.quaternion);
        bone.position.set(points[k][0] - pivot.x, points[k][1] - pivot.y, points[k][2] - pivot.z);
      }
    });
  };
}
