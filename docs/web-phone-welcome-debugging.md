# Chrome／Edge `welcome.wav` 開場語除錯紀錄

> 日期：2026-11-30 ～ 2026-12-01
> 狀態：**已知限制，未修復**；Phase 3 結案為 `CLOSED — diagnosed and documented, not fixed`。
> 用途：供日後查閱完整除錯過程與證據。`README.md`「已知問題」與 `docs/web-phone.md` §8.1 只記現況結論，
> 本檔記錄過程、量測數字、假說演變與排除依據。

---

## 1. 症狀

- Chrome／Edge（新舊兩版前端皆然）錯過 PBX 在 `Answer()` 後立即播放的約 3 秒 `welcome.wav`；
  Firefox 新舊兩版都聽得到。
- 後段語音（`retry.wav`、轉接播音）三瀏覽器正常，通話本身可用。
- 已排除：不是 UI 回歸、不是 PBX 沒播、不是 autoplay 阻擋、不是 `srcObject` 掛載競態、不是 codec 差異。

## 2. 環境與範圍

- 前端：純靜態、vendored JsSIP 3.13.9（MIT）、無後端、無 build；WSS 直連 SIP 伺服器。
- 本機 `config.js`（gitignored）指向 `wss://sip.iptel.org:8081`，目的地為 iptel 上的 SIP URI／echo。
- 調查期間**未改 production code、未改 dialplan**；所有 instrument 都以注入方式進行。

## 3. 方法與工具

- 方法：`diagnosing-bugs` 技能——先建立會對確切症狀亮紅燈的 feedback loop，再排序測試假說。
- `hitl-loop.sh`：human-in-the-loop 通話收集（支援通話標籤）；後期改用 `playwright-cli` 自動化注入、
  撥打、掛起並取回 `__P3.dump()`。
- `probe.js`：以 `[DEBUG-p3]` 標記記錄 `track`、`track.unmute`、`srcObject.set`、`firstEnergy`、
  `play()` 結果、ICE／DTLS 狀態、去識別化 SDP 摘要與 candidate-pair 快照。
- `analyze.py`：轉成 RED／GREEN 判定與 ICE 時序表。
- 安全邊界：只記時間差與布林／枚舉；`setPcPatch` 只記 key 不記 value；SDP 摘要不含 IP 或全文；
  不讀取、不打印憑證與號碼。

---

## 4. 五輪量測

### 4.1 第一輪：初步 RED／GREEN（2026-11-30）

| 量測 | Chrome | Edge | Firefox |
|---|---|---|---|
| `track → unmute` | 3804ms | 3780ms | 1130ms（基線） |
| `track → srcObject`（真正 stream） | 6ms | 5ms | 4ms |
| `connected → unmute` | 274ms | 269ms | 278ms |
| autoplay 拒絕（`NotAllowedError`） | 0 | 0 | 0 |

判讀：差異集中在 `track → connected`；`srcObject` 即時掛載、autoplay 正常 → 排除 H2／H3。
新增 H6（candidate 收集／配對慢）。

### 4.2 第二輪：ICE 探針（2026-11-30）

| 量測 | Chrome | Firefox |
|---|---|---|
| `iceGatheringState=complete` 相對 `track` | track 前 201ms | track 前 1129ms |
| candidate 數量／類型 | 2 個 host | 13 個 host |
| `checking → connected` | 267ms | 540ms |
| `ice.connected → pc.connected` | 3246ms | 266ms |
| `pc.connected → unmute` | 262ms | 265ms |

判讀：Chrome 的 ICE 收集與連線反而更快 → H6 排除。約 3 秒落在 `ice.connected → pc.connected`。
因 `pc.connectionState=connected` 同時包含 ICE 與 DTLS，當時推定為 DTLS handshake，新增 H7。

### 4.3 第三輪：`getStats()` 拆分階段（2026-11-30，決定性）

| 量測 | Chrome | Firefox |
|---|---|---|
| `track → ice.connected` | 280ms | 546ms |
| **`ice.connected → nominated pair`** | **2988ms** | **63ms** |
| `nominated → dtls.connected` | 401ms | 300ms |
| `dtls.connected → unmute` | 204ms | 187ms |

判讀：先前「DTLS 慢 3 秒」是誤判。DTLS 只差約 100ms、media pipeline 一致；
約 3 秒全部落在 **ICE candidate-pair nomination**。H7 修正為「nomination 延遲約 3 秒」。

### 4.4 第四輪：單一變數 A/B — `iceCandidatePoolSize: 4`（2026-11-30）

| 通話 | `ice→nominated` | `pc→unmute` | `track→unmute` |
|---|---|---|---|
| Chrome baseline | 2991ms | 341ms | 3892ms |
| Chrome pool4 | 3099ms（+108ms） | 4753ms | 9022ms |

判讀：對 nomination 無改善，且 `pc→unmute` 疑似惡化（單一通）；此變數排除，不再繼續 A/B。

### 4.5 第五輪：controlling 角色與 nomination 來源（2026-12-01）

工具增強：

- `sdpSummary` 增加 `iceLite`；`getStats()` 增加 `stats.pairs`，每 100ms 抓所有 candidate-pair，
  只記 `nominated`／`state`／`writable`／`receiving`／`priority`／`localType`／`remoteType`／`selected`，
  只在變化時輸出，不含 IP／address／SDP 全文。
- `analyze.py` 新增「ICE pair 時間軸」與判讀規則。
- 修正兩個僅在自動注入時會踩到的問題：`MutationObserver.observe(document.documentElement)` 在 DOM
  建立前拋錯（改等 `DOMContentLoaded`）；`iceOptions` 的 off-by-one（`:trickle` → `trickle`）。

量測（原目的地）：

- local SDP：`iceLite=false`、`setup=actpass`；remote SDP：`iceLite=true`、`setup=active`。
- `t=6551` ice.connected → `t=6589` pair `prflx→host` succeeded+writable → `t=9290` 回 in-progress
  （+2701ms）→ `t=9590` nominated（**+3001ms**）→ `t=9903` DTLS connected（+313ms）→ `t=10178` unmute（+275ms）。
- 提名後 pair 以約 2.4–2.7s 週期在 `succeeded ↔ in-progress` 震盪，為瀏覽器本地 check／consent 節奏。

單一變數：換目的地（echo）：

| 通話 | `ice→nominated` | `writable→nom` | remote `iceLite` | 提名 pair |
|---|---|---|---|---|
| 原目的地 | 3039ms | 3001ms | True | `prflx→host` |
| `sip:echo@iptel.org` | 3012ms | **3000ms** | True | `prflx→host` |

兩通行為一致：pair 先 succeeded、空轉約 2.7s 回 in-progress，第二個 check cycle 才 nominated。

---

## 5. 關鍵轉折與排除項

1. **H7 的三次演化**：DTLS handshake 慢 → ICE nomination 慢 → controlling 端在 pair 可用後延遲送 USE-CANDIDATE。
   每次都是被更細的 instrument 推翻前一層推定。
2. **DTLS 角色校正**：remote `setup=active` 代表對端是 DTLS client、瀏覽器是 server（RFC 5763 §5／§7.1）；
   這不影響 ICE controlling role（RFC 8445 §6.1.1）。
3. **PBX 唯讀查證**（`ssh asterisk@my-ipbx2025`）：

   | 項目 | 結果 |
   |---|---|
   | Asterisk 版本 | 22.4.1 |
   | `webrtc=` | 無 `webrtc=yes` |
   | `ice_support`／`dtls_setup` | 各 endpoint 皆 `ice_support=no`；無 `dtls_setup` |
   | `ice-lite`／`trickle` | 無 |
   | `rtp.conf` 的 `stunaddr`／`turnaddr` | 無；無 TURN 憑證 |
   | NAT／公網 IP | 私網、無 `externaddr`／`localnet`、公網 IP 不在 host 上 |

   該 PBX 執行中只有 `udp:5060`、沒有 WSS transport，但註冊了 `iptel/sip:iptel.org:5060` trunk，
   dialplan 的 `dbn-main` 會 `Playback(${DBN_SOUND}/welcome)`。

4. **ICE 對端其實是 iptel gateway**：本機 WSS 是 `wss://sip.iptel.org:8081`，PBX 只是 SIP 下游；
   PBX 的 ICE／DTLS 設定不在 ICE 路徑上。
5. **PJSIP 線索排除**：`pj_ice_sess_options.nominated_check_delay`（trickle 時走 regular nomination，預設 400ms）
   是 **controlling 端**參數；remote 為 ice-lite（必為 controlled），controlling 端是 Chrome 自己，故此線索不適用。
6. **Chromium issue 576097091**（first ICE connectivity check 被延後 2.1–3.5s）與 3000ms 量級一致，
   但回報情境是 TCP pair，且無一手來源給出本專案的定量影響，屬支持性線索而非定論。
7. **自動化陷阱**：`playwright-cli` 的 `addInitScript` 在 DOM 建立前執行，probe 必須把 DOM hooks 延後到
   `DOMContentLoaded`，否則 `probe.ready` 與 click 監聽不會安裝。

---

## 6. 最終結論

- **controlling 角色**：remote `iceLite=true` → ice-lite 端永遠是 controlled → **Chrome 是 controlling，
  USE-CANDIDATE 由瀏覽器送**。
- **3 秒的位置**：pair 在 ice.connected 後約 38ms 就 succeeded+writable，但 Chrome 等到下一個 check cycle
  （約 2.7–3.0s）才提名；DTLS 與 media 只佔事後約 0.6s。
- **不是**特定受話號碼造成（換 echo 後仍 3000ms）、**不是** PBX 設定造成（PBX 不在 ICE 路徑上）。
- 判定：瀏覽器端 controlling nomination 延遲；確切內部計時器仍無一手來源證實。
- 狀態：**已知限制，未修復**；不影響通話本身，也不影響 AC-13（六通 live 與獨立驗收維持 PASS）。

## 7. 為什麼不套用授權的 `Wait(1)`

- 實測第一個可播放音訊在 `track` 後約 **3.5–3.9 秒**；welcome 約 3 秒。`Wait(1)` 預期仍錯過大部分。
- `Wait(3)` 可能讓 Chrome 聽到，但 Firefox 會多聽約 3 秒靜音，與「Firefox 無回歸」門檻衝突。
- 第五輪機制資料再次支持：問題是提名決策延遲，往後挪 welcome 只能遮蓋，無法修好機制。
- 因此授權保留但未套用；未改 dialplan 或 production code。

---

## 8. 證據索引

| 類型 | 路徑 |
|---|---|
| 最終判定 | `.plan/acceptance/PHASE-3.md` |
| 假說與五輪明細 | `.plan/phase3/hypotheses.md` |
| 工具 | `.plan/phase3/probe.js`、`.plan/phase3/hitl-loop.sh`、`.plan/phase3/analyze.py` |
| 原始時間軸 | `.plan/phase3/captures/*.json`（含 `chrome-20261201-093352.json`、`chrome-echo-20261201-094130.json`） |
| 背景研究 | `.plan/research/phase3-browser-media.md`、`.plan/research/phase3-ice-nomination.md` |
| 派工紀錄 | `.plan/ui-dispatch-log.md`（`PH3-*` 系列） |
| 現況摘要 | `README.md`「已知問題」、`docs/web-phone.md` §8.1 |

## 9. 重現方式

```bash
# 靜態分析既有時間軸（需有 firefox 基線）
python3 .plan/phase3/analyze.py --dir .plan/phase3/captures --baseline firefox

# 工具靜態檢查
node --check .plan/phase3/probe.js
bash -n .plan/phase3/hitl-loop.sh
python3 -m py_compile .plan/phase3/analyze.py
```

手動收集：`bash .plan/phase3/hitl-loop.sh chrome`，貼上更新後的 `probe.js`，通話後 `__P3.save()`。
自動化收集：`playwright-cli` 以 `page.addInitScript({ path: '.plan/phase3/probe.js' })` 注入，
點 `button.primary` 撥打、等待、再點掛起，以 `__P3.save()` 的下載事件存檔。

## 10. 尚未解決

- 兩通對端都是 iptel 的 ice-lite gateway，因此只排除「iptel 內部特定號碼」，尚未排除
  「iptel gateway 特有的回應節奏」。
- 若要區分「Chrome 全域排程」與「iptel 特異」，需換一個非 iptel 的 WebRTC 對端重跑同一份 probe。
- 可考慮查證：`chrome://version` 的 `WebRTC-IceFieldTrials`／`initial_select_dampening`、
  `chrome://webrtc-internals` 的 ICE event log、以注入方式測 STUN（增加 srflx candidate）。
  以上皆為查證方向，不是已證實的修復。
