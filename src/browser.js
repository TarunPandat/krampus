// The agents' own browser: separate windows with their own cookies, away from yours. Each colleague has one.
import { BrowserWindow, session } from 'electron';
import { fileURLToPath } from 'node:url';

const WORLD = 1000; // our scripts run apart from the page's own, so a page cannot change what they see
const IDLE = 15 * 60_000;

const LOOK = `(() => {
  const refs = (globalThis.refs = []);
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const clean = (s) => (s ?? '').trim().replace(/\\s+/g, ' ').slice(0, 100);
  const kind = (el) => el.matches('a,[role=link]') ? 'link' : el.matches('select') ? 'list' : el.matches('input[type=checkbox],input[type=radio],[role=checkbox]') ? 'choice' : el.matches('input:not([type=submit],[type=button],[type=reset],[type=file]),textarea,[contenteditable=true]') ? 'field' : 'button';
  const list = [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[contenteditable=true]')].filter(shown).slice(0, 200);
  const controls = list.map((el) => {
    refs.push(el);
    const k = kind(el);
    const name = clean(el.getAttribute('aria-label') || el.labels?.[0]?.innerText || (k === 'field' ? el.placeholder || el.name : el.innerText || el.value || el.title || el.querySelector('img')?.alt));
    const has = k === 'field' && el.type !== 'password' && el.value ? ', holds "' + clean(el.value) + '"' : k === 'choice' && el.checked ? ', on' : k === 'list' ? ', set to "' + clean(el.selectedOptions[0]?.text) + '"' : '';
    return '[' + refs.length + '] ' + k + ' "' + name + '"' + has;
  });
  return { title: document.title, url: location.href, text: document.body?.innerText ?? '', controls };
})()`;
const ACT = (n, what, text) => `(() => {
  const el = globalThis.refs?.[${Number(n) - 1}];
  if (!el?.isConnected) return { error: 'That is no longer on the page. Read the page again.' };
  const name = (el.getAttribute('aria-label') || el.labels?.[0]?.innerText || el.innerText || el.placeholder || el.name || '').trim().slice(0, 100);
  if (el.matches('input[type=password]') || /password|one-time-code|^cc-/.test(el.autocomplete ?? '')) return { error: 'Passwords, codes and card numbers are for the boss to fill in. Ask them to open your browser and do it.' };
  const what = ${JSON.stringify(what)};
  const text = ${JSON.stringify(String(text ?? ''))};
  if (what === 'about') return { name, kind: el.matches('a[href]:not([role=button]),summary,input[type=checkbox],input[type=radio],select') ? 'link' : 'button' };
  el.scrollIntoView({ block: 'center' });
  if (what === 'click') { el.click(); return { name }; }
  el.focus();
  if (el.isContentEditable) { document.execCommand('selectAll'); document.execCommand('insertText', false, text); return { name }; }
  if (el.matches('select')) {
    const o = [...el.options].find((x) => x.text.trim().toLowerCase() === text.trim().toLowerCase() || x.value === text);
    if (!o) return { error: 'The list has: ' + [...el.options].map((x) => x.text.trim()).join(', ').slice(0, 1000) };
    el.value = o.value;
  } else Object.getOwnPropertyDescriptor(el.matches('textarea') ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(el, text);
  for (const e of ['input', 'change']) el.dispatchEvent(new Event(e, { bubbles: true }));
  if (what === 'submit') { if (el.form) el.form.requestSubmit(); else for (const e of ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(e, { key: 'Enter', keyCode: 13, bubbles: true })); }
  return { name };
})()`;

export const web = (url) => /^https?:$/.test(new URL(url).protocol);

export class Browser {
  windows = new Map(); // colleague -> { win, timer }

  /** mayRead(path) decides which files on this computer a page may show. */
  constructor(mayRead) {
    this.session = session.fromPartition('persist:agents');
    this.session.setPermissionRequestHandler((_w, _p, allow) => allow(false));
    this.session.setPermissionCheckHandler(() => false);
    this.session.on('will-download', (e) => e.preventDefault());
    this.session.webRequest.onBeforeRequest({ urls: ['file://*/*'] }, async (d, answer) => answer({ cancel: !(await mayRead(fileURLToPath(d.url)).catch(() => false)) }));
  }

  window(who) {
    let it = this.windows.get(who);
    if (!it) {
      const win = new BrowserWindow({
        width: 1200, height: 860, show: false, title: `${who}’s browser`, autoHideMenuBar: true,
        webPreferences: { session: this.session, sandbox: true, contextIsolation: true, nodeIntegration: false, disableDialogs: true, backgroundThrottling: false, webgl: false /* see enable-unsafe-swiftshader in main.js */ },
      });
      const go = (url) => { if (URL.canParse(url) && web(url)) win.webContents.loadURL(url).catch(() => {}); };
      win.webContents.setWindowOpenHandler(({ url }) => { go(url); return { action: 'deny' }; });
      win.webContents.on('will-navigate', (e) => { if (!web(e.url)) e.preventDefault(); });
      win.on('page-title-updated', (e, title) => { e.preventDefault(); win.setTitle(`${who}’s browser: ${title}`); });
      win.on('close', (e) => { if (!this.closing) { e.preventDefault(); win.hide(); } }); // your closing it does not stop their work
      it = { win };
      this.windows.set(who, it);
    }
    clearTimeout(it.timer);
    it.timer = setTimeout(() => { if (!it.win.isVisible()) { it.win.destroy(); this.windows.delete(who); } }, IDLE);
    return it.win;
  }
  at(who) { const url = this.windows.get(who)?.win.webContents.getURL(); return url ? new URL(url) : null; }

  async settle(win) {
    await new Promise((r) => setTimeout(r, 500));
    for (let i = 0; i < 60 && win.webContents.isLoading(); i++) await new Promise((r) => setTimeout(r, 200));
  }
  async open(who, url) {
    const win = this.window(who);
    let late;
    // A redirect inside the page rejects with ERR_ABORTED although the page is fine.
    await Promise.race([win.loadURL(url), new Promise((r) => (late = setTimeout(r, 30_000)))]).catch((err) => { if (err.code !== 'ERR_ABORTED') throw new Error(`The page did not open (${err.code ?? err.message}).`); });
    clearTimeout(late);
    await this.settle(win);
    return this.read(who);
  }
  async run(who, code) {
    if (!this.at(who)) throw new Error('No page is open yet. Use open_page first.');
    const out = await this.window(who).webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }], true);
    if (out.error) throw new Error(out.error);
    return out;
  }
  async read(who, from = 0) {
    const { title, url, text, controls } = await this.run(who, LOOK);
    const part = text.slice(from, from + 15_000);
    return `${title}\n${url}\n\n${part}${text.length > from + part.length ? `\n[${text.length - from - part.length} more characters. Use read_page with from: ${from + part.length}]` : ''}\n\nWhat can be used on this page:\n${controls.join('\n') || 'nothing'}`;
  }
  /** Its label, and whether it can do more than take you somewhere. */
  about(who, n) { return this.run(who, ACT(n, 'about')); }
  async act(who, n, what, text) {
    await this.run(who, ACT(n, what, text));
    await this.settle(this.window(who));
    return this.read(who);
  }
  async picture(who) {
    if (!this.at(who)) throw new Error('No page is open yet. Use open_page first.');
    const page = this.window(who).webContents;
    // A hidden page is drawn only once someone asks for its picture (so no stayHidden here), and until then the answer is an error.
    // Without a graphics card the office keeps the processor busy, and the first drawing can take some seconds.
    for (const end = Date.now() + 20_000; ;) {
      const late = Date.now() > end;
      const shot = await Promise.race([page.capturePage(), new Promise((r) => setTimeout(r, 5000))]).catch((err) => { if (late) throw err; }); // it may also never answer
      if (shot && !shot.isEmpty()) return { media: 'image/jpeg', data: shot.resize({ width: 1200 }).toJPEG(80).toString('base64') };
      if (late) throw new Error('The page could not be drawn.');
      page.invalidate();
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  /** The boss looks at it, or signs in somewhere for them. */
  pages() { return [...this.windows.keys()].map((who) => ({ who, host: this.at(who)?.host ?? '' })).filter((p) => p.host); }
  show(who) { const win = this.window(who); if (!win.webContents.getURL()) win.loadURL('https://duckduckgo.com/').catch(() => {}); win.show(); }
  closeAll() { this.closing = true; for (const { win, timer } of this.windows.values()) { clearTimeout(timer); win.destroy(); } this.windows.clear(); this.closing = false; }
}
