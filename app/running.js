// The Running tab: everything that is in use right now, as it happens.
import { EFFORTS, desk, h, mainAI, modelName, short, store, toast } from './ui.js';
import { openSettings } from './settings.js';

const DOING = { work: 'Working', chat: 'Talking to you', plan: 'Planning', advise: 'Giving advice', assign: 'Handing out work', settle: 'Deciding', staff: 'Checking the team' };
const STATE = { on: 'On', off: 'Off', paused: 'Paused', starting: 'Starting', opening: 'Connecting', claude: 'Through your Claude' };
const reading = new Set(); // programs whose output you opened

export function lasting(since) {
  const s = Math.max(0, Math.round((Date.now() - since) / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}
const time = (since) => h('span', { 'data-since': since }, lasting(since));
const part = (title, ...kids) => [h('h3', {}, title), ...kids.flat()];
const none = (text) => h('p', { class: 'hint' }, text);
/** Waits for the office to say no, in words. */
const act = async (call, data) => { const out = await desk[call](data); if (out.error) toast(out.error); };

/** now: what desk.running() said. talkTo(name), see(name) and stopJob(id) are done by the office. */
export function runningList(now, { talkTo, see, stopJob }) {
  const s = store.settings;
  const main = mainAI();
  const backup = s.backup && s.providers.find((p) => p.id === s.backup && p.connected && p.id !== main?.id);
  const named = (p) => modelName(p.models.find((m) => m.id === p.model) ?? { id: p.model });
  const left = s.usage.limits?.[main?.id];
  const skills = (now?.jobs ?? []).flatMap((j) => j.skills.map((name) => ({ name, who: j.who })));
  const own = s.outside.skills.filter((x) => x.on).length;
  const fromClaude = s.fromClaude === false ? 0 : (s.claude ?? []).length;

  const person = (j) => h('div', { class: 'run' },
    h('div', { class: 'row head' }, h('button', { class: 'plain', onclick: () => talkTo(j.who) }, h('b', {}, j.who)), h('span', { class: 'pill working' }, DOING[j.kind] ?? j.kind)),
    j.title ? h('p', {}, j.title) : null,
    h('p', { class: 'now' }, j.step || 'Thinking'),
    h('small', {}, [j.ai, j.model && modelName({ id: j.model }), j.effort && `${EFFORTS[j.effort].toLowerCase()} effort`, j.tokens ? `${short(j.tokens)} tokens` : null].filter(Boolean).join(', '), ', ', time(j.since)),
    j.skills.length ? h('small', {}, `Skill in use: ${j.skills.join(', ')}`) : null,
    j.kind === 'work' ? h('div', { class: 'row' }, h('button', { class: 'btn bad', onclick: () => stopJob(j.id) }, 'Stop')) : null);

  const program = (p) => h('div', { class: 'run' },
    h('code', { title: p.command }, p.command.length > 160 ? `${p.command.slice(0, 160)}…` : p.command),
    h('small', {}, `${p.stays ? 'Keeps running' : 'Runs until it is done'}, started by ${p.who || 'your team'}, `, time(p.since)),
    h('div', { class: 'row' },
      p.ports.map((port) => h('button', { class: 'btn go', title: 'Opens in your browser', onclick: () => act('openPort', { port }) }, `Open port ${port}`)),
      h('button', { class: 'btn bad', onclick: () => act('stopProgram', { id: p.id }) }, 'Stop')),
    h('details', { open: reading.has(p.id), ontoggle: (e) => (e.target.open ? reading.add(p.id) : reading.delete(p.id)) }, h('summary', {}, 'What it says'), h('pre', { class: 'page', tabindex: 0 }, p.said)));

  return [
    ...part('AI', main
      ? [h('p', {}, `${main.name}, ${named(main)}, ${s.effort ? `${EFFORTS[s.effort].toLowerCase()} effort` : 'automatic effort'}.${backup ? ` Backup: ${backup.name}, ${named(backup)}.` : ''}`),
        left?.session || left?.week ? none(`Left of your plan: ${[left.session && `${left.session.remaining}% for this session`, left.week && `${left.week.remaining}% for this week`].filter(Boolean).join(', ')}.`) : null]
      : none('No AI is connected, so everyone follows a demo script.'),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => openSettings('ai', main?.id) }, 'Change AI'))),
    ...part('People at work', now?.jobs.length ? now.jobs.map(person) : none('Nobody is working right now.')),
    ...part('Programs and ports', now?.programs.length ? now.programs.map(program) : none('Nothing is running. Programs your team starts, such as a website on this computer, show up here with their port.')),
    ...part('Skills', skills.length ? skills.map((x) => h('p', {}, h('b', {}, x.name), ` used by ${x.who}`)) : none('No skill is in use right now.'),
      none(`Your team has ${own} of its own${fromClaude ? ` and ${fromClaude} from Claude Code` : ''}.`),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => openSettings('skills') }, 'See skills'))),
    ...part('Connections', now?.services.length ? now.services.map((x) => h('p', {}, h('b', {}, x.name), ` ${(STATE[x.state] ?? x.state).toLowerCase()}`)) : none('No service is connected.'),
      (now?.pages ?? []).map((p) => h('div', { class: 'row head' }, h('p', {}, h('b', {}, p.who), ` has ${p.host} open`), h('button', { class: 'btn', onclick: () => see(p.who) }, 'Look'))),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => openSettings('connections') }, 'Connect a service'))),
  ].filter(Boolean);
}
