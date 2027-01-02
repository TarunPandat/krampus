import test from 'node:test';
import assert from 'node:assert/strict';
import { Boss } from '../app/boss.js';
import { Inbox } from '../app/arcade.js';
import { Sim } from '../app/sim.js';
import { buildLayout, fromTemplate, TEMPLATES } from '../app/plan.js';
import { foodNamed } from '../app/food.js';

const DEPTS = ['Management', 'Engineering', 'Design', 'Marketing', 'Accounts', 'HR'];
const seeded = (s = 7) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const office = (template = 'hq', people = 0) => {
  const sim = new Sim({ layout: buildLayout(fromTemplate(template, DEPTS)), rng: seeded() });
  for (let i = 0; i < people; i++) sim.add(`p${i}`, { dept: DEPTS[i % DEPTS.length], atDesk: true });
  return { sim, you: new Boss(sim) };
};
const run = (sim, secs, each) => { for (let t = 0; t < secs; t += 0.05) { sim.tick(0.05); each?.(); } };
/** Stands next to a thing and looks at it, like somebody who walked there. */
const goTo = (sim, you, thing, near = thing) => {
  if (you.doing) you.stop();
  const at = sim.layout.near(near);
  Object.assign(you, { x: at.x, z: at.z, yaw: Math.atan2(thing.x - at.x, thing.z - at.z) });
  sim.tick(0.001);
  return you.front;
};

test('you can go everywhere on foot, and never through a wall or a table', () => {
  for (const name of Object.keys(TEMPLATES)) {
    const { sim, you } = office(name);
    const free = () => you.solids.every((b) => you.x <= b.x0 - 0.1 || you.x >= b.x1 + 0.1 || you.z <= b.z0 - 0.1 || you.z >= b.z1 + 0.1);
    const turn = seeded(name.length);
    you.want.ahead = 1;
    run(sim, 120, () => { // runs about like a child, for two minutes
      if (turn() < 0.06) Object.assign(you, { yaw: turn() * 6.28 });
      you.want.run = turn() < 0.5;
      const was = { x: you.x, z: you.z };
      sim.tick(0.05);
      assert.equal(you.sight(was, you), 1, `${name}: through a wall`);
      assert.ok(free(), `${name}: inside something at ${you.x}, ${you.z}`);
    });
  }
});

test('the keys go where you look, and standing in front of a wall does not move the legs', () => {
  const { sim, you } = office();
  assert.equal(you.out, false);
  you.yaw = 0;
  you.want.ahead = 1;
  run(sim, 0.2);
  assert.equal(you.out, true);
  const open = sim.layout.near(sim.layout.entrance);
  for (const [want, x, z] of [[{ ahead: 1 }, 1, 0], [{ ahead: -1 }, -1, 0], [{ aside: 1 }, 0, 1], [{ aside: -1 }, 0, -1]]) {
    Object.assign(you, { ...open, yaw: Math.PI / 2 }); // looking to the right of the plan, so your right hand is at its front
    you.still();
    Object.assign(you.want, want);
    sim.tick(0.05);
    assert.ok((you.x - open.x) * x + (you.z - open.z) * z > 0.1, JSON.stringify(want));
  }
  you.still();
  Object.assign(you, { x: 0.5, z: 9.6, yaw: -Math.PI / 2 });
  you.want.ahead = 1;
  run(sim, 1);
  const { walked } = you;
  run(sim, 1);
  assert.ok(you.walked - walked < 0.01);
});

test('everything in the office can be used', () => {
  const { sim, you } = office();
  const used = new Set();
  for (const thing of you.things) {
    const front = goTo(sim, you, thing);
    if (front?.key !== thing.key) continue; // something else is closer from there
    used.add(thing.label);
    you.use();
    assert.ok(you.doing || you.menu || you.note, thing.label);
    sim.tick(0.05);
    assert.ok(you.pose.mood);
    you.want.ahead = 1;
    sim.tick(0.05);
    you.still();
    assert.ok(!you.doing && !you.menu, `${thing.label} does not let go`);
  }
  assert.deepEqual(new Set(you.things.map((t) => t.label)), used);
});

test('a coffee from the machine, a burger from the fridge, lunch at the table', () => {
  const { sim, you } = office();
  const thing = (label) => you.things.find((t) => t.label === label);
  goTo(sim, you, thing('Make a hot drink'));
  you.use();
  you.pick(1);
  assert.deepEqual([you.hand.map((f) => f.name), you.menu], [['coffee'], null]);
  run(sim, 1);
  you.have();
  assert.equal(you.pose.mood, 'drink');
  run(sim, 7);
  assert.equal(you.hand, null);

  goTo(sim, you, thing('Open the fridge'));
  you.use();
  you.pick(99);
  assert.ok(you.menu, 'a key that is not on the list does nothing');
  you.pick(4);
  assert.equal(you.hand[0].name, 'burger');
  run(sim, 1);
  goTo(sim, you, thing('Sit down and eat'));
  you.use();
  assert.deepEqual([you.pose.mood, you.pose.food[0].name, you.pose.place, you.hand], ['eat', 'burger', 'lunch', null]);
  assert.ok(!sim.free('lunch').includes(you.doing.spot), 'nobody else takes the chair');
  run(sim, 15);
  assert.equal(you.pose.mood, 'sit');
  you.use();
  assert.equal(you.doing, null);
});

test('colleagues find you, bring things into your hands, and take what you give', () => {
  const { sim, you } = office('hq', 4);
  goTo(sim, you, sim.layout.rooms.find((r) => r.type === 'cafe').label);
  sim.errand('p1', { to: { boss: true }, label: 'Bringing you tea', secs: 3, onArrive: () => sim.serve('boss', [foodNamed('tea')]) });
  run(sim, 60);
  assert.equal(you.hand[0].name, 'tea');
  const mate = sim.bots.get('p2');
  Object.assign(mate, { x: you.x + 1, z: you.z, path: [], act: 'desk', until: Infinity });
  you.yaw = Math.PI / 2;
  sim.boss.tick(0.001);
  assert.deepEqual(you.use(), { talk: 'p2' });
  you.give();
  assert.equal(you.hand, null);
  assert.equal(sim.served.get('p2')[0].name, 'tea');
  sim.setLayout(sim.layout);
  assert.equal(you.out, false, 'after moving house you are at your desk');
});

test('table tennis: a colleague comes, good timing wins, no timing loses', () => {
  for (const skill of [true, false]) {
    const { sim, you } = office('hq', 4);
    const table = you.things.find((t) => t.kind === 'tennis');
    goTo(sim, you, table);
    you.use();
    assert.ok(you.game, 'somebody has time');
    const { mate } = you.game;
    let end = null;
    for (let t = 0; t < 400 && you.game; t += 0.05) {
      const g = you.game;
      if (skill ? g.at > 0.9 : g.at > 0.2) you.use();
      if (you.ball) assert.ok(Math.abs(you.ball.x - (g.spot.x + g.other.x) / 2) < 2.2);
      sim.tick(0.05);
      end = [g.you, g.them];
    }
    assert.equal(Math.max(...end), 5);
    assert.equal(end[0] > end[1], skill);
    assert.ok(!sim.bots.get(mate).errands.length && !you.doing);
  }
});

test('without a room of your own you start at the front door', () => {
  const plan = fromTemplate('hq', DEPTS);
  plan.rooms = plan.rooms.filter((r) => r.type !== 'boss');
  const you = new Boss(new Sim({ layout: buildLayout(plan) }));
  assert.equal(you.out, true);
  assert.equal(you.inside, true);
});

test('the arcade game: what you catch counts, three misses end it', () => {
  const game = new Inbox(seeded());
  for (let i = 0; i < 4000 && !game.over; i++) { const next = game.falling.filter((f) => f.kind !== 'meeting').sort((a, b) => b.y - a.y)[0]; game.step(0.03, next ? Math.sign(next.x - game.x) : 0); }
  assert.ok(game.score > 10, `only ${game.score}`);
  const idle = new Inbox(seeded());
  for (let i = 0; i < 4000 && !idle.over; i++) idle.step(0.03, 0);
  assert.ok(idle.over && idle.score < game.score);
  idle.step(0.03, 0);
  idle.start();
  assert.deepEqual([idle.score, idle.over, idle.lives], [0, false, 3]);
});
