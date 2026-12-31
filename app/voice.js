// Microphone in, spoken replies out.
import { hash } from './robot.js';

let worker;
let recording; // { stop } while the microphone is open

function transcribe(audio, language, onState) {
  worker ??= new Worker('speech-worker.js', { type: 'module' });
  return new Promise((done, fail) => {
    worker.onerror = () => { worker = undefined; fail(new Error('Speech recognition could not start.')); };
    worker.onmessage = ({ data }) => {
      if (data.progress !== undefined) onState(`Getting the speech model, once only: ${Math.round(data.progress * 100)}% of ${data.mb} MB`);
      else if (data.error) fail(new Error(`Speech recognition failed: ${data.error}`));
      else done(data.text);
    };
    onState('Writing down what you said…');
    worker.postMessage({ audio, language }, [audio.buffer]);
  });
}

export const isListening = () => !!recording;
export const stopListening = () => recording?.stop();

/** Records until you stop talking (or press the button again) and resolves with the words. */
export async function listen(language, onState) {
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
  onState('Listening. Pause when you are done.');

  let quietSince = performance.now();
  let heard = false;
  const watch = setInterval(() => {
    meter.getFloatTimeDomainData(levels);
    const loud = Math.sqrt(levels.reduce((a, v) => a + v * v, 0) / levels.length) > 0.012; // tune for a noisy room
    if (loud) { heard = true; quietSince = performance.now(); }
    if (performance.now() - quietSince > (heard ? 1600 : 9000)) recording?.stop();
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

/** Each colleague keeps their own voice. */
export function speak(text, name, lang) {
  const plain = text.replace(/```[\s\S]*?```/g, ' ').replace(/[*_#`>|]/g, '').slice(0, 600);
  const all = speechSynthesis.getVoices();
  const fits = all.filter((v) => v.lang.toLowerCase().startsWith(lang));
  const pool = fits.length ? fits : all;
  const say = new SpeechSynthesisUtterance(plain);
  const seed = hash(name);
  if (pool.length) say.voice = pool[seed % pool.length];
  say.pitch = 0.85 + (seed % 7) * 0.08;
  say.rate = 1.03;
  speechSynthesis.cancel();
  speechSynthesis.speak(say);
}

export { transcribe };
