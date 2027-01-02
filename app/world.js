// The building in its garden: walls, light, camera, robots and their name tags.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hasDesks } from './plan.js';
import { Robot, ball, glow, hash, mesh, paint, rounded, tube } from './robot.js';
import { MEALS, foodNamed } from './food.js';
import { BEAT, moveAt } from './moves.js';
import { Human } from './human.js';
import { build, car, tree } from './furniture.js';
import { FLOOR, blob, glass, lettering, metal, outside, slab, tint, view, wallShade, wood } from './materials.js';

const DEFAULT_FLOOR = { dept: 'carpet', cabin: 'walnut', boss: 'walnut', meeting: 'carpet', cafe: 'checker', toilets: 'tile', lounge: 'oak' };

/** What the sky is doing: sun colour, strength and direction, fill light, reflections, garden tint, background, and the sky you see when you stand in it. */
const LIGHT = {
  day: { sun: '#fff3dc', power: 3.3, from: [0.42, 1, 0.62], fill: 0.62, env: 0.52, garden: '#ffffff', sky: '#c3d0bd', above: '#a6cdea' },
  evening: { sun: '#ffb070', power: 3.4, from: [-0.95, 0.62, 0.5], fill: 0.5, env: 0.42, garden: '#e3b996', sky: '#b79a77', above: '#e9b58c' },
  night: { sun: '#a9bcff', power: 0.55, from: [0.5, 1, 0.5], fill: 0.7, env: 0.75, garden: '#4a5f8c', sky: '#1a2440', above: '#131c36' },
};
export function lightNow(choice) {
  if (LIGHT[choice]) return choice;
  const hour = new Date().getHours();
  return hour >= 7 && hour < 17 ? 'day' : hour >= 5 && hour < 20 ? 'evening' : 'night';
}

export class World {
  constructor(stage, { describe, onPick, onVacant }) {
    Object.assign(this, { stage, describe, onPick, robots: new Map(), greens: new Set(), selected: null, follow: null, walking: false, back: 3.2, room: 3.2, solids: [], size: { w: 40, d: 28 } });
    let r;
    try { r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); } catch {
      // No usable graphics: everyone keeps walking and working, only the picture is missing.
      const nothing = () => {};
      r = { blind: true, domElement: document.createElement('canvas'), shadowMap: {}, setPixelRatio: nothing, getPixelRatio: () => 1, setSize: nothing, render: nothing };
      const note = document.createElement('p');
      note.className = 'no3d';
      note.textContent = 'This computer cannot draw the 3D office. Your team, chat and tasks work without it. A newer graphics driver often helps.';
      stage.append(note);
    }
    this.renderer = r;
    const gl = r.blind ? null : r.getContext();
    const chip = gl?.getExtension('WEBGL_debug_renderer_info');
    this.soft = Boolean(chip) && /swiftshader|llvmpipe|basic render/i.test(gl.getParameter(chip.UNMASKED_RENDERER_WEBGL)); // drawn by the processor
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    Object.assign(r.shadowMap, { enabled: true, autoUpdate: false }); // new shadows in every second picture, see update: nobody notices, and they are a quarter of the work
    r.toneMapping = THREE.NeutralToneMapping;
    r.domElement.setAttribute('aria-hidden', 'true');
    stage.append(r.domElement);
    this.tags = document.createElement('div');
    this.tags.className = 'tags';
    this.tags.hidden = Boolean(r.blind);
    stage.append(this.tags);

    const scene = (this.scene = new THREE.Scene());
    if (!r.blind) scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    this.fill = new THREE.HemisphereLight('#ffffff', '#cdbfa8', 1);
    this.sun = new THREE.DirectionalLight('#ffffff', 3);
    this.sun.castShadow = !this.soft;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.025;
    this.sun.shadow.radius = 4;
    scene.add(this.fill, this.sun, this.sun.target);

    this.camera = new THREE.PerspectiveCamera(24, 1, 1, 400);
    const c = (this.controls = new OrbitControls(this.camera, r.domElement));
    Object.assign(c, { enableDamping: true, dampingFactor: 0.09, minDistance: 7, maxDistance: 160, minPolarAngle: 0.15, maxPolarAngle: 1.3, screenSpacePanning: false });
    c.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    c.addEventListener('start', () => { this.follow = null; this.home = false; });
    this.home = true;
    new ResizeObserver(() => this.resize()).observe(stage);

    const ray = new THREE.Raycaster();
    const hit = (e) => {
      const b = r.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.camera);
      const robot = ray.intersectObjects([this.you, ...this.robots.values()].map((x) => x.hit), false)[0];
      if (robot) return { id: robot.object.userData.id };
      const p = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      const room = p && this.layout?.rooms.find((q) => hasDesks(q) && !q.dept && p.x > q.x && p.x < q.x + q.w && p.z > q.z && p.z < q.z + q.d);
      return { vacant: room?.id };
    };
    let down;
    r.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
    r.domElement.addEventListener('pointerup', (e) => {
      if (this.walking || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const h = hit(e);
      if (h.id) onPick(h.id);
      else if (h.vacant) onVacant(h.vacant);
    });
    r.domElement.addEventListener('pointermove', (e) => {
      if (e.buttons || this.walking) return;
      const h = hit(e);
      r.domElement.style.cursor = h.id || h.vacant ? 'pointer' : 'grab';
    });
  }

  // ---------- the building ----------
  /**
   * Puts up the office for a floor plan, replacing whatever stood there. colorOf(dept) gives a department its colour,
   * people says whether agents look like people or robots, and boss is how you look.
   */
  construct(layout, { colorOf, company, people, boss }) {
    this.people = people;
    if (this.place) {
      this.scene.remove(this.place);
      this.place.traverse((o) => o.userData.own && o.geometry.dispose());
    }
    const place = (this.place = new THREE.Group());
    this.layout = layout;
    this.size = layout.size;
    this.moving = [];
    this.solids = []; // what you bump into in the garden
    const { w, d } = layout.size;
    const fixed = new THREE.Group();
    const colorFor = (r) => (r.dept ? colorOf(r.dept) : '#9aa5ad');

    // Floors
    fixed.add(slab({ x: 0, z: 0, w, d }, FLOOR[layout.plan.floor]?.() ?? FLOOR.oak()));
    for (const r of layout.rooms) {
      const kind = r.floor ?? DEFAULT_FLOOR[r.type];
      fixed.add(slab(r, kind === 'carpet' ? FLOOR.carpet(r.color ?? (hasDesks(r) ? colorFor(r) : '#7f93a8')) : FLOOR[kind](), 0.006));
      const dark = ['walnut'].includes(kind);
      const words = lettering(r.title, 0.86, hasDesks(r) ? (r.dept ? tint(colorFor(r), dark ? '#ffffff' : '#101828', dark ? 0.6 : 0.25) : '#77828a') : dark ? '#f2e3cf' : '#4a5663');
      const fit = Math.min(1, (r.w - 0.6) / words.geometry.parameters.width);
      words.scale.set(fit, fit, 1);
      words.position.set(r.label.x, 0.03, r.label.z);
      place.add(words);
    }

    this.shell(layout, fixed, place, company);
    this.garden(layout, fixed, place, company);

    // Furniture
    const spotIds = new Map(layout.spots.filter((s) => s.kind === 'toilet').map((s) => [`${s.room}:${s.index}`, s.id]));
    for (const f of layout.furniture) {
      const g = new THREE.Group();
      g.position.set(f.x, 0, f.z);
      g.rotation.y = f.ry;
      if (!['stall', 'chair', 'stool', 'screen'].includes(f.kind)) blob(f.ry % Math.PI ? f.d : f.w, f.ry % Math.PI ? f.w : f.d, g);
      if (f.rug) { const rug = mesh(rounded(3.3, 0.02, 2.2, 0.008), paint('#d9c7a3', 1), 0, 0.012, 0.95, g); rug.castShadow = false; }
      // Parts that move or light up stay separate; the rest is merged below.
      const loose = (...parts) => {
        const own = new THREE.Group();
        own.position.copy(g.position);
        own.rotation.copy(g.rotation);
        for (const p of parts) {
          const from = p.parent;
          if (from && from !== g) { from.updateMatrix(); p.applyMatrix4(from.matrix); }
          own.add(p);
        }
        place.add(own);
      };
      build[f.kind](g, { ...f, people, color: f.dept ? colorOf(f.dept) : '#9aa5ad', spot: spotIds.get(`${f.room}:${f.index}`) }, { live: (fn) => this.moving.push(fn), loose });
      fixed.add(g);
    }

    // Lunch appears on the table when someone sits down.
    for (const s of layout.spots.filter((x) => x.kind === 'lunch')) {
      const g = new THREE.Group();
      g.position.set(s.x + Math.sin(s.ry) * 0.72, 0.74, s.z + Math.cos(s.ry) * 0.72);
      mesh(tube(0.13, 0.09, 0.03), paint('#ffffff', 0.25), 0, 0, 0, g);
      for (let i = 0; i < 4; i++) mesh(ball(0.036), paint(['#c8372d', '#4b8a42', '#e8b13a', '#d9c7a3'][i]), Math.cos(i * 1.6) * 0.05, 0.03, Math.sin(i * 1.6) * 0.05, g);
      place.add(g);
      this.moving.push(({ busy }) => (g.visible = busy.has(s.id)));
    }
    // Table tennis balls
    for (const a of layout.spots.filter((s) => s.game && s.ry < 0)) {
      const b = layout.spots.find((s) => s.pair === a.pair && s !== a);
      if (!b) continue;
      const pong = mesh(ball(0.03), glow('#ffffff'), 0, 1, 0, place);
      this.moving.push(({ busy, t, boss }) => {
        const yours = boss.game?.spot.pair === a.pair;
        pong.visible = yours ? !!boss.ball : busy.has(a.id) && busy.has(b.id);
        if (yours && boss.ball) pong.position.copy(boss.ball);
        else pong.position.set((a.x + b.x) / 2 + Math.sin(t * 2.6) * 1.55, 0.78 + Math.abs(Math.cos(t * 5.2)) * 0.32, a.z + Math.sin(t * 1.3) * 0.3);
      });
    }

    place.add(flatten(fixed));
    this.scene.add(place);
    if (this.you) this.scene.remove(this.you.robot.root);
    this.you = this.figure('boss', new Human({ name: 'You', color: '#8f2f33', role: 'Boss', ...boss }), this.you?.tag);
    this.setLight(this.light ?? 'day');
    this.resize();
  }

  shell(layout, fixed, place) {
    const style = layout.plan.walls;
    const white = paint('#f3f1ec', 0.92);
    this.sides = {};
    for (const side of 'nesw') this.sides[side] = { tall: new THREE.Group(), low: new THREE.Group() };

    for (const wall of layout.walls) {
      const [dx, dz] = [wall.x1 - wall.x0, wall.z1 - wall.z0];
      const long = Math.max(dx, dz);
      const [cx, cz] = [(wall.x0 + wall.x1) / 2, (wall.z0 + wall.z1) / 2];
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      g.rotation.y = dx ? 0 : Math.PI / 2;
      wallShade(wall, fixed);
      if (wall.outer) {
        const { tall, low } = this.sides[wall.outer];
        const h = g.clone();
        mesh(rounded(long + 0.2, 2.9, 0.2, 0.02), white, 0, 1.45, 0, g).castShadow = false;
        mesh(rounded(long + 0.24, 0.05, 0.24, 0.015), paint('#59626b', 0.6), 0, 2.92, 0, g).castShadow = false;
        const inward = { n: 1, s: -1, w: 1, e: -1 }[wall.outer];
        mesh(rounded(long, 0.12, 0.03, 0.01), paint('#d8d2c6', 0.8), 0, 0.06, inward * 0.11, g);
        const n = Math.floor(long / 3.1);
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * (long / n);
          const frame = mesh(rounded(2.1, 1.42, 0.09, 0.015), paint('#4a535c', 0.5), x, 1.72, inward * 0.09, g);
          frame.castShadow = false;
          for (const s of [-0.51, 0.51]) {
            const pane = mesh(new THREE.PlaneGeometry(0.96, 1.28), view(), x + s, 1.72, inward * 0.138, g);
            pane.rotation.y = inward > 0 ? 0 : Math.PI;
            pane.castShadow = false;
          }
          mesh(rounded(2.2, 0.035, 0.2, 0.01), wood.oak(), x, 0.99, inward * 0.17, g);
        }
        tall.add(g);
        mesh(rounded(long + 0.2, 0.26, 0.2, 0.02), white, 0, 0.13, 0, h);
        mesh(rounded(long + 0.24, 0.035, 0.24, 0.01), paint('#59626b', 0.6), 0, 0.275, 0, h);
        low.add(h);
        continue;
      }
      if (style === 'glass') {
        mesh(rounded(long + 0.06, 0.07, 0.07, 0.01), metal('#59626b', 0.4), 0, 0.035, 0, g);
        mesh(rounded(long + 0.06, 0.05, 0.06, 0.01), metal('#59626b', 0.4), 0, 1.92, 0, g);
        const n = Math.max(1, Math.round(long / 1.5));
        for (let i = 0; i <= n; i++) mesh(rounded(0.045, 1.9, 0.055, 0.01), metal('#59626b', 0.4), -long / 2 + (i * long) / n, 0.97, 0, g);
        mesh(rounded(long, 1.84, 0.02, 0.004), glass(), 0, 0.98, 0, g).castShadow = false;
        mesh(rounded(long, 0.34, 0.026, 0.004), glass('#ffffff', 0.4), 0, 0.92, 0, g).castShadow = false; // frosted band
      } else {
        const h = style === 'low' ? 0.78 : 1.15;
        mesh(rounded(long + 0.12, h, 0.12, 0.012), style === 'low' ? paint('#e6dfd2', 0.9) : white, 0, h / 2, 0, g);
        mesh(rounded(long + 0.16, 0.035, 0.17, 0.01), wood.oak(), 0, h + 0.015, 0, g);
        mesh(rounded(long + 0.02, 0.08, 0.15, 0.01), paint('#d8d2c6', 0.8), 0, 0.04, 0, g);
      }
      fixed.add(g);
    }
    if (style === 'glass') {
      for (const r of layout.rooms) for (const door of r.doors) {
        const flat = door.side === 'n' || door.side === 's';
        const [x, z] = { n: [r.x + door.at, r.z], s: [r.x + door.at, r.z + r.d], w: [r.x, r.z + door.at], e: [r.x + r.w, r.z + door.at] }[door.side];
        if ((flat && (z === 0 || z === layout.size.d)) || (!flat && (x === 0 || x === layout.size.w))) continue;
        const bar = mesh(rounded(door.w, 0.05, 0.06, 0.01), metal('#59626b', 0.4), x, 1.92, z, fixed);
        const sill = mesh(rounded(door.w, 0.012, 0.1, 0.004), metal('#8b949b'), x, 0.012, z, fixed);
        if (!flat) bar.rotation.y = sill.rotation.y = Math.PI / 2;
      }
    }

    // A clock that tells your real time, on whichever back wall is in view.
    for (const [side, x, z, ry] of [['n', layout.size.w * 0.5, 0.13, 0], ['w', 0.13, layout.size.d * 0.36, Math.PI / 2], ['s', layout.size.w * 0.5, layout.size.d - 0.13, Math.PI], ['e', layout.size.w - 0.13, layout.size.d * 0.36, -Math.PI / 2]]) {
      const clock = new THREE.Group();
      clock.position.set(x, 2.68, z);
      clock.rotation.y = ry;
      clock.scale.setScalar(0.62);
      mesh(tube(0.42, 0.42, 0.05), paint('#262d35', 0.4), 0, 0, 0, clock).rotation.x = Math.PI / 2;
      mesh(tube(0.37, 0.37, 0.06), paint('#ffffff', 0.4), 0, 0, 0.005, clock).rotation.x = Math.PI / 2;
      const hands = [0.19, 0.29].map((len) => {
        const pivot = new THREE.Group();
        pivot.position.z = 0.045;
        mesh(rounded(0.035, len, 0.012, 0.005), paint('#262d35'), 0, len / 2, 0, pivot);
        clock.add(pivot);
        return pivot;
      });
      this.sides[side].tall.userData.clock = clock;
      this.moving.push(() => {
        const now = new Date();
        hands[0].rotation.z = -((now.getHours() % 12) + now.getMinutes() / 60) * (Math.PI / 6);
        hands[1].rotation.z = -now.getMinutes() * (Math.PI / 30);
      });
    }
    for (const side of 'nesw') {
      const s = this.sides[side];
      const { clock } = s.tall.userData;
      s.tall = flatten(s.tall);
      s.tall.add(clock);
      s.low = flatten(s.low);
      place.add(s.tall, s.low);
    }

    // Sliding front doors
    const e = layout.entrance;
    const door = new THREE.Group();
    const flat = e.side === 'n' || e.side === 's';
    door.position.set(flat ? e.at : e.side === 'w' ? 0 : layout.size.w, 0, flat ? (e.side === 'n' ? 0 : layout.size.d) : e.at);
    door.rotation.y = e.ry;
    mesh(rounded(2.7, 0.08, 0.26, 0.02), metal('#4a535c', 0.4), 0, 2.14, 0, door);
    for (const x of [-1.29, 1.29]) mesh(rounded(0.08, 2.14, 0.24, 0.02), metal('#4a535c', 0.4), x, 1.07, 0, door);
    const leaves = [-1, 1].map((s) => {
      const leaf = new THREE.Group();
      mesh(rounded(1.2, 2.02, 0.025, 0.006), glass('#cfe4ec', 0.3), 0, 1.05, 0, leaf).castShadow = false;
      for (const x of [-0.58, 0.58]) mesh(rounded(0.05, 2.04, 0.05, 0.01), metal('#59626b', 0.4), x, 1.05, 0, leaf);
      door.add(leaf);
      return { leaf, s };
    });
    let open = 0;
    this.moving.push(({ dt, bots }) => {
      const near = bots.some((b) => Math.hypot(b.x - e.x, b.z - e.z) < 2);
      open += ((near ? 1 : 0) - open) * Math.min(1, dt * 5);
      for (const { leaf, s } of leaves) leaf.position.x = s * (0.61 + open * 0.56);
    });
    place.add(door);
    const matt = mesh(rounded(2, 0.02, 1.1, 0.008), paint('#3a4148', 1), door.position.x + Math.sin(e.ry) * 0.85, 0.014, door.position.z + Math.cos(e.ry) * 0.85, fixed);
    matt.rotation.y = e.ry;
    matt.castShadow = false;
  }

  garden({ size: { w, d }, entrance: e }, fixed, place, company) {
    const solid = (x, z, wide, deep) => this.solids.push({ x0: x - wide / 2, x1: x + wide / 2, z0: z - deep / 2, z1: z + deep / 2 });
    const yard = new THREE.Group();
    yard.add(slab({ x: w / 2 - 160, z: d / 2 - 160, w: 320, d: 320 }, outside.lawn(), -0.16));
    yard.add(slab({ x: -1.7, z: -1.7, w: w + 3.4, d: d + 3.4 }, outside.paving(), -0.12));
    mesh(rounded(w + 0.5, 0.14, d + 0.5, 0.03), paint('#b9b4aa', 0.9), w / 2, -0.075, d / 2, yard);

    // The front: a path, a car park, and the company's name.
    const front = new THREE.Group();
    front.position.set(e.side === 'w' ? 0 : e.side === 'e' ? w : e.at, 0, e.side === 'n' ? 0 : e.side === 's' ? d : e.at);
    front.rotation.y = e.ry + Math.PI; // +z now points away from the building
    const path = slab({ x: -1.5, z: 0.2, w: 3, d: 30 }, outside.paving(), -0.11);
    const long = (e.side === 'n' || e.side === 's' ? w : d) + 6;
    const lot = slab({ x: -long / 2, z: 5.2, w: long, d: 5.4 }, outside.asphalt(), -0.115);
    front.add(path, lot);
    for (let x = -long / 2 + 1.2, i = 0; x < long / 2 - 1; x += 2.7, i++) {
      if (Math.abs(x) < 2.4) continue;
      const line = mesh(rounded(0.09, 0.01, 4.6, 0.003), paint('#f2f2ee', 0.9), x, -0.105, 7.9, front);
      line.castShadow = false;
      if (![1, 3, 4, 9, 12].includes(i) || Math.abs(x + 1.35) <= 2.8) continue;
      car(front, x + 1.35, 7.8, i % 2 ? 0 : Math.PI, ['#f1f1ee', '#b5302a', '#2d4f86', '#8b949b', '#23292f'][i % 5]);
      front.updateMatrix();
      const at = new THREE.Vector3(x + 1.35, 0, 7.8).applyMatrix4(front.matrix);
      solid(at.x, at.z, ...(e.side === 'n' || e.side === 's' ? [1.8, 4.1] : [4.1, 1.8]));
    }
    fixed.add(yard, front);
    const words = lettering(company, 1.15, '#4b4438', 0.8);
    const fit = Math.min(1, 9 / words.geometry.parameters.width);
    words.scale.set(fit, fit, 1);
    // Reads the right way up from the usual view, wherever the door is.
    const out = { x: -Math.sin(e.ry), z: -Math.cos(e.ry) };
    const upright = e.side === 'e' || e.side === 'w';
    if (upright) words.rotation.z = e.side === 'e' ? Math.PI / 2 : -Math.PI / 2;
    words.position.set(front.position.x + out.x * 3.4 + (upright ? 0 : 6.4), -0.1, front.position.z + out.z * 3.4 + (upright ? 0 : 0));
    if (upright) words.position.z += e.at > d / 2 ? -6.4 : 6.4;
    place.add(words);

    // Trees and hedges, but nothing in front of the door.
    const green = new THREE.Group();
    const inFront = (x, z) => (x - front.position.x) * out.x + (z - front.position.z) * out.z > 0;
    for (let i = 0; i < 46; i++) {
      const a = i * 2.39996;
      const far = 5 + (hash(`t${i}`) % 100) / 9;
      const x = w / 2 + Math.cos(a) * (w / 2 + far);
      const z = d / 2 + Math.sin(a) * (d / 2 + far + 1.5);
      if (inFront(x, z)) continue;
      tree(green, x, z, i);
      solid(x, z, 0.3, 0.3);
    }
    for (const [side, x, z, len, ry] of [['n', w / 2, -3, w - 2, 0], ['s', w / 2, d + 3, w - 2, 0], ['w', -3, d / 2, d - 2, Math.PI / 2], ['e', w + 3, d / 2, d - 2, Math.PI / 2]]) {
      if (side === e.side) continue;
      for (let k = -len / 2 + 1; k < len / 2; k += 2.02) {
        const [hx, hz] = [x + Math.cos(ry) * k, z + Math.sin(ry) * k];
        mesh(rounded(2, 0.62, 0.75, 0.2), paint(k % 4 > 0 ? '#4d7a3d' : '#578545', 1), hx, 0.16, hz, green).rotation.y = ry;
        solid(hx, hz, ...(ry ? [0.75, 2] : [2, 0.75]));
      }
    }
    green.traverse(({ material: m }) => { if (m) { m.userData.own ??= m.color.clone(); this.greens.add(m); } });
    fixed.add(green);
  }

  /** choice: day, evening, night, or auto to follow the clock. */
  setLight(choice) {
    this.light = choice;
    const l = LIGHT[lightNow(choice)];
    const { w, d } = this.size;
    const reach = Math.hypot(w, d) / 2 + 5;
    this.sun.color.set(l.sun);
    this.sun.intensity = l.power;
    this.sun.target.position.set(w / 2, 0, d / 2);
    this.sun.position.set(...l.from).normalize().multiplyScalar(reach + 40).add(this.sun.target.position);
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 5, far: reach * 2 + 80 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.fill.intensity = l.fill;
    this.scene.environmentIntensity = l.env;
    const sky = this.walking ? l.above : l.sky;
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = this.walking ? new THREE.Fog(sky, 40, 170) : new THREE.Fog(sky, 110, 300);
    for (const m of Object.values(outside)) m().color.set(l.garden);
    for (const m of this.greens) m.color.set(l.garden).multiply(m.userData.own);
    view().color.set({ day: '#ffffff', evening: '#ffcf9e', night: '#2c3a63' }[lightNow(choice)]);
  }

  // ---------- robots ----------
  add(id, look) {
    this.robots.set(id, this.figure(id, new (this.people ? Human : Robot)(look)));
  }

  /** Puts somebody in the office, with a name tag and something to click on. */
  figure(id, robot, tag) {
    const hit = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.9), glow('#ffffff'));
    hit.visible = false;
    hit.userData.id = id;
    hit.position.y = 0.75;
    robot.root.add(hit);
    this.scene.add(robot.root);

    if (!tag) {
      tag = document.createElement('button');
      tag.className = 'tag';
      tag.innerHTML = '<q hidden></q><b></b><span></span>';
      tag.addEventListener('click', () => this.onPick(id));
      this.tags.append(tag);
    }
    return { robot, hit, tag, parts: [...tag.children], shown: '' };
  }

  remove(id) {
    const r = this.robots.get(id);
    if (!r) return;
    this.scene.remove(r.robot.root);
    r.tag.remove();
    this.robots.delete(id);
    if (this.follow === id) this.goHome();
  }

  /** You walk through the office, or look down on it again. */
  walk(on) {
    this.walking = on;
    this.controls.enabled = !on;
    Object.assign(this.camera, on ? { fov: 55, near: 0.06, far: 260 } : { fov: 24, near: 1, far: 400 });
    this.camera.updateProjectionMatrix();
    this.room = 0.6; // starts close to you and moves back
    this.you.robot.head.visible = true;
    this.setLight(this.light);
    this.goHome();
  }

  /** The camera behind you, or in place of your eyes. */
  behind(boss, dt) {
    const { root, body, head } = this.you.robot;
    const at = new THREE.Vector3(root.position.x, root.position.y + body.position.y + 0.57, root.position.z);
    const level = Math.cos(boss.pitch);
    const dir = new THREE.Vector3(Math.sin(boss.yaw) * level, Math.sin(boss.pitch), Math.cos(boss.yaw) * level);
    const glassy = this.layout.plan.walls === 'glass'; // you can look over the others
    const far = this.back * boss.sight(at, at.clone().addScaledVector(dir, -this.back), (w) => w.outer || glassy) - 0.3;
    const eyes = boss.eyes || far < (boss.doing?.spot?.sit ? 1.5 : 0.7); // also where there is no room behind you
    head.visible = !eyes;
    this.room = eyes ? 0.6 : this.room + (far - this.room) * (far < this.room ? 1 : 1 - Math.exp(-5 * dt)); // a wall pushes it closer at once
    if (eyes) this.camera.position.copy(at).addScaledVector(dir, 0.08);
    else {
      at.y += 0.12;
      this.camera.position.copy(at).addScaledVector(dir, -this.room);
      this.camera.position.y = Math.max(0.15, this.camera.position.y);
    }
    this.camera.lookAt(this.camera.position.clone().add(dir));
    this.controls.target.copy(at);
  }

  focus(id) { if (this.walking) return; this.follow = id; this.home = false; this.lowering = 1.6; }
  goHome() { this.follow = null; this.home = true; }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.stage;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (!this.controls.target.lengthSq()) this.settle(1);
  }

  /** Distance at which the whole office fits the window from the standard angle. */
  homeView() {
    const { w, d } = this.size;
    const dir = new THREE.Vector3().setFromSphericalCoords(1, 0.8, 0.4);
    const target = new THREE.Vector3(w / 2, 0, d / 2 + 0.6);
    const cam = this.camera.clone();
    for (let far = 30; far < 158; far += 1) {
      cam.position.copy(target).addScaledVector(dir, far);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      const fits = [[0, 2.7, 0], [w, 1, 0], [0, 2.7, d], [w, 0, d]].every(([x, y, z]) => {
        const p = new THREE.Vector3(x, y, z).project(cam);
        return Math.abs(p.x) < 0.95 && p.y < 0.9 && p.y > -0.78; // leaves room for the message bar
      });
      if (fits) return { target, distance: far, dir };
    }
    return { target, distance: 158, dir };
  }

  settle(k, dt = 0) {
    let goal;
    if (this.home) goal = this.homeView();
    else {
      const bot = this.robots.get(this.follow);
      if (!bot) return;
      const p = bot.robot.root.position;
      goal = { target: new THREE.Vector3(p.x, 0.85, p.z), distance: this.people ? 8.2 : 10.5 };
      if (this.lowering > 0) { // come down to eye level first; after that the angle is yours
        this.lowering -= dt;
        goal.dir = new THREE.Vector3().setFromSphericalCoords(1, 1.08, 0.42);
      }
    }
    const offset = this.camera.position.clone().sub(this.controls.target);
    const len = offset.length() || 1;
    const dir = goal.dir ? offset.divideScalar(len).lerp(goal.dir, k).normalize() : offset.divideScalar(len);
    this.controls.target.lerp(goal.target, k);
    this.camera.position.copy(this.controls.target).addScaledVector(dir, len + (goal.distance - len) * k);
  }

  /** Slow graphics chips get fewer pixels instead of a slow office. */
  keepUp(dt) {
    this.pace = (this.pace ?? dt) * 0.98 + dt * 0.02;
    this.frames = (this.frames ?? 0) + 1;
    const ratio = this.renderer.getPixelRatio();
    if (this.frames < 150 || this.pace < 0.03 || ratio <= 1 || !document.hasFocus()) return;
    this.renderer.setPixelRatio(Math.max(1, ratio - 0.5));
    this.frames = 0;
  }

  /** Without a graphics card one picture can take seconds, and the whole page waits for it. So then draw rarely, and never while someone answers you. */
  mayDraw(talking) {
    if (!this.soft) return true;
    const now = performance.now();
    this.cost = Math.max(this.cost ?? 0, Math.min(2000, now - (this.seen ?? now))); // the longest wait since the last picture
    this.seen = now;
    if (talking || now - (this.drawn ?? -1e9) < 5 * this.cost) return false;
    this.drawn = now;
    this.cost = 0;
    return true;
  }

  update(sim, t, dt, talking) {
    this.keepUp(dt);
    const { boss } = sim;
    const me = this.you.robot.root;
    const to = new THREE.Vector3(boss.x, boss.y + (boss.inside ? (boss.out ? 0 : 0.03) : -0.12), boss.z);
    me.position.lerp(to, me.position.distanceTo(to) > 3 ? 1 : 1 - Math.exp(-18 * dt));
    me.rotation.y += Math.atan2(Math.sin(boss.ry - me.rotation.y), Math.cos(boss.ry - me.rotation.y)) * Math.min(1, dt * 14);
    const { doing } = boss;
    const ahead = Math.atan2(Math.sin(boss.yaw - boss.ry), Math.cos(boss.yaw - boss.ry));
    this.you.robot.animate(t, dt, { ...boss.pose, walked: boss.walked, lookAt: this.walking && !boss.moving && Math.abs(ahead) < 2 ? Math.max(-0.9, Math.min(0.9, ahead)) : 0, move: doing?.moves ? moveAt(doing.moves, (sim.now - doing.since) / BEAT) : null });
    if (this.walking) this.behind(boss, dt);
    else {
      if (this.home || this.follow) this.settle(1 - Math.exp(-4 * dt), dt);
      this.controls.update();
    }
    // Outer walls between you and the office are cut down, like a doll's house.
    const eye = this.camera.position.clone().sub(this.controls.target).normalize();
    for (const [side, x, z] of [['n', 0, -1], ['s', 0, 1], ['w', -1, 0], ['e', 1, 0]]) {
      const facing = !this.walking && eye.x * x + eye.z * z > 0.05;
      this.sides[side].tall.visible = !facing;
      this.sides[side].low.visible = facing;
    }

    const busy = new Set([doing?.spot?.id]);
    const working = new Set();
    const bots = [...sim.bots.values()];
    for (const bot of bots) {
      const r = this.robots.get(bot.id);
      if (!r) continue;
      const walking = bot.path.length > 0;
      if (!walking && bot.spot?.id) busy.add(bot.spot.id);
      if (bot.busy && !walking && bot.act === 'desk') working.add(`${bot.desk.room}:${bot.desk.index}`);
      const mood = moodOf(bot, walking, this.people);
      const root = r.robot.root;
      root.position.set(bot.x + Math.cos(bot.ry) * -bot.side, 0, bot.z + Math.sin(bot.ry) * bot.side);
      const facing = mood === 'play' ? bot.ry + Math.PI : bot.ry; // robots back into a charging pod, people face the arcade machine
      root.rotation.y += Math.atan2(Math.sin(facing - root.rotation.y), Math.cos(facing - root.rotation.y)) * Math.min(1, dt * 10);
      // Look at the boss when talked to, or at the colleague standing there.
      const guest = !walking && bots.find((o) => o !== bot && o.act === 'errand' && !o.path.length && o.step?.to.person === bot.id);
      const eyes = walking ? null : bot.attending ? (this.walking ? boss : this.camera.position) : guest || (boss.out && Math.hypot(boss.x - bot.x, boss.z - bot.z) < 2.2 && !bot.busy ? boss : null);
      let lookAt = 0;
      if (eyes) {
        const yaw = Math.atan2(eyes.x - bot.x, eyes.z - bot.z) - bot.ry;
        lookAt = Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(yaw), Math.cos(yaw))));
      }
      r.robot.animate(t, dt, { mood, walked: bot.walked, talking: !!bot.say && !walking, prop: propOf(bot, walking), ...foodOf(bot, walking, mood, r, sim), lookAt, move: mood === 'dance' ? danceOf(bot, sim.now) : null });
    }
    for (const fn of this.moving) fn({ busy, working, bots: boss.out ? [...bots, boss] : bots, boss, t, dt });
    if (this.frames % 2) this.renderer.shadowMap.needsUpdate = true;
    if (this.mayDraw(talking)) this.renderer.render(this.scene, this.camera);
    this.label();
  }

  label() {
    const { clientWidth: w, clientHeight: h } = this.stage;
    const distance = this.camera.position.distanceTo(this.controls.target);
    const far = distance > 44;
    this.tags.classList.toggle('far', far);
    const p = new THREE.Vector3();
    const seen = [];
    for (const [id, r] of [['boss', this.you], ...this.robots]) {
      const d = this.describe(id);
      const text = `${d.name}|${d.line}|${d.state}|${d.bubble}|${id === this.selected}|${far}`;
      if (text !== r.shown) { // touch the page only when something changed
        r.shown = text;
        const [bubble, name, line] = r.parts;
        name.textContent = d.name;
        line.textContent = d.line;
        bubble.textContent = d.bubble;
        bubble.hidden = !d.bubble;
        r.tag.dataset.state = d.state;
        r.tag.classList.toggle('selected', id === this.selected);
        r.tag.setAttribute('aria-label', `${d.name}, ${d.line}${id === 'boss' ? '' : '. Open chat'}`);
        [r.w, r.h] = [Math.max(r.tag.offsetWidth, bubble.offsetWidth), r.tag.offsetHeight + (d.bubble ? bubble.offsetHeight + 7 : 0)]; // the speech bubble hangs above the tag
      }
      p.copy(r.robot.root.position);
      p.y = r.robot.body.position.y + (this.people ? 0.84 : 1.02);
      p.project(this.camera);
      const visible = p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1 && !(this.walking && (r === this.you || r.robot.root.position.distanceTo(this.you.robot.root.position) > 9));
      r.tag.style.visibility = visible ? 'visible' : 'hidden';
      if (!visible) continue;
      r.tag.style.zIndex = id === this.selected || d.bubble ? 9999 : Math.round((1 - p.z) * 1e5) % 9000;
      seen.push({ r, x: ((p.x + 1) / 2) * w, y: Math.max(((1 - p.y) / 2) * h, this.walking ? r.h + 92 : -Infinity) }); // whoever you stand in front of would have the tag above the window
    }
    // Names never cover each other: whoever stands further back gets a higher tag.
    const placed = [];
    for (const { r, x, y } of seen.sort((a, b) => b.y - a.y)) {
      let lift = 0;
      for (const q of placed) {
        const bottom = y - lift;
        if (Math.abs(q.x - x) < (q.w + r.w) / 2 + 2 && bottom > q.top - 3 && bottom - r.h < q.bottom) lift = y - q.top + 3;
      }
      lift = Math.min(lift, 190);
      placed.push({ x, w: r.w, bottom: y - lift, top: y - lift - r.h });
      r.lift = (r.lift ?? 0) + (lift - (r.lift ?? 0)) * 0.2;
      r.tag.style.transform = `translate(${x}px, ${y - r.lift}px) translate(-50%, -100%)`;
    }
  }
}

function moodOf(bot, walking, people) {
  if (walking) return 'walk';
  if (bot.act === 'errand') return bot.step.mood ?? 'explain';
  if (bot.asking) return 'ask';
  if (bot.busy) return 'type';
  if (bot.cheer) return 'cheer';
  if (bot.act === 'chat') return bot.spot.game ? 'bat' : bot.spot.sit ? 'sit' : 'explain';
  if (bot.act === 'rest') return bot.spot.sit ? 'nap' : people ? 'play' : 'sleep';
  return { desk: 'sit', lunch: 'eat', coffee: 'drink', toilet: 'toilet', sink: 'wash', tray: 'carry', deliver: 'carry', collect: 'carry' }[bot.act] ?? 'stand';
}

/** Alone they start at the beginning. Together everyone is at the same move, whenever they arrived. */
const danceOf = ({ until, step }, now) => moveAt(step.moves, (step.together ? now : now - (until - step.secs)) / BEAT);

/** What they carry, have on the table or got served at their desk. */
function foodOf(bot, walking, mood, r, sim) {
  if (bot.act === 'errand' && bot.step.food && (walking || mood === 'drink')) return { food: bot.step.food };
  if (!walking && mood === 'eat') return { food: (r.meal ??= bot.step?.food ?? [foodNamed(MEALS[Math.floor(Math.random() * MEALS.length)])]), place: 'lunch' };
  r.meal = null;
  return !walking && bot.act === 'desk' ? { food: sim.served.get(bot.id) ?? null, place: 'desk' } : {};
}

function propOf(bot, walking) {
  if (bot.act === 'errand') return bot.step.prop ?? null;
  if (bot.act === 'tray' || bot.act === 'deliver') return 'tray';
  if (bot.act === 'coffee' && !walking) return 'mug';
  if (bot.act === 'toilet' && !walking) return 'phone';
  if (bot.act === 'chat' && bot.spot.game && !walking) return 'bat';
  if ((bot.act === 'collect' && !walking) || (walking && bot.act === 'desk' && bot.collecting)) return 'folder';
  return null;
}

/** Joins still objects that share a material, so the whole building draws in a few calls. */
function flatten(group) {
  group.updateMatrixWorld(true);
  const sets = new Map();
  group.traverse((o) => {
    if (!o.isMesh) return;
    const key = `${o.material.uuid}${o.castShadow}${o.receiveShadow}`;
    const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    if (!sets.has(key)) sets.set(key, { like: o, list: [] });
    sets.get(key).list.push(geo);
  });
  const out = new THREE.Group();
  for (const { like, list } of sets.values()) {
    const m = mesh(mergeGeometries(list), like.material, 0, 0, 0, out);
    m.userData.own = true;
    m.castShadow = like.castShadow;
    m.receiveShadow = like.receiveShadow;
    if (like.material.transparent) m.renderOrder = like.material.isMeshBasicMaterial ? 1 : 3;
  }
  return out;
}
