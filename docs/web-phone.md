# Web SIP Phone 使用與部署說明

> 狀態日期：2026-12-01（UI 驗收段落為 2026-11-29 的結果）。本文件描述**目前 repo 的實際行為**，並明確標示哪些工作尚未執行。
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
| 步驟 6：三瀏覽器各 1 通＋PBX 全鏈重驗（歷史） | **2026-11-28 的歷史紀錄**：Chrome 的 echo 對照與 PBX 全鏈（route→710）已完成並有 JSONL 足跡；當時 Edge／Firefox 語音通話未執行。此列**不是本輪 AC-13 的必要條件**。 |
| UI 改善 P0／P1／P2（狀態、控制、a11y、截圖矩陣） | P0／P1／P2-1 已通過獨立驗收；P2-2 完成 52 張截圖矩陣與文件；**六通實機語音（AC-13）複測與獨立驗收 PASS；welcome.wav 開場語為 Chrome 端 controlling nomination 延遲，未修復、列為已知限制** |

因此：**新架構的本機語音流程已驗證，但外網尚未上線；三瀏覽器六通 live 複測與獨立驗收已全 PASS。**
不要用 PoC 的舊結論宣稱外網或三瀏覽器語音已通過端到端驗收；證據邊界見 §6.5 與 §6.7。
UI 截圖與跨瀏覽器渲染只證明畫面與 DOM，不證明任何一通真實語音。

## 2. 兩種模式

模式由 `window.WEB_PHONE_CONFIG` 的形狀決定，於 `app.js` 載入時判定，**沒有 build 步驟**。
`index.html` 只留最小 shell；模式專屬 DOM 全部由 `app.js` 動態產生。

| 條件 | 模式 | 行為 |
|---|---|---|
| `config.js` 存在且必填欄位完整 | **A：兩鍵** | `0 input`／`2 buttons`／`1 audio`；單一 dock、動態 H1、通話計時；憑證來自 `config.js` |
| `config.js` 不存在或欄位不全 | **B：完整** | 撥盤、號碼輸入、SIP URI／密碼／WSS／目的 URI／STUN；使用者自備任意 SIP 帳密 |

### 2.1 判定細節

- 必填四鍵：`sipUri`、`password`、`wssUrl`、`destination`，皆須為非空字串；`stunUrl` 可省略或為字串。
- `config.js` 只是**賦值**，不執行其他邏輯；`index.html` 無條件載入 `/config.js`，不存在時該 script 404，
  `window.WEB_PHONE_CONFIG` 為 `undefined`，落入模式 B。
- 直接複製 `config.js.example` 而未填值，會因必填欄位為空而落入模式 B。

### 2.2 模式 A（僅本機／內網）

- DOM 契約：`0 input`／`2 buttons`／`1 audio`；audio 無 `controls`，不計為控制項。
- 單一通話卡（desktop 最寬 560px）＋**單一 dock**；dock 內含狀態、目的地摘要、計時、主按鈕與靜音，
  只有這一組 DOM，不會為了 sticky 複製按鈕。desktop dock 在卡片下方（static）；
  ≤900px 改為 fixed 底部，左右 16px、bottom 12px 並保留 safe-area。
- H1 隨 phase 改變：待命「準備通話」、註冊「正在註冊」、撥號「正在撥打」、通話「通話中」、
  結束「通話已結束」、失敗「通話失敗」。
- 目的地只顯示「目的地已設定」，不顯示號碼、SIP URI、帳號或伺服器位址。
- 通話計時是 `role="timer"`、`aria-live="off"`；`confirmed` 後從 `00:00` 起算，muted 期間持續，
  teardown／retry 歸零，idle 顯示 `--:--`。
- 主按鈕是同一個 `<button>`：待命時「開始撥打」，註冊中／撥號中／通話中為「掛斷」。
- 靜音按鈕常駐可見，未通話時 disabled；通話中可切換「靜音／取消靜音」並以 `aria-pressed` 表達狀態。
- 非安全來源（例如 LAN `http://`）載入即 preflight：primary disabled、顯示 `insecureContext` 錯誤，
  不建立 UA、不呼叫 `getUserMedia`；這個檢查在 `start()` 內也再擋一次。
- 使用本地暖色聲波背景；背景不承接點擊或焦點，`prefers-reduced-motion` 下保持靜態。
- 憑證只存在 closure 內；建立任何 JsSIP 物件前先呼叫 `JsSIP.debug.disable()`。

### 2.3 模式 B（公網固定此模式）

- DOM 契約：`5 input`／`16 buttons`／`5 label`／`1 details`／`1 audio`。
  buttons = 12 個撥盤鍵＋退格＋清除＋primary＋mute；所有 `label[for]` 都指向存在的 input。
- 「目的 URI／號碼」與撥盤優先顯示；SIP URI、密碼、WSS URL、STUN URL 收進「連線設定」`<details>`。
- Desktop（≥901px）預設展開連線設定；mobile 預設收合。缺必填欄位時會自動展開、標記並聚焦第一個無效欄位。
- 撥盤與**退格**都只編輯目的欄，且以 `setRangeText` 在目前游標插入；有選取時取代選取。
  退格刪除游標前一字元，游標在開頭或空值時不動作；「清除」只清空該欄，不動其他 4 個設定欄。
- 目的地接受完整 SIP URI（`sip:`／`sips:`，原樣送去 INVITE），或 0–9 組成、可有開頭 `+` 的裸號碼。
  裸號碼以 SIP 帳號 URI 的 `@` 後 host（含 port）補成 `sip:<號碼>@<host>`：例如帳號
  `sip:alice@pbx.example.com` 加 `710` → `sip:710@pbx.example.com`；帳號含 port
  `sip:alice@pbx.example.com:5061` 加 `710` → `sip:710@pbx.example.com:5061`。補寫一律使用 `sip:` scheme，
  **不猜 WSS host、不新增目的 domain 欄位**；其他格式（缺 scheme、空白、符號、display name 等）為 `invalidDestination`。
- Submit 前依序驗證必填欄位、SIP URI（`sip:`／`sips:`＋非空帳號與主機、無空白）、WSS URL（`wss://`＋hostname），
  最後解析目的地；失敗時聚焦對應欄位並以 `aria-invalid`＋`aria-describedby` 說明原因與下一步。
  目的地欄保留使用者原輸入，只有送往 `UA.call()` 的值是補寫後的 SIP URI。
- Dock 是單一 active call bar：desktop `position: sticky; top: 16px`（workspace 最寬 1080px），
  mobile 改為 fixed 底部；通話中 dock 顯示狀態、目的摘要、計時、掛斷與靜音。
- 目的摘要只鏡射目的欄 trim 後的值；dock 不顯示密碼、WSS URL 或 SIP URI。
- `visualViewport` 的 resize／scroll 會換算軟鍵盤 offset（`--dock-keyboard-offset`），
  把 fixed dock 抬到鍵盤上方並將聚焦欄位捲到 dock 之上；不支援時退回 CSS safe-area。
- 撥號中／通話中會鎖住 5 個欄位、12 個撥盤鍵、退格與清除（共 19 個控制項）；mute 與 primary 仍可用。
- 使用與模式 A 相同的本地聲波背景，但提高遮罩強度；表單面板保持高對比。
- 使用者輸入的帳密不寫入 localStorage、URL、console 或日誌，重新載入即消失。

### 2.4 `config.js` 欄位

形狀見 [`web_voice/static/config.js.example`](../web_voice/static/config.js.example)。

| 欄位 | 必填 | 說明 |
|---|---|---|
| `sipUri` | 是 | 例如 `sip:user@example.org` |
| `password` | 是 | SIP 密碼，人工填入，不入版控 |
| `wssUrl` | 是 | 例如 `wss://sip.example.org:8081` |
| `destination` | 是 | 目的 URI，例如 `sip:echo@example.org`；模式 A 直接使用，不經模式 B 的裸號碼補寫 |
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
- 頁面仍可載入；A／B 載入即 preflight：primary disabled、顯示 `insecureContext` 錯誤，
  且不建立 UA、不呼叫 `getUserMedia`，僅供非通話檢視。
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
（例如姓名→分機的路由結果）。沒有 JSONL 足跡，只能說「SIP 通了」，不能說全鏈成功。

本節與 §6.5 的 PBX 全鏈／JSONL 是 2026-11-28 的**歷史證據**，只證明當時 Chrome 的完整路徑；
**不是本輪 AC-13 的必要條件**。現行 AC-13 只要求 §6.3 的六通 live 簡化清單，
不要求 JSONL、通話耗時或 PBX 全鏈。

## 6. 查核方式

### 6.1 DOM 契約

必須用**真實瀏覽器執行 JS 後**查核，例如在 DevTools console：

```js
document.querySelectorAll("input").length;   // 模式 A 應為 0；模式 B 應為 5
document.querySelectorAll("button").length;  // 模式 A 應為 2；模式 B 應為 16
```

- 模式 A：`0 input`／`2 buttons`／`1 audio`（無 `controls`），且 `.call-dock` 恰好 1 個。
- 模式 B：`5 input`／`16 buttons`／`5 label`／`1 details`／`1 audio`；全頁 16 個 button 中，
  dock 只佔 primary 與 mute 兩個，其餘是 12 個撥盤鍵＋退格＋清除。
- 不得用靜態 HTML 解析：`index.html` 只是 shell，任何模式在靜態檔裡都是 0 個 input、0 個 button，
  會得到假綠。
- 模式 B 不得套用 `0 input／2 buttons`；P0 中期曾為 15 buttons，加入退格後最終契約是 16。

### 6.2 渲染

- Chrome（Chromium 149.0.7827.55）、Edge（158.0.4370.45）、Firefox（151.0）各做一次完整渲染驗收，
  **模式 A 與模式 B 都要做**；結果見 §6.7。
- 逐行比對對齊、換行、留白、遮擋與中英混排；320／390／768／1440px 都要確認
  `documentElement.scrollWidth === clientWidth`，且 dock 左右界在 viewport 內。
- 差異要說明並修正後重跑，不以 CSS 宣告值或程式計算值判定。
- 截圖矩陣（canonical Chrome 28 張＋Edge／Firefox 各 12 張，共 52 張）與 manifest：
  [`../.plan/screenshots/acceptance/final/manifest.tsv`](../.plan/screenshots/acceptance/final/manifest.tsv)。

### 6.3 語音回歸（現行 AC-13）

- 現行 AC-13 只有六通 live（Chrome／Edge／Firefox × A／B），每通只記錄成功／失敗與功能結果：
  REGISTER、INVITE、雙向語音、靜音／取消靜音、BYE／UI 歸位、本通判定。
- **不要求**狀態碼、通話耗時、PBX JSONL 或 PBX 全鏈；§5.1／§6.5 的 JSONL 是歷史證據，不是本輪 gate。
- 雙向語音必須依實際聽測判定；mock 截圖或口述「正常」不能代替判定。
- Chrome A／Edge A 的雙向語音以排除 `welcome.wav` 開場語判定；開場語本身的 Phase 3 調查見 §8.1（已知限制，未修復）。
- 表格：[`../.plan/acceptance/real-call-checklist.md`](../.plan/acceptance/real-call-checklist.md)。
  2026-11-30 六通複測全 PASS，並由未參與實作的獨立 agent 依 checklist 驗收 PASS（非 agent 實撥）。

### 6.4 已知的無害現象

- `favicon.ico` 404：頁面沒有 favicon，屬預期。
- 沒有 `config.js` 時該 script 404，瀏覽器 console 會有一筆載入失敗，之後正常落入模式 B。

### 6.5 已完成驗證紀錄（2026-11-28，UI 改版前；歷史，非本輪 AC-13 必要條件）

以下每一列都是當日實際執行過的驗收，不是推論。其中氣泡、欄位順序與畫面描述屬於改版前版本；
目前 UI 的驗收結果見 §6.7。本節的 PBX 全鏈與 JSONL 證據只作歷史事實保留，
**不是本輪 AC-13 的必要條件**；現行 AC-13 見 §6.3。

| 驗收 | 執行環境 | 觀察與證據 | 邊界 |
|---|---|---|---|
| 模式 A DOM | Chrome（browse 擴充）、Edge（Playwright `msedge`）、Firefox（Playwright `firefox` 156） | `0 input`／`2 buttons`／`4` 個 `aria-hidden` 氣泡，三瀏覽器一致 | 僅 DOM 與渲染，不含語音 |
| 模式 B DOM | 同上（三瀏覽器） | `5 input`／`14 buttons`／`5 label`，三瀏覽器一致（改版前歷史值；現行契約為 16 buttons） | 同上 |
| 渲染比對 | 同上（三瀏覽器，各模式截圖逐頁比對） | 按鈕、狀態詞、氣泡、表單標與撥盤的對齊／換行／留白一致，無遮擋 | 截圖為人工逐頁目視比對 |
| echo 對照 | Chrome，目的 `sip:echo@iptel.org` | 按「開始撥打」→「註冊中」→「通話中」（約 2.6 秒），使用者確認**聽到回音**；靜音→「靜音中」、取消靜音→「通話中」、掛斷→「待命」 | 只證明媒體雙向可通，不含 PBX |
| PBX 全鏈 | Chrome，目的指向 PBX 的 iptel identity | 接通後說出測試聯絡人姓名；PBX `out/calls/20261128.jsonl` 有該通的 STT 文字與單一候選（`candidates = [{score:1.0}]`）、`decision = {action:"route", target:"710", reason:"direct:confident", speech:["transferring"]}`；使用者確認**聽到轉接播音** | 姓名與 pid 略去（§2.4）；證據在 PBX 主機，不在本 repo |
| 決策非命中案例 | Chrome，同一全鏈 | 兩通 STT 正常但姓名不在生效名冊（userman「Test Directory」13 人），`decide()` 分別回 `fallback / alias-not-found` 與 `no-candidate-giveup` | 屬預期行為，非失敗 |

PBX 全鏈證明的是：瀏覽器 REGISTER → INVITE → iptel → FreePBX `[dbn-main]` → AGI → STT →
`decide()` → 轉分機 710，新純靜態前端在 Chrome 上整條鏈通過。這是 2026-11-28 的歷史結果。

以 2026-11-28 當時的全鏈標準，Edge／Firefox 語音通話的正式紀錄（含 JSONL 足跡）仍缺；
外網部署（§4.1）仍未執行。這些缺口不改變本輪 AC-13 的簡化要求（§6.3 六通 live）。

### 6.6 開場語時序（`welcome.wav`）

- PBX `/var/log/asterisk/full` 證實 `Answer()` 之後立刻 `Playback(welcome)`，約 3 秒；檔案存在。
- **Firefox**：新舊兩版都聽得到 welcome。使用者於 2026-11-28 以 HEAD 的 `app.js`＋`index.html`
  與目前版本做 A/B 對照，手動確認兩版皆有開場語。
- **Chrome**：新舊兩版都錯過 welcome，但後段語音（`retry.wav`、轉接播音）正常。這是瀏覽器對
  WebRTC remote track／autoplay 的處理差異，不是本次前端修改造成的回歸。
- 曾嘗試讓前端提前接 remote track，實測無效，已還原（`app.js` 回到修改前）；PBX dialplan 未改動。

此問題的 Phase 3 調查見 §8.1（已知限制，未修復）。

### 6.7 UI 改版驗收（2026-11-29，P0／P1／P2）

本次只改 view layer、視覺資產與文件；REGISTER／INVITE／teardown 與憑證模型未變。
P0／P1／P2-1 由未參與實作的獨立 session 驗收；P2-2 補齊截圖矩陣與文件。
**以下 inCall／muted／錯誤狀態都是 in-memory JsSIP mock，不是真實語音。**
使用者曾手動實撥並回報正常，但當時未記錄瀏覽器與 SIP 狀態碼；本節 mock 不宣稱三瀏覽器語音或全鏈完成。
2026-11-30 已另執行一輪 AC-13 簡化 checklist，結果見 §6.3。

| 階段 | 範圍 | 環境 | 結果 | 證據邊界 |
|---|---|---|---|---|
| P0-1／P0-2 | call view model、動態 H1／timer、目的地游標編輯與退格、錯誤分類、insecure preflight | Chromium | 通過（獨立驗收） | mock；不含媒體 |
| P0-3-R2 | 錯誤復原、焦點、`aria-describedby`、insecure 下 UA／`getUserMedia` 為 0 | Chromium；LAN HTTP 對照 | 通過 | mock；不含媒體 |
| P1-1 | 模式 A 緊湊卡片 560px、單一 dock、動態 H1、timer | 三瀏覽器 × 320／390／768／1440 | 通過 | 布局與 DOM |
| P1-2 | 模式 B 撥號優先、desktop sticky active call bar、mobile fixed dock、`visualViewport` | 三瀏覽器 × 四寬度＋390×844↔844×390 | 通過 | 布局與 DOM |
| P2-1 | 對比、focus ring、disabled 非顏色線索、鍵盤、reduced-motion、axe、跨瀏覽器 | Chromium 149.0.7827.55／Edge 158.0.4370.45／Firefox 151.0 | 通過：373＋33 checks、0 failures；27 次 axe 0 violations／0 incomplete | mock；不含媒體 |
| P2-2 | 52 張 acceptance 截圖、manifest、real-call checklist、本文件 | Chromium／Edge／Firefox | 截圖與文件完成 | 截圖為 mock／render，不代替語音 |

DOM 與響應式實測：

| 項目 | 結果 |
|---|---|
| 模式 A | `0 input`／`2 button`／`1 audio`（無 `controls`）；`.call-dock` 1；全頁 2 個 button 都是 dock 內同一組 node |
| 模式 B | `5 input`／`16 button`／`5 label`／`1 details`；5 個 `label[for]` 全部解析；dock 內 primary／mute 不複製 |
| 寬度 | 三瀏覽器 × 320／390／768／1440 × A／B：`scrollWidth === clientWidth`，dock 左右界在 viewport 內 |
| 桌面 dock | A static（卡片下方）；B sticky `top: 16px`、workspace 1080px |
| 手機 dock | ≤900px fixed 底部、左右 16px、bottom 12px；橫豎屏切換高度差 ≤1.5px |
| 鍵盤 | B 390 加 320px `visualViewport` offset：dock 抬高 320px，聚焦欄位與 dock 淨空 ≥16px（實測 143.89px） |
| phase／timer | idle `--:--` → registering `00:00` → dialing → inCall `00:01`；muted 期間續走；ended／failed `00:00`；掛斷回 `--:--` |
| stale event | retry 後注入舊 UA／session 事件不覆寫新 phase |
| 編輯（P0-2 當時契約） | 11 個游標／選取／退格／清除／貼上案例全通過；當時目的地只接受完整 SIP URI，8 種無效輸入全被阻擋，值不被改寫。此列為歷史結果，裸號碼規則已由下方 2026-11-30 契約取代 |
| 資源 | 外部字型請求 0、缺失 asset 0、背景為本地 SVG、假聲波元素 0 |

裸號碼契約（2026-11-30 程式變更，另做 mock 獨立驗收）：

- 模式 B 目的地接受完整 SIP URI（原樣），或 0–9（可有開頭 `+`）裸號碼；裸號碼以 SIP 帳號 URI 的 host（含 port）
  補成 `sip:<號碼>@<host>`。不猜 WSS host、不新增 domain 欄位；其他格式為 `invalidDestination`。
- 證據：[`../.plan/acceptance/bare-number-dial.md`](../.plan/acceptance/bare-number-dial.md) 是未參與實作的新 session
  以 Playwright＋假 `config.js`／假 JsSIP 完成的 mock 驗收（三瀏覽器合計 2298 checks、0 failures），
  只證明 `UA.call()` 收到的目的地字串與 UI 行為，不是 AC-13 live 證據。
- 上方 P0-2 的編輯驗收結果與本節 mock 截圖都不證明裸號碼已通真實 SIP／PBX；2026-11-30 六通
  live 複測已全 PASS（含模式 B 裸號碼），並由獨立 agent 依使用者 checklist 驗收 PASS。

截圖矩陣（AC-12）：

- Canonical Chrome 28 張：A／B × 1440×900／390×844 × idle／registering／dialing／inCall／muted／failed，
  外加 B settings-open／settings-closed × desktop／mobile。
- Edge／Firefox critical set 各 12 張：A／B × desktop／mobile × idle／inCall／failed。
- 合計 52 張，全部可開啟且與 manifest 一一對應：
  [`../.plan/screenshots/acceptance/final/manifest.tsv`](../.plan/screenshots/acceptance/final/manifest.tsv)。
- 檔名 token `5a85f57-wt877a7eeb`＝HEAD `5a85f57`＋工作區 CSS diff（sha256 `877a7eeb…`）；
  manifest 的 `sha` 欄標記為 `5a85f57+working-tree`。
- mock 狀態使用 `.invalid` 假值；idle render 保留程式預設 `example.org` placeholder、密碼空白；
  settings-open 使用 `.invalid` 假值且密碼遮罩。registering／dialing／inCall／muted／failed 由 in-memory JsSIP mock 驅動，
  source 欄標為 `mock`；idle／settings 為 `render`。inCall／muted 只是布局截圖，不是媒體證據。

實機語音回歸（AC-13）2026-11-30 六通複測與獨立驗收 **PASS**：
Chrome／Edge／Firefox × A／B 全部通過；Chrome A／Edge A 的雙向語音以排除 `welcome.wav` 開場語判定，
開場語的 Phase 3 調查見 §8.1（已知限制，未修復）。每通只記錄 REGISTER、INVITE、雙向語音、靜音／取消靜音、
BYE／UI 歸位與本通判定（成功／失敗與功能結果），**不要求狀態碼、通話耗時或 PBX JSONL**：
[`../.plan/acceptance/real-call-checklist.md`](../.plan/acceptance/real-call-checklist.md)。
獨立報告：[`../.plan/acceptance/AC-13.md`](../.plan/acceptance/AC-13.md)（依使用者 live checklist 驗收，非 agent 實撥）。

### 6.8 錯誤分類與 aria／focus 契約

錯誤只有一個節點：`#call-error`（`role="alert"`）。欄位錯誤與 runtime 錯誤共用它，但焦點與
`aria-describedby` 的行為不同：

| 錯誤 key | 觸發 | 焦點 | phase |
|---|---|---|---|
| `required` | 5 個必填欄位任一空白 | 第一個缺欄（mobile 先展開 details） | idle |
| `invalidSipUri` | SIP URI 不符 `sip:`／`sips:`＋帳號＋主機 | 該欄 | idle |
| `invalidWssUrl` | WSS 非 `wss://` 或無 hostname | 該欄 | idle |
| `invalidDestination` | 目的地既非完整 SIP URI，也非 0–9（可有開頭 `+`）裸號碼；或裸號碼補寫後仍不符 SIP URI 形狀（空白、符號、display name 等） | 目的欄 | idle |
| `authFailed` | REGISTER 401／403／407 或認證類 cause | primary | failed |
| `registerNetworkFailed` | REGISTER 其他失敗 | primary | failed |
| `destinationFailed` | INVITE 被拒或無法接通 | primary | failed |
| `mediaPermissionDenied` | 麥克風權限被拒 | primary | failed |
| `mediaFailed` | 媒體協商／連線失敗 | primary | failed |
| `libraryMissing` | JsSIP 未載入 | primary | failed |
| `insecureContext` | 非 HTTPS／localhost 或無 `mediaDevices` | 不移動焦點 | idle；primary disabled |

- 欄位錯誤：目標設 `aria-invalid="true"` 與 `aria-describedby="call-error"`，並聚焦該欄。
  使用者修正該欄時清除 invalid 與對應錯誤，不影響其他欄位。
- Runtime 錯誤：primary 取得 `aria-describedby`，焦點移到 primary；「重試」清空錯誤後 phase 回 registering，
  焦點留在 primary。
- 每一類文案都含原因（`：`）與下一步（`請…`），不含憑證、完整 WSS URL、SIP URI 或目的地。
- 狀態列 `role="status"`、`aria-live="polite"`；計時 `role="timer"`、`aria-live="off"`；
  靜音以 `aria-pressed` 表達。狀態切換不搶焦點。
- 全頁只有 1 個 `#call-error`；所有 `aria-describedby` 都解析到存在節點。
- `:focus-visible` 為 3px 實線 `--accent`（offset 3px；`summary` 因 details 裁切內收 −4px）。
- disabled 不只靠顏色：native `disabled`＋`cursor: not-allowed`＋虛線邊框；primary 另用暖灰底。

### 6.9 字型、背景、動效、對比與 axe

- **字型**：只宣告系統堆疊（`Noto Sans TC`→`PingFang TC`→`Microsoft JhengHei`→`system-ui`；
  display 用 `Noto Serif TC`→`Songti TC`→STSong→Georgia）。沒有 `@font-face`、沒有自 host、沒有 CDN；
  三瀏覽器外部字型請求皆為 0。使用者機器若缺 Noto，會落到系統 fallback，不假裝字型已載入。
- **背景**：本地 `web_voice/static/images/voice-background.svg`，HTTP 200；不承接點擊或焦點。
  舊版裝飾氣泡／假聲波已移除，`.visualizer` 元素數為 0。
- **Reduced motion**：`prefers-reduced-motion: reduce` 下 animation／transition duration ≤0.01ms、
  delay 0、`scroll-behavior: auto`；idle 間隔 1 秒截圖 SHA-256 相同；inCall timer 仍更新。
- **對比**（P2-1 實測，半透明面板先做 alpha compositing）：

| 用途 | 前景／背景 | Ratio | 標準 |
|---|---|---|---|
| 一般文字 | `#211f1a` on `#fffdf8`／`#f8f5ec` | 16.19／15.10 | ≥4.5 |
| 次要文字 | `#6f675a` on surface／page | 5.49／5.12 | ≥4.5 |
| placeholder、B idle meta | `#786e5f` on surface／page | 4.93／4.59 | ≥4.5 |
| 小字 accent status | `#a34c30` on card／dock | 5.63／5.64 | ≥4.5 |
| inCall／muted status | `#3f6b57`／`#8a6535` on dock | 5.93／5.13 | ≥4.5 |
| focus indicator | `#b85a3a` on surface／page／dock | 4.53／4.22／4.49 | ≥3 |
| 互動邊界 | `#9a8b72` on surface／page | 3.27／3.05 | ≥3 |

  `--faint`（2.47:1）只留給裝飾圓點與 disabled 文字，符合 WCAG inactive control 例外。
- **axe**：axe-core 4.10.2（從 `/tmp` 注入，**不是 repo dependency**），三瀏覽器 × A／B ×
  idle／inCall／muted／invalid／mobile 共 27 次：0 violations、0 incomplete。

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

## 8. 已知限制與後續優化

### 8.1 已知限制（Phase 3 已調查）：Chrome／Edge 聽不到開場語 `welcome.wav`

- 現象：Chrome／Edge 上新舊兩版前端都錯過 PBX 在 `Answer()` 後立刻播放的約 3 秒 welcome；
  後段語音（`retry.wav`、轉接播音）正常。Firefox 上新舊兩版都聽得到。
- 已排除：不是本次前端修改造成的回歸；不是 PBX 沒播（`/var/log/asterisk/full` 有 `Playback(welcome)` 紀錄）；
  不是 autoplay 阻擋（`play()` 正常 resolve）、不是 `srcObject` 掛載競態（track 後 4–6ms 即掛載）、
  不是 codec 差異（SDP 特徵相同）。
- 結論：Chrome／Edge 身為 **ICE controlling 端**，在 candidate-pair 已可用後仍等約 3 秒才送 USE-CANDIDATE
  （Firefox 約 63ms），因此錯過開場語；DTLS 與 media pipeline 一致。此為瀏覽器端提名延遲，
  與 PBX 設定及受話號碼無關。詳細判定見 [`../.plan/acceptance/PHASE-3.md`](../.plan/acceptance/PHASE-3.md)。
- 未修復：授權的 `Wait(1)` 未套用——實測第一個可播放音訊在 track 後約 3.5–3.9 秒，`Wait(1)` 預期仍錯過大部分；
  `Wait(3)` 則可能讓 Firefox 多聽約 3 秒靜音，與「Firefox 無回歸」門檻衝突。未改 dialplan 或 production code。
- 狀態：**已知限制，未修復**；不視為已修復，也不屬於現行 AC-13（六通 live 與獨立驗收維持 PASS）。

### 8.2 兩模式 UI 渲染

- 模式 A 是單一通話卡＋單一 dock；模式 B 是撥號優先、連線設定可收合、desktop sticky active call bar／
  mobile fixed dock，兩模式共用本地暖色聲波背景。
- 三瀏覽器 DOM、320／390／768／1440px 響應式、對比、鍵盤、reduced-motion 與 axe 結果見 §6.7～§6.9。
- 52 張截圖與 manifest 見 §6.7；實機六通語音複測與獨立驗收 PASS；Chrome／Edge 開場語
  問題見 §8.1（Phase 3 已調查、列為已知限制、未修復），兩者分開追蹤。
- 外網部署（§4.1）仍未執行，不得以本機截圖宣稱公網可用。
