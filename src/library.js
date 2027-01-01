// What the boss teaches the team: policies, documents, pictures and recordings.
// Every file becomes plain text once, and agents are handed the parts that matter for the job.
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const MAX_FILE = 60_000_000;
const MAX_TEXT = 4_000_000;
const PASSAGE = 900; // characters
const POLICY_ROOM = 40_000; // characters of policy that go along with every job

// ---------- reading files ----------
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (all, e) => {
  if (e[0] !== '#') return entities[e.toLowerCase()] ?? all;
  const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
});
const strip = (html) => decode(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<(\/p|\/div|\/li|\/h\d|\/tr|br)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ');

/** Word, PowerPoint and Excel files are zip archives. Reads the wanted entries. */
function unzip(buf, wanted) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('That file is damaged.');
  const out = new Map();
  let at = buf.readUInt32LE(end + 16);
  let budget = 100_000_000; // a small archive can unpack into something enormous
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('That file is damaged.');
    const [method, packed, nameLen, extraLen, noteLen, start] = [buf.readUInt16LE(at + 10), buf.readUInt32LE(at + 20), buf.readUInt16LE(at + 28), buf.readUInt16LE(at + 30), buf.readUInt16LE(at + 32), buf.readUInt32LE(at + 42)];
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    if (wanted.test(name)) {
      const from = start + 30 + buf.readUInt16LE(start + 26) + buf.readUInt16LE(start + 28);
      const raw = buf.subarray(from, from + packed);
      const data = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: budget });
      budget -= data.length;
      if (budget <= 0) throw new Error('That file is too big to read.');
      out.set(name, data.toString('utf8'));
    }
    at += 46 + nameLen + extraLen + noteLen;
  }
  return out;
}
const inOrder = (files, re) => [...files].filter(([n]) => re.test(n)).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })).map(([, x]) => x);
const runs = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => decode(m[1])).join('');

const office = {
  docx: (b) => inOrder(unzip(b, /^word\/(document|footnotes)\.xml$/), /./).flatMap((x) => x.split(/<\/w:p>/)).map((p) => runs(p.replace(/<w:tab\/>/g, '<w:t>\t</w:t>'), 'w:t')).join('\n'),
  pptx: (b) => inOrder(unzip(b, /^ppt\/slides\/slide\d+\.xml$/), /./).map((x, i) => `Slide ${i + 1}\n${x.split(/<\/a:p>/).map((p) => runs(p, 'a:t')).filter(Boolean).join('\n')}`).join('\n\n'),
  xlsx: (b) => {
    const files = unzip(b, /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/);
    const shared = (files.get('xl/sharedStrings.xml') ?? '').split('</si>').map((s) => runs(s, 't'));
    return inOrder(files, /sheet\d+\.xml$/).map((x, i) => `Sheet ${i + 1}\n${x.split('</row>').map((row) =>
      [...row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, attrs, cell = '']) => {
        const v = cell.match(/<v>([^<]*)<\/v>/)?.[1];
        return /t="s"/.test(attrs) ? shared[v] ?? '' : v != null ? decode(v) : runs(cell, 't');
      }).join('\t')).filter((r) => r.trim()).join('\n')}`).join('\n\n');
  },
};

const PICTURE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const PLAIN = /^(txt|md|markdown|csv|tsv|json|ya?ml|xml|log|js|ts|py|java|c|cpp|cs|go|rs|rb|php|sql|css|srt|vtt|ini|toml|sh)$/;

/** Plain text of a file. ask(question, file) lets an AI read what code cannot: pictures and scans. */
export async function read(name, bytes, ask) {
  const ext = path.extname(name).slice(1).toLowerCase();
  if (office[ext]) return office[ext](bytes);
  if (/^html?$/.test(ext)) return strip(bytes.toString('utf8'));
  if (PICTURE[ext]) return ask('Write down everything in this picture that a colleague may need later: all text exactly as written, then a clear description of what it shows.', { name, media: PICTURE[ext], data: bytes.toString('base64') });
  if (ext === 'pdf') {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const { totalPages, text } = await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: false });
    const all = text.map((t, i) => (t.trim() ? `Page ${i + 1}\n${t}` : '')).filter(Boolean).join('\n\n');
    if (all.length > totalPages * 40) return all;
    return ask('This is a scanned document. Write out all of its text, page by page.', { name, media: 'application/pdf', data: bytes.toString('base64') });
  }
  if (PLAIN.test(ext)) return bytes.toString('utf8');
  if (!ext || !bytes.subarray(0, 4000).includes(0)) return bytes.toString('utf8');
  throw new Error(`Krampus cannot read .${ext} files. Try PDF, Word, Excel, PowerPoint, text, pictures, audio or video.`);
}

// ---------- finding the right part ----------
export const words = (s) => (s.toLowerCase().normalize('NFKC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).map((w) => (/^[a-z]{4,}$/.test(w) ? w.replace(/(ies|es|s|ing|ed)$/, (e) => (e === 'ies' ? 'y' : '')) : w)).filter((w) => w.length > 1 || /\p{N}|[^\x00-\x7f]/u.test(w));
const COMMON = new Set('the and for are was with that this from have has you your our can what when who how why will not any all may must per its about into they them their there here please tell need want make give'.split(' '));

/** The parts that fit a question best (BM25), the best first. Each part brings its own words. */
// ponytail: word matching, no embeddings. Swap in a local embedding model if people ask in other words than the documents use.
export function rank(parts, query, limit) {
  const wanted = [...new Set(words(query))].filter((w) => !COMMON.has(w));
  if (!parts.length || !wanted.length) return [];
  const mean = parts.reduce((n, p) => n + p.words.length, 0) / parts.length;
  const score = new Map();
  for (const w of wanted) {
    const hits = parts.map((p) => [p, p.words.reduce((n, x) => n + (x === w), 0)]).filter(([, n]) => n);
    const rare = Math.log(1 + (parts.length - hits.length + 0.5) / (hits.length + 0.5));
    for (const [p, n] of hits) score.set(p, (score.get(p) ?? 0) + (rare * n * 2.2) / (n + 1.2 * (0.25 + (0.75 * p.words.length) / mean)));
  }
  return [...score].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([p]) => p);
}

function passages(text) {
  const out = [];
  let now = '';
  const push = () => { if (now.trim()) out.push(now.trim()); now = ''; };
  for (const part of text.split(/\n\s*\n|\n(?=#|Page \d|Slide \d|Sheet \d)/)) {
    if (now.length + part.length > PASSAGE) push();
    if (part.length > PASSAGE * 1.5) for (let i = 0; i < part.length; i += PASSAGE) out.push(part.slice(Math.max(0, i - 80), i + PASSAGE));
    else now += `${part}\n\n`;
  }
  push();
  return out;
}

export class Library {
  /** root: folder for the files. index: the saved list. save(index) keeps it. */
  constructor(root, index, save) { Object.assign(this, { root, index, save, cache: new Map() }); }

  file(id) { return path.join(this.root, `${id}.txt`); }

  /** text is given for recordings, which are written down before they get here. */
  async add({ name, bytes, text, policy = false, scope = 'all' }, ask) {
    const data = Buffer.from(bytes ?? '');
    if (data.length > MAX_FILE) throw new Error('That file is over 60 MB.');
    name = path.basename(String(name)).slice(0, 120) || 'Untitled';
    const all = (text ?? (await read(name, data, ask))).replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
    if (!all) throw new Error(`There is no text to learn from in ${name}.`);
    const doc = { id: randomUUID(), name, policy: !!policy, scope: String(scope), chars: Math.min(all.length, MAX_TEXT), at: Date.now() };
    await fs.mkdir(this.root, { recursive: true });
    await fs.writeFile(this.file(doc.id), all.slice(0, MAX_TEXT));
    this.index.push(doc);
    this.save(this.index);
    return doc;
  }

  async change({ id, policy, scope, name }) {
    const doc = this.index.find((d) => d.id === id);
    if (!doc) return;
    Object.assign(doc, policy != null && { policy: !!policy }, scope != null && { scope: String(scope) }, name && { name: String(name).slice(0, 120) });
    this.save(this.index);
  }

  async remove(id) {
    if (!this.index.some((d) => d.id === id)) return;
    this.index = this.index.filter((d) => d.id !== id);
    this.cache.delete(id);
    this.save(this.index);
    await fs.rm(this.file(id), { force: true });
  }

  async text(id) {
    if (!this.index.some((d) => d.id === id)) throw new Error('That document is not in the library.');
    return fs.readFile(this.file(id), 'utf8');
  }

  /** Documents this person may use: everyone's, their department's and their own. */
  for({ name, dept }) { return this.index.filter((d) => d.scope === 'all' || d.scope === `dept:${dept}` || d.scope === `person:${name}`); }

  async parts(doc) {
    if (!this.cache.has(doc.id)) this.cache.set(doc.id, passages(await this.text(doc.id)).map((text) => ({ doc, text, words: words(`${doc.name} ${text}`) })));
    return this.cache.get(doc.id);
  }

  /** The passages that fit a question best. */
  async search(query, me, limit = 6, docs = this.for(me)) {
    return rank((await Promise.all(docs.map((d) => this.parts(d)))).flat(), query, limit).map((p) => ({ name: p.doc.name, text: p.text }));
  }

  /** What someone should have in mind for a job: policies in full while they fit, plus the best passages. */
  async brief(query, me) {
    const docs = this.for(me);
    const rules = docs.filter((d) => d.policy);
    const whole = rules.reduce((n, d) => n + d.chars, 0) <= POLICY_ROOM;
    return {
      titles: docs.map((d) => d.name),
      policies: whole ? await Promise.all(rules.map(async (d) => ({ name: d.name, text: await this.text(d.id) }))) : await this.search(query, me, 14, rules),
      passages: await this.search(query, me, 5, docs.filter((d) => !d.policy)),
    };
  }
}
