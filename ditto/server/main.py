"""The server for ditto.

GET  /voice?ph=<pronunciation>  raw 24 kHz float32 audio
POST /song   ["tune", [lines]]  saves a song, returns its short id
GET  /song?id=<id>              returns a saved song
"""
import base64, hashlib, json, os, re, threading
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlparse
from urllib.request import Request, urlopen

import numpy as np
import onnxruntime as ort
from kokoro_onnx import Kokoro

SITE = "https://cardinmoffett.github.io"
options = ort.SessionOptions()
options.intra_op_num_threads = int(os.environ.get("THREADS", "4"))
session = ort.InferenceSession(os.environ.get("MODEL", "kokoro-v1.0.onnx"), options,
                               providers=["CPUExecutionProvider"])
kokoro = Kokoro.from_session(session, os.environ.get("VOICES", "voices-v1.0.bin"))
lock = threading.Lock()                      # one sound at a time per instance


@lru_cache(maxsize=2000)
def voice(ph):
    with lock:
        audio, _ = kokoro.create(ph + ".", voice="af_heart", speed=0.85, is_phonemes=True, trim=False)
    return np.asarray(audio, dtype="<f4").tobytes()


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


def save_song(raw):
    tune, lines = json.loads(raw)
    if not (isinstance(tune, str) and len(tune) <= 60 and isinstance(lines, list) and len(lines) <= 4
            and all(isinstance(line, str) and len(line) <= 300 for line in lines)):
        raise ValueError("not a song")
    body = json.dumps([tune, lines]).encode()
    # The id comes from the words, so sharing the same song twice gives the same link.
    key = base64.urlsafe_b64encode(hashlib.sha256(body).digest()[:6]).decode()
    try:
        storage(f"/upload/storage/v1/b/{BUCKET}/o?uploadType=media&ifGenerationMatch=0&name={key}", body)
    except HTTPError as e:
        if e.code != 412:                    # 412: already saved
            raise
    return key


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body=b"", kind="text/plain"):
        self.send_response(code)
        self.send_header("Access-Control-Allow-Origin", SITE)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        if kind == "application/octet-stream":
            self.send_header("Cache-Control", "public, max-age=604800")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/":
            return self.reply(200, b"ditto voice is up")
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
        if url.path != "/voice" or not 0 < len(ph) <= 80:
            return self.reply(400, b"bad request")
        try:
            self.reply(200, voice(ph), "application/octet-stream")
        except Exception as e:
            print("failed:", repr(ph), e, flush=True)
            self.reply(500, b"could not voice that")


    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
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
