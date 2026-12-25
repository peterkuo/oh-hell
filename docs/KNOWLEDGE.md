# 哦！地獄 (`oh-hell`) 專案知識庫

> 最後更新：2026-12-25（v001 初始實作完成，屬撲克牌類家族第 33 款作品）
> 跨撲克家族共通憲法與避坑見 [KNOWLEDGE-POKER.md](../../webapp-kit/docs/KNOWLEDGE-POKER.md)。本檔僅收錄「哦！地獄」專屬規則、AI 策略與踩坑解法。

## 🎯 第一層：願景、憲法與真人原話（神聖不可動區）

- **定位**：歐美桌遊圈公認零冷場的精準叫墩吃墩神作（Oh Hell / Nomination Whist），3～6 人動態座位（預設 4 人），完整對齊 `POKER-GAME-SPEC.md` 10 項憲法核對清單。
- **核心原則**：
  1. 靈活混搭補位（1～6 真人＋AI 補滿，L1–L6）。
  2. 悔棋鐵律：打電腦隨時無條件同意；真人間請求→接受／拒絕；統一用語 `↶ 悔棋 │ ↷ 前進`（禁用「重做」）。
  3. 零信任 Mental Poker 257-bit SRA（Mode A 私密發牌＋Mode B 公開翻王牌＋額頭牌延遲解密＋局後驗牌）。
  4. 莊家禁令 Hook Rule（預設開啟）：全場總叫墩不可等於本輪張數 `k`，保證每輪必有過叫或欠叫博弈。
  5. 純休閒零賭博，R042 純文字 `by TaiOne`＋全站意見許願箱底部連結（零主頁多餘按鈕）。

## 💡 第二層：給人看的技術真相與決策依據

1. **階梯安全夾限與無王 NT 邊界**：非 NT 輪上限一律夾於 `Math.floor(51 / numPlayers)` 確保永遠留有 1 張翻王牌（例如 6 人選 10 張自動夾為 8 張）；唯有 4 人局選 `1 → Max (13 NT)` 且 `k * N === 52` 時自動進入無王牌（`trumpCard = null, trumpSuit = -1`）。
2. **額頭牌 1 張盲叫零作弊隔離**：開啟 `blindOneCard` 且 `k === 1` 時，叫墩階段 `createVisibleState()` 強制遮蔽自己牌面 `myHand: [-1]` 並僅揭露對手 `visibleOpponentCards`；AI 使用精確枚舉剩餘未知牌計算勝率；P2P 下由其餘玩家先傳解密金鑰、擁有者暫時不解最後一把鎖，直到全員叫完才揭牌。
3. **雙向控墩與 L6 優勢來源**：在 Oh Hell 裡 `won === bid` 後立刻從搶墩切換為「極致避墩（丟出安全高張脫手）」；破功（`won > bid`）時在 `penalty` 制改採止血少吃，在 `standard/squared` 制則攻擊尚未爆墩的總分領先對手。將 `fastSmartPick` 模擬叫墩、已出大牌升格（Boss Card Tracking）、32 世界斷門 CRN 與 ≤3 墩精確搜尋集中給 L6，使 L1–L6 在 Duplicate 2 Hi + 2 Lo 1,800 副牌測試中達成嚴格單調遞增且 L6 P95 僅 0.88ms。
4. **冷卻期策略**：依總控窗口指示，本次完成本機 Git 初始提交與 6 道驗收，**暫不執行 `gh repo create`**，待冷卻期結束由總控統一補發布。

## ⭐ 第三層：核心決策與踩坑解法

- **題庫 Hook Rule 驗證**：`p3-force-over` 初稿叫墩總和恰好等於 `k` 被 `test-properties.mjs` 當場攔下（修正為欠叫 `2/3`）；`p4-under-trump` 初稿第 2 墩由 Seat 0 領出黑桃卻給 Seat 1 紅心導致輪次不符，已補上 `SA` 讓 Seat 1 合法接領第 3 墩。
- **`stability-lint --strict` 零警告**：`navigator.clipboard.writeText()` 採 `try/catch`＋`.then(...).catch(...)` 鏈式寫法，通過嚴格模式 0 error / 0 warn。
- **意見許願箱白名單**：`offline.html` 檢驗與 `history.mjs` 歸檔檢查皆同步放行 `https://peterkuo.github.io/webApps/` 與 `https://peterkuo.github.io/webApps/feedback/?...` 精確前綴，其餘外部 `href`/`src` 維持嚴格禁止。
- **`offline.html` 排除 `p2p-net.js` 的啟動空值防護**：Gate 6 實機以 `file://` 打開 `offline.html` 時，當場抓到 `parseStartupParams()` 呼叫 `P2P.normalizeRoomCode()` 拋錯導致手牌 0 張；已改為 `const P2P = window.OhHellP2P || null;` 搭配本地 `normRoom()` 備援函式並通過重驗。

## 📥 第四層：近期收件區

- 2026-12-25：完成 `oh-hell` v001 全功能實作、18 語系、10 題題庫、6 道品質驗收與本機 Git 初始提交。待 GitHub 建倉冷卻結束後補發布並同步 `webApps`。
