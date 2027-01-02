// You in the office: you walk with the keys, bump into walls, and use what is in front of you.
// No DOM and no three.js here, so node --test can run it. walk.js is the part with the keys and the mouse.
import { ARMS, BODY } from './moves.js';
import { MEALS, foodNamed, isDrink } from './food.js';
import { local } from './plan.js';

const [WALK, RUN] = [2.3, 4.6]; // metres a second
const ROUND = 0.23; // how wide you are, from the middle
const ARM = 1.5; // how far you reach
const HOT = ['coffee', 'cappuccino', 'tea', 'hot chocolate'];
const COLD = ['water', 'juice', 'cola', 'burger', 'pizza', 'sandwich', 'fruit', 'cake', 'ice cream']; // keys 1 to 9
const HELLO = ['Hello, boss!', 'Good to see you, boss.', 'Hi! Checking on us?', 'Hey, boss.', 'Oh, hello!'];
const SEATS = { // kind of spot -> what the screen offers, and how you sit there
  lunch: ['Sit down and eat', { mood: 'eat' }],
  rest: ['Sit on the sofa', {}],
  chat: ['Take a seat', {}],
  desk: ['Sit at this desk', {}],
  toilet: ['Use the toilet', { mood: 'toilet', prop: 'phone' }],
};
const TOUCH = { // furniture -> what the screen offers, what you do, and what you notice
  plant: ['Water the plant', { mood: 'touch', secs: 1.6 }, 'The plant looks happier.'],
  printer: ['Print a page', { mood: 'read', prop: 'paper' }],
  shelf: ['Take a book', { mood: 'read', prop: 'folder' }],
  screen: ['Touch the screen', { mood: 'touch', secs: 0.7 }],
};
const WINS = 5; // points in a game of table tennis

const turned = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const any = (list, rng) => list[Math.floor(rng() * list.length)];
const box = (x, z, w, d) => ({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });

const beside = (p, b) => [p.x - Math.min(b.x1, Math.max(b.x0, p.x)), p.z - Math.min(b.z1, Math.max(b.z0, p.z))]; // from the nearest point of a box to p
/** Pushes p out of a box until there is r between them. */
function keepOut(p, b, r) {
  const [dx, dz] = beside(p, b);
  const gap = Math.hypot(dx, dz);
  if (gap >= r) return;
  if (gap) { p.x += (dx / gap) * (r - gap); p.z += (dz / gap) * (r - gap); return; }
  const ways = [[b.x0 - r, null], [b.x1 + r, null], [null, b.z0 - r], [null, b.z1 + r]]; // in the middle of it: the shortest way out
  const [x, z] = ways.sort((a, c) => Math.abs((a[0] ?? p.x) - p.x) + Math.abs((a[1] ?? p.z) - p.z) - Math.abs((c[0] ?? p.x) - p.x) - Math.abs((c[1] ?? p.z) - p.z))[0];
  p.x = x ?? p.x;
  p.z = z ?? p.z;
}

export class Boss {
  constructor(sim) {
    Object.assign(this, { sim, eyes: false, pods: false, x: 0, z: 0, y: 0, rise: 0, ry: 0, yaw: 0, pitch: -0.2, walked: 0, moving: false, hand: null, chew: 0, menu: null, game: null, front: null, note: '', noteUntil: 0, touched: new Map(), helloAt: 0 });
    this.still();
    sim.boss = this;
    this.moveIn();
  }

  /** What the keys ask for. ahead and aside from -1 to 1, turn to the left or right. */
  still() { this.want = { ahead: 0, aside: 0, turn: 0, run: false }; }

  // ---------- the place ----------
  /** Learns the building again, after something in it changed. solids: what stands in the garden. */
  learn(solids = this.garden ?? []) {
    this.garden = solids;
    const { layout } = this.sim;
    this.solids = [...solids, ...layout.walls.map((w) => { const t = w.outer ? 0.1 : 0.06; return { x0: w.x0 - t, x1: w.x1 + t, z0: w.z0 - t, z1: w.z1 + t }; })];
    this.things = [];
    this.home = null;
    const add = (kind, label, at, more) => this.things.push({ kind, label, x: at.x, z: at.z, key: `${kind}${at.x},${at.z}`, ...more });
    for (const f of layout.furniture) {
      this.solids.push(box(f.x, f.z, f.w, f.d));
      if (f.kind === 'desk') this.solids.push(box(f.x, f.z - 0.85, 0.42, 0.42));
      if (f.kind === 'counter') {
        add('menu', 'Make a hot drink', local(f, -f.len / 2 + 0.85, 0.3), { options: HOT });
        add('menu', 'Open the fridge', local(f, f.len / 2 - 0.36, 0.3), { options: COLD });
      }
      if (f.kind === 'cooler') add('water', 'Take some water', f);
      if (TOUCH[f.kind]) add('touch', TOUCH[f.kind][0], f, { what: f.kind, reach: ARM + 0.3 });
      if (f.kind === 'sofa') for (const a of [-0.65, 0.65]) {
        const at = local(f, a, 0.25);
        if (!layout.spots.some((s) => s.kind === 'rest' && far(s, at) < 0.2)) add('seat', SEATS.rest[0], at, { seat: { kind: 'rest', ...at, ry: f.ry, sit: true } });
      }
      if (f.kind === 'bossdesk') {
        this.home = { kind: 'home', ...local(f, 0, -1.06), ry: f.ry, sit: true };
        this.solids.push(box(f.x, f.z - 1.15, 0.7, 0.62));
        add('seat', 'Sit at your desk', this.home, { seat: this.home, reach: ARM + 0.4 });
      }
    }
    for (const s of layout.spots) {
      const front = (by) => ({ x: s.x + Math.sin(s.ry) * by, z: s.z + Math.cos(s.ry) * by });
      if (s.sit && SEATS[s.kind]) add('seat', SEATS[s.kind][0], s, { seat: s });
      else if (s.game) add('tennis', 'Play table tennis', s, { seat: s, reach: ARM + 0.5 });
      else if (s.kind === 'rest') add('arcade', this.pods ? 'Try the charging pod' : 'Play on the arcade machine', front(-0.4), { seat: s });
      else if (s.kind === 'sink') add('wash', 'Wash your hands', front(0.6), { seat: s });
    }
  }

  /** Back to your own chair, or the front door when you have no office. */
  moveIn() {
    this.learn();
    this.stop();
    const at = this.home ?? this.sim.layout.entrance;
    Object.assign(this, { x: at.x, z: at.z, ry: at.ry, yaw: at.ry, from: null, menu: null, doing: this.home && { kind: 'home', mood: 'sit', spot: this.home } });
  }

  /** Away from your own desk. */
  get out() { return this.doing?.kind !== 'home'; }
  get inside() { const { w, d } = this.sim.layout.size; return this.x > 0 && this.z > 0 && this.x < w && this.z < d; }

  /** How much of the way from p to q is free before the first wall: 0 to 1. walls: which ones count. */
  sight(p, q, counts = () => true) {
    let best = 1;
    for (const w of this.sim.layout.walls) {
      const upright = w.x0 === w.x1;
      const [a, b] = upright ? [p.x - w.x0, q.x - w.x0] : [p.z - w.z0, q.z - w.z0];
      if (a * b > 0 || a === b || !counts(w)) continue;
      const t = a / (a - b);
      const at = upright ? p.z + (q.z - p.z) * t : p.x + (q.x - p.x) * t;
      if (at >= (upright ? w.z0 : w.x0) && at <= (upright ? w.z1 : w.x1)) best = Math.min(best, t);
    }
    return best;
  }

  // ---------- every moment ----------
  tick(dt) {
    const { ahead, aside, turn, run } = this.want;
    this.yaw = turned(this.yaw - turn * 2.3 * dt);
    if (this.chew && this.sim.now > this.chew) Object.assign(this, { chew: 0, hand: null });
    const size = Math.hypot(ahead, aside);
    this.moving = size > 0;
    if (this.moving && this.doing) this.stop();
    if (this.doing) this.busy(dt);
    if (this.moving) {
      const [sin, cos] = [Math.sin(this.yaw), Math.cos(this.yaw)];
      const [dx, dz] = [(sin * ahead - cos * aside) / size, (cos * ahead + sin * aside) / size];
      const step = (run ? RUN : WALK) * dt;
      const was = { x: this.x, z: this.z };
      this.x += dx * step;
      this.z += dz * step;
      this.bump();
      if (this.squeeze(this) > Math.max(0.1, this.squeeze(was))) Object.assign(this, was); // a gap too narrow for you
      this.walked += Math.min(step, far(this, was)); // against a wall the legs stand still
      const want = this.eyes && ahead >= 0 ? this.yaw : Math.atan2(dx, dz);
      this.ry = turned(this.ry + turned(want - this.ry) * Math.min(1, dt * 12));
    } else if (!this.doing) {
      this.bump();
      if (this.eyes) this.ry = this.yaw;
    }
    if (this.y > 0 || this.rise > 0) {
      this.y = Math.max(0, this.y + this.rise * dt);
      this.rise = this.y ? this.rise - 10 * dt : 0;
    }
    this.front = this.doing ? null : this.look();
    if (this.menu && (this.moving || this.front?.key !== this.menu.key)) this.menu = null;
    this.greet();
  }

  /** People first, then walls: nobody can push you through one. */
  bump() {
    for (const o of this.sim.bots.values()) if (far(o, this) < 1) keepOut(this, { x0: o.x, x1: o.x, z0: o.z, z1: o.z }, ROUND + 0.18);
    for (let i = 0; i < 2; i++) for (const b of this.solids) if (this.x > b.x0 - 1 && this.x < b.x1 + 1 && this.z > b.z0 - 1 && this.z < b.z1 + 1) keepOut(this, b, ROUND);
    const { w, d } = this.sim.layout.size;
    this.x = Math.min(w + 13, Math.max(-13, this.x));
    this.z = Math.min(d + 13, Math.max(-13, this.z));
  }

  /** How deep something presses into you. */
  squeeze(p) { return Math.max(...this.solids.map((b) => ROUND - Math.hypot(...beside(p, b)))); }

  taken(spot) { return Boolean(spot.id) && [...this.sim.bots.values()].some((b) => b.spot?.id === spot.id || b.desk?.id === spot.id); }

  /** The thing or person you could use right now: close, and in front of you. */
  look() {
    let best = null;
    const consider = (o, reach, make) => {
      const d = far(o, this);
      if (d > reach) return;
      const off = Math.abs(turned(Math.atan2(o.x - this.x, o.z - this.z) - this.yaw));
      if (d > 0.45 && off > 1.15) return;
      const score = d * (1 + off);
      if (best && score >= best.score) return;
      if (this.sight(this, o) < 1) return;
      best = { score, ...make() };
    };
    for (const b of this.sim.bots.values()) if (b.act !== 'leaving') consider(b, 1.9, () => ({ kind: 'person', id: b.id, key: b.id, x: b.x, z: b.z }));
    for (const t of this.things) if (!t.seat || !this.taken(t.seat)) consider(t, t.reach ?? ARM, () => t);
    return best;
  }

  /** Someone you pass says hello, but not all the time. */
  greet() {
    const { now, rng } = this.sim;
    if (!this.moving || now < this.helloAt) return;
    for (const b of this.sim.bots.values()) {
      if (b.say || b.path.length || now < (b.helloAt ?? 0) || far(b, this) > 2 || this.sight(this, b) < 1) continue;
      this.sim.say(b, any(HELLO, rng), 3);
      b.helloAt = now + 120;
      this.helloAt = now + 8;
      return;
    }
  }

  tell(text) { Object.assign(this, { note: text, noteUntil: this.sim.now + 4 }); }

  // ---------- using things ----------
  /** The use key. Returns { talk: id } when you turn to a person. */
  use() {
    if (this.game) return this.swing();
    if (this.doing) return this.stop();
    const t = this.front;
    if (!t) return null;
    this.noteUntil = 0;
    if (!t.seat) this.ry = Math.atan2(t.x - this.x, t.z - this.z);
    if (t.kind === 'person') return { talk: t.id };
    if (t.kind === 'menu') this.menu = this.menu ? null : t;
    else if (t.kind === 'water') this.take('water');
    else if (t.kind === 'touch') {
      const [, how, said] = TOUCH[t.what];
      this.do({ kind: 'touch', ...how });
      this.touched.set(t.key, (this.touched.get(t.key) ?? 0) + 1);
      if (said) this.tell(said);
    } else if (t.kind === 'wash') this.at(t.seat, { mood: 'wash', secs: 3.5 });
    else if (t.kind === 'arcade') this.at(this.pods ? t.seat : { ...t.seat, ry: turned(t.seat.ry + Math.PI) }, this.pods ? { kind: 'pod', mood: 'sleep' } : { kind: 'arcade', mood: 'play' });
    else if (t.kind === 'tennis') this.challenge(t.seat);
    else this.sit(t.seat);
    return null;
  }

  do({ secs, ...how }) { this.doing = { ...how, until: secs ? this.sim.now + secs : Infinity }; }

  /** Goes to a spot and does something there. Getting up brings you back to where you stood. */
  at(spot, how) {
    this.from = { x: this.x, z: this.z };
    Object.assign(this, { x: spot.x, z: spot.z, ry: spot.ry });
    if (this.eyes || !spot.sit) this.yaw = spot.ry;
    this.do({ ...how, spot });
  }

  sit(spot) {
    const mine = this.hand;
    this.at(spot, { kind: spot.kind, mood: 'sit', ...SEATS[spot.kind]?.[1] });
    if (spot.kind === 'lunch') {
      Object.assign(this.doing, { food: mine ?? [foodNamed(any(MEALS, this.sim.rng))], place: 'lunch', eaten: this.sim.now + 14 });
      Object.assign(this, { hand: null, chew: 0 });
    } else if (spot.kind === 'home' && mine) {
      this.sim.serve('boss', mine);
      Object.assign(this, { hand: null, chew: 0 });
    }
  }

  /** While you sit, play or wash. */
  busy(dt) {
    if (this.sim.now > this.doing.until) { this.stop(); return; }
    if (this.sim.now > this.doing.eaten) { Object.assign(this.doing, { mood: 'sit', food: null, place: null, eaten: Infinity }); this.tell('That was good.'); }
    if (this.game) this.rally(dt);
  }

  /** Gets up, or stops what you are at. */
  stop() {
    const was = this.doing;
    this.doing = null;
    this.endGame();
    if (!was?.spot) return;
    const at = this.from ?? this.sim.layout.near(was.spot) ?? this.sim.layout.entrance;
    Object.assign(this, { x: at.x, z: at.z, from: null });
  }

  /** Number keys, while a list is open. n counts from 1. */
  pick(n) {
    const name = this.menu?.options[n - 1];
    if (!name) return;
    this.menu = null;
    this.take(name);
  }

  take(name) {
    this.hand = [foodNamed(name)];
    this.chew = 0;
    this.do({ kind: 'touch', mood: 'touch', secs: 0.6 });
  }

  /** Eats or drinks what you hold. It takes a few seconds, and you may walk meanwhile. */
  have() { if (this.hand && !this.chew) this.chew = this.sim.now + (this.hand.every(isDrink) ? 6 : 8); }

  /** Gives what you hold to whoever is in front of you. */
  give() {
    const mate = this.front?.kind === 'person' && this.sim.bots.get(this.front.id);
    if (!mate || !this.hand) return;
    this.sim.serve(mate.id, this.hand);
    this.sim.say(mate, 'For me? Thank you, boss!', 4);
    Object.assign(this, { hand: null, chew: 0 });
    this.do({ kind: 'touch', mood: 'touch', secs: 0.8 });
  }

  jump() { if (!this.doing && !this.y) this.rise = 3.3; }

  dance() {
    if (this.doing) this.stop();
    const { rng, now } = this.sim;
    this.do({ kind: 'dance', mood: 'dance', since: now, moves: Array.from({ length: 8 }, () => ({ arms: any(ARMS, rng), body: any(BODY, rng), beats: 4 })) });
  }

  // ---------- table tennis ----------
  /** Asks the nearest colleague who has time. */
  challenge(spot) {
    const { sim } = this;
    const other = sim.layout.spots.find((s) => s.pair === spot.pair && s !== spot);
    const mate = [...sim.bots.values()].filter((b) => !b.busy && !b.asking && !b.errands.length && !['leaving', 'toilet'].includes(b.act) && !sim.next(b.id)).sort((a, b) => far(a, this) - far(b, this))[0];
    if (!other || this.taken(other) || !mate) { this.tell('Nobody has time for a game right now.'); return; }
    this.at(spot, { kind: 'tennis', mood: 'bat', prop: 'bat' });
    const step = { to: { spot: other }, label: 'Table tennis with you', say: 'You are on, boss!', mood: 'bat', prop: 'bat', secs: 600, onArrive: () => { if (this.game?.step === step) Object.assign(this.game, { ready: true, pause: sim.now + 1.5 }); }, lost: () => this.stop() };
    this.game = { mate: mate.id, step, spot, other, you: 0, them: 0, ready: false, pause: 0, at: 0, toYou: true, secs: 1.3, late: false };
    sim.errand(mate.id, step);
  }

  endGame() {
    if (!this.game) return;
    const mate = this.sim.bots.get(this.game.mate);
    const i = mate?.errands.indexOf(this.game.step) ?? -1;
    if (i >= 0) mate.errands.splice(i, 1);
    if (mate?.step === this.game.step) Object.assign(mate, { step: null, act: 'desk', spot: null, path: [] });
    this.game = null;
  }

  /** The ball goes from one end to the other, at: 0 to 1. */
  rally(dt) {
    const g = this.game;
    const mate = this.sim.bots.get(g.mate);
    if (!mate?.errands.includes(g.step)) { this.stop(); return; }
    if (!g.ready || this.sim.now < g.pause) return;
    g.at += dt / g.secs;
    if (g.toYou && g.at > 1.18) this.point('them');
    else if (!g.toYou && g.at >= 1) {
      if (this.sim.rng() < 0.12 + (1.3 - g.secs) * 0.35) this.point('you'); // fast balls are harder for them too
      else Object.assign(g, { toYou: true, at: 0, late: false });
    }
  }

  /** You hit the ball when it is near you. Too early counts as a miss, so wild swinging does not help. */
  swing() {
    const g = this.game;
    if (!g.ready || !g.toYou || g.late || this.sim.now < g.pause) return null;
    if (g.at < 0.74) { g.late = true; this.tell('Too early.'); } else Object.assign(g, { toYou: false, at: 0, secs: Math.max(0.6, g.secs * 0.94) });
    return null;
  }

  point(who) {
    const g = this.game;
    const mate = this.sim.bots.get(g.mate);
    g[who]++;
    if (g[who] < WINS) {
      Object.assign(g, { at: 0, toYou: who === 'them', secs: 1.3, late: false, pause: this.sim.now + 1.2 });
      this.sim.say(mate, who === 'you' ? any(['Nice shot, boss!', 'I had no chance.', 'Oof.'], this.sim.rng) : any(['Ha, mine!', 'Point for me.', 'Sorry, boss.'], this.sim.rng), 2);
      return;
    }
    this.sim.say(mate, who === 'you' ? 'Well played, boss!' : 'Good game, boss!', 4);
    this.tell(who === 'you' ? `You won ${g.you} to ${g.them}.` : `You lost ${g.you} to ${g.them}.`);
    this.stop();
  }

  /** Where the ball is, for drawing it. Null while nobody plays. */
  get ball() {
    const g = this.game;
    if (!g?.ready) return null;
    const [a, b] = g.toYou ? [g.other, g.spot] : [g.spot, g.other];
    const k = this.sim.now < g.pause ? 0 : g.at;
    return { x: a.x + (b.x - a.x) * (0.1 + k * 0.8), y: 0.77 + Math.abs(Math.cos((k * Math.PI) / 1.4)) * 0.32, z: a.z + Math.sin(g.you * 2 + g.them * 3 + (g.toYou ? 0 : 2)) * 0.3 * Math.sin(Math.min(1, k) * Math.PI) };
  }

  /** How the figure is drawn, see Figure.animate. */
  get pose() {
    const d = this.doing;
    const mine = this.hand ? { food: this.hand } : {};
    if (this.y > 0) return { mood: 'jump', ...mine };
    if (this.moving) return { mood: 'walk', ...mine };
    if (d?.kind === 'home') return { mood: this.sim.served.get('boss') ? 'eat' : 'sit', food: this.sim.served.get('boss') ?? null, place: 'boss' };
    if (d?.place) return { mood: d.mood, food: d.food, place: d.place };
    const seated = d?.spot?.sit;
    if (this.chew) return { mood: seated ? 'eat' : this.hand.every(isDrink) ? 'drink' : 'bite', ...mine };
    if (!d) return { mood: 'stand', ...mine };
    return { mood: d.mood, prop: d.prop ?? null, ...(d.prop || ['wash', 'play', 'dance'].includes(d.mood) ? {} : mine) };
  }
}
