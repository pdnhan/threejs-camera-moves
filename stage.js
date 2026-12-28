// The set: two small worlds, a compositor for focus, blur and transitions, and the "on set" view.
// draw() resets everything, calls move.run(s, t), then renders, so any t can be drawn in any order.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const MAX_W = 1600, MAX_H = 900;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (x, a, b) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };

// Seeded random numbers: the town is identical on every load.
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const lambert = (color, extra) => new THREE.MeshLambertMaterial({ color, ...extra });
function mesh(geo, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}

// Collects transforms, then becomes one InstancedMesh (one draw call).
class Batch {
  constructor(geo, mat, { cast = true, receive = true } = {}) {
    Object.assign(this, { geo, mat, cast, receive, items: [] });
  }
  add(x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, color = null, rx = 0) {
    this.items.push([x, y, z, sx, sy, sz, ry, color, rx]);
  }
  build(parent) {
    const im = new THREE.InstancedMesh(this.geo, this.mat, this.items.length);
    const o = new THREE.Object3D(), c = new THREE.Color();
    o.rotation.order = 'YXZ';
    this.items.forEach(([x, y, z, sx, sy, sz, ry, color, rx], i) => {
      o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(rx, ry, 0);
      o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      if (color !== null) im.setColorAt(i, c.set(color));
    });
    im.castShadow = this.cast; im.receiveShadow = this.receive;
    im.frustumCulled = false;
    parent.add(im);
    return im;
  }
}

// ---------- figures ----------
// Built facing +z, 1.8 m tall. walk() and wave() pose the limbs; nothing is animated over time here.
function makeFigure({ coat, trim, legs = 0x2a2f4a, hair = 0x2b1d1a, skin = 0xf0b48c, hat = null }) {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const M = { coat: lambert(coat, { side: THREE.DoubleSide }), trim: lambert(trim), legs: lambert(legs), hair: lambert(hair), skin: lambert(skin), shoe: lambert(0x1c1a24), eye: new THREE.MeshBasicMaterial({ color: 0x1a1420 }) };
  const profile = [[0.27, 0.6], [0.275, 0.63], [0.235, 0.85], [0.2, 1.05], [0.205, 1.22], [0.185, 1.33], [0.12, 1.41], [0.07, 1.44]];
  const coatMesh = mesh(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 28), M.coat, 0, 0, 0, body);
  coatMesh.scale.z = 0.8;
  for (const y of [0.88, 1.03, 1.18]) mesh(new THREE.SphereGeometry(0.016, 10, 8), M.trim, 0, y, lerp(0.19, 0.166, (y - 0.88) / 0.3), body);
  const scarf = mesh(new THREE.TorusGeometry(0.105, 0.048, 12, 28), M.trim, 0, 1.415, 0.005, body);
  scarf.rotation.x = Math.PI / 2;
  const tail = mesh(new THREE.CapsuleGeometry(0.038, 0.2, 4, 10), M.trim, 0.085, 1.29, 0.155, body);
  tail.rotation.set(-0.08, 0, 0.12); tail.scale.z = 0.5;

  const head = new THREE.Group();
  head.position.set(0, 1.605, 0);
  body.add(head);
  const skull = mesh(new THREE.SphereGeometry(0.155, 32, 24), M.skin, 0, 0, 0, head);
  skull.scale.set(0.96, 1.06, 0.98);
  for (const s of [-1, 1]) {
    mesh(new THREE.SphereGeometry(0.0165, 14, 12), M.eye, s * 0.054, 0.012, 0.141, head).scale.set(1, 1.3, 0.6);
    const brow = mesh(new THREE.CapsuleGeometry(0.0055, 0.032, 3, 8), M.hair, s * 0.055, 0.056, 0.141, head);
    brow.rotation.z = Math.PI / 2 - s * 0.14;
    mesh(new THREE.SphereGeometry(0.026, 12, 10), M.skin, s * 0.15, -0.005, 0, head);
    const cheek = mesh(new THREE.SphereGeometry(0.024, 14, 10), lambert(0xf08f74), s * 0.088, -0.04, 0.116, head);
    cheek.scale.set(1, 0.75, 0.35); cheek.rotation.y = s * 0.6;
  }
  mesh(new THREE.SphereGeometry(0.02, 12, 10), lambert(0xe79f78), 0, -0.02, 0.155, head);
  const mouth = mesh(new THREE.TorusGeometry(0.03, 0.0052, 8, 16, Math.PI * 0.8), lambert(0x8e3b34), 0, -0.052, 0.137, head);
  mouth.rotation.z = Math.PI * 1.1;
  const cap = mesh(new THREE.SphereGeometry(0.17, 32, 18, 0, TAU, 0, Math.PI * 0.55), M.hair, 0, 0.012, -0.014, head);
  cap.rotation.x = -0.42;
  if (hat !== null) {
    const H = lambert(hat);
    mesh(new THREE.SphereGeometry(0.18, 32, 16, 0, TAU, 0, Math.PI * 0.42), H, 0, 0.03, -0.012, head).rotation.x = -0.16;
    const brim = mesh(new THREE.TorusGeometry(0.17, 0.026, 12, 32), H, 0, 0.075, -0.006, head);
    brim.rotation.x = Math.PI / 2 - 0.16;
    mesh(new THREE.SphereGeometry(0.045, 14, 12), M.trim, 0, 0.225, -0.04, head);
  } else {
    mesh(new THREE.SphereGeometry(0.15, 20, 16), M.hair, 0, -0.07, -0.065, head).scale.set(1.08, 1, 0.75);
  }

  const limb = (x, y, r, len, mat, endMat, end) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0); body.add(pivot);
    mesh(new THREE.CapsuleGeometry(r, len, 5, 14), mat, 0, -len / 2, 0, pivot);
    const tip = mesh(new THREE.SphereGeometry(end === 'shoe' ? 0.085 : 0.055, 14, 12), endMat, 0, -len - (end === 'shoe' ? 0.04 : 0.075), end === 'shoe' ? 0.045 : 0, pivot);
    if (end === 'shoe') tip.scale.set(0.85, 0.65, 1.45);
    return pivot;
  };
  const armL = limb(0.205, 1.31, 0.058, 0.42, M.coat, M.skin), armR = limb(-0.205, 1.31, 0.058, 0.42, M.coat, M.skin);
  const legL = limb(0.09, 0.78, 0.072, 0.68, M.legs, M.shoe, 'shoe'), legR = limb(-0.09, 0.78, 0.072, 0.68, M.legs, M.shoe, 'shoe');
  const parts = [body, head, armL, armR, legL, legR];

  root.reset = () => {
    root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.visible = true;
    for (const p of parts) p.rotation.set(0, 0, 0);
    body.position.y = 0; armL.rotation.z = 0.14; armR.rotation.z = -0.14;
  };
  root.idle = (sec) => {
    const b = Math.sin(sec * 2);
    armL.rotation.z = 0.15 + b * 0.012; armR.rotation.z = -0.15 - b * 0.012;
    head.rotation.set(b * 0.012, Math.sin(sec * 0.7) * 0.07, 0);
  };
  root.walk = (phase) => {
    const k = Math.sin(phase * TAU) * 0.55;
    legL.rotation.x = k; legR.rotation.x = -k;
    armL.rotation.x = -k * 0.9; armR.rotation.x = k * 0.9;
    body.position.y = -0.045 * Math.abs(Math.sin(phase * TAU));
    body.rotation.x = 0.04;
  };
  root.wave = (phase) => { armR.rotation.set(0, 0, -2.65 + Math.sin(phase * TAU) * 0.3); };
  root.leap = (k) => { // 0 standing .. 1 full split leap
    legL.rotation.x = lerp(legL.rotation.x, -1.25, k); legR.rotation.x = lerp(legR.rotation.x, 1.15, k);
    armL.rotation.set(lerp(armL.rotation.x, -2.5, k), 0, lerp(0.14, 0.4, k));
    armR.rotation.set(lerp(armR.rotation.x, -2.5, k), 0, -lerp(0.14, 0.4, k));
  };
  root.cheer = (k) => { armL.rotation.z = lerp(0.15, 2.5, k); armR.rotation.z = -lerp(0.15, 2.5, k); };
  root.copyPose = (from) => {
    root.position.copy(from.position); root.rotation.copy(from.rotation); root.visible = from.visible;
    parts.forEach((p, i) => { p.rotation.copy(from.parts[i].rotation); p.position.copy(from.parts[i].position); });
  };
  root.parts = parts;
  root.reset();
  return root;
}

// ---------- totem: a lathe whose outline goes from pine tree to rocket ----------
function makeTotem() {
  const N = 72, R = 36, H = 3.4;
  const geo = new THREE.LatheGeometry(Array.from({ length: N }, (_, i) => new THREE.Vector2(0.3, i / (N - 1))), R);
  const pos = geo.attributes.position, col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  geo.setAttribute('color', col);
  const C = (h) => new THREE.Color(h);
  const bark = C(0x7a4a32), leafA = C(0x2c7a58), leafB = C(0x4fa36b), cream = C(0xfff3df), red = C(0xff4b2e), steel = C(0x59627a), c = C(0), d = C(0);
  let last = -1;
  const pine = (v) => {
    if (v < 0.14) return 0.15;
    const q = (v - 0.14) / 0.86 * 3, tier = Math.min(2, Math.floor(q)), u = q - tier;
    return tier === 2 ? 0.62 * (1 - u) : lerp([1.05, 0.84][tier], [0.42, 0.3][tier], u);
  };
  const rocket = (v) => (v < 0.07 ? lerp(0.36, 0.24, v / 0.07) : v < 0.14 ? 0.44 : v < 0.55 ? lerp(0.46, 0.56, Math.sin((v - 0.14) / 0.41 * Math.PI / 2)) : 0.56 * Math.sqrt(Math.max(0, 1 - ((v - 0.55) / 0.45) ** 2)));
  const finMat = lambert(0xff4b2e);
  const fin = new THREE.Shape(); fin.moveTo(0, 0.1); fin.lineTo(0.62, -0.32); fin.lineTo(0.62, 0.12); fin.quadraticCurveTo(0.4, 0.75, 0, 1.05);
  const finGeo = new THREE.ExtrudeGeometry(fin, { depth: 0.07, bevelEnabled: false });
  const make = () => {
    const g = new THREE.Group();
    mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0, 0, 0, g);
    g.fins = [0, 1, 2, 3].map((i) => {
      const p = new THREE.Group(); p.rotation.y = i * TAU / 4 + 0.5; g.add(p);
      mesh(finGeo, finMat, 0.36, 0.3, -0.035, p); return p;
    });
    g.port = mesh(new THREE.TorusGeometry(0.17, 0.045, 12, 28), finMat, 0, 2.05, 0.52, g);
    g.glass = mesh(new THREE.CircleGeometry(0.16, 28), new THREE.MeshBasicMaterial({ color: 0x7fd6f2 }), 0, 2.05, 0.55, g);
    g.visible = false;
    return g;
  };
  const set = (k, groups) => {
    if (k !== last) {
      last = k;
      for (let j = 0; j <= R; j++) for (let i = 0; i < N; i++) {
        const v = i / (N - 1), r = lerp(pine(v), rocket(v), k), a = j / R * TAU, n = j * N + i;
        pos.setXYZ(n, Math.sin(a) * r, v * H + 0.02, Math.cos(a) * r);
        const u = v < 0.14 ? 0 : ((v - 0.14) / 0.86 * 3) % 1;
        c.copy(v < 0.14 ? bark : d.copy(leafA).lerp(leafB, u));
        d.copy(v < 0.14 ? steel : v > 0.74 ? red : v > 0.2 && v < 0.25 ? red : cream);
        c.lerp(d, k); col.setXYZ(n, c.r, c.g, c.b);
      }
      pos.needsUpdate = col.needsUpdate = true;
      geo.computeVertexNormals();
    }
    const f = smooth(k, 0.45, 1);
    for (const g of groups) {
      for (const p of g.fins) { p.scale.setScalar(Math.max(0.001, f)); p.visible = f > 0; }
      g.port.visible = g.glass.visible = f > 0; g.port.scale.setScalar(Math.max(0.001, f)); g.glass.scale.setScalar(Math.max(0.001, f));
    }
  };
  return { make, set };
}

function makeSky(fragment, uniforms) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 vDir; ${fragment}`,
  }));
  sky.renderOrder = -10; sky.frustumCulled = false;
  return sky;
}

// ---------- world A: the town ----------
function makeTown() {
  const scene = new THREE.Scene(), rnd = seeded(11), pick = (a) => a[Math.floor(rnd() * a.length)];
  const box = new THREE.BoxGeometry(1, 1, 1), flat = new THREE.PlaneGeometry(1, 1);
  scene.fog = new THREE.Fog(0xffffff, 45, 270);

  const U = { top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, sun: { value: new THREE.Vector3(0, 1, 0) }, stars: { value: 0 } };
  const sky = makeSky(`uniform vec3 top, low, glow, sun; uniform float stars;
    float h(vec3 p){ return fract(sin(dot(p, vec3(12.99,78.23,37.7)))*43758.5); }
    void main(){ vec3 d = normalize(vDir); float y = clamp(d.y, 0., 1.);
      vec3 c = mix(low, top, pow(y, .55)); float s = max(dot(d, normalize(sun)), 0.);
      c += glow * (pow(s, 7.) * .35 + pow(s, 60.) * .5) + smoothstep(.9988, .9992, s) * glow * 2.;
      vec3 q = floor(d * 150.); c += stars * step(.9985, h(q)) * smoothstep(.1, .5, y) * .8;
      gl_FragColor = vec4(c, 1.);
      #include <colorspace_fragment>
    }`, U);
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 140 });
  scene.add(hemi, sun, sun.target);

  // Ground, roads and the paved circle the hero stands on
  const layer = (geo, color, y, x = 0, z = 0) => { const m = mesh(geo, lambert(color), x, y, z, scene); m.rotation.x = -Math.PI / 2; m.castShadow = false; return m; };
  layer(new THREE.CircleGeometry(420, 48), 0x86a872, -0.06);
  layer(new THREE.PlaneGeometry(294, 294), 0x6f7080, 0);
  layer(new THREE.CircleGeometry(6.3, 64), 0xe9d8ba, 0.02);
  layer(new THREE.RingGeometry(5.7, 6.0, 64), 0xc4724f, 0.035);
  layer(new THREE.RingGeometry(3.1, 3.3, 64), 0xc4724f, 0.035);
  layer(new THREE.CircleGeometry(1.05, 48), 0xd9b98c, 0.035);
  const spokes = new Batch(box, lambert(0xcfb48c), { cast: false });
  for (let i = 0; i < 24; i++) { const a = i / 24 * TAU; spokes.add(Math.sin(a) * 4.5, 0.03, Math.cos(a) * 4.5, 0.07, 0.012, 2.4, a); }
  for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; spokes.add(Math.sin(a) * 2.1, 0.03, Math.cos(a) * 2.1, 0.07, 0.012, 2.0, a); }
  spokes.build(scene);

  const paint = new Batch(box, lambert(0xf4efe6), { cast: false });
  const kerb = new Batch(box, lambert(0xffffff), { cast: false });
  const walls = new Batch(box, lambert(0xffffff)), roofs = new Batch(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4), lambert(0xffffff, { flatShading: true })), slabs = new Batch(box, lambert(0xffffff));
  const winDark = lambert(0x3d567c), winLit = lambert(0x4a6286, { emissive: 0xffb85c, emissiveIntensity: 0 });
  const panes = [new Batch(flat, winDark, { cast: false }), new Batch(flat, winLit, { cast: false })];
  const frames = new Batch(flat, lambert(0xfff6e6), { cast: false }), awnings = new Batch(box, lambert(0xffffff)), doors = new Batch(flat, lambert(0x6b3b34), { cast: false });
  const trunks = new Batch(new THREE.CylinderGeometry(0.09, 0.14, 1, 8), lambert(0x7a5140)), leaves = new Batch(new THREE.IcosahedronGeometry(1, 2), lambert(0xffffff));
  const poles = new Batch(new THREE.CylinderGeometry(0.045, 0.07, 1, 10), lambert(0x2c3a4f)), bulbMat = lambert(0xfff1cf, { emissive: 0xffd28a, emissiveIntensity: 0.1 }), bulbs = new Batch(new THREE.SphereGeometry(0.2, 14, 12), bulbMat);
  const footprints = [];

  const tree = (x, z, s = 1) => {
    const c = pick([0x5f9a5a, 0x77ab5c, 0x4c8a62, 0xd99a4a, 0x86b465]);
    trunks.add(x, 0.8 * s, z, s, 1.7 * s, s);
    leaves.add(x, 2.3 * s, z, 1.05 * s, 1.15 * s, 1.05 * s, rnd() * 6, c);
    leaves.add(x + 0.5 * s, 1.95 * s, z + 0.25 * s, 0.7 * s, 0.7 * s, 0.7 * s, rnd() * 6, c);
    leaves.add(x - 0.45 * s, 2.75 * s, z - 0.2 * s, 0.68 * s, 0.7 * s, 0.68 * s, rnd() * 6, c);
  };
  const lamp = (x, z) => { poles.add(x, 1.75, z, 1, 3.5, 1); bulbs.add(x, 3.6, z); };
  const building = (x, z, w, d, h, near) => {
    const wall = pick([0xf6dfbd, 0xe9a27e, 0xf0c3b1, 0x7fb3b0, 0xf4ead6, 0xdd8264, 0xf2cf87, 0xa9c4cc]);
    walls.add(x, h / 2, z, w, h, d, 0, wall);
    footprints.push([x, z, w, d, h]);
    if (rnd() < 0.62) roofs.add(x, h + 0.95, z, w + 0.7, 1.9, d + 0.7, 0, pick([0xb3503c, 0xc9644a, 0x8b4a4a, 0x566a86]));
    else { slabs.add(x, h + 0.12, z, w + 0.35, 0.34, d + 0.35, 0, 0xfff3df); slabs.add(x + w * 0.2, h + 0.7, z - d * 0.15, 1.3, 1, 1.3, 0, 0xc9b9a6); }
    const awning = pick([0xff5a3c, 0x2f8f8a, 0xf2b134, 0x3f5fae]);
    for (const [nx, nz, len, off] of [[0, 1, w, d / 2], [0, -1, w, d / 2], [1, 0, d, w / 2], [-1, 0, d, w / 2]]) {
      const ry = Math.atan2(nx, nz), cols = Math.max(2, Math.round(len / 1.9));
      const put = (b, u, y, sx, sy, out) => b.add(x + nx * (off + out) + (nz ? u : 0), y, z + nz * (off + out) + (nx ? u : 0), sx, sy, 1, ry);
      for (let y = 3.75; y < h - 0.8; y += 2.5) for (let i = 0; i < cols; i++) {
        const u = ((i + 0.5) / cols - 0.5) * len;
        if (near) put(frames, u, y, 1.06, 1.56, 0.03);
        put(panes[rnd() < 0.55 ? 1 : 0], u, y, 0.84, 1.32, 0.06);
      }
      put(panes[1], -len * 0.14, 1.35, len * 0.52, 1.7, 0.05); put(doors, len * 0.31, 1.15, 0.95, 2.1, 0.05);
      const ax = x + nx * (off + 0.45), az = z + nz * (off + 0.45);
      awnings.add(ax, 2.5, az, len * 0.86, 0.09, 1.0, ry, awning, 0.32);
    }
  };

  for (let i = -5; i < 5; i++) for (let j = -5; j < 5; j++) {
    const cx = i * 28 + 14, cz = j * 28 + 14, near = Math.abs(cx) < 45 && Math.abs(cz) < 60;
    kerb.add(cx, 0.08, cz, 14, 0.18, 14, 0, 0xd8cdc0);
    if (i === -1 && j === 0) { // a park keeps the hero in the sun
      kerb.add(cx, 0.12, cz, 12.4, 0.18, 12.4, 0, 0x8fb56c);
      for (const [x, z, s] of [[-9.4, 10, 1.1], [-13, 9.3, 1.4], [-17.5, 11, 1.2], [-10, 15.5, 1.3], [-15, 16, 1.5], [-19, 18, 1.2], [-11.5, 19.5, 1.2]]) tree(x, z, s);
      continue;
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      if (i === -1 && j === -2 && sx === 1 && sz === 1) continue; // the clock tower goes here
      if (!near && rnd() < 0.08) { tree(cx + sx * 3, cz + sz * 3, 1.7); continue; }
      building(cx + sx * 2.85, cz + sz * 2.85, 5 + rnd() * 0.6, 5 + rnd() * 0.6, 5.2 + Math.floor(rnd() * 4) * 2.5 * (Math.abs(cx) > 40 ? 1.2 : 0.8), near);
    }
    for (const s of [-1, 1]) {
      if (near || rnd() < 0.6) { tree(cx + s * 6.35, cz + 1.6, 0.78 + rnd() * 0.25); tree(cx - 1.4, cz + s * 6.35, 0.78 + rnd() * 0.25); }
      if (near) { lamp(cx + s * 6.5, cz - 6.2); lamp(cx + s * 6.5, cz + 6.2); }
    }
  }
  for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) {
    const x = i * 28, z = j * 28;
    for (let k = 0; k < 6; k++) { // zebra crossings on all four arms, then lane dashes
      const u = -5.6 + k * 2.24;
      paint.add(x + u, 0.015, z + 9, 1.1, 0.02, 2.2); paint.add(x + u, 0.015, z - 9, 1.1, 0.02, 2.2);
      paint.add(x + 9, 0.015, z + u, 2.2, 0.02, 1.1); paint.add(x - 9, 0.015, z + u, 2.2, 0.02, 1.1);
    }
    for (const u of [12, 14.7, 17.4]) { paint.add(x, 0.015, z + u - 0.7, 0.16, 0.02, 1.4); paint.add(x + u - 0.7, 0.015, z, 1.4, 0.02, 0.16); }
  }

  // Clock tower: the landmark the tilt climbs
  const tower = new THREE.Group(); tower.position.set(-9.9, 0, -38.2); scene.add(tower);
  footprints.push([-9.9, -38.2, 5, 5, 26]);
  mesh(box, lambert(0xf4dfc0), 0, 9.5, 0, tower).scale.set(4.6, 19, 4.6);
  mesh(box, lambert(0xd9785a), 0, 19.2, 0, tower).scale.set(5.3, 0.7, 5.3);
  mesh(box, lambert(0xf8ead0), 0, 21.6, 0, tower).scale.set(4.7, 4.4, 4.7);
  mesh(new THREE.ConeGeometry(3.9, 5.4, 4).rotateY(Math.PI / 4), lambert(0x3c7f86, { flatShading: true }), 0, 26.4, 0, tower);
  mesh(new THREE.SphereGeometry(0.35, 14, 12), lambert(0xffc94a), 0, 29.3, 0, tower);
  for (let y = 5; y < 18; y += 4) mesh(flat, winDark, 0, y, 2.33, tower).scale.set(0.9, 2.1, 1);
  for (const ry of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const face = new THREE.Group(); face.rotation.y = ry; face.position.y = 21.6; tower.add(face);
    mesh(new THREE.CircleGeometry(1.75, 40), lambert(0x33445e), 0, 0, 2.38, face); mesh(new THREE.CircleGeometry(1.5, 40), bulbMat, 0, 0, 2.42, face);
  }
  const clockHands = [];
  for (const ry of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const face = new THREE.Group(); face.rotation.y = ry; face.position.y = 21.6; tower.add(face);
    for (const [len, w] of [[0.85, 0.2], [1.25, 0.12]]) { const p = new THREE.Group(); p.position.z = 2.47; face.add(p); mesh(box, lambert(0x22304a), 0, len / 2 - 0.1, 0, p).scale.set(w, len, 0.04); clockHands.push(p); }
  }

  for (const b of [paint, kerb, walls, roofs, slabs, frames, ...panes, awnings, doors, trunks, leaves, poles, bulbs]) b.build(scene);

  // Hills on the horizon
  const hills = new Batch(new THREE.SphereGeometry(1, 28, 14), lambert(0xffffff), { cast: false, receive: false });
  for (let i = 0; i < 34; i++) { const a = i / 34 * TAU + rnd() * 0.1, r = 215 + rnd() * 60; hills.add(Math.sin(a) * r, -6, Math.cos(a) * r, 34 + rnd() * 34, 20 + rnd() * 26, 34 + rnd() * 20, 0, pick([0x6f9c84, 0x7fa98a, 0x6d93a0])); }
  hills.build(scene);

  // Clouds
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.35, fog: false });
  const clouds = Array.from({ length: 11 }, (_, i) => {
    const g = new THREE.Group(), b = new Batch(new THREE.SphereGeometry(1, 18, 12), cloudMat, { cast: false, receive: false }), n = 5;
    for (let k = 0; k < n; k++) { const u = (k - 2) / 2, r = 6.5 * (1 - 0.5 * Math.abs(u)) * (0.85 + rnd() * 0.4); b.add(u * 14, r * 0.35, rnd() * 4, r * 1.3, r * 0.75, r); }
    b.build(g); g.userData = { x: -210 + i * 42, speed: 2 + rnd() * 2 };
    g.position.set(0, 62 + rnd() * 48, -205 - rnd() * 60); g.scale.setScalar(0.8 + rnd() * 0.7); scene.add(g);
    return g;
  });

  // Traffic and pedestrians
  const cars = [];
  const carColors = [0xf2b134, 0x2f8f8a, 0xf4ead6, 0xd9533c, 0x3f5fae, 0x8fb8c9];
  for (let k = 0; k < 26; k++) {
    const alongX = k % 2 === 0, road = [0, 0, -28, 28, -56, 0, -84][k % 7] , dir = k % 4 < 2 ? 1 : -1;
    const g = new THREE.Group(), paintMat = lambert(carColors[k % 6]);
    mesh(new THREE.CapsuleGeometry(0.62, 2.5, 5, 14).rotateX(Math.PI / 2), paintMat, 0, 0.68, 0, g).scale.set(1.35, 0.72, 1);
    mesh(new THREE.CapsuleGeometry(0.55, 1.05, 5, 14).rotateX(Math.PI / 2), winDark, 0, 1.12, -0.15, g).scale.set(1.2, 0.85, 1);
    mesh(box, paintMat, 0, 1.58, -0.15, g).scale.set(0.95, 0.06, 1.3);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 16).rotateZ(Math.PI / 2), lambert(0x20202c), sx * 0.76, 0.34, sz * 1.05, g);
    for (const sx of [-1, 1]) { mesh(new THREE.SphereGeometry(0.12, 10, 8), bulbMat, sx * 0.5, 0.72, 1.82, g); mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xe8402c }), sx * 0.5, 0.75, -1.83, g); }
    g.userData = { alongX, lane: road + 4.5 * (alongX ? dir : -dir), dir, start: rnd() * 240, speed: 7 + rnd() * 3 };
    scene.add(g); cars.push(g);
  }
  const walkers = Array.from({ length: 12 }, (_, i) => {
    const g = new THREE.Group();
    mesh(new THREE.CapsuleGeometry(0.2, 0.9, 5, 12), lambert(pick([0x3f5fae, 0xf2b134, 0x2f8f8a, 0xf0c3b1, 0x7a4a6a])), 0, 0.75, 0, g);
    mesh(new THREE.SphereGeometry(0.16, 14, 12), lambert(pick([0xf0b48c, 0xb87850, 0x8a5638])), 0, 1.58, 0, g);
    g.userData = { arm: i % 4, off: (i * 5.1) % 26, side: (i % 3 - 1) * 0.6, dir: i % 2 ? 1 : -1 };
    scene.add(g); return g;
  });
  const city = (sec, live) => {
    for (const g of cars) {
      const c = g.userData, p = ((((c.start + c.dir * c.speed * sec) % 240) + 240) % 240) - 120;
      g.position.set(c.alongX ? p : c.lane, 0, c.alongX ? c.lane : p);
      g.rotation.y = c.alongX ? c.dir * Math.PI / 2 : c.dir > 0 ? 0 : Math.PI;
      g.visible = live || g.position.x ** 2 + g.position.z ** 2 > 16 ** 2; // parked cars stay clear of the shot
    }
    for (const g of walkers) {
      const w = g.userData, p = ((((w.off + w.dir * 1.3 * sec) % 26) + 26) % 26) - 13, a = 9 + w.side;
      const [x, z] = w.arm === 0 ? [p, -a] : w.arm === 1 ? [p, a] : w.arm === 2 ? [a, p] : [-a, p];
      g.position.set(x, Math.abs(Math.sin(sec * 7 + w.off)) * 0.05 + (Math.abs(p) > 7 ? 0.17 : 0), z);
      g.visible = live || w.arm === 0;
    }
    for (const g of clouds) g.position.x = ((((g.userData.x + 210 + g.userData.speed * sec * 1.4) % 460) + 460) % 460) - 230;
  };

  // Things a move can switch on
  const foreground = new THREE.Group(), hedge = new THREE.Group();
  for (let x = -9; x <= 9; x += 3) {
    if (x % 6 === 0) { mesh(new THREE.CylinderGeometry(0.05, 0.08, 3.6, 12), lambert(0x2c3a4f), x, 1.8, 3.6, foreground); mesh(new THREE.SphereGeometry(0.22, 16, 12), bulbMat, x, 3.7, 3.6, foreground); } else {
      mesh(new THREE.CylinderGeometry(0.36, 0.26, 0.55, 20), lambert(0xc4633f), x, 0.28, 3.6, foreground);
      for (const [dx, dy, r] of [[0, 0.75, 0.34], [0.2, 0.62, 0.24], [-0.22, 0.65, 0.25]]) mesh(new THREE.IcosahedronGeometry(r, 2), lambert(0x5f9a5a), x + dx, dy, 3.6, foreground);
      for (let k = 0; k < 6; k++) mesh(new THREE.SphereGeometry(0.05, 8, 6), lambert(k % 2 ? 0xffd9e0 : 0xff7a5c), x + Math.cos(k * 1.05) * 0.27, 0.8 + 0.12 * Math.sin(k * 2.3), 3.6 + Math.sin(k * 1.05) * 0.27, foreground);
    }
  }
  mesh(box, lambert(0xe39a72), 0, 0.45, 3.6, hedge).scale.set(26, 0.9, 0.4);
  mesh(box, lambert(0xfff0d8), 0, 0.93, 3.6, hedge).scale.set(26, 0.12, 0.56);
  const tufts = new Batch(new THREE.IcosahedronGeometry(0.2, 1), lambert(0xffffff));
  for (let i = 0; i < 90; i++) tufts.add(-12.8 + i * 0.29, 1.03 + rnd() * 0.05, 3.55 + rnd() * 0.1, 1, 0.55 + rnd() * 0.3, 1, rnd() * 6, pick([0x5f9a5a, 0x77ab5c, 0x4c8a62]));
  tufts.build(hedge);
  const ball = mesh(new THREE.SphereGeometry(0.42, 40, 28), lambert(0xff8a3c, { emissive: 0xff6a1f, emissiveIntensity: 0.18 }));
  scene.add(foreground, hedge, ball);

  // Puddle and splash for the jump
  const puddle = layer(new THREE.CircleGeometry(0.75, 40), 0x7cc0dc, 0.05, 1.17); puddle.scale.y = 0.62;
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 10, 8), lambert(0xd8f3ff, { emissive: 0x6fb9dc, emissiveIntensity: 0.35 }), 54);
  drops.frustumCulled = false; scene.add(drops);
  const dropV = Array.from({ length: 54 }, () => { const a = rnd() * TAU, r = 0.5 + rnd() * 1.9; return [Math.cos(a) * r, 2 + rnd() * 2.4, Math.sin(a) * r, 0.6 + rnd() * 1.1]; });
  const tmp = new THREE.Object3D();
  const splash = (sec) => {
    puddle.visible = sec !== null;
    const u = sec === null ? -1 : sec - 2;
    drops.visible = u > 0 && u < 0.85;
    if (!drops.visible) return;
    dropV.forEach(([x, y, z, s], i) => {
      const h = 0.05 + y * u - 4.9 * u * u;
      tmp.position.set(1.17 + x * u, Math.max(0.03, h), z * u); tmp.scale.setScalar(h > 0.03 ? s : 0.001); tmp.updateMatrix(); drops.setMatrixAt(i, tmp.matrix);
    });
    drops.instanceMatrix.needsUpdate = true;
  };

  // Crates for the spill: each falls, bounces once and settles
  const S = 0.52, rest = [[1.5, 0, 0], [2.25, 0.75, 1], [2.75, -0.55, 1], [1.05, 1.25, 2], [2.95, 0.55, 2], [2.0, 1.75, 3]];
  const crates = rest.map((_, i) => {
    const g = new THREE.Group(); mesh(box, lambert([0xf2b134, 0x2f8f8a, 0xff5a3c, 0xf4ead6, 0x3f5fae, 0xf0a0a0][i]), 0, 0, 0, g).scale.setScalar(S);
    for (const y of [-1, 1]) mesh(box, lambert(0x8a5a3c), 0, y * S * 0.42, 0, g).scale.set(S * 1.05, S * 0.14, S * 1.05);
    scene.add(g); return g;
  });
  const spill = (sec) => crates.forEach((g, i) => {
    g.visible = sec !== null;
    if (sec === null) return;
    const [rx, rz, turns] = rest[i], y0 = (i + 0.5) * S, u = Math.max(0, sec - 0.35 - (5 - i) * 0.05), T = Math.sqrt(2 * (y0 - S / 2) / 9.8) + (i ? 0.12 : 0), B = 0.36;
    const p = i ? clamp(u / (T + B)) : 0;
    let y = S / 2;
    if (u < T) y = y0 - (y0 - S / 2) * (u / T) ** 2; else if (i && u < T + B) { const b = (u - T) / B; y += 4 * b * (1 - b) * 0.32; }
    g.position.set(lerp(1.5, rx, p), y, lerp(0, rz, p));
    g.rotation.set(p * turns * Math.PI / 2, p * 0.5 * (i - 2), -p * turns * Math.PI / 2);
  });

  const K = (top, low, sunC, hemiC, glow) => [top, low, sunC, hemiC, glow].map((c) => new THREE.Color(c));
  const DAY = K(0x3b8fd8, 0xd3e9ee, 0xfff0d6, 0xcfe4ff, 0xffe9bd), GOLD = K(0x5a78b8, 0xffbd8c, 0xffa65e, 0xe6c3c8, 0xff9a4d), NIGHT = K(0x0b1538, 0x2c3a6b, 0x8fa8e8, 0x5a6cab, 0x000000);
  const mixC = (out, i, day, gold) => out.copy(DAY[i]).lerp(GOLD[i], gold).lerp(NIGHT[i], 1 - day);
  let hour = -1;
  const setHour = (h) => {
    if (h === hour) return;
    hour = h;
    const a = (h - 5.5) / 14 * Math.PI, up = Math.sin(a), day = smooth(up, -0.12, 0.2), gold = 1 - smooth(up, 0.12, 0.95);
    mixC(U.top.value, 0, day, gold); mixC(U.low.value, 1, day, gold); mixC(sun.color, 2, day, gold); mixC(hemi.color, 3, day, gold); mixC(U.glow.value, 4, day, gold);
    U.sun.value.set(Math.cos(a) * 0.75, up * 0.62, -0.85); U.stars.value = 1 - day;
    // The light comes from the camera side so faces stay lit; the disc in the sky is separate.
    sun.position.set(Math.cos(a) * 0.72, Math.max(0.28, up * 1.05), 0.62).normalize().multiplyScalar(65);
    sun.intensity = lerp(0.55, 2.9, day); hemi.intensity = lerp(0.9, 1.75, day);
    hemi.groundColor.set(0xc99a78).lerp(NIGHT[3], 1 - day);
    scene.fog.color.copy(U.low.value);
    winLit.emissiveIntensity = lerp(1.1, 0, smooth(up, -0.05, 0.4)); bulbMat.emissiveIntensity = lerp(1.2, 0.1, smooth(up, 0, 0.4));
    cloudMat.color.copy(U.low.value).lerp(DAY[1], 0.4 * day); cloudMat.emissive.copy(U.low.value); cloudMat.emissiveIntensity = lerp(0.15, 0.42, day);
    clockHands.forEach((p, i) => { p.rotation.z = -(i % 2 ? h % 1 : (h % 12) / 12) * TAU; });
  };
  return { scene, sky, setHour, foreground, hedge, ball, crates, city, splash, spill, footprints };
}

// ---------- first-person hands ----------
function makeHands() {
  const g = new THREE.Group(), sleeve = lambert(0xff4b2e), skin = lambert(0xf0b48c);
  for (const s of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(s * 0.25, -0.2, -0.74); arm.rotation.set(-0.75, 0, s * 0.4); g.add(arm);
    mesh(new THREE.CapsuleGeometry(0.058, 0.32, 5, 16), sleeve, 0, -0.2, 0, arm);
    mesh(new THREE.TorusGeometry(0.052, 0.014, 8, 20), lambert(0xfff0d8), 0, 0.02, 0, arm).rotation.x = Math.PI / 2;
    mesh(new THREE.SphereGeometry(0.05, 16, 12), skin, 0, 0.075, 0, arm).scale.set(1, 1.15, 0.6);
    for (let k = 0; k < 4; k++) mesh(new THREE.CapsuleGeometry(0.0125, 0.055, 4, 8), skin, (k - 1.5) * 0.024, 0.15 - Math.abs(k - 1.4) * 0.008, 0, arm);
    const th = mesh(new THREE.CapsuleGeometry(0.014, 0.045, 4, 8), skin, -s * 0.055, 0.08, 0.01, arm); th.rotation.z = s * 0.7;
  }
  g.traverse((o) => { o.castShadow = o.receiveShadow = false; });
  return g;
}

// ---------- world B: the pier at night ----------
function makeCoast() {
  const scene = new THREE.Scene(), rnd = seeded(5), box = new THREE.BoxGeometry(1, 1, 1);
  scene.fog = new THREE.Fog(0x24406e, 40, 260);
  const U = { moon: { value: new THREE.Vector3() }, flash: { value: 0 }, storm: { value: 0 }, time: { value: 0 } };
  const sky = makeSky(`uniform vec3 moon; uniform float flash, storm;
    float h(vec3 p){ return fract(sin(dot(p, vec3(12.99,78.23,37.7)))*43758.5); }
    void main(){ vec3 d = normalize(vDir); float y = clamp(d.y, 0., 1.);
      vec3 c = mix(vec3(.045,.14,.27), vec3(.006,.018,.075), pow(y, .5));
      float s = max(dot(d, normalize(moon)), 0.); c += vec3(.5,.55,.45) * (pow(s, 26.) * .16 + pow(s, 160.) * .4) * (1. - storm);
      vec3 q = floor(d * 170.); c += step(.9975, h(q)) * smoothstep(.04, .3, y) * (.3 + .7*h(q+3.)) * (1. - storm);
      c = mix(c, vec3(.03,.05,.09), storm * .7) + flash * vec3(.55,.62,.8);
      gl_FragColor = vec4(c, 1.);
      #include <colorspace_fragment>
    }`, U);
  scene.add(sky);
  const hemi = new THREE.HemisphereLight(0x8fb0ff, 0x1c3350, 1.5), key = new THREE.DirectionalLight(0xbcd0ff, 1.7), rim = new THREE.DirectionalLight(0xffe6b0, 1.2), lampLight = new THREE.PointLight(0xffa850, 9, 9, 1.6);
  key.position.set(-5, 8, 9); rim.position.set(8, 6, -10); lampLight.position.set(2.3, 1.8, 0.9);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.normalBias = 0.03; Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
  scene.add(hemi, key, rim, lampLight);

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(700, 700, 180, 180).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `uniform float time, storm; varying vec3 vW; varying float vH; void main(){ vec3 p = position; float a = .16 + storm * .75;
      vH = sin(p.x*.32 + time*1.2) * .5 + sin(p.z*.46 - time*1.5 + p.x*.13) * .5; p.y += vH * a; vW = p; gl_Position = projectionMatrix * viewMatrix * vec4(p + vec3(0.,-1.5,0.), 1.); }`,
    fragmentShader: `uniform vec3 moon; uniform float time, storm, flash; varying vec3 vW; varying float vH;
      void main(){ float dist = length(vW - cameraPosition); vec3 c = mix(vec3(.008,.075,.12), vec3(.03,.21,.27), vH*.5+.5);
        vec2 toMoon = normalize(moon.xz - cameraPosition.xz), v = normalize(vW.xz - cameraPosition.xz);
        float col = smoothstep(.988, 1., dot(toMoon, v)); float rip = sin(vW.z*1.7 + sin(vW.x*.8 + time)*1.8 + time*1.6);
        c += col * smoothstep(.15, .8, rip) * vec3(.85,.82,.55) * .75 * (1. - storm);
        c += smoothstep(.72, .95, vH) * (.04 + storm*.3) * vec3(.7,.9,1.); c += flash * .22;
        c = mix(c, mix(vec3(.045,.14,.27), vec3(.03,.05,.09), storm*.7), smoothstep(50., 270., dist));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  sea.frustumCulled = false; scene.add(sea);

  // Pier
  const planks = new Batch(box, lambert(0xffffff)), posts = new Batch(new THREE.CylinderGeometry(0.13, 0.15, 1, 12), lambert(0x6b4a3c));
  for (let i = 0; i < 46; i++) planks.add(0, -0.06, -8.2 + i * 0.5, 6.4 + rnd() * 0.15, 0.12, 0.455, 0, [0x9a6d50, 0x8b6049, 0xa87a58, 0x7f5744][Math.floor(rnd() * 4)]);
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) posts.add(s * 3.15, -0.6, -8 + i * 3.4, 1, 3.6, 1);
  planks.build(scene); posts.build(scene);
  const rope = lambert(0xe8d3a8);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
    const z = -8 + i * 3.4, c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(s * 3.15, 1.05, z), new THREE.Vector3(s * 3.15, 0.45, z + 1.7), new THREE.Vector3(s * 3.15, 1.05, z + 3.4));
    mesh(new THREE.TubeGeometry(c, 14, 0.032, 8), rope, 0, 0, 0, scene);
  }
  const lantern = new THREE.Group(); lantern.position.set(2.45, 0, 0.3); scene.add(lantern);
  mesh(new THREE.CylinderGeometry(0.045, 0.06, 2.0, 10), lambert(0x2a3246), 0, 1.0, 0, lantern);
  mesh(new THREE.SphereGeometry(0.17, 18, 14), new THREE.MeshBasicMaterial({ color: 0xffd48a }), 0, 2.1, 0, lantern);
  mesh(new THREE.ConeGeometry(0.24, 0.2, 14), lambert(0x2a3246), 0, 2.32, 0, lantern);

  // Lighthouse, rocks and a boat
  const lh = new THREE.Group(); lh.position.set(-13, -0.5, -38); scene.add(lh);
  for (let i = 0; i < 5; i++) { const r = (y) => lerp(2.3, 1.45, y / 5); mesh(new THREE.CylinderGeometry(r(i + 1), r(i), 2.6, 28), lambert(i % 2 ? 0xe8503a : 0xfff3df), 0, 2.5 + i * 2.6, 0, lh); }
  mesh(new THREE.CylinderGeometry(2, 1.8, 0.4, 28), lambert(0x2a3246), 0, 14.4, 0, lh);
  mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.7, 20), new THREE.MeshBasicMaterial({ color: 0xffe9a8 }), 0, 15.4, 0, lh);
  mesh(new THREE.ConeGeometry(1.6, 1.4, 24), lambert(0xe8503a), 0, 16.9, 0, lh);
  const beamMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying float vK; void main(){ vK = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying float vK; void main(){ gl_FragColor = vec4(vec3(1.,.88,.55) * pow(vK, 1.6) * .2, 1.); }' });
  const beams = new THREE.Group(); beams.position.y = 15.4; lh.add(beams);
  for (const s of [-1, 1]) { const b = new THREE.Mesh(new THREE.ConeGeometry(5, 62, 28, 1, true), beamMat); b.rotation.z = s * Math.PI / 2; b.position.x = s * 31; beams.add(b); }
  const rocks = new Batch(new THREE.IcosahedronGeometry(1, 1), lambert(0xffffff, { flatShading: true }));
  for (let i = 0; i < 15; i++) { const a = i / 15 * TAU; rocks.add(-13 + Math.cos(a) * (2 + rnd() * 3.2), -0.9, -38 + Math.sin(a) * (2 + rnd() * 3), 1.6 + rnd() * 1.5, 1.2 + rnd() * 1.6, 1.6 + rnd() * 1.4, rnd() * 6, 0x4a5a78); }
  for (const [x, z, s] of [[9, -17, 1.4], [11, -18.5, 2.1], [-7.5, -12, 0.9], [30, -60, 5], [36, -63, 7]]) rocks.add(x, -1.3, z, s, s * 0.9, s, rnd() * 6, 0x40506e);
  for (const [x, w, h] of [[-120, 60, 16], [-75, 40, 10], [105, 70, 20], [160, 60, 26]]) rocks.add(x, -4, -190, w, h, 20, 0, 0x2f4a72);
  rocks.build(scene);
  const boat = new THREE.Group(); boat.position.set(6, -1.1, -46); scene.add(boat);
  mesh(new THREE.CapsuleGeometry(0.7, 2.6, 4, 12).rotateZ(Math.PI / 2), lambert(0xe8503a), 0, 0, 0, boat).scale.y = 0.7;
  const sail = new THREE.Shape(); sail.moveTo(0, 0); sail.lineTo(1.8, 0); sail.quadraticCurveTo(1.2, 2.4, 0, 4.2); sail.closePath();
  mesh(new THREE.ShapeGeometry(sail), lambert(0xfff3df, { side: THREE.DoubleSide }), 0.1, 0.8, 0, boat);

  // The moon ignores fog and the sky glow follows it
  const moon = new THREE.Mesh(new THREE.SphereGeometry(8.4, 48, 32), new THREE.MeshBasicMaterial({ color: 0xffe8b0, fog: false }));
  for (const [x, y, r] of [[-2.6, 2.4, 1.7], [2.2, -1.4, 2.2], [-1.4, -3.8, 1.2], [3.6, 3, 1]]) { const c = new THREE.Mesh(new THREE.CircleGeometry(r, 28), new THREE.MeshBasicMaterial({ color: 0xf2d08e, fog: false })); c.position.set(x, y, 8.45); moon.add(c); }
  scene.add(moon);

  const rainPos = new Float32Array(900 * 6), rainSeed = Array.from({ length: 900 }, () => [rnd() * 14 - 7, rnd() * 9, rnd() * 12 - 9.5]);
  const rain = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(rainPos, 3)), new THREE.LineBasicMaterial({ color: 0xbfd9ff, transparent: true, opacity: 0.5 }));
  rain.frustumCulled = false; scene.add(rain);
  const bolt = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[14, 70], [10, 56], [17, 47], [11, 33], [16, 22], [12, 0]].map(([x, y]) => new THREE.Vector3(x, y, -130)), false, 'catmullrom', 0.05), 60, 0.55, 6), new THREE.MeshBasicMaterial({ color: 0xf4f8ff, fog: false }), 0, 0, 0, scene);

  const storm = (k, sec) => {
    U.storm.value = k; U.time.value = sec * (1 + k * 1.6);
    rain.visible = k > 0; moon.visible = k < 0.5;
    const beat = sec % 1.1, flash = k * (Math.exp(-beat * 13) + 0.7 * Math.exp(-Math.abs(beat - 0.18) * 28));
    U.flash.value = flash; bolt.visible = k > 0 && flash > 0.3;
    hemi.intensity = 1.5 + flash * 4.5; key.intensity = 1.7 - k * 0.6;
    if (rain.visible) {
      rainSeed.forEach(([x, y, z], i) => { const h = ((((y - sec * 15) % 9) + 9) % 9) - 1; rainPos.set([x + h * 0.16, h, z, x + h * 0.16 + 0.05, h + 0.38, z], i * 6); });
      rain.geometry.attributes.position.needsUpdate = true;
    }
  };
  const live = (sec) => { U.time.value = sec; beams.rotation.y = 0.5 + sec * 0.55; boat.rotation.z = Math.sin(sec * 1.1) * 0.07; };
  const sync = () => { U.moon.value.copy(moon.position); };
  return { scene, sky, moon, storm, live, sync };
}

// ---------- on-set view ----------
function makeRig(footprints, totem) {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0f2f9e);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6f8dff, 2.1)); const d = new THREE.DirectionalLight(0xffffff, 1.7); d.position.set(4, 9, 6); scene.add(d);
  const box = new THREE.BoxGeometry(1, 1, 1), grid = new Batch(box, new THREE.MeshBasicMaterial({ color: 0x2448bd }));
  for (let i = -70; i <= 70; i++) { grid.add(i * 2, -0.03, 0, 0.035, 0.01, 280); grid.add(0, -0.03, i * 2, 280, 0.01, 0.035); }
  grid.build(scene);
  const slabs = new Batch(box, lambert(0x2a55d6));
  const edge = new THREE.EdgesGeometry(box).attributes.position, lines = [];
  for (const [x, z, w, dd, h] of footprints) {
    const hh = 0.1 + h * 0.03; slabs.add(x, hh / 2, z, w, hh, dd);
    for (let i = 0; i < edge.count; i++) lines.push(x + edge.getX(i) * w, hh / 2 + edge.getY(i) * hh, z + edge.getZ(i) * dd);
  }
  slabs.build(scene);
  // The paved circle and zebra crossings, so moves near the hero have something to read against
  const floor = new Batch(box, lambert(0x4f78ee));
  for (let k = 0; k < 6; k++) { const u = -5.6 + k * 2.24; for (const q of [-9, 9]) { floor.add(u, 0, q, 1.1, 0.02, 2.2); floor.add(q, 0, u, 2.2, 0.02, 1.1); } }
  floor.build(scene);
  for (const [a, b] of [[3.1, 3.18], [5.9, 6.02]]) { const m = mesh(new THREE.RingGeometry(a, b, 72), new THREE.MeshBasicMaterial({ color: 0x6f94fa }), 0, 0.01, 0, scene); m.rotation.x = -Math.PI / 2; }
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)), new THREE.LineBasicMaterial({ color: 0x7d9cf5 })));
  const ring = mesh(new THREE.RingGeometry(0.62, 0.72, 48), new THREE.MeshBasicMaterial({ color: 0xffffff }), 0, 0.02, 0, scene); ring.rotation.x = -Math.PI / 2;
  const hero = makeFigure({ coat: 0xff4b2e, trim: 0xfff0d8, hat: 0x26345c }), friend = makeFigure({ coat: 0xf6b52e, trim: 0xffffff });
  scene.add(hero, friend);

  // Stand-ins for the other subjects
  const ball = mesh(new THREE.SphereGeometry(0.42, 28, 20), lambert(0xff8a3c), 0, 0, 0, scene);
  const crates = Array.from({ length: 6 }, (_, i) => { const m = mesh(box, lambert(i % 2 ? 0xf2b134 : 0xffffff), 0, 0, 0, scene); m.scale.setScalar(0.52); return m; });
  scene.add(totem);

  // Film camera, lens along -z like a three.js camera
  const model = new THREE.Group(), white = lambert(0xffffff), red = lambert(0xff3b26), dark = lambert(0x16204a);
  mesh(box, white, 0, 0, 0.35, model).scale.set(0.5, 0.62, 0.95);
  mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.42, 24).rotateX(Math.PI / 2), dark, 0, 0, -0.32, model);
  mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.16, 24).rotateX(Math.PI / 2), white, 0, 0, -0.58, model);
  for (const z of [0.08, 0.68]) { mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.2, 28).rotateZ(Math.PI / 2), white, 0, 0.6, z, model); mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.24, 20).rotateZ(Math.PI / 2), red, 0, 0.6, z, model); }
  mesh(box, red, 0.27, 0.05, 0.45, model).scale.set(0.06, 0.2, 0.3);
  scene.add(model);

  const fPos = new Float32Array(15), fGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(fPos, 3));
  fGeo.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
  const lGeo = new THREE.BufferGeometry().setAttribute('position', fGeo.attributes.position); lGeo.setIndex([0, 1, 0, 2, 0, 3, 0, 4, 1, 2, 2, 3, 3, 4, 4, 1]);
  const frustum = new THREE.Group();
  frustum.add(new THREE.Mesh(fGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false })), new THREE.LineSegments(lGeo, new THREE.LineBasicMaterial({ color: 0xffffff })));
  frustum.children.forEach((o) => { o.frustumCulled = false; }); scene.add(frustum);
  const focus = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)), new THREE.LineBasicMaterial({ color: 0xff8a7a }));
  focus.frustumCulled = false; scene.add(focus);

  const yellow = new THREE.MeshBasicMaterial({ color: 0xffd21f });
  const cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 1200), cache = new Map();
  const VIEWS = { top: [28, 58], side: [82, 13], iso: [42, 32] };
  let shown = null;

  const plan = (move, sample) => {
    if (cache.has(move.id)) return cache.get(move.id);
    const pts = [], onB = [], bounds = new THREE.Box3();
    for (let i = 0; i <= 80; i++) { const s = sample(move, i / 80), c = activeCam(s).cam; pts.push(c.position.clone()); onB.push(c === s.camB); bounds.expandByPoint(c.position); bounds.expandByPoint(s.hero.position); }
    bounds.expandByPoint(new THREE.Vector3(0, 1.8, 0)); bounds.expandByPoint(new THREE.Vector3(0, 0, 0));
    const size = bounds.getSize(new THREE.Vector3()), R = Math.max(3.2, size.length() / 2), group = new THREE.Group();
    for (const run of [pts.filter((_, i) => !onB[i]), pts.filter((_, i) => onB[i])]) { // a cut is not a camera move: one line per shot
      const path = run.filter((p, i) => i === 0 || p.distanceTo(run[i - 1]) > 1e-4);
      let len = 0; for (let i = 1; i < path.length; i++) len += path[i].distanceTo(path[i - 1]);
      if (len < 0.5 || path[0].distanceTo(path[path.length >> 1]) < 0.2) continue; // locked off, or only shaking
      group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 160, R * 0.011, 8), yellow));
      for (const p of [path[0], path[path.length - 1]]) mesh(new THREE.SphereGeometry(R * 0.03, 18, 14), yellow, p.x, p.y, p.z, group);
    }
    const out = { center: bounds.getCenter(new THREE.Vector3()), R, group };
    cache.set(move.id, out);
    return out;
  };
  const activeCam = (s) => (s.post.mix >= 0.5 || s.post.wipe >= 0.5 ? { cam: s.camB, hero: s.heroB } : { cam: s.cam, hero: s.hero });

  const pose = (move, s, aspect, orbit, p) => {
    if (shown) scene.remove(shown); shown = p.group; scene.add(shown);
    const live = activeCam(s), c = live.cam;
    hero.copyPose(live.hero); friend.copyPose(s.friend);
    ball.visible = s.town.ball.visible && c === s.cam; ball.position.copy(s.town.ball.position);
    totem.visible = s.town.totem.visible;
    crates.forEach((m, i) => { const from = s.town.crates[i]; m.visible = from.visible; m.position.copy(from.position); m.rotation.copy(from.rotation); });
    ring.position.set(hero.position.x, 0.02, hero.position.z); ring.visible = hero.visible; ring.scale.setScalar(Math.max(1, p.R / 7));
    const k = clamp(p.R / 5.5, 0.7, 9);
    model.position.copy(c.position); model.quaternion.copy(c.quaternion); model.scale.setScalar(k);
    const L = Math.max(2.6, p.R * 0.62), hh = Math.tan(c.fov * Math.PI / 360), hw = hh * 16 / 9, v = new THREE.Vector3();
    [[0, 0, 0], [-hw, -hh, -1], [hw, -hh, -1], [hw, hh, -1], [-hw, hh, -1]].forEach(([x, y, z], i) => { v.set(x, y, z).multiplyScalar(L).applyQuaternion(c.quaternion).add(c.position); fPos.set([v.x, v.y, v.z], i * 3); });
    fGeo.attributes.position.needsUpdate = true;
    focus.visible = s.post.aperture > 0;
    if (focus.visible) { focus.position.set(0, 0, -s.post.focus).applyQuaternion(c.quaternion).add(c.position); focus.quaternion.copy(c.quaternion); focus.scale.set(hw * s.post.focus, hh * s.post.focus, 1); }
    const [az0, el0] = VIEWS[move.view] || VIEWS.iso, az = az0 * Math.PI / 180 - (orbit?.az || 0), el = clamp(el0 * Math.PI / 180 + (orbit?.el || 0), 0.05, 1.5);
    const dist = p.R * 1.0 / Math.sin(15 * Math.PI / 180) * Math.max(1, 1.5 / aspect) * Math.exp(-(orbit?.zoom || 0));
    cam.aspect = aspect; cam.near = Math.max(0.1, dist * 0.02); cam.updateProjectionMatrix();
    cam.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(p.center);
    cam.lookAt(p.center);
  };
  return { scene, cam, plan, pose };
}

// ---------- compositor ----------
const COMPOSITE = `
uniform sampler2D A, B, depthA; uniform vec2 px; uniform float mixK, wipe, fade, blur, focus, aperture, near, far; varying vec2 vUv;
float depthAt(vec2 uv){ float z = texture2D(depthA, uv).x * 2. - 1.; return 2. * near * far / (far + near - z * (far - near)); }
float coc(float d){ return min(aperture * abs(d - focus) / (d * focus) * .085, .045); }
vec3 lens(vec2 uv){ // depth of field: spiral taps, each one spreads only as far as its own blur
  float d0 = depthAt(uv), c0 = coc(d0), n = 1.; vec3 sum = texture2D(A, uv).rgb;
  for (int i = 1; i < 72; i++) {
    float f = float(i), r = sqrt(f / 72.) * .045, a = f * 2.39996; vec2 q = uv + vec2(cos(a) * px.x / px.y, sin(a)) * r;
    float d = depthAt(q), c = coc(d); if (d > d0) c = min(c, c0 * 2.);
    float w = smoothstep(r - .003, r + .003, c); sum += mix(sum / n, texture2D(A, q).rgb, w); n += 1.;
  }
  return sum / n;
}
vec3 smear(sampler2D tex, vec2 uv){
  if (blur < .01) return texture2D(tex, uv).rgb;
  vec3 c = vec3(0.); for (int i = 0; i < 28; i++) c += texture2D(tex, vec2(clamp(uv.x + (float(i) / 27. - .5) * .38 * blur, .001, .999), uv.y)).rgb; return c / 28.;
}
void main(){
  vec3 a = aperture > 0. ? lens(vUv) : smear(A, vUv); float k = mixK;
  if (wipe >= 0.) k = step(vUv.x, wipe);
  vec3 c = k > 0. ? mix(a, smear(B, vUv), k) : a;
  if (wipe > 0. && wipe < 1.) c = mix(c, vec3(1.), 1. - smoothstep(.002, .0035, abs(vUv.x - wipe)));
  gl_FragColor = vec4(c * (1. - fade), 1.);
  #include <colorspace_fragment>
}`;

export function createStage() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(MAX_W, MAX_H, false);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setScissorTest(true);

  const town = makeTown(), coast = makeCoast(), totems = makeTotem(), rigTotem = totems.make(), rig = makeRig(town.footprints, rigTotem);
  const hero = makeFigure({ coat: 0xff4b2e, trim: 0xfff0d8, hat: 0x26345c }), friend = makeFigure({ coat: 0xf6b52e, trim: 0x3c7f86, legs: 0x4a3340 });
  const heroB = makeFigure({ coat: 0xf6b52e, trim: 0xe8503a, hat: 0xf6b52e });
  town.scene.add(hero, friend); coast.scene.add(heroB);
  town.totem = totems.make(); coast.totem = totems.make(); town.scene.add(town.totem); coast.scene.add(coast.totem);
  const newCam = () => { const c = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 700); c.filmGauge = 36; return c; };
  const cam = newCam(), camB = newCam();
  town.hands = makeHands(); cam.add(town.hands); town.scene.add(cam); coast.scene.add(camB);

  const post = {}, audio = {};
  const action = (name, sec) => {
    if (name === 'idle') { hero.idle(sec); heroB.idle(sec); friend.idle(sec + 1); }
    if (name === 'walk') hero.walk(sec * 1.1);
    if (name === 'city') town.city(sec, true);
    if (name === 'jump') {
      const u = clamp(sec - 1), air = Math.sin(Math.PI * u);
      hero.rotation.y = Math.PI / 2;
      hero.walk(sec * 1.7); hero.leap(Math.sqrt(air));
      hero.position.set(-3.5 + sec * 7 / 3, 6 * u * (1 - u), 0);
      town.splash(sec);
    }
    if (name === 'spill') { town.spill(sec); hero.cheer(smooth(sec, 0.35, 0.65) * 0.85); }
  };
  const totem = (k) => { hero.visible = heroB.visible = false; town.totem.visible = coast.totem.visible = true; totems.set(k, [town.totem, coast.totem, rigTotem]); };
  const s = { cam, camB, hero, heroB, friend, town, coast, post, audio, action, totem };

  // Back to the opening state, then let the move set this moment.
  const pose = (move, t, aspect = 16 / 9) => {
    for (const c of [cam, camB]) {
      c.aspect = aspect; c.zoom = 1; c.up.set(0, 1, 0); c.position.set(0, 1.6, 7); c.lookAt(0, 1.2, 0); c.setFocalLength(35);
    }
    hero.reset(); heroB.reset(); friend.reset(); friend.visible = false;
    for (const o of [town.foreground, town.hedge, town.ball, town.hands, town.totem, coast.totem]) o.visible = false;
    Object.assign(post, { mix: 0, wipe: -1, fade: 0, blur: 0, focus: 7, aperture: 0 }); Object.assign(audio, { a: 0, b: 0 });
    const sec = t * move.dur;
    town.setHour(16); town.city(0, false); town.splash(null); town.spill(null);
    coast.moon.position.set(17, 14, -93); coast.storm(0, sec); coast.live(sec);
    action('idle', sec);
    move.run(s, t);
    coast.sync();
    town.sky.position.copy(cam.position); coast.sky.position.copy(camB.position);
    return s;
  };

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, fragmentShader: COMPOSITE,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    uniforms: Object.fromEntries(['A', 'B', 'depthA', 'mixK', 'wipe', 'fade', 'blur', 'focus', 'aperture', 'near', 'far'].map((k) => [k, { value: null }]).concat([['px', { value: new THREE.Vector2() }]])),
  }));
  quad.frustumCulled = false;
  const screen = new THREE.Scene(), screenCam = new THREE.Camera(); screen.add(quad);
  const makeTargets = () => {
    const a = new THREE.WebGLRenderTarget(320, 180, { type: THREE.HalfFloatType, samples: 4 }); a.depthTexture = new THREE.DepthTexture(320, 180);
    return { a, b: new THREE.WebGLRenderTarget(320, 180, { type: THREE.HalfFloatType, samples: 4 }) };
  };
  const small = makeTargets(), large = makeTargets(); // thumbnails and player never resize each other's buffers

  const begin = (canvas) => {
    const w = Math.min(MAX_W, canvas.width), h = Math.min(MAX_H, canvas.height);
    renderer.setViewport(0, 0, w, h); renderer.setScissor(0, 0, w, h);
    return [w, h];
  };
  const copy = (canvas, w, h) => canvas.getContext('2d').drawImage(renderer.domElement, 0, MAX_H - h, w, h, 0, 0, canvas.width, canvas.height);

  function draw(move, t, canvas) {
    if (!canvas.width || !canvas.height) return s;
    const [w, h] = begin(canvas);
    pose(move, t, w / h);
    const onlyB = post.mix >= 1 && post.wipe < 0, needsB = post.mix > 0 || post.wipe > 0;
    if (!post.aperture && !post.blur && !post.fade && (onlyB || !needsB)) {
      renderer.render(onlyB ? coast.scene : town.scene, onlyB ? camB : cam);
    } else {
      const rt = w <= 480 ? small : large;
      if (rt.a.width !== w || rt.a.height !== h) { rt.a.setSize(w, h); rt.b.setSize(w, h); }
      if (!onlyB) { renderer.setRenderTarget(rt.a); renderer.render(town.scene, cam); }
      if (needsB) { renderer.setRenderTarget(rt.b); renderer.render(coast.scene, camB); }
      renderer.setRenderTarget(null);
      const u = quad.material.uniforms;
      u.A.value = rt.a.texture; u.B.value = rt.b.texture; u.depthA.value = rt.a.depthTexture; u.px.value.set(1 / w, 1 / h);
      u.mixK.value = post.mix; u.near.value = cam.near; u.far.value = cam.far;
      for (const k of ['wipe', 'fade', 'blur', 'focus', 'aperture']) u[k].value = post[k];
      renderer.render(screen, screenCam);
    }
    copy(canvas, w, h);
    return s;
  }

  function drawRig(move, t, canvas, orbit) {
    if (!canvas.width || !canvas.height) return;
    const plan = rig.plan(move, pose), [w, h] = begin(canvas);
    rig.pose(move, pose(move, t), w / h, orbit, plan);
    renderer.render(rig.scene, rig.cam);
    copy(canvas, w, h);
  }
  return { draw, drawRig, pose };
}
