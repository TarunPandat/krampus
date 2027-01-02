// The left side of the full screen chat: your chats with somebody, and the projects and chats of Claude Code, Codex and the like.
import { h, store } from './ui.js';
import { folderName, titleOf } from './threads.js';

const FEW = 5; // chats of a project before you ask for more
const unfolded = new Set(); // projects you opened in the list
const whole = new Set(); // projects that show all their chats

const appName = (id) => store.settings.providers.find((p) => p.id === id)?.name ?? id;

/** The projects with their chats, those that are open here first and then the latest. mine: chats that are in the list above already. */
export function grouped({ root, open, chats }, mine = new Set()) {
  const all = new Map(open.map((folder) => [folder, { folder, open: true, chats: [] }]));
  for (const c of chats) {
    if (c.folder === root) continue; // those are your chats with the team
    if (!all.has(c.folder)) all.set(c.folder, { folder: c.folder, open: false, chats: [] });
    if (!mine.has(c.id)) all.get(c.folder).chats.push(c);
  }
  return [...all.values()].sort((a, b) => b.open - a.open || (b.chats[0]?.at ?? 0) - (a.chats[0]?.at ?? 0));
}

/**
 * name: who you talk to. now and old: your chats with them. seen: what desk.projects() said, or null while it looks. find: what you search for.
 * on: what a click does: go(id), drop(thread), start(folder), past(chat), close(folder), redraw(), ago(time).
 */
export function chatList({ name, now, lines, old, seen, find }, on) {
  const fits = (...words) => !find || words.join(' ').toLowerCase().includes(find.trim().toLowerCase());
  const row = (title, under, { current, onclick, drop }) => h('div', { class: 'chatrow' },
    h('button', { class: 'to', 'aria-current': current ? 'true' : null, title, onclick }, h('span', {}, title), under ? h('small', {}, under) : null),
    drop ? h('button', { class: 'less', title: 'Delete this chat', 'aria-label': `Delete the chat ${title}`, onclick: drop }, '×') : null);
  const where = (t) => (t.folder ? folderName(t.folder) : '');
  const mine = [
    fits(titleOf(now, lines), where(now)) ? row(titleOf(now, lines), where(now), { current: true }) : null,
    ...old.filter((t) => fits(titleOf(t), where(t))).map((t) => row(titleOf(t), [where(t), on.ago(t.at)].filter(Boolean).join(', '), { onclick: () => on.go(t.id), drop: () => on.drop(t) })),
  ].filter(Boolean);

  const project = (p) => {
    const named = fits(folderName(p.folder));
    const chats = named ? p.chats : p.chats.filter((c) => fits(c.title));
    if (!named && !chats.length) return null;
    const few = whole.has(p.folder) ? 200 : FEW;
    return h('details', {
      class: 'project', open: unfolded.has(p.folder) || p.folder === now.folder || (!!find && !named),
      ontoggle: (e) => unfolded[e.target.open ? 'add' : 'delete'](p.folder),
    },
    h('summary', { title: p.folder }, h('b', {}, folderName(p.folder)), h('small', {}, p.chats.length ? `${p.chats.length} ${p.chats.length === 1 ? 'chat' : 'chats'}` : p.open ? 'open' : '')),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => on.start(p.folder) }, 'New chat here'),
      p.open ? h('button', { class: 'btn', title: 'Your team can no longer work in this folder', onclick: () => on.close(p.folder) }, 'Close project') : null),
    chats.slice(0, few).map((c) => row(c.title, `${appName(c.app)}, ${on.ago(c.at)}`, { onclick: () => on.past(c) })),
    chats.length > few ? h('button', { class: 'more', onclick: () => { whole.add(p.folder); on.redraw(); } }, `Show ${chats.length - few} more`) : null);
  };
  const projects = seen ? grouped(seen, new Set([now, ...old].map((t) => t.session))).map(project).filter(Boolean) : [];
  return [
    h('h3', {}, `Chats with ${name}`), ...(mine.length ? mine : [h('p', { class: 'hint' }, 'None with these words.')]),
    h('h3', {}, 'Projects'),
    ...(!seen ? [h('p', { class: 'hint' }, 'Looking for your projects…')] : projects.length ? projects : [h('p', { class: 'hint' }, find ? 'None with these words.' : 'Open a folder with code or documents to work on it together.')]),
  ];
}
