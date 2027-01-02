// Small building blocks for the interface, and the settings every part of it shares.
export const { desk } = window;
export const $ = (id) => document.getElementById(id);

/** Builds an element. Text is always set as text, never as markup. */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  const { value, ...rest } = props ?? {};
  for (const [k, v] of Object.entries(rest)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'checked' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(2).filter((x) => x != null && x !== false));
  if (value != null) { if (tag === 'option' || tag === 'button') el.setAttribute('value', value); else el.value = value; } // after the options exist
  return el;
}
const icon = (d) => () => {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  return t.content.firstChild;
};
export const ICON = {
  mic: icon('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  plus: icon('<path d="M12 5v14M5 12h14"/>'),
  wave: icon('<path d="M4 11v2M8 8v8M12 4v16M16 8v8M20 11v2"/>'),
  send: icon('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  stop: icon('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>'),
  file: icon('<path d="M6 3h8l4 4v14H6zM14 3v4h4"/>'),
  sound: icon('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'),
  muted: icon('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="m17 9 5 6M22 9l-5 6"/>'),
  people: icon('<circle cx="9" cy="8" r="3.4"/><path d="M3 20c0-4 2.6-6 6-6s6 2 6 6"/><circle cx="17" cy="9.5" r="2.5"/><path d="M16.5 14.2c2.9 0 4.5 1.8 4.5 4.8"/>'),
  walk: icon('<circle cx="13" cy="4.5" r="2"/><path d="M12.5 9 11 14.5l3.5 2.5 1 4.5M11 14.5 8 21M12.5 9 9 10.5 7.5 13.5M12.5 9l2.5 3 3 .8"/>'),
  whole: icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  small: icon('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  chats: icon('<path d="M3 4h13v9H9l-3.5 3v-3H3z"/><path d="M19 9h2v8h-2v3l-3.5-3H11"/>'),
  changes: icon('<path d="M12 4v10M7 9h10M7 19h10"/>'),
  again: icon('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L20 9M20 4v5h-5"/>'),
  close: icon('<path d="M6 6l12 12M18 6 6 18"/>'),
  plan: icon('<path d="M4 4h16v16H4zM4 11h9M13 4v11M13 15h7"/>'),
  books: icon('<path d="M5 4h4v16H5zM9 4h4v16H9zM14.2 5.3l3.8-1 4 15.4-3.8 1z"/>'),
  cog: icon('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>'),
};

// ---------- settings ----------
export const store = { settings: null, onChange: [], company: () => ({ team: [], departments: [] }) };
/** notice: something Krampus decided by itself and has to mention. */
export function setSettings({ notice, ...next }) {
  if (notice) toast(notice);
  store.settings = { ...store.settings, ...next };
  store.onChange.forEach((fn) => fn(store.settings));
}
export async function configure(data) {
  const out = await desk.configure(data);
  if (out.error) return toast(out.error);
  setSettings(out);
}
export const connected = () => store.settings.providers.filter((p) => p.connected);
export const mainAI = () => connected().find((p) => p.id === store.settings.main) ?? connected().find((p) => p.id === store.settings.backup);

/** claude-opus-5-6 reads better as Claude Opus 5.6. */
export const modelName = (m) => (m.name && m.name !== m.id ? m.name : /^claude-/.test(m.id) ? m.id.split('-').filter((x) => !/^\d{8}$/.test(x)).map((x) => x[0].toUpperCase() + x.slice(1)).join(' ').replace(/(\d+) (\d+)$/, '$1.$2') : m.id);
export const money = (n) => `$${n < 10 ? n.toFixed(2) : Math.round(n).toLocaleString('en')}`;
export const short = (n) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

export const EFFORTS = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Maximum' };
export const LANGUAGES = { english: 'en', hindi: 'hi', spanish: 'es', french: 'fr', german: 'de', portuguese: 'pt', arabic: 'ar', bengali: 'bn', urdu: 'ur', tamil: 'ta', telugu: 'te', marathi: 'mr', chinese: 'zh', japanese: 'ja', russian: 'ru' };

/** Who something is for: everyone, one department or one person. */
export const scopes = (value, onchange, label) => {
  const { team, departments } = store.company();
  return h('select', { value, onchange, 'aria-label': label },
    h('option', { value: 'all' }, 'Everyone'),
    h('optgroup', { label: 'One department' }, departments.map((d) => h('option', { value: `dept:${d}` }, d))),
    h('optgroup', { label: 'One person' }, team.map((a) => h('option', { value: `person:${a.name}` }, a.name))));
};
/** Runs a button's work while it says what it is doing. Returns null when it went wrong. */
export async function during(button, words, work) {
  const was = button.textContent;
  button.disabled = true;
  button.textContent = words;
  const out = await work();
  button.disabled = false;
  button.textContent = was;
  if (out.error) { toast(out.error); return null; }
  if (out.providers) setSettings(out);
  return out;
}

// ---------- notices ----------
export function toast(text) {
  const el = h('div', { class: 'toast' }, text);
  const host = $('dialog').open ? $('dialog') : document.body; // an open dialog covers everything else
  let box = host.querySelector(':scope > .toasts');
  if (!box) host.append((box = h('div', { class: 'toasts', role: 'status' })));
  box.append(el);
  setTimeout(() => el.remove(), 4500);
}
export function notify(title, body) {
  if (document.hasFocus()) toast(`${title}: ${body}`);
  else new Notification(title, { body });
}

// ---------- dialogs ----------
let onClosed;
export function openDialog(content, kind = '', closed = null) {
  const dialog = $('dialog');
  const again = dialog.open && dialog.className === kind; // the same screen, drawn anew: stay where you were
  const top = again ? dialog.scrollTop : 0;
  const controls = () => [...dialog.querySelectorAll('button, input, select, textarea, summary')];
  const at = again ? controls().indexOf(document.activeElement) : -1;
  onClosed = closed;
  dialog.className = kind;
  dialog.replaceChildren(content, ...dialog.querySelectorAll(':scope > .toasts')); // notices stay until they have been read
  if (!dialog.open) dialog.showModal();
  if (at >= 0) controls()[at]?.focus({ preventScroll: true });
  dialog.scrollTop = top;
}
export const closeDialog = () => $('dialog').close();
$('dialog').addEventListener('close', () => { const fn = onClosed; onClosed = null; fn?.(); });
$('dialog').addEventListener('mousedown', (e) => { if (e.target === $('dialog') && $('dialog').className !== 'planner') closeDialog(); });
export const cancel = (text = 'Cancel') => h('button', { type: 'button', class: 'btn', onclick: closeDialog }, text);
/** A select made from { value: label }, with an extra first choice for "nothing set". */
export const options = (choices, attrs, none) => h('select', attrs, none ? h('option', { value: '' }, none) : null, Object.entries(choices).map(([v, t]) => h('option', { value: v }, t)));
/** A page outside the app, as a button. */
export const webButton = (href, text) => h('a', { class: 'btn', href, target: '_blank', rel: 'noreferrer' }, text);
export const field = (label, control, hint) => h('label', {}, label, control, hint ? h('small', {}, hint) : null);

/** A form whose submit can throw a message for the boss. */
export function sheet(title, [button, action], ...kids) {
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  const go = h('button', { class: 'btn go' }, button);
  return h('form', { onsubmit: async (e) => {
    e.preventDefault();
    err.hidden = true;
    go.disabled = true;
    try { if ((await action(new FormData(e.target), go)) !== false) closeDialog(); } catch (x) { err.textContent = x.message; err.hidden = false; go.textContent = button; }
    go.disabled = false;
  } }, h('h2', {}, title), ...kids, err, h('div', { class: 'row end' }, cancel(), go));
}
/** back: what to show again afterwards, whatever the answer was. */
export function confirmDialog(title, text, yes, action, back = null) {
  openDialog(h('div', { class: 'sheet' }, h('h2', {}, title), h('p', {}, text),
    h('div', { class: 'row end' }, cancel(), h('button', { class: 'btn bad', onclick: () => { closeDialog(); action(); } }, yes))), '', back);
}
