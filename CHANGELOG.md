# Changelog

本檔記錄對使用者可見的變更，以日期分組（`YYYY-MM-DD`）。

## 2026-11-29

### Added

- 新增本地暖色抽象聲波背景 `web_voice/static/images/voice-background.svg`，兩種模式共用且不依賴外部圖片服務。

### Changed

- 模式 A 改為單一通話卡，移除循環裝飾氣泡；靜音按鈕改為常駐可見，並補上 `aria-pressed` 狀態。
- 模式 B 改為目的 URI／撥盤優先，連線設定收進 `<details>`；mobile 使用固定主要操作，驗證失敗會自動展開並聚焦無效欄位。
- 模式 B 主要操作旁新增常駐「靜音／取消靜音」切換按鈕，沿用通話核心的靜音狀態與 `aria-pressed`。
- 更新暖色 design tokens、響應式布局、reduced-motion 與文件；SIP 通話核心與憑證模型未變更。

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
