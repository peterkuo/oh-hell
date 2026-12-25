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
