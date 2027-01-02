// The floor plan. The boss draws rooms; this file works out walls, doors, furniture and where robots
// can walk. No DOM and no three.js here, so node --test can run it.
// Units are metres. x runs left to right, z runs back to front. Facing ry = 0 looks towards +z.

export const STEP = 0.5; // rooms snap to this, and robots walk on this grid

export const ROOM_TYPES = {
  dept: { label: 'Department', min: [3.5, 4.5], size: [8, 7.5], about: 'Desks for a team. A bigger room holds more desks.' },
  cabin: { label: 'Cabin', min: [3.5, 4.5], size: [4, 5], about: 'A private room with one desk. The department lead sits here.' },
  boss: { label: 'Your office', min: [5, 5.5], size: [9, 7.5], about: 'Where people come when you call them.' },
  meeting: { label: 'Meeting room', min: [4, 4.5], size: [7, 6], about: 'People sit down together here.' },
  cafe: { label: 'Cafeteria', min: [5, 5], size: [12, 7.5], about: 'Lunch, coffee and tea.' },
  toilets: { label: 'Toilets', min: [3, 4.5], size: [5, 7.5], about: 'Cubicles and sinks.' },
  lounge: { label: 'Lounge', min: [4.5, 4.5], size: [11, 7.5], about: 'Table tennis, a sofa, and arcade machines or charging pods.' },
};
export const ITEMS = {
  plant: { label: 'Plant', w: 0.6, d: 0.6 },
  cooler: { label: 'Water cooler', w: 0.5, d: 0.5 },
  sofa: { label: 'Sofa', w: 2.8, d: 0.9 },
  shelf: { label: 'Bookshelf', w: 1.6, d: 0.5 },
  printer: { label: 'Printer', w: 0.8, d: 0.6 },
};
export const FLOOR_NAMES = { oak: 'Oak', walnut: 'Walnut', carpet: 'Carpet', concrete: 'Concrete', tile: 'Tiles', checker: 'Checkerboard' };
export const SIDES = { n: 'Back', e: 'Right', s: 'Front', w: 'Left' };
export const LIMITS = { w: [16, 60], d: [14, 46] };

const room = (type, x, z, w, d, extra) => ({ type, x, z, w, d, ...extra });
const item = (kind, x, z) => ({ kind, x, z });

export const TEMPLATES = {
  hq: {
    label: 'Headquarters',
    plan: {
      w: 40, d: 28.5, entrance: { side: 'e', at: 9 },
      rooms: [
        room('dept', 0, 0, 8, 7.5), room('cabin', 8, 0, 4, 7.5, { of: 0 }), room('dept', 12, 0, 8, 7.5),
        room('meeting', 20, 0, 8, 7.5), room('boss', 28, 0, 12, 7.5),
        room('dept', 0, 10.5, 8, 7.5), room('dept', 8, 10.5, 8, 7.5),
        room('cafe', 19, 10.5, 13.5, 7.5, { doors: ['n', 's', 'w'] }), room('toilets', 32.5, 10.5, 7.5, 7.5),
        room('dept', 0, 21, 8, 7.5), room('dept', 8, 21, 6, 7.5), room('dept', 14, 21, 6, 7.5), room('dept', 20, 21, 8, 7.5),
        room('lounge', 28, 21, 12, 7.5),
      ],
      items: [
        item('cooler', 20, 8.1), item('cooler', 10, 18.6), item('plant', 0.7, 9), item('plant', 28, 8.1), item('plant', 0.7, 19.5),
        item('plant', 16.6, 17.4), item('plant', 28, 20.4), item('printer', 16.7, 11.2),
      ],
    },
  },
  open: {
    label: 'Open plan',
    plan: {
      w: 38, d: 27, entrance: { side: 's', at: 19 },
      rooms: [
        room('boss', 0, 0, 9, 7), room('cabin', 9, 0, 4.5, 7, { of: 0 }), room('meeting', 13.5, 0, 7.5, 7), room('toilets', 21, 0, 6, 7), room('cafe', 27, 0, 11, 9, { open: true }),
        room('dept', 0, 9, 8, 7.5, { open: true }), room('dept', 9, 9, 8, 7.5, { open: true }), room('dept', 18, 9, 8, 7.5, { open: true }),
        room('dept', 0, 18.5, 8, 7.5, { open: true }), room('dept', 9, 18.5, 8, 7.5, { open: true }), room('dept', 21, 18.5, 6, 7.5, { open: true }),
        room('dept', 28, 18.5, 5, 7.5, { open: true }), room('lounge', 27, 10.5, 11, 7, { open: true }),
      ],
      items: [item('cooler', 26.6, 17.6), item('cooler', 8.4, 7.5), item('plant', 34.5, 25.5), item('plant', 37, 19), item('plant', 17.6, 17.6), item('plant', 0.7, 7.7), item('shelf', 36.5, 26.5)],
    },
  },
  compact: {
    label: 'Small office',
    plan: {
      w: 28, d: 23, entrance: { side: 'e', at: 7.5 },
      rooms: [
        room('boss', 0, 0, 6.5, 6), room('dept', 6.5, 0, 6, 6), room('dept', 12.5, 0, 6, 6), room('dept', 18.5, 0, 6, 6), room('toilets', 24.5, 0, 3.5, 6),
        room('dept', 0, 9, 6, 5), room('dept', 6, 9, 6, 5), room('cafe', 14.5, 9, 13.5, 5, { doors: ['n', 's'] }),
        room('dept', 0, 17, 6, 6), room('dept', 6, 17, 6, 6), room('meeting', 12, 17, 6, 6), room('lounge', 18, 17, 10, 6),
      ],
      items: [item('cooler', 12.7, 9.6), item('plant', 0.7, 7.5), item('plant', 0.7, 15.5), item('plant', 27.3, 15.5)],
    },
  },
};

let count = 0;
export const newId = () => `r${Date.now().toString(36)}${(count++).toString(36)}`;

/** A template with fresh ids, its department rooms given to these departments in order. */
export function fromTemplate(name, departments = []) {
  const plan = structuredClone(TEMPLATES[name].plan);
  let next = 0;
  for (const r of plan.rooms) {
    r.id = newId();
    if (r.type === 'dept') r.dept = departments[next++] ?? null;
    if ('of' in r) { r.dept = departments[r.of] ?? null; delete r.of; }
  }
  plan.items.forEach((i) => (i.id = newId()));
  return { floor: 'oak', walls: 'glass', ...plan };
}

export const hasDesks = (r) => r.type === 'dept' || r.type === 'cabin';
export const roomName = (r) => r.name || (hasDesks(r) && r.dept) || (hasDesks(r) ? 'Vacant' : ROOM_TYPES[r.type].label);
const boxOf = (i) => ({ x: i.x - ITEMS[i.kind].w / 2, z: i.z - ITEMS[i.kind].d / 2, w: ITEMS[i.kind].w, d: ITEMS[i.kind].d });
const inside = (a, b) => a.x >= b.x && a.z >= b.z && a.x + a.w <= b.x + b.w && a.z + a.d <= b.z + b.d;
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.z < b.z + b.d && b.z < a.z + a.d;

/** Turns a point given relative to something at (x, z) facing ry into a floor position. */
export const local = (o, a, b) => ({ x: o.x + a * Math.cos(o.ry) + b * Math.sin(o.ry), z: o.z - a * Math.sin(o.ry) + b * Math.cos(o.ry) });

// ---------- furnishing ----------
const SEAT = 0.24; // small enough that the floor around a seat always stays walkable

// Each room type fills whatever size it is given. A "unit" is furniture plus the spots that need it.
// Units that nobody could reach are taken out again, so no robot is ever sent somewhere impossible.
class Room {
  constructor(r, items) {
    const { doors } = r;
    const deep = 1.3;
    const has = (side) => doors.some((d) => d.side === side);
    Object.assign(this, { r, units: [], north: has('n'), left: has('w') ? deep : 0, right: has('e') ? deep : 0 });
    // Keep the way in clear, and the strip of floor that carries the room's name.
    this.taken = doors.map((d) => ({
      n: { x: d.at - d.w / 2, z: 0, w: d.w, d: deep },
      s: { x: d.at - d.w / 2, z: r.d - deep, w: d.w, d: deep },
      w: { x: 0, z: d.at - d.w / 2, w: deep, d: d.w },
      e: { x: r.w - deep, z: d.at - d.w / 2, w: deep, d: d.w },
    })[d.side]);
    const long = Math.min(r.w - 0.6, r.title.length * 0.42 + 0.4);
    this.taken.push({ x: r.w / 2 - long / 2, z: labelZ(r, doors) - 0.5, w: long, d: 1 });
    // The boss's own plants and sofas come first, and the room's furniture goes round them.
    this.taken.push(...items.map(boxOf).filter((b) => inside(b, r)).map((b) => ({ ...b, x: b.x - r.x, z: b.z - r.z })));
  }

  free(x, z, w, d, gap = 0) {
    const box = { x: x - w / 2 - gap, z: z - d / 2 - gap, w: w + gap * 2, d: d + gap * 2 };
    return !this.taken.some((t) => overlap(t, box));
  }

  fits(x, z, w, d, gap) {
    return x - w / 2 >= 0.05 && z - d / 2 >= 0.05 && x + w / 2 <= this.r.w - 0.05 && z + d / 2 <= this.r.d - 0.05 && this.free(x, z, w, d, gap);
  }

  /** claim: the floor this unit needs, including room to stand. */
  add(claim, furniture, spots = []) {
    if (claim) this.taken.push({ x: claim.x - claim.w / 2, z: claim.z - claim.d / 2, w: claim.w, d: claim.d });
    this.units.push({ furniture, spots });
  }

  /** Finds a place with its back to a wall, or null. clear is the room needed in front. */
  against(w, d, clear, sides = 'nswe') {
    for (const side of sides) {
      const flat = side === 'n' || side === 's';
      const run = flat ? this.r.w : this.r.d;
      const deep = d + clear;
      for (let at = run - w / 2 - 0.3; at >= w / 2 + 0.2; at -= STEP) {
        const put = (off) => ({ n: { x: at, z: off }, s: { x: at, z: this.r.d - off }, w: { x: off, z: at }, e: { x: this.r.w - off, z: at } })[side];
        const claim = { ...put(deep / 2 + 0.06), w: flat ? w : deep, d: flat ? deep : w };
        if (!this.fits(claim.x, claim.z, claim.w, claim.d)) continue;
        return { ...put(d / 2 + 0.08), ry: { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 }[side], w: flat ? w : d, d: flat ? d : w, claim };
      }
    }
    return null;
  }

  place(kind, w, d, clear, { sides, extra, spots } = {}) {
    const o = this.against(w, d, clear, sides);
    if (!o) return;
    const { claim, ...at } = o;
    this.add(claim, [{ kind, ...at, ...extra }], spots?.(at));
  }
}

/** Where the room's name is painted: at the front, unless cubicles stand there. */
const labelZ = (r, doors) => (r.type === 'toilets' && doors.some((d) => d.side === 'n') ? 1 : r.d - 0.75);

const FURNISH = {
  dept(room) {
    const { w, d } = room.r;
    const top = room.north ? 1.8 : 1.1; // leave room to walk in where the door is behind them
    const across = w - room.left - room.right;
    const cols = Math.max(0, Math.floor((across - 2.6) / 2.5) + 1);
    const rows = Math.floor((d - 0.3 - top - 1.95) / 2.9) + 1;
    let index = 0;
    for (let i = 0; i < cols * rows; i++) {
      const x = room.left + across / 2 + ((i % cols) - (cols - 1) / 2) * 2.5;
      const z = top + Math.floor(i / cols) * 2.9;
      if (!room.fits(x, z + 0.4, 1.6, 1.7)) continue;
      room.add(null, [{ kind: 'desk', x, z: z + 0.85, w: 1.6, d: 0.8, index }], [
        { kind: 'desk', x, z, ry: 0, sit: true, index },
        { kind: 'visit', x: x + 0.3, z: z + 1.75, ry: Math.PI, index },
      ]);
      index++;
    }
  },
  cabin(room) {
    const x = room.r.w / 2;
    const z = room.north ? 1.9 : 1.2;
    room.add({ x, z: z + 0.6, w: 2, d: 2.6 }, [{ kind: 'desk', x, z: z + 0.85, w: 1.8, d: 0.8, index: 0, grand: true }], [
      { kind: 'desk', x, z, ry: 0, sit: true, index: 0, cabin: true },
      { kind: 'visit', x: x + 0.3, z: z + 1.75, ry: Math.PI, index: 0 },
    ]);
    room.place('shelf', 1.6, 0.4, 0.1);
    room.place('plant', 0.6, 0.6, 0.1);
  },
  boss(room) {
    const { w } = room.r;
    const z = room.north ? 3.3 : 2.4;
    const n = Math.min(5, Math.floor((w - 1.2) / 1.3));
    room.add({ x: w / 2, z: z - 0.2, w: 3.4, d: 2.8 }, [{ kind: 'bossdesk', x: w / 2, z, w: 2.8, d: 1 }],
      Array.from({ length: n }, (_, i) => ({ kind: 'boss', x: w / 2 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1.3, z: z + 1.6, ry: Math.PI })));
    room.taken.push({ x: 0.3, z: z + 1, w: w - 0.6, d: 1.2 });
    room.place('shelf', 1.6, 0.4, 0.1);
    if (w >= 8) room.place('sofa', 2.8, 0.9, 0.1);
    room.place('plant', 0.6, 0.6, 0.1);
  },
  meeting(room) {
    const { w, d } = room.r;
    const n = Math.max(1, Math.min(5, Math.floor((w - 2) / 1.2)));
    const z = d / 2 + (room.north ? 0.2 : -0.2);
    const seats = [];
    for (let i = 0; i < n; i++) {
      const x = w / 2 + (i - (n - 1) / 2) * 1.15;
      for (const s of [-1, 1]) seats.push({ kind: 'chat', x, z: z + s * 1.15, ry: s < 0 ? 0 : Math.PI, sit: true, pair: `${room.r.id}:${i}` });
    }
    room.add({ x: w / 2, z, w: n * 1.15 + 0.6, d: 3 }, [
      { kind: 'meetingtable', x: w / 2, z, w: n * 1.15 + 0.3, d: 1.2 },
      ...seats.map((s) => ({ kind: 'chair', x: s.x, z: s.z, ry: s.ry, w: SEAT, d: SEAT })),
    ], seats);
    room.place('screen', 2, 0.15, 0.1);
    room.place('plant', 0.6, 0.6, 0.1);
  },
  toilets(room) {
    const { w, d } = room.r;
    const back = room.north; // cubicles stand along the wall that has no door
    const at = (z) => (back ? d - z : z);
    const ry = back ? Math.PI : 0;
    const n = Math.max(1, Math.min(6, Math.floor(w / 1.5) - (w > 6 ? 1 : 0)));
    const spare = w - n * 1.5;
    const middle = spare < 0.6 ? w / 2 : w - n * 0.75 - 0.25;
    const xs = Array.from({ length: n }, (_, i) => middle + (i - (n - 1) / 2) * 1.5).filter((x) => room.free(x, at(1), 1.4, 2));
    xs.forEach((x, index) => room.add({ x, z: at(1), w: 1.5, d: 2.1 }, [{ kind: 'toilet', x, z: at(0.55), ry, w: 0.5, d: 0.5, index }], [{ kind: 'toilet', x, z: at(0.95), ry, sit: true, index }]));
    const panels = new Set(xs.flatMap((x) => [x - 0.75, x + 0.75]).filter((x) => x > 0.3 && x < w - 0.3));
    room.add(null, [...panels].map((x) => ({ kind: 'stall', x, z: at(1), w: 0.08, d: 2 })));
    for (let i = 0; i < Math.min(4, n + 1); i++) {
      room.place('sink', 0.8, 0.5, 0.9, { sides: back ? 'wen' : 'wes', spots: (o) => [{ kind: 'sink', ...local(o, 0, 0.8), ry: o.ry + Math.PI }] });
    }
  },
  cafe(room) {
    const { w, d } = room.r;
    const len = Math.min(4.6, Math.max(2.6, w * 0.4));
    const n = Math.max(1, Math.floor(len / 1.3));
    room.place('counter', len, 0.8, 1.3, {
      extra: { len },
      spots: (o) => Array.from({ length: n }, (_, i) => ({ kind: 'coffee', ...local(o, (i - (n - 1) / 2) * 1.2, 1), ry: o.ry + Math.PI })),
    });
    let tables = 0;
    for (let z = 1.6; z < d - 0.8; z += STEP) for (let x = 1.7; x < w - 1.4 && tables < 8; x += STEP) {
      if (!room.fits(x, z - 0.2, 2.9, 2.2, 0.3)) continue;
      const seats = [[-1.15, 0, Math.PI / 2], [1.15, 0, -Math.PI / 2], [0, -1.15, 0]].map(([dx, dz, ry]) => ({ kind: 'lunch', x: x + dx, z: z + dz, ry, sit: true }));
      room.add({ x, z: z - 0.2, w: 2.9, d: 2.2 }, [{ kind: 'table', x, z, w: 1.3, d: 1.3 }, ...seats.map((s) => ({ kind: 'stool', x: s.x, z: s.z, w: SEAT, d: SEAT }))], seats);
      tables++;
    }
    room.place('plant', 0.6, 0.6, 0.1);
  },
  lounge(room) {
    const { w, d } = room.r;
    room.place('sofa', 2.8, 0.9, 1, { extra: { rug: true }, spots: (o) => [-0.65, 0.65].map((dx) => ({ kind: 'rest', ...local(o, dx, 0.25), ry: o.ry, sit: true })) });
    for (let i = 0; i < Math.min(4, Math.floor(w / 3)); i++) {
      room.place('pod', 1, 0.5, 0.9, { sides: 'nwse', spots: (o) => [{ kind: 'rest', ...local(o, 0, 0.55), ry: o.ry }] });
    }
    game: for (let z = d / 2; z < d - 1; z += STEP) for (let x = w / 2; x > 2.6; x -= STEP) {
      if (!room.fits(x, z, 4.8, 1.9, 0.2)) continue;
      room.add({ x, z, w: 4.8, d: 1.9 }, [{ kind: 'pingpong', x, z, w: 2.7, d: 1.5 }], [-1, 1].map((s) => ({ kind: 'chat', x: x + s * 1.9, z, ry: (-s * Math.PI) / 2, pair: `${room.r.id}:game`, game: true })));
      break game;
    }
    room.place('plant', 0.6, 0.6, 0.1);
  },
};

const furnishItem = (i) => {
  const { w, d } = ITEMS[i.kind];
  const spots = {
    cooler: [-1, 1].map((s) => ({ kind: 'chat', x: i.x + s * 0.7, z: i.z + 0.95, ry: (-s * Math.PI) / 2, pair: i.id, place: 'Water cooler' })),
    sofa: [-0.65, 0.65].map((dx) => ({ kind: 'rest', x: i.x + dx, z: i.z + 0.25, ry: 0, sit: true, place: 'Sofa' })),
  }[i.kind] ?? [];
  return { furniture: [{ kind: i.kind, x: i.x, z: i.z, ry: 0, w, d }], spots };
};

// ---------- the whole building ----------
/** Works out everything the office needs from the boss's drawing. problems stop it from being used; notes do not. */
export function buildLayout(plan) {
  const cols = Math.round(plan.w / STEP);
  const rows = Math.round(plan.d / STEP);
  const problems = [];
  const notes = [];
  const complain = (r, text) => problems.push({ room: r?.id, text });

  const owner = new Int16Array(cols * rows).fill(-1);
  plan.rooms.forEach((r, i) => {
    const kind = ROOM_TYPES[r.type];
    if (r.x < 0 || r.z < 0 || r.x + r.w > plan.w || r.z + r.d > plan.d) return complain(r, `${roomName(r)} sticks out of the building.`);
    if (r.w < kind.min[0] || r.d < kind.min[1]) complain(r, `${roomName(r)} is too small. It needs at least ${kind.min[0]} by ${kind.min[1]} m.`);
    const other = plan.rooms.slice(0, i).find((o) => overlap(o, r));
    if (other) return complain(r, `${roomName(r)} overlaps ${roomName(other)}.`);
    for (let z = r.z / STEP; z < (r.z + r.d) / STEP; z++) for (let x = r.x / STEP; x < (r.x + r.w) / STEP; x++) owner[z * cols + x] = i;
  });
  const isOpen = (x, z) => x >= 0 && z >= 0 && x < cols && z < rows && (owner[z * cols + x] < 0 || !!plan.rooms[owner[z * cols + x]].open);

  // The outer walls, with the front door in one of them.
  const { side: front } = plan.entrance;
  const flat = front === 'n' || front === 's';
  const half = 1.25;
  const at = Math.max(half + 0.5, Math.min((flat ? plan.w : plan.d) - half - 0.5, plan.entrance.at));
  const shell = [];
  for (const side of 'nesw') {
    const long = side === 'n' || side === 's' ? plan.w : plan.d;
    const line = { n: 0, w: 0, s: plan.d, e: plan.w }[side];
    for (const [a, b] of side === front ? [[0, at - half], [at + half, long]] : [[0, long]]) {
      shell.push({ outer: side, ...(side === 'n' || side === 's' ? { x0: a, x1: b, z0: line, z1: line } : { x0: line, x1: line, z0: a, z1: b }) });
    }
  }
  const inset = 0.8;
  const entrance = {
    side: front, at, ry: { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 }[front],
    x: flat ? at : front === 'w' ? inset : plan.w - inset, z: flat ? (front === 'n' ? inset : plan.d - inset) : at,
  };
  if (!isOpen(Math.floor(entrance.x / STEP), Math.floor(entrance.z / STEP))) complain(null, 'The front door is blocked by a room. Move the door or the room.');

  // Floor that people can get to from the front door while every closed room is still shut.
  const shut = plan.rooms.filter((r) => !r.open).map((r) => ({ x0: r.x, x1: r.x + r.w, z0: r.z, z1: r.z + r.d }));
  const hall = flood(cols, rows, blockedCells(cols, rows, [...shell, ...shut], []), entrance);

  // Doors go in the front or back wall if they can, where that wall borders floor people can get to, unless the boss chose the sides.
  const doorsOf = (r) => {
    if (r.open) return [];
    const [x0, z0, w, d] = [r.x, r.z, r.w, r.d].map((v) => v / STEP);
    const runs = {};
    for (const side of 'snew') {
      const long = side === 's' || side === 'n' ? w : d;
      let best = [0, 0];
      let from = null;
      for (let i = 0; i <= long; i++) {
        const [x, z] = { n: [x0 + i, z0 - 2], s: [x0 + i, z0 + d + 1], w: [x0 - 2, z0 + i], e: [x0 + w + 1, z0 + i] }[side];
        if (i < long && x >= 0 && z >= 0 && x < cols && z < rows && hall[z * cols + x]) from ??= i;
        else if (from != null) { if (i - from > best[1] - best[0]) best = [from, i]; from = null; }
      }
      if ((best[1] - best[0]) * STEP >= 1.5) runs[side] = best.map((v) => v * STEP);
    }
    const wanted = (r.doors ?? []).filter((s) => runs[s]);
    const rank = (side) => (runs[side][1] - runs[side][0]) + ('sn'.includes(side) && runs[side][1] - runs[side][0] >= 2 ? 100 : 0);
    const longest = Object.keys(runs).sort((a, b) => rank(b) - rank(a))[0];
    return (wanted.length ? wanted : longest ? [longest] : []).map((side) => {
      const [a, b] = runs[side];
      const width = Math.min(b - a, r.type === 'cafe' || r.type === 'lounge' ? 3 : 2);
      const slack = Math.round(((r.doorAt ?? 0.5) * (b - a - width)) / STEP) * STEP;
      return { side, w: width, at: a + slack + width / 2 };
    });
  };

  const rooms = plan.rooms.map((r) => ({ ...r, title: roomName(r), doors: doorsOf(r) }));
  const good = (r) => !problems.some((p) => p.room === r.id);
  for (const r of rooms) {
    r.label = { x: r.x + r.w / 2, z: r.z + labelZ(r, r.doors) };
    if (good(r) && !r.open && !r.doors.length) complain(r, `Nobody can get into ${r.title}. Leave a corridor from the front door to one of its sides.`);
  }

  // Walls, as half-metre pieces so that neighbours share one wall, then joined into long ones.
  const pieces = { h: new Set(), v: new Set() };
  for (const r of rooms) {
    if (r.open) continue;
    const gap = (side, at) => r.doors.some((d) => d.side === side && Math.abs(at + STEP / 2 - d.at) < d.w / 2);
    for (let i = 0; i < r.w; i += STEP) {
      if (r.z > 0 && !gap('n', i)) pieces.h.add(`${r.z}:${r.x + i}`);
      if (r.z + r.d < plan.d && !gap('s', i)) pieces.h.add(`${r.z + r.d}:${r.x + i}`);
    }
    for (let i = 0; i < r.d; i += STEP) {
      if (r.x > 0 && !gap('w', i)) pieces.v.add(`${r.x}:${r.z + i}`);
      if (r.x + r.w < plan.w && !gap('e', i)) pieces.v.add(`${r.x + r.w}:${r.z + i}`);
    }
  }
  const walls = [...shell];
  const join = (set, make) => {
    const list = [...set].map((k) => k.split(':').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let run = null;
    for (const [line, at] of [...list, [NaN, NaN]]) {
      if (run && run.line === line && at === run.to) { run.to += STEP; continue; }
      if (run) walls.push(make(run));
      run = { line, from: at, to: at + STEP };
    }
  };
  join(pieces.h, ({ line, from, to }) => ({ x0: from, x1: to, z0: line, z1: line }));
  join(pieces.v, ({ line, from, to }) => ({ x0: line, x1: line, z0: from, z1: to }));

  // Things the boss put down stay, unless they are in a wall or in a doorway.
  const doorways = rooms.flatMap((r) => r.doors.map((d) => {
    const flatWall = d.side === 'n' || d.side === 's';
    const [x, z] = { n: [r.x + d.at, r.z], s: [r.x + d.at, r.z + r.d], w: [r.x, r.z + d.at], e: [r.x + r.w, r.z + d.at] }[d.side];
    return flatWall ? { x: x - d.w / 2, z: z - 1.2, w: d.w, d: 2.4 } : { x: x - 1.2, z: z - d.w / 2, w: 2.4, d: d.w };
  })).concat({ x: entrance.x - 1.2, z: entrance.z - 1.2, w: 2.4, d: 2.4 });
  const items = plan.items.filter((i) => {
    const box = boxOf(i);
    const inWall = !inside(box, { x: 0, z: 0, w: plan.w, d: plan.d }) || rooms.some((r) => !r.open && overlap(r, box) && !inside(box, r));
    const inDoor = doorways.some((d) => overlap(d, box));
    if (inWall || inDoor) notes.push(`One ${ITEMS[i.kind].label.toLowerCase()} stands in a ${inWall ? 'wall' : 'doorway'}, so it is left out.`);
    return !inWall && !inDoor;
  });

  const tight = (r) => `${r.title} is too tight to furnish. Make it bigger or put its door on another side.`;
  let units = rooms.filter(good).flatMap((r) => {
    const fill = new Room(r, items);
    FURNISH[r.type](fill);
    if (!fill.units.some((u) => u.spots.length)) complain(r, tight(r));
    return fill.units.map((u) => ({
      furniture: u.furniture.map((f) => ({ ry: 0, ...f, x: f.x + r.x, z: f.z + r.z, room: r.id, dept: r.dept })),
      spots: u.spots.map((s) => ({ place: r.title, ...s, x: s.x + r.x, z: s.z + r.z, room: r.id, dept: hasDesks(r) ? r.dept : undefined })),
    }));
  });
  units.push(...items.map(furnishItem));

  // Take out whatever cannot be reached, until everything left can.
  let blocked;
  for (;;) {
    blocked = blockedCells(cols, rows, walls, units.flatMap((u) => u.furniture));
    const reached = flood(cols, rows, blocked, entrance);
    const ok = (s) => {
      const c = cellAt(cols, rows, s.x, s.z);
      return reached[c] || [1, -1, cols, -cols].some((n) => reached[c + n]);
    };
    const stuck = units.filter((u) => u.spots.length && !(u.spots[0].kind === 'desk' ? ok(u.spots[0]) : u.spots.some(ok)));
    for (const u of units) u.spots = u.spots.filter(ok);
    if (!stuck.length) break;
    units = units.filter((u) => !stuck.includes(u));
  }

  const spots = units.flatMap((u) => u.spots);
  const seen = {};
  for (const s of spots) {
    const key = `${s.room ?? 'hall'}:${s.kind}`;
    seen[key] = (seen[key] ?? -1) + 1;
    s.id = `${key}:${seen[key]}`;
  }
  for (const s of spots) if (s.kind === 'visit') s.desk = spots.find((o) => o.kind === 'desk' && o.room === s.room && o.index === s.index)?.id;
  for (const r of rooms) if (good(r) && !spots.some((s) => s.room === r.id)) complain(r, r.open ? `Nobody can reach ${r.title}. Leave a corridor from the front door to it.` : tight(r));
  for (const [type, text] of [['toilets', 'There are no toilets.'], ['cafe', 'There is no cafeteria, so nobody gets lunch.'], ['boss', 'You have no office, so you cannot call people over.'], ['lounge', 'There is no lounge to rest in.']]) {
    if (!rooms.some((r) => r.type === type)) notes.push(text);
  }

  return {
    size: { w: plan.w, d: plan.d }, plan, rooms, walls, entrance, spots, problems, notes: [...new Set(notes)],
    furniture: units.flatMap((u) => u.furniture),
    desks: (dept) => spots.filter((s) => s.kind === 'desk' && s.dept === dept),
    findPath: (a, b) => findPath(cols, rows, blocked, a, b),
    /** The nearest place to stand by a point, not on top of it. */
    near(p, avoid = []) {
      const places = [];
      for (let c = 0; c < blocked.length; c++) {
        if (blocked[c]) continue;
        const q = { x: ((c % cols) + 0.5) * STEP, z: (Math.floor(c / cols) + 0.5) * STEP };
        const far = Math.hypot(q.x - p.x, q.z - p.z);
        if (far >= 0.7 && !avoid.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 0.6)) places.push({ q, far });
      }
      const best = places.sort((a, b) => a.far - b.far).find(({ q }) => findPath(cols, rows, blocked, entrance, q).length)?.q;
      return best ? { ...best, ry: Math.atan2(p.x - best.x, p.z - best.z) } : null;
    },
  };
}

/**
 * The plan with one more room for a department, or null when the plot is full. The building grows when it has to.
 * What is already there stays exactly where it is, so nobody has to move.
 */
export function withRoom(plan, dept) {
  const { size, min } = ROOM_TYPES.dept;
  for (const more of [{}, { d: plan.d + 3 + size[1] }, { w: plan.w + 3 + size[0] }]) {
    const next = { ...plan, ...more };
    if (next.d > LIMITS.d[1] || next.w > LIMITS.w[1]) continue;
    for (const [w, d] of [size, min]) {
      let tries = 0;
      for (let z = next.d - d; z >= 0; z -= STEP) {
        for (let x = 0; x + w <= next.w; x += STEP) {
          const r = { id: '', type: 'dept', dept, x, z, w, d };
          if (next.rooms.some((o) => overlap(o, { x, z: z - 2, w, d: d + 2 }))) continue; // a way past it
          if (++tries > 40) break;
          const trial = { ...next, rooms: [...next.rooms, { ...r, id: newId() }] };
          const built = buildLayout(trial);
          if (!built.problems.length && built.rooms.at(-1).dept === dept && built.desks(dept).length > (plan.rooms.some((o) => o.dept === dept) ? buildLayout(plan).desks(dept).length : 0)) return trial;
        }
      }
    }
  }
  return null;
}

/** Departments that would not have a desk for everyone. team is a list of { dept }. */
export function deskProblems(layout, team) {
  return [...new Set(team.map((a) => a.dept))].flatMap((dept) => {
    const need = team.filter((a) => a.dept === dept).length;
    const have = layout.desks(dept).length;
    if (have >= need) return [];
    const text = have ? `${dept} has ${need} people but only ${have} ${have === 1 ? 'desk' : 'desks'}. Make its room bigger or add another.` : `${dept} has no desks. Give it a room.`;
    return [{ room: layout.rooms.find((r) => r.dept === dept)?.id, text }];
  });
}

// ---------- walking ----------
const cellAt = (cols, rows, x, z) => Math.min(rows - 1, Math.max(0, Math.floor(z / STEP))) * cols + Math.min(cols - 1, Math.max(0, Math.floor(x / STEP)));

function blockedCells(cols, rows, walls, furniture) {
  const blocked = new Uint8Array(cols * rows);
  const block = (x0, z0, x1, z1, pad) => {
    for (let z = Math.max(0, Math.floor((z0 - pad) / STEP)); z < Math.min(rows, Math.ceil((z1 + pad) / STEP)); z++) {
      for (let x = Math.max(0, Math.floor((x0 - pad) / STEP)); x < Math.min(cols, Math.ceil((x1 + pad) / STEP)); x++) {
        const [mx, mz] = [(x + 0.5) * STEP, (z + 0.5) * STEP];
        if (mx > x0 - pad && mx < x1 + pad && mz > z0 - pad && mz < z1 + pad) blocked[z * cols + x] = 1;
      }
    }
  };
  for (const w of walls) block(w.x0, w.z0, w.x1, w.z1, 0.28);
  for (const f of furniture) block(f.x - f.w / 2, f.z - f.d / 2, f.x + f.w / 2, f.z + f.d / 2, 0.12);
  return blocked;
}

function flood(cols, rows, blocked, from) {
  const seen = new Uint8Array(cols * rows);
  const queue = [cellAt(cols, rows, from.x, from.z)];
  seen[queue[0]] = 1;
  for (const c of queue) {
    const x = c % cols;
    for (const n of [x > 0 ? c - 1 : -1, x < cols - 1 ? c + 1 : -1, c - cols, c + cols]) {
      if (n >= 0 && n < seen.length && !seen[n] && !blocked[n]) { seen[n] = 1; queue.push(n); }
    }
  }
  return seen;
}

/** Walkable points from a to b, ending exactly on b. Empty when there is no way through. */
function findPath(cols, rows, blocked, a, b) {
  const centre = (c) => ({ x: ((c % cols) + 0.5) * STEP, z: (Math.floor(c / cols) + 0.5) * STEP });
  const start = cellAt(cols, rows, a.x, a.z);
  const goal = cellAt(cols, rows, b.x, b.z);
  const free = (c) => !blocked[c] || c === goal || c === start; // seats themselves may be blocked cells
  const from = new Int32Array(cols * rows).fill(-1);
  from[start] = start;
  const queue = [start];
  for (let q = 0; q < queue.length && from[goal] < 0; q++) {
    const c = queue[q];
    const cx = c % cols;
    const cz = Math.floor(c / cols);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
      const n = nz * cols + nx;
      if (from[n] >= 0 || !free(n)) continue;
      if (dx && dz && !(free(cz * cols + nx) && free(nz * cols + cx))) continue; // no corner cutting
      from[n] = c;
      queue.push(n);
    }
  }
  if (from[goal] < 0) return [];
  const cells = [];
  for (let c = goal; c !== start; c = from[c]) cells.unshift(centre(c));
  cells.pop();
  const points = [{ x: a.x, z: a.z }, ...cells, { x: b.x, z: b.z }];

  // Pull the path straight wherever there is a clear line.
  const clear = (p, q) => {
    const n = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.15);
    for (let i = 0; i <= n; i++) if (!free(cellAt(cols, rows, p.x + ((q.x - p.x) * i) / n, p.z + ((q.z - p.z) * i) / n))) return false;
    return true;
  };
  const path = [];
  for (let i = 0; i < points.length - 1; ) {
    let j = points.length - 1;
    while (j > i + 1 && !clear(points[i], points[j])) j--;
    path.push(points[j]);
    i = j;
  }
  return path;
}
