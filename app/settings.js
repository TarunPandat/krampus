// Settings: which AI does the work, what it costs, how everything looks, and what it is called.
import { EFFORTS, LANGUAGES, cancel, configure, connected, desk, field, h, modelName, money, openDialog, options, setSettings, short, store, toast, webButton } from './ui.js';
import { HAIR, SKINS } from './human.js';
import { connectionsTab, skillsTab, toolsTab } from './tools.js';

export const THEMES = {
  stationery: { label: 'Stationery', paper: '#f4f6fb', accent: '#2a3fd6', mark: '#ffe94a' },
  night: { label: 'Night shift', paper: '#171d36', accent: '#93a5ff', mark: '#ffe15c' },
  mat: { label: 'Cutting mat', paper: '#eff5f2', accent: '#1d6a5d', mark: '#ffc629' },
  plum: { label: 'Plum', paper: '#fbf3f7', accent: '#8a1f5c', mark: '#ffd166' },
  contrast: { label: 'High contrast', paper: '#ffffff', accent: '#000000', mark: '#ffff00' },
};
export const LIGHTS = { auto: 'Follow the clock', day: 'Daylight', evening: 'Evening', night: 'Night' };

/** Black or white, whichever can be read on a colour. */
function readable(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#000000' : '#ffffff';
}
export function applyLook({ theme = 'stationery', accent, size = 1 } = {}) {
  const root = document.documentElement;
  root.dataset.theme = THEMES[theme] ? theme : 'stationery';
  for (const [k, v] of [['--accent', accent], ['--on-accent', accent && readable(accent)], ['--size', String(size)]]) {
    if (v) root.style.setProperty(k, v); else root.style.removeProperty(k);
  }
}
const setLook = (change) => configure({ look: { ...store.settings.look, ...change } });

const TABS = { ai: ['AI', aiTab], tools: ['Tools', toolsTab], connections: ['Connections', connectionsTab], skills: ['Skills', skillsTab], usage: ['Usage', usageTab], look: ['Look', lookTab], general: ['General', generalTab] };
let shown = null; // [tab, openId]
/** Something changed behind the scenes, such as a service that connected. Leaves you alone while you type. */
export function refreshSettings() {
  const dialog = document.getElementById('dialog');
  if (dialog.open && dialog.querySelector('[data-settings]') && !document.activeElement?.matches('input:not([type=checkbox]), textarea, select')) openSettings(...shown);
}
export function openSettings(tab = 'ai', openId) {
  const go = (t, id) => openSettings(t, id);
  shown = [tab, openId];
  const body = TABS[tab][1](go, openId);
  openDialog(h('div', { class: 'sheet settings', 'data-settings': true },
    h('div', { class: 'row head' }, h('h2', {}, 'Settings'), cancel('Close')),
    h('div', { class: 'tabs', role: 'tablist' }, Object.entries(TABS).map(([id, [label]]) => h('button', { role: 'tab', 'aria-selected': String(id === tab), onclick: () => go(id) }, label))),
    h('div', { class: 'stack', role: 'tabpanel' }, body)), 'wide');
}

// ---------- AI ----------
function aiTab(go, openId) {
  const s = store.settings;
  const redraw = (id) => go('ai', id);
  const row = (p) => {
    const err = h('p', { class: 'err', role: 'alert', hidden: true });
    const fail = (out) => { err.textContent = out.error; err.hidden = false; };
    /** Runs a button's work while it says what it is doing. */
    const busy = async (button, words, work) => {
      const was = button.textContent;
      err.hidden = true;
      button.disabled = true;
      button.textContent = words;
      const out = await work();
      if (out.error) { button.disabled = false; button.textContent = was; return fail(out); }
      setSettings(out);
      if (p.id === 'chatgpt' && out.providers.find((x) => x.id === p.id).signedIn) toast('You’re using your ChatGPT plan.');
      redraw(p.id);
    };
    const key = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: p.connected && !p.onComputer && !p.keyless && !p.signedIn ? 'Saved. Paste a new key to replace it' : 'Paste your key' });
    const base = h('input', { value: p.baseURL ?? '', placeholder: 'https://…/v1', spellcheck: 'false' });
    const list = `models-${p.id}`;
    const model = h('input', { value: p.model, list, placeholder: p.models.length ? 'Choose a model' : 'Connect first to see the models', spellcheck: 'false', onchange: async () => { await configure({ id: p.id, model: model.value, ...(!connected().length && { main: p.id }) }); redraw(p.id); } });
    const giveUp = h('button', { type: 'button', class: 'btn', hidden: true, onclick: () => desk.cancelSignIn() }, 'Stop waiting');
    const connect = () => desk.connect({ id: p.id, key: key.value, baseURL: p.id === 'claude' || base.value === p.baseURL ? '' : base.value.trim() });
    const needsModel = p.ready && !p.connected && p.models.length > 0;
    const state = p.connected ? (s.main === p.id ? 'Main AI' : s.backup === p.id ? 'Backup' : 'Connected') : needsModel ? 'Choose a model' : 'Not connected';
    return h('details', { class: 'link', open: openId === p.id },
      h('summary', {}, p.name, h('span', { class: `pill ${p.connected ? 'done' : needsModel ? 'working' : ''}` }, state), p.connected ? h('small', {}, modelName(p.models.find((m) => m.id === p.model) ?? { id: p.model })) : null),
      h('div', { class: 'in' },
        p.hint ? h('p', { class: 'hint' }, p.hint) : null,
        p.onComputer ? h('p', { class: 'hint' }, 'Using the sign-in or key already set up on this computer.') : null,
        p.signIn ? h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn go', onclick: async (e) => { giveUp.hidden = false; await busy(e.target, 'Waiting for your browser…', () => desk.signIn({ id: p.id })); giveUp.hidden = true; } }, p.signedIn ? 'Sign in again' : p.signIn), giveUp) : null,
        p.signInOnly || p.program ? null : h('div', { class: 'pair' },
          field(p.keyless ? 'Key (if it needs one)' : p.signIn ? 'Or use an API key' : 'API key', key),
          p.id === 'claude' ? h('span') : field('Address', base)),
        p.keyUrl ? h('a', { href: p.keyUrl, target: '_blank', rel: 'noreferrer' }, `Get a key from ${p.name}`) : null,
        err,
        p.signInOnly ? null : h('div', { class: 'row' }, h('button', { type: 'button', class: `btn${p.signIn ? '' : ' go'}`, onclick: (e) => busy(e.target, 'Checking…', connect) }, p.connected ? 'Check again' : p.signIn ? 'Connect with key' : 'Connect')),
        p.connected || p.models.length ? field('Model', model) : null,
        h('datalist', { id: list }, p.models.map((m) => h('option', { value: m.id }, modelName(m)))),
        p.connected ? h('div', { class: 'row' },
          s.main === p.id ? null : h('button', { type: 'button', class: 'btn', onclick: async () => { await configure({ main: p.id, ...(s.backup === p.id && { backup: s.main }) }); redraw(p.id); } }, 'Use as main AI'),
          s.main === p.id ? null : h('button', { type: 'button', class: 'btn', onclick: async () => { await configure({ backup: s.backup === p.id ? '' : p.id }); redraw(p.id); } }, s.backup === p.id ? 'Stop using as backup' : 'Use as backup'),
          p.usageUrl ? webButton(p.usageUrl, 'Manage usage') : null,
          h('button', { type: 'button', class: 'btn bad', onclick: async () => { setSettings(await desk.disconnect({ id: p.id })); redraw(p.id); } }, p.signedIn ? 'Sign out' : 'Disconnect')) : null));
  };
  return [
    h('p', { class: 'hint' }, 'Your main AI does the work. If it cannot answer, the backup takes over. Any colleague can also have an AI of their own. Keys and sign-ins are encrypted on this computer and sent only to the service they belong to, which bills you for use.'),
    field('Effort', options(EFFORTS, { value: s.effort, onchange: (e) => configure({ effort: e.target.value }) }, 'Automatic: light in chats, harder at work'),
      'How hard everyone thinks before answering. More effort gives better work, but takes longer and uses more. Any colleague can have their own. A model that does not know a level uses a lower one, or its own.'),
    h('div', {}, s.providers.map(row)),
  ];
}

// ---------- usage ----------
function usageTab(go) {
  const { usage, limit = {}, providers } = store.settings;
  const { total } = usage;
  const tokens = total.input + total.output;
  const month = new Date(`${usage.month}-15`).toLocaleDateString('en', { month: 'long', year: 'numeric' });
  const bar = (used, max, words) => h('div', { class: 'gauge' }, h('meter', { value: Math.min(used, max), max, high: max * 0.8, optimum: 0, 'aria-label': words }), h('span', {}, words));
  const set = (k, step) => h('input', { type: 'number', min: 0, step, value: limit[k] || '', placeholder: 'No limit', onchange: async (e) => { await configure({ limit: { ...limit, [k]: Math.max(0, Number(e.target.value)) || undefined } }); go('usage'); } });
  const cost = (r) => (r.cost ? `${money(r.cost)}${r.unpriced ? '+' : ''}` : r.unpriced ? 'Not known' : '$0.00');
  const table = (title, rows, name) => (Object.keys(rows).length ? h('div', { class: 'md' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, title), h('th', {}, 'Requests'), h('th', {}, 'Tokens in'), h('th', {}, 'Tokens out'), h('th', {}, 'Cost'))),
    h('tbody', {}, Object.entries(rows).sort(([, a], [, b]) => b.input + b.output - a.input - a.output).slice(0, 12).map(([k, r]) => h('tr', {}, h('td', {}, name(k)), h('td', {}, String(r.requests)), h('td', {}, short(r.input)), h('td', {}, short(r.output)), h('td', {}, cost(r))))))) : null);
  const plans = connected().filter((p) => p.id === 'chatgpt' || p.program);
  const live = Object.entries(usage.limits ?? {}).flatMap(([id, l]) => {
    const name = providers.find((p) => p.id === id)?.name ?? id;
    if (id === 'openrouter') return l.limit ? [bar(l.limit - l.remaining, l.limit, `${name}: ${money(l.remaining)} of ${money(l.limit)} left on your key`)] : [h('p', {}, `${name}: ${money(l.spent ?? 0)} spent this month, no limit on your key`)];
    if (l.week || l.session) return [['session', 'this session'], ['week', 'this week']].filter(([k]) => l[k]).map(([k, when]) => bar(100 - l[k].remaining, 100, `${name}: ${l[k].remaining}% of your plan left for ${when}, until ${new Date(l[k].reset).toLocaleString('en', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}`));
    return [['requests', 'requests'], ['tokens', 'tokens']].filter(([k]) => l[k]).map(([k, unit]) => bar(l[k].limit - l[k].remaining, l[k].limit, `${name}: ${short(l[k].remaining)} of ${short(l[k].limit)} ${unit} left right now`));
  });
  return [
    h('h3', {}, month),
    limit.dollars ? bar(total.cost, limit.dollars, `${money(total.cost)} of ${money(limit.dollars)}`) : h('p', { class: 'figure' }, cost(total)),
    limit.tokens ? bar(tokens, limit.tokens, `${short(tokens)} of ${short(limit.tokens)} tokens`) : h('p', {}, `${short(tokens)} tokens in ${total.requests.toLocaleString('en')} ${total.requests === 1 ? 'request' : 'requests'}`),
    total.unpriced ? h('p', { class: 'hint' }, `The price of ${short(total.unpriced)} tokens is not known, so they are not in the cost. Set a token limit to cover them.`) : null,
    h('div', { class: 'pair' }, field('Monthly limit in dollars', set('dollars', 1)), field('Monthly limit in tokens', set('tokens', 100000))),
    h('p', { class: 'hint' }, 'At the limit, no new work starts. A task that is already going is finished. Costs are an estimate from published prices; your provider’s bill is what counts.'),
    ...plans.map((p) => h('p', {}, p.program ? `Using your plan through ${p.name}. ` : `Using ${p.name} plan. `, p.usageUrl ? h('a', { href: p.usageUrl, target: '_blank', rel: 'noreferrer' }, 'Manage usage') : null)),
    live.length ? h('h3', {}, 'What your providers allow') : null, ...live,
    table('Model', usage.models, (k) => { const [id, ...m] = k.split('/'); return `${modelName({ id: m.join('/') })}${id === 'claude' ? '' : `, ${providers.find((p) => p.id === id)?.name ?? id}`}`; }),
    table('Colleague', usage.people, (k) => k),
  ].filter(Boolean);
}

// ---------- look ----------
function lookTab(go) {
  const { look } = store.settings;
  const theme = look.theme ?? 'stationery';
  const again = async (change) => { await setLook(change); go('look'); };
  const swatches = Object.entries(THEMES).map(([id, t]) => {
    const chip = h('span', { class: 'chips' }, h('i'), h('i'), h('i'));
    [t.paper, t.accent, t.mark].forEach((c, i) => (chip.children[i].style.background = c));
    return h('button', { type: 'button', class: 'theme', 'aria-pressed': String(id === theme), onclick: () => again({ theme: id, accent: undefined }) }, chip, t.label);
  });
  return [
    h('h3', {}, 'Colours'),
    h('div', { class: 'themes' }, swatches),
    h('div', { class: 'pair' },
      field('Your own button colour', h('input', { type: 'color', value: look.accent ?? THEMES[theme].accent, onchange: (e) => again({ accent: e.target.value }) })),
      field('Text size', h('select', { value: String(look.size ?? 1), onchange: (e) => again({ size: Number(e.target.value) }) }, [['0.9', 'Small'], ['1', 'Normal'], ['1.12', 'Large'], ['1.28', 'Largest']].map(([v, t]) => h('option', { value: v }, t))))),
    look.accent ? h('button', { type: 'button', class: 'btn', onclick: () => again({ accent: undefined }) }, 'Use the theme’s own colour') : null,
    h('h3', {}, 'People'),
    field('Agents look like', options({ people: 'People', robots: 'Robots' }, { value: look.body ?? 'people', onchange: (e) => again({ body: e.target.value }) }), look.body === 'robots' ? null : 'Change one person’s hair or skin with Edit in their chat.'),
    h('div', { class: 'pair' },
      field('Your hair', options(HAIR, { value: look.hair ?? 'short', onchange: (e) => again({ hair: e.target.value }) })),
      field('Your skin', options(SKINS, { value: look.skin ?? '2', onchange: (e) => again({ skin: e.target.value }) }))),
    h('h3', {}, 'Office'),
    field('Light', h('select', { value: look.light ?? 'day', onchange: (e) => again({ light: e.target.value }) }, Object.entries(LIGHTS).map(([v, t]) => h('option', { value: v }, t)))),
    h('p', { class: 'hint' }, 'Rooms, walls, floors and department colours are changed under Layout, at the top of the office.'),
  ].filter(Boolean);
}

// ---------- general ----------
function generalTab(go) {
  const s = store.settings;
  const speak = h('input', { type: 'checkbox', checked: s.speak, onchange: () => configure({ speak: speak.checked }) });
  return [
    h('div', { class: 'pair' },
      field('Company name', h('input', { value: s.look.company ?? '', maxlength: 28, placeholder: 'Krampus', onchange: (e) => setLook({ company: e.target.value.trim() || undefined }) }), 'Shown on the sign outside.'),
      field('They call you', h('input', { value: s.boss, maxlength: 40, onchange: async (e) => { await configure({ boss: e.target.value.trim() || 'Boss' }); go('general'); } }))),
    field('Language you speak', h('select', { value: s.language, onchange: (e) => configure({ language: e.target.value }) }, Object.keys(LANGUAGES).map((l) => h('option', { value: l }, l[0].toUpperCase() + l.slice(1)))),
      'For the microphone and spoken replies. The first time you speak, Krampus downloads a speech model (about 80 MB) that runs on this computer.'),
    h('label', { class: 'check' }, speak, 'Read replies aloud'),
    h('p', { class: 'hint' }, `Files your team makes are saved in ${s.folder}.`),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => desk.reveal({}) }, 'Open files folder')),
  ];
}
