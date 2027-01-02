// What has changed in a project, and putting it into Git. Everything else about Git the agents do with commands.
import { execFile } from 'node:child_process';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { cleanEnv, shellPath } from './shell.js';

const MOST = 400_000; // characters of one file's changes

/** Runs Git without a shell. ok: exit codes that are fine besides 0. */
async function git(folder, args, { ok = [], seconds = 60 } = {}) {
  const env = { ...cleanEnv(), PATH: await shellPath(), GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' }; // there is nobody at a terminal to type a password
  return new Promise((done, fail) => {
    execFile('git', ['--literal-pathspecs', '-c', 'core.quotepath=off', '-c', 'color.ui=false', '-c', 'core.fsmonitor=false', ...args], { cwd: folder, env, timeout: seconds * 1000, maxBuffer: 50_000_000, windowsHide: true }, (err, out, said) => {
      if (!err || ok.includes(err.code)) return done(out);
      if (err.code === 'ENOENT') return fail(new Error('Git is not installed on this computer. Get it at git-scm.com.'));
      fail(Object.assign(new Error((said || out || err.message).trim().split('\n').slice(-12).join('\n')), { git: true }));
    });
  });
}

const WORDS = { M: 'changed', T: 'changed', A: 'new', D: 'deleted', R: 'renamed', C: 'new', U: 'conflict', '?': 'new' };
/** null when the folder is not in a Git repository. */
export async function status(folder) {
  const root = (await git(folder, ['rev-parse', '--show-toplevel']).catch((err) => { if (err.git) return ''; throw err; })).trim();
  if (!root) return null;
  const [said, counted, remotes] = await Promise.all([
    git(root, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']),
    git(root, ['diff', '--numstat', '-z', '--no-renames', 'HEAD']).catch(() => ''), // there is no HEAD before the first commit
    git(root, ['remote']),
  ]);
  const lines = new Map(counted.split('\0').filter(Boolean).map((l) => { const [add, cut, ...name] = l.split('\t'); return [name.join('\t'), { add: Number(add) || 0, cut: Number(cut) || 0 }]; }));
  const out = { root, branch: '', upstream: '', ahead: 0, behind: 0, remote: !!remotes.trim(), first: false, files: [] };
  const parts = said.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const l = parts[i];
    const head = /^# branch\.(\w+) (.*)$/.exec(l);
    if (head?.[1] === 'head') out.branch = head[2] === '(detached)' ? '' : head[2];
    else if (head?.[1] === 'upstream') out.upstream = head[2];
    else if (head?.[1] === 'oid') out.first = head[2] === '(initial)';
    else if (head?.[1] === 'ab') [out.ahead, out.behind] = head[2].split(' ').map((n) => Math.abs(Number(n)));
    else if (/^[12u?] /.test(l)) {
      const two = l[0] === '?' ? '??' : l.slice(2, 4);
      const name = l[0] === '?' ? l.slice(2) : l.split(' ').slice({ 1: 8, 2: 9, u: 10 }[l[0]]).join(' ');
      const from = l[0] === '2' ? parts[++i] : undefined;
      out.files.push({ path: name, from, what: l[0] === 'u' ? 'conflict' : WORDS[two.replaceAll('.', '')[0]] ?? 'changed', ...lines.get(name) });
    }
  }
  return out;
}

/** One file's changes since the last commit, as Git writes them. whole: with all the lines that stayed the same. */
export async function diff(folder, file, whole = false) {
  const now = await status(folder);
  const it = now?.files.find((f) => f.path === file);
  if (!it) return '';
  const tracked = (await git(now.root, ['ls-files', '--', file])).trim();
  const text = tracked && !now.first
    ? await git(now.root, ['diff', '--no-ext-diff', '--no-textconv', `-U${whole ? 1_000_000 : 3}`, 'HEAD', '--', ...(it.from ? [it.from] : []), file])
    : await fresh(now.root, file);
  return text.length > MOST ? `${text.slice(0, MOST)}\n(There is more. Open the file to see all of it.)` : text;
}
/** A file Git does not know yet, as if every line was added. */
async function fresh(root, file) {
  const full = path.join(root, file);
  if (path.relative(await realpath(root), await realpath(full)).startsWith('..') || (await stat(full)).size > 2_000_000) return '(Too big, or a link to somewhere else.)';
  const data = await readFile(full);
  return data.includes(0) ? '(Not a text file.)' : data.toString().replace(/\n$/, '').split('\n').map((l) => `+${l}`).join('\n');
}

/** files: only these, as status names them. */
export async function commit(folder, { files, message }) {
  if (!message?.trim()) throw new Error('Write in a few words what changed.');
  const now = await status(folder);
  const chosen = now.files.filter((f) => files.includes(f.path));
  if (!chosen.length) throw new Error('Choose at least one file.');
  const names = chosen.flatMap((f) => [f.path, f.from].filter(Boolean));
  await git(now.root, ['add', '-A', '--', ...names]);
  await git(now.root, ['commit', '-m', message.trim(), '--only', '--', ...names], { seconds: 300 }); // checks of the project may run first
  return (await git(now.root, ['log', '-1', '--format=%h'])).trim();
}

/** Never with force. Returns the web address Git offers for a pull request, if any. */
export async function push(folder) {
  const now = await status(folder);
  if (!now.branch) throw new Error('No branch is checked out. Ask in the chat to make one.');
  if (!now.remote) throw new Error('This project is not on a server yet. Ask in the chat to put it on GitHub.');
  const to = now.upstream ? [] : ['--set-upstream', (await git(now.root, ['remote'])).split('\n').sort((a, b) => (b === 'origin') - (a === 'origin'))[0], now.branch];
  await git(now.root, ['push', ...to], { seconds: 300 });
  return status(folder);
}
/** Gets what others pushed, only when that needs no decisions. */
export async function pull(folder) { const now = await status(folder); await git(now.root, ['pull', '--ff-only'], { seconds: 300 }); return status(folder); }

export async function branches(folder) { return (await git(folder, ['branch', '--sort=-committerdate', '--format=%(refname:short)'])).split('\n').filter((b) => b && !b.startsWith('(')).slice(0, 100); }
/** Changes that would be lost stop it, as Git does by itself. */
export async function switchTo(folder, name, make) {
  if (!/^[^\s~^:?*[\\-][^\s~^:?*[\\]*$/.test(name)) throw new Error('A branch name has no spaces or signs such as ~ ^ : ? *');
  await git(folder, make ? ['switch', '-c', name] : ['switch', name]);
  return status(folder);
}
export async function init(folder) { await git(folder, ['init', '-b', 'main']); return status(folder); }
