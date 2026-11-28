# SPDX-License-Identifier: AGPL-3.0-or-later
"""web_voice G3：設定解析、`/api/config`、最小兩鍵頁 DOM、vendored JsSIP 與呼叫流程
（主按鈕在待命時撥打、在註冊中／撥號中／通話中掛斷）。

不需真 SIP：DOM 用 `html.parser.HTMLParser`，HTTP 用本機 ephemeral port；
JS 行為用 Node VM 加上假的 JsSIP／fetch（無節點環境自動跳過）。
"""

from __future__ import annotations

import io
import json
import re
import shutil
import subprocess
import threading
import uuid
from contextlib import redirect_stderr
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import urlopen

import pytest

from web_voice.config import Config, ConfigError, load_config
from web_voice.server import make_server

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "web_voice" / "static"
APP_JS = STATIC / "app.js"
PASSWORD = "g1-secret-placeholder"

# 以 Node VM 跑 app.js：假 DOM／JsSIP／fetch，驗證 REGISTER → INVITE → confirmed →
# mute → ended 的實際串接。設定值由 argv 傳入，測試檔不留任何憑證或目的 URI。
JS_HARNESS = r"""
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const appCode = fs.readFileSync(process.argv[2], "utf8");
const config = JSON.parse(process.argv[3]);

const makeEl = (id) => ({
  id,
  textContent: id === "status" ? "待命" : "",
  disabled: id === "mute",
  srcObject: null,
  playCalls: 0,
  listeners: {},
  addEventListener(type, fn) {
    this.listeners[type] = fn;
  },
  play() {
    this.playCalls += 1;
    return Promise.resolve();
  },
});

const els = {
  status: makeEl("status"),
  start: makeEl("start"),
  mute: makeEl("mute"),
  remoteAudio: makeEl("remoteAudio"),
};

const logs = [];
const sandboxConsole = {
  log: (...args) => logs.push(args.join(" ")),
  info: (...args) => logs.push(args.join(" ")),
  warn: (...args) => logs.push(args.join(" ")),
  error: (...args) => logs.push(args.join(" ")),
};

const calls = {
  ua: [],
  start: 0,
  call: [],
  stop: 0,
  terminate: 0,
  mute: 0,
  unmute: 0,
  debugDisabled: 0,
};
const uaHandlers = {};
let session = null;

class FakeWebSocketInterface {
  constructor(url) {
    this.url = url;
  }
}

class FakeUA {
  constructor(options) {
    this.options = options;
    calls.ua.push(options);
  }
  on(name, fn) {
    uaHandlers[name] = fn;
  }
  start() {
    calls.start += 1;
  }
  stop() {
    calls.stop += 1;
  }
  call(target, options) {
    calls.call.push({ target, options });
    session = {
      mute() {
        calls.mute += 1;
      },
      unmute() {
        calls.unmute += 1;
      },
      terminate() {
        calls.terminate += 1;
      },
    };
    return session;
  }
}

const JsSIP = {
  UA: FakeUA,
  WebSocketInterface: FakeWebSocketInterface,
  debug: {
    disable() {
      calls.debugDisabled += 1;
    },
  },
};

const sandbox = {
  document: { getElementById: (id) => els[id] },
  fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(config) }),
  JsSIP,
  MediaStream: class {},
  console: sandboxConsole,
  setTimeout,
  clearTimeout,
};
sandbox.globalThis = sandbox;
vm.runInNewContext(appCode, sandbox);

const forbidden = [config.password, config.sipUri, config.destination, config.wssUrl];

function checkStatus() {
  for (const value of forbidden) {
    assert(!els.status.textContent.includes(value), "config leaked into status");
  }
}

(async () => {
  await els.start.listeners.click();
  checkStatus();
  assert.strictEqual(calls.ua.length, 1);
  const uaOptions = calls.ua[0];
  assert.strictEqual(uaOptions.uri, config.sipUri);
  assert.strictEqual(uaOptions.password, config.password);
  assert.strictEqual(uaOptions.sockets[0].url, config.wssUrl);
  assert.strictEqual(uaOptions.mediaConstraints.audio, true);
  assert.strictEqual(uaOptions.mediaConstraints.video, false);
  assert.strictEqual(calls.start, 1);
  assert.strictEqual(calls.debugDisabled, 1);
  // 註冊中也必須可按：同一鍵是「掛斷」。
  assert.strictEqual(els.start.textContent, "掛斷");
  assert.strictEqual(els.start.disabled, false);
  assert.strictEqual(els.mute.disabled, true);
  assert.strictEqual(els.status.textContent, "註冊中");

  uaHandlers.registered();
  checkStatus();
  assert.strictEqual(calls.call.length, 1);
  assert.strictEqual(calls.call[0].target, config.destination);
  assert.strictEqual(calls.call[0].options.mediaConstraints.video, false);
  const handlers = calls.call[0].options.eventHandlers;
  for (const name of ["progress", "failed", "ended", "confirmed", "peerconnection"]) {
    assert.strictEqual(typeof handlers[name], "function", name);
  }

  handlers.progress();
  checkStatus();
  assert.strictEqual(els.status.textContent, "撥號中");
  assert.strictEqual(els.start.textContent, "掛斷");

  const pcListeners = {};
  handlers.peerconnection({
    peerconnection: {
      connectionState: "connected",
      addEventListener(type, fn) {
        pcListeners[type] = fn;
      },
    },
  });
  assert.strictEqual(typeof pcListeners.track, "function");
  assert.strictEqual(typeof pcListeners.connectionstatechange, "function");

  handlers.confirmed();
  checkStatus();
  assert.strictEqual(els.status.textContent, "通話中");
  assert.strictEqual(els.mute.disabled, false);
  assert.strictEqual(els.start.textContent, "掛斷");

  const stream = { id: "remote-stream" };
  pcListeners.track({ streams: [stream] });
  assert.strictEqual(els.remoteAudio.srcObject, stream);
  assert(els.remoteAudio.playCalls >= 1);

  els.mute.listeners.click();
  checkStatus();
  assert.strictEqual(calls.mute, 1);
  assert.strictEqual(els.status.textContent, "靜音中");
  els.mute.listeners.click();
  checkStatus();
  assert.strictEqual(calls.unmute, 1);
  assert.strictEqual(els.status.textContent, "通話中");

  // 遠端掛斷：拆鏈但不呼叫本地 terminate。
  handlers.ended();
  checkStatus();
  assert.strictEqual(els.status.textContent, "待命");
  assert.strictEqual(els.mute.disabled, true);
  assert.strictEqual(els.start.disabled, false);
  assert.strictEqual(els.start.textContent, "開始撥打");
  assert.strictEqual(els.remoteAudio.srcObject, null);
  assert(calls.stop >= 1);
  assert.strictEqual(calls.terminate, 0);

  // 第二通：通話中按同一顆主按鈕＝本地掛斷。
  await els.start.listeners.click();
  checkStatus();
  assert.strictEqual(calls.ua.length, 2);
  assert.strictEqual(calls.start, 2);
  assert.strictEqual(els.status.textContent, "註冊中");
  assert.strictEqual(els.start.textContent, "掛斷");

  uaHandlers.registered();
  assert.strictEqual(calls.call.length, 2);
  const second = calls.call[1].options.eventHandlers;
  second.progress();
  second.confirmed();
  assert.strictEqual(els.status.textContent, "通話中");
  assert.strictEqual(els.mute.disabled, false);

  els.start.listeners.click();
  checkStatus();
  assert.strictEqual(calls.terminate, 1);
  assert(calls.stop >= 2);
  assert.strictEqual(els.status.textContent, "待命");
  assert.strictEqual(els.start.textContent, "開始撥打");
  assert.strictEqual(els.start.disabled, false);
  assert.strictEqual(els.mute.disabled, true);
  assert.strictEqual(els.remoteAudio.srcObject, null);

  // 掛斷後同一鍵回到撥打。
  await els.start.listeners.click();
  checkStatus();
  assert.strictEqual(calls.ua.length, 3);
  assert.strictEqual(els.status.textContent, "註冊中");

  // 註冊中掛斷：不建立 INVITE，舊 registered 事件被 epoch 作廢。
  const callsBefore = calls.call.length;
  els.start.listeners.click();
  assert(calls.stop >= 3);
  assert.strictEqual(els.status.textContent, "待命");
  assert.strictEqual(els.start.textContent, "開始撥打");
  assert.strictEqual(els.mute.disabled, true);
  uaHandlers.registered();
  assert.strictEqual(calls.call.length, callsBefore);
  assert.strictEqual(els.status.textContent, "待命");

  // 失敗路徑仍回「開始撥打」。
  await els.start.listeners.click();
  assert.strictEqual(calls.ua.length, 4);
  uaHandlers.registrationFailed();
  assert.strictEqual(els.status.textContent, "失敗");
  assert.strictEqual(els.start.textContent, "開始撥打");
  assert.strictEqual(els.start.disabled, false);
  assert.strictEqual(els.mute.disabled, true);

  // 註冊請求尚未回來就掛斷：不得建立 UA。
  const uaBefore = calls.ua.length;
  const pending = els.start.listeners.click();
  els.start.listeners.click();
  assert.strictEqual(els.status.textContent, "待命");
  assert.strictEqual(els.start.textContent, "開始撥打");
  await pending;
  assert.strictEqual(calls.ua.length, uaBefore);
  assert.strictEqual(els.status.textContent, "待命");

  assert.deepStrictEqual(logs, []);
  process.stdout.write("OK\n");
})().catch((error) => {
  process.stderr.write(String(error && error.stack ? error.stack : error) + "\n");
  process.exit(1);
});
"""


def base_env(**overrides: str) -> dict[str, str]:
    env = {
        "WEB_VOICE_SIP_URI": "sip:web-a@iptel.org",
        "WEB_VOICE_SIP_PASSWORD": PASSWORD,
    }
    env.update(overrides)
    return env


def test_load_config_reads_all_six_fields():
    config = load_config(
        base_env(
            WEB_VOICE_WSS_URL="wss://sip.iptel.org:8081",
            WEB_VOICE_DESTINATION="sip:pbx-b@iptel.org",
            WEB_VOICE_BIND="127.0.0.1:8765",
            WEB_VOICE_STUN_URL="stun:stun.l.google.com:19302",
        )
    )

    assert config.sip_uri == "sip:web-a@iptel.org"
    assert config.password == PASSWORD
    assert config.wss_url == "wss://sip.iptel.org:8081"
    assert config.destination == "sip:pbx-b@iptel.org"
    assert config.bind == "127.0.0.1:8765"
    assert config.stun_url == "stun:stun.l.google.com:19302"


def test_load_config_defaults():
    config = load_config(base_env())

    assert config.bind == "127.0.0.1:8765"
    assert config.wss_url == "wss://sip.iptel.org:8081"
    assert config.destination == "sip:echo@iptel.org"
    assert config.stun_url == ""


@pytest.mark.parametrize(
    "uri",
    [
        "sip:web-a@iptel.org",
        "sips:web-a@iptel.org",
        "sip:pbx-b@iptel.org;transport=ws",
        "SIP:web-a@iptel.org",
    ],
)
def test_destination_accepts_sip_and_sips(uri):
    assert load_config(base_env(WEB_VOICE_DESTINATION=uri)).destination == uri


@pytest.mark.parametrize(
    "uri",
    [
        "http://iptel.org",
        "sip:",
        "sips:",
        "sip:web a@iptel.org",
        " sip:web-a@iptel.org",
        "sip:web-a@iptel.org ",
        "sip:web-a@iptel.org\n",
        "sip:web-a@iptel.org\r\n",
        "sip:web-a\x00@iptel.org",
        "sip:web-a\x7f@iptel.org",
        "sip:web-a\x85@iptel.org",
    ],
)
def test_destination_rejects_bad_scheme_whitespace_and_controls(uri):
    with pytest.raises(ConfigError) as excinfo:
        load_config(base_env(WEB_VOICE_DESTINATION=uri))
    assert "WEB_VOICE_DESTINATION" in str(excinfo.value)


@pytest.mark.parametrize(
    "uri",
    ["sip", "sip:", "https://sip.iptel.org", "sip:web a@iptel.org"],
)
def test_sip_uri_is_validated(uri):
    with pytest.raises(ConfigError):
        load_config(base_env(WEB_VOICE_SIP_URI=uri))


@pytest.mark.parametrize(
    "bind",
    ["127.0.0.1", ":8765", "127.0.0.1:0", "127.0.0.1:65536", "127.0.0.1:abc", "127.0.0.1: 8765"],
)
def test_bind_rejects_invalid_values(bind):
    with pytest.raises(ConfigError) as excinfo:
        load_config(base_env(WEB_VOICE_BIND=bind))
    assert "WEB_VOICE_BIND" in str(excinfo.value)


def test_bind_accepts_ipv6():
    config = load_config(base_env(WEB_VOICE_BIND="[::1]:8765"))

    assert (config.bind_host, config.bind_port) == ("::1", 8765)
    assert config.bind == "[::1]:8765"


def test_wss_url_must_be_secure_websocket():
    with pytest.raises(ConfigError):
        load_config(base_env(WEB_VOICE_WSS_URL="ws://sip.iptel.org:8081"))
    with pytest.raises(ConfigError):
        load_config(base_env(WEB_VOICE_WSS_URL="wss://sip.iptel.org:8081 "))


def test_stun_url_is_optional_but_validated():
    assert load_config(base_env()).stun_url == ""
    with pytest.raises(ConfigError):
        load_config(base_env(WEB_VOICE_STUN_URL="http://stun.example"))


@pytest.mark.parametrize("missing", ["WEB_VOICE_SIP_URI", "WEB_VOICE_SIP_PASSWORD"])
def test_required_fields(missing):
    env = base_env()
    del env[missing]

    with pytest.raises(ConfigError) as excinfo:
        load_config(env)
    assert missing in str(excinfo.value)


def test_password_never_appears_in_errors_or_repr():
    secret = "do-not-echo-this-password"
    with pytest.raises(ConfigError) as excinfo:
        load_config(
            {
                "WEB_VOICE_SIP_URI": "sip:web-a@iptel.org",
                "WEB_VOICE_SIP_PASSWORD": secret,
                "WEB_VOICE_DESTINATION": "sip:bad destination",
            }
        )

    assert secret not in str(excinfo.value)
    config = load_config(base_env(WEB_VOICE_SIP_PASSWORD=secret))
    assert secret not in repr(config)
    assert "***" in repr(config)


class DomAudit(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tags: list[str] = []
        self.controls: list[str] = []
        self.inputs = 0
        self.text: list[str] = []
        self.urls: list[str] = []
        self.audio: list[dict[str, str | None]] = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        self.tags.append(tag)
        if tag == "audio":
            self.audio.append(attributes)
        if tag == "input":
            self.inputs += 1
        if tag in {"input", "select", "textarea", "button"}:
            self.controls.append(tag)
        if tag == "a" and "href" in attributes:
            self.controls.append("a")
        if "contenteditable" in attributes:
            self.controls.append("contenteditable")
        for key in ("src", "href"):
            if key in attributes:
                self.urls.append(attributes[key])

    def handle_data(self, data):
        self.text.append(data)


@pytest.fixture(scope="module")
def audit() -> DomAudit:
    parser = DomAudit()
    parser.feed((STATIC / "index.html").read_text(encoding="utf-8"))
    parser.close()
    return parser


def test_dom_has_zero_inputs_and_exactly_two_controls(audit):
    assert audit.inputs == 0
    assert audit.controls == ["button", "button"]
    assert "form" not in audit.tags
    assert audit.tags.count("button") == 2


def test_dom_primary_button_starts_as_dial(audit):
    text = " ".join(part.strip() for part in audit.text if part.strip())

    assert "開始撥打" in text
    assert "掛斷" not in text
    assert audit.controls == ["button", "button"]


def test_dom_has_hidden_audio_sink_that_is_not_a_control(audit):
    assert len(audit.audio) == 1
    attrs = audit.audio[0]

    assert attrs.get("id") == "remoteAudio"
    assert "autoplay" in attrs
    assert "playsinline" in attrs
    assert "hidden" in attrs
    assert "controls" not in attrs


def test_dom_has_no_numbers_or_transcript(audit):
    text = " ".join(part.strip() for part in audit.text if part.strip())

    assert not re.search(r"\d", text)
    assert "逐字稿" not in text
    assert "分機" not in text


def test_page_assets_are_local(audit):
    assert audit.urls
    assert all(url.startswith("/") for url in audit.urls)
    assert not any("cdn" in url or "http" in url for url in audit.urls)


def test_vendored_jssip_is_the_pinned_umd_build():
    vendor = (STATIC / "vendor" / "jssip.min.js").read_text(encoding="utf-8")

    assert "JsSIP 3.13.9" in vendor
    assert "License: MIT" in vendor
    assert "var JsSIP=" in vendor
    assert len(vendor) > 100_000


@pytest.fixture(scope="module")
def app_js() -> str:
    return APP_JS.read_text(encoding="utf-8")


def test_app_js_wires_register_then_invite(app_js):
    assert "new JsSIP.UA(" in app_js
    assert "new JsSIP.WebSocketInterface(" in app_js
    assert "ua.start()" in app_js
    assert 'ua.on("registered"' in app_js
    assert "ua.call(" in app_js
    assert "config.destination" in app_js
    assert "mediaConstraints: MEDIA" in app_js

    for name in ("progress", "failed", "ended", "confirmed", "peerconnection"):
        assert re.search(rf"\b{name}:\s*\(", app_js), name


def test_app_js_toggles_mute_only_after_confirmed(app_js):
    assert "session.mute({ audio: true })" in app_js
    assert "session.unmute({ audio: true })" in app_js
    assert "if (!session || !confirmed) return;" in app_js
    assert "muteButton.disabled = false;" in app_js
    assert "muteButton.disabled = true;" in app_js


def test_app_js_primary_button_toggles_dial_and_hangup(app_js):
    assert 'const LABEL_DIAL = "開始撥打";' in app_js
    assert 'const LABEL_HANGUP = "掛斷";' in app_js
    assert "current.terminate()" in app_js
    assert "const current = session;" in app_js
    assert "startButton.textContent = LABEL_HANGUP;" in app_js
    assert "startButton.textContent = LABEL_DIAL;" in app_js
    assert 'addEventListener("click", onPrimary)' in app_js
    # 主按鈕在通話中必須可按，否則無法本地掛斷。
    assert "startButton.disabled = true;" not in app_js


def test_app_js_attaches_remote_stream_and_plays(app_js):
    assert 'getElementById("remoteAudio")' in app_js
    assert "remoteAudio.srcObject = stream;" in app_js
    assert "remoteAudio.play()" in app_js
    assert 'addEventListener("track"' in app_js


def test_app_js_never_logs_or_renders_config(app_js):
    assert "console." not in app_js
    assert "JsSIP.debug.disable(" in app_js
    assert not re.search(r"setStatus\([^)]*config", app_js)

    statuses = re.findall(r'setStatus\("([^"]*)"\)', app_js)
    assert statuses
    assert set(statuses) <= {"待命", "註冊中", "撥號中", "通話中", "靜音中", "失敗"}
    assert all(not re.search(r"\d", text) for text in statuses)


@pytest.mark.skipif(shutil.which("node") is None, reason="node 不在 PATH，跳過 JS 行為測試")
def test_app_js_register_invite_mute_flow_with_stub(tmp_path):
    config = {
        "sipUri": f"sip:web-{uuid.uuid4().hex[:8]}@example.invalid",
        "password": uuid.uuid4().hex,
        "wssUrl": "wss://sip.example.invalid:8081",
        "destination": f"sip:pbx-{uuid.uuid4().hex[:8]}@example.invalid",
        "stunUrl": "",
    }
    harness = tmp_path / "harness.cjs"
    harness.write_text(JS_HARNESS, encoding="utf-8")

    result = subprocess.run(
        [shutil.which("node"), str(harness), str(APP_JS), json.dumps(config)],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "OK"


@pytest.fixture()
def server():
    config = Config(
        sip_uri="sip:web-a@iptel.org",
        password=PASSWORD,
        wss_url="wss://sip.iptel.org:8081",
        destination="sip:pbx-b@iptel.org",
        bind_host="127.0.0.1",
        bind_port=8765,
        stun_url="",
    )
    httpd = make_server(config, host="127.0.0.1", port=0)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield httpd, f"http://127.0.0.1:{httpd.server_port}"
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join(timeout=2)


def test_api_config_returns_page_fields(server):
    _, base = server
    with urlopen(base + "/api/config") as response:
        assert response.status == 200
        assert response.headers["Cache-Control"] == "no-store"
        payload = json.load(response)

    assert payload == {
        "sipUri": "sip:web-a@iptel.org",
        "password": PASSWORD,
        "wssUrl": "wss://sip.iptel.org:8081",
        "destination": "sip:pbx-b@iptel.org",
        "stunUrl": "",
    }


def test_static_routes_are_served(server):
    _, base = server
    expected = {
        "/": "text/html; charset=utf-8",
        "/app.js": "text/javascript; charset=utf-8",
        "/style.css": "text/css; charset=utf-8",
        "/vendor/jssip.min.js": "text/javascript; charset=utf-8",
    }
    for path, content_type in expected.items():
        with urlopen(base + path) as response:
            assert response.status == 200
            assert response.headers["Content-Type"] == content_type
            assert response.read()

    with pytest.raises(HTTPError) as excinfo:
        urlopen(base + "/missing")
    assert excinfo.value.code == 404


def test_server_logs_never_contain_password(server):
    _, base = server
    logs = io.StringIO()
    with redirect_stderr(logs):
        with urlopen(base + "/api/config?password=" + quote(PASSWORD)) as response:
            response.read()
        with urlopen(base + "/") as response:
            response.read()

    output = logs.getvalue()
    assert "/api/config" in output
    assert "GET" in output
    assert PASSWORD not in output
