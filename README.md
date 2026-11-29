# sip-web-phone

Web SIP Phone：純靜態瀏覽器 SIP 話機。前端用 vendored JsSIP 3.13.9（MIT，不依賴 CDN）
直連 SIP over WSS；沒有後端、沒有 build 步驟，靜態檔直接 serve 即可。

## 現況

自 `dial-by-name` 拆出的獨立專案（2026-11-28）。PoC（G0–G3）全綠。
架構為「純靜態前端＋人工 `config.js`」雙模式；無後端、無 build 步驟。
完整的使用、部署與驗收說明見 [`docs/web-phone.md`](docs/web-phone.md)。

## 相依邊界

- 程式碼不 import `dialname`，不碰 AGI／dialplan／`core.py`。
- 執行期目的 URI 指向既有 FreePBX `[dbn-main]` → AGI → STT → `decide()`；
  本專案是 SIP 客戶端，不負責決策邏輯。

## 本機執行

```bash
cd web_voice/static
python3 -m http.server 8765
```

開啟 <http://127.0.0.1:8765/>。這只是 stdlib 靜態檔伺服器，不是應用 server。

## 設定

複製範本後填入 SIP 帳密：

```bash
cp web_voice/static/config.js.example web_voice/static/config.js
```

`config.js` 由人工建立、已列入 `.gitignore`，**不入版控**。範本欄位：
`sipUri`、`password`、`wssUrl`、`destination`、`stunUrl`（選填）。

## 雙模式

| `config.js` | 模式 | 畫面 |
|---|---|---|
| 存在 | 兩鍵 | 0 input／2 buttons（開始／掛斷＋靜音），憑證來自 `config.js` |
| 不存在 | 完整撥盤 | 撥盤、號碼輸入、SIP URI／密碼／WSS／目的 URI（自備 SIP 帳密） |

## 部署注意

- 公網 web root **不得放 `config.js`**；公網固定為完整撥盤模式（使用者自備帳密）。
- 內網以 `http://LAN IP` 開啟時非安全上下文，`getUserMedia` 被拒、無法通話；
  可通話範圍限 `127.0.0.1` 本機（或 HTTPS 來源）。
