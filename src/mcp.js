// Connections to outside services (mail, chat, calendars and more) through the Model Context Protocol.
// A service is either an address on the web, with its own sign-in, or a program on this computer.
import { randomBytes } from 'node:crypto';
import { Client, StreamableHTTPClientTransport, UnauthorizedError } from '@modelcontextprotocol/client';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/client/stdio';
import { checkBaseURL } from './ai.js';
import { RULES, critical } from './rules.js';
import { comeBack } from './signin.js';
import { shellPath } from './shell.js';

const PORT = 38175;
/** Where a sign-in comes back to. Services that want their own app set up need to be told this address. */
export const BACK = `http://localhost:${PORT}/callback`;

const google = (id, name, does, scopes) => ({
  id, name, does, url: `https://${id}mcp.googleapis.com/mcp/v1`, client: true, family: 'google',
  scope: scopes.map((s) => `https://www.googleapis.com/auth/${s}`).join(' '), help: 'https://developers.google.com/workspace/guides/configure-mcp-servers',
  how: 'Google asks you to make your own sign-in once, free, in Google Cloud: a Web application client with the address below as redirect URI. Its ID and secret then work for every Google service here.',
});
// Asking for everything the program can do needs an administrator. These a person may allow for themselves, unless their company says otherwise.
const MICROSOFT = ['User.Read', 'Mail.ReadWrite', 'Mail.Send', 'Calendars.ReadWrite', 'Chat.ReadWrite', 'ChatMessage.Send', 'Team.ReadBasic.All', 'Channel.ReadBasic.All', 'ChannelMessage.Send'];
export const PRESETS = [
  google('gmail', 'Gmail', 'Read, search and draft mail', ['gmail.readonly', 'gmail.compose', 'gmail.modify']),
  google('calendar', 'Google Calendar', 'See and plan meetings', ['calendar.calendarlist.readonly', 'calendar.events.freebusy', 'calendar.events.readonly', 'calendar.events']),
  google('chat', 'Google Chat', 'Read and send messages', ['chat.spaces.readonly', 'chat.memberships.readonly', 'chat.messages.readonly', 'chat.messages.create', 'chat.users.readstate']),
  google('drive', 'Google Drive', 'Find and read files', ['drive.readonly', 'drive.file']),
  {
    id: 'microsoft', name: 'Microsoft 365', does: 'Outlook mail and calendar, Teams chats', command: 'npx', args: ['-y', '@softeria/ms-365-mcp-server@0.209.1', '--org-mode', '--allowed-scopes', MICROSOFT.join(' ')],
    help: 'https://github.com/softeria/ms-365-mcp-server', how: 'Runs a free, open-source program by Softeria on this computer. It needs Node.js. After connecting, press Sign in and enter the code Microsoft asks for. Your company may have to approve it.',
  },
  {
    id: 'slack', name: 'Slack', does: 'Search and send messages', url: 'https://mcp.slack.com/mcp', client: true, help: 'https://docs.slack.dev/ai/slack-mcp-server/',
    how: 'Slack accepts apps made in your own workspace. Make one with MCP and PKCE turned on, add the address below as redirect URL, and paste its client ID.',
  },
  { id: 'notion', name: 'Notion', does: 'Pages and databases', url: 'https://mcp.notion.com/mcp' },
  { id: 'linear', name: 'Linear', does: 'Issues and projects', url: 'https://mcp.linear.app/mcp' },
  { id: 'atlassian', name: 'Jira and Confluence', does: 'Tickets and pages', url: 'https://mcp.atlassian.com/v2/mcp' },
  { id: 'github', name: 'GitHub', does: 'Code, issues and pull requests', url: 'https://api.githubcopilot.com/mcp/', token: true, help: 'https://github.com/settings/personal-access-tokens', how: 'Needs a personal access token from GitHub. Give it only the repositories your team should reach.' },
];

/** Only web pages may be opened, whatever a service sends. */
export function openable(url) {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' && !(protocol === 'http:' && ['localhost', '127.0.0.1'].includes(hostname))) throw new Error('This service sent an unsafe sign-in address, so it was not opened.');
  return String(url);
}

/** Splits a command line into words, minding quotes. Nothing is expanded, since no shell is involved. */
export const words = (line) => [...line.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)].map((m) => m[1]?.replace(/\\(.)/g, '$1') ?? m[2] ?? m[3]);

/** What the MCP library needs to sign in, kept in the encrypted store. */
class SignIn {
  constructor(server, store) { Object.assign(this, { server, store }); }

  redirectUrl = BACK;
  sdkLogger = {};
  get clientMetadata() {
    return { client_name: 'Krampus', redirect_uris: [BACK], application_type: 'native', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', ...(this.server.scope && { scope: this.server.scope }) };
  }
  state() { return (this.sent = randomBytes(24).toString('base64url')); }
  clientInformation(ctx) {
    const { clientId, clientSecret, clients } = this.store.get();
    if (clientId) return { client_id: clientId, ...(clientSecret && { client_secret: clientSecret }), ...(ctx?.issuer && { issuer: ctx.issuer }) };
    return clients?.[ctx?.issuer ?? ''];
  }
  saveClientInformation(info, ctx) { this.store.set({ clients: { ...this.store.get().clients, [ctx?.issuer ?? '']: info } }); }
  tokens() { return this.store.get().tokens; }
  saveTokens(tokens) { this.store.set({ tokens: { refresh_token: this.store.get().tokens?.refresh_token, ...tokens } }); }
  redirectToAuthorization(url) {
    if (url.hostname === 'accounts.google.com') { url.searchParams.set('access_type', 'offline'); url.searchParams.set('prompt', 'consent'); } // or it signs you out every hour
    this.page = url;
  }
  saveCodeVerifier(v) { this.verifier = v; }
  codeVerifier() { return this.verifier; }
  saveDiscoveryState(d) { this.found = d; }
  discoveryState() { return this.found; }
  invalidateCredentials(what) {
    if (what === 'all' || what === 'tokens') this.store.set({ tokens: undefined });
    if (what === 'all' || what === 'client') this.store.set({ clients: undefined });
    if (what === 'all' || what === 'discovery') this.found = undefined;
  }
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'service';
/** Language models accept only plain objects at the top. */
function shape(schema = {}) {
  const { $schema, anyOf, oneOf, allOf, ...rest } = schema;
  return { ...rest, type: 'object', properties: rest.properties ?? {}, required: Array.isArray(rest.required) ? rest.required : [] };
}
const FEW = 40; // more tools than this are looked up when needed, to keep every request small

export const concerns = (scope, me) => !scope || scope === 'all' || scope === `dept:${me.dept}` || scope === `person:${me.name}`;

/** The boss's choice for one tool, else for the service. */
export const ruleFor = (server, tool) => [server.rules?.[tool.name], server.mode].find((r) => RULES.includes(r)) ?? 'ask';

/** Turns what a tool sent back into words and pictures. */
export function unpack(result) {
  const text = [];
  const images = [];
  for (const c of result.content ?? []) {
    if (c.type === 'text') text.push(c.text);
    else if (c.type === 'image' && /^image\/(png|jpeg|gif|webp)$/.test(c.mimeType)) images.push({ media: c.mimeType, data: c.data });
    else if (c.type === 'resource' && c.resource.text != null) text.push(c.resource.text);
    else if (c.type === 'resource_link') text.push(`${c.name}: ${c.uri}`);
    else text.push(`(${c.type} left out)`);
  }
  if (!text.length && result.structuredContent !== undefined) text.push(JSON.stringify(result.structuredContent));
  const said = text.join('\n') || 'Done.';
  if (result.isError) throw new Error(said);
  return images.length ? { text: said, images } : said;
}

export class Connections {
  live = new Map(); // id -> { state, error, client, tools }

  /** list() gives the saved services. store(id) reads and writes one service's secrets. changed() tells the page. */
  constructor({ list, store, changed, version }) { Object.assign(this, { list, store, changed, version }); }

  /** For the settings page: everything but the secrets. */
  describe() {
    return this.list().map(({ id, name, url, command, args, on, mode, scope, scopeOf, preset, rules }) => {
      const { state = on ? 'off' : 'paused', error, tools = [] } = this.live.get(id) ?? {};
      return { id, name, at: url ?? [command, ...args].join(' '), local: !!command, on, mode, scope: scopeOf ?? 'all', preset, state, error, signedIn: !!this.store(id).get().tokens, login: tools.some((t) => t.name === 'login'),
        tools: tools.map((t) => ({ name: t.name, title: t.title, does: t.description, rule: rules?.[t.name] ?? '', now: ruleFor({ mode, rules }, t) })) };
    });
  }

  /** io = { open, signal } allows a browser sign-in. Without it, a service that wants one just says so. */
  async open(id, io) {
    const server = this.list().find((s) => s.id === id);
    if (!server?.on) return;
    await this.close(id);
    const entry = { state: 'busy', tools: [] };
    this.live.set(id, entry);
    this.changed();
    try {
      const client = await (server.command ? this.start(server, entry) : this.dial(server, io));
      if (this.live.get(id) !== entry) return void client.close(); // switched off meanwhile
      entry.client = client;
      client.onclose = () => { if (this.live.get(id) === entry && entry.state === 'on') { entry.state = 'off'; this.changed(); } };
      entry.tools = await this.toolsOf(server, client);
      entry.state = 'on';
    } catch (err) {
      entry.client?.close().catch(() => {});
      entry.state = err instanceof UnauthorizedError || err.signingIn ? 'signin' : 'error';
      entry.error = err instanceof UnauthorizedError ? undefined
        : /dynamic client registration/i.test(err.message) ? 'This service needs a client ID of your own. Open its page to make one, then add it here.'
          : err.code === 'ENOENT' ? `“${server.command}” is not on this computer. Install it first.` : `${err.message}${entry.said ? ` ${entry.said.trim().split('\n').slice(-3).join(' ')}` : ''}`.slice(0, 400);
    }
    this.changed();
    return entry;
  }

  async start(server, entry) {
    const { env } = this.store(server.id).get();
    const transport = new StdioClientTransport({ command: server.command, args: server.args, env: { ...getDefaultEnvironment(), PATH: await shellPath(), ...env }, stderr: 'pipe' });
    transport.stderr?.on('data', (d) => (entry.said = ((entry.said ?? '') + d).slice(-1000)));
    const client = new Client({ name: 'Krampus', version: this.version });
    try { await client.connect(transport, { timeout: 120_000 }); } catch (err) { client.close().catch(() => {}); throw err; } // the first start may download the program
    return client;
  }

  async dial(server, io) {
    const store = this.store(server.id);
    const { token } = store.get();
    const auth = new SignIn(server, store);
    const transport = () => new StreamableHTTPClientTransport(new URL(checkBaseURL(server.url)), token ? { requestInit: { headers: { authorization: `Bearer ${token}` } } } : { authProvider: auth });
    const client = () => new Client({ name: 'Krampus', version: this.version });
    let line = transport();
    const first = client();
    try { await first.connect(line); return first; } catch (err) {
      if (token && (err instanceof UnauthorizedError || err.code === 401 || err.status === 401)) throw new Error('The service did not accept this token.');
      if (!(err instanceof UnauthorizedError) || !io || !auth.page) throw err;
    }
    try {
      const back = await comeBack('/callback', () => openable(auth.page), { ...io, port: PORT });
      if (back.get('state') !== auth.sent) throw new Error('That sign-in did not start here. Try again.');
      await line.finishAuth(back);
    } catch (err) { throw Object.assign(err, { signingIn: true }); }
    line = transport();
    const again = client();
    await again.connect(line);
    return again;
  }

  async toolsOf(server, client) {
    const out = [];
    let cursor;
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined);
      out.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor && out.length < 1000);
    const used = new Set();
    return out.map((t) => {
      let full = `${slug(server.name).slice(0, 20)}__${t.name.replace(/[^\w-]/g, '_')}`.slice(0, 60);
      while (used.has(full)) full += '_';
      used.add(full);
      return { name: t.name, full, title: t.title ?? t.annotations?.title ?? t.name.replace(/[_-]+/g, ' '), description: (t.description ?? '').slice(0, 2000), schema: shape(t.inputSchema), reads: t.annotations?.readOnlyHint === true };
    });
  }

  async close(id) {
    const entry = this.live.get(id);
    this.live.delete(id);
    await entry?.client?.close().catch(() => {});
  }
  closeAll() { return Promise.all([...this.live.keys()].map((id) => this.close(id))); }

  /** Picks up services that dropped out, without keeping anyone waiting for long. */
  ready() {
    const lost = this.list().filter((s) => s.on && (this.live.get(s.id)?.state ?? 'off') === 'off');
    return lost.length ? Promise.race([Promise.all(lost.map((s) => this.open(s.id))), new Promise((r) => setTimeout(r, 8000))]) : null;
  }

  async use(id, name, input, signal) {
    const { client, state } = this.live.get(id) ?? {};
    if (state !== 'on') throw new Error('This service is not connected right now. The boss can check it under Settings, Connections.');
    return unpack(await client.callTool({ name, arguments: input }, { signal, timeout: 5 * 60_000 }));
  }

  /** The tools one colleague may use, each asking the boss first where the rules say so. */
  tools(me, gate, signal) {
    const all = this.list().filter((s) => s.on && concerns(s.scopeOf, me)).flatMap((s) => (this.live.get(s.id)?.state === 'on' ? this.live.get(s.id).tools : []).map((t) => {
      const rule = () => { const now = this.list().find((x) => x.id === s.id); return now?.on ? ruleFor(now, t) : 'never'; };
      return rule() === 'never' ? null : {
        name: t.full, description: `${s.name}: ${t.description || t.title}`, schema: t.schema, step: () => `Using ${s.name}: ${t.title}`,
        run: (input) => gate.pass(rule, { key: `${s.id}/${t.name}`, all: `“${t.title}” in ${s.name}`, what: `Use ${s.name}: ${t.title}`, detail: Object.keys(input).length ? JSON.stringify(input, null, 2) : '', critical: critical.tool(t) }, () => this.use(s.id, t.name, input, signal)),
      };
    }).filter(Boolean));
    return all.length > FEW ? lookUp(all) : all;
  }
}

const READS = new Set('get list search find read fetch query view show lookup look resolve describe count check'.split(' '));
const WRITES = new Set('create add send post put patch update edit set write delete remove move copy reply forward draft upload invite cancel accept decline respond run execute merge close reopen archive share label mark save publish schedule apply replace insert transition assign pay buy start stop'.split(' '));
/** Claude Code tells only the names of the tools, so those have to do. When in doubt it is not reading, and gets a second look. */
export function onlyReads(name) {
  const parts = name.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().split(/[\W_]+/);
  return parts.some((w) => READS.has(w)) && !parts.some((w) => WRITES.has(w));
}
/**
 * One tool for everything the boss connected to their Claude Code.
 * ruleOf(service) is the boss's choice. ask(service, request, may) has Claude Code do it.
 */
export function throughClaude(list, gate, ruleOf, ask) {
  const names = list.map((s) => s.title);
  return {
    name: 'use_service',
    description: `Use something the boss connected to their Claude: ${names.join(', ')}. Say in plain words what to look up or do there. It knows only what you write, so give every detail: who, what, which dates, and what you want back. Works also when another connection to the same service here is signed out.`,
    schema: { type: 'object', properties: { service: { type: 'string', enum: names }, request: { type: 'string', description: 'What to do there, such as "List my unread mail since Monday: sender, time, subject and what each one wants"' } }, required: ['service', 'request'], additionalProperties: false },
    step: (i) => `Using ${i.service}`,
    async run({ service: title, request }) {
      const s = list.find((x) => x.title === title);
      if (!s) throw new Error(`There is no ${title}. There is: ${names.join(', ')}.`);
      return ask(s, request, (tool, input) => {
        const what = tool.replace(/[_-]+/g, ' ');
        return gate.pass(() => ruleOf(s), { key: `claude:${s.name}/${tool}`, all: `“${what}” in ${title}`, what: `Use ${title}: ${what}`, detail: Object.keys(input ?? {}).length ? JSON.stringify(input, null, 2) : '', critical: critical.tool({ name: tool, reads: onlyReads(tool) }) }, () => {});
      });
    },
  };
}

/** Two tools that stand in for hundreds: find one, then use it. */
export function lookUp(all) {
  const score = (t, asked) => asked.reduce((n, w) => n + (t.name.toLowerCase().includes(w) ? 3 : 0) + (t.description.toLowerCase().includes(w) ? 1 : 0), 0);
  const services = [...new Set(all.map((t) => t.description.split(':')[0]))].join(', ');
  return [
    {
      name: 'find_tools', description: `Find tools for the services the office is connected to: ${services}. Returns names, what they do and the input they take. Then use one with use_tool.`,
      schema: { type: 'object', properties: { query: { type: 'string', description: 'What you want to do, such as "list calendar events" or "send mail"' } }, required: ['query'], additionalProperties: false },
      step: (i) => `Looking for a tool to ${i.query}`,
      run: async ({ query }) => {
        const asked = query.toLowerCase().split(/\W+/).filter((w) => w.length > 2).map((w) => w.replace(/s$/, ''));
        const best = all.map((t) => [score(t, asked), t]).filter(([n]) => n).sort(([a], [b]) => b - a).slice(0, 10);
        return best.map(([, t]) => JSON.stringify({ name: t.name, description: t.description.slice(0, 500), input: t.schema })).join('\n') || 'No tool matches. Try other words.';
      },
    },
    {
      name: 'use_tool', description: 'Use a tool you found with find_tools.',
      schema: { type: 'object', properties: { name: { type: 'string', description: 'Exact name from find_tools' }, input: { type: 'object', description: 'Its input, following the schema find_tools gave' } }, required: ['name', 'input'], additionalProperties: false },
      step: (i) => all.find((t) => t.name === i.name)?.step(i.input) ?? 'Using a tool',
      run: ({ name, input }) => { const t = all.find((x) => x.name === name); if (!t) throw new Error(`No tool called ${name}. Look it up with find_tools.`); return t.run(input); },
    },
  ];
}
