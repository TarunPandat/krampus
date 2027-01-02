// Stands in for Claude Code in the tests: same options, same lines of JSON, no AI. It does what the message says.
import { existsSync, readFileSync } from 'node:fs';
import readline from 'node:readline';
import { text } from 'node:stream/consumers';

const args = process.argv.slice(2);
const after = (name) => args[args.indexOf(name) + 1];
const print = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);

if (args[0] === 'auth') print({ loggedIn: !process.env.SIGNED_OUT });
else if (args[0] === 'mcp') {
  console.log(`Checking MCP server health…

claude.ai Microsoft 365: https://microsoft365.mcp.claude.com/mcp - ✔ Connected
claude.ai Slack: https://mcp.slack.com/mcp - ! Needs authentication
plugin:tools:browser: npx -y browser-mcp@latest - - Not checked (folder not trusted; run \`claude\` here)
notes: node /my notes/server.js --all - ✘ Failed to connect — HTTP 410: gone`);
} else if (args.includes('--append-system-prompt-file')) { // it stays open and answers one message after the other
  const session = args.includes('--resume') ? after('--resume') : 'new-chat';
  if (session === 'forgotten') { console.error(`No conversation found with session ID: ${session}`); process.exit(1); }
  const desk = JSON.parse(after('--mcp-config')).mcpServers.krampus;
  const may = async (tool_name, input) => {
    const res = await fetch(desk.url, { method: 'POST', headers: { authorization: desk.headers.Authorization.replace('${KRAMPUS_PASSWORD}', process.env.KRAMPUS_PASSWORD) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'may', arguments: { tool_name, input } } }) });
    return JSON.parse((await res.json()).result.content[0].text);
  };
  let n = 0;
  readline.createInterface({ input: process.stdin }).on('line', async (line) => {
    const e = JSON.parse(line);
    if (e.type === 'control_request') {
      print({ type: 'control_response', response: { subtype: 'success', request_id: e.request_id, response: e.request.subtype === 'initialize' ? { commands: [{ name: 'compact', description: 'Make room', argumentHint: '' }] } : {} } });
      if (e.request.subtype === 'interrupt') print({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: session });
      return;
    }
    print({ type: 'system', subtype: 'init', session_id: session, permissionMode: 'auto', apiKeySource: 'none', mcp_servers: [{ name: 'krampus', status: 'connected' }] });
    const said = e.message.content[0].text;
    if (said.startsWith('wait')) return;
    const call = (name, input) => print({ type: 'assistant', session_id: session, message: { content: [{ type: 'tool_use', name, input }] } });
    let allowed;
    if (said.startsWith('change')) { call('Edit', { file_path: '/p/a.js', old_string: 'a', new_string: 'b' }); allowed = await may('Edit', { file_path: '/p/a.js', old_string: 'a', new_string: 'b' }); }
    const result = JSON.stringify({ n: ++n, pid: process.pid, said, allowed, resumed: args.includes('--resume'), copy: args.includes('--fork-session'), kept: !args.includes('--no-session-persistence'), folder: process.cwd(), settings: JSON.parse(after('--settings')) });
    print({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: result } } });
    print({ type: 'result', subtype: 'success', is_error: false, session_id: session, result });
  });
} else if (args[0] === '-p') { // node --test also starts this file by itself
  const [, { text: said }] = JSON.parse(await text(process.stdin)).message.content;
  const desk = args.includes('--mcp-config') && JSON.parse(after('--mcp-config')).mcpServers.krampus;
  const ask = async (method, params, password = process.env.KRAMPUS_PASSWORD) => {
    const res = await fetch(desk.url, { method: 'POST', headers: { authorization: desk.headers.Authorization.replace('${KRAMPUS_PASSWORD}', password) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    return res.ok ? (await res.json()).result : res.status;
  };
  const event = (e) => print({ type: 'stream_event', event: e });
  const turn = (words) => {
    event({ type: 'message_start', message: { model: 'claude-sonnet-5-6' } });
    event({ type: 'content_block_delta', delta: { type: 'text_delta', text: words } });
    event({ type: 'message_delta', delta: {}, usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 5 } });
  };
  const finish = (o) => print({ type: 'result', subtype: 'success', is_error: false, stop_reason: 'end_turn', result: '', ...o });
  const office = desk && said !== 'no tools' ? [{ name: 'krampus', status: 'connected' }] : [];
  const service = args.includes('--permission-prompt-tool') && { name: 'claude.ai Microsoft 365', status: said === 'signed out there' ? 'needs-auth' : 'connected' };
  print({ type: 'system', subtype: 'init', apiKeySource: 'none', mcp_servers: service ? [...office, service] : office });
  if (service) {
    const may = async (tool) => JSON.parse((await ask('tools/call', { name: 'may', arguments: { tool_name: tool, input: { q: 'jeff' }, tool_use_id: '1' } })).content[0].text);
    finish({ result: JSON.stringify({ strict: args.includes('--strict-mcp-config'), settings: JSON.parse(after('--settings')), prompt: after('--permission-prompt-tool'),
      read: await may('mcp__claude_ai_Microsoft_365__outlook_email_search'), send: await may('mcp__claude_ai_Microsoft_365__send_mail'), other: await may('mcp__claude_ai_Slack__search') }) });
  } else
  if (said === 'limit') {
    print({ type: 'assistant', error: 'rate_limit', message: {} });
    finish({ is_error: true, result: 'You’ve hit your session limit, resets 3pm' });
  } else if (said === 'signed out') {
    print({ type: 'assistant', error: 'authentication_failed', message: {} });
    finish({ is_error: true, result: 'Please run /login' });
  } else if (said === 'wait') setInterval(() => {}, 1000);
  else if (desk) {
    turn('Let me look.');
    const strange = await ask('tools/list', {}, 'guess');
    const { tools } = await ask('tools/list');
    const good = await ask('tools/call', { name: tools[0].name, arguments: { who: 'Omar' } });
    const bad = await ask('tools/call', { name: tools[0].name, arguments: {} });
    const words = JSON.stringify({ strange, good, bad });
    turn(words);
    finish({ result: words });
  } else if (args.includes('--json-schema')) {
    event({ type: 'message_start', message: { model: 'claude-sonnet-5-6' } });
    event({ type: 'content_block_start', content_block: { type: 'tool_use', name: 'StructuredOutput' } });
    for (const json of ['{"rep', 'ly": "On \\', '"it\\"', ', Bo', 'ss.", "tasks": ["Lo', 'go"]}']) event({ type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: json } });
    finish({ structured_output: { asked: JSON.parse(after('--json-schema')) } });
  }
  else finish({ result: JSON.stringify({ system: readFileSync(after('--system-prompt-file'), 'utf8'), effort: after('--effort'), tools: after('--tools'), console: process.env.ANTHROPIC_CONFIG_DIR ?? null, folder: existsSync(after('--system-prompt-file')) }) });
}
