# Changelog

本檔記錄對使用者可見的變更，以日期分組（`YYYY-MM-DD`）。

## 2026-11-28

### Added

- 自 `dial-by-name` 拆出為獨立專案 `sip-web-phone`，定位 **Web SIP Phone**。
  搬入 `web_voice/`（Python stdlib 後端＋vendored JsSIP 3.13.9）、`DESIGN.md`、
  `tests/test_web_voice.py`（48 題）與 `.plan/` 三份計畫／交接文件（本機工作檔，不入版控）。
  新 repo 自建 `pyproject.toml`（執行期零依賴）、`.venv`、`.gitignore`、`README.md`、
  `.env.example` 與本檔；沿用 AGPL-3.0-or-later。
- PoC 成果（G0–G3 全綠）隨檔案移入；原 repo 回到不含 web voice 的 241 passed 基線。
- 正式開發尚未啟動；兩鍵契約（`0 input`／`2 buttons`／不做撥盤）留給新計畫再定。
