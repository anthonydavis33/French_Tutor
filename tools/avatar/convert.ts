import type { Accessor, Document, Node, Primitive } from "@gltf-transform/core";
import { KHRMaterialsSpecular } from "@gltf-transform/extensions";
import {
  apply, compose, conjugate, invert, length, multiply, multiplyQuat, normalize, position, rotationBetween, rotationOf, sub,
  identity, type Mat4, type Quat, type Vec3,
} from "./math.ts";
import { ARKIT, BONES, helperBone, LIMB, METAHUMAN_VISEMES, PARENT, shapeName, targetBone, VISEMES, type Rig } from "./rig.ts";

const MIN_MOVE = 1e-5; // metres. Face shapes that move nothing further than this are dropped.
const TONGUE_DROP: Vec3 = [0, -0.012, -0.006]; // metres when the jaw is fully open

const TONGUE = ["tongueTip", "tongueTeeth", "tongueBack"];

type Floats = Float32Array<ArrayBuffer>;

function read(accessor: Accessor): Floats {
  const size = accessor.getElementSize();
  const out = new Float32Array(accessor.getCount() * size);
  const element: number[] = [];
  for (let i = 0; i < accessor.getCount(); i++) out.set(accessor.getElement(i, element), i * size);
  return out;
}

interface Part { node: Node; primitive: Primitive; names: string[]; vertices: Mat4[]; joints: Uint16Array<ArrayBuffer>; weights: Floats; tongue?: Floats }

/**
 * Rebuilds an avatar on the one skeleton that TalkingHead can animate. It accepts Mixamo or Unreal bone names, several
 * skeletons in one file, any unit or facing direction, and meshes that are not attached to a bone, such as hair cards.
 * Returns notes about anything it had to guess.
 */
export function convert(document: Document, reference: Rig): string[] {
  const root = document.getRoot();
  const notes: string[] = [];
  const nodes = root.listNodes();

  // ---- Where are the bones?
  const joints = new Set(root.listSkins().flatMap((skin) => skin.listJoints()));
  const visemes = [...joints].some((joint) => /^FACIAL_/.test(joint.getName())) ? METAHUMAN_VISEMES : VISEMES;
  if (!joints.size) throw new Error("This file has no skeleton.");
  const parents = new Map<Node, Node>();
  for (const node of nodes) for (const child of node.listChildren()) parents.set(child, node);
  const owner = (node: Node | undefined): string | undefined => {
    for (let n = node; n; n = parents.get(n)) { const bone = targetBone(n.getName()); if (bone) return bone; }
    return undefined;
  };
  const rest = new Map<string, Vec3>();
  // The skeleton with the most known bones is the body, so its positions win over the face's copy.
  const known = (list: Node[]) => list.filter((j) => targetBone(j.getName())).length;
  for (const skin of [...root.listSkins()].sort((a, b) => known(b.listJoints()) - known(a.listJoints()))) {
    for (const joint of skin.listJoints()) {
      const bone = targetBone(joint.getName());
      if (bone && !rest.has(bone)) rest.set(bone, position(joint.getWorldMatrix() as Mat4));
    }
  }
  const missing = BONES.filter((bone) => !rest.has(bone) && !bone.endsWith("Eye"));
  if (missing.length) throw new Error(`Bones not found: ${missing.join(", ")}. Is this a full body with fingers?`);

  // ---- Metres, facing +Z, standing at the origin
  const height = rest.get("Head")![1] - Math.min(rest.get("LeftToeBase")![1], rest.get("RightToeBase")![1]);
  if (height <= 0) throw new Error("The head is not above the feet. Export the model with Y up.");
  const scale = 10 ** -Math.round(Math.log10(height / 1.5));
  if (scale !== 1) notes.push(`Scaled by ${scale} to get metres.`);
  const toes = normalize(["Left", "Right"].reduce<Vec3>((sum, side) => {
    const d = sub(rest.get(`${side}ToeBase`)!, rest.get(`${side}Foot`)!);
    return [sum[0] + d[0], 0, sum[2] + d[2]];
  }, [0, 0, 0]));
  let yaw = -Math.atan2(toes[0], toes[2]);
  yaw = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2); // models face along an axis, so feet turned out do not matter
  if (Math.abs(yaw) > 0.01) notes.push(`Turned by ${Math.round((yaw * 180) / Math.PI)} degrees to face forwards.`);
  const [c, s] = [Math.cos(yaw) * scale, Math.sin(yaw) * scale];
  const place: Mat4 = [c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, 0, 0, 0, 1];

  const strays = new Map<string, string>();
  const nearest = (joint: Node) => {
    const from = position(joint.getWorldMatrix() as Mat4);
    const bone = [...rest].sort((a, b) => length(sub(a[1], from)) - length(sub(b[1], from)))[0][0];
    strays.set(joint.getName(), bone);
    return bone;
  };

  // ---- Freeze every mesh in its rest pose
  const parts: Part[] = [];
  let floor = Infinity;
  for (const node of nodes) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const skin = node.getSkin();
    const world = node.getWorldMatrix() as Mat4;
    const jointMatrices = skin?.listJoints().map((joint, i) => {
      const inverse = skin.getInverseBindMatrices()?.getElement(i, []) ?? identity();
      return multiply(joint.getWorldMatrix() as Mat4, inverse);
    });
    const jointBones = skin?.listJoints().map((joint) => owner(joint) ?? helperBone(joint.getName()) ?? nearest(joint));
    const targetNames = (mesh.getExtras().targetNames as string[] | undefined) ?? [];
    for (const primitive of mesh.listPrimitives()) {
      const at = primitive.getAttribute("POSITION");
      const material = primitive.getMaterial();
      if (!at || (material?.getAlphaMode() !== "OPAQUE" && material?.getBaseColorFactor()[3] === 0)) continue; // invisible
      const count = at.getCount();
      const vertices: Mat4[] = new Array(count);
      const outJoints = new Uint16Array(count * 4);
      const outWeights = new Float32Array(count * 4);
      const sets = [0, 1, 2, 3].filter((n) => primitive.getAttribute(`JOINTS_${n}`) && primitive.getAttribute(`WEIGHTS_${n}`))
        .map((n) => [read(primitive.getAttribute(`JOINTS_${n}`)!), read(primitive.getAttribute(`WEIGHTS_${n}`)!)]);
      const loose = !jointMatrices || !sets.length;
      const isTongue = skin?.listJoints().map((joint) => /^FACIAL_.*Tongue/.test(joint.getName())) ?? [];
      const ownTongue = /tongue/i.test(`${node.getName()} ${material?.getName()}`);
      const tongue = ownTongue ? new Float32Array(count).fill(1) : isTongue.includes(true) ? new Float32Array(count) : undefined;
      let looseBone = "";
      if (loose) {
        looseBone = owner(node) ?? "Head";
        notes.push(`"${node.getName() || mesh.getName()}" was not attached to a bone, so it now follows ${looseBone}.`);
      }
      for (let v = 0; v < count; v++) {
        const byBone = new Map<string, number>();
        let matrix: Mat4 = new Array(16).fill(0);
        let total = 0;
        if (loose) { matrix = world; byBone.set(looseBone, 1); total = 1; } else {
          for (const [j, w] of sets) for (let k = v * 4; k < v * 4 + 4; k++) {
            if (!w[k]) continue;
            total += w[k];
            if (tongue && !ownTongue && isTongue[j[k]]) tongue[v] += w[k];
            const bone = jointBones![j[k]];
            byBone.set(bone, (byBone.get(bone) ?? 0) + w[k]);
            for (let n = 0; n < 16; n++) matrix[n] += w[k] * jointMatrices![j[k]][n];
          }
          if (!total) { matrix = world; byBone.set("Head", 1); total = 1; } else if (total !== 1) matrix = matrix.map((n) => n / total);
        }
        vertices[v] = multiply(place, matrix);
        const top = [...byBone].sort((a, b) => b[1] - a[1]).slice(0, 4);
        const sum = top.reduce((n, [, w]) => n + w, 0);
        top.forEach(([bone, w], k) => { outJoints[v * 4 + k] = BONES.indexOf(bone); outWeights[v * 4 + k] = w / sum; });
      }
      const positions = read(at);
      for (let v = 0; v < count; v++) {
        const p = apply(vertices[v], [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]], 1);
        positions.set(p, v * 3);
        floor = Math.min(floor, p[1]);
      }
      parts.push({ node, primitive, names: targetNames, vertices, joints: outJoints, weights: outWeights, tongue: tongue?.some((n) => n > 0.5) ? tongue : undefined });
      primitive.setAttribute("POSITION", document.createAccessor().setType("VEC3").setArray(positions).setBuffer(root.listBuffers()[0]));
    }
  }

  if (strays.size) {
    const list = [...strays].slice(0, 5).map(([joint, bone]) => `${joint} to ${bone}`).join(", ");
    notes.push(`${strays.size} unknown bones have no known parent, so each was merged into the nearest one: ${list}${strays.size > 5 ? ", ..." : ""}.`);
  }

  // ---- The new skeleton: their joint positions, with the reference's bone axes
  const hips = apply(place, rest.get("Hips")!, 1);
  const shift: Vec3 = [-hips[0], -floor, -hips[2]];
  const joint = (bone: string): Vec3 => { const p = apply(place, rest.get(bone)!, 1); return [p[0] + shift[0], p[1] + shift[1], p[2] + shift[2]]; };
  const at = new Map([...rest.keys()].map((bone) => [bone, joint(bone)]));
  for (const side of ["Left", "Right"]) {
    if (at.has(`${side}Eye`)) continue;
    const offset = sub(position(reference[`${side}Eye`]), position(reference.Head));
    const head = at.get("Head")!;
    at.set(`${side}Eye`, [head[0] + offset[0], head[1] + offset[1], head[2] + offset[2]]);
    notes.push(`No bone for the ${side.toLowerCase()} eye, so its position is a guess.`);
  }
  const rotations = new Map<string, Quat>();
  for (const bone of BONES) {
    const own = rotationOf(reference[bone]);
    if (!(bone in LIMB)) { rotations.set(bone, own); continue; }
    // Finger tips have no next bone, so they continue in the direction of the one before.
    const [from, to] = LIMB[bone] ? [bone, LIMB[bone]] : [PARENT[bone], bone];
    const turn = rotationBetween(sub(position(reference[to]), position(reference[from])), sub(at.get(to)!, at.get(from)!));
    rotations.set(bone, multiplyQuat(turn, own));
  }
  const buffer = root.listBuffers()[0];
  const armature = document.createNode("Armature");
  const skin = document.createSkin("Armature").setSkeleton(armature);
  const bones = new Map<string, Node>();
  const inverses = new Float32Array(BONES.length * 16);
  BONES.forEach((bone, i) => {
    const parent = PARENT[bone];
    const back = conjugate(parent ? rotations.get(parent)! : [0, 0, 0, 1]);
    const offset = parent ? sub(at.get(bone)!, at.get(parent)!) : at.get(bone)!;
    const node = document.createNode(bone)
      .setTranslation(apply(compose([0, 0, 0], back), offset, 0))
      .setRotation(multiplyQuat(back, rotations.get(bone)!));
    (parent ? bones.get(parent)! : armature).addChild(node);
    bones.set(bone, node);
    skin.addJoint(node);
    inverses.set(invert(compose(at.get(bone)!, rotations.get(bone)!)), i * 16);
  });
  skin.setInverseBindMatrices(document.createAccessor().setType("MAT4").setArray(inverses).setBuffer(buffer));

  // ---- Meshes and face shapes
  const present = new Set<string>();
  const byNode = new Map<Node, Part[]>();
  for (const part of parts) byNode.set(part.node, [...(byNode.get(part.node) ?? []), part]);
  const accessor = (array: Floats | Uint16Array<ArrayBuffer>, type: "VEC3" | "VEC4") =>
    document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const made: { node: Node; count: number; names: string[]; set: (names: string[]) => void }[] = [];

  for (const [node, group] of byNode) {
    const shapesOf = group.map(({ primitive, names, vertices, tongue, joints: j, weights: w }) => {
      const positions = primitive.getAttribute("POSITION")!.getArray() as Floats;
      for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) positions[i + k] += shift[k];
      const turn = (from: Accessor, unit: boolean) => {
        const values = read(from);
        for (let v = 0; v < vertices.length; v++) {
          const d = apply(vertices[v], [values[v * 3], values[v * 3 + 1], values[v * 3 + 2]], 0);
          values.set(unit ? normalize(d) : d, v * 3);
        }
        return values;
      };
      const normal = primitive.getAttribute("NORMAL");
      // Shapes for normals scale with the mesh, but normals themselves always have length 1.
      const unit = length(apply(vertices[0], [0, 1, 0], 0)) || 1;
      const shapes = new Map<string, { move: Floats; tilt?: Floats }>();
      primitive.listTargets().forEach((target, i) => {
        const name = shapeName(names[i] ?? target.getName());
        const move = target.getAttribute("POSITION");
        if (!name || !move || shapes.has(name)) return;
        const tilt = target.getAttribute("NORMAL");
        shapes.set(name, { move: turn(move, false), tilt: tilt ? turn(tilt, false).map((n) => n / unit) : undefined });
      });
      if (normal) primitive.setAttribute("NORMAL", accessor(turn(normal, true), "VEC3"));
      // Without shadows, light also shines on the back of a wet tongue, which looks like grey dust.
      if (tongue) primitive.getMaterial()?.setMetallicRoughnessTexture(null).setMetallicFactor(0).setRoughnessFactor(0.6).setExtension("KHR_materials_specular", document.createExtension(KHRMaterialsSpecular).createSpecular().setSpecularFactor(0.25));
      if (tongue) primitive.setAttribute("COLOR_0", accessor(mouthShade(read(primitive.getAttribute("POSITION")!)), "VEC3"));
      primitive.setAttribute("TANGENT", null); // three.js works these out by itself
      for (const n of [1, 2, 3]) primitive.setAttribute(`JOINTS_${n}`, null).setAttribute(`WEIGHTS_${n}`, null);
      primitive.setAttribute("JOINTS_0", accessor(j, "VEC4")).setAttribute("WEIGHTS_0", accessor(w, "VEC4"));
      for (const target of primitive.listTargets()) primitive.removeTarget(target);

      const indices = primitive.getIndices()?.getArray();
      if (normal && indices) {
        const rest = { positions, normals: read(primitive.getAttribute("NORMAL")!), indices };
        for (const [name, shape] of shapes) if (/^eyeBlink/.test(name) && shape.tilt) shape.tilt = freshTilt(rest, shape.move, shape.tilt);
      }

      // A MetaHuman's tongue stays high and fills the open mouth, so let it sink with the jaw.
      const jaw = shapes.get("jawOpen");
      if (tongue && jaw && visemes === METAHUMAN_VISEMES) tongue.forEach((amount, v) => TONGUE_DROP.forEach((n, axis) => { jaw.move[v * 3 + axis] += n * amount; }));

      if (tongue) for (const [name, move] of Object.entries(tongueShapes(positions, tongue))) if (!shapes.has(name)) shapes.set(name, { move });

      for (const [viseme, recipe] of Object.entries(visemes)) {
        const used = Object.entries(recipe).filter(([name]) => shapes.has(name));
        if (shapes.has(viseme) || !used.length) continue;
        const sum = (kind: "move" | "tilt") => {
          const out = new Float32Array(vertices.length * 3);
          for (const [name, amount] of used) shapes.get(name)![kind]?.forEach((n, i) => { out[i] += n * amount; });
          return out;
        };
        shapes.set(viseme, { move: sum("move"), tilt: used.some(([name]) => shapes.get(name)!.tilt) ? sum("tilt") : undefined });
      }
      return shapes;
    });

    // glTF wants the same shapes, in the same order, on every part of a mesh.
    const names = [...new Set(shapesOf.flatMap((shapes) => [...shapes.keys()]))]
      .filter((name) => shapesOf.some((shapes) => shapes.get(name)?.move.some((n) => Math.abs(n) > MIN_MOVE)));
    names.forEach((name) => present.add(name));
    const mesh = node.getMesh()!.clone().setExtras({}).setWeights([]);
    for (const primitive of mesh.listPrimitives()) mesh.removePrimitive(primitive);
    const set = (all: string[]) => {
      group.forEach(({ primitive, vertices }, p) => {
        for (const target of primitive.listTargets()) primitive.removeTarget(target);
        const tilts = normalsUsed(shapesOf[p]);
        for (const name of all) {
          const shape = shapesOf[p].get(name);
          const empty = () => new Float32Array(vertices.length * 3);
          const target = document.createPrimitiveTarget(name).setAttribute("POSITION", accessor(shape?.move ?? empty(), "VEC3"));
          if (tilts) target.setAttribute("NORMAL", accessor(shape?.tilt ?? empty(), "VEC3"));
          primitive.addTarget(target);
        }
      });
      mesh.setExtras(all.length ? { targetNames: all } : {}).setWeights(all.map(() => 0));
    };
    group.forEach(({ primitive }) => mesh.addPrimitive(primitive));
    set(names);
    const fresh = document.createNode(node.getName()).setMesh(mesh).setSkin(skin);
    armature.addChild(fresh);
    made.push({ node: fresh, names, set, count: group.reduce((n, g) => n + g.vertices.length, 0) });
  }

  // The app sets every shape by name, so each one has to exist somewhere, even if it moves nothing.
  const face = made.filter((m) => m.names.length).sort((a, b) => a.count - b.count)[0];
  if (!face) throw new Error("No ARKit face shapes found, such as jawOpen or eyeBlinkLeft. Without them she cannot speak.");
  const absent = [...ARKIT, ...Object.keys(VISEMES)].filter((name) => !present.has(name));
  if (absent.length) face.set([...face.names, ...absent]);
  const real = absent.filter((name) => name !== "viseme_sil"); // silence is meant to be empty
  if (real.length) notes.push(`These face shapes do nothing in this file: ${real.join(", ")}.`);

  // ---- Only the new skeleton stays
  for (const animation of root.listAnimations()) animation.dispose();
  for (const old of root.listSkins()) if (old !== skin) old.dispose();
  for (const scene of root.listScenes().slice(1)) scene.dispose();
  for (const node of nodes) node.dispose();
  const scene = root.listScenes()[0] ?? document.createScene("Scene");
  root.setDefaultScene(scene);
  scene.addChild(armature);
  return notes;
}

/**
 * Works out which way the skin faces once a shape has moved it. The open eyelid is folded, and exports keep the direction of
 * some of that fold in the closed lid, which shows as a bright broken line. Skin that hardly moves keeps its own values.
 */
export function freshTilt(rest: { positions: ArrayLike<number>; normals: ArrayLike<number>; indices: ArrayLike<number> }, move: Floats, old: Floats): Floats {
  const { positions, normals, indices } = rest;
  // Vertices are split along texture seams, so add up the triangles by place.
  const places = new Map<string, number>();
  const place = Array.from({ length: positions.length / 3 }, (_, v) => {
    const key = [0, 1, 2].map((k) => Math.round(positions[v * 3 + k] * 1e6)).join();
    return places.get(key) ?? (places.set(key, v), v);
  });
  const sums = new Float64Array(positions.length);
  const corner = (v: number): Vec3 => [0, 1, 2].map((k) => positions[v * 3 + k] + move[v * 3 + k]) as Vec3;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [corner(indices[i]), corner(indices[i + 1]), corner(indices[i + 2])];
    const [u, w] = [sub(b, a), sub(c, a)];
    const face = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) sums[place[indices[i + j]] * 3 + k] += face[k];
  }
  const tilt = new Float32Array(old);
  place.forEach((from, v) => {
    const amount = Math.min(1, Math.max(0, (Math.hypot(move[v * 3], move[v * 3 + 1], move[v * 3 + 2]) - 0.0005) / 0.0015));
    const sum: Vec3 = [sums[from * 3], sums[from * 3 + 1], sums[from * 3 + 2]];
    if (!amount || !length(sum)) return;
    normalize(sum).forEach((n, k) => { tilt[v * 3 + k] = old[v * 3 + k] * (1 - amount) + (n - normals[v * 3 + k]) * amount; });
  });
  return tilt;
}

/** Exports lose the tongue's own joints, so these three shapes bend it by how far each point lies from its root to its tip. */
function tongueShapes(positions: Floats, tongue: Floats): Record<string, Floats> {
  const depths = [...tongue].flatMap((amount, v) => (amount > 0.5 ? [positions[v * 3 + 2]] : []));
  const [root, tip] = [depths.reduce((a, b) => Math.min(a, b)), depths.reduce((a, b) => Math.max(a, b))];
  const rise = (from: number, to: number, x: number) => { const n = Math.min(1, Math.max(0, (x - from) / (to - from))); return n * n * (3 - 2 * n); };
  const bend = (move: (along: number) => Vec3) => {
    const out = new Float32Array(positions.length);
    tongue.forEach((amount, v) => { if (amount) move((positions[v * 3 + 2] - root) / (tip - root || 1)).forEach((n, k) => { out[v * 3 + k] = n * Math.min(1, amount); }); });
    return out;
  };
  const [up, out, back] = TONGUE;
  return { // in metres
    [up]: bend((s) => [0, 0.011 * rise(0.35, 1, s), -0.002 * rise(0.5, 1, s)]),
    [out]: bend((s) => [0, 0.005 * rise(0.3, 1, s), 0.013 * rise(0, 0.8, s)]),
    [back]: bend((s) => [0, 0.008 * Math.exp(-(((s - 0.35) / 0.25) ** 2)) - 0.003 * rise(0.6, 1, s), -0.003 * rise(0.3, 1, s)]),
  };
}

/** The app casts no shadows, so back teeth would glow at the corners of her mouth. This darkens the mouth towards the throat. */
function mouthShade(positions: Floats): Floats {
  const front = positions.reduce((most, n, i) => (i % 3 === 2 ? Math.max(most, n) : most), -Infinity);
  return positions.map((_, i) => 1 - 0.85 * Math.min(1, Math.max(0, front - positions[i - (i % 3) + 2] - 0.006) / 0.02));
}

const normalsUsed = (shapes: Map<string, { tilt?: Float32Array }>) => [...shapes.values()].some((shape) => shape.tilt);

/** Reads the rest pose of a skeleton that already uses Mixamo names. */
export function readRig(document: Document): Rig {
  const rig: Rig = {};
  for (const node of document.getRoot().listNodes()) {
    const bone = targetBone(node.getName());
    if (bone && !rig[bone]) rig[bone] = [...node.getWorldMatrix()].map((n) => Number(n.toFixed(6)));
  }
  return rig;
}
