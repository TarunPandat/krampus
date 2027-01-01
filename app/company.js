// The company screen: everyone who works here, the departments, and how the team runs itself.
import { cancel, configure, confirmDialog, field, h, openDialog, sheet, store, toast } from './ui.js';
import { openSettings } from './settings.js';

const TABS = { people: 'People', departments: 'Departments', running: 'How it runs' };
const ticked = new Set(); // ids chosen under People
let search = '';

/** c: what the office can do, handed over by app.js. */
export function openCompany(c, tab = 'people') {
  const go = (t = tab) => openCompany(c, t);
  /** Does something and shows the result. What went wrong is said in words. */
  const act = (fn) => { try { fn(); } catch (err) { toast(err.message); } go(); };
  openDialog(h('div', { class: 'sheet settings company' },
    h('div', { class: 'row head' }, h('h2', {}, store.settings.look.company || 'Your company'), cancel('Close')),
    h('div', { class: 'tabs', role: 'tablist' }, Object.entries(TABS).map(([id, label]) => h('button', { role: 'tab', 'aria-selected': String(id === tab), onclick: () => go(id) }, label))),
    h('div', { class: 'stack', role: 'tabpanel' }, { people, departments, running }[tab](c, () => go(), act))), 'wider');
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Someone who joins a department that has a lead does not take over from them. */
const moveTo = (c, a, dept) => c.change(a, { ...a, dept, lead: !!a.lead && !c.office.team.some((x) => x !== a && x.dept === dept && x.lead) });

// ---------- people ----------
function people(c, go, act) {
  const { team, departments: depts } = c.office;
  for (const id of ticked) if (!team.some((a) => a.id === id)) ticked.delete(id);
  const into = (value, onchange, label, first) => h('select', { value, onchange, 'aria-label': label }, first, depts.map((d) => h('option', { value: d.name }, d.name)));
  const brain = (value, label, onchange) => { const s = c.brainSelect(value); s.setAttribute('aria-label', label); s.addEventListener('change', onchange); return s; };
  const effort = (value, label, onchange) => { const s = c.effortSelect(value); s.setAttribute('aria-label', label); s.addEventListener('change', onchange); return s; };
  const chosen = () => team.filter((a) => ticked.has(a.id));
  const goodbye = (who) => confirmDialog(`Let ${who.length === 1 ? who[0].name : count(who.length, 'person', 'people')} go?`, 'Their chats are deleted and unfinished tasks stop. Finished work stays on the board.', 'Let go', () => who.forEach((a) => c.letGo(a.id)), go);

  const said = h('b');
  const all = h('input', { type: 'checkbox', 'aria-label': 'Choose everyone shown' });
  const ai = brain('auto', 'AI for the chosen people', (e) => act(() => { chosen().forEach((a) => (a.brain = e.target.value)); c.changed(); }));
  ai.prepend(h('option', { value: '' }, 'Give them an AI…'));
  ai.value = '';
  const hard = effort('', 'Effort for the chosen people', (e) => act(() => { chosen().forEach((a) => (a.effort = e.target.value === 'same' ? '' : e.target.value)); c.changed(); }));
  hard.options[0].value = 'same';
  hard.prepend(h('option', { value: '' }, 'Set their effort…'));
  hard.value = '';
  const bulk = h('div', { class: 'row bulk' }, said,
    into('', (e) => act(() => chosen().forEach((a) => moveTo(c, a, e.target.value))), 'Move the chosen people', h('option', { value: '' }, 'Move them to…')), ai, hard,
    h('button', { type: 'button', class: 'btn bad', onclick: () => goodbye(chosen()) }, 'Let them go'));

  const place = (a) => depts.findIndex((d) => d.name === a.dept);
  const rows = [...team].sort((a, b) => place(a) - place(b) || !!b.lead - !!a.lead).map((a) => {
    const tick = h('input', { type: 'checkbox', checked: ticked.has(a.id), 'aria-label': `Choose ${a.name}`, onchange: () => { if (tick.checked) ticked.add(a.id); else ticked.delete(a.id); recount(); } });
    const row = h('tr', {},
      h('td', {}, tick),
      h('td', {}, h('b', {}, a.name), h('small', {}, a.role + (a.lead ? ', lead' : ''))),
      h('td', {}, into(a.dept, (e) => act(() => moveTo(c, a, e.target.value)), `Department of ${a.name}`)),
      h('td', {}, brain(a.brain ?? 'auto', `AI for ${a.name}`, (e) => act(() => { a.brain = e.target.value; c.changed(); }))),
      h('td', {}, effort(a.effort, `Effort of ${a.name}`, (e) => act(() => { a.effort = e.target.value; c.changed(); }))),
      h('td', {}, h('span', { class: 'pill', 'data-pill': a.id })),
      h('td', { class: 'ends' },
        h('button', { type: 'button', class: 'btn', 'aria-label': `Talk to ${a.name}`, onclick: () => c.talk(a) }, 'Talk'),
        h('button', { type: 'button', class: 'btn', 'aria-label': `Edit ${a.name}`, onclick: () => c.edit(a, go) }, 'Edit'),
        h('button', { type: 'button', class: 'btn bad', 'aria-label': `Let ${a.name} go`, onclick: () => goodbye([a]) }, 'Let go')));
    return { a, row, tick, words: `${a.name} ${a.role} ${a.dept}`.toLowerCase() };
  });
  const shown = () => rows.filter((r) => !r.row.hidden);
  function recount() {
    bulk.hidden = !ticked.size;
    said.textContent = `${ticked.size} chosen`;
    all.checked = shown().length > 0 && shown().every((r) => ticked.has(r.a.id));
  }
  all.addEventListener('change', () => {
    for (const r of shown()) { r.tick.checked = all.checked; if (all.checked) ticked.add(r.a.id); else ticked.delete(r.a.id); }
    recount();
  });
  const none = h('p', { class: 'empty' }, 'Nobody matches.');
  const find = h('input', { type: 'search', value: search, placeholder: 'Name, job or department', 'aria-label': 'Find people', oninput: () => { search = find.value; filter(); } });
  function filter() {
    const asked = search.toLowerCase().split(/\s+/);
    rows.forEach((r) => (r.row.hidden = !asked.every((w) => r.words.includes(w))));
    none.hidden = shown().length > 0 || !rows.length;
    recount();
  }
  filter();
  return [
    h('div', { class: 'row head' }, find, h('button', { type: 'button', class: 'btn go', onclick: () => c.hire(go) }, 'Hire someone')),
    bulk,
    team.length ? h('table', { class: 'roster' },
      h('thead', {}, h('tr', {}, h('th', {}, all), ['Name', 'Department', 'AI', 'Effort', 'Now', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.map((r) => r.row))) : h('p', { class: 'empty' }, 'Nobody works here yet. Hire your first colleague.'),
    none,
    c.office.left?.length ? h('div', { class: 'row' }, h('span', { class: 'hint' }, 'Let go by your team:'),
      c.office.left.toReversed().map((a) => h('button', { type: 'button', class: 'btn', onclick: () => act(() => c.bringBack(a.id)) }, `Bring back ${a.name}`))) : null,
  ];
}

// ---------- departments ----------
function departments(c, go, act) {
  const { team, departments: depts } = c.office;
  const row = (d) => {
    const mine = team.filter((a) => a.dept === d.name);
    const lead = mine.find((a) => a.lead);
    const others = depts.filter((x) => x !== d);
    const close = () => {
      if (!mine.length) return act(() => c.closeDept(d.name));
      if (!others.length) return toast('This is the only department. Open another one first.');
      openDialog(sheet(`Close ${d.name}?`, ['Move them and close', (f) => { mine.forEach((a) => moveTo(c, a, f.get('to'))); c.closeDept(d.name); }],
        field(`Where should ${count(mine.length, 'person', 'people')} go?`, h('select', { name: 'to' }, others.map((x) => h('option', { value: x.name }, x.name))), 'If there are too few desks, a room is added.')), '', go);
    };
    return h('tr', {},
      h('td', {}, h('input', { type: 'color', value: d.color, 'aria-label': `Colour of ${d.name}`, onchange: (e) => act(() => c.changeDept(d.name, { color: e.target.value })) })),
      h('td', {}, h('input', { value: d.name, maxlength: 30, 'aria-label': 'Department name', onchange: (e) => act(() => c.changeDept(d.name, { name: e.target.value })) })),
      h('td', {}, h('select', { value: lead?.id ?? '', 'aria-label': `Who leads ${d.name}`, onchange: (e) => act(() => mine.filter((a) => !!a.lead !== (a.id === e.target.value)).forEach((a) => c.change(a, { ...a, lead: !a.lead }))) },
        h('option', { value: '' }, 'Nobody'), mine.map((a) => h('option', { value: a.id }, a.name)))),
      h('td', {}, `${count(mine.length, 'person', 'people')}, ${count(c.desks(d.name), 'desk')}`),
      h('td', { class: 'ends' },
        h('button', { type: 'button', class: 'btn', 'aria-label': `More desks for ${d.name}`, title: 'Adds a room', onclick: () => act(() => { c.giveRoom(d.name); c.changed(); }) }, 'More desks'),
        h('button', { type: 'button', class: 'btn bad', 'aria-label': `Close ${d.name}`, onclick: close }, 'Close')));
  };
  const name = h('input', { required: true, maxlength: 30, placeholder: 'Customer support', 'aria-label': 'New department' });
  const open = () => act(() => {
    const to = name.value.trim();
    if (depts.some((d) => d.name.toLowerCase() === to.toLowerCase())) throw new Error(`${to} already exists.`);
    c.openDept(to);
    c.changed();
  });
  return [
    h('table', { class: 'roster' }, h('thead', {}, h('tr', {}, ['Colour', 'Name', 'Lead', 'Size', ''].map((t) => h('th', {}, t)))), h('tbody', {}, depts.map(row))),
    h('form', { class: 'row inline', onsubmit: (e) => { e.preventDefault(); open(); } }, name, h('button', { class: 'btn go' }, 'Open department')),
    h('p', { class: 'hint' }, 'A new department takes an empty room. If there is none, the building grows.'),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => c.layout() }, 'Change rooms, walls and furniture')),
  ];
}

// ---------- how it runs ----------
function running(c, go, act) {
  const s = store.settings;
  const { team, goals = '', rest } = c.office;
  const text = h('textarea', { rows: 5, maxlength: 6000, value: goals, placeholder: 'Open our online shop by March. Ten products, clear prices, and a newsletter that goes out every Monday.' });
  const set = async (change) => { await configure(change); c.changed(); go(); };
  const number = (k, min, max) => h('input', { type: 'number', min, max, value: s[k], onchange: (e) => set({ [k]: Math.min(max, Math.max(min, Math.round(Number(e.target.value)) || min)) }) });
  const may = team.filter(c.leads).map((a) => a.name);
  const saveGoals = (e) => {
    e.preventDefault();
    c.setGoals(text.value.trim());
    toast(text.value.trim() ? 'Your team knows the goals now.' : 'There are no goals now. The team waits for you to ask.');
    go();
  };
  return [
    h('form', { class: 'stack', onsubmit: saveGoals },
      field('What should the company reach?', text, 'When the board is empty, the team looks at these goals and gives itself the next work. Without goals it waits for you.'),
      h('div', { class: 'row' }, h('button', { class: 'btn go' }, 'Save goals'), rest ? h('button', { type: 'button', class: 'btn', onclick: () => { c.carryOn(); go(); } }, 'Carry on') : null)),
    rest ? h('p', { class: 'hint' }, `The team is waiting for you. ${rest.words}`) : null,
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.auto !== false, onchange: (e) => set({ auto: e.target.checked }) }), 'Work by themselves, and settle everyday questions without me'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.hiring !== false, onchange: (e) => set({ hiring: e.target.checked }) }), 'Hire new people without asking me'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.staffing !== false, onchange: (e) => set({ staffing: e.target.checked }) }), 'Check the workload, and let people go who have nothing to do'),
    h('p', { class: 'hint' }, `Krampus counts who has too much to do and who has had nothing for a day. ${c.decides()} then moves work, hires${s.staffing === false ? '' : ' and lets people go, two at most at a time'}. You can bring everyone back, and under Edit you can say who always stays.`),
    h('p', { class: 'hint' }, may.length ? `HR, department leads and managers may hire and hand out work. Right now: ${new Intl.ListFormat('en').format(may)}.` : 'Nobody can hire yet. Give someone the lead of a department, or hire for HR.'),
    h('div', { class: 'pair' },
      field('Most people in the company', number('maxPeople', 1, 80)),
      field('Most tasks they give themselves in a day', number('maxTasks', 0, 500), `${c.tasksLeft()} left today`)),
    team.length ? field('Who runs the office when you are away', h('select', { value: team.find((a) => a.chief)?.id ?? '', onchange: (e) => act(() => { team.forEach((a) => (a.chief = a.id === e.target.value)); c.changed(); }) },
      h('option', { value: '' }, 'The first department lead'), team.map((a) => h('option', { value: a.id }, `${a.name}, ${a.role}`))), 'Plans the work, and decides what does not need you.') : null,
    h('p', { class: 'hint' }, 'Working by themselves uses your AI, also while you do something else. A monthly limit stops it.'),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', onclick: () => openSettings('usage') }, 'Set a monthly limit'),
      h('button', { type: 'button', class: 'btn', onclick: () => openSettings('tools') }, 'What they may do on this computer'),
      h('button', { type: 'button', class: 'btn', onclick: () => c.memory() }, 'What they have learned'),
      h('button', { type: 'button', class: 'btn', onclick: () => { c.checkTeam(); toast('Checking the team. The answer comes in the office chat.'); } }, 'Check the team now')),
  ];
}
