// Gate 3: Duplicate 2 Hi + 2 Lo Rotating-Seat L1-L6 Monotonic Calibration & P95 Latency Gate
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../oh-hell-core.js');
const AI = require('../oh-hell-ai.js');

function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}

function playSeatSwapRound(hands, trumpCard, k, dealer, rules, seatLevels, timingsByLv, seedBase) {
  const st = C.createRound({
    rules,
    k,
    dealer,
    hands: hands.map(h => h.slice()),
    trumpCard,
    matchScores: [0, 0, 0, 0]
  });
  while (st.phase === 'bidding') {
    const s = st.turn;
    const lv = seatLevels[s];
    const vs = C.createVisibleState(st, s);
    const bid = AI.chooseBid(vs, lv, { rng: C.mulberry32(seedBase + s * 17 + lv * 3) });
    const legal = C.getLegalBids(st, s);
    assert.ok(legal.includes(bid), `Illegal bid ${bid} from Lv.${lv}`);
    C.submitBid(st, s, bid);
  }
  while (st.phase === 'playing') {
    const s = st.turn;
    const lv = seatLevels[s];
    const vs = C.createVisibleState(st, s);
    const t0 = performance.now();
    const card = AI.chooseCard(vs, lv, { rng: C.mulberry32(seedBase + st.trickNo * 97 + s * 31 + lv * 7) });
    const dt = performance.now() - t0;
    timingsByLv[lv].push(dt);
    const legal = C.getLegalCards(st, s);
    assert.ok(legal.includes(card), `Illegal card from Lv.${lv}`);
    C.playCard(st, s, card);
  }
  return st.lastRoundScore;
}

// Same-table 2 Hi + 2 Lo Duplicate seat-swap ([hi, lo, hi, lo] vs [lo, hi, lo, hi])!
const PAIRS = [[2, 1], [3, 2], [4, 3], [5, 4], [6, 5]];
const DEALS_PER_PAIR = 180; // 360 duplicate rounds per pair = 1,800 total rounds across k=2..7
const rules = C.RULE_PRESETS.classic;
const timingsByLv = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
const summary = [];
const failures = [];

for (const [hi, lo] of PAIRS) {
  let hiScore = 0, loScore = 0;
  let hiHits = 0, loHits = 0;
  const dealRng = C.mulberry32(55000 + hi * 1000 + lo * 100);
  for (let d = 0; d < DEALS_PER_PAIR; d++) {
    const k = 2 + (d % 6); // balanced trick counts 2..7
    const dealer = d % 4;
    const base = C.createRound({ rules, k, dealer, rng: dealRng });
    const resA = playSeatSwapRound(base.initialHands, base.trumpCard, k, dealer, rules, [hi, lo, hi, lo], timingsByLv, 7000 + d * 19);
    const resB = playSeatSwapRound(base.initialHands, base.trumpCard, k, dealer, rules, [lo, hi, lo, hi], timingsByLv, 7000 + d * 19);
    for (let s = 0; s < 4; s++) {
      if (s % 2 === 0) { hiScore += resA[s].delta; hiHits += resA[s].hit ? 1 : 0; loScore += resB[s].delta; loHits += resB[s].hit ? 1 : 0; }
      else { loScore += resA[s].delta; loHits += resA[s].hit ? 1 : 0; hiScore += resB[s].delta; hiHits += resB[s].hit ? 1 : 0; }
    }
  }
  const seatCount = DEALS_PER_PAIR * 4;
  const avgEv = (hiScore - loScore) / seatCount;
  const hiHitRate = (hiHits / seatCount) * 100;
  const loHitRate = (loHits / seatCount) * 100;
  summary.push({ hi, lo, avgEv: Number(avgEv.toFixed(2)), hiHitRate: Number(hiHitRate.toFixed(1)), loHitRate: Number(loHitRate.toFixed(1)) });
  if (!(avgEv > 0)) failures.push(`Lv.${hi} vs Lv.${lo} avgEV=${avgEv.toFixed(2)} must be > 0`);
}

const p95 = {};
for (let lv = 1; lv <= 6; lv++) {
  p95[lv] = Number(percentile(timingsByLv[lv], 95).toFixed(2));
  const limit = lv === 6 ? 1000 : 400;
  if (p95[lv] > limit) failures.push(`P95 exceeded for Lv.${lv}: ${p95[lv]}ms > ${limit}ms`);
}

console.log(`${failures.length ? 'FAIL' : 'PASS'} calibrate-levels (Duplicate 2 Hi + 2 Lo seat-swap, 1800 rounds, 0% illegal):`);
for (const s of summary) {
  console.log(`  Lv.${s.hi} vs Lv.${s.lo}: avgEV=${s.avgEv >= 0 ? '+' : ''}${s.avgEv} hit=${s.hiHitRate}% vs ${s.loHitRate}%`);
}
console.log(`  P95 ms: L1=${p95[1]} L2=${p95[2]} L3=${p95[3]} L4=${p95[4]} L5=${p95[5]} L6=${p95[6]}`);
if (failures.length) {
  for (const f of failures) console.error('  ERROR:', f);
  process.exit(1);
}
