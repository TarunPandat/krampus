// Talks to language models. Claude goes through the Anthropic SDK and OpenAI through its Responses API:
// a ChatGPT plan allows nothing else, and newer models think and use tools together only there.
// A Claude plan is used by running the owner's own Claude Code, see claudecode.js. Codex and the other coding agents work the same way.
// Everyone else speaks the OpenAI chat-completions dialect.
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { AGENTS, acpModels, runAcp } from './acp.js';
import { checkClaudeCode, runClaudeCode } from './claudecode.js';
import { codexModels, runCodex } from './codex.js';

const OWN = (name) => `Krampus runs the ${name} that you installed on this computer and signed in to yourself, and never sees that sign-in.`;
export const PROVIDERS = [
  {
    id: 'claude', name: 'Claude', env: 'ANTHROPIC_API_KEY', signIn: 'Sign in with Claude Console', keyUrl: 'https://platform.claude.com/settings/keys',
    usageUrl: 'https://platform.claude.com/usage', billingUrl: 'https://platform.claude.com/spending/billing', models: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'],
    hint: 'Opens your browser at the Claude Console, which bills for use. The first time, Krampus also fetches Anthropic’s small sign-in helper (12 MB). To use a Claude plan instead, connect Claude Code below. Max, Ultra and Team plans also include monthly Console credits you can claim on claude.ai under Settings, Billing.',
  },
  {
    id: 'claudecode', name: 'Claude Code', program: true, keyless: true, models: ['sonnet', 'opus', 'haiku', 'fable'], usageUrl: 'https://claude.ai/settings/usage',
    hint: 'Uses your Claude plan. Krampus runs the Claude Code that you installed on this computer and signed in to yourself, and never sees that sign-in. Your team and your own Claude Code share the plan’s limits. With a company plan, ask your admin first.',
  },
  {
    id: 'codex', name: 'Codex', program: true, keyless: true, models: [], usageUrl: 'https://chatgpt.com/codex/settings/usage',
    hint: 'Uses your ChatGPT plan, or the key Codex is set up with. Krampus runs the Codex that you installed on this computer and signed in to yourself, and never sees that sign-in.',
  },
  {
    id: 'antigravity', name: 'Antigravity', program: true, keyless: true, models: [],
    hint: `Google’s coding agent with the Gemini models, for a Google account with or without a paid plan. ${OWN('Antigravity CLI')}`,
  },
  {
    id: 'geminicli', name: 'Gemini CLI', program: true, keyless: true, models: [],
    hint: `Google keeps this one for companies with Gemini Code Assist, and for paid keys. With any other Google account, use Antigravity. ${OWN('Gemini CLI')}`,
  },
  {
    id: 'qwencode', name: 'Qwen Code', program: true, keyless: true, models: [],
    hint: `Uses the plan or key that Qwen Code is set up with. ${OWN('Qwen Code')}`,
  },
  {
    id: 'grok', name: 'Grok Build', program: true, keyless: true, models: [],
    hint: `The coding agent of xAI, which Cursor has become part of. ${OWN('Grok Build')}`,
  },
  {
    id: 'cursor', name: 'Cursor', program: true, keyless: true, models: [],
    hint: `For the older Cursor command line, cursor-agent. Cursor now points to Grok Build instead. ${OWN('Cursor')}`,
  },
  {
    id: 'chatgpt', name: 'ChatGPT', signIn: 'Continue with ChatGPT', signInOnly: true, baseURL: 'https://api.openai.com/v1', usageUrl: 'https://chatgpt.com/settings/usage',
    hint: 'Uses your ChatGPT Plus or Pro plan. OpenAI allows this for open-source apps that run on your own computer, but not with Free, Go or work accounts.',
  },
  { id: 'openai', name: 'OpenAI', env: 'OPENAI_API_KEY', baseURL: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', usageUrl: 'https://platform.openai.com/usage', billingUrl: 'https://platform.openai.com/settings/organization/billing/overview' },
  {
    id: 'openrouter', name: 'OpenRouter', env: 'OPENROUTER_API_KEY', signIn: 'Sign in with OpenRouter', baseURL: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/settings/keys', usageUrl: 'https://openrouter.ai/activity', billingUrl: 'https://openrouter.ai/credits',
    hint: 'One sign-in for Claude, OpenAI, Qwen, Gemini, DeepSeek and hundreds more, paid from one OpenRouter balance.',
  },
  {
    id: 'qwen', name: 'Qwen', env: 'DASHSCOPE_API_KEY', baseURL: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    keyUrl: 'https://modelstudio.console.alibabacloud.com/',
    hint: 'Qwen has no sign-in for other apps, so it needs a key. To use Qwen by signing in, choose OpenRouter. Keys belong to one region: for a China account use https://dashscope.aliyuncs.com/compatible-mode/v1.',
  },
  { id: 'gemini', name: 'Gemini', env: 'GEMINI_API_KEY', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/', keyUrl: 'https://aistudio.google.com/apikey' },
  { id: 'ollama', name: 'Ollama', baseURL: 'http://localhost:11434/v1', keyless: true, hint: 'Runs models on this computer. Start Ollama first. No key needed.' },
  { id: 'custom', name: 'Other', baseURL: '', keyless: true, hint: 'Any service with an OpenAI-compatible address, such as DeepSeek, Groq, Mistral or LM Studio.' },
];

/** Keys may only travel over https, or to this computer. */
export function checkBaseURL(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('That address is not a valid URL.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('Use an https address. Plain http works only for this computer.');
  }
  return value;
}

/** link.key is a string, or a function that fetches a fresh one. */
async function client(link) {
  const key = typeof link.key === 'function' ? await link.key() : link.key;
  return link.id === 'claude'
    ? new Anthropic(key ? { apiKey: key } : {}) // no key: environment or `ant auth login`
    : new OpenAI({ apiKey: key || 'none', baseURL: checkBaseURL(link.baseURL) });
}

/** Lists models as { id, name }. Doubles as the check that a key works. */
export async function listModels(link) {
  if (link.id === 'codex') return codexModels(link);
  if (AGENTS[link.id]) return acpModels(link);
  if (link.id === 'claudecode') {
    await checkClaudeCode(link);
    return PROVIDERS.find((p) => p.id === link.id).models.map((id) => ({ id, name: `Claude ${id[0].toUpperCase()}${id.slice(1)}, newest` })); // it always runs the newest of each
  }
  const api = await client(link);
  if (link.id === 'chatgpt') { // this sign-in gets its own list, in its own shape
    const { models } = await api.get('/models');
    return models.filter((m) => m.visibility === 'list').map((m) => ({ id: m.slug, name: m.display_name }));
  }
  const out = [];
  for await (const m of api.models.list()) out.push({ id: m.id, name: m.display_name ?? m.name ?? m.id });
  return out;
}

export class Stopped extends Error {}

const PLAN_ERRORS = {
  subscription_sharing_usage_limit_exceeded: 'Your ChatGPT plan has reached its usage limit. See chatgpt.com/settings/usage.',
  subscription_sharing_user_not_eligible: 'This ChatGPT account cannot be used by other apps. It needs a Plus or Pro plan.',
  subscription_sharing_unsupported_capability: 'ChatGPT plans do not support part of this request. Use an OpenAI key instead.',
  subscription_sharing_usage_unavailable: 'ChatGPT could not check your plan just now. Try again soon.',
};

const NO_CREDIT = ['insufficient_quota', 'credit_balance_exhausted', 'billing_not_active'];

/** Plain words for the boss, whether another provider could help, and the page where it can be put right. */
export function explain(err, asked = 'The AI') {
  const name = err?.provider ?? asked; // a backup may have been the last to fail
  if (err instanceof Stopped || err?.name === 'AbortError' || err instanceof Anthropic.APIUserAbortError || err instanceof OpenAI.APIUserAbortError) {
    return { stopped: true, message: 'Stopped.' };
  }
  const say = (message, canSwitch = true) => ({ message, canSwitch });
  if (err?.plain) return say(err.message);
  const status = err?.status;
  if (PLAN_ERRORS[err?.code]) return say(PLAN_ERRORS[err.code]);
  if (status === 401 || status === 403) return say(`${name} did not accept the sign-in or key. Check it under Settings, AI.`);
  if (status === 402 || NO_CREDIT.includes(err?.code) || /credit balance is too low/i.test(err?.message)) {
    const link = PROVIDERS.find((p) => p.name === name)?.billingUrl;
    return { ...say(name === 'Claude'
      ? 'Your Claude Console account has no credit left. Add some on its billing page. Max, Ultra and Team plans include credit every month: claim it on claude.ai under Settings, Billing.'
      : `Your ${name} account has no credit left. Add some${link ? ' on its billing page' : ''}, or connect another AI.`), link, broke: true };
  }
  if (status === 404) return say(`${name} does not know that model. Pick another under Settings, AI.`);
  if (status === 429) return say(`${name} is at its rate or spending limit. Wait a little, or connect a backup.`);
  if (status >= 500) return say(`${name} is overloaded or down right now. Try again soon.`);
  if (err instanceof Anthropic.APIConnectionError || err instanceof OpenAI.APIConnectionError) {
    return say(`Could not reach ${name}. Check your internet connection${name === 'Ollama' ? ' and that Ollama is running' : ''}.`);
  }
  return say(`${name}: ${err?.message ?? err}`, status === 400);
}

// ---------- counting ----------
// Dollars per million tokens: new input, output, input read from cache.
const PRICES = {
  'claude-fable-5-2': [8, 40, 0.2], 'claude-opus-5-6': [4, 20, 0.2], 'claude-opus-5-5': [4, 20, 0.2], 'claude-opus-5': [5, 25, 0.5], 'claude-opus-4-8': [5, 25, 0.5],
  'claude-sonnet-5-6': [2, 10, 0.1], 'claude-sonnet-5-5': [2, 10, 0.1], 'claude-sonnet-5': [2, 10, 0.2], 'claude-haiku-5-5': [0.1, 0.5, 0.01],
};
/** What one Claude request cost, or null for a model without a known price. */
export function claudeCost(model, u) {
  const price = PRICES[model];
  if (!price) return null;
  const [fresh, written, read] = [u.input_tokens ?? 0, u.cache_creation_input_tokens ?? 0, u.cache_read_input_tokens ?? 0];
  const long = model === 'claude-haiku-5-5' && fresh + written + read > 100_000 ? 5 : 1;
  const tokens = ((fresh + written * 1.25) * price[0] + read * price[2] + (u.output_tokens ?? 0) * price[1]) * long;
  return tokens / 1e6 + (u.server_tool_use?.web_search_requests ?? 0) * 0.01;
}

/** The provider's own limits, from the headers it sends with each answer. */
function limitsFrom(headers, prefix) {
  const read = (kind) => {
    const get = (part) => headers.get(prefix === 'x-ratelimit' ? `${prefix}-${part}-${kind}` : `${prefix}-${kind}-${part}`);
    const limit = Number(get('limit'));
    if (!limit) return null;
    const reset = get('reset') ?? '';
    const wait = [...reset.matchAll(/([\d.]+)(ms|h|m|s)/g)].reduce((n, [, v, unit]) => n + v * { ms: 1, s: 1e3, m: 6e4, h: 36e5 }[unit], 0);
    return { limit, remaining: Number(get('remaining')), reset: prefix === 'x-ratelimit' ? Date.now() + wait : Date.parse(reset) || null };
  };
  const out = { requests: read('requests'), tokens: read('tokens') };
  return out.requests || out.tokens ? { ...out, at: Date.now() } : null;
}

// ---------- shared pieces ----------
export const MAX_TURNS = 120; // real coding takes many small steps
const MAX_RESULT = 60_000; // characters one tool may hand back
const TOO_LONG = 'The answer was too long and got cut off. Split it into smaller tasks.';
export const TOO_MANY = 'This took too many steps. Split it into smaller tasks.';

const TYPES = { string: (v) => typeof v === 'string', boolean: (v) => typeof v === 'boolean', number: Number.isFinite, integer: Number.isInteger, array: Array.isArray, object: (v) => typeof v === 'object' && v !== null && !Array.isArray(v) };
/** Names of the inputs that are missing or of the wrong kind. */
export function invalid({ required = [], properties = {} }, input) {
  if (!TYPES.object(input)) return ['everything (not valid JSON)'];
  const wrong = Object.entries(properties).filter(([k, p]) => input[k] !== undefined && TYPES[p?.type] && !TYPES[p.type](input[k])).map(([k]) => k);
  return [...new Set([...required.filter((k) => input[k] === undefined), ...wrong])];
}
/** A tool answers with text, or with { text, images: [{ media, data }] }. */
export async function useTool(tools, name, input, onStep) {
  const tool = tools.find((t) => t.name === name);
  const missing = tool ? invalid(tool.schema, input) : [];
  if (!tool || missing.length) return { error: true, text: tool ? `Missing or invalid: ${missing.join(', ')}` : `No tool called ${name}` };
  onStep(tool.step(input));
  try {
    const out = await tool.run(input);
    const { text, images } = typeof out === 'string' ? { text: out } : out;
    return { text: text.length > MAX_RESULT ? `${text.slice(0, MAX_RESULT)}\n[${text.length - MAX_RESULT} more characters left out]` : text, images };
  } catch (err) {
    if (err instanceof Stopped || err?.name === 'AbortError') throw err;
    return { error: true, text: err.message };
  }
}
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']; // how hard a model thinks
// Not every model knows every level. When one is turned down, ask for less, and in the end leave it to the model.
// ponytail: found out again for each job, remember it per model if those extra requests ever matter.
const LOWER = { max: 'xhigh', xhigh: 'high' };
const tooHard = (err, effort) => effort && err?.status === 400 && /effort|thinking level|support (thinking|reasoning)/i.test(`${err.param} ${err.message}`);
export const parseJSON = (text) => JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
// ponytail: JSON by instruction outside Claude, since many compatible services lack response_format json_schema.
export const jsonRules = (schema) => (schema ? `\n\nReply with one JSON object only, matching this JSON Schema:\n${JSON.stringify(schema)}` : '');
const parsed = (text) => { try { return JSON.parse(text || '{}'); } catch { return null; } }; // null is reported to the model as invalid input

const SEEN = 'The pictures from the tools you just used:';

/** Messages may hold files: { type: 'file', name, media, data } with base64 data. */
export const convert = (messages, file) => messages.map((m) => (typeof m.content === 'string' ? m : { ...m, content: m.content.map((p) => (p.type === 'file' ? file(p) : file({ ...p, type: 'text' }))) }));
export const forClaude = (p) => (p.type === 'text' ? p : { type: p.media === 'application/pdf' ? 'document' : 'image', source: { type: 'base64', media_type: p.media, data: p.data } });
const forChat = (p) => {
  if (p.type === 'text') return p;
  if (p.media === 'application/pdf') throw new Error('Scanned PDFs need Claude to read them. Connect Claude, or add a version with real text.');
  return { type: 'image_url', image_url: { url: `data:${p.media};base64,${p.data}` } };
};
const forResponses = (p) => (p.type === 'text' ? { type: 'input_text', text: p.text } : p.media === 'application/pdf'
  ? { type: 'input_file', filename: p.name, file_data: `data:${p.media};base64,${p.data}` }
  : { type: 'input_image', image_url: `data:${p.media};base64,${p.data}`, detail: 'auto' });

// ---------- Claude ----------
async function runClaude(link, { system, messages, tools = [], search, schema, effort = 'medium', signal, onText, onStep, onUsage, onLimits }) {
  const api = await client(link);
  effort = link.effort ?? effort;
  const haiku = link.model.includes('haiku');
  const thread = convert(messages, forClaude);
  const sources = new Map();
  let container;
  let retried = false;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const stream = api.beta.messages.stream(
      {
        model: link.model,
        max_tokens: 64000,
        system,
        messages: thread,
        cache_control: { type: 'ephemeral' },
        output_config: { ...(effort && { effort }), ...(schema && { format: { type: 'json_schema', schema } }) },
        tools: [
          ...tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema, eager_input_streaming: true })),
          ...(search ? [{ type: 'web_search_20260318', name: 'web_search', max_uses: 6 }] : []),
        ],
        ...(container && { container }),
        // A declined request is retried on the model Anthropic recommends. Haiku has no such fallback.
        ...(!haiku && { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      },
      { signal },
    );
    stream.on('text', (delta) => onText(delta));
    stream.on('streamEvent', (e) => {
      if (e.type === 'content_block_start' && e.content_block.type === 'server_tool_use') onStep('Searching the web');
    });
    let msg;
    try {
      msg = await stream.finalMessage();
    } catch (err) {
      if (tooHard(err, effort)) { effort = LOWER[effort]; continue; }
      // Not an API error: a tool input that was not valid JSON, or a dropped stream. Try that turn once more.
      if (err instanceof Anthropic.APIError || signal?.aborted || retried) throw err;
      retried = true;
      continue;
    }
    const u = msg.usage;
    onUsage({ provider: link.id, model: msg.model, input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), output: u.output_tokens ?? 0, cost: claudeCost(msg.model, u) });
    if (stream.response) onLimits(link.id, limitsFrom(stream.response.headers, 'anthropic-ratelimit'));
    container = msg.container?.id ?? container;
    const texts = msg.content.filter((b) => b.type === 'text');
    for (const c of texts.flatMap((b) => b.citations ?? [])) if (c.url) sources.set(c.url, c.title || c.url);
    switch (msg.stop_reason) {
      case 'end_turn':
      case 'stop_sequence': {
        if (schema) return parseJSON(texts.at(-1).text);
        const links = [...sources].map(([url, title]) => `- [${title.replace(/[[\]]/g, '')}](${url})`);
        return texts.map((b) => b.text).join('') + (links.length ? `\n\n**Sources**\n\n${links.join('\n')}` : '');
      }
      case 'pause_turn':
        thread.push({ role: 'assistant', content: msg.content });
        break;
      case 'tool_use': {
        thread.push({ role: 'assistant', content: msg.content });
        const results = await Promise.all(
          msg.content.filter((b) => b.type === 'tool_use').map(async (b) => {
            const r = await useTool(tools, b.name, b.input, onStep);
            const content = r.images ? [{ type: 'text', text: r.text }, ...r.images.map(forClaude)] : r.text;
            return { type: 'tool_result', tool_use_id: b.id, content, ...(r.error && { is_error: true }) };
          }),
        );
        thread.push({ role: 'user', content: results });
        onText('', true);
        break;
      }
      case 'refusal':
        throw new Error('Claude declined this request. Try wording it differently.');
      case 'max_tokens':
        throw new Error(TOO_LONG);
      case 'schema_enforcement_failed':
        if (retried) throw new Error('Claude could not produce a usable plan. Try again.');
        retried = true;
        break;
      default:
        throw new Error(`Claude stopped early (${msg.stop_reason}).`);
    }
  }
  throw new Error(TOO_MANY);
}

// ---------- everyone else ----------
/** Runs turns until there is an answer. ask(thread) returns { text, calls, echo }: echo is what to add to the thread. */
async function converse(link, { tools = [], schema, onText, onStep }, thread, ask, answerFor, showing) {
  let retried = false;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const { text, calls, echo } = await ask(thread);
    if (calls.length) {
      thread.push(...echo);
      const seen = [];
      for (const c of calls) {
        const r = await useTool(tools, c.name, parsed(c.args), onStep);
        thread.push(answerFor(c.id, r.error ? `Error: ${r.text}` : r.text));
        seen.push(...(r.images ?? []));
      }
      if (seen.length) thread.push(showing(seen)); // these services take pictures only in a message of their own
      onText('', true);
      continue;
    }
    if (!text.trim()) throw new Error(`${link.name} sent back an empty answer. Try again.`);
    if (!schema) return text;
    const found = (() => { try { return parseJSON(text); } catch { return null; } })();
    if (found) return found;
    if (retried) throw new Error(`${link.name} could not produce a usable plan. Try again or pick a stronger model.`);
    retried = true;
    onText('', true);
  }
  throw new Error(TOO_MANY);
}

async function runCompatible(link, opts) {
  const { system, messages, tools = [], schema, signal, onText, onUsage, onLimits } = opts;
  const api = await client(link);
  let counted = true; // most services report usage when asked; a few reject the question
  let { effort } = link;
  const ask = async (thread) => {
    const request = () => api.chat.completions.create(
      {
        model: link.model,
        messages: thread,
        stream: true,
        ...(counted && { stream_options: { include_usage: true } }),
        ...(effort && { reasoning_effort: effort }),
        ...(tools.length && { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })) }),
      },
      { signal },
    ).withResponse();
    let answer;
    while (!answer) {
      try { answer = await request(); } catch (err) {
        if (tooHard(err, effort)) effort = LOWER[effort];
        else if (err?.status === 400 && counted && /stream_options/.test(err.message)) counted = false;
        else throw err;
      }
    }
    onLimits(link.id, limitsFrom(answer.response.headers, 'x-ratelimit'));
    let text = '';
    let reasoning = '';
    let finish;
    let usage;
    const calls = [];
    for await (const chunk of answer.data) {
      usage = chunk.usage ?? usage;
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      finish = choice.finish_reason ?? finish;
      const d = choice.delta ?? {};
      if (d.content) { text += d.content; onText(d.content); }
      if (d.reasoning_content) reasoning += d.reasoning_content;
      for (const c of d.tool_calls ?? []) {
        const call = (calls[c.index ?? 0] ??= { id: '', type: 'function', function: { name: '', arguments: '' } });
        if (c.id) call.id = c.id;
        if (c.function?.name) call.function.name ||= c.function.name;
        if (c.function?.arguments) call.function.arguments += c.function.arguments;
      }
    }
    if (usage) onUsage({ provider: link.id, model: link.model, input: usage.prompt_tokens ?? 0, output: usage.completion_tokens ?? 0, cost: usage.cost ?? (link.free ? 0 : null) });
    if (finish === 'length') throw new Error(TOO_LONG);
    if (finish === 'content_filter') throw new Error(`${link.name} declined this request. Try wording it differently.`);
    const asked = calls.filter(Boolean);
    return {
      text, calls: asked.map((c) => ({ id: c.id, name: c.function.name, args: c.function.arguments })),
      // Some thinking models need their reasoning handed back during a tool loop.
      echo: [{ role: 'assistant', content: text || null, tool_calls: asked, ...(reasoning && { reasoning_content: reasoning }) }],
    };
  };
  return converse(link, opts, [{ role: 'system', content: system + jsonRules(schema) }, ...convert(messages, forChat)], ask, (id, content) => ({ role: 'tool', tool_call_id: id, content }), (images) => ({ role: 'user', content: [{ type: 'text', text: SEEN }, ...images.map(forChat)] }));
}

/** OpenAI, by key or with a ChatGPT plan: streamed, nothing stored. */
async function runResponses(link, opts) {
  const { system, messages, tools = [], schema, signal, onText, onUsage, onLimits } = opts;
  let keepReasoning = true;
  let { effort } = link;
  const ask = async (thread) => {
    const api = await client(link); // the sign-in may have been renewed since the last turn
    const request = () => api.responses.create(
      {
        model: link.model, instructions: system + jsonRules(schema), store: false, stream: true,
        input: keepReasoning ? thread : thread.filter((x) => x.type !== 'reasoning'),
        ...(keepReasoning && { include: ['reasoning.encrypted_content'] }),
        ...(effort && { reasoning: { effort } }),
        ...(tools.length && { tools: tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.schema, strict: false })) }),
      },
      { signal },
    ).withResponse();
    let answer;
    while (!answer) {
      try { answer = await request(); } catch (err) {
        if (tooHard(err, effort)) effort = LOWER[effort];
        else if (err?.status === 400 && keepReasoning && /include|reasoning|encrypted/i.test(`${err.param} ${err.message}`)) keepReasoning = false;
        else throw err;
      }
    }
    onLimits(link.id, limitsFrom(answer.response.headers, 'x-ratelimit'));
    for await (const e of answer.data) {
      if (e.type === 'response.output_text.delta') onText(e.delta);
      if (e.type === 'error') throw Object.assign(new Error(e.message), { code: e.code });
      if (e.type === 'response.failed') throw Object.assign(new Error(e.response.error?.message ?? 'The answer failed.'), { code: e.response.error?.code });
      if (e.type === 'response.incomplete') throw new Error(e.response.incomplete_details?.reason === 'max_output_tokens' ? TOO_LONG : `${link.name} declined this request. Try wording it differently.`);
      if (e.type !== 'response.completed') continue;
      const { output, usage } = e.response;
      if (usage) onUsage({ provider: link.id, model: link.model, input: usage.input_tokens, output: usage.output_tokens, cost: null, ...(link.id === 'chatgpt' && { plan: true }) });
      return {
        text: output.filter((x) => x.type === 'message').flatMap((x) => x.content).map((c) => c.text ?? c.refusal ?? '').join(''),
        calls: output.filter((x) => x.type === 'function_call').map((x) => ({ id: x.call_id, name: x.name, args: x.arguments })),
        echo: output,
      };
    }
    throw new Error(`${link.name} stopped before finishing. Try again.`);
  };
  return converse(link, opts, convert(messages, forResponses), ask, (id, output) => ({ type: 'function_call_output', call_id: id, output }), (images) => ({ role: 'user', content: [{ type: 'input_text', text: SEEN }, ...images.map(forResponses)] }));
}

const program = (how) => (link, opts) => how(link, opts, (name, input) => useTool(opts.tools, name, input, opts.onStep));
/** How each AI is asked. */
function runnerOf({ id }) {
  if (id === 'claude') return runClaude;
  if (id === 'claudecode') return program(runClaudeCode);
  if (id === 'codex') return program(runCodex);
  if (AGENTS[id]) return program(runAcp);
  return ['chatgpt', 'openai'].includes(id) ? runResponses : runCompatible;
}

/** What is said in "reply", the first field of a form, while the rest of the form is still being written. */
export function spoken(json) {
  const [, words] = json.match(/^[^{]*\{\s*"reply"\s*:\s*"((?:[^"\\]|\\(?:u[\da-f]{4}|[^u]))*)/i) ?? [];
  try { return JSON.parse(`"${words ?? ''}"`); } catch { return ''; }
}
/** Passes on only those words of a form, piece by piece. */
function onlySpoken(onText) {
  let all = '';
  let said = 0;
  return (delta, reset) => {
    if (reset) { all = ''; said = 0; return onText('', true); }
    all += delta;
    const words = spoken(all);
    if (words.length > said) onText(words.slice(said));
    said = words.length;
  };
}

/**
 * Tries each connected provider in order. Moves on only when the failure is the provider's
 * (key, limit, outage), never when the boss pressed stop.
 * onBroke(id): that one has no credit left.
 * onText(delta, reset): reset means "forget the text so far, a new answer starts". With a schema it gets the words of "reply".
 */
export async function run(links, job) {
  const { own, ...opts } = { onText() {}, onStep() {}, onUsage() {}, onLimits() {}, onBroke() {}, ...job }; // own: what a program that stays open for this chat answers, or null when it is busy
  if (opts.schema) opts.onText = onlySpoken(opts.onText);
  for (const [i, link] of links.entries()) {
    try {
      const said = link.folder && await own?.(link, opts);
      if (said) return { ...said, via: link.name };
      return { result: await runnerOf(link)(link, opts), via: link.name };
    } catch (err) {
      const why = explain(err, link.name);
      if (why.broke) opts.onBroke(link.id);
      const next = links[i + 1];
      if (why.stopped || !why.canSwitch || !next || job.signal?.aborted) throw Object.assign(err, { provider: link.name });
      opts.onText('', true);
      opts.onStep(`${why.message} Using ${next.name} instead.`);
    }
  }
}
