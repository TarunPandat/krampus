// Stand-ins used when no AI is connected, so the office can be explored without a key.
// Everything they say is scripted, and they say so. Moving around the office is real.
import { FOODS } from '../app/food.js';
import { Stopped } from './ai.js';

export const pause = (ms, signal) =>
  new Promise((done, fail) => {
    const t = setTimeout(done, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); fail(new Stopped()); }, { once: true });
  });

async function speak(text, { onText, signal }) {
  for (const word of text.split(/(?<= )/)) { onText(word); await pause(35, signal); }
  return text;
}
const via = 'Demo';

/** A task name made from what the boss typed. */
function titled(text) {
  const t = text.replace(/[.!\s]+$/, '');
  return t.length > 70 ? `${t.slice(0, 70).replace(/\s+\S*$/, '')}…` : t;
}
/** "let Omar go" is a goodbye, "let Omar know we go live" is not. */
const FIRE = /\b(fire|dismiss|sack|terminate|lay ?off)\b|\blet\s+\S+(\s+and\s+\S+)?\s+go\W*$/i;
const HIRE = /\b(?:hire|create|add|recruit)\b\s+(?:an?\s+|another\s+|new\s+)*([a-z ]{2,40}?)(?:\s+(?:called|named)\s+([a-z]+))?[.!]?$/i;
const step = (arms, body, beats = 4) => ({ arms, body, beats });
const DANCES = [
  [/\brobot dance\b|\bdance like a robot\b/i, 'robot dance', [step('robot', 'stand', 8), step('robot', 'step'), step('robot', 'spin')]],
  [/\b(stretch|exercise|work ?out|squats?)\b/i, 'morning exercise', [step('up', 'sway'), step('wide', 'squat'), step('forward', 'squat'), step('swing', 'jump')]],
  [/\b(take a )?bow\b/i, 'bow', [step('down', 'bow', 3), step('down', 'stand', 1)]],
  [/\bdanc(e|ing)\b/i, 'office dance', [step('pump', 'bounce'), step('swing', 'step'), step('up', 'sway'), step('clap', 'kick'), step('roll', 'bounce'), step('wide', 'spin'), step('up', 'jump', 2)]],
];
const mentions = (text, words) => new RegExp(`(^|\\W)${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\W|$)`, 'i').test(text);

export async function plan({ me, team, text, onText, signal }) {
  await pause(900, signal);
  const leavers = FIRE.test(text) ? team.filter((a) => a.name !== me.name && mentions(text, a.name)).map((a) => a.name) : [];
  if (leavers.length) return { result: { reply: 'Done. They are packing up.', hires: [], tasks: [], leavers }, via };
  const hire = text.match(HIRE);
  if (hire) {
    const role = hire[1].trim().replace(/^./, (c) => c.toUpperCase());
    return { result: { reply: `On it. I've asked HR to bring in a ${role.toLowerCase()}.`, hires: [{ name: hire[2] ?? '', role, dept: '', brief: '' }], tasks: [] }, via };
  }
  if (/\?\s*$/.test(text) || text.split(' ').length < 4) {
    return { result: { reply: await speak(`I'm running on a demo script, so I can't really answer that. Connect Claude under Settings, AI, and ask me again.`, { onText, signal }), hires: [], tasks: [] }, via };
  }
  const named = team.filter((a) => mentions(text, a.name));
  if ((/\b(bring|fetch|grab|hungry|thirsty|order)\b/i.test(text) && FOODS.some((f) => f.words.test(text))) || (/\bdance\b/i.test(text) && DANCES.some(([re]) => re.test(text)))) {
    const who = named[0] ?? team.find((a) => /office|assistant|runner/i.test(a.role)) ?? team.find((a) => a.name !== me.name) ?? me;
    return { result: { reply: `${who.name} is on the way.`, hires: [], tasks: [], errands: [{ who: who.name, what: text }] }, via };
  }
  const leads = team.filter((a) => a.lead && a.name !== me.name);
  const people = named.length ? named : leads.sort(() => Math.random() - 0.5).slice(0, 3);
  const short = titled(text);
  const tasks = people.map((a) => ({ title: `${a.dept}: ${short}`, brief: `${text}\n\nCover the part that belongs to ${a.dept}.`, assignee: a.name, after: [] }));
  if (tasks.length > 1) tasks.push({ title: `Combine: ${short}`, brief: `Pull the results together for the boss.`, assignee: me.name, after: tasks.map((_, i) => i) });
  return { result: { reply: `Understood. ${people.map((a) => a.name).join(', ')} will take ${people.length > 1 ? 'a part each, and I will pull it together' : 'it'}.`, hires: [], tasks }, via };
}

/** Matches the everyday things a boss says. A real AI understands far more than this. */
export async function chat({ me, team, boss, text, facts, call, ...io }) {
  await pause(500, io.signal);
  const say = async (line) => ({ result: await speak(line, io), via });
  const does = async (name, input, line) => {
    try { const said = await call(name, input); return say(line ?? said); } catch (err) { if (err instanceof Stopped) throw err; return say(err.message); }
  };
  const others = team.filter((a) => a.name !== me.name);
  const depts = [...new Set(team.map((a) => a.dept))];
  const person = others.find((a) => mentions(text, a.name));
  const dept = depts.find((d) => mentions(text, d));
  const lead = (d) => others.find((a) => a.dept === d && a.lead) ?? others.find((a) => a.dept === d);
  const t = facts.task;

  const leavers = FIRE.test(text) ? others.filter((a) => mentions(text, a.name)).map((a) => a.name) : [];
  if (leavers.length) return does('dismiss_colleague', { who: leavers, why: `${boss} asked for it.` });
  const hire = /\b(hire|recruit)\b/i.test(text) && text.match(HIRE);
  if (hire) return does('hire_colleague', { role: hire[1].trim().replace(/^./, (c) => c.toUpperCase()), dept: '', name: hire[2] ?? '', brief: '', why: `${boss} asked for it.` });

  if (t && /\bwho\b.*\b(gave|assigned|asked|told|sent|wants?)\b/i.test(text)) return say(`${t.by === boss ? `You did, ${boss}` : `${t.by} gave it to me`}. It's “${t.title}”.${t.why ? ` The reason: ${t.why}` : ''}`);
  if (t && /^\s*(but\s+)?why\b|\bwhy (are|is|do)\b/i.test(text)) return say(t.why ? `Because of this: ${t.why}` : `${t.by === boss ? 'You' : t.by} asked for it, and didn't say why.`);
  if (/\b(what|which)\b.*\b(work\w*|doing|task|busy|up to|on your (desk|plate))\b|\bhow('?s| is)( it| the)?\b.*\b(going|work|task)|\bstatus\b/i.test(text)) {
    if (!t) return say(`Nothing on my desk right now. ${facts.doing}. Shall I take something on?`);
    return say(`I'm on “${t.title}”.${t.step ? ` Right now: ${t.step[0].toLowerCase()}${t.step.slice(1)}.` : ''} ${t.by === boss ? 'You asked me for it' : `${t.by} gave it to me`}.${t.why ? ` The reason: ${t.why}` : ''}${facts.waiting ? ` After that I have ${facts.waiting} more waiting.` : ''}`);
  }
  const moves = DANCES.find(([re]) => re.test(text));
  if (moves) return does('perform', { name: moves[1], moves: moves[2], seconds: 15, place: 'boss', others: [] }, 'Coming to your office. Watch this.');
  const thing = text.match(/\b(?:bring|get|fetch|grab|make)\s+(?:me\s+)?(?:an?\s+|some\s+|the\s+|my\s+)?(files?|report|folder)\b/i);
  const food = /\b(bring|get|fetch|grab|make|want|like|need|have|hungry|thirsty|order)\b/i.test(text) && !/\b(you|break)\b/i.test(text) ? FOODS.filter((f) => f.words.test(text)) : [];
  const things = thing ? [thing[1].toLowerCase()] : text.split(/\band\b|,/i).map((x) => food.find((f) => f.words.test(x))?.name).filter(Boolean);
  if (things.length) return does('bring', { things: things.map((name) => ({ name })), to: '' }, 'On my way, give me a minute.');
  if (/\b(take|get|ask for|collect|pick up)\b.*\b(tasks?|work|jobs?)\b/i.test(text) && (person || dept || /\b(manager|lead|boss)\b/i.test(text))) {
    const from = person ?? (dept && lead(dept)) ?? others.find((a) => /manager/i.test(a.role) && a.dept === 'Management') ?? others.find((a) => a.dept === me.dept && a.lead) ?? others.find((a) => a.lead);
    if (from) return does('ask_for_work', { who: from.name });
  }
  if (person && /\b(ask|check with|advice|help from|consult)\b/i.test(text)) return does('ask_colleague', { who: person.name, question: text.replace(new RegExp(`^.*?${person.name}\\s*(about|for|to|if|whether)?\\s*`, 'i'), '') || text });
  if (person && /\b(tell|inform|let)\b/i.test(text)) return does('tell_colleague', { who: person.name, message: text.replace(new RegExp(`^.*?${person.name}\\s*(that|to|know)?\\s*`, 'i'), '') || text }, `I'll tell ${person.name} now.`);
  if (/\b(stop|cancel|drop)\b/i.test(text) && t) return does('stop_task', { title: t.title }, `Stopped. I've put “${t.title}” down.`);
  const spot = [['toilet', /\b(toilet|restroom|washroom|bathroom)\b/i], ['lunch', /\b(lunch|eat|cafeteria|canteen)\b/i], ['coffee', /\bcoff?ee? break|\bhave a coff?ee?\b/i], ['lounge', /\b(break|rest|lounge|relax)\b/i], ['desk', /\byour desk\b|\bback to work\b/i], ['boss', /\b(my (office|cabin|desk|room)|come (here|over|to me|in)|see me)\b/i]].find(([, re]) => re.test(text))?.[0];
  if (/\b(go|come|walk|visit|take|have|see|meet|head|get back)\b/i.test(text) && (person || dept || spot)) return does('go_to', { place: person?.name ?? (spot === 'boss' ? 'boss' : dept ?? spot), having: '' }, spot === 'boss' ? 'Coming.' : 'Sure, going now.');
  if (/\b(write|make|build|draft|prepare|create|design|plan|research|check)\b/i.test(text)) return does('create_task', { title: titled(text), brief: text, assignee: (person ?? me).name }, person ? `I've passed it to ${person.name}.` : `Sure, I'll start on it now.`);
  if (/^\s*(hi|hello|hey|good (morning|afternoon|evening)|namaste)\b/i.test(text)) return say(`Hi ${boss}! ${facts.doing}. What do you need?`);
  if (/\bthank/i.test(text)) return say('Any time!');
  return say(`I'm on a demo script, so I only follow simple requests: ask what I'm working on, send me to someone, or tell me to bring you a coffee. Connect Claude under Settings, AI, and we can really talk.`);
}

export async function staff({ signal }) {
  await pause(900, signal);
  return { result: { reply: 'I looked at the workload. I run on a demo script, so I leave the team as it is. With an AI connected I move work, hire and let people go to fit it.', moves: [], hires: [], leavers: [] }, via };
}

const ADVICE = [
  'Keep it short, and put the thing they must decide at the top.', 'I would show it to one person outside the team before it goes out.',
  'Check the numbers twice. That is where we got caught last time.', 'Start with the smallest version that works, then add to it.',
];
export async function advise({ me, ...io }) {
  await pause(1600, io.signal);
  return { result: await speak(`${ADVICE[Math.floor(Math.random() * ADVICE.length)]} (Demo advice from ${me.name}.)`, io), via };
}

export async function assign({ me, from, signal }) {
  await pause(1600, signal);
  return { result: { reply: `Good timing, ${from.name}. I have just the thing.`, title: `Tidy up the ${from.dept} notes`, brief: `Go through the notes of ${from.dept}, remove what is out of date and list what is missing.`, why: `${me.name} wants the notes ready before the next team meeting.` }, via };
}

export async function work({ me, team, task, inputs, call, onStep, signal }) {
  const steps = [...inputs.map((i) => `Reading ${i.from}'s notes`), 'Making a plan', 'Writing a first draft', null, 'Checking the details', 'Polishing'];
  const helper = team.filter((a) => a.name !== me.name && !/office boy|peon/i.test(a.role)).sort((a, b) => (b.dept === me.dept) - (a.dept === me.dept) || Math.random() - 0.5)[0];
  for (const s of steps) {
    if (s) onStep(s);
    else if (helper) { onStep(`Asking ${helper.name} for advice`); await call('ask_colleague', { who: helper.name, question: `Could you look at “${task.title}” with me? What would you do differently?` }).catch((e) => { if (e instanceof Stopped) throw e; }); }
    await pause(2500 + Math.random() * 2500, signal);
  }
  return {
    result: `**This is a demo result.** No AI was used, so there is no real work here.\n\nWith an AI connected, ${me.name} (${me.role}) would now hand you the finished work for “${task.title}”, with any files saved in your office folder.`,
    via,
  };
}
