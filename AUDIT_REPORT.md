# Oh Hell Classic (`oh-hell`) — 6-Gate Quality Audit Report (`v001`)

Date: 2026-12-25
App Version: `v001` (`by TaiOne`, MIT License)
Scope: Independent local build & initial Git commit (GitHub repo creation held for rate-limit cooldown)

## Summary Matrix

| Gate | Check | Result | Key Metrics |
| --- | --- | --- | --- |
| Static | `node --test tools/verify.mjs` | **PASS** | 17/17 tests passed (18 languages, no dup IDs, R042 + feedback whitelist, SW precache, GoatCounter isolation, history guard, QR call, 52-card codec) |
| Lint | `stability-lint.mjs oh-hell --strict` | **PASS** | 0 error(s), 0 warn(s) |
| Gate 1 | `tools/test-differential.mjs` | **PASS** | 1,600 randomized rounds vs independent reference model (3–6P, all ladders, NT 52-card round, Hook Rule, blind 1-card, 3 scoring modes) |
| Gate 2 | `tools/test-properties.mjs` | **PASS** | 10/10 unique-card puzzles, 200 property trials (vision isolation, blind forehead privacy, `cloneState`/undo symmetry, phase lock, `OHHELL-RECORD v1` round-trip, `-0` guard) |
| Gate 3 | `tools/calibrate-levels.mjs` | **PASS** | Duplicate 2 Hi + 2 Lo rotating seats (1,800 rounds, 0% illegal): L2>L1 `+1.69` (`44.9% vs 28.5%`), L3>L2 `+0.57` (`48.1% vs 43.9%`), L4>L3 `+0.24` (`44.7% vs 42.6%`), L5>L4 `+1.15` (`58.6% vs 48.5%`), L6>L5 `+0.27` (`60.3% vs 56.8%`); P95 ms: L1=`0`, L2=`0`, L3=`0`, L4=`0`, L5=`0.33`, L6=`0.88` |
| Gate 4 | `tools/test-mutation.mjs` | **PASS** | 12/12 P0/P1 mutations KILLED (100%) |
| Gate 5 | `tools/test-crypto-p2p.mjs` | **PASS** | 257-bit SRA Mode A + Mode B `flipNextPublicCard()` (3–6P), blind 1-card forehead seal, tamper detection, handover export/import, spectator zero-leak & malformed `state_sync` guard |
| Gate 6 | `tools/test-e2e-edge.mjs` | **PASS** | Real Headless Edge CDP: Desktop `1280×800` (0px overflow), Mobile `390×844` (0px overflow), Arabic RTL `390×844` (0px overflow), 4-tab selection preservation, Hook Rule disabled button, Blind 1-card 3 opponent cards, QR `<svg>` `184×184`, `OHHELL-RECORD v1` restore, dual-window P2P SRA (`cryptoProofOk=true`), standalone `file://` `offline.html` (7 SVGs), **0 console/page errors** |

## Poker Constitution Checklist (10/10)

1. Dynamic 3–6 seats (default 4P), flexible human/AI fill (Lv.1–Lv.6): **PASS**
2. Undo iron rule (instant vs AI; request→accept/decline between humans; `↶ 悔棋 │ ↷ 前進`, no `重做`): **PASS**
3. Zero-trust Mental Poker 257-bit SRA (`Mode A` private deal + `Mode B` trump flip + blind seal + proof verification): **PASS**
4. Human-ceiling AI with strict `visibleState` isolation + L1–L6 calibration: **PASS**
5. Real-time `◎ 評估` (bid hit%/EV + Hook guidance + win/avoid/busted play modes; no `讓子`): **PASS**
6. End-to-end variant sync (ladder, max cap / NT, scoring mode, Hook Rule, blind 1-card forehead): **PASS**
7. `OHHELL-RECORD v1` save/load/paste + 10 curated tactical puzzles + share links & QR: **PASS**
8. Desktop single-page dual-pane + mobile full-viewport 4 light tabs + Pass & Play anti-peek curtain: **PASS**
9. Pure SVG cards (4-color option) + 4 felt themes + separate solo/multi local scoreboards: **PASS**
10. Free casual play only (virtual points, zero real money/gambling): **PASS**

## Known Limits / Pending Physical Checks

- WebRTC P2P requires live internet signaling (`wss://0.peerjs.com`); same-browser BroadcastChannel and offline single-file HTML work locally without signaling.
- Real iOS Safari / Android Chrome Home Screen install & virtual keyboard scroll tests remain pending physical device verification after GitHub Pages deployment.
- GitHub repository creation and Pages publication are intentionally deferred until rate-limit cooldown clears.
