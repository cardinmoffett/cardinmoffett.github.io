"""The server for ditto.

GET  /note?ph=&voice=&hz=&sec=   one syllable sung on a pitch, raw 24 kHz float32 audio
GET  /note?ph=&voice=            gets a syllable ready ahead of time (empty reply)
GET  /pic?n=<name>               a picture for the video, from the bucket's pics folder
GET  /voice?ph=<pronunciation>   the spoken syllable (used by older copies of the page)
POST /song   ["tune", [lines]]  saves a song, returns its short id
GET  /song?id=<id>              returns a saved song
POST /photo  <a small JPEG>        saves an uploaded picture, returns its id
GET  /photo?id=<id>               returns it
GET  /giphy?q=<words>             ids of matching GIFs (needs GIPHY_KEY)
GET  /library                     ids of everything uploaded, newest first
GET  /s/<id>                    the link you send: previews show the lyrics, people go on to the app
"""
import base64, hashlib, html, json, os, re, threading
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request, urlopen

import numpy as np
import onnxruntime as ort
import pyworld as pw
from kokoro_onnx import Kokoro

SITE = "https://cardinmoffett.github.io"
options = ort.SessionOptions()
options.intra_op_num_threads = int(os.environ.get("THREADS", "4"))
session = ort.InferenceSession(os.environ.get("MODEL", "kokoro-v1.0.onnx"), options,
                               providers=["CPUExecutionProvider"])
kokoro = Kokoro.from_session(session, os.environ.get("VOICES", "voices-v1.0.bin"))
lock = threading.Lock()                      # one sound at a time per instance


VOICES = {"af_heart", "af_sky", "af_bella", "bf_emma", "am_santa", "am_michael", "am_puck", "am_onyx", "bm_george"}
RATE, FRAME = 24000, 120                     # 120 samples = 5 ms


@lru_cache(maxsize=2000)
def speak(ph, name="af_heart"):
    with lock:
        audio, _ = kokoro.create(ph + ".", voice=name, speed=0.85, is_phonemes=True, trim=False)
    return np.asarray(audio, dtype="<f4")


def voice(ph):
    return speak(ph).tobytes()


@lru_cache(maxsize=600)
def analyze(ph, name):
    """Take a spoken syllable apart into pitch, tone colour and breathiness, every 5 ms."""
    x = speak(ph, name).astype(np.float64)
    f0, t = pw.harvest(x, RATE, f0_floor=80, f0_ceil=450, frame_period=5.0)
    sp, ap = pw.cheaptrick(x, f0, t, RATE), pw.d4c(x, f0, t, RATE)
    energy = np.array([np.sqrt(np.mean(x[max(0, i * FRAME - 360):i * FRAME + 360] ** 2) + 1e-12)
                       for i in range(len(f0))])
    heard = np.where(energy > energy.max() * 0.04)[0]
    start, end = heard[0], heard[-1] + 1
    voiced = np.where((f0 > 0) & (energy > energy.max() * 0.1))[0]
    first, last = (voiced[0], voiced[-1]) if len(voiced) else (start, end)
    return f0, sp, ap, start, end, first, last


@lru_cache(maxsize=1000)
def note(ph, name, hz, seconds):
    """Put the syllable back together on the note's pitch and length."""
    f0, sp, ap, start, end, first, last = analyze(ph, name)
    want = int(round(seconds / 0.005)) + 1
    # Keep consonants their normal length; stretch only the voiced middle.
    head, tail = first - start, end - last
    core = want - head - tail
    i = np.arange(want, dtype=float)
    if core < want * 0.3:
        source = start + i * (end - start) / want
    else:
        source = np.where(i < head, start + i,
                          np.where(i < head + core, first + (i - head) * (last - first) / core,
                                   last + (i - head - core)))
    source = np.clip(source, 0, len(f0) - 1)
    low = source.astype(int)
    high = np.minimum(low + 1, len(f0) - 1)
    mix = (source - low)[:, None]
    pitch = np.where(f0[np.round(source).astype(int)] > 0, hz, 0.0)
    y = pw.synthesize(pitch, np.ascontiguousarray(sp[low] * (1 - mix) + sp[high] * mix),
                      np.ascontiguousarray(ap[low] * (1 - mix) + ap[high] * mix), RATE, 5.0)
    length = int(round(seconds * RATE))
    y = np.pad(y, (0, max(0, length - len(y))))[:length]
    y *= 0.12 / np.sqrt(np.mean(y ** 2) + 1e-12)
    fade = min(RATE // 100, length // 4)
    ramp = np.linspace(0, 1, fade)
    y[:fade] *= ramp
    y[-fade:] *= ramp[::-1]
    return y.astype("<f4").tobytes()


# Saved songs are small files in a Cloud Storage bucket.
BUCKET = os.environ.get("BUCKET", "ditto-518613-songs")
STORAGE = os.environ.get("STORAGE", "https://storage.googleapis.com")
TOKEN = os.environ.get("TOKEN_URL",
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token")


def storage(url, data=None):
    with urlopen(Request(TOKEN, headers={"Metadata-Flavor": "Google"}), timeout=10) as r:
        token = json.load(r)["access_token"]
    headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}
    with urlopen(Request(STORAGE + url, data=data, headers=headers), timeout=20) as r:
        return r.read()


@lru_cache(maxsize=64)
def pic(name):
    return storage(f"/storage/v1/b/{BUCKET}/o/pics%2F{name}?alt=media")


def save_photo(data):
    if not data.startswith(b"\xff\xd8\xff"):
        raise ValueError("not a JPEG")
    key = base64.urlsafe_b64encode(hashlib.sha256(data).digest()[:12]).decode()
    try:
        storage(f"/upload/storage/v1/b/{BUCKET}/o?uploadType=media&ifGenerationMatch=0&name=u-{key}", data)
    except HTTPError as e:
        if e.code != 412:                    # 412: already saved
            raise
    return key


def save_song(raw):
    tune, lines, *rest = json.loads(raw)
    photos = rest[0] if rest else []
    gifs = rest[1] if len(rest) > 1 else []        # the GIF chosen for each line, so it stays put
    if not (isinstance(gifs, list) and len(gifs) <= 4
            and all(isinstance(g, str) and re.fullmatch(r"[A-Za-z0-9]{0,40}", g) for g in gifs)):
        raise ValueError("not a song")
    if not (len(rest) <= 2 and isinstance(photos, list) and len(photos) <= 4
            and all(isinstance(p, str) and re.fullmatch(r"[A-Za-z0-9_-]{16}|[a-z]{1,15}", p) for p in photos)):
        raise ValueError("not a song")
    if not (isinstance(tune, str) and len(tune) <= 60 and isinstance(lines, list) and len(lines) <= 4
            and all(isinstance(line, str) and len(line) <= 300 for line in lines)):
        raise ValueError("not a song")
    body = json.dumps([tune, lines, photos, gifs] if gifs else [tune, lines, photos] if photos else [tune, lines]).encode()
    # The id comes from the words, so sharing the same song twice gives the same link.
    key = base64.urlsafe_b64encode(hashlib.sha256(body).digest()[:6]).decode()
    try:
        storage(f"/upload/storage/v1/b/{BUCKET}/o?uploadType=media&ifGenerationMatch=0&name={key}", body)
    except HTTPError as e:
        if e.code != 412:                    # 412: already saved
            raise
    return key


# The apps that fetch a link to draw its preview. iMessage says it is the Facebook and Twitter ones.
PREVIEWERS = re.compile("facebookexternalhit|Twitterbot|Slackbot|WhatsApp|Discordbot|TelegramBot")


def preview(raw):
    """A tiny page whose title is the song's words."""
    said = " ".join(json.loads(raw)[1]).split()
    words = " ".join(said[:5])[:60] + ("\u2026" if len(said) > 5 else "")      # just the first five words
    title = html.escape(words or "ditto")
    return (f'<!DOCTYPE html><meta charset="utf-8"><title>{title}</title>'
            f'<meta property="og:title" content="{title}"><meta property="og:site_name" content="ditto">').encode()


# The Giphy key lives only here, in the server's settings, never in the public page.
@lru_cache(maxsize=200)                      # the free key allows 100 searches an hour
def giphy(words):
    query = urlencode({"api_key": os.environ["GIPHY_KEY"], "q": words, "limit": 30, "rating": "pg-13"})
    with urlopen("https://api.giphy.com/v1/gifs/search?" + query, timeout=15) as r:
        return json.dumps([gif["id"] for gif in json.load(r)["data"]]).encode()


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body=b"", kind="text/plain"):
        self.send_response(code)
        self.send_header("Access-Control-Allow-Origin", SITE)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        if kind == "application/octet-stream" or kind.startswith("image/"):
            self.send_header("Cache-Control", "public, max-age=604800")
        self.end_headers()
        self.wfile.write(body)

    def link(self, key):
        if PREVIEWERS.search(self.headers.get("User-Agent", "")):
            try:
                raw = storage(f"/storage/v1/b/{BUCKET}/o/{key}?alt=media")
                return self.reply(200, preview(raw), "text/html; charset=utf-8")
            except Exception as e:
                print("preview failed:", key, e, flush=True)
        self.send_response(302)                  # everyone else goes straight to the app
        self.send_header("Location", f"{SITE}/ditto/?s={key}")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        url = urlparse(self.path)
        short = re.fullmatch(r"/s/([A-Za-z0-9_-]{8})", url.path)
        if short:
            return self.link(short[1])
        if url.path == "/":
            return self.reply(200, b"ditto voice is up (giphy)")
        if url.path == "/pic":
            name = parse_qs(url.query).get("n", [""])[0]
            found = re.fullmatch(r"[a-z0-9]{1,20}\.(jpg|png)", name)
            if not found:
                return self.reply(400, b"bad request")
            try:
                return self.reply(200, pic(name), "image/png" if found[1] == "png" else "image/jpeg")
            except Exception as e:
                print("picture failed:", name, e, flush=True)
                return self.reply(404 if getattr(e, "code", 0) == 404 else 500, b"no picture")
        if url.path == "/giphy":
            words = parse_qs(url.query).get("q", [""])[0].strip().lower()
            if not 0 < len(words) <= 50:
                return self.reply(400, b"bad request")
            if not os.environ.get("GIPHY_KEY"):
                return self.reply(503, b"no Giphy key yet")
            try:
                return self.reply(200, giphy(words), "application/json")
            except Exception as e:
                print("giphy failed:", getattr(e, "code", type(e).__name__), flush=True)    # not e: it can hold the key
                return self.reply(502, b"Giphy did not answer")
        if url.path == "/library":
            try:
                found = json.loads(storage(f"/storage/v1/b/{BUCKET}/o?prefix=u-&maxResults=1000&fields=items(name,timeCreated)"))
                items = sorted(found.get("items", []), key=lambda i: i.get("timeCreated", ""), reverse=True)
                ids = [i["name"][2:] for i in items if len(i["name"]) == 18]      # song ids are shorter
                return self.reply(200, json.dumps(ids[:200]).encode(), "application/json")
            except Exception as e:
                print("library failed:", e, flush=True)
                return self.reply(500, b"could not list those")
        if url.path == "/photo":
            key = parse_qs(url.query).get("id", [""])[0]
            if not re.fullmatch(r"[A-Za-z0-9_-]{16}", key):
                return self.reply(400, b"bad request")
            try:
                return self.reply(200, storage(f"/storage/v1/b/{BUCKET}/o/u-{key}?alt=media"), "image/jpeg")
            except Exception as e:
                print("photo failed:", key, e, flush=True)
                return self.reply(404 if getattr(e, "code", 0) == 404 else 500, b"no picture")
        if url.path == "/song":
            key = parse_qs(url.query).get("id", [""])[0]
            if not re.fullmatch(r"[A-Za-z0-9_-]{8}", key):
                return self.reply(400, b"bad request")
            try:
                return self.reply(200, storage(f"/storage/v1/b/{BUCKET}/o/{key}?alt=media"), "application/json")
            except Exception as e:
                print("load failed:", key, e, flush=True)
                return self.reply(404 if getattr(e, "code", 0) == 404 else 500, b"could not load that")
        ph = parse_qs(url.query).get("ph", [""])[0].strip()
        if url.path == "/note":
            return self.sing(ph, parse_qs(url.query))
        if url.path != "/voice" or not 0 < len(ph) <= 80:
            return self.reply(400, b"bad request")
        try:
            self.reply(200, voice(ph), "application/octet-stream")
        except Exception as e:
            print("failed:", repr(ph), e, flush=True)
            self.reply(500, b"could not voice that")


    def sing(self, ph, query):
        name = query.get("voice", [""])[0]
        try:
            hz = float(query.get("hz", ["0"])[0])
            seconds = float(query.get("sec", ["0"])[0])
        except ValueError:
            return self.reply(400, b"bad request")
        warm = "hz" not in query
        if name not in VOICES or not 0 < len(ph) <= 80 or not (warm or 40 <= hz <= 1500 and 0.02 <= seconds <= 8):
            return self.reply(400, b"bad request")
        try:
            if warm:
                analyze(ph, name)
                return self.reply(200, b"", "application/octet-stream")
            self.reply(200, note(ph, name, round(hz, 2), round(seconds, 3)), "application/octet-stream")
        except Exception as e:
            print("failed:", repr(ph), name, hz, seconds, e, flush=True)
            self.reply(500, b"could not sing that")

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        if self.path == "/photo":
            if self.headers.get("Origin") != SITE or not 0 < length <= 600_000:
                return self.reply(400, b"bad request")
            try:
                return self.reply(200, save_photo(self.rfile.read(length)).encode())
            except ValueError:
                return self.reply(400, b"bad request")
            except Exception as e:
                print("photo save failed:", e, flush=True)
                return self.reply(500, b"could not save that")
        if self.path != "/song" or not 0 < length <= 4000:
            return self.reply(400, b"bad request")
        try:
            self.reply(200, save_song(self.rfile.read(length)).encode())
        except ValueError:
            self.reply(400, b"bad request")
        except Exception as e:
            print("save failed:", e, flush=True)
            self.reply(500, b"could not save that")


ThreadingHTTPServer(("", int(os.environ.get("PORT", "8080"))), Handler).serve_forever()
