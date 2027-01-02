// Lets agents think with other coding agents installed on this computer, each under the account its owner signed in to there.
// They all speak the Agent Client Protocol (agentclientprotocol.com), made for editors that show an agent in a window of their own.
// Krampus never looks at the sign-in, and starts none that changes it.
import os from 'node:os';
import path from 'node:path';
import { jsonRules, parseJSON } from './ai.js';
import { asOne, find, first, offer, plain } from './claudecode.js';
import { Rpc } from './rpc.js';

const win = process.platform === 'win32';
/** How each is started. login: what its owner types to sign in. auth: the sign-ins that only use what is saved already, for those that want to hear it. */
export const AGENTS = {
  antigravity: { command: 'agy', args: ['acp'], login: 'agy', site: 'antigravity.google/download' },
  geminicli: { command: 'gemini', args: ['--acp'], login: 'gemini', site: 'geminicli.com' },
  qwencode: { command: 'qwen', args: ['--acp'], login: 'qwen', site: 'github.com/QwenLM/qwen-code' },
  grok: { command: 'grok', args: ['agent', 'stdio'], login: 'grok login', site: 'x.ai/cli', auth: ['cached_token', 'xai.api_key'] },
  cursor: { command: 'cursor-agent', args: ['acp'], login: 'cursor-agent login', site: 'cursor.com/cli', auth: ['cursor_login'] },
};
const PATIENCE = 90_000; // for starting. Some look for updates and services first
const CHANGES = ['edit', 'delete', 'move'];
const UNSEEN = '(This file cannot be shown to you here. It is saved, so open it yourself if you can.)';

const there = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));
const textOf = (c) => (c?.type === 'text' ? c.text : '');
const pathsOf = (c) => [...new Set([...(c.content ?? []).filter((x) => x.type === 'diff'), ...(c.locations ?? [])].map((x) => x.path).filter(Boolean))];
const commandOf = (c) => [c.rawInput?.command ?? c.title ?? 'An unknown command'].flat().join(' ');

/** The tool of an MCP server behind a step, as mcp__server__tool, or ''. Only the program itself says so: a title may hold anybody's words. */
function served(c) {
  const google = c._meta?.['gemini-cli']?.mcp;
  const name = c._meta?.toolName ?? (google ? `mcp__${google.server_name}__${google.tool_name}` : '');
  return name.startsWith('mcp__') ? name : '';
}
/** Is it one of the office's own tools? They ask the boss themselves when it matters. */
function ours(c, tools) {
  const name = served(c);
  if (name || c._meta?.toolName) return name.startsWith('mcp__krampus__');
  if (c.rawInput?.command || ['execute', 'fetch', ...CHANGES].includes(c.kind)) return false;
  const [, tool] = /^(?:mcp__)?krampus(?:__|[/:.\s]\s*)(\w+)$/i.exec(c.title?.trim() ?? '') ?? [];
  return tools.some((t) => t.name === tool);
}

/** The lines that differ between two versions of a file. ponytail: one block from the first to the last of them, which gets long when they lie far apart. */
export function between(before, after) {
  const [a, b] = [before, after].map((t) => (t ? t.split('\n') : []));
  let from = 0;
  while (from < a.length && from < b.length && a[from] === b[from]) from++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - from && a.at(-1 - end) === b.at(-1 - end)) end++;
  return [...a.slice(from, a.length - end).map((l) => `-${l}`), ...b.slice(from, b.length - end).map((l) => `+${l}`)].join('\n');
}

/** What it wants to do, in the words that wants() in hands.js knows. */
function wanted(c, folder) {
  const title = first(c.title, 200);
  const server = served(c);
  if (server) return { tool_name: server, input: c.rawInput ?? {} };
  if (c.kind === 'execute') return { tool_name: 'Bash', input: { command: commandOf(c) } };
  if (CHANGES.includes(c.kind)) {
    const diff = (c.content ?? []).filter((x) => x.type === 'diff').map((x) => between(x.oldText, x.newText)).join('\n');
    return { tool_name: 'Patch', input: { paths: pathsOf(c).map((p) => path.resolve(folder, p)), diff: diff || title } };
  }
  if (c.kind === 'fetch') {
    const url = c.rawInput?.url ?? /https?:\/\/[^\s"'<>)]+/.exec(c.title ?? '')?.[0];
    return url ? { tool_name: 'WebFetch', input: { url } } : { tool_name: 'WebSearch', input: { query: title } };
  }
  return { tool_name: title || 'a tool of its own', input: c.rawInput ?? {} };
}

/** What one step is, in a few words. */
function doing(c, tools) {
  if (ours(c, tools)) return '';
  const [, server, tool] = /^mcp__(.+?)__(.+)$/.exec(served(c)) ?? [];
  if (server) return `${server}: ${first(tool.replaceAll('_', ' '), 50)}`;
  const files = pathsOf(c).map((p) => path.basename(p)).slice(0, 4).join(', ');
  switch (c.kind) {
    case 'execute': return `Running ${first(commandOf(c))}`;
    case 'edit': case 'delete': case 'move': return `Changing ${files || first(c.title)}`;
    case 'read': return `Reading ${files || first(c.title)}`;
    case 'think': case 'switch_mode': return '';
    default: return first(c.title);
  }
}

/** One of them that stays open for one chat. The same from outside as OpenClaudeCode in claudecode.js. */
export class OpenAcp {
  commands = [];
  models = [];
  lost = false; // a chat it has forgotten shows when it starts

  constructor(link, about) {
    Object.assign(this, { link, about, session: about.resume });
    this.ready = new Promise((done) => { this.told = done; }); // once it has said which commands it has
  }
  get over() { return !!this.program?.over; }

  /** Starts the program and finds out what it can do. */
  async connect() {
    const { link, about } = this;
    const { command, args, auth = [], site } = AGENTS[link.id];
    const names = win ? [`${command}.exe`, `${command}.cmd`] : [command];
    const start = link.start ?? [await find(names, `${link.name} is not installed on this computer. Get it at ${site}, sign in there, then try again.`)];
    this.program = new Rpc(link.name, [...start, ...args], { cwd: about.folder, head: { jsonrpc: '2.0' }, news: (method, p) => this.hear(method, p), answer: (method, p) => this.decide(method, p) });
    await this.program.start();
    const { agentCapabilities, authMethods } = await this.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'krampus', title: 'Krampus', version: '1' } });
    this.can = agentCapabilities ?? {};
    this.does = this.can.sessionCapabilities ?? {};
    const methodId = auth.find((id) => authMethods?.some((m) => m.id === id));
    if (methodId) await this.call('authenticate', { methodId, _meta: { headless: true } });
  }

  async start() {
    const { about } = this;
    const slow = setTimeout(() => { if (this.program) this.program.complaint = 'It took too long to start.'; this.program?.close(); }, PATIENCE);
    try {
      await this.connect();
      if (this.can.mcpCapabilities?.http && about.tools.length) this.desk = await offer(about.tools, about.use);
      const at = {
        cwd: about.folder, ...(about.dirs?.length && this.does.additionalDirectories && { additionalDirectories: about.dirs }),
        mcpServers: this.desk ? [{ type: 'http', name: 'krampus', url: this.desk.address, headers: [{ name: 'Authorization', value: `Bearer ${this.desk.password}` }] }] : [],
      };
      const again = about.resume && (about.fork ? this.does.fork && 'session/fork' : this.does.resume ? 'session/resume' : this.can.loadSession && 'session/load');
      let begun;
      if (again) begun = await this.call(again, { sessionId: about.resume, ...at }).then((r) => r ?? {}, (err) => { if (this.over) throw err; }); // forgotten there
      if (!begun) { this.about = { ...about, resume: undefined }; begun = await this.call('session/new', at); } // it hears what was said before instead
      this.session = begun.sessionId ?? about.resume;
      await this.choose(begun);
    } catch (err) { this.close(); throw err; } finally { clearTimeout(slow); }
    setTimeout(this.told, 5000).unref(); // some have none
    return this;
  }

  call(method, params) {
    return this.program.call(method, params).catch((err) => {
      if (err.code !== -32000 || !/auth|sign|log ?in|api key/i.test(err.message)) throw err;
      throw plain(`${this.link.name} is not signed in. Open a terminal, type ${AGENTS[this.link.id].login}, sign in there, then try again.`);
    });
  }

  /** Has it ask before it does anything that matters, whatever its owner set for themselves, and use the model and effort chosen here. */
  async choose({ modes, models, configOptions }) {
    const { link, session: sessionId } = this;
    const find = (category) => {
      const option = configOptions?.find((o) => o.category === category || o.id === category);
      return option && { ...option, values: (option.options ?? []).flatMap((o) => o.options ?? o) };
    };
    const set = async (category, value) => {
      const option = find(category);
      if (!option?.values.some((v) => v.value === value) || option.currentValue === value) return;
      configOptions = (await this.call('session/set_config_option', { sessionId, configId: option.id, value }))?.configOptions ?? configOptions;
    };
    if (modes?.availableModes?.some((m) => m.id === 'default')) { if (modes.currentModeId !== 'default') await this.call('session/set_mode', { sessionId, modeId: 'default' }); } else await set('mode', 'default');
    const now = models?.currentModelId ?? find('model')?.currentValue;
    this.models = (models?.availableModels?.map((m) => ({ id: m.modelId, name: m.name })) ?? find('model')?.values.map((v) => ({ id: v.value, name: v.name })) ?? []).sort((a, b) => (b.id === now) - (a.id === now));
    if (!models) await set('model', link.model);
    else if (link.model !== now && this.models.some((m) => m.id === link.model)) await this.call('session/set_model', { sessionId, modelId: link.model });
    if (link.effort) await set('thought_level', link.effort);
  }

  hear(method, p) {
    if (method === 'over') { this.desk?.close(); this.told(); return; }
    if (method !== 'session/update') return;
    const { update } = p;
    if (update?.sessionUpdate !== 'available_commands_update') return this.turn?.hear(update);
    this.commands = update.availableCommands.map(({ name, description = '', input }) => ({ name, words: description, arg: input?.hint ?? '' }));
    this.told();
  }

  /** It wants to do something, and asks first. */
  async decide(method, { toolCall, options = [] }) {
    if (method !== 'session/request_permission') throw Object.assign(new Error('Krampus does not do that.'), { code: -32601 });
    const pick = (...kinds) => {
      const option = kinds.map((k) => options.find((o) => o.kind === k)).find(Boolean); // never "always": the boss's rules are asked every time
      return { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } };
    };
    const no = () => pick('reject_once', 'reject_always');
    const c = { ...this.turn?.calls.get(toolCall.toolCallId), ...there(toolCall) };
    if (c._meta?.qwenInteractionKind === 'user_question') { // the boss answers in the chat
      this.turn?.say((c.content ?? []).map((x) => textOf(x.content)).filter((t) => t && !/cancel this request/.test(t)).join('\n\n'));
      return no();
    }
    if (ours(c, this.about.tools) || c.kind === 'switch_mode') return pick('allow_once');
    try {
      const { text } = await this.about.use('may', wanted(c, this.about.folder));
      return JSON.parse(text).behavior === 'allow' ? pick('allow_once') : no();
    } catch { return pick(); } // stopped meanwhile
  }

  async ask(parts, { signal, onText = () => {}, onStep = () => {}, onUsage = () => {} }) {
    const { program, about, link } = this;
    signal?.throwIfAborted();
    const changed = new Set();
    const all = about.keep; // also what it said between its steps, as in a terminal
    const spent = { input: 0, output: 0 };
    let text = '';
    let kept = ''; // of text, what stays when it starts its last words again
    let apart = false; // it did something since it last spoke
    const again = (start) => { text = start; onText('', true); if (start) onText(start); };
    const say = (words) => {
      if (apart && text) { if (all) { text += '\n\n'; onText('\n\n'); } else again(''); }
      if (apart) kept = text;
      apart = false;
      text += words;
      onText(words);
    };
    this.turn = {
      calls: new Map(),
      say(words) { if (words) { apart = true; say(words); } },
      hear(u) {
        if (u?.sessionUpdate === 'agent_message_chunk') {
          spent.input += u._meta?.usage?.inputTokens ?? 0;
          spent.output += u._meta?.usage?.outputTokens ?? 0;
          if (u._meta?.reset) again(kept);
          if (textOf(u.content)) say(u.content.text);
        } else if (u?.sessionUpdate === 'tool_call' || u?.sessionUpdate === 'tool_call_update') {
          const c = { ...this.calls.get(u.toolCallId), ...there(u) };
          this.calls.set(u.toolCallId, c);
          apart = true;
          const done = ['completed', 'failed'].includes(c.status);
          const step = doing(c, about.tools);
          if (step && step !== c.shown && !(c.shown && done)) { c.shown = step; onStep(step); }
          if (c.status === 'completed' && CHANGES.includes(c.kind)) pathsOf(c).forEach((p) => changed.add(path.resolve(about.folder, p)));
        }
      },
    };
    const command = this.commands.some((c) => c.name === /^\/(\S+)/.exec(parts[0].text)?.[1]);
    const prompt = parts.map((p) => (p.type === 'text' ? { type: 'text', text: p.text } : this.can.promptCapabilities?.image && p.media.startsWith('image/') ? { type: 'image', mimeType: p.media, data: p.data } : { type: 'text', text: UNSEEN }));
    if (!this.introduced && !command) { prompt[0].text += `\n\n<your_role>\n${about.system}\n</your_role>`; this.introduced = true; } // ponytail: in the first message, since few of them take a system prompt yet
    let late;
    const stop = () => { program.write({ method: 'session/cancel', params: { sessionId: this.session } }); late = setTimeout(() => this.close(), 4000); };
    signal?.addEventListener('abort', stop, { once: true });
    try {
      const out = await this.call('session/prompt', { sessionId: this.session, prompt }).catch((err) => { throw err.plain || signal?.aborted ? err : plain(`${link.name}: ${err.message}`); });
      signal?.throwIfAborted();
      onUsage({ provider: link.id, model: link.model, input: out.usage?.inputTokens ?? spent.input, output: out.usage?.outputTokens ?? spent.output, cost: null });
      if (out.stopReason === 'refusal') throw plain(`${link.name} declined this request. Try wording it differently.`);
      if (!text.trim() && command) say('Done.');
      if (!text.trim()) throw new Error(`${link.name} sent back an empty answer. Try again.`);
      return { text, changed: [...changed] };
    } finally {
      clearTimeout(late);
      signal?.removeEventListener('abort', stop);
      this.turn = null;
    }
  }

  async close() {
    this.desk?.close();
    const { about, does, over, session } = this;
    if (!over && !about.keep && !about.resume && session && does?.delete) await Promise.race([this.call('session/delete', { sessionId: session }).catch(() => {}), new Promise((done) => { setTimeout(done, 1000); })]); // one it only had for this job
    return this.program?.close();
  }
}

const NOTHING = { tools: [], system: '', use: async () => ({ text: '{"behavior":"deny"}' }) };

/** Is it there, has its owner signed in, and which models may they use? */
export async function acpModels({ folder = os.tmpdir(), ...link }) {
  const it = new OpenAcp(link, { ...NOTHING, folder });
  try { await it.start(); return it.models.length ? it.models : [{ id: 'default', name: 'Its own choice' }]; } finally { await it.close(); }
}

/** One question with nothing kept, for planning, judging and the like. It may look, and use the tools it is given. */
export async function runAcp(link, { system, messages, tools = [], schema, ...opts }, use) {
  const it = new OpenAcp({ ...link, effort: link.effort ?? opts.effort }, { folder: link.folder, system: system + jsonRules(schema), tools, use: async (name, input) => (name === 'may' ? NOTHING.use() : use(name, input)) });
  try {
    await it.start();
    const { text } = await it.ask(asOne(messages), opts);
    if (!schema) return text;
    try { return parseJSON(text); } catch { opts.onText('', true); }
    try { return parseJSON((await it.ask([{ type: 'text', text: 'That was not one valid JSON object. Reply again, with the JSON object only.' }], opts)).text); } catch (err) { throw err.plain ? err : new Error(`${link.name} could not produce a usable plan. Try again or pick a stronger model.`); }
  } finally { await it.close(); }
}

/** Starts one for a moment, without a chat. */
async function during(link, folder, act) {
  const it = new OpenAcp(link, { ...NOTHING, folder, keep: true });
  const slow = setTimeout(() => it.close(), PATIENCE);
  try { await it.connect(); return await act(it); } finally { clearTimeout(slow); await it.close(); }
}
/** The chats it keeps, the newest first, in the shape of claudesChats() in chats.js. Many list only those of one folder, so each is asked about. */
export const acpChats = (link, folders) => during(link, link.folder, async (it) => {
  if (!it.does.list) return [];
  const found = await Promise.all([undefined, ...folders].map((cwd) => it.call('session/list', there({ cwd })).catch(() => null)));
  const all = new Map(found.flatMap((f) => f?.sessions ?? []).map((s) => [s.sessionId, { id: s.sessionId, folder: s.cwd, title: first((s.title ?? s._meta?.preview ?? '').split(/\s*<(?:your_role|office)/)[0], 120), at: Date.parse(s.updatedAt) || 0, trusted: false }]));
  return [...all.values()].filter((c) => c.title && c.folder && c.folder !== link.folder).sort((a, b) => b.at - a.at);
});
/** What was said in one of them: it tells all of it again when it opens the chat. */
export const acpChat = (link, { id, folder }, most = 60) => during(link, folder, async (it) => {
  if (!it.can.loadSession) throw new Error(`${link.name} does not show its earlier chats to other apps.`);
  const lines = [];
  let apart = false;
  it.turn = {
    hear(u) {
      const who = { user_message_chunk: 'boss', agent_message_chunk: 'agent' }[u?.sessionUpdate];
      if (!who) { apart = true; return; }
      const text = textOf(u.content);
      if (lines.at(-1)?.who !== who) lines.push({ who, text }); else lines.at(-1).text += (apart && text ? '\n\n' : '') + text;
      if (text) apart = false;
    },
  };
  await it.call('session/load', { sessionId: id, cwd: folder, mcpServers: [] });
  return lines.filter((l) => l.text.trim()).slice(-most);
});
