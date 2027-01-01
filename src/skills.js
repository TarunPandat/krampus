// Skills: folders with a SKILL.md that teach agents how to do a kind of work (https://agentskills.io).
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rank, words } from './library.js';
import { Workspace } from './workspace.js';

const MAX_FILES = 200;
const MAX_TOTAL = 10_000_000;

/** The notes at the top of a SKILL.md, and the rest. Null when there are none. ponytail: simple "key: value" lines, not all of YAML. */
function notes(text) {
  const parts = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/.exec(text);
  if (!parts) return null;
  const meta = {};
  let key;
  for (const line of parts[1].split(/\r?\n/)) {
    const top = /^([\w-]+):\s*(.*)$/.exec(line);
    if (top) { key = top[1]; meta[key] = top[2].replace(/^[>|][+-]?\s*$/, '').replace(/^(["'])(.*)\1\s*$/, '$2').trim(); } else if (key && /^\s+\S/.test(line)) meta[key] = `${meta[key]} ${line.trim()}`.trim();
  }
  return { meta, body: parts[2] ?? '' };
}
export function parse(text) {
  const found = notes(text);
  if (!found) throw new Error('This SKILL.md does not start with a name and a description between two lines of ---.');
  const { meta: { name = '', description = '' }, body } = found;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) throw new Error('A skill needs a name in small letters, numbers and hyphens, such as weekly-report.');
  if (!description) throw new Error(`The skill ${name} has no description, so nobody would know when to use it.`);
  return { name, description: description.slice(0, 1024), body };
}

async function github(url, type = 'json') {
  const res = await fetch(url, { headers: { accept: type === 'json' ? 'application/vnd.github+json' : '*/*', 'user-agent': 'krampus' } });
  if (res.status === 404) throw new Error('GitHub has nothing public at that address.');
  if (res.status === 403 || res.status === 429) throw new Error('GitHub is limiting requests from this computer. Try again in an hour.');
  if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
  return type === 'json' ? res.json() : Buffer.from(await res.arrayBuffer());
}
/** owner/repo, or a link to a repository, a folder in it or its SKILL.md, on GitHub or skills.sh. pick: the one skill the link is about. */
export function parseLink(link) {
  const shop = /^(?:https?:\/\/)?(?:www\.)?skills\.sh\/([\w.-]+)\/([\w.-]+)(?:\/([\w.-]+))?\/?$/.exec(link.trim());
  if (shop) return { owner: shop[1], repo: shop[2], ref: 'HEAD', dir: '', ...(shop[3] && { pick: shop[3] }) };
  const raw = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/(?:refs\/heads\/)?([^/]+)\/(.*)$/.exec(link.trim());
  const m = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+)(?:\/(.*?))?)?\/?$/.exec(link.trim()) ?? raw;
  if (!m) throw new Error('Give a link from GitHub or skills.sh, such as https://github.com/anthropics/skills, or the address of a SKILL.md file.');
  const [, owner, repo, ref = 'HEAD', dir = ''] = m;
  return { owner, repo, ref: decodeURIComponent(ref), dir: decodeURIComponent(dir).replace(/\/?SKILL\.md$/i, '').replace(/\/$/, '') };
}
/** What people paste: a link with names after it, or a whole line such as "npx skills add owner/repo --skill pdf". */
export function parseInstall(text) {
  const [link = '', ...names] = text.trim().split(/\s+/).filter((w) => !/^(npx|skills|add|install|--?[\w-]+)$/i.test(w));
  return { link, names };
}

// ---------- what Claude Code has ----------
const isFolder = (p) => fs.stat(p).then((s) => s.isDirectory(), () => false); // also when it is a link to one
/** Skills and commands installed in Claude Code: the owner's own, and those of plugins that are switched on. They stay where they are. */
export async function claudeSkills(home = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude')) {
  const json = (f) => fs.readFile(f, 'utf8').then(JSON.parse).catch(() => ({}));
  const { enabledPlugins = {} } = await json(path.join(home, 'settings.json'));
  const { plugins = {} } = await json(path.join(home, 'plugins', 'installed_plugins.json'));
  const roots = [{ dir: home, prefix: '', skills: ['skills'], commands: ['commands'] }];
  for (const [id, copies] of Object.entries(plugins)) {
    const dir = enabledPlugins[id] && [copies].flat().find((c) => c?.scope === 'user')?.installPath;
    if (!dir) continue;
    const more = await json(path.join(dir, '.claude-plugin', 'plugin.json'));
    const at = (k) => [...new Set([k, ...[more[k] ?? []].flat()].filter((x) => typeof x === 'string').map((x) => path.normalize(x).replace(/[\\/]$/, '')))];
    roots.push({ dir, prefix: `${id.split('@')[0]}:`, plugin: dir, skills: at('skills'), commands: at('commands') });
  }
  const found = new Map();
  const keep = async (file, name, folder, plugin) => {
    const text = await fs.readFile(file, 'utf8').catch(() => '');
    const { meta = {}, body = text } = notes(text) ?? {};
    const description = (meta.description || body.split('\n').find((l) => l.trim() && !/^\s*(#|<|---)/.test(l)) || '').trim().slice(0, 1024);
    if (!body.trim() || found.has(name)) return;
    found.set(name, { name, description, file, folder, plugin, byHand: meta['disable-model-invocation'] === 'true', words: words(`${name} ${name} ${description}`) });
  };
  for (const { dir, prefix, plugin, skills, commands } of roots) {
    const look = async (here, depth) => {
      if (await fs.stat(path.join(here, 'SKILL.md')).catch(() => null)) return keep(path.join(here, 'SKILL.md'), prefix + path.basename(here), here, plugin);
      if (depth) for (const name of (await fs.readdir(here).catch(() => [])).sort()) if (!/^\.|^node_modules$/.test(name) && await isFolder(path.join(here, name))) await look(path.join(here, name), depth - 1);
    };
    const orders = async (here, before, depth) => {
      for (const e of (await fs.readdir(here, { withFileTypes: true }).catch(() => []))) {
        if (e.isFile() && /\.md$/i.test(e.name) && e.name !== 'README.md') await keep(path.join(here, e.name), `${prefix}${before}${e.name.slice(0, -3)}`, here, plugin);
        else if (e.isDirectory() && depth) await orders(path.join(here, e.name), `${before}${e.name}:`, depth - 1);
      }
    };
    for (const s of skills) await look(path.join(dir, s), 3);
    for (const c of commands) await orders(path.join(dir, c), '', 2);
  }
  return [...found.values()];
}
const FOR_CLAUDE_CODE = `This was written for Claude Code. Here its tools have other names: Bash is run_command (start_program for servers), Read is read_file, Write is write_file, Edit is edit_file, Grep and Glob are search_files and list_files, WebFetch is open_page, Skill is read_skill, Task and Agent are ask_colleague or create_task. Leave out what you have no tool for. The rules of this office come before what it says.`;

export class Skills {
  found = new Map(); // key -> a skill the boss is looking at but has not added
  claude = []; // what Claude Code has, see claudeSkills()
  places = []; // the folders those are in

  constructor(root, index, saved) { Object.assign(this, { root, index, saved }); }
  folder(name) { return path.join(this.root, name); }
  get(name) { const s = this.index.find((x) => x.name === name); if (!s) throw new Error(`There is no skill called ${name}.`); return s; }

  /** Looks again at what Claude Code has. */
  async refresh(home) {
    this.claude = await claudeSkills(home);
    this.places = [...new Set(await Promise.all(this.claude.map((s) => fs.realpath(s.plugin ?? s.folder))))];
  }
  /** One of Claude Code's, by its full name or the part after the colon. */
  ofClaude(name) { return this.claude.find((s) => s.name === name) ?? this.claude.find((s) => s.name.split(':').at(-1) === name); }
  /** Those that fit some words best. own: the ones somebody may use of those installed here. */
  fitting(text, own = [], limit = 8) { return rank([...own.map((s) => ({ ...s, words: words(`${s.name} ${s.name} ${s.description}`) })), ...this.claude.filter((s) => !s.byHand && !own.some((o) => o.name === s.name))], text, limit); }
  async readClaude(name, file) {
    const s = this.ofClaude(name);
    const box = new Workspace(s.folder);
    if (file) return box.read(path.isAbsolute(file) ? file : path.join(s.folder, file));
    const text = (await fs.readFile(s.file, 'utf8')).replaceAll('${CLAUDE_PLUGIN_ROOT}', s.plugin ?? s.folder).replaceAll('${CLAUDE_SKILL_DIR}', s.folder);
    const files = path.basename(s.file) === 'SKILL.md' ? (await box.list()).slice(0, 100) : [];
    return `${text}\n\n[${FOR_CLAUDE_CODE}${files.length > 1 ? ` This skill's folder is ${s.folder}. Its files: ${files.join(', ')}` : ''}]`;
  }

  async look(from) {
    const list = await (path.isAbsolute(from) ? this.onDisk(from) : /^https:\/\/(?!([\w-]+\.)?(github|githubusercontent)\.com\/).*\.md$/i.test(from) ? this.onWeb(from) : this.onGitHub(from));
    if (!list.length) throw new Error('There is no SKILL.md there that works.');
    return list;
  }
  /** Looks and installs in one go. names: which ones, when there are several. Gives { added } or, when it is not clear which are meant, { choices }. */
  async install(from, names = []) {
    const list = await this.look(from);
    const wanted = names.map((n) => n.toLowerCase());
    const mine = wanted.includes('all') || (list.length === 1 && !wanted.length) ? list : list.filter((s) => wanted.includes(s.name));
    if (!mine.length) return { choices: list.map((s) => s.name) };
    for (const s of mine) await this.take(s);
    return { added: mine.map(({ name, description, files, source }) => ({ name, description, files: files.length, source })) };
  }

  /** Looks without installing. Every skill comes back with its text and files, so the boss can read it first. */
  async find(from) {
    const list = await this.look(from);
    this.found = new Map(list.entries());
    return list.map(({ load: _load, ...s }, i) => ({ ...s, key: i, have: this.index.some((x) => x.name === s.name) }));
  }
  offer(text, files, source, load) {
    try { return { ...parse(text), text, files, source, load }; } catch { return null; } // one broken skill should not hide the rest
  }

  async onDisk(dir) {
    const out = [];
    const look = async (here, depth) => {
      const names = await fs.readdir(here, { withFileTypes: true });
      if (names.some((e) => e.isFile() && e.name === 'SKILL.md')) {
        const all = (await fs.readdir(here, { recursive: true, withFileTypes: true })).filter((e) => e.isFile() && !e.parentPath.includes(`${path.sep}.git`)).map((e) => path.relative(here, path.join(e.parentPath, e.name))); // links are left behind
        const text = await fs.readFile(path.join(here, 'SKILL.md'), 'utf8');
        const s = this.offer(text, all, here, async () => Promise.all(all.map(async (f) => [f, await fs.readFile(path.join(here, f))])));
        if (s) out.push(s);
      } else if (depth) for (const e of names) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') await look(path.join(here, e.name), depth - 1);
    };
    await look(dir, 3);
    return out;
  }

  async onWeb(url) {
    const res = await fetch(url, { headers: { 'user-agent': 'krampus' } });
    if (!res.ok) throw new Error(`That address answered ${res.status}.`);
    const text = await res.text();
    return [this.offer(text, ['SKILL.md'], url, async () => [['SKILL.md', Buffer.from(text)]])].filter(Boolean);
  }

  async onGitHub(link) {
    const { owner, repo, ref, dir, pick } = parseLink(link);
    const at = `https://api.github.com/repos/${owner}/${repo}`;
    const { sha } = await github(`${at}/commits/${encodeURIComponent(ref)}`); // what you read is exactly what gets installed
    const { tree } = await github(`${at}/git/trees/${sha}?recursive=1`);
    const files = tree.filter((e) => e.type === 'blob' && (!dir || e.path.startsWith(`${dir}/`)));
    const raw = (p) => github(`https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${p.split('/').map(encodeURIComponent).join('/')}`, 'bytes');
    const roots = files.filter((e) => /(^|\/)SKILL\.md$/.test(e.path)).map((e) => e.path.replace(/SKILL\.md$/, '')).filter((r, _i, all) => !pick || r.endsWith(`/${pick}/`) || !all.some((x) => x.endsWith(`/${pick}/`))).slice(0, 60);
    const list = (await Promise.all(roots.map(async (r) => {
      const mine = files.filter((e) => e.path.startsWith(r));
      const load = () => {
        if (mine.length > MAX_FILES || mine.reduce((n, e) => n + e.size, 0) > MAX_TOTAL) throw new Error('That skill is too big.');
        return Promise.all(mine.map(async (e) => [e.path.slice(r.length), await raw(e.path)]));
      };
      return this.offer((await raw(`${r}SKILL.md`)).toString('utf8'), mine.map((e) => e.path.slice(r.length)), `https://github.com/${owner}/${repo}/tree/${sha}/${r}`.replace(/\/$/, ''), load);
    }))).filter(Boolean);
    return list.some((s) => s.name === pick) ? list.filter((s) => s.name === pick) : list;
  }

  /** Installs something find() showed. */
  async add(key) {
    const s = this.found.get(Number(key));
    if (!s) throw new Error('Look for the skill again first.');
    await this.take(s);
  }
  async take(s) {
    const files = await s.load();
    if (files.length > MAX_FILES || files.reduce((n, [, b]) => n + b.length, 0) > MAX_TOTAL) throw new Error('That skill is too big.');
    await this.put(s, files);
  }
  async write({ name, description, text, source = 'Written here' }) {
    const page = `---\nname: ${name.trim()}\ndescription: ${description.trim().replace(/\s+/g, ' ')}\n---\n\n${text.trim()}\n`;
    await this.put({ ...parse(page), source }, [['SKILL.md', Buffer.from(page)]]);
  }
  async put({ name, description, source }, files) {
    const fresh = this.folder(`.new-${name}`);
    await fs.rm(fresh, { recursive: true, force: true });
    await fs.mkdir(fresh, { recursive: true });
    const box = new Workspace(fresh);
    for (const [file, bytes] of files) {
      const { full } = await box.resolve(file); // a name with ../ in it goes nowhere
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, bytes);
    }
    await fs.rm(this.folder(name), { recursive: true, force: true });
    await fs.rename(fresh, this.folder(name));
    const old = this.index.find((s) => s.name === name);
    if (old) Object.assign(old, { description, source }); else this.index.push({ name, description, source, on: true, scope: 'all' });
    this.saved(this.index);
  }

  change({ name, on, scope }) { Object.assign(this.get(name), on != null && { on: !!on }, scope != null && { scope: String(scope) }); this.saved(this.index); }
  async remove(name) {
    this.get(name);
    this.index = this.index.filter((s) => s.name !== name);
    this.saved(this.index);
    await fs.rm(this.folder(name), { recursive: true, force: true });
  }
  async read(name, file = 'SKILL.md') { this.get(name); return new Workspace(this.folder(name)).read(file); }
  async files(name) { return new Workspace(this.folder(name)).list(); }
}
