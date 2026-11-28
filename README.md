# sip-web-phone

Web SIP Phone：瀏覽器 SIP 話機。前端用 vendored JsSIP 直連 iptel WSS；
後端用 Python stdlib 提供靜態頁與 `/api/config`。

## 現況

自 `dial-by-name` 拆出的獨立專案（2026-11-28）。PoC（G0–G3）全綠，
正式開發尚未啟動。定位由「語音測試網頁」升級為 **Web SIP Phone**，
計畫將在本專案重新制定（含括原範圍）；`.plan/` 三份文件是重新制定時的輸入。

## 相依邊界

- 程式碼不 import `dialname`，不碰 AGI／dialplan／`core.py`。
- 執行期目的 URI 指向既有 FreePBX `[dbn-main]` → AGI → STT → `decide()`；
  本專案是 SIP 客戶端，不負責決策邏輯。
- 開發階段只跑本機 `127.0.0.1`；公網部署是「全部完成並確認後」的獨立後續階段。

## 開發

```bash
uv sync
uv run python -m pytest -q
```

## 設定

在本機建立 `.env`（權限 600、不入版控、不加 `export`），只放下列鍵；
可參考 `.env.example`（僅鍵名，無secret）：

- `WEB_VOICE_SIP_URI`
- `WEB_VOICE_SIP_PASSWORD`
- `WEB_VOICE_WSS_URL`
- `WEB_VOICE_DESTINATION`
- `WEB_VOICE_BIND`（預設 `127.0.0.1:8765`）
- `WEB_VOICE_STUN_URL`（選填）

啟動：

```bash
uv run --env-file .env python -m web_voice.server
```

> 單純 `uv run python -m web_voice.server` 不會自動載入 `.env`（實測）。
