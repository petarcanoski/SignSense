/* SignSense – promo landing page: animations + live "try it" with the real models */
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const lerp = (a, b, t) => a + (b - a) * t;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const HAS_GSAP = typeof window.gsap !== "undefined";
if (HAS_GSAP) gsap.registerPlugin(ScrollTrigger);

/* ------------------------------------------------------------------ */
/* Gloves + speaker: pre-rendered pictures of the 3D model             */
/* ------------------------------------------------------------------ */
const { SHAPES, mount, setFlex, setPose, mixShape, mixPair, ease, preload } = window.SSGlove;
const HANDS = {}, SPK = {};
$$("[data-hand]").forEach((el) => (HANDS[el.dataset.hand] = mount(el)));
$$("[data-speaker]").forEach((el) => (SPK[el.dataset.speaker] = mount(el, { model: "speaker" })));

/* ------------------------------------------------------------------ */
/* Nav + live model status                                             */
/* ------------------------------------------------------------------ */
const nav = $("#nav");
const onScroll = () => nav.classList.toggle("solid", scrollY > 40);
addEventListener("scroll", onScroll, { passive: true });
onScroll();

let HEALTH = null;
async function loadHealth() {
  try { HEALTH = await (await fetch("/api/health")).json(); } catch { HEALTH = null; }
  for (const k of ["llm", "tts", "asr"]) {
    const live = HEALTH && HEALTH[k] && HEALTH[k].provider === "vezilka";
    $$(`[data-k="${k}"]`).forEach((el) => { el.classList.toggle("live", !!live); el.classList.toggle("fb", !live); });
  }
}
loadHealth();

/* ------------------------------------------------------------------ */
/* Hero loop: sign -> speaker talks -> phone shows the reply           */
/* ------------------------------------------------------------------ */
const HERO_LINES = [ // in step with media/glove/signing.webm: 4.5 s each
  { signs: "АВТОБУС · ЦЕНТАР", poses: ["КОЛКУ", "КАДЕ"], say: "„Дали оди до центарот?“", reply: "Да, третата станица." },
  { signs: "ЈАС · БОЛКА · ГЛАВА", poses: ["ЈАС", "БОЛКА"], say: "„Ме боли глава.“", reply: "Од кога ве боли?" },
];
function heroLoop() {
  if (REDUCED) return;
  const P = 4.5, hand = HANDS.hero, say = $(".hero-say"), reply = $(".hero-reply"), signs = $(".hero-signs"), bubble = $(".hero-bubble"), steps = $$(".st"), rings = $$(".hero-speaker .ring");
  // the moving version fades in over the picture once it has loaded (transparent WebM: not in Safari)
  let film = null;
  const safari = /^((?!chrome|android|firefox).)*safari/i.test(navigator.userAgent);
  if (!safari) addEventListener("load", () => {
    const v = document.createElement("video");
    Object.assign(v, { muted: true, loop: true, playsInline: true, src: "/SignSense/static/media/glove/signing.webm" }); v.className = "gv";
    v.addEventListener("playing", () => { film = v; v.style.opacity = 1; hand.pics.style.opacity = 0; }, { once: true });
    hand.el.appendChild(v); v.play().catch(() => v.remove());
  });
  let visible = true; new IntersectionObserver((e) => (visible = e[0].isIntersecting)).observe($(".story"));
  const t0 = performance.now();
  (function frame(now) {
    requestAnimationFrame(frame);
    if (!visible || document.hidden) return;
    const t = film ? film.currentTime : Math.max(0, now - t0) / 1000, k = Math.floor(t / P) % HERO_LINES.length, u = t % P, L = HERO_LINES[k];
    if (!film) setFlex(hand, SHAPES[u < .5 ? "РЕСТ" : u < 1.1 ? L.poses[0] : u < 3.9 ? L.poses[1] : "РЕСТ"]);
    if (signs.textContent !== L.signs) signs.textContent = L.signs;
    const step = u < 1.2 ? 0 : u < 2.7 ? 1 : 2; steps.forEach((s, i) => s.classList.toggle("on", i === step));
    const b = clamp((u - 1.15) / .2, 0, 1); say.textContent = L.say; bubble.style.opacity = b; bubble.style.transform = `scale(${.85 + .15 * b})`;
    rings.forEach((r, i) => { const p = ((u - 1.2 + i * .3) % .95) / .95, on = step === 1; r.style.opacity = on ? .9 * (1 - p) : 0; r.style.transform = `scale(${1 + p * .75})`; });
    reply.textContent = u < 2.7 ? "" : L.reply.slice(0, Math.round(L.reply.length * clamp((u - 2.7) / .8, 0, 1)));
  })(t0);
}

/* ------------------------------------------------------------------ */
/* "Imagine": cycle the places                                         */
/* ------------------------------------------------------------------ */
const PLACES = ["Во аптека.", "Во автобус.", "Во продавница.", "Кај лекар.", "Во училиште.", "На шалтер."];
(function placeCycle() {
  const p = $(".places");
  if (!p) return;
  p.innerHTML = `<span class="place-cycle" id="placeCycle">${PLACES[0]}</span>`;
  if (REDUCED) return;
  let i = 0;
  const el = $("#placeCycle");
  setInterval(() => {
    i = (i + 1) % PLACES.length;
    if (HAS_GSAP) gsap.to(el, { y: -14, opacity: 0, duration: .25, onComplete: () => { el.textContent = PLACES[i]; gsap.fromTo(el, { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: .3 }); } });
    else el.textContent = PLACES[i];
  }, 1700);
})();

/* ------------------------------------------------------------------ */
/* Numbers: 200 dots, counters, hours bar                              */
/* ------------------------------------------------------------------ */
const dotsEl = $("#dots");
if (dotsEl) {
  dotsEl.innerHTML = Array.from({ length: 200 }, (_, i) => `<i class="${i === 137 ? "one" : ""}"></i>`).join("");
}
function fmtNum(v, el) {
  const dec = +(el.dataset.dec || 0);
  let s = v.toFixed(dec);
  let [int, frac] = s.split(".");
  if (el.dataset.sep) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, el.dataset.sep);
  return frac ? `${int},${frac}` : int;
}
function countUp(el) {
  const target = parseFloat(el.dataset.count);
  if (!HAS_GSAP || REDUCED) { el.textContent = fmtNum(target, el); return; }
  const o = { v: 0 };
  gsap.to(o, { v: target, duration: 1.6, ease: "power2.out", onUpdate: () => (el.textContent = fmtNum(o.v, el)) });
}

/* ------------------------------------------------------------------ */
/* How it works: the whole loop as a pure function of time t ∈ [0, 12] */
/* ------------------------------------------------------------------ */
const HOW_T = 12;
const how = {
  steps: $$("#steps li"), nodes: $$(".node"), flow: $("#flow"), path: $("#flowPathOn"),
  bars: $$("#miniBars i"), gl: $$("#glossRow .g"), didyou: $("#didyouMini"),
  llm: $("#llmOut"), eq: $$("#eq i"), eq2: $$("#eq2 i"), bubble: $(".partner-bubble"), mp: $("#mpText"), bar: $("#howBar"),
};
let pathLen = 0;
if (how.path) { pathLen = how.path.getTotalLength(); how.path.style.strokeDasharray = pathLen; }
const HOW_SIGNS = ["РЕСТ", "ЗДРАВО", "ЈАС", "ЛЕК", "БОЛКА", "ГЛАВА", "РЕСТ"];

function renderHow(t) {
  const step = clamp(Math.floor(t / 2), 0, 5);
  how.steps.forEach((li, i) => { li.classList.toggle("on", i === step); li.classList.toggle("done", i < step); });
  how.nodes.forEach((n, i) => { n.classList.toggle("on", i === step); n.classList.toggle("seen", i < step); });
  if (how.path) how.path.style.strokeDashoffset = pathLen * (1 - clamp(t / HOW_T, 0, 1));
  if (how.bar) how.bar.style.width = `${(clamp(t / HOW_T, 0, 1) * 100).toFixed(1)}%`;

  // 1. glove signs five handshapes in the first ~2.4 s
  const gs = clamp(t / 2.4, 0, .999) * (HOW_SIGNS.length - 1);
  const k = Math.floor(gs), f = ease(gs - k);
  const [flex, flexL] = mixPair(HOW_SIGNS[k], HOW_SIGNS[k + 1], f);
  if (HANDS.flow) setFlex(HANDS.flow, flex, flexL);
  how.bars.forEach((b, i) => (b.style.height = `${(12 + flex[i] * 88).toFixed(0)}%`));
  setPose(HANDS.flow, { y: Math.sin(t * 6) * (t < 2.4 ? .06 : 0) });

  // 2. glosses pop one by one, the unsure one asks "Дали мислевте…?"
  const shown = t < 2 ? 0 : clamp(Math.floor((t - 2) / .32) + 1, 0, 5);
  how.gl.forEach((g, i) => { g.style.opacity = i < shown ? 1 : 0; g.style.transform = i < shown ? "none" : "scale(.7)"; });
  how.didyou.style.opacity = t > 2.75 && t < 4.4 ? 1 : 0;
  how.gl[2]?.classList.toggle("g-low", t < 3.6);
  if (how.gl[2]) how.gl[2].querySelector("small").textContent = t < 3.6 ? "58%" : "потврдено";

  // 3. the LLM writes the sentence
  const s1 = how.llm.dataset.text;
  how.llm.textContent = s1.slice(0, Math.round(s1.length * clamp((t - 4.2) / 1.4, 0, 1)));

  // 4. the speaker talks
  const speaking = t > 6 && t < 8;
  how.flow.classList.toggle("speaking", speaking);
  how.eq.forEach((b, i) => (b.style.height = speaking ? `${(6 + Math.abs(Math.sin(t * 9 + i * 1.7)) * 22).toFixed(0)}px` : "4px"));

  // 5. the pharmacist answers
  how.bubble.style.opacity = t > 8 ? 1 : .15;
  const talking = t > 8.1 && t < 9.7;
  how.eq2.forEach((b, i) => (b.style.height = talking ? `${(6 + Math.abs(Math.sin(t * 8 + i * 2.1)) * 22).toFixed(0)}px` : "4px"));

  // 6. Whisper writes it on the phone
  const s2 = how.mp.dataset.text;
  how.mp.textContent = s2.slice(0, Math.round(s2.length * clamp((t - 9.8) / 1.5, 0, 1)));
}

function setupHow() {
  if (!how.flow) return;
  renderHow(0);
  if (!HAS_GSAP || REDUCED) { renderHow(HOW_T); return; }
  const proxy = { t: 0 };
  const mm = gsap.matchMedia();
  // Desktop: the section pins and scrolling scrubs through the loop
  mm.add("(min-width: 1001px)", () => {
    gsap.to(proxy, {
      t: HOW_T, ease: "none", onUpdate: () => renderHow(proxy.t),
      scrollTrigger: { trigger: ".how", pin: ".how-pin", start: "top top", end: "+=2600", scrub: .6, refreshPriority: 1 },
    });
  });
  // Phones/tablets: no pinning, the loop plays by itself while visible
  mm.add("(max-width: 1000px)", () => {
    const tw = gsap.fromTo(proxy, { t: 0 }, { t: HOW_T, duration: 14, ease: "none", repeat: -1, repeatDelay: 2.5, paused: true, onUpdate: () => renderHow(proxy.t) });
    ScrollTrigger.create({ trigger: ".how", start: "top 70%", end: "bottom top", onToggle: (s) => (s.isActive ? tw.play() : tw.pause()) });
  });
}

/* ------------------------------------------------------------------ */
/* Hardware: the gloves can be turned all the way around.              */
/* 60 pictures of the 3D model, so it works without a graphics card.    */
/* ------------------------------------------------------------------ */
(function hardware() {
  const el = $("#turn"); if (!el) return;
  const N = 60, STEP = 360 / N, still = $("img", el), cv = $("canvas", el), g = cv.getContext("2d"), art = $("#anatArt"), items = $$(".anat-item");
  const SIDE = { flex: 0, imu: -18, esp: 24, spk: 0 }; // the view that shows each part best
  let pics = null, ready = 0, angle = 0, speed = 0, target = null, drag = null, touched = false, seen = false, shown = -1, last = 0;

  function load() {
    if (pics) return;
    pics = Array.from({ length: N }, (_, i) => { const im = new Image(); im.decoding = "async"; im.onload = () => { im.ok = true; ready++; shown = -1; }; im.src = `/SignSense/static/media/glove/turn/${String(i).padStart(2, "0")}.webp`; return im; });
  }
  function paint() {
    const a = ((angle % 360) + 360) % 360, want = Math.round(a / STEP) % N;
    if (!pics || want === shown) return;
    let k = want; // a picture that has not loaded yet is replaced by the nearest one
    for (let d = 1; !pics[k].ok && d <= N / 2; d++) k = pics[(want + d) % N].ok ? (want + d) % N : (want - d + N) % N;
    if (!pics[k].ok) return;
    g.clearRect(0, 0, 1000, 700); g.drawImage(pics[k], 0, 0, 1000, 700); still.style.visibility = "hidden";
    shown = k === want ? want : -1; el.setAttribute("aria-valuenow", Math.round(a) % 360);
  }
  (function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (t - last) / 1000 || 0); last = t;
    if (!seen || document.hidden) return;
    if (!drag) {
      if (target !== null) { const d = target - angle; angle += d * Math.min(1, dt * 6); if (Math.abs(d) < .5) { angle = target; target = null; speed = 0; } }
      else if (Math.abs(speed) > 2) { angle += speed * dt; speed *= Math.exp(-2.6 * dt); } // glides to a stop
      else if (!touched && !REDUCED && ready === N) angle += 14 * dt;                     // turns by itself until someone takes over
    }
    paint();
  })(0);
  const mine = () => { if (!touched) { touched = true; el.classList.add("used"); } target = null; };
  el.addEventListener("pointerdown", (e) => { load(); mine(); drag = { x: e.clientX, t: e.timeStamp }; speed = 0; el.setPointerCapture(e.pointerId); el.classList.add("grab"); });
  el.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const d = (e.clientX - drag.x) * 300 / el.clientWidth, dt = Math.max(8, e.timeStamp - drag.t) / 1000; // the whole width = 300 degrees
    angle += d; speed = .7 * Math.max(-500, Math.min(500, d / dt)) + .3 * speed; drag = { x: e.clientX, t: e.timeStamp };
  });
  const drop = (e) => { if (!drag) return; if (e.timeStamp - drag.t > 90) speed = 0; drag = null; el.classList.remove("grab"); };
  ["pointerup", "pointercancel"].forEach((n) => el.addEventListener(n, drop));
  el.addEventListener("keydown", (e) => { const d = { ArrowLeft: -30, ArrowRight: 30 }[e.key]; if (d) { e.preventDefault(); load(); const from = target ?? angle; mine(); target = from + d; } });
  items.forEach((b) => (b.onclick = () => {
    items.forEach((x) => x.classList.toggle("active", x === b)); art.dataset.part = b.dataset.part; load(); mine(); speed = 0;
    const side = SIDE[b.dataset.part]; target = side + 360 * Math.round((angle - side) / 360); // the short way round
  }));
  new IntersectionObserver((e) => { seen = e[0].isIntersecting; if (seen) load(); }, { rootMargin: "400px" }).observe(el);
})();

/* ------------------------------------------------------------------ */
/* Scroll reveals                                                      */
/* ------------------------------------------------------------------ */
function setupReveals() {
  if (!HAS_GSAP || REDUCED) { $$("[data-count]").forEach(countUp); return; }

  // headings + generic reveals
  $$("section:not(.hero) h2, .reveal, .eyebrow:not(.hero .eyebrow)").forEach((el) => {
    gsap.from(el, { y: 36, opacity: 0, duration: .8, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 88%" } });
  });
  // card grids stagger in
  const grids = [".every-grid .every-card", ".read-frame", ".demo-grid .demo-card", ".kit-grid .kit-card", ".stack-grid .model-card", ".proof-grid .proof-card", ".resp-grid article", ".num-grid .num-card", ".state-flow > *", ".timeline li"];
  grids.forEach((sel) => {
    const els = $$(sel);
    if (!els.length) return;
    gsap.from(els, { y: 50, opacity: 0, duration: .7, stagger: .1, ease: "power3.out", scrollTrigger: { trigger: els[0].parentElement, start: "top 82%" } });
  });
  // counters
  $$("[data-count]").forEach((el) => ScrollTrigger.create({ trigger: el, start: "top 90%", once: true, onEnter: () => countUp(el) }));

  // paper note: lines are "written" one after another
  const hw = $$(".note .hw");
  gsap.set(hw, { clipPath: "inset(0 100% 0 0)" });
  gsap.timeline({ scrollTrigger: { trigger: ".note", start: "top 75%" } })
    .from(".note", { rotation: -14, y: 60, opacity: 0, duration: .9, ease: "power3.out" })
    .to(hw, { clipPath: "inset(0 0% 0 0)", duration: .7, stagger: .55, ease: "power1.inOut" })
    .from(".note-q", { scale: 0, rotation: -30, duration: .5, ease: "back.out(3)" });

  // 200 dots: appear, then the one interpreter lights up
  const dots = $$("#dots i");
  gsap.timeline({ scrollTrigger: { trigger: "#dots", start: "top 80%" } })
    .from(dots, { scale: 0, opacity: 0, duration: .25, stagger: { each: .006, from: "random" } })
    .fromTo("#dots i.one", { scale: 1 }, { scale: 1.9, duration: .35, yoyo: true, repeat: 3, ease: "power2.inOut" });
  // hours bar: the 30 free hours are a sliver of the year
  gsap.fromTo("#hoursFree", { width: "100%" }, { width: "max(0.34%, 4px)", duration: 1.8, ease: "power3.inOut", scrollTrigger: { trigger: ".hours", start: "top 80%" } });

  // kit: speaker rings + phone lines
  gsap.fromTo(".kit-art .ring", { scale: .9, opacity: .8 }, { scale: 1.7, opacity: 0, duration: 1.7, stagger: .85, repeat: -1, ease: "power1.out" });
  const ks = ["ЗДРАВО", "ЈАС", "БОЛКА", "КОЛКУ", "ДА"], ko = { t: 0 };
  gsap.to(ko, { t: ks.length, duration: ks.length * 1.5, repeat: -1, ease: "none", onUpdate: () => { const k = Math.floor(ko.t) % ks.length; setFlex(HANDS.kit, mixShape(ks[k], ks[(k + 1) % ks.length], ease(Math.max(0, (ko.t % 1) * 2 - 1)))); } });
  // full-bleed photos: slow parallax zoom
  $$(".bleed-img").forEach((el) => gsap.fromTo(el, { scale: 1.14, yPercent: -3 }, { scale: 1, yPercent: 3, ease: "none", scrollTrigger: { trigger: el.parentElement, start: "top bottom", end: "bottom top", scrub: true } }));
  gsap.from(".kit-line", { scaleX: 0, transformOrigin: "0 50%", duration: .5, stagger: .25, repeat: -1, repeatDelay: 1.6, ease: "power2.out" });

  gsap.from(".state-arrow", { x: -20, opacity: 0, duration: .6, stagger: .3, scrollTrigger: { trigger: "#stateFlow", start: "top 80%" } });
}

/* clips start loading only when their section is near */
const clips = new IntersectionObserver((es) => es.forEach((e) => {
  const v = e.target;
  if (e.isIntersecting) { if (!v.src) v.src = v.dataset.src; v.play().catch(() => {}); } else v.pause();
}), { rootMargin: "300px" });
$$("video[data-src]").forEach((v) => clips.observe(v));

/* "he speaks, she reads": plays silently, the button starts it again with his voice */
(function readMoment() {
  const v = $("#readVideo"), b = $("#readSound");
  if (!v) return;
  const label = () => { b.textContent = v.muted ? "🔊 Слушни" : "🔇 Без звук"; b.setAttribute("aria-pressed", !v.muted); };
  b.onclick = () => { if (!v.src) v.src = v.dataset.src; v.muted = !v.muted; if (!v.muted) v.currentTime = 0; v.play().catch(() => {}); label(); };
  new IntersectionObserver((e) => { if (!e[0].isIntersecting && !v.muted) { v.muted = true; label(); } }).observe(v);
})();

/* ------------------------------------------------------------------ */
/* Video: hide the frame gracefully if the file is not there yet       */
/* ------------------------------------------------------------------ */
(function video() {
  const v = $("#promoVideo");
  if (!v) return;
  v.addEventListener("error", () => v.closest(".video-frame").insertAdjacentHTML("afterend", '<p class="tiny center">Видеото се подготвува.</p>'), true);
})();

/* ------------------------------------------------------------------ */
setupHow();
setupReveals();
heroLoop();

// Triggers below the pinned section must account for its pin spacing
if (HAS_GSAP) { ScrollTrigger.sort(); addEventListener("load", () => ScrollTrigger.refresh()); }
