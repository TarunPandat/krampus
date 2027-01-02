// How everyone in the office lives: breaks, work, errands and talking to each other, on whatever floor plan the boss drew.
// No DOM and no three.js here, so node --test can run it.

const BREAKS = {
  lunch: { need: 'food', going: 'Off to lunch', now: 'On lunch break', secs: [20, 32], every: 260 },
  coffee: { need: 'coffee', going: 'Getting a coffee', now: 'On coffee break', secs: [9, 15], every: 170 },
  toilet: { need: 'bladder', going: 'Going to the toilet', now: 'On the toilet', secs: [10, 16], every: 210 },
  rest: { need: 'energy', going: 'Off for a rest', now: 'Having a rest', secs: [16, 28], every: 340 },
  chat: { need: 'company', going: 'Off for a chat', now: 'Chatting', secs: [12, 20], every: 150 },
};
const SMALL_TALK = [
  'Did you see the new coffee machine?', 'I need a second coffee.', 'I dreamt about spreadsheets again.',
  'Who took the good stapler?', 'Nice work on that last one.', 'Is it Friday yet?',
  'I walked to work this morning.', 'The boss looks happy today.', 'We should get a plant for our room.',
  'Lunch later?', 'I tried turning it off and on again.', 'Ha! Good one.', 'My inbox is finally empty.',
];
const SPEED = 1.9;
const HURRY = 1.8; // times faster when someone is waiting for them
const KEEP_FOR = { errand: ['errand', 'sink'], boss: ['boss', 'errand', 'sink'], work: ['desk', 'boss', 'collect', 'errand', 'sink'] };

export class Sim {
  /**
   * layout comes from buildLayout. next(id) is asked whenever a robot is free to choose. It returns what the boss wants:
   *   { kind: 'boss' }                            come to the office
   *   { kind: 'work', task, collectFrom: id? }    do a task, first collecting a colleague's work
   *   null                                        nothing, so live your life
   * startWork(id, task) is called once they are actually sitting at their desk.
   * gossip(id, mateId) may return something real to say during a chat.
   */
  constructor({ layout, next = () => null, startWork = () => {}, onLeft = () => {}, gossip = () => null, rng = Math.random }) {
    Object.assign(this, { layout, next, startWork, onLeft, gossip, rng, now: 0, bots: new Map(), served: new Map(), eaten: [] }); // served: who ('boss' or an id) -> the food in front of them
  }

  between([a, b]) { return a + (b - a) * this.rng(); }

  /** Leads get a cabin when there is one. Everyone else gets one only when nothing else is left. */
  freeDesk(dept, lead) {
    const taken = new Set([...this.bots.values()].map((b) => b.desk?.id));
    return this.layout.desks(dept).filter((s) => !taken.has(s.id)).sort((a, b) => (lead ? 1 : -1) * (!!b.cabin - !!a.cabin))[0];
  }

  /** Returns false when the department has no desk left. Runners take tea round the office when free. */
  add(id, { dept, lead = false, atDesk = false, runner = false }) {
    const desk = this.freeDesk(dept, lead);
    if (!desk) return false;
    const at = atDesk ? desk : this.layout.entrance;
    const bot = {
      id, dept, lead, desk, x: at.x, z: at.z, ry: at.ry, path: [], spot: atDesk ? desk : null,
      act: 'desk', until: this.between([3, 14]), walked: 0, side: 0, busy: false, asking: false, attending: false,
      runner, hurry: false, cups: 0, collecting: null, collected: null, partner: null, say: '', sayUntil: 0,
      errands: [], step: null,
      needs: Object.fromEntries(Object.values(BREAKS).map((b) => [b.need, this.rng() * 0.95])),
      pace: 0.88 + this.rng() * 0.24,
    };
    this.bots.set(id, bot);
    if (!atDesk) this.go(bot, 'desk', desk);
    return true;
  }

  /** Gives someone a desk in another department. They walk there. False when it is full. */
  move(id, { dept, lead, runner }) {
    const bot = this.bots.get(id);
    const old = bot.desk;
    bot.desk = null;
    const desk = this.freeDesk(dept, lead);
    bot.desk = desk ?? old;
    if (!desk) return false;
    Object.assign(bot, { dept, lead, runner });
    if (desk.id !== old?.id && bot.act === 'desk') Object.assign(bot, { spot: null, path: [] });
    return true;
  }

  /** The boss redesigned the office. Everyone is at their (new) desk when the dust settles. */
  setLayout(layout) {
    this.layout = layout;
    const everyone = [...this.bots.values()].filter((b) => b.act !== 'leaving' || !this.bots.delete(b.id));
    everyone.forEach((b) => (b.desk = null));
    for (const bot of everyone.sort((a, b) => b.lead - a.lead)) {
      const desk = this.freeDesk(bot.dept, bot.lead);
      if (!desk) { this.bots.delete(bot.id); continue; } // deskProblems keeps this from happening
      Object.assign(bot, { desk, spot: desk, x: desk.x, z: desk.z, ry: desk.ry, path: [], act: 'desk', step: null, cups: 0, until: this.now + this.between([4, 14]) });
    }
    this.boss?.moveIn();
  }

  /** The robot walks out of the front door, then onLeft(id) fires. */
  remove(id) {
    const bot = this.bots.get(id);
    if (!bot) return;
    Object.assign(bot, { busy: false, asking: false, act: 'leaving', spot: null, errands: [], step: null, path: this.layout.findPath(bot, this.layout.entrance) });
    if (!bot.path.length) bot.path = [this.layout.entrance];
  }

  say(bot, text, secs = 4) { bot.say = text; bot.sayUntil = this.now + secs; }

  /**
   * Sends someone somewhere, even in the middle of work: their thinking carries on while they walk.
   * Each step: { to, label, say?, secs?, prop?, mood?, moves?, together?, onArrive?, wait?, lost? }
   * to is { person: id } | { room: id } | { boss: true } | { kind: 'coffee' } | { spot } | { here: true }, a free place close by.
   * wait() keeps them there while true, up to 45 seconds. lost() is called when there is no way to get there.
   */
  errand(id, ...steps) { this.bots.get(id)?.errands.push(...steps); }

  free(kind) {
    const taken = new Set([...this.bots.values()].map((b) => b.spot?.id).concat(this.boss?.doing?.spot?.id));
    return this.layout.spots.filter((s) => s.kind === kind && !taken.has(s.id));
  }

  go(bot, act, spot) {
    bot.act = act;
    bot.spot = spot;
    bot.until = Infinity;
    bot.path = this.layout.findPath(bot, spot);
    if (!bot.path.length) bot.path = [{ x: spot.x, z: spot.z }];
  }

  atDesk(bot) { return bot.spot === bot.desk && !bot.path.length; }

  toDesk(bot) {
    if (bot.spot !== bot.desk) this.go(bot, 'desk', bot.desk);
    bot.act = 'desk';
  }

  /** Where to stand for an errand. */
  reach(to, bot) {
    const { layout } = this;
    const others = [...this.bots.values()].filter((b) => b !== bot);
    const beside = (p) => {
      const at = layout.near(p, others);
      const inside = at && layout.rooms.find((r) => at.x > r.x && at.x < r.x + r.w && at.z > r.z && at.z < r.z + r.d);
      return at && { ...at, place: inside?.title ?? 'Corridor' };
    };
    if (to.boss) return (this.boss?.out ? beside(this.boss) : this.free('boss')[0]) ?? beside(layout.entrance);
    if (to.spot) return to.spot;
    if (to.kind) return this.free(to.kind)[0];
    if (to.here) return beside(bot);
    if (to.room) {
      const room = layout.rooms.find((r) => r.id === to.room);
      const visits = this.free('visit').filter((s) => s.room === to.room);
      return visits.find((s) => others.some((o) => o.desk.id === s.desk && this.atDesk(o))) ?? visits[0] ?? (room && beside({ x: room.x + room.w / 2, z: room.z + room.d / 2 }));
    }
    const mate = this.bots.get(to.person);
    if (!mate) return null;
    return (this.atDesk(mate) && this.free('visit').find((s) => s.desk === mate.desk.id)) || beside(mate);
  }

  arrive(bot) {
    bot.ry = bot.spot?.ry ?? bot.ry;
    if (bot.act === 'leaving') { this.bots.delete(bot.id); this.onLeft(bot.id); return; }
    if (bot.act === 'desk') bot.until = this.now + this.between([6, 18]);
    else if (bot.act === 'sink' || bot.act === 'tray') bot.until = this.now + 3;
    else if (bot.act === 'collect') bot.until = this.now + 2.5;
    else if (bot.act === 'errand') {
      bot.until = this.now + (bot.step.secs ?? 4);
      if (bot.step.say) this.say(bot, bot.step.say, Math.max(3, bot.step.secs ?? 4));
      bot.step.onArrive?.();
    } else if (bot.act === 'deliver') {
      bot.until = this.now + 2.5;
      const mate = this.bots.get(bot.partner);
      this.say(bot, 'Tea for you!', 2.5);
      if (mate && this.atDesk(mate)) {
        mate.needs.coffee = 0;
        if (!mate.say) this.say(mate, 'Thank you!', 3);
      }
    } else if (bot.act === 'chat') {
      const other = this.bots.get(bot.partner);
      if (other?.act === 'chat' && !other.path.length) bot.until = other.until = this.now + this.between(BREAKS.chat.secs);
      else bot.until = this.now + 25; // give a colleague who never shows up a while, then leave
    } else if (BREAKS[bot.act]) bot.until = this.now + this.between(BREAKS[bot.act].secs);
  }

  /** Runner: take the next cup to a colleague who is sitting at their desk. */
  deliver(bot) {
    const open = this.free('visit');
    const doors = [...this.bots.values()]
      .filter((o) => o !== bot && o.id !== bot.partner && this.atDesk(o))
      .map((o) => ({ o, at: open.find((s) => s.desk === o.desk.id) }))
      .filter((d) => d.at);
    if (!bot.cups || !doors.length) return false;
    const { o, at } = doors[Math.floor(this.rng() * doors.length)];
    bot.cups--;
    bot.partner = o.id;
    this.go(bot, 'deliver', at);
    return true;
  }

  startBreak(bot) {
    if (bot.runner && this.rng() < 0.7) {
      const counter = this.free('coffee')[0];
      if (counter) { this.go(bot, 'tray', counter); return true; }
    }
    // Somebody always minds the office: at most two in five are away at a time.
    const away = [...this.bots.values()].filter((o) => BREAKS[o.act]).length;
    if (away && away >= this.bots.size * 0.4) return false;
    const wants = Object.entries(BREAKS)
      .filter(([, b]) => bot.needs[b.need] > 0.72)
      .sort(([, a], [, b]) => bot.needs[b.need] - bot.needs[a.need]);
    for (const [act, b] of wants) {
      const spots = this.free(act);
      if (act === 'chat') {
        const pairs = spots.filter((s) => spots.some((o) => o !== s && o.pair === s.pair));
        const mate = [...this.bots.values()].find(
          (o) => o !== bot && this.atDesk(o) && o.act === 'desk' && !o.busy && !o.attending && !o.errands.length && !this.next(o.id),
        );
        if (!pairs.length || !mate) continue;
        const { pair } = pairs[Math.floor(this.rng() * pairs.length)];
        const [a, c] = pairs.filter((s) => s.pair === pair);
        bot.partner = mate.id;
        mate.partner = bot.id;
        mate.needs.company = 0;
        this.go(bot, 'chat', a);
        this.go(mate, 'chat', c);
      } else {
        if (!spots.length) continue;
        this.go(bot, act, spots[Math.floor(this.rng() * spots.length)]);
      }
      bot.needs[b.need] = 0;
      return true;
    }
    return false;
  }

  /** True while they should finish what they are in the middle of. Shortens it when somebody is waiting. */
  wrappingUp(bot, waiting) {
    if (['desk', 'boss'].includes(bot.act)) return false;
    if (this.now < bot.until) {
      if (waiting) bot.until = Math.min(bot.until, this.now + 2.5); // wrap up, do not vanish
      return true;
    }
    if (bot.act !== 'toilet') return false;
    const sink = this.free('sink')[0];
    if (sink) this.go(bot, 'sink', sink);
    return !!sink;
  }

  doErrand(bot) {
    if (bot.act === 'errand') {
      if (this.now < bot.until || (bot.step.wait?.() && this.now < bot.until + 45)) return;
      bot.errands.shift();
      Object.assign(bot, { step: null, act: 'desk', spot: null });
      return;
    }
    if (this.wrappingUp(bot, true)) return;
    const step = bot.errands[0];
    const at = this.reach(step.to, bot);
    if (!at) { bot.errands.shift(); step.lost?.(); return; }
    bot.step = step;
    this.go(bot, 'errand', at);
  }

  decide(bot) {
    const order = this.next(bot.id);
    if (this.wrappingUp(bot, !!order)) return;
    if (bot.act === 'collect') bot.collected = bot.collecting;
    if (bot.act === 'tray') bot.cups = 3;
    if (!order && bot.cups && this.deliver(bot)) return;
    bot.cups = 0;

    if (order?.kind === 'boss') {
      if (bot.act === 'boss') return;
      const place = this.boss?.out ? this.reach({ boss: true }, bot) : this.free('boss')[0];
      if (place) return this.go(bot, 'boss', place);
    }
    if (order?.kind === 'work') {
      const giver = this.bots.get(order.collectFrom);
      if (giver && giver !== bot && bot.collected !== order.task) {
        const at = this.layout.spots.find((s) => s.kind === 'visit' && s.desk === giver.desk.id);
        if (at) {
          bot.collecting = order.task;
          bot.partner = giver.id;
          return this.go(bot, 'collect', at);
        }
      }
      if (!this.atDesk(bot)) return this.toDesk(bot);
      bot.busy = true;
      bot.collecting = null;
      return this.startWork(bot.id, order.task);
    }
    if (!this.atDesk(bot)) return this.toDesk(bot);
    const visited = [...this.bots.values()].some((o) => o.errands[0]?.to.person === bot.id);
    if (this.now >= bot.until && !bot.attending && !visited && !this.startBreak(bot)) bot.until = this.now + this.between([5, 12]);
  }

  /** Call when a task ends, whatever the outcome. */
  finish(id, line) {
    const bot = this.bots.get(id);
    if (!bot) return;
    bot.busy = bot.asking = false;
    if (bot.act === 'desk') bot.until = this.now + this.between([4, 9]);
    if (line) this.say(bot, line);
  }

  tick(dt) {
    this.now += dt;
    while (this.eaten[0]?.at < this.now) {
      const { to, foods } = this.eaten.shift();
      const left = this.served.get(to)?.filter((f) => !foods.includes(f));
      if (left?.length) this.served.set(to, left); else this.served.delete(to);
    }
    for (const bot of [...this.bots.values()]) {
      for (const b of Object.values(BREAKS)) bot.needs[b.need] = Math.min(1, bot.needs[b.need] + dt / b.every);
      if (bot.say && this.now > bot.sayUntil) bot.say = '';
      if (bot.path.length && bot.act !== 'leaving') {
        const order = bot.errands.length ? 'errand' : bot.busy ? 'work' : this.next(bot.id)?.kind;
        bot.hurry = !!order;
        // Turn round if something more important came up on the way.
        if (order && !KEEP_FOR[order].includes(bot.act)) Object.assign(bot, { act: 'desk', spot: null, path: [], cups: 0 });
      }
      if (bot.path.length) this.walk(bot, dt);
      else if (bot.errands.length) this.doErrand(bot);
      else if (bot.busy) this.toDesk(bot);
      else this.decide(bot);
      if (bot.act === 'chat' && !bot.path.length && !bot.say) {
        const mate = this.bots.get(bot.partner);
        if (mate?.act === 'chat' && !mate.path.length && !mate.say && this.rng() < dt * 0.6) {
          this.say(bot, (this.rng() < 0.6 && this.gossip(bot.id, mate.id)) || SMALL_TALK[Math.floor(this.rng() * SMALL_TALK.length)], 3.5);
        }
      }
    }
    this.boss?.tick(dt);
  }

  walk(bot, dt) {
    const target = bot.path[0];
    const dx = target.x - bot.x;
    const dz = target.z - bot.z;
    const dist = Math.hypot(dx, dz);
    const step = SPEED * bot.pace * (bot.hurry ? HURRY : 1) * dt;
    if (dist > 0.01) {
      const want = Math.atan2(dx, dz);
      const turn = Math.atan2(Math.sin(want - bot.ry), Math.cos(want - bot.ry));
      bot.ry += turn * Math.min(1, dt * 10);
    }
    // Keep to the right when someone is coming the other way.
    const passing = [...this.bots.values()].some(
      (o) => o !== bot && o.path.length && Math.hypot(o.x - bot.x, o.z - bot.z) < 1.4 && Math.cos(o.ry - bot.ry) < 0,
    );
    bot.side += ((passing ? 0.3 : 0) - bot.side) * Math.min(1, dt * 5);
    bot.walked += Math.min(step, dist);
    if (dist <= step) {
      bot.x = target.x;
      bot.z = target.z;
      bot.path.shift();
      if (!bot.path.length) this.arrive(bot);
    } else {
      bot.x += (dx / dist) * step;
      bot.z += (dz / dist) * step;
    }
  }

  /** Puts food in front of somebody, or of the boss. It is eaten after a while. */
  serve(to, foods) {
    if (to === 'boss' && this.boss?.out) { Object.assign(this.boss, { hand: foods, chew: 0 }); return; } // you are up and about: into your hands
    const old = this.served.get(to) ?? [];
    const all = [...old, ...foods].slice(-4);
    this.served.set(to, all);
    this.eaten.push({ at: this.now + 150, to, foods });
  }

  /** What to tell the boss: { doing, place }. nameOf turns an id into a name. */
  status(id, nameOf = String) {
    const bot = this.bots.get(id);
    if (!bot) return { doing: 'Not in yet', place: '' };
    const walking = bot.path.length > 0;
    const place = walking ? 'Walking' : bot.spot === bot.desk ? 'At their desk' : bot.spot?.place ?? '';
    if (bot.act === 'leaving') return { doing: 'Leaving the office', place };
    if (bot.asking) return { doing: 'Has a question for you', place };
    if (bot.act === 'errand') return { doing: bot.step.label, place };
    if (bot.busy) return { doing: walking ? 'Heading back to their desk' : 'Working', place };
    const visiting = walking ? place : `${nameOf(bot.partner)}'s desk`;
    if (bot.act === 'boss' && this.boss?.out) return { doing: walking ? 'Coming to you' : 'With you', place };
    if (bot.act === 'boss') return { doing: walking ? 'Coming to your office' : 'In your office', place };
    if (bot.act === 'collect') return { doing: `Collecting work from ${nameOf(bot.partner)}`, place: visiting };
    if (bot.act === 'sink') return { doing: 'Washing hands', place };
    if (bot.act === 'tray') return { doing: 'Making tea for everyone', place };
    if (bot.act === 'deliver') return { doing: `Taking tea to ${nameOf(bot.partner)}`, place: visiting };
    if (bot.act === 'chat' && bot.spot.game) return { doing: `Table tennis with ${nameOf(bot.partner)}`, place };
    if (bot.act === 'chat') return { doing: walking ? BREAKS.chat.going : `Chatting with ${nameOf(bot.partner)}`, place };
    const b = BREAKS[bot.act];
    if (b) return { doing: walking ? b.going : b.now, place };
    return walking ? { doing: 'Heading to their desk', place } : { doing: 'Free', place };
  }
}
