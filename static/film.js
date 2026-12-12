/* SignSense – promo film. Every frame is a pure function of time t (seconds), so it can be
 * previewed in a browser (/film?play, then click) and captured frame by frame: window.film.seek(t).
 * Scene timing and caption cues come from /static/media/film-timing.json (built from the narration). */
"use strict";
(async function () {
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r = (t, a, b) => { const x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  const G = window.SSGlove;
  const T = await (await fetch("/SignSense/static/media/film-timing.json", { cache: "no-store" })).json();
  const S = Object.fromEntries(T.scenes.map((s) => [s.id, s]));
  const cue = (id, i) => S[id].cues[i].start - S[id].start, cueEnd = (id, i) => S[id].cues[i].end - S[id].start;

  const stage = $("#stage");
  const fit = () => { const k = Math.min(innerWidth / 1920, innerHeight / 1080); stage.style.transform = `scale(${k})`; stage.style.left = `${(innerWidth - 1920 * k) / 2}px`; stage.style.top = `${(innerHeight - 1080 * k) / 2}px`; };
  addEventListener("resize", fit); fit();

  $$("[data-img]").forEach((el) => (el.style.backgroundImage = `url(/SignSense/static/media/ai/${el.dataset.img}.webp)`));
  $("#fdots").innerHTML = Array.from({ length: 200 }, (_, i) => `<i class="${i === 137 ? "one" : ""}"></i>`).join("");
  const M = { manual: true, dpr: 1, sway: .6 };
  const kPair = G.mount($("#kPair"), { ...M, yaw: -6, pitch: 5 });
  const kGlove = G.mount($("#kGlove"), { ...M, yaw: -4, pitch: 4 }), kSpk = G.mount($("#kSpk"), { ...M, model: "speaker", yaw: -22, pitch: 10 });
  const fGlove = G.mount($("#fGlove"), { ...M, yaw: -4, pitch: 4 }), fSpk = G.mount($("#fSpk"), { ...M, model: "speaker", yaw: -24, pitch: 10 });

  await Promise.all([kPair, kGlove, kSpk, fGlove, fSpk].map(G.go3d));

  const show = (el, o) => { el.style.opacity = o; el.style.visibility = o > .002 ? "visible" : "hidden"; };
  const tf = (el, o, x = 0, y = 0, s = 1, rot = 0) => { show(el, o); el.style.transform = `translate(${x}px,${y}px) scale(${s}) rotate(${rot}deg)`; };
  const slam = (el, t, at, out = 1) => { const p = clamp((t - at + .06) / .2, 0, 1), e = 1 - (1 - p) ** 3; tf(el, Math.min(1, p * 1.6) * out, 0, 0, 1.45 - .45 * e + Math.max(0, t - at) * .012); };
  const zoom = (el, t, from = 1.02, v = .012, x = 0) => (el.style.transform = `scale(${from + t * v}) translateX(${x * t}px)`);
  const type = (el, p) => (el.textContent = el.dataset.text.slice(0, Math.round(el.dataset.text.length * clamp(p, 0, 1))));
  const rings = (els, cx, cy, r0, r1, t, on) => els.forEach((el, i) => { const p = on ? ((t + i * .4) % 1.2) / 1.2 : 0, R = r0 + (r1 - r0) * p; el.style.cssText = `left:${cx - R}px;top:${cy - R}px;width:${2 * R}px;height:${2 * R}px;opacity:${on ? .9 * (1 - p) : 0}`; });

  let pending = [];
  const videoAt = (v, t) => { if (!v.duration) return; const w = clamp(t, 0, v.duration - .06); if (Math.abs(v.currentTime - w) < .001) return; pending.push(new Promise((res) => { v.addEventListener("seeked", res, { once: true }); setTimeout(res, 1500); })); v.currentTime = w; };
  const gl = (h, t) => h.render && h.render(t);
  const poseSeq = (h, seq, x) => { const k = clamp(Math.floor(x), 0, seq.length - 2); G.setFlex(h, ...G.mixPair(seq[k], seq[k + 1], G.ease(clamp((x - k) * 1.5, 0, 1)))); };

  const R = {
    open(t) {
      const [a, b, c] = [0, 1, 2].map((i) => cue("open", i)), be = cueEnd("open", 1);
      videoAt($("#vOpen"), t * .72); zoom($("#vOpen"), t, 1.0, .006);
      slam($("#o1"), t, a, 1 - r(t, b - .3, b - .1)); $("#o1").style.transformOrigin = "0 50%";
      const p = r(t, b - .12, b + .15), talk = t > b && t < be; tf($("#oSay"), p * (1 - r(t, c - .25, c - .05)), 0, 30 * (1 - p), .92 + .08 * p + (talk ? .006 * Math.sin(t * 30) : 0));
      slam($("#o2"), t, c); $("#o2").style.transformOrigin = "0 50%";
    },
    hook(t) {
      const c2 = cue("hook", 1);
      zoom($("#s-hook .bg"), t, 1.02, .014);
      slam($("#h1"), t, cue("hook", 0), 1 - r(t, c2 - .2, c2 - .04)); $("#h1").style.transformOrigin = "0 50%";
      slam($("#h2"), t, c2); $("#h2").style.transformOrigin = "0 50%";
    },
    paper(t) {
      const c = [0, 1, 2, 3].map((i) => cue("paper", i)), q = cue("paper", 4), a = cue("paper", 5), w = $$("#s-paper .sw"), b = $$("#s-paper .slam");
      const k = t < c[1] - .08 ? 0 : t < c[2] - .08 ? 1 : 2;
      b.forEach((el, i) => { show(el, i === k ? 1 : 0); el.style.filter = "blur(16px) brightness(.8)"; zoom(el, t - c[i], 1.1, .05); });
      w.forEach((el, i) => { const on = t >= c[i] - .08 && t < (i < 3 ? c[i + 1] - .08 : q); on ? slam(el, t, c[i]) : show(el, 0); });
      show($("#paperB"), r(t, q - .3, q)); zoom($("#paperB .bg"), t - q, 1.03, .015);
      tf($("#pq"), r(t, q - .05, q + .25)); slam($("#pa"), t, a); $("#pa").style.transformOrigin = "0 50%";
      const n = r(t, q + .1, q + .7); tf($("#note"), n, 0, 120 * (1 - n), 1, -4 - 12 * (1 - n));
      $$("#note .hw").forEach((h, i) => (h.style.clipPath = `inset(0 ${(100 - 100 * r(t, q + .5 + i * .42, q + .95 + i * .42)).toFixed(1)}% 0 0)`));
    },
    numbers(t) {
      const c2 = cue("numbers", 0) + .9, c3 = c2 + .5, c4 = cue("numbers", 1), c5 = cue("numbers", 2);
      $$("#fdots i").forEach((d, i) => (d.style.opacity = i === 137 ? r(t, .1, .3) : r(t, c2 - .3 + (((i * 73) % 200) / 200) * .7, c2 - .1 + (((i * 73) % 200) / 200) * .7)));
      $("#fdots i.one").style.transform = `scale(${t < c3 ? 1.5 + .5 * Math.sin(t * 8) : 1.3})`;
      slam($("#nR"), t, cue("numbers", 0)); $("#nR").style.transformOrigin = "0 50%"; $("#n200").textContent = Math.round(1 + 199 * r(t, c2 - .2, c2 + .7));
      tf($("#nH"), r(t, c3 - .2, c3 + .2), 0, 30 * (1 - r(t, c3 - .2, c3 + .3))); $("#hfree").style.width = `${100 - 99.4 * r(t, c3 + .2, c3 + 1.4)}%`;
      show($("#nB"), t > c4 - .06 ? 1 : 0); slam($("#nb1"), t, c4); slam($("#nb2"), t, c5);
    },
    kit(t) {
      const c = [0, 1, 2, 3].map((i) => cue("kit", i));
      if (t < c[1]) { poseSeq(kPair, ["ДА", "ЗДРАВО", "ЗДРАВО"], (t - .2) * 1.3); G.setPose(kPair, { yaw: 14 * Math.sin(t * 1.1 - .6) }); gl(kPair, t); } slam($("#kLogo"), t, c[0] + .95); $("#kLogo").style.transformOrigin = "0 50%";
      show($("#kA"), 1 - r(t, c[1] - .35, c[1] - .05)); show($("#kB"), r(t, c[1] - .3, c[1]));
      $$("#kB .kobj").forEach((el, i) => { const p = r(t, c[i + 1] - .15, c[i + 1] + .4); tf(el, p, 0, 90 * (1 - p), .85 + .15 * p); });
      $$("#kB .kt").forEach((el, i) => slam(el, t, c[i + 1]));
      if (t > c[1] - .4) {
        poseSeq(kGlove, ["ЗДРАВО", "ЈАС", "БОЛКА", "ЗДРАВО", "ГЛАВА", "ЗДРАВО"], (t - c[1]) * 1.2); G.setPose(kGlove, { yaw: 22 * Math.sin((t - c[1]) * .9) }); gl(kGlove, t);
        G.setPose(kSpk, { level: t > c[2] ? .5 + .5 * Math.abs(Math.sin(t * 11)) : 0 }); gl(kSpk, t);
      }
      rings($$("#kB .ring"), 300, 300, 215, 330, t, t > c[2] && t < c[3] + 1.6);
      type($("#kPh"), (t - c[3]) / 1.0);
    },
    flow(t) {
      const [a, b, c] = [0, 1, 2].map((i) => cue("flow", i)), d = c, de = cueEnd("flow", 2);
      videoAt($("#vTalk"), .6 + t * .42); zoom($("#vTalk"), t, 1.0, .006);
      const toPhone = 0;
      const gi = r(t, 0, .5); tf($("#fGlove"), gi * (1 - toPhone), 0, 50 * (1 - gi)); poseSeq(fGlove, ["РЕСТ", "ЗДРАВО", "ЈАС", "ЛЕК", "БОЛКА", "ГЛАВА", "РЕСТ"], (t - a) * 2.4); G.setPose(fGlove, { yaw: 12 * Math.sin(t) }); if (toPhone < 1) gl(fGlove, t);
      const talk = t > d - .05 && t < de + .1;
      const si = r(t, c - .25, c + .2); tf($("#fSpk"), si * (1 - toPhone), 0, 0, .8 + .2 * si + (talk ? .03 * Math.sin(t * 24) : 0)); G.setPose(fSpk, { level: talk ? .6 + .4 * Math.abs(Math.sin(t * 13)) : 0 }); if (si > 0 && toPhone < 1) gl(fSpk, t);
      rings($$(".fr"), 1675, 315, 132, 235, t, talk);
      tf($("#fA"), r(t, .1, .5) * (1 - toPhone)); $$("#fchips .chip").forEach((el, i) => { const p = r(t, a + .15 + i * .3, a + .35 + i * .3); tf(el, p, 0, 0, .6 + .4 * p); });
      tf($("#fB"), r(t, b - .2, b + .2) * (1 - toPhone), 0, 24 * (1 - r(t, b - .2, b + .3))); type($("#fsent"), (t - b - .2) / 1.5); $("#fB").style.borderColor = talk ? "#fbbf24" : "rgba(255,255,255,.16)";
    },
    read(t) { // his words appear on her phone, in step with his voice (composited in read.mp4)
      const n = cue("read", 1), m = cue("read", 2);
      videoAt($("#vRead"), t); zoom($("#vRead"), t, 1.0, .005);
      slam($("#r1"), t, n); slam($("#r2"), t, m); $("#r1").style.transformOrigin = $("#r2").style.transformOrigin = "100% 50%";
    },
    trust(t) {
      const c2 = cue("trust", 1), c3 = cue("trust", 2);
      videoAt($("#vClose"), .2 + t * .6); zoom($("#vClose"), t, 1.0, .012);
      const d = r(t, .15, .5); tf($("#tD"), d, 60 * (1 - d)); $$("#s-trust .opt").forEach((o, i) => o.classList.toggle("best", t > c2 + .25 && i === 0));
      slam($("#tN"), t, c3); $("#tN").style.transformOrigin = "0 50%";
    },
    state(t) {
      const c = [0, 1, 2].map((i) => cue("state", i)), k = [...$("#sR").children];
      zoom($("#sB .bg"), t, 1.04, .015); slam($("#sG"), t, c[2]);
      [c[0], c[1] - .3, c[1], c[2] - .3, c[2]].forEach((at, i) => { const p = r(t, at - .1, at + .3); tf(k[i], p, 0, 40 * (1 - p)); });
    },
    ask(t) {
      zoom($("#askBg"), t, 1.0, .012); const k = [...$("#aC").children];
      slam(k[0], t, cue("ask", 0)); slam(k[1], t, cue("ask", 1)); slam(k[2], t, cue("ask", 2)); show(k[3], r(t, cue("ask", 2) + .9, cue("ask", 2) + 1.4)); k.forEach((e) => (e.style.transformOrigin = "0 50%"));
    },
  };

  const scenes = T.scenes.map((s) => ({ ...s, el: $(`#s-${s.id}`) })), XF = .22, last = scenes.length - 1;
  function seek(t) {
    pending = []; t = clamp(t, 0, T.duration);
    scenes.forEach((s, i) => {
      const end = s.start + s.dur, fin = i ? r(t, s.start - XF / 2, s.start + XF / 2) : r(t, 0, .5), fout = i === last ? 1 - r(t, T.duration - .6, T.duration) : t < end + XF / 2 ? 1 : 0, o = Math.min(fin, fout);
      s.el.style.opacity = o; s.el.style.display = o > .001 ? "block" : "none"; s.el.style.zIndex = i;
      if (o > .001) R[s.id](t - s.start);
    });
    const cur = scenes.find((s) => t >= s.start && t < s.start + s.dur) || scenes[last];
    $("#brand").style.opacity = ["paper", "numbers", "flow", "read", "trust", "state"].includes(cur.id) ? 1 : 0;
    let c = null; for (const s of scenes) for (const q of s.cues) if (t >= q.start - .06 && t < q.end + .3) c = q;
    const cap = $("#captions"); cap.textContent = ""; if (c) { const sp = document.createElement("span"); sp.textContent = (c.product ? "🔊 " : c.doctor ? "🗣 " : "") + c.text; if (c.product) sp.className = "product"; cap.appendChild(sp); }
    $("#progress").style.width = `${(t / T.duration) * 100}%`;
    return Promise.all(pending);
  }

  const load = (u) => new Promise((res) => { const im = new Image(); im.onload = im.onerror = res; im.src = u; });
  const vid = (v) => new Promise((res) => { if (v.readyState >= 2) return res(); v.addEventListener("loadeddata", res, { once: true }); v.addEventListener("error", res, { once: true }); setTimeout(res, 8000); });
  await Promise.all([...$$("[data-img]").map((e) => load(`/SignSense/static/media/ai/${e.dataset.img}.webp`)), ...$$("video").map(vid), document.fonts.ready]);
  window.film = { duration: T.duration, seek, ready: true };
  const q = new URLSearchParams(location.search);
  seek(parseFloat(q.get("t") || 0));
  if (q.has("play")) addEventListener("click", () => { const a = new Audio("/SignSense/static/media/narration.m4a"); a.play(); (function loop() { seek(a.currentTime); if (!a.ended) requestAnimationFrame(loop); })(); }, { once: true });
})();
