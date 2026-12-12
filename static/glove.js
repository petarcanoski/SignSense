/* SignSense – the two gloves and the speaker, shared by the page, the demo and the film.
 *
 * Pictures first: every glove on screen is a small pre-rendered picture of the 3D model,
 * so it is there at once and needs no graphics card. Only places that ask for live: true
 * (the rotatable anatomy and the demo) load real-time 3D on top, when they scroll near.
 * If 3D is not available, the picture simply stays. */
"use strict";
(function () {
  const lerp = (a, b, t) => a + (b - a) * t;
  // Illustrative handshapes (thumb..pinky, 0 = straight, 1 = bent): right hand, left hand
  const EASY = [.2, .12, .14, .18, .22];
  const POSES = {
    "РЕСТ": [[.15, .08, .08, .1, .12], [.15, .08, .08, .1, .12], "rest"],
    "ЗДРАВО": [[.1, 0, 0, 0, 0], [.1, 0, 0, 0, 0], "open"],
    "ЈАС": [[.7, 0, .9, .9, .9], EASY, "point"],
    "ЛЕК": [[.3, .6, .9, .9, .9], [.1, 0, 0, 0, 0], "lek"],
    "БОЛКА": [[.7, .1, .85, .9, .9], [.7, .1, .85, .9, .9], "bolka"],
    "ГЛАВА": [[.2, 0, 0, 0, 0], [.8, .9, .95, .95, .95], "glava"],
    "КОЛКУ": [[.5, .5, .5, .5, .5], [.5, .5, .5, .5, .5], "kolku"],
    "КАДЕ": [[.3, .3, .8, .9, .9], [.1, .05, .05, .05, .05], "kade"],
    "ДА": [[.8, .9, .95, .95, .95], EASY, "fist"],
    "ПАЛЕЦ": [[0, .9, .95, .95, .95], EASY, "thumb"],
    "ПОБЕДА": [[.8, 0, 0, .95, .95], EASY, "victory"],
    "РОГОВИ": [[0, 0, .95, .95, 0], EASY, "love"],
  };
  const SHAPES = Object.fromEntries(Object.entries(POSES).map(([k, v]) => [k, v[0]]));
  const KEYS = Object.values(POSES);
  const URLS = (name) => `/SignSense/static/media/glove/${name}.webp`;
  const nearest = (r, l) => {
    let best = KEYS[0], bd = 1e9;
    for (const p of KEYS) { let d = 0; for (let i = 0; i < 5; i++) d += Math.abs(p[0][i] - r[i]) + .35 * Math.abs(p[1][i] - l[i]); if (d < bd) { bd = d; best = p; } }
    return best[2];
  };
  const leftFor = (r) => { const k = nearest(r, EASY); return (KEYS.find((p) => p[2] === k) || KEYS[0])[1]; };

  const handles = [];
  let engine = null, no3d = /[?&]no3d/.test(location.search);

  function picture(h, name) {
    if (h.shown === name || !h.pics) return;
    h.shown = name;
    let im = h.cache[name];
    if (!im) { im = h.cache[name] = new Image(); im.alt = ""; im.decoding = "async"; im.draggable = false; im.className = "gv"; im.src = URLS(name); h.pics.appendChild(im); }
    const swap = () => { // the new picture fades in on top, the old one leaves after it: no flicker
      if (h.shown !== name) return;
      im.style.zIndex = h.z = (h.z || 1) + 1; im.style.opacity = 1;
      setTimeout(() => { if (h.shown === name) for (const k in h.cache) if (k !== name) h.cache[k].style.opacity = 0; }, 170);
    };
    im.complete ? swap() : im.addEventListener("load", swap, { once: true });
  }
  function moved(h) { if (h.pics && !h.live3d) h.pics.style.transform = `translate(${(h.x * 18).toFixed(1)}%, ${(-h.y * 18).toFixed(1)}%) rotate(${h.roll.toFixed(1)}deg)`; }

  async function go3d(h) {
    if (no3d || h.asked3d) return;
    h.asked3d = true;
    try { engine = engine || (await import("/SignSense/static/glove3d.js")).default; (await engine)(h); }
    catch (e) { no3d = true; console.info("SignSense: live 3D is off, pictures are used –", e.message); }
  }
  /* opts: model "glove"|"speaker", live (real-time 3D), single (one hand), yaw/pitch/roll (deg), zoom, sway, drag, manual (film) */
  function mount(el, opts = {}) {
    const h = { el, model: opts.model || "glove", opts, flex: [...POSES["РЕСТ"][0]], flexL: [...POSES["РЕСТ"][1]], yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, level: 0, highlight: null, cache: {}, shown: null, live3d: false };
    handles.push(h);
    if (!opts.manual) {
      h.pics = el.querySelector(".gv-pics");
      if (!h.pics) { h.pics = document.createElement("div"); h.pics.className = "gv-pics"; el.appendChild(h.pics); }
      const first = h.pics.querySelector("img[data-pose]"); // already in the HTML: visible before any script runs
      if (first) { h.cache[first.dataset.pose] = first; h.shown = first.dataset.pose; } else picture(h, h.model === "speaker" ? "speaker" : "rest");
      if (opts.live) new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { o.disconnect(); go3d(h); } }, { rootMargin: "500px" }).observe(el);
    }
    return h;
  }
  function setFlex(h, r, l) {
    if (!h) return;
    h.flex = r.map((f) => Math.max(0, Math.min(1, f))); h.flexL = l ? [...l] : leftFor(h.flex);
    if (!h.live3d && h.model === "glove") picture(h, nearest(h.flex, h.flexL));
  }
  const setPose = (h, p) => { if (h) { Object.assign(h, p); moved(h); } };
  const mixShape = (a, b, t) => POSES[a][0].map((v, i) => lerp(v, POSES[b][0][i], t));
  const mixPair = (a, b, t) => [0, 1].map((s) => POSES[a][s].map((v, i) => lerp(v, POSES[b][s][i], t)));
  const ease = (t) => t * t * (3 - 2 * t);
  function lost3d() { no3d = true; for (const h of handles) if (h.live3d) { h.live3d = false; h.render = null; h.canvas.style.opacity = 0; if (h.pics) { h.pics.style.opacity = 1; h.shown = null; setFlex(h, h.flex, h.flexL); if (h.model === "speaker") picture(h, "speaker"); } } }
  const preload = (names) => names.forEach((n) => { const i = new Image(); i.src = URLS(POSES[n][2]); });

  window.SSGlove = { POSES, SHAPES, mount, setFlex, setPose, mixShape, mixPair, ease, handles, preload, go3d, lost3d };
})();
