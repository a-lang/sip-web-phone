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
| 存在 | 兩鍵 | `0 input`／`2 buttons`／`1 audio`；單一通話卡＋單一 dock，動態 H1、目的地「已設定」、通話計時、開始／掛斷＋靜音；憑證來自 `config.js` |
| 不存在 | 完整撥盤 | `5 input`／`16 buttons`／`5 label`／`1 details`；撥盤＋退格＋清除、SIP URI／密碼／WSS／目的 URI（自備 SIP 帳密） |

- 模式 B 的撥盤與退格在游標位置插入／刪除，選取時取代選取。目的地接受完整 SIP URI（原樣使用），
  或 0–9 組成（可有開頭 `+`）的裸號碼；裸號碼會以 SIP 帳號 URI 的 host（含 port）補成
  `sip:<號碼>@<host>`，例如 `sip:alice@pbx.example.com` 加 `710` → `sip:710@pbx.example.com`。
  不猜 WSS host、不新增目的 domain 欄位，其他格式顯示 `invalidDestination`。
- 兩模式共用同一組狀態、計時與靜音控制：`role="timer"` 從接通起算，靜音以 `aria-pressed` 表達。
- Active call dock：desktop 模式 B 是 sticky 頂欄，模式 A 在卡片下方；≤900px 兩模式都改成 fixed 底部，
  顯示狀態、目的地摘要、計時、掛斷與靜音，並以 `visualViewport` 避開軟鍵盤。
- 非安全來源（LAN `http://`）載入即擋下：primary disabled、顯示原因，不建立 UA、不要求麥克風。
- UI 驗收與 52 張截圖矩陣見 [`docs/web-phone.md`](docs/web-phone.md) §6.7～§6.9；
  六通實機語音（AC-13）複測與獨立驗收 PASS。`welcome.wav` 開場語為已知問題，見下節。

## 已知問題

- **Chrome／Edge 聽不到 PBX 開場語 `welcome.wav`**：Chrome／Edge 身為 ICE controlling 端，在 candidate-pair 已可用後仍等約 3 秒才提名（Firefox 約 63ms），因此錯過 `Answer()` 後立即播放的約 3 秒開場語；後段語音正常。這是瀏覽器端提名延遲，與 PBX 設定及受話號碼無關，**未修復**，不影響通話本身，也不影響 AC-13。詳見 [`docs/web-phone.md`](docs/web-phone.md) §8.1。

## 部署注意

- 公網 web root **不得放 `config.js`**；公網固定為完整撥盤模式（使用者自備帳密）。
- 內網以 `http://LAN IP` 開啟時非安全上下文，`getUserMedia` 被拒、無法通話；
  可通話範圍限 `127.0.0.1` 本機（或 HTTPS 來源）。
