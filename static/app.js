/* SignSense – frontend
 * - Simulated smart glove: 5 flex sensors + IMU (roll/pitch/yaw, accel, gyro) at 50 Hz
 * - Real kNN sign classifier, trained in the browser on synthetic multi-user sensor data
 * - Glosses -> sentence via /api/compose (VEZILKA LLM), sentence -> speech via /api/tts
 * - Speech of the other person -> text on the phone via /api/asr (VEZILKA Whisper MK)
 * - Concept: a personal kit (two gloves + speaker + phone app) that a Deaf person carries everywhere
 * - The page plays four everyday conversations from start to end; nothing to set up
 */
"use strict";

/* ------------------------------------------------------------------ */
/* 1. Sign vocabulary – illustrative handshapes, to be validated with  */
/*    Deaf signers (National Union of the Deaf and Hard of Hearing).   */
/*    flex: thumb, index, middle, ring, pinky (0 = straight, 1 = bent) */
/* ------------------------------------------------------------------ */
const SIGNS = {
  "ЗДРАВО":      { flex: [.10, .00, .00, .00, .00], o: [0, -10, 0],  m: "wave",   a: 1.0 },
  "ЈАС":         { flex: [.70, .00, .90, .90, .90], o: [90, 0, 170], m: "tap",    a: .5 },
  "ТИ":          { flex: [.70, .00, .90, .90, .90], o: [0, 0, 0],    m: "push",   a: .5 },
  "БОЛКА":       { flex: [.70, .10, .85, .90, .90], o: [45, 10, 0],  m: "twist",  a: .8 },
  "ГЛАВА":       { flex: [.20, .00, .00, .00, .00], o: [90, 60, 0],  m: "tap",    a: .4 },
  "СТОМАК":      { flex: [.20, .00, .00, .00, .00], o: [0, -60, 0],  m: "circle", a: .6 },
  "ГРЛО":        { flex: [.50, .40, .40, .90, .90], o: [0, 40, 0],   m: "tap",    a: .3 },
  "ТЕМПЕРАТУРА": { flex: [.70, .05, .90, .90, .90], o: [90, 70, 0],  m: "wiggle", a: .4 },
  "ВЧЕРА":       { flex: [.00, .90, .90, .90, .90], o: [0, 80, -90], m: "back",   a: .6 },
  "ТРИ":         { flex: [.80, .00, .00, .90, .90], o: [0, 0, 0],    m: "static", a: 0 },
  "ДЕН":         { flex: [.30, .00, .00, .00, .00], o: [0, 0, 30],   m: "circle", a: .8 },
  "ЛЕК":         { flex: [.30, .60, .90, .90, .90], o: [0, 20, 0],   m: "tap",    a: .5 },
  "АЛЕРГИЈА":    { flex: [.35, .55, .80, .90, .90], o: [10, 28, 0],  m: "tap",    a: .55 },
  "АНТИБИОТИК":  { flex: [.30, .60, .60, .90, .90], o: [0, -10, 0],  m: "tap",    a: .3 },
  "ДА":          { flex: [.80, .90, .95, .95, .95], o: [0, 0, 0],    m: "nod",    a: .7 },
  "НЕ":          { flex: [.60, .10, .10, .95, .95], o: [0, 0, 0],    m: "wave",   a: .6 },
  "ПОМОШ":       { flex: [.40, .85, .90, .90, .90], o: [0, 10, 0],   m: "lift",   a: .7 },
  "ВОДА":        { flex: [.80, .00, .00, .00, .90], o: [0, 30, 0],   m: "tap",    a: .4 },
  "БЛАГОДАРАМ":  { flex: [.20, .00, .00, .00, .00], o: [0, 40, 0],   m: "push",   a: .6 },
  "КОЛКУ":       { flex: [.50, .50, .50, .50, .50], o: [0, 0, 0],    m: "flick",  a: .7 },
  "РАЗБИРА":     { flex: [.70, .30, .90, .90, .90], o: [80, 70, 0],  m: "flick",  a: .5 },
  "ПОВТОРИ":     { flex: [.50, .40, .90, .90, .90], o: [0, 0, 0],    m: "circle", a: .6 },
  "ПРАШАЊЕ":     { flex: [.70, .50, .90, .90, .90], o: [0, 0, 0],    m: "circle", a: .4 },
  "АВТОБУС":     { flex: [.60, .70, .70, .70, .70], o: [0, 0, 0],    m: "twist",  a: .5 },
  "ОДИ":         { flex: [.70, .05, .10, .90, .90], o: [0, -70, 0],  m: "push",   a: .8 },
  "ЦЕНТАР":      { flex: [.60, .00, .90, .90, .90], o: [0, -80, 0],  m: "circle", a: .3 },
  "КАДЕ":        { flex: [.30, .30, .80, .90, .90], o: [0, 0, 0],    m: "wiggle", a: .6 },
  "БАРА":        { flex: [.40, .30, .30, .30, .30], o: [0, 40, 0],   m: "circle", a: .7 },
  "ЈАКНА":       { flex: [.10, .95, .95, .95, .95], o: [0, 0, 0],    m: "back",   a: .4 },
  "ГОЛЕМ":       { flex: [.20, .00, .00, .00, .00], o: [90, 0, 90],  m: "push",   a: .7 },
  "ИМА":         { flex: [.30, .20, .20, .20, .20], o: [0, -20, 0],  m: "tap",    a: .3 },
};
const SIGN_NAMES = Object.keys(SIGNS);
const FINGER_NAMES = ["Палец", "Показалец", "Среден", "Безимен", "Мал"];
const PRECISION = .1; // how loosely the simulated hand signs: the value with the best recognition (99.9%)
const HZ = 50, FRAMES = 42; // ~0.84 s per sign

/* ------------------------------------------------------------------ */
/* 2. Random helpers (seeded, so training is reproducible)             */
/* ------------------------------------------------------------------ */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rand = mulberry32(42);
function gauss(sd = 1) {
  let u = 0, v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ */
/* 3. Synthetic sensor stream for one sign                            */
/* ------------------------------------------------------------------ */
// Motion -> accelerometer (g), gyroscope (°/s / 100) and on-screen hand movement
function motion(type, t, amp) {
  const w = 2 * Math.PI * t; // t in [0,1]
  const s = Math.sin, c = Math.cos;
  const z = { ax: 0, ay: 0, az: 0, gx: 0, gy: 0, gz: 0, dx: 0, dy: 0, dr: 0 };
  switch (type) {
    case "wave":   return { ...z, gz: amp * s(2 * w) * 2, ax: amp * s(2 * w) * .6, dx: amp * 18 * s(2 * w), dr: amp * 12 * s(2 * w) };
    case "tap":    { const p = Math.max(0, s(3 * w)) ** 3; return { ...z, ay: amp * p * 2.4, dy: -amp * 16 * p }; }
    case "circle": return { ...z, ax: amp * c(w) * 1.4, ay: amp * s(w) * 1.4, dx: amp * 16 * c(w), dy: amp * 16 * s(w) };
    case "nod":    return { ...z, gx: amp * s(2 * w) * 2, ay: amp * s(2 * w) * .4, dy: amp * 12 * Math.abs(s(2 * w)) };
    case "twist":  return { ...z, gy: amp * s(2 * w) * 2.2, dr: amp * 28 * s(2 * w) };
    case "push":   return { ...z, az: amp * s(w / 2) * 2, dy: -amp * 10 * s(w / 2) };
    case "back":   return { ...z, az: -amp * s(w / 2) * 1.3, gx: amp * s(w) * 1.2, dx: -amp * 20 * s(w / 2) };
    case "flick":  { const p = t > .5 ? Math.exp(-(t - .5) * 12) : 0; return { ...z, ax: amp * p * 2, gz: amp * p * 1.6, dx: amp * 14 * p }; }
    case "wiggle": return { ...z, gx: amp * s(5 * w) * .8, gy: amp * c(5 * w) * .8, dr: amp * 6 * s(5 * w) };
    case "lift":   return { ...z, ay: -amp * s(w / 2) * 1.6, gx: amp * s(w) * .5, dy: -amp * 22 * s(w / 2) };
    default:       return z;
  }
}

// noise: 0..1 ; user: per-signer offsets (different hands sign slightly differently)
function genStream(name, noise, user) {
  const S = SIGNS[name];
  const fsd = .025 + noise * .22, osd = 2 + noise * 22, msd = .05 + noise * .5;
  const ampJ = 1 + gauss(.12 + noise * .3);
  // per-performance sloppiness: a sloppy sign is off by a constant amount, not just jittery
  const offF = (user ? user.flex : [0, 0, 0, 0, 0]).map((v) => v + gauss(noise * .2));
  const offO = (user ? user.o : [0, 0, 0]).map((v) => v + gauss(noise * 22));
  const frames = [];
  for (let i = 0; i < FRAMES; i++) {
    const t = i / (FRAMES - 1);
    const env = Math.min(1, t * 5, (1 - t) * 5); // ease in/out of the handshape
    const m = motion(S.m, t, S.a * ampJ);
    frames.push({
      flex: S.flex.map((f, k) => clamp(f * (.25 + .75 * env) + offF[k] + gauss(fsd), 0, 1)),
      roll: S.o[0] * env + offO[0] + m.dr + gauss(osd),
      pitch: S.o[1] * env + offO[1] + gauss(osd),
      yaw: S.o[2] * env + offO[2] + gauss(osd),
      ax: m.ax + gauss(msd), ay: m.ay + gauss(msd), az: m.az + gauss(msd),
      gx: m.gx + gauss(msd), gy: m.gy + gauss(msd), gz: m.gz + gauss(msd),
      dx: m.dx, dy: m.dy,
    });
  }
  return frames;
}

/* ------------------------------------------------------------------ */
/* 4. Features + kNN classifier                                       */
/* ------------------------------------------------------------------ */
function features(frames) {
  const core = frames.slice(Math.floor(FRAMES * .2), Math.ceil(FRAMES * .8)); // steady part
  const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const std = (arr) => { const m = mean(arr); return Math.sqrt(mean(arr.map((x) => (x - m) ** 2))); };
  const f = [];
  for (let k = 0; k < 5; k++) f.push(mean(core.map((fr) => fr.flex[k])) * 3);
  f.push(mean(core.map((fr) => fr.roll)) / 60, mean(core.map((fr) => fr.pitch)) / 60, mean(core.map((fr) => fr.yaw)) / 60);
  for (const ch of ["ax", "ay", "az", "gx", "gy", "gz"]) f.push(std(frames.map((fr) => fr[ch])) * 1.2);
  return f;
}

const TRAIN = [];
function train() {
  rand = mulberry32(7);
  const USERS = 12, REPS = 4; // 12 simulated signers × 4 repetitions × 23 signs
  for (let u = 0; u < USERS; u++) {
    const user = { flex: [0, 0, 0, 0, 0].map(() => gauss(.05)), o: [gauss(6), gauss(6), gauss(6)] };
    for (const name of SIGN_NAMES)
      for (let r = 0; r < REPS; r++) TRAIN.push({ name, x: features(genStream(name, .12, user)) });
  }
  rand = mulberry32(Date.now() % 100000);
}

// Nearest-neighbour per class; confidence from the distance ratio to the runner-up
// classes, so an ambiguous sign gets low confidence instead of a confident guess.
function classify(frames) {
  const x = features(frames);
  const best = {};
  for (const s of TRAIN) {
    const d = Math.hypot(...s.x.map((v, i) => v - x[i]));
    if (!(s.name in best) || d < best[s.name]) best[s.name] = d;
  }
  const cls = Object.entries(best).sort((a, b) => a[1] - b[1]).slice(0, 5);
  const d1 = cls[0][1] + 1e-6;
  const w = cls.map(([name, d]) => ({ name, w: (d1 / (d + 1e-6)) ** 4 }));
  const total = w.reduce((a, b) => a + b.w, 0);
  const ranked = w.map((o) => ({ name: o.name, p: o.w / total }));
  return { top: ranked[0].name, conf: ranked[0].p, ranked };
}

/* ------------------------------------------------------------------ */
/* 5. Glove rendering                                                 */
/* ------------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);
// The gloves and the speaker: pictures first, real-time 3D on top when available (glove.js)
let glove3d = null;
function buildHand() {
  glove3d = SSGlove.mount($("hand"), { live: true, yaw: -4, pitch: 4, sway: .4, drag: true });
  SSGlove.mount($("spk3d"), { model: "speaker", yaw: -20, pitch: 10, sway: .4 });
  const bars = $("bars");
  FINGER_NAMES.forEach((n) => {
    const row = document.createElement("div");
    row.className = "bar";
    row.innerHTML = `<span>${n}</span><div class="track"><div class="fill"></div></div><b>0%</b>`;
    bars.appendChild(row);
  });
}
const sparkBuf = [];
function renderFrame(fr) {
  fr.flex.forEach((f, i) => {
    const row = $("bars").children[i];
    row.querySelector(".fill").style.width = `${Math.round(f * 100)}%`;
    row.querySelector("b").textContent = `${Math.round(f * 100)}%`;
  });
  SSGlove.setFlex(glove3d, fr.flex);
  SSGlove.setPose(glove3d, { x: (fr.dx || 0) * .01, y: -(fr.dy || 0) * .01, roll: fr.roll * .45, highlight: Math.abs(fr.gx) + Math.abs(fr.gy) + Math.abs(fr.gz) > 1.2 ? "imu" : null });
  $("imuRead").textContent = `roll ${fr.roll.toFixed(0)}° · pitch ${fr.pitch.toFixed(0)}° · yaw ${fr.yaw.toFixed(0)}°`;
  sparkBuf.push(fr);
  if (sparkBuf.length > 150) sparkBuf.shift();
  drawSpark();
}
function drawSpark() {
  const c = $("spark"), ctx = c.getContext("2d");
  const W = c.width, H = c.height;
  ctx.clearRect(0, 0, W, H);
  const n = sparkBuf.length;
  const series = [
    ...[0, 1, 2, 3, 4].map((k) => ({ get: (f) => f.flex[k], col: ["#0e9f8e", "#14b8a6", "#2dd4bf", "#5eead4", "#99f6e4"][k], scale: 1 })),
    { get: (f) => (f.gz + f.gx + f.gy) / 3, col: "#f59e0b", scale: .5, mid: true },
    { get: (f) => (f.ax + f.ay + f.az) / 3, col: "#3b5bdb", scale: .5, mid: true },
  ];
  for (const s of series) {
    ctx.beginPath();
    ctx.strokeStyle = s.col; ctx.lineWidth = 1.6;
    sparkBuf.forEach((f, i) => {
      const x = (i / 149) * W;
      const v = s.mid ? H / 2 - s.get(f) * s.scale * H / 2 : H - 4 - s.get(f) * (H - 8);
      i ? ctx.lineTo(x, v) : ctx.moveTo(x, v);
    });
    if (n) ctx.stroke();
  }
}
// Idle: hand at rest, small sensor jitter so the glove looks "connected"
let busy = false;
function idleTick() {
  if (!busy) renderFrame({
    flex: [.15, .08, .08, .1, .12].map((f) => clamp(f + gauss(.012), 0, 1)),
    roll: gauss(1.5), pitch: gauss(1.5), yaw: gauss(1.5),
    ax: gauss(.03), ay: gauss(.03), az: gauss(.03), gx: gauss(.03), gy: gauss(.03), gz: gauss(.03), dx: 0, dy: 0,
  });
}

async function performSign(name, noise, alive = () => true) {
  busy = true;
  const frames = genStream(name, noise, null);
  for (const fr of frames) { if (!alive()) break; renderFrame(fr); await sleep(1000 / HZ); }
  busy = false;
  return classify(frames);
}

/* ------------------------------------------------------------------ */
/* 6. Utterance state                                                  */
/* ------------------------------------------------------------------ */
let utter = []; // { name, conf }
let lastDoctor = "";
function renderChips() {
  const el = $("chips");
  if (!utter.length) { el.innerHTML = '<span class="placeholder">Знаците ќе се појават тука…</span>'; return; }
  el.innerHTML = utter.map((u) =>
    `<span class="chip ${u.conf != null && u.conf < .65 ? "low" : ""}">${u.name}<small>${[u.conf == null ? "" : `${Math.min(99, Math.round(u.conf * 100))}%`, u.confirmed ? "потврдено" : ""].filter(Boolean).join(" · ")}</small></span>`).join("");
}

// Low confidence -> ask the Deaf user to confirm (never speak a guess)
function askDidYouMean(result, autoPick) {
  return new Promise((resolve) => {
    const box = $("didyou");
    const opts = result.ranked.slice(0, 3);
    if (autoPick && !opts.find((o) => o.name === autoPick)) opts[2] = { name: autoPick, p: .05 };
    box.innerHTML = `<p>Не сум сигурен. Дали мислевте…?</p><div class="opts">${opts.map((o, i) =>
      `<button data-n="${o.name}" class="${i === 0 ? "best" : ""}">${o.name}${o.p == null ? "" : ` <small>${Math.round(o.p * 100)}%</small>`}</button>`).join("")}
      <button data-n="">Ниедно – повтори</button></div>`;
    box.classList.remove("hidden");
    const done = (n) => { box.classList.add("hidden"); resolve(n); };
    box.querySelectorAll("button").forEach((b) => (b.onclick = () => done(b.dataset.n)));
    if (autoPick) setTimeout(() => {
      const b = box.querySelector(`button[data-n="${autoPick}"]`);
      if (b) { b.classList.add("best"); b.style.outline = "3px solid #f59e0b"; }
      setTimeout(() => done(autoPick), 900);
    }, 1300);
  });
}

async function signAndAdd(name, noise, alive) {
  const res = await performSign(name, noise, alive);
  if (!alive()) return;
  let pick = res.top, confirmed = false;
  if (res.conf < .65 || res.top !== name) { pick = await askDidYouMean(res, name); confirmed = true; }
  if (!alive() || !pick) return;
  utter.push({ name: pick, conf: res.conf, confirmed });
  renderChips();
}

/* ------------------------------------------------------------------ */
/* 7. Backend calls                                                    */
/* ------------------------------------------------------------------ */
let HEALTH = null;
async function loadHealth() {
  try {
    HEALTH = await (await fetch("/api/health")).json();
  } catch { HEALTH = { llm: { provider: "offline" }, tts: { provider: "offline" }, asr: { provider: "offline" } }; }
  const set = (id, label, h) => {
    const el = $(id);
    const live = h.provider === "vezilka";
    el.className = "pill " + (live ? "live" : "fb");
    const names = { vezilka: "VEZILKA", offline: "офлајн" };
    el.textContent = `${label}: ${names[h.provider] || h.provider}`;
    el.title = h.model || "";
  };
  set("pill-llm", "LLM", HEALTH.llm);
  set("pill-tts", "TTS", HEALTH.tts);
  set("pill-asr", "ASR", HEALTH.asr);
}

async function compose(glosses) {
  const t0 = performance.now();
  try {
    const r = await fetch("/api/compose", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ glosses, context: lastDoctor }),
    });
    const j = await r.json();
    return { ...j, ms: performance.now() - t0 };
  } catch {
    return { sentence: glosses.join(" ").toLowerCase(), source: "offline", ms: performance.now() - t0 };
  }
}

let currentAudio = null;
/* onAudio gets the recording as soon as it starts to play (the phone sends it to Whisper) */
async function speak(text, role, alive, onAudio) {
  const t0 = performance.now(), silent = () => sleep(900 + text.length * 45); // no sound: leave time to read
  let source = "none";
  try {
    const r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, role }) });
    if (r.status === 200) {
      source = r.headers.get("X-TTS-Source") || "tts";
      const blob = await r.blob(), ms = performance.now() - t0;
      if (!alive()) return { ms, source, ended: Promise.resolve() };
      const a = currentAudio = new Audio(URL.createObjectURL(blob));
      const ended = new Promise((res) => { a.onended = a.onerror = a.onpause = res; setTimeout(res, 15000); });
      onAudio && onAudio(blob);
      try { await a.play(); $("soundHint").classList.add("hidden"); return { ms, source, ended }; }
      catch (e) { if (e.name === "NotAllowedError") $("soundHint").classList.remove("hidden"); return { ms, source, ended: silent() }; }
    }
  } catch { /* the text is on screen */ }
  return { ms: performance.now() - t0, source, ended: silent() };
}

/* ------------------------------------------------------------------ */
/* 8. Conversation log                                                 */
/* ------------------------------------------------------------------ */
const SRC = { demo: "симулиран соговорник", "vezilka-llm": "VEZILKA qwen4-9", fallback: "резервни правила", offline: "офлајн", "vezilka-tts": "VEZILKA OmniVoice", "vezilka-saved": "VEZILKA OmniVoice (снимено)", none: "само текст", "vezilka-asr": "VEZILKA Whisper MK", "vezilka-llm-saved": "VEZILKA qwen4-9 (снимено)", "vezilka-asr-saved": "VEZILKA Whisper MK (снимено)" };
function logMsg(kind, html) {
  const log = $("log");
  log.querySelector(".empty")?.remove();
  const d = document.createElement("div");
  d.className = `msg ${kind}`;
  d.innerHTML = html;
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
  return d;
}
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function sayUtterance(alive) {
  if (!utter.length) return;
  const glosses = utter.map((u) => u.name);
  const c = await compose(glosses);
  if (!alive()) return;
  utter = []; renderChips();
  const el = logMsg("patient", `<div class="who">Корисник · звучник</div><div class="glosses">${glosses.join(" · ")}</div>
    <div class="text speaking">${esc(c.sentence)}</div><div class="meta"><span>${SRC[c.source] || c.source} · ${(c.ms / 1000).toFixed(2)} s</span></div>`);
  setSpeaker(c.sentence);
  const s = await speak(c.sentence, "patient", alive);
  if (!alive()) return;
  el.querySelector(".meta").insertAdjacentHTML("beforeend", `<span>🔊 ${SRC[s.source] || s.source} · ${(s.ms / 1000).toFixed(2)} s</span>`);
  $("lat").textContent = `знак → говор: ${((c.ms + s.ms) / 1000).toFixed(2)} s`;
  await s.ended;
  if (!alive()) return;
  setSpeaker(null);
  el.querySelector(".text").classList.remove("speaking");
}

function setSpeaker(text) {
  $("spk").classList.toggle("on", !!text);
  $("spkText").textContent = text ? `„${text}“` : "Чека знак…";
}

/* ------------------------------------------------------------------ */
/* 9. The other person speaks -> Whisper writes it on the phone        */
/* ------------------------------------------------------------------ */
const plain = (t) => t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();
async function whisper(blob) {
  const fd = new FormData(), t0 = performance.now(); fd.append("audio", blob, "speech.mp3");
  const r = await fetch("/api/asr", { method: "POST", body: fd, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error("asr");
  return { ...(await r.json()), ms: performance.now() - t0 };
}
/* His recorded voice plays; at the same time it goes to VEZILKA Whisper, and the phone shows what
   Whisper heard. Only if Whisper is unreachable or mishears does the phone show the script. */
async function partnerSays(line, alive) {
  $("phoneWave").classList.add("on"); $("bigreadText").innerHTML = '<span class="interim">слуша…</span>';
  let heard = null;
  const s = await speak(line, "doctor", alive, (blob) => (heard = whisper(blob).catch(() => null)));
  const h = await heard, ok = h && plain(h.text) === plain(line);
  if (!alive()) return;
  const text = ok ? h.text[0].toUpperCase() + h.text.slice(1) : line, words = text.split(" ");
  for (let i = 1; i <= words.length; i++) { if (!alive()) return; $("bigreadText").textContent = words.slice(0, i).join(" "); await sleep(110); }
  lastDoctor = line;
  logMsg("doctor", `<div class="who">${esc(partnerName())} · на телефонот</div><div class="text">${esc(text)}</div><div class="meta"><span>🎙 ${ok ? `${SRC[h.source] || SRC["vezilka-asr"]} · ${(h.ms / 1000).toFixed(2)} s` : SRC.demo}</span></div>`);
  await s.ended;
  $("phoneWave").classList.remove("on");
}

/* ------------------------------------------------------------------ */
/* 10. Scripted demos: everyday situations with the personal kit       */
/* ------------------------------------------------------------------ */
const SCENARIOS = {
  apteka: {
    name: "Аптека", partner: "Фармацевт",
    steps: [
      { sys: "Глув корисник со ракавиците и звучникот влегува во аптека. Фармацевтот не знае знаковен јазик." },
      { other: "Добар ден. Што ви треба?" },
      { pat: ["ЗДРАВО", "ЈАС", "ЛЕК", "БОЛКА", "ГЛАВА"] },
      { other: "Дали сте алергични на некој лек?" },
      { pat: ["ЈАС", { s: "АЛЕРГИЈА", noisy: true }, "АНТИБИОТИК"] },
      { other: "Овој не е антибиотик. Земајте една таблета на осум часа." },
      { pat: ["КОЛКУ", "ДЕН", "ЛЕК", "ПРАШАЊЕ"] },
      { other: "Пет дена. И пијте многу вода." },
      { pat: ["БЛАГОДАРАМ"] },
      { sys: "Без хартија, без толкувач, без чекање. Звучникот зборуваше, телефонот го прикажа одговорот." },
    ],
  },
  avtobus: {
    name: "Автобус", partner: "Возач",
    steps: [
      { sys: "Глув корисник влегува во градски автобус. Возачот не знае знаковен јазик." },
      { pat: ["ЗДРАВО", "АВТОБУС", "ОДИ", { s: "ЦЕНТАР", noisy: true }, "ПРАШАЊЕ"] },
      { other: "Да. Слезете на третата станица, кај плоштадот." },
      { pat: ["НЕ", "РАЗБИРА", "ПОВТОРИ"] },
      { other: "Третата станица, кај плоштадот." },
      { pat: ["БЛАГОДАРАМ"] },
      { sys: "Едно прашање што секој го поставува без размислување. Сега и глувите можат." },
    ],
  },
  prodavnica: {
    name: "Продавница", partner: "Продавач",
    steps: [
      { sys: "Глув корисник во продавница за облека. Продавачот не знае знаковен јазик." },
      { other: "Добар ден, како да помогнам?" },
      { pat: ["ЗДРАВО", "ЈАС", "БАРА", "ЈАКНА"] },
      { other: "Која големина ја носите?" },
      { pat: ["ИМА", { s: "ГОЛЕМ", noisy: true }, "ПРАШАЊЕ"] },
      { other: "Имаме поголема. Кабината за пробување е десно." },
      { pat: ["БЛАГОДАРАМ"] },
      { sys: "Обичен ден во продавница, без да се пишува на телефон и без да се покажува со прст." },
    ],
  },
  lekar: {
    name: "Лекар", partner: "Лекар",
    steps: [
      { sys: "Глув пациент кај матичен лекар. Лекарот не знае знаковен јазик, а толкувач нема." },
      { other: "Добар ден. Што ве мачи?" },
      { pat: ["ЗДРАВО", "ЈАС", "БОЛКА", "ГЛАВА"] },
      { other: "Колку време ве боли?" },
      { pat: ["ВЧЕРА", "ТЕМПЕРАТУРА"] },
      { other: "Дали сте алергични на некој лек?" },
      { pat: ["ЈАС", { s: "АЛЕРГИЈА", noisy: true }, "АНТИБИОТИК"] },
      { other: "Ќе ви препишам лек без антибиотик, три пати дневно по јадење." },
      { pat: ["НЕ", "РАЗБИРА", "ПОВТОРИ"] },
      { other: "Лекот се пие три пати дневно, после јадење." },
      { pat: ["БЛАГОДАРАМ"] },
      { sys: "Пациентот ги кажа симптомите сам. И разбра секој збор." },
    ],
  },
};
let scenario = "apteka";
const partnerName = () => (SCENARIOS[scenario] || {}).partner || "Соговорник";

let demoRun = 0;
function setState(state) { // idle | playing | done
  document.body.dataset.state = state;
  $("btn-play").textContent = { idle: "▶ Пушти", playing: "■ Стоп", done: "↻ Одново" }[state];
}
async function runDemo() {
  stopDemo();
  const id = demoRun, alive = () => id === demoRun;
  setState("playing"); $("log").innerHTML = "";
  for (const step of SCENARIOS[scenario].steps) {
    if (step.sys) { logMsg("system", esc(step.sys)); await sleep(1400); }
    if (step.other) { await partnerSays(step.other, alive); if (alive()) await sleep(500); }
    if (step.pat) {
      for (const item of step.pat) {
        if (!alive()) return;
        const plainSign = typeof item === "string";
        await signAndAdd(plainSign ? item : item.s, plainSign ? PRECISION : .85, alive);
        await sleep(280);
      }
      if (!alive()) return;
      await sleep(350); await sayUtterance(alive); await sleep(600);
    }
    if (!alive()) return;
  }
  setState("done");
}
/* ends whatever is playing, also the sound, and empties the screen */
function stopDemo() {
  demoRun++; currentAudio?.pause(); currentAudio = null;
  $("didyou").classList.add("hidden"); $("phoneWave").classList.remove("on"); $("soundHint").classList.add("hidden");
  utter = []; renderChips(); lastDoctor = ""; $("bigreadText").textContent = "—"; $("lat").textContent = ""; setSpeaker(null);
  $("log").innerHTML = '<div class="empty"><button class="bigplay" id="bigPlay">▶ Пушти го демото</button><p>Глув човек знакува, ракавиците зборуваат,<br>телефонот го пишува одговорот.</p></div>';
  $("bigPlay").onclick = runDemo;
  setState("idle");
}
function choose(name) {
  scenario = name; $("partnerName").textContent = partnerName();
  document.querySelectorAll("#scenarios button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.s === name));
}

window.addEventListener("DOMContentLoaded", async () => {
  buildHand(); train();
  setInterval(idleTick, 1000 / 25);
  document.querySelectorAll("#scenarios button").forEach((b) => (b.onclick = () => { choose(b.dataset.s); runDemo(); }));
  $("btn-play").onclick = () => (document.body.dataset.state === "playing" ? stopDemo() : runDemo());
  const q = new URLSearchParams(location.search).get("demo");
  choose(SCENARIOS[q] ? q : "apteka"); stopDemo();
  await loadHealth();
  if (q !== null) runDemo();
});
