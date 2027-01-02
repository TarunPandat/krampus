// The app tries itself out with a throwaway profile: npm run check. The same on Windows, macOS and Linux.
import { app } from 'electron';
import { pathToFileURL } from 'node:url';
import { runCommand } from './shell.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const NO_3D = Boolean(process.env.KRAMPUS_NO_3D); // for test computers that cannot draw: then the app has to say so and work without

export async function check({ page, files, browser }) {
  const wrong = [];
  page.on('console-message', (e) => { if (e.level === 'error' && !(NO_3D && /WebGL/.test(e.message))) wrong.push(e.message); });
  const see = async (code, what) => {
    for (let i = 0; i < 150; i++) {
      const out = await page.executeJavaScript(code, true).catch(() => null);
      if (out) return out;
      await wait(200);
    }
    throw new Error(`${what} did not show up. ${wrong.join(' ')}`.trim());
  };
  const steps = {
    'the office opens with its team': async () => `${await see('document.querySelectorAll(".person").length', 'The team')} people`,
    [NO_3D ? 'without 3D the app says so' : 'the office is drawn in 3D']: () => NO_3D ? see('document.querySelector(".no3d")?.innerText', 'The note') : see('(() => { const c = document.querySelector("#stage canvas"); const gl = c?.getContext("webgl2"); return gl && !gl.isContextLost() && `${c.width} by ${c.height}`; })()', 'The 3D view'),
    'everyone can be drawn': async () => `${await page.executeJavaScript(`(async () => {
      const [{ Human }, { Robot }, { NAMES }] = await Promise.all(['human', 'robot', 'roles'].map((f) => import('./' + f + '.js')));
      const names = [...NAMES, ...Array.from({ length: 80 }, (_, i) => 'Bot ' + i)]; // looks are picked from the name
      for (const name of names) for (const Kind of [Human, Robot]) try { new Kind({ name, color: '#4488aa', role: 'Tester' }); } catch (err) { throw new Error(name + ': ' + err.message); }
      return names.length;
    })()`, true)} names`,
    'the chief answers': async () => {
      await page.executeJavaScript(`(() => {
        window.seen = new Set(); // how long the reply was, each time it grew
        new MutationObserver(() => { const el = document.querySelector('#log .draft:not(:has(.dots))'); if (el) window.seen.add(el.innerText.length); }).observe(document.querySelector('#log'), { childList: true, subtree: true });
        const t = document.querySelector('#command textarea'); t.value = 'Hello?'; t.form.requestSubmit();
      })()`, true);
      const said = await see('document.querySelector("#log .msg.agent:not(.draft)")?.innerText', 'The answer');
      const steps = await page.executeJavaScript('window.seen.size');
      if (steps < 2) throw new Error('The answer came all at once instead of word by word.'); // slow computers show several words at a time
      return `${said} (${steps} pieces)`;
    },
    'HR hires and lets people go': async () => {
      const ask = (words) => page.executeJavaScript(`(() => { const t = document.querySelector('#dock textarea'); t.value = ${JSON.stringify(words)}; t.form.requestSubmit(); })()`, true);
      await page.executeJavaScript('[...document.querySelectorAll(".person")].find((b) => b.innerText.includes("Lena")).click()', true);
      await ask('Hire a data analyst');
      await see('/^12 /.test(document.querySelector("#count").textContent)', 'The new colleague');
      await ask('Fire Raju');
      await see('/^11 /.test(document.querySelector("#count").textContent)', 'The goodbye');
      return see('[...document.querySelectorAll("#dock .msg.agent:not(.draft)")].at(-1)?.innerText.match(/^Raju left the company/)?.[0]', 'The answer');
    },
    'a chat fills the window, with your chats and the code changes': async () => {
      const press = (words) => page.executeJavaScript(`[...document.querySelectorAll('#dock button')].find((b) => (b.textContent + b.title).includes(${JSON.stringify(words)})).click()`, true);
      await press('Full screen');
      await see('document.querySelectorAll(".chatrow").length === 1', 'The chat with Lena');
      await press('New chat');
      await see('document.querySelectorAll(".chatrow").length === 2 && !document.querySelector("#talk .msg.boss")', 'The new chat');
      await press('Changes');
      await see('/Git is not used in this folder yet/.test(document.querySelector(".changes").innerText)', 'The changes');
      await press('Leave full screen');
      await see('!document.body.classList.contains("full") && !document.querySelector(".chats")', 'The office');
    },
    'the chat box lists what can follow a /': async () => `${await see(`(() => {
      const t = document.querySelector('#command textarea'); t.value = '/'; t.dispatchEvent(new Event('input'));
      const n = document.querySelectorAll('#command .menu [role=option]').length; t.value = ''; t.dispatchEvent(new Event('input')); return n;
    })()`, 'The list')} commands`,
    'a file can be attached': async () => {
      await page.executeJavaScript(`(() => { const f = document.querySelector('#command'); f.attach([new File(['Our colour is teal.'], 'colour.txt')]); f.requestSubmit(); })()`, true);
      const name = await see('document.querySelector("#log .msg.boss .files")?.innerText', 'The file');
      if (!/teal/.test(await files.read(`Attachments/${name.trim()}`))) throw new Error('The team cannot read it.');
      return name.trim();
    },
    'you can walk through the office': async () => {
      const text = (sel) => `document.querySelector("${sel}").innerText`;
      const key = (type, code) => page.executeJavaScript(`void document.body.dispatchEvent(new KeyboardEvent('${type}', { code: '${code}', bubbles: true }))`, true);
      await page.executeJavaScript('document.querySelector("#walk").click()', true);
      await see(`/Your office/.test(${text('#hud .place')}) && /Get up/.test(${text('#hud .offers')})`, 'The chair');
      await key('keydown', 'KeyW');
      await see(`!/Get up/.test(${text('#hud .offers')})`, 'The first step');
      await key('keyup', 'KeyW');
      await page.executeJavaScript('document.querySelector("#walk").click()', true);
      await see('document.querySelector("#hud").hidden && !document.body.classList.contains("walking")', 'The whole office');
    },
    'the food that was asked for is on its way': async () => {
      await page.executeJavaScript('[...document.querySelectorAll("#dock button")].find((b) => /Back to everyone/.test(b.textContent))?.click()', true);
      await page.executeJavaScript(`(() => { const t = document.querySelector('#command textarea'); t.value = 'Bring me a burger and a cola'; t.form.requestSubmit(); })()`, true);
      return see('[...document.querySelectorAll("[role=tab]")].find((b) => /^Team/.test(b.textContent)).click(), document.querySelector("#dock").innerText.match(/(Getting|Bringing).*burger.*cola.*/)?.[0]', 'The burger');
    },
    'the Running screen opens': async () => {
      await page.executeJavaScript('[...document.querySelectorAll("#dock [role=tab], [role=tab]")].find((b) => /^Running/.test(b.textContent)).click()', true);
      await see('/Programs and ports/.test(document.querySelector("#dock").innerText)', 'The screen');
    },
    'every settings screen opens': async () => {
      const names = await page.executeJavaScript('(async () => { document.querySelector("#settings").click(); const names = [...document.querySelectorAll(".settings [role=tab]")].map((b) => b.textContent); for (const n of names) { [...document.querySelectorAll(".settings [role=tab]")].find((b) => b.textContent === n).click(); if (!document.querySelector(".settings [role=tabpanel]").innerText) throw new Error(n); } document.querySelector("#dialog").close(); return names; })()', true);
      return names.join(', ');
    },
    'files are written and found again': async () => {
      await files.write('check/page.html', '<title>Checked</title><button>Press here</button>');
      if (!(await files.list()).includes('check/page.html')) throw new Error('The file is not in the list.');
    },
    'commands run': async () => {
      const said = await runCommand('echo it works', { cwd: files.root });
      if (!/it works\s*\n\[Exit code 0\]/.test(said)) throw new Error(said);
    },
    'their browser reads a page': async () => {
      const said = await browser.open('Check', pathToFileURL((await files.resolve('check/page.html')).full).href);
      if (!said.includes('button "Press here"')) throw new Error(said);
      if (!(await browser.picture('Check')).data) throw new Error('The picture is empty.');
    },
    'nothing went wrong in the window': () => { if (wrong.length) throw new Error(wrong.join('\n')); },
  };
  const github = process.env.GITHUB_ACTIONS; // there, failures also go on the summary page, which everyone can read
  let bad = 0;
  let now;
  setTimeout(() => { console.log(`FAILED  ${now}: still not done after four minutes`); if (github) console.log(`::error title=${process.platform}: ${now}::still not done after four minutes`); app.exit(1); }, 230_000); // computers without a graphics card, such as the Windows ones at GitHub, may need two
  for (const [name, step] of Object.entries(steps)) {
    now = name;
    const start = Date.now();
    const took = () => `${((Date.now() - start) / 1000).toFixed(1)} s`;
    try { const said = await step(); console.log(`ok      ${name}${said ? `: ${said}` : ''} (${took()})`); } catch (err) {
      bad++;
      console.log(`FAILED  ${name}: ${err.message} (${took()})`);
      if (github) console.log(`::error title=${process.platform}: ${name}::${`${err.message} (${took()})`.replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`);
    }
  }
  console.log(`${process.platform} ${process.arch}: ${bad ? `${bad} failed` : 'all good'}`);
  app.exit(bad ? 1 : 0);
}
