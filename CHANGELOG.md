# Changelog

本檔記錄對使用者可見的變更，以日期分組（`YYYY-MM-DD`）。

## 2026-12-01

### Added

- `docs/web-phone-welcome-debugging.md`：Chrome／Edge `welcome.wav` 開場語問題的完整除錯存檔，
  記錄五輪量測、假說演變、PBX 唯讀查證、最終結論與重現方式。
- `README.md` 新增「已知問題」章節，只記結論；`docs/web-phone.md` §8.1 同步為結論。

### Changed

- Phase 3 結論更新：由「ICE nomination 延遲約 3 秒」收斂為「Chrome 身為 ICE controlling 端，
  在 candidate-pair 已可用後仍等約 2.7–3.0 秒才送 USE-CANDIDATE；DTLS 與 media 只佔其後約 0.6 秒」。
  遠端 `iceLite=true` 證明 controlling 角色；換 echo 目的地後仍為 3000ms，排除 PBX 設定與特定受話號碼。
- 狀態維持：已知限制、未修復；`Wait(1)` 未套用，未改 dialplan 或 production code。

## 2026-11-30

### Added

- AC-13 六通 live 複測（Chrome／Edge／Firefox × A／B）與獨立驗收 PASS；`welcome.wav` 開場語排除，Phase 3 已完成調查並列為已知限制（未修復）。
- Phase 3：`welcome.wav` 開場語已定位為 Chrome／Edge 身為 ICE controlling 端，在 candidate-pair 已可用後仍等約 3 秒才提名（Firefox 約 63ms）；與 PBX 設定及受話號碼無關。曾授權必要時在 `Answer()` 與 `Playback(welcome)` 之間加 `Wait(1)`，但實測第一個可播放音訊在 track 後約 3.5–3.9 秒，`Wait(1)` 預期仍錯過大部分、`Wait(3)` 會讓 Firefox 多聽約 3 秒靜音，故未套用；未改 dialplan 或 production code，列為已知限制。

### Changed

- AC-13 契約更新：六通 live 只記成功／失敗與功能結果，不要求狀態碼、通話耗時、PBX JSONL 或 PBX 全鏈；`welcome.wav` 不列入本輪。
- 模式 B 目的地新增裸號碼契約（2026-11-30）：完整 SIP URI 原樣使用；0–9（可有開頭 `+`）裸號碼以 SIP 帳號 URI 的 host（含 port）補成 `sip:<號碼>@<host>`，不猜 WSS host、不新增 domain 欄位；其他格式為 `invalidDestination`。此變更的獨立驗收為 mock（`.plan/acceptance/bare-number-dial.md`）；六通 live 複測與獨立驗收已 PASS。

## 2026-11-29

### Added

- P2 acceptance 截圖矩陣：52 張（Chromium 28、Edge 12、Firefox 12）＋ `manifest.tsv`，涵蓋 A／B × desktop／mobile × idle／registering／dialing／inCall／muted／failed 與 B settings 開合。檔案在 `.plan/`（本機工作檔，不入版控）。
- 實機回歸 checklist `.plan/acceptance/real-call-checklist.md`：六通（Chrome／Edge／Firefox × A／B）簡化勾選清單，只記 REGISTER、INVITE、雙向語音、靜音／取消靜音、BYE／UI 歸位與本通判定；不需要狀態碼、PBX JSONL 或通話耗時。2026-11-30 複測與獨立驗收 PASS。
- 新增本地暖色抽象聲波背景 `web_voice/static/images/voice-background.svg`，兩種模式共用且不依賴外部圖片服務。

### Changed

- a11y 硬化：新增 `--subtle`／`--control-border`／`--accent-text`／`--gold-text`／`--disabled-bg` token；placeholder 與小字 accent 達 4.5:1，focus ring 改 3px 實線，disabled 元件補虛線邊框與 `cursor: not-allowed`，reduced-motion 補 delay 0。
- 文件更新：`docs/web-phone.md` 補模式 A `0 input／2 button／1 audio`、動態 H1／timer／單一 dock；模式 B `5 input／16 button／5 label／1 details`、退格與游標編輯、SIP／WSS 驗證、目的地摘要、desktop sticky call bar、mobile fixed dock 與 `visualViewport`；新增錯誤分類、aria／focus 契約、對比與 axe 結果。
- `README.md` 更新雙模式畫面摘要（退格、靜音、timer、active call dock）。
- 模式 A 改為單一通話卡，移除循環裝飾氣泡；靜音按鈕改為常駐可見，並補上 `aria-pressed` 狀態。
- 模式 B 改為目的 URI／撥盤優先，連線設定收進 `<details>`；mobile 使用固定主要操作，驗證失敗會自動展開並聚焦無效欄位。
- 模式 B 主要操作旁新增常駐「靜音／取消靜音」切換按鈕，沿用通話核心的靜音狀態與 `aria-pressed`。
- 更新暖色 design tokens、響應式布局、reduced-motion 與文件；SIP 通話核心與憑證模型未變更。

### Not done

- 截圖中的 inCall／muted 仍是 in-memory JsSIP mock，不是語音證據；語音證據來自 2026-11-30 六通 live 複測與獨立驗收（`welcome.wav` 開場語為已知限制，未修復）。
- 外網 VPS＋nginx＋Cloudflare 部署尚未執行，公網仍不可宣稱可用。
- Chrome／Edge 開場語 `welcome.wav` 問題：Phase 3 已結案，判定為 Chrome 身為 ICE controlling 端、在 candidate-pair 已可用後仍等約 3 秒才提名（Firefox 約 63ms）；與 PBX 設定及受話號碼無關。未修復、列為已知限制。

## 2026-11-28

### Added

- 自 `dial-by-name` 拆出為獨立專案 `sip-web-phone`，定位 **Web SIP Phone**。
  搬入 `web_voice/`（Python stdlib 後端＋vendored JsSIP 3.13.9）、`DESIGN.md`、
  `tests/test_web_voice.py`（48 題）與 `.plan/` 三份計畫／交接文件（本機工作檔，不入版控）。
  新 repo 自建 `pyproject.toml`（執行期零依賴）、`.venv`、`.gitignore`、`README.md`、
  `.env.example` 與本檔；沿用 AGPL-3.0-or-later。
- PoC 成果（G0–G3 全綠）隨檔案移入；原 repo 回到不含 web voice 的 241 passed 基線。
- 正式開發尚未啟動；兩鍵契約（`0 input`／`2 buttons`／不做撥盤）留給新計畫再定。

### Changed

- 架構改為**純靜態前端**：移除 Python runtime server（`web_voice/config.py`、
  `web_voice/server.py`）、`.env.example`、`pyproject.toml`、`uv.lock`（過期 pytest lock）
  與 `tests/test_web_voice.py`；已無 Python 程式可測，pytest 一併退場。
- 設定改由人工建立的 `web_voice/static/config.js`（gitignored）注入，並新增可入版控的
  `config.js.example` 範本：有 `config.js` → 兩鍵模式，沒有 → 完整撥盤模式。
- 本機改以 stdlib 靜態檔伺服器 serve（`cd web_voice/static && python3 -m http.server 8765`）。
