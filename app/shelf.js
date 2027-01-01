// The company library: policies, documents, pictures and recordings the team learns from.
import { closeDialog, confirmDialog, desk, field, h, openDialog, scopes, setSettings, short, store } from './ui.js';
import { transcribe } from './voice.js';

export const SOUND = /\.(mp3|m4a|wav|ogg|oga|opus|flac|aac|mp4|m4v|mov|webm|mkv)$/i;

/** The words spoken in a recording, written down on this computer. */
export async function written(file, onState) {
  const ctx = new OfflineAudioContext(1, 1, 16000); // decodes to what the speech model expects
  let sound;
  try { sound = await ctx.decodeAudioData(await file.arrayBuffer()); } catch { throw new Error(`Krampus cannot open the sound in ${file.name}. Try an MP3, M4A, WAV or MP4 file.`); }
  const mono = new Float32Array(sound.length);
  for (let c = 0; c < sound.numberOfChannels; c++) sound.getChannelData(c).forEach((v, i) => (mono[i] += v / sound.numberOfChannels));
  return transcribe(mono, store.settings.language, onState);
}

export function openLibrary() {
  const redraw = openLibrary;
  const docs = store.settings.library;
  const scope = scopes('all', null, 'Who learns this');
  const policy = h('input', { type: 'checkbox' });
  const state = h('p', { class: 'hint', role: 'status' });
  const err = h('p', { class: 'err', role: 'alert', hidden: true });

  async function teach(files) {
    const wrong = [];
    for (const [i, file] of [...files].entries()) {
      const count = files.length > 1 ? ` (${i + 1} of ${files.length})` : '';
      state.textContent = `Reading ${file.name}${count}…`;
      try {
        const sound = SOUND.test(file.name) || /^(audio|video)\//.test(file.type);
        const what = sound ? { text: await written(file, (s) => (state.textContent = `${file.name}: ${s}`)) } : { bytes: new Uint8Array(await file.arrayBuffer()) };
        const out = await desk.learn({ name: file.name, policy: policy.checked, scope: scope.value, ...what });
        if (out.error) throw new Error(out.error);
        setSettings(out);
      } catch (e) { wrong.push(e.message); }
    }
    state.textContent = '';
    if (!wrong.length) return redraw();
    err.textContent = wrong.join(' ');
    err.hidden = false;
  }
  const chooser = h('input', { type: 'file', multiple: true, 'aria-label': 'Add files', onchange: (e) => teach(e.target.files) });
  const drop = h('label', { class: 'drop' }, h('b', {}, 'Drop files here, or click to choose'),
    h('small', {}, 'PDF, Word, Excel, PowerPoint, text, web pages, pictures, audio and video. Recordings are written down on this computer. Pictures and scans are read by your main AI.'), chooser);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); teach(e.dataTransfer.files); });

  const change = async (data) => { setSettings(await desk.changeDoc(data)); redraw(); };
  const row = (d) => h('li', {},
    h('button', { type: 'button', class: 'plain', onclick: () => readDoc(d, redraw) }, h('b', {}, d.name), h('small', {}, `${short(d.chars)} characters, added ${new Date(d.at).toLocaleDateString('en', { day: 'numeric', month: 'short' })}`)),
    scopes(d.scope, (e) => change({ id: d.id, scope: e.target.value }), 'Who learns this'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: d.policy, onchange: (e) => change({ id: d.id, policy: e.target.checked }) }), 'Policy'),
    h('button', { type: 'button', class: 'btn bad', 'aria-label': `Remove ${d.name}`, onclick: () => confirmDialog(`Remove ${d.name}?`, 'The team forgets it. Your own copy of the file is not touched.', 'Remove', async () => { setSettings(await desk.forget({ id: d.id })); redraw(); }) }, 'Remove'));

  openDialog(h('div', { class: 'sheet' },
    h('div', { class: 'row head' }, h('h2', {}, 'Company library'), h('button', { type: 'button', class: 'btn', onclick: closeDialog }, 'Close')),
    h('p', { class: 'hint' }, 'Teach the team your policies, products and ways of working. They follow policies in everything they do, and look up the rest when a question or task needs it.'),
    drop,
    h('div', { class: 'pair' }, field('Who learns this', scope), h('label', { class: 'check low' }, policy, 'This is a policy they must follow')),
    state, err,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => writeDoc(redraw, { scope: scope.value, policy: policy.checked }) }, 'Write one here instead')),
    docs.length ? h('ul', { class: 'docs' }, [...docs].sort((a, b) => b.policy - a.policy || b.at - a.at).map(row)) : h('p', { class: 'empty' }, 'Nothing here yet. A good start: your leave policy, your price list, or how you like emails to sound.')), 'wide');
}

function writeDoc(redraw, { scope, policy }) {
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  openDialog(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const out = await desk.learn({ name: f.get('name'), text: f.get('text'), scope, policy });
    if (out.error) { err.textContent = out.error; err.hidden = false; return; }
    setSettings(out);
    redraw();
  } }, h('h2', {}, policy ? 'Write a policy' : 'Write a note'),
  field('Title', h('input', { name: 'name', required: true, maxlength: 80, placeholder: 'How we answer customers' })),
  field('What they should know', h('textarea', { name: 'text', required: true, maxlength: 200000, rows: 12, placeholder: 'Reply within one working day. Never promise a refund without asking Accounts.' })),
  err, h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn', onclick: redraw }, 'Back'), h('button', { class: 'btn go' }, 'Add to library'))), 'wide');
}

async function readDoc(d, redraw) {
  const { text, error } = await desk.readDoc({ id: d.id });
  openDialog(h('div', { class: 'sheet' }, h('h2', {}, d.name), h('p', { class: 'hint' }, 'What the team reads:'), h('pre', { class: 'page' }, error ?? text),
    h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn', onclick: redraw }, 'Back'))), 'wide');
}
