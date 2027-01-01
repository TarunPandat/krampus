// Microphone in, spoken replies out.
import { hash } from './robot.js';

let worker;
let recording; // { stop } while the microphone is open

function transcribe(audio, language, onState) {
  worker ??= new Worker('speech-worker.js', { type: 'module' });
  return new Promise((done, fail) => {
    worker.onerror = () => { worker = undefined; fail(new Error('Speech recognition could not start.')); };
    worker.onmessage = ({ data }) => {
      if (data.progress !== undefined) onState(`Getting the speech model ready: ${Math.round(data.progress * 100)}% of ${data.mb} MB`);
      else if (data.error) fail(new Error(`Speech recognition failed: ${data.error}`));
      else done(data.text);
    };
    onState('Writing down what you said…');
    worker.postMessage({ audio, language }, [audio.buffer]);
  });
}

export const isListening = () => !!recording;
export const stopListening = () => recording?.stop();

/** Records until you stop talking (or press the button again) and resolves with the words. pause: how long a silence ends it. onLevel: how loud it is now, 0 to 1. */
export async function listen(language, onState, { pause = 1600, onLevel = () => {} } = {}) {
  if (!(await window.desk.microphone()).allowed) throw new Error('Krampus may not use the microphone. Allow it in your system privacy settings.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch {
    throw new Error('No microphone found, or access to it is blocked.');
  }
  speechSynthesis.cancel();
  const ctx = new AudioContext({ sampleRate: 16000 }); // what the speech model expects
  const meter = ctx.createAnalyser();
  ctx.createMediaStreamSource(stream).connect(meter);
  const levels = new Float32Array(meter.fftSize);
  const recorder = new MediaRecorder(stream);
  const parts = [];
  recorder.ondataavailable = (e) => parts.push(e.data);
  const stopped = new Promise((r) => (recorder.onstop = r));
  recorder.start();
  recording = { stop: () => recorder.state === 'recording' && recorder.stop() };
  onState('Listening…');

  let quietSince = performance.now();
  let heard = false;
  const watch = setInterval(() => {
    meter.getFloatTimeDomainData(levels);
    const level = Math.sqrt(levels.reduce((a, v) => a + v * v, 0) / levels.length);
    onLevel(Math.min(1, level * 9));
    const loud = level > 0.012; // tune for a noisy room
    if (loud) { heard = true; quietSince = performance.now(); }
    if (performance.now() - quietSince > (heard ? pause : 9000)) recording?.stop();
  }, 80);

  await stopped;
  clearInterval(watch);
  recording = undefined;
  stream.getTracks().forEach((t) => t.stop());
  try {
    if (!heard) return '';
    const sound = await ctx.decodeAudioData(await new Blob(parts, { type: recorder.mimeType }).arrayBuffer());
    return await transcribe(sound.getChannelData(0).slice(), language, onState);
  } finally {
    ctx.close();
  }
}

const plainly = (text) => text.replace(/```[\s\S]*?```/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_#`>|]/g, '');
/** Each colleague keeps their own voice. */
function utterance(text, name, lang) {
  const all = speechSynthesis.getVoices();
  const fits = all.filter((v) => v.lang.toLowerCase().startsWith(lang));
  const pool = fits.length ? fits : all;
  const say = new SpeechSynthesisUtterance(text);
  const seed = hash(name);
  if (pool.length) say.voice = pool[seed % pool.length];
  say.pitch = 0.85 + (seed % 7) * 0.08;
  say.rate = 1.03;
  return say;
}
export function speak(text, name, lang) {
  speechSynthesis.cancel();
  speechSynthesis.speak(utterance(plainly(text).slice(0, 600), name, lang));
}

/** Cuts off the sentences that are complete. Returns [sentences, what is left]. */
export function sentences(text) {
  const out = [];
  let rest = text;
  for (let m; (m = /^([\s\S]{12,}?[.!?।。！？:])(?=\s|$)\s*|^([^\n]+)\n+/.exec(rest)) && m[0].length < rest.length;) {
    out.push((m[1] ?? m[2]).trim());
    rest = rest.slice(m[0].length);
  }
  return [out, rest];
}
/** Says an answer while it is still being written, sentence by sentence. onStart: the first words are spoken. */
export function talker(name, lang, onStart = () => {}) {
  let waiting = '';
  let heard = false;
  let last = Promise.resolve();
  let quiet = false;
  let hush;
  const hushed = new Promise((done) => (hush = done));
  const say = (text) => {
    if (quiet) return;
    const words = plainly(text).trim();
    if (!/[\p{L}\p{N}]/u.test(words)) return;
    const u = utterance(words, name, lang);
    u.onstart = onStart;
    last = Promise.all([last, new Promise((done) => {
      u.onend = u.onerror = done;
      last.then(() => setTimeout(done, 4000 + words.length * 130)); // some systems never say that they are finished
    })]);
    speechSynthesis.speak(u);
  };
  return {
    hear({ delta = '', reset }) {
      if (reset) { waiting = ''; speechSynthesis.cancel(); }
      heard ||= !!delta;
      const [whole, rest] = sentences(waiting + delta);
      whole.forEach(say);
      waiting = rest;
    },
    /** Says the rest, and resolves when all of it was said. */
    async finish(text) { say(heard ? waiting : text ?? ''); waiting = ''; await Promise.race([last, hushed]); },
    /** You interrupt: not a word more. */
    stop() { quiet = true; speechSynthesis.cancel(); hush(); },
  };
}

export { transcribe };
