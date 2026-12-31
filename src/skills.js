// Skills: folders with a SKILL.md that teach agents how to do a kind of work (https://agentskills.io).
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { Workspace } from './workspace.js';

const MAX_FILES = 200;
const MAX_TOTAL = 10_000_000;

/** Reads the notes at the top of a SKILL.md. ponytail: simple "key: value" lines, not all of YAML. */
export function parse(text) {
  const parts = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/.exec(text);
  if (!parts) throw new Error('This SKILL.md does not start with a name and a description between two lines of ---.');
  const meta = {};
  let key;
  for (const line of parts[1].split(/\r?\n/)) {
    const top = /^([\w-]+):\s*(.*)$/.exec(line);
    if (top) { key = top[1]; meta[key] = top[2].replace(/^[>|][+-]?\s*$/, '').replace(/^(["'])(.*)\1\s*$/, '$2').trim(); } else if (key && /^\s+\S/.test(line)) meta[key] = `${meta[key]} ${line.trim()}`.trim();
  }
  const { name = '', description = '' } = meta;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) throw new Error('A skill needs a name in small letters, numbers and hyphens, such as weekly-report.');
  if (!description) throw new Error(`The skill ${name} has no description, so nobody would know when to use it.`);
  return { name, description: description.slice(0, 1024), body: parts[2] ?? '' };
}

async function github(url, type = 'json') {
  const res = await fetch(url, { headers: { accept: type === 'json' ? 'application/vnd.github+json' : '*/*', 'user-agent': 'krampus' } });
  if (res.status === 404) throw new Error('GitHub has nothing public at that address.');
  if (res.status === 403 || res.status === 429) throw new Error('GitHub is limiting requests from this computer. Try again in an hour.');
  if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
  return type === 'json' ? res.json() : Buffer.from(await res.arrayBuffer());
}
/** owner/repo, or a link to a repository, a folder in it or its SKILL.md. */
export function parseLink(link) {
  const m = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+)(?:\/(.*?))?)?\/?$/.exec(link.trim());
  if (!m) throw new Error('Paste a GitHub link, such as https://github.com/anthropics/skills.');
  const [, owner, repo, ref = 'HEAD', dir = ''] = m;
  return { owner, repo, ref: decodeURIComponent(ref), dir: decodeURIComponent(dir).replace(/\/?SKILL\.md$/i, '').replace(/\/$/, '') };
}

export class Skills {
  found = new Map(); // key -> a skill the boss is looking at but has not added

  constructor(root, index, saved) { Object.assign(this, { root, index, saved }); }
  folder(name) { return path.join(this.root, name); }
  get(name) { const s = this.index.find((x) => x.name === name); if (!s) throw new Error(`There is no skill called ${name}.`); return s; }

  /** Looks without installing. Every skill comes back with its text and files, so the boss can read it first. */
  async find(from) {
    const list = await (path.isAbsolute(from) ? this.onDisk(from) : this.onGitHub(from));
    if (!list.length) throw new Error('There is no SKILL.md there that works.');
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

  async onGitHub(link) {
    const { owner, repo, ref, dir } = parseLink(link);
    const at = `https://api.github.com/repos/${owner}/${repo}`;
    const { sha } = await github(`${at}/commits/${encodeURIComponent(ref)}`); // what you read is exactly what gets installed
    const { tree } = await github(`${at}/git/trees/${sha}?recursive=1`);
    const files = tree.filter((e) => e.type === 'blob' && (!dir || e.path.startsWith(`${dir}/`)));
    const raw = (p) => github(`https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${p.split('/').map(encodeURIComponent).join('/')}`, 'bytes');
    const roots = files.filter((e) => /(^|\/)SKILL\.md$/.test(e.path)).slice(0, 60).map((e) => e.path.replace(/SKILL\.md$/, ''));
    return (await Promise.all(roots.map(async (r) => {
      const mine = files.filter((e) => e.path.startsWith(r));
      const load = () => {
        if (mine.length > MAX_FILES || mine.reduce((n, e) => n + e.size, 0) > MAX_TOTAL) throw new Error('That skill is too big.');
        return Promise.all(mine.map(async (e) => [e.path.slice(r.length), await raw(e.path)]));
      };
      return this.offer((await raw(`${r}SKILL.md`)).toString('utf8'), mine.map((e) => e.path.slice(r.length)), `https://github.com/${owner}/${repo}/tree/${sha}/${r}`.replace(/\/$/, ''), load);
    }))).filter(Boolean);
  }

  /** Installs something find() showed. */
  async add(key) {
    const s = this.found.get(Number(key));
    if (!s) throw new Error('Look for the skill again first.');
    const files = await s.load();
    if (files.length > MAX_FILES || files.reduce((n, [, b]) => n + b.length, 0) > MAX_TOTAL) throw new Error('That skill is too big.');
    await this.put(s, files);
  }
  async write({ name, description, text }) {
    const page = `---\nname: ${name.trim()}\ndescription: ${description.trim().replace(/\s+/g, ' ')}\n---\n\n${text.trim()}\n`;
    await this.put({ ...parse(page), source: 'Written here' }, [['SKILL.md', Buffer.from(page)]]);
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
