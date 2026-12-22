// Runs the voice and the auto-tune off the main screen, so the page stays responsive.
// Auto-tune: cut the voice into pitch-sized grains and re-space them at the note's pitch.
function analyze(x, sr) {
  const hop = Math.round(sr * 0.005), win = Math.round(sr * 0.03);
  const minLag = Math.floor(sr / 400), maxLag = Math.ceil(sr / 100);
  const periods = [], energy = [];
  for (let c = 0; c < x.length; c += hop) {            // measure pitch every 5 ms
    const a = Math.max(0, c - win / 2 | 0);
    let e = 0, best = 0, lag = 0;
    for (let i = a; i < a + win && i < x.length; i++) e += x[i] * x[i];
    for (let L = minLag; L <= maxLag; L++) {
      let xy = 0, xx = 0, yy = 0;
      for (let i = a; i < a + win && i + L < x.length; i++) {
        xy += x[i] * x[i + L]; xx += x[i] * x[i]; yy += x[i + L] * x[i + L];
      }
      const r = xy / Math.sqrt(xx * yy + 1e-12);
      if (r > best + 0.02) { best = r; lag = L; }
    }
    energy.push(Math.sqrt(e / win));
    periods.push(best > 0.5 ? lag : 0);
  }
  const loud = Math.max(...energy);
  periods.forEach((p, i) => { if (energy[i] < loud * 0.1) periods[i] = 0; });

  const marks = [];                                   // one mark per voice pulse
  let pos = 0;
  while (pos < x.length) {
    const p = periods[Math.min(periods.length - 1, pos / hop | 0)];
    if (!p) { pos += hop; continue; }
    const last = marks[marks.length - 1];
    const joined = last && pos - last.at < p * 1.5;
    const from = joined ? pos - (p * 0.2 | 0) : pos;
    const to = joined ? pos + (p * 0.2 | 0) : pos + p;
    let peak = from;
    for (let i = from; i <= to && i < x.length; i++) if (x[i] > x[peak]) peak = i;
    marks.push({ at: peak, p });
    pos = peak + p;
  }

  return { x, sr, hop, periods, energy, loud, marks };
}

function autotune({ x, sr, hop, periods, energy, loud, marks }, hz, seconds) {
  // Keep consonants their normal length; stretch only the voiced middle.
  const heard = energy.map((e, i) => e > loud * 0.04 ? i : -1).filter(i => i >= 0);
  const start = heard[0] * hop, end = Math.min(x.length, (heard[heard.length - 1] + 1) * hop);
  const vs = marks.length ? marks[0].at : start;
  const ve = marks.length ? marks[marks.length - 1].at : end;
  const want = Math.round(seconds * sr);
  const head = vs - start, tail = end - ve, core = want - head - tail;
  const timeMap = t =>
    core < want * 0.3 ? start + t * (end - start) / want :
    t < head ? start + t :
    t < head + core ? vs + (t - head) * (ve - vs) / core :
    ve + (t - head - core);

  const out = new Float32Array(want);
  let t = 0, m = 0;
  while (t < want) {
    const src = Math.round(timeMap(t));
    const voiced = periods[Math.min(periods.length - 1, Math.max(0, src / hop | 0))] > 0;
    let centre = src, half = hop, step = hop;
    if (voiced && marks.length) {
      while (m + 1 < marks.length && Math.abs(marks[m + 1].at - src) <= Math.abs(marks[m].at - src)) m++;
      centre = marks[m].at;
      half = marks[m].p;
      step = Math.round(sr / hz);
    }
    for (let i = -half; i < half; i++) {
      const to = Math.round(t) + i, from = centre + i;
      if (to >= 0 && to < want && from >= 0 && from < x.length)
        out[to] += x[from] * (0.5 + 0.5 * Math.cos(Math.PI * i / half));
    }
    t += step;
  }

  let sum = 0;
  for (const v of out) sum += v * v;
  const gain = 0.12 / Math.sqrt(sum / want + 1e-12);
  const fade = Math.min(sr / 100 | 0, want >> 2);
  for (let i = 0; i < want; i++)
    out[i] *= gain * Math.min(1, i / fade, (want - 1 - i) / fade);
  return out;
}

let voice, timing = "";
const sounds = {}, notes = {};

async function load() {
  const { KokoroTTS } = await import("https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm");
  voice = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
    dtype: "q8", device: "wasm",
    progress_callback: p => {
      if (p.status === "progress" && p.file.endsWith(".onnx")) postMessage({ progress: p.progress });
    }
  });
}

async function prepare(sound) {                        // each sound is voiced and measured once
  if (sounds[sound]) return false;
  const { input_ids } = voice.tokenizer(sound + ".", { truncation: true });
  const audio = await voice.generate_from_ids(input_ids, { voice: "af_heart", speed: 0.85 });
  sounds[sound] = analyze(audio.audio, audio.sampling_rate);
  return true;
}

async function sing({ sound, hz, seconds }) {
  let t = performance.now();
  const fresh = await prepare(sound), voiced = fresh ? performance.now() - t : 0;
  const key = [sound, hz, seconds].join("|");
  timing = "reused";
  if (!notes[key]) {
    t = performance.now();
    notes[key] = autotune(sounds[sound], hz, seconds);
    timing = "voice " + Math.round(voiced) + " ms, tune " + Math.round(performance.now() - t) + " ms";
  }
  return notes[key];
}

async function handle(data) {
  try {
    let clip;
    if (data.prepare) {
      const t = performance.now();
      timing = (await prepare(data.sound)) ? "prepared in " + Math.round(performance.now() - t) + " ms" : "";
    } else clip = data.sound ? await sing(data) : await load();
    postMessage({ id: data.id, clip, timing: data.sound ? timing : "" });
  } catch (e) {
    postMessage({ id: data.id, error: e.message });
  }
}

// One job at a time: the voice can't do two at once.
let queue = Promise.resolve();
onmessage = ({ data }) => { queue = queue.then(() => handle(data)); };
