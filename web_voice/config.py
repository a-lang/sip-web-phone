"""web_voice 設定解析：只讀 `WEB_VOICE_*` 環境變數。

本模組刻意不 import `dialname`，也不讀 `.env`（沿用 repo 慣例：由 shell 提供環境變數）。
密碼只存在 `Config` 內；`Config` 的 `repr` 與所有錯誤訊息都不得帶出密碼。
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from typing import Mapping

DEFAULT_BIND = "127.0.0.1:8765"
DEFAULT_WSS_URL = "wss://sip.iptel.org:8081"
DEFAULT_DESTINATION = "sip:echo@iptel.org"

# 空白（含換行）與 C0／DEL／C1 控制字元一律拒絕；URI 內其餘字元照收。
_FORBIDDEN_CHARS = r"\s\x00-\x1f\x7f-\x9f"
_SIP_URI_RE = re.compile(rf"^sips?:[^{_FORBIDDEN_CHARS}]+$", re.IGNORECASE)
_WSS_URL_RE = re.compile(rf"^wss://[^{_FORBIDDEN_CHARS}]+$", re.IGNORECASE)
_STUN_URL_RE = re.compile(rf"^stuns?:[^{_FORBIDDEN_CHARS}]+$", re.IGNORECASE)


class ConfigError(ValueError):
    """設定錯誤；訊息只含欄位名與原因，不含設定值。"""


@dataclass(frozen=True, repr=False)
class Config:
    sip_uri: str
    password: str = field(repr=False)
    wss_url: str = DEFAULT_WSS_URL
    destination: str = DEFAULT_DESTINATION
    bind_host: str = "127.0.0.1"
    bind_port: int = 8765
    stun_url: str = ""

    @property
    def bind(self) -> str:
        host = f"[{self.bind_host}]" if ":" in self.bind_host else self.bind_host
        return f"{host}:{self.bind_port}"

    def __repr__(self) -> str:
        return (
            f"Config(sip_uri={self.sip_uri!r}, password='***', "
            f"wss_url={self.wss_url!r}, destination={self.destination!r}, "
            f"bind={self.bind!r}, stun_url={self.stun_url!r})"
        )


def _required(env: Mapping[str, str], key: str) -> str:
    value = env.get(key, "")
    if not value:
        raise ConfigError(f"{key} 未設定")
    return value


def _validate_sip_uri(key: str, value: str) -> str:
    if not _SIP_URI_RE.fullmatch(value):
        raise ConfigError(f"{key} 必須是 sip:／sips: URI，且不得含空白或控制字元")
    return value


def _validate_wss_url(value: str) -> str:
    if not _WSS_URL_RE.fullmatch(value):
        raise ConfigError("WEB_VOICE_WSS_URL 必須是 wss:// URL，且不得含空白或控制字元")
    return value


def _validate_stun_url(value: str) -> str:
    if value and not _STUN_URL_RE.fullmatch(value):
        raise ConfigError("WEB_VOICE_STUN_URL 必須是 stun:／stuns: URL，且不得含空白或控制字元")
    return value


def _parse_bind(value: str) -> tuple[str, int]:
    host, sep, port_text = value.rpartition(":")
    if not sep or not host or not port_text.isdigit():
        raise ConfigError("WEB_VOICE_BIND 必須是 host:port（例如 127.0.0.1:8765）")
    if re.search(rf"[{_FORBIDDEN_CHARS}]", host):
        raise ConfigError("WEB_VOICE_BIND 主機不得含空白或控制字元")
    port = int(port_text)
    if not 0 < port < 65536:
        raise ConfigError("WEB_VOICE_BIND 連接埠必須介於 1 與 65535")
    if host.startswith("[") and host.endswith("]"):
        host = host[1:-1]
    return host, port


def load_config(env: Mapping[str, str] | None = None) -> Config:
    """從環境變數建 `Config`；缺必要欄位或格式錯誤丟 `ConfigError`。"""
    values: Mapping[str, str] = os.environ if env is None else env

    sip_uri = _validate_sip_uri("WEB_VOICE_SIP_URI", _required(values, "WEB_VOICE_SIP_URI"))
    password = _required(values, "WEB_VOICE_SIP_PASSWORD")
    wss_url = _validate_wss_url(values.get("WEB_VOICE_WSS_URL") or DEFAULT_WSS_URL)
    destination = _validate_sip_uri(
        "WEB_VOICE_DESTINATION", values.get("WEB_VOICE_DESTINATION") or DEFAULT_DESTINATION
    )
    bind_host, bind_port = _parse_bind(values.get("WEB_VOICE_BIND") or DEFAULT_BIND)
    stun_url = _validate_stun_url(values.get("WEB_VOICE_STUN_URL", ""))

    return Config(
        sip_uri=sip_uri,
        password=password,
        wss_url=wss_url,
        destination=destination,
        bind_host=bind_host,
        bind_port=bind_port,
        stun_url=stun_url,
    )
