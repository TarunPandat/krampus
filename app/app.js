// Ties it together: the company's data, the panels, and what happens when the boss speaks.
import { Boss } from './boss.js';
import { Sim } from './sim.js';
import { walkAbout } from './walk.js';
import { World } from './world.js';
import { buildLayout, fromTemplate, hasDesks, roomName, withRoom } from './plan.js';
import { ROLES, NAMES, FIRST_TEAM, isRunner, verdict } from './roles.js';
import { markdown } from './markdown.js';
import { isListening, listen, speak, stopListening, talker } from './voice.js';
import { $, EFFORTS, ICON, LANGUAGES, cancel, closeDialog, configure, confirmDialog, connected, desk, field, h, mainAI, modelName, money, notify, openDialog, options, setSettings, sheet, short, store, toast, webButton } from './ui.js';
import { HAIR, SKINS } from './human.js';
import { openCompany } from './company.js';
import { THEMES, applyLook, openSettings, refreshSettings } from './settings.js';
import { COMMANDS, ELSEWHERE, commandNamed, matching, split } from './commands.js';
import { foodNamed, isDrink } from './food.js';
import { BEAT, tidyMoves } from './moves.js';
import { lasting, runningList } from './running.js';
import { AT_ONCE, reason, report, spare, workload } from './staffing.js';
import { openPlanner } from './planner.js';
import { SOUND, openLibrary, written } from './shelf.js';
import { folderName, keepThreads, titleOf } from './threads.js';
import { chatList } from './chats.js';
import { changesPane } from './changes.js';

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
office.team.forEach((a) => (a.since ??= Date.now()));
let saving;
const save = () => { clearTimeout(saving); saving = setTimeout(() => desk.save(office), 400); };

const threads = keepThreads(office, uid); // the chats each person has with you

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

const you = new Boss(sim); // where you are and what you do there

const approval = (id) => approvals.find((x) => x.who === id);
const needsYou = (id) => !!approval(id) || taskOf(id)?.status === 'asking';

function describe(id) {
  if (id === 'boss') return { name: 'You', line: 'Walk around', state: 'idle', bubble: '' };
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
const world = new World($('stage'), { describe, onPick: (id) => (id === 'boss' ? walk.enter() : openAgent(id)), onVacant: (room) => hireDialog(null, { room }) });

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
  you.pods = !showsPeople();
  you.learn(world.solids);
}
putUp();
world.setLight(store.settings.look.light ?? 'day');
office.team.sort((a, b) => !!b.lead - !!a.lead).forEach((a) => seat(a, true));

const walk = walkAbout({ world, boss: you, talk: openAgent, nameOf, changed: (on) => $('walk').setAttribute('aria-pressed', on) });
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
  if (!document.body.classList.contains('full')) world.update(sim, now / 1000, calm ? 1 : dt, Object.keys(drafts).length > 0); // the chat covers it
  walk.draw(now);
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
  const a = { id, name, role, dept, brief: brief?.trim() || known?.brief || '', brain, effort, lead, hair, skin, since: Date.now() };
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
  if (kept) office.left = [...(office.left ?? []), { ...a, chat: office.chats[id] ?? [], threads: office.threads?.[id] }].slice(-20);
  for (const t of office.tasks.filter((x) => x.to === id && !['done', 'failed'].includes(x.status))) stopTask(t, `${a.name} left before finishing this.`);
  office.team = office.team.filter((x) => x.id !== id);
  delete office.chats[id];
  desk.closeThread({ id: threads.forget(id) });
  called.delete(id);
  browsing.delete(id);
  sim.remove(id);
  if (open === id) show('team');
  changed();
  toast(`${a.name} has left the company.`);
}
function bringBack(id) {
  if (sim.bots.has(id)) throw new Error('They are still on their way out. Try again in a moment.');
  const { chat, threads: had, ...was } = office.left.find((x) => x.id === id);
  const a = hire({ ...was, lead: !!was.lead && !office.team.some((x) => x.dept === was.dept && x.lead) }, id);
  office.left = office.left.filter((x) => x.id !== id);
  office.chats[id] = chat;
  if (had) office.threads[id] = had;
  addLine(id, 'note', `${boss()} brought you back.`);
  toast(`${a.name} is back in ${a.dept}.`);
}

// ---------- tasks ----------
const enclosed = (files) => (files?.length ? `(Files from ${boss()}, open them with read_file: ${files.map((f) => f.path).join(', ')})` : '');
/** by: 'boss' or an agent's id. why: the reason, in the words it was given. asked: the boss's own words that led to it. folder: the project it is in, if any. */
function addTask({ title, brief, to, after = [], by = 'boss', why = '', asked = '', files = [], folder }) {
  const t = { id: uid(), title: title.trim(), brief: `${brief.trim()}${files.length ? `\n\n${enclosed(files)}` : ''}`, to, after, by, why, asked, folder, status: 'waiting', steps: [], at: Date.now() };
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
    id: t.job, kind: 'work', task: { title: t.title, brief: `${t.brief}${inProject(a, t.folder)}`, origin: originOf(t), folder: t.folder },
    inputs: t.after.map(task).filter(Boolean).map((x) => ({ title: x.title, from: nameOf(x.to), result: x.result })),
  }, { task: t, onStep: (text) => { t.steps.push(text); if (text.startsWith('Opening ')) browsing.add(id); if (t.steps.length > 200) t.steps.shift(); changed(); } });
  t.question = null;
  t.ended = Date.now();
  questions.delete(t.id);
  if (out.stopped) t.status = 'stopped';
  else if (out.error) Object.assign(t, { status: 'failed', error: out.error, link: out.link });
  else Object.assign(t, { status: 'done', result: out.result, via: out.via, changed: out.changed });
  if (changes?.folder === t.folder) changes?.look();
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

/** Who somebody is, for the AI. */
const self = (a) => ({ brain: a.brain, effort: a.effort, me: card(a), team: roster(), leads: leads(a), notes: [...(office.notes ?? []), ...(a.notes ?? [])] });
/** The AI they think with. */
const aiOf = (a) => { const id = (a.brain ?? 'auto').split(':')[0]; return id === 'auto' ? mainAI() : store.settings.providers.find((x) => x.id === id); };
/** Claude Code, Codex and the like are in the project's folder by themselves. Every other AI has to know where it is. */
const inProject = (a, folder) => (folder && !aiOf(a)?.program ? `\n\nThis is about the project in ${folder}. Use full paths there.` : '');

/** Lets someone think: one job for the AI, with their progress and everything they do in the office. */
async function think(a, data, { task: t = null, words = '', files = [], onText, onStep } = {}) {
  const id = data.id ?? uid();
  live.set(id, async (e) => {
    if (e.type === 'text') onText?.(e);
    if (e.type === 'step') onStep?.(e.text);
    if (e.type === 'usage') setSettings({ usage: e.usage });
    if (e.type !== 'call') return;
    let out;
    try { out = { text: await ACTIONS[e.name](e.input, { a, t, words, files, job: id }) }; } catch (err) { out = { error: err.message }; }
    desk.answer({ id, call: e.call, ...out });
  });
  const out = await desk.job({ ...data, id, ...self(a), asked: words || t?.asked });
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

/** by lets people go, because the boss said so, or own: because there is no work for them. Nobody leaves when one of the names is wrong. */
function dismiss(names, by, why = '', own = false) {
  const who = [...new Set(names.map((name) => colleague(by, name)))];
  for (const p of who) {
    says(p.id, 'Goodbye, everyone!', 6);
    letGo(p.id, true);
  }
  const all = new Intl.ListFormat('en').format(who.map((p) => p.name));
  addLine('office', 'note', `${by.name} let ${all} go.${why ? ` Why: ${why}` : ''} You can bring them back under Company, People.`);
  addLine(by.id, 'note', own ? `You let ${all} go. ${why}` : `You let ${all} go because ${boss()} told you to.`);
  return all;
}

/** Brings new people in. Returns who came: the name that was asked for, in small letters, and their id. They may get another name when theirs is taken. */
function takeOn(hires, a, own) {
  const came = {};
  for (const p of hires) {
    try {
      if ((own || store.settings.hiring !== false) && !openings()) throw new Error(`Nobody else can be hired: the company is at the ${store.settings.maxPeople ?? 30} people you allow. Change it under Company.`);
      const joined = hire(p);
      came[p.name.toLowerCase()] = joined.id;
      welcome(joined, a, p.why);
    } catch (err) { fail('office', err.message); break; }
  }
  return came;
}

/** Turns a plan into new people and tasks, and says goodbye to those who leave. own: nobody asked for it, so the limits for the team's own decisions count. */
function handOut({ hires = [], tasks = [], leavers = [] }, a, why, own = false) {
  if (leavers.length && !own) try { dismiss(leavers, a); } catch (err) { fail('office', err.message); }
  const renamed = takeOn(hires, a, own);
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

// ---------- the right number of people ----------
let weighing = false;
const staffer = () => office.team.find((x) => x.dept === 'HR' && x.lead) ?? office.team.find((x) => x.dept === 'HR') ?? chief();
/** Krampus counts who has too much to do and who has nothing. HR, or the chief, then moves work, hires and lets people go. asked: the boss wants it now. */
async function checkTeam(asked = false) {
  const a = staffer();
  if (weighing || !a || (!asked && (store.settings.auto === false || store.settings.staffing === false || !mainAI()))) return;
  const keep = (x) => x === a || x === chief();
  const look = () => workload(office.team, office.tasks, ready);
  const loads = look();
  const why = reason(loads, office.tasks, { keep, openings: openings(), last: office.checked });
  if (!why && !asked) return;
  office.checked = { ...office.checked, ...(asked ? { crowded: Date.now(), spare: Date.now() } : { [why]: Date.now() }) };
  const least = asked ? 0 : undefined;
  weighing = true;
  says(a.id, 'Let me see who has too much to do, and who has nothing.', 8);
  const out = await think(a, { kind: 'staff', departments: deptNames(), openings: openings(), may: spare(loads, keep, least).map((x) => x.name), now: `${report(loads)}${office.goals ? `\n\nThe company's goals: ${office.goals}` : ''}` });
  weighing = false;
  if (out.stopped) return;
  if (out.error) return asked ? fail('office', out.error, out.link) : undefined;
  const { reply: words, hires, moves, leavers } = out.result;
  const came = takeOn(hires, a, true);
  for (const { task: title, to } of moves) {
    const t = office.tasks.find((x) => x.status === 'waiting' && x.title.toLowerCase() === title.trim().toLowerCase());
    const p = agent(came[to.toLowerCase()]) ?? byName(to);
    if (!t || !p || t.to === p.id) continue;
    addLine('office', 'note', `“${t.title}” goes from ${nameOf(t.to)} to ${p.name}.`);
    t.to = p.id;
  }
  const may = spare(look(), keep, least); // somebody may have got work in the meantime
  const going = leavers.filter((l) => may.includes(byName(l.name))).slice(0, AT_ONCE);
  for (const l of going) dismiss([l.name], a, l.why, true);
  if (asked || Object.keys(came).length || going.length || moves.length) { $('log').hidden = false; reply('office', a, words); }
  changed();
}
setInterval(checkTeam, 60_000);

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
      if (store.settings.speak || onCall?.chat === a.id) speak(`${request.what}. Is that OK?`, a.name, LANGUAGES[store.settings.language]);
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

  create_task({ title, brief, assignee, after = [] }, { a, words, files, t }) {
    const to = byName(assignee);
    if (!to) throw new Error(`Nobody called ${assignee} works here.`);
    const first = after.map((name) => {
      const found = office.tasks.findLast((x) => x.title.toLowerCase() === name.trim().toLowerCase());
      if (!found) throw new Error(`There is no task called “${name}” on the board.`);
      return found.id;
    });
    if (!words) countOwn();
    addTask({ title, brief, files, folder: words ? threads.now(a.id).folder : t?.folder, to: to.id, after: first, by: to === a ? 'boss' : a.id, why: words ? `${boss()} said: “${words.slice(0, 400)}”` : t ? `It is part of “${t.title}”.` : '', asked: words || t?.asked });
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

  /** What people learn stays: for themselves in their own notes, for everyone in the office's. */
  remember({ note, everyone, instead_of: old }, { a }) {
    const same = (x) => x.toLowerCase() === (old ?? '').trim().toLowerCase();
    for (const who of [office, a]) who.notes = (who.notes ?? []).filter((x) => !same(x));
    const text = note.trim().replace(/\s+/g, ' ').slice(0, 400);
    if (text) {
      const who = everyone ? office : a;
      who.notes = [...who.notes.filter((x) => x !== text), text].slice(-80);
    }
    save();
    return text ? `${everyone ? 'Everyone here' : 'You'} will remember that.` : 'Forgotten.';
  },

  perform({ name, moves, seconds, place, others = [] }, { a }) {
    const title = name.trim().slice(0, 60) || 'dance';
    const known = (office.routines ??= {});
    const steps = tidyMoves(moves).length ? tidyMoves(moves) : known[title.toLowerCase()];
    if (!steps) throw new Error(`Nobody here knows “${title}” yet. Make it up from the moves.`);
    const crew = [a, ...others.map((who) => colleague(a, who))];
    const cabin = layout.spots.find((s) => s.kind === 'boss');
    if (place === 'boss' && !cabin) need('boss', 'boss’s office');
    delete known[title.toLowerCase()];
    office.routines = Object.fromEntries([...Object.entries(known), [title.toLowerCase(), steps]].slice(-60)); // the newest last
    const secs = Math.max(steps.reduce((n, m) => n + m.beats, 0) * BEAT, Math.min(60, Math.max(4, seconds || 15)));
    for (const p of crew) {
      const to = place !== 'boss' ? { here: true } : p === a ? { boss: true } : { room: cabin.room };
      sim.errand(p.id, { to, label: `Doing ${title}`, mood: 'dance', moves: steps, together: crew.length > 1, secs });
    }
    save();
    return `${crew.length > 1 ? 'You all start' : 'You start'} as soon as you ${place === 'boss' ? 'get to the boss’s office' : 'have some room'}, for ${Math.round(secs)} seconds. ${boss()} can watch it in the office.`;
  },

  bring({ things, to }, { a }) {
    const list = things.slice(0, 4).filter((x) => x.name.trim());
    if (!list.length) throw new Error('Say what to bring.');
    const mate = to && !/^(the )?boss$/i.test(to.trim()) ? colleague(a, to) : null;
    if (!mate) need('boss', 'boss’s office');
    const food = list.filter((x) => !/\b(files?|reports?|folders?|papers?|documents?|print\w*)\b/i.test(x.name)).map((x) => foodNamed(x.name.trim().slice(0, 60), x.look));
    if (food.length) need('coffee', 'cafeteria');
    const what = new Intl.ListFormat('en').format(list.map((x) => `${/^(an?|the|some|your|my) /i.test(x.name) ? '' : 'the '}${x.name}`));
    const who = mate ? mate.name : 'you';
    if (food.length) sim.errand(a.id, { to: { kind: 'coffee' }, label: `Getting ${what} for ${who}`, secs: food.every(isDrink) ? 5 : 8, mood: 'stand', prop: null });
    sim.errand(a.id, {
      to: mate ? { person: mate.id } : { boss: true }, label: `Bringing ${who} ${what}`, say: `Here you are, ${mate ? mate.name : boss()}: ${what.replace(/\b(an?|the|some) /gi, '')}.`, secs: 7, prop: food.length ? null : 'folder', food: food.length ? food : null, mood: 'stand',
      onArrive() {
        if (food.length) sim.serve(mate ? mate.id : 'boss', food);
        addLine(a.id, 'note', `Brought ${who} ${what}.`);
        if (!mate) toast(you.out ? `${a.name} brought you ${what}.` : `${a.name} is in your office with ${what}.`);
      },
      lost: () => addLine(a.id, 'note', `Could not get to ${mate ? mate.name : 'your office'} with ${what}.`),
    });
    return `You are on your way ${food.length ? 'to the cafeteria counter, and then to' : 'to'} ${mate ? mate.name : 'the boss’s office'}. It takes a minute, so it is not there yet.`;
  },

  go_to({ place, having }, { a }) {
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
      const food = having?.trim() && ['lunch', 'coffee'].includes(kind) ? [foodNamed(having.trim().slice(0, 60))] : null;
      sim.errand(a.id, { to: { kind }, label: food ? `Having ${food[0].name}` : label, ...step, ...(food && { food, prop: null }) });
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
    if (store.settings.speak || onCall?.chat === a.id) speak(question, a.name, LANGUAGES[store.settings.language]);
    changed();
    return new Promise((done) => questions.set(t.id, done));
  },
};

// ---------- talking ----------
function addLine(id, who, text, taskId, files) {
  const lines = (office.chats[id] ??= []);
  lines.push({ who, text, ...(taskId && { task: taskId }), ...(files?.length && { files }) });
  if (lines.length > 300) lines.splice(0, lines.length - 300);
  save();
  renderTalk(id);
}
/** seen: also say what the program behind this chat knows already. */
const history = (id, seen = false) => {
  const lines = (office.chats[id] ?? []).filter((l) => l.text.trim() && !l.bad).slice(-30);
  while (lines.length && lines[0].who === 'agent') lines.shift(); // a conversation starts with somebody else
  return lines.map((l) => ({ ...(l.who === 'agent' ? { role: 'assistant', content: l.text } : { role: 'user', content: l.who === 'note' ? `<event>${l.text}</event>` : [l.text, enclosed(l.files)].filter(Boolean).join('\n\n') }), ...(seen && { seen: !!l.seen }) }));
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
${office.routines ? `\nMovements the team knows: ${Object.keys(office.routines).join(', ')}.` : ''}
Your tasks:
${some.map((t) => `- “${t.title}”: ${LABEL[t.status].toLowerCase()}${t.status === 'working' ? `, now ${t.steps.at(-1) ?? 'getting started'}` : ''}. Given to you by ${nameOf(t.by)} ${ago(t.at)}.${t.why ? ` Why: ${t.why}` : ' No reason was given.'} What to do: ${t.brief.slice(0, 500)}${t.error ? ` ${t.error}` : ''}`).join('\n') || '- none'}`;
}

/** One answer at a time in each chat. What you send meanwhile waits for its turn. */
const turns = new Map(); // chat -> { id: the job that answers now, queue: what comes after it }
/** They wait for your word, so it cannot wait itself. */
const awaited = (chat) => approval(chat) || office.tasks.some((t) => t.to === chat && t.status === 'asking');
async function tell(chat, text, files = []) {
  const now = turns.get(chat);
  if (now && !awaited(chat)) { now.queue.push({ text, files }); return renderTalk(chat); }
  const answer = (x, id) => (chat === 'office' ? tellOffice(x.text, x.files, id) : agent(chat) && talkTo(chat, x.text, x.files, id));
  if (now) return answer({ text, files }, uid());
  const turn = { queue: [{ text, files }] };
  turns.set(chat, turn);
  try {
    while (turn.queue.length) {
      turn.id = uid();
      const next = turn.queue.shift();
      drawBoxes();
      await answer(next, turn.id);
    }
  } finally { turns.delete(chat); drawBoxes(); changes?.look(); }
}
/** In a live voice chat they say it while they write it. */
const voiceFor = (chat, a) => (onCall?.chat === chat ? (onCall.voice = talker(a.name, LANGUAGES[store.settings.language], () => { if (onCall) { onCall.state = 'Speaking. Press to interrupt'; drawBoxes(); } })) : null);
/** The answer was stopped. What was said so far stays. */
function cutOff(chat, line, seen) {
  const said = line.soFar();
  const from = office.chats[chat].length;
  if (said) addLine(chat, 'agent', `${said} …`);
  addLine(chat, 'note', 'You stopped this answer.');
  if (seen) office.chats[chat].slice(from).forEach((l) => (l.seen = true));
}

/** What somebody knows in a chat. */
function knows(a) {
  const mine = office.tasks.filter((x) => x.to === a.id);
  const t = taskOf(a.id) ?? mine.find((x) => x.status === 'waiting');
  return {
    openings: openings(), now: `${situation(a)}${leads(a) ? `\n\n${teamNow()}` : ''}`,
    reports: mine.filter((x) => x.result).slice(-2).map((x) => `Your report on “${x.title}”:\n${x.result.slice(0, 6000)}`),
    facts: { doing: sim.status(a.id, nameOf).doing, task: t && { title: t.title, by: nameOf(t.by), why: t.why, step: t.steps.at(-1) }, waiting: mine.filter((x) => x.status === 'waiting' && x !== t).length },
  };
}
/** Something in the office itself, such as bringing food or a dance. They do it with what they can do in their own chat. */
async function runErrand({ who, what }) {
  const a = byName(who);
  if (!a) return;
  const past = history(a.id);
  addLine(a.id, 'note', `${boss()} asked for this in the office chat: ${what}`);
  const out = await think(a, { kind: 'chat', history: past, text: what, ...knows(a) });
  if (!agent(a.id) || out.stopped) return;
  if (out.error) fail(a.id, out.error, out.link);
  else reply(a.id, a, out.result.trim() || 'On it.');
}

async function talkTo(id, text, files, job) {
  const a = agent(id);
  const bot = sim.bots.get(id);
  const asking = office.tasks.find((t) => t.to === id && t.status === 'asking');
  addLine(id, 'boss', text, null, files);
  const said = approval(id) ? verdict(text) : null;
  if (said !== null) return approval(id).answer(said ? { ok: true } : { ok: false, words: /\s/.test(text.trim()) ? text : '' });
  if (asking && !/\?\s*$/.test(text)) return answerTask(asking, [text, enclosed(files)].filter(Boolean).join('\n\n')); // a question back is answered first
  const past = history(id, true).slice(0, -1);
  const thread = threads.now(id);
  const heard = [...office.chats[id]];
  const theirs = ownCommand(id, text); // as it is
  renderChats(); // its first words are its name there
  const line = speaking(id, bot);
  const voice = voiceFor(id, a);
  const about = knows(a);
  about.now += inProject(a, thread.folder);
  const out = await think(a, { id: job, kind: 'chat', thread, history: past, text: theirs ? text : asSaid(text), attached: files.map((f) => f.path), ...about }, { words: text, files, onText: (e) => { line.hear(e); voice?.hear(e); }, onStep: line.step });
  if (out.session) { // their own program keeps this chat, and knows what was said up to here
    Object.assign(thread, { session: out.session, app: out.app, fork: false });
    heard.forEach((l) => (l.seen = true));
  }
  voice?.finish(out.result);
  await line.finish(out.result?.trim());
  if (!agent(id)) return;
  if (out.stopped) return cutOff(id, line, !!out.session);
  if (out.error) return fail(id, out.error, out.link);
  reply(id, a, out.result.trim() || 'On it.', line.used, { seen: !!out.session, changed: out.changed });
}

/** used: what they did for this answer, such as reading a file. changed: the files they wrote to. */
function reply(chat, a, text, used = [], { seen = false, changed: files = [] } = {}) {
  addLine(chat, 'agent', text);
  Object.assign(office.chats[chat].at(-1), { ...(used.length && { used: used.slice(-60) }), ...(files.length && { changed: files.slice(0, 200) }), ...(seen && { seen }) });
  renderTalk(chat);
  says(a.id, text);
  if (store.settings.speak && !onCall) speak(text, a.name, LANGUAGES[store.settings.language]);
}

/** The boss speaks to the whole office. The chief of staff answers and hands out work. */
async function tellOffice(text, files, job) {
  const a = chief();
  $('log').hidden = false;
  addLine('office', 'boss', text, null, files);
  if (!a) return fail('office', 'Nobody works here yet. Hire someone first.');
  const past = history('office').slice(0, -1);
  says(a.id, 'Let me think…', 30);
  const line = speaking('office', sim.bots.get(a.id));
  const voice = voiceFor('office', a);
  office.rest = null; // somebody is back
  const out = await think(a, {
    id: job, kind: 'plan', departments: deptNames(), history: past, text: asSaid(text), attached: files.map((f) => f.path), openings: openings(),
    now: `${teamNow()}\n\nAll open tasks: ${taskLines(office.tasks.filter((t) => t.status !== 'done').slice(-20))}.${office.goals ? ` The company's goals: ${office.goals}` : ''}`,
  }, { words: text, files, onText: (e) => { line.hear(e); voice?.hear(e); }, onStep: toast });
  voice?.finish(out.result?.reply);
  if (!out.result) { await line.finish(); says(a.id, '', 0); }
  if (out.stopped) return cutOff('office', line);
  if (out.error) return fail('office', out.error, out.link);
  const made = handOut(out.result, a, { why: `${boss()} told the office: “${text.slice(0, 400)}”`, asked: text, files });
  await line.finish(out.result.reply);
  reply('office', a, out.result.reply || 'Done.');
  out.result.errands?.slice(0, 12).forEach(runErrand);
  for (const { link, names } of out.result.installs ?? []) {
    const add = () => installSkill('office', [link, ...names].join(' '));
    if (office.chats.office.some((l) => l.who === 'boss' && l.text.includes(link))) await add();
    else confirmDialog('Install this skill?', `${a.name} wants to install ${names.join(', ') || 'a skill'} from ${link} for the whole team. Your team follows what a skill says. Add only what you trust.`, 'Install', add);
  }
  if (made.length && !open) show('work');
}

// ---------- several chats with one person ----------
const abilities = new Map(); // person -> the commands of their own Claude Code
const ownCommand = (chat, text) => { const c = split(text); return !!c && !!abilities.get(chat)?.some((x) => x.name.toLowerCase() === c.name); };
let warming;
/** Gets their own program going when you open the chat, so that the first answer does not have to wait for it. Costs nothing. */
function warm(id = open) {
  clearTimeout(warming);
  warming = setTimeout(async () => {
    const a = agent(id);
    if (!a || open !== id || turns.has(id) || !aiOf(a)?.program) return;
    const { commands } = await desk.warm({ thread: threads.now(id), ...self(a) });
    if (!commands) return; // it says what is wrong when you ask something
    abilities.set(id, commands);
    for (const form of document.querySelectorAll('form[data-chat]')) form.relist();
  }, 400);
}
/** Somebody who is answering cannot be in another chat at the same time. */
const free = (id) => { if (turns.has(id)) toast(`${nameOf(id)} is still answering here. Stop it, or wait a moment.`); return !turns.has(id); };
/** left: the chat you come from. Nothing of it is kept when nothing was said. */
function enter(id, left) {
  if (!threads.old(id).some((t) => t.id === left)) desk.closeThread({ id: left });
  save();
  if (open !== id) return openAgent(id);
  renderWho();
  renderTalk(id);
  renderSides();
  warm();
  $('dock').querySelector('.composer textarea')?.focus();
}
const newChat = (id, about) => { if (free(id)) enter(id, threads.start(id, about)); };
/** Goes on with a chat of Claude Code, Codex or the like, here. */
async function openPast(id, past) {
  const there = threads.holder(past.id);
  if (there && agent(there.who)) {
    if (threads.now(there.who).id === there.id) return openAgent(there.who);
    return free(there.who) && enter(there.who, threads.go(there.who, there.id));
  }
  if (!free(id)) return;
  const place = await inFolder(past.folder);
  if (!place) return;
  const out = await desk.pastChat({ app: past.app, id: past.id });
  if (out.error) return toast(out.error);
  newChat(id, { title: out.title, folder: place.folder, app: out.app, session: out.id, fork: out.fork, lines: out.lines.map((l) => ({ ...l, seen: true })) });
}
/** Opens a project for the team, or asks you for one. null when you did not want that. The office's own folder has no name here. */
async function inFolder(folder) {
  const out = await desk.openProject({ folder });
  if (out.error) { toast(out.error); return null; }
  if (!out.folder) return null;
  lookProjects();
  return { folder: out.folder === projects?.root ? undefined : out.folder };
}

// ---------- commands ----------
const skillsNow = () => [
  ...store.settings.outside.skills.filter((s) => s.on).map((s) => ({ name: s.name, words: s.description, skill: true })),
  ...(store.settings.fromClaude === false ? [] : store.settings.claude ?? []).map((s) => ({ name: s.name, words: s.description, skill: true })),
];
const skillNamed = (name) => { const all = skillsNow(); return all.find((s) => s.name.toLowerCase() === name) ?? all.find((s) => s.name.toLowerCase().split(':').at(-1) === name); };
/** "/pdf make a flyer" as the AI gets it. */
function asSaid(text) {
  const c = split(text);
  const skill = c && skillNamed(c.name);
  return skill ? `${c.rest || `Do what the skill ${skill.name} is for.`}\n\n(I want the skill ${skill.name} used for this. Read it with read_skill first. If this becomes a task, put in its brief: Use the skill ${skill.name}.)` : text;
}

async function installSkill(chat, text) {
  toast('Fetching the skill…');
  const { added, choices, error, ...settings } = await desk.installSkill({ text });
  if (error) return fail(chat, error);
  if (choices) return addLine(chat, 'note', `There are ${choices.length} skills at that link: ${choices.join(', ')}. Type /install with the link and the names you want, or the link and “all”.`);
  setSettings(settings);
  addLine(chat, 'note', `Installed ${new Intl.ListFormat('en').format(added.map((s) => s.name))}. Your whole team can use it. To use it yourself, type /${added[0].name} and what you want.`);
}

async function useModel(value) {
  const [id, ...model] = value.split(':');
  const from = store.settings.main;
  await configure({ id, model: model.join(':'), main: id, ...(from !== id && connected().some((p) => p.id === from) && { backup: from }) });
  toast(`Everyone now works with ${modelName(connected().find((p) => p.id === id).models.find((m) => m.id === model.join(':')) ?? { id: model.join(':') })}.`);
}
async function useEffort(value) {
  await configure({ effort: value });
  toast(value ? `Everyone now thinks with ${EFFORTS[value].toLowerCase()} effort.` : 'Everyone now thinks lightly in chats and harder at work.');
}
/** Something that holds for one person in their chat, and for everyone in the office's. */
function setOwn(chat, key, value, all) {
  const a = agent(chat);
  if (!a) return all(value);
  a[key] = value;
  changed();
  toast(`${a.name} ${value && value !== 'auto' ? 'has their own setting now' : 'uses the same as everyone again'}.`);
}
/** What can follow a command. on: what is chosen now. */
const CHOICES = {
  model(chat) {
    const a = agent(chat);
    const now = a ? a.brain ?? 'auto' : `${mainAI()?.id}:${mainAI()?.model}`;
    return [...(a ? [{ name: 'auto', label: 'Same as everyone', words: '' }] : []), ...connected().flatMap((p) => p.models.slice(0, FEW).map((m) => ({ name: `${p.id}:${m.id}`, label: modelName(m), words: p.name })))].map((x) => ({ ...x, on: x.name === now }));
  },
  effort(chat) {
    const now = (agent(chat) ?? store.settings).effort || 'auto';
    return [{ name: 'auto', label: agent(chat) ? 'Same as everyone' : 'Automatic', words: agent(chat) ? '' : 'Light in chats, harder at work' }, ...Object.entries(EFFORTS).map(([name, label]) => ({ name, label, words: '' }))].map((x) => ({ ...x, on: x.name === now }));
  },
  theme: () => Object.entries(THEMES).map(([name, t]) => ({ name, label: t.label, words: '', on: name === (store.settings.look.theme ?? 'stationery') })),
};
const talk = tell;
/** Some things only the chat with one person has. */
const personal = (chat) => { if (!agent(chat)) toast('Click a person first. Each of them has their own chats and projects.'); return !!agent(chat); };
const asks = (what, words) => (rest, chat) => talk(chat, `${words} ${rest || (what && agent(chat) && threads.now(chat).folder) || what}`.trim());
const copy = (text, done) => navigator.clipboard.writeText(text).then(() => toast(done), () => toast('Copying did not work.'));
const DO = {
  help: helpDialog,
  status: () => show('running'),
  skills: () => openSettings('skills'),
  install: (rest, chat) => (rest ? installSkill(chat, rest) : toast('Put the link after it: /install https://github.com/anthropics/skills pdf')),
  model: (value, chat) => (connected().length ? setOwn(chat, 'brain', value, useModel) : openSettings('ai', 'claude')),
  effort: (value, chat) => setOwn(chat, 'effort', value === 'auto' ? '' : value, useEffort),
  permissions: () => openSettings('tools'),
  mcp: () => openSettings('connections'),
  agents: () => company(),
  hire: () => hireDialog(),
  staff: () => checkTeam(true),
  memory: (_rest, chat) => memoryDialog(chat),
  library: openLibrary,
  usage: () => $('usage').click(),
  plan: (rest, chat) => (rest ? talk(chat, `Make a plan for this and show it to me. Nobody starts before I say yes: ${rest}`) : toast('Say what to plan: /plan a website for our bakery')),
  review: asks('the project you worked on last', 'Review the latest code changes for mistakes and tell me what you find, the most important first. Change nothing. Project:'),
  'security-review': asks('the project you worked on last', 'Check this project for security problems and tell me what you find, the most important first. Change nothing. Project:'),
  init: asks('the project you worked on last', 'Look through this project and write an AGENTS.md for it: what it is, how to build, run and test it, and how its code is organized. Project:'),
  'add-dir': async () => { const out = await desk.shareFolder(); if (out.error) return toast(out.error); setSettings(out); openSettings('tools'); },
  todos: () => show('work'),
  voice: (_rest, chat) => liveVoice(chat),
  stop(_rest, chat) {
    if (turns.has(chat)) return desk.stop({ id: turns.get(chat).id });
    const mine = office.tasks.filter((t) => ['working', 'asking'].includes(t.status) && (chat === 'office' || t.to === chat));
    if (!mine.length) return toast(chat === 'office' ? 'Nobody is working right now.' : `${nameOf(chat)} is not working on anything.`);
    mine.forEach((t) => stopTask(t));
    toast(`Stopped ${mine.length === 1 ? `“${mine[0].title}”` : `${mine.length} tasks`}.`);
  },
  clear: (_rest, chat) => (agent(chat) ? newChat(chat, { folder: threads.now(chat).folder }) : confirmDialog('Empty this chat?', 'The office forgets what was said here. What they saved as learned stays, and so does finished work.', 'Empty it', () => { office.chats[chat] = []; save(); renderTalk(chat); })),
  chats: (_rest, chat) => personal(chat) && setFull(true),
  changes: (_rest, chat) => personal(chat) && setFull(true, true),
  commit: asks('', 'Commit the changes in this project with a clear message'),
  fork(_rest, chat) {
    if (!personal(chat) || !free(chat)) return;
    const now = threads.now(chat);
    newChat(chat, { ...now, title: `Copy of ${titleOf(now, office.chats[chat])}`, fork: !!now.session, lines: structuredClone(office.chats[chat] ?? []) });
  },
  rename(rest, chat) { if (!personal(chat)) return; if (!rest) return toast('Put the name after it: /rename New website'); threads.now(chat).title = rest.slice(0, 80); save(); renderWho(); renderSides(); },
  full: (_rest, chat) => (agent(chat) ? setFull(!full) : tall()),
  copy(_rest, chat) { const l = (office.chats[chat] ?? []).findLast((x) => x.who === 'agent'); if (l) copy(l.text, 'Copied the last answer.'); else toast('There is no answer yet.'); },
  export: (_rest, chat) => copy((office.chats[chat] ?? []).map((l) => `${l.who === 'boss' ? boss() : l.who === 'agent' ? (chat === 'office' ? chief()?.name : nameOf(chat)) : 'Note'}: ${l.text}`).join('\n\n'), 'Copied the whole chat.'),
  theme: (value) => configure({ look: { ...store.settings.look, theme: value, accent: undefined } }),
  config: () => openSettings('general'),
  login: () => openSettings('ai', mainAI()?.id ?? 'claude'),
};
const THEIRS = new Set(['review', 'security-review', 'init', 'commit']); // better done by their own Claude Code, when it has them
/** Runs what was typed if it is a command. False when it is something to say. Throws when there is no such thing. */
function runCommand(text, chat) {
  const typed = split(text);
  if (!typed) return false;
  const c = commandNamed(typed.name);
  if (ownCommand(chat, text) && (!c || THEIRS.has(c.name))) return false; // their Claude Code does it
  if (!c) {
    if (skillNamed(typed.name) || (agent(chat) && aiOf(agent(chat))?.program && !abilities.has(chat))) return false;
    throw new Error(ELSEWHERE[typed.name] ?? `There is no /${typed.name}. Type / to see everything there is.`);
  }
  let { rest } = typed;
  if (CHOICES[c.name]) {
    const list = CHOICES[c.name](chat);
    const pick = rest && matching(list, rest)[0];
    if (!pick && list.length) throw new Error(rest ? `“${rest}” is not one of them.` : 'Choose one from the list.');
    rest = pick?.name;
  }
  DO[c.name](rest, chat);
  return true;
}
/** What to offer while somebody types. */
function offers(text, chat) {
  const first = /^\/(\S*)$/.exec(text);
  if (first) {
    const own = (abilities.get(chat) ?? []).filter((c) => !commandNamed(c.name.toLowerCase()) || THEIRS.has(c.name));
    const has = new Set(own.map((c) => c.name));
    return matching([...COMMANDS.filter((c) => !has.has(c.name)).map((c) => ({ ...c, group: 'Commands' })), ...own.map((c) => ({ name: c.name, words: c.words, arg: c.arg?.slice(0, 40), group: aiOf(agent(chat))?.name ?? 'Their own' })), ...skillsNow().filter((s) => !has.has(s.name)).map((s) => ({ ...s, group: 'Skills' }))], first[1]);
  }
  const more = /^\/(\S+)\s+(.*)$/.exec(text);
  const c = more && commandNamed(more[1].toLowerCase());
  return CHOICES[c?.name] ? matching(CHOICES[c.name](chat), more[2]).map((x) => ({ ...x, full: `/${c.name} ${x.name}` })) : [];
}
function helpDialog() {
  const row = (c) => h('li', {}, h('b', {}, `/${c.name}${c.arg ? ` ${c.arg}` : ''}`), h('span', {}, c.words), c.also?.length ? h('small', {}, `Also ${c.also.map((x) => `/${x}`).join(', ')}`) : null);
  const skills = skillsNow();
  openDialog(h('div', { class: 'sheet' },
    h('div', { class: 'row head' }, h('h2', {}, 'What you can type'), cancel('Close')),
    h('p', {}, 'Type / in any chat box. In somebody’s own chat, /model and /effort change only that person. Everything else you can simply say in your own words.'),
    h('ul', { class: 'commands' }, COMMANDS.map(row)),
    skills.length ? h('details', {}, h('summary', {}, `${skills.length} skills you can use the same way`), h('ul', { class: 'commands' }, skills.map((s) => row({ name: s.name, words: s.words })))) : null), 'wide');
}
/** What they learned, to read and correct. */
function memoryDialog(chat) {
  const a = agent(chat);
  const who = a ? [a] : office.team.filter((x) => x.notes?.length);
  const area = (name, notes) => h('textarea', { name, rows: Math.min(12, Math.max(4, (notes?.length ?? 0) + 1)), maxlength: 40000, value: (notes ?? []).join('\n') });
  openDialog(sheet('What they have learned', ['Save', (f) => {
    office.notes = linesOf(f.get('everyone'));
    for (const x of who) x.notes = linesOf(f.get(x.id));
    save();
  }],
  h('p', { class: 'hint' }, 'They write down what you tell them about yourself and how you want things. One thing on each line. Change it or take it out, and that is what they know from now on. Ways of working they learned are under Settings, Skills.'),
  field('Everyone knows', area('everyone', office.notes)),
  who.map((x) => field(`${x.name} knows`, area(x.id, x.notes)))), 'wide');
}
const linesOf = (text) => text.split('\n').map((l) => l.trim().slice(0, 400)).filter(Boolean).slice(-80);

// ---------- panels ----------
const LABEL = { waiting: 'Waiting', working: 'Working', asking: 'Needs you', done: 'Done', stopped: 'Stopped', failed: 'Failed' };
let tab = 'team';
let open = null; // agent whose chat is showing

function show(name) {
  setOpen(null);
  tab = name;
  renderDock();
  if (tab === 'running') lookRunning();
}
/** The chat over the whole window, with your chats on the left and, if you want, what changed on the right. */
let full = false;
let changes = null; // the panel on the right, while it is open
let projects = null; // what desk.projects() said last
let find = ''; // what you look for in the list of chats
function setFull(on, seeing = !!changes) {
  full = on && !!open;
  changes = full && seeing ? changes ?? changesFor(open) : null;
  renderSides();
  if (full) lookProjects();
  $('dock').querySelector('.composer textarea')?.focus();
}
/** The office's chat, as high as the window. */
function tall(on = !$('front').classList.contains('tall')) {
  $('front').classList.toggle('tall', on);
  $('front').style.top = on ? `${$('strip').offsetHeight + 2}px` : '';
  $('log').hidden = false;
  renderTalk('office');
  $('log').scrollTop = $('log').scrollHeight;
}
async function lookProjects() {
  const out = await desk.projects();
  if (out.error) return toast(out.error);
  projects = out;
  if (full) renderChats();
}
const changesFor = (id) => Object.assign(changesPane({
  folder: threads.now(id).folder, name: folderName(threads.now(id).folder ?? 'The office’s own folder'), writer: nameOf(id), close: () => setFull(true, false),
  write(files, push, branch) {
    const all = files.length > 30 ? `all ${files.length} changed files` : files.join(', ');
    tell(id, `Commit these changes with a clear message${branch ? `, right here on the branch ${branch}` : ''}${push ? ', then push them' : ''}: ${all}`);
  },
}), { who: id });
/** Does something that changes how wide the chat is, and stays at its end. */
function atItsEnd(change) {
  const box = $('talk');
  const stick = box && atEnd(box);
  change();
  if (stick) box.scrollTop = box.scrollHeight;
}
const renderSides = () => atItsEnd(drawSides);
function drawSides() {
  if (!open) return;
  document.body.classList.toggle('full', full);
  const chat = $('dock').querySelector('.chat');
  for (const el of $('dock').querySelectorAll(':scope > :not(.chat)')) el.remove();
  renderWho();
  if (!full) return;
  if (changes && (changes.who !== open || changes.folder !== threads.now(open).folder)) changes = changesFor(open);
  const seek = h('input', { type: 'search', placeholder: 'Search chats and projects', 'aria-label': 'Search chats and projects', value: find, oninput: (e) => { find = e.target.value; renderChats(); } });
  chat.before(h('nav', { class: 'chats', 'aria-label': 'Chats' },
    h('div', { class: 'top' },
      h('button', { class: 'back', onclick: () => setFull(false) }, '‹ Back to the office'),
      h('select', { 'aria-label': 'Who you talk to', value: open, onchange: (e) => openAgent(e.target.value) }, people()),
      h('button', { class: 'btn go', onclick: () => newChat(open, { folder: threads.now(open).folder }) }, 'New chat'), seek),
    h('div', { class: 'scroll', id: 'chats' }),
    h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: async () => { const place = await inFolder(); if (place) newChat(open, place); } }, 'Open a folder…'))));
  if (changes) chat.after(changes.el);
  renderChats();
}
function renderChats() {
  const box = $('chats');
  if (!box) return;
  const top = box.scrollTop;
  box.replaceChildren(...chatList({ name: nameOf(open), now: threads.now(open), lines: office.chats[open] ?? [], old: threads.old(open), seen: projects, find }, {
    ago, redraw: renderChats,
    go: (id) => free(open) && enter(open, threads.go(open, id)),
    drop: (t) => confirmDialog('Delete this chat?', `“${titleOf(t)}” is taken out of Krampus.${t.session ? ` ${store.settings.providers.find((p) => p.id === t.app)?.name ?? 'Their AI'} may still have its own copy.` : ''}`, 'Delete it', () => { threads.drop(open, t.id); desk.closeThread({ id: t.id }); save(); renderChats(); }),
    start: async (folder) => { const place = await inFolder(folder); if (place) newChat(open, place); },
    past: (c) => openPast(open, c),
    close: async (folder) => { await desk.closeProject({ folder }); lookProjects(); },
  }));
  box.scrollTop = top;
}

function setOpen(id) {
  if (!id) { full = false; changes = null; }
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
  $('dock').querySelector('.composer textarea')?.focus();
  warm();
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
$('effort').addEventListener('change', (e) => { useEffort(e.target.value); });
$('model').addEventListener('change', (e) => {
  const picked = e.target.value;
  e.target.blur();
  if (picked === '+') { renderStrip(); return openSettings('ai', store.settings.main); }
  useModel(picked);
});

function renderDock() {
  if (open) return renderAgent();
  document.body.classList.remove('full');
  const old = $('dock').querySelector('.scroll');
  const top = old?.dataset.tab === tab ? old.scrollTop : 0;
  const asking = approvals.length + office.tasks.filter((t) => t.status === 'asking').length;
  const tabButton = (id, label, badge, count) =>
    h('button', { role: 'tab', 'aria-selected': String(tab === id), onclick: () => show(id) }, label, badge ? h('i', { 'aria-label': `${badge} need you` }, badge) : count ? h('i', { class: 'calm', 'aria-label': `${count} running` }, count) : null);
  const body = h('div', { class: 'scroll', 'data-tab': tab }, { team: teamList, work: workList, running: runningNow }[tab]());
  $('dock').replaceChildren(
    h('div', { class: 'tabs', role: 'tablist' }, tabButton('team', 'Team'), tabButton('work', 'Work', asking), tabButton('running', 'Running', null, programs)),
    body,
    h('div', { class: 'foot' }, h('div', { class: 'row' },
      h('button', { class: 'btn go', onclick: () => (tab === 'team' ? hireDialog() : taskDialog()) }, tab === 'team' ? 'Hire someone' : 'Give a task'),
      h('button', { class: 'btn', onclick: () => (tab === 'team' ? taskDialog() : desk.reveal({})) }, tab === 'team' ? 'Give a task' : 'Open files folder'))),
  );
  body.scrollTop = top;
  tickLive();
}

let programs = 0; // that keep running
let running = null; // what desk.running() said last
const runningNow = () => runningList(running, {
  talkTo: (name) => { const a = byName(name); if (a) openAgent(a.id); },
  see: (who) => desk.showBrowser({ who }),
  stopJob: (id) => { const t = office.tasks.find((x) => x.job === id); if (t) stopTask(t); else desk.stop({ id }); },
});
/** Looks again while you look at it. What you hold stays where it is when nothing changed. */
async function lookRunning() {
  const now = await desk.running();
  if (now.error || JSON.stringify(now) === JSON.stringify(running)) return;
  running = now;
  const body = !open && tab === 'running' && $('dock').querySelector('.scroll');
  if (!body) return;
  const buttons = () => [...body.querySelectorAll('button, summary')];
  const at = buttons().indexOf(document.activeElement);
  const top = body.scrollTop;
  body.replaceChildren(...runningNow());
  body.scrollTop = top;
  if (at >= 0) buttons()[at]?.focus({ preventScroll: true });
}
setInterval(() => { if (tab === 'running' && !open && !document.hidden) lookRunning(); }, 1500);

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
  const quick = ['What are you working on, and why?', 'Bring me a coffee', 'Take a new task from your manager', 'Dance for me'];
  $('dock').replaceChildren(h('div', { class: 'chat' }, h('div', { class: 'who', id: 'who' }), talk, h('div', { class: 'foot' },
    h('div', { class: 'quick', id: 'quick' }, quick.map((q) => h('button', { type: 'button', onclick: () => tell(a.id, q) }, q))), form)));
  composer(form, { label: `Talk to ${a.name}, or type /`, chat: a.id });
  renderSides();
  renderTalk(a.id);
}

function renderWho() {
  const a = agent(open);
  if (!a || !$('who')) return;
  const t = taskOf(a.id);
  const here = called.has(a.id);
  const queued = office.tasks.filter((x) => x.to === a.id && x.status === 'waiting').length;
  const { folder } = threads.now(a.id);
  const tool = (sign, words, onclick, on, say = full && !changes) => h('button', { class: `icon${on ? ' lit' : ''}`, title: words, 'aria-label': words, 'aria-pressed': on == null ? null : String(on), onclick }, sign(), say ? h('span', {}, words) : null);
  $('who').replaceChildren(...[
    h('div', { class: 'bar' },
      full ? null : h('button', { class: 'back', onclick: () => { world.goHome(); show(tab); } }, '‹ Back to everyone'),
      full ? null : tool(ICON.chats, 'Chats and projects', () => setFull(true)),
      tool(ICON.changes, 'Changes', () => setFull(true, !changes), !!changes),
      tool(full ? ICON.small : ICON.whole, full ? 'Leave full screen' : 'Full screen', () => setFull(!full), null, !changes)),
    h('div', { class: 'name' }, h('h2', {}, a.name), h('p', {}, `${a.role}, ${a.dept}${a.lead ? ' lead' : ''}`), thinksWith(a)),
    folder ? h('p', { class: 'where', title: folder }, `In the project ${folderName(folder)}`) : null,
    h('div', { class: 'now' }, h('span', { class: 'pill', 'data-pill': a.id }), h('span', { 'data-live': a.id })),
    t ? h('p', {}, `Task from ${nameOf(t.by)}: ${t.title}${queued ? `, and ${queued} more waiting` : ''}`) : queued ? h('p', {}, `${queued} waiting`) : null,
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => {
        if (here) called.delete(a.id);
        else if (!layout.spots.some((s) => s.kind === 'boss')) return toast('You have no office to call people to. Add one under Layout.');
        else { called.add(a.id); if (t) toast(`${a.name} will come when this task is done.`); }
        renderWho();
      } }, here ? 'Send back' : you.out ? 'Call to me' : 'Call to my office'),
      h('button', { class: 'btn', onclick: () => taskDialog(a.id) }, 'Give a task'),
      h('button', { class: 'btn', onclick: () => hireDialog(a) }, 'Edit'),
      browsing.has(a.id) ? h('button', { class: 'btn', onclick: () => desk.showBrowser({ who: a.name }) }, 'See their browser') : null,
      t ? h('button', { class: 'btn bad', onclick: () => stopTask(t) }, 'Stop work') : null),
  ].filter(Boolean));
  tickLive();
}

/** The AI, model and effort this person uses. */
function thinksWith(a) {
  const own = (a.brain ?? 'auto').split(':').slice(1);
  const p = aiOf(a);
  if (!p) return null;
  const model = own.join(':') || p.model;
  const effort = a.effort || store.settings.effort;
  return h('small', { class: 'hint' }, `${p.name}, ${modelName(p.models.find((m) => m.id === model) ?? { id: model })}, ${effort ? `${EFFORTS[effort].toLowerCase()} effort` : 'automatic effort'}`);
}

/** Keeps "where are they now" text current without rebuilding the panel. */
function tickLive() {
  for (const el of document.querySelectorAll('[data-since]')) el.textContent = lasting(Number(el.dataset.since));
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

/** Shows a file they mention or wrote in its folder. */
async function showFile(name) {
  const file = name.replace(/^file:\/\//, '').replace(/(:\d+(-\d+)?|#L\d+(-L?\d+)?)$/, '');
  const folder = open && threads.now(open).folder;
  const out = await desk.reveal({ file: folder && !/^([/~\\]|[a-z]:)/i.test(file) ? `${folder}/${file}` : file });
  if (out.error) toast(out.error);
}
document.addEventListener('click', (e) => {
  const code = e.target.closest?.('.code .copy')?.closest('.code');
  if (code) return copy(code.querySelector('pre').textContent, 'Copied.');
  const path = e.target.closest?.('.md .path');
  if (path) showFile(path.dataset.file);
});

const talkBox = (id) => (id === 'office' ? $('log') : id === open ? $('talk') : null);
const atEnd = (box) => box.scrollHeight - box.scrollTop - box.clientHeight < 80;
function fillDraft(el, { text, step }) {
  el.innerHTML = markdown(text);
  if (!text || step) el.append(h('span', { class: 'dots' }, step || 'Thinking'));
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
  const used = [];
  let waiting = [];
  let empty;
  let last = performance.now();
  const add = (text) => waiting.push(...Array.from(pieces.segment(text), (s) => s.segment));
  const timer = setInterval(() => {
    const now = performance.now();
    const n = Math.max(1, Math.round((waiting.length * (now - last)) / 250));
    last = now;
    if (!waiting.length) return empty?.();
    d.text += waiting.splice(0, n).join('');
    if (bot) sim.say(bot, d.text.length > 140 ? d.text.slice(-140).replace(/^\S*\s/, '') : d.text, 3); // the end of it, from a whole word on
    renderDraft(id);
  }, 35);
  renderTalk(id);
  return {
    used,
    soFar: () => (d.text + waiting.join('')).trim(),
    hear({ delta = '', reset }) {
      if (reset) { waiting = []; d.text = ''; renderDraft(id); }
      if (delta) d.step = '';
      add(delta);
    },
    /** What they do meanwhile. Long ones are notices about the AI. */
    step(text) { d.step = text.length < 90 ? text : ''; if (d.step) used.push(text); renderDraft(id); },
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

/** What was attached to a message. A click shows it in its folder. */
const filesOf = (files) => h('div', { class: 'files' }, files.map((f) => h('button', { type: 'button', title: `${f.name}. Show it in its folder`, onclick: async () => { const out = await desk.reveal({ file: f.path }); if (out.error) toast(out.error); } },
  f.thumb ? h('img', { src: f.thumb, alt: f.name }) : [ICON.file(), h('span', {}, f.name)])));

function renderTalk(id) {
  const box = talkBox(id);
  if (!box) return;
  const lines = office.chats[id] ?? [];
  const stick = atEnd(box);
  const rows = lines.slice(id === 'office' || full ? -300 : -80).map((l) => {
    const el = h('div', { class: `msg ${l.who}${l.bad ? ' bad' : ''}` });
    // Notes are kept as the agent knows them. "You" there is the agent, so say who for the boss.
    if (l.who === 'agent') { el.classList.add('md'); el.innerHTML = markdown(l.text); }
    else el.textContent = l.who === 'note' && id !== 'office' ? l.text.replace(/^You (asked|told|said)/gm, `${nameOf(id)} $1`).replace(/\b(asked|told|gave) you\b/, `$1 ${nameOf(id)}`).replace(/\. You said:/, `. ${nameOf(id)} said:`) : l.text;
    if (l.files) el.append(filesOf(l.files));
    if (l.changed) el.append(h('div', { class: 'files' }, l.changed.slice(0, 8).map((f) => h('button', { type: 'button', title: `${f}. Show it in its folder`, onclick: () => showFile(f) }, ICON.file(), h('span', {}, folderName(f)))), h('button', { type: 'button', class: 'btn', onclick: () => setFull(true, true) }, `See ${l.changed.length === 1 ? 'the change' : 'the changes'}`)));
    if (l.used) el.append(l.used.length === 1 ? h('div', { class: 'used' }, l.used[0]) : h('details', { class: 'used' }, h('summary', {}, `${l.used.length} steps`), h('ol', {}, l.used.map((x) => h('li', {}, x)))));
    if (l.task && task(l.task)) el.append(h('br'), h('button', { class: 'btn', onclick: () => taskView(task(l.task)) }, task(l.task).status === 'done' ? 'See the result' : 'See the task'));
    if (l.link) el.append(h('br'), webButton(l.link, 'Open the billing page'));
    return el;
  });
  if (drafts[id]) rows.push(fillDraft(h('div', { class: 'msg agent md draft' }), drafts[id]));
  rows.push(...approvals.filter((x) => x.who === id).map(approvalCard));
  const queue = turns.get(id)?.queue ?? [];
  rows.push(...queue.map((x) => h('div', { class: 'msg boss queued' }, x.text, x.files.length ? filesOf(x.files) : null,
    h('small', {}, 'Comes next ', h('button', { type: 'button', onclick: () => { queue.splice(queue.indexOf(x), 1); renderTalk(id); } }, 'Take it back')))));
  if (!rows.length) rows.push(h('div', { class: 'msg note' }, id === 'office' ? '' : `Say hello to ${nameOf(id)}, ask how it is going, or hand over some work.`));
  if (id === 'office') {
    const high = $('front').classList.contains('tall');
    const size = h('button', { class: 'icon', title: high ? 'Smaller' : 'Full height', 'aria-label': high ? 'Smaller' : 'Full height', onclick: () => tall() }, high ? ICON.small() : ICON.whole());
    box.replaceChildren(h('div', { class: 'talk' }, h('div', { class: 'size' }, size), rows.slice(high ? -100 : -12)));
  } else {
    box.replaceChildren(...rows);
    $('quick').hidden = lines.some((l) => l.who === 'boss');
  }
  if (stick || drafts[id]?.text === '') box.scrollTop = box.scrollHeight;
}

// ---------- the chat box ----------
/** Shows in every chat box whether somebody is answering there, or talking with you. */
function drawBoxes() {
  const forms = [...document.querySelectorAll('form[data-chat]')];
  if (onCall && !forms.some((f) => f.dataset.chat === onCall.chat)) return hangUp(); // you went elsewhere
  for (const form of forms) form.draw();
}
let onCall = null; // the live voice chat: { chat, state, level, voice }
/** You talk, they answer aloud, and it is your turn again, until you hang up. */
async function liveVoice(chat) {
  if (onCall) { const same = onCall.chat === chat; hangUp(); if (same) return; } else if (isListening()) return toast('Finish speaking first.');
  const me = (onCall = { chat, state: 'Getting ready…', level: 0 });
  const here = () => onCall === me && (chat === 'office' || agent(chat));
  const show = (state) => { me.state = state; if (onCall === me) drawBoxes(); };
  const hear = async () => { const text = await listen(store.settings.language, show, { pause: 900, onLevel: (n) => { me.level = n; drawBoxes(); } }); me.level = 0; return text; };
  /** false when they wait for your yes or no before they can go on. */
  const over = async (turn) => {
    let ended = false;
    turn.finally(() => (ended = true));
    while (here() && !ended) { if (approval(chat) && !speechSynthesis.speaking) return false; await wait(200); }
    return true;
  };
  let silent = 0;
  try {
    while (here()) {
      const text = await hear();
      if (!here()) break;
      if (!text) { if (++silent < 6) continue; toast('It was quiet for a while, so the voice chat ended.'); break; }
      silent = 0;
      if (/^\W*(good)?bye( bye)?\W*$|^\W*(hang up|end (the )?(call|chat))\W*$/i.test(text)) break;
      me.voice = null;
      show('Thinking…');
      const turn = tell(chat, text);
      while (!(await over(turn))) { const word = await hear(); if (word && here()) await tell(chat, word); show('Thinking…'); }
      if (!here()) break;
      await me.voice?.finish();
    }
  } catch (err) { toast(err.message); }
  if (onCall === me) hangUp();
}
function hangUp() {
  onCall = null;
  stopListening();
  speechSynthesis.cancel();
  drawBoxes();
}

/**
 * Plus for files, the text, live voice, the microphone, and send or stop. Enter sends, Shift+Enter makes a new line.
 * A / at the start opens the list of commands. chat: 'office' or somebody's id.
 */
function composer(form, { label, chat = 'office' }) {
  form.dataset.chat = chat;
  const menu = h('div', { class: 'menu', role: 'listbox', id: `menu-${chat}`, 'aria-label': 'Commands', hidden: true });
  const input = h('textarea', { rows: 1, placeholder: label, 'aria-label': label, role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': menu.id });
  const tray = h('div', { class: 'tray', hidden: true });
  let files = []; // chosen, not sent yet
  let sending = false;
  async function submit(text) {
    text = text.trim();
    if (sending || (!text && !files.length)) return;
    try {
      if (!runCommand(text, chat)) {
        sending = true;
        const kept = [];
        for (const f of files) kept.push(await keepFile(f, (s) => (input.placeholder = s)));
        tell(chat, text || (kept.length > 1 ? 'Have a look at these.' : 'Have a look at this.'), kept);
        files = [];
        drawTray();
      }
      input.value = '';
    } catch (err) { toast(err.message); } // what was typed stays, to correct it
    sending = false;
    suggest();
    form.draw();
  }
  function drawTray() {
    tray.hidden = !files.length;
    tray.replaceChildren(...files.map((f) => {
      const picture = f.type.startsWith('image/') && h('img', { src: URL.createObjectURL(f), alt: '' });
      if (picture) picture.onload = picture.onerror = () => URL.revokeObjectURL(picture.src);
      return h('span', { class: 'chosen' }, picture || ICON.file(), h('span', {}, f.name), h('button', { type: 'button', 'aria-label': `Leave out ${f.name}`, onclick: () => { files = files.filter((x) => x !== f); drawTray(); form.draw(); input.focus(); } }, '×'));
    }));
  }
  form.attach = (more) => {
    const all = [...files, ...more];
    if (all.length > 10) toast('Ten files at a time. Share a whole folder with /add-dir.');
    files = all.slice(0, 10);
    drawTray();
    form.draw();
    input.focus();
  };
  let fits = [];
  let at = 0;
  let lines = []; // the buttons in the list
  function suggest(list = offers(input.value, chat)) {
    fits = list;
    const all = input.value === '/'; // then each kind has a heading
    const part = (x, i) => (all && x.group !== fits[i - 1]?.group ? [h('div', { class: 'part', role: 'presentation' }, `${x.group} (${fits.filter((y) => y.group === x.group).length})`)] : []);
    lines = fits.map((x, i) => h('button', { type: 'button', role: 'option', tabindex: -1, id: `${menu.id}-${i}`, 'aria-selected': 'false', onclick: () => pick(x) },
      h('b', {}, x.label ?? `/${x.name}`, x.arg ? h('i', {}, ` ${x.arg}`) : null, x.on ? h('i', {}, ' now') : null), h('span', {}, x.words)));
    menu.replaceChildren(...fits.flatMap((x, i) => [...part(x, i), lines[i]]));
    menu.hidden = !fits.length;
    input.setAttribute('aria-expanded', String(!menu.hidden));
    if (menu.hidden) return input.removeAttribute('aria-activedescendant');
    menu.scrollTop = 0;
    mark(Math.max(0, fits.findIndex((x) => x.on)));
  }
  function mark(i) {
    lines[at]?.setAttribute('aria-selected', 'false');
    at = i;
    lines[at].setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', lines[at].id);
    if (at) lines[at].scrollIntoView({ block: 'nearest' }); else menu.scrollTop = 0; // with its heading
  }
  form.relist = () => { if (fits.length) suggest(); }; // there may be new skills
  /** Runs it, or waits for what should follow. */
  function pick(x, run = true) {
    input.focus();
    if (run && (x.full || !(x.arg || x.skill))) return submit(x.full ?? `/${x.name}`);
    input.value = `/${x.name} `;
    suggest();
  }
  menu.addEventListener('mousedown', (e) => e.preventDefault()); // the text box keeps the focus
  input.addEventListener('input', () => { suggest(); if (input.value.length === 1) warm(chat); });
  input.addEventListener('blur', () => suggest([]));
  input.addEventListener('paste', (e) => { if (e.clipboardData.files.length) { e.preventDefault(); form.attach(e.clipboardData.files); } });
  const pickFiles = h('input', { type: 'file', multiple: true, hidden: true, tabindex: -1, 'aria-hidden': 'true', onchange: () => { form.attach(pickFiles.files); pickFiles.value = ''; } });
  const plus = h('button', { type: 'button', class: 'icon', title: 'Attach files or pictures. You can also drop or paste them', 'aria-label': 'Attach files or pictures', onclick: () => pickFiles.click() }, ICON.plus());
  const wave = h('button', { type: 'button', class: 'icon', title: 'Live voice chat', 'aria-label': 'Live voice chat', onclick: () => liveVoice(chat) }, ICON.wave());
  const mic = h('button', { type: 'button', class: 'icon', title: 'Speak instead of typing', 'aria-label': 'Speak instead of typing', onclick: async () => {
    if (isListening()) return stopListening();
    mic.classList.add('on');
    mic.setAttribute('aria-label', 'Finish speaking');
    try {
      const text = await listen(store.settings.language, (s) => (input.placeholder = s));
      if (text) input.value = `${input.value.trimEnd()} ${text}`.trim(); // to read over before it is sent
      else toast('I did not hear anything. Try again a little closer to the microphone.');
    } catch (err) { toast(err.message); }
    mic.classList.remove('on');
    mic.setAttribute('aria-label', 'Speak instead of typing');
    form.draw();
    input.focus();
  } }, ICON.mic());
  const go = h('button', { class: 'icon go' });
  const bars = h('span', { class: 'bars', 'aria-hidden': 'true' }, [0.5, 0.8, 1, 0.7, 0.4].map(() => h('i')));
  const state = h('button', { type: 'button', onclick: () => onCall?.voice?.stop() });
  const call = h('div', { class: 'call', hidden: true }, bars, state, h('button', { type: 'button', class: 'btn bad', onclick: hangUp }, 'End'));
  form.draw = () => {
    const on = onCall?.chat === chat ? onCall : null;
    call.hidden = !on;
    mic.disabled = !!onCall;
    wave.classList.toggle('on', !!on);
    wave.setAttribute('aria-pressed', String(!!on));
    if (on) {
      if (state.textContent !== on.state) state.textContent = on.state;
      [...bars.children].forEach((b, i) => (b.style.height = `${4 + on.level * [9, 15, 20, 14, 8][i]}px`));
    }
    const stop = turns.has(chat) && !input.value.trim() && !files.length;
    input.placeholder = sending ? input.placeholder : turns.has(chat) ? 'Enter to send it next' : label;
    if (go.dataset.stop === String(stop)) return;
    go.dataset.stop = String(stop);
    go.type = stop ? 'button' : 'submit';
    go.title = stop ? 'Stop this answer' : 'Send';
    go.setAttribute('aria-label', go.title);
    go.replaceChildren(stop ? ICON.stop() : ICON.send());
  };
  go.addEventListener('click', (e) => { if (go.type === 'button') { e.preventDefault(); desk.stop({ id: turns.get(chat)?.id }); } });
  input.addEventListener('input', form.draw);
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (fits.length) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (move) { e.preventDefault(); return mark((at + move + fits.length) % fits.length); }
      const jump = { PageDown: 8, PageUp: -8 }[e.key];
      if (jump) { e.preventDefault(); return mark(Math.min(fits.length - 1, Math.max(0, at + jump))); }
      if (e.key === 'Escape') { e.stopPropagation(); return suggest([]); }
      if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); return pick(fits[at], !!fits[at].full); }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); return pick(fits[at]); }
    }
    if (e.key === 'Escape' && turns.has(chat)) { e.stopPropagation(); return desk.stop({ id: turns.get(chat).id }); }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(input.value); }
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(input.value); });
  form.replaceChildren(menu, tray, call, h('div', { class: 'line' }, plus, input, wave, mic, go), pickFiles);
  form.draw();
  return input;
}
/** Puts a file where the team can open it. Recordings are written down first, on this computer. */
async function keepFile(file, onState) {
  onState(`Attaching ${file.name}…`);
  const words = SOUND.test(file.name) || /^(audio|video)\//.test(file.type) ? await written(file, onState) : '';
  const out = await desk.attach({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), words });
  if (out.error) throw new Error(out.error);
  return { path: out.path, name: out.name, thumb: out.thumb };
}
// Files can be dropped anywhere on a chat.
document.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  if (e.defaultPrevented || !e.dataTransfer.files.length) return;
  e.preventDefault();
  if (!document.querySelector('dialog[open]')) (e.target.closest?.('#dock')?.querySelector('form[data-chat]') ?? $('command')).attach(e.dataTransfer.files);
});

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
      ...(a && { notes: linesOf(f.get('notes')), keep: f.get('keep') === 'on' }),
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
  a ? field('What they have learned', h('textarea', { name: 'notes', maxlength: 40000, value: (a.notes ?? []).join('\n') }), 'One thing on each line. They add to it themselves.') : null,
  h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'lead', checked: a?.lead ?? false }), 'Leads the department, and gets the cabin if there is one'),
  a ? h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'keep', checked: a.keep ?? false }), 'Always keep them, also when there is no work') : null,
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
  hire: (back) => hireDialog(null, { back }), edit: (a, back) => hireDialog(a, { back }), layout: () => layoutDialog(), memory: () => memoryDialog(), checkTeam: () => checkTeam(true), decides: () => staffer()?.name ?? 'Whoever leads', talk: (a) => { closeDialog(); openAgent(a.id); }, desks: (dept) => layout.desks(dept).length,
  setGoals: (goals) => { if (goals === (office.goals ?? '')) return; office.goals = goals; office.rest = null; notBefore = 0; changed(); lookAhead(); },
}, tab);
const layoutDialog = () => openPlanner({ plan: office.plan, departments: office.departments, team: roster(), look: { nextColor }, apply: (next) => { redesign(next); toast('Your new office is ready.'); } });

const people = (first) => [
  first,
  ...deptNames().map((d) => h('optgroup', { label: d }, office.team.filter((a) => a.dept === d).map((a) => h('option', { value: a.id }, `${a.name}, ${a.role}`)))),
].filter(Boolean);

function taskDialog(to) {
  const places = projects?.open ?? store.settings.outside.projects ?? [];
  openDialog(sheet('Give a task', ['Give task', (f) => {
    const [title, brief, id] = [f.get('title').trim(), f.get('brief').trim(), f.get('to')];
    if (!id) { tell('office', `${title}${brief ? `\n${brief}` : ''}`); return; }
    addTask({ title, brief: brief || title, to: id, why: f.get('why').trim(), asked: `${title}\n${brief}`, folder: f.get('folder') || undefined });
    office.rest = null;
    toast(`${nameOf(id)} has it.`);
    if (!open) show('work');
  }],
  field('Who', h('select', { name: 'to', value: to ?? '' }, people(h('option', { value: '' }, `Let ${chief()?.name ?? 'the office'} decide who does what`)))),
  field('Task', h('input', { name: 'title', required: true, maxlength: 120, placeholder: 'Write the welcome email for new customers' })),
  field('Details', h('textarea', { name: 'brief', maxlength: 20000, placeholder: 'Audience, tone, length, anything they should know' }), 'Optional'),
  places.length ? field('Project', h('select', { name: 'folder', value: (to && threads.now(to).folder) || '' }, h('option', { value: '' }, 'None, in the office’s own folder'), places.map((p) => h('option', { value: p }, folderName(p))))) : null,
  field('Why it matters', h('input', { name: 'why', maxlength: 300, placeholder: 'New customers do not know where to start' }), 'Optional. People do better work when they know the reason.')));
}

function taskView(t) {
  const over = ['stopped', 'failed'].includes(t.status);
  const who = h('select', { 'aria-label': 'Who does it', value: t.to }, people());
  const result = h('div', { class: 'md' });
  result.innerHTML = markdown(t.result ?? '');
  const written = t.changed ?? [...new Set(t.steps.filter((s) => s.startsWith('Writing ')).map((s) => s.slice(8)))];
  openDialog(h('div', { class: 'sheet' },
    h('div', { class: 'row' }, h('h2', {}, t.title), h('span', { class: `pill ${t.status}` }, LABEL[t.status])),
    h('p', { class: 'hint' }, `${originOf(t)}${t.via ? ` Done with ${t.via}.` : ''}`),
    t.error ? h('p', { class: 'err' }, t.error) : null,
    t.link ? h('div', { class: 'row' }, webButton(t.link, 'Open the billing page')) : null,
    t.result ? result : h('p', { class: 'brief' }, t.brief),
    t.status === 'done' && t.via !== 'Demo' && written.length ? h('div', { class: 'row' }, written.map((file) => h('button', { class: 'btn', onclick: () => showFile(file) }, `Show ${folderName(file)}`))) : null,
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
  if (e.type === 'programs') { programs = e.count; if (!open) renderDock(); if (tab === 'running') lookRunning(); return; }
  if (e.type === 'projects') { projects = e.projects; if (full) renderChats(); return; }
  if (e.type !== 'settings') return live.get(e.id)?.(e);
  setSettings(e.settings);
  refreshSettings();
  for (const form of document.querySelectorAll('form[data-chat]')) form.relist();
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
const command = composer($('command'), { label: 'Tell the office what you need, or type /' });
command.addEventListener('focus', () => { if (office.chats.office?.length) $('log').hidden = false; });
$('stage').addEventListener('pointerdown', (e) => { if (!e.target.closest('#front')) { if ($('front').classList.contains('tall')) tall(false); $('log').hidden = true; } });
for (const [id, sign, words, action] of [
  ['walk', ICON.walk, 'Walk around', () => (walk.on ? walk.leave() : walk.enter())],
  ['whole', ICON.whole, 'Whole office', () => { walk.leave(); world.goHome(); if (open) show(tab); }],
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
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || $('dialog').open) return; if (full) setFull(false); else if (open) { world.goHome(); show(tab); } else if (walk.on) walk.leave(); else if ($('front').classList.contains('tall')) tall(false); });
/** The line between the office and the panel can be dragged. Two clicks bring back the usual width. */
function widen(px) {
  const size = Number(getComputedStyle(document.documentElement).getPropertyValue('--size')) || 1;
  if (px) office.dock = Math.round(Math.min(innerWidth - 300, Math.max(320, px)));
  else delete office.dock;
  atItsEnd(() => { $('dock').style.width = office.dock ? `${office.dock / size}px` : ''; });
  $('grip').setAttribute('aria-valuenow', $('dock').offsetWidth);
}
$('grip').addEventListener('pointerdown', (e) => { $('grip').setPointerCapture(e.pointerId); e.preventDefault(); });
$('grip').addEventListener('pointermove', (e) => { if ($('grip').hasPointerCapture(e.pointerId)) widen(innerWidth - e.clientX); });
$('grip').addEventListener('lostpointercapture', save);
$('grip').addEventListener('dblclick', () => { widen(); save(); });
$('grip').addEventListener('keydown', (e) => { const by = { ArrowLeft: 24, ArrowRight: -24 }[e.key]; if (by) { e.preventDefault(); widen($('dock').getBoundingClientRect().width + by); save(); } });
widen(office.dock);
renderDock();
renderStrip();
renderTalk('office');
if (connected().length) desk.models().then((out) => out.error || setSettings(out)); // new models show up by themselves
