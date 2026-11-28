#!/usr/bin/env python3
"""web_voice 後端：stdlib `ThreadingHTTPServer` 提供最小頁面與 `/api/config`。

只 serve 五個固定路由；不讀檔名參數，故無路徑穿越。日誌只記方法、去 query 的路徑與狀態碼，
不記 header／body／設定值——`/api/config` 含密碼，任何日誌都不得出現它。

    uv run python -m web_voice.server
"""

from __future__ import annotations

import json
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from .config import Config, ConfigError, load_config

STATIC_DIR = Path(__file__).resolve().parent / "static"

STATIC_ROUTES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/vendor/jssip.min.js": ("vendor/jssip.min.js", "text/javascript; charset=utf-8"),
}


class WebVoiceHandler(BaseHTTPRequestHandler):
    server_version = "web-voice/0.1"
    config: Config

    def do_GET(self) -> None:
        path = urlsplit(self.path).path
        if path == "/api/config":
            self._send_config()
            return
        route = STATIC_ROUTES.get(path)
        if route is None:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        filename, content_type = route
        try:
            body = (STATIC_DIR / filename).read_bytes()
        except OSError:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        self._respond(HTTPStatus.OK, content_type, body, cache="no-cache")

    def _send_config(self) -> None:
        payload = {
            "sipUri": self.config.sip_uri,
            "password": self.config.password,
            "wssUrl": self.config.wss_url,
            "destination": self.config.destination,
            "stunUrl": self.config.stun_url,
        }
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._respond(
            HTTPStatus.OK,
            "application/json; charset=utf-8",
            body,
            cache="no-store",
        )

    def _respond(self, status: HTTPStatus, content_type: str, body: bytes, *, cache: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    # 只記去 query 的路徑；query 可能被貼上密碼，body 也是。
    def log_request(self, code: int | str = "-", size: int | str = "-") -> None:
        path = urlsplit(self.path).path
        sys.stderr.write(f"{self.client_address[0]} {self.command} {path} {code}\n")

    def log_error(self, format: str, *args: object) -> None:
        path = urlsplit(self.path).path
        sys.stderr.write(f"{self.client_address[0]} {self.command} {path}: {format % args}\n")


def make_server(config: Config, *, host: str | None = None, port: int | None = None) -> ThreadingHTTPServer:
    handler = type("ConfiguredWebVoiceHandler", (WebVoiceHandler,), {"config": config})
    bind_host = config.bind_host if host is None else host
    bind_port = config.bind_port if port is None else port
    return ThreadingHTTPServer((bind_host, bind_port), handler)


def main() -> int:
    try:
        config = load_config()
    except ConfigError as exc:
        print(f"web_voice: {exc}", file=sys.stderr)
        return 2

    server = make_server(config)
    print(f"web_voice: listening on http://{config.bind}/", file=sys.stderr)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
