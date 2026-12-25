// The lyric video. index.html calls Video.load(tune), Video.prepare(...) and then Video.draw(seconds).
window.Video = (() => {
const c = document.getElementById("video"), g = c.getContext("2d"), W = 720, TAU = Math.PI * 2;
const clamp = x => Math.max(0, Math.min(1, x)), out = x => 1 - Math.pow(1 - clamp(x), 3);
const hsl = (h, l = 55, a = 1) => `hsla(${((h % 360) + 360) % 360},95%,${l}%,${a})`;
const rnd = i => { const v = Math.sin(i * 127.1 + 31.7) * 43758.5453; return v - Math.floor(v); };
let BEAT = 0.5;
const beat = t => Math.exp(-((t / BEAT) % 1) * 5);        // a thump on every beat
const pop = a => Math.exp(-a * 9);

// ---- pictures, served alongside the app ----
const IMG = {}, asked = {};
const file = k => k === "cut" || /^prune\d$/.test(k) ? k + ".png" : k + ".jpg";
function picture(server, key) {
  return asked[key] = asked[key] || new Promise(done => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    const give = () => { delete asked[key]; done(); };
    const timer = setTimeout(give, 15000);
    i.onload = () => { clearTimeout(timer); IMG[key] = i; done(); };
    i.onerror = () => { clearTimeout(timer); give(); };
    i.src = "../pics/" + file(key);
  });
}
// The part of a picture to use: all of it, or one frame of a 6-by-5 sheet of moving pictures.
function frameOf(key, t) {
  let im = IMG[key];
  if (im.tagName === "VIDEO") {                       // a GIF
    if (im.paused) im.play().catch(() => {});
    if (im.readyState >= 2) return { im, x: 0, y: 0, w: im.videoWidth, h: im.videoHeight };
    im = im.still;
  }
  if (key !== "horse" && key !== "action") return { im, x: 0, y: 0, w: im.width, h: im.height };
  const n = Math.floor(t * 10) % 30, w = im.width / 6, h = im.height / 5;
  return { im, x: (n % 6) * w, y: Math.floor(n / 6) * h, w, h };
}
// Fill the square with a picture, centred on (fx, fy), zoomed and tilted.
function photo(p, fx, fy, zoom, tilt = 0) {
  const k = Math.max(W / p.w, W / p.h) * zoom, w = p.w * k, h = p.h * k;
  const x = Math.max(W - w, Math.min(0, 360 - fx * w)), y = Math.max(W - h, Math.min(0, 360 - fy * h));
  g.save(); g.translate(360, 360); g.rotate(tilt); g.translate(-360, -360);
  g.drawImage(p.im, p.x, p.y, p.w, p.h, x, y, w, h); g.restore();
}
// Where the camera starts and ends on each picture, and how close it is.
const SHOTS = {
  heli: [.35,.5,.5,.5], july: [.5,.2,.5,.55], horse: [.5,.28,.5,.34], bear: [.47,.55,.47,.5,1.1], creature: [.45,.6,.45,.35],
  lawn: [.4,.25,.55,.7], poster: [.45,.38,.45,.34,1.25], weather: [.65,.2,.5,.55], duck: [.35,.6,.62,.6], bar: [.28,.45,.66,.45],
  carrot: [.62,.45,.4,.55], drive: [.28,.5,.72,.55], pool: [.4,.5,.55,.55], action: [.5,.55,.5,.55], prunes: [.4,.4,.55,.6,1.3]
};
function shot(key, t, a, calm) {
  const [x0, y0, x1, y1, zoom = 1.04] = SHOTS[key], p = out(a * (calm ? .35 : 1.6));
  photo(frameOf(key, t), x0 + (x1 - x0) * p, y0 + (y1 - y0) * p,
    zoom + Math.min(a, 3) * (calm ? .04 : .18) + (calm ? 0 : .3 * pop(a)), calm ? 0 : Math.sin(t * 6) * .02);
}
function sprite(key, x, y, h, rot, sx = 1, sy = 1) {
  const im = IMG[key];
  if (!im) return;
  const w = im.width * h / im.height;
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(sx, sy); g.drawImage(im, -w / 2, -h / 2, w, h); g.restore();
}
function pruneRain(t, n = 14) {
  for (let i = 0; i < n; i++) {
    const y = ((t * (260 + rnd(i) * 260) + rnd(i + 4) * 1000) % 1000) - 140;
    sprite("prune" + i % 7, rnd(i + 11) * 720, y, 70 + rnd(i + 2) * 90, t * (rnd(i + 7) - .5) * 9 + i);
  }
}
function hop(t) {
  const p = (t / BEAT) % 1, side = Math.floor(t / BEAT) % 2 ? 1 : -1;
  sprite("cut", 360 + side * 190, 520 - Math.sin(p * Math.PI) * 170, 330, side * Math.sin(p * Math.PI) * .45, side, 1 - .18 * Math.exp(-p * 9));
}
function parade(t) {
  for (let i = 0; i < 5; i++) sprite("cut", ((t * 260 + i * 190) % 950) - 110, 620 - Math.abs(Math.sin(t * 9 + i)) * 70, 190, Math.sin(t * 9 + i) * .3);
}

// ---- drawn backgrounds ----
const flat = col => { g.fillStyle = col; g.fillRect(0, 0, W, W); };
function rays(t, back, ray, speed = .5) {
  flat(back); g.save(); g.translate(360, 360); g.rotate(t * speed); g.fillStyle = ray;
  for (let i = 0; i < 12; i++) { g.rotate(TAU / 12); g.beginPath(); g.moveTo(0, 0); g.lineTo(620, -80); g.lineTo(620, 80); g.fill(); }
  g.restore();
}
function tunnel(t) {
  flat("#000"); g.save(); g.translate(360, 360);
  for (let i = 16; i > 0; i--) {
    const k = ((i + t / BEAT * 1.5) % 16) / 16, r = k * k * 640 + 6;
    g.save(); g.rotate(t * 1.3 + i * .22); g.strokeStyle = hsl(i * 24 + t * 120); g.lineWidth = 6 + k * 46; g.strokeRect(-r, -r, r * 2, r * 2); g.restore();
  }
  g.restore();
}
function eye(x, y, r, t, i) {
  g.fillStyle = "#fff"; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  const a = t * 7 + i * 2;
  g.fillStyle = "#111"; g.beginPath(); g.arc(x + Math.cos(a) * r * .4, y + Math.sin(a * 1.3) * r * .4, r * .45, 0, TAU); g.fill();
}
function eyes(t) {
  flat(hsl(t * 70 + 280, 45));
  for (let i = 0; i < 15; i++) {
    const x = (i % 4) * 200 + 60 + (i >> 2) % 2 * 90, y = (i >> 2) * 200 + 70, r = 42 + 22 * rnd(i) + 14 * beat(t + i * .07);
    eye(x - r * .95, y, r, t, i); eye(x + r * .95, y, r, t, i + .5);
  }
}
const HEART = ["0110110", "1111111", "1111111", "0111110", "0011100", "0001000"];
function pixel(x, y, s, col) { g.fillStyle = col; HEART.forEach((r, j) => [...r].forEach((v, i) => { if (+v) g.fillRect(x + i * s, y + j * s, s, s); })); }
function hearts(t) {
  const gr = g.createRadialGradient(360, 360, 20, 360, 360, 520);
  gr.addColorStop(0, "#ff4fa0"); gr.addColorStop(1, "#3b0a78"); flat(gr);
  for (let i = 0; i < 14; i++) pixel((i * 211) % 680, 780 - ((t * (70 + i * 11) + i * 137) % 860), 5 + i % 4 * 2, i % 3 ? "#ff2d55" : "#ff9ecf");
}
function disco(t) {
  const n = Math.floor(t / BEAT * 2);
  for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) { g.fillStyle = hsl(rnd(x * 7 + y * 13 + n) * 360, 45); g.fillRect(x * 120, y * 120, 116, 116); }
}
function toast(x, y, r, a) {
  g.save(); g.translate(x, y); g.rotate(a);
  g.fillStyle = "#b5651d"; g.beginPath(); g.roundRect(-r, -r * .8, r * 2, r * 1.8, r * .25); g.arc(-r * .45, -r * .75, r * .62, 0, TAU); g.arc(r * .45, -r * .75, r * .62, 0, TAU); g.fill();
  g.fillStyle = "#f7d08a"; g.beginPath(); g.roundRect(-r * .8, -r * .75, r * 1.6, r * 1.55, r * .2); g.fill();
  g.fillStyle = "#333"; g.beginPath(); g.arc(-r * .3, -r * .1, r * .1, 0, TAU); g.arc(r * .3, -r * .1, r * .1, 0, TAU); g.fill();
  g.strokeStyle = "#333"; g.lineWidth = r * .08; g.beginPath(); g.arc(0, r * .1, r * .3, .2, Math.PI - .2); g.stroke(); g.restore();
}
function toasters(t, back = "#1c1466") {
  flat(back);
  for (let i = 0; i < 9; i++) {
    const x = 900 - ((t * (160 + i * 17) + i * 233) % 1100), y = ((i * 173 + t * (60 + i * 9)) % 900) - 90, f = Math.sin(t * 18 + i);
    g.fillStyle = "#fff";
    for (const d of [-1, 1]) { g.beginPath(); g.ellipse(x + d * 62, y - 22 - f * 22, 38, 17, -d * (.5 + f * .5), 0, TAU); g.fill(); }
    toast(x, y, 42, -.25);
  }
}
function grid(t, back = "#12063a", line = "#35e0ff") {
  flat(back); g.strokeStyle = line; g.lineWidth = 4;
  for (let i = 0; i < 14; i++) {
    const k = ((i + t / BEAT * .5) % 14) / 14, y = 360 + k * k * 380;
    g.globalAlpha = k; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.moveTo(0, 720 - y); g.lineTo(W, 720 - y); g.stroke();
  }
  g.globalAlpha = .6; g.beginPath();
  for (let i = -9; i <= 9; i++) { g.moveTo(360 + i * 12, 360); g.lineTo(360 + i * 150, 720); g.moveTo(360 + i * 12, 360); g.lineTo(360 + i * 150, 0); }
  g.stroke(); g.globalAlpha = 1;
}
function boom(t) {
  flat("#14001f");
  for (let b = 0; b < 5; b++) {
    const life = ((t / BEAT + b * .37) % 2) / 2, n = Math.floor((t / BEAT + b * .37) / 2), x = 90 + rnd(n * 5 + b) * 540, y = 90 + rnd(n * 7 + b + 3) * 540;
    for (let i = 0; i < 20; i++) { const a = i / 20 * TAU, r = out(life) * 260; pixel(x + Math.cos(a) * r, y + Math.sin(a) * r + life * life * 140, Math.max(1, 5 * (1 - life)), hsl(rnd(n + b) * 360, 60)); }
  }
}
// Soft drifting blobs of colour, for the quieter songs.
function blobs(t, back, colors) {
  flat(back);
  for (let i = 0; i < 9; i++) {
    const x = 360 + Math.sin(t * .4 + i * 2) * 300, y = 360 + Math.cos(t * .3 + i * 1.3) * 300, r = 90 + 80 * rnd(i);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, colors[i % colors.length]); gr.addColorStop(1, colors[i % colors.length] + "00");
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
function stripes(t, a, b) {
  flat(a); g.fillStyle = b;
  for (let i = -8; i < 16; i++) { const x = i * 100 + (t * 160) % 100; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 50, 0); g.lineTo(x - 250, 720); g.lineTo(x - 300, 720); g.fill(); }
}
const DRAWN = {
  burst: t => rays(t, "#ff7a1a", "#ff9d2e"), tunnel, eyes, hearts, disco, toasters, boom, grid,
  breakfast: t => toasters(t, "#8fd8f0"),
  sunny: t => rays(t, "#ffd23f", "#ffe27a", .25),
  gold: t => rays(t, "#2a1703", "#4d2e06", .12),
  spa: t => blobs(t, "#0d5c6b", ["#7ff0d8", "#b9a7ff", "#ffd6e8"]),
  pastel: t => blobs(t, "#ffe3ef", ["#ffd166", "#8fe3ff", "#c8a2ff"]),
  road: t => stripes(t, "#0022cc", "#45cfff"),
  danger: t => stripes(t, "#171717", "#ffcf00"),
  red: t => grid(t, "#1a0000", "#ff4422")
};

// ---- words ----
function text(s, x, y, font, size, fill, edge, dx) {
  g.font = size + "px " + font; g.textAlign = "center"; g.textBaseline = "middle";
  if (edge) { g.fillStyle = edge[0]; g.fillText(s, x - dx, y + dx * .6); g.fillStyle = edge[1]; g.fillText(s, x + dx, y - dx * .3); }
  g.fillStyle = fill; g.fillText(s, x, y);
}
function fit(s, font, max, width) { g.font = max + "px " + font; return Math.min(max, max * width / g.measureText(s).width); }
function outlined(s, x, y, font, size, fill, line = "#0009", width = 12) {
  g.font = size + "px " + font; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
  g.lineWidth = width; g.strokeStyle = line; g.strokeText(s, x, y); g.fillStyle = fill; g.fillText(s, x, y);
}
function letters(w, font, z, each) {
  g.font = z + "px " + font;
  let x = 360 - g.measureText(w).width / 2;
  [...w].forEach((ch, i) => { g.font = z + "px " + font; const cw = g.measureText(ch).width; each(ch, i, x + cw / 2); x += cw; });
}
// Each style draws one word; a is the time since it started.
const STYLES = {
  pop(w, a) {
    const k = 1 + .6 * Math.exp(-a * 14) * Math.cos(a * 28), z = fit(w, "poppins", 190, 600);
    g.save(); g.translate(360, 360); g.scale(k, k);
    for (let i = 7; i > 0; i--) text(w, i, i, "poppins", z, "#0d8f99");
    text(w, 0, 0, "poppins", z, "#f4fff8"); g.restore();
  },
  trail(w, a, t, n) {
    const z = fit(w, "bangers", 210, 620), dir = n % 2 ? 1 : -1;
    for (let i = 6; i >= 0; i--) {
      g.globalAlpha = i ? .11 * (7 - i) * clamp(1.2 - a * 2) : 1;
      text(w, 360 + dir * 560 * (1 - out((a - i * .035) / .22)), 360, "bangers", z, "#fff7d6", i ? null : ["#ff3b2f", "#2fd0ff"], 7);
    }
    g.globalAlpha = 1;
  },
  echo(w, a) {
    const z = fit(w, "anton", 150, 560), gap = z * 1.25 * out(a / .18);
    for (const i of [-2, 2, -1, 1, 0]) {
      g.globalAlpha = i ? (Math.abs(i) > 1 ? .3 : .6) : 1;
      outlined(w, 360, 360 + i * gap, "anton", z, i ? "#ffcf33" : "#fff", "#0006", 8);
    }
    g.globalAlpha = 1;
  },
  brush(w, a) {
    const z = fit(w, "marker", 190, 590), k = 1 + 2.2 * Math.pow(1 - clamp(a / .16), 3);
    g.save(); g.translate(360, 360); g.rotate(-.12); g.scale(k, k); outlined(w, 0, 0, "marker", z, "#fff", "#3a1c08", 16); g.restore();
  },
  glitch(w, a) {
    const z = fit(w, "bangers", 200, 600), j = Math.exp(-a * 7) * 26 + 3;
    for (let s = 0; s < 5; s++) {
      g.save(); g.beginPath(); g.rect(0, 360 - z * .6 + s * z * .24, 720, z * .24 + 1); g.clip();
      text(w, 360 + (a < .2 ? Math.sin(s * 9 + a * 70) * j : 0), 360, "bangers", z, "#fdfbe8", ["#ff5a1f", "#1ee07f"], j * .5 + 3);
      g.restore();
    }
  },
  rain(w, a, t) {
    const z = fit(w, "bangers", 210, 620);
    letters(w, "bangers", z, (ch, i, x) => {
      const p = clamp((a - i * .025) / .16);
      g.save(); g.translate(x, 360 - (1 - out(p)) * 560 + Math.sin(t * 14 + i) * 22 * p); g.rotate(Math.sin(t * 11 + i * 2) * .18);
      text(ch, 0, 0, "bangers", z, hsl(i * 45 + t * 300, 62), ["#000", "#fff"], 7); g.restore();
    });
  },
  explode(w, a) {
    const z = fit(w, "poppins", 180, 610), p = out(a / .2);
    letters(w, "poppins", z, (ch, i, x) => {
      g.save(); g.translate(x + (1 - p) * (rnd(i) - .5) * 1500, 360 + (1 - p) * (rnd(i + 5) - .5) * 1500); g.rotate((1 - p) * (rnd(i + 2) - .5) * 14);
      text(ch, 0, 0, "poppins", z, "#fff", ["#ff00aa", "#00e5ff"], 9); g.restore();
    });
  },
  vortex(w, a, t) {
    const z = fit(w, "anton", 260, 620);
    for (let i = 7; i >= 0; i--) {
      const p = out((a - i * .025) / .24);
      g.save(); g.translate(360, 360); g.rotate((1 - p) * TAU * 1.5); g.scale(p * (1 + i * .03), p * (1 + i * .03)); g.globalAlpha = i ? .18 : 1;
      if (i) text(w, 0, 0, "anton", z, hsl(i * 50 + t * 200, 60)); else outlined(w, 0, 0, "anton", z, "#fff", "#000", 8);
      g.restore();
    }
  },
  coin(w, a, t) {
    const z = fit(w, "anton", 230, 600), f = a < .3 ? Math.cos((1 - out(a / .3)) * Math.PI * 3) : 1;
    g.save(); g.translate(360, 360); g.scale(Math.abs(f) < .05 ? .05 : f, 1.7 + .25 * Math.sin(t * 20) * Math.exp(-a * 5));
    for (let i = 18; i > 0; i -= 2) text(w, i, i, "anton", z, hsl(330 - i * 6, 45));
    text(w, 0, 0, "anton", z, "#ffe600"); g.restore();
  },
  huge(w, a, t) {
    const z = fit(w, "anton", 520, 700), k = 1 + 3 * Math.pow(1 - clamp(a / .13), 3), j = 22 * Math.exp(-a * 4) + 4;
    g.save(); g.translate(360 + Math.sin(t * 91) * j, 360 + Math.cos(t * 77) * j); g.scale(k, k * Math.min(2.6, 520 / z));
    for (const [dx, col] of [[-12, "#ff0044"], [12, "#00ffcc"], [0, "#fff"]]) text(w, dx, 0, "anton", z, col);
    g.restore();
  },
  ring(w, a, t) {
    const z = fit(w, "marker", 170, 540), s = fit(w, "marker", 56, 220);
    for (let i = 0; i < 8; i++) {
      const q = i / 8 * TAU + t * 2.6, r = 270 * out(a / .2);
      g.save(); g.translate(360 + Math.cos(q) * r, 360 + Math.sin(q) * r); g.rotate(q + Math.PI / 2); text(w, 0, 0, "marker", s, hsl(i * 45, 65)); g.restore();
    }
    g.save(); g.translate(360, 360); g.rotate(Math.sin(t * 9) * .14); outlined(w, 0, 0, "marker", z, "#fff", "#000", 16); g.restore();
  },
  // gentle: fades and floats up
  float(w, a, t) {
    const z = fit(w, "poppins", 150, 580);
    g.globalAlpha = out(a / .35); outlined(w, 360, 360 + (1 - out(a / .5)) * 60 + Math.sin(t * 2) * 8, "poppins", z, "#fff", "#0d5c6bcc", 14); g.globalAlpha = 1;
  },
  // stately: gold letters that swell into place
  gilt(w, a) {
    const z = fit(w, "anton", 210, 600), k = .7 + .3 * out(a / .4);
    g.save(); g.translate(360, 360); g.scale(k, k * 1.25); g.globalAlpha = out(a / .2);
    outlined(w, 0, 0, "anton", z, "#ffd76a", "#3a2400", 14); g.restore(); g.globalAlpha = 1;
  }
};

// ---- wipes between lines ----
function wipe(p, kind) {
  if (p <= 0 || p >= 1) return;
  const q = Math.sin(p * Math.PI);
  if (kind === "bars") {
    for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? "#45cfff" : "#0022cc"; g.fillRect(-1020 + clamp(p * 1.7 - (i % 3) * .12 - i * .03) * 1600 + i * 62, 0, 40 + ((i * 53) % 90), 720); }
    g.fillStyle = "#45cfff"; g.fillRect(360 - 420 * q * q * q, 0, 840 * q * q * q, 720);
  } else if (kind === "blocks") {
    for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) { const s = 96 * clamp(q * 2.2 - (x + y) * .07); g.fillStyle = hsl((x + y) * 25, 55); g.fillRect(x * 90 + 45 - s / 2, y * 90 + 45 - s / 2, s, s); }
  } else if (kind === "rings") {
    for (let i = 9; i > 0; i--) { g.fillStyle = i % 2 ? "#ffe600" : "#ff0077"; g.beginPath(); g.arc(360, 360, Math.max(0, q * 1.5 - (9 - i) * .06) * i * 75, 0, TAU); g.fill(); }
  } else if (kind === "spin") {
    g.save(); g.translate(360, 360); g.rotate(p * 4);
    for (let i = 0; i < 10; i++) { g.fillStyle = i % 2 ? "#00e5ff" : "#7a00ff"; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 720 * q, i * TAU / 10, (i + 1) * TAU / 10); g.fill(); }
    g.restore();
  } else {                                   // a soft fade to the theme's colour
    g.globalAlpha = q; flat(kind); g.globalAlpha = 1;
  }
}

// ---- one theme per song ----
// A scene is a picture's name or a drawn background's name, with an optional extra on top.
const EVERYTHING = [["horse"], ["carrot"], ["lawn"], ["disco", hop], ["drive"], ["bar"], ["weather"], ["tunnel", hop], ["action"], ["duck"], ["heli"],
  ["boom", pruneRain], ["pool"], ["poster"], ["july"], ["toasters", pruneRain], ["creature", pruneRain], ["bear"], ["burst", parade], ["prunes"],
  ["eyes"], ["hearts", parade]];
const WILD = { wild: true, per: "word", styles: ["pop", "rain", "echo", "huge", "explode", "glitch", "vortex", "trail", "ring", "coin", "brush"],
  wipes: ["blocks", "rings", "spin", "bars"] };
const THEMES = {
  "Happy Birthday": { ...WILD, scenes: EVERYTHING, spare: "disco" },
  "Jingle: Crazy Bob's cars": { ...WILD, spare: "tunnel", scenes: [["bar"], ["drive"], ...EVERYTHING], styles: ["huge", "vortex", "ring", "coin", "explode", "rain"] },
  "Funiculi Funicula": { per: "half", scenes: [["horse"], ["weather"], ["carrot"], ["bar"]], styles: ["pop", "rain"], wipes: ["rings"], spare: "sunny" },
  "Jingle Bells": { per: "line", scenes: [["july"], ["lawn"], ["heli"]], styles: ["brush"], wipes: ["#7a3b0c"], spare: "sunny", tint: "#ff8a0018" },
  "Twinkle Twinkle": { calm: true, per: "line", scenes: [["pool"], ["duck"], ["spa"]], styles: ["float"], wipes: ["#bff3ea"], spare: "spa", tint: "#7ff0d81c" },
  "Ode to Joy": { calm: true, per: "line", scenes: [["poster"], ["bear"], ["gold"]], styles: ["gilt", "echo"], wipes: ["#140b00"], spare: "gold", tint: "#a0660022" },
  "Row Your Boat": { per: "line", scenes: [["drive"], ["carrot"]], styles: ["trail"], wipes: ["bars"], spare: "road" },
  "Jingle: Moon Puffs cereal": { per: "half", scenes: [["breakfast", pruneRain], ["prunes"], ["pastel", pruneRain]], styles: ["pop", "explode"], wipes: ["#ffe3ef"], spare: "pastel" },
  "Jingle: Turbo Frog toy": { per: "half", shake: 14, scenes: [["action"], ["creature"], ["boom", hop], ["danger", parade], ["red", hop]], styles: ["glitch", "huge"], wipes: ["#fff1c9", "bars"], spare: "red" },
  "William Tell Overture": { per: "half", scenes: [["horse"], ["drive"], ["horse"], ["sunny"]], styles: ["pop", "coin", "brush"], wipes: ["bars", "#fff1c9"], spare: "road" },
  "1812 Overture": { per: "half", scenes: [["sunny"], ["drive"], ["sunny"], ["drive"]], styles: ["pop", "coin", "brush"], wipes: ["bars", "#fff1c9"], spare: "road" },
  "Ode to Joy": { per: "half", scenes: [["sunny"], ["drive"], ["sunny"], ["drive"]], styles: ["pop", "coin", "brush"], wipes: ["bars", "#fff1c9"], spare: "road" },
  "Beethoven's Fifth": { per: "half", scenes: [["drive"], ["sunny"], ["drive"], ["sunny"]], styles: ["pop", "coin", "brush"], wipes: ["bars", "#fff1c9"], spare: "road" },
  "In the Hall of the Mountain King": { per: "half", scenes: [["drive"], ["horse"], ["drive"], ["horse"]], styles: ["pop", "coin", "brush"], wipes: ["bars", "#fff1c9"], spare: "road" },
  "Can-Can": { per: "half", scenes: [["sunny"], ["horse"], ["sunny"], ["horse"]], styles: ["pop", "coin", "brush"], wipes: ["bars", "#fff1c9"], spare: "road" },
  "The Blue Danube": { per: "half", scenes: [["sunny"], ["drive"], ["sunny"], ["drive"]], styles: ["pop", "coin", "brush"], wipes: ["bars", "#fff1c9"], spare: "road" },
  "Silent Night": { per: "half", scenes: [["sunny"], ["drive"], ["sunny"], ["drive"]], styles: ["pop", "coin", "brush"], wipes: ["bars", "#fff1c9"], spare: "road" },
  "Camptown Races": { per: "half", scenes: [["horse"], ["sunny"], ["horse"], ["drive"]], styles: ["pop", "coin", "brush"], wipes: ["bars", "#fff1c9"], spare: "road" },
  "Oh! Susanna": { per: "half", scenes: [["horse"], ["sunny", hop], ["drive"], ["lawn"]], styles: ["pop", "brush", "coin"], wipes: ["bars"], spare: "sunny" },
  "Take Me Out to the Ball Game": { per: "half", scenes: [["july"], ["lawn"], ["burst", parade], ["bar"]], styles: ["pop", "ring"], wipes: ["rings", "#fff1c9"], spare: "burst" },
  "Daisy Bell": { calm: true, per: "line", scenes: [["gold"], ["poster"], ["spa"], ["duck"]], styles: ["float", "gilt"], wipes: ["#1a0f2e"], spare: "spa" },
  "My Bonnie": { calm: true, per: "line", scenes: [["pool"], ["duck"], ["spa"]], styles: ["float", "echo"], wipes: ["#0b3a5c"], spare: "spa", tint: "#2060ff1c" },
  "She'll Be Coming Round the Mountain": { per: "half", shake: 6, scenes: [["horse"], ["drive"], ["sunny"], ["heli"]], styles: ["pop", "trail", "huge"], wipes: ["bars"], spare: "road" },
  "Yankee Doodle": { per: "half", scenes: [["july"], ["horse"], ["burst", parade], ["lawn"]], styles: ["pop", "coin"], wipes: ["#b00020", "#0a2a7a"], spare: "burst" },
  "When the Saints Go Marching In": { per: "half", shake: 8, scenes: [["burst", parade], ["bar"], ["disco", hop], ["action"]], styles: ["huge", "ring", "explode"], wipes: ["rings", "bars"], spare: "disco" },
  "Auld Lang Syne": { calm: true, per: "line", scenes: [["bar"], ["gold"], ["pool"], ["hearts"]], styles: ["gilt", "float"], wipes: ["#140b00"], spare: "gold" },
  "We Wish You a Merry Christmas": { per: "line", scenes: [["hearts", parade], ["poster"], ["pastel"], ["lawn"]], styles: ["pop", "ring"], wipes: ["#b00020", "#0a5c2a"], spare: "pastel" },
  "Do Your Ears Hang Low": { per: "half", shake: 14, scenes: [["duck"], ["bar"], ["horse"], ["grid"]], styles: ["huge", "pop", "explode"], wipes: ["bars", "#111"], spare: "grid" },
  "Country: My Old Truck": { per: "line", scenes: [["drive"], ["lawn"], ["july"]], styles: ["brush"], wipes: ["#5a2c08"], spare: "road", tint: "#ff8a0018" },
  "R&B: Half a Burrito": { calm: true, per: "line", scenes: [["bar"], ["pool"], ["hearts"]], styles: ["float", "echo"], wipes: ["#2a0033"], spare: "hearts", tint: "#b0009028" },
  "Hip Hop: Rotisserie": { per: "half", shake: 6, scenes: [["bar"], ["duck"], ["grid"], ["weather"]], styles: ["huge", "pop"], wipes: ["bars"], spare: "grid" },
  "Pop: Dancing in My Car": { per: "half", scenes: [["drive"], ["disco", hop], ["carrot"], ["hearts"]], styles: ["pop", "ring", "coin"], wipes: ["rings", "#ffd1ea"], spare: "disco" },
  "Rock: Wear the Coat": { per: "half", shake: 8, scenes: [["action"], ["drive"], ["tunnel", hop], ["heli"]], styles: ["explode", "rain", "huge"], wipes: ["bars", "#111"], spare: "tunnel" },
  "Metal: Toaster of Doom": { per: "half", shake: 14, scenes: [["toasters"], ["creature"], ["boom", hop], ["eyes"], ["action"]], styles: ["glitch", "vortex", "huge"], wipes: ["#000", "#b00000"], spare: "red", tint: "#40000030" },
  "Yodel: Goat Shoe": { per: "line", scenes: [["horse"], ["sunny"], ["heli"], ["carrot"]], styles: ["trail", "pop"], wipes: ["#cfefff"], spare: "sunny" }
};
const pictureNames = theme => {
  const names = new Set();
  for (const [name, extra] of theme.scenes) {
    if (SHOTS[name]) names.add(name);
    if (extra === hop || extra === parade) names.add("cut");
    if (extra === pruneRain) for (let i = 0; i < 7; i++) names.add("prune" + i);
  }
  return [...names];
};

// ---- pictures you added yourself ----
let mine = [];
function setPhotos(list) {
  for (let n = 0; n < 4; n++) delete IMG["mine" + n];
  mine = list.map((p, n) => {
    const key = SHOTS[p.id] ? p.id : "mine" + n;       // one of the app's own, or one you added
    IMG[key] = p.image;
    if (!SHOTS[p.id]) SHOTS[key] = [.5, .4, .5, .4];
    return key;
  });
}
// If you picked any, the video uses only those, taking turns every half line.
// A surprise GIF takes the second half of each line. If you added pictures it takes every other
// line instead, and only if that still leaves room for all of them.
const late = w => w.index >= Math.floor(words.filter(x => x.line === w.line).length / 2);
function gifLine(line) {
  if (!IMG["gif" + line]) return false;
  if (!mine.length) return true;
  const lines = [...new Set(words.map(x => x.line))];
  const taken = lines.filter(l => l % 2 === 0 && IMG["gif" + l]).length;
  return line % 2 === 0 && lines.length * 2 - taken >= mine.length;
}
function mineFor(w) {                              // your pictures, in turn, in the slots the GIFs leave
  let before = 0;
  for (let l = 0; l < w.line; l++) if (gifLine(l)) before++;
  return mine[(w.line * 2 + (late(w) ? 1 : 0) - before) % mine.length];
}

// ---- surprise GIFs, one for each line ----
let found = [];
function setGifs(list) {
  for (let n = 0; n < 4; n++) delete IMG["gif" + n];
  found = [];
  list.forEach((v, n) => { if (v) { const key = "gif" + n; IMG[key] = v; SHOTS[key] = [.5, .5, .5, .5]; found.push(key); } });
}

// ---- the song being shown ----
let theme = THEMES["Happy Birthday"], words = [], lineStarts = [], END = 0;

async function load(tune, server) {
  const wanted = THEMES[tune] || THEMES["Happy Birthday"];
  await Promise.all([...pictureNames(wanted).map(k => IMG[k] ? null : picture(server, k)),
    ...["anton", "bangers", "marker", "poppins"].map(f => document.fonts.load("40px " + f).catch(() => {}))]);
}

// events: one for each syllable, {t, line, shown: words so far, index}
function prepare(events, total, seconds, tune) {
  theme = THEMES[tune] || THEMES["Happy Birthday"];
  BEAT = seconds; END = total; words = [];
  let last = null;
  for (const e of events) {
    if (e.index < 0) continue;
    if (last && last.line === e.line && last.index === e.index) last.hits.push(e.t);
    else words.push(last = { text: e.shown[e.index].toUpperCase(), line: e.line, index: e.index, hits: [e.t] });
  }
  lineStarts = words.filter((w, i) => i && words[i - 1].line !== w.line).map(w => w.hits[0]);
}

// Which scene we're in, and when it began: every word, half line or line.
function sceneAt(n) {
  const w = words[n];
  const size = words.filter(x => x.line === w.line).length;
  const key = x => theme.per === "word" ? words.indexOf(x) : theme.per === "half" ? x.line * 2 + (x.index >= Math.ceil(words.filter(y => y.line === x.line).length / 2) ? 1 : 0) : x.line;
  const mine = key(w), order = [...new Set(words.map(key))];
  return { number: order.indexOf(mine), since: words.find(x => key(x) === mine).hits[0], size };
}
function background(scene, t, a) {
  const [name, extra] = scene;
  if (SHOTS[name]) {
    if (IMG[name]) shot(name, t, a, theme.calm); else DRAWN[theme.spare](t);
  } else DRAWN[name](t);
  return () => { if (extra) extra(t); };
}

// Every word at once, in short rows justified to the same width.
function finale(t, a) {
  // your pictures outnumber the GIFs at least two to one
  const blend = mine.length ? [...Array.from({ length: Math.max(mine.length, found.length * 2) }, (_, i) => mine[i % mine.length]), ...found] : [];
  const pics = (mine.length ? blend : [...found, ...pictureNames(theme)]).filter(k => SHOTS[k] && IMG[k]);
  if (!pics.length) DRAWN[theme.spare](t);
  else if (pics.length < (mine.length ? 2 : 3) || theme.calm && !mine.length) shot(pics[0], t, a, true);
  else {                                          // a sliding wall of the song's pictures
    flat("#000");
    for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) {
      const p = frameOf(pics[(r * 4 + i) % pics.length], t), s = Math.min(p.w, p.h);
      const x = ((i * 240 + (r % 2 ? 1 : -1) * t * 90) % 1440 + 1440) % 1440 - 240;
      g.drawImage(p.im, p.x + (p.w - s) / 2, p.y + (p.h - s) * .3, s, s, x, r * 180, 236, 176);
    }
  }
  flat("#0009");
  const rows = [""];
  for (const w of words) {
    const r = rows[rows.length - 1];
    if (r && (r + " " + w.text).length > 14) rows.push(w.text); else rows[rows.length - 1] = (r + " " + w.text).trim();
  }
  const sizes = rows.map(r => fit(r, "anton", 400, 620)), tall = sizes.reduce((s, z) => s + z * 1.16, 0), k = Math.min(1, 660 / tall);
  let y = 360 - tall * k / 2;
  rows.forEach((r, i) => {
    const z = sizes[i] * k, h = z * 1.16, p = out((a - i * .07) / .3);
    g.globalAlpha = p; text(r, 360 + (theme.calm ? 0 : (1 - p) * (i % 2 ? 800 : -800)), y + h / 2, "anton", z, "#fff"); g.globalAlpha = 1;
    y += h;
  });
  if (theme.wild) for (let i = 0; i < 60; i++) {
    g.save(); g.translate(rnd(i + 8) * 720, ((a * (180 + rnd(i) * 260) + rnd(i + 3) * 900) % 900) - 90); g.rotate(a * (4 + rnd(i) * 6) + i);
    g.fillStyle = hsl(i * 37, 60); g.fillRect(-7, -4, 14, 9); g.restore();
  }
}

const copy = document.createElement("canvas");
copy.width = copy.height = W;
const cg = copy.getContext("2d");

function scenery(t) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (!words.length) return;
  if (t >= END) {
    finale(t, t - END);
    wipe((t - END + .22) / .5, theme.wipes[0]);
    return;
  }
  let n = -1;
  words.forEach((w, i) => { if (w.hits[0] <= t) n = i; });
  if (n < 0) {                                    // the intro
    if (mine.length) shot(mine[0], t, t, theme.calm);
    if (theme.wild) {
      if (!mine.length) tunnel(t);
      const left = Math.ceil((words[0].hits[0] - t) / BEAT), count = ["GO!", "1", "2", "3"][left - 1];
      if (count) STYLES.huge(count, (BEAT - (words[0].hits[0] - t) % BEAT) % BEAT, t);
    } else if (!mine.length) background(theme.scenes[0], t, t)();
    return;
  }
  const w = words[n], scene = sceneAt(n), a = t - w.hits[0];
  const hit = w.hits.filter(h => h <= t).pop(), since = t - hit;
  g.save(); g.translate(360, 360);
  if (!theme.calm) {
    const z = 1.05 + .05 * beat(t) + (theme.wild ? .1 * Math.exp(-since * 12) : 0), j = theme.shake ? theme.shake * Math.exp(-since * 8) : 0;
    g.rotate(Math.sin(t * 2.2) * (theme.wild ? .03 : .008)); g.scale(z, z); g.translate(Math.sin(t * 90) * j, Math.cos(t * 77) * j);
  }
  g.translate(-360, -360);
  const own = mine.length ? mineFor(w) : null;
  const gif = "gif" + w.line, surprised = late(w) && gifLine(w.line);
  const current = surprised ? [gif] : own ? [own] : theme.scenes[scene.number % theme.scenes.length], photoScene = !!(SHOTS[current[0]] && IMG[current[0]]);
  const extra = background(current, t, t - scene.since);
  g.restore();
  if (theme.tint) flat(theme.tint);
  extra();
  // Over a picture the word sits low and smaller, out of the way of faces.
  g.save(); g.translate(360, photoScene ? 560 : 360);
  const size = (photoScene ? .72 : 1) * (1 + (hit > w.hits[0] ? (theme.calm ? .08 : .3) * Math.exp(-since * 13) : 0));
  g.scale(size, size); g.translate(-360, -360);
  STYLES[theme.styles[n % theme.styles.length]](w.text, a, t, n);
  g.restore();
  if (theme.wild) {
    const last = !words[n + 1] || words[n + 1].line !== w.line;
    if (last && a < .3) {                          // tear the picture on the last word of a line
      cg.drawImage(c, 0, 0);
      for (let i = 0; i < 9; i++) { const y = rnd(i + Math.floor(t * 30)) * 660; g.drawImage(copy, 0, y, 720, 46, (rnd(i * 3 + Math.floor(t * 30)) - .5) * 130, y, 720, 46); }
    }
  }
  if (current[0].startsWith("gif")) { g.font = "bold 20px system-ui"; g.textAlign = "left"; g.fillStyle = "#ffffffaa"; g.fillText("POWERED BY GIPHY", 18, 700); }
  lineStarts.forEach((start, i) => wipe((t - start + .22) / .45, theme.wipes[i % theme.wipes.length]));
}

function draw(t) {
  scenery(t);
  g.setTransform(1, 0, 0, 1, 0, 0);
  text("ditto dev", 610, 682, "poppins", 40, "#ffffffcc");
}

return { load, prepare, draw, setPhotos, setGifs };
})();
