// Walking through the office as the boss: the keys, the mouse, and what the screen says. What happens there is in boss.js.
import { $, h } from './ui.js';
import { HIGH, Inbox, WIDE } from './arcade.js';
import { isDrink } from './food.js';

/** By place on the keyboard, so it also fits keyboards where other letters are printed there. */
const GO = { KeyW: ['ahead', 1], ArrowUp: ['ahead', 1], KeyS: ['ahead', -1], ArrowDown: ['ahead', -1], KeyD: ['aside', 1], KeyA: ['aside', -1], ArrowRight: ['turn', 1], ArrowLeft: ['turn', -1] };
const HELP = [['W A S D', 'walk'], ['Mouse', 'look around'], ['Shift', 'run'], ['E or click', 'use'], ['Space', 'jump'], ['B', 'dance'], ['V', 'through your eyes'], ['Esc', 'leave']];
const between = (x, low, high) => Math.min(high, Math.max(low, x));
const names = (foods) => new Intl.ListFormat('en').format(foods.map((f) => f.name.replace(/^(an?|the|some) /i, '')));

/** talk(id) opens the chat with somebody, changed(on) hears when you start or stop walking. */
export function walkAbout({ world, boss, talk, nameOf, changed }) {
  const canvas = world.renderer.domElement;
  const down = new Set();
  const game = new Inbox();
  let on = false;
  let letting = false; // the mouse is let go because a chat opens, not because you pressed Escape
  let nudge = 0; // mouse movement for the arcade game
  let at = performance.now();
  let shown = '';

  const place = h('p', { class: 'place' });
  const say = h('p', { class: 'note', role: 'status' });
  const offers = h('div', { class: 'offers' });
  const mouse = h('p', { class: 'mouse' }, 'Click the office to look around with the mouse');
  const arcade = h('canvas', { width: WIDE * 2, height: HIGH * 2, role: 'img', 'aria-label': 'The arcade game: catch the letters, dodge the red meetings. Left and right move the tray.' });
  const screen = h('div', { class: 'arcade', hidden: true }, arcade, h('p', {}, 'Catch the letters and the coffee. Dodge the red meetings. ', h('kbd', {}, 'A'), ' ', h('kbd', {}, 'D'), ' or the mouse'));
  const hud = h('section', { id: 'hud', hidden: true, 'aria-label': 'Walking through the office' }, place, screen, h('div', { class: 'low' }, say, offers, mouse, h('p', { class: 'help' }, ...HELP.map(([k, words]) => h('span', {}, h('kbd', {}, k), words)))));
  $('stage').append(hud);
  arcade.getContext('2d').scale(2, 2);

  const locked = () => document.pointerLockElement === canvas;
  const playing = () => boss.doing?.kind === 'arcade';
  /** Takes the mouse. Where the system does not allow that, holding a button and dragging works as well. */
  const grab = () => { if (!locked()) Promise.resolve(canvas.requestPointerLock()).catch(() => {}); };
  const release = () => { if (locked()) { letting = true; document.exitPointerLock(); } };
  const steer = () => {
    boss.still();
    for (const k of down) if (GO[k]) boss.want[GO[k][0]] = between(boss.want[GO[k][0]] + GO[k][1], -1, 1);
    boss.want.run = down.has('ShiftLeft') || down.has('ShiftRight');
    game.steer = boss.want.aside || boss.want.turn;
    if (playing()) boss.still();
  };
  const letGo = () => { down.clear(); steer(); };

  function enter() {
    if (on) return;
    on = true;
    document.activeElement?.blur();
    Object.assign(boss, { yaw: boss.ry, pitch: -0.2 });
    world.walk(true);
    document.body.classList.add('walking');
    hud.hidden = false;
    grab();
    changed(true);
  }
  function leave() {
    if (!on) return;
    on = false;
    release();
    letGo();
    if (boss.game || playing()) boss.stop(); // nobody is kept waiting at the table
    boss.menu = null;
    world.walk(false);
    document.body.classList.remove('walking');
    hud.hidden = true;
    changed(false);
  }
  const use = () => {
    const out = boss.use();
    if (playing()) game.start();
    steer();
    if (out?.talk) { release(); letGo(); talk(out.talk); }
  };
  const KEYS = {
    KeyE: use,
    KeyF: () => boss.have(),
    KeyG: () => boss.give(),
    KeyB: () => boss.dance(),
    KeyV: () => { boss.eyes = !boss.eyes; },
    Space: () => { if (!playing()) { if (boss.game) boss.use(); else boss.jump(); } else if (game.over) game.start(); },
  };

  // Keys meant for a chat, a button or a dialog are not for your legs.
  const elsewhere = (e) => !on || $('dialog').open || document.body.classList.contains('full') || e.target.closest?.('#dock, #grip, input, textarea, select, [contenteditable]');
  document.addEventListener('keydown', (e) => {
    if (elsewhere(e) || e.metaKey || e.ctrlKey || e.altKey) { if (down.size) letGo(); return; }
    if (GO[e.code] || /^Shift/.test(e.code)) { down.add(e.code); steer(); e.preventDefault(); return; }
    const n = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
    if (!KEYS[e.code] && !(n && boss.menu)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (n) boss.pick(Number(n)); else KEYS[e.code]();
  });
  document.addEventListener('keyup', (e) => { if (down.delete(e.code)) steer(); });
  document.addEventListener('focusin', (e) => { if (down.size && e.target.closest('input, textarea, select')) letGo(); });
  window.addEventListener('blur', letGo);

  // The mouse
  canvas.addEventListener('pointermove', (e) => {
    if (!on || !(locked() || e.buttons)) return;
    const [dx, dy] = [e.movementX, e.movementY].map((d) => between(d, -200, 200)); // some systems report a wild jump now and then
    if (playing()) { nudge += dx; return; }
    boss.yaw -= dx * 0.0026;
    boss.pitch = between(boss.pitch - dy * 0.0022, -1.2, 1);
  });
  canvas.addEventListener('click', () => {
    if (!on) return;
    document.activeElement?.blur();
    if (locked()) use(); else grab();
  });
  canvas.addEventListener('wheel', (e) => { if (on) world.back = between(world.back + Math.sign(e.deltaY) * 0.25, 1.4, 6); }, { passive: true });
  document.addEventListener('pointerlockchange', () => {
    if (!locked() && on && !letting && document.hasFocus()) leave(); // Escape gives the mouse back, and then you are done walking
    letting = false;
  });

  /** What you could do now: [key, words, what it does]. */
  function choices() {
    const { front, doing, hand, menu, game: match } = boss;
    const who = front?.kind === 'person' && nameOf(front.id);
    const list = [];
    if (menu) return [...menu.options.map((name, i) => [String(i + 1), name, () => boss.pick(i + 1)]), ['E', 'Nothing, thanks', use]];
    if (match) list.push(['E', match.ready ? 'Hit the ball when it reaches you' : `${nameOf(match.mate)} is coming to play`, use]);
    else if (doing?.spot?.sit) list.push(['E', 'Get up', use]);
    else if (doing && doing.until === Infinity) list.push(['E', doing.kind === 'touch' ? 'Put it back' : 'Stop', use]);
    else if (front) list.push(['E', who ? `Talk to ${who}` : front.label, use]);
    if (hand && !boss.chew && !doing?.place) {
      list.push(['F', `${hand.every(isDrink) ? 'Drink' : 'Eat'} the ${names(hand)}`, KEYS.KeyF]);
      if (who) list.push(['G', `Give it to ${who}`, KEYS.KeyG]);
    }
    return list;
  }

  /** Every picture: touches the page only when something changed. */
  function draw(now) {
    const dt = Math.min(0.05, (now - at) / 1000);
    at = now;
    if (!on) return;
    const list = choices();
    const match = boss.game?.ready && `You ${boss.game.you}, ${nameOf(boss.game.mate)} ${boss.game.them}`;
    const room = world.layout.rooms.find((r) => boss.x > r.x && boss.x < r.x + r.w && boss.z > r.z && boss.z < r.z + r.d);
    const where = match || room?.title || (boss.inside ? 'Corridor' : 'Garden');
    const note = boss.sim.now < boss.noteUntil ? boss.note : '';
    const text = JSON.stringify([list.map(([k, words]) => [k, words]), where, note, locked(), boss.eyes, playing()]);
    if (text !== shown) {
      shown = text;
      place.textContent = where;
      say.textContent = note;
      say.hidden = !note;
      offers.replaceChildren(...list.map(([k, words, act]) => h('button', { type: 'button', onclick: act }, h('kbd', {}, k), words)));
      offers.classList.toggle('many', list.length > 4);
      mouse.hidden = locked();
      hud.classList.toggle('eyes', boss.eyes);
      screen.hidden = !playing();
    }
    if (!playing()) return;
    game.step(dt, game.steer + nudge / (210 * Math.max(dt, 0.001)) * 0.5);
    nudge = 0;
    game.draw(arcade.getContext('2d'));
  }

  return { enter, leave, draw, get on() { return on; } };
}
