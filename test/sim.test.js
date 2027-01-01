import test from 'node:test';
import { FOODS, foodNamed } from '../app/food.js';
import { COMMANDS, commandNamed, matching, split } from '../app/commands.js';
import { ARMS, BODY, moveAt, strike, tidyMoves } from '../app/moves.js';
import { reason, spare, workload } from '../app/staffing.js';
import assert from 'node:assert/strict';
import { Sim } from '../app/sim.js';
import { buildLayout, deskProblems, fromTemplate, TEMPLATES, withRoom } from '../app/plan.js';
import { verdict } from '../app/roles.js';

const DEPTS = ['Management', 'Engineering', 'Design', 'Marketing', 'Accounts', 'HR'];
const seeded = (s = 7) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const run = (sim, secs, each) => { for (let t = 0; t < secs; t += 0.05) { sim.tick(0.05); each?.(); } };
const hq = () => buildLayout(fromTemplate('hq', DEPTS));

function walkable(layout, name) {
  const crosses = (p, q, w) => {
    const vertical = w.x0 === w.x1;
    const [a, b] = vertical ? [p.x - w.x0, q.x - w.x0] : [p.z - w.z0, q.z - w.z0];
    if (a * b >= 0) return false;
    const t = a / (a - b);
    const at = vertical ? p.z + (q.z - p.z) * t : p.x + (q.x - p.x) * t;
    return vertical ? at > w.z0 && at < w.z1 : at > w.x0 && at < w.x1;
  };
  for (const s of layout.spots) {
    const path = layout.findPath(layout.entrance, s);
    assert.ok(path.length, `${name}: no path to ${s.id}`);
    assert.deepEqual(path.at(-1), { x: s.x, z: s.z });
    [layout.entrance, ...path].reduce((p, q) => {
      for (const w of layout.walls) assert.ok(!crosses(p, q, w), `${name}: path to ${s.id} goes through a wall`);
      return q;
    });
  }
}

test('every template works: no problems, everything reachable, no path through a wall', () => {
  for (const name of Object.keys(TEMPLATES)) {
    const layout = buildLayout(fromTemplate(name, DEPTS));
    assert.deepEqual([layout.problems, layout.notes], [[], []], name);
    for (const kind of ['desk', 'visit', 'boss', 'coffee', 'lunch', 'toilet', 'sink', 'rest', 'chat']) assert.ok(layout.spots.some((s) => s.kind === kind), `${name} has no ${kind}`);
    assert.equal(new Set(layout.spots.map((s) => s.id)).size, layout.spots.length);
    assert.deepEqual(deskProblems(layout, DEPTS.flatMap((dept) => [{ dept }, { dept }])), [], name);
    walkable(layout, name);
  }
});

test('any room of any size, wherever its door is, is usable or explained', () => {
  const types = ['dept', 'cabin', 'boss', 'meeting', 'cafe', 'toilets', 'lounge'];
  const rng = seeded(11);
  let used = 0;
  for (let i = 0; i < 260; i++) {
    const type = types[i % types.length];
    const [w, d] = [3 + Math.floor(rng() * 22) / 2, 4 + Math.floor(rng() * 14) / 2];
    const [x, z] = [Math.floor(rng() * 6) / 2, Math.floor(rng() * 6) / 2];
    const doors = ['nesw'[Math.floor(rng() * 4)]];
    const layout = buildLayout({ w: 22, d: 18, entrance: { side: 's', at: 11 }, rooms: [{ id: 'a', type, x, z, w, d, doors, doorAt: rng(), dept: 'X' }], items: [] });
    walkable(layout, `${type} ${w}x${d} door ${doors}`);
    if (!layout.problems.length) { used++; assert.ok(layout.spots.some((s) => s.room === 'a')); }
  }
  assert.ok(used > 195, `only ${used} of 260 rooms were usable`);
});

test('mistakes in a drawing are explained', () => {
  const base = { w: 20, d: 16, entrance: { side: 's', at: 10 }, items: [] };
  const of = (...rooms) => buildLayout({ ...base, rooms: rooms.map((r, i) => ({ id: `r${i}`, type: 'dept', dept: `D${i}`, w: 6, d: 6, ...r })) }).problems.map((p) => p.text).join(' ');
  assert.equal(of({ x: 0, z: 0 }), '');
  assert.match(of({ x: 0, z: 0 }, { x: 5, z: 2 }), /D1 overlaps D0/);
  assert.match(of({ x: 16, z: 0 }), /sticks out/);
  assert.match(of({ x: 0, z: 0, w: 3 }), /too small/);
  assert.match(of({ x: 0, z: 0, w: 20, d: 6 }, { x: 0, z: 6, w: 20, d: 10 }), /Nobody can get into|front door is blocked/);
  const withPlants = buildLayout({ ...base, rooms: [{ id: 'a', type: 'dept', dept: 'A', x: 0, z: 0, w: 8, d: 7 }], items: [[1, 1], [8, 3], [4, 7.4], [14, 8]].map(([x, z]) => ({ kind: 'plant', x, z })) });
  assert.deepEqual([withPlants.furniture.filter((f) => f.kind === 'plant').length, withPlants.notes.slice(0, 2)], [2, ['One plant stands in a wall, so it is left out.', 'One plant stands in a doorway, so it is left out.']]);
  const small = buildLayout({ ...base, rooms: [{ id: 'a', type: 'dept', dept: 'A', x: 0, z: 0, w: 3.5, d: 4.5 }] });
  assert.match(deskProblems(small, [{ dept: 'A' }, { dept: 'A' }, { dept: 'B' }]).map((p) => p.text).join(' '), /A has 2 people but only 1 desk.*B has no desks/);
});

test('idle robots use the whole office and no two share a spot', () => {
  const sim = new Sim({ layout: hq(), rng: seeded() });
  for (let i = 0; i < 12; i++) assert.ok(sim.add(`b${i}`, { dept: DEPTS[i % 6], atDesk: true, runner: i === 0 }));
  const seen = new Set();
  run(sim, 700, () => {
    const used = [];
    for (const b of sim.bots.values()) {
      if (!b.path.length) seen.add(b.act);
      if (b.spot?.id) used.push(b.spot.id);
    }
    assert.equal(new Set(used).size, used.length, 'two robots on one spot');
  });
  for (const act of ['desk', 'lunch', 'coffee', 'toilet', 'sink', 'chat', 'rest', 'tray', 'deliver']) assert.ok(seen.has(act), `nobody did: ${act}`);
});

test('work starts only at the desk, after washing hands and collecting from a colleague', () => {
  let order = null;
  const started = [];
  const sim = new Sim({
    layout: hq(), rng: seeded(3),
    next: (id) => (id === 'a' ? order : null),
    startWork: (id, task) => started.push({ id, task, at: sim.atDesk(sim.bots.get(id)) }),
  });
  sim.add('a', { dept: 'Management', atDesk: true });
  sim.add('b', { dept: 'Marketing', atDesk: true });
  const a = sim.bots.get('a');
  sim.go(a, 'toilet', sim.free('toilet')[0]);
  while (a.path.length) sim.tick(0.05);
  order = { kind: 'work', task: 't1', collectFrom: 'b' };
  const seen = new Set();
  run(sim, 90, () => seen.add(a.act));
  assert.deepEqual(started, [{ id: 'a', task: 't1', at: true }]);
  assert.ok(seen.has('sink') && seen.has('collect'));
  assert.equal(sim.status('a').doing, 'Working');
});

test('someone on the way to a break turns round when work arrives', () => {
  let order = null;
  let started;
  const sim = new Sim({ layout: hq(), rng: seeded(3), next: () => order, startWork: () => (started = sim.now) });
  sim.add('a', { dept: 'Management', atDesk: true });
  sim.go(sim.bots.get('a'), 'lunch', sim.free('lunch')[0]);
  run(sim, 3);
  order = { kind: 'work', task: 't' };
  const from = sim.now;
  run(sim, 20);
  assert.ok(started - from < 6, `took ${started - from}s`);
});

test('errands happen even while busy, in order, then back to the desk', () => {
  const log = [];
  const sim = new Sim({ layout: hq(), rng: seeded(9), next: () => null });
  sim.add('a', { dept: 'Design', atDesk: true });
  sim.add('b', { dept: 'HR', atDesk: true });
  const a = sim.bots.get('a');
  a.busy = true;
  let thinking = true;
  sim.errand('a',
    { to: { kind: 'coffee' }, label: 'Making your coffee', secs: 2, onArrive: () => log.push(a.spot.kind) },
    { to: { boss: true }, label: 'Bringing your coffee', prop: 'mug', say: 'Here you are.', onArrive: () => log.push(a.spot.kind, a.say) },
    { to: { person: 'b' }, label: 'Asking b', wait: () => thinking, onArrive: () => { log.push(Math.hypot(a.x - sim.bots.get('b').x, a.z - sim.bots.get('b').z) < 2.5); } },
    { to: { person: 'gone' }, label: '', lost: () => log.push('lost') });
  run(sim, 60);
  assert.deepEqual(log, ['coffee', 'boss', 'Here you are.', true]);
  assert.equal(sim.status('a').doing, 'Asking b');
  thinking = false;
  run(sim, 30);
  assert.equal(log.at(-1), 'lost');
  assert.ok(sim.atDesk(a) && a.busy);
});

test('a full department refuses, a called robot comes, a leaving robot leaves, leads get the cabin', () => {
  const left = [];
  const sim = new Sim({ layout: hq(), rng: seeded(5), next: (id) => (id === 'x0' ? { kind: 'boss' } : null), onLeft: (id) => left.push(id) });
  const desks = sim.layout.desks('Management').length;
  for (let i = 0; i < desks; i++) assert.ok(sim.add(`x${i}`, { dept: 'Management', lead: i === 1 }));
  assert.ok(sim.bots.get('x1').desk.cabin);
  assert.equal(sim.add('extra', { dept: 'Management' }), false);
  run(sim, 60);
  assert.equal(sim.status('x0').doing, 'In your office');
  sim.remove('x1');
  run(sim, 60);
  assert.deepEqual(left, ['x1']);
  assert.ok(sim.add('extra', { dept: 'Management' }));
});

test('a redesign seats everyone again and work goes on', () => {
  const sim = new Sim({ layout: hq(), rng: seeded(5) });
  DEPTS.forEach((dept, i) => sim.add(`x${i}`, { dept }));
  run(sim, 10);
  sim.bots.get('x2').busy = true;
  sim.setLayout(buildLayout(fromTemplate('compact', DEPTS)));
  assert.equal(sim.bots.size, 6);
  for (const b of sim.bots.values()) assert.ok(sim.atDesk(b) && b.desk.dept === b.dept);
  assert.ok(sim.bots.get('x2').busy);
  run(sim, 100);
});

test('the first team wears hair and skin the edit form offers', async () => {
  const [{ FIRST_TEAM }, { HAIR, SKINS }] = await Promise.all([import('../app/roles.js'), import('../app/human.js')]);
  for (const p of FIRST_TEAM) assert.ok(HAIR[p.hair] && SKINS[p.skin], p.name);
});

test('the building grows when a department needs more desks, and nobody loses theirs', () => {
  for (const name of Object.keys(TEMPLATES)) {
    let plan = fromTemplate(name, ['Management', 'HR']);
    for (let i = 0; i < 2; i++) {
      const before = buildLayout(plan);
      const bigger = withRoom(plan, 'HR');
      const after = buildLayout(bigger);
      assert.deepEqual(after.problems, [], name);
      assert.ok(after.desks('HR').length > before.desks('HR').length, name);
      assert.deepEqual(before.desks('Management').map((d) => d.id), after.desks('Management').map((d) => d.id), name);
      plan = bigger;
    }
  }
});

test('only a clear yes allows something critical', () => {
  for (const s of ['yes', 'Yes please', 'ok!', 'go ahead', 'Yes, go ahead.']) assert.equal(verdict(s), true, s);
  for (const s of ['no', "don't", 'No, save it as a draft', 'Stop']) assert.equal(verdict(s), false, s);
  for (const s of ['What are you working on, and why?', 'ok?', 'yes but use the other card', 'not sure', 'nobody told me', '']) assert.equal(verdict(s), null, s);
});

test('food looks like what was asked for, and made-up food is kept within bounds', () => {
  const kind = (text) => FOODS.find((f) => f.words.test(text))?.name;
  assert.deepEqual(['a big cheeseburger', 'cup of coffee', 'orange juice', 'chicken curry', 'paneer pizza', 'watermelon', 'hot chocolate', 'masala dosa', 'steamed rice', 'the price'].map(kind), ['burger', 'coffee', 'juice', 'curry', 'pizza', 'watermelon', 'hot chocolate', 'dosa', 'rice', undefined]);
  for (const f of FOODS) for (const p of f.parts) assert.ok([p.w, p.h, p.d, p.x, p.y, p.z, p.tilt].every(Number.isFinite), f.name);
  const odd = foodNamed('fondue', { on: 'bowl', fill: '#ffcc00', parts: [{ shape: 'ball', color: '#aa0000', w: 900, h: 2, d: NaN, x: 0, y: 0, z: 0 }, { shape: 'bomb', color: 'red' }] });
  assert.deepEqual(odd.parts, [{ shape: 'ball', color: '#aa0000', w: 28, h: 2, d: 28, x: 0, y: 0, z: 0, tilt: 0 }]);
  assert.equal(foodNamed('fondue').on, 'plate'); // nobody said how it looks, so it comes under a lid
});

test('food stands in front of whoever it was brought to, until it is eaten', () => {
  const { sim } = { sim: new Sim({ layout: null }) };
  sim.serve('boss', ['burger', 'cola']);
  sim.tick(100);
  sim.serve('boss', ['cake']);
  sim.tick(60);
  assert.deepEqual(sim.served.get('boss'), ['cake']);
  sim.tick(100);
  assert.equal(sim.served.has('boss'), false);
});

test('any routine can be danced', () => {
  const moves = tidyMoves([...ARMS.flatMap((arms, i) => [{ arms, body: BODY[i % BODY.length], beats: 3 }]), { arms: 'teleport', body: 'stand', beats: 2 }]);
  assert.equal(moves.length, ARMS.length);
  for (let beat = 0; beat < 80; beat += 0.13) {
    const pose = { aL: 0, aR: 0, zL: 0, zR: 0, eL: 0, eR: 0, lL: 0, lR: 0, kL: 0, kR: 0, hx: 0, hy: 0, y: 0.6, lean: 0, tilt: 0, turn: 0 };
    strike(pose, moveAt(moves, beat));
    assert.ok(Object.values(pose).every(Number.isFinite));
  }
  assert.deepEqual(tidyMoves('nonsense'), []);
});

test('the team is looked at when somebody has too much to do, or nothing', () => {
  const now = 1e12;
  const hour = 3600_000;
  const team = ['Lena', 'Omar', 'Mei', 'Raju'].map((id) => ({ id, name: id, since: now - 100 * hour }));
  const t = (to, status, ended) => ({ to, status, title: 'x', at: now - 90 * hour, ended });
  const ready = (x) => x.status === 'waiting';
  const keep = (a) => a.id === 'Lena';
  const look = (tasks, last, openings = 5) => { const loads = workload(team, tasks, ready, now); return [reason(loads, tasks, { keep, openings, last, now }), spare(loads, keep).map((a) => a.id)]; };
  const busy = [t('Omar', 'working'), t('Omar', 'waiting'), t('Omar', 'waiting'), t('Mei', 'done', now - hour)];
  assert.deepEqual(look(busy), ['crowded', ['Raju']]);
  assert.deepEqual(look(busy, { crowded: now - 60_000, spare: now - hour }), [null, ['Raju']]); // not again right away
  assert.deepEqual(look([t('Mei', 'done', now - hour)]), ['spare', ['Omar', 'Raju']]);
  assert.equal(look([t('Mei', 'done', now - 30 * hour)])[0], null); // everybody rests, so nobody is idle
  team[3].keep = true;
  assert.deepEqual(look([t('Mei', 'done', now - hour)])[1], ['Omar']);
});

test('a slash lists every command and skill, and typing finds them', () => {
  const skills = Array.from({ length: 400 }, (_, i) => ({ name: `shop:skill-${i}`, words: 'x', skill: true }));
  const all = [...COMMANDS, ...skills];
  assert.deepEqual(matching(all, ''), all);
  assert.equal(matching(all, 'mod')[0].name, 'model');
  assert.equal(matching(all, 'skill-399')[0].name, 'shop:skill-399');
  assert.equal(commandNamed('cost').name, 'usage');
  assert.deepEqual(split('/model opus 5'), { name: 'model', rest: 'opus 5' });
  assert.equal(split('/Users/me/file.txt'), null);
});
