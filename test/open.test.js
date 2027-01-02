// Claude Code and Codex that stay open for a chat, the chats they keep, and Git.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listModels, run } from '../src/ai.js';
import { claudesChat, claudesChats } from '../src/chats.js';
import { codexChat, codexChats } from '../src/codex.js';
import * as git from '../src/git.js';
import { wants } from '../src/hands.js';
import { Threads, bare } from '../src/threads.js';

const tmp = async (t) => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'krampus-')));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
};
const stand = (name) => [process.execPath, path.join(import.meta.dirname, name)];

/** A chat with either of them, as main.js sets it up. */
async function talk(t, id, file) {
  const threads = new Threads();
  t.after(() => threads.closeAll()); // first, because Windows keeps a folder that a program is still working in
  const folder = await tmp(t);
  const link = { id, name: id, model: 'big', folder: path.join(folder, 'own'), start: stand(file) };
  await fs.mkdir(link.folder);
  const asked = [];
  const say = async (text, { about, message, via = link, ...io } = {}) => {
    const start = { folder, system: 'You are Mei.', tools: [], rules: { ask: ['Bash'], deny: [] }, keep: true, ...about };
    const use = () => async (_name, input) => { asked.push(wants(input.tool_name, input.input, folder)); return { text: JSON.stringify(asked.length % 2 ? { behavior: 'allow', updatedInput: input.input } : { behavior: 'deny', message: 'no' }) }; };
    const own = (to, all) => threads.ask('chat', to, start, { text, boss: 'Ada', facts: ['<office>\nA\n</office>'], now: 'At the desk.', ...message }, { ...all, use });
    const { result, ...rest } = await run([via], { system: '', messages: [], ...io, own });
    return { ...JSON.parse(result), ...rest };
  };
  return { folder, threads, link, asked, say };
}

test('Claude Code stays open for a chat, goes on where it was, and hears only what is new', async (t) => {
  const { folder, threads, say, asked } = await talk(t, 'claudecode', 'claudecode.js');
  const history = [{ role: 'user', content: 'Hello', seen: true }, { role: 'assistant', content: 'Hi' }, { role: 'user', content: '<event>You had lunch.</event>' }];
  const one = await say('Who are you?', { message: { history } });
  assert.deepEqual([one.n, one.session, one.app, one.folder, one.kept], [1, 'new-chat', 'claudecode', folder, true]);
  assert.match(one.said, /^Who are you\?\n\n<earlier_in_this_chat>\nAda: Hello\nYou: Hi\n<event>You had lunch\.<\/event>\n<\/earlier_in_this_chat>\n\n<office>\nA\n<\/office>\n\n<office_now>At the desk\.<\/office_now>$/);
  assert.equal(bare(one.said), 'Who are you?');
  assert.deepEqual(one.settings, { disableAllHooks: true, permissions: { ask: ['Bash'], deny: [] } });

  const two = await say('And now?', { message: { history: history.map((m) => ({ ...m, seen: true })) } });
  assert.deepEqual([two.n, two.pid], [2, one.pid], 'the same program answers');
  assert.equal(two.said, 'And now?\n\n<office_now>At the desk.</office_now>');
  assert.equal((await say('/compact now')).said, '/compact now', 'its own commands go as they are');

  const steps = [];
  const change = await say('change it', { onStep: (s) => steps.push(s) });
  assert.deepEqual([change.changed, steps, change.allowed.behavior], [['/p/a.js'], ['Changing a.js'], 'allow']);
  assert.deepEqual([asked[0].kind, asked[0].what, asked[0].detail], ['change', 'Change /p/a.js', '- a\n+ b']);

  const stopping = new AbortController();
  setTimeout(() => stopping.abort(), 100);
  await assert.rejects(say('wait', { signal: stopping.signal }));
  assert.equal((await say('go on')).pid, one.pid, 'stopping an answer does not end the chat');

  const other = await say('with other rules', { about: { rules: { ask: [], deny: ['Bash'] } }, message: { history } });
  assert.deepEqual([other.n, other.resumed, other.session], [1, true, 'new-chat'], 'a change of the rules starts it again in the same chat');
  assert.ok(!/Ada: Hello/.test(other.said) && /You: Hi/.test(other.said));

  await threads.close('chat');
  const lost = await say('still there?', { about: { resume: 'forgotten' }, message: { history } });
  assert.deepEqual([lost.resumed, lost.session], [false, 'new-chat']);
  assert.match(lost.said, /Ada: Hello/, 'when it has forgotten the chat, it hears all of it again');

  await threads.closeAll();
  assert.deepEqual(await fs.readdir(path.join(folder, 'own')), []);
});

test('Codex works the same way, and for a single question too', async (t) => {
  const { threads, link, say, asked, folder } = await talk(t, 'codex', 'codex.js');
  assert.deepEqual(await listModels(link), [{ id: 'big', name: 'Big' }, { id: 'small', name: 'Small' }]);
  const used = [];
  const one = await say('Who are you?', { onUsage: (u) => used.push(u), message: { attached: [[{ type: 'text', text: 'a file' }]] } });
  const [how, { cwd, model, approvalPolicy, sandbox, developerInstructions, ephemeral }] = one.begun;
  assert.deepEqual([how, cwd, model, approvalPolicy, sandbox, developerInstructions, ephemeral, one.all], ['start', folder, 'big', 'untrusted', 'workspace-write', 'You are Mei.', false, 2]);
  assert.ok(one.args.some((a) => a.startsWith('mcp_servers.krampus={url="http://127.0.0.1:')) && !one.args.some((a) => /password":/i.test(a)));
  assert.deepEqual([one.session, one.app, used[0].plan], ['t-new', 'codex', true]);

  const steps = [];
  const change = await say('change it', { onStep: (s) => steps.push(s) });
  assert.deepEqual([change.run.decision, change.change.decision], ['accept', 'decline']);
  assert.deepEqual(asked.map((a) => [a.kind, a.detail]), [['run', 'rm -rf dist'], ['change', '-a\n+b']]);
  assert.deepEqual([steps, change.changed], [['Running rm -rf dist', 'Changing a.js'], ['/p/a.js']]);
  await assert.rejects(say('limit'), /usage limit/);
  const stopping = new AbortController();
  setTimeout(() => stopping.abort(), 100);
  await assert.rejects(say('wait', { signal: stopping.signal }));

  await threads.close('chat');
  assert.equal((await say('again', { about: { resume: 't9' } })).begun[0], 'resume');
  await threads.close('chat');
  assert.match((await say('again', { about: { resume: 'forgotten' }, message: { history: [{ role: 'user', content: 'Hello', seen: true }] } })).said, /Ada: Hello/);

  const heard = [];
  const { result } = await run([link], { system: 'Plan.', messages: [{ role: 'user', content: 'x' }], schema: { type: 'object' }, onText: (d) => heard.push(d) });
  assert.deepEqual(result, { asked: { type: 'object' } });
  assert.deepEqual(await codexChats(link), [{ id: 't1', folder: '/p', title: 'Fix the login', at: 1_000_000, trusted: false }]);
  assert.deepEqual(await codexChat(link, 't1'), [{ who: 'boss', text: 'Fix the login' }, { who: 'agent', text: 'Done.' }]);
});

test('a chat can go on with another AI, which then hears what was said', async (t) => {
  const { link, say } = await talk(t, 'claudecode', 'claudecode.js');
  const codex = { ...link, id: 'codex', start: stand('codex.js') };
  const message = { history: [{ role: 'user', content: 'Hello', seen: true }] };
  assert.equal((await say('Who are you?')).session, 'new-chat');
  const other = await say('And you?', { via: codex, message });
  assert.deepEqual([other.begun[0], other.app, other.session], ['start', 'codex', 't-new'], 'it does not get the number of a chat it does not have');
  assert.match(other.said, /Ada: Hello/);
  const back = await say('Back again?', { message });
  assert.deepEqual([back.app, back.resumed], ['claudecode', false]);
  assert.match(back.said, /Ada: Hello/);
});

test('the chats Claude Code keeps are found, named and read', async (t) => {
  const home = await tmp(t);
  const project = path.join(home, 'my app');
  await fs.mkdir(project);
  process.env.CLAUDE_CONFIG_DIR = home;
  t.after(() => delete process.env.CLAUDE_CONFIG_DIR);
  const folder = path.join(home, 'projects', project.replace(/[^a-zA-Z0-9]/g, '-'));
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(home, '.claude.json'), JSON.stringify({ projects: { [project]: { hasTrustDialogAccepted: true } } }));
  const id = '0f9d1c1e-1111-4222-8333-444455556666';
  const said = (content, more) => ({ type: 'user', cwd: project, message: { role: 'user', content }, ...more });
  const answer = (...content) => ({ type: 'assistant', cwd: project, message: { content } });
  await fs.writeFile(path.join(folder, `${id}.jsonl`), [
    said('<local-command-caveat>x</local-command-caveat>'), said('Caveat', { isMeta: true }),
    said('Fix the login\n\n<system-reminder>secret</system-reminder>'),
    answer({ type: 'text', text: 'Looking.' }, { type: 'tool_use', name: 'Read', input: { file_path: '/x/login.js' } }),
    said([{ type: 'tool_result', content: 'code' }]), answer({ type: 'text', text: 'Fixed.' }),
    { ...answer({ type: 'text', text: 'from a helper' }), isSidechain: true },
    said('<command-name>/compact</command-name><command-args>short</command-args>'),
  ].map((e) => JSON.stringify(e)).join('\n'));
  await fs.writeFile(path.join(folder, 'notes.jsonl'), 'not a chat');
  const [chat, ...more] = await claudesChats();
  assert.deepEqual([chat.id, chat.folder, chat.title, chat.trusted, more.length], [id, project, 'Fix the login', true, 0]);
  assert.deepEqual(await claudesChat(id), [{ who: 'boss', text: 'Fix the login' }, { who: 'agent', text: 'Looking.\n\nFixed.', used: ['Reading login.js'] }, { who: 'boss', text: '/compact short' }]);
  await assert.rejects(claudesChat('../../secret'), /not there/);
});

test('Git: shows what changed, commits only what was chosen, pushes without force', async (t) => {
  const dir = await tmp(t);
  const at = path.join(dir, 'shop');
  const g = (...a) => execFileSync('git', a, { cwd: at, encoding: 'utf8', stdio: 'pipe' });
  await fs.mkdir(at);
  assert.equal(await git.status(at), null);
  await git.init(at);
  g('config', 'user.name', 'Ada'); g('config', 'user.email', 'ada@example.com'); g('config', 'commit.gpgsign', 'false'); g('config', 'core.autocrlf', 'false');
  await fs.writeFile(path.join(at, 'a b.txt'), 'one\ntwo\n');
  await fs.writeFile(path.join(at, 'old.txt'), 'x\n');
  const first = await git.status(at);
  assert.deepEqual([first.branch, first.first, first.files.map((f) => [f.path, f.what])], ['main', true, [['a b.txt', 'new'], ['old.txt', 'new']]]);
  assert.equal(await git.diff(at, 'a b.txt'), '+one\n+two');
  await git.commit(at, { files: ['a b.txt', 'old.txt'], message: 'Start' });

  await fs.writeFile(path.join(at, 'a b.txt'), 'one\n2\n');
  await fs.rm(path.join(at, 'old.txt'));
  await fs.writeFile(path.join(at, 'née.txt'), 'new\n');
  const { files } = await git.status(at);
  assert.deepEqual(files.map((f) => [f.path, f.what, f.add, f.cut]), [['a b.txt', 'changed', 1, 1], ['old.txt', 'deleted', 0, 1], ['née.txt', 'new', undefined, undefined]]);
  assert.match(await git.diff(at, 'a b.txt'), /^-two\n\+2$/m);
  assert.equal(await git.diff(at, '../secret'), '');
  await assert.rejects(git.commit(at, { files: ['a b.txt'], message: ' ' }), /what changed/);
  assert.match(await git.commit(at, { files: ['a b.txt', 'old.txt'], message: '--amend' }), /^[0-9a-f]{7,}$/);
  assert.deepEqual((await git.status(at)).files.map((f) => f.path), ['née.txt']);
  assert.equal(g('log', '-1', '--format=%s').trim(), '--amend');

  await assert.rejects(git.push(at), /not on a server/);
  execFileSync('git', ['init', '--bare', '-b', 'main', path.join(dir, 'server.git')], { stdio: 'pipe' });
  g('remote', 'add', 'origin', path.join(dir, 'server.git'));
  const after = await git.push(at);
  assert.deepEqual([after.upstream, after.ahead, after.behind], ['origin/main', 0, 0]);
  await assert.rejects(git.switchTo(at, '--force', true), /branch name/);
  assert.equal((await git.switchTo(at, 'fix-typo', true)).branch, 'fix-typo');
  assert.deepEqual((await git.branches(at)).sort(), ['fix-typo', 'main']);
  await git.commit(at, { files: ['née.txt'], message: 'Add a note' });
  assert.equal((await git.push(at)).upstream, 'origin/fix-typo');
  assert.equal((await git.switchTo(at, 'main')).branch, 'main');
  assert.equal((await git.pull(at)).behind, 0);

  await fs.writeFile(path.join(at, '[id].js'), '1\n');
  await fs.writeFile(path.join(at, 'i.js'), '2\n');
  await git.commit(at, { files: ['[id].js'], message: 'Add a page' });
  assert.deepEqual((await git.status(at)).files.map((f) => f.path), ['i.js'], 'a name is a name, not a pattern');
});
