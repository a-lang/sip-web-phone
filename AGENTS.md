# AGENTS.md — sip-web-phone

純靜態瀏覽器 SIP 話機。`web_voice/static/` 是完整產物：無後端、無 build 步驟、無 npm 依賴。JsSIP 3.13.9 為 vendored，不依賴 CDN。

## 驗證

改動後必執行：

    node --test test/*.cjs     # 核心邏輯與雙語文案測試（零依賴）
    node --check web_voice/static/core.js
    node --check web_voice/static/app.js

手動驗收（web root 必須是 `web_voice/static/` 本身，資源以 `/` 開頭載入）：

    cd web_voice/static && python3 -m http.server 8765 --bind 127.0.0.1

## KISS

- 無 build 的靜態專案：不得引入 bundler、framework、npm 套件或 build 步驟。
- 能用 50 行解決就不寫 200 行；不加沒被要求的彈性與可配置性。
- 外撥＋來電接聽（含合成鈴聲）。不提供 HTTPS／tunnel 解法；不加來電轉接、通話保持、推送通知（無後端）。
- 最小變更：只改與需求直接相關的程式碼，不順手重構、不改無關樣式。

## SOLID（映射到本專案分層）

- **SRP**：`core.js` = 純邏輯（驗證、錯誤分類、文案、格式化），不碰 DOM／window／navigator；`app.js` = DOM 與 SIP 編排，只消費 `window.SWP_CORE`；`index.html` 只是 shell。寫新程式碼前先判斷歸屬哪一層。
- **OCP**：擴充靠加資料而非改流程——新錯誤分類 = `core.js` 加 Set 成員與兩語文案；新語言 = `I18N` 加字典；`app.js` 的分類與顯示流程不需改動。
- **LSP（雙環境一致）**：`core.js` 同一份程式碼在瀏覽器（`window.SWP_CORE`）與 Node（`module.exports`）行為必須一致；不得引入只在單一環境存在的 API。
- **ISP**：`app.js` 只解構需要的成員；不為單一使用點擴充 `core.js` 的匯出面。
- **DIP**：UI 只依賴 `core.js` 介面與 `createCallView` 的 phase／muted／elapsed 狀態；SIP 事件只透過 view 方法改變畫面，不得直接觸碰 DOM 細節。

## 硬邊界（違反即 bug）

- **憑證**：`config.js` 不入版控、不進文件與日誌；分享與排查一律用假值。模式 B 帳密只存在記憶體；偏好只寫 `localStorage` 的 `swp.theme`／`swp.lang`，絕不放憑證。建立任何 JsSIP 物件前先 `JsSIP.debug.disable()`。
- **vendored**：`vendor/jssip.min.js` 不修改、不升級、不換來源。
- **DOM 契約**：模式 A = `0 input`／`4 buttons`／`1 audio`；模式 B = `5 input`／`19 buttons`／`5 label`／`1 details`／`1 audio`。改動模式專屬 DOM 後對照 README 表格。
- **雙語**：文案唯一來源是 `core.js` 的 `I18N`；改文案 zh-Hant 與 en 兩份同步，且 `test/i18n.test.cjs` 必須通過。
- **三主題**：`style.css`（Paper）、`style.industrial.css`（Industrial）與 `style.glass.css`（Glass）各自完整，共用樣式三份都要改；偏好列樣式只放 `style.prefs.css`。
- **secure context**：非 secure context 不建立 UA、不請求麥克風；這是瀏覽器硬限制，不繞過、不企圖修復。
