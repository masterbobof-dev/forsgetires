/**
 * The race track: a closed line through control points (a smooth curve), cut into N equal pieces.
 * Everything else (the road, the cars, the stars) is placed by «how far along the lap» (0..1) and «how far from the middle».
 * Pure math, no drawing — the same file is used by the game and by the tests.
 */

/** control points: x, height, z (one unit ≈ half a metre; the road is 16 wide) */
const CTRL: [number, number, number][] = [
  [0, 0, 0], [70, 0, 0], [125, 0, -12], [150, 0, -55], [138, 0, -105], [100, 3, -130],
  [55, 7, -138], [10, 7, -132], [-32, 3, -116], [-62, 0, -100], [-100, 0, -95], [-135, 0, -66],
  [-148, 0, -22], [-122, 0, 18], [-72, 0, 22], [-34, 0, 6],
];

export const N = 1400;
export const HALF_W = 8;
/** a wooden fence along the field, this far from the middle of the road */
export const FENCE = 20;
export const LAPS = 3;

export type Track = {
  /** middle of the road at each piece */
  x: Float32Array; y: Float32Array; z: Float32Array;
  /** direction of the road (unit) */
  tx: Float32Array; tz: Float32Array;
  /** total length of one lap */
  len: number;
  step: number;
};

const cr = (p0: number, p1: number, p2: number, p3: number, t: number) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};

export const buildTrack = (): Track => {
  // 1) a fine curve through the points
  const fine: [number, number, number][] = [];
  const m = CTRL.length, per = 120;
  for (let i = 0; i < m; i++) {
    const a = CTRL[(i - 1 + m) % m], b = CTRL[i], c = CTRL[(i + 1) % m], d = CTRL[(i + 2) % m];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      fine.push([cr(a[0], b[0], c[0], d[0], t), cr(a[1], b[1], c[1], d[1], t), cr(a[2], b[2], c[2], d[2], t)]);
    }
  }
  // 2) its length, then N pieces of equal length
  const cum = [0];
  for (let i = 1; i <= fine.length; i++) {
    const p = fine[i - 1], q = fine[i % fine.length];
    cum.push(cum[i - 1] + Math.hypot(q[0] - p[0], q[2] - p[2]));
  }
  const len = cum[fine.length], step = len / N;
  const x = new Float32Array(N), y = new Float32Array(N), z = new Float32Array(N), tx = new Float32Array(N), tz = new Float32Array(N);
  let j = 0;
  for (let i = 0; i < N; i++) {
    const want = i * step;
    while (cum[j + 1] < want) j++;
    const f = (want - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    const p = fine[j], q = fine[(j + 1) % fine.length];
    x[i] = p[0] + (q[0] - p[0]) * f; y[i] = p[1] + (q[1] - p[1]) * f; z[i] = p[2] + (q[2] - p[2]) * f;
  }
  for (let i = 0; i < N; i++) {
    const a = (i - 1 + N) % N, b = (i + 1) % N;
    const dx = x[b] - x[a], dz = z[b] - z[a], l = Math.hypot(dx, dz) || 1;
    tx[i] = dx / l; tz[i] = dz / l;
  }
  return { x, y, z, tx, tz, len, step };
};

export const wrap = (i: number) => ((i % N) + N) % N;
/** piece of the road at a share of the lap (0..1) */
export const at = (f: number) => wrap(Math.round(f * N));

/** where on the road a point is: nearest piece (looked for around `hint`), distance from the middle (+ = right) */
export const locate = (t: Track, px: number, pz: number, hint: number, range = 60) => {
  let best = hint, bd = Infinity;
  for (let k = -range; k <= range; k++) {
    const i = wrap(hint + k);
    const d = (px - t.x[i]) ** 2 + (pz - t.z[i]) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  // right of the direction of travel: (−tz, tx)
  const lat = (px - t.x[best]) * -t.tz[best] + (pz - t.z[best]) * t.tx[best];
  return { i: best, lat, d: Math.sqrt(bd) };
};

/** a point on the road: piece i, `lat` from the middle */
export const pointAt = (t: Track, i: number, lat: number): [number, number, number] => {
  const k = wrap(i);
  return [t.x[k] - t.tz[k] * lat, t.y[k], t.z[k] + t.tx[k] * lat];
};

// --- things on the road (by share of the lap) ---

/** yellow arrows: drive over them — a burst of speed */
export const BOOSTS = [0.1, 0.43, 0.77, 0.93];
export const BOOST_LEN = 14; // pieces
/** the jump */
export const RAMPS = [0.045];
export const RAMP_LEN = 8;
/** the tunnel (only to look at) */
export const TUNNEL: [number, number] = [0.66, 0.7];
/** stars: share of the lap and the distance from the middle */
export const STARS: [number, number][] = [];
[[0.012, [-4, 0, 4]], [0.16, [5, 5, 5]], [0.3, [-5, -5, -5]], [0.37, [0, 0, 0]], [0.5, [-4, 0, 4]],
  [0.58, [4, 4, 4]], [0.74, [-5, 0, 5]], [0.84, [0, 4, -4]], [0.97, [-3, 3, -3]]].forEach(([f, lats]) => {
  (lats as number[]).forEach((lat, k) => STARS.push([(f as number) + k * 0.006, lat]));
});
/** the road is lifted here (a bridge on posts): falling off it puts the car back on the road */
export const isRaised = (t: Track, i: number) => t.y[wrap(i)] > 1.2;
