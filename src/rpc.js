// Talks with a program that stays open: a question and its answer on a line each (JSON-RPC), and news in between.
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { plain, surroundings } from './claudecode.js';
import { end } from './shell.js';

const win = process.platform === 'win32';

export class Rpc {
  over = false;
  complaint = '';
  asked = new Map();
  n = 0;

  /**
   * name: what the boss calls it. command: the program, and what it is started with. head: what stands in every line.
   * news(method, params) hears what happens. answer(method, params) gives what the program wants to know.
   */
  constructor(name, command, { env = {}, cwd, head = {}, news = () => {}, answer = async () => { throw new Error('Not here.'); } } = {}) { Object.assign(this, { name, command, env, cwd, head, news, answer }); }

  async start() {
    const [file, ...args] = this.command;
    const how = { cwd: this.cwd, env: await surroundings(this.env), detached: !win, windowsHide: true };
    // Windows starts npm's .cmd files only through a shell. What is in this line comes from Krampus, never from anybody's words.
    const child = this.child = win && /\.(cmd|bat)$/i.test(file) ? spawn([`"${file}"`, ...args].join(' '), { ...how, shell: true }) : spawn(file, args, how);
    child.stderr.setEncoding('utf8').on('data', (d) => { this.complaint = (this.complaint + d).slice(-1000); });
    child.stdin.on('error', () => {});
    this.gone = new Promise((done) => { child.on('close', done).on('error', (err) => { this.complaint = err.message; done(); }); }).then(() => {
      this.over = true;
      const err = plain(`${this.name} stopped before finishing. ${this.complaint.trim().split('\n').at(-1)}`.trim());
      for (const { fail } of this.asked.values()) fail(err);
      this.asked.clear();
      this.news('over', err);
    });
    readline.createInterface({ input: child.stdout }).on('line', async (line) => {
      let e;
      try { e = JSON.parse(line); } catch { return; }
      if (!e || typeof e !== 'object') return;
      if (e.method && e.id !== undefined) {
        try { this.write({ id: e.id, result: await this.answer(e.method, e.params ?? {}) }); } catch (err) { this.write({ id: e.id, error: { code: err.code ?? -32000, message: err.message } }); }
      } else if (e.method) this.news(e.method, e.params ?? {});
      else {
        const it = this.asked.get(e.id);
        this.asked.delete(e.id);
        if (!e.error) return it?.done(e.result);
        const { code, message, data } = e.error;
        it?.fail(Object.assign(new Error(typeof data?.details === 'string' ? data.details : message), { code }));
      }
    });
    return this;
  }
  write(o) { if (!this.over) this.child.stdin.write(`${JSON.stringify({ ...this.head, ...o })}\n`); }
  call(method, params = {}) {
    return new Promise((done, fail) => {
      if (this.over) return fail(plain(`${this.name} is not running.`));
      this.asked.set(++this.n, { done, fail });
      this.write({ id: this.n, method, params });
    });
  }
  close() { if (!this.over && this.child?.pid) end(this.child); return this.gone; }
}
