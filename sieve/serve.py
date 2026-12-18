"""Local helper: serves the GUI and fetches pages that browsers may not load directly.

    python -m sieve serve                 # http://127.0.0.1:8765
    python -m sieve serve --port 9000

Endpoints (localhost only):
  /                 the GUI (site/)
  /api/health       {"name": "sieve", "version": ...}
  /api/fetch?url=   GET a publisher page or PDF server-side and return it with CORS headers,
                    so the full-text step can use your own network (e.g. university VPN/IP access).
  /llm/...          with --model-server URL: passes requests on to your own model server (vLLM, Ollama, LM Studio,
                    llama.cpp; also on another computer, e.g. a GPU machine reached through an SSH tunnel), so the
                    browser can use it without CORS settings on that server. In Sieve: Models & keys → Local server →
                    http://127.0.0.1:8765/llm/v1. Only pages from this server and from --allow-origin may use it.

    python -m sieve serve --model-server http://localhost:18000      # e.g. vLLM on a GPU machine, through a tunnel
    python -m sieve serve --model-server http://localhost:11434      # Ollama on this Mac

Serving the GUI from localhost also lets it talk to Ollama without extra configuration,
because Ollama accepts requests from localhost origins by default.
"""
from __future__ import annotations

import argparse
import http.server
import json
import urllib.parse
import urllib.request
from functools import partial
from pathlib import Path

from . import __version__

SITE = Path(__file__).resolve().parent.parent / "site"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36 sieve/" + __version__
MAX_BYTES = 40 * 1024 * 1024


DEFAULT_ORIGINS = ("https://sanderputs.com",)


class Handler(http.server.SimpleHTTPRequestHandler):
    model_server = ""            # set by main(): the base URL of the model server behind /llm/
    allowed_origins: tuple = ()  # pages that may use /llm/ (besides this server itself)

    def _origin_ok(self) -> bool:
        origin = self.headers.get("Origin")
        if not origin:
            return True
        host = self.headers.get("Host", "")
        return origin in (f"http://{host}", *self.allowed_origins) or origin.startswith(("http://127.0.0.1:", "http://localhost:"))

    def end_headers(self):
        if self.path.startswith("/llm/"):
            # The model bridge answers only the pages allowed to use it (not every website open in the browser).
            if self._origin_ok() and self.headers.get("Origin"):
                self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
                self.send_header("Vary", "Origin")
            self.send_header("Cache-Control", "no-store")
            return super().end_headers()
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Expose-Headers", "x-final-url, x-content-type")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS" if self.path.startswith("/llm/") else "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        # Chrome asks before a public page (e.g. sanderputs.com/sieve) may reach a server on this computer.
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def do_POST(self):
        if urllib.parse.urlparse(self.path).path.startswith("/llm/"):
            return self._llm()
        self._json(404, {"error": "not found"})

    def _llm(self):
        """Pass a request on to the model server (GET /llm/v1/models, POST /llm/v1/chat/completions, ...)."""
        if not self.model_server:
            return self._json(503, {"error": "No model server set: start Sieve with --model-server <url>, e.g. "
                                             "python -m sieve serve --model-server http://localhost:11434"})
        if not self._origin_ok():
            return self._json(403, {"error": f"This page ({self.headers.get('Origin')}) may not use the model server; "
                                             "start Sieve with --allow-origin <its address> to allow it."})
        url = self.model_server + self.path[len("/llm"):]
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0)) if self.command == "POST" else None
        headers = {k: v for k, v in self.headers.items() if k.lower() in ("content-type", "authorization", "accept")}
        req = urllib.request.Request(url, data=body, headers=headers, method=self.command)
        try:
            with urllib.request.urlopen(req, timeout=1800) as r:
                data, code, ctype = r.read(), r.status, r.headers.get("Content-Type", "application/json")
        except urllib.error.HTTPError as e:
            data, code, ctype = e.read(), e.code, e.headers.get("Content-Type", "application/json")
        except Exception as e:  # not reachable, timeout
            return self._json(502, {"error": f"The model server at {self.model_server} did not answer: {type(e).__name__}: {e}. "
                                             "Is it running, and is the tunnel open?"})
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path == "/api/health":
            return self._json(200, {"name": "sieve", "version": __version__, "model_server": bool(self.model_server)})
        if u.path.startswith("/llm/"):
            return self._llm()
        if u.path == "/api/fetch":
            return self._fetch(urllib.parse.parse_qs(u.query).get("url", [""])[0])
        if u.path == "/version.json":
            return self._json(200, local_version())
        return super().do_GET()

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _fetch(self, url: str):
        if not url.startswith(("http://", "https://")):
            return self._json(400, {"error": "url must start with http(s)://"})
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,application/pdf;q=0.9,*/*;q=0.8"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read(MAX_BYTES)
                ctype = r.headers.get("Content-Type", "application/octet-stream")
                final = r.geturl()
        except urllib.error.HTTPError as e:
            return self._json(502, {"error": f"HTTP {e.code} from {url}"})
        except Exception as e:  # network errors, timeouts
            return self._json(502, {"error": f"{type(e).__name__}: {e}"})
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("x-content-type", ctype)
        self.send_header("x-final-url", final)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            super().log_message(fmt, *args)


def local_version() -> dict:
    """Which copy is this? For a local checkout: the git commit (+changes when files differ from it) and the time the
    newest file of the site changed, so a page can show whether it runs the latest code."""
    import subprocess
    from datetime import datetime, timezone
    repo = SITE.parent
    def git(*args):
        try:
            return subprocess.run(["git", *args], cwd=repo, capture_output=True, text=True, timeout=5).stdout.strip()
        except Exception:
            return ""
    commit = git("rev-parse", "--short", "HEAD") or "local"
    if commit != "local" and git("status", "--porcelain", "--", "site", "extension"):
        commit += "+changes"
    newest = 0.0
    for d in (SITE, repo / "extension"):
        for f in d.rglob("*"):
            if f.is_file() and "demo" not in f.parts and f.suffix in {".js", ".css", ".html", ".json"}:
                newest = max(newest, f.stat().st_mtime)
    changed = datetime.fromtimestamp(newest, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if newest else "local"
    out = {"version": __version__, "commit": commit, "built": "local", "changed": changed}
    try:
        import json
        m = json.loads((repo / "extension" / "manifest.json").read_text())
        out.update(extension=m.get("version", ""), extension_name=m.get("version_name", m.get("version", "")))
    except Exception:
        pass
    return out


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(prog="sieve serve", description="Serve the GUI + fetch helper on localhost.")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--model-server", default="", help="base URL of your model server, e.g. http://localhost:11434 (Ollama) "
                    "or http://localhost:18000 (vLLM through a tunnel); Sieve uses it as http://127.0.0.1:PORT/llm/v1")
    ap.add_argument("--allow-origin", action="append", default=[], help="another page address that may use the model "
                    "server (default: this server and https://sanderputs.com)")
    a = ap.parse_args(argv)
    Handler.model_server = a.model_server.rstrip("/").removesuffix("/v1")
    Handler.allowed_origins = tuple(DEFAULT_ORIGINS) + tuple(o.rstrip("/") for o in a.allow_origin)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", a.port), partial(Handler, directory=str(SITE)))
    print(f"Sieve on http://127.0.0.1:{a.port}  (Ctrl+C to stop)")
    if Handler.model_server:
        print(f"Model server {Handler.model_server} → in Sieve use the local server http://127.0.0.1:{a.port}/llm/v1")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
