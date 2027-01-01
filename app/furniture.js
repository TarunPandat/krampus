// Everything that stands in the office. Each builder draws one piece at the origin with its front towards +z.
import * as THREE from 'three';
import { ball, capsule, glow, hash, mesh, once, paint, rounded, tube } from './robot.js';
import { Human } from './human.js';
import { gloss, glass, metal, screen, tint, wood } from './materials.js';

const DARK = '#2a313a';
const WHITE = '#f4f5f4';
const BOOKS = ['#b5433a', '#2f5aa8', '#e0a63a', '#3f7d5a', '#7a4f8f', '#d9d3c4', '#2f3b46'];
const steel = () => metal('#aab2b8');
const black = () => metal('#3a4148', 0.45);

/** An office chair. The seat top is at 0.38, which is where robots sit. */
function chair(g, z, color = DARK, turn = 0) {
  const c = new THREE.Group();
  c.position.set(0, 0, z);
  c.rotation.y = turn;
  g.add(c);
  mesh(rounded(0.48, 0.08, 0.46, 0.035), paint(color, 0.9), 0, 0.34, 0.02, c);
  const back = mesh(rounded(0.44, 0.5, 0.06, 0.03), paint(color, 0.9), 0, 0.7, -0.24, c);
  back.rotation.x = -0.1;
  mesh(rounded(0.05, 0.26, 0.03, 0.01), black(), 0, 0.46, -0.25, c);
  for (const x of [-0.27, 0.27]) {
    mesh(rounded(0.05, 0.03, 0.26, 0.012), paint('#20262d', 0.7), x, 0.55, 0, c);
    mesh(rounded(0.03, 0.2, 0.04, 0.01), black(), x, 0.45, -0.04, c);
  }
  mesh(tube(0.028, 0.028, 0.26), steel(), 0, 0.19, 0, c);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const leg = mesh(rounded(0.26, 0.03, 0.05, 0.012), steel(), Math.cos(a) * 0.13, 0.07, -Math.sin(a) * 0.13, c);
    leg.rotation.y = a;
    mesh(ball(0.03), paint('#20262d', 0.6), Math.cos(a) * 0.25, 0.03, -Math.sin(a) * 0.25, c);
  }
}

/** A monitor facing -z, towards whoever sits there. Returns the parts that light up. */
function monitor(g, x, y, z, turn = 0, kind = 1) {
  const m = new THREE.Group();
  m.position.set(x, y, z);
  m.rotation.y = turn;
  g.add(m);
  mesh(rounded(0.24, 0.015, 0.16, 0.007), steel(), 0, 0.008, 0, m);
  mesh(rounded(0.04, 0.2, 0.03, 0.01), steel(), 0, 0.1, 0.02, m);
  mesh(rounded(0.64, 0.38, 0.03, 0.012), paint('#dfe3e6', 0.35), 0, 0.34, 0, m);
  const face = mesh(once('monitor', () => new THREE.PlaneGeometry(0.6, 0.34).rotateY(Math.PI)), paint('#141a21', 0.2), 0, 0.34, -0.017);
  const strip = mesh(rounded(0.3, 0.025, 0.01, 0.004), paint('#c3c9cd'), 0, 0.34, 0.017);
  face.castShadow = strip.castShadow = false;
  m.add(face, strip);
  return { face, strip, on: screen(kind) };
}

export const build = {
  desk(g, f, { live, loose }) {
    const seed = hash(`${f.room}${f.index}`);
    const w = f.grand ? 1.8 : 1.6;
    const color = f.color;
    mesh(rounded(w, 0.045, 0.8, 0.014), f.grand ? wood.walnut() : wood.oak(), 0, 0.74, 0, g);
    for (const x of [-w / 2 + 0.06, w / 2 - 0.06]) {
      for (const z of [-0.33, 0.33]) mesh(rounded(0.045, 0.72, 0.045, 0.01), black(), x, 0.36, z, g);
      mesh(rounded(0.04, 0.04, 0.66, 0.01), black(), x, 0.7, 0, g);
    }
    mesh(rounded(w - 0.22, 0.36, 0.03, 0.012), paint(tint(color, '#ffffff', 0.1), 0.85), 0, 0.52, 0.32, g);
    mesh(rounded(0.36, 0.52, 0.5, 0.02), paint(WHITE, 0.5), w / 2 - 0.3, 0.3, 0.02, g);
    for (const y of [0.16, 0.33, 0.5]) mesh(rounded(0.14, 0.015, 0.02, 0.006), steel(), w / 2 - 0.3, y, -0.24, g);
    const screens = f.grand ? [monitor(g, -0.36, 0.765, 0.14, 0.18, seed % 4), monitor(g, 0.36, 0.765, 0.14, -0.18, 2)] : [monitor(g, 0, 0.765, 0.14, 0, seed % 4)];
    for (const s of screens) loose(s.face, s.strip);
    live(({ working }) => {
      const on = working.has(`${f.room}:${f.index}`);
      for (const s of screens) { s.face.material = on ? s.on : paint('#141a21', 0.2); s.strip.material = on ? glow('#ffe14a') : paint('#c3c9cd'); }
    });
    mesh(rounded(0.44, 0.02, 0.14, 0.008), paint('#e9ecee', 0.5), -0.02, 0.775, -0.2, g);
    mesh(rounded(0.06, 0.025, 0.1, 0.012), paint('#e9ecee', 0.4), 0.3, 0.775, -0.2, g);
    // Everyone keeps a different desk.
    if (seed % 2) mesh(tube(0.042, 0.038, 0.09), gloss(color), 0.5, 0.81, -0.12, g);
    if (seed % 3) for (let i = 0; i < 3; i++) mesh(rounded(0.21, 0.01, 0.3, 0.003), paint('#fbfbf8', 0.95), -0.56 + i * 0.008, 0.77 + i * 0.011, -0.02, g).rotation.y = (seed % 5) * 0.06 + i * 0.08;
    if (seed % 5 === 1) plant(g, 0.62, 0.765, 0.2, 0.34, seed);
    if (seed % 5 === 3) {
      mesh(tube(0.07, 0.08, 0.02), black(), 0.64, 0.775, 0.18, g);
      mesh(tube(0.011, 0.011, 0.34), black(), 0.64, 0.94, 0.18, g);
      mesh(tube(0.035, 0.1, 0.1), gloss('#e8b13a'), 0.56, 1.1, 0.12, g).rotation.z = 0.5;
    }
    if (seed % 7 === 2) { mesh(rounded(0.16, 0.2, 0.02, 0.008), wood.walnut(), -0.62, 0.86, 0.26, g).rotation.x = -0.15; }
    chair(g, -0.85, f.grand ? '#4a3428' : DARK);
  },
  toilet(g, f, { live, loose }) {
    const china = gloss('#fbfcfc');
    mesh(rounded(0.38, 0.4, 0.17, 0.05), china, 0, 0.55, -0.32, g);
    mesh(tube(0.21, 0.13, 0.32), china, 0, 0.17, 0.05, g);
    mesh(rounded(0.28, 0.3, 0.3, 0.08), china, 0, 0.16, -0.16, g);
    mesh(tube(0.23, 0.23, 0.035), paint('#eef1f1', 0.25), 0, 0.345, 0.05, g);
    mesh(ball(0.025), steel(), 0, 0.765, -0.32, g);
    mesh(tube(0.05, 0.05, 0.1), paint('#ffffff', 0.95), 0.62, 0.62, 0.1, g).rotation.z = Math.PI / 2;
    const hinge = new THREE.Group();
    hinge.position.set(-0.62, 0, 1.45);
    mesh(rounded(1.2, 1.2, 0.04, 0.012), paint('#6f9fb1', 0.5), 0.6, 0.78, 0, hinge);
    mesh(rounded(0.03, 0.12, 0.08, 0.008), steel(), 1.12, 0.78, 0.02, hinge);
    const lamp = mesh(ball(0.05), glow('#58c98b'), 0.62, 1.5, 1.45);
    loose(hinge, lamp);
    live(({ busy, dt }) => {
      const shut = busy.has(f.spot);
      hinge.rotation.y += ((shut ? 0 : 1.9) - hinge.rotation.y) * Math.min(1, dt * 6); // opens inwards
      lamp.material = glow(shut ? '#e0483a' : '#58c98b');
    });
  },
  stall(g) {
    mesh(rounded(0.05, 1.3, 2, 0.015), paint('#86b3c3', 0.5), 0, 0.82, 0, g);
    for (const z of [-0.9, 0.95]) mesh(tube(0.02, 0.02, 0.18), steel(), 0, 0.09, z, g);
  },
  sink(g) {
    mesh(rounded(0.8, 0.06, 0.48, 0.02), wood.oak(), 0, 0.72, 0, g);
    mesh(tube(0.2, 0.14, 0.12), gloss('#fbfcfc'), 0, 0.8, 0.02, g);
    mesh(tube(0.16, 0.16, 0.01), paint('#d5e4ea', 0.1), 0, 0.857, 0.02, g);
    mesh(tube(0.03, 0.03, 0.66), steel(), 0, 0.36, 0, g);
    mesh(capsule(0.016, 0.16), steel(), 0, 0.92, -0.17, g);
    mesh(capsule(0.014, 0.08), steel(), 0, 1.0, -0.12, g).rotation.x = Math.PI / 2;
    mesh(rounded(0.62, 0.7, 0.03, 0.012), metal('#e8f1f4', 0.05), 0, 1.36, -0.22, g);
    mesh(tube(0.03, 0.03, 0.12), gloss('#7fc8a9'), 0.29, 0.81, -0.08, g);
  },
  bossdesk(g, { boss }, { live, loose }) {
    mesh(rounded(2.8, 0.07, 1, 0.02), wood.walnut(), 0, 0.76, 0, g);
    mesh(rounded(2.5, 0.6, 0.05, 0.015), wood.walnut(), 0, 0.42, 0.38, g);
    for (const x of [-1.15, 1.15]) mesh(rounded(0.42, 0.72, 0.84, 0.02), wood.walnut(), x, 0.36, 0, g);
    mesh(rounded(0.6, 0.12, 0.03, 0.01), metal('#d9b45a', 0.25), 0, 0.86, 0.4, g);
    mesh(rounded(0.7, 0.012, 0.44, 0.005), paint('#2f3b36', 0.8), 0, 0.8, -0.2, g);
    mesh(rounded(0.34, 0.016, 0.24, 0.006), steel(), 0, 0.815, -0.2, g);
    mesh(rounded(0.34, 0.22, 0.012, 0.005), steel(), 0, 0.92, -0.06, g).rotation.x = 0.25;
    mesh(tube(0.05, 0.045, 0.1), gloss('#ffffff'), 0.6, 0.85, -0.15, g);
    mesh(tube(0.1, 0.12, 0.02), metal('#d9b45a', 0.25), -0.95, 0.805, -0.05, g);
    mesh(tube(0.014, 0.014, 0.36), metal('#d9b45a', 0.25), -0.95, 0.98, -0.05, g);
    mesh(tube(0.13, 0.17, 0.16), gloss('#2f6b4a'), -0.95, 1.2, -0.05, g);
    mesh(rounded(0.7, 0.86, 0.12, 0.06), paint('#5b3a28', 0.5), 0, 0.86, -1.42, g);
    mesh(rounded(0.64, 0.12, 0.58, 0.05), paint('#5b3a28', 0.5), 0, 0.36, -1.1, g);
    for (const x of [-0.36, 0.36]) mesh(rounded(0.09, 0.08, 0.46, 0.03), paint('#5b3a28', 0.5), x, 0.6, -1.12, g);
    mesh(tube(0.05, 0.05, 0.3), steel(), 0, 0.18, -1.12, g);
    mesh(tube(0.3, 0.34, 0.04), steel(), 0, 0.03, -1.12, g);
    const you = new Human({ name: 'You', color: '#8f2f33', role: 'Boss', ...boss });
    you.root.position.set(0, 0.03, -1.06);
    loose(you.root);
    live(({ t, dt, served }) => { const food = served?.get('boss') ?? null; you.animate(t, dt, { mood: food ? 'eat' : 'sit', food, place: 'boss' }); });
  },
  shelf(g) {
    mesh(rounded(1.6, 1.8, 0.03, 0.01), wood.walnut(), 0, 0.9, -0.18, g);
    for (const x of [-0.79, 0.79]) mesh(rounded(0.03, 1.8, 0.38, 0.01), wood.walnut(), x, 0.9, 0, g);
    for (let r = 0; r < 5; r++) mesh(rounded(1.58, 0.03, 0.38, 0.01), wood.walnut(), 0, 0.03 + r * 0.44, 0, g);
    for (let r = 0; r < 4; r++) {
      let x = -0.72;
      for (let i = 0; x < 0.62; i++) {
        const s = hash(`${r}.${i}`);
        const thick = 0.035 + (s % 4) * 0.012;
        const tall = 0.24 + (s % 5) * 0.025;
        if (s % 9 === 0) { plant(g, x + 0.12, 0.045 + r * 0.44, 0.02, 0.26, s); x += 0.26; continue; }
        mesh(rounded(thick, tall, 0.22, 0.006), paint(BOOKS[s % BOOKS.length], 0.8), x + thick / 2, 0.05 + r * 0.44 + tall / 2, 0.02, g);
        x += thick + 0.004;
      }
    }
  },
  plant(g, f) {
    mesh(tube(0.22, 0.16, 0.42), paint('#d7d3ca', 0.9), 0, 0.21, 0, g);
    mesh(tube(0.2, 0.2, 0.02), paint('#4a3a2c', 1), 0, 0.42, 0, g);
    leaves(g, 0, 0.42, 0, 1, hash(`${f.x},${f.z}`));
  },
  counter(g, f) {
    const w = f.len;
    mesh(rounded(w, 0.84, 0.66, 0.015), paint('#3d5a50', 0.6), 0, 0.42, -0.03, g);
    for (let x = -w / 2 + 0.35; x < w / 2; x += 0.6) mesh(rounded(0.016, 0.78, 0.01, 0.004), paint('#2f473f', 0.6), x, 0.42, 0.302, g);
    mesh(rounded(w + 0.06, 0.05, 0.76, 0.014), paint('#efece6', 0.22), 0, 0.88, 0, g);
    // coffee machine
    const x = -w / 2 + 0.85;
    mesh(rounded(0.62, 0.5, 0.46, 0.04), metal('#c9ced2', 0.22), x, 1.16, -0.06, g);
    mesh(rounded(0.56, 0.05, 0.36, 0.012), black(), x, 0.93, 0.05, g);
    for (const dx of [-0.13, 0.13]) { mesh(tube(0.03, 0.03, 0.07), black(), x + dx, 1.06, 0.2, g); mesh(tube(0.035, 0.03, 0.06), gloss('#ffffff'), x + dx, 0.985, 0.18, g); }
    mesh(ball(0.02), glow('#ff6a4d'), x + 0.22, 1.32, 0.18, g);
    for (let i = 0; i < 6; i++) mesh(tube(0.042, 0.036, 0.08), gloss(['#f4b942', '#d8503f', '#ffffff'][i % 3]), x + 0.5 + (i % 3) * 0.1, 0.945, i < 3 ? -0.12 : -0.01, g);
    if (w > 3) {
      for (let i = 0; i < 6; i++) mesh(ball(0.06), paint(['#c8372d', '#e98b2b', '#8bb04a'][i % 3], 0.35), 0.5 + (i % 3) * 0.1, 0.99 + (i > 2 ? 0.05 : 0), i > 2 ? -0.02 : 0.05, g);
      mesh(tube(0.22, 0.14, 0.08), paint('#ffffff', 0.3), 0.6, 0.94, 0.02, g);
    }
    // fridge at the far end, and shelves on the wall
    mesh(rounded(0.66, 1.75, 0.64, 0.03), metal('#c4cacf', 0.3), w / 2 - 0.36, 0.88, -0.02, g);
    mesh(rounded(0.025, 0.5, 0.03, 0.01), black(), w / 2 - 0.6, 1.1, 0.32, g);
    mesh(rounded(0.62, 0.006, 0.01, 0.002), black(), w / 2 - 0.36, 0.66, 0.302, g);
  },
  table(g) {
    mesh(tube(0.62, 0.62, 0.035), wood.oak(), 0, 0.7, 0, g);
    mesh(tube(0.045, 0.045, 0.66), black(), 0, 0.36, 0, g);
    mesh(tube(0.28, 0.32, 0.03), black(), 0, 0.02, 0, g);
    mesh(tube(0.035, 0.045, 0.12), glass('#dff0f4', 0.5), 0, 0.78, 0, g);
    mesh(ball(0.05), paint('#e0598b', 0.8), 0, 0.88, 0, g);
  },
  stool(g) {
    mesh(tube(0.19, 0.18, 0.05), paint('#d98f3e', 0.7), 0, 0.355, 0, g);
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI / 2) + 0.78;
      const leg = mesh(tube(0.014, 0.014, 0.35), black(), Math.cos(a) * 0.15, 0.17, Math.sin(a) * 0.15, g);
      leg.rotation.set(Math.sin(a) * -0.16, 0, Math.cos(a) * 0.16);
    }
  },
  chair(g) { chair(g, 0, '#3f5872'); },
  meetingtable(g, f) {
    mesh(rounded(f.w, 0.05, f.d, 0.02), wood.walnut(), 0, 0.72, 0, g);
    for (const s of [-1, 1]) mesh(rounded(0.08, 0.7, f.d * 0.55, 0.02), black(), s * (f.w / 2 - 0.35), 0.35, 0, g);
    mesh(tube(0.14, 0.16, 0.035), paint('#20262d', 0.4), 0, 0.765, 0, g);
    for (let x = -f.w / 2 + 0.6, i = 0; x < f.w / 2 - 0.3; x += 0.9, i++) mesh(rounded(0.21, 0.01, 0.29, 0.003), paint('#fbfbf8', 0.95), x, 0.752, i % 2 ? 0.34 : -0.34, g).rotation.y = i * 0.4;
  },
  screen(g) {
    mesh(rounded(1.9, 1.08, 0.06, 0.02), paint('#1a2028', 0.4), 0, 1.45, 0, g);
    const m = mesh(once('wallscreen', () => new THREE.PlaneGeometry(1.78, 0.98)), screen(2), 0, 1.45, 0.032, g);
    m.castShadow = false;
  },
  cooler(g) {
    mesh(rounded(0.36, 0.92, 0.36, 0.04), paint('#f4f6f6', 0.4), 0, 0.46, 0, g);
    mesh(tube(0.15, 0.15, 0.36), glass('#8cc8ea', 0.55), 0, 1.13, 0, g);
    mesh(tube(0.05, 0.15, 0.06), glass('#8cc8ea', 0.55), 0, 0.94, 0, g);
    mesh(rounded(0.2, 0.18, 0.05, 0.01), paint('#c8d0d4', 0.4), 0, 0.72, 0.165, g);
    for (const [x, c] of [[-0.05, '#2f6fd0'], [0.05, '#d8503f']]) mesh(tube(0.014, 0.014, 0.05), paint(c), x, 0.74, 0.2, g);
  },
  printer(g) {
    mesh(rounded(0.74, 0.56, 0.54, 0.02), paint('#e3e6e8', 0.5), 0, 0.28, 0, g);
    mesh(rounded(0.7, 0.3, 0.52, 0.03), paint('#4b545d', 0.5), 0, 0.72, 0, g);
    mesh(rounded(0.66, 0.05, 0.48, 0.015), paint('#e3e6e8', 0.5), 0, 0.9, 0, g);
    mesh(rounded(0.4, 0.012, 0.2, 0.004), paint('#fbfbf8', 0.95), 0, 0.68, 0.28, g);
    mesh(rounded(0.12, 0.06, 0.012, 0.004), glow('#7ad7ff'), 0.22, 0.8, 0.262, g);
  },
  pingpong(g) {
    mesh(rounded(2.7, 0.04, 1.5, 0.012), paint('#1f5f8f', 0.5), 0, 0.72, 0, g);
    for (const z of [-0.73, 0, 0.73]) mesh(rounded(2.7, 0.004, 0.025, 0.001), paint('#ffffff'), 0, 0.742, z, g);
    for (const x of [-1.33, 1.33]) mesh(rounded(0.025, 0.004, 1.5, 0.001), paint('#ffffff'), x, 0.742, 0, g);
    mesh(rounded(0.012, 0.15, 1.66, 0.004), glass('#ffffff', 0.55), 0, 0.82, 0, g);
    for (const x of [-1.0, 1.0]) for (const z of [-0.55, 0.55]) mesh(rounded(0.05, 0.7, 0.05, 0.012), black(), x, 0.35, z, g);
  },
  pod(g, { people, x }) {
    if (people) return arcade(g, ['#2f4fa8', '#b5433a', '#3f7d5a', '#7a4f8f'][Math.abs(Math.round(x)) % 4]);
    mesh(rounded(0.9, 1.9, 0.26, 0.1), gloss('#eceff0'), 0, 0.97, -0.1, g);
    mesh(rounded(0.64, 1.56, 0.06, 0.08), paint('#26313c', 0.4), 0, 0.96, 0.03, g);
    mesh(rounded(0.46, 0.03, 0.02, 0.008), glow('#58c98b'), 0, 1.66, 0.066, g);
    mesh(rounded(0.03, 1.1, 0.02, 0.008), glow('#58c98b'), 0.26, 0.95, 0.066, g);
    mesh(tube(0.38, 0.42, 0.05), metal('#8b949b'), 0, 0.02, 0.5, g);
  },
  sofa(g) {
    const cloth = paint('#c2683f', 0.95);
    const deep = paint('#a95632', 0.95);
    mesh(rounded(2.8, 0.2, 0.86, 0.06), deep, 0, 0.18, 0, g);
    for (const x of [-0.6, 0.6]) {
      mesh(rounded(1.17, 0.16, 0.66, 0.06), cloth, x, 0.32, 0.08, g);
      mesh(rounded(1.15, 0.44, 0.2, 0.08), cloth, x, 0.58, -0.28, g).rotation.x = -0.14;
    }
    mesh(rounded(2.8, 0.6, 0.16, 0.07), deep, 0, 0.42, -0.38, g);
    for (const x of [-1.31, 1.31]) mesh(rounded(0.2, 0.46, 0.86, 0.07), deep, x, 0.33, 0, g);
    for (const x of [-1.25, 1.25]) for (const z of [-0.34, 0.34]) mesh(tube(0.025, 0.018, 0.1), black(), x, 0.05, z, g);
    mesh(rounded(0.36, 0.34, 0.12, 0.055), paint('#e9d8a6', 0.95), -1.0, 0.52, -0.08, g).rotation.set(-0.3, 0.3, 0.1);
  },
};

/** People play on these where robots would recharge. */
function arcade(g, color) {
  const box = paint(color, 0.5);
  mesh(rounded(0.7, 1.0, 0.46, 0.03), box, 0, 0.5, -0.02, g);
  mesh(rounded(0.7, 0.86, 0.26, 0.03), box, 0, 1.36, -0.12, g);
  mesh(rounded(0.7, 0.2, 0.42, 0.03), box, 0, 1.76, -0.04, g);
  for (const x of [-0.335, 0.335]) mesh(rounded(0.03, 1.8, 0.48, 0.012), paint('#23282f', 0.5), x, 0.9, -0.02, g);
  mesh(rounded(0.6, 0.12, 0.012, 0.005), glow('#ffd76a'), 0, 1.77, 0.172, g);
  mesh(rounded(0.56, 0.44, 0.02, 0.01), paint('#10161f', 0.2), 0, 1.34, 0.015, g).rotation.x = -0.12;
  mesh(rounded(0.48, 0.35, 0.012, 0.005), glow('#3b6fd6'), 0, 1.34, 0.026, g).rotation.x = -0.12;
  for (const [x, y, c] of [[-0.14, 1.44, '#ffd76a'], [0.02, 1.38, '#ff8f7a'], [0.13, 1.45, '#8ff0c0'], [0, 1.22, '#ffffff']]) mesh(rounded(0.05, 0.04, 0.012, 0.004), glow(c), x, y, 0.034, g);
  mesh(rounded(0.64, 0.05, 0.26, 0.016), paint('#23282f', 0.5), 0, 1.0, 0.17, g).rotation.x = 0.16;
  mesh(tube(0.011, 0.011, 0.09), steel(), -0.15, 1.07, 0.2, g);
  mesh(ball(0.026), paint('#c8372d', 0.35), -0.15, 1.12, 0.2, g);
  for (const [x, c] of [[0.06, '#ffd23f'], [0.13, '#c8372d'], [0.2, '#58c98b']]) mesh(tube(0.02, 0.02, 0.02), paint(c, 0.4), x, 1.035, 0.2, g);
}

/** A small potted plant on a desk or shelf. */
function plant(g, x, y, z, size, seed) {
  mesh(tube(0.045, 0.035, 0.08), paint('#e6e2d8', 0.9), x, y + 0.04, z, g);
  leaves(g, x, y + 0.08, z, size, seed);
}
const leaf = () => once('leaf', () => {
  const geo = new THREE.SphereGeometry(0.5, 8, 6);
  geo.scale(0.32, 1, 0.07);
  geo.translate(0, 0.5, 0);
  return geo;
});
function leaves(g, x, y, z, size, seed) {
  const n = size > 0.6 ? 15 : 8;
  for (let i = 0; i < n; i++) {
    const m = mesh(leaf(), paint(['#3f7a42', '#5a9450', '#2f6638'][(seed + i) % 3], 0.7), x, y, z, g);
    const long = size * (0.55 + ((seed * (i + 3)) % 7) * 0.05);
    m.scale.set(long, long, long);
    m.rotation.set(0, i * 2.4 + seed, 0);
    m.rotateX(0.18 + (i / n) * 0.85);
  }
}

/** A tree for the garden. */
export function tree(g, x, z, seed) {
  const s = 0.85 + (seed % 5) * 0.11;
  mesh(tube(0.09, 0.15, 1.3), paint('#6d5442', 1), x, 0.6, z, g);
  const crown = once('crown', () => {
    const geo = new THREE.IcosahedronGeometry(1, 2);
    const p = geo.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      v.multiplyScalar(1 + Math.sin(v.x * 7) * Math.cos(v.z * 6 + v.y * 5) * 0.09);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    return geo;
  });
  for (let i = 0; i < 5; i++) {
    const a = i * 1.9 + seed;
    const m = mesh(crown, paint(['#5b8a45', '#6b9a4e', '#4c7a3c'][(seed + i) % 3], 1), x + Math.cos(a) * 0.5 * s, 1.75 * s + (i % 3) * 0.32, z + Math.sin(a) * 0.5 * s, g);
    m.scale.setScalar(s * (0.62 + (i % 2) * 0.16));
  }
}

export function car(g, x, z, ry, color) {
  const c = new THREE.Group();
  c.position.set(x, 0, z);
  c.rotation.y = ry;
  g.add(c);
  mesh(rounded(1.75, 0.55, 4.1, 0.2), gloss(color), 0, 0.52, 0, c);
  mesh(rounded(1.5, 0.55, 2.1, 0.22), paint('#1c242c', 0.12), 0, 0.98, -0.15, c);
  mesh(rounded(1.42, 0.06, 1.7, 0.03), gloss(color), 0, 1.25, -0.15, c);
  for (const sx of [-0.82, 0.82]) for (const sz of [-1.3, 1.3]) {
    mesh(tube(0.33, 0.33, 0.2), paint('#20252a', 0.9), sx, 0.33, sz, c).rotation.z = Math.PI / 2;
    mesh(tube(0.18, 0.18, 0.21), steel(), sx, 0.33, sz, c).rotation.z = Math.PI / 2;
  }
  for (const sx of [-0.6, 0.6]) { mesh(rounded(0.34, 0.12, 0.05, 0.02), glow('#fdf6dc'), sx, 0.6, 2.04, c); mesh(rounded(0.34, 0.12, 0.05, 0.02), glow('#c9372c'), sx, 0.6, -2.04, c); }
}
