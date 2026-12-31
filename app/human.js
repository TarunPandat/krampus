// One small person: face, hair and work clothes on the same skeleton as the robots, so both move alike.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Figure, STAND, ball, capsule, group, hash, mesh, once, paint, rounded, tube } from './robot.js';

export const SKINS = { 0: 'Very light', 1: 'Light', 2: 'Medium', 3: 'Tan', 4: 'Brown', 5: 'Deep brown' };
const TONES = ['#f2cdb2', '#e2ae8a', '#c98f68', '#a96f49', '#7d4d32', '#583624'];
const HAIR_COLORS = ['#1c1715', '#2c1e18', '#4b3021', '#74492b', '#a97c4c', '#8d8883'];
const IRIS = ['#4a2e1c', '#5b3d22', '#3f5d78', '#4f6a48'];
const TROUSERS = ['#2b313b', '#343d52', '#6d6353', '#484c52', '#23272e'];
const mix = (a, b, k) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;

// ---------- head ----------
const HEAD = [0.098, 0.13, 0.114]; // half width, height and depth
/** A ball pushed into the shape of a head: narrower jaw, chin a little forward. */
function sculpt(geo, grow = 1) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const low = Math.max(0, -y);
    x *= 1 - 0.3 * low * low;
    if (z > 0) z = z * (1 - 0.08 * low) + 0.1 * low * z;
    p.setXYZ(i, x * HEAD[0] * grow, y * HEAD[1] * grow, z * HEAD[2] * grow);
  }
  geo.computeVertexNormals();
  return geo;
}
const [WIDE, TOP, TALL] = [2.6, 0.75, 2.15]; // the part of the head the face is drawn on, in radians
const skull = () => once('skull', () => sculpt(new THREE.SphereGeometry(1, 36, 28)));
const mask = () => once('mask', () => sculpt(new THREE.SphereGeometry(1, 36, 28, Math.PI / 2 - WIDE / 2, WIDE, TOP, TALL), 1.006));

const SIZE = 384;
const MID = SIZE / 2;
const EYE = { x: 54, y: 144, w: 25, h: 15 };
const MOUTH = 246;
function drawFace(c, look, { skin, hair, iris, beard }) {
  const dark = mix(skin, '#1a0f0c', 0.72);
  const lip = mix(skin, '#a03a44', 0.42);
  c.lineCap = 'round';
  for (const x of [MID - 74, MID + 74]) { // warm cheeks
    const g = c.createRadialGradient(x, 205, 4, x, 205, 42);
    g.addColorStop(0, `${mix(skin, '#d0484c', 0.5)}50`);
    g.addColorStop(1, `${mix(skin, '#d0484c', 0.5)}00`);
    c.fillStyle = g;
    c.fillRect(x - 44, 160, 88, 90);
  }
  if (beard) {
    c.save();
    c.filter = 'blur(4px)';
    c.fillStyle = hair;
    c.beginPath();
    c.moveTo(-20, 120);
    c.lineTo(22, 130);
    c.bezierCurveTo(40, 215, 90, 232, MID - 46, 226);
    c.quadraticCurveTo(MID - 14, 212, MID, 220);
    c.quadraticCurveTo(MID + 14, 212, MID + 46, 226);
    c.bezierCurveTo(SIZE - 90, 232, SIZE - 40, 215, SIZE - 22, 130);
    c.lineTo(SIZE + 20, 120);
    c.lineTo(SIZE + 20, SIZE + 20);
    c.lineTo(-20, SIZE + 20);
    c.fill();
    c.restore();
  }
  const closed = { blink: 1, sleep: 1, happy: -1 }[look];
  for (const side of [-1, 1]) {
    const x = MID + side * EYE.x;
    const { y, w } = EYE;
    const h = look === 'focus' ? 10 : look === 'ask' ? 18 : EYE.h;
    if (closed) {
      c.strokeStyle = dark;
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(x - w + 2, y + 2);
      c.quadraticCurveTo(x, y + 2 + closed * 14, x + w - 2, y + 2);
      c.stroke();
    } else {
      const almond = () => { c.beginPath(); c.moveTo(x - w, y + 2); c.quadraticCurveTo(x, y - h * 1.7, x + w, y + 2); c.quadraticCurveTo(x, y + h * 1.4, x - w, y + 2); };
      c.save();
      almond();
      c.fillStyle = '#fbf9f5';
      c.fill();
      c.clip();
      const down = look === 'focus' ? 4 : 0;
      for (const [r, color] of [[14.5, iris], [7.5, '#120c0a']]) { c.fillStyle = color; c.beginPath(); c.arc(x, y + down, r, 0, 7); c.fill(); }
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(x + 5, y - 5 + down, 3.6, 0, 7);
      c.fill();
      c.restore();
      c.strokeStyle = dark;
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(x - w - 1, y + 2);
      c.quadraticCurveTo(x, y - h * 1.75, x + w + 1, y + 2);
      c.stroke();
    }
    const raise = { ask: -10, happy: -6, talk: -3, focus: 6 }[look] ?? 0;
    c.strokeStyle = mix(hair, '#241812', 0.35);
    c.lineWidth = 9;
    c.beginPath();
    c.moveTo(x - side * 24, y - 32 + raise + (look === 'focus' ? 5 : 0));
    c.quadraticCurveTo(x + side * 4, y - 45 + raise, x + side * 30, y - 31 + raise);
    c.stroke();
  }
  // Mouth
  if (look === 'talk' || look === 'ask') {
    const [w, h] = look === 'talk' ? [24, 14] : [12, 11];
    c.fillStyle = lip;
    c.beginPath(); c.ellipse(MID, MOUTH, w + 5, h + 5, 0, 0, 7); c.fill();
    c.fillStyle = '#551c20';
    c.beginPath(); c.ellipse(MID, MOUTH, w, h, 0, 0, 7); c.fill();
    if (look === 'talk') { c.fillStyle = '#fdfbf6'; c.beginPath(); c.roundRect(MID - 15, MOUTH - 12, 30, 7, 3); c.fill(); }
  } else {
    const [w, up] = { happy: [42, 24], focus: [26, 3], sleep: [22, 2] }[look] ?? [34, 12];
    c.strokeStyle = lip;
    c.lineWidth = 11;
    c.beginPath(); c.moveTo(MID - w + 6, MOUTH - up * 0.35); c.quadraticCurveTo(MID, MOUTH + up, MID + w - 6, MOUTH - up * 0.35); c.stroke();
    c.strokeStyle = mix(lip, '#3a1014', 0.6);
    c.lineWidth = 4;
    c.beginPath(); c.moveTo(MID - w, MOUTH - up * 0.5); c.quadraticCurveTo(MID, MOUTH + up, MID + w, MOUTH - up * 0.5); c.stroke();
  }
}
const faceOf = (look, who) => once(`human${look}${who.skin}${who.hair}${who.iris}${who.beard}`, () => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  drawFace(canvas.getContext('2d'), look, who);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
});

// ---------- hair ----------
const strands = (color) => once(`hair${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.62, side: THREE.DoubleSide }));
/** Hair that hugs the head. drop is how far it comes down, tilt how high the forehead shows. */
const crown = (grow, drop = 1.62, tilt = -0.7) => once(`crown${grow}${drop}${tilt}`, () => new THREE.SphereGeometry(1, 32, 18, 0, Math.PI * 2, 0, drop).rotateX(tilt).scale(HEAD[0] * grow, HEAD[1] * (grow + 0.02), HEAD[2] * grow));
const lump = (parent, m, x, y, z, w, h, d, turn = 0) => { const b = mesh(ball(1), m, x, y, z, parent); b.scale.set(w, h, d); b.rotation.z = turn; return b; };
const fringe = (h, m, side = 1) => { lump(h, m, side * -0.022, 0.098, 0.074, 0.082, 0.032, 0.044, side * 0.3); lump(h, m, side * 0.058, 0.088, 0.062, 0.042, 0.028, 0.042, side * -0.55); };
const curls = (reach) => once(`curls${reach}`, () => {
  const all = [];
  for (let i = 0; i < 90; i++) { // spread evenly over a ball, leaving out the face
    const y = 1 - (i / 89) * 2;
    const a = i * 2.39996;
    const r = Math.sqrt(1 - y * y);
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    if (y < reach || (z > 0.25 && y < 0.62)) continue;
    all.push(new THREE.SphereGeometry(0.032 + (i % 3) * 0.004, 10, 8).translate(x * HEAD[0] * 1.12, y * HEAD[1] * 1.1 + 0.008, z * HEAD[2] * 1.1));
  }
  return mergeGeometries(all);
});
const STYLES = {
  short: (h, m) => { mesh(crown(1.07), m, 0, 0.004, 0, h); fringe(h, m); },
  side: (h, m) => { mesh(crown(1.08), m, 0, 0.004, 0, h); lump(h, m, -0.02, 0.108, 0.05, 0.088, 0.036, 0.066, 0.22); lump(h, m, 0.074, 0.08, 0.04, 0.026, 0.036, 0.052, -0.4); },
  buzz: (h, m) => mesh(crown(1.025, 1.56), m, 0, 0.002, 0, h),
  curly: (h, m) => { mesh(crown(1.04), m, 0, 0.004, 0, h); mesh(curls(-0.35), m, 0, 0, 0, h); },
  long: (h, m) => {
    mesh(crown(1.08), m, 0, 0.004, 0, h);
    fringe(h, m, -1);
    lump(h, m, 0, -0.075, -0.062, 0.108, 0.175, 0.062);
    for (const x of [-1, 1]) lump(h, m, x * 0.09, -0.06, 0.004, 0.026, 0.13, 0.05, x * 0.06);
  },
  bob: (h, m) => {
    mesh(crown(1.1, 1.7), m, 0, 0.004, 0, h);
    lump(h, m, 0, 0.088, 0.078, 0.084, 0.034, 0.034);
    lump(h, m, 0, -0.045, -0.05, 0.112, 0.1, 0.072);
    for (const x of [-1, 1]) lump(h, m, x * 0.092, -0.035, 0.012, 0.028, 0.088, 0.056);
  },
  pony: (h, m) => {
    mesh(crown(1.06), m, 0, 0.004, 0, h);
    fringe(h, m, -1);
    lump(h, m, 0, 0.055, -0.135, 0.036, 0.036, 0.036);
    lump(h, m, 0, -0.045, -0.165, 0.036, 0.115, 0.034).rotation.x = 0.16;
  },
  bun: (h, m) => { mesh(crown(1.06), m, 0, 0.004, 0, h); fringe(h, m); lump(h, m, 0, 0.128, -0.075, 0.052, 0.048, 0.052); },
  beard: (h, m) => STYLES.short(h, m),
  bald: () => {},
};
export const HAIR = { short: 'Short', side: 'Side parting', buzz: 'Very short', curly: 'Curly', long: 'Long', bob: 'Bob', pony: 'Ponytail', bun: 'Bun', beard: 'Short, with a beard', bald: 'Bald' };

// ---------- clothes ----------
const HALF = 0.68; // how deep a body is for its width
const OUTLINE = [[0.129, -0.085], [0.132, -0.03], [0.124, 0.05], [0.12, 0.12], [0.135, 0.2], [0.154, 0.27], [0.166, 0.315], [0.158, 0.349], [0.118, 0.378], [0.066, 0.402], [0.045, 0.42]];
/** How far forward the body reaches at a height, so buttons and ties lie on it. */
const front = (y) => {
  const i = Math.max(1, OUTLINE.findIndex(([, h]) => h >= y));
  const [[r0, y0], [r1, y1]] = [OUTLINE[i - 1], OUTLINE[i]];
  return HALF * (r0 + ((r1 - r0) * (y - y0)) / (y1 - y0));
};
const necktie = () => once('necktie', () => {
  const at = [0.15, 0.17, 0.2, 0.24, 0.27, 0.3, 0.325, 0.349, 0.37, 0.386];
  const half = [0.001, 0.02, 0.0205, 0.019, 0.0175, 0.016, 0.0145, 0.013, 0.012, 0.016];
  const geo = new THREE.PlaneGeometry(1, 1, 2, at.length - 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = at.length - 1 - Math.floor(i / 3);
    p.setXYZ(i, ((i % 3) - 1) * half[k], at[k], front(at[k]) + 0.007 - Math.abs((i % 3) - 1) * 0.002);
  }
  geo.computeVertexNormals();
  return geo;
});
/** A top. With "open" it is worn over another one and shows a V of it in front. */
const top = (grow = 0, open = 0) => once(`top${grow}${open}`, () => {
  const geo = new THREE.LatheGeometry(OUTLINE.map(([r, y]) => new THREE.Vector2(r + grow, y)), 40);
  const [p, uv] = [geo.attributes.position, geo.attributes.uv];
  for (let i = 0; open && i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i));
    const gap = 0.02 + open * Math.max(0, Math.min(1, (p.getY(i) - 0.1) / 0.24));
    const a = gap + uv.getX(i) * (Math.PI * 2 - gap * 2);
    p.setX(i, Math.sin(a) * r);
    p.setZ(i, Math.cos(a) * r);
  }
  geo.scale(1, 1, HALF);
  geo.computeVertexNormals();
  return geo;
});
const cloth = (color) => once(`cloth${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.92, side: THREE.DoubleSide }));
/** People dress for the job. */
const outfitFor = (role) => [[/HR|recruit|people/, 'cardigan'], [/office (boy|girl)|peon|runner|helper|driver|guard|security/i, 'polo'], [/develop|engineer|IT |data|tech/i, 'hoodie'], [/account|financ|audit|research/i, 'vest'], [/chief|manager|director|executive|sales|legal|boss/i, 'suit'], [/design|art|creative|tester/i, 'sweater']].find(([re]) => re.test(role))?.[1] ?? 'shirt';

export class Human extends Figure {
  constructor({ name, color, role = '', hair, skin }) {
    super(name);
    const seed = hash(name);
    const tone = TONES[skin || seed % TONES.length] ?? TONES[2];
    const style = STYLES[hair] ? hair : Object.keys(STYLES)[(seed >>> 4) % 8];
    const shade = HAIR_COLORS[TONES.indexOf(tone) > 3 ? (seed >>> 7) % 2 : (seed >>> 7) % HAIR_COLORS.length];
    this.who = { skin: tone, hair: shade, iris: IRIS[TONES.indexOf(tone) > 2 ? 0 : (seed >>> 9) % IRIS.length], beard: hair === 'beard' };
    const flesh = paint(tone, 0.58);
    const locks = strands(shade);
    const wear = outfitFor(role);
    const legs = cloth(wear === 'suit' ? mix(color, '#1c222e', 0.8) : TROUSERS[(seed >>> 5) % TROUSERS.length]);
    const white = cloth('#f3f3ef');
    const main = cloth({ suit: mix(color, '#1c222e', 0.68), sweater: mix(color, '#f1e6d6', 0.18), hoodie: mix(color, '#2a313d', 0.25) }[wear] ?? color);
    const under = ['suit', 'vest', 'cardigan'].includes(wear) ? white : main;
    const sleeve = wear === 'vest' ? white : main;
    const body = this.body;

    // Body
    mesh(rounded(0.21, 0.12, 0.13, 0.055), legs, 0, -0.03, 0, body);
    mesh(top(), under, 0, 0, 0, body);
    if (under !== main) mesh(top(0.008, wear === 'vest' ? 0.42 : 0.62), main, 0, 0, 0, body);
    if (['shirt', 'polo', 'vest', 'suit'].includes(wear)) for (const x of [-1, 1]) { // collar points
      const flap = mesh(rounded(0.05, 0.026, 0.008, 0.004), under, x * 0.03, 0.394, 0.064, body);
      flap.rotation.set(-0.75, 0, x * 0.5);
    }
    if (wear === 'suit' || wear === 'vest') {
      mesh(necktie(), cloth(color), 0, 0, 0, body);
      for (const y of [0.1, 0.045]) mesh(ball(0.007), paint('#15181f', 0.4), 0, y, front(y) + 0.008, body);
    }
    if (wear === 'shirt' || wear === 'polo') for (let i = 0; i < (wear === 'polo' ? 2 : 5); i++) mesh(ball(0.005), white, 0, 0.352 - i * 0.055, front(0.352 - i * 0.055), body);
    if (wear === 'hoodie') {
      const hood = mesh(once('hood', () => new THREE.TorusGeometry(0.068, 0.027, 12, 28).rotateX(Math.PI / 2)), main, 0, 0.392, -0.014, body);
      hood.rotation.x = 0.28;
      for (const x of [-0.025, 0.025]) mesh(capsule(0.004, 0.06), white, x, 0.31, front(0.31) + 0.001, body);
    }
    if (wear === 'sweater') mesh(tube(0.05, 0.056, 0.05), main, 0, 0.42, 0, body);
    // Badge on a cord
    if (wear !== 'suit' && role) mesh(rounded(0.046, 0.06, 0.006, 0.003), paint('#ffffff', 0.5), 0.062, 0.24, front(0.24) + 0.002, body).rotation.y = 0.35;

    // Head
    const neck = (this.head = group(0, 0.42, 0, body));
    mesh(tube(0.04, 0.045, 0.1), flesh, 0, 0.012, -0.004, neck);
    const head = group(0, 0.147, 0.01, neck);
    mesh(skull(), flesh, 0, 0, 0, head);
    this.face = mesh(mask(), this.look('calm'), 0, 0, 0, head);
    this.face.castShadow = false;
    lump(head, flesh, 0, -0.014, HEAD[2] + 0.002, 0.0135, 0.024, 0.016).rotation.x = -0.25;
    lump(head, flesh, 0, -0.03, HEAD[2] + 0.007, 0.0165, 0.0125, 0.0135);
    for (const x of [-1, 1]) lump(head, flesh, x * HEAD[0] * 1.0, -0.008, -0.004, 0.013, 0.028, 0.02);
    STYLES[style](head, locks);
    if (/account|financ|analyst|tester|research|writ|legal/i.test(role)) {
      const frame = paint('#22262b', 0.4);
      for (const x of [-1, 1]) {
        mesh(once('lens', () => new THREE.TorusGeometry(0.031, 0.0038, 8, 28)), frame, x * 0.039, 0.003, 0.114, head).rotation.y = x * 0.3;
        mesh(rounded(0.004, 0.005, 0.11, 0.002), frame, x * 0.085, 0.006, 0.052, head).rotation.y = x * -0.32;
      }
      mesh(rounded(0.022, 0.005, 0.005, 0.002), frame, 0, 0.007, 0.121, head);
    }
    if (/recep|support|call|sales/i.test(role)) {
      const dark = paint('#23292f', 0.6);
      mesh(once('headband', () => new THREE.TorusGeometry(0.122, 0.007, 8, 32, Math.PI).scale(0.94, 1.18, 1)), dark, 0, 0.002, -0.01, head);
      for (const x of [-1, 1]) mesh(tube(0.028, 0.028, 0.022), dark, x * 0.113, -0.006, -0.006, head).rotation.z = Math.PI / 2;
      const arm = mesh(capsule(0.004, 0.09), dark, 0.092, -0.05, 0.058, head);
      arm.rotation.set(1.15, 0, 0.35);
    }

    // Arms and legs
    this.arms = [-1, 1].map((side) => {
      const upper = group(side * 0.153, 0.318, 0, body);
      mesh(ball(0.05), sleeve, 0, 0, 0, upper);
      mesh(tube(0.05, 0.039, 0.205), sleeve, 0, -0.1025, 0, upper);
      const lower = group(0, -0.205, 0, upper);
      const bare = wear === 'polo';
      mesh(ball(bare ? 0.033 : 0.039), bare ? flesh : sleeve, 0, 0, 0, lower);
      mesh(bare ? tube(0.033, 0.024, 0.16) : tube(0.039, 0.032, 0.14), bare ? flesh : sleeve, 0, bare ? -0.08 : -0.07, 0, lower);
      if (bare) mesh(tube(0.046, 0.045, 0.05), sleeve, 0, -0.16, 0, upper);
      else mesh(tube(0.03, 0.03, 0.03), under, 0, -0.148, 0, lower);
      mesh(rounded(0.05, 0.062, 0.028, 0.013), flesh, 0, -0.186, 0, lower);
      for (let i = 0; i < 4; i++) mesh(capsule(0.0072, 0.03), flesh, (i - 1.5) * 0.0135, -0.226 + Math.abs(i - 1.4) * 0.004, 0.003, lower).rotation.x = -0.18;
      mesh(capsule(0.0085, 0.024), flesh, -side * 0.031, -0.188, 0.012, lower).rotation.z = side * 0.5;
      return { upper, lower };
    });
    const shoe = paint(wear === 'hoodie' || wear === 'polo' ? '#eceae4' : ['#2a1d16', '#1b1b1e', '#5a3a25'][seed % 3], 0.5);
    this.legs = [-1, 1].map((side) => {
      const upper = group(side * 0.066, -0.02, 0, body);
      mesh(ball(0.056), legs, 0, -0.012, 0, upper);
      mesh(tube(0.06, 0.05, 0.255), legs, 0, -0.1275, 0, upper);
      const lower = group(0, -0.255, 0, upper);
      mesh(ball(0.05), legs, 0, 0, 0, lower);
      mesh(tube(0.05, 0.041, 0.275), legs, 0, -0.1375, 0, lower);
      mesh(rounded(0.076, 0.056, 0.12, 0.026), shoe, 0, -0.297, 0.0, lower);
      const toe = mesh(ball(1), shoe, 0, -0.306, 0.062, lower);
      toe.scale.set(0.04, 0.024, 0.07);
      mesh(rounded(0.076, 0.014, 0.176, 0.006), paint(wear === 'hoodie' || wear === 'polo' ? '#d5d2ca' : '#26211e', 0.9), 0, -0.326, 0.03, lower);
      return { upper, lower };
    });
    this.finish(0.153);
  }

  look(name) { return faceOf(name, this.who); }
}
