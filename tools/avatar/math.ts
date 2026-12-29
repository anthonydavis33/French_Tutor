export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
/** Column-major, like glTF. */
export type Mat4 = number[];

export const identity = (): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const length = (a: Vec3) => Math.hypot(...a);
export const normalize = (a: Vec3): Vec3 => { const l = length(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const position = (m: Mat4): Vec3 => [m[12], m[13], m[14]];

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return out;
}
/** `w` is 1 for a point and 0 for a direction. */
export const apply = (m: Mat4, v: Vec3, w: 0 | 1): Vec3 => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * w,
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * w,
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * w,
];
/** Inverse of a matrix whose last row is 0 0 0 1. */
export function invert(m: Mat4): Mat4 {
  const [a, b, c, , d, e, f, , g, h, i] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!det) throw new Error("A bone or mesh has zero scale.");
  const r = [A, c * h - b * i, b * f - c * e, 0, B, a * i - c * g, c * d - a * f, 0, C, b * g - a * h, a * e - b * d, 0].map((n) => n / det);
  const t = apply([...r, 0, 0, 0, 1], position(m), 0);
  return [...r, -t[0], -t[1], -t[2], 1];
}

export const multiplyQuat = ([ax, ay, az, aw]: Quat, [bx, by, bz, bw]: Quat): Quat => [
  aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz,
];
export const conjugate = ([x, y, z, w]: Quat): Quat => [-x, -y, -z, w];
/** The shortest rotation that turns one direction into another. */
export function rotationBetween(from: Vec3, to: Vec3): Quat {
  const [a, b] = [normalize(from), normalize(to)];
  const w = 1 + a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (w < 1e-6) return Math.abs(a[0]) < 0.9 ? normalizeQuat([0, -a[2], a[1], 0]) : normalizeQuat([-a[2], 0, a[0], 0]);
  return normalizeQuat([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], w]);
}
function normalizeQuat(q: Quat): Quat { const l = Math.hypot(...q); return q.map((n) => n / l) as Quat; }

export function compose(t: Vec3, [x, y, z, w]: Quat): Mat4 {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, ...t, 1,
  ];
}
/** The rotation of a matrix, ignoring its scale. */
export function rotationOf(m: Mat4): Quat {
  const [x, y, z] = [0, 4, 8].map((i) => normalize([m[i], m[i + 1], m[i + 2]]));
  const trace = x[0] + y[1] + z[2];
  if (trace > 0) { const s = 2 * Math.sqrt(1 + trace); return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  if (x[0] > y[1] && x[0] > z[2]) { const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]); return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  if (y[1] > z[2]) { const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]); return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]); return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}
