// How everyone in the office moves, and how the robots are built. People are in human.js.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { strike } from './moves.js';

const cache = new Map();
const once = (key, make) => cache.get(key) ?? cache.set(key, make()).get(key);
const rounded = (w, h, d, r) => once(`r${w},${h},${d},${r}`, () => new RoundedBoxGeometry(w, h, d, 4, r));
const capsule = (r, l) => once(`c${r},${l}`, () => new THREE.CapsuleGeometry(r, l, 6, 14));
const ball = (r) => once(`b${r}`, () => new THREE.SphereGeometry(r, 20, 14));
const tube = (a, b, h) => once(`t${a},${b},${h}`, () => new THREE.CylinderGeometry(a, b, h, 20));
const paint = (color, rough = 0.42) => once(`m${color}${rough}`, () => new THREE.MeshStandardMaterial({ color, roughness: rough }));
const glow = (color) => once(`g${color}`, () => new THREE.MeshBasicMaterial({ color }));

function mesh(geo, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent?.add(m);
  return m;
}
export const group = (x, y, z, parent) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

// ---------- food ----------
const CM = 0.014; // a bit larger than life, so you can tell from above what it is
const SHAPE = {
  ball: () => new THREE.SphereGeometry(0.5, 20, 14),
  dome: () => new THREE.SphereGeometry(0.5, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 2, 1),
  box: () => new RoundedBoxGeometry(1, 1, 1, 2, 0.1),
  disc: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 28),
  cone: () => new THREE.ConeGeometry(0.5, 1, 20),
  ring: () => new THREE.TorusGeometry(0.34, 0.16, 12, 28).rotateX(Math.PI / 2).scale(1, 3.1, 1),
  stick: () => new THREE.CapsuleGeometry(0.5, 2, 6, 14).rotateZ(Math.PI / 2).scale(1 / 3, 1, 1),
  bowl: () => new THREE.LatheGeometry([[0, 0], [3.6, 0], [3.8, 0.8], [7, 4], [8, 7], [7.5, 7], [6.5, 4.2], [0, 1.2]].map(([x, y]) => new THREE.Vector2(x, y)), 32),
};
const clear = () => once('clear', () => new THREE.MeshStandardMaterial({ color: '#dff0f4', roughness: 0.06, transparent: true, opacity: 0.35, depthWrite: false }));
/** One dish with what is on it, see food.js. It stands on y = 0. */
function dish({ on, fill, parts }) {
  const g = new THREE.Group();
  const put = (shape, material, [w, h, d], [x, y, z] = [0, 0, 0], tilt = 0) => {
    const m = mesh(once(`food ${shape}`, SHAPE[shape]), material, x, y + (shape === 'dome' || shape === 'bowl' ? 0 : h / 2), z, g);
    m.scale.set(w, h, d);
    m.rotation.z = (tilt * Math.PI) / 180;
    return m;
  };
  const china = shell('#ffffff');
  const inside = fill ? paint(fill, 0.5) : china;
  const floor = { // draws the dish and says how high the food sits
    plate() { put('disc', china, [25, 1, 25]); put('ring', china, [26, 1.4, 26], [0, 0.4, 0]); return 1; },
    bowl() { put('bowl', china, [1.1, 1, 1.1]); put('disc', inside, [15.6, 0.6, 15.6], [0, 5, 0]); return 5.4; },
    board() { put('box', paint('#8a5a35', 0.6), [30, 1.6, 27]); return 1.6; },
    box() { put('box', inside, [12, 9.5, 8]); put('box', china, [12.2, 2, 8.2], [0, 3.6, 0]); return 7.5; },
    glass() { put('disc', inside, [7.2, 11, 7.2], [0, 0.6, 0]); put('disc', clear(), [8.2, 14, 8.2]); return 11.4; },
    mug() { put('disc', china, [9, 9, 9]); put('disc', inside, [7.8, 0.4, 7.8], [0, 8.8, 0]); const ear = put('ring', china, [6, 1.4, 6], [5, 4.4, 0]); ear.rotation.x = Math.PI / 2; return 9; },
    hand: () => 0,
  }[on]();
  for (const x of parts) put(x.shape, paint(x.color, 0.55), [x.w, x.h, x.d], [x.x, x.y + floor, x.z], x.tilt);
  g.scale.setScalar(CM);
  return g;
}
/** What was ordered, laid out at these places. A place is [x, y, z]. */
function lay(g, foods, places) {
  g.clear();
  foods.slice(0, places.length).forEach((f, i) => { const d = dish(f); d.position.set(...places[i]); g.add(d); });
}
/** Where food stands in front of somebody who sits: at the lunch table, at their desk, and at the boss's desk. */
export const PLACES = {
  lunch: [[0, 0.72, 0.64], [0.28, 0.72, 0.56], [-0.28, 0.72, 0.56], [0, 0.72, 0.9]],
  desk: [[0.5, 0.765, 0.68], [-0.52, 0.765, 0.66], [0.62, 0.765, 1], [-0.62, 0.765, 1]],
  boss: [[0.62, 0.765, 1.2], [-0.6, 0.765, 1.2], [1.02, 0.765, 1.2], [-0.62, 0.765, 0.86]],
};

// ---------- faces ----------
const FACES = {
  calm: (c) => { eye(c, 40); eye(c, 88); smile(c, 8); },
  blink: (c) => { line(c, 30, 32, 50, 32); line(c, 78, 32, 98, 32); smile(c, 8); },
  happy: (c) => { arc(c, 40); arc(c, 88); smile(c, 14); },
  focus: (c) => { box(c, 31, 27, 18, 14); box(c, 79, 27, 18, 14); line(c, 56, 50, 72, 50); },
  sleep: (c) => { line(c, 28, 34, 52, 34); line(c, 76, 34, 100, 34); c.font = '600 18px sans-serif'; c.fillText('z', 108, 20); },
  talk: (c) => { eye(c, 40); eye(c, 88); c.beginPath(); c.ellipse(64, 50, 9, 7, 0, 0, 7); c.fill(); },
  ask: (c) => { eye(c, 34); eye(c, 94); c.font = '700 40px sans-serif'; c.textAlign = 'center'; c.fillText('?', 64, 47); },
};
const eye = (c, x) => { c.beginPath(); c.roundRect(x - 8, 16, 16, 26, 8); c.fill(); };
const box = (c, x, y, w, h) => { c.beginPath(); c.roundRect(x, y, w, h, 5); c.fill(); };
const line = (c, x0, y0, x1, y1) => { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
const arc = (c, x) => { c.beginPath(); c.arc(x, 38, 11, Math.PI * 1.08, Math.PI * 1.92); c.stroke(); };
const smile = (c, w) => { c.beginPath(); c.arc(64, 44, w, 0.25, Math.PI - 0.25); c.stroke(); };
const face = (name) =>
  once(`f${name}`, () => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const c = canvas.getContext('2d');
    c.scale(2, 2);
    c.fillStyle = '#10182a';
    c.fillRect(0, 0, 128, 64);
    c.fillStyle = c.strokeStyle = '#bff4ff';
    c.lineWidth = 5;
    c.lineCap = 'round';
    FACES[name](c);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map });
  });

const SHELLS = ['#f3f5f5', '#d9dde0', '#ece4d6', '#aeb7be', '#4a535c'];
const JOINT = '#3c444c';
const shell = (color) => once(`shell${color}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.15 }));
const joint = () => once('joint', () => new THREE.MeshStandardMaterial({ color: JOINT, roughness: 0.38, metalness: 0.7 }));

// ---------- headgear, so colleagues in one colour still look different ----------
const HATS = {
  antenna: (h) => { mesh(tube(0.009, 0.009, 0.13), joint(), 0.09, 0.41, 0, h).rotation.z = -0.15; mesh(ball(0.028), glow('#ffd23f'), 0.1, 0.49, 0, h); },
  cap: (h, m) => { mesh(once('dome', () => new THREE.SphereGeometry(0.185, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)), m, 0, 0.3, -0.01, h).scale.y = 0.62; mesh(rounded(0.25, 0.018, 0.14, 0.009), m, 0, 0.315, 0.2, h); },
  headset: (h) => {
    mesh(once('band', () => new THREE.TorusGeometry(0.195, 0.016, 10, 28, Math.PI)), joint(), 0, 0.2, 0, h);
    for (const x of [-0.195, 0.195]) mesh(tube(0.062, 0.062, 0.05), paint('#23292f', 0.6), x, 0.19, 0, h).rotation.z = Math.PI / 2;
    mesh(capsule(0.008, 0.13), joint(), 0.17, 0.12, 0.11, h).rotation.x = Math.PI / 2;
  },
  tuft: (h) => { for (let i = -1; i <= 1; i++) mesh(capsule(0.024, 0.06), joint(), i * 0.055, 0.37, 0.02, h).rotation.z = -i * 0.55; },
  bun: (h, m) => { mesh(ball(0.075), m, 0, 0.39, -0.07, h); mesh(once('bunband', () => new THREE.TorusGeometry(0.05, 0.012, 8, 20)), paint('#ffd23f'), 0, 0.345, -0.055, h).rotation.x = Math.PI / 2; },
  glasses: (h) => {
    for (const x of [-0.068, 0.068]) mesh(once('rim', () => new THREE.TorusGeometry(0.055, 0.008, 8, 24)), paint('#1d2329'), x, 0.2, 0.185, h);
    mesh(rounded(0.03, 0.01, 0.01, 0.004), paint('#1d2329'), 0, 0.205, 0.187, h);
  },
  beret: (h, m) => { const b = mesh(ball(0.17), m, 0.03, 0.345, -0.01, h); b.scale.set(1.05, 0.34, 1.05); b.rotation.z = -0.18; },
};
/** People dress for the job. */
const hatFor = (role, seed) => {
  const known = [[/office (boy|girl)|peon|runner|helper|driver|guard|security/i, 'cap'], [/develop|engineer|support|IT |recep|sales|call/i, 'headset'], [/design|art|creative|copy/i, 'beret'], [/account|financ|analyst|legal|research|tester/i, 'glasses'], [/HR|recruit|people/i, 'bun']].find(([re]) => re.test(role));
  return known?.[1] ?? Object.keys(HATS)[seed % 7];
};

export function hash(text) {
  let h = 7;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

export const STAND = 0.61; // hip height
const SIT = 0.45;

/** The skeleton and its movements. A body adds head, face, arms and legs, calls finish(), and answers look(name) with a face. */
export class Figure {
  constructor(name) {
    this.root = new THREE.Group();
    this.seed = hash(name) % 1000;
    this.body = group(0, STAND, 0, this.root);
  }

  /** shoulder: how far the arms are from the middle, so trays and folders sit in front of the body. */
  finish(shoulder) {
    this.inward = 0.235 - shoulder;
    // Things to carry. Only one shows at a time.
    const paper = paint('#fbfbf8', 0.95);
    this.props = {
      mug: this.prop(1, (g) => { g.rotation.x = 1.6; mesh(tube(0.043, 0.037, 0.085), shell('#ffffff'), 0, 0, 0, g); mesh(tube(0.037, 0.037, 0.004), paint('#5b3a22', 0.4), 0, 0.043, 0, g); }),
      phone: this.prop(1, (g) => { g.rotation.x = 1; mesh(rounded(0.07, 0.13, 0.012, 0.005), paint('#10182a', 0.2), 0, 0, 0, g); }),
      bat: this.prop(1, (g) => { mesh(tube(0.08, 0.08, 0.014), paint('#c8372d'), 0, 0.02, 0.09, g).rotation.x = 0.2; }),
      folder: this.prop(0, (g) => { g.rotation.x = 1.5; mesh(rounded(0.22, 0.02, 0.29, 0.006), paint('#f0b429', 0.8), 0.13, 0.02, 0.06, g); mesh(rounded(0.2, 0.012, 0.27, 0.003), paper, 0.13, 0.034, 0.06, g); }),
      paper: this.prop(0, (g) => { g.rotation.x = 1.1; mesh(rounded(0.2, 0.006, 0.27, 0.002), paper, 0.1, 0.02, 0.06, g); }),
      tray: this.prop(0, (g) => { // turned back so it stays level in raised hands
        g.rotation.x = 1.5;
        mesh(rounded(0.44, 0.02, 0.28, 0.008), paint('#7d5438', 0.5), 0.22, 0.04, 0.05, g);
        for (const x of [0.1, 0.23, 0.36]) mesh(tube(0.04, 0.034, 0.08), shell('#ffffff'), x, 0.09, 0.05, g);
      }),
      dish: this.prop(0, (g) => { g.rotation.x = 1.5; }), // these two carry what was ordered
      cup: this.prop(1, (g) => { g.rotation.x = 1.6; }),
    };
    this.meal = group(0, 0, 0, this.root); // what stands in front of them
    this.pose = { aL: 0, aR: 0, eL: -0.2, eR: -0.2, zL: 0.1, zR: 0.1, lL: 0, lR: 0, kL: 0, kR: 0, hx: 0, hy: 0, y: STAND, lean: 0, tilt: 0 };
    this.root.traverse((o) => (o.userData.robot = this));
  }

  prop(hand, build) {
    const g = new THREE.Group();
    g.position.set(hand ? 0 : -this.inward, -0.2, 0.04); // two-handed things hang from the left hand
    this.arms[hand].lower.add(g);
    build(g);
    g.visible = false;
    return g;
  }

  /** What they carry, or have in front of them when place is one of PLACES. */
  hold(foods, place) {
    if (foods === this.foods && place === this.place) return;
    [this.foods, this.place] = [foods, place];
    const { dish: both, cup } = this.props;
    for (const g of [both, cup, this.meal]) g.clear();
    if (!foods) return;
    if (place) return lay(this.meal, foods, PLACES[place]);
    if (foods.length === 1 && ['glass', 'mug', 'hand'].includes(foods[0].on)) return lay(cup, foods, [[0, -0.06, 0]]);
    if (foods.length > 1) mesh(rounded(0.26 * foods.length + 0.06, 0.02, 0.36, 0.008), paint('#7d5438', 0.5), 0.22, 0.03, 0.05, both);
    const load = new THREE.Group();
    both.add(load);
    lay(load, foods, foods.map((_, i) => [0.22 + (i - (foods.length - 1) / 2) * 0.27, 0.04, 0.05]));
    if (foods.length > 1) for (const d of load.children) d.scale.multiplyScalar(0.72);
  }
  /** Needs both hands for what they carry. */
  get loaded() { return this.props.dish.children.length > 0; }

  /** mood: what the body is doing. See the switch below for the full set. food: see hold(). */
  animate(t, dt, { mood, walked, talking, prop, lookAt = 0, move, food = null, place = null }) {
    this.hold(food, place);
    if (food && !place) prop = this.loaded ? 'dish' : 'cup';
    const p = { aL: 0, aR: 0, eL: -0.25, eR: -0.25, zL: 0.1, zR: 0.1, lL: 0, lR: 0, kL: 0, kR: 0, hx: 0, hy: lookAt, y: STAND + Math.sin(t * 2 + this.seed) * 0.005, lean: 0, tilt: 0, turn: 0 };
    const s = t + this.seed;
    const sit = () => { p.y += SIT - STAND; p.lL = p.lR = -1.5; p.kL = p.kR = 1.45; };
    let look = 'calm';
    switch (mood) {
      case 'walk': {
        const a = walked * 4.1;
        p.lL = Math.sin(a) * 0.56;
        p.lR = -p.lL;
        p.kL = Math.max(0, Math.cos(a)) * 0.8;
        p.kR = Math.max(0, -Math.cos(a)) * 0.8;
        p.aL = -p.lL * 0.8;
        p.aR = -p.lR * 0.8;
        p.y = STAND + Math.abs(Math.cos(a)) * 0.022;
        p.lean = 0.06;
        break;
      }
      case 'type':
        sit();
        p.aL = -0.95 + Math.sin(s * 17) * 0.05;
        p.aR = -0.95 + Math.sin(s * 15 + 1) * 0.05;
        p.eL = p.eR = -0.65;
        p.zL = p.zR = -0.05;
        p.hx = 0.14 + Math.sin(s * 0.7) * 0.04;
        p.hy += Math.sin(s * 0.5) * 0.12;
        look = 'focus';
        break;
      case 'sit':
        sit();
        p.aL = p.aR = -0.55;
        p.eL = p.eR = -0.5;
        // Nobody sits still: look round, stretch, rest a chin on a hand, scroll a little.
        switch (lookAt ? 0 : Math.floor(s / 7) % 5) {
          case 1: { const up = Math.sin(((s % 7) / 7) * Math.PI); p.aL = p.aR = -0.55 - up * 2.3; p.zL = p.zR = 0.1 + up * 0.25; p.hx = -up * 0.25; p.lean = -up * 0.12; break; }
          case 2: p.aR = -1.25; p.eR = -1.75; p.zR = -0.25; p.hx = 0.12; p.hy += 0.3; break;
          case 3: p.aR = -0.95 + Math.sin(s * 3) * 0.04; p.eR = -0.6; p.hx = 0.12; break;
          default: p.hy += Math.sin(s * 0.4) * 0.35;
        }
        break;
      case 'ask':
        sit();
        p.aR = -3 + Math.sin(s * 5) * 0.14;
        p.eR = -0.1;
        p.aL = -0.6;
        look = 'ask';
        break;
      case 'eat': {
        sit();
        const bite = Math.max(0, Math.sin(s * 1.3));
        p.aR = -0.7 - bite * 0.8;
        p.eR = -0.7 - bite * 1.1;
        p.aL = -0.7;
        p.hx = bite * 0.1;
        look = bite > 0.7 ? 'happy' : 'calm';
        break;
      }
      case 'drink': {
        const sip = Math.max(0, Math.sin(s * 0.9)) ** 3;
        p.aR = -0.6 - sip * 0.9;
        p.eR = -1.1 - sip * 0.8;
        p.hx = -sip * 0.2;
        look = sip > 0.5 ? 'happy' : 'calm';
        break;
      }
      case 'toilet':
        sit();
        p.aL = p.aR = -0.75;
        p.eL = p.eR = -0.9;
        p.zL = p.zR = -0.1;
        p.hx = 0.32;
        look = 'focus';
        break;
      case 'wash':
        p.aL = -1 + Math.sin(s * 11) * 0.12;
        p.aR = -1 - Math.sin(s * 11) * 0.12;
        p.eL = p.eR = -0.3;
        p.zL = p.zR = -0.2;
        p.hx = 0.2;
        break;
      case 'bat':
        p.aR = -1 + Math.sin(s * 5.2) * 0.7;
        p.eR = -0.6;
        p.zR = 0.3;
        p.lean = 0.1;
        p.y += Math.abs(Math.sin(s * 2.6)) * 0.02;
        look = 'happy';
        break;
      case 'play': // at the arcade machine
        p.aL = -0.75 + Math.sin(s * 9) * 0.06;
        p.aR = -0.75 + Math.sin(s * 13 + 1) * 0.08;
        p.eL = p.eR = -0.85;
        p.zL = p.zR = -0.05;
        p.lean = 0.05 + Math.sin(s * 1.7) * 0.03;
        p.hx = 0.1;
        look = Math.sin(s * 0.8) > 0.6 ? 'happy' : 'focus';
        break;
      case 'sleep':
        p.hx = 0.35 + Math.sin(s) * 0.03;
        look = 'sleep';
        break;
      case 'nap':
        sit();
        p.hx = -0.25;
        look = 'sleep';
        break;
      case 'carry':
        p.aL = p.aR = -0.9;
        p.eL = p.eR = -0.6;
        break;
      case 'explain': // talking something through with a colleague
        p.aL = -0.7 + Math.sin(s * 2.7) * 0.35;
        p.eL = -1.1 + Math.sin(s * 2.1) * 0.3;
        p.aR = -0.5 + Math.sin(s * 1.9 + 2) * 0.2;
        p.eR = -0.9;
        p.hx = Math.sin(s * 3) * 0.05;
        break;
      case 'dance':
        strike(p, move);
        look = 'happy';
        break;
      case 'touch': // reaches out to something
        p.aR = -1.35;
        p.eR = -0.15;
        p.lean = 0.1;
        p.hx = 0.12;
        break;
      case 'read':
        p.hx = 0.42;
        break;
      case 'bite': // eats what they hold in both hands, see below
        look = 'happy';
        break;
      case 'jump':
        p.lL = -0.55; p.lR = 0.2;
        p.kL = 0.9; p.kR = 0.7;
        p.aL = p.aR = -0.5;
        p.zL = p.zR = 0.55;
        break;
      case 'cheer':
        p.aL = p.aR = -2.9 + Math.sin(s * 12) * 0.2;
        p.zL = p.zR = 0.35;
        look = 'happy';
        break;
      default:
        p.hy += Math.sin(s * 0.5) * 0.25;
    }
    if (['tray', 'dish', 'folder', 'paper'].includes(prop)) {
      const up = ['bite', 'eat'].includes(mood) ? Math.max(0, Math.sin(s * 1.6)) : 0;
      p.aL = p.aR = -0.9 - up * 0.45;
      p.eL = p.eR = -0.6 - up * 0.75;
      p.hx += up * 0.2;
    }
    if ((prop === 'mug' || prop === 'cup') && !['drink', 'eat'].includes(mood)) { p.aR = -0.55; p.eR = -1.05; }
    if (talking) {
      look = Math.sin(s * 14) > 0 ? 'talk' : 'calm';
      if (mood !== 'type' && mood !== 'dance') { p.aL += Math.sin(s * 3) * 0.2 - 0.3; p.eL -= 0.5; }
      p.hx += Math.sin(s * 6) * 0.05;
    }
    if (look === 'calm' && (s % 4) < 0.13) look = 'blink';

    const k = mood === 'walk' || mood === 'dance' ? 1 - Math.exp(-22 * dt) : 1 - Math.exp(-9 * dt);
    const q = this.pose;
    for (const key in q) q[key] += (p[key] - q[key]) * k;
    const [L, R] = this.arms;
    L.upper.rotation.set(q.aL, 0, -q.zL);
    R.upper.rotation.set(q.aR, 0, q.zR);
    L.lower.rotation.x = q.eL;
    R.lower.rotation.x = q.eR;
    this.legs[0].upper.rotation.set(q.lL, 0, -q.tilt);
    this.legs[1].upper.rotation.set(q.lR, 0, -q.tilt);
    this.legs[0].lower.rotation.x = q.kL;
    this.legs[1].lower.rotation.x = q.kR;
    this.head.rotation.set(q.hx, q.hy, 0);
    this.body.position.y = q.y;
    this.body.rotation.set(q.lean, p.turn, q.tilt);
    this.face.material = this.look(look);
    for (const [name, g] of Object.entries(this.props)) g.visible = name === prop;
  }
}

export class Robot extends Figure {
  constructor({ name, color, role = '', lead }) {
    super(name);
    const seed = hash(name);
    const coat = paint(color, 0.62);
    const skin = shell(SHELLS[(seed >>> 3) % SHELLS.length]);
    const body = this.body;

    mesh(rounded(0.27, 0.13, 0.19, 0.055), joint(), 0, 0.01, 0, body);
    mesh(tube(0.095, 0.105, 0.12), joint(), 0, 0.11, 0, body);
    mesh(rounded(0.38, 0.31, 0.24, 0.095), coat, 0, 0.3, 0, body);
    mesh(rounded(0.4, 0.07, 0.23, 0.034), skin, 0, 0.425, 0, body); // collar plate
    if (lead) { // shirt and tie
      mesh(rounded(0.11, 0.2, 0.012, 0.006), paint('#ffffff', 0.8), 0, 0.32, 0.118, body);
      const tie = mesh(once('tie', () => new THREE.ConeGeometry(0.032, 0.18, 4).rotateY(Math.PI / 4)), paint('#1d2a55', 0.6), 0, 0.31, 0.128, body);
      tie.scale.z = 0.35;
    } else mesh(ball(0.017), glow('#ffd23f'), 0, 0.36, 0.118, body);
    // name badge
    mesh(rounded(0.066, 0.045, 0.008, 0.004), paint('#ffffff', 0.5), 0.105, 0.35, 0.119, body);
    mesh(rounded(0.066, 0.012, 0.004, 0.002), paint('#ffd23f', 0.5), 0.105, 0.364, 0.123, body);

    const head = (this.head = group(0, 0.475, 0, body));
    mesh(tube(0.045, 0.055, 0.1), joint(), 0, 0.01, 0, head);
    mesh(rounded(0.35, 0.31, 0.32, 0.13), skin, 0, 0.2, 0, head);
    mesh(rounded(0.3, 0.21, 0.05, 0.024), paint('#10182a', 0.12), 0, 0.195, 0.143, head);
    this.face = mesh(once('screen', () => screen(0.26, 0.165, 0.05)), face('calm'), 0, 0.195, 0.1695, head);
    this.face.castShadow = false;
    for (const x of [-0.18, 0.18]) mesh(tube(0.045, 0.045, 0.035), coat, x, 0.2, 0, head).rotation.z = Math.PI / 2;
    HATS[hatFor(role, Math.floor(seed / 7))](head, coat);

    this.arms = [-1, 1].map((side) => {
      const upper = group(side * 0.235, 0.39, 0, body);
      mesh(ball(0.068), skin, 0, 0, 0, upper);
      mesh(capsule(0.045, 0.13), coat, 0, -0.105, 0, upper);
      const lower = group(0, -0.215, 0, upper);
      mesh(ball(0.042), joint(), 0, 0, 0, lower);
      mesh(capsule(0.038, 0.1), skin, 0, -0.085, 0, lower);
      mesh(rounded(0.06, 0.06, 0.035, 0.015), joint(), 0, -0.175, 0, lower);
      for (const x of [-0.02, 0, 0.02]) mesh(capsule(0.009, 0.035), joint(), x, -0.215, 0.004, lower);
      mesh(capsule(0.01, 0.025), joint(), -side * 0.036, -0.18, 0.012, lower).rotation.z = side * 0.6;
      return { upper, lower };
    });
    this.legs = [-1, 1].map((side) => {
      const upper = group(side * 0.085, -0.02, 0, body);
      mesh(capsule(0.058, 0.13), paint('#3a4450', 0.75), 0, -0.12, 0, upper);
      const lower = group(0, -0.255, 0, upper);
      mesh(ball(0.05), joint(), 0, 0, 0, lower);
      mesh(capsule(0.047, 0.15), skin, 0, -0.135, 0, lower);
      mesh(rounded(0.105, 0.07, 0.21, 0.03), coat, 0, -0.295, 0.035, lower);
      mesh(rounded(0.11, 0.022, 0.215, 0.01), paint('#22282e', 0.9), 0, -0.325, 0.035, lower);
      return { upper, lower };
    });
    this.finish(0.235);
  }

  look(name) { return face(name); }
}

function screen(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y).quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r).quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h).quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r).quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ShapeGeometry(s, 8);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - x) / w, (pos.getY(i) - y) / h);
  return g;
}

export { mesh, rounded, tube, ball, paint, glow, capsule, once };
