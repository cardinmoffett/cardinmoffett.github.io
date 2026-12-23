// Fetches the singing off the main screen, so the page stays responsive.
const SERVER = "https://ditto-786820832148.us-east1.run.app";
let timing = "";
const sounds = {}, notes = {};

// Phones drop connections when you switch apps, so try again before giving up.
async function get(path) {
  for (let attempt = 1; ; attempt++) {
    const since = Date.now(), stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 40000);
    try {
      const reply = await fetch(SERVER + path, { signal: stop.signal });
      if (!reply.ok) throw new Error("the voice server answered " + reply.status);
      const body = await reply.arrayBuffer();
      if (Date.now() - since > 5000) postMessage({ log: "server was slow: " + (Date.now() - since) + " ms" });
      return body;
    } catch (e) {
      postMessage({ log: "attempt " + attempt + " failed after " + (Date.now() - since) + " ms: " + e.message });
      if (attempt === 4) throw new Error("couldn't reach the voice. Check your connection and tap the button again");
      await new Promise(done => setTimeout(done, 2000 * attempt));
    }
  }
}

async function load() {                                // also wakes the server if it's asleep
  await get("/");
}

const query = (sound, voice) => "/note?voice=" + voice + "&ph=" + encodeURIComponent(sound);

async function prepare({ sound, voice }) {             // the server gets each sound ready once
  const key = voice + "|" + sound;
  if (sounds[key]) return false;
  await get(query(sound, voice));
  return sounds[key] = true;
}

async function sing({ sound, voice, hz, seconds }) {
  const key = [voice, sound, hz, seconds].join("|");
  timing = "reused";
  if (!notes[key]) {
    const t = performance.now();
    notes[key] = new Float32Array(await get(query(sound, voice) + "&hz=" + hz.toFixed(2) + "&sec=" + seconds.toFixed(3)));
    timing = "sung in " + Math.round(performance.now() - t) + " ms";
  }
  return notes[key];
}

async function handle(data) {
  try {
    let clip;
    if (data.prepare) {
      const t = performance.now();
      timing = (await prepare(data)) ? "prepared in " + Math.round(performance.now() - t) + " ms" : "";
    } else clip = data.sound ? await sing(data) : await load();
    postMessage({ id: data.id, clip, timing: data.sound ? timing : "" });
  } catch (e) {
    postMessage({ id: data.id, error: e.message });
  }
}

// One job at a time: the voice can't do two at once.
let queue = Promise.resolve();
onmessage = ({ data }) => { queue = queue.then(() => handle(data)); };
