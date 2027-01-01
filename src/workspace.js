// The parts of the disk agents can touch: their own folder, and folders the boss shared with them.
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { read as textOf } from './library.js';
import { SECRET } from './rules.js';

const MAX_BYTES = 2_000_000;
const MAX_LINES = 2000;
const MAX_DOCUMENT = 60_000_000; // Word, Excel, PowerPoint and PDF files
const DOCUMENT = /\.(pdf|docx|xlsx|pptx|odt|ods|odp)$/i;
const PICTURES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const HEAVY = new Set(['node_modules', '.git', '.hg', '.svn', '.venv', 'venv', '__pycache__', '.next', '.cache', 'target', '.DS_Store']);
const tidy = (p) => p.split(path.sep).join('/');
export const inside = (root, p) => { const rel = path.relative(root, p); return !rel || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
/** Follows links on the deepest part that already exists, so a symlink cannot lead outside. */
async function real(target) {
  let existing = target;
  while (!(await fs.lstat(existing).catch(() => null)) && existing !== path.dirname(existing)) existing = path.dirname(existing);
  return path.join(await fs.realpath(existing).catch(() => '/'), path.relative(existing, target));
}

export class Workspace {
  /** Makes a picture small enough for an AI: { media, data } or null to leave it as it is. main.js knows how. */
  shrink = () => null;

  /**
   * places() gives what the boss shared: [{ path, write }]. closed(path) is true for places that are never open, such as this app's own data.
   * backups is a folder for the earlier versions of the boss's files.
   */
  constructor(root, places = () => [], closed = () => false, backups = null) { Object.assign(this, { root, places, closed, backups }); }

  /** Turns a name chosen by a model into a real path, or throws if agents may not go there. Plain names are in their own folder. */
  async resolve(name, { write = false, folder = false } = {}) {
    await fs.mkdir(this.root, { recursive: true });
    const root = await fs.realpath(this.root);
    const typed = String(name).replace(/^~(?=[/\\]|$)/, os.homedir());
    const full = await real(path.resolve(root, typed));
    let place = null;
    if (inside(root, full)) place = { path: root, write: true, own: true };
    else {
      for (const p of this.places()) {
        const at = await fs.realpath(p.path).catch(() => null);
        if (at && inside(at, full) && (!place || at.length > place.path.length)) place = { ...p, path: at }; // the closest one decides
      }
    }
    if (!place || (!folder && full === place.path)) throw new Error('That path is outside the folders you may use. The boss can share a folder under Settings, Tools.');
    if (this.closed(full)) throw new Error('That folder is closed to agents.');
    if (SECRET.test(tidy(full))) throw new Error('That may hold passwords or keys, so agents cannot open it.');
    if (write && !place.write) throw new Error('The boss shared that folder for reading only.');
    return { full, place, rel: place.own ? tidy(path.relative(root, full)) : tidy(full) };
  }

  exists(full) { return fs.stat(full).then((s) => s.isFile(), () => false); }

  async write(name, content) {
    if (Buffer.byteLength(content) > MAX_BYTES) throw new Error('That file is too big.');
    const { full, rel, place } = await this.resolve(name, { write: true });
    if (this.backups && !place.own && (await this.exists(full))) {
      await fs.mkdir(this.backups, { recursive: true });
      await fs.copyFile(full, path.join(this.backups, `${new Date().toISOString().replace(/[:.]/g, '-')} ${path.basename(full)}`));
    }
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content);
    return rel;
  }

  /** Keeps a file the boss gave, next to others with the same name. Returns its path. */
  async keep(folder, name, bytes) {
    const clean = path.basename(name.replaceAll('\\', '/')).replace(/[^\p{L}\p{N} ._()-]/gu, '_').replace(/^\.+/, '').slice(-120) || 'file';
    const { name: stem, ext } = path.parse(clean);
    for (let n = 1; ; n++) {
      const { full, rel } = await this.resolve(path.join(folder, n > 1 ? `${stem} ${n}${ext}` : clean), { write: true });
      await fs.mkdir(path.dirname(full), { recursive: true });
      try { await fs.writeFile(full, bytes, { flag: 'wx' }); return rel; } catch (err) { if (err.code !== 'EEXIST') throw err; }
    }
  }

  /** Text, or { text, images } for a picture. */
  async read(name, from = 1, lines = MAX_LINES) {
    const { full } = await this.resolve(name);
    const { size } = await fs.stat(full);
    const media = PICTURES[path.extname(full).toLowerCase()];
    const document = DOCUMENT.test(full);
    if (size > (media || document ? MAX_DOCUMENT : MAX_BYTES)) throw new Error('That file is too big to read.');
    const data = await fs.readFile(full);
    if (media) {
      const small = this.shrink(data);
      if (!small && size > 5_000_000) throw new Error('That picture is too big to look at.');
      return { text: `The picture ${name}`, images: [small ?? { media, data: data.toString('base64') }] };
    }
    if (!document && data.subarray(0, 8000).includes(0)) throw new Error('That is not a text file.');
    const text = document ? await textOf(full, data, () => { throw new Error('That is a scan without any text in it.'); }) : data.toString('utf8');
    const all = text.split('\n');
    if (from <= 1 && all.length <= lines) return all.join('\n');
    return `${all.slice(from - 1, from - 1 + lines).join('\n')}\n[Lines ${from} to ${Math.min(all.length, from - 1 + lines)} of ${all.length}]`;
  }

  /** What a file would become. Nothing is saved yet, so the boss can look first. */
  async edited(name, before, after, every) {
    const { full } = await this.resolve(name, { write: true });
    if ((await fs.stat(full)).size > MAX_BYTES) throw new Error('That file is too big to edit.');
    const text = await fs.readFile(full, 'utf8');
    const found = before ? text.split(before).length - 1 : 0;
    if (!found) throw new Error('old_text is not in the file. Read it again and copy the text exactly.');
    if (found > 1 && !every) throw new Error(`old_text appears ${found} times. Include more of the lines around it, or set replace_all.`);
    return text.split(before).join(after);
  }

  // ponytail: walks folders in plain JavaScript and stops at 20,000 entries. Call ripgrep if huge projects feel slow.
  async *walk(dir) {
    const queue = [dir];
    let seen = 0;
    while (queue.length) {
      const here = queue.shift();
      for (const e of await fs.readdir(here, { withFileTypes: true }).catch(() => [])) {
        const full = path.join(here, e.name);
        if (++seen > 20_000) return;
        if (HEAVY.has(e.name) || SECRET.test(tidy(full)) || this.closed(full)) continue;
        if (e.isDirectory()) queue.push(full);
        else if (e.isFile()) yield full;
      }
    }
  }

  async list(name = '.') {
    const { full, place } = await this.resolve(name, { folder: true });
    const out = [];
    for await (const f of this.walk(full)) {
      out.push(place.own ? tidy(path.relative(place.path, f)) : tidy(f));
      if (out.length >= 500) break;
    }
    return out.sort();
  }

  /** Lines that match a regular expression, as "file:line: text". */
  async search(pattern, name = '.') {
    let re;
    try { re = new RegExp(pattern, 'i'); } catch { throw new Error('That is not a valid regular expression.'); }
    const { full, place } = await this.resolve(name, { folder: true });
    const out = [];
    const until = Date.now() + 15_000; // a careless pattern must not hang the office
    for await (const f of (await fs.stat(full)).isFile() ? [full] : this.walk(full)) {
      if ((await fs.stat(f)).size > MAX_BYTES) continue;
      const data = await fs.readFile(f).catch(() => null);
      if (!data || data.subarray(0, 8000).includes(0)) continue;
      const shown = place.own ? tidy(path.relative(place.path, f)) : tidy(f);
      for (const [i, line] of data.toString('utf8').split('\n').entries()) {
        if (line.length < 5000 && re.test(line)) out.push(`${shown}:${i + 1}: ${line.trim().slice(0, 300)}`);
        if (out.length >= 200) return out;
      }
      if (Date.now() > until) break;
    }
    return out;
  }
}
