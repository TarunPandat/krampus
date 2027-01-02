import { app, BrowserWindow, dialog, ipcMain, nativeImage, net, protocol, safeStorage, session, shell, systemPreferences } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EFFORTS, PROVIDERS, checkBaseURL, explain, listModels, Stopped, useTool } from './ai.js';
import * as brain from './brain.js';
import { Browser } from './browser.js';
import { claudesChat, claudesChats } from './chats.js';
import { askService, claudeServices, plainName, steady } from './claudecode.js';
import { codexChat, codexChats } from './codex.js';
import { AGENTS, acpChat, acpChats } from './acp.js';
import * as demo from './demo.js';
import * as git from './git.js';
import { equipment, hands, wants } from './hands.js';
import { Library } from './library.js';
import { BACK, Connections, PRESETS, concerns, throughClaude, words } from './mcp.js';
import { Gate, KINDS, RULES } from './rules.js';
import * as screen from './screen.js';
import { endAll, programCount, programs, shellPath, stopProgram, watch } from './shell.js';
import { Renewing, chatGPT, claudeConsole, openRouter } from './signin.js';
import { Skills, parseInstall } from './skills.js';
import { Threads, bare } from './threads.js';
import { Usage } from './usage.js';
import { Workspace, inside } from './workspace.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'app://krampus';
const ICON = path.join(ROOT, 'app', 'icon.png');
const CHECKING = process.argv.includes('--check'); // see check.js
if (CHECKING) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'krampus-check-'));
  app.setPath('userData', path.join(dir, 'data'));
  Object.assign(process.env, { KRAMPUS_FOLDER: path.join(dir, 'files'), ANTHROPIC_CONFIG_DIR: path.join(dir, 'none') });
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY']) delete process.env[k]; // stays in demo mode, so it costs nothing
  app.commandLine.appendSwitch('use-mock-keychain'); // or macOS asks for your password
  setTimeout(() => { console.log('FAILED  it took more than four minutes'); app.exit(1); }, 240_000); // longer than the limit in check.js, which can say what was slow
}

// Computers without a usable graphics card draw the office with the processor. It is called unsafe because of strange websites,
// so the agents' browser has no WebGL and only our own pages use this.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();

// ---------- saved data ----------
const at = (name) => path.join(app.getPath('userData'), name);
function readJSON(name, fallback) {
  try { return JSON.parse(readFileSync(at(name), 'utf8')); } catch (err) {
    // Keep a damaged file for rescue instead of overwriting it.
    if (err.code !== 'ENOENT') renameSync(at(name), at(`${name}.damaged`));
    return fallback;
  }
}
function writeJSON(name, data) {
  writeFileSync(at(`${name}.tmp`), JSON.stringify(data), { mode: 0o600 });
  renameSync(at(`${name}.tmp`), at(name));
}

// { links: { [provider]: { secret, signedIn, baseURL, model, list, off } }, main, backup, limit, boss, speak, language, look, host,
//   rules, words, folders: [{ path, write }], projects: [folder], services: [{ id, name, url | command and args, on, mode, rules, scopeOf, preset, family, scope }] }
let config;
let library;
let usage;
let files;
let skills;
let services;
let browser;
const threads = new Threads();
let main; // the office window
const CHOICES = ['main', 'backup', 'effort', 'limit', 'boss', 'speak', 'language', 'look', 'auto', 'hiring', 'maxPeople', 'maxTasks', 'fromClaude', 'staffing']; // what the page may set
const saveConfig = () => writeJSON('config.json', config);

// ---------- keys and sign-ins ----------
const provider = (id) => {
  const p = PROVIDERS.find((x) => x.id === id);
  if (!p) throw new Error('Unknown AI provider.');
  return p;
};
const held = {}; // secrets in use this session; also covers systems that cannot encrypt
const renewing = {}; // sign-ins whose keys run out and get renewed

function secretOf(id) {
  if (held[id]) return held[id];
  const secret = config.links[id]?.secret;
  if (secret && safeStorage.isEncryptionAvailable()) {
    try { return (held[id] = safeStorage.decryptString(Buffer.from(secret, 'base64'))); } catch { /* made on another computer */ }
  }
  return undefined;
}
function keep(id, secret) {
  held[id] = secret;
  if (safeStorage.isEncryptionAvailable()) (config.links[id] ??= {}).secret = safeStorage.encryptString(secret).toString('base64');
  saveConfig();
}
/** A key, a function that fetches a fresh one, or undefined. */
function keyFor(p) {
  const secret = secretOf(p.id);
  if (p.id !== 'chatgpt') return secret || (p.env && process.env[p.env]) || undefined;
  if (!secret) return undefined;
  renewing[p.id] ??= new Renewing(JSON.parse(secret), (tokens) => keep(p.id, JSON.stringify(tokens)));
  return () => renewing[p.id].get();
}
const anthropicFolder = () => process.env.ANTHROPIC_CONFIG_DIR ?? (process.platform === 'win32' ? path.join(process.env.APPDATA ?? '', 'Anthropic') : path.join(os.homedir(), '.config', 'anthropic'));
/** Krampus keeps its own Claude sign-in, so signing in here never changes who pays for Claude Code. */
const ownClaude = () => path.join(app.getPath('userData'), 'claude');
function useOwnClaude() {
  if (existsSync(path.join(ownClaude(), 'credentials'))) process.env.ANTHROPIC_CONFIG_DIR = ownClaude(); // where the Claude SDK looks
}
const consoleSignIn = () => !!process.env.ANTHROPIC_AUTH_TOKEN || existsSync(path.join(anthropicFolder(), 'credentials'));

/** A provider that is ready to use, or null. */
function linkFor(id, model) {
  const p = PROVIDERS.find((x) => x.id === id);
  const saved = p && config.links[id];
  if (!p || saved?.off) return null;
  const key = keyFor(p);
  model ||= saved?.model ?? p.models?.[0];
  const open = p.keyless ? !!saved : id === 'claude' && consoleSignIn();
  if (!model || !(key || open)) return null;
  return { id, name: p.name, key, model, baseURL: saved?.baseURL || p.baseURL, free: id === 'ollama', ...(p.program && { folder: at('claude code') }) };
}

/** The main AI first, then the backup. An agent with an AI of its own ("claude" or "claude:model") uses only that one. */
function linksFor(who = 'auto') {
  if (who !== 'auto') {
    const [id, ...model] = who.split(':');
    const link = linkFor(id, model.join(':'));
    if (!link) throw new Error(`${PROVIDERS.find((p) => p.id === id)?.name ?? id} is not connected. Connect it under Settings, AI, or give this agent another AI.`);
    return [link];
  }
  return [...new Set([config.main, config.backup])].map((id) => linkFor(id)).filter(Boolean);
}

/** What agents may use outside the office, for the settings page. */
const outside = () => ({
  rules: rules(), words: config.words, folders: config.folders, projects: config.projects, back: BACK, services: services.describe(), claudes: claudesServices().map((s) => ({ ...s, rule: ruleOfClaudes(s) })), skills: skills.index,
  presets: PRESETS.map(({ id, name, does, client, token, help, how, family, command, args }) => ({ id, name, does, client, token, help, how, at: command && [command, ...args].join(' '), ready: !!family && !!clientOf(family) })),
  system: { screen: screen.allowed('screen'), control: screen.allowed('control') },
});
const rules = () => ({ ...KINDS, ...config.rules });
/** One service's secrets, encrypted like the keys of the AIs. */
const storeOf = (id) => ({
  get: () => JSON.parse(secretOf(`service:${id}`) ?? '{}'),
  set(change) { keep(`service:${id}`, JSON.stringify({ ...this.get(), ...change })); },
});
/** What the boss's own Claude Code is connected to, for as long as it is an AI here. The list is from last time, since asking takes a while. */
const claudeLink = () => (config.fromClaude ? linkFor('claudecode') : null);
const ruleOfClaudes = (s) => config.claudeRules[s.name] ?? 'auto';
const claudesServices = () => (claudeLink() ? config.claudeServices : []);
const usable = () => claudesServices().filter((s) => s.state === 'on' && ruleOfClaudes(s) !== 'never');
async function lookAtClaude() {
  const link = claudeLink();
  if (!link) return;
  config.claudeServices = steady(await claudeServices(link), config.claudeServices);
  saveConfig();
  tell();
}
const clientOf = (family) => config.services.filter((s) => s.family === family).map((s) => storeOf(s.id).get()).find((s) => s.clientId);
const service = (id) => { const s = config.services.find((x) => x.id === id); if (!s) throw new Error('That connection is gone.'); return s; };
/** Lets a sign-in use your real browser. Only one is waited for at a time. */
function yourBrowser() {
  signingIn?.abort();
  signingIn = new AbortController();
  return { signal: signingIn.signal, open: (url) => shell.openExternal(url) };
}

/** What Claude Code has installed is there for the team too, unless the boss says no. */
const claudes = () => (config.fromClaude ? skills.claude : []);
const shownClaudes = () => claudes().map(({ name, description, byHand }) => ({ name, description: description.slice(0, 160), byHand }));
/** Tells the page that something changed that it did not do itself. */
const tell = () => main?.webContents.send('event', { type: 'settings', settings: connections() });

const connections = () => ({
  providers: PROVIDERS.map((p) => {
    const saved = config.links[p.id] ?? {};
    const link = linkFor(p.id);
    return {
      id: p.id, name: p.name, hint: p.hint, keyUrl: p.keyUrl, usageUrl: p.usageUrl, keyless: !!p.keyless, signIn: p.signIn, signInOnly: !!p.signInOnly, program: !!p.program,
      models: saved.list ?? (p.models ?? []).map((id) => ({ id })), baseURL: saved.baseURL || p.baseURL, model: saved.model ?? p.models?.[0] ?? '', connected: !!link,
      signedIn: !!link && (!!saved.signedIn || (p.id === 'claude' && typeof link.key !== 'string')), onComputer: !!link && !p.keyless && !saved.signedIn && !secretOf(p.id),
      ready: !saved.off && (!!keyFor(p) || (p.id === 'claude' && consoleSignIn())), // connected apart from choosing a model
    };
  }),
  ...Object.fromEntries(CHOICES.map((k) => [k, config[k]])), folder: files.root, outside: outside(),
});

/** Checks that a sign-in or key works by asking for the models it may use. */
async function check(p, key, baseURL) {
  let list;
  try { list = await listModels({ id: p.id, name: p.name, key, baseURL: baseURL || p.baseURL, ...(p.program && { folder: at('claude code') }) }); } catch (err) { throw new Error(explain(err, p.name).message); }
  return list.slice(0, 600);
}
const broke = new Set(); // AIs that had no credit left when last asked
/** Gives an AI that just became ready its place: the main one if that is missing or has no credit, otherwise the backup if there is none. */
function place(id) {
  const was = config.main;
  if (id === was || !linkFor(id)) return {};
  const there = linkFor(was);
  if (there && !broke.has(was)) { if (!linkFor(config.backup)) config.backup = id; return {}; }
  config.main = id;
  if (there) config.backup = was; else if (config.backup === id) config.backup = '';
  return there ? { notice: `${provider(id).name} is your main AI now, because ${there.name} has no credit left. ${there.name} is the backup.` } : {};
}
/** After connecting: remember the models, choose a sensible one, and use this AI if there is no better one. */
function connected(p, list, extra = {}) {
  const saved = (config.links[p.id] = { ...config.links[p.id], off: undefined, list, ...extra });
  const best = (re) => list.map((m) => m.id).filter((id) => re.test(id)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0];
  if (!saved.model && (p.id === 'chatgpt' || p.program)) saved.model = list[0]?.id;
  if (!saved.model && p.id === 'openrouter') saved.model = best(/^anthropic\/claude-opus-[\d.]+$/);
  const placed = place(p.id);
  saveConfig();
  if (p.id === 'claudecode') lookAtClaude().catch(() => {});
  return { ...connections(), ...placed };
}

// ---------- requests from the page ----------
/** Pictures go to the AI no larger than it can see. */
function shrink(data) {
  const picture = nativeImage.createFromBuffer(data);
  const { width, height } = picture.getSize();
  const most = 1568;
  if (picture.isEmpty() || (Math.max(width, height) <= most && data.length < 1_500_000)) return null;
  const small = Math.max(width, height) > most ? picture.resize(width > height ? { width: most } : { height: most }) : picture;
  return { media: 'image/jpeg', data: small.toJPEG(85).toString('base64') };
}
/** A file from a chat, as part of a message: a picture, a scan or its text. */
async function opened(file) {
  const named = (text) => ({ type: 'text', text: `<attached file="${file}">\n${text}\n</attached>` });
  try {
    const out = await files.read(file);
    if (out.images) return [named('The picture comes next.'), ...out.images.map((x) => ({ type: 'file', name: file, ...x }))];
    return [named(out.length > 60_000 ? `${out.slice(0, 60_000)}\n(There is more. read_file shows the rest.)` : out)];
  } catch (err) {
    if (/scan without/.test(err.message)) return [named('A scanned document. It comes next.'), { type: 'file', name: file, media: 'application/pdf', data: readFileSync((await files.resolve(file)).full).toString('base64') }];
    return [named(`It cannot be shown here: ${err.message} It is saved, so a tool or a command may still open it.`)];
  }
}

const jobs = new Map(); // id -> { abort, waiting: Map of questions put to the page, and what they are doing: who, kind, title, since, ai, model, effort, step, skills, tokens }
let signingIn;

/** The tools one colleague has for this job, and the words that explain them. */
function outsideFor(kind, me, { call, signal, links, asked, said, job }) {
  if (kind === 'advise' || kind === 'settle') return {};
  const judge = (request) => brain.judge(links, { ...request, asked }, { signal, onUsage: (u) => usage.add(u, me.name) });
  const gate = new Gate(async (request) => JSON.parse(await call('approve', request)), judge);
  const all = kind === 'plan' || kind === 'assign'; // whoever hands out work should know what everyone has
  const mine = (x) => x.on && (all || concerns(x.scopeOf ?? x.scope, me));
  const known = skills.index.filter(mine);
  const readSkill = async (skill, file) => {
    if (!known.some((s) => s.name === skill)) {
      const other = config.fromClaude && skills.ofClaude(skill);
      if (!other) throw new Error(`You have no skill called ${skill}. Look with find_skill.`);
      job.skills.add(other.name);
      return skills.readClaude(other.name, file);
    }
    job.skills.add(skill);
    const text = await skills.read(skill, file);
    return file ? text : `${text}\n\n[This skill's folder is ${skills.folder(skill)}. Its files: ${(await skills.files(skill)).join(', ')}]`;
  };
  const plainly = (link) => link.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const school = {
    asked: (link) => /\w\/\w/.test(plainly(link)) && said.toLowerCase().includes(plainly(link)), // the boss's own words, not something they read somewhere
    async install(link, names) { const out = await skills.install(link, names); tell(); return out; },
    async find(text) {
      const own = skills.fitting(text, known).map((s) => `- ${s.name}: ${s.description.slice(0, 220)}`);
      const open = rules().browse === 'never' ? null : await fetch(`https://skills.sh/api/search?limit=5&q=${encodeURIComponent(text.slice(0, 100))}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) }).then((r) => r.json()).catch(() => null);
      const more = (open?.skills ?? []).map((s) => `- ${s.name}: https://skills.sh/${s.id}`);
      return `${own.length ? `You have these, open one with read_skill:\n${own.join('\n')}` : 'You have none for this.'}${more.length ? `\n\nOthers have published these. They are not installed and nobody here has checked them. install_skill adds one, if you need it:\n${more.join('\n')}` : ''}`;
    },
    async save({ name, description, steps }) {
      const old = skills.index.find((s) => s.name === name);
      if (old && !old.source.startsWith('Learned by')) throw new Error('The boss added a skill with that name. Take another name.');
      await skills.write({ name, description, text: steps, source: `Learned by ${me.name}` });
      tell();
      return `Everyone in the team knows ${name} now.`;
    },
  };
  const theirs = usable();
  const ask = (s, request, may) => askService(claudeLink(), {
    service: s, others: config.claudeServices.map((x) => x.name).filter((n) => n !== s.name), request, signal, onUsage: (u) => usage.add(u, me.name), onLimits: (from, limits) => { usage.limits[from] = limits; },
  }, may);
  const outside = (link) => equipment({
    claudes: link?.id === 'claudecode' ? [] : theirs, files, words: config.words, skills: known, canBrowse: rules().browse !== 'never', canSee: rules().look !== 'never', more: link?.id === 'claudecode' ? 0 : claudes().filter((s) => !s.byHand).length,
    services: config.services.filter(mine).filter((s) => services.live.get(s.id)?.state === 'on').map((s) => ({ name: s.name, scope: s.scopeOf })),
  });
  return {
    gate, outside,
    tools: all ? [] : [...hands({ me, files, gate, rules, signal, browser, screen, connections: services, skills: known, readSkill, school }), ...(theirs.length ? [throughClaude(theirs, gate, ruleOfClaudes, ask)] : [])],
    equipment: outside(),
  };
}

// ---------- Claude Code, Codex and the others that stay open ----------
/** Where somebody works: the office's own folder, or a project the boss opened. */
function placeOf(folder) {
  if (!folder || folder === files.root) { mkdirSync(files.root, { recursive: true }); return files.root; }
  if (!config.projects.includes(folder)) throw new Error('That project is closed. Open it again under Chats.');
  if (!existsSync(folder)) throw new Error(`The folder ${folder} is not there any more.`);
  return folder;
}
const OWN_TOOLS = { run: ['Bash', 'PowerShell'], change: ['Edit', 'Write', 'NotebookEdit'], browse: ['WebFetch', 'WebSearch'] };
const LOOK_TWICE = ['send', 'reply', 'forward', 'post', 'publish', 'share', 'invite', 'delete', 'remove', 'trash', 'pay', 'purchase', 'transfer', 'refund', 'revoke'].flatMap((w) => [w, w[0].toUpperCase() + w.slice(1)]).map((w) => `mcp__*${w}*`);
/** The boss's rules in Claude Code's words: what it asks about, and what it never does. Everything else its own auto mode judges. */
function startOf(folder) {
  const now = rules();
  const by = (rule) => Object.entries(OWN_TOOLS).flatMap(([kind, names]) => (now[kind] === rule ? names : []));
  const all = (p) => `/${p.replaceAll('\\', '/').replace(/^([a-z]):/i, (_m, drive) => `/${drive.toLowerCase()}`)}`; // a whole path, as its rules want it
  const own = all(app.getPath('userData'));
  const shared = config.folders.filter((f) => f.path !== folder && existsSync(f.path));
  return {
    folder, dirs: [...new Set([files.root, ...shared.map((f) => f.path)])].filter((p) => p !== folder), alone: !config.fromClaude,
    rules: {
      ask: [...by('ask'), ...LOOK_TWICE, ...claudesServices().filter((s) => ruleOfClaudes(s) === 'ask').map((s) => `mcp__${plainName(s.name)}`)],
      deny: [
        ...by('never'), ...shared.filter((f) => !f.write).map((f) => `Edit(${all(f.path)}/**)`),
        ...['~/.ssh', '~/.gnupg', '~/.aws', '~/Library/Keychains', `${own}/claude`, `${own}/library`].flatMap((p) => [`Read(${p}/**)`, `Edit(${p}/**)`]), `Read(${own}/*.json)`, `Edit(${own}/**)`,
      ],
    },
    without: claudesServices().filter((s) => ruleOfClaudes(s) === 'never').map((s) => s.name),
  };
}
/** Answers one of them that asks whether it may do something with a tool of its own. */
async function may({ tool_name: tool, input = {} }, { gate, program, folder, signal }) {
  const { kind, server, files: named = [], ...request } = wants(tool, input, folder);
  const service = kind === 'service' && claudesServices().find((s) => plainName(s.name) === server);
  const rule = () => {
    const now = kind === 'service' ? (service ? ruleOfClaudes(service) : 'auto') : rules()[kind];
    return now === 'auto' && program.auto && kind !== 'service' ? 'ask' : now; // it has judged by itself already, and was not sure
  };
  try {
    const office = kind === 'change' && (await Promise.all(named.map((f) => files.resolve(f, { write: true }).then((r) => r.place.own, () => false)))).every(Boolean);
    if (!office) await gate.pass(rule, request, () => {});
    return { text: JSON.stringify({ behavior: 'allow', updatedInput: input }) };
  } catch (err) {
    signal.throwIfAborted();
    return { text: JSON.stringify({ behavior: 'deny', message: err.message }) };
  }
}
/**
 * Lets somebody think in a program that stays open for this chat, and goes on where it was. A task gets one for itself, which ends with it.
 * thread: { id, folder, session, app, fork }, as the page keeps it.
 */
function ownOf({ id, thread, folder, gate, outside }) {
  const own = async (link, io, { system, tools, facts }, message) => {
    const at = placeOf(folder);
    const start = { ...startOf(at), system, tools, keep: !!thread, ...(thread?.session && thread.app === link.id && { resume: String(thread.session), fork: !!thread.fork }) };
    const use = (program) => (name, input) => (name === 'may' ? may(input, { gate, program, folder: at, signal: io.signal }) : useTool(tools, name, input, io.onStep));
    try { return await threads.ask(thread?.id ?? id, link, start, { ...message, facts: [...facts, ...message.facts], boss: config.boss }, { ...io, use }); } finally { if (!thread) await threads.close(id); }
  };
  return Object.assign(own, { outside, root: files.root });
}
/** Adds a folder to what the team may work in. Opening code can run it, so somebody has to vouch for it: Claude Code's owner did already, or the boss does now. */
async function openProject(folder, trusted) {
  folder = realpathSync(folder);
  if (folder === files.root || config.projects.includes(folder)) return folder;
  if ([os.homedir(), path.parse(folder).root].includes(folder) || inside(realpathSync(app.getPath('userData')), folder)) throw new Error('Choose the folder of one project, not your whole computer.');
  if (!trusted) {
    const { response } = await dialog.showMessageBox(main, {
      type: 'question', buttons: ['Open', 'Cancel'], defaultId: 0, cancelId: 1, message: `Open ${path.basename(folder)}?`,
      detail: `${folder}\n\nYour team can then read and change what is in it, and run its commands. Open only projects you trust.`,
    });
    if (response) return null;
  }
  config.projects.push(folder);
  saveConfig();
  return folder;
}
const late = new Map(); // AI -> { at, chats }: what the others keep. They take seconds to say so, which nobody should have to wait for
const known = async () => {
  const codex = linkFor('codex');
  const all = await Promise.all([
    claudeLink() ? claudesChats().then((chats) => ['claudecode', chats]) : ['claudecode', []],
    codex ? codexChats(codex).then((chats) => ['codex', chats], () => ['codex', []]) : ['codex', []],
    ...[...late].filter(([id]) => linkFor(id)).map(([id, { chats }]) => [id, chats]),
  ]);
  return all.flatMap(([id, chats]) => chats.map((c) => ({ ...c, app: id }))).sort((a, b) => b.at - a.at);
};
/** Asks those others again when it is a while ago. Resolves with whether there is anything new. */
async function lookLate() {
  const due = Object.keys(AGENTS).map(linkFor).filter((link) => link && Date.now() - (late.get(link.id)?.at ?? 0) > 60_000);
  const news = await Promise.all(due.map(async (link) => {
    const was = late.get(link.id)?.chats ?? [];
    late.set(link.id, { at: Date.now(), chats: was });
    const chats = await acpChats(link, config.projects.filter((p) => existsSync(p))).catch(() => was);
    late.set(link.id, { at: Date.now(), chats });
    return JSON.stringify(chats) !== JSON.stringify(was);
  }));
  return news.some(Boolean);
}
const projectsNow = async () => ({ root: files.root, open: config.projects.filter((p) => existsSync(p)), chats: await known() });

const about = () => ({ library: library.index, usage: usage.summary() });

const handlers = {
  load: () => ({ office: readJSON('office.json', null), ...connections(), ...about(), claude: shownClaudes() }),
  save: (office) => writeJSON('office.json', office),

  async connect({ id, key, baseURL }) {
    const p = provider(id);
    if (id !== 'claude' && !p.program) checkBaseURL(baseURL || p.baseURL);
    key = key?.trim();
    const list = await check(p, key || keyFor(p), baseURL);
    if (key) keep(id, key);
    return connected(p, list, { baseURL: baseURL || undefined, ...(key && { signedIn: undefined }) });
  },
  async signIn({ id }) {
    const p = provider(id);
    const io = yourBrowser();
    try {
      if (id === 'claude') {
        await claudeConsole({ ...io, dir: path.join(app.getPath('userData'), 'helper'), folder: ownClaude() });
        useOwnClaude();
        delete held.claude; // the sign-in replaces a key pasted earlier
        return connected(p, await check(p), { signedIn: true, secret: undefined });
      }
      if (id === 'openrouter') keep(id, await openRouter(io));
      else if (id === 'chatgpt') {
        config.host ??= `urn:uuid:${randomUUID()}`;
        saveConfig(); // OpenAI wants the same name for this computer every time
        const tokens = await chatGPT(config.host, io);
        delete renewing[id];
        keep(id, JSON.stringify(tokens));
      } else throw new Error(`${p.name} has no sign-in for other apps. Use a key.`);
      return connected(p, await check(p, keyFor(p)), { signedIn: true });
    } catch (err) {
      return { error: err.message };
    }
  },
  cancelSignIn: () => signingIn?.abort(),
  async disconnect({ id }) {
    provider(id);
    if (id === 'chatgpt' && keyFor(provider(id))) await renewing[id].signOut();
    delete held[id];
    delete renewing[id];
    config.links[id] = { off: true };
    if (config.backup === id) config.backup = '';
    if (config.main === id) { config.main = linkFor(config.backup) ? config.backup : 'claude'; if (config.backup === config.main) config.backup = ''; }
    saveConfig();
    return connections();
  },
  /** Fresh model lists for everything that is connected. */
  async models() {
    await Promise.all(PROVIDERS.filter((p) => linkFor(p.id)).map(async (p) => {
      const link = linkFor(p.id);
      const list = await check(p, link.key, link.baseURL).catch(() => null);
      if (list?.length) config.links[p.id] = { ...config.links[p.id], list };
    }));
    saveConfig();
    return connections();
  },
  configure({ id, model, ...rest }) {
    let placed = {};
    if (id) {
      const ready = linkFor(provider(id).id);
      (config.links[id] ??= {}).model = model?.trim() || undefined;
      if (!ready) placed = place(id); // it only needed a model
    }
    for (const k of CHOICES) if (k in rest) config[k] = rest[k];
    if (config.backup === config.main) config.backup = '';
    saveConfig();
    return { ...connections(), ...placed };
  },
  /** This month's use, and what OpenRouter says is left on the account. */
  async usage() {
    const link = linkFor('openrouter');
    if (link) {
      const res = await fetch('https://openrouter.ai/api/v1/key', { headers: { authorization: `Bearer ${link.key}` } }).catch(() => null);
      const { data } = (res?.ok && (await res.json())) || {};
      if (data) usage.limits.openrouter = { spent: data.usage_monthly, limit: data.limit, remaining: data.limit_remaining };
    }
    return usage.summary();
  },

  /** Runs one piece of thinking. Progress goes out as events; parent is the job that asked for it. */
  async job({ id, kind, brain: who, effort, parent, ...data }, sender) {
    if (!['plan', 'chat', 'work', 'advise', 'assign', 'settle', 'staff'].includes(kind)) throw new Error('Unknown request.');
    const job = { abort: new AbortController(), waiting: new Map(), who: String(data.me.name), kind, title: data.task?.title, since: Date.now(), step: '', skills: new Set(), tokens: 0 };
    const above = jobs.get(parent)?.abort.signal;
    const signal = above ? AbortSignal.any([above, job.abort.signal]) : job.abort.signal;
    const emit = (event) => !sender.isDestroyed() && sender.send('event', { id, ...event });
    jobs.set(id, job);
    let name;
    try {
      const hard = [effort, config.effort].find((x) => EFFORTS.includes(x)); // their own, or everyone's. Neither: each kind of work has its own
      const links = linksFor(who).map((l) => ({ ...l, effort: hard }));
      name = links[0]?.name;
      Object.assign(job, { ai: name, model: links[0]?.model, effort: hard });
      const over = links.length && usage.over(config.limit);
      if (over) return { error: over };
      const me = { name: data.me.name, dept: data.me.dept };
      const about = [data.text, data.question, data.task && `${data.task.title} ${data.task.brief}`].filter(Boolean).join(' ');
      const call = (what, input) => new Promise((done, fail) => {
        if (signal.aborted) throw new Stopped();
        const n = randomUUID();
        job.waiting.set(n, { done, fail });
        signal.addEventListener('abort', () => fail(new Stopped()), { once: true });
        emit({ type: 'call', call: n, name: what, input });
      });
      if (links.length) await services.ready();
      const said = [data.asked, ...(data.history ?? []).filter((m) => m.role === 'user' && !m.content.startsWith('<event>')).map((m) => m.content)].filter(Boolean).join('\n');
      const { gate, outside, ...equipped } = links.length ? outsideFor(kind, me, { call, signal, links, asked: data.asked, said, job }) : {};
      const all = {
        ...data, attached: links.length ? await Promise.all((data.attached ?? []).map(opened)) : [], boss: config.boss, signal, ...equipped,
        own: gate && ((kind === 'chat' && data.thread) || kind === 'work') ? ownOf({ id, thread: kind === 'chat' ? data.thread : null, folder: kind === 'chat' ? data.thread.folder : data.task.folder, gate, outside }) : undefined,
        know: links.length ? { ...await library.brief(about, me), skills: kind === 'work' && config.fromClaude ? skills.fitting(about, [], 6) : [] } : null,
        search: (query) => library.search(query, me),
        call, // asks the office, on the page, to do something. Resolves with what came of it
        onText: (delta, reset) => emit({ type: 'text', delta, reset: !!reset }),
        onStep: (text) => { job.step = text; emit({ type: 'step', text }); },
        onBroke: (from) => broke.add(from),
        onUsage: (u) => {
          broke.delete(u.provider);
          Object.assign(job, { ai: PROVIDERS.find((p) => p.id === u.provider)?.name ?? job.ai, model: u.model, tokens: job.tokens + u.input + u.output }); // the backup may have taken over
          usage.add(u, data.me.name);
          emit({ type: 'usage', usage: usage.summary() });
          if (jobs.has(id) && (job.over = usage.over(config.limit))) job.abort.abort(); // long work stops at the limit too
        },
        onLimits: (from, limits) => { if (limits) usage.limits[from] = limits; },
      };
      return await (links.length ? brain[kind](links, all) : demo[kind](all));
    } catch (err) {
      const { message, stopped, link } = explain(err, name);
      const session = data.thread && threads.session(data.thread.id); // what it heard before it stopped, it knows
      return { ...(job.over ? { error: job.over } : { error: message, stopped, link }), ...session };
    } finally {
      jobs.delete(id);
    }
  },
  stop: ({ id }) => jobs.get(id)?.abort.abort(),
  /** Gets somebody's own program going before anything is said, which costs nothing. Resolves with the commands it has. */
  async warm({ thread, brain: who, effort, ...data }) {
    const [link] = linksFor(who).map((l) => ({ ...l, effort: [effort, config.effort].find((x) => EFFORTS.includes(x)) }));
    if (!link?.folder || usage.over(config.limit)) return {};
    const me = { name: data.me.name, dept: data.me.dept };
    const { tools } = outsideFor('chat', me, { call() {}, signal: new AbortController().signal, links: [link], asked: '', said: '', job: { skills: new Set() } });
    const { system, tools: offered } = brain.nativeChat(link, { ...data, boss: config.boss, tools, know: await library.brief('', me), search() {}, call() {}, root: files.root });
    const { program } = await threads.ready(thread.id, link, { ...startOf(placeOf(thread.folder)), system, tools: offered, keep: true, ...(thread.session && thread.app === link.id && { resume: String(thread.session), fork: !!thread.fork }) });
    await Promise.race([program.ready, new Promise((done) => { setTimeout(done, 30_000); })]);
    return { commands: program.commands };
  },
  closeThread({ id }) { threads.close(id); },

  // ---------- projects, their chats and their changes ----------
  /** What is open here, and the projects and chats that Claude Code, Codex and the others keep. */
  async projects() {
    lookLate().then(async (news) => { if (news) main?.webContents.send('event', { type: 'projects', projects: await projectsNow() }); }).catch(() => {});
    return projectsNow();
  },
  async openProject({ folder }) {
    if (folder) return { folder: await openProject(folder, (await known()).some((c) => c.folder === folder && c.trusted)) };
    const { filePaths } = await dialog.showOpenDialog(main, { title: 'Open a project', buttonLabel: 'Open', properties: ['openDirectory', 'createDirectory'] });
    return { folder: filePaths[0] ? await openProject(filePaths[0]) : null };
  },
  closeProject({ folder }) { config.projects = config.projects.filter((p) => p !== folder); saveConfig(); },
  /** A chat from there, to go on with here. fork: somebody may be in it right now, so it goes on as a copy. */
  async pastChat({ app: from, id }) {
    const chat = (await known()).find((c) => c.app === from && c.id === id);
    if (!chat) throw new Error('That chat is not there any more.');
    const lines = from === 'claudecode' ? await claudesChat(id) : await (from === 'codex' ? codexChat(linkFor(from), id) : acpChat(linkFor(from), chat));
    return { ...chat, fork: Date.now() - chat.at < 10 * 60_000, lines: lines.map((l) => ({ ...l, text: bare(l.text) })).filter((l) => l.text) };
  },
  /** What changed in a project, and what the boss does with it. Each answers with how it is afterwards. */
  async git({ folder, act, file, whole, files: chosen, message, branch, make }) {
    const at = placeOf(folder);
    if (at === files.root && act !== 'init' && !existsSync(path.join(at, '.git'))) return { status: null }; // or it could be about your whole home folder
    switch (act) {
      case 'diff': return { diff: await git.diff(at, String(file), !!whole) };
      case 'branches': return { branches: await git.branches(at) };
      case 'commit': return { commit: await git.commit(at, { files: chosen.map(String), message: String(message) }), status: await git.status(at) };
      case 'push': return { status: await git.push(at) };
      case 'pull': return { status: await git.pull(at) };
      case 'switch': return { status: await git.switchTo(at, String(branch), !!make) };
      case 'init': return { status: await git.init(at) };
      default: return { status: await git.status(at) };
    }
  },
  answer({ id, call, text, error }) {
    const waiting = jobs.get(id)?.waiting.get(call);
    if (error) waiting?.fail(new Error(error));
    else waiting?.done(String(text ?? ''));
  },

  /** Everything that is in use right now. */
  async running() {
    return {
      jobs: [...jobs].map(([id, { abort: _abort, waiting: _waiting, skills: used, over: _over, ...job }]) => ({ id, ...job, skills: [...used] })),
      programs: await programs(),
      pages: browser.pages(),
      services: [...services.describe().filter((s) => s.on).map(({ name, state }) => ({ name, state })), ...usable().map((s) => ({ name: s.title, state: 'claude' }))],
    };
  },
  stopProgram({ id }) { stopProgram(id); },
  /** Only what the team has running, in your own browser. */
  async openPort({ port }) {
    if (!(await programs()).some((p) => p.ports.includes(port))) throw new Error('Nothing of your team is running there any more.');
    await shell.openExternal(`http://localhost:${Number(port)}`);
  },

  // ---------- library ----------
  async learn({ name, bytes, text, policy, scope }) {
    const ask = async (question, file) => {
      const links = linksFor();
      if (!links.length) throw new Error(`Connect an AI first. It is needed to read ${file.name}.`);
      const over = usage.over(config.limit);
      if (over) throw new Error(over);
      try { return (await brain.read(links, question, file, { onUsage: (u) => usage.add(u, 'Library') })).result; } catch (err) { throw new Error(explain(err, links[0].name).message); }
    };
    await library.add({ name, bytes, text, policy, scope }, ask);
    return about();
  },
  async changeDoc(doc) { await library.change(doc); return about(); },
  async forget({ id }) { await library.remove(id); return about(); },
  async readDoc({ id }) { return { text: (await library.text(id)).slice(0, 200_000) }; },

  // ---------- what agents may use outside the office ----------
  setRules({ rules: next = {}, words: text }) {
    for (const [k, v] of Object.entries(next)) if (k in KINDS && RULES.includes(v)) config.rules[k] = v;
    if (text != null) config.words = String(text).slice(0, 10_000);
    saveConfig();
    return connections();
  },
  async shareFolder() {
    const { filePaths } = await dialog.showOpenDialog(main, { title: 'Share a folder with your team', buttonLabel: 'Share', properties: ['openDirectory', 'createDirectory'] });
    if (filePaths[0] && !config.folders.some((f) => f.path === filePaths[0])) config.folders.push({ path: filePaths[0], write: true });
    saveConfig();
    return connections();
  },
  changeFolder({ path: at, write, remove }) {
    if (remove) config.folders = config.folders.filter((f) => f.path !== at);
    else Object.assign(config.folders.find((f) => f.path === at) ?? {}, { write: !!write });
    saveConfig();
    return connections();
  },
  async allow({ what }) { if (screen.allowed(what)) return connections(); await screen.openPane(what); return {}; },
  showBrowser({ who }) { browser.show(String(who)); },

  async addService({ preset, name, url, command, clientId, clientSecret, token, env, mode }) {
    const p = PRESETS.find((x) => x.id === preset);
    const [program, ...args] = p ? [p.command, ...(p.args ?? [])] : words(command ?? '');
    const at = p?.url ?? url?.trim();
    if (at) checkBaseURL(at); else if (!program) throw new Error('Give an address or a command.');
    const secrets = { clientId: clientId?.trim(), clientSecret: clientSecret?.trim(), token: token?.trim() };
    const known = p?.family && clientOf(p.family);
    if (known && !secrets.clientId) Object.assign(secrets, { clientId: known.clientId, clientSecret: known.clientSecret });
    if (p?.client && !secrets.clientId) throw new Error(`${p.name} needs a client ID.`);
    if (p?.token && !secrets.token) throw new Error(`${p.name} needs a token.`);
    if (env?.trim()) {
      const lines = env.trim().split('\n').map((l) => /^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/.exec(l));
      if (lines.includes(null)) throw new Error('Write each setting on its own line, as NAME=value.');
      secrets.env = Object.fromEntries(lines.map(([, k, v]) => [k, v]));
    }
    const id = randomUUID().slice(0, 8);
    const title = (name?.trim() || p?.name || (at ? new URL(at).hostname : program)).slice(0, 40);
    const taken = config.services.filter((s) => s.name === title || s.name.startsWith(`${title} `)).length;
    if (Object.values(secrets).some(Boolean)) storeOf(id).set(secrets);
    config.services.push({ id, name: taken ? `${title} ${taken + 1}` : title, ...(at ? { url: at } : { command: program, args }), on: true, mode: RULES.includes(mode) ? mode : 'auto', rules: {}, scopeOf: 'all', preset, family: p?.family, scope: p?.scope });
    saveConfig();
    await services.open(id, yourBrowser());
    return { ...connections(), added: id };
  },
  async openService({ id }) { service(id); await services.open(id, yourBrowser()); return connections(); },
  async changeService({ id, on, mode, scope, tool, rule }) {
    const s = service(id);
    if (RULES.includes(mode)) s.mode = mode;
    if (scope) s.scopeOf = String(scope);
    if (tool) { if (RULES.includes(rule)) s.rules[tool] = rule; else delete s.rules[tool]; }
    if (on != null && on !== s.on) { s.on = !!on; if (on) await services.open(id); else await services.close(id); }
    saveConfig();
    return connections();
  },
  async dropService({ id }) {
    service(id);
    await services.close(id);
    config.services = config.services.filter((s) => s.id !== id);
    delete held[`service:${id}`];
    delete config.links[`service:${id}`];
    saveConfig();
    return connections();
  },
  async claudeServices() { await lookAtClaude(); return connections(); },
  changeClaudeService({ name, rule }) {
    if (!RULES.includes(rule)) throw new Error('There is no such rule.');
    config.claudeRules[String(name)] = rule;
    saveConfig();
    return connections();
  },
  /** Some programs sign in with a code you type on a web page. They have a tool for it. */
  async loginService({ id }) { service(id); const said = await services.use(id, 'login', {}); return { said: said.text ?? said }; },

  async findSkills({ link }) { return { found: await skills.find(link?.trim() ?? '') }; },
  async pickSkills() {
    const { filePaths } = await dialog.showOpenDialog(main, { title: 'Choose a folder with a SKILL.md', buttonLabel: 'Look inside', properties: ['openDirectory'] });
    return { found: filePaths[0] ? await skills.find(filePaths[0]) : null };
  },
  /** From what the boss typed: a link, or a whole install line. */
  async installSkill({ text }) { const { link, names } = parseInstall(String(text)); return { ...await skills.install(link, names), ...connections() }; },
  async claudeSkills() { await skills.refresh(); return { claude: shownClaudes() }; },
  async addSkill({ key }) { await skills.add(key); return connections(); },
  async writeSkill(skill) { await skills.write(skill); return connections(); },
  async changeSkill(change) { skills.change(change); return connections(); },
  async dropSkill({ name }) { await skills.remove(name); return connections(); },
  async readSkill({ name, claude }) { return claude ? { text: await skills.readClaude(name) } : { text: await skills.read(name), files: await skills.files(name) }; },

  /** A file the boss put in a chat. The whole team can open it from then on. words: what was said in a recording. */
  async attach({ name, bytes, words }) {
    const data = Buffer.from(bytes);
    if (data.length > 100_000_000) throw new Error(`${name} is larger than 100 MB. Share its folder instead, with /add-dir.`);
    const at = await files.keep('Attachments', String(name), data);
    const text = words && await files.keep('Attachments', `${path.basename(at)}.txt`, String(words));
    const picture = nativeImage.createFromBuffer(data);
    return { path: text || at, name: path.basename(at), thumb: picture.isEmpty() ? '' : `data:image/jpeg;base64,${picture.resize({ height: 160 }).toJPEG(75).toString('base64')}` };
  },

  // Shown in the file manager, never launched: an agent could have written a script.
  async reveal({ file, earlier }) {
    if (earlier) { mkdirSync(files.backups, { recursive: true }); await shell.openPath(files.backups); return; }
    if (!file) { await files.list(); await shell.openPath(files.root); return; }
    shell.showItemInFolder((await files.resolve(file)).full);
  },
  async microphone() {
    return { allowed: process.platform === 'darwin' ? await systemPreferences.askForMediaAccess('microphone') : true };
  },
};

// ---------- window ----------
const SERVED = [
  'app/', 'node_modules/three/build/', 'node_modules/three/examples/jsm/',
  'node_modules/@huggingface/transformers/dist/', 'node_modules/onnxruntime-web/dist/',
];

function serve(request) {
  const { host, pathname } = new URL(request.url);
  const rel = path.posix.normalize(decodeURIComponent(pathname)).replace(/^\/+/, '') || 'app/index.html';
  if (host !== 'krampus' || !SERVED.some((dir) => rel.startsWith(dir))) return new Response('Not found', { status: 404 });
  return net.fetch(pathToFileURL(path.join(ROOT, rel)).toString());
}

function openWindow() {
  const win = (main = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600,
    title: 'Krampus', icon: ICON, backgroundColor: '#c9d9b8', autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(ROOT, 'src/preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false, // the office keeps working while you do something else
    },
  }));
  win.on('closed', () => { main = null; browser.closeAll(); }); // hidden windows would keep the app alive
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadURL(`${ORIGIN}/app/index.html`);
}

app.whenReady().then(async () => {
  if (!app.isPackaged) app.dock?.setIcon(ICON); // or npm start shows the Electron icon
  mkdirSync(app.getPath('userData'), { recursive: true });
  mkdirSync(at('claude code'), { recursive: true, mode: 0o700 }); // where programs work that are asked a single question
  config = { links: {}, main: 'claude', backup: '', effort: '', limit: {}, boss: 'Boss', speak: false, language: 'english', look: {}, auto: true, hiring: true, maxPeople: 30, maxTasks: 40, fromClaude: true, staffing: true, rules: {}, words: '', folders: [], projects: [], services: [], claudeServices: [], claudeRules: {}, ...readJSON('config.json', {}) };
  for (const s of config.services) Object.assign(s, s.command && { args: PRESETS.find((p) => p.id === s.preset)?.args ?? s.args }); // as this version starts it
  useOwnClaude();
  skills = new Skills(path.join(realpathSync(app.getPath('userData')), 'skills'), readJSON('skills.json', []), (index) => writeJSON('skills.json', index));
  const own = realpathSync(app.getPath('userData')); // rules and sign-ins live here, so agents never get in, except to read skills
  files = new Workspace(process.env.KRAMPUS_FOLDER ?? path.join(os.homedir(), 'Krampus'), () => [...config.folders, ...config.projects.map((p) => ({ path: p, write: true })), ...[skills.root, ...(config.fromClaude ? skills.places : [])].map((p) => ({ path: p, write: false, skill: true }))], (p) => inside(own, p) && !inside(skills.root, p), path.join(own, 'earlier versions'));
  services = new Connections({ list: () => config.services, store: storeOf, version: app.getVersion(), changed: tell });
  files.shrink = shrink;
  watch.changed = () => main?.webContents.send('event', { type: 'programs', count: programCount() });
  if (!CHECKING) skills.refresh().then(() => main?.webContents.send('event', { type: 'settings', settings: { claude: shownClaudes() } })).catch(() => {}); // the office does not wait for it
  browser = new Browser((p) => files.resolve(p).then(() => true));
  library = new Library(at('library'), readJSON('library.json', []), (index) => writeJSON('library.json', index));
  usage = new Usage(readJSON('usage.json', {}), (data) => writeJSON('usage.json', data));
  protocol.handle('app', serve);
  session.defaultSession.setPermissionRequestHandler((wc, permission, allow, details) => {
    const ours = details.requestingUrl.startsWith(`${ORIGIN}/`);
    allow(ours && (['notifications', 'clipboard-sanitized-write', 'pointerLock'].includes(permission) || (permission === 'media' && !details.mediaTypes?.includes('video'))));
  });
  for (const [name, fn] of Object.entries(handlers)) {
    ipcMain.handle(name, async (e, data) => {
      if (!e.senderFrame?.url.startsWith(`${ORIGIN}/`)) return { error: 'Refused.' };
      try { return (await fn(data ?? {}, e.sender)) ?? {}; } catch (err) { return { error: err.message }; }
    });
  }
  openWindow();
  if (CHECKING) return (await import('./check.js')).check({ page: main.webContents, files, browser });
  shellPath(); // asked early, so the first command does not wait for it
  for (const s of config.services) if (s.on) services.open(s.id);
  lookAtClaude().catch(() => {}); // the list from last time does until then
  app.on('activate', () => main ?? openWindow());
});
app.on('second-instance', () => {
  if (main?.isMinimized()) main.restore();
  main?.focus();
});
app.on('before-quit', () => { for (const job of jobs.values()) job.abort.abort(); browser?.closeAll(); services?.closeAll(); threads.closeAll(); endAll(); }); // or their programs would go on without us
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
