import * as THREE from 'three';
import { type Track, N, HALF_W, FENCE, wrap, at, pointAt, BOOSTS, BOOST_LEN, RAMPS, RAMP_LEN, STARS, TUNNEL, isRaised } from './track';
import type { Car, StarClock } from './sim';

/**
 * The 3D world of the race, all made of blocks in code (no model files): grass in squares, the road with red-white
 * edges, the bridge on posts, the tunnel, trees, flowers, clouds, the shop's board — and little karts with drivers.
 */

export const CAR_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ec4899'];

const box = new THREE.BoxGeometry(1, 1, 1);
const lambert = (color: THREE.ColorRepresentation, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

const canvasTexture = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const tx = new THREE.CanvasTexture(c);
  tx.colorSpace = THREE.SRGBColorSpace;
  tx.anisotropy = 4;
  return tx;
};

/** many equal blocks drawn at once (fast on phones) */
class Blocks {
  mesh: THREE.InstancedMesh;
  private n = 0;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private c = new THREE.Color();
  constructor(scene: THREE.Scene, max: number, mat: THREE.Material = lambert('#fff'), geo: THREE.BufferGeometry = box, shadow = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.castShadow = shadow; this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: THREE.ColorRepresentation, rotY = 0, rotX = 0) {
    if (this.n >= this.mesh.count) return;
    this.e.set(rotX, rotY, 0, 'YXZ'); this.q.setFromEuler(this.e);
    this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, sz));
    this.mesh.setMatrixAt(this.n, this.m);
    this.mesh.setColorAt(this.n, this.c.set(color));
    this.n++;
  }
  done() { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true; }
}

/** a pseudo-random number that is the same every time (the world looks the same on every phone) */
const rnd = (() => { let s = 12345; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();

/** the car: a little kart with a driver in a helmet */
export type CarModel = {
  group: THREE.Group; body: THREE.Group; wheels: THREE.Object3D[]; front: THREE.Object3D[]; flame: THREE.Mesh[];
  label?: THREE.Sprite;
};
const makeCar = (color: string, name?: string): CarModel => {
  const group = new THREE.Group(), body = new THREE.Group();
  group.add(body);
  const main = lambert(color), dark = lambert(new THREE.Color(color).multiplyScalar(0.6)), black = lambert('#1f2937'), grey = lambert('#9ca3af');
  const part = (mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, parent: THREE.Object3D = body) => {
    const m = new THREE.Mesh(box, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; parent.add(m); return m;
  };
  part(main, 0, 0.75, 0, 4.0, 0.6, 2.3);                 // chassis
  part(dark, 2.15, 0.65, 0, 1.2, 0.45, 1.9);              // nose
  part(main, 2.75, 0.55, 0, 0.3, 0.35, 2.5);              // front bumper
  part(lambert('#fde047', { emissive: '#a16207' }), 2.9, 0.75, 0.7, 0.12, 0.25, 0.35);
  part(lambert('#fde047', { emissive: '#a16207' }), 2.9, 0.75, -0.7, 0.12, 0.25, 0.35);
  part(black, -1.1, 1.35, 0, 0.35, 1.1, 1.5);             // seat back
  part(lambert(new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.45)), -0.45, 1.45, 0, 0.9, 1.0, 1.25); // driver
  part(lambert('#f5c9a0'), -0.4, 2.35, 0, 1.0, 0.95, 1.0); // head
  part(main, -0.45, 2.88, 0, 1.12, 0.45, 1.12);           // helmet
  part(black, 0.11, 2.42, 0.24, 0.05, 0.2, 0.14);          // eyes
  part(black, 0.11, 2.42, -0.24, 0.05, 0.2, 0.14);
  part(lambert('#b91c1c'), 0.11, 2.12, 0, 0.05, 0.08, 0.36); // smile
  part(black, 0.45, 1.55, 0, 0.15, 0.6, 0.9);             // steering wheel
  part(dark, -2.05, 1.75, 0, 0.35, 0.18, 2.6);            // spoiler
  part(black, -2.05, 1.3, 0.8, 0.2, 0.8, 0.2); part(black, -2.05, 1.3, -0.8, 0.2, 0.8, 0.2);
  const wheels: THREE.Object3D[] = [], front: THREE.Object3D[] = [];
  const wheelGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
  wheelGeo.rotateX(Math.PI / 2);
  for (const [x, z, r] of [[1.4, 1.35, 0.55], [1.4, -1.35, 0.55], [-1.35, 1.4, 0.68], [-1.35, -1.4, 0.68]]) {
    const holder = new THREE.Group(); holder.position.set(x, r, z); group.add(holder);
    const w = new THREE.Group(); holder.add(w);
    const tyre = new THREE.Mesh(wheelGeo, black); tyre.scale.set(r, r, 0.6); tyre.castShadow = true; w.add(tyre);
    const hub = new THREE.Mesh(box, grey); hub.scale.set(r * 0.9, r * 0.35, 0.65); w.add(hub);
    wheels.push(w); if (x > 0) front.push(holder);
  }
  const flame: THREE.Mesh[] = [];
  for (const z of [0.5, -0.5]) {
    const f = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: '#fb923c' }));
    f.position.set(-2.3, 0.75, z); f.scale.set(0.8, 0.35, 0.35); f.visible = false; body.add(f); flame.push(f);
  }
  let label: THREE.Sprite | undefined;
  if (name) {
    // a name tag in the colour of the kart, with a little arrow down to it
    const tx = canvasTexture(512, 160, g => {
      g.font = '900 72px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      let text = name;
      while (g.measureText(text).width > 420 && text.length > 1) text = text.slice(0, -1);
      if (text !== name) text += '…';
      const w = g.measureText(text).width + 60;
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.roundRect(256 - w / 2 + 4, 14, w, 100, 50); g.fill();
      g.fillStyle = color; g.beginPath(); g.roundRect(256 - w / 2, 8, w, 100, 50); g.fill();
      g.beginPath(); g.moveTo(236, 104); g.lineTo(276, 104); g.lineTo(256, 140); g.closePath(); g.fill();
      g.lineWidth = 6; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.roundRect(256 - w / 2, 8, w, 100, 50); g.stroke();
      g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,0.45)'; g.strokeText(text, 256, 60);
      g.fillStyle = '#ffffff'; g.fillText(text, 256, 60);
    });
    label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, depthTest: false, transparent: true }));
    label.scale.set(4, 1.25, 1); label.position.set(0, 4.6, 0); label.renderOrder = 10;
    group.add(label);
  }
  return { group, body, wheels, front, flame, label };
};

/** a small cube that flies (dust, sparks, confetti) */
type Bit = { m: THREE.Mesh; vx: number; vy: number; vz: number; life: number; spin: number };

export type World = ReturnType<typeof createWorld>;

export const createWorld = (canvas: HTMLCanvasElement, t: Track) => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const sky = new THREE.Color('#8ed1fc');
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 140, 330);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.5, 600);

  scene.add(new THREE.HemisphereLight('#e0f2fe', '#4d7c0f', 1.6));
  const sun = new THREE.DirectionalLight('#fff7e0', 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 200 });
  sun.shadow.bias = -0.0008;
  scene.add(sun, sun.target);

  // --- the distance of every square of the field to the road (where grass, trees and the pond can be) ---
  const distToRoad = (x: number, z: number) => {
    let bd = Infinity;
    for (let i = 0; i < N; i += 4) { const d = (x - t.x[i]) ** 2 + (z - t.z[i]) ** 2; if (d < bd) bd = d; }
    return Math.sqrt(bd);
  };
  const pond = { x: 45, z: -62, r: 20 };
  const inPond = (x: number, z: number) => Math.hypot(x - pond.x, z - pond.z) < pond.r;

  // --- the field: squares of grass, a pond, a few raised blocks ---
  const T = 5;
  const ground = new Blocks(scene, 9000, lambert('#fff'), box, false);
  const greens = ['#5fb33b', '#58a836', '#66bb40', '#62b03d'];
  const spots: { x: number; z: number; d: number }[] = [];
  for (let x = -200; x <= 200; x += T) for (let z = -190; z <= 80; z += T) {
    const d = distToRoad(x, z);
    if (inPond(x, z)) {
      ground.add(x, -1.6, z, T, 2, T, Math.hypot(x - pond.x, z - pond.z) > pond.r - 5 ? '#e7d18f' : '#3b9be8');
      continue;
    }
    const hill = d > FENCE + 14 && rnd() < 0.05 ? 1 + Math.floor(rnd() * 2) : 0;
    ground.add(x, -1 + hill * 1.2, z, T, 2 + hill * 2.4, T, d < HALF_W + 3 ? '#8a6a43' : greens[Math.floor(rnd() * greens.length)]);
    spots.push({ x, z, d });
  }
  ground.done();
  ground.mesh.receiveShadow = true;
  // water glints
  const water = new THREE.Mesh(new THREE.CircleGeometry(pond.r - 4, 24), new THREE.MeshLambertMaterial({ color: '#60b5f5', transparent: true, opacity: 0.6 }));
  water.rotation.x = -Math.PI / 2; water.position.set(pond.x, -0.5, pond.z); scene.add(water);

  // --- the road: a strip in blocks of two greys, chequered start line ---
  {
    const pos: number[] = [], col: number[] = [];
    const c1 = new THREE.Color('#6b7280'), c2 = new THREE.Color('#616873'), cw = new THREE.Color('#ffffff'), cb = new THREE.Color('#111827');
    const quad = (a: number[], b: number[], c: number[], d: number[], color: THREE.Color) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let k = 0; k < 6; k++) col.push(color.r, color.g, color.b);
    };
    const cells = 4;
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < cells; k++) {
        const l0 = -HALF_W + (2 * HALF_W * k) / cells, l1 = -HALF_W + (2 * HALF_W * (k + 1)) / cells;
        const p = (ii: number, l: number) => { const q = pointAt(t, ii, l); return [q[0], q[1] + 0.06, q[2]]; };
        const a = p(i, l0), b = p(i, l1), c = p(i + 1, l1), d = p(i + 1, l0);
        let color = (Math.floor(i / 9) + k) % 2 ? c1 : c2;
        if (i < 6 || i > N - 1) color = (Math.floor(i / 2) + k) % 2 ? cw : cb; // start line
        quad(a, b, c, d, color);
      }
      // the sides of the bridge
      if (isRaised(t, i) || isRaised(t, i + 1)) {
        for (const s of [-1, 1]) {
          const a = pointAt(t, i, s * HALF_W), b = pointAt(t, i + 1, s * HALF_W);
          quad([a[0], a[1], a[2]], [b[0], b[1], b[2]], [b[0], b[1] - 1.4, b[2]], [a[0], a[1] - 1.4, a[2]], new THREE.Color('#a8a29e'));
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const road = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    road.receiveShadow = true;
    scene.add(road);
  }

  // --- edges, rails, posts of the bridge, the fence, the tunnel ---
  const things = new Blocks(scene, 6000);
  const heading = (i: number) => { const k = wrap(i); return -Math.atan2(t.tz[k], t.tx[k]); };
  for (let i = 0; i < N; i += 3) {
    const raised = isRaised(t, i);
    for (const s of [-1, 1]) {
      if (raised) {
        const [x, y, z] = pointAt(t, i, s * (HALF_W - 0.3));
        things.add(x, y + 0.7, z, 1.8, 1.4, 0.5, i % 6 ? '#e5e7eb' : '#f59e0b', heading(i));
      } else {
        const [x, y, z] = pointAt(t, i, s * (HALF_W + 0.5));
        things.add(x, y + 0.15, z, 1.7, 0.35, 1, Math.floor(i / 3) % 2 ? '#ef4444' : '#ffffff', heading(i));
      }
    }
    if (raised && i % 15 === 0) for (const s of [-1, 1]) {
      const [x, y, z] = pointAt(t, i, s * (HALF_W - 2));
      things.add(x, (y - 1.4) / 2, z, 1.8, y - 1.4, 1.8, '#9ca3af', heading(i));
    }
    // wooden fence of the field
    if (i % 12 === 0) for (const s of [-1, 1]) {
      const [x, , z] = pointAt(t, i, s * FENCE);
      if (isRaised(t, i)) continue;
      things.add(x, 1.1, z, 0.6, 2.2, 0.6, '#92400e', heading(i));
      const [x2, , z2] = pointAt(t, i + 12, s * FENCE);
      const len = Math.hypot(x2 - x, z2 - z), ang = -Math.atan2(z2 - z, x2 - x);
      things.add((x + x2) / 2, 1.5, (z + z2) / 2, len, 0.3, 0.25, '#b45309', ang);
      things.add((x + x2) / 2, 0.8, (z + z2) / 2, len, 0.3, 0.25, '#b45309', ang);
    }
  }
  // the tunnel: arches of stone
  for (let i = at(TUNNEL[0]); wrap(i - at(TUNNEL[0])) < wrap(at(TUNNEL[1]) - at(TUNNEL[0])); i = wrap(i + 4)) {
    const y = t.y[i];
    for (const s of [-1, 1]) {
      const [x, , z] = pointAt(t, i, s * (HALF_W + 1.4));
      things.add(x, y + 3.5, z, 2.4, 7, 2.6, rnd() < 0.5 ? '#78716c' : '#a8a29e', heading(i));
    }
    const [x, , z] = pointAt(t, i, 0);
    things.add(x, y + 7.6, z, 2.4, 1.4, 2 * HALF_W + 5.6, rnd() < 0.5 ? '#78716c' : '#8b8580', heading(i));
    things.add(x, y + 8.6, z, 2.4, 0.7, 2 * HALF_W + 4, '#5fb33b', heading(i)); // grass on top
  }
  // the ramps: a yellow-black slope
  const rampTex = canvasTexture(64, 64, g => { for (let k = 0; k < 8; k++) { g.fillStyle = k % 2 ? '#111827' : '#facc15'; g.fillRect(0, k * 8, 64, 8); } });
  rampTex.wrapS = rampTex.wrapT = THREE.RepeatWrapping; rampTex.repeat.set(0.25, 0.25);
  for (const f of RAMPS) {
    const i0 = at(f), i1 = wrap(i0 + RAMP_LEN);
    const len = RAMP_LEN * t.step, rise = 2.4;
    const [x0, y0, z0] = pointAt(t, i0, 0), [x1, , z1] = pointAt(t, i1, 0);
    const ang = -Math.atan2(z1 - z0, x1 - x0);
    const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(len, 0), new THREE.Vector2(len, rise), new THREE.Vector2(0, 0.05)]);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 2 * HALF_W - 1, bevelEnabled: false });
    geo.translate(0, 0, -(2 * HALF_W - 1) / 2);
    const ramp = new THREE.Mesh(geo, [new THREE.MeshLambertMaterial({ color: '#b45309' }), new THREE.MeshLambertMaterial({ map: rampTex })]);
    ramp.position.set(x0, y0 + 0.05, z0); ramp.rotation.y = ang; ramp.castShadow = true; ramp.receiveShadow = true;
    scene.add(ramp);
  }
  // the yellow arrows
  const arrowTex = canvasTexture(128, 128, g => {
    g.fillStyle = '#f59e0b'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#fef08a';
    for (const y of [10, 70]) { g.beginPath(); g.moveTo(20, y + 40); g.lineTo(64, y); g.lineTo(108, y + 40); g.lineTo(108, y + 56); g.lineTo(64, y + 18); g.lineTo(20, y + 56); g.closePath(); g.fill(); }
  });
  arrowTex.wrapT = THREE.RepeatWrapping;
  const arrowMat = new THREE.MeshBasicMaterial({ map: arrowTex });
  for (const f of BOOSTS) {
    const i0 = at(f), mid = wrap(i0 + BOOST_LEN / 2), len = BOOST_LEN * t.step;
    const [x, y, z] = pointAt(t, mid, 0);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(9, len), arrowMat);
    m.rotation.order = 'YXZ'; m.rotation.y = heading(mid) - Math.PI / 2; m.rotation.x = -Math.PI / 2;
    m.position.set(x, y + 0.1, z);
    scene.add(m);
  }

  // --- the start arch and the shop's board ---
  {
    const [x0, y0, z0] = pointAt(t, 3, 0);
    for (const s of [-1, 1]) { const [x, , z] = pointAt(t, 3, s * (HALF_W + 1.5)); things.add(x, y0 + 4.5, z, 1.4, 9, 1.4, '#111827', heading(3)); }
    const sign = canvasTexture(512, 96, g => {
      g.fillStyle = '#111827'; g.fillRect(0, 0, 512, 96);
      for (let k = 0; k < 32; k++) { g.fillStyle = k % 2 ? '#fff' : '#111827'; g.fillRect(k * 16, 0, 16, 12); g.fillStyle = k % 2 ? '#111827' : '#fff'; g.fillRect(k * 16, 84, 16, 12); }
      g.font = '900 54px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#FFC300'; g.fillText('СТАРТ · ФІНІШ', 256, 50);
    });
    const banner = new THREE.Mesh(new THREE.BoxGeometry(2 * HALF_W + 4, 2.6, 0.6), [lambert('#111827'), lambert('#111827'), lambert('#111827'), lambert('#111827'), new THREE.MeshLambertMaterial({ map: sign }), new THREE.MeshLambertMaterial({ map: sign })]);
    banner.position.set(x0, y0 + 9, z0); banner.rotation.y = heading(3) + Math.PI / 2; banner.castShadow = true;
    scene.add(banner);
  }
  const board = (i: number, side: number, text: string, sub: string) => {
    const [x, , z] = pointAt(t, i, side * (FENCE + 7));
    const tex = canvasTexture(512, 256, g => {
      g.fillStyle = '#111827'; g.fillRect(0, 0, 512, 256);
      g.fillStyle = '#FFC300'; g.fillRect(0, 0, 512, 14); g.fillRect(0, 242, 512, 14);
      g.font = 'italic 900 110px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#FFC300'; g.fillText(text, 256, 110);
      g.font = 'bold 40px system-ui, sans-serif'; g.fillStyle = '#ffffff'; g.fillText(sub, 256, 195);
    });
    const m = new THREE.Mesh(new THREE.BoxGeometry(16, 8, 0.6), [lambert('#111827'), lambert('#111827'), lambert('#111827'), lambert('#111827'), new THREE.MeshLambertMaterial({ map: tex }), new THREE.MeshLambertMaterial({ map: tex })]);
    m.position.set(x, 9, z); m.rotation.y = heading(i) + Math.PI / 2; m.castShadow = true;
    scene.add(m);
    for (const d of [-5, 5]) {
      const p = new THREE.Mesh(box, lambert('#4b5563')); p.scale.set(0.7, 6, 0.7);
      p.position.set(x + Math.cos(heading(i)) * d, 3, z - Math.sin(heading(i)) * d); p.castShadow = true; scene.add(p);
    }
  };
  board(at(0.07), -1, 'ФОРСАЖ', 'шини · диски · АКБ');
  board(at(0.45), 1, 'ФОРСАЖ', 'гони сміливо!');
  board(at(0.84), -1, 'ФОРСАЖ', 'forsage-tires.com');

  // --- trees, flowers, clouds ---
  const trunks = new Blocks(scene, 400), leaves = new Blocks(scene, 1200), flowers = new Blocks(scene, 700, lambert('#fff'), box, false);
  let trees = 0;
  for (const s of spots) {
    if (s.d < FENCE + 6 || inPond(s.x, s.z)) continue;
    if (rnd() < 0.1 && trees < 380) {
      trees++;
      const x = s.x + (rnd() - 0.5) * 3, z = s.z + (rnd() - 0.5) * 3, h = 3 + rnd() * 3;
      trunks.add(x, h / 2, z, 1.2, h, 1.2, '#7c4a1e');
      const g = ['#2f8f2f', '#3aa23a', '#267a26'][Math.floor(rnd() * 3)];
      if (rnd() < 0.3) { // a fir
        leaves.add(x, h + 0.8, z, 5, 1.6, 5, g); leaves.add(x, h + 2.4, z, 3.6, 1.6, 3.6, g); leaves.add(x, h + 4, z, 2, 1.6, 2, g);
      } else {
        leaves.add(x, h + 1.6, z, 4.6, 3.4, 4.6, g); leaves.add(x + (rnd() - 0.5) * 2, h + 3.6, z + (rnd() - 0.5) * 2, 3, 2, 3, g);
        if (rnd() < 0.3) leaves.add(x + 1.4, h + 1.2, z + 1.6, 0.6, 0.6, 0.6, '#ef4444'); // an apple
      }
    } else if (s.d > HALF_W + 2.5 && rnd() < 0.18) {
      flowers.add(s.x + (rnd() - 0.5) * 4, 0.3, s.z + (rnd() - 0.5) * 4, 0.6, 0.6, 0.6, ['#f472b6', '#facc15', '#ffffff', '#a78bfa', '#f87171'][Math.floor(rnd() * 5)]);
    }
  }
  trunks.done(); leaves.done(); flowers.done();
  const clouds: THREE.Group[] = [];
  const cloudMat = lambert('#ffffff', { transparent: true, opacity: 0.92 });
  for (let k = 0; k < 14; k++) {
    const c = new THREE.Group();
    for (let j = 0; j < 4; j++) { const m = new THREE.Mesh(box, cloudMat); m.scale.set(8 + rnd() * 10, 3 + rnd() * 2, 6 + rnd() * 6); m.position.set(j * 6 - 9, rnd() * 2, (rnd() - 0.5) * 6); c.add(m); }
    c.position.set(-220 + rnd() * 440, 55 + rnd() * 25, -220 + rnd() * 300);
    scene.add(c); clouds.push(c);
  }

  // --- stars ---
  const starShape = new THREE.Shape();
  for (let k = 0; k < 10; k++) { const r = k % 2 ? 0.55 : 1.3, a = (k / 10) * Math.PI * 2 + Math.PI / 2; k ? starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const starGeo = new THREE.ExtrudeGeometry(starShape, { depth: 0.35, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 1 });
  starGeo.center();
  const starMat = new THREE.MeshLambertMaterial({ color: '#fcd34d', emissive: '#b45309', emissiveIntensity: 0.6 });
  const starMeshes = STARS.map(([f, lat]) => {
    const m = new THREE.Mesh(starGeo, starMat); const [x, y, z] = pointAt(t, at(f), lat);
    m.position.set(x, y + 1.6, z); m.castShadow = true; scene.add(m); return m;
  });

  // --- flying bits ---
  const bits: Bit[] = [];
  const bitMats = new Map<string, THREE.Material>();
  const spawn = (x: number, y: number, z: number, color: string, n: number, speed: number, size = 0.35, life = 0.8) => {
    if (!bitMats.has(color)) bitMats.set(color, new THREE.MeshBasicMaterial({ color }));
    for (let k = 0; k < n; k++) {
      let b = bits.find(q => q.life <= 0);
      if (!b) { if (bits.length > 260) return; b = { m: new THREE.Mesh(box), vx: 0, vy: 0, vz: 0, life: 0, spin: 0 }; scene.add(b.m); bits.push(b); }
      b.m.material = bitMats.get(color)!; b.m.visible = true;
      b.m.position.set(x, y, z); b.m.scale.setScalar(size);
      b.vx = (Math.random() - 0.5) * speed; b.vy = Math.random() * speed * 0.8 + 1; b.vz = (Math.random() - 0.5) * speed;
      b.life = life * (0.6 + Math.random() * 0.6); b.spin = (Math.random() - 0.5) * 10;
    }
  };
  const confetti = (x: number, y: number, z: number) => {
    for (const c of ['#ef4444', '#3b82f6', '#22c55e', '#facc15', '#a855f7', '#ec4899']) spawn(x, y + 10, z, c, 20, 9, 0.3, 3);
  };

  // --- cars ---
  const models = new Map<string, CarModel>();
  const addCar = (id: string, color: string, name?: string) => { const m = makeCar(color, name); scene.add(m.group); models.set(id, m); return m; };

  // --- the camera behind my car ---
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  let camReady = false, camYaw = 0;
  const resize = () => {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.fov = w < h ? 78 : 64; camera.updateProjectionMatrix();
  };
  resize();

  let clock = 0;
  /** a weak phone: fewer pixels first, then no shadows (so the game stays smooth) */
  const quality = { frames: 0, time: 0, level: 0 };
  const checkSpeed = (dt: number) => {
    if (quality.level >= 2) return;
    quality.frames++; quality.time += dt;
    if (quality.time < 2) return;
    const fps = quality.frames / quality.time;
    quality.frames = 0; quality.time = 0;
    if (fps < 42) {
      quality.level++;
      if (quality.level === 1) { renderer.setPixelRatio(1); resize(); }
      else { renderer.shadowMap.enabled = false; sun.castShadow = false; scene.traverse(o => { const m = o as THREE.Mesh; if (m.material) ([] as THREE.Material[]).concat(m.material).forEach(x => { x.needsUpdate = true; }); }); }
    } else quality.level = 2; // fast enough: stop checking
  };
  /**
   * Draw one frame. `cars`: what to draw (positions already smoothed), `me`: my car (the camera follows it),
   * `intro`: 1 → 0 during the countdown (the camera flies from the front to behind the car).
   */
  const frame = (cars: Car[], me: Car | undefined, dt: number, myStars: StarClock | undefined, intro = 0) => {
    clock += dt;
    checkSpeed(dt);
    for (const c of cars) {
      const m = models.get(c.id); if (!m) continue;
      m.group.position.set(c.x, c.y, c.z);
      m.group.rotation.y = -c.h;
      m.body.rotation.x = c.steerShown * 0.07;                       // leans in turns
      m.body.rotation.z = c.air ? Math.max(-0.3, Math.min(0.3, c.vy * 0.03)) : 0;
      m.body.position.y = -(c.bounce || 0) * 0.35 * Math.cos(clock * 30) * (c.bounce || 0); // springs after a landing
      if (m.label) { // the name stays readable near and far
        const d = camera.position.distanceTo(m.group.position);
        const k = c === me ? 0.6 : Math.max(0.8, Math.min(3.2, d / 16)); // mine: small and low, so it does not hide the road
        m.label.scale.set(4 * k, 1.25 * k, 1);
        m.label.position.y = 4.2 + k * 0.6;
      }
      m.wheels.forEach(w => { w.rotation.z = -c.wheel; });
      m.front.forEach(f => { f.rotation.y = -c.steerShown * 0.45; });
      const boosting = c.boost > 0 || c.starBoost > 0;
      m.flame.forEach((f, k) => { f.visible = boosting; f.scale.x = 0.6 + Math.random() * 0.8; (f.material as THREE.MeshBasicMaterial).color.set(k % 2 ? '#fde047' : '#fb923c'); });
      m.group.visible = c.blink > 0 ? Math.floor(clock * 10) % 2 === 0 : true;
      // dust on the grass, sparks while boosting
      if (!c.air && Math.abs(c.lat) > HALF_W + 0.5 && c.speed > 6 && Math.random() < 0.5) spawn(c.x - Math.cos(c.h) * 2, c.y + 0.3, c.z - Math.sin(c.h) * 2, '#a16207', 1, 3, 0.5, 0.6);
      if (boosting && Math.random() < 0.6) spawn(c.x - Math.cos(c.h) * 2.5, c.y + 0.8, c.z - Math.sin(c.h) * 2.5, Math.random() < 0.5 ? '#fb923c' : '#fde047', 1, 2, 0.35, 0.35);
    }
    // stars turn and bob; the ones I took are hidden for a while
    starMeshes.forEach((s, k) => {
      const hidden = myStars ? myStars[k] > 0 : false;
      s.visible = !hidden;
      s.rotation.y = clock * 2.5 + k; s.position.y = t.y[at(STARS[k][0])] + 1.7 + Math.sin(clock * 3 + k) * 0.25;
    });
    arrowTex.offset.y = -clock * 1.5;
    clouds.forEach((c, k) => { c.position.x += dt * (1 + (k % 3)); if (c.position.x > 240) c.position.x = -240; });
    for (const b of bits) {
      if (b.life <= 0) continue;
      b.life -= dt; b.vy -= 18 * dt;
      b.m.position.x += b.vx * dt; b.m.position.y += b.vy * dt; b.m.position.z += b.vz * dt;
      b.m.rotation.x += b.spin * dt; b.m.rotation.y += b.spin * dt;
      if (b.m.position.y < 0.1) { b.m.position.y = 0.1; b.vy *= -0.3; b.vx *= 0.7; b.vz *= 0.7; }
      if (b.life <= 0) b.m.visible = false;
    }
    // camera
    if (me) {
      // the camera turns after the kart smoothly (no jerks when it steers or slides)
      if (!camReady) camYaw = me.h;
      camYaw += (((me.h - camYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * (1 - Math.exp(-dt * 3.5));
      const fx = Math.cos(camYaw), fz = Math.sin(camYaw);
      const back = 11 + Math.min(4, me.speed * 0.08);
      const want = new THREE.Vector3(me.x - fx * back, me.y + 5.5, me.z - fz * back);
      const look = new THREE.Vector3(me.x + fx * 7, me.y + 1.5, me.z + fz * 7);
      if (intro > 0) { // during the countdown: from the front and the side to behind
        const a = intro * Math.PI * 0.9;
        const ca = Math.cos(a), sa = Math.sin(a);
        want.set(me.x - (fx * ca - fz * sa) * back, me.y + 4 + intro * 2, me.z - (fz * ca + fx * sa) * back);
        look.set(me.x, me.y + 1.5, me.z);
      }
      if (!camReady) { camPos.copy(want); camLook.copy(look); camReady = true; }
      const k = 1 - Math.exp(-dt * (intro > 0 ? 6 : 5));
      camPos.lerp(want, k); camLook.lerp(look, 1 - Math.exp(-dt * 8));
      camera.position.copy(camPos); camera.lookAt(camLook);
      sun.position.set(me.x + 40, 80, me.z + 25); sun.target.position.set(me.x, 0, me.z);
    }
    renderer.render(scene, camera);
  };

  const dispose = () => {
    renderer.dispose();
    scene.traverse(o => { const m = o as THREE.Mesh; if (m.geometry && m.geometry !== box) m.geometry.dispose(); });
  };

  return { frame, addCar, resize, dispose, spawn, confetti, models };
};
