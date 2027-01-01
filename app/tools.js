// What the team may do outside the office: rules for this computer, connected services, and skills.
import { confirmDialog, desk, during, field, h, openDialog, options, scopes, setSettings, store, toast } from './ui.js';

const RULE = { auto: 'Ask me only when it is critical', ask: 'Ask me every time', allow: 'Never ask me', never: 'Not allowed' };
const KINDS = {
  change: ['Change files in folders you share', 'Their own folder is always theirs to use.'],
  run: ['Run commands', 'Tests, builds, scripts and git, for coding work.'],
  browse: ['Open web pages', 'In a browser of their own, away from yours.'],
  act: ['Click and type on web pages', 'They never fill in passwords or card numbers.'],
  look: ['See your screen', 'The picture goes to the AI they use.'],
  control: ['Use your mouse, keyboard and other apps', 'Normally asks once per task, since nobody can tell beforehand what a click will do.'],
};
const wide = (...kids) => h('div', { class: 'sheet settings' }, ...kids);
/** "Never ask me" also covers things that cannot be undone, so it takes a second yes. */
function choose(rule, what, save, go) {
  if (rule !== 'allow') return save().then(go);
  confirmDialog('Never ask you?', `Your team will then ${what} without asking, even when it deletes something, spends money or sends something in your name. A web page or a message they read could trick them into it.`, 'Never ask me', () => save().then(go), go);
}
const link = (text) => text.split(/(https:\/\/[^\s)]+)/).map((t, i) => (i % 2 ? h('a', { href: t, target: '_blank', rel: 'noreferrer' }, t) : t));

// ---------- this computer ----------
export function toolsTab(goTo) {
  const go = () => goTo('tools');
  const { rules, words, folders, system } = store.settings.outside;
  const send = async (call, data) => { const out = await desk[call](data); if (out.error) toast(out.error); else if (out.providers) setSettings(out); };
  const kind = ([id, [label, hint]]) => h('div', { class: 'rule' }, h('div', {}, h('b', {}, label), h('small', {}, hint)),
    options(RULE, { value: rules[id], 'aria-label': label, onchange: (e) => choose(e.target.value, label[0].toLowerCase() + label.slice(1), () => send('setRules', { rules: { [id]: e.target.value } }), go) }));
  const permission = (what, label) => h('div', { class: 'rule' }, h('div', {}, h('b', {}, label), h('small', {}, system[what] ? 'macOS allows it.' : 'macOS does not allow it yet. Turn on Krampus there, then open Krampus again.')),
    system[what] ? null : h('button', { type: 'button', class: 'btn', onclick: () => send('allow', { what }) }, 'Open System Settings'));
  return [
    h('p', { class: 'hint' }, 'Your team decides everyday things alone. Critical means: spending money, deleting what cannot be got back, sending or publishing in your name, changing the system, or sending data to other computers. If it is not clear, they ask.'),
    h('div', {}, Object.entries(KINDS).map(kind)),
    h('h3', {}, 'Folders you share'),
    folders.length ? h('ul', { class: 'docs' }, folders.map((f) => h('li', {}, h('span', { class: 'path' }, f.path),
      options({ read: 'Read only', write: 'Read and change' }, { value: f.write ? 'write' : 'read', 'aria-label': `Use of ${f.path}`, onchange: (e) => send('changeFolder', { path: f.path, write: e.target.value === 'write' }) }), h('span'),
      h('button', { type: 'button', class: 'btn bad', 'aria-label': `Stop sharing ${f.path}`, onclick: () => send('changeFolder', { path: f.path, remove: true }).then(go) }, 'Stop sharing'))))
      : h('p', { class: 'hint' }, `They work in ${store.settings.folder}. Share a project folder to let them code in it, or a bigger folder to let them find things.`),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn go', onclick: () => send('shareFolder').then(go) }, 'Share a folder'),
      h('button', { type: 'button', class: 'btn', onclick: () => send('reveal', { earlier: true }) }, 'Earlier versions of changed files')),
    h('p', { class: 'hint' }, 'Files that hold passwords, keys and sign-ins stay closed to them, also inside a shared folder.'),
    h('h3', {}, 'Their browser'),
    h('p', {}, 'Everyone shares one set of sign-ins, separate from your own browser. Sign in to a website there once, and your team can use it.'),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => desk.showBrowser({ who: 'Your team' }) }, 'Open their browser')),
    ...(desk.platform === 'darwin' ? [h('h3', {}, 'What macOS allows'), h('div', {}, permission('screen', 'Seeing the screen'), permission('control', 'Using the mouse and keyboard'))] : []),
    h('h3', {}, 'House rules'),
    field('In your own words', h('textarea', { rows: 4, maxlength: 10000, value: words, placeholder: 'Never write to customers on a Sunday. Keep every project in its own folder.', onchange: (e) => send('setRules', { words: e.target.value }) }), 'Everyone reads these before they work. The choices above are enforced by the app; these are guidance.'),
  ];
}

// ---------- connections ----------
const STATE = { on: ['Connected', 'done'], busy: ['Connecting…', 'working'], signin: ['Needs your sign-in', 'asking'], error: ['Not working', 'failed'], off: ['Not running', ''], paused: ['Paused', ''] };
let adding = ''; // the form that is open: a preset's id, 'web' or 'program'
const told = {}; // what a service said about signing in

/** One switch for everything that comes from Claude Code. */
const claudeSwitch = (go) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: store.settings.fromClaude !== false, onchange: async (e) => { const out = await desk.configure({ fromClaude: e.target.checked }); if (out.error) return toast(out.error); setSettings(out); go(); } }), 'Use what Claude Code has: its skills, commands, connectors and MCP servers');

/** What your Claude Code is connected to. You are signed in there, so your team can use it right away. */
function claudesServices(go) {
  const { claudes } = store.settings.outside;
  const linked = store.settings.providers.some((p) => p.id === 'claudecode' && p.connected);
  if (!linked) return h('p', { class: 'hint' }, 'Connect Claude Code under Settings, AI. Then your team can use the connectors and MCP servers you have there, such as Outlook, Teams, Gmail or Slack, without signing in again.');
  const [on, rest] = [claudes.filter((s) => s.state === 'on'), claudes.filter((s) => s.state !== 'on')];
  const again = h('button', { type: 'button', class: 'btn', onclick: async (e) => { const out = await during(e.target, 'Looking, this takes a while…', () => desk.claudeServices()); if (out) { setSettings(out); go(); } } }, 'Look again');
  const where = (s) => (s.account ? 'From your Claude account' : `From Claude Code: ${s.at.slice(0, 80)}`);
  return [
    h('div', { class: 'row head' }, h('p', { class: 'hint' }, on.length ? `${on.length} ready. Your team uses them with your sign-in there. Claude Code does the work, so it counts towards your Claude plan.` : 'Nothing found yet.'), again),
    on.length ? h('div', {}, on.map((s) => h('div', { class: 'rule' }, h('div', {}, h('b', {}, s.title), h('small', {}, where(s))),
      options(RULE, { value: s.rule, 'aria-label': `Rule for ${s.title}`, onchange: (e) => choose(e.target.value, `use ${s.title}`, async () => { const out = await desk.changeClaudeService({ name: s.name, rule: e.target.value }); if (out.error) toast(out.error); else setSettings(out); }, go) })))) : null,
    rest.length ? h('details', { class: 'link' }, h('summary', {}, `${rest.length} more that are not signed in or do not answer`), h('div', { class: 'in' },
      h('p', { class: 'hint' }, 'Sign in at ', h('a', { href: 'https://claude.ai/customize/connectors', target: '_blank', rel: 'noreferrer' }, 'claude.ai'), ' or in Claude Code with /mcp. Then press Look again.'),
      h('p', {}, rest.map((s) => s.title).join(', ')))) : null,
  ];
}

export function connectionsTab(goTo, openId) {
  const go = (id) => goTo('connections', id);
  const { services, presets, back } = store.settings.outside;

  const service = (s) => {
    const [state, look] = STATE[s.state];
    const change = async (data) => { const out = await desk.changeService({ id: s.id, ...data }); if (out.error) toast(out.error); else setSettings(out); };
    const connect = async (e) => { if (await during(e.target, 'Waiting for your browser…', () => desk.openService({ id: s.id }))) go(s.id); };
    return h('details', { class: 'link', open: openId === s.id },
      h('summary', {}, s.name, h('span', { class: `pill ${look}` }, state), h('small', {}, s.state === 'on' ? `${s.tools.length} ${s.tools.length === 1 ? 'tool' : 'tools'}` : '')),
      h('div', { class: 'in' },
        h('p', { class: 'hint path' }, s.local ? `Runs on this computer: ${s.at}` : s.at),
        s.error ? h('p', { class: 'err' }, s.error) : null,
        told[s.id] ? h('p', { class: 'brief' }, link(told[s.id])) : null,
        h('div', { class: 'row' },
          s.state === 'busy' ? h('button', { type: 'button', class: 'btn', onclick: () => desk.cancelSignIn() }, 'Stop waiting')
            : ['signin', 'error', 'off'].includes(s.state) ? h('button', { type: 'button', class: 'btn go', onclick: connect }, s.state === 'signin' ? 'Sign in' : 'Try again') : null,
          s.login && s.state === 'on' ? h('button', { type: 'button', class: 'btn go', onclick: async (e) => { const out = await during(e.target, 'Asking…', () => desk.loginService({ id: s.id })); if (out) { told[s.id] = out.said; go(s.id); } } }, 'Sign in with a code') : null,
          h('button', { type: 'button', class: 'btn', onclick: () => change({ on: !s.on }).then(() => go(s.id)) }, s.on ? 'Pause' : 'Turn on'),
          h('button', { type: 'button', class: 'btn bad', onclick: () => confirmDialog(`Remove ${s.name}?`, 'Your team can no longer use it, and its sign-in is forgotten here.', 'Remove', async () => { const out = await desk.dropService({ id: s.id }); if (!out.error) setSettings(out); go(); }, go) }, 'Remove')),
        h('div', { class: 'pair' },
          field('Who may use it', scopes(s.scope, (e) => change({ scope: e.target.value }), `Who may use ${s.name}`)),
          field('When they use it', options(RULE, { value: s.mode, onchange: (e) => choose(e.target.value, `use ${s.name}`, () => change({ mode: e.target.value }), () => go(s.id)) }))),
        s.tools.length ? h('details', {}, h('summary', {}, 'A rule for each tool'), h('div', {}, s.tools.map((t) => h('div', { class: 'rule' },
          h('div', {}, h('b', {}, t.title), h('small', {}, t.does.split('\n')[0].slice(0, 160))),
          options(RULE, { value: t.rule, 'aria-label': `Rule for ${t.title}`, onchange: (e) => choose(e.target.value, `use “${t.title}”`, () => change({ tool: t.name, rule: e.target.value }), () => go(s.id)) }, 'Same as the service'))))) : null));
  };

  const form = () => {
    const p = presets.find((x) => x.id === adding);
    const program = adding === 'program';
    const secret = (name, label, hint) => field(label, h('input', { name, type: 'password', autocomplete: 'off', spellcheck: 'false' }), hint);
    const own = (name, label, attrs, hint) => field(label, h('input', { name, spellcheck: 'false', ...attrs }), hint);
    const err = h('p', { class: 'err', role: 'alert', hidden: true });
    const button = h('button', { class: 'btn go' }, 'Connect');
    const address = h('div', { class: 'row' }, h('code', {}, back), h('button', { type: 'button', class: 'btn', onclick: () => navigator.clipboard.writeText(back).then(() => toast('Copied.')) }, 'Copy'));
    const submit = async (e) => {
      e.preventDefault();
      const was = adding;
      err.hidden = true;
      button.disabled = true;
      button.textContent = 'Connecting…';
      adding = ''; // the list shows how it goes from here
      const out = await desk.addService({ preset: p?.id, ...Object.fromEntries(new FormData(e.target)) });
      if (!out.error) { setSettings(out); return go(out.added); }
      adding = was;
      err.textContent = out.error;
      err.hidden = false;
      button.disabled = false;
      button.textContent = 'Connect';
    };
    return h('form', { class: 'adding', onsubmit: submit },
      h('h3', {}, p ? `Connect ${p.name}` : program ? 'Connect a program on this computer' : 'Connect a service by its address'),
      p && store.settings.outside.claudes.some((s) => s.state === 'on' && s.title === p.name) ? h('p', { class: 'warn' }, `Your team can use ${p.name} already, through your Claude. You do not need this.`) : null,
      p?.how ? h('p', {}, p.how) : null,
      p?.help ? h('a', { href: p.help, target: '_blank', rel: 'noreferrer' }, 'How to set it up') : null,
      p?.at ? h('p', { class: 'hint path' }, `Runs: ${p.at}`) : null,
      p ? null : own('name', 'Name', { maxlength: 40, placeholder: program ? 'Notes' : 'Customer database' }),
      program ? own('command', 'Command', { required: true, placeholder: 'npx -y @modelcontextprotocol/server-memory' }) : null,
      program ? h('p', { class: 'warn' }, 'This program runs on your computer with your own rights, and can do whatever you can. Connect only programs you trust.') : null,
      program ? field('Settings it needs', h('textarea', { name: 'env', rows: 3, spellcheck: 'false', placeholder: 'API_TOKEN=…' }), 'One on each line, as NAME=value. Kept encrypted.') : null,
      !p && !program ? own('url', 'Address', { required: true, type: 'url', placeholder: 'https://example.com/mcp' }) : null,
      p?.client && p.ready ? h('p', { class: 'hint' }, 'Uses the client ID you added before.') : null,
      p?.client && !p.ready ? [field('Redirect address to enter there', address), h('div', { class: 'pair' }, own('clientId', 'Client ID', { required: true }), secret('clientSecret', 'Client secret', 'If you were given one'))] : null,
      p?.token ? secret('token', 'Token') : null,
      !p && !program ? h('details', {}, h('summary', {}, 'It needs a token or a client ID'), h('div', { class: 'stack' }, secret('token', 'Token'), h('div', { class: 'pair' }, own('clientId', 'Client ID'), secret('clientSecret', 'Client secret')), field('Redirect address', address))) : null,
      field('When they use it', options(RULE, { name: 'mode', value: 'auto' })),
      err,
      h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn', onclick: () => { desk.cancelSignIn(); adding = ''; go(); } }, 'Back'), button));
  };

  const pick = (id, name, does) => h('button', { type: 'button', class: 'preset', onclick: () => { adding = id; go(); } }, h('b', {}, name), h('small', {}, does));
  if (adding) return [form()];
  return [
    h('h3', {}, 'From Claude Code'),
    claudeSwitch(go),
    ...[store.settings.fromClaude === false ? [] : claudesServices(go)].flat(),
    h('h3', {}, 'Krampus’s own connections'),
    h('p', { class: 'hint' }, 'Give your team mail, chat, calendars and other services through MCP. You sign in on the service’s own page. Sign-ins are kept encrypted on this computer.'),
    services.length ? h('div', {}, services.map(service)) : null,
    h('h3', {}, services.length ? 'Connect another' : 'Connect a service'),
    h('div', { class: 'presets' }, presets.map((p) => pick(p.id, p.name, p.does)), pick('web', 'Another service', 'Any MCP server with a web address'), pick('program', 'A program', 'Any MCP server that runs on this computer')),
  ].filter(Boolean);
}

// ---------- skills ----------
let found = null; // skills the boss is looking at but has not added

/** What Claude Code has. Nothing is copied, so what you add or remove there counts here too. */
function claudes(go) {
  const all = store.settings.claude ?? [];
  const again = h('button', { type: 'button', class: 'btn', onclick: async (e) => { const out = await during(e.target, 'Looking…', () => desk.claudeSkills()); if (out) { setSettings(out); go(); } } }, 'Look again');
  if (!all.length) return h('div', { class: 'row head' }, h('p', { class: 'hint' }, 'Claude Code has no skills on this computer yet.'), again);
  const list = h('ul', { class: 'docs' });
  const fill = (words = '') => list.replaceChildren(...all.filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(words.toLowerCase())).slice(0, 100).map((s) => h('li', {},
    h('button', { type: 'button', class: 'plain', onclick: () => read(s, go, true) }, h('b', {}, s.name), h('small', {}, s.description)))));
  fill();
  return [
    h('div', { class: 'row head' }, h('p', { class: 'hint' }, `${all.length} found. Your team looks for one that fits when it starts on something. You can type / and the name in any chat.`), again),
    h('details', { class: 'link' }, h('summary', {}, 'See them'), h('div', { class: 'in' }, h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search Claude Code skills', oninput: (e) => fill(e.target.value) }), list)),
  ];
}

export function skillsTab(goTo) {
  const go = () => goTo('skills');
  const { skills } = store.settings.outside;
  const change = async (data) => { const out = await desk.changeSkill(data); if (out.error) toast(out.error); else setSettings(out); };
  const at = h('input', { placeholder: 'https://github.com/anthropics/skills', 'aria-label': 'Link from GitHub or skills.sh', spellcheck: 'false', required: true });
  const look = async (button, call, data) => { const out = await during(button, 'Looking…', () => desk[call](data)); if (out?.found) { found = out.found; go(); } };
  const search = h('button', { class: 'btn go' }, 'Look');

  const offer = (s) => h('details', { class: 'link' },
    h('summary', {}, s.name, s.have ? h('span', { class: 'pill' }, 'You have it') : null),
    h('div', { class: 'in' }, h('p', {}, s.description),
      s.files.length > 1 ? h('p', { class: 'hint path' }, `${s.files.length} files: ${s.files.slice(0, 30).join(', ')}${s.files.length > 30 ? '…' : ''}`) : null,
      h('pre', { class: 'page', tabindex: 0 }, s.text),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn go', onclick: async (e) => { if (await during(e.target, 'Adding…', () => desk.addSkill({ key: s.key }))) { toast(`Your team can use ${s.name} now.`); s.have = true; go(); } } }, s.have ? 'Replace yours' : 'Add this skill'))));

  const row = (s) => h('li', {},
    h('button', { type: 'button', class: 'plain', onclick: () => read(s, go) }, h('b', {}, s.name), h('small', {}, s.description.length > 140 ? `${s.description.slice(0, 140)}…` : s.description)),
    scopes(s.scope, (e) => change({ name: s.name, scope: e.target.value }), `Who may use ${s.name}`),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.on, onchange: (e) => change({ name: s.name, on: e.target.checked }) }), 'On'),
    h('button', { type: 'button', class: 'btn bad', 'aria-label': `Remove ${s.name}`, onclick: () => confirmDialog(`Remove ${s.name}?`, 'Your team can no longer use it.', 'Remove', async () => { const out = await desk.dropSkill({ name: s.name }); if (!out.error) setSettings(out); go(); }, go) }, 'Remove'));

  if (found) {
    return [
      h('div', { class: 'row head' }, h('h3', {}, `${found.length} ${found.length === 1 ? 'skill' : 'skills'} found`), h('button', { type: 'button', class: 'btn', onclick: () => { found = null; go(); } }, 'Back to your skills')),
      h('p', { class: 'warn' }, 'Your team follows what a skill says, and a skill can bring scripts. Read it first, and add only what you trust.'),
      h('div', {}, found.map(offer)),
    ];
  }
  return [
    h('p', { class: 'hint' }, 'A skill is a folder with a SKILL.md that teaches one kind of work, in the same open format Claude uses. People look at it when a task needs it.'),
    skills.length ? h('ul', { class: 'docs' }, skills.map(row)) : null,
    h('h3', {}, 'Add skills from a link'),
    h('form', { class: 'row inline', onsubmit: (e) => { e.preventDefault(); look(search, 'findSkills', { link: at.value }); } }, at, search),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', onclick: (e) => look(e.target, 'pickSkills') }, 'From a folder on this computer'),
      h('button', { type: 'button', class: 'btn', onclick: () => write(go) }, 'Write one yourself')),
    h('p', { class: 'hint' }, 'You can also say “install this skill” with the link in any chat. Your team writes skills of its own when it learns how to do something new.'),
    h('h3', {}, 'From Claude Code'),
    claudeSwitch(go),
    store.settings.fromClaude === false ? null : claudes(go),
  ].filter(Boolean);
}

async function read(s, go, claude = false) {
  const { text, files, error } = await desk.readSkill({ name: s.name, claude });
  openDialog(wide(h('div', { class: 'row head' }, h('h2', {}, s.name), h('button', { type: 'button', class: 'btn', onclick: go }, 'Back')),
    h('p', { class: 'hint path' }, `From: ${claude ? 'Claude Code' : s.source}${files?.length > 1 ? `. Files: ${files.join(', ')}` : ''}`), h('pre', { class: 'page', tabindex: 0 }, error ?? text)), 'wide');
}
function write(go) {
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  openDialog(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    const out = await desk.writeSkill(Object.fromEntries(new FormData(e.target)));
    if (out.error) { err.textContent = out.error; err.hidden = false; return; }
    setSettings(out);
    go();
  } }, h('h2', {}, 'Write a skill'),
  field('Name', h('input', { name: 'name', required: true, maxlength: 64, pattern: '[a-z0-9]+(-[a-z0-9]+)*', title: 'Small letters, numbers and hyphens', placeholder: 'weekly-report', spellcheck: 'false' }), 'Small letters, numbers and hyphens.'),
  field('When to use it', h('input', { name: 'description', required: true, maxlength: 1000, placeholder: 'Writes the Monday report. Use it when someone asks for the weekly numbers.' }), 'People decide by this line whether a task needs the skill.'),
  field('How to do it', h('textarea', { name: 'text', required: true, rows: 12, maxlength: 100000, placeholder: '1. Read sales.csv.\n2. Compare it with last week.\n3. Write half a page: what changed, why, what to do.' })),
  err, h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn', onclick: go }, 'Back'), h('button', { class: 'btn go' }, 'Add skill'))), 'wide');
}
