// The right side of the full screen chat: what changed in a project, line by line, and putting it into Git.
import { ICON, desk, field, h, openDialog, sheet } from './ui.js';
import { rowsOf } from './diff.js';

const MOST = 2000; // lines of one file that are drawn
const WHAT = { new: 'New', deleted: 'Deleted', renamed: 'Renamed', conflict: 'Conflict' };
const many = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

function lines(diff) {
  const rows = rowsOf(diff);
  const sign = { add: '+', cut: '−' };
  return [
    ...rows.slice(0, MOST).map((r) => (r.kind === 'gap' || r.kind === 'note'
      ? h('div', { class: r.kind }, r.text || '…')
      : h('div', { class: r.kind }, h('i', {}, r.is ?? r.was), h('i', {}, sign[r.kind] ?? ''), h('code', {}, r.text)))),
    rows.length > MOST ? h('div', { class: 'note' }, `${rows.length - MOST} more lines. Open the file to see them.`) : null,
  ].filter(Boolean);
}

/** writer: who you talk to. write(files, push, branch): they write the message and commit. Returns the panel and look(), which reads it all anew. */
export function changesPane({ folder, name, writer, write, close }) {
  let now; // what Git says. null: not in Git
  let names = []; // of the branches
  const out = new Set(); // files you leave out of this commit
  const cards = new Map(); // file -> its row, kept so that what you opened stays open
  const list = h('div', { class: 'scroll' });
  const wrong = h('p', { class: 'warn', role: 'alert', hidden: true });
  const branch = h('select', { 'aria-label': 'Branch', onchange: () => pick() });
  const again = h('button', { class: 'icon', title: 'Look again', 'aria-label': 'Look again', onclick: () => look() }, ICON.again());
  const words = h('textarea', { rows: 2, maxlength: 5000, 'aria-label': 'What changed', placeholder: `What changed? Leave it empty and ${writer} writes it` });
  const foot = h('div', { class: 'foot' });
  const top = h('div', { class: 'row head' }, h('div', {}, h('h3', {}, 'Changes'), h('small', { title: folder }, name)), h('div', { class: 'row' }, branch, again, h('button', { class: 'icon', title: 'Close the changes', 'aria-label': 'Close the changes', onclick: close }, ICON.close())));
  const el = h('section', { class: 'changes', 'aria-label': 'Changes' }, top, wrong, list, foot);

  /** One thing at a time. Resolves with null when it went wrong, and says why until the next thing. */
  async function act(data, doing) {
    for (const b of el.querySelectorAll('.foot button')) b.disabled = true;
    if (doing) foot.querySelector('.hint')?.replaceChildren(doing);
    const said = await desk.git({ folder, ...data });
    wrong.hidden = !said.error;
    wrong.textContent = said.error ?? '';
    if (said.error) { draw(); return null; }
    if ('status' in said) now = said.status;
    return said;
  }
  async function look() {
    const said = await act({ act: 'status' });
    if (said && now) names = (await desk.git({ folder, act: 'branches' })).branches ?? [];
    draw();
    for (const c of cards.values()) if (c.open) c.fill();
  }
  async function pick() {
    const to = branch.value;
    if (to !== '+') { await act({ act: 'switch', branch: to }); return look(); }
    draw();
    openDialog(sheet('New branch', ['Make it', async (f) => {
      const said = await desk.git({ folder, act: 'switch', branch: f.get('name').trim(), make: true });
      if (said.error) throw new Error(said.error);
      look();
    }],
      field('Name', h('input', { name: 'name', required: true, maxlength: 100, placeholder: 'new-prices' }), 'What you changed so far comes along.')));
  }
  async function commit(push) {
    const files = now.files.filter((f) => !out.has(f.path)).map((f) => f.path);
    const message = words.value.trim();
    if (!message) return write(files, push, now.branch);
    if (!(await act({ act: 'commit', files, message }, 'Committing…'))) return;
    words.value = '';
    if (push) await act({ act: 'push' }, 'Pushing…');
    look();
  }

  function card(f) {
    const was = cards.get(f.path);
    const numbers = [f.add ? h('b', { class: 'plus' }, `+${f.add}`) : null, f.cut ? h('b', { class: 'minus' }, `−${f.cut}`) : null, WHAT[f.what] ? h('span', { class: 'pill' }, WHAT[f.what]) : null].filter(Boolean);
    if (was) { was.querySelector('.numbers').replaceChildren(...numbers); was.querySelector('input').checked = !out.has(f.path); return was; }
    const at = f.path.lastIndexOf('/') + 1;
    const diff = h('div', { class: 'diff' });
    let whole = false;
    const more = h('button', { class: 'more', onclick: () => { whole = !whole; el.fill(); } });
    const el = h('details', { ontoggle: () => { if (el.open) el.fill(); } },
      h('summary', { title: f.from ? `${f.from} is now ${f.path}` : f.path },
        h('input', { type: 'checkbox', checked: !out.has(f.path), 'aria-label': `Commit ${f.path}`, onchange: (e) => { out[e.target.checked ? 'delete' : 'add'](f.path); drawFoot(); } }),
        h('span', { class: 'file' }, h('b', {}, f.path.slice(at)), at ? h('small', {}, f.path.slice(0, at)) : null), h('span', { class: 'numbers' }, numbers)),
      diff, more);
    el.fill = async () => {
      const said = await desk.git({ folder, act: 'diff', file: f.path, whole });
      diff.replaceChildren(...(said.error ? [h('div', { class: 'note' }, said.error)] : lines(said.diff)));
      more.textContent = whole ? 'Show only the changes' : 'Show the whole file';
      more.hidden = f.what === 'new' || !diff.querySelector('code');
    };
    cards.set(f.path, el);
    return el;
  }
  function drawFoot() {
    if (!now) return foot.replaceChildren();
    const chosen = now.files.filter((f) => !out.has(f.path)).length;
    const waiting = now.remote && !now.first && (now.ahead || !now.upstream);
    const button = (text, onclick, go) => h('button', { class: `btn${go ? ' go' : ''}`, onclick }, text);
    const which = chosen === now.files.length ? '' : ` ${many(chosen, 'file')}`;
    foot.replaceChildren(...[
      now.files.length ? words : null,
      h('div', { class: 'row' },
        chosen && now.remote ? button(`Commit${which} and push`, () => commit(true), true) : null,
        chosen ? button(`Commit${which}`, () => commit(false), !now.remote) : null,
        !now.files.length && waiting ? button(now.upstream ? `Push ${many(now.ahead, 'commit')}` : 'Push this branch', async () => { await act({ act: 'push' }, 'Pushing…'); look(); }, true) : null,
        now.upstream ? button(now.behind ? `Get ${many(now.behind, 'new commit')}` : 'Get the latest', async () => { await act({ act: 'pull' }, 'Getting what others changed…'); look(); }) : null),
      h('small', { class: 'hint', role: 'status' }, now.files.length && !chosen ? 'Tick the files you want to commit.' : now.remote ? (now.ahead && now.files.length ? `${many(now.ahead, 'commit')} not pushed yet.` : '') : `This project is not on a server yet. Ask ${writer} to put it on GitHub.`),
    ].filter(Boolean));
  }
  function draw() {
    branch.hidden = !now?.branch;
    branch.replaceChildren(...[...new Set([now?.branch, ...names])].filter(Boolean).map((b) => h('option', { value: b }, b)), h('option', { value: '+' }, 'New branch…'));
    branch.value = now?.branch ?? '';
    const files = now?.files ?? [];
    for (const old of cards.keys()) if (!files.some((f) => f.path === old)) { cards.delete(old); out.delete(old); }
    const top = list.scrollTop;
    list.replaceChildren(...(now === undefined ? [] : now === null
      ? [h('p', {}, 'Git is not used in this folder yet. With it, every change can be seen here and taken back.'), h('p', {}, h('button', { class: 'btn go', onclick: async () => { await act({ act: 'init' }); look(); } }, 'Use Git here'))]
      : files.length ? [h('p', { class: 'hint' }, `${many(files.length, 'file')} changed since the last commit.`), ...files.map(card)] : [h('p', { class: 'hint' }, 'Nothing has changed since the last commit.')]));
    list.scrollTop = top;
    drawFoot();
  }
  look();
  return { el, folder, look };
}
