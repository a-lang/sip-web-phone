# Web SIP Phone：行為與部署注意事項

## 1. 概覽

Web SIP Phone 是一支純靜態的瀏覽器語音話機：開啟頁面後，瀏覽器以 WSS 連到 SIP 伺服器註冊，再撥打 SIP URI 或號碼；通話音訊走 WebRTC。前端使用 vendored JsSIP 3.13.9，沒有後端或 build 步驟，`web_voice/static/` 就是完整產物。

它支援外撥與來電接聽：UA 常駐註冊，來電時顯示來電號碼與接聽／拒絕；頁面必須開著且已註冊才收得到來電（沒有後端，沒有推送通知）。要通話需自備 SIP 帳號與 WSS 伺服器，並以 HTTPS 或 localhost 開啟頁面；未預埋憑證時可在頁面上輸入，憑證只留在記憶體。使用方式見 §2，部署注意事項見 §6。

## 2. 兩種使用模式

依是否提供完整預埋設定分為兩種模式，由 `app.js` 呼叫 `core.js` 的 `isModeAConfig` 檢查。三個必填欄位（`sipUri`、`wssUrl`、`destination`）皆為非空字串，且憑證為 `password` 或（`ha1`＋`realm`）二擇一，`stunUrl` 為空值或字串時，使用模式 A；任一條件不成立就使用模式 B。只是複製 `config.js.example` 而未填值，仍會落入模式 B。

### 模式 A：兩鍵通話

- 畫面只有一張通話卡與一組控制列：目的地摘要、狀態、計時、主按鈕與靜音。
- 主按鈕在待命、結束與失敗時顯示「開始撥打」，註冊、撥號與通話中顯示「掛斷」；靜音按鈕在通話中才可用。
- 目的地只顯示「目的地已設定」，不顯示號碼、SIP URI、帳號或伺服器位址。
- 計時從接通開始，靜音期間不停；掛斷或重撥時歸零。
- 桌面控制列在卡片下方，手機改為固定在畫面底部，不遮擋通話內容。
- 憑證與目的地由本機 `config.js` 提供，畫面上沒有撥盤，也不能改目的地。

### 模式 B：完整撥盤

- 目的欄與撥盤優先顯示；SIP URI、密碼、WSS URL、STUN URL 收在「連線設定」中。
- 桌面預設展開連線設定，手機預設收合；欄位填錯時會自動展開、標出並聚焦第一個無效欄位。
- 撥盤與退格只編輯目的欄；「清除」只清空目的欄，不會動到其他設定。
- 目的地可輸入完整 SIP URI（`sip:`／`sips:`，原樣送出），或 0–9 組成、可含開頭 `+` 的號碼；號碼會用 SIP 帳號的 host（含 port）補成 `sip:<號碼>@<host>`，例如 `sip:alice@pbx.example.invalid` 加 `710` 得到 `sip:710@pbx.example.invalid`。不猜 WSS host，也不另外填目的 domain。
- 撥盤另有 `*` 與 `#` 鍵，但目前不接受這兩個符號；按下後若直接送出，目的欄會顯示錯誤，請改用 0–9 或完整 SIP URI。
- 送出前依序檢查必填欄位、SIP URI、WSS URL 與目的地；實際送出的是補寫後的字串，目的欄保留原輸入。
- 撥號中與通話中鎖住欄位與撥盤，靜音與主按鈕仍可用；控制列不顯示密碼、WSS URL 或 SIP URI。
- dock 另有「註冊」鍵：只驗連線欄位（SIP URI／密碼／WSS，不含目的地），按下即（重建）UA 並註冊待命，不自動撥號；「開始撥打」維持一鍵註冊＋撥打。
- 桌面控制列在捲動時停留在畫面上方，手機固定在底部；軟鍵盤彈出時仍保持在畫面上。

### 來電行為（兩模式共用）

- UA 在頁面載入（模式 A）或按下註冊／開始撥打（模式 B）後建立並常駐註冊；掛斷只結束通話，不拆除 UA，待命時即可收來電。
- 來電時控制列顯示來電號碼與接聽／拒絕，撥打／註冊與靜音隱藏，並以 Web Audio 合成鈴聲（440+480Hz、2 秒響／4 秒停）提示，接聽／拒絕／對方取消即停。使用者從未點擊過頁面時鈴聲可能無聲（瀏覽器 autoplay 政策），視覺 UI 不受影響。
- 接聽在按鈕點擊內同步執行（麥克風權限此時請求）；拒絕回 603 Decline。
- 通話或來電中再收到來電回 486 Busy Here；對方取消或 60 秒無應答靜默回待命，不顯示錯誤。

## 3. 本機執行

```bash
cd web_voice/static
python3 -m http.server 8765 --bind 127.0.0.1
```

開啟 `http://127.0.0.1:8765/`，port 可自訂。

- web root 必須是 `web_voice/static/` 本身；`index.html` 以 `/` 開頭的路徑載入資源，掛在子路徑（例如 `/phone/`）會找不到檔案。
- 麥克風權限在按下「開始撥打」或「接聽」時才請求，載入頁面時不請求。
- 加上 `--bind 127.0.0.1` 限制只在本機監聽；預設 `0.0.0.0` 會讓同網段任何人讀到 `config.js`。

## 4. config.js

```bash
cp web_voice/static/config.js.example web_voice/static/config.js
```

欄位請見 [`config.js.example`](../web_voice/static/config.js.example)，填入後由頁面讀取。

| 欄位          | 必填   | 說明                                                                                |
| ------------- | ------ | ----------------------------------------------------------------------------------- |
| `sipUri`      | 是     | SIP 帳號 URI，例如 `sip:user@example.invalid`；ha1 須用其 user 部分計算              |
| `password`    | 二擇一 | 明文 SIP 密碼，相容選項，不建議；與 `ha1` 不可同時填寫                               |
| `ha1`         | 二擇一 | `MD5(user:realm:password)`，32 個十六進位字元；建議形狀，不落明文密碼               |
| `realm`       | 搭 ha1 | 與 PBX 401 挑戰逐字相同的 realm，不得含前後空白；只在 ha1 路徑必填                  |
| `wssUrl`      | 是     | WSS 位址，例如 `wss://sip.example.invalid:8081`                                     |
| `destination` | 是     | 目的 URI，例如 `sip:echo@example.invalid`；模式 A 直接使用，不經模式 B 的裸號碼補寫 |
| `stunUrl`     | 否     | 例如 `stun:stun.example.invalid:3478`；有值時作為 `iceServers`                      |

憑證欄位規則：`password` 或（`ha1`＋`realm`）**二擇一**，兩者同時填寫會顯示 `authConflict` 錯誤且不建立 UA。建議使用 ha1＋realm：

```bash
echo -n "user:realm:password" | md5sum
```

`user` 取 SIP URI 的 user 部分（除非 PBX 要求不同的 digest username）；`-n` 不可省略，否則換行字元會被算進 hash。

### realm 是什麼、怎麼查

realm 不是自訂欄位，而是 SIP 伺服器在 401 挑戰裡**自己報出來的名字**。話機送出 REGISTER 後，伺服器先回 `401 Unauthorized`，其中一行是：

```
WWW-Authenticate: Digest realm="iptel.org", nonce="…", algorithm=MD5
```

`realm="..."` 內的字串就是要填的值——逐字相同、大小寫也要一致。它被揉進 `ha1 = MD5(user:realm:password)`，伺服器端用同一個 realm 驗算，抄錯任何一個字註冊必失敗。查法任選其一：

1. **devtools 看 WS 封包（最通用）**：開 devtools → Network 篩 WS → 重新載入頁面 → 點開 WebSocket 連線的 Messages 頁 → 找 `401 Unauthorized` 訊框，抄下 `realm="..."` 的值。用模式 B 填明文密碼註冊一次也看得到同一個 401——比填錯 ha1 更省事；伺服器端也可用 `sngrep` 看。
2. **直接看 PBX 設定**：Asterisk 在 `sip.conf`／`pjsip.conf` 的 `realm=`；Kamailio／OpenSIPS 在 auth 模組的 realm 參數。
3. **常識猜，但必須驗證**：多數 realm 就是網域名（例如 iptel.org 的 realm 是 `iptel.org`），仍要以方法 1 的 401 為準。

順帶確認 401 裡的 `algorithm` 是 MD5——本話機的 ha1 只支援 MD5，RFC 8760 的 SHA-256 挑戰不支援。貼上 realm 時留意前後空白——帶空白的 realm 會被頁面擋下並提示。realm 改動或換 PBX 都要重算 ha1。

ha1 是無 salt 的 MD5，洩漏後可被離線字典攻擊還原，密碼強度是最後防線；但洩漏 ha1 不等於洩漏明文密碼，跨服務重用風險被隔離（見 §7）。

`config.js` 不入版控、不進公網 web root、不進文件與日誌；需要分享或排查時一律用假值重現，不附上真實檔案。模式 B 的帳密只存在記憶體，重新載入即消失；建立 JsSIP 前會關閉除錯輸出，避免設定被印出。

頁面偏好（主題 Paper／Industrial、語言 繁體中文／English）與通話無關：只寫入瀏覽器 `localStorage` 的 `swp.theme`／`swp.lang`，**絕不存放憑證**。偏好列在 `#app` 外、使用 `<select>`，不計入 README 的 DOM 契約。兩主題各有完整 stylesheet：`style.css`（Paper）與 `style.industrial.css`（Industrial）；共用樣式變動時兩份都要同步。偏好列本身另有 `style.prefs.css`，以主題 CSS 變數自動跟色，並用 `[data-theme]` 分別呈現紙感／拉絲金屬質感，因此不需修改兩份主題檔。切換語言只更新既有 DOM 的文字，不重建輸入欄，因此輸入值與通話狀態會保留；憑證仍只在記憶體。

## 5. 可通話來源

`secure context` 是瀏覽器安全模型的專有名詞，指頁面來源被瀏覽器認定為可信：HTTPS，或本機的 `http://localhost`／`http://127.0.0.1`。只有 secure context 才能使用麥克風（`getUserMedia`）；SIP over WSS 是信令 transport，與此無關。

| 來源                     | 可通話 | 原因                                  |
| ------------------------ | ------ | ------------------------------------- |
| `127.0.0.1`／`localhost` | 是     | secure context                        |
| HTTPS                    | 是     | secure context                        |
| `http://` LAN IP         | 否     | 非 secure context（insecure context） |

以 `http://192.168.x.x:8765/` 開啟時，因非 secure context（insecure context），程式不建立 UA、也不呼叫 `getUserMedia`；主按鈕停用並顯示 `insecureContext`，頁面僅供非通話檢視。這是瀏覽器安全模型的硬限制，本專案不提供 HTTPS／SSH tunnel 解法。若要從 LAN IP 通話，必須改用 HTTPS 來源。

## 6. 部署注意事項

- 公網 web root 不得放置 `config.js`：檔案一放在 web root，任何人都能取得其中的 SIP 憑證；因此公網固定為模式 B，由使用者在頁面輸入帳密，憑證只留在記憶體。
- web root 必須是 `web_voice/static/` 本身。`index.html` 以 `/` 開頭的路徑載入資源，掛在子路徑（例如 `/phone/`）會找不到檔案。
- 若前面有 CDN，靜態檔更新後要清除快取，否則使用者仍拿到舊版。
- `python3 -m http.server` 不送 `Cache-Control`，`config.js` 回應會被瀏覽器依啟發式快取存入磁碟；使用 ha1 後殘留物為 hash 而非明文，但若在意磁碟殘留，請改用能對該路徑送 `Cache-Control: no-store` 的伺服器。
- SIP 信令與通話媒體由瀏覽器以 WSS 直連 SIP 伺服器，不經 CDN；CDN 只服務頁面本身。
- 本機或內網若要使用預埋設定，請限定在受控網路；本機伺服器加 `--bind 127.0.0.1`，避免同網段讀到 `config.js`。

## 7. 安全性與憑證

| 使用情境                        | 憑證與暴露範圍                                                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 公網（web root 無 `config.js`） | 模式 B；頁面沒有預埋憑證，使用者輸入的帳密只留在記憶體；`config.js` 路徑回 404                                       |
| 本機有完整 `config.js`          | 模式 A；憑證留在頁面記憶體與 JsSIP 內；本機伺服器若未限制監聽，同網段可讀到 `config.js`，因此請加 `--bind 127.0.0.1` |
| 本機有 `config.js` 但欄位不全   | 模式 B；與複製範本未填值相同。但若填了 `ha1` 而 realm 缺漏、ha1 非 32 hex 或與 `password` 並存，會以模式 A 顯示對應錯誤（`missingHa1Realm`／`invalidHa1`／`authConflict`），不靜默落回模式 B |
| LAN `http://`                   | 非 secure context；主按鈕停用，不建立 UA、不請求麥克風                                                                |

本機／內網的風險取捨：能讀到 `config.js` 的人就能取得其中憑證（明文或 ha1）；可用低權限測試帳號、不接 PSTN、定期輪替降低風險。公網頁面沒有預埋憑證，取得頁面的人只能取得頁面本身。

憑證形狀的風險差異：`password` 洩漏即明文密碼洩漏，可能重用於其他服務；`ha1` 洩漏對該 username＋realm 等同完整 digest 憑證（RFC 7616 §5.1.2：HA1 檔案須視同明文密碼保護），但拿不到明文密碼本身，跨服務重用被隔離，且 realm 被 digest 進 HA1，對其他 realm 無直接用處。ha1 是無 salt 的 MD5，可被離線字典攻擊還原——**密碼強度是 ha1 路徑的最後防線**；realm 必須與 PBX 401 挑戰逐字一致，改動即須重算；僅支援 MD5 挑戰（RFC 8760 的 SHA-256 挑戰不支援）。

## 8. 常見錯誤與處理

錯誤都顯示在同一個錯誤區塊，並說明原因與下一步。

| 錯誤 key                | 什麼情況會出現                                                         | 使用者該怎麼做                         |
| ----------------------- | ---------------------------------------------------------------------- | -------------------------------------- |
| `required`              | 四個必填欄位有空白                                                     | 補齊 SIP URI、密碼、WSS URL 與目的地   |
| `invalidSipUri`         | SIP URI 不是 `sip:`／`sips:` 開頭，或缺帳號／主機                      | 修正 SIP URI                           |
| `invalidWssUrl`         | WSS 不是 `wss://` 開頭或缺少網址                                       | 修正 WSS URL                           |
| `invalidDestination`    | 目的地不是完整 SIP URI，也不是 0–9（可含開頭 `+`）號碼，或補寫後仍無效 | 改輸入 URI 或合法號碼；`*`／`#` 不接受 |
| `authConflict`          | 模式 A：`config.js` 同時填了 `password` 與 `ha1`                      | 二擇一，修正 config.js 後重新載入     |
| `invalidHa1`            | 模式 A：`ha1` 不是 32 個十六進位字元                                  | 重新計算，修正 config.js 後重新載入   |
| `missingHa1Realm`       | 模式 A：`ha1` 有填但 realm 缺漏或含前後空白                           | 補上與 401 挑戰逐字一致的 realm，重新載入 |
| `authFailed`            | REGISTER 回 401／403／407 或認證失敗                                   | 確認 SIP URI 與密碼                    |
| `registerNetworkFailed` | 連不上 SIP 伺服器                                                      | 檢查網路與 WSS URL                     |
| `destinationFailed`     | 目的地拒絕或無法接通                                                   | 確認目的 URI                           |
| `mediaPermissionDenied` | 麥克風權限被拒                                                         | 允許麥克風後再試                       |
| `mediaFailed`           | 媒體協商或連線失敗                                                     | 確認麥克風與網路                       |
| `libraryMissing`        | JsSIP 未載入                                                           | 重新載入；持續發生請聯絡管理員         |
| `insecureContext`       | 非 HTTPS／localhost 或瀏覽器沒有 mediaDevices                          | 改用 HTTPS 或 localhost 開啟           |

- 欄位錯誤會標在對應欄位上並聚焦；修正後標記會清除。
- 通話過程的錯誤會聚焦主按鈕；再次按下即重試。
- 錯誤訊息不包含憑證、完整 WSS URL、SIP URI 或目的地。

## 9. 已知限制

**當目的端 PBX 會播放開場 `welcome.wav` 時，Chrome／Edge 會錯過它。** 開場語在接通後立即播放、只有約 3 秒，但 Chrome／Edge 在語音通道建立前還會多等約 2.7–3.0 秒（已定位為 ICE 提名延遲），因此開場語播完時才開始有聲音；Firefox 沒有這個現象。後段語音正常，通話本身可用，開場語的有無不應作為通話成功的判據。此限制目前未修復，完整量測與推論見 [`web-phone-welcome-debugging.md`](web-phone-welcome-debugging.md)。

## 10. 延伸文件

- [`../README.md`](../README.md)：入門說明與快速開始。
- [`web-phone-welcome-debugging.md`](web-phone-welcome-debugging.md)：Chrome／Edge 開場語延遲的偵錯紀錄與量測結論。
- [`../LICENSE`](../LICENSE)：AGPL-3.0 授權全文。
