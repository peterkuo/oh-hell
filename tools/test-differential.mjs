// Gate 1: Independent Reference Model Differential Testing (zero shared logic with oh-hell-core.js)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../oh-hell-core.js');

// Independent minimal Oh Hell reference model
function refSuit(id) { return Math.floor(id / 13); }
function refRank(id) { const f = id % 13; return f === 0 ? 14 : f + 1; }
function refScore(bid, won, mode) {
  if (won === bid) {
    return mode === 'squared' ? 10 + bid * bid : 10 + bid;
  }
  return mode === 'penalty' ? -Math.abs(won - bid) * 2 : 0;
}
function refWinner(plays, trump) {
  const lead = refSuit(plays[0].card);
  let best = plays[0];
  for (let i = 1; i < plays.length; i++) {
    const p = plays[i];
    const bs = refSuit(best.card), ps = refSuit(p.card);
    if (trump >= 0 && ps === trump && bs !== trump) best = p;
    else if (trump >= 0 && ps === trump && bs === trump && refRank(p.card) > refRank(best.card)) best = p;
    else if (bs !== trump && ps === lead && refRank(p.card) > refRank(best.card)) best = p;
  }
  return best.seat;
}
function refLadder(n, mode, cap) {
  const safe = Math.floor(51 / n);
  const peak = (mode === '1_max' && n === 4 && cap === 13) ? 13 : Math.max(2, Math.min(cap, safe));
  const out = [];
  if (mode === '5_1') for (let k = Math.min(5, safe); k >= 1; k--) out.push(k);
  else if (mode === '1_7_1') {
    for (let k = 1; k <= peak; k++) out.push(k);
    for (let k = peak - 1; k >= 1; k--) out.push(k);
  } else if (mode === '1_max') {
    for (let k = 1; k <= peak; k++) out.push(k);
  } else {
    for (let k = peak; k >= 1; k--) out.push(k);
    for (let k = 2; k <= peak; k++) out.push(k);
  }
  return out;
}

const rng = C.mulberry32(20261225);
let totalRounds = 0;

// 1. Ladder & NT boundary differential check across 3..6 players
for (const n of [3, 4, 5, 6]) {
  for (const mode of ['7_1_7', '1_7_1', '1_max', '5_1']) {
    for (const cap of [7, 10, 13]) {
      const nr = C.normalizeRules({ numPlayers: n, ladderMode: mode, maxCap: cap });
      const actual = C.buildLadder(nr);
      const expected = refLadder(n, mode, nr.maxCap);
      assert.deepEqual(actual, expected, `Ladder mismatch n=${n} mode=${mode} cap=${cap}`);
      for (const k of actual) {
        if (k * n < 52) assert.ok(k <= Math.floor(51 / n), 'Must reserve 1 trump flip card');
        else assert.equal(k * n, 52, 'Only exact 52-card deal allowed for NT');
      }
    }
  }
}

// 2. Full randomized differential simulation across 1,600 rounds
const modes = ['standard', 'squared', 'penalty'];
const counts = [3, 4, 5, 6];
for (let i = 0; i < 1600; i++) {
  const n = counts[i % counts.length];
  const scoringMode = modes[i % modes.length];
  const hookRule = (i % 5) !== 0;
  const allowNT = n === 4 && i % 25 === 0;
  const rules = {
    numPlayers: n,
    ladderMode: allowNT ? '1_max' : '7_1_7',
    maxCap: allowNT ? 13 : 7,
    scoringMode,
    hookRule,
    blindOneCard: (i % 7) === 0
  };
  const k = allowNT ? 13 : (1 + (i % Math.min(7, Math.floor(51 / n))));
  const dealer = i % n;
  const st = C.createRound({ rules, k, dealer, rng });

  if (k * n === 52) {
    assert.equal(st.trumpCard, null, 'NT round must have null trumpCard');
    assert.equal(st.trumpSuit, -1, 'NT round must have trumpSuit=-1');
  } else {
    assert.ok(st.trumpCard >= 0 && st.trumpCard < 52);
    assert.equal(st.trumpSuit, refSuit(st.trumpCard));
  }

  // Bidding phase differential
  const refBids = new Array(n).fill(null);
  let placed = 0;
  while (st.phase === 'bidding') {
    const s = st.turn;
    const expectedForbidden = (hookRule && s === dealer && placed === n - 1)
      ? (() => { const f = k - refBids.reduce((a, b) => a + (b ?? 0), 0); return f >= 0 && f <= k ? f : null; })()
      : null;
    assert.equal(C.getForbiddenBid(st, s), expectedForbidden, 'Forbidden bid mismatch');
    const legal = C.getLegalBids(st, s);
    if (expectedForbidden !== null) {
      assert.ok(!legal.includes(expectedForbidden), 'Legal bids must omit Hook forbidden');
      assert.throws(() => C.submitBid(st, s, expectedForbidden));
    }
    const pick = legal[Math.floor(rng() * legal.length)];
    refBids[s] = pick;
    placed++;
    C.submitBid(st, s, pick);
  }
  if (hookRule) {
    const sum = refBids.reduce((a, b) => a + b, 0);
    assert.notEqual(sum, k, 'Hook Rule invariant broken: sum(bids) === k');
  }

  // Playing phase differential
  const refWon = new Array(n).fill(0);
  const handsCopy = st.hands.map(h => h.slice());
  let refTurn = (dealer + 1) % n;
  for (let t = 0; t < k; t++) {
    const trick = [];
    for (let p = 0; p < n; p++) {
      assert.equal(st.turn, refTurn, 'Turn mismatch');
      const hand = handsCopy[refTurn];
      const leadSuit = trick.length > 0 ? refSuit(trick[0].card) : -1;
      const follow = leadSuit >= 0 ? hand.filter(c => refSuit(c) === leadSuit) : [];
      const refLegal = follow.length > 0 ? follow : hand;
      const actLegal = C.getLegalCards(st, refTurn);
      assert.deepEqual(actLegal.slice().sort((a, b) => a - b), refLegal.slice().sort((a, b) => a - b), 'Legal cards mismatch');

      const card = refLegal[Math.floor(rng() * refLegal.length)];
      handsCopy[refTurn].splice(handsCopy[refTurn].indexOf(card), 1);
      trick.push({ seat: refTurn, card });
      C.playCard(st, refTurn, card);
      refTurn = (refTurn + 1) % n;
    }
    const winSeat = refWinner(trick, st.trumpSuit);
    refWon[winSeat]++;
    refTurn = winSeat;
  }

  assert.equal(refWon.reduce((a, b) => a + b, 0), k, 'Total tricks won must equal k');
  assert.ok(st.phase === 'round_end' || st.phase === 'match_end');
  for (let s = 0; s < n; s++) {
    const expectedScore = refScore(refBids[s], refWon[s], scoringMode);
    assert.equal(Object.is(st.matchScores[s], -0), false, 'Score must never be -0');
    assert.equal(st.matchScores[s], expectedScore, `Score mismatch mode=${scoringMode} b=${refBids[s]} w=${refWon[s]}`);
  }
  totalRounds++;
}

console.log(`PASS differential: ${totalRounds} rounds verified against independent reference model (3-6P, all ladders, NT, Hook Rule, blind, 3 scoring modes).`);
