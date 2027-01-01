// Runs commands for agents, and keeps an eye on what stays running.
import { execFile, spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const win = process.platform === 'win32';
const shell = () => process.env.SHELL || '/bin/sh';

/** The surroundings without keys and tokens, so a command cannot read the ones Krampus uses. */
export const cleanEnv = (env = process.env) => Object.fromEntries(Object.entries(env).filter(([k]) => !/key|token|secret|password|credential|^(electron|anthropic|openai)_|^node_options$/i.test(k)));

let known;
/** Apps opened from the dock do not see the PATH your terminal has, so the shell is asked once. */
export function shellPath() {
  const usual = [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin')].filter(Boolean).join(path.delimiter);
  return (known ??= win ? Promise.resolve(process.env.PATH ?? '') : new Promise((done) => {
    execFile(shell(), ['-ilc', 'printf "<<%s>>" "$PATH"'], { timeout: 8000, killSignal: 'SIGKILL', env: cleanEnv() }, (_err, out) => done(/<<(.+)>>/s.exec(out ?? '')?.[1] ?? usual)).stdin?.end();
  }));
}

const endGroup = (pid, how = 'SIGKILL') => { try { process.kill(-pid, how); } catch { /* already gone */ } }; // the whole group, so nothing is left running
export function end(child) {
  if (child.exitCode !== null) return;
  if (win) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f']);
  else endGroup(child.pid);
}

// ---------- what is running ----------
const MOST = 12; // programs that stay, at the same time
const started = new Map(); // number -> { id, who, command, folder, since, stays, over, read, child, closed }
let count = 0;
export const watch = { changed() {} }; // main.js tells the page
/** Is anything of it left? A command can end and leave something behind. */
const alive = ({ child, over }) => {
  if (over === undefined) return true;
  if (win) return false;
  try { process.kill(-child.pid, 0); return true; } catch { return false; }
};
const running = () => [...started.values()].filter(alive);

const HEAD = 8_000;
const TAIL = 22_000;
async function launch(command, { cwd, who = '', stays = false, signal }) {
  const env = { ...cleanEnv(), PATH: await shellPath(), CI: '1', ...(stays && { BROWSER: 'none' }) };
  signal?.throwIfAborted();
  const child = win ? spawn(command, { cwd, env, shell: true, windowsHide: true }) : spawn(shell(), ['-c', command], { cwd, env, detached: true });
  child.stdin.on('error', () => {}); // it ended early
  if (!stays) child.stdin.end(); // some servers stop when nobody can type to them any more
  let head = '';
  let tail = '';
  let lost = 0;
  for (const s of [child.stdout, child.stderr]) {
    s.setEncoding('utf8').on('data', (d) => {
      const room = HEAD - head.length;
      head += d.slice(0, Math.max(0, room));
      tail += d.slice(Math.max(0, room));
      if (tail.length > TAIL) { lost += tail.length - TAIL; tail = tail.slice(-TAIL); }
    });
  }
  const it = { id: ++count, who, command, folder: cwd, since: Date.now(), stays, child, read: () => `${head}${lost ? `\n[${lost} characters left out]\n` : ''}${tail}`.trim() || '(no output)' };
  it.closed = new Promise((done, fail) => {
    child.on('error', (err) => { started.delete(it.id); watch.changed(); fail(err); });
    child.on('close', (code) => {
      it.over = code ?? 'stopped';
      if (alive(it)) it.stays = true; // something was started with & and is still there
      else if (!it.stays) started.delete(it.id);
      for (const old of [...started.values()].filter((x) => !alive(x)).slice(0, -5)) started.delete(old.id); // the last few can still be read
      watch.changed();
      done(code);
    });
  });
  it.closed.catch(() => {});
  started.set(it.id, it);
  watch.changed();
  return it;
}

export async function runCommand(command, { cwd, signal, seconds = 120, who }) {
  const it = await launch(command, { cwd, who, signal });
  let late = false;
  const timer = setTimeout(() => { late = true; end(it.child); }, Math.min(600, Math.max(1, seconds)) * 1000);
  const stop = () => end(it.child);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const code = await it.closed;
    signal?.throwIfAborted();
    return `${it.read()}\n[${late ? `Stopped after ${seconds} seconds` : `Exit code ${code}`}]`;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

// ---------- ports ----------
/** What the system's own tool says, as [port, process or group]. */
export const portsIn = {
  lsof(out) { // g is the group, n the address of each port it has open
    let group;
    return out.split('\n').flatMap((l) => { if (l[0] === 'g') group = Number(l.slice(1)); return l[0] === 'n' ? [[Number(l.split(':').at(-1)), group]] : []; });
  },
  ss: (out) => out.split('\n').flatMap((l) => { const port = Number(l.trim().split(/\s+/)[3]?.split(':').at(-1)); return [...l.matchAll(/pid=(\d+)/g)].map((m) => [port, Number(m[1])]); }),
  /** Lines "port process", then lines "p process parent". */
  powershell(out, roots) {
    const rows = out.split(/\r?\n/).map((l) => l.trim().split(/\s+/));
    const parent = new Map(rows.filter(([x]) => x === 'p').map(([, pid, up]) => [Number(pid), Number(up)]));
    const rootOf = (pid) => { for (let n = 0; n < 20 && pid; n++) { if (roots.includes(pid)) return pid; pid = parent.get(pid); } return null; };
    return rows.filter(([x]) => /^\d+$/.test(x)).map(([port, pid]) => [Number(port), rootOf(Number(pid))]);
  },
};
const ask = (file, args) => new Promise((done) => { execFile(file, args, { timeout: 15_000, windowsHide: true, maxBuffer: 20_000_000 }, (_err, out) => done(out ?? '')); });
const groupOf = (pid) => readFile(`/proc/${pid}/stat`, 'utf8').then((s) => Number(s.slice(s.lastIndexOf(')') + 2).split(' ')[2]), () => null);

/** The ports each of these programs listens on. Number of the first process -> ports. */
async function portsOf(list) {
  const pids = list.map((it) => it.child.pid);
  if (!pids.length) return new Map();
  let pairs;
  if (win) pairs = portsIn.powershell(await ask('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-NetTCPConnection -State Listen | ForEach-Object { "$($_.LocalPort) $($_.OwningProcess)" }; Get-CimInstance Win32_Process | ForEach-Object { "p $($_.ProcessId) $($_.ParentProcessId)" }']), pids);
  else if (process.platform === 'darwin') pairs = portsIn.lsof(await ask('/usr/sbin/lsof', ['-nP', '-a', '-iTCP', '-sTCP:LISTEN', `-g${pids.join(',')}`, '-Fgn']));
  else pairs = await Promise.all(portsIn.ss(await ask('ss', ['-ltnpH'])).map(async ([port, pid]) => [port, await groupOf(pid)]));
  return new Map(pids.map((pid) => [pid, [...new Set(pairs.filter(([, of]) => of === pid).map(([port]) => port))].sort((a, b) => a - b)]));
}

/** Everything the team has running, for the boss to see. */
export async function programs() {
  const list = running();
  const ports = await portsOf(list);
  return list.map((it) => ({ id: it.id, who: it.who, command: it.command, folder: it.folder, since: it.since, stays: it.stays, ports: ports.get(it.child.pid) ?? [], said: it.read().slice(-3000) }));
}
export const programCount = () => running().filter((it) => it.stays).length;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const where = (ports) => (ports.length ? ` It listens on ${ports.map((p) => `http://localhost:${p}`).join(' and ')}.` : '');
/** Starts something that stays, and waits until it can be used: it listens on a port, ends, or has nothing more to say. */
export async function startProgram(command, { cwd, who, signal, seconds = 30 }) {
  if (programCount() >= MOST) throw new Error(`${MOST} programs are running already. Stop one with stop_program first.`);
  const it = await launch(command, { cwd, who, stays: true, signal });
  const until = Date.now() + seconds * 1000;
  let ports = [];
  let said = '';
  let quiet = Date.now();
  while (Date.now() < until && it.over === undefined && !ports.length) {
    await Promise.race([wait(500), it.closed]);
    if (signal?.aborted) { stopProgram(it.id); throw signal.reason; }
    if (it.read() !== said) { said = it.read(); quiet = Date.now(); } else if (said !== '(no output)' && Date.now() - quiet > 7000) break;
    ports = (await portsOf([it])).get(it.child.pid);
  }
  if (!alive(it)) return `It ended by itself.\n${it.read()}\n[Exit code ${it.over}]`;
  return `Program ${it.id} is running.${where(ports)}\n${it.read()}`;
}
/** One program's latest words, or a list of them all. */
export async function readProgram(id) {
  if (!id) return (await programs()).map((p) => `${p.id}: ${p.command} (started by ${p.who}, in ${p.folder}).${where(p.ports)}`).join('\n') || 'Nothing is running.';
  const it = started.get(Number(id));
  if (!it) throw new Error(`There is no program ${id}.`);
  return alive(it) ? `${it.read()}\n[Still running.${where((await portsOf([it])).get(it.child.pid))}]` : `${it.read()}\n[Ended with exit code ${it.over}]`;
}
export function stopProgram(id) {
  const it = started.get(Number(id));
  if (!it || !alive(it)) throw new Error(`There is no program ${id} running.`);
  if (win) return end(it.child);
  endGroup(it.child.pid, 'SIGTERM'); // a moment to tidy up
  setTimeout(() => { if (alive(it)) endGroup(it.child.pid); watch.changed(); }, 2000);
}
/** When Krampus closes. */
export function endAll() { for (const it of running()) if (win) end(it.child); else endGroup(it.child.pid); }
