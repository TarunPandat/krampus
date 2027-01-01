// Ties it together: the company's data, the panels, and what happens when the boss speaks.
import { Sim } from './sim.js';
import { World } from './world.js';
import { buildLayout, fromTemplate, hasDesks, roomName, withRoom } from './plan.js';
import { ROLES, NAMES, FIRST_TEAM, isRunner, verdict } from './roles.js';
import { markdown } from './markdown.js';
import { listen, stopListening, isListening, speak } from './voice.js';
import { $, EFFORTS, ICON, LANGUAGES, cancel, closeDialog, configure, confirmDialog, connected, desk, field, h, mainAI, modelName, money, notify, openDialog, options, setSettings, sheet, short, store, toast, webButton } from './ui.js';
import { HAIR, SKINS } from './human.js';
import { openCompany } from './company.js';
import { applyLook, openSettings, refreshSettings } from './settings.js';
import { openPlanner } from './planner.js';
import { openLibrary } from './shelf.js';

const uid = () => crypto.randomUUID().slice(0, 8);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const COLORS = ['#3f63c9', '#c8503c', '#7d5bbe', '#c04a86', '#d08a2e', '#2f91ac', '#4f8f55', '#a9862a', '#66727e', '#8c5a3c'];
const nextColor = (departments) => COLORS.find((c) => !departments.some((d) => d.color === c)) ?? COLORS[departments.length % COLORS.length];

// ---------- data ----------
const { office: saved, ...loaded } = await desk.load();
store.settings = loaded;
applyLook(loaded.look);
const office = saved ?? (() => {
  const departments = [];
  for (const { dept } of FIRST_TEAM) if (!departments.some((d) => d.name === dept)) departments.push({ name: dept, color: nextColor(departments) });
  return { departments, plan: fromTemplate('hq', departments.map((d) => d.name)), team: FIRST_TEAM.map((p) => ({ id: uid(), ...p })), tasks: [], chats: {} };
})();
for (const t of office.tasks) {
  // Work that was interrupted starts again only when the team may work by itself. Otherwise the boss decides.
  if (['working', 'asking'].includes(t.status) || (loaded.auto === false && t.status === 'waiting')) {
    Object.assign(t, loaded.auto === false ? { status: 'stopped', error: 'Krampus was closed before this finished.', question: null } : { status: 'waiting', question: null });
  }
}
let saving;
const save = () => { clearTimeout(saving); saving = setTimeout(() => desk.save(office), 400); };

const boss = () => store.settings.boss;
const agent = (id) => office.team.find((a) => a.id === id);
const nameOf = (id) => (id === 'boss' ? boss() : agent(id)?.name ?? 'someone who left');
const byName = (name) => office.team.find((a) => a.name.toLowerCase() === String(name).trim().toLowerCase());
const chief = () => office.team.find((a) => a.chief) ?? office.team.find((a) => a.lead) ?? office.team[0];
const task = (id) => office.tasks.find((t) => t.id === id);
const taskOf = (id) => office.tasks.find((t) => t.to === id && (t.status === 'working' || t.status === 'asking'));
const card = ({ name, role, dept, brief, lead }) => ({ name, role, dept, brief, lead: !!lead });
const roster = () => office.team.map(card);
const deptNames = () => office.departments.map((d) => d.name);
const colorOf = (dept) => office.departments.find((d) => d.name === dept)?.color ?? '#9aa5ad';

// ---------- the living office ----------
const called = new Set(); // agents the boss asked to come over
const live = new Map(); // job id -> event handler
const questions = new Map(); // task id -> hands the boss's answer to the waiting agent
const approvals = []; // critical things agents want to do, waiting for the boss: { who, job, t, request, answer(reply), card }
const browsing = new Set(); // agents who opened a web page
const drafts = {}; // agent id or 'office' -> the reply being spoken right now: { text, step }

let layout = buildLayout(office.plan);
const ready = (t) => t.status === 'waiting' && t.after.every((id) => !task(id) || task(id).status === 'done');
const sim = new Sim({
  layout,
  next(id) {
    if (called.has(id)) return { kind: 'boss' };
    const t = office.tasks.find((x) => x.to === id && ready(x));
    return t ? { kind: 'work', task: t.id, collectFrom: task(t.after[0])?.to } : null;
  },
  startWork,
  onLeft: (id) => world.remove(id),
  /** Something true to say over coffee. */
  gossip(id) {
    const mine = office.tasks.filter((t) => t.to === id);
    const t = mine.at(-1 - Math.floor(Math.random() * Math.min(3, mine.length)));
    if (!t) return null;
    if (t.status === 'done') return `I finished “${t.title}”.`;
    return t.status === 'waiting' ? `Next up for me: “${t.title}”.` : null;
  },
});

const approval = (id) => approvals.find((x) => x.who === id);
const needsYou = (id) => !!approval(id) || taskOf(id)?.status === 'asking';

function describe(id) {
  const bot = sim.bots.get(id);
  const { doing } = sim.status(id, nameOf);
  const t = taskOf(id);
  const away = bot?.act === 'errand';
  return {
    name: agent(id)?.name ?? 'Leaving',
    line: approval(id) ? `Needs your OK: ${approval(id).request.what}` : t?.status === 'asking' ? 'Has a question for you' : t && !away ? t.steps.at(-1) ?? t.title : doing,
    state: needsYou(id) ? 'ask' : t ? 'working' : 'idle',
    bubble: bot?.say ?? '',
  };
}
await Promise.all(['700 20px "Barlow Semi Condensed"', '600 20px "Barlow Semi Condensed"', '400 15px Barlow'].map((f) => document.fonts.load(f)));
document.body.classList.toggle('mac', desk.platform === 'darwin');
const world = new World($('stage'), { describe, onPick: openAgent, onVacant: (room) => hireDialog(null, { room }) });

const showsPeople = () => store.settings.look.body !== 'robots';
const dress = (a) => world.add(a.id, { name: a.name, color: colorOf(a.dept), role: a.role, lead: a.lead, hair: a.hair, skin: a.skin });
function dressAll() {
  for (const id of [...world.robots.keys()]) world.remove(id);
  office.team.forEach((a) => dress(a));
  world.selected = open;
}
function seat(a, atDesk) {
  if (!sim.add(a.id, { dept: a.dept, lead: !!a.lead, atDesk, runner: isRunner(a.role) })) return false;
  dress(a);
  return true;
}
/** Puts up the building again after the plan, a name or a colour changed. */
function rebuild() {
  layout = buildLayout(office.plan);
  sim.layout = layout;
  putUp();
}
function putUp() {
  const { company, hair = 'short', skin = '2' } = store.settings.look;
  world.construct(layout, { colorOf, company: company || 'Krampus', people: showsPeople(), boss: { hair, skin } });
}
putUp();
world.setLight(store.settings.look.light ?? 'day');
office.team.sort((a, b) => !!b.lead - !!a.lead).forEach((a) => seat(a, true));

let last = performance.now();
let skipped = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
(function frame(now) {
  requestAnimationFrame(frame);
  // Draw less often while you are in another app. The office itself keeps going.
  if (!document.hasFocus() && ++skipped % 3) return;
  const dt = Math.min(1, Math.max(0, (now - last) / 1000));
  last = now;
  for (let left = dt; left > 0; left -= 0.05) sim.tick(Math.min(left, 0.05));
  world.update(sim, now / 1000, calm ? 1 : dt, Object.keys(drafts).length > 0);
})(last);

// ---------- people ----------
const freeName = () => {
  const used = new Set(office.team.map((a) => a.name));
  const pool = NAMES.filter((n) => !used.has(n));
  return pool[Math.floor(Math.random() * pool.length)] ?? `Bot ${office.team.length + 1}`;
};
const vacant = () => office.plan.rooms.filter((r) => r.type === 'dept' && !r.dept);
const freeDesks = (dept) => layout.desks(dept).length - office.team.filter((a) => a.dept === dept).length;

/** Finds the department, or opens it in an empty room. Returns its name. */
function openDept(name, roomId) {
  const known = office.departments.find((d) => d.name.toLowerCase() === name.toLowerCase());
  if (known && layout.desks(known.name).length) return known.name;
  if (!known) office.departments.push({ name, color: nextColor(office.departments) });
  name = known?.name ?? name;
  try { giveRoom(name, roomId); } catch (err) { if (!known) office.departments.pop(); throw err; }
  return name;
}
/** Gives a department one more room: an empty one, or a new one built on. */
function giveRoom(dept, roomId) {
  const free = vacant().find((r) => r.id === roomId) ?? vacant()[0];
  if (free) free.dept = dept;
  else {
    const bigger = withRoom(office.plan, dept);
    if (!bigger) throw new Error(`There is no space left to give ${dept} a room. Change the office under Layout, or let someone go first.`);
    office.plan = bigger;
  }
  rebuild();
}

/** Adds someone to the company. Throws a message for the boss when there is no room. */
function hire({ name, role, dept, brief, brain = 'auto', effort = '', lead = false, hair = '', skin = '', room }, id = uid()) {
  role = role.trim() || 'Assistant';
  const known = ROLES.find((r) => r.title.toLowerCase() === role.toLowerCase());
  dept = openDept((dept || known?.dept || chief()?.dept || 'Management').trim(), room);
  if (freeDesks(dept) < 1) giveRoom(dept);
  name = (name || '').trim();
  if (!name || byName(name) || name.toLowerCase() === boss().toLowerCase()) name = freeName();
  const a = { id, name, role, dept, brief: brief?.trim() || known?.brief || '', brain, effort, lead, hair, skin };
  office.team.push(a);
  if (!seat(a, false)) { // someone who was let go is still packing up
    office.team.pop();
    throw new Error(`Someone is still clearing a desk in ${dept}. Try again in a moment.`);
  }
  changed();
  return a;
}

/** kept: a colleague did it, so the boss can bring them back, chat and all. */
function letGo(id, kept = false) {
  const a = agent(id);
  if (kept) office.left = [...(office.left ?? []), { ...a, chat: office.chats[id] ?? [] }].slice(-20);
  for (const t of office.tasks.filter((x) => x.to === id && !['done', 'failed'].includes(x.status))) stopTask(t, `${a.name} left before finishing this.`);
  office.team = office.team.filter((x) => x.id !== id);
  delete office.chats[id];
  called.delete(id);
  browsing.delete(id);
  sim.remove(id);
  if (open === id) show('team');
  changed();
  toast(`${a.name} has left the company.`);
}
function bringBack(id) {
  if (sim.bots.has(id)) throw new Error('They are still on their way out. Try again in a moment.');
  const { chat, ...was } = office.left.find((x) => x.id === id);
  const a = hire({ ...was, lead: !!was.lead && !office.team.some((x) => x.dept === was.dept && x.lead) }, id);
  office.left = office.left.filter((x) => x.id !== id);
  office.chats[id] = chat;
  addLine(id, 'note', `${boss()} brought you back.`);
  toast(`${a.name} is back in ${a.dept}.`);
}

// ---------- tasks ----------
/** by: 'boss' or an agent's id. why: the reason, in the words it was given. asked: the boss's own words that led to it. */
function addTask({ title, brief, to, after = [], by = 'boss', why = '', asked = '' }) {
  const t = { id: uid(), title: title.trim(), brief: brief.trim(), to, after, by, why, asked, status: 'waiting', steps: [], at: Date.now() };
  office.tasks.push(t);
  changed();
  return t;
}
const ago = (at) => {
  const min = Math.round((Date.now() - at) / 60000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : `on ${new Date(at).toLocaleDateString('en', { day: 'numeric', month: 'long' })}`;
};

/** Tasks the team gives itself are counted, so that nobody can keep everyone busy for ever at your cost. */
const tasksLeft = () => Math.max(0, (store.settings.maxTasks ?? 40) - (office.day?.on === new Date().toDateString() ? office.day.n : 0));
function countOwn() {
  if (!tasksLeft()) throw new Error(`The team has reached the ${store.settings.maxTasks} tasks it may give itself in a day. Do the work yourself, or say in your report what is left.`);
  const on = new Date().toDateString();
  office.day = { on, n: (office.day?.on === on ? office.day.n : 0) + 1 };
}
const originOf = (t) => `Given to ${nameOf(t.to)} by ${nameOf(t.by)}.${t.why ? ` Why: ${t.why}` : ''}`;

async function startWork(id, taskId) {
  const t = task(taskId);
  const a = agent(id);
  Object.assign(t, { status: 'working', steps: [], advice: [], error: null, link: null, question: null, job: uid() });
  changed();
  const out = await think(a, {
    id: t.job, kind: 'work', task: { title: t.title, brief: t.brief, origin: originOf(t) },
    inputs: t.after.map(task).filter(Boolean).map((x) => ({ title: x.title, from: nameOf(x.to), result: x.result })),
  }, { task: t, onStep: (text) => { t.steps.push(text); if (text.startsWith('Opening ')) browsing.add(id); if (t.steps.length > 200) t.steps.shift(); changed(); } });
  t.question = null;
  questions.delete(t.id);
  if (out.stopped) t.status = 'stopped';
  else if (out.error) Object.assign(t, { status: 'failed', error: out.error, link: out.link });
  else Object.assign(t, { status: 'done', result: out.result, via: out.via });
  const bot = sim.bots.get(id);
  if (bot && agent(id)) {
    sim.finish(id, t.status === 'done' ? `Done: ${t.title}` : '');
    if (t.status === 'done') {
      bot.cheer = true;
      setTimeout(() => (bot.cheer = false), 2200);
      addLine(id, 'note', `Finished “${t.title}”.`, t.id);
      notify(`${a.name} finished`, t.title);
    } else if (t.status === 'failed') {
      addLine(id, 'note', `Could not finish “${t.title}”. ${t.error}`, t.id);
      notify(`${a.name} is stuck`, t.error);
    }
  }
  changed();
}

function stopTask(t, why = 'You stopped this.') {
  if (t.job) desk.stop({ id: t.job });
  Object.assign(t, { status: 'stopped', error: why, question: null });
  changed();
}
function answerTask(t, text) {
  questions.get(t.id)?.(text);
  questions.delete(t.id);
  Object.assign(t, { status: 'working', question: null });
  sim.bots.get(t.to).asking = false;
  changed();
}

/** Lets someone think: one job for the AI, with their progress and everything they do in the office. */
async function think(a, data, { task: t = null, words = '', onText, onStep } = {}) {
  const id = data.id ?? uid();
  live.set(id, async (e) => {
    if (e.type === 'text') onText?.(e);
    if (e.type === 'step') onStep?.(e.text);
    if (e.type === 'usage') setSettings({ usage: e.usage });
    if (e.type !== 'call') return;
    let out;
    try { out = { text: await ACTIONS[e.name](e.input, { a, t, words, job: id }) }; } catch (err) { out = { error: err.message }; }
    desk.answer({ id, call: e.call, ...out });
  });
  const out = await desk.job({ ...data, id, brain: a.brain, effort: a.effort, me: card(a), team: roster(), leads: leads(a), asked: words || t?.asked });
  live.delete(id);
  for (const x of approvals.filter((y) => y.job === id)) x.answer({ ok: false }, true);
  return out;
}

// ---------- what agents can do in the office ----------
const colleague = (a, who) => {
  const mate = byName(who);
  if (!mate) throw new Error(`Nobody called ${who} works here.`);
  if (mate === a) throw new Error('That is you.');
  return mate;
};
/** Walks a to b. Resolves on arrival, or after a while if the way is long or blocked. */
const visit = (a, mate, step) => Promise.race([wait(25000), new Promise((r) => sim.errand(a.id, { to: { person: mate.id }, secs: 4, ...step, onArrive: r, lost: r }))]);
const says = (id, text, secs = Math.min(9, 2.5 + text.length / 22)) => { const bot = sim.bots.get(id); if (bot) sim.say(bot, text.length > 150 ? `${text.slice(0, 150).replace(/\s+\S*$/, '')}…` : text, secs); return secs; };
const need = (kind, what) => { if (!layout.spots.some((s) => s.kind === kind)) throw new Error(`There is no ${what} in this office. It can be added under Layout.`); };

const BREAKS = {
  coffee: [/cof|tea|drink/i, 'coffee', 'cafeteria', 'Having a coffee', { mood: 'drink', prop: 'mug', secs: 12 }],
  lunch: [/lunch|cafe|canteen|eat/i, 'lunch', 'cafeteria', 'Eating', { mood: 'eat', secs: 18 }],
  toilet: [/toilet|wash|bath|rest ?room/i, 'toilet', 'toilet', 'In the toilet', { mood: 'toilet', prop: 'phone', secs: 9 }],
  lounge: [/lounge|break|rest|relax|charg/i, 'rest', 'lounge', 'Having a rest', { mood: 'nap', secs: 20 }],
};

// ---------- who runs things when the boss is away ----------
/** HR and the people who lead others hire, and hand out work. */
const leads = (a) => !!(a.chief || a.lead || a.dept === 'HR' || /\b(hr|human resources|recruit\w*|manager|head|director|chief|founder)\b/i.test(a.role));
const openings = () => (store.settings.hiring === false ? 0 : Math.max(0, (store.settings.maxPeople ?? 30) - office.team.length));
function welcome(p, by, why = '') {
  addLine('office', 'note', `${by.name} hired ${p.name} as ${p.role} in ${p.dept}.${why ? ` Why: ${why}` : ''}`);
  addLine(p.id, 'note', `${by.name} hired you as ${p.role}.${why ? ` Why: ${why}` : ''}`);
  toast(`${p.name} joined ${p.dept} as ${p.role}.`);
}

/** by lets people go, because the boss said so. Nobody leaves when one of the names is wrong. */
function dismiss(names, by, why = '') {
  const who = [...new Set(names.map((name) => colleague(by, name)))];
  for (const p of who) {
    says(p.id, 'Goodbye, everyone!', 6);
    letGo(p.id, true);
  }
  const all = new Intl.ListFormat('en').format(who.map((p) => p.name));
  addLine('office', 'note', `${by.name} let ${all} go.${why ? ` Why: ${why}` : ''} You can bring them back under Company, People.`);
  addLine(by.id, 'note', `You let ${all} go because ${boss()} told you to.`);
  return all;
}

/** Turns a plan into new people and tasks, and says goodbye to those who leave. own: nobody asked for it, so the limits for the team's own decisions count. */
function handOut({ hires = [], tasks = [], leavers = [] }, a, why, own = false) {
  if (leavers.length && !own) try { dismiss(leavers, a); } catch (err) { fail('office', err.message); }
  const renamed = {}; // a hire may get another name when theirs is taken
  for (const p of hires) {
    try {
      if ((own || store.settings.hiring !== false) && !openings()) throw new Error(`Nobody else can be hired: the company is at the ${store.settings.maxPeople ?? 30} people you allow. Change it under Company.`);
      const joined = hire(p);
      renamed[p.name.toLowerCase()] = joined.id;
      welcome(joined, a);
    } catch (err) { fail('office', err.message); break; }
  }
  const made = [];
  for (const t of tasks) {
    try { if (own) countOwn(); } catch { break; }
    const to = renamed[t.assignee.toLowerCase()] ?? byName(t.assignee)?.id ?? a.id;
    // Only earlier tasks count, so two tasks can never wait for each other.
    const after = t.after.filter((n) => Number.isInteger(n) && n >= 0 && n < made.length).map((n) => made[n].id);
    made.push(addTask({ title: t.title, brief: t.brief, to, after, by: to === a.id && !own ? 'boss' : a.id, ...why }));
  }
  if (made.length) addLine('office', 'note', made.map((t) => `${nameOf(t.to)}: ${t.title}`).join('\n'));
  return made;
}

let looking = false; // the chief is thinking about what comes next
let notBefore = Date.now() + 15_000;
/** When everything is finished, the chief looks at the company's goals and hands out the next work. */
async function lookAhead() {
  const a = chief();
  if (looking || !a || Date.now() < notBefore || store.settings.auto === false || !office.goals || office.rest || !mainAI()) return;
  if (office.tasks.some((t) => ['working', 'asking'].includes(t.status) || ready(t))) return;
  const last = office.tasks.filter((t) => t.status !== 'waiting').slice(-3);
  if (last.length === 3 && last.every((t) => t.status === 'failed')) return rest('The last three tasks failed, so the team has stopped to wait for you. Press Carry on when it is sorted out.');
  if (!tasksLeft()) return rest(`The team has given itself ${store.settings.maxTasks} tasks today, which is the most you allow. Press Carry on tomorrow, or raise it under Company.`, true);
  looking = true;
  renderDock();
  says(a.id, 'Everything is done. What is next?', 6);
  const done = office.tasks.filter((t) => t.status === 'done').slice(-12).map((t) => `“${t.title}” (${nameOf(t.to)}): ${t.result.slice(0, 1200)}`).join('\n\n');
  const out = await think(a, {
    kind: 'plan', departments: deptNames(), history: [], text: office.goals, goals: office.goals, openings: openings(),
    now: `The board: ${taskLines(office.tasks.slice(-40))}.\nThe team may give itself ${tasksLeft()} more tasks today.\n\nLatest results:\n${done || 'none yet'}`,
  });
  looking = false;
  notBefore = Date.now() + 30_000;
  if (!out.stopped && out.error) { notBefore = Date.now() + 10 * 60_000; fail('office', out.error, out.link); return renderDock(); }
  if (out.stopped) return renderDock();
  const { reply: words, done: reached } = out.result;
  const made = reached ? [] : handOut(out.result, a, { why: words, asked: office.goals }, true);
  reply('office', a, words);
  if (!made.length) rest(words);
  changed();
}
/** The team waits for the boss. words: what the boss should know. */
function rest(words, daily = false) {
  office.rest = { words, on: daily ? new Date().toDateString() : '' };
  notify('Your team is waiting for you', words);
  changed();
}
function carryOn() { office.rest = null; notBefore = 0; changed(); lookAhead(); }
setInterval(() => {
  if (office.rest?.on && office.rest.on !== new Date().toDateString()) office.rest = null; // a new day, a new allowance
  lookAhead();
}, 5000);

const ACTIONS = {
  /** Something critical. The answer goes back as JSON to the part of the app that guards it. */
  approve(request, { a, t, job }) {
    return new Promise((done) => {
      const bot = sim.bots.get(a.id);
      const it = { who: a.id, job, t, request };
      it.answer = (answer, silent) => {
        if (!approvals.includes(it)) return;
        approvals.splice(approvals.indexOf(it), 1);
        if (bot && !needsYou(a.id)) bot.asking = false;
        if (!silent) addLine(a.id, 'note', `${boss()} ${answer.ok ? `allowed it${answer.all ? ' for this task' : ''}` : 'said no'}: ${request.what}`);
        done(JSON.stringify(answer));
        changed();
        renderTalk(a.id);
      };
      approvals.push(it);
      if (bot) bot.asking = true;
      says(a.id, `Is this OK? ${request.what}`, 12);
      notify(`${a.name} needs your OK`, request.what);
      if (store.settings.speak) speak(`${request.what}. Is that OK?`, a.name, LANGUAGES[store.settings.language]);
      changed();
      renderTalk(a.id);
    });
  },

  async hire_colleague({ role, dept, name, brief, why }, { a, words }) {
    if (!leads(a)) throw new Error('Only HR and the people who lead others hire. Ask one of them.');
    const asks = store.settings.hiring === false; // then only the boss's own words in a chat count
    if (asks && !words) throw new Error(`${boss()} does the hiring. Say who you would need and why.`);
    if (!asks && !openings()) throw new Error(`The company has the ${store.settings.maxPeople ?? 30} people ${boss()} allows. Give the work to someone who is here.`);
    const hr = office.team.find((x) => x !== a && (x.dept === 'HR' || /\b(hr|recruit\w*)\b/i.test(x.role)));
    if (hr && a.dept !== 'HR') {
      await visit(a, hr, { label: `Asking ${hr.name} to hire someone`, say: `We need a ${role.toLowerCase()}. ${why}`, secs: 5 });
      if (agent(hr.id)) says(hr.id, 'I know just the person. They can start right away.', 4);
    }
    const p = hire({ role, dept, name, brief });
    welcome(p, a, why);
    return `${p.name} has joined ${p.dept} as ${p.role}. Give them their work with create_task.`;
  },

  dismiss_colleague({ who, why }, { a, words }) {
    if (!leads(a)) throw new Error('Only HR and the people who lead others let people go. Ask one of them.');
    if (!words) throw new Error(`Only ${boss()} decides who leaves. Say whom you would let go, and why.`);
    return `${dismiss(who, a, why)} left the company just now. ${boss()} can bring them back under Company, People.`;
  },

  create_task({ title, brief, assignee, after = [] }, { a, words, t }) {
    const to = byName(assignee);
    if (!to) throw new Error(`Nobody called ${assignee} works here.`);
    const first = after.map((name) => {
      const found = office.tasks.findLast((x) => x.title.toLowerCase() === name.trim().toLowerCase());
      if (!found) throw new Error(`There is no task called “${name}” on the board.`);
      return found.id;
    });
    if (!words) countOwn();
    addTask({ title, brief, to: to.id, after: first, by: to === a ? 'boss' : a.id, why: words ? `${boss()} said: “${words.slice(0, 400)}”` : t ? `It is part of “${t.title}”.` : '', asked: words || t?.asked });
    return `Added to the board for ${to.name}. ${to === a ? 'You start it when you are back at your desk.' : `${to.name} starts it when free.`}`;
  },

  async ask_colleague({ who, question }, { a, t, job }) {
    const mate = colleague(a, who);
    let talking = true;
    const there = visit(a, mate, { label: `Asking ${mate.name} for advice`, say: question, wait: () => talking });
    const out = await think(mate, { kind: 'advise', parent: job, from: card(a), question, about: t?.title, now: situation(mate) });
    if (out.error) { talking = false; throw new Error(`${mate.name} could not answer. ${out.error}`); }
    await there;
    const secs = says(mate.id, out.result);
    setTimeout(() => { talking = false; says(a.id, 'Thanks, that helps!', 2.5); }, secs * 1000);
    t?.advice.push({ who: mate.name, question, answer: out.result });
    addLine(a.id, 'note', `You asked ${mate.name}: ${question}\n${mate.name} said: ${out.result}`);
    addLine(mate.id, 'note', `${a.name} asked you: ${question}\nYou said: ${out.result}`);
    return `${mate.name} says: ${out.result}`;
  },

  async tell_colleague({ who, message }, { a }) {
    const mate = colleague(a, who);
    visit(a, mate, { label: `Talking to ${mate.name}`, say: message, secs: 5 }).then(() => {
      if (!agent(mate.id)) return;
      addLine(mate.id, 'note', `${a.name} told you: ${message}`);
      addLine(a.id, 'note', `You told ${mate.name}: ${message}`);
      setTimeout(() => says(mate.id, 'Got it, thanks!', 3), 3000);
    });
    return `You are walking over to ${mate.name} now, and will tell them when you get there.`;
  },

  async ask_for_work({ who }, { a, job }) {
    const giver = colleague(a, who);
    let talking = true;
    const there = visit(a, giver, { label: `Getting a new task from ${giver.name}`, say: 'What should I work on next?', wait: () => talking });
    const goals = (office.chats.office ?? []).filter((l) => l.who === 'boss').slice(-6).map((l) => `“${l.text}”`).join('; ') || 'nothing yet';
    const out = await think(giver, { kind: 'assign', parent: job, from: card(a), now: `${situation(giver)}\nWhat ${boss()} asked the office for lately: ${goals}.\nThe board: ${taskLines(office.tasks.slice(-30))}.` });
    if (out.error) { talking = false; throw new Error(`${giver.name} could not answer. ${out.error}`); }
    await there;
    const { reply, title, brief, why } = out.result;
    setTimeout(() => (talking = false), says(giver.id, reply) * 1000);
    addLine(giver.id, 'note', `${a.name} came for work. You said: ${reply}`);
    if (!title.trim()) return `${giver.name} says: ${reply} There is no new task.`;
    addTask({ title, brief: brief || title, to: a.id, by: giver.id, why });
    addLine(a.id, 'note', `${giver.name} gave you a task: ${title}`);
    return `${giver.name} says: ${reply} Your new task is “${title}”. Why: ${why} You start it when you are back at your desk.`;
  },

  bring({ thing }, { a }) {
    need('boss', 'boss’s office');
    const paper = /file|report|folder|paper|document|print/i.test(thing);
    if (!paper) need('coffee', 'cafeteria');
    const what = `${/^(an?|the|some|your|my) /i.test(thing) ? '' : 'the '}${thing}`;
    if (!paper) sim.errand(a.id, { to: { kind: 'coffee' }, label: `Getting ${what} for you`, secs: 5, mood: 'stand', prop: null });
    sim.errand(a.id, {
      to: { boss: true }, label: `Bringing you ${what}`, say: `Here you are, ${boss()}: ${thing.replace(/^(an?|the|some) /i, '')}.`, secs: 7, prop: paper ? 'folder' : 'mug', mood: 'stand',
      onArrive: () => { addLine(a.id, 'note', `Brought you ${what}.`); toast(`${a.name} is in your office with ${what}.`); },
      lost: () => addLine(a.id, 'note', `Could not get to your office with ${what}.`),
    });
    return `You are on your way ${paper ? 'to' : 'to the coffee counter, and then to'} the boss's office. It takes a minute, so it is not there yet.`;
  },

  go_to({ place }, { a }) {
    const p = place.trim();
    const mate = byName(p);
    const bot = sim.bots.get(a.id);
    if (/^(my |your |own )?desk$/i.test(p)) {
      called.delete(a.id);
      bot.errands.length = 0;
      bot.until = sim.now;
      return 'You are going back to your desk.';
    }
    if (/\bboss\b|^my office$/i.test(p)) {
      need('boss', 'boss’s office');
      sim.errand(a.id, { to: { boss: true }, label: 'In your office', say: `You wanted to see me, ${boss()}?`, secs: 20, mood: 'stand', wait: () => open === a.id });
      return `You are walking to ${boss()}'s office now.`;
    }
    if (mate && mate !== a) {
      visit(a, mate, { label: `Visiting ${mate.name}`, say: 'Do you have a minute?', secs: 8 }).then(() => setTimeout(() => says(mate.id, `Sure, ${a.name}. What’s up?`, 4), 1500));
      return `You are walking over to ${mate.name} now.`;
    }
    const same = (x) => x && x.toLowerCase() === p.toLowerCase().replace(/^the /, '').replace(/ (department|dept|room|team|office)$/, '');
    const room = layout.rooms.find((r) => same(r.dept) || same(r.title) || same(roomName(r)));
    const rest = Object.values(BREAKS).find(([re]) => re.test(p));
    if (rest && !(room && hasDesks(room))) {
      const [, kind, where, label, step] = rest;
      need(kind, where);
      sim.errand(a.id, { to: { kind }, label, ...step });
      if (kind === 'toilet') sim.errand(a.id, { to: { kind: 'sink' }, label: 'Washing hands', mood: 'wash', secs: 3 });
      return `You are on your way there now (${label.toLowerCase()}).`;
    }
    if (!room) throw new Error(`There is no ${p} in this office. The rooms are: ${[...new Set(layout.rooms.map((r) => r.title))].join(', ')}.`);
    sim.errand(a.id, { to: { room: room.id }, label: `Visiting ${room.title}`, say: 'Hello! The boss sent me.', secs: 9 });
    return `You are walking to ${room.title} now.`;
  },

  stop_task({ title }, { a }) {
    const mine = office.tasks.filter((t) => t.to === a.id && ['working', 'asking', 'waiting'].includes(t.status));
    const t = mine.find((x) => x.title.toLowerCase() === title.trim().toLowerCase()) ?? (mine.length === 1 ? mine[0] : null);
    if (!t) throw new Error(mine.length ? `Which one? Your open tasks: ${mine.map((x) => x.title).join('; ')}.` : 'You have no open task.');
    stopTask(t);
    return `Stopped “${t.title}”.`;
  },

  async ask_boss({ question }, { a, t, job }) {
    const c = chief();
    if (store.settings.auto !== false && c && c !== a && mainAI()) {
      let talking = true;
      const there = visit(a, c, { label: `Asking ${c.name} to decide`, say: question, wait: () => talking });
      const out = await think(c, { kind: 'settle', parent: job, from: card(a), question, about: t.title, brief: t.brief, now: situation(c) });
      const { boss: critical, answer } = out.result ?? {};
      if (!out.error && !critical && answer.trim()) {
        await there;
        setTimeout(() => (talking = false), says(c.id, answer) * 1000);
        t.advice.push({ who: c.name, question, answer });
        addLine(a.id, 'note', `You asked ${c.name}: ${question}\n${c.name} said: ${answer}`);
        addLine(c.id, 'note', `${a.name} asked you: ${question}\nYou said: ${answer}`);
        return `${c.name} decided this for ${boss()}: ${answer}`;
      }
      talking = false;
    }
    Object.assign(t, { status: 'asking', question });
    sim.bots.get(a.id).asking = true;
    says(a.id, question, 12);
    addLine(a.id, 'agent', question);
    notify(`${a.name} has a question`, question);
    if (store.settings.speak) speak(question, a.name, LANGUAGES[store.settings.language]);
    changed();
    return new Promise((done) => questions.set(t.id, done));
  },
};

// ---------- talking ----------
function addLine(id, who, text, taskId) {
  const lines = (office.chats[id] ??= []);
  lines.push({ who, text, ...(taskId && { task: taskId }) });
  if (lines.length > 300) lines.splice(0, lines.length - 300);
  save();
  renderTalk(id);
}
const history = (id) => {
  const lines = (office.chats[id] ?? []).filter((l) => l.text.trim() && !l.bad).slice(-30);
  while (lines.length && lines[0].who === 'agent') lines.shift(); // a conversation starts with somebody else
  return lines.map((l) => (l.who === 'agent' ? { role: 'assistant', content: l.text } : { role: 'user', content: l.who === 'note' ? `<event>${l.text}</event>` : l.text }));
};
/** link: the page where the boss can put it right. */
function fail(id, text, link) {
  addLine(id, 'note', text);
  Object.assign(office.chats[id].at(-1), { bad: true, link });
  renderTalk(id);
}
const taskLines = (list) => list.map((t) => `"${t.title}" (${nameOf(t.to)}): ${LABEL[t.status].toLowerCase()}${t.steps.length && t.status === 'working' ? `, now ${t.steps.at(-1)}` : ''}`).join('; ') || 'none';

/** For the people who lead: who has work and who does not. */
const teamNow = () => `The team right now:\n${office.team.map((a) => `- ${a.name}: ${sim.status(a.id, nameOf).doing.toLowerCase()}. Open tasks: ${taskLines(office.tasks.filter((t) => t.to === a.id && ['working', 'asking', 'waiting'].includes(t.status)))}`).join('\n')}`;

/** What someone knows about their own situation. */
function situation(a) {
  const s = sim.status(a.id, nameOf);
  const mine = office.tasks.filter((t) => t.to === a.id);
  const wants = approval(a.id)?.request;
  const some = [...mine.filter((t) => ['working', 'asking', 'waiting'].includes(t.status)), ...mine.filter((t) => ['done', 'stopped', 'failed'].includes(t.status)).slice(-4)];
  return `It is ${new Date().toLocaleString('en', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}. You are: ${s.doing[0].toLowerCase()}${s.doing.slice(1)}${s.place ? ` (${s.place})` : ''}.${wants ? `\nYou asked ${boss()} for permission: ${wants.what}${wants.detail ? ` (${wants.detail.slice(0, 300)})` : ''}. You wait until they say yes or no, or press a button.` : ''}
Your tasks:
${some.map((t) => `- “${t.title}”: ${LABEL[t.status].toLowerCase()}${t.status === 'working' ? `, now ${t.steps.at(-1) ?? 'getting started'}` : ''}. Given to you by ${nameOf(t.by)} ${ago(t.at)}.${t.why ? ` Why: ${t.why}` : ' No reason was given.'} What to do: ${t.brief.slice(0, 500)}${t.error ? ` ${t.error}` : ''}`).join('\n') || '- none'}`;
}

async function talkTo(id, text) {
  const a = agent(id);
  const bot = sim.bots.get(id);
  const asking = office.tasks.find((t) => t.to === id && t.status === 'asking');
  addLine(id, 'boss', text);
  const said = approval(id) ? verdict(text) : null;
  if (said !== null) return approval(id).answer(said ? { ok: true } : { ok: false, words: /\s/.test(text.trim()) ? text : '' });
  if (asking && !/\?\s*$/.test(text)) return answerTask(asking, text); // a question back is answered first
  const past = history(id).slice(0, -1);
  const t = taskOf(id) ?? office.tasks.find((x) => x.to === id && x.status === 'waiting');
  const mine = office.tasks.filter((x) => x.to === id);
  const line = speaking(id, bot);
  const results = mine.filter((x) => x.result).slice(-2).map((x) => `\nYour report on “${x.title}”:\n${x.result.slice(0, 6000)}`).join('');
  const out = await think(a, {
    kind: 'chat', history: past, text, openings: openings(), now: `${situation(a)}${results}${leads(a) ? `\n\n${teamNow()}` : ''}`,
    facts: { doing: sim.status(id, nameOf).doing, task: t && { title: t.title, by: nameOf(t.by), why: t.why, step: t.steps.at(-1) }, waiting: mine.filter((x) => x.status === 'waiting' && x !== t).length },
  }, { words: text, onText: line.hear, onStep: line.step });
  await line.finish(out.result?.trim());
  if (!agent(id)) return;
  if (out.error) return fail(id, out.error, out.link);
  reply(id, a, out.result.trim() || 'On it.');
}

function reply(chat, a, text) {
  addLine(chat, 'agent', text);
  says(a.id, text);
  if (store.settings.speak) speak(text, a.name, LANGUAGES[store.settings.language]);
}

/** The boss speaks to the whole office. The chief of staff answers and hands out work. */
async function tellOffice(text) {
  const a = chief();
  $('log').hidden = false;
  addLine('office', 'boss', text);
  if (!a) return fail('office', 'Nobody works here yet. Hire someone first.');
  const past = history('office').slice(0, -1);
  says(a.id, 'Let me think…', 30);
  const line = speaking('office', sim.bots.get(a.id));
  office.rest = null; // somebody is back
  const out = await think(a, {
    kind: 'plan', departments: deptNames(), history: past, text, openings: openings(),
    now: `${teamNow()}\n\nAll open tasks: ${taskLines(office.tasks.filter((t) => t.status !== 'done').slice(-20))}.${office.goals ? ` The company's goals: ${office.goals}` : ''}`,
  }, { words: text, onText: line.hear, onStep: toast });
  if (!out.result) { await line.finish(); says(a.id, '', 0); }
  if (out.error) return fail('office', out.error, out.link);
  const made = handOut(out.result, a, { why: `${boss()} told the office: “${text.slice(0, 400)}”`, asked: text });
  await line.finish(out.result.reply);
  reply('office', a, out.result.reply || 'Done.');
  if (made.length && !open) show('work');
}

// ---------- panels ----------
const LABEL = { waiting: 'Waiting', working: 'Working', asking: 'Needs you', done: 'Done', stopped: 'Stopped', failed: 'Failed' };
let tab = 'team';
let open = null; // agent whose chat is showing

function show(name) {
  setOpen(null);
  tab = name;
  renderDock();
}
function setOpen(id) {
  if (open && sim.bots.get(open)) sim.bots.get(open).attending = false;
  open = id;
  world.selected = id;
  if (id && sim.bots.get(id)) sim.bots.get(id).attending = true;
}
function openAgent(id) {
  if (!agent(id)) return;
  setOpen(id);
  $('log').hidden = true;
  world.focus(id);
  renderDock();
  $('dock').querySelector('textarea')?.focus();
}

function changed() {
  save();
  if (open) renderWho();
  else renderDock();
  renderStrip();
}

// ---------- the strip along the top ----------
const FEW = 24; // models listed per provider in the quick menu
function renderStrip() {
  const { usage, limit = {} } = store.settings;
  const main = mainAI();
  const busy = office.tasks.filter((t) => t.status === 'working' || t.status === 'asking').length;
  $('count').textContent = `${office.team.length} ${office.team.length === 1 ? 'person' : 'people'}, ${busy} working`;

  const picker = $('model');
  $('connect').hidden = !!main;
  picker.hidden = !main;
  if (main && document.activeElement !== picker) {
    const groups = connected().map((p) => {
      const few = p.models.slice(0, FEW);
      if (!few.some((m) => m.id === p.model)) few.unshift(p.models.find((m) => m.id === p.model) ?? { id: p.model });
      return h('optgroup', { label: p.name }, few.map((m) => h('option', { value: `${p.id}:${m.id}` }, modelName(m))));
    });
    picker.replaceChildren(...groups, h('option', { value: '+' }, 'More models and AIs…'));
    picker.value = `${main.id}:${main.model}`;
  }
  $('effort').hidden = !main;
  $('effort').value = store.settings.effort;

  const { total } = usage;
  const tokens = total.input + total.output;
  const plan = main?.id === 'chatgpt';
  const [used, max, words] = limit.dollars ? [total.cost, limit.dollars, `${money(total.cost)} of ${money(limit.dollars)}`]
    : limit.tokens ? [tokens, limit.tokens, `${short(tokens)} of ${short(limit.tokens)} tokens`]
      : [0, 0, plan ? 'Using ChatGPT plan' : total.cost || !total.unpriced ? `${money(total.cost)} this month` : `${short(tokens)} tokens this month`];
  $('usage').replaceChildren(...[max ? h('meter', { value: Math.min(used, max), max, high: max * 0.8, optimum: 0, 'aria-hidden': 'true' }) : null, h('span', {}, words)].filter(Boolean));
  $('usage').hidden = !main && !total.requests;
}
$('effort').append(h('option', { value: '' }, 'Automatic effort'), ...Object.entries(EFFORTS).map(([v, t]) => h('option', { value: v }, `${t} effort`)));
$('effort').addEventListener('change', async (e) => {
  const { value } = e.target;
  await configure({ effort: value });
  toast(value ? `Everyone now thinks with ${EFFORTS[value].toLowerCase()} effort.` : 'Everyone now thinks lightly in chats and harder at work.');
});
$('model').addEventListener('change', async (e) => {
  const picked = e.target.value;
  e.target.blur();
  if (picked === '+') { renderStrip(); return openSettings('ai', store.settings.main); }
  const [id, ...model] = picked.split(':');
  const from = store.settings.main;
  await configure({ id, model: model.join(':'), main: id, ...(from !== id && connected().some((p) => p.id === from) && { backup: from }) });
  toast(`Everyone now works with ${modelName(connected().find((p) => p.id === id).models.find((m) => m.id === model.join(':')) ?? { id: model.join(':') })}.`);
});

function renderDock() {
  if (open) return renderAgent();
  const old = $('dock').querySelector('.scroll');
  const top = old?.dataset.tab === tab ? old.scrollTop : 0;
  const asking = approvals.length + office.tasks.filter((t) => t.status === 'asking').length;
  const tabButton = (id, label, badge) =>
    h('button', { role: 'tab', 'aria-selected': String(tab === id), onclick: () => show(id) }, label, badge ? h('i', { 'aria-label': `${badge} need you` }, badge) : null);
  const body = h('div', { class: 'scroll', 'data-tab': tab }, tab === 'team' ? teamList() : workList());
  $('dock').replaceChildren(
    h('div', { class: 'tabs', role: 'tablist' }, tabButton('team', 'Team'), tabButton('work', 'Work', asking)),
    body,
    h('div', { class: 'foot' }, h('div', { class: 'row' },
      h('button', { class: 'btn go', onclick: () => (tab === 'team' ? hireDialog() : taskDialog()) }, tab === 'team' ? 'Hire someone' : 'Give a task'),
      h('button', { class: 'btn', onclick: () => (tab === 'team' ? taskDialog() : desk.reveal({})) }, tab === 'team' ? 'Give a task' : 'Open files folder'))),
  );
  body.scrollTop = top;
  tickLive();
}

function teamList() {
  if (!office.team.length) return h('div', { class: 'empty' }, 'The office is empty. Hire your first colleague to get going.');
  return office.departments.flatMap(({ name: dept, color }) => {
    const people = office.team.filter((a) => a.dept === dept).sort((a, b) => !!b.lead - !!a.lead);
    const swatch = h('span', { class: 'swatch' });
    swatch.style.background = color;
    return [
      h('div', { class: 'dept' }, swatch, h('h3', {}, dept), h('button', { onclick: () => deptDialog(dept), 'aria-label': `Edit ${dept}` }, 'Edit')),
      ...people.map((a) =>
        h('button', { class: 'person', onclick: () => openAgent(a.id) },
          h('span', {}, h('b', {}, a.name), ' ', h('small', {}, a.role + (a.lead ? ', lead' : ''))),
          h('span', { class: 'pill', 'data-pill': a.id }),
          h('span', { class: 'live', 'data-live': a.id }))),
      people.length ? null : h('small', { class: 'hint' }, 'Nobody here yet.'),
    ];
  });
}

/** What the company works towards, and whether the team keeps going by itself. */
function goalsBox() {
  const { auto } = store.settings;
  const toggle = () => configure({ auto: auto === false }).then(renderDock);
  if (!office.goals) {
    return h('div', { class: 'goals' }, h('b', {}, 'Let the team run itself'), h('p', {}, 'Write down what the company should reach. The team then plans, hires and works on its own, and comes to you only for critical things.'),
      h('button', { class: 'btn go', onclick: () => company('running') }, 'Write your goals'));
  }
  const state = auto === false ? 'Paused. The team only does what you ask for.' : office.rest ? office.rest.words : looking ? `${chief().name} is planning what comes next.` : 'The team is working towards your goals by itself.';
  return h('div', { class: 'goals' }, h('p', { class: 'aim' }, office.goals), h('p', {}, state), h('div', { class: 'row' },
    office.rest && auto !== false ? h('button', { class: 'btn go', onclick: carryOn }, 'Carry on') : h('button', { class: 'btn', onclick: toggle }, auto === false ? 'Let them work by themselves' : 'Pause'),
    h('button', { class: 'btn', onclick: () => company('running') }, 'Change goals')));
}

function workList() {
  const wanted = approvals.filter((x) => !x.t).map((x) => h('button', { class: 'task', onclick: () => openAgent(x.who) }, h('b', {}, x.request.what), h('span', { class: 'pill asking' }, LABEL.asking), h('small', {}, nameOf(x.who))));
  return [goalsBox(), ...wanted, ...taskRows()];
}
function taskRows() {
  if (!office.tasks.length) return [h('div', { class: 'empty' }, 'No work yet. Tell the office what you need, or give a task to one person.')];
  const order = { asking: 0, working: 1, failed: 2, stopped: 3, waiting: 4, done: 5 };
  const now = (t) => (approvals.some((x) => x.t === t) ? 'asking' : t.status);
  return [...office.tasks].sort((a, b) => order[now(a)] - order[now(b)] || (a.status === 'done' ? b.at - a.at : a.at - b.at)).map((t) => {
    const waits = t.after.map(task).filter((x) => x && x.status !== 'done');
    const wants = approvals.find((x) => x.t === t);
    const detail = wants ? wants.request.what : t.status === 'asking' ? t.question : t.status === 'waiting' && waits.length ? `Waiting for ${new Intl.ListFormat('en').format([...new Set(waits.map((x) => nameOf(x.to)))])}` : t.status === 'working' ? t.steps.at(-1) ?? 'Getting started' : t.error;
    return h('button', { class: 'task', onclick: () => (now(t) === 'asking' ? openAgent(t.to) : taskView(t)) },
      h('b', {}, t.title), h('span', { class: `pill ${now(t)}` }, LABEL[now(t)]),
      h('small', {}, `${nameOf(t.to)}${detail && t.status !== 'done' ? `: ${detail}` : ''}`));
  });
}

function renderAgent() {
  const a = agent(open);
  const talk = h('div', { class: 'scroll talk', id: 'talk' });
  const form = h('form', { class: 'composer' });
  const quick = ['What are you working on, and why?', 'Bring me a coffee', 'Take a new task from your manager'];
  $('dock').replaceChildren(h('div', { class: 'who', id: 'who' }), talk, h('div', { class: 'foot' },
    h('div', { class: 'quick' }, quick.map((q) => h('button', { type: 'button', onclick: () => talkTo(a.id, q) }, q))), form));
  composer(form, { label: `Talk to ${a.name}`, send: (text) => talkTo(a.id, text) });
  renderWho();
  renderTalk(a.id);
}

function renderWho() {
  const a = agent(open);
  if (!a || !$('who')) return;
  const t = taskOf(a.id);
  const here = called.has(a.id);
  const queued = office.tasks.filter((x) => x.to === a.id && x.status === 'waiting').length;
  $('who').replaceChildren(...[
    h('button', { class: 'back', onclick: () => { world.goHome(); show(tab); } }, '‹ Back to everyone'),
    h('div', {}, h('h2', {}, a.name), h('p', {}, `${a.role}, ${a.dept}${a.lead ? ' lead' : ''}`)),
    h('div', { class: 'now' }, h('span', { class: 'pill', 'data-pill': a.id }), h('span', { 'data-live': a.id })),
    t ? h('p', {}, `Task from ${nameOf(t.by)}: ${t.title}${queued ? `, and ${queued} more waiting` : ''}`) : queued ? h('p', {}, `${queued} waiting`) : null,
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => {
        if (here) called.delete(a.id);
        else if (!layout.spots.some((s) => s.kind === 'boss')) return toast('You have no office to call people to. Add one under Layout.');
        else { called.add(a.id); if (t) toast(`${a.name} will come when this task is done.`); }
        renderWho();
      } }, here ? 'Send back' : 'Call to my office'),
      h('button', { class: 'btn', onclick: () => taskDialog(a.id) }, 'Give a task'),
      h('button', { class: 'btn', onclick: () => hireDialog(a) }, 'Edit'),
      browsing.has(a.id) ? h('button', { class: 'btn', onclick: () => desk.showBrowser({ who: a.name }) }, 'See their browser') : null,
      t ? h('button', { class: 'btn bad', onclick: () => stopTask(t) }, 'Stop work') : null),
  ].filter(Boolean));
  tickLive();
}

/** Keeps "where are they now" text current without rebuilding the panel. */
function tickLive() {
  for (const el of document.querySelectorAll('[data-live]')) {
    const s = sim.status(el.dataset.live, nameOf);
    const t = taskOf(el.dataset.live);
    const wants = approval(el.dataset.live);
    const text = wants ? `Needs your OK: ${wants.request.what}` : t?.status === 'working' && sim.bots.get(el.dataset.live)?.act !== 'errand' ? t.steps.at(-1) ?? 'Getting started' : s.doing;
    if (el.textContent !== text) el.textContent = text;
  }
  for (const el of document.querySelectorAll('[data-pill]')) {
    const state = needsYou(el.dataset.pill) ? 'asking' : taskOf(el.dataset.pill)?.status;
    const text = state ? LABEL[state] : sim.status(el.dataset.pill, nameOf).place || 'Arriving';
    if (el.textContent !== text) el.textContent = text;
    el.className = `pill ${state ?? ''}`;
  }
}
setInterval(tickLive, 400);

/** What someone wants to do, word for word, with the buttons to decide. Made once, so a click is never lost to a redraw. */
function approvalCard(it) {
  const { what, detail, diff, all, why } = it.request;
  const lines = (detail ?? '').split('\n').map((l) => h('span', { class: diff ? { '+': 'add', '-': 'cut' }[l[0]] : null }, `${l}\n`));
  return (it.card ??= h('div', { class: 'ask', role: 'group', 'aria-label': 'Needs your OK' },
    h('b', {}, `${nameOf(it.who)} wants to: ${what}`),
    why ? h('p', {}, `Why it needs you: ${why}`) : null,
    detail ? h('pre', { tabindex: 0 }, lines) : null,
    h('div', { class: 'row' },
      h('button', { class: 'btn go', onclick: () => it.answer({ ok: true }) }, 'Allow'),
      all ? h('button', { class: 'btn', title: `Covers ${all}`, onclick: () => it.answer({ ok: true, all: true }) }, 'Allow for this task') : null,
      h('button', { class: 'btn bad', onclick: () => it.answer({ ok: false }) }, 'Don’t allow')),
    all ? h('small', {}, `“For this task” covers ${all}.`) : null));
}

const talkBox = (id) => (id === 'office' ? $('log') : id === open ? $('talk') : null);
const atEnd = (box) => box.scrollHeight - box.scrollTop - box.clientHeight < 80;
function fillDraft(el, { text, step }) {
  if (text) el.innerHTML = markdown(text);
  else el.replaceChildren(h('span', { class: 'dots' }, step || 'Thinking'));
  return el;
}
/** Only the line being spoken changes, many times a second. */
function renderDraft(id) {
  const box = talkBox(id);
  const el = box?.querySelector('.draft');
  if (!el || !drafts[id]) return;
  const stick = atEnd(box);
  fillDraft(el, drafts[id]);
  if (stick) box.scrollTop = box.scrollHeight;
}

const pieces = new Intl.Segmenter(undefined, { granularity: 'word' });
/** Shows a reply while it is being written. It arrives in bursts and appears word by word, faster when there is much to catch up on. */
function speaking(id, bot) {
  const d = (drafts[id] = { text: '', step: '' });
  let waiting = [];
  let empty;
  let last = performance.now();
  const add = (text) => waiting.push(...Array.from(pieces.segment(text), (s) => s.segment));
  const timer = setInterval(() => {
    const now = performance.now();
    const n = Math.max(1, Math.round((waiting.length * (now - last)) / 1000));
    last = now;
    if (!waiting.length) return empty?.();
    d.text += waiting.splice(0, n).join('');
    if (bot) sim.say(bot, d.text.length > 140 ? d.text.slice(-140).replace(/^\S*\s/, '') : d.text, 3); // the end of it, from a whole word on
    renderDraft(id);
  }, 35);
  renderTalk(id);
  return {
    hear({ delta = '', reset }) {
      if (reset) { waiting = []; d.text = ''; renderDraft(id); }
      add(delta);
    },
    /** What they do meanwhile. Long ones are notices about the AI. */
    step(text) { d.step = text.length < 90 ? text : ''; if (!d.text) renderDraft(id); },
    /** Resolves when all of it is on screen, or at once when there is nothing to say. */
    async finish(text) {
      if (text && !d.text && !waiting.length) add(text); // this AI sent it in one go
      if (text) await new Promise((done) => (empty = done));
      clearInterval(timer);
      if (drafts[id] === d) delete drafts[id];
      renderTalk(id);
    },
  };
}

function renderTalk(id) {
  const box = talkBox(id);
  if (!box) return;
  const lines = office.chats[id] ?? [];
  const stick = atEnd(box);
  const rows = lines.slice(-80).map((l) => {
    const el = h('div', { class: `msg ${l.who}${l.bad ? ' bad' : ''}` });
    // Notes are kept as the agent knows them. "You" there is the agent, so say who for the boss.
    if (l.who === 'agent') { el.classList.add('md'); el.innerHTML = markdown(l.text); }
    else el.textContent = l.who === 'note' && id !== 'office' ? l.text.replace(/^You (asked|told|said)/gm, `${nameOf(id)} $1`).replace(/\b(asked|told|gave) you\b/, `$1 ${nameOf(id)}`).replace(/\. You said:/, `. ${nameOf(id)} said:`) : l.text;
    if (l.task && task(l.task)) el.append(h('br'), h('button', { class: 'btn', onclick: () => taskView(task(l.task)) }, task(l.task).status === 'done' ? 'See the result' : 'See the task'));
    if (l.link) el.append(h('br'), webButton(l.link, 'Open the billing page'));
    return el;
  });
  if (drafts[id]) rows.push(fillDraft(h('div', { class: 'msg agent md draft' }), drafts[id]));
  rows.push(...approvals.filter((x) => x.who === id).map(approvalCard));
  if (!rows.length) rows.push(h('div', { class: 'msg note' }, id === 'office' ? '' : `Say hello to ${nameOf(id)}, ask how it is going, or hand over some work.`));
  if (id === 'office') box.replaceChildren(h('div', { class: 'talk' }, rows.slice(-12)));
  else box.replaceChildren(...rows);
  if (stick || drafts[id]?.text === '') box.scrollTop = box.scrollHeight;
}

/** Text box with microphone. Enter sends, Shift+Enter makes a new line. */
function composer(form, { label, send, speaker }) {
  const input = h('textarea', { rows: 1, placeholder: label, 'aria-label': label });
  const submit = (text) => { if (text.trim()) { input.value = ''; send(text.trim()); } };
  const mic = h('button', { type: 'button', class: 'icon', 'aria-label': 'Speak', title: 'Speak', onclick: async () => {
    if (isListening()) return stopListening();
    mic.classList.add('on');
    mic.setAttribute('aria-label', 'Finish speaking');
    try {
      const text = await listen(store.settings.language, (s) => (input.placeholder = s));
      if (text) submit(text);
      else toast('I did not hear anything. Try again a little closer to the microphone.');
    } catch (err) { toast(err.message); }
    mic.classList.remove('on');
    mic.setAttribute('aria-label', 'Speak');
    input.placeholder = label;
  } }, ICON.mic());
  const sound = speaker && h('button', { type: 'button', class: 'icon', onclick: async () => { await configure({ speak: !store.settings.speak }); if (!store.settings.speak) speechSynthesis.cancel(); } });
  const draw = () => {
    sound.replaceChildren(store.settings.speak ? ICON.sound() : ICON.muted());
    sound.title = store.settings.speak ? 'Replies are read aloud' : 'Replies are silent';
    sound.setAttribute('aria-label', `Read replies aloud: ${store.settings.speak ? 'on' : 'off'}`);
  };
  if (sound) { draw(); store.onChange.push(draw); }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(input.value); } });
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(input.value); });
  form.replaceChildren(...[mic, input, sound, h('button', { class: 'btn go' }, 'Send')].filter(Boolean));
  return input;
}

// ---------- dialogs ----------
function brainSelect(value) {
  const { providers } = store.settings;
  const [id] = value.split(':');
  return h('select', { name: 'brain', value },
    h('option', { value: 'auto' }, 'Same as everyone'),
    providers.filter((p) => p.connected || p.id === id).map((p) => h('optgroup', { label: p.connected ? p.name : `${p.name} (not connected)` },
      h('option', { value: p.id }, `Whatever ${p.name} is set to`),
      [...new Map([...p.models.slice(0, FEW), ...(value.includes(':') && p.id === id ? [{ id: value.slice(id.length + 1) }] : [])].map((m) => [m.id, m])).values()].map((m) => h('option', { value: `${p.id}:${m.id}` }, modelName(m))))));
}

const effortSelect = (value = '') => options(EFFORTS, { name: 'effort', value }, 'Same as everyone');

/** back: the screen to return to. */
function hireDialog(a = null, { room, back } = {}) {
  const role = h('input', { name: 'role', required: true, maxlength: 60, value: a?.role ?? '', placeholder: 'Pick one above or type any job' });
  const brief = h('textarea', { name: 'brief', maxlength: 4000, value: a?.brief ?? '', placeholder: 'What are they good at? How should they behave?' });
  const dept = h('select', { name: 'dept' }, deptNames().map((d) => h('option', { value: d }, `${d}${d === a?.dept ? '' : freeDesks(d) > 0 ? `, ${freeDesks(d)} free` : ', gets a new room'}`)), h('option', { value: '+' }, 'New department…'));
  const fresh = h('input', { name: 'fresh', maxlength: 30, placeholder: 'Department name', 'aria-label': 'New department name' });
  dept.value = room ? '+' : a?.dept ?? deptNames().find((d) => freeDesks(d) > 0) ?? deptNames()[0] ?? '+';
  const sync = () => { fresh.hidden = dept.value !== '+'; fresh.required = !fresh.hidden; };
  dept.addEventListener('change', sync);
  sync();
  let auto = !a;
  brief.addEventListener('input', () => (auto = false));
  const jobs = h('div', { class: 'jobs', role: 'group', 'aria-label': 'Job types' }, ROLES.map((r) => {
    const b = h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => {
      jobs.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      role.value = r.title;
      if (auto || !brief.value) { brief.value = r.brief; auto = true; }
      const has = deptNames().find((d) => d.toLowerCase() === r.dept.toLowerCase());
      if (room) fresh.value ||= has ? '' : r.dept;
      else if (has) dept.value = has;
      else { dept.value = '+'; fresh.value = r.dept; }
      sync();
    } }, r.title);
    return b;
  }));
  const place = h('div', { class: 'field' }, field('Department', dept), fresh);
  openDialog(sheet(a ? `Edit ${a.name}` : 'Hire someone', [a ? 'Save' : 'Hire', (f) => {
    const data = {
      name: f.get('name').trim(), role: f.get('role').trim(), brief: f.get('brief').trim(), brain: f.get('brain'), effort: f.get('effort'), lead: f.get('lead') === 'on',
      dept: (f.get('dept') === '+' ? f.get('fresh') : f.get('dept')).trim(),
      ...(showsPeople() && { hair: f.get('hair'), skin: f.get('skin') }),
    };
    if (data.name && byName(data.name) && byName(data.name) !== a) throw new Error(`${data.name} already works here. Pick another name.`);
    if (a) return change(a, data);
    const n = Number(f.get('count'));
    const joined = [];
    try { for (let i = 0; i < n; i++) joined.push(hire({ ...data, room, name: i ? '' : data.name, lead: data.lead && !i })); } catch (err) {
      if (!joined.length) throw err;
      toast(err.message);
    }
    toast(`${joined.map((x) => x.name).join(', ')} joined ${joined[0].dept}.`);
  }],
  a ? null : jobs,
  field('Job', role),
  h('div', { class: 'pair' },
    field('Name', h('input', { name: 'name', maxlength: 24, value: a?.name ?? freeName(), required: !!a })),
    a ? place : field('How many', h('input', { name: 'count', type: 'number', min: 1, max: 12, value: 1, required: true }))),
  a ? null : place,
  h('div', { class: 'pair' }, field('AI', brainSelect(a?.brain ?? 'auto')), field('Effort', effortSelect(a?.effort))),
  showsPeople() ? h('div', { class: 'pair' }, field('Hair', options(HAIR, { name: 'hair', value: a?.hair ?? '' }, 'Automatic')), field('Skin', options(SKINS, { name: 'skin', value: a?.skin ?? '' }, 'Automatic'))) : null,
  field('How they work', brief),
  h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'lead', checked: a?.lead ?? false }), 'Leads the department, and gets the cabin if there is one'),
  a ? h('button', { type: 'button', class: 'btn bad', onclick: () => confirmDialog(`Let ${a.name} go?`, 'Their chat is deleted and unfinished tasks stop. Finished work stays on the board.', 'Let go', () => letGo(a.id), back) }, `Let ${a.name} go`) : null), '', back);
}

function change(a, data) {
  if (data.dept.toLowerCase() !== a.dept.toLowerCase()) {
    data.dept = openDept(data.dept);
    if (freeDesks(data.dept) < 1) giveRoom(data.dept);
  } else data.dept = a.dept;
  if (!sim.move(a.id, { dept: data.dept, lead: data.lead, runner: isRunner(data.role) })) throw new Error(`Someone is still clearing a desk in ${data.dept}. Try again in a moment.`);
  if (data.name !== a.name) moveDocs(`person:${a.name}`, `person:${data.name}`);
  Object.assign(a, data);
  world.remove(a.id);
  dress(a);
  changed();
  if (open === a.id) { setOpen(a.id); world.focus(a.id); renderAgent(); }
}
/** Documents, connections and skills follow a person or department that gets a new name. */
async function moveDocs(from, to) {
  const { services, skills } = store.settings.outside;
  for (const s of services.filter((x) => x.scope === from)) setSettings(await desk.changeService({ id: s.id, scope: to }));
  for (const s of skills.filter((x) => x.scope === from)) setSettings(await desk.changeSkill({ name: s.name, scope: to }));
  for (const d of store.settings.library.filter((x) => x.scope === from)) setSettings(await desk.changeDoc({ id: d.id, scope: to }));
}

/** Gives a department another name or colour. */
function changeDept(name, change) {
  const d = office.departments.find((x) => x.name === name);
  const to = (change.name ?? name).trim();
  if (!to) throw new Error('A department needs a name.');
  if (office.departments.some((x) => x !== d && x.name.toLowerCase() === to.toLowerCase())) throw new Error(`${to} already exists.`);
  redesign({ plan: { ...office.plan, rooms: office.plan.rooms.map((r) => (r.dept === name ? { ...r, dept: to } : r)) }, departments: office.departments.map((x) => (x === d ? { ...x, ...change, name: to, was: name } : x)) });
}
/** Its rooms stay, empty, for the next department. */
const closeDept = (name) => redesign({ plan: { ...office.plan, rooms: office.plan.rooms.map((r) => (r.dept === name ? { ...r, dept: null } : r)) }, departments: office.departments.filter((d) => d.name !== name) });

function deptDialog(name) {
  const d = office.departments.find((x) => x.name === name);
  const empty = !office.team.some((a) => a.dept === name);
  openDialog(sheet('Edit department', ['Save', (f) => {
    changeDept(name, { name: f.get('name'), color: f.get('color') });
  }], h('div', { class: 'pair' }, field('Name', h('input', { name: 'name', value: name, required: true, maxlength: 30 })), field('Colour', h('input', { name: 'color', type: 'color', value: d.color }))),
  empty
    ? h('button', { type: 'button', class: 'btn bad', onclick: () => { closeDept(name); closeDialog(); } }, 'Close this department')
    : h('p', { class: 'hint' }, 'A department can be closed once nobody works in it. Its room is changed under Layout.')));
}

/** Moves everyone into a new floor plan. Departments that were renamed carry their old name in "was". */
function redesign({ plan, departments }) {
  for (const d of departments.filter((x) => x.was && x.was !== x.name)) {
    office.team.forEach((a) => { if (a.dept === d.was) a.dept = d.name; });
    moveDocs(`dept:${d.was}`, `dept:${d.name}`);
  }
  office.plan = plan;
  office.departments = departments.map(({ name, color }) => ({ name, color })).filter((d) => plan.rooms.some((r) => r.dept === d.name) || office.team.some((a) => a.dept === d.name));
  for (const bot of sim.bots.values()) if (agent(bot.id)) bot.dept = agent(bot.id).dept;
  rebuild();
  sim.setLayout(layout);
  dressAll();
  world.goHome();
  changed();
}
/** Everything about people, departments and how the company runs, in one place. */
const company = (tab) => openCompany({
  office, openDept, giveRoom, changeDept, closeDept, change, letGo, bringBack, brainSelect, effortSelect, changed, carryOn, leads, tasksLeft,
  hire: (back) => hireDialog(null, { back }), edit: (a, back) => hireDialog(a, { back }), layout: () => layoutDialog(), talk: (a) => { closeDialog(); openAgent(a.id); }, desks: (dept) => layout.desks(dept).length,
  setGoals: (goals) => { if (goals === (office.goals ?? '')) return; office.goals = goals; office.rest = null; notBefore = 0; changed(); lookAhead(); },
}, tab);
const layoutDialog = () => openPlanner({ plan: office.plan, departments: office.departments, team: roster(), look: { nextColor }, apply: (next) => { redesign(next); toast('Your new office is ready.'); } });

const people = (first) => [
  first,
  ...deptNames().map((d) => h('optgroup', { label: d }, office.team.filter((a) => a.dept === d).map((a) => h('option', { value: a.id }, `${a.name}, ${a.role}`)))),
].filter(Boolean);

function taskDialog(to) {
  openDialog(sheet('Give a task', ['Give task', (f) => {
    const [title, brief, id] = [f.get('title').trim(), f.get('brief').trim(), f.get('to')];
    if (!id) { tellOffice(`${title}${brief ? `\n${brief}` : ''}`); return; }
    addTask({ title, brief: brief || title, to: id, why: f.get('why').trim(), asked: `${title}\n${brief}` });
    office.rest = null;
    toast(`${nameOf(id)} has it.`);
    if (!open) show('work');
  }],
  field('Who', h('select', { name: 'to', value: to ?? '' }, people(h('option', { value: '' }, `Let ${chief()?.name ?? 'the office'} decide who does what`)))),
  field('Task', h('input', { name: 'title', required: true, maxlength: 120, placeholder: 'Write the welcome email for new customers' })),
  field('Details', h('textarea', { name: 'brief', maxlength: 20000, placeholder: 'Audience, tone, length, anything they should know' }), 'Optional'),
  field('Why it matters', h('input', { name: 'why', maxlength: 300, placeholder: 'New customers do not know where to start' }), 'Optional. People do better work when they know the reason.')));
}

function taskView(t) {
  const over = ['stopped', 'failed'].includes(t.status);
  const who = h('select', { 'aria-label': 'Who does it', value: t.to }, people());
  const result = h('div', { class: 'md' });
  result.innerHTML = markdown(t.result ?? '');
  const written = [...new Set(t.steps.filter((s) => s.startsWith('Writing ')).map((s) => s.slice(8)))];
  openDialog(h('div', { class: 'sheet' },
    h('div', { class: 'row' }, h('h2', {}, t.title), h('span', { class: `pill ${t.status}` }, LABEL[t.status])),
    h('p', { class: 'hint' }, `${originOf(t)}${t.via ? ` Done with ${t.via}.` : ''}`),
    t.error ? h('p', { class: 'err' }, t.error) : null,
    t.link ? h('div', { class: 'row' }, webButton(t.link, 'Open the billing page')) : null,
    t.result ? result : h('p', { class: 'brief' }, t.brief),
    t.status === 'done' && t.via !== 'Demo' && written.length ? h('div', { class: 'row' }, written.map((file) => h('button', { class: 'btn', onclick: async () => { const r = await desk.reveal({ file }); if (r.error) toast(r.error); } }, `Show ${file}`))) : null,
    t.advice?.length ? h('details', { open: true }, h('summary', {}, 'Advice from colleagues'), t.advice.map((x) => h('blockquote', {}, h('small', {}, x.question), h('p', {}, h('b', {}, `${x.who}: `), x.answer)))) : null,
    t.steps.length ? h('details', {}, h('summary', {}, `What they did (${t.steps.length} steps)`), h('ol', { class: 'steps' }, t.steps.map((s) => h('li', {}, s)))) : null,
    over && office.team.length ? field('Give it to', who) : null,
    h('div', { class: 'row end' },
      ['working', 'asking', 'waiting'].includes(t.status)
        ? h('button', { class: 'btn bad', onclick: () => { stopTask(t); taskView(t); } }, 'Stop')
        : h('button', { class: 'btn', onclick: () => { office.tasks = office.tasks.filter((x) => x !== t); changed(); closeDialog(); } }, 'Remove from board'),
      agent(t.to) ? h('button', { class: 'btn', onclick: () => { closeDialog(); openAgent(t.to); } }, `Talk to ${nameOf(t.to)}`) : null,
      over ? h('button', { class: 'btn go', onclick: () => { Object.assign(t, { to: who.value || t.to, status: 'waiting', error: null, steps: [] }); changed(); closeDialog(); } }, 'Try again') : cancel('Close'))), 'wide');
}

// ---------- start ----------
desk.onEvent((e) => {
  if (e.type !== 'settings') return live.get(e.id)?.(e);
  setSettings(e.settings);
  refreshSettings();
});
store.company = () => ({ team: office.team, departments: deptNames() });
let shownLook = JSON.stringify(store.settings.look);
store.onChange.push(({ look }) => {
  renderStrip();
  if (JSON.stringify(look) === shownLook) return;
  const was = JSON.parse(shownLook);
  shownLook = JSON.stringify(look);
  applyLook(look);
  world.setLight(look.light ?? 'day');
  if (['company', 'body', 'hair', 'skin'].some((k) => was[k] !== look[k])) rebuild();
  if (was.body !== look.body) {
    dressAll();
    if (open) world.focus(open);
  }
});
setInterval(() => world.setLight(store.settings.look.light ?? 'day'), 5 * 60000); // follows the clock
const command = composer($('command'), { label: 'Tell the office what you need', send: tellOffice, speaker: true });
command.addEventListener('focus', () => { if (office.chats.office?.length) $('log').hidden = false; });
$('stage').addEventListener('pointerdown', (e) => { if (!e.target.closest('#front')) $('log').hidden = true; });
for (const [id, sign, words, action] of [
  ['whole', ICON.whole, 'Whole office', () => { world.goHome(); if (open) show(tab); }],
  ['layout', ICON.plan, 'Layout', layoutDialog],
  ['company', ICON.people, 'Company', () => company()],
  ['library', ICON.books, 'Library', openLibrary],
  ['settings', ICON.cog, 'Settings', () => openSettings()],
]) {
  $(id).append(sign(), h('span', {}, words));
  $(id).title = words;
  $(id).setAttribute('aria-label', words);
  $(id).addEventListener('click', action);
}
$('connect').addEventListener('click', () => openSettings('ai', 'claude'));
$('usage').addEventListener('click', async () => { const u = await desk.usage(); if (!u.error) setSettings({ usage: u }); openSettings('usage'); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open && !$('dialog').open) { world.goHome(); show(tab); } });
renderDock();
renderStrip();
renderTalk('office');
if (connected().length) desk.models().then((out) => out.error || setSettings(out)); // new models show up by themselves
