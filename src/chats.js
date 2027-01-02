// Finds the projects and chats that Claude Code keeps on this computer, so that they can go on here. Nothing is ever written there.
import { open, readFile, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { doing } from './claudecode.js';
import { bare } from './threads.js';

const START = 96_000; // bytes read from a chat to name it. Some are hundreds of megabytes long
const END = 160_000;
const PAST = 4_000_000; // read from the end when it is opened
const MOST = 300;
const ID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const home = () => process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');

async function part(file, from, length) {
  const h = await open(file);
  try {
    const { buffer, bytesRead } = await h.read(Buffer.alloc(length), 0, length, from);
    return buffer.toString('utf8', 0, bytesRead).split('\n').slice(from ? 1 : 0); // the first line may be cut in half
  } finally { await h.close(); }
}
const entries = (lines) => lines.flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });

/** What the boss typed, or '' for everything else that is kept as a message of theirs. */
function typed(e) {
  if (e.type !== 'user' || e.isMeta || e.isSidechain || e.isCompactSummary || !e.message) return '';
  const { content } = e.message;
  const text = typeof content === 'string' ? content : content.filter((b) => b.type === 'text').map((b) => b.text).join('\n\n');
  const command = /<command-name>(\/[^<]+)<\/command-name>/.exec(text);
  if (command) return `${command[1]} ${/<command-args>([^<]*)</.exec(text)?.[1] ?? ''}`.trim();
  return /^\s*(<[a-z][\w-]*[\s>]|\[Request interrupted)/.test(text) ? '' : bare(text);
}

const known = new Map(); // file -> { at, chat }, since most never change again
async function look(file, slug) {
  const { mtimeMs: at, size } = await stat(file);
  if (known.get(file)?.at === at) return known.get(file).chat;
  const first = entries(await part(file, 0, Math.min(size, START)));
  const last = size > START ? entries(await part(file, Math.max(START, size - END), Math.min(size - START, END))) : first;
  const all = [...first, ...last];
  const places = all.map((e) => e.cwd).filter(Boolean);
  const named = last.findLast((e) => e.customTitle)?.customTitle ?? all.findLast((e) => e.aiTitle)?.aiTitle ?? all.findLast((e) => e.type === 'summary')?.summary;
  const words = named ?? first.map(typed).find(Boolean) ?? all.findLast((e) => e.lastPrompt)?.lastPrompt;
  const chat = places.length && words ? { id: path.basename(file, '.jsonl'), folder: places.find((p) => p.replace(/[^a-zA-Z0-9]/g, '-') === slug) ?? places[0], title: words.trim().replace(/\s+/g, ' ').slice(0, 120), at } : null;
  known.set(file, { at, chat });
  return chat;
}

/** The newest first: [{ id, folder, title, at, trusted }]. */
export async function claudesChats() {
  const root = path.join(home(), 'projects');
  const slugs = await readdir(root).catch(() => []);
  const files = (await Promise.all(slugs.map(async (slug) => {
    const names = (await readdir(path.join(root, slug)).catch(() => [])).filter((n) => n.endsWith('.jsonl') && ID.test(n.slice(0, -6)));
    const all = await Promise.all(names.map(async (n) => ({ slug, file: path.join(root, slug, n), at: (await stat(path.join(root, slug, n)).catch(() => null))?.mtimeMs ?? 0 })));
    return all.sort((a, b) => b.at - a.at).map((f, i) => ({ ...f, newest: !i }));
  }))).flat().sort((a, b) => b.at - a.at).filter((f, i) => f.at && (i < MOST || f.newest));
  const chats = [];
  for (let i = 0; i < files.length; i += 24) chats.push(...await Promise.all(files.slice(i, i + 24).map((f) => look(f.file, f.slug).catch(() => null))));
  const settings = await readFile(process.env.CLAUDE_CONFIG_DIR ? path.join(home(), '.claude.json') : path.join(os.homedir(), '.claude.json'), 'utf8').then(JSON.parse).catch(() => ({}));
  const there = new Map();
  const out = [];
  for (const c of chats.filter(Boolean)) {
    if (!there.has(c.folder)) there.set(c.folder, await stat(c.folder).then((s) => s.isDirectory(), () => false));
    if (there.get(c.folder)) out.push({ ...c, trusted: !!settings.projects?.[c.folder]?.hasTrustDialogAccepted });
  }
  return out;
}

/** What was said in one of them, as lines for a chat here: [{ who, text, used }]. */
export async function claudesChat(id, most = 60) {
  const file = [...known].find(([, { chat }]) => chat?.id === id)?.[0];
  if (!file) throw new Error('That chat is not there any more.');
  const { size } = await stat(file);
  return linesOf(entries(await part(file, Math.max(0, size - PAST), Math.min(size, PAST)))).slice(-most);
}
export function linesOf(all) {
  const lines = [];
  for (const e of all) {
    const text = typed(e);
    if (text) lines.push({ who: 'boss', text });
    if (e.type !== 'assistant' || e.isSidechain || e.isApiErrorMessage) continue;
    for (const b of [e.message?.content ?? []].flat()) {
      const step = b.type === 'tool_use' && doing(b.name, b.input);
      if (!step && !(b.type === 'text' && b.text.trim())) continue;
      if (lines.at(-1)?.who !== 'agent') lines.push({ who: 'agent', text: '', used: [] });
      const line = lines.at(-1);
      if (step) line.used = [...line.used, step].slice(-20);
      else line.text = [line.text, b.text.trim()].filter(Boolean).join('\n\n');
    }
  }
  return lines.filter((l) => l.text).map(({ used, ...l }) => ({ ...l, text: l.text.slice(-20_000), ...(used?.length && { used }) })); // of very long work, how it ended
}
