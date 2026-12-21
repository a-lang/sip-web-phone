[繁體中文](README.md) · [English](README.en.md)

![sip-web-phone 動畫封面：暖紙背景上的瀏覽器話機視窗，游標在撥盤按下 1、2、3，狀態轉為通話中，左側是 WSS 加密信令連到 SIP 伺服器](assets/cover.svg)

# sip-web-phone

`sip-web-phone` 是純靜態的瀏覽器 SIP 話機：瀏覽器直接以 WSS 連到 SIP 伺服器完成註冊並撥打 SIP URI 或號碼，通話音訊走 WebRTC／getUserMedia。前端使用 vendored JsSIP 3.13.9（不依賴 CDN），沒有後端、沒有 build 步驟；`web_voice/static/` 就是完整產物，web root 必須指向該目錄，交給任何靜態檔伺服器即可提供服務。

頁面依有無預埋憑證分為兩種用法。模式 A 從本機 `config.js` 讀入必填欄位（SIP URI、WSS URL、目的地）與憑證（`password`，或建議的 `ha1`＋`realm`，二擇一），進頁面後只需操作主按鈕與靜音（來電時另顯示接聽與拒絕）；模式 B 不帶預埋值，使用者在頁面上輸入 SIP URI、密碼、WSS 與目的地，憑證只存在記憶體，另有「註冊」鍵可只連線待命、不撥號。兩種模式共用狀態、計時與靜音控制，也共用來電處理：UA 在頁面載入（模式 A）或按下註冊／開始撥打（模式 B）後常駐註冊，掛斷不拆，待命時即可接收並接聽／拒絕來電。

實際通話需要自備 SIP 帳號與 WSS 伺服器，並以 HTTPS 或 localhost 開啟頁面；`http://` 的 LAN IP 不是 secure context，只能檢視不能通話。本專案只提供前端靜態檔，不含伺服器端元件或 SIP 帳號。

## 技術棧

- [JsSIP 3.13.9](https://jssip.net/)（MIT，vendored，不依賴 CDN）：SIP 信令與註冊。
- [SIP over WSS](https://www.rfc-editor.org/rfc/rfc7118)：瀏覽器與 SIP 伺服器之間的加密 WebSocket 傳輸。
- [WebRTC／getUserMedia](https://www.w3.org/TR/webrtc/)：通話音訊。

## 快速開始

```bash
git clone https://github.com/a-lang/sip-web-phone.git
cd sip-web-phone/web_voice/static
python3 -m http.server 8765 --bind 127.0.0.1
```

開啟 `http://127.0.0.1:8765/`。

`index.html` 依序載入以下以 `/` 開頭的 URL 路徑資源（`/style.prefs.css`、`/style.css`、`/style.industrial.css`、`/style.glass.css`、`/config.js`、`/vendor/jssip.min.js`、`/core.js`、`/app.js`），web root 必須是 `web_voice/static/`；掛在 `/phone/` 之類子路徑會 404。`--bind 127.0.0.1` 限制只在本機監聽，預設 `0.0.0.0` 會讓同網段讀到 `config.js`。

模式 B 需自備 SIP 帳號與 WSS 伺服器，否則頁面只能檢視、不能通話。

## 兩種 UI 模式

模式由 `app.js` 讀取 `window.WEB_PHONE_CONFIG`、呼叫 `core.js` 的 `isModeAConfig` 判定：`sipUri`、`wssUrl`、`destination` 三欄皆為非空字串，且憑證為 `password` 或（`ha1`＋`realm`）二擇一，`stunUrl` 為空值或字串時，使用模式 A（兩鍵）；只要其中任一條件不成立（含 `config.js` 不存在、缺欄或留空），就使用模式 B（完整撥盤）。例外：填了 `ha1` 而 realm 缺漏、ha1 非 32 hex 或與 `password` 並存時，仍以模式 A 顯示對應錯誤、不建立 UA。下表「畫面」欄以 `數量 + 元素種類` 標出該模式的 DOM 元素計數，供無障礙（a11y）與驗收對照。

| 情境             | 模式        | 畫面                                                                                   |
| ---------------- | ----------- | -------------------------------------------------------------------------------------- |
| 已預埋完整設定   | A：兩鍵     | `0 input`／`4 buttons`（撥打、靜音、接聽、拒絕）／`1 audio`；單一卡片與單一 dock，目的地只顯示「目的地已設定」   |
| 無預埋或未填完整 | B：完整撥盤 | `5 input`／`19 buttons`（原 16 鍵＋註冊、接聽、拒絕）／`5 label`／`1 details`／`1 audio`；撥盤、退格、清除與連線設定 |

頁面頂端另有一列偏好控制：主題（Paper／Industrial／Glass 三種外觀）與語言（繁體中文／English）。此列位於 `#app` 之外，使用兩個 `<select>`，**不計入上表的 DOM 契約**。偏好只寫入瀏覽器 `localStorage` 的 `swp.theme`／`swp.lang`，**不包含任何憑證**。三份 stylesheet（`style.css`、`style.industrial.css` 與 `style.glass.css`）各自完整，修改共用樣式時需同步維護；偏好列樣式則集中在 `style.prefs.css`，透過主題 CSS 變數自動跟色，不需改動兩份主題檔。

模式 B 的目的地接受完整 SIP URI（原樣使用），或 0–9 組成、可含開頭 `+` 的裸號碼；裸號碼以 SIP 帳號 URI 的 host（含 port）補成 `sip:<號碼>@<host>`，不猜 WSS host；其他格式會在目的欄顯示錯誤並聚焦該欄（錯誤 key `invalidDestination`，處理方式見 `docs/web-phone.md` §8）。兩模式共用狀態、計時與靜音控制；計時自接通起算，靜音以 `aria-pressed` 表達。

<details>
<summary>畫面範例</summary>

![模式 B 連線設定展開，顯示 SIP URI、密碼遮罩、WSS 與 STUN 欄位](assets/mode-b-settings.png) ![模式 A 通話中 dock，顯示狀態、計時、掛斷與靜音](assets/mode-a-incall.png)

模式 A 截圖以未入版控的暫時假值與注入的記憶體狀態產生，僅展示版面，不是實際通話的語音證據；語音證據另有六通 live 複測。

</details>

## 設定與憑證邊界

複製範本後手動填入：`cp web_voice/static/config.js.example web_voice/static/config.js`。只複製而未填妥仍為模式 B。此方式僅適用本機（localhost）與可信內網；若用 `http://` LAN IP 開啟，瀏覽器仍視為非 secure context，只能檢視、不能通話（見 `docs/web-phone.md` §5）。公網 web root 不得放置 `config.js`，公網由使用者在頁面輸入憑證。

| 欄位          | 必填   | 說明                                                                       |
| ------------- | ------ | -------------------------------------------------------------------------- |
| `sipUri`      | 是     | SIP 帳號 URI，例如 `sip:user@example.invalid`；ha1 須用其 user 部分計算    |
| `password`    | 二擇一 | 明文 SIP 密碼，相容選項，不建議；與 `ha1` 不可同時填寫                      |
| `ha1`         | 二擇一 | `MD5(user:realm:password)`，32 hex；建議形狀，計算方式見 `docs/web-phone.md` §4 |
| `realm`       | 搭 ha1 | 與 PBX 401 挑戰逐字相同，不得含前後空白；只在 ha1 路徑必填                  |
| `wssUrl`      | 是     | WSS 位址，例如 `wss://sip.example.invalid:8081`                            |
| `destination` | 是     | 目的 URI，例如 `sip:echo@example.invalid`                                  |
| `stunUrl`     | 否     | 有值時作為 `iceServers`                                                    |

`config.js` 不入版控、不進公網 web root、不進文件與日誌。模式 B 的帳密只存在記憶體，重新載入即消失；不進 localStorage、URL、console 或日誌。建立 JsSIP 物件前呼叫 `JsSIP.debug.disable()`，避免 debug 列印設定。

## 架構

瀏覽器以 vendored JsSIP 透過 WSS 連至 SIP 伺服器提供的 WSS 端點；沒有 server 端設定 API。

```mermaid
flowchart LR
    Browser -- WSS --> SIP["SIP server (WSS endpoint)"]
```

## 已知限制

**打給會播放開場語的 PBX 時，Chrome／Edge 可能聽不到開頭那幾秒。** 有些 SIP 總機接通後會先播一段約 3 秒的問候語。Chrome 和 Edge 會晚約 2.7–3.0 秒才把語音接上，所以問候語播完時才開始有聲音；Firefox 沒有這個問題。這是瀏覽器本身的行為，不是設定錯誤。

這不影響通話：後面的對話正常，開場語有沒有聽到不能用來判斷通話是否成功。這項限制目前未修復；若需要聽到開場語，可改用 Firefox。技術細節與量測見 [Chrome／Edge 開場語延遲偵錯紀錄](docs/web-phone-welcome-debugging.md)。

## 檔案

以下列出主要檔案（執行產物、圖片、文件與測試），完整清單見 `git ls-files`。

```text
web_voice/static/
├── index.html                   # shell
├── app.js                       # 狀態、DOM、SIP（消費 core.js）
├── core.js                      # 設定驗證、錯誤分類、雙語文案
├── style.css                    # Paper 主題樣式
├── style.industrial.css         # Industrial 主題樣式
├── style.glass.css              # Glass 主題樣式
├── style.prefs.css              # 偏好列樣式
├── config.js.example            # 設定範本
├── vendor/jssip.min.js          # vendored JsSIP
└── images/voice-background.svg  # 本地背景
assets/
├── cover.svg                    # 封面（動畫，README 使用）
├── cover.png                    # 封面關鍵格（備用）
├── cover-old.png                # 舊版封面（資訊圖，保留參考）
├── mode-b-settings.png          # 模式 B 截圖
├── mode-a-incall.png            # 模式 A 截圖
├── mode-b-settings.en.png       # 模式 B 截圖（英文）
└── mode-a-incall.en.png         # 模式 A 截圖（英文）
docs/
├── web-phone.md                 # 行為與部署注意事項
└── web-phone-welcome-debugging.md # Chrome／Edge 開場語延遲偵錯紀錄
test/
├── core.test.cjs                # 核心邏輯測試
└── i18n.test.cjs                # 雙語文案測試
LICENSE                          # AGPL-3.0 授權全文
```

`node --test test/*.cjs` 可執行測試（只需 Node，無需安裝依賴）。

## 延伸文件

- [`docs/web-phone.md`](docs/web-phone.md)：現行行為、部署不變量、安全模型與錯誤契約。
- [`docs/web-phone-welcome-debugging.md`](docs/web-phone-welcome-debugging.md)：Chrome／Edge 開場語延遲的偵錯紀錄，含 `welcome.wav` 五輪量測與結論；原始工具與時間軸為本機工作檔，不隨 repo 發佈。

## 授權

本專案以 AGPL-3.0 授權，全文見 [`LICENSE`](LICENSE)；vendored JsSIP 3.13.9 為 MIT，授權標頭隨套件保留。
