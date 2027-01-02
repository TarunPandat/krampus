// Stands in for Codex in the tests: its app server with the few requests Krampus makes, no AI. It does what the message says.
import readline from 'node:readline';

const args = process.argv.slice(2);
if (args[0] === 'app-server') { // node --test also starts this file by itself
  const print = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
  const waiting = new Map();
  const ask = (method, params) => new Promise((done) => { waiting.set(method, done); print({ id: method, method, params }); });
  const thread = (id, how) => ({ thread: { id, cwd: how.cwd }, ...how });
  let begun;
  const answers = {
    initialize: () => ({}),
    'account/read': () => ({ account: process.env.SIGNED_OUT ? null : { type: 'chatgpt' }, requiresOpenaiAuth: true }),
    'model/list': () => ({ data: [{ id: 'a', model: 'small', displayName: 'Small' }, { id: 'b', model: 'big', displayName: 'Big', isDefault: true }, { id: 'c', model: 'old', displayName: 'Old', hidden: true }], nextCursor: null }),
    'thread/start': (how) => { begun = ['start', how]; return thread('t-new', how); },
    'thread/resume': (how) => { if (how.threadId === 'forgotten') throw new Error('no such thread'); begun = ['resume', how]; return thread(how.threadId, how); },
    'thread/list': () => ({ data: [{ id: 't1', name: null, preview: 'Fix the login\nplease', cwd: '/p', updatedAt: 1000 }], nextCursor: null }),
    'thread/read': () => ({ thread: { turns: [{ items: [{ type: 'userMessage', content: [{ type: 'text', text: 'Fix the login' }] }, { type: 'reasoning' }, { type: 'agentMessage', text: 'Done.' }] }] } }),
    'turn/start': ({ input, outputSchema }) => { turn(input[0].text, outputSchema, input); return { turn: { id: 'turn-1' } }; },
    'turn/interrupt': () => { print({ method: 'turn/completed', params: { turn: { status: 'interrupted' } } }); return {}; },
  };
  const turn = async (said, schema, input) => {
    await new Promise((done) => { setTimeout(done, 5); });
    const item = (type, o) => { print({ method: 'item/started', params: { item: { id: type, type, ...o } } }); return () => print({ method: 'item/completed', params: { item: { id: type, type, ...o, status: 'completed' } } }); };
    if (said.startsWith('wait')) return;
    if (said.startsWith('limit')) return print({ method: 'turn/completed', params: { turn: { status: 'failed', error: { message: 'You have hit your usage limit.' } } } });
    let run;
    let change;
    if (said.startsWith('change')) {
      const command = item('commandExecution', { command: 'rm -rf dist' });
      run = await ask('item/commandExecution/requestApproval', { itemId: 'commandExecution', command: 'rm -rf dist' });
      command();
      const files = item('fileChange', { changes: [{ path: '/p/a.js', kind: { type: 'update' }, diff: '-a\n+b' }] });
      change = await ask('item/fileChange/requestApproval', { itemId: 'fileChange' });
      files();
    }
    const text = JSON.stringify(schema ? { asked: schema } : { said, all: input.length, run, change, begun, args });
    print({ method: 'item/agentMessage/delta', params: { itemId: 'm', delta: text } });
    print({ method: 'item/completed', params: { item: { id: 'm', type: 'agentMessage', text } } });
    print({ method: 'thread/tokenUsage/updated', params: { tokenUsage: { last: { inputTokens: 10, outputTokens: 5 } } } });
    print({ method: 'turn/completed', params: { turn: { status: 'completed' } } });
  };
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, method, params, result } = JSON.parse(line);
    if (!method) return waiting.get(id)?.(result);
    if (id === undefined) return;
    try { print({ id, result: answers[method](params) }); } catch (err) { print({ id, error: { code: -1, message: err.message } }); }
  });
}
