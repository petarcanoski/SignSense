"""
SignSense – backend.

Endpoints:
  GET  /api/health   – which providers are active (VEZILKA or fallback)
  POST /api/compose  – МЗЈ glosses -> natural Macedonian sentence (LLM)
  POST /api/tts      – text -> speech audio
  POST /api/asr      – audio (WAV) -> Macedonian text (Whisper MK)

Every AI model here is a VEZILKA model. If VEZILKA cannot be reached, the demo
still runs on stage: sentences come from the rules in composer.py, and the
scripted scenarios play OmniVoice recordings saved in static/media/voice.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import re
from pathlib import Path

import httpx
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .composer import compose_fallback

log = logging.getLogger("signsense")
logging.basicConfig(level=logging.INFO)

STATIC_DIR = Path(__file__).parent / "static"


def env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


# --- Configuration (all OpenAI-compatible, as announced by VEZILKA) ---------
LLM_BASE_URL = env("LLM_BASE_URL")          # e.g. https://<vezilka-host>/v1
LLM_API_KEY = env("LLM_API_KEY", "none")
LLM_MODEL = env("LLM_MODEL", "Qwen/Qwen3.8-27B-FP8")

ASR_BASE_URL = env("ASR_BASE_URL")          # OpenAI-compatible /audio/transcriptions
ASR_API_KEY = env("ASR_API_KEY", "none")
ASR_MODEL = env("ASR_MODEL", "vezilka-ai/vezilka-whisper-large-v3-turbo-mk-lora")

TTS_BASE_URL = env("TTS_BASE_URL")          # OpenAI-compatible /audio/speech
TTS_API_KEY = env("TTS_API_KEY", "none")
TTS_MODEL = env("TTS_MODEL", "k2-fsa/OmniVoice")
TTS_VOICE = env("TTS_VOICE", "default")
# OmniVoice picks a random speaker for every text unless it is told which kind of voice to use
TTS_STYLE = {"patient": os.getenv("TTS_STYLE", "female, young adult"), "doctor": os.getenv("TTS_STYLE_OTHER", "male, low pitch")}
VOICE_DIR = STATIC_DIR / "media" / "voice"   # OmniVoice recordings of the scripted lines

TIMEOUT = httpx.Timeout(float(env("HTTP_TIMEOUT", "30")))

app = FastAPI(title="SignSense", version="1.2")
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=6)


@app.middleware("http")
async def cache_headers(request: Request, call_next):
    """Pictures, fonts and libraries are cached by the browser; code is always revalidated."""
    response = await call_next(request)
    path = request.url.path
    if path.startswith(("/static/vendor/", "/static/media/")):
        response.headers["Cache-Control"] = "public, max-age=86400"
    elif path.startswith("/static/") or path in ("/", "/demo", "/film"):
        response.headers["Cache-Control"] = "no-cache"
    return response


# VEZILKA gateway rule: one request in flight per model, retry with backoff.
_LOCKS: dict[str, asyncio.Lock] = {}
_RETRY_STATUS = {429, 500, 502, 503, 504}


async def vezilka_post(base: str, key: str, model: str, path: str, **kwargs) -> httpx.Response:
    lock = _LOCKS.setdefault(model, asyncio.Lock())
    url = f"{base.rstrip('/')}{path}"
    async with lock:
        for attempt in range(2):
            try:
                async with httpx.AsyncClient(timeout=TIMEOUT) as client:
                    r = await client.post(url, headers={"Authorization": f"Bearer {key}"}, **kwargs)
                if r.status_code in _RETRY_STATUS and attempt == 0:
                    await asyncio.sleep(1.5)
                    continue
                r.raise_for_status()
                return r
            except httpx.TransportError:
                if attempt == 0:
                    await asyncio.sleep(1.5)
                    continue
                raise
    raise RuntimeError("unreachable")


# --- Models -----------------------------------------------------------------
class ComposeIn(BaseModel):
    glosses: list[str] = Field(..., min_length=1, max_length=20)
    context: str = Field("", max_length=500)   # last thing the other person said


class ComposeOut(BaseModel):
    sentence: str
    source: str


class TtsIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=500)
    role: str = Field("patient", pattern="^(patient|doctor)$")  # doctor voice is used only in the scripted demo


# --- Prompt for gloss -> sentence (few-shot, per Gloss2Text / PGG-SLT) ------
SYSTEM_PROMPT = """Ти си модул во SignSense, личен комплет (две ракавици + звучник) \
за глуви лица. Добиваш низа глоси од македонски знаковен јазик (МЗЈ), препознаени \
од паметните ракавици. Твојата реченица ќе ја изговори звучникот.

Знаковниот јазик има своја граматика: нема членови, предлози ни падежи, \
редоследот е различен, а глаголите често не се менуваат. Твојата задача е глосите \
да ги претвориш во една кратка, природна и граматички правилна реченица на \
македонски јазик, во прво лице, како што корисникот би ја кажал.

Правила:
- Не додавај информации што ги нема во глосите и не заменувај ниту една глоса со друг збор (ЈАКНА е јакна, ЛЕК е лек).
- Ако е дадена последната реченица на соговорникот, искористи ја само за да го разбереш контекстот.
- Болката во дел од телото е со член: „болка во главата“, „болка во стомакот“.
- Полот на корисникот е непознат: избегнувај зборови што го откриваат. „Имам алергија“, никогаш „алергичен сум“ или „алергична сум“.
- Глосата ПРАШАЊЕ значи дека исказот е прашање. Ако е сама или само со ЗДРАВО, значи „Имам прашање“.
- Врати САМО реченицата, без наводници и без објаснување."""

FEW_SHOT = [
    ("ЗДРАВО АВТОБУС ОДИ ЦЕНТАР ПРАШАЊЕ", "", "Здраво, дали автобусот оди до центарот?"),
    ("ЗДРАВО", "", "Здраво."),
    ("ПРАШАЊЕ", "", "Имам прашање."),
    ("ПОМОШ", "", "Ми треба помош."),
    ("ПОВТОРИ", "", "Ве молам, повторете."),
    ("БЛАГОДАРАМ", "", "Благодарам."),
    ("ЗДРАВО ПРАШАЊЕ", "", "Здраво, имам прашање."),
    ("КАДЕ АВТОБУС ПРАШАЊЕ", "", "Каде е автобусот?"),
    ("КОЛКУ ДЕН ЛЕК ПРАШАЊЕ", "По една таблета на секои осум часа.", "Колку дена да го пијам лекот?"),
    ("ИМА ГОЛЕМ ПРАШАЊЕ", "Која големина ви треба?", "Дали имате поголема?"),
    ("ЗДРАВО ЈАС БОЛКА ГЛАВА", "", "Здраво, ме боли глава."),
    ("ЗДРАВО ЈАС ЛЕК БОЛКА ГЛАВА", "Добар ден. Што ви треба?", "Здраво, сакам лек за болка во главата."),
    ("ВЧЕРА", "Од кога ве боли?", "Од вчера."),
    ("ЈАС ТЕМПЕРАТУРА ДА", "Дали имате температура?", "Да, имам температура."),
    ("ЛЕК КОЛКУ ПРАШАЊЕ", "", "Колку пати треба да го пијам лекот?"),
    ("НЕ РАЗБИРА ПОВТОРИ", "", "Не разбрав, ве молам повторете."),
    ("ЗДРАВО ЈАС БАРА ЈАКНА", "Добар ден, како да помогнам?", "Здраво, барам јакна."),
    ("ЈАС АЛЕРГИЈА АНТИБИОТИК", "Дали сте алергични на некој лек?", "Да, имам алергија на антибиотици."),
]


# Safety check: the spoken sentence must contain every key sign. A swapped word ("храна" instead of
# "јакна") is worse than a stiff sentence, so a sentence that fails is never spoken.
KEY_STEMS = {
    "ЈАКНА": ["јакн"], "ЛЕК": ["лек"], "ВОДА": ["вод"], "АВТОБУС": ["автобус"], "ЦЕНТАР": ["центар"],
    "ГЛАВА": ["глав"], "СТОМАК": ["стома"], "ГРЛО": ["грл"], "АЛЕРГИЈА": ["алерг"], "АНТИБИОТИК": ["антибиот"],
    "ТЕМПЕРАТУРА": ["температур"], "ВЧЕРА": ["вчера"], "ПОМОШ": ["помо"], "БОЛКА": ["бол"], "ТРИ": ["три", "трет"],
    "ГОЛЕМ": ["голем"], "КАДЕ": ["каде"], "КОЛКУ": ["колку"],
    "ПОВТОРИ": ["повтор"], "БЛАГОДАРАМ": ["благодар"], "НЕ": ["не", "нема"],
}


def missing_signs(glosses: list[str], sentence: str) -> list[str]:
    low = sentence.lower()
    return [g for g in glosses if g in KEY_STEMS and not any(stem in low for stem in KEY_STEMS[g])]


def _clean(text: str) -> str:
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    text = text.strip().strip('"„“”').strip()
    return text.splitlines()[0].strip() if text else text


async def compose_llm(glosses: list[str], context: str) -> str:
    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    for g, ctx, out in FEW_SHOT:
        user = f"Соговорникот: {ctx}\nГлоси: {g}" if ctx else f"Глоси: {g}"
        messages += [{"role": "user", "content": user}, {"role": "assistant", "content": out}]
    user = f"Глоси: {' '.join(glosses)}"
    if context:
        user = f"Соговорникот: {context}\n" + user
    messages.append({"role": "user", "content": user})

    payload = {
        "model": LLM_MODEL,
        "messages": messages,
        "temperature": 0,
        # Room for the answer even if the model reasons first (VEZILKA: small limits give empty output)
        "max_tokens": 512,
        # Qwen family: disable thinking so latency stays ~1 s (ignored by other models)
        "chat_template_kwargs": {"enable_thinking": False},
    }
    r = await vezilka_post(LLM_BASE_URL, LLM_API_KEY, LLM_MODEL, "/chat/completions", json=payload)
    choice = r.json()["choices"][0]
    if choice.get("finish_reason") == "length":
        raise ValueError("LLM hit the token limit")
    sentence = _clean(choice["message"].get("content") or "")
    if not sentence:
        raise ValueError("empty LLM response")
    if missing := missing_signs(glosses, sentence):
        raise ValueError(f"sentence {sentence!r} lost the signs {missing}")
    return sentence


# --- Routes -----------------------------------------------------------------
@app.get("/api/health")
async def health():
    def state(url: str, model: str, offline: str) -> dict:
        return {"provider": "vezilka" if url else "offline", "model": model if url else offline}

    return {
        "llm": state(LLM_BASE_URL, LLM_MODEL, "правила"),
        "asr": state(ASR_BASE_URL, ASR_MODEL, "текст од сценариото"),
        "tts": state(TTS_BASE_URL, TTS_MODEL, "снимени реченици"),
    }


@app.post("/api/compose", response_model=ComposeOut)
async def compose(body: ComposeIn):
    glosses = [g.strip().upper() for g in body.glosses if g.strip()]
    if LLM_BASE_URL:
        try:
            return ComposeOut(sentence=await compose_llm(glosses, body.context), source="vezilka-llm")
        except Exception as exc:  # never break the demo
            log.warning("LLM failed, using fallback: %s", exc)
    return ComposeOut(sentence=compose_fallback(glosses, body.context), source="fallback")


async def _tts_vezilka(text: str, role: str) -> tuple[bytes, str]:
    r = await vezilka_post(
        TTS_BASE_URL, TTS_API_KEY, TTS_MODEL, "/audio/speech",
        json={"model": TTS_MODEL, "input": text, "voice": TTS_VOICE, "response_format": "wav", "instructions": TTS_STYLE[role]},
    )
    if not r.content:
        raise ValueError("TTS returned no audio")
    return r.content, r.headers.get("content-type", "audio/wav")


def saved_voice(text: str, role: str) -> Path:
    return VOICE_DIR / f"{hashlib.sha1(f'{role}|{text}'.encode()).hexdigest()[:16]}.mp3"


@app.post("/api/tts")
async def tts(body: TtsIn):
    saved = saved_voice(body.text, body.role)
    use_saved = saved.is_file()
    # The scripted "other person" always uses the saved take, so he keeps one voice through the scene
    if TTS_BASE_URL and not (use_saved and body.role == "doctor"):
        try:
            audio, ctype = await _tts_vezilka(body.text, body.role)
            return Response(content=audio, media_type=ctype, headers={"X-TTS-Source": "vezilka-tts"})
        except Exception as exc:
            log.warning("TTS failed: %s", exc)
    if use_saved:
        return Response(content=saved.read_bytes(), media_type="audio/mpeg", headers={"X-TTS-Source": "vezilka-saved"})
    # 204 -> no audio; the sentence is still shown on screen
    return Response(status_code=204, headers={"X-TTS-Source": "none"})


@app.post("/api/asr")
async def asr(audio: UploadFile = File(...)):
    if not ASR_BASE_URL:
        raise HTTPException(501, "ASR not configured")
    data = await audio.read()
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, "audio too large")
    try:
        r = await vezilka_post(
            ASR_BASE_URL, ASR_API_KEY, ASR_MODEL, "/audio/transcriptions",
            files={"file": (audio.filename or "speech.wav", data, audio.content_type or "audio/wav")},
            data={"model": ASR_MODEL, "language": "mk", "response_format": "json"},
        )
        return {"text": r.json().get("text", "").strip(), "source": "vezilka-asr"}
    except Exception as exc:
        log.warning("ASR failed: %s", exc)
        raise HTTPException(502, "ASR failed")
    # Audio is processed in memory only and never stored.


@app.get("/")
async def index(request: Request):
    # Old links (/?demo=apteka) now live under /demo
    if "demo" in request.query_params:
        return RedirectResponse(f"/demo?{request.url.query}", status_code=307)
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/demo")
async def demo():
    return FileResponse(STATIC_DIR / "demo.html")


@app.get("/film")
async def film():
    return FileResponse(STATIC_DIR / "film.html")


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
