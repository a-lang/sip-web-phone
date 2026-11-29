# Web SIP Phone 使用與部署說明

> 狀態日期：2026-11-29。本文件描述**目前 repo 的實際行為**，並明確標示哪些工作尚未執行。
> 介面實作以現行 `app.js`／`style.css` 為準；變更記錄見 [`CHANGELOG.md`](../CHANGELOG.md)。

## 1. 定位與現況

本專案是 **Web SIP Phone**：純靜態前端，瀏覽器內以 vendored JsSIP 3.13.9（MIT，不依賴 CDN）
直連 SIP over WSS。

- 沒有 Python runtime server、沒有 build 步驟、沒有 `/api/config`。
- `web_voice/static/` 就是完整產物，任何靜態檔伺服器（stdlib `http.server`、nginx）都能 serve。
- 設定只有一個來源：人工建立的 `web_voice/static/config.js`（gitignored），於 runtime 讀取
  `window.WEB_PHONE_CONFIG`。

### 目前狀態（誠實版）

| 項目 | 狀態 |
|---|---|
| PoC G0–G3（48 passed） | 全綠，但那是**舊 Python 架構**的證據；`config.py`／`server.py`／舊測試已移除 |
| 步驟 1：清除 Python runtime、pytest、`uv.lock`、`pyproject.toml`、`.env.example` | 已完成 |
| UI 設計文件 | `DESIGN.md` 已移除；現行介面以程式碼與本文件為準 |
| 步驟 3：前端雙模式（runtime 偵測、動態渲染） | 已完成 |
| 步驟 4：本機／外網部署 | **只有本機可跑**；外網 VPS＋nginx＋Cloudflare **尚未實際部署** |
| 步驟 6：三瀏覽器各 1 通＋PBX 全鏈重驗 | **Chrome 的 echo 對照與 PBX 全鏈（route→710）已完成並有 JSONL 足跡；Edge／Firefox 的語音通話尚未執行；三瀏覽器渲染驗收已完成** |

因此：**新架構的本機語音流程已驗證，但外網尚未上線；Edge／Firefox 語音通話未做。**
不要用 PoC 的舊結論宣稱外網或三瀏覽器語音已通過端到端驗收；證據邊界見 §6.5。

## 2. 兩種模式

模式由 `window.WEB_PHONE_CONFIG` 的形狀決定，於 `app.js` 載入時判定，**沒有 build 步驟**。
`index.html` 只留最小 shell；模式專屬 DOM 全部由 `app.js` 動態產生。

| 條件 | 模式 | 行為 |
|---|---|---|
| `config.js` 存在且必填欄位完整 | **A：兩鍵** | `0 input`／`2 buttons`（開始撥打／掛斷＋靜音）；憑證來自 `config.js` |
| `config.js` 不存在或欄位不全 | **B：完整** | 撥盤、號碼輸入、SIP URI／密碼／WSS／目的 URI／STUN；使用者自備任意 SIP 帳密 |

### 2.1 判定細節

- 必填四鍵：`sipUri`、`password`、`wssUrl`、`destination`，皆須為非空字串；`stunUrl` 可省略或為字串。
- `config.js` 只是**賦值**，不執行其他邏輯；`index.html` 無條件載入 `/config.js`，不存在時該 script 404，
  `window.WEB_PHONE_CONFIG` 為 `undefined`，落入模式 B。
- 直接複製 `config.js.example` 而未填值，會因必填欄位為空而落入模式 B。

### 2.2 模式 A（僅本機／內網）

- 主按鈕是同一個 `<button>`：待命時「開始撥打」，註冊中／撥號中／通話中為「掛斷」；第二個按鈕是「靜音」。
- 顯示粗粒度狀態詞（待命／註冊中／撥號中／通話中／靜音中／已結束／失敗），不顯示號碼、SIP URI、帳號或伺服器位址。
- 遠端音訊由一個無 `controls` 的 `<audio>` 承載，不計為控制項。
- 使用單一通話卡與本地暖色聲波背景；背景不承接點擊或焦點，`prefers-reduced-motion` 下保持靜態。
- 靜音按鈕常駐可見，未連通時 disabled；通話中可切換「靜音／取消靜音」並以 `aria-pressed` 表達狀態。
- 憑證只存在 closure 內；建立任何 JsSIP 物件前先呼叫 `JsSIP.debug.disable()`。

### 2.3 模式 B（公網固定此模式）

- 「目的 URI／號碼」與撥盤優先顯示；SIP URI、密碼、WSS URL、STUN URL 收進「連線設定」`<details>`。
- Desktop 預設展開連線設定；mobile 預設收合。缺必填欄位時會自動展開、標記並聚焦第一個無效欄位。
- 單一組數字鍵寫入「目的 URI／號碼」欄；「清除」只清空該欄，不動其他欄位。
- 撥號中／通話中會鎖住所有欄位與撥盤鍵；缺必填欄位時顯示提示，不發送任何 SIP 訊息。
- 主要操作旁常駐顯示「靜音」按鈕：待命、註冊中、撥號中為 disabled，通話中可切換「靜音／取消靜音」並以 `aria-pressed` 表達狀態。
- 使用與模式 A 相同的本地聲波背景，但提高遮罩強度；表單面板保持高對比。
- Mobile 的主要操作固定於底部，頁尾保留足夠空間，避免遮住最後一個欄位。
- 使用者輸入的帳密不寫入 localStorage、URL、console 或日誌，重新載入即消失。

### 2.4 `config.js` 欄位

形狀見 [`web_voice/static/config.js.example`](../web_voice/static/config.js.example)。

| 欄位 | 必填 | 說明 |
|---|---|---|
| `sipUri` | 是 | 例如 `sip:user@example.org` |
| `password` | 是 | SIP 密碼，人工填入，不入版控 |
| `wssUrl` | 是 | 例如 `wss://sip.example.org:8081` |
| `destination` | 是 | 目的 URI，例如 `sip:echo@example.org` |
| `stunUrl` | 否 | 例如 `stun:stun.example.org:3478`；有值時作為 `iceServers` |

> 上表全部是假值範例。文件中不得出現真實帳號、密碼、號碼或姓名。

## 3. 本機／內網使用

```bash
cd web_voice/static
python3 -m http.server 8765
```

開啟 <http://127.0.0.1:8765/>。這只是 stdlib 靜態檔伺服器，不是應用 server；port 可自訂。

- `index.html` 使用絕對路徑（`/style.css`、`/app.js`、`/vendor/jssip.min.js`），所以 **web root 必須是
  `web_voice/static/` 本身**；掛在子路徑（例如 `/phone/`）會找不到資源。
- 麥克風權限在按下「開始撥打」時才請求，載入頁面時不請求。

### 3.1 `config.js` 的建立與邊界

```bash
cp web_voice/static/config.js.example web_voice/static/config.js
```

之後以人工填入實際值。`config.js` 已列於 `.gitignore`：

- **不得入版控、不得貼進文件、不得出現在 console／日誌／截圖。**
- 需要分享或排查時，一律用假值重現，不要附上真實檔案。
- `python3 -m http.server` 預設綁 `0.0.0.0`，同網段的人都能讀到 `config.js`；若只要本機可用，
  加上 `--bind 127.0.0.1`。這屬已接受的暴露水位（見 §7）。

### 3.2 內網 LAN IP 的限制

以 `http://192.168.x.x:8765/` 開啟時：

- 非安全上下文（secure context），瀏覽器拒絕 `getUserMedia`，**無法通話**。
- 頁面仍可載入，模式判定與表單可正常顯示，僅供非通話檢視。
- 可通話的來源只有 `127.0.0.1`／`localhost`（安全上下文）或 HTTPS 來源。
- 本計畫**不提供**為此加 HTTPS／SSH tunnel 的解法；這是瀏覽器安全模型的硬限制，無法用程式繞過。

## 4. 外網部署架構（部署目標，尚未實際部署）

```
瀏覽器 ──HTTPS──> Cloudflare CDN（TLS 終止，無 Access）
                     └─> 外網 VPS：Nginx UI 管理的 nginx
                           └─> web_voice/static/（不含 config.js）
```

- 前後端同源，`app.js` 的路徑不用改；nginx 只 serve 靜態檔，沒有反向代理到應用程式。
- **公網 web root 不得放 `config.js`**，因此公網固定為模式 B（完整撥盤、使用者自備帳密）。
  這是最重要的一條部署不變量：避免任何人取得預埋憑證後直達 PBX。
- Cloudflare 只做 CDN 與 HTTPS 終止，**不加 Access／驗證**。接受「能打開頁面的人就能拿到頁面上的資訊」
  的水位；因為沒有 `config.js`，頁面上沒有預埋 SIP 憑證可拿。
- 瀏覽器的 SIP／媒體流量不經 Cloudflare 或 origin：WSS 直連 SIP 伺服器（iptel），
  Cloudflare 只負責頁面本身。
- 靜態檔（`app.js`／`style.css`）更新後要清 Cloudflare cache，否則使用者仍會拿到舊版。
  `config.js` 不在公網，因此沒有憑證被 CDN 快取的風險。

### 4.1 尚未執行的部署工作

以下都屬於**計畫中的部署目標，尚未執行**：

1. 在外網 VPS 以 Nginx UI 建立站台，root 指向 `web_voice/static/`。
2. 設定 DNS 與 Cloudflare 代理、確認 HTTPS 憑證鏈正常。
3. 上傳靜態檔時**排除** `config.js`，並在伺服器上以 `curl` 確認該路徑為 404。
4. 以真實瀏覽器確認公網頁面落入模式 B、資源無 404（`favicon.ico` 除外）。
5. 建立靜態檔更新後的 cache 清除流程。

在這些步驟完成並留下證據前，不得宣稱外網已可用。

## 5. 兩帳號路由與全鏈

沿用 PoC 已觀察到的路由事實（SIP 路徑層面）；新前端已在 Chrome 重跑全鏈（§6.5），Edge／Firefox 尚未。

| 角色 | 帳號 | 說明 |
|---|---|---|
| 瀏覽器 | iptel 帳號 A | JsSIP 以 WSS 註冊 iptel |
| PBX | iptel 帳號 B（trunk） | B 的憑證只留在 PBX，**不進本 repo** |

通話路徑：

```
瀏覽器（帳號 A）──INVITE sip:B@iptel.org──> iptel
   └─> FreePBX B（trunk 註冊）──> [dbn-main]
         └─> 既有 AGI ─> STT ─> decide()
               └─> 播音／轉分機 ─> 語音回瀏覽器
```

- 目的 URI 指向 `sip:B@iptel.org`，由 iptel 路由進 FreePBX 的 `[dbn-main]` context。
- 本專案是 SIP 客戶端，**不碰** `dialname/`、AGI、dialplan、`core.py`；決策邏輯不在這裡。

### 5.1 「SIP 通」不等於「`decide()` 跑過」

聽到聲音、或 SIP 回 200 OK，只證明媒體協商成功，**不證明**語音流程被觸發。
要查 PBX 的 `out/calls/YYYYMMDD.jsonl`，確認該通有 AGI／`decide()` 的足跡
（例如姓名→分機的路由結果）。沒有 JSONL 足跡，就只能說「SIP 通了」，不能說全鏈成功。

## 6. 查核方式

### 6.1 DOM 契約（模式 A）

必須用**真實瀏覽器執行 JS 後**查核，例如在 DevTools console：

```js
document.querySelectorAll("input").length;   // 模式 A 應為 0
document.querySelectorAll("button").length;  // 模式 A 應為 2
```

- 不得用靜態 HTML 解析：`index.html` 只是 shell，任何模式在靜態檔裡都是 0 個 input、0 個 button，
  會得到假綠。
- 模式 B 沒有 `0 input／2 buttons` 契約，不得反向套用。

### 6.2 渲染

- Firefox、Edge、Chrome 各做一次完整渲染驗收，**模式 A 與模式 B 都要做**。
- 逐行比對對齊、換行、留白、遮擋與中英混排（用 DevTools 的 Rendered Font 確認中文字型 fallback）。
- 差異要說明並修正後重跑，不以 CSS 宣告值或程式計算值判定。

### 6.3 語音與全鏈

- 真人聽測 ＋ SIP 狀態碼（註冊 200、INVITE 的 100／180／200、BYE）＋ PBX `out/calls/*.jsonl` 足跡。
- 三者缺一，不能宣稱通話驗收完成。

### 6.4 已知的無害現象

- `favicon.ico` 404：頁面沒有 favicon，屬預期。
- 沒有 `config.js` 時該 script 404，瀏覽器 console 會有一筆載入失敗，之後正常落入模式 B。

### 6.5 已完成驗證紀錄（2026-11-28，UI 改版前）

以下每一列都是當日實際執行過的驗收，不是推論。其中氣泡、欄位順序與畫面描述屬於改版前版本；
目前 UI 的驗收結果見 §6.7，語音與全鏈邊界仍沿用本節。

| 驗收 | 執行環境 | 觀察與證據 | 邊界 |
|---|---|---|---|
| 模式 A DOM | Chrome（browse 擴充）、Edge（Playwright `msedge`）、Firefox（Playwright `firefox` 156） | `0 input`／`2 buttons`／`4` 個 `aria-hidden` 氣泡，三瀏覽器一致 | 僅 DOM 與渲染，不含語音 |
| 模式 B DOM | 同上（三瀏覽器） | `5 input`／`14 buttons`／`5 label`，三瀏覽器一致 | 同上 |
| 渲染比對 | 同上（三瀏覽器，各模式截圖逐頁比對） | 按鈕、狀態詞、氣泡、表單標與撥盤的對齊／換行／留白一致，無遮擋 | 截圖為人工逐頁目視比對 |
| echo 對照 | Chrome，目的 `sip:echo@iptel.org` | 按「開始撥打」→「註冊中」→「通話中」（約 2.6 秒），使用者確認**聽到回音**；靜音→「靜音中」、取消靜音→「通話中」、掛斷→「待命」 | 只證明媒體雙向可通，不含 PBX |
| PBX 全鏈 | Chrome，目的指向 PBX 的 iptel identity | 接通後說出測試聯絡人姓名；PBX `out/calls/20261128.jsonl` 有該通的 STT 文字與單一候選（`candidates = [{score:1.0}]`）、`decision = {action:"route", target:"710", reason:"direct:confident", speech:["transferring"]}`；使用者確認**聽到轉接播音** | 姓名與 pid 略去（§2.4）；證據在 PBX 主機，不在本 repo |
| 決策非命中案例 | Chrome，同一全鏈 | 兩通 STT 正常但姓名不在生效名冊（userman「Test Directory」13 人），`decide()` 分別回 `fallback / alias-not-found` 與 `no-candidate-giveup` | 屬預期行為，非失敗 |

PBX 全鏈證明的是：瀏覽器 REGISTER → INVITE → iptel → FreePBX `[dbn-main]` → AGI → STT →
`decide()` → 轉分機 710，新純靜態前端在 Chrome 上整條鏈通過。

未完成、不得寫成已完成的部分：Firefox 的開場語已由使用者手動確認（新舊版皆有，§6.6），
但 Edge／Firefox 語音通話的正式紀錄（含 JSONL 足跡）仍缺；外網部署（§4.1）仍未執行。

### 6.6 開場語時序（`welcome.wav`）

- PBX `/var/log/asterisk/full` 證實 `Answer()` 之後立刻 `Playback(welcome)`，約 3 秒；檔案存在。
- **Firefox**：新舊兩版都聽得到 welcome。使用者於 2026-11-28 以 HEAD 的 `app.js`＋`index.html`
  與目前版本做 A/B 對照，手動確認兩版皆有開場語。
- **Chrome**：新舊兩版都錯過 welcome，但後段語音（`retry.wav`、轉接播音）正常。這是瀏覽器對
  WebRTC remote track／autoplay 的處理差異，不是本次前端修改造成的回歸。
- 曾嘗試讓前端提前接 remote track，實測無效，已還原（`app.js` 回到修改前）；PBX dialplan 未改動。

此問題列入 §8.1 待解決事項。

### 6.7 UI 改版驗收（2026-11-29）

本次僅改 view layer、視覺資產與文件；REGISTER／INVITE／teardown 與憑證模型未變。使用者已完成實撥測試並回報通話正常；未記錄瀏覽器、SIP 狀態碼或 PBX JSONL，故不宣稱三瀏覽器語音或全鏈已完成。

| 驗收 | 環境 | 結果 |
|---|---|---|
| 模式 A DOM | Chrome／Edge／Firefox | `0 input`／`2 buttons`；靜音常駐且 disabled；無水平溢出 |
| 模式 B DOM | Chrome／Edge／Firefox | `5 input`／`15 buttons`／`5 label`；無水平溢出 |
| 響應式 | 三瀏覽器 × 320／390／768／1440px | 背景圖載入；mobile 設定收合、CTA fixed；desktop 設定展開、CTA static |
| 表單復原 | Chrome mobile | 缺少 SIP 設定或目的 URI 時自動展開設定、聚焦欄位並標記 `aria-invalid` |
| 撥盤 | Chrome mobile | 數字鍵寫入目的欄；清除只清空目的欄，不清除其他設定 |
| 鍵盤與動效 | Chrome／Firefox | `<summary>` 可用 Enter 切換；reduced-motion 下音條動畫停止 |
| 頁尾遮擋 | Chrome mobile | 捲至頁尾時最後一個設定說明位於固定 CTA 上方 |
| 模式 B 靜音 | Chrome（模擬 JsSIP 狀態） | idle disabled → 通話中啟用 → 靜音中／`aria-pressed=true` → 取消靜音 → 掛斷後重置 |
| 實撥 | 使用者實測 | 回報實際通話正常；瀏覽器、SIP 狀態碼與 PBX 明細未記錄 |

## 7. 安全與憑證邊界

- 不在 repo、文件、console、localStorage、URL 或日誌中放真實憑證；`config.js` 已 gitignored。
- 公網不提供預埋憑證：web root 沒有 `config.js`，公網固定模式 B。
- 本機／內網接受「能取得 `config.js` 的人就能拿到其中憑證」的水位；降低風險的方式是
  低權限測試帳號、不接 PSTN、定期人工輪替。
- 憑證只存在 `app.js` 的 closure 與 JsSIP 內部；JsSIP 的 debug 會列印設定，因此建立任何 JsSIP 物件前
  先整組關閉。
- 不做方案 B（server 端 secret＋驗證）、不加 Cloudflare Access／Zero Trust。

### 不在範圍

方案 B、Cloudflare Access、Python runtime server、`/api/config`、build script 自動生成 `config.js`、
公網兩鍵模式（外網 web root 放 `config.js`）、LAN IP 純 HTTP 通話（以及為此加 HTTPS／SSH tunnel）、
TURN、修改 `dialname/`／AGI／dialplan／`core.py`。

## 8. 待解決事項與後續優化

### 8.1 待解決：Chrome 聽不到開場語 `welcome.wav`

- 現象：Chrome 上新舊兩版前端都錯過 PBX 在 `Answer()` 後立刻播放的約 3 秒 welcome；後段語音（`retry.wav`、轉接播音）正常。Firefox 上新舊兩版都聽得到。
- 已排除：不是本次前端修改造成的回歸（A/B 對照新舊版在 Chrome 行為一致）；不是 PBX 沒播（`/var/log/asterisk/full` 有 `Playback(welcome)` 紀錄）。
- 已試過但無效：讓前端在 remote track 事件一到就接上音訊並播放；已還原，`app.js` 回到修改前版本。
- 尚未授權／尚未執行：在 PBX dialplan 的 `Answer()` 與 `Playback(welcome)` 之間加短延遲（例如 `Wait(1)`）。這會動到 PBX dialplan，需另行取得授權。
- 狀態：**待解決**，不視為已修復。

### 8.2 兩模式 UI 渲染

- 模式 A 已改為單一通話卡；模式 B 已改為撥號優先、連線設定收合，兩模式共用本地暖色聲波背景。
- 三瀏覽器的 DOM 契約與 320／390／768／1440px 響應式檢查已完成，結果見 §6.7。
- 使用者已回報本次 UI 實撥正常；Edge／Firefox 正式語音紀錄與 Chrome 開場語問題仍分開追蹤。
