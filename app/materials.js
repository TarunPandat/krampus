// Surfaces: everything here is drawn in code, so the office needs no downloaded textures.
import * as THREE from 'three';
import { mesh, once } from './robot.js';

const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export { random };

export const tint = (hex, toward, amount) => `#${new THREE.Color(hex).lerp(new THREE.Color(toward), amount).getHexString()}`;

export function canvasTexture(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Specks of light and dark, so no surface looks like flat plastic. */
function grain(c, w, h, strength, seed = 1) {
  const r = random(seed);
  const img = c.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * strength;
    for (let k = 0; k < 3; k++) img.data[i + k] += n;
  }
  c.putImageData(img, 0, 0);
}

/** A repeating surface. metres is how much floor one copy of the picture covers. */
function surface(key, metres, draw, { rough = 0.8, bump = 0, size = 512 } = {}) {
  return once(`s${key}`, () => {
    const map = canvasTexture(size, size, draw);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    const m = new THREE.MeshStandardMaterial({ map, roughness: rough, ...(bump && { bumpMap: map, bumpScale: bump }) });
    m.userData.metres = metres;
    return m;
  });
}

const planks = (name, base) =>
  surface(name, 4, (c, w, h) => {
    const r = random(9);
    const rows = 26;
    for (let y = 0; y < rows; y++) {
      const tall = h / rows;
      const cut = r() * w;
      for (const [x, wide] of [[cut - w, w * 0.55], [cut - w * 0.45, w * 0.45], [cut, w * 0.55], [cut + w * 0.55, w * 0.45]]) {
        c.fillStyle = tint(base, r() > 0.5 ? '#ffffff' : '#3a1d08', r() * 0.075);
        c.fillRect(x, y * tall, wide, tall);
        c.strokeStyle = '#3a1d0816';
        for (let i = 0; i < 5; i++) {
          const gy = (y + r()) * tall;
          c.lineWidth = 0.7 + r() * 1.3;
          c.beginPath();
          c.moveTo(x, gy);
          c.bezierCurveTo(x + wide * 0.3, gy + r() * 6 - 3, x + wide * 0.7, gy + r() * 6 - 3, x + wide, gy);
          c.stroke();
        }
        c.fillStyle = '#2a150655';
        c.fillRect(x, y * tall, 2, tall);
      }
      c.fillStyle = '#2a150655';
      c.fillRect(0, y * tall, w, 2);
    }
    grain(c, w, h, 9);
  }, { rough: 0.42, bump: 0.6, size: 1024 });

const squares = (name, a, b, metres, n, rough) =>
  surface(name, metres, (c, w, h) => {
    const s = w / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      c.fillStyle = (x + y) % 2 ? a : b;
      c.fillRect(x * s, y * s, s, s);
    }
    c.fillStyle = '#00000022';
    for (let i = 0; i < n; i++) { c.fillRect(i * s, 0, 3, h); c.fillRect(0, i * s, w, 3); }
    grain(c, w, h, 6);
  }, { rough });

/** Furniture: one sheet of veneer, with long grain and no joints. */
const veneer = (name, base) =>
  surface(`veneer${name}`, 3, (c, w, h) => {
    const r = random(21);
    c.fillStyle = base;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const y = r() * h;
      c.strokeStyle = r() > 0.35 ? '#3a1d0813' : '#ffffff10';
      c.lineWidth = 0.8 + r() * 5;
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(w * 0.3, y + r() * 26 - 13, w * 0.7, y + r() * 26 - 13, w, y);
      c.stroke();
    }
    grain(c, w, h, 7);
  }, { rough: 0.38, bump: 0.25, size: 1024 });

const floorwood = { oak: () => planks('oak', '#c9a173'), walnut: () => planks('walnut', '#7a5236') };
export const wood = { oak: () => veneer('oak', '#d3ad7c'), walnut: () => veneer('walnut', '#6f4830') };

/** Floors the boss can pick. color is the department's. */
export const FLOOR = {
  oak: floorwood.oak,
  walnut: floorwood.walnut,
  carpet: (color = '#8d99a6') =>
    surface(`carpet${color}`, 2, (c, w, h) => {
      const base = tint(tint(color, '#8f97a0', 0.45), '#ffffff', 0.42);
      for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
        c.fillStyle = tint(base, (x + y) % 2 ? '#ffffff' : '#3c4650', 0.045);
        c.fillRect((x * w) / 2, (y * h) / 2, w / 2, h / 2);
      }
      grain(c, w, h, 34);
    }, { rough: 1, bump: 0.8 }),
  concrete: () =>
    surface('concrete', 6, (c, w, h) => {
      c.fillStyle = '#c4c7c8';
      c.fillRect(0, 0, w, h);
      const r = random(4);
      for (let i = 0; i < 90; i++) {
        const [x, y, s] = [r() * w, r() * h, 40 + r() * 120];
        const g = c.createRadialGradient(x, y, 0, x, y, s);
        g.addColorStop(0, r() > 0.5 ? '#ffffff20' : '#5d666a18');
        g.addColorStop(1, '#ffffff00');
        c.fillStyle = g;
        c.fillRect(x - s, y - s, s * 2, s * 2);
      }
      grain(c, w, h, 10);
    }, { rough: 0.38 }),
  tile: () => squares('tile', '#e9eff1', '#f7fafb', 2, 6, 0.18),
  checker: () => squares('checker', '#f3e7cf', '#fffaf0', 2.8, 4, 0.22),
};

export const outside = {
  lawn: () =>
    surface('lawn', 9, (c, w, h) => {
      c.fillStyle = '#728f52';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#789656';
      c.fillRect(0, 0, w / 2, h); // mown in stripes
      const r = random(2);
      for (let i = 0; i < 26000; i++) {
        c.fillStyle = ['#4f6f3638', '#a3b97630', '#5d7a3a38', '#8c8a5a28'][Math.floor(r() * 4)];
        c.fillRect(r() * w, r() * h, 2, 3 + r() * 6);
      }
    }, { rough: 1, size: 1024 }),
  paving: () =>
    surface('paving', 2.4, (c, w, h) => {
      const r = random(6);
      const s = w / 3;
      for (let y = 0; y < 3; y++) for (let x = -1; x < 3; x++) {
        c.fillStyle = tint('#c9c3b8', r() > 0.5 ? '#ffffff' : '#6e675c', r() * 0.14);
        c.fillRect(x * s + (y % 2 ? s / 2 : 0), y * s, s - 4, s - 4);
      }
      grain(c, w, h, 16);
    }, { rough: 0.9 }),
  asphalt: () => surface('asphalt', 4, (c, w, h) => { c.fillStyle = '#6a7076'; c.fillRect(0, 0, w, h); grain(c, w, h, 30); }, { rough: 0.95 }),
};

/** A flat piece of floor from (x0, z0), its picture lined up with the building so neighbours match. */
export function slab({ x, z, w, d }, mat, y = 0) {
  const geo = new THREE.PlaneGeometry(w, d);
  const m = mat.userData.metres ?? 1;
  const [pos, uv] = [geo.attributes.position, geo.attributes.uv];
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (x + w / 2 + pos.getX(i)) / m, -(z + d / 2 - pos.getY(i)) / m);
  geo.rotateX(-Math.PI / 2);
  const s = mesh(geo, mat, x + w / 2, y, z + d / 2);
  s.castShadow = false;
  return s;
}

const plain = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });
/** Soft dark edges where things meet the floor. Real rooms have them; plain shadow maps do not. */
const edge = () => once('edge', () => plain(canvasTexture(8, 64, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#10182400');
  g.addColorStop(1, '#10182452');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
})));
const spot = () => once('spot', () => plain(canvasTexture(128, 128, (c) => {
  c.filter = 'blur(13px)';
  c.fillStyle = '#10182470';
  c.fillRect(26, 26, 76, 76);
})));

export function wallShade(w, parent) {
  const [dx, dz] = [w.x1 - w.x0, w.z1 - w.z0];
  const long = Math.max(dx, dz);
  for (const side of [0, 1]) {
    const geo = new THREE.PlaneGeometry(long, 0.5).rotateX(-Math.PI / 2).translate(0, 0, -0.25);
    const m = mesh(geo, edge(), (w.x0 + w.x1) / 2, 0.012, (w.z0 + w.z1) / 2, parent);
    m.rotation.y = (dx ? 0 : Math.PI / 2) + side * Math.PI;
    m.castShadow = m.receiveShadow = false;
  }
}
export function blob(w, d, parent) {
  const m = mesh(once(`blob${w},${d}`, () => new THREE.PlaneGeometry(w * 1.55 + 0.15, d * 1.55 + 0.15).rotateX(-Math.PI / 2)), spot(), 0, 0.016, 0, parent);
  m.castShadow = m.receiveShadow = false;
}

export const metal = (color = '#9aa3aa', rough = 0.32) => once(`metal${color}${rough}`, () => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.85 }));
export const gloss = (color) => once(`gloss${color}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.18 }));
export const glass = (color = '#cfe4ec', opacity = 0.17) =>
  once(`glass${color}${opacity}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.06, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));

/** What you would see through a window: sky, and the tops of some trees. */
export const view = () => once('view', () => new THREE.MeshBasicMaterial({ map: canvasTexture(128, 128, (c) => {
  const g = c.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#9fcdf0');
  g.addColorStop(0.62, '#e3f2fa');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = '#8fb486';
  for (const [x, r] of [[8, 22], [40, 16], [66, 25], [100, 19], [126, 24]]) { c.beginPath(); c.arc(x, 128, r, 0, 7); c.fill(); }
}) }));

/** A screen with work on it. */
export const screen = (kind) => once(`screen${kind}`, () => new THREE.MeshBasicMaterial({ map: canvasTexture(256, 144, (c) => {
  const r = random(kind + 3);
  c.fillStyle = kind % 2 ? '#1b2436' : '#fdfdfd';
  c.fillRect(0, 0, 256, 144);
  if (kind === 2) for (let i = 0; i < 8; i++) { c.fillStyle = ['#2a3fd6', '#8fa0ff'][i % 2]; const v = 20 + r() * 80; c.fillRect(24 + i * 27, 126 - v, 18, v); }
  else for (let i = 0; i < 11; i++) {
    let x = 12 + Math.floor(r() * 3) * 14;
    while (x < 190 * r() + 60) { const w = 12 + r() * 40; c.fillStyle = kind % 2 ? ['#7fd1ff', '#ffd479', '#9be38f', '#cfd8e8'][Math.floor(r() * 4)] : '#b9c1cc'; c.fillRect(x, 12 + i * 11, w, 5); x += w + 6; }
  }
}) }));

/** Words lying flat on the floor. */
export function lettering(text, height, color, opacity = 0.85) {
  const px = 120;
  const font = `700 ${px}px "Barlow Semi Condensed", sans-serif`;
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = font;
  const w = Math.ceil(probe.measureText(text).width) + 20;
  const map = canvasTexture(w, px * 1.3, (c, _w, h) => {
    c.font = font;
    c.fillStyle = color;
    c.textBaseline = 'middle';
    c.fillText(text, 10, h / 2);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry((w / (px * 1.3)) * height, height), new THREE.MeshStandardMaterial({ map, transparent: true, opacity, depthWrite: false, roughness: 0.7 }));
  m.rotation.x = -Math.PI / 2;
  m.receiveShadow = true;
  m.renderOrder = 2;
  return m;
}
