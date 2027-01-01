// Runs one command for an agent, after the boss has seen it.
import { execFile, spawn } from 'node:child_process';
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

export function end(child) {
  if (child.exitCode !== null) return;
  if (win) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f']);
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } // the whole group, so nothing is left running
}

const HEAD = 8_000;
const TAIL = 22_000;
export async function runCommand(command, { cwd, signal, seconds = 120 }) {
  const env = { ...cleanEnv(), PATH: await shellPath(), CI: '1' };
  signal?.throwIfAborted();
  return new Promise((done, fail) => {
    const child = win ? spawn(command, { cwd, env, shell: true, windowsHide: true }) : spawn(shell(), ['-c', command], { cwd, env, detached: true });
    child.stdin.end();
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
    let late = false;
    const timer = setTimeout(() => { late = true; end(child); }, Math.min(600, Math.max(1, seconds)) * 1000);
    const stop = () => end(child);
    signal?.addEventListener('abort', stop, { once: true });
    const settle = (fn) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); fn(); };
    child.on('error', (err) => settle(() => fail(err)));
    child.on('close', (code) => settle(() => {
      if (signal?.aborted) return fail(signal.reason);
      const text = `${head}${lost ? `\n[${lost} characters left out]\n` : ''}${tail}`.trim() || '(no output)';
      done(`${text}\n[${late ? `Stopped after ${seconds} seconds` : `Exit code ${code}`}]`);
    }));
  });
}
