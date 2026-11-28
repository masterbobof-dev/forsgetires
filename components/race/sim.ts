import { type Track, N, HALF_W, FENCE, LAPS, wrap, locate, pointAt, at, BOOSTS, BOOST_LEN, RAMPS, RAMP_LEN, STARS, isRaised } from './track';

/**
 * How a car moves. Arcade, made for a small child: the gas is always on, the car turns by itself along the road
 * when nobody steers, it cannot turn over, and if it falls off the road it is put back a second later.
 */

/** how many laps this race has (chosen in the garage) */
export const RACE = { laps: LAPS };

export const MAX = 31;          // top speed on the road
const GRASS = 16;               // top speed on the grass
const ACC = 15;
const GRAVITY = 30;
const STEER = 1.75;             // rad/s at full steering (a little less at top speed)
const ASSIST = 0.9;             // how strongly the car follows the road by itself

export type Car = {
  id: string;
  x: number; y: number; z: number; h: number;  // position and heading (0 = along +x)
  mv: number;                                  // where the car really moves (lags the heading a little: a soft slide in turns)
  wheelIn: number;                             // the steering wheel: turns smoothly to where the finger asks
  bounce: number;                              // springs after a landing (for drawing)
  vy: number; speed: number;
  i: number; lat: number; lap: number;         // piece of the road, distance from the middle, lap (−1 before the start line)
  air: boolean;
  boost: number;                               // seconds of extra speed left
  starBoost: number;
  stars: number;                               // collected stars
  respawn: number;                             // >0: falling, put back when it reaches 0
  blink: number;                               // just put back: blinks
  finished: number;                            // race time of the finish, 0 = still driving
  wheel: number;                               // turn of the wheels (for drawing)
  steerShown: number;                          // how much it is turning (for drawing: the body leans)
  /** events since the game last read them (sounds and effects); the game empties it */
  ev: { star?: boolean; boost?: boolean; jump?: boolean; land?: boolean; fall?: boolean; lap?: boolean; finish?: boolean; bump?: boolean };
};

export const prog = (c: Car) => c.lap * N + c.i;

const angDiff = (a: number, b: number) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const roadHeading = (t: Track, i: number) => { const k = wrap(i); return Math.atan2(t.tz[k], t.tx[k]); };

/** road height at a point between pieces (smooth) */
const roadY = (t: Track, i: number, lat: number) => {
  let y = t.y[wrap(i)];
  for (const f of RAMPS) {
    const s = at(f), k = wrap(i - s);
    if (k < RAMP_LEN && Math.abs(lat) < HALF_W) y += (k / RAMP_LEN) * 2.4;
  }
  return y;
};

/** the cars on the start grid: two in a row, behind the line */
export const gridCar = (t: Track, id: string, slot: number): Car => {
  const i = wrap(-10 - Math.floor(slot / 2) * 12);
  const lat = slot % 2 ? 4 : -4;
  const [x, y, z] = pointAt(t, i, lat);
  return { id, x, y, z, h: roadHeading(t, i), mv: roadHeading(t, i), wheelIn: 0, bounce: 0, vy: 0, speed: 0, i, lat, lap: -1, air: false, boost: 0, starBoost: 0, stars: 0, respawn: 0, blink: 0, finished: 0, wheel: 0, steerShown: 0, ev: {} };
};

/** star k is taken by this car and comes back after a while (each player has his own stars) */
export type StarClock = Float32Array;
export const newStars = (): StarClock => new Float32Array(STARS.length);

const putBack = (t: Track, c: Car) => {
  const i = wrap(c.i - 6);
  const lat = Math.max(-4, Math.min(4, c.lat * 0.3));
  const [x, y, z] = pointAt(t, i, lat);
  c.x = x; c.y = y; c.z = z; c.h = c.mv = roadHeading(t, i); c.i = i; c.lat = lat; c.wheelIn = 0;
  c.vy = 0; c.air = false; c.speed = 10; c.blink = 1.3; c.respawn = 0;
};

/**
 * One step of a car. `steer`: −1 (left) … 1 (right), 0 = nobody steers (the car follows the road).
 * `bonus`: catch-up help for a car far behind (0…0.15). `time`: race time (for the finish).
 */
export const stepCar = (t: Track, c: Car, steer: number, dt: number, bonus: number, stars: StarClock, time: number, go: boolean) => {
  // events pile up until the game reads them (several steps can run in one frame on a slow phone)
  c.blink = Math.max(0, c.blink - dt);
  if (c.respawn > 0) { // falling off the bridge
    c.vy -= GRAVITY * dt; c.y += c.vy * dt;
    c.x += Math.cos(c.mv) * c.speed * dt; c.z += Math.sin(c.mv) * c.speed * dt;
    c.respawn -= dt;
    if (c.respawn <= 0) putBack(t, c);
    return;
  }
  // the gas is always on (after the start, until the finish — then it rolls slowly)
  const onRoad = Math.abs(c.lat) < HALF_W + 0.5;
  c.boost = Math.max(0, c.boost - dt); c.starBoost = Math.max(0, c.starBoost - dt);
  let top = (onRoad || c.air ? MAX : GRASS) * (1 + bonus);
  if (c.boost > 0) top *= 1.55; else if (c.starBoost > 0) top *= 1.22;
  if (!go) top = 0;
  if (c.finished) top = 12;
  const a = c.speed < top ? (c.boost > 0 ? ACC * 2.2 : ACC) : -ACC * 1.6;
  c.speed += a * dt;
  if (a > 0 && c.speed > top) c.speed = top; if (a < 0 && c.speed < top) c.speed = top;

  // steering: the child's finger, helped by the car that follows the road
  const ahead = roadHeading(t, c.i + 14);
  const want = ahead - Math.max(-0.55, Math.min(0.55, c.lat * 0.06));
  const assist = Math.max(-1, Math.min(1, angDiff(want, c.h) * 1.6));
  // the wheel follows the finger smoothly (a tap is a gentle turn, holding is a full one), and comes back by itself
  const rate = steer === 0 ? 5 : Math.sign(steer) !== Math.sign(c.wheelIn) && c.wheelIn !== 0 ? 6 : 3.2;
  c.wheelIn += Math.max(-rate * dt, Math.min(rate * dt, steer - c.wheelIn));
  const hands = Math.abs(c.wheelIn);
  const turn = c.wheelIn + assist * (hands > 0.05 ? 0.25 : ASSIST) * (1 - hands * 0.7);
  const fast = 1 - 0.3 * Math.min(1, c.speed / MAX);         // less sharp at high speed
  const grip = Math.min(1, c.speed / 9) * (c.air ? 0.3 : 1);
  c.h += Math.max(-1.2, Math.min(1.2, turn)) * STEER * fast * grip * dt;
  // the car never turns round to drive back: past a point the road gently pulls it straight
  const road = roadHeading(t, c.i), dev = angDiff(c.h, road);
  if (Math.abs(dev) > 0.85) c.h -= Math.sign(dev) * Math.min(Math.abs(dev) - 0.85, 3 * dt);
  if (Math.abs(dev) > 1.3) c.h = road + Math.sign(dev) * 1.3;
  c.steerShown += (Math.max(-1, Math.min(1, turn)) - c.steerShown) * Math.min(1, dt * 6);
  c.wheel += c.speed * dt / 1.1;
  // the body turns first, the car follows a moment later (a soft slide); on grass and in the air it slides more
  const hold = c.air ? 0.8 : onRoad ? 9 : 4.5;
  c.mv += angDiff(c.h, c.mv) * Math.min(1, hold * dt);
  // up the hill slower, down the hill faster
  if (!c.air && go && !c.finished) {
    const slope = (t.y[wrap(c.i + 2)] - t.y[wrap(c.i - 2)]) / (4 * t.step);
    c.speed = Math.max(0, c.speed - slope * GRAVITY * 0.35 * dt);
  }
  c.bounce *= Math.exp(-dt * 6);

  c.x += Math.cos(c.mv) * c.speed * dt; c.z += Math.sin(c.mv) * c.speed * dt;
  const before = c.i;
  const loc = locate(t, c.x, c.z, c.i);
  c.i = loc.i; c.lat = loc.lat;
  if (c.i < before - N / 2) { c.lap++; c.ev.lap = true; }
  else if (c.i > before + N / 2) c.lap--;
  if (c.lap >= RACE.laps && !c.finished) { c.finished = time; c.ev.finish = true; }

  // rails of the bridge and the fence of the field: the car slides along them (nobody falls off)
  const wall = isRaised(t, c.i) ? HALF_W - 0.9 : FENCE - 1.2;
  if (Math.abs(c.lat) > wall) {
    const side = Math.sign(c.lat);
    const [wx, , wz] = pointAt(t, c.i, side * wall);
    c.x = wx; c.z = wz; c.lat = side * wall;
    // slide along the rail: turned softly along the road, a little slower
    const road = roadHeading(t, c.i);
    c.h += angDiff(road, c.h) * Math.min(1, dt * 5);
    c.mv += angDiff(road, c.mv) * Math.min(1, dt * 12);
    c.speed *= 1 - dt * 1.2;
    c.ev.bump = true;
  }
  if (Math.abs(c.lat) > FENCE + 6) { c.ev.fall = true; putBack(t, c); return; } // just in case
  // up and down: ramps, hills, the bridge
  const off = Math.abs(c.lat) > HALF_W + 0.8;
  const ground = off ? 0 : roadY(t, c.i, c.lat);
  if (c.air) {
    c.vy -= GRAVITY * dt; c.y += c.vy * dt;
    if (c.y <= ground) {
      c.y = ground;
      if (c.vy < -7) { c.vy = -c.vy * 0.22; c.bounce = Math.min(1, -c.vy * 0.15); } // a small hop on the springs
      else { c.vy = 0; c.air = false; c.ev.land = true; c.bounce = Math.max(c.bounce, 0.5); }
    }
  } else {
    // the end of the ramp throws the car up
    for (const f of RAMPS) {
      const k = wrap(c.i - at(f));
      if (k >= RAMP_LEN && k < RAMP_LEN + 3 && Math.abs(c.lat) < HALF_W && c.speed > 12) {
        c.air = true; c.vy = 9 + c.speed * 0.12; c.ev.jump = true;
      }
    }
    if (!c.air) {
      // follow the ground (a little smoothing on the hills)
      if (ground < c.y - 1.5) { c.air = true; c.vy = 0; } else c.y = ground;
    }
  }

  // yellow arrows
  if (!c.air) for (const f of BOOSTS) {
    const k = wrap(c.i - at(f));
    if (k < BOOST_LEN && Math.abs(c.lat) < 4.6) { if (c.boost < 0.5) c.ev.boost = true; c.boost = 1.3; }
  }
  // stars
  for (let k = 0; k < STARS.length; k++) {
    if (stars[k] > 0) { stars[k] = Math.max(0, stars[k] - dt); continue; }
    const [f, lat] = STARS[k];
    const [sx, sy, sz] = pointAt(t, at(f), lat);
    if ((c.x - sx) ** 2 + (c.z - sz) ** 2 < 2.8 * 2.8 && Math.abs(c.y + 1 - (sy + 1.6)) < 2.5) {
      stars[k] = 7; c.stars++; c.starBoost = 0.9; c.ev.star = true;
    }
  }
};

/** cars do not drive through each other: this car is pushed away from the others */
export const pushApart = (c: Car, others: Car[]) => {
  for (const o of others) {
    if (o.id === c.id || o.respawn > 0 || c.respawn > 0) continue;
    const dx = c.x - o.x, dz = c.z - o.z, d = Math.hypot(dx, dz);
    if (d > 0.01 && d < 3.4 && Math.abs(c.y - o.y) < 2.5) {
      const p = (3.4 - d) * 0.5;
      c.x += (dx / d) * p; c.z += (dz / d) * p;
      c.speed *= 0.985;
    }
  }
};

/** catch-up help: the further behind the leader, the more (cars of children never fall hopelessly behind) */
export const catchUp = (c: Car, leader: number, bot: boolean) => {
  const gap = Math.max(0, leader - prog(c));
  return Math.min(bot ? 0.06 : 0.16, (gap / N) * (bot ? 0.25 : 0.7));
};

/**
 * A computer driver: drives along its own line, goes after stars and arrows now and then.
 * `skill`: 0.85…0.95 — how fast it dares to go.
 */
export type BotBrain = { lane: number; next: number; skill: number; wobble: number };
export const newBrain = (skill: number): BotBrain => ({ lane: 0, next: 0, skill, wobble: Math.random() * 10 });
export const botSteer = (t: Track, c: Car, b: BotBrain, dt: number) => {
  b.next -= dt; b.wobble += dt;
  if (b.next <= 0) {
    b.next = 1.5 + Math.random() * 2.5;
    // a star or an arrow ahead? go for it, sometimes
    let lane = (Math.random() - 0.5) * 8;
    const pos = c.i / N;
    for (const [f, lat] of STARS) if (wrap(at(f) - c.i) < 90 && Math.random() < 0.5) { lane = lat; break; }
    for (const f of BOOSTS) if (wrap(at(f) - c.i) < 90) lane = 0;
    b.lane = Math.max(-5.5, Math.min(5.5, lane + (pos * 0)));
  }
  const target = b.lane + Math.sin(b.wobble * 0.7) * 1.2;
  const [tx, , tz] = pointAt(t, c.i + 16, target);
  const want = Math.atan2(tz - c.z, tx - c.x);
  return Math.max(-1, Math.min(1, angDiff(want, c.h) * 2.2));
};

/** standings: finished by time, the rest by how far they got */
export const standings = (cars: Car[]) => [...cars].sort((a, b) => {
  if (a.finished && b.finished) return a.finished - b.finished;
  if (a.finished) return -1; if (b.finished) return 1;
  return prog(b) - prog(a);
});
