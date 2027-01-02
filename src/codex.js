// Lets agents think with the Codex installed on this computer, under the account its owner signed in to there.
// Krampus talks to it through its app server, the way OpenAI's own editor extension does (github.com/openai/codex, codex-rs/app-server).
// It never looks at the sign-in.
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { asOne, find, first, offer, plain, surroundings } from './claudecode.js';
import { end } from './shell.js';

const win = process.platform === 'win32';
const SIGN_IN = 'Codex is not signed in. Open a terminal, type codex, sign in there, then try again.';
const MISSING = 'Codex is not installed on this computer. Get it at developers.openai.com/codex, sign in there, then try again.';
const NAMES = win ? ['codex.exe', ...['x64/vendor/x86_64', 'arm64/vendor/aarch64'].map((k) => `node_modules/@openai/codex/node_modules/@openai/codex-win32-${k}-pc-windows-msvc/codex/codex.exe`)] : ['codex'];

/** One running app server: a question and its answer on a line each, and news in between. */
class Server {
  over = false;
  complaint = '';
  asked = new Map();
  n = 0;

  /** news(method, params) hears what happens. answer(method, params) gives what Codex wants to know. */
  constructor(link, { args = [], env = {}, cwd, news = () => {}, answer = async () => { throw new Error('Not here.'); } } = {}) { Object.assign(this, { link, args, env, cwd, news, answer }); }

  async start() {
    const [file, ...rest] = this.link.start ?? [await find(NAMES, MISSING)];
    this.child = spawn(file, [...rest, 'app-server', ...this.args], { cwd: this.cwd, env: await surroundings(this.env), detached: !win, windowsHide: true });
    const { child } = this;
    child.stderr.setEncoding('utf8').on('data', (d) => { this.complaint = (this.complaint + d).slice(-1000); });
    child.stdin.on('error', () => {});
    this.gone = new Promise((done) => { child.on('close', done).on('error', (err) => { this.complaint = err.message; done(); }); }).then(() => {
      this.over = true;
      const err = plain(`Codex stopped before finishing. ${this.complaint.trim().split('\n').at(-1)}`.trim());
      for (const { fail } of this.asked.values()) fail(err);
      this.asked.clear();
      this.news('over', err);
    });
    readline.createInterface({ input: child.stdout }).on('line', async (line) => {
      let e;
      try { e = JSON.parse(line); } catch { return; }
      if (e.method && e.id !== undefined) {
        try { this.write({ id: e.id, result: await this.answer(e.method, e.params ?? {}) }); } catch (err) { this.write({ id: e.id, error: { code: -32000, message: err.message } }); }
      } else if (e.method) this.news(e.method, e.params ?? {});
      else {
        const it = this.asked.get(e.id);
        this.asked.delete(e.id);
        if (e.error) it?.fail(new Error(e.error.message)); else it?.done(e.result);
      }
    });
    await this.call('initialize', { clientInfo: { name: 'krampus', title: 'Krampus', version: '1' }, capabilities: null });
    this.write({ method: 'initialized' });
    return this;
  }
  write(o) { if (!this.over) this.child.stdin.write(`${JSON.stringify(o)}\n`); }
  call(method, params = {}) {
    return new Promise((done, fail) => {
      if (this.over) return fail(plain('Codex is not running.'));
      this.asked.set(++this.n, { done, fail });
      this.write({ id: this.n, method, params });
    });
  }
  close() { if (!this.over && this.child?.pid) end(this.child); return this.gone; }
}
/** Starts one for a moment. */
async function during(link, act) {
  const server = new Server(link);
  try { await server.start(); return await act(server); } finally { await server.close(); }
}
const left = (w) => w && { limit: 100, remaining: Math.round(100 - w.usedPercent), reset: w.resetsAt * 1000 };

/** Is it there, has its owner signed in, and which models may they use? */
export const codexModels = (link) => during(link, async (server) => {
  const { account, requiresOpenaiAuth } = await server.call('account/read', { refreshToken: false });
  if (!account && requiresOpenaiAuth) throw plain(SIGN_IN);
  const { data } = await server.call('model/list');
  return data.filter((m) => !m.hidden).sort((a, b) => !!b.isDefault - !!a.isDefault).map((m) => ({ id: m.model, name: m.displayName }));
});

/** What one step is, in a few words. */
function doing(it) {
  switch (it.type) {
    case 'commandExecution': return `Running ${first(it.command)}`;
    case 'fileChange': return `Changing ${it.changes.map((c) => path.basename(c.path)).slice(0, 4).join(', ')}`;
    case 'mcpToolCall': return it.server === 'krampus' ? '' : `${it.server}: ${first(it.tool.replaceAll('_', ' '), 50)}`;
    case 'webSearch': return `Searching the web${it.query ? ` for “${first(it.query, 50)}”` : ''}`;
    default: return '';
  }
}

/** A Codex that stays open for one chat. The same from outside as OpenClaudeCode in claudecode.js. */
export class OpenCodex {
  commands = [];
  ready = Promise.resolve();

  constructor(link, about) { Object.assign(this, { link, about, session: about.resume }); }
  get over() { return !!this.server?.over; }
  lost = false;

  async start() {
    const { link, about } = this;
    this.desk = await offer(about.tools, about.use);
    const quoted = JSON.stringify; // the same in TOML for plain text
    const asks = (tool) => [...about.rules.ask, ...about.rules.deny].includes(tool);
    this.server = new Server(link, {
      cwd: about.folder, env: { KRAMPUS_PASSWORD: this.desk.password },
      args: [
        '-c', `mcp_servers.krampus={url=${quoted(this.desk.address)},bearer_token_env_var="KRAMPUS_PASSWORD",tool_timeout_sec=86400,default_tools_approval_mode="approve"}`,
        ...(about.dirs?.length ? ['-c', `sandbox_workspace_write.writable_roots=${quoted(about.dirs)}`] : []),
      ],
      news: (method, p) => this.turn?.hear(method, p), answer: (method, p) => this.decide(method, p),
    });
    try {
      await this.server.start();
      this.server.gone.then(() => this.desk.close());
      const how = { cwd: about.folder, model: link.model, approvalPolicy: asks('Bash') ? 'untrusted' : 'on-request', sandbox: asks('Edit') ? 'read-only' : 'workspace-write', developerInstructions: about.system };
      let begun;
      if (about.resume) begun = await this.server.call(about.fork ? 'thread/fork' : 'thread/resume', { threadId: about.resume, ...how }).catch((err) => { if (this.over) throw err; }); // forgotten there
      if (!begun) { this.about = { ...about, resume: undefined }; begun = await this.server.call('thread/start', { ...how, ephemeral: !about.keep }); }
      this.session = begun.thread.id;
      const { account } = await this.server.call('account/read', { refreshToken: false });
      this.plan = account?.type === 'chatgpt';
    } catch (err) { this.close(); throw err; }
    return this;
  }

  /** Codex wants to do something outside of what it may do by itself. */
  async decide(method, p) {
    const may = async (tool, input) => { const { text } = await this.about.use('may', { tool_name: tool, input }); return { decision: JSON.parse(text).behavior === 'allow' ? 'accept' : 'decline' }; };
    if (method === 'item/commandExecution/requestApproval') return may('Bash', { command: p.command ?? p.reason ?? 'An unknown command' });
    if (method === 'item/fileChange/requestApproval') {
      const changes = this.turn?.changes.get(p.itemId) ?? [];
      return may('Patch', { paths: changes.length ? changes.map((c) => c.path) : [p.grantRoot ?? 'files'], diff: changes.map((c) => c.diff).join('\n') || p.reason || '' });
    }
    if (method === 'mcpServer/elicitation/request') return { action: 'decline', content: null, _meta: null };
    throw new Error('Krampus cannot answer that. Ask in the chat instead.');
  }

  async ask(parts, { signal, schema, onText = () => {}, onStep = () => {}, onUsage = () => {}, onLimits = () => {} }) {
    const { server, link } = this;
    const changed = new Set();
    let id;
    let late;
    const stop = () => { if (id) server.call('turn/interrupt', { threadId: this.session, turnId: id }).catch(() => {}); late = setTimeout(() => this.close(), 4000); };
    try {
      signal?.throwIfAborted();
      const all = this.about.keep; // also what it said between its steps, as in a terminal
      let text = '';
      let now; // the message that is being written
      const ended = new Promise((done, fail) => {
        this.turn = {
          changes: new Map(),
          hear(method, p) {
            if (method === 'over') return fail(p);
            if (method === 'item/agentMessage/delta') {
              if (now && now !== p.itemId) { if (all) onText('\n\n'); else onText('', true); }
              now = p.itemId;
              if (!schema) onText(p.delta);
            } else if (method === 'item/started' || method === 'item/completed') {
              const it = p.item;
              if (it.type === 'fileChange') this.changes.set(it.id, it.changes);
              if (method === 'item/started') { const step = doing(it); if (step) onStep(step); return; }
              if (it.type === 'agentMessage') text = all && text ? `${text}\n\n${it.text}` : it.text;
              if (it.type === 'fileChange' && it.status === 'completed') it.changes.forEach((c) => changed.add(c.path));
            } else if (method === 'thread/tokenUsage/updated') {
              const u = p.tokenUsage.last;
              onUsage({ provider: link.id, model: link.model, input: u.inputTokens, output: u.outputTokens, cost: null, ...(plan && { plan }) });
            } else if (method === 'account/rateLimits/updated') onLimits(link.id, { session: left(p.rateLimits.primary), week: left(p.rateLimits.secondary), at: Date.now() });
            else if (method === 'turn/completed') {
              if (p.turn.status === 'failed') fail(plain(`Codex: ${p.turn.error?.message ?? 'something went wrong. Try again.'}`)); else done();
            }
          },
        };
      });
      const { plan } = this;
      ended.catch(() => {}); // also when it fails before anybody waits for it
      signal?.addEventListener('abort', stop, { once: true });
      const input = parts.map((p) => (p.type === 'text' ? { type: 'text', text: p.text, text_elements: [] } : p.media === 'application/pdf' ? { type: 'text', text: '(It is a scan. Open the file yourself to see it.)', text_elements: [] } : { type: 'image', url: `data:${p.media};base64,${p.data}` }));
      const { turn } = await server.call('turn/start', { threadId: this.session, input, model: link.model, ...(link.effort && { effort: link.effort }), ...(schema && { outputSchema: schema }) });
      id = turn.id;
      if (signal?.aborted) stop();
      await ended;
      signal?.throwIfAborted();
      if (!text.trim()) throw new Error('Codex sent back an empty answer. Try again.');
      return { text, changed: [...changed] };
    } finally {
      clearTimeout(late);
      signal?.removeEventListener('abort', stop);
      this.turn = null;
    }
  }

  close() { this.desk?.close(); return this.server?.close(); }
}

/** One question with nothing kept, for planning, judging and the like. It may look, and use the tools it is given. */
export async function runCodex(link, { system, messages, tools = [], ...opts }, use) {
  const codex = new OpenCodex({ ...link, effort: link.effort ?? opts.effort }, { folder: link.folder, system, tools, rules: { ask: ['Edit'], deny: [] }, use: async (name, input) => (name === 'may' ? { text: '{"behavior":"deny"}' } : use(name, input)) });
  try {
    await codex.start();
    const { text } = await codex.ask(asOne(messages), opts);
    return opts.schema ? JSON.parse(text) : text;
  } finally { await codex.close(); }
}

/** The chats Codex keeps, the newest first, in the shape of claudesChats() in chats.js. */
export const codexChats = (link) => during(link, async (server) => {
  const { data } = await server.call('thread/list', { limit: 100, sortKey: 'updated_at', sourceKinds: ['cli', 'vscode', 'exec', 'appServer'] });
  return data.map((t) => ({ id: t.id, folder: t.cwd, title: first(t.name || t.preview, 120), at: t.updatedAt * 1000, trusted: false })).filter((t) => t.title);
});
export const codexChat = (link, id, most = 60) => during(link, async (server) => {
  const { thread } = await server.call('thread/read', { threadId: id, includeTurns: true });
  const lines = thread.turns.flatMap((t) => t.items).flatMap((it) => {
    if (it.type === 'userMessage') return [{ who: 'boss', text: it.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n\n') }];
    return it.type === 'agentMessage' ? [{ who: 'agent', text: it.text }] : [];
  });
  return lines.filter((l) => l.text.trim()).slice(-most);
});
