// Library, usage, sign-in checks, and how agents consult each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { claudeCost, run } from '../src/ai.js';
import * as demo from '../src/demo.js';
import { Library } from '../src/library.js';
import { Renewing, chatGPT, checkIdentity, helper } from '../src/signin.js';
import { Usage } from '../src/usage.js';

/** A small zip archive, as Word and Excel make them. */
function zip(files) {
  const parts = [];
  const index = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt32LE(data.length, 18); head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(head, Buffer.from(name), data);
    index.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...index, end]);
}
async function shelf(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'krampus-'));
  t.after(() => fs.rm(dir, { recursive: true }));
  return new Library(dir, [], () => {});
}
const mei = { name: 'Mei', dept: 'Design' };
const lena = { name: 'Lena', dept: 'HR' };

test('library: policies reach everyone they are for, and search finds the right part', async (t) => {
  const lib = await shelf(t);
  await lib.add({ name: 'Leave policy.txt', bytes: Buffer.from('Everyone gets 24 days of paid leave.\n\nSick leave needs a note after three days.'), policy: true });
  await lib.add({ name: 'Salaries.csv', bytes: Buffer.from('name,pay\nMei,100'), scope: 'dept:HR' });
  await lib.add({ name: 'Brand.md', bytes: Buffer.from(`${'Our story is long. '.repeat(80)}\n\n# Colours\nThe logo is always ballpoint blue.\n\n${'More about the office. '.repeat(80)}`) });
  const know = await lib.brief('Which colour is the logo?', mei);
  assert.deepEqual(know.titles, ['Leave policy.txt', 'Brand.md']);
  assert.match(know.policies[0].text, /24 days/);
  assert.match(know.passages[0].text, /ballpoint blue/);
  assert.deepEqual(await lib.search('Mei pay', mei), []);
  assert.equal((await lib.search('Mei pay', lena))[0].name, 'Salaries.csv');
  await lib.remove(lib.index[0].id);
  assert.equal((await lib.brief('leave', mei)).policies.length, 0);
});

test('library: reads Word, Excel and web pages, and explains what it cannot read', async (t) => {
  const lib = await shelf(t);
  const text = async (name, bytes) => lib.text((await lib.add({ name, bytes })).id);
  assert.equal(await text('a.docx', zip({ 'word/document.xml': '<w:p><w:r><w:t>Fish &amp; </w:t></w:r><w:r><w:t xml:space="preserve">chips</w:t></w:r></w:p><w:p><w:t>Friday</w:t></w:p>' })), 'Fish & chips\nFriday');
  assert.equal(await text('b.xlsx', zip({ 'xl/sharedStrings.xml': '<sst><si><t>Rent</t></si></sst>', 'xl/worksheets/sheet1.xml': '<row><c t="s"><v>0</v></c><c><v>900</v></c></row>' })), 'Sheet 1\nRent\t900');
  assert.match(await text('c.html', Buffer.from('<style>x{}</style><p>Open 9&ndash;5</p><script>no()</script>')), /^Open 9.*5$/);
  await assert.rejects(lib.add({ name: 'd.bin', bytes: Buffer.from([1, 0, 2]) }), /cannot read/);
  await assert.rejects(lib.add({ name: 'e.docx', bytes: Buffer.from('not a zip at all, honestly, just text') }), /damaged/);
  const seen = [];
  await lib.add({ name: 'photo.png', bytes: Buffer.from('x') }, async (_q, f) => { seen.push(f.media); return 'A red door'; });
  assert.deepEqual(seen, ['image/png']);
});

test('usage: counts by month, prices Claude correctly and stops at the limit', () => {
  const u = { input_tokens: 1000, cache_creation_input_tokens: 2000, cache_read_input_tokens: 10_000, output_tokens: 500 };
  assert.equal(claudeCost('claude-opus-5-6', u).toFixed(6), ((1000 * 4 + 2000 * 5 + 10_000 * 0.2 + 500 * 20) / 1e6).toFixed(6));
  assert.equal(claudeCost('some-new-model', u), null);
  const use = new Usage({}, () => {});
  use.add({ provider: 'claude', model: 'm', input: 900, output: 100, cost: 2 }, 'Mei');
  use.add({ provider: 'openai', model: 'n', input: 50, output: 50, cost: null }, 'Mei');
  assert.deepEqual(use.now().people.Mei, { requests: 2, input: 950, output: 150, cost: 2, unpriced: 100 });
  assert.equal(use.over({ dollars: 3 }), null);
  assert.match(use.over({ dollars: 2 }), /limit is \$2/);
  assert.match(use.over({ tokens: 1000 }), /1,100 tokens/);
  assert.equal(use.over({}), null);
});

test('sign-in: only a genuine, fresh identity made for this app is accepted', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const keys = [{ ...publicKey.export({ format: 'jwk' }), kid: 'k' }];
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = (claims, alg = 'RS256') => {
    const body = `${b64({ alg, kid: 'k' })}.${b64({ iss: 'https://auth.openai.com', aud: 'app', nonce: 'n', exp: Date.now() / 1000 + 60, sub: 'me', ...claims })}`;
    return `${body}.${sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
  };
  const want = { audience: 'app', nonce: 'n' };
  assert.equal(checkIdentity(token({}), keys, want).sub, 'me');
  for (const bad of [{ iss: 'https://evil.example' }, { aud: 'other' }, { nonce: 'old' }, { exp: 1 }]) assert.throws(() => checkIdentity(token(bad), keys, want), /could not be verified/, JSON.stringify(bad));
  assert.throws(() => checkIdentity(token({}, 'none'), keys, want));
  assert.throws(() => checkIdentity(`${token({}).slice(0, -8)}AAAAAAAA`, keys, want));
});

test('ChatGPT sign-in: a bare invalid_grant is tried once more with the ID OpenAI gave, then explained', async (t) => {
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  const [pages, exchanges] = [[], []];
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('http://127.0.0.1')) return real(url, init);
    exchanges.push(Object.fromEntries(init.body));
    return Response.json({ error: 'invalid_grant' }, { status: 400 });
  };
  const open = (page) => {
    const asked = Object.fromEntries(new URL(page).searchParams);
    pages.push(asked);
    const back = { code: `code${pages.length}`, state: asked.state, ...(pages.length === 1 && { client_id: 'oaiapp_1' }) };
    fetch(`${asked.redirect_uri}?${new URLSearchParams(back)}`);
  };
  await assert.rejects(chatGPT('urn:uuid:1', { open }), /Plus or Pro/);
  assert.deepEqual(pages.map((p) => [p.client_id, p.agent_name_hint]), [['dynamic_agent_client', 'Krampus'], ['oaiapp_1', undefined]]);
  assert.deepEqual(exchanges.map((e, i) => [e.client_id, e.code, e.redirect_uri === pages[i].redirect_uri]), [['oaiapp_1', 'code1', true], ['oaiapp_1', 'code2', true]]);
  assert.notEqual(pages[0].state, pages[1].state);
});

test('Claude sign-in: the helper is fetched once, and only the exact published file is used', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'krampus-'));
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; return fs.rm(dir, { recursive: true, force: true }); });
  const name = process.platform === 'win32' ? 'ant.exe' : 'ant';
  await fs.writeFile(path.join(dir, name), 'program');
  execFileSync('tar', ['-czf', 'a.tar.gz', name], { cwd: dir });
  const data = await fs.readFile(path.join(dir, 'a.tar.gz'));
  let fetched = 0;
  globalThis.fetch = async () => { fetched++; return new Response(data); };
  const files = (sum) => ({ [`${process.platform}-${process.arch}`]: ['a.tar.gz', sum] });
  await assert.rejects(helper(path.join(dir, 'x'), { files: files('0'.repeat(64)) }), /did not arrive as Anthropic published it/);
  await assert.rejects(fs.access(path.join(dir, 'x')));
  const good = { files: files(createHash('sha256').update(data).digest('hex')) };
  const file = await helper(path.join(dir, 'y'), good);
  assert.equal(await fs.readFile(file, 'utf8'), 'program');
  assert.equal(await helper(path.join(dir, 'y'), good), file);
  assert.equal(fetched, 2);
});

test('sign-in: many requests at once renew the key only once', async (t) => {
  let renewals = 0;
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  globalThis.fetch = async (_url, { body }) => { renewals++; assert.equal(body.get('refresh_token'), 'r1'); return Response.json({ access_token: 'new', refresh_token: 'r2', expires_in: 3600 }); };
  const kept = [];
  const r = new Renewing({ clientId: 'c', access: 'old', refresh: 'r1', expires: 0 }, (x) => kept.push(x.refresh));
  assert.deepEqual(await Promise.all([r.get(), r.get(), r.get()]), ['new', 'new', 'new']);
  assert.equal(renewals, 1);
  assert.deepEqual(kept, ['r2']);
});

test('ChatGPT plan: uses the Responses API, stores nothing, and carries tool results', async (t) => {
  const seen = [];
  const s = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d)).on('end', () => {
      seen.push({ url: req.url, key: req.headers.authorization, ...JSON.parse(body) });
      const output = seen.length === 1
        ? [{ type: 'reasoning', id: 'r', summary: [], encrypted_content: 'z' }, { type: 'function_call', call_id: 'c1', name: 'echo', arguments: '{"text":"hi"}' }]
        : [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'fine' }] }];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const e = { type: 'response.completed', response: { output, usage: { input_tokens: 7, output_tokens: 3 } } };
      res.end(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    });
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => s.close());
  const used = [];
  const tools = [{ name: 'echo', description: '', schema: { type: 'object', required: ['text'] }, step: () => 'x', run: async (i) => i.text }];
  const out = await run([{ id: 'chatgpt', name: 'ChatGPT', key: async () => 'fresh', model: 'g', effort: 'high', baseURL: `http://127.0.0.1:${s.address().port}/v1` }], { system: 'S', messages: [{ role: 'user', content: 'x' }], tools, onUsage: (u) => used.push(u) });
  assert.equal(out.result, 'fine');
  assert.deepEqual([seen[0].url, seen[0].key, seen[0].store, seen[0].stream, seen[0].instructions], ['/v1/responses', 'Bearer fresh', false, true, 'S']);
  assert.deepEqual(seen[1].input.at(-1), { type: 'function_call_output', call_id: 'c1', output: 'hi' });
  assert.deepEqual(seen[0].reasoning, { effort: 'high' });
  assert.deepEqual(used[0], { provider: 'chatgpt', model: 'g', input: 7, output: 3, cost: null, plan: true });
});

test('demo chat: knows the everyday things a boss says', async () => {
  const team = [
    { name: 'Iris', role: 'Chief of staff', dept: 'Management', lead: true }, { name: 'Omar', role: 'Project manager', dept: 'Management' },
    { name: 'Mei', role: 'Designer', dept: 'Design', lead: true }, { name: 'Lena', role: 'HR manager', dept: 'HR', lead: true },
  ];
  const facts = { doing: 'Working', task: { title: 'Poster', by: 'Boss', why: 'summer party', step: 'Drawing' }, waiting: 1 };
  const ask = async (text) => {
    const calls = [];
    const { result } = await demo.chat({ me: team[2], team, boss: 'Boss', text, facts, call: async (name, i) => { calls.push([name, ...Object.values(i)]); return 'ok'; }, onText() {} });
    return calls[0] ?? result;
  };
  const got = await Promise.all(['what are you working on?', 'why?', 'who gave you that task?', 'bring me a coffe', 'take new tasks from manager', 'go to hr', 'ask Lena about sick leave', 'tell Omar the launch is Friday', 'come to my office', 'stop that please', 'draft a menu', 'hire a data analyst', 'fire Omar and Lena', 'let Omar go', 'let Omar know we go live'].map(ask));
  assert.match(got[0], /Poster.*drawing.*You asked/);
  assert.match(got[1], /summer party/);
  assert.match(got[2], /You did, Boss/);
  assert.deepEqual(got.slice(3), [
    ['bring', [{ name: 'coffee' }], ''], ['ask_for_work', 'Omar'], ['go_to', 'HR', ''], ['ask_colleague', 'Lena', 'sick leave'], ['tell_colleague', 'Omar', 'the launch is Friday'],
    ['go_to', 'boss', ''], ['stop_task', 'Poster'], ['create_task', 'draft a menu', 'draft a menu', 'Mei'],
    ['hire_colleague', 'Data analyst', '', '', '', 'Boss asked for it.'], ['dismiss_colleague', ['Omar', 'Lena'], 'Boss asked for it.'], ['dismiss_colleague', ['Omar'], 'Boss asked for it.'], ['tell_colleague', 'Omar', 'we go live'],
  ]);
});
