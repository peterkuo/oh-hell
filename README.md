# Oh Hell Classic

Play online: https://peterkuo.github.io/oh-hell/

A zero-dependency, offline-ready **3–6 player exact-bid trick-taking card game** (Oh Hell / Nomination Whist) featuring **dynamic round ladders (7→1→7 default)**, **Hook Rule (Screw the Dealer)**, **3 classic scoring modes**, optional **1-card Blind Forehead bidding**, **Lv.1–6 AI**, **trump-top card tracker**, **real-time Eval**, **10 curated puzzles**, **zero-trust Mental Poker (SRA) P2P**, and **standalone offline HTML**.

## Features

- **3–6 Dynamic Seats & Flexible Human/AI Mix**: Default 4-player table; play with 1–6 humans + AI fill across Solo vs AI, Pass & Play (with full-screen anti-peek curtain), or zero-CDN Online P2P (4-char room code, QR code, up to 8 read-only spectators).
- **Complete Oh Hell Rules & Variants (synced end-to-end)**:
  - **Round Ladders**: `7 → 1 → 7` (13 rounds, default), `1 → 7 → 1`, `1 → Max` (clamped to `Math.floor(51 / N)` to always leave 1 card for trump flip; optional 4-player `13`-card No-Trump finale), and Quick `5 → 1`.
  - **Trump Flip & Hook Rule (Screw the Dealer)**: Flips 1 public card for trump (or NT if all 52 cards are dealt). The dealer cannot bid the value that makes total bids equal the round trick count (`forbidden = k - sum(otherBids)`).
  - **3 Scoring Modes**: Standard (`10 + bid` on exact hit / `0` on miss), Squared (`10 + bid² / 0`), and Penalty (`10 + bid` / `−2 × |won − bid|`).
  - **Blind 1-Card Forehead Variant**: Optional toggle for 1-card rounds where players see everyone else's card and trump—never their own—during bidding!
  - All rule flags encode into `OHHELL-RECORD v1`, share URLs, puzzles, P2P lobbies, and AI scoring.
- **Zero-Trust Mental Poker (SRA) P2P**: 257-bit safe-prime commutative encryption handles Mode A private hands + Mode B public trump flip (`flipNextPublicCard`) + post-round proof verification. Spectators receive sanitized public state only. AI seats in online rooms run transparently on the host device.
- **Strictly Isolated Human-Ceiling AI (Lv.1–6) & `◎ Eval`**: Never peeks at concealed cards. Features exact enumeration for blind 1-card bidding, scoring-mode EV bidding with overbid/underbid pressure adjustments, dual-direction trick play (aggressive pursuit vs safe high-card dumping once exact bid is hit), busted spoiler / stop-loss logic, void-constrained CRN determinization, promoted boss tracking, and exact 3-trick endgame search.
- **Desktop Dual-Pane & Mobile 4-Tab Layout**: Desktop single-page dual-pane (`1280×800`); mobile full-viewport table (`390×844`) with 4 lightweight bottom tabs (**Table / Tracker / Record / Eval**), 0px horizontal overflow, and Trump suit pinned at the top of the 4×13 tracker matrix.
- **10 Tactical Puzzles & `OHHELL-RECORD v1`**: Save, copy, download `.txt`, or paste a record directly to restore. Undo is always accepted vs AI, and uses accept/decline consent between humans.
- **Pure SVG Cards & 4 Felt Themes**: Large corner indices, colorblind-friendly 4-color suits, Pine / Linen / Navy / Dark themes, 18 languages, standalone offline HTML (`Ctrl+S` / `⌘S`).
- **Free Casual Play Only**: Virtual points only—no real money, deposits, or gambling.

## Add to Home Screen & Offline Use

- **iPhone / iPad (Safari)**: Tap **Share → Add to Home Screen → Add**.
- **Android (Chrome)**: Open the **⋮** menu and choose **Install** or **Add to Home screen**.
- **Offline HTML**: Use **? → Download offline HTML** (or `Ctrl+S` / `⌘S`) to save a single self-contained file. Online P2P requires the web version.

## Privacy & Analytics

- Local preferences and separate solo/multiplayer scoreboards stay in browser storage only.
- On the live GitHub Pages site only, anonymous page-view counts go to GoatCounter (`taione.goatcounter.com`) with no URL query strings, room codes, or card data. Offline files and local previews send no analytics.

## Author & License

Written under the pen name **TaiOne**, which sounds like Taiwan. Released under the [MIT License](LICENSE).

## Development & Verification

```sh
node tools/gen-icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node ../webapp-kit/tools/stability-lint.mjs oh-hell --strict
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node tools/test-e2e-edge.mjs
```
