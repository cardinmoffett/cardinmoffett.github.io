"""The voice for ditto: GET /voice?ph=<pronunciation> returns raw 24 kHz float32 audio."""
import os, threading
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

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
        ph = parse_qs(url.query).get("ph", [""])[0].strip()
        if url.path != "/voice" or not 0 < len(ph) <= 80:
            return self.reply(400, b"bad request")
        try:
            self.reply(200, voice(ph), "application/octet-stream")
        except Exception as e:
            print("failed:", repr(ph), e, flush=True)
            self.reply(500, b"could not voice that")


ThreadingHTTPServer(("", int(os.environ.get("PORT", "8080"))), Handler).serve_forever()
