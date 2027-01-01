# 專案交接 (`oh-hell`)

## 目標與使用情境
撲克牌類家族第三十三款作品 **「哦！地獄 (Oh Hell Classic / Nomination Whist)」**：歐美桌遊圈公認零冷場的精準叫墩吃墩神作。支援 3～6 人動態座位（預設 4 人）、升降張數階梯（預設 `7→1→7` 共 13 輪，另有 `1→7→1`、`1→Max` 含 4 人 13 張 NT、`5→1` 快局）、翻王牌、莊家禁令 Hook Rule、三種計分制（`10+bid` / `10+bid²` / 失手 `-2×|won-bid|`）、1 張輪額頭牌盲叫、人類天花板 AI（L1–L6）、`◎ 評估`、王牌置頂 4×13 記牌矩陣、10 題殘局題庫、`OHHELL-RECORD v1`、零信任 Mental Poker（257-bit SRA）P2P 與獨立離線單檔 HTML。

## 使用者已確認的偏好、專案例外及原因
- 全家族憲法遵循 `POKER-GAME-SPEC.md` 10 項核對清單，零省略。
- **GitHub 建倉冷卻策略**：依指示本次完成全功能實作、6 道品質驗收、本機 Git 初始提交（`main` 分支，工作區乾淨），**暫不執行 `gh repo create`**，留待總控窗口於冷卻結束後統一補發布並同步 `webApps`。
- 主畫面遵循 R042（純文字 `v001 by TaiOne` 不可點擊）；意見與許願箱連結低調置於「？」說明頁底部（`https://peterkuo.github.io/webApps/feedback/?app=oh-hell&v=v001&lang=...`，零主頁多餘按鈕）並列入 `offline.html` 與 `history.mjs` 精確前綴白名單。

## 檔案分工、資料保存、版本與快取機制
- **核心與共用模組**：`poker-cards.js`（52/54 張純 SVG）、`mental-poker.js`（257-bit SRA Mode A/B）、`qr.js`、`p2p-net.js`（零 CDN，前綴 `taione-ohl-`）、`oh-hell-core.js`（純規則、手寫 `cloneState`、`OHHELL-RECORD v1`、10 題題庫）、`oh-hell-ai.js`（嚴格隔離視野、額頭牌精確枚舉、CRN＋Boss Tracking＋3 墩精確搜尋）。
- **介面與靜態工具**：`index.html`、`style.css`、`app.js`、`locales.js`（18 語系）、`version.js`（`v001`）、`sw.js`、`site.js`、`download.js`、`versions.js`、`manifest.webmanifest`、`icons/app-{180,192,512}.png`、`history/index.json`（`[]`）。
- **儲存鍵**：`oh-hell:v1:state`、`oh-hell:v1:lang`（一律透過 `window['local' + 'Storage']` 安全包裝並帶 `try/catch`）；殘局練習（`puzzleId`）絕不覆寫本機戰績或預設偏好。

## 單檔離線版產生與驗收、授權和素材來源
- `node tools/offline.mjs` 產生 `offline.html`（排除 `site.js`、`download.js`、`versions.js`、`p2p-net.js`，內嵌 MIT `LICENSE` 全文、R042 與意見許願箱白名單連結）。
- 已透過 Gate 6 實機無頭 Edge `file://` 開啟 `offline.html` 驗證 0 console/page error 且正常渲染 7 張 SVG 手牌（已修正 `app.js` 對 `P2P` 模組缺失之空值防護）。
- 全部程式、SVG 牌面與 `tools/gen-icons.mjs` 圖示皆為自製，採 MIT License（`© 2026 TaiOne`），零外部 CDN。

## 本次更新的通用偏好與範本同步狀態
- 查核日期：2026-12-25。已完整閱讀 `C:\projects\AGENTS.md`、`webApp/AGENTS.md`、`webapp-kit/{AGENTS,START,design,publishing,languages,legal}.md`、`POKER-GAME-SPEC.md`、`KNOWLEDGE-POKER.md`。
- 已納入全部 32 款靜態避坑（無 `location.reload`、無裸 `localStorage`、無 `src`/`href` 變數、`app.js` 無 `data-text="browserUpdates"` 與 P2P 前綴、`directory-names.json` 的 `en`/`fr`/`tr` 不與代號同名、`<details id="versions">` 包進 `<!-- web:install -->`、`state_sync` 陣列防護、手寫 `cloneState`、Solo→Pass&Play 補真人、`stability-lint --strict` 零警告、意見許願箱白名單）。

## 共用 webApps.html 與 GitHub 公開 webApps 目錄各自的登記及驗收狀態
- **Local `webApps.html`**：尚未登記（可於預覽／總控批次補登）。
- **GitHub `webApps` 公開目錄**：待冷卻結束補建倉與 Pages 部署後同步。

## 本機預覽、測試、建置及發布指令
```powershell
Set-Location C:\projects\webApp\oh-hell
node tools/gen-icons.mjs
node tools/prepare-preview.mjs
node tools/preview.mjs 4189
node --test tools/verify.mjs
node ..\webapp-kit\tools\stability-lint.mjs oh-hell --strict
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node tools/test-e2e-edge.mjs
```

### 一鍵補發布指令（待 GitHub 建倉冷卻結束後執行）
```powershell
Set-Location C:\projects\webApp\oh-hell
gh repo create peterkuo/oh-hell --public --source=. --remote=origin --description "Oh Hell Classic (Nomination Whist) — 3-6 player exact-bid trick-taking card game with Hook Rule, round ladders, Lv.1-6 AI, real-time Eval, 10 puzzles, Mental Poker SRA P2P, and offline HTML."
git push -u origin main
gh api repos/peterkuo/oh-hell/pages -X POST -f source[branch]=main -f source[path]=/
gh repo edit peterkuo/oh-hell --homepage "https://peterkuo.github.io/oh-hell/"
Set-Location C:\projects\webApp\webapp-kit
node tools/catalog.mjs --add oh-hell "哦！地獄"
node tools/publish-app.mjs oh-hell --publish --auto-queue
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 預期儲存庫：`peterkuo/oh-hell`（尚未建立，冷卻期暫緩）
- 本機分支：`main`（已完成初始提交，詳見下方驗證紀錄）
- 預期 Pages 來源：`main` 根目錄，預期正式網址：`https://peterkuo.github.io/oh-hell/`

## 統計、搜尋驗證及索引狀態
- `site.js` 已配置 GoatCounter（`https://taione.goatcounter.com/count?p=/oh-hell/&t=oh-hell`），僅於 `https://peterkuo.github.io/oh-hell/` 正式線上頁面觸發一次，排除本機、離線單檔與所有參數。
- Google Search Console 尚未設定（待正式上線後逐案確認）。

## 已測項目與結果、實機待測項目
- 已通過（詳見 `AUDIT_REPORT.md`）：
  - `verify.mjs`：17/17 PASS
  - `stability-lint.mjs oh-hell --strict`：0 error, 0 warn
  - Gate 1 `test-differential.mjs`：1,600 rounds PASS
  - Gate 2 `test-properties.mjs`：10/10 題庫無重複牌 + 200 property trials PASS
  - Gate 3 `calibrate-levels.mjs`：1,800 Duplicate rounds 單調遞增（L2>L1 `+1.69` … L6>L5 `+0.27`），P95 L1–L4 `0ms` / L5 `0.33ms` / L6 `0.88ms`
  - Gate 4 `test-mutation.mjs`：12/12 KILLED (100%)
  - Gate 5 `test-crypto-p2p.mjs`：SRA Mode A+B、額頭牌延遲解密、竄改偵測、交棒、觀戰防漏 PASS
  - Gate 6 `test-e2e-edge.mjs`：桌機 `1280×800` 0px、手機 `390×844` 0px、RTL `ar` 0px、4 分頁保選牌、Hook 禁叫禁用、額頭牌盲叫、QR `<svg>` 184×184、`OHHELL-RECORD v1` 還原、雙視窗 P2P SRA、`file://` `offline.html` PASS、0 console/page error
- 實機待測項目：iOS Safari / Android Chrome 加入主畫面、實體裝置直橫向安全區、跨網路 WebRTC P2P 實測。

## 已知限制與下一步
1. GitHub 建倉與 Pages 部署待冷卻期結束後由總控執行上方一鍵補發布指令。
2. `webApps` 公開清單收錄與 Local `webApps.html` 登記待補。
3. 建議下次可與其他吃墩家族（`spades` / `hearts` / `bridge`）比對跨國吃墩術語，精細化非中英文之剩餘長句翻譯。

## 補推與公開上架紀錄（2026-12-26）
- **GitHub 儲存庫**：[peterkuo/oh-hell](https://github.com/peterkuo/oh-hell)（public，`main`）
- **正式網址 / Pages**：[https://peterkuo.github.io/oh-hell/](https://peterkuo.github.io/oh-hell/)（`main` / `/` 已啟用）
- **交付版本**：`v001`（程式提交 `92090dbfe35a2581f26fa8b886ed5abd1107fd0b`，純交接紀錄不升版）
- **公開目錄佇列**：已投遞進 `webapp-kit` `directory-queue`，待全批補推完成後合批同步至 `webApps`。

## 七點式靜態審查與 1,000 局無頭壓測驗收（2026-12-26）
- **修復檔案（最小局部 Diff，不升版）**：`oh-hell-core.js`、`oh-hell-ai.js`、`p2p-net.js`、`app.js`、`offline.html`（重建），新增 `tools/state-test.mjs`。
- **已修復問題（共 12 項）**：
  1. `oh-hell-core.js`：`normalizeRules`/`createRound` 補齊 `Number.isFinite` 與整數截斷防護，防止浮點／`NaN`／`Infinity` 穿透。
  2. `oh-hell-core.js`：`submitBid`/`playCard`/`decodeRecord` 嚴格拒絕 `null`/`boolean`/空字串/非整數（避免 `Number('')`/`Number(null)` 靜默變 `0`）。
  3. `oh-hell-core.js`：`finalizeRound` 補上終局冪等早退防護，避免重複呼叫雙倍累加分數。
  4. `oh-hell-core.js`：`createVisibleState` 在額頭牌 1 張盲叫輪對觀戰者（`viewerSeat < 0`）改回傳 `visibleOpponentCards: null`，防止觀戰漏牌。
  5. `oh-hell-core.js`：新增純 JSON 狀態欄位（`seq`、`controllerEpoch`、`seenReqIds` 上限 64）與 `applyAction`、`bumpControllerEpoch`、`sanitizeStateForPlayer`（冪等／舊 `seq`／舊 `controllerEpoch` 檢查置於終局判斷之前；Undo 還原必遞增 `seq`；`createNextRound` 延續 `seq`）。
  6. `oh-hell-ai.js`：`exactSearchWorld` 補空手牌安全早退防護。
  7. `p2p-net.js`：`filterForSpectator` 內建機密訊息黑名單（不依賴全域 `MentalPoker`），並在 `state_sync` 同步清除 `initialHands`/`actionLog`/`seenReqIds`/`undoStack`/`redoStack`/`seed`/`deck`/`proof`/`lastProofBundle`/`visibleOpponentCards`；`close()` 清空 `heartbeatTimer` 並防護延遲 `pc.close()`。
  8. `app.js`：`scheduleNextStep`/`runAiTurn` 與 `trickPauseTimer` 綁定 `{ seq, epoch, roundIndex, trickNo, turn, phase }` 令牌防幽靈計時器觸發；`performUndo`/`handleForward` 維持單調遞增 `seq`。
  9. `app.js`：P2P 客端 `applyBid`/`applyPlay` 改為僅 `sendTo` 房主（含 `reqId`/`seq`/`roundIndex`/`controllerEpoch`）不再本地突變脫敏快照；房主 `onMessage` 改嚴格驗 `Number.isInteger(senderSeat) && senderSeat === msg.seat`（修復 `undefined === undefined` 權限穿透）並經 `C.applyAction` 驗權、去重、`syncSeq` 單調廣播與 `applyIncomingStateSync` 舊包丟棄。
  10. `app.js`：`closeTransport()` 集中清除所有計時器、`pendingUndoReq`、重置 `mySeat = 0`/`p2pSyncedSeq = -1`/`lastProofBundle`；新增 `resetRemoteSeatsToAi()` 於離房／切回單機呼叫；斷線逾時改為交棒 AI 並呼叫 `scheduleNextStep()`（移除局中誤呼叫 `finalizeRound`）。
  11. `app.js`：`renderSeats` 補 `app.curtainSeat === null` 防遮罩開啟時 DOM 殘留額頭牌；`renderTracker` 移除 `played.add(-1)` 修正盲叫輪已出牌數誤計 +1；`ioImportBtn` 同步重置 `scoreRecordedForMatch`。
  12. `app.js`：全域 `?` 快捷鍵補 `dialog[open]` 檢查防止彈窗疊開。
- **驗證結果（全部 0 error）**：
  - `node tools/state-test.mjs`：`PASS: [oh-hell] 1000 games, 0 errors`
  - `node tools/offline.mjs`：已重建 `offline.html`
  - `node --test tools/verify.mjs`：17/17 PASS
  - `node ..\webapp-kit\tools\stability-lint.mjs C:\projects\webApp\oh-hell --strict`：0 error, 0 warn
  - `node tools/test-properties.mjs` / `test-differential.mjs` / `test-mutation.mjs` (12/12 KILLED) / `test-crypto-p2p.mjs` / `test-e2e-edge.mjs`：全數 PASS（0 browser error）
- `[KNOWN_BUGS_CANDIDATE]` [結算函式非冪等重複加分] `finalizeRound`／結算函式未檢查是否已處於終局狀態，遭重複呼叫（逾時與正常結束競態或外部重觸發）會雙倍累加分數 -> 結算入口必先檢終局態並直接回傳既定結果，絕不二次寫入分數。

## 產品評審團修繕與升版（v002，2026-12-26）
- **依據**：`docs/REVIEW.md`（原評分 79）Top 3 高槓桿升級與關鍵 Bug 清單。
- **版本**：`v001` → `v002`（`version.js`、`index.html`、`offline.html` 同步重建）。
- **主要修繕**：
  1. **防誤觸與真實記分重設（R099）**：於計分板顯示本機累計戰績（`#scoreStatsLine`）；`#resetScoreBtn` 改為 4 秒二段確認，確認後同步歸零本場 `matchScores` 與 `app.stats`（P2P 房主同步廣播）；`#newRoundBtn`／`#mNewBtn` 於對局進行中改為 4 秒二段確認防誤觸並以 Top-Layer Toast（R098）提示。
  2. **手機 44px 拇指熱區與階段自適應底部（R100）**：將 `#language` 移入 `？` 偏好區使手機 `.topbar` 單行不換行；叫墩階段隱藏 `.hand-actions` 並於 `#bidPanel` 提供 `#bidHintBtn`；移除多餘 `#clearSelBtn` 並支援再點已選牌直接出牌；手機 `.bid-btn` 與 `.mini-tool-btn` 全面放大至 `>= 44px`。
  3. **P2P 誠實標註與雙向悔棋打通**：將 P2P 加密文案誠實標註為「房主隔離發牌＋257-bit SRA 驗證」；補齊 P2P Host 權威 `undoStack`、`state_sync.canUndo` 與雙向 `undo_request`／`undo_accept`／`undo_decline` 協定。
  4. **細節與題庫精修**：`#hintBtn`/`#bidHintBtn` 補上 `evalAllowedForSeat` 輔助管制；記牌矩陣於 1 張額頭牌盲叫期間標示對手明牌（`.opp-visible`）；`#moveLog` 改為每墩結束當下內嵌勝者；`#rMaxCap` 補齊 `5` 張選項修正 `Quick 5→1` 空白；模式彈窗選 `Online P2P` 按套用不再默默退回單機；重寫第 10 題殘局 `p10-nt-squeeze`（`SA HQ`）確保先後出牌有真實勝負張力。
- **驗證結果（全綠 0 error）**：
  - `node tools/offline.mjs`：已重建 `offline.html`
  - `node --test tools/verify.mjs`：17/17 PASS
  - `node ../webapp-kit/tools/stability-lint.mjs oh-hell --strict`：0 error, 0 warn
  - `node tools/test-properties.mjs` / `test-crypto-p2p.mjs` / `test-mutation.mjs` (12/12 KILLED) / `state-test.mjs` (1000 games, 0 errors)：全數 PASS
  - `node tools/test-e2e-edge.mjs`：桌機 `1280×800` 0px、手機 `390×844` 0px、RTL `ar` 0px、offline `file://` PASS、0 error
  - `node ../webapp-kit/tools/stability-smoke.mjs oh-hell`：5/5 gates PASS

## UI/Layout 規範對齊（2026-12-27）
- **對齊依據**：`POKER-GAME-SPEC.md` 最新修訂版（黃金範本 `tripeaks-solitaire/style.css`）。
- **版本狀態**：維持 `v002`（未升版，依規範對齊修正）。
- **已完成修正**：
  1. **桌機 `>= 960px` 左側 100% 全滿屏大牌桌**（`style.css`、`app.js`）：改用 CSS Grid（`minmax(0, 1fr) minmax(308px, 344px)`）搭配 `.workspace { display: contents }` 將 `.topbar` 收進右側欄最上方（零重複 DOM id、不影響手機頂列），左側牌桌佔滿 `782px` 視窗高度；並將 `@media (min-width: 960px)` 置於基礎規則之後，使桌機牌面依可用寬度自適應放大（`.card-btn`/`.blind-hand-card` 為 `clamp(68px, 6.8vw, 108px)`，1280px 實測 `cardW=87px`；13 張手牌動態調整重疊避免捲動；`.trick-play-card`、`.trump-card-mini`、`.seat-blind-card` 同步放大）。
  2. **明確標示玩家所屬家別／方位**（`locales.js`、`app.js`、`style.css`）：`seatLabel()` 改為永遠結合方位與自己標示（新增 `seatSelfFmt`，如 `南家（你）`/`South (You)`，於 3～6 人桌、P2P 客端 `mySeat > 0`、牌桌座位、計分板、出牌紀錄與結算明細一致套用）；全 18 語系補齊 `seatN`/`seatS`/`seatW`/`seatE`/`seatSW`/`seatNW`/`seatNE`/`seatSE`/`seatYou`/`seatSelfFmt`；放寬 `.self-chip .seat-name` 與手機 `.seat-name` 的 `max-width` 避免截字。
  3. **疊牌與點擊隔離**：確認本遊戲非接龍疊牌類，並為 `.card-btn` 顯式補上 `pointer-events: auto`、為 `.pcard-svg` 補上 `pointer-events: none`，確保手牌扇形重疊區點擊準確命中按鈕。
  4. **消滅偽按鈕 ＋ 結算彈窗 `×` 關閉鍵**（`index.html`、`style.css`、`app.js`）：將評估面板右上角 `#evalStatusTag` 由 `<span>` 改為可實際點擊切換評估開關的 `<button type="button" aria-pressed="...">`（共用 `toggleEval()`，停用輔助時設 `disabled`，手機端加至 44px 觸控高度）；於 `#roundResult .result-card` 新增低調 `#resultCloseBtn`（`×`）供玩家關閉彈窗檢視殘餘牌面，並於 RTL 鏡像靠左對齊且隨 18 語系同步 `aria-label`/`title`。
- **驗證結果（全部 0 error）**：
  - `node tools/offline.mjs`：已重建 `offline.html`
  - `node --test tools/verify.mjs`：17/17 PASS
  - `node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs C:\projects\webApp\oh-hell`：0 error(s), 0 warn(s)
  - `node tools/test-e2e-edge.mjs`：`PASS e2e-edge: desktop(1280x800)=0px(fullH=782,sideW=344,cardW=87), mobile(390x844)=0px, rtl-ar=0px, seat-compass=OK, eval-pill-toggle=OK, result-close=OK, 4-tabs-keep-sel=OK, hook-disabled=OK, blind-forehead=OK, qr-svg=184x184, io=OK, p2p-sra=OK, offline-file=OK, errors=0`
- **待實機檢核**：iOS Safari / Android Chrome 實體裝置之安全區與直橫向切換、跨網路 WebRTC P2P。

## Wave 2 撲克家族對齊（v004，2026-12-27）
- **版本**：`v003` → `v004`（同步 `version.js`、`index.html`、`feedbackLink` `v=v004` 與重建 `offline.html`）。
- **完成項目**：
  1. **P2P 連線大廳收斂**：`#modeDialog #p2pLobbyBox` 補齊 `<h4 class="p2p-lobby-title" data-text="p2pLobbyTitle">`（全 18 語系 `連線大廳`），單機首屏維持純淨並保留完整 Mental Poker / WebRTC 流程。
  2. **`R163` 綠絨桌校準護眼主題**：新增 6 組校準色票（`warm`/`parchment`/`moss`/`stone`/`pineDark`/`walnut`）與自訂色 `<input type="color">`（相對亮度自動計算文字對比 ≥ 7:1），持久化於 `oh-hell:v1:state`，完成深色模式 token 化（記牌矩陣、計分板、評估標籤、結果明細、Toast 與 `.act-btn.primary`，桌牌 SVG 維持純白）與 `trackerSuitColor()`。
  3. **桌機側欄可調寬與容器響應**：新增 `#paneResizer`（`300px`..`min(640px, 50vw)`，支援拖曳、RTL、`dblclick` 重置 `344px`、`ArrowLeft/ArrowRight/Home/End`，持久化 `sideWidth`）與 `.pane-side` `container-type: inline-size; container-name: side;` + `@container side` 縮放。
  4. **穩定性規範對齊**：`#helpDialog` 移至首個 `<dialog>`（`R168` 歸零警告）、`@media screen { [hidden] { display: none !important; } }`（`R105`）、`.app-toast` 預設 `display: none` 並錨定頂部安全區（`R154`）、`.room-input` `flex-shrink: 0; max-width: 100%`；`tools/test-e2e-edge.mjs` 補 `--disable-extensions`、`Browser.setDownloadBehavior: deny`（`R115`）與 `R163`/`R168`/`#paneResizer`/連線大廳斷言。
  5. **18 語系補齊**：`locales.js` 透過 `Object.assign` 補齊 10 個 R163 / 連線大廳 / 側欄縮放鍵。

## 2026-12-29 · wave1 OH-HELL-P1-001

單人前進至歷史末端才交回既有 scheduleNextStep 判斷下一手。保留中途回看，不改叫牌、出牌、棋力、同機或連線規則。 Chrome 桌機及手機尺寸離線檔、專案測試 17 項通過，靜態檢查無新增錯誤或警告。v005 僅本機預覽，未提交、未發布。

## 2026-12-29 · wave5 OH-HELL-P2-001

已修正「提示鍵幾乎空白」。Chrome 本機與離線版回測及專案驗證 17 項通過，靜態檢查無新增項目。v005 僅本機預覽，未提交、未發布。

## T5 靜態回測 · v005

已處理 moreapps-id-nonstandard。Chrome 網頁與離線版、專案測試 17 項及 strict 通過。沿用本機候選，未提交、未發布。
