// The floor plan editor: draw rooms, drag them about, and see at once whether the office would work.
import { FLOOR_NAMES, ITEMS, LIMITS, ROOM_TYPES, SIDES, STEP, TEMPLATES, buildLayout, deskProblems, fromTemplate, hasDesks, newId, roomName } from './plan.js';
import { closeDialog, field, h, openDialog } from './ui.js';

const svg = (tag, props, ...kids) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(2).filter(Boolean));
  return el;
};
const snap = (n) => Math.round(n / STEP) * STEP;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const FILL = { boss: '#c7a27c', meeting: '#a9bdd6', cafe: '#e7c98a', toilets: '#a8d3da', lounge: '#c2b8e0' };

/**
 * plan is copied, never changed. apply({ plan, departments }) gets the new office once it works.
 * departments: [{ name, color }], team: [{ dept }].
 */
export function openPlanner({ plan: start, departments: old, team, apply, look }) {
  let plan = structuredClone(start);
  let departments = structuredClone(old);
  let chosen = null; // id of a room or item, or 'door'
  const past = [];
  let layout;
  let troubles = [];

  const colorOf = (dept) => departments.find((d) => d.name === dept)?.color ?? '#9aa5ad';
  const roomOf = (id) => plan.rooms.find((r) => r.id === id);
  const itemOf = (id) => plan.items.find((i) => i.id === id);
  const remember = () => { past.push(JSON.stringify({ plan, departments })); if (past.length > 60) past.shift(); };
  /** One change that can be undone. */
  const edit = (fn) => { remember(); fn(); draw(); };
  const undo = () => { if (!past.length) return; ({ plan, departments } = JSON.parse(past.pop())); draw(); };

  const board = svg('svg', { class: 'board', role: 'group', 'aria-label': 'Floor plan', tabindex: -1 });
  const side = h('div', { class: 'inspector' });
  const verdict = h('div', { class: 'verdict', role: 'status' });
  const done = h('button', { class: 'btn go', onclick: () => { apply({ plan, departments }); closeDialog(); } }, 'Use this office');
  const back = h('button', { class: 'btn', onclick: undo }, 'Undo');

  /** Mouse position in metres. */
  const spot = (e) => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(board.getScreenCTM().inverse()); return [p.x, p.y]; };

  /** Follows the pointer until it is let go. move(dx, dz) gets the distance from where it started. */
  function drag(e, move) {
    if (e.button) return;
    e.preventDefault();
    e.stopPropagation();
    const [x0, z0] = spot(e);
    const before = JSON.stringify({ plan, departments });
    let moved = false;
    const go = (ev) => { const [x, z] = spot(ev); move(x - x0, z - z0); moved = true; paint(); };
    const stop = () => {
      removeEventListener('pointermove', go);
      removeEventListener('pointerup', stop);
      if (moved && before !== JSON.stringify({ plan, departments })) past.push(before);
      draw();
    };
    addEventListener('pointermove', go);
    addEventListener('pointerup', stop);
  }
  function choose(id) { chosen = id; draw(); }

  const place = (r, x, z) => { r.x = clamp(snap(x), 0, plan.w - r.w); r.z = clamp(snap(z), 0, plan.d - r.d); };
  function resize(r, from, edges, dx, dz) {
    const [mw, md] = ROOM_TYPES[r.type].min;
    if (edges.includes('e')) r.w = clamp(snap(from.w + dx), mw, plan.w - from.x);
    if (edges.includes('s')) r.d = clamp(snap(from.d + dz), md, plan.d - from.z);
    if (edges.includes('w')) { r.x = clamp(snap(from.x + dx), 0, from.x + from.w - mw); r.w = from.x + from.w - r.x; }
    if (edges.includes('n')) { r.z = clamp(snap(from.z + dz), 0, from.z + from.d - md); r.d = from.z + from.d - r.z; }
  }
  const remove = (id) => edit(() => { plan.rooms = plan.rooms.filter((r) => r.id !== id); plan.items = plan.items.filter((i) => i.id !== id); chosen = null; });

  function keys(e, thing) {
    const step = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key];
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return remove(thing.id); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); return choose(thing.id); }
    if (!step) return;
    e.preventDefault();
    chosen = thing.id;
    edit(() => {
      if (thing.w && e.shiftKey) resize(thing, { ...thing }, 'es', ...step);
      else if (thing.w) place(thing, thing.x + step[0], thing.z + step[1]);
      else { thing.x = clamp(thing.x + step[0], 0.4, plan.w - 0.4); thing.z = clamp(thing.z + step[1], 0.4, plan.d - 0.4); }
    });
    board.querySelector(`[data-id="${thing.id}"]`)?.focus();
  }

  // ---------- the drawing ----------
  function paint() {
    layout = buildLayout(plan);
    troubles = [...layout.problems, ...deskProblems(layout, team)];
    const bad = new Set(troubles.map((p) => p.room));
    board.setAttribute('viewBox', `-1.6 -1.6 ${plan.w + 3.2} ${plan.d + 3.2}`);
    const furniture = layout.furniture.map((f) => svg('rect', { x: f.x - f.w / 2, y: f.z - f.d / 2, width: f.w, height: f.d, rx: 0.12, class: 'thing' }));
    const rooms = plan.rooms.map((r) => {
      const fill = hasDesks(r) ? (r.dept ? colorOf(r.dept) : '#c3cad2') : FILL[r.type];
      const desks = hasDesks(r) ? layout.spots.filter((s) => s.kind === 'desk' && s.room === r.id).length : 0;
      const words = `${roomName(r)}${hasDesks(r) ? `, ${desks} ${desks === 1 ? 'desk' : 'desks'}` : ''}`;
      return svg('g', {
        class: `room${r.id === chosen ? ' chosen' : ''}${bad.has(r.id) ? ' bad' : ''}`, tabindex: 0, role: 'button', 'data-id': r.id,
        'aria-label': `${words}, ${r.w} by ${r.d} metres. Arrow keys move it, Shift with arrow keys resizes it, Delete removes it.`,
        onkeydown: (e) => keys(e, r),
        onpointerdown: (e) => { const from = { ...r }; if (chosen !== r.id) { chosen = r.id; paint(); inspect(); } drag(e, (dx, dz) => place(r, from.x + dx, from.z + dz)); },
      },
      svg('rect', { x: r.x, y: r.z, width: r.w, height: r.d, fill, class: r.open ? 'floor open' : 'floor' }));
    });
    const names = plan.rooms.flatMap((r) => {
      const desks = layout.spots.filter((s) => s.kind === 'desk' && s.room === r.id).length;
      const size = Math.min(1, (r.w - 0.5) / (roomName(r).length * 0.56));
      return [
        svg('text', { x: r.x + r.w / 2, y: r.z + r.d / 2 + 0.05, 'font-size': size }, roomName(r)),
        svg('text', { x: r.x + r.w / 2, y: r.z + r.d / 2 + 1, 'font-size': 0.7, class: 'small' }, hasDesks(r) ? `${desks} ${desks === 1 ? 'desk' : 'desks'}` : `${r.w} × ${r.d} m`),
      ];
    });
    const doors = layout.rooms.flatMap((r) => r.doors.map((d) => {
      const [x, z] = { n: [d.at, 0], s: [d.at, r.d], w: [0, d.at], e: [r.w, d.at] }[d.side];
      const flat = d.side === 'n' || d.side === 's';
      return svg('rect', { x: r.x + x - (flat ? d.w / 2 : 0.14), y: r.z + z - (flat ? 0.14 : d.w / 2), width: flat ? d.w : 0.28, height: flat ? 0.28 : d.w, class: 'gap' });
    }));
    const items = plan.items.map((i) => {
      const { w, d, label } = ITEMS[i.kind];
      return svg('g', { class: `item${i.id === chosen ? ' chosen' : ''}`, tabindex: 0, role: 'button', 'data-id': i.id, 'aria-label': `${label}. Arrow keys move it, Delete removes it.`, onkeydown: (e) => keys(e, i),
        onpointerdown: (e) => { const from = { ...i }; if (chosen !== i.id) { chosen = i.id; paint(); inspect(); } drag(e, (dx, dz) => { i.x = clamp(Math.round((from.x + dx) * 10) / 10, 0.4, plan.w - 0.4); i.z = clamp(Math.round((from.z + dz) * 10) / 10, 0.4, plan.d - 0.4); }); } },
      svg('rect', { x: i.x - w / 2 - 0.3, y: i.z - d / 2 - 0.3, width: w + 0.6, height: d + 0.6, class: 'grab' }),
      svg('rect', { x: i.x - w / 2, y: i.z - d / 2, width: w, height: d, rx: i.kind === 'plant' ? 0.3 : 0.1, class: `piece ${i.kind}` }));
    });
    const e = plan.entrance;
    const [dx, dz] = { n: [e.at, 0], s: [e.at, plan.d], w: [0, e.at], e: [plan.w, e.at] }[e.side];
    const door = svg('g', { class: `entrance${chosen === 'door' ? ' chosen' : ''}`, tabindex: 0, role: 'button', 'data-id': 'door', 'aria-label': 'Front door. Use the panel to move it.', onkeydown: (ev) => ev.key === 'Enter' && choose('door'),
      onpointerdown: (ev) => { chosen = 'door'; drag(ev, (mx, mz) => {
        const [x, z] = [dx + mx, dz + mz]; // it slides along whichever outer wall is nearest
        const near = [['n', z], ['s', plan.d - z], ['w', x], ['e', plan.w - x]].sort((a, b) => a[1] - b[1])[0][0];
        plan.entrance = { side: near, at: snap(near === 'n' || near === 's' ? clamp(x, 1.5, plan.w - 1.5) : clamp(z, 1.5, plan.d - 1.5)) };
      }); } },
    svg('circle', { cx: dx, cy: dz, r: 1.15 }), svg('text', { x: dx, y: dz + 0.24, 'font-size': 0.68 }, 'Door'));
    const r = roomOf(chosen);
    const grips = !r ? [] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((at) => {
      const x = r.x + (at.includes('w') ? 0 : at.includes('e') ? r.w : r.w / 2);
      const z = r.z + (at.includes('n') ? 0 : at.includes('s') ? r.d : r.d / 2);
      return svg('rect', { x: x - 0.32, y: z - 0.32, width: 0.64, height: 0.64, rx: 0.12, class: `grip ${at}`, onpointerdown: (ev) => { const from = { ...r }; drag(ev, (mx, mz) => resize(r, from, at, mx, mz)); } });
    });
    const focused = board.contains(document.activeElement) && document.activeElement.dataset.id;
    board.replaceChildren(
      svg('rect', { x: 0, y: 0, width: plan.w, height: plan.d, class: 'building', onpointerdown: () => choose(null) }),
      ...rooms, svg('g', { class: 'furniture' }, furniture), ...names, ...doors, ...items, door, ...grips,
    );
    if (focused) board.querySelector(`[data-id="${focused}"]`)?.focus();

    const lines = troubles.length ? troubles : layout.notes.map((text) => ({ text }));
    verdict.className = `verdict${troubles.length ? ' bad' : ''}`;
    verdict.replaceChildren(
      h('b', {}, troubles.length ? 'Fix this before you can use it' : lines.length ? 'This office works, but' : 'This office works. Everyone has a desk.'),
      ...lines.slice(0, 5).map((p) => (p.room ? h('button', { type: 'button', onclick: () => choose(p.room) }, p.text) : h('span', {}, p.text))),
    );
    done.disabled = troubles.length > 0;
    back.disabled = !past.length;
  }

  // ---------- the panel beside it ----------
  const pick = (value, options, onpick) => h('select', { value, onchange: (e) => edit(() => onpick(e.target.value)) }, options.map(([v, text]) => h('option', { value: v }, text)));
  const number = (value, [min, max], onpick, step = STEP) => h('input', { type: 'number', value, min, max, step, onchange: (e) => edit(() => onpick(clamp(snap(Number(e.target.value) || min), min, max))) });

  function addRoom(type) {
    const [w, d] = ROOM_TYPES[type].size;
    const [mw, md] = ROOM_TYPES[type].min;
    const clash = (r) => plan.rooms.some((o) => r.x < o.x + o.w && o.x < r.x + r.w && r.z < o.z + o.d && o.z < r.z + r.d);
    const r = { id: newId(), type, x: 0, z: 0, w, d, ...(hasDesks({ type }) && { dept: null }) };
    // First free place at full size, then at the smallest size.
    const fits = () => { for (r.z = 0; r.z + r.d <= plan.d; r.z += STEP) for (r.x = 0; r.x + r.w <= plan.w; r.x += STEP) if (!clash(r)) return true; return false; };
    edit(() => {
      if (!fits() && (Object.assign(r, { w: mw, d: md }), !fits())) {
        // No room left: make the building longer.
        Object.assign(r, { w, d, x: 0, z: plan.d + 3 });
        plan.d = Math.min(LIMITS.d[1], plan.d + 3 + d);
        place(r, r.x, r.z);
      }
      plan.rooms.push(r);
      chosen = r.id;
    });
  }
  function addItem(kind) { edit(() => { const i = { id: newId(), kind, x: plan.w / 2, z: plan.d / 2 }; plan.items.push(i); chosen = i.id; }); }

  function deptOf(r, value) {
    if (value !== '+') { r.dept = value || null; return; }
    let n = 1;
    const free = () => `New department${n > 1 ? ` ${n}` : ''}`;
    while (departments.some((d) => d.name === free())) n++;
    departments.push({ name: free(), color: look.nextColor(departments) });
    r.dept = free();
  }
  function renameDept(from, to) {
    to = to.trim().slice(0, 30);
    if (!to || departments.some((d) => d.name.toLowerCase() === to.toLowerCase() && d.name !== from)) return;
    const d = departments.find((x) => x.name === from);
    d.was ??= from; // so that people move along with the new name
    d.name = to;
    plan.rooms.forEach((r) => { if (r.dept === from) r.dept = to; });
    team = team.map((a) => (a.dept === from ? { ...a, dept: to } : a));
  }

  function inspect() {
    const r = roomOf(chosen);
    const i = itemOf(chosen);
    const kinds = (list, add) => h('div', { class: 'jobs' }, Object.entries(list).map(([id, t]) => h('button', { type: 'button', title: t.about, onclick: () => add(id) }, t.label)));
    if (r) {
      const dept = departments.find((d) => d.name === r.dept);
      side.replaceChildren(...[
        h('h3', {}, roomName(r)),
        h('p', { class: 'hint' }, ROOM_TYPES[r.type].about),
        field('Kind of room', pick(r.type, Object.entries(ROOM_TYPES).map(([id, t]) => [id, t.label]), (v) => { r.type = v; if (!hasDesks(r)) delete r.dept; else r.dept ??= null; delete r.floor; })),
        hasDesks(r) ? field('Belongs to', pick(r.dept ?? '', [['', 'Nobody yet'], ...departments.map((d) => [d.name, d.name]), ['+', 'New department…']], (v) => deptOf(r, v))) : field('Name on the floor', h('input', { value: r.name ?? '', maxlength: 24, placeholder: ROOM_TYPES[r.type].label, onchange: (e) => edit(() => { r.name = e.target.value.trim() || undefined; }) })),
        dept ? h('div', { class: 'pair' },
          field('Department name', h('input', { value: dept.name, maxlength: 30, onchange: (e) => edit(() => renameDept(dept.name, e.target.value)) })),
          field('Colour', h('input', { type: 'color', value: dept.color, onchange: (e) => edit(() => { dept.color = e.target.value; }) }))) : null,
        h('div', { class: 'pair' },
          field('Width, m', number(r.w, [ROOM_TYPES[r.type].min[0], plan.w - r.x], (v) => { r.w = v; })),
          field('Depth, m', number(r.d, [ROOM_TYPES[r.type].min[1], plan.d - r.z], (v) => { r.d = v; }))),
        h('div', { class: 'pair' },
          field('Floor', pick(r.floor ?? '', [['', 'Usual'], ...Object.entries(FLOOR_NAMES)], (v) => { r.floor = v || undefined; })),
          field('Door', pick(r.open ? 'open' : (r.doors?.length === 1 ? r.doors[0] : ''), [['', 'Automatic'], ...Object.entries(SIDES).map(([id, t]) => [id, `${t} side`]), ['open', 'No walls']], (v) => { r.open = v === 'open' || undefined; r.doors = v && v !== 'open' ? [v] : undefined; }))),
        h('button', { type: 'button', class: 'btn bad', onclick: () => remove(r.id) }, 'Remove this room'),
      ].filter(Boolean));
    } else if (i) {
      side.replaceChildren(h('h3', {}, ITEMS[i.kind].label), h('p', { class: 'hint' }, 'Drag it where you want it.'), h('button', { type: 'button', class: 'btn bad', onclick: () => remove(i.id) }, 'Remove'));
    } else {
      side.replaceChildren(
        h('h3', {}, 'Add a room'), kinds(ROOM_TYPES, addRoom),
        h('h3', {}, 'Add things'), kinds(ITEMS, addItem),
        h('h3', {}, 'The building'),
        h('div', { class: 'pair' },
          field('Width, m', number(plan.w, LIMITS.w, (v) => { plan.w = v; })), field('Depth, m', number(plan.d, LIMITS.d, (v) => { plan.d = v; }))),
        h('div', { class: 'pair' },
          field('Corridor floor', pick(plan.floor, Object.entries(FLOOR_NAMES).filter(([id]) => id !== 'carpet'), (v) => { plan.floor = v; })),
          field('Inside walls', pick(plan.walls, [['glass', 'Glass'], ['solid', 'Solid'], ['low', 'Low partitions']], (v) => { plan.walls = v; }))),
        h('div', { class: 'pair' },
          field('Front door in', pick(plan.entrance.side, Object.entries(SIDES).map(([id, t]) => [id, `${t} wall`]), (v) => { plan.entrance = { side: v, at: snap((v === 'n' || v === 's' ? plan.w : plan.d) / 2) }; })),
          field('Metres along', number(plan.entrance.at, [1.5, (plan.entrance.side === 'n' || plan.entrance.side === 's' ? plan.w : plan.d) - 1.5], (v) => { plan.entrance.at = v; }))),
        field('Start again from', h('select', { value: '', onchange: (e) => edit(() => { plan = fromTemplate(e.target.value, departments.map((d) => d.name)); chosen = null; }) },
          h('option', { value: '' }, 'Choose a ready-made office…'), Object.entries(TEMPLATES).map(([id, t]) => h('option', { value: id }, `${t.label}, ${t.plan.w} × ${t.plan.d} m`)))),
      );
    }
  }
  function draw() { paint(); inspect(); }

  openDialog(h('div', { class: 'plan-sheet', onkeydown: (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !/INPUT|SELECT/.test(e.target.tagName)) { e.preventDefault(); undo(); } } },
    h('header', {}, h('div', {}, h('h2', {}, 'Office layout'), h('p', { class: 'hint' }, 'Drag rooms to move them and pull their edges to resize. Click the floor to add rooms or change the building.')),
      h('div', { class: 'row' }, back, h('button', { class: 'btn', onclick: closeDialog }, 'Cancel'), done)),
    h('div', { class: 'canvas' }, board, verdict), side), 'planner');
  draw();
}
