// A tiny MCP server over standard input and output, written by hand so the tests need nothing else.
import readline from 'node:readline';

if (process.argv[2] !== 'serve') process.exit(); // node --test also starts this file by itself

const text = (t) => ({ content: [{ type: 'text', text: t }] });
const tool = (name, properties, extra) => ({ name, description: `${name} of the calendar`, inputSchema: { type: 'object', properties, required: Object.keys(properties) }, ...extra });
const s = { type: 'string' };
const tools = [tool('list_events', { day: s }, { annotations: { readOnlyHint: true } }), tool('add_event', { title: s }, { title: 'Add event' }), tool('picture', {}), tool('broken', {})];
const calls = {
  list_events: ({ day }) => text(`${process.env.WHO}: standup on ${day}`),
  add_event: ({ title }) => text(`added ${title}`),
  picture: () => ({ content: [{ type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' }] }),
  broken: () => ({ ...text('it broke'), isError: true }),
};
const answers = {
  initialize: (p) => ({ protocolVersion: p.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'calendar', version: '1' } }),
  'tools/list': () => ({ tools }),
  'tools/call': (p) => calls[p.name](p.arguments),
};
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id == null) return;
  const answer = answers[method];
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...(answer ? { result: answer(params) } : { error: { code: -32601, message: 'Unknown' } }) })}\n`);
});
