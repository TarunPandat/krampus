import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { run, checkBaseURL, explain, listModels } from '../src/ai.js';
import { chat, plan, settle, work } from '../src/brain.js';
import { Workspace } from '../src/workspace.js';
import { hands } from '../src/hands.js';
import { askService, claudeServices, steady } from '../src/claudecode.js';
import { onlyReads, throughClaude } from '../src/mcp.js';
import { Gate, KINDS } from '../src/rules.js';

const sse = (res, events, named) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const e of events) res.write(`${named ? `event: ${e.type}\n` : ''}data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`);
  res.end();
};
/** One Claude reply as the stream events the real API sends. */
const claudeReply = (blocks, stop_reason) => [
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } },
  ...blocks.flatMap((b, index) => [
    b.type === 'text'
      ? { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }
      : { type: 'content_block_start', index, content_block: { ...b, input: {} } },
    { type: 'content_block_delta', index, delta: b.type === 'text' ? { type: 'text_delta', text: b.text } : { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } },
    { type: 'content_block_stop', index },
  ]),
  { type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } },
  { type: 'message_stop' },
];
async function server(t, reply) {
  const seen = [];
  const s = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d)).on('end', () => { seen.push(JSON.parse(body)); reply(res, seen.length, seen.at(-1)); });
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => s.close());
  return { url: `http://127.0.0.1:${s.address().port}`, seen };
}
const tmp = async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'krampus-'));
  t.after(() => fs.rm(dir, { recursive: true }));
  return dir;
};
const team = [{ name: 'Mei', role: 'Designer', dept: 'Design', brief: '' }];
const claude = { id: 'claude', name: 'Claude', key: 'test', model: 'claude-opus-5-6' };

test('Claude: a worker writes a file, asks the boss, then reports', async (t) => {
  const s = await server(t, (res, n) =>
    sse(res, n === 1
      ? claudeReply([
          { type: 'tool_use', id: 't1', name: 'write_file', input: { path: 'site/index.html', content: '<h1>Hi</h1>' } },
          { type: 'tool_use', id: 't2', name: 'ask_boss', input: { question: 'Blue or green?' } },
        ], 'tool_use')
      : claudeReply([{ type: 'text', text: 'Done.' }], 'end_turn'), true));
  process.env.ANTHROPIC_BASE_URL = s.url;
  t.after(() => delete process.env.ANTHROPIC_BASE_URL);
  const files = new Workspace(await tmp(t));
  const steps = [];
  const out = await work([claude], {
    me: team[0], team, boss: 'Boss', task: { title: 'Page', brief: 'Make it' }, inputs: [], tools: hands({ me: team[0], files, gate: new Gate(() => assert.fail('asked')), rules: () => KINDS }),
    call: async (_name, i) => `${i.question} Green.`, onStep: (x) => steps.push(x),
  });
  assert.deepEqual(out, { result: 'Done.', via: 'Claude' });
  assert.equal(await files.read('site/index.html'), '<h1>Hi</h1>');
  assert.deepEqual(steps, ['Writing site/index.html', 'Asking a question before going on']);
  assert.deepEqual(s.seen[1].messages.at(-1).content.map((c) => c.content), ['Saved site/index.html', 'Blue or green? Green.']);
  assert.equal(s.seen[0].fallbacks, 'default');
});

test('planning falls back to the backup AI when Claude refuses the key', async (t) => {
  const down = await server(t, (res) => { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"type":"error","error":{"type":"authentication_error","message":"no"}}'); });
  const answer = { reply: 'Ok', hires: [], tasks: [{ title: 'Logo', brief: 'Draw', assignee: 'Mei', after: [] }], leavers: ['Omar'] };
  const up = await server(t, (res) => sse(res, [
    { choices: [{ delta: { content: '```json\n' + JSON.stringify(answer) } }] },
    { choices: [{ delta: { content: '\n```' }, finish_reason: 'stop' }] }, '[DONE]']));
  process.env.ANTHROPIC_BASE_URL = down.url;
  t.after(() => delete process.env.ANTHROPIC_BASE_URL);
  const steps = [];
  let heard = '';
  const out = await plan([claude, { id: 'qwen', name: 'Qwen', key: 'k', model: 'q', baseURL: up.url }], {
    me: team[0], team, departments: ['Design'], boss: 'Boss', history: [], text: 'Logo please', now: '', onStep: (x) => steps.push(x), onText: (words) => { heard += words; },
  });
  assert.equal(heard, 'Ok');
  assert.deepEqual(out, { result: answer, via: 'Qwen' });
  assert.match(steps[0], /did not accept the sign-in or key.*Using Qwen/);
});

test('the team finds its own next work, and the chief settles everyday questions', async (t) => {
  const next = { reply: 'On to the prices.', hires: [], tasks: [], done: true };
  const s = await server(t, (res, n) => sse(res, claudeReply([{ type: 'text', text: JSON.stringify(n === 1 ? next : { boss: false, answer: 'Green.' }) }], 'end_turn'), true));
  process.env.ANTHROPIC_BASE_URL = s.url;
  t.after(() => delete process.env.ANTHROPIC_BASE_URL);
  const io = { me: team[0], team, boss: 'Boss', now: '', onStep: () => {} };
  assert.deepEqual((await plan([claude], { ...io, departments: ['Design'], history: [], goals: 'Open the tea shop', openings: 3 })).result, next);
  assert.deepEqual((await settle([claude], { ...io, from: team[0], question: 'Blue or green?', about: 'Logo', brief: 'Draw a logo' })).result, { boss: false, answer: 'Green.' });
  const [first, second] = s.seen.map((r) => JSON.stringify(r));
  assert.match(first, /Open the tea shop/);
  assert.match(first, /room for 3 more/);
  assert.doesNotMatch(first, /"leavers"/); // nobody is let go when the boss has not spoken
  assert.match(second, /Blue or green\?/);
});

test('people who lead can hire and let go in a chat, others cannot, and nobody is let go from a desk', async (t) => {
  const s = await server(t, (res) => sse(res, claudeReply([{ type: 'text', text: 'Ok' }], 'end_turn'), true));
  process.env.ANTHROPIC_BASE_URL = s.url;
  t.after(() => delete process.env.ANTHROPIC_BASE_URL);
  const io = { me: team[0], team, boss: 'Boss', now: '', history: [], text: 'Fire Omar', call: () => assert.fail('called'), onStep() {}, onText() {} };
  await chat([claude], { ...io, leads: true });
  await chat([claude], { ...io, leads: false });
  await work([claude], { ...io, leads: true, task: { title: 'Page', brief: 'Make it' }, inputs: [] });
  const may = s.seen.map((r) => ['hire_colleague', 'dismiss_colleague'].map((name) => r.tools.some((x) => x.name === name)));
  assert.deepEqual(may, [[true, true], [false, false], [true, false]]);
});

test('OpenAI-style: tool calls split over chunks are joined, and bad ones are reported back', async (t) => {
  const call = (index, id, name, args) => ({ choices: [{ delta: { tool_calls: [{ index, id, function: { name, arguments: args } }] } }] });
  const s = await server(t, (res, n) => sse(res, n === 1
    ? [call(0, 'a', 'echo', '{"te'), call(0, undefined, undefined, 'xt":"hi"}'), call(1, 'b', 'echo', '{"text":'), { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }, '[DONE]']
    : [{ choices: [{ delta: { content: 'fine' }, finish_reason: 'stop' }] }, '[DONE]']));
  const tools = [{ name: 'echo', description: '', schema: { type: 'object', required: ['text'] }, step: () => 'x', run: async (i) => i.text }];
  const out = await run([{ id: 'custom', name: 'Other', key: 'k', model: 'm', baseURL: s.url }], { system: '', messages: [], tools });
  assert.equal(out.result, 'fine');
  assert.deepEqual(s.seen[1].messages.slice(-2).map((m) => m.content), ['hi', 'Error: Missing or invalid: everything (not valid JSON)']);
});

test('effort: the chosen level is sent, and a model that does not know it gets a lower one or none', async (t) => {
  const turnedDown = (res, message) => { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } })); };
  const job = { system: '', messages: [{ role: 'user', content: 'x' }], effort: 'low' };
  const level = (r) => r.output_config?.effort ?? r.reasoning_effort;

  const c = await server(t, (res, n, r) => (level(r) === 'max' ? turnedDown(res, 'This model does not support effort level max.') : sse(res, claudeReply([{ type: 'text', text: 'Hi' }], 'end_turn'), true)));
  process.env.ANTHROPIC_BASE_URL = c.url;
  t.after(() => delete process.env.ANTHROPIC_BASE_URL);
  await run([claude], job);
  await run([{ ...claude, effort: 'max' }], job);
  assert.deepEqual(c.seen.map(level), ['low', 'max', 'xhigh']);

  const o = await server(t, (res, n, r) => (level(r) ? turnedDown(res, '"m" does not support thinking') : sse(res, [{ choices: [{ delta: { content: 'fine' }, finish_reason: 'stop' }] }, '[DONE]'])));
  await run([{ id: 'ollama', name: 'Ollama', model: 'm', baseURL: o.url, effort: 'xhigh' }], job);
  assert.deepEqual(o.seen.map(level), ['xhigh', 'high', undefined]);
});

test('no credit: says so in plain words, points to the billing page and lets a backup take over', async (t) => {
  const claudeSays = explain({ status: 400, message: '400 Your credit balance is too low to access the Anthropic API.' }, 'Claude');
  assert.match(claudeSays.message, /no credit left/);
  assert.deepEqual([claudeSays.link, claudeSays.canSwitch], ['https://platform.claude.com/spending/billing', true]);
  assert.match(explain({ status: 429, code: 'credit_balance_exhausted' }, 'OpenAI').link, /^https:\/\/platform\.openai\.com\/.*billing/);
  assert.match(explain({ status: 402 }, 'OpenRouter').link, /credits$/);
  const busy = explain({ status: 429, code: 'rate_limit_exceeded' }, 'OpenAI');
  assert.match(busy.message, /limit/);
  assert.equal(busy.link, undefined);

  // When the backup has none either, the page is the backup's.
  const s = await server(t, (res) => { res.writeHead(402, { 'content-type': 'application/json' }); res.end('{"error":{"message":"Insufficient credits"}}'); });
  process.env.ANTHROPIC_BASE_URL = s.url;
  t.after(() => delete process.env.ANTHROPIC_BASE_URL);
  const both = [claude, { id: 'openrouter', name: 'OpenRouter', key: 'k', model: 'm', baseURL: s.url }];
  const broke = [];
  await assert.rejects(run(both, { system: '', messages: [{ role: 'user', content: 'x' }], onBroke: (id) => broke.push(id) }), (err) => /openrouter/.test(explain(err, 'Claude').link));
  assert.deepEqual(broke, ['claude', 'openrouter']);
});

test('stop is a stop: no backup is tried', async () => {
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(run([claude, { ...claude, name: 'Second' }], { system: '', messages: [{ role: 'user', content: 'x' }], signal: abort.signal, onStep: () => assert.fail('switched') }));
});

test('agents cannot leave the office folder, and keys only go to safe addresses', async (t) => {
  const root = await tmp(t);
  const outside = await tmp(t);
  const files = new Workspace(root);
  await fs.symlink(outside, path.join(root, 'link'), 'junction');
  for (const bad of ['../x', '/etc/hosts', 'a/../../x', 'link/x', '.']) await assert.rejects(files.write(bad, 'x'), /outside/, bad);
  assert.equal(await files.write('a/b.txt', 'x'), 'a/b.txt');
  assert.deepEqual(await files.list(), ['a/b.txt']);
  assert.throws(() => checkBaseURL('http://example.com/v1'));
  assert.ok(checkBaseURL('http://localhost:11434/v1'));
});

test('Claude Code: runs the owner’s own program, lends it the tools behind a password, and explains what goes wrong', async (t) => {
  const folder = path.join(await tmp(t), 'claude code');
  const start = [process.execPath, path.join(import.meta.dirname, 'claudecode.js')];
  const mine = { id: 'claudecode', name: 'Claude Code', model: 'sonnet', folder, start };
  const say = (content, more) => run([mine], { system: 'You are Mei.', messages: [{ role: 'user', content }], ...more });
  const why = async (content, more) => { try { await say(content, more); } catch (err) { return explain(err); } throw new Error('It should have failed.'); };

  assert.equal((await listModels(mine)).length, 4);
  process.env.ANTHROPIC_CONFIG_DIR = '/krampus/claude'; // what signing in to the Claude Console from Krampus does
  t.after(() => delete process.env.ANTHROPIC_CONFIG_DIR);
  const { system, ...got } = JSON.parse((await say('hello', { effort: 'low', search: true })).result);
  assert.match(system, /^You are Mei\.\n\n.*scratchpad folder, do not use it/);
  assert.deepEqual(got, { effort: 'low', tools: 'WebSearch', console: null, folder: true });
  const heard = [];
  assert.deepEqual((await say('plan it', { schema: { type: 'object' }, onText: (words) => heard.push(words) })).result, { asked: { type: 'object' } });
  assert.deepEqual(heard, ['On ', '"it"', ', Bo', 'ss.'], 'the reply is heard while the form is still being filled in');

  let text = '';
  const used = [];
  const steps = [];
  const desk = { name: 'desk', description: 'd', schema: { type: 'object', properties: { who: { type: 'string' } }, required: ['who'] }, step: (i) => `Looking for ${i.who}`, run: async () => ({ text: 'Desk 4', images: [{ media: 'image/png', data: 'AA==' }] }) };
  const { result } = await say('where is Omar?', { tools: [desk], onText: (d, reset) => { text = reset ? d : text + d; }, onUsage: (u) => used.push(u), onStep: (s) => steps.push(s) });
  const { strange, good, bad } = JSON.parse(result);
  assert.equal(strange, 401);
  assert.deepEqual(good.content, [{ type: 'text', text: 'Desk 4' }, { type: 'image', data: 'AA==', mimeType: 'image/png' }]);
  assert.ok(bad.isError && /who/.test(bad.content[0].text));
  assert.equal(text, result); // what was said before the tools is gone
  assert.deepEqual(steps, ['Looking for Omar']);
  assert.deepEqual(used[1], { provider: 'claudecode', model: 'claude-sonnet-5-6', input: 100, output: 5, cost: null, plan: true });

  assert.match((await why('limit')).message, /resets 3pm/);
  assert.match((await why('signed out')).message, /Open a terminal/);
  assert.match((await why('no tools', { tools: [desk] })).message, /organization/);
  assert.ok((await why('limit')).canSwitch);
  const stopping = new AbortController();
  setTimeout(() => stopping.abort(), 300);
  assert.ok((await why('wait', { signal: stopping.signal })).stopped);
  assert.deepEqual(await fs.readdir(folder), []);
});

test('Claude Code: what its owner connected there is used through it, one service at a time, and only as the boss allows', async (t) => {
  const folder = path.join(await tmp(t), 'claude code');
  const mine = { id: 'claudecode', name: 'Claude Code', model: 'sonnet', folder, start: [process.execPath, path.join(import.meta.dirname, 'claudecode.js')] };
  const all = await claudeServices(mine);
  assert.deepEqual(all.map((s) => [s.title, s.state, s.account]), [['Microsoft 365', 'on', true], ['Slack', 'signin', true], ['browser', 'on', false], ['notes', 'error', false]]);
  assert.equal(all[3].at, 'node /my notes/server.js --all');

  const gone = all.map((s) => ({ ...s, state: 'signin' }));
  const once = steady(gone, all);
  assert.deepEqual(once.map((s) => s.state), ['on', 'signin', 'on', 'signin'], 'looking signed out once is not enough');
  assert.ok(steady(gone, once).every((s) => s.state === 'signin'));

  const asked = [];
  const gate = new Gate(async (request) => { asked.push(request); return { ok: false, words: 'not now' }; }, async () => ({ critical: true, why: 'It sends something.' }));
  const ready = all.filter((s) => s.state === 'on');
  let rule = 'auto';
  const tool = throughClaude(ready, gate, () => rule, (service, request, may) => askService(mine, { service, others: all.filter((s) => s !== service).map((s) => s.name), request }, may));
  assert.deepEqual(tool.schema.properties.service.enum, ['Microsoft 365', 'browser']);
  const got = JSON.parse(await tool.run({ service: 'Microsoft 365', request: 'mail from Jeff' }));
  assert.equal(got.strict, false);
  assert.equal(got.prompt, 'mcp__krampus__may');
  assert.deepEqual(got.settings.deniedMcpServers, [{ serverName: 'claude.ai Slack' }, { serverName: 'plugin:tools:browser' }, { serverName: 'notes' }]);
  assert.deepEqual(got.settings.permissions, { ask: ['mcp__claude_ai_Microsoft_365'] });
  assert.ok(got.settings.disableAllHooks);
  assert.deepEqual(got.read, { behavior: 'allow', updatedInput: { q: 'jeff' } }, 'looking something up needs no yes');
  assert.match(got.send.message, /boss said no.*not now/);
  assert.match(got.other.message, /not part of this service/);
  assert.deepEqual(asked.map((r) => r.what), ['Use Microsoft 365: send mail']);
  rule = 'never';
  assert.match(JSON.parse(await tool.run({ service: 'Microsoft 365', request: 'mail from Jeff' })).read.message, /switched this off/);
  await assert.rejects(tool.run({ service: 'Microsoft 365', request: 'signed out there' }), /sign in again/);
  await assert.rejects(tool.run({ service: 'Slack', request: 'x' }), /There is no Slack/);

  for (const name of ['outlook_email_search', 'getJiraIssue', 'query-docs', 'teams_list_chats', 'read_resource']) assert.ok(onlyReads(name), name);
  for (const name of ['send_mail', 'createJiraIssue', 'get_and_delete', 'search_and_replace', 'whatever']) assert.ok(!onlyReads(name), name);
});
