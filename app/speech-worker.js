// Turns recorded speech into text on this computer. The model is fetched once, then kept.
import { env, pipeline } from '/node_modules/@huggingface/transformers/dist/transformers.min.js';

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL('/node_modules/onnxruntime-web/dist/', self.location.href).href;
env.backends.onnx.wasm.numThreads = 1;

let whisper;
const sizes = new Map();

self.onmessage = async ({ data: { audio, language } }) => {
  try {
    whisper ??= pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', {
      device: 'wasm',
      dtype: 'q8',
      progress_callback: (p) => {
        if (p.status !== 'progress' || !(p.total > 1e6)) return; // the small files say nothing about the wait
        sizes.set(p.file, [p.loaded, p.total]);
        const [have, all] = [...sizes.values()].reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
        self.postMessage({ progress: have / all, mb: Math.round(all / 1e6) });
      },
    });
    const { text } = await (await whisper)(audio, { language, task: 'transcribe', chunk_length_s: 30 });
    self.postMessage({ text: text.trim() });
  } catch (err) {
    whisper = undefined; // let the next try start fresh
    self.postMessage({ error: err.message });
  }
};
