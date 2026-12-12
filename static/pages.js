/* Public copy of SignSense: no server here, so the AI answers are recordings of VEZILKA's models. */
"use strict";
(function () {
  const MAP = {"ЗДРАВО ЈАС ЛЕК БОЛКА ГЛАВА|Добар ден. Што ви треба?": "Здраво, ми треба лек за болка во главата.", "ЈАС АЛЕРГИЈА АНТИБИОТИК|Дали сте алергични на некој лек?": "Да, имам алергија на антибиотици.", "КОЛКУ ДЕН ЛЕК ПРАШАЊЕ|Овој не е антибиотик. Земајте една таблета на осум часа.": "Колку дена треба да го пијам лекот?", "БЛАГОДАРАМ|Пет дена. И пијте многу вода.": "Благодарам.", "ЗДРАВО АВТОБУС ОДИ ЦЕНТАР ПРАШАЊЕ|": "Здраво, дали автобусот оди до центарот?", "НЕ РАЗБИРА ПОВТОРИ|Да. Слезете на третата станица, кај плоштадот.": "Не разбрав, ве молам повторете.", "БЛАГОДАРАМ|Третата станица, кај плоштадот.": "Благодарам.", "ЗДРАВО ЈАС БАРА ЈАКНА|Добар ден, како да помогнам?": "Здраво, барам јакна.", "ИМА ГОЛЕМ ПРАШАЊЕ|Која големина ја носите?": "Дали имате поголема?", "БЛАГОДАРАМ|Имаме поголема. Кабината за пробување е десно.": "Благодарам.", "ЗДРАВО ЈАС БОЛКА ГЛАВА|Добар ден. Што ве мачи?": "Здраво, ме боли глава.", "ВЧЕРА ТЕМПЕРАТУРА|Колку време ве боли?": "Од вчера имам температура.", "НЕ РАЗБИРА ПОВТОРИ|Ќе ви препишам лек без антибиотик, три пати дневно по јадење.": "Не разбрав, ве молам повторете.", "БЛАГОДАРАМ|Лекот се пие три пати дневно, после јадење.": "Благодарам."}, VOICE = "/SignSense/static/media/voice/";
  const json = (o, h) => new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json", ...(h || {}) } });
  const sha1 = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
  let heardLast = "";
  const real = window.fetch.bind(window);
  window.fetch = async (url, o = {}) => {
    const u = String(url);
    if (!u.includes("/api/")) return real(url, o);
    await new Promise((r) => setTimeout(r, 350));
    if (u.endsWith("/api/health")) return json({ llm: { provider: "vezilka", model: "qwen4-9" }, asr: { provider: "vezilka", model: "whisper" }, tts: { provider: "vezilka", model: "omnivoice" } });
    const b = typeof o.body === "string" ? JSON.parse(o.body) : null;
    if (u.endsWith("/api/compose")) {
      const s = MAP[b.glosses.join(" ") + "|" + (b.context || "")];
      if (s) return json({ sentence: s, source: "vezilka-llm-saved" });
      const t = b.glosses.join(" ").toLowerCase(); return json({ sentence: t[0].toUpperCase() + t.slice(1) + ".", source: "offline" });
    }
    if (u.endsWith("/api/tts")) {
      if (b.role === "doctor") heardLast = b.text;
      const r = await real(VOICE + (await sha1(b.role + "|" + b.text)) + ".mp3");
      return r.ok ? new Response(await r.blob(), { headers: { "X-TTS-Source": "vezilka-saved", "Content-Type": "audio/mpeg" } }) : new Response(null, { status: 204, headers: { "X-TTS-Source": "none" } });
    }
    if (u.endsWith("/api/asr")) return heardLast ? json({ text: heardLast, source: "vezilka-asr-saved" }) : new Response(null, { status: 503 });
    return new Response(null, { status: 404 });
  };
  addEventListener("DOMContentLoaded", () => {
    const n = document.createElement("div");
    n.textContent = "Јавна верзија · снимени одговори од моделите на VEZILKA";
    n.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:99;padding:7px 12px;border-radius:99px;background:rgba(16,32,43,.88);color:#cfe;font:700 12px Manrope,system-ui,sans-serif;pointer-events:none";
    document.body.appendChild(n);
  });
})();
