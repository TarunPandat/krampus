// Signing in through your own browser. Each service sends you back to a page on this computer
// with a one-time code, which is swapped for a key. Krampus never sees a password.
import { execFile, spawn } from 'node:child_process';
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { accessSync, chmodSync, constants, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';

const random = () => randomBytes(32).toString('base64url');
const sha = (text) => createHash('sha256').update(text).digest('base64url');
const PAGE = (text) => `<!doctype html><meta charset="utf-8"><title>Krampus</title><body style="font:18px system-ui;display:grid;place-items:center;height:90vh;margin:0"><p>${text}</p>`;
const TIMEOUT = 5 * 60_000;

/** Waits on 127.0.0.1 for the browser to come back. start(port) returns the page to open. Port 0 means any free one. */
export function comeBack(route, start, { open, signal, port = 0 }) {
  return new Promise((done, fail) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== route) { res.writeHead(404).end(); return; }
      const ok = url.searchParams.has('code');
      res.writeHead(200, { 'content-type': 'text/html', connection: 'close' }).end(PAGE(ok ? 'Thank you. Go back to Krampus, which finishes the rest. You can close this tab.' : 'Sign-in was cancelled. You can close this tab.'));
      finish(() => (ok ? done(url.searchParams) : fail(new Error('Sign-in was cancelled.'))));
    });
    const finish = (then) => { clearTimeout(timer); server.close(); then(); };
    const timer = setTimeout(() => finish(() => fail(new Error('Nobody finished signing in, so Krampus stopped waiting. Try again.'))), TIMEOUT);
    signal?.addEventListener('abort', () => finish(() => fail(new Error('Sign-in was cancelled.'))), { once: true });
    server.on('error', (err) => finish(() => fail(err.code === 'EADDRINUSE' ? new Error('Another program, or another copy of Krampus, is using the address the sign-in comes back to. Close it and try again.') : err)));
    server.listen(port, '127.0.0.1', () => open(start(server.address().port)));
  });
}

async function post(url, body, json) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': json ? 'application/json' : 'application/x-www-form-urlencoded' }, body: json ? JSON.stringify(body) : new URLSearchParams(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error_description ?? out.error?.message ?? (typeof out.error === 'string' ? out.error : `The sign-in service answered ${res.status}.`)), { code: out.error?.code ?? out.error, status: res.status });
  return out;
}

// ---------- OpenRouter ----------
export async function openRouter(io) {
  const verifier = random();
  // OpenRouter has no state value. A code from somebody else's sign-in fails anyway, as it does not match our verifier.
  const back = await comeBack('/callback', (port) => `https://openrouter.ai/auth?${new URLSearchParams({ callback_url: `http://localhost:${port}/callback`, code_challenge: sha(verifier), code_challenge_method: 'S256' })}`, io);
  const { key } = await post('https://openrouter.ai/api/v1/auth/keys', { code: back.get('code'), code_verifier: verifier, code_challenge_method: 'S256' }, true);
  if (!key) throw new Error('OpenRouter did not send a key. Try again.');
  return key;
}

// ---------- ChatGPT ----------
const ISSUER = 'https://auth.openai.com';
const TOKEN = `${ISSUER}/api/accounts/oauth/token`;
const RESOURCE = 'https://api.openai.com/v1';
const PLAN_USE = 'chatgpt.tokens.use.direct';

/** Checks who issued an identity token, for whom, and that it answers this very sign-in. */
export function checkIdentity(token, keys, { audience, nonce, now = Date.now() }) {
  const [head, body, mark] = token.split('.');
  const read = (part) => JSON.parse(Buffer.from(part, 'base64url'));
  const { alg, kid } = read(head);
  const jwk = keys.find((k) => k.kid === kid);
  const good = alg === 'RS256' && jwk && verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(mark ?? '', 'base64url'));
  const claims = good ? read(body) : {};
  if (!good || claims.iss !== ISSUER || ![claims.aud].flat().includes(audience) || claims.exp * 1000 < now || claims.nonce !== nonce) throw new Error('OpenAI’s answer could not be verified. Try signing in again.');
  return claims;
}

const session = (t, clientId, old) => ({ clientId, access: t.access_token, refresh: t.refresh_token ?? old?.refresh, expires: Date.now() + (t.expires_in ?? 3600) * 1000 });

/** One trip to the browser and back. known is the ID OpenAI gave Krampus earlier. Without it, Krampus registers first. */
async function askChatGPT(hostId, known, io) {
  const [verifier, state, nonce] = [random(), random(), random()];
  let redirect;
  const back = await comeBack('/auth/callback', (port) => {
    redirect = `http://127.0.0.1:${port}/auth/callback`;
    return `${ISSUER}/api/accounts/authorize?${new URLSearchParams({
      client_id: known ?? 'dynamic_agent_client', ...(!known && { agent_name_hint: 'Krampus' }), ext_agent_host_id: hostId, response_type: 'code', redirect_uri: redirect,
      scope: `openid profile email offline_access resource.invoke ${PLAN_USE}`, resource: RESOURCE, state, nonce, code_challenge_method: 'S256', code_challenge: sha(verifier),
    })}`;
  }, io);
  if (back.get('state') !== state) throw new Error('That sign-in did not start here. Try again.');
  const clientId = back.get('client_id') ?? known;
  if (!clientId || (known && clientId !== known)) throw new Error('OpenAI did not finish setting up Krampus. Try again.');
  const t = await post(TOKEN, { grant_type: 'authorization_code', client_id: clientId, code: back.get('code'), code_verifier: verifier, redirect_uri: redirect, resource: RESOURCE })
    .catch((err) => { throw Object.assign(err, { clientId }); });
  const { keys } = await (await fetch(`${ISSUER}/.well-known/jwks.json`)).json();
  checkIdentity(t.id_token, keys, { audience: clientId, nonce });
  if (!String(t.scope ?? '').split(/[\s,]+/).includes(PLAN_USE)) throw new Error('You signed in, but did not let Krampus use your ChatGPT plan. Sign in again and allow it.');
  return session(t, clientId);
}

/**
 * OpenAI lets any account through the first screen, and refuses one whose plan is not allowed only at the very end, with a bare
 * "invalid_grant". Asking once more with the ID it gave us is what its guide says to do, and then its page shows the real reason.
 */
export async function chatGPT(hostId, io) {
  try {
    return await askChatGPT(hostId, null, io);
  } catch (err) {
    if (err.code !== 'invalid_grant') throw err;
    return askChatGPT(hostId, err.clientId, io).catch(() => {
      throw new Error('OpenAI did not accept this account. The page in your browser may say why. Most often the plan is the reason: this sign-in is for ChatGPT Plus or Pro on a personal account, not for Free, Go or work accounts. An OpenAI key or OpenRouter works without a plan.');
    });
  }
}

/** A working access token. Refresh tokens work once, so only one renewal runs at a time. */
export class Renewing {
  constructor(tokens, keep) { Object.assign(this, { tokens, keep }); }

  async get() {
    if (this.tokens.expires - Date.now() > 60_000) return this.tokens.access;
    this.renewal ??= post(TOKEN, { grant_type: 'refresh_token', client_id: this.tokens.clientId, refresh_token: this.tokens.refresh, resource: RESOURCE })
      .then((t) => { this.tokens = session(t, this.tokens.clientId, this.tokens); this.keep(this.tokens); })
      .catch((err) => { throw err.status >= 400 && err.status < 500 ? Object.assign(new Error('Your ChatGPT sign-in has run out. Sign in again under Settings, AI.'), { status: 401 }) : err; })
      .finally(() => (this.renewal = null));
    await this.renewal;
    return this.tokens.access;
  }

  signOut() {
    return post(`${ISSUER}/api/accounts/oauth/revoke`, { token: this.tokens.refresh, token_type_hint: 'refresh_token', client_id: this.tokens.clientId }).catch(() => {}); // forgotten here either way
  }
}

// ---------- Claude Console ----------
// Anthropic's own small open-source program does this sign-in (https://github.com/anthropics/anthropic-cli). Krampus fetches it
// when you first press the button. Only these exact files are accepted. To move to a newer one, copy its list of checksums.
const ANT = 'https://github.com/anthropics/anthropic-cli/releases/download/v2.24.0/ant_2.24.0_';
const ANT_FILES = {
  'darwin-arm64': ['macos_arm64.zip', '9785e3d9d694f4ad8761b438eaef9340d7f7a9aeaed62093cd120599ba0e36fe'],
  'darwin-x64': ['macos_amd64.zip', '3b6d8c3cbf58feeccefea015a6b1c574928ba067897b84d83ced1678dd9917f3'],
  'win32-x64': ['windows_amd64.zip', '5a09a9a1cab197ef3f171223a1534e0812cae797bd0f039f2f06ecb439616377'],
  'win32-arm64': ['windows_arm64.zip', '9ee9f3628092334396f3de82b413d9cd8989e53593bbeb64d28cd55c86f2b48a'],
  'linux-x64': ['linux_amd64.tar.gz', 'a1d3c83b8f9de32fb794614616ca75c6e61a3a9dacd403256f666dc174de2a0d'],
  'linux-arm64': ['linux_arm64.tar.gz', '5e3638a1fab00b85f2e323e39d5af90733bc472538a1c9a423521bbaffa04f42'],
};
const NAME = process.platform === 'win32' ? 'ant.exe' : 'ant';
const runs = (file) => { try { accessSync(file, constants.X_OK); return true; } catch { return false; } };
const inFolder = (dir) => { try { return readdirSync(dir, { recursive: true }).filter((f) => path.basename(f) === NAME).map((f) => path.join(dir, f)).find(runs); } catch { return undefined; } };

/** Puts the helper into dir, unless it is there already, and returns its path. */
export async function helper(dir, { signal, files = ANT_FILES } = {}) {
  const ready = inFolder(dir);
  if (ready) return ready;
  const [name, sum] = files[`${process.platform}-${process.arch}`] ?? [];
  if (!name) throw new Error('There is no sign-in helper for this kind of computer. Use an API key.');
  const res = await fetch(ANT + name, { signal }).catch((err) => { throw err.name === 'AbortError' ? new Error('Sign-in was cancelled.') : new Error('Could not fetch the sign-in helper. Check your internet connection and try again, or use an API key.'); });
  const data = Buffer.from(res.ok ? await res.arrayBuffer() : []);
  if (createHash('sha256').update(data).digest('hex') !== sum) throw new Error('The sign-in helper did not arrive as Anthropic published it, so Krampus did not use it. Try again later, or use an API key.');
  mkdirSync(dir, { recursive: true });
  const archive = path.join(dir, name);
  writeFileSync(archive, data);
  // The tar that comes with macOS and Windows also opens zip files.
  const tar = { darwin: '/usr/bin/tar', win32: path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') }[process.platform] ?? 'tar';
  await promisify(execFile)(tar, ['-xf', archive, '-C', dir]);
  const file = readdirSync(dir, { recursive: true }).find((f) => path.basename(f) === NAME);
  if (!file) throw new Error('The sign-in helper could not be unpacked. Use an API key.');
  chmodSync(path.join(dir, file), 0o755);
  return path.join(dir, file);
}

/** Opens your browser at the Claude Console. The sign-in is kept in folder, apart from the one Claude Code or other programs use. */
export async function claudeConsole({ signal, dir, folder }) {
  const ant = await helper(dir, { signal });
  return new Promise((done, fail) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ANTHROPIC_')));
    const child = spawn(ant, ['auth', 'login'], { stdio: ['ignore', 'pipe', 'pipe'], signal, timeout: TIMEOUT, env: { ...env, ANTHROPIC_CONFIG_DIR: folder } });
    let said = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (said = (said + d).slice(-2000)));
    child.on('error', (err) => fail(err.name === 'AbortError' ? new Error('Sign-in was cancelled.') : err));
    child.on('close', (code) => (code === 0 ? done() : fail(new Error(/timed out/i.test(said) ? 'Nobody finished signing in, so Krampus stopped waiting. Try again.' : 'Signing in did not finish. Try again, or use an API key.'))));
  });
}
