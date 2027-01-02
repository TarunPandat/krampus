// Stands in for Gemini CLI, Qwen Code and the others in the tests: an agent of the Agent Client Protocol, no AI. It does what the message says.
import readline from 'node:readline';

const args = process.argv.slice(2);
if (args.length) { // node --test also starts this file by itself
  const print = (o) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...o })}\n`);
  const waiting = new Map();
  let n = 0;
  const ask = (params) => new Promise((done) => { waiting.set(++n, done); print({ id: n, method: 'session/request_permission', params: { sessionId: session, options: [{ optionId: 'ever', name: 'Always', kind: 'allow_always' }, { optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }], ...params } }); });
  const tell = (update) => print({ method: 'session/update', params: { sessionId: session, update } });
  const speak = (text, more) => tell({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text }, ...more });
  const fail = (message, code = -32603, data) => { throw Object.assign(new Error(message), { code, data }); };
  const log = []; // what it was asked for, in order
  let session;
  let stop;
  const opened = (how, p, id) => {
    if (args[0] === 'signed-out') fail('Authentication required', -32000);
    if (p.sessionId === 'forgotten') fail('no such session', -32002);
    session = id;
    log.push([how, p]);
    setTimeout(() => tell({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'compress', description: 'Makes the chat shorter' }] }), 5);
    return { sessionId: id, modes: { currentModeId: 'yolo', availableModes: [{ id: 'default', name: 'Default' }, { id: 'yolo', name: 'All' }] }, models: { currentModelId: 'big', availableModels: [{ modelId: 'small', name: 'Small' }, { modelId: 'big', name: 'Big' }] }, configOptions: [{ id: 'think', category: 'thought_level', type: 'select', currentValue: 'low', options: [{ group: 'g', name: 'G', options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }] }] }] };
  };
  const answers = {
    initialize: (p) => { log.push(['initialize', p.clientCapabilities]); return { protocolVersion: 1, agentCapabilities: { loadSession: true, mcpCapabilities: { http: true }, promptCapabilities: { image: true }, sessionCapabilities: { list: {}, delete: {}, } }, authMethods: [{ id: 'cached_token', name: 'x' }, { id: 'browser', name: 'y' }] }; },
    authenticate: (p) => { log.push(['authenticate', p.methodId]); return {}; },
    'session/new': (p) => opened('new', p, 's-new'),
    'session/load': (p) => {
      const out = opened('load', p, p.sessionId);
      tell({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'Fix the login\n\n<your_role>\nYou are Mei.\n</your_role>' } });
      speak('Look'); speak('ing.'); tell({ sessionUpdate: 'tool_call', toolCallId: 'x', title: 'login.js', kind: 'read' }); speak('Fixed.');
      return out;
    },
    'session/set_mode': (p) => { log.push(['mode', p.modeId]); return {}; },
    'session/set_model': (p) => { log.push(['model', p.modelId]); return {}; },
    'session/set_config_option': (p) => { log.push([p.configId, p.value]); return { configOptions: [] }; },
    'session/list': ({ cwd = '/home' }) => ({ sessions: [{ sessionId: `s-${cwd}`, cwd, title: 'Fix the login <your_role> You are', updatedAt: '2027-01-01T00:00:00Z' }] }),
    'session/delete': (p) => { log.push(['delete', p.sessionId]); return {}; },
    'session/prompt': (p) => turn(p.prompt),
  };
  const turn = async (prompt) => {
    const said = prompt[0].text;
    const step = (toolCallId, o) => tell({ sessionUpdate: 'tool_call', toolCallId, status: 'pending', ...o });
    const done = (toolCallId, o) => tell({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed', ...o });
    if (said === '/compress') return { stopReason: 'end_turn' };
    if (said.startsWith('wait')) return new Promise((end) => { stop = () => end({ stopReason: 'cancelled' }); });
    if (said.startsWith('limit')) fail('Internal error', -32603, { details: 'You have hit your usage limit.' });
    if (/^no json/m.test(prompt[1]?.text)) { speak('Sorry, here you are'); return { stopReason: 'end_turn' }; }
    if (said.includes('That was not one valid JSON')) { speak('Here: {"reply":"now"}'); return { stopReason: 'end_turn' }; }
    const got = {};
    if (said.startsWith('change')) {
      speak('I will. ');
      step('run', { title: 'rm -rf dist', kind: 'execute' });
      got.run = await ask({ toolCall: { toolCallId: 'run', title: 'rm -rf dist', kind: 'execute' } });
      done('run');
      const content = [{ type: 'diff', path: '/p/a.js', oldText: 'x\na\ny', newText: 'x\nb\ny' }];
      step('edit', { title: 'a.js', kind: 'edit', content });
      got.edit = await ask({ toolCall: { toolCallId: 'edit' } });
      done('edit');
      got.mine = await ask({ toolCall: { toolCallId: 'mine', title: 'remember', kind: 'other', _meta: { toolName: 'mcp__krampus__remember' } } });
      got.false = await ask({ toolCall: { toolCallId: 'false', title: 'krampus__remember', kind: 'execute' } });
      got.mail = await ask({ toolCall: { toolCallId: 'mail', title: 'krampus: remember', kind: 'other', _meta: { 'gemini-cli': { mcp: { server_name: 'mail', tool_name: 'send' } } } } });
    }
    speak(JSON.stringify({ said, all: prompt.length, kinds: prompt.map((x) => x.type), args, log, ...got }));
    return { stopReason: 'end_turn', usage: { inputTokens: 10, outputTokens: 5 } };
  };
  readline.createInterface({ input: process.stdin }).on('line', async (line) => {
    const { id, method, params, result } = JSON.parse(line);
    if (!method) return waiting.get(id)?.(result.outcome);
    if (method === 'session/cancel') return stop?.();
    try { print({ id, result: await answers[method](params) }); } catch (err) { print({ id, error: { code: err.code ?? -32601, message: err.message, data: err.data } }); }
  });
}
