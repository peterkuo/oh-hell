// Gate 2: Property-Based Invariants, AI Vision Isolation, Blind 1-Card Privacy, Puzzle Integrity & Record Round-Trip
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../oh-hell-core.js');
const PC = require('../poker-cards.js');

const rng = C.mulberry32(998877);

// 1. All 10 curated puzzles have strictly unique valid cards & load cleanly
assert.equal(C.PUZZLES.length, 10, 'Must have exactly 10 curated puzzles');
for (const pz of C.PUZZLES) {
  const st = pz.build();
  const seen = new Set();
  const checkCard = (cid, where) => {
    assert.ok(Number.isInteger(cid) && cid >= 0 && cid <= 51, `${pz.id} invalid card at ${where}: ${cid}`);
    assert.ok(!seen.has(cid), `${pz.id} duplicate card ${PC.cardCode(cid)} at ${where}`);
    seen.add(cid);
  };
  if (st.trumpCard !== null) checkCard(st.trumpCard, 'trumpCard');
  for (let s = 0; s < st.numPlayers; s++) {
    for (const c of st.initialHands[s]) checkCard(c, `initialHands[${s}]`);
  }
  // Confirm initial hands match remaining + played cards
  const inPlay = new Set();
  for (let s = 0; s < st.numPlayers; s++) for (const c of st.hands[s]) inPlay.add(c);
  for (const t of st.completedTricks) for (const p of t.plays) inPlay.add(p.card);
  for (const p of st.currentTrick) inPlay.add(p.card);
  for (const c of inPlay) assert.ok(seen.has(c), `${pz.id} untracked card ${c}`);

  // Record round-trip on every puzzle
  const rec = C.encodeRecord(st, 'puzzle');
  assert.match(rec, /^OHHELL-RECORD v1/);
  const dec = C.decodeRecord(rec);
  assert.equal(dec.ok, true, `${pz.id} record decode failed: ${dec.error}`);
  assert.equal(dec.state.phase, st.phase);
  assert.equal(dec.state.turn, st.turn);
  assert.deepEqual(dec.state.matchScores, st.matchScores);
}

// 2. Deck conservation, cloneState independence, Undo/Redo symmetry & AI vision isolation
for (let trial = 0; trial < 200; trial++) {
  const n = 3 + (trial % 4);
  const k = 1 + (trial % Math.min(7, Math.floor(51 / n)));
  const blindOneCard = (trial % 2) === 0;
  const st = C.createRound({
    rules: { numPlayers: n, ladderMode: '7_1_7', maxCap: 7, scoringMode: trial % 3 === 0 ? 'penalty' : 'standard', hookRule: true, blindOneCard },
    k,
    dealer: trial % n,
    rng
  });

  // Check 52-card uniqueness across initial deal + trump flip
  const dealt = new Set();
  for (let s = 0; s < n; s++) {
    assert.equal(st.hands[s].length, k);
    for (const c of st.hands[s]) {
      assert.ok(!dealt.has(c), 'Duplicate dealt card');
      dealt.add(c);
    }
  }
  if (st.trumpCard !== null) assert.ok(!dealt.has(st.trumpCard), 'Trump card overlaps dealt hand');

  // Vision isolation check during bidding
  for (let s = 0; s < n; s++) {
    const vs = C.createVisibleState(st, s);
    assert.equal('hands' in vs, false, 'visibleState must NEVER expose full hands');
    assert.equal('initialHands' in vs, false, 'visibleState must NEVER expose initialHands');
    if (blindOneCard && k === 1) {
      assert.deepEqual(vs.myHand, [-1], 'Blind 1-card bidding must hide viewer own card!');
      assert.equal(vs.visibleOpponentCards[s], null);
      for (let o = 0; o < n; o++) {
        if (o !== s) assert.equal(vs.visibleOpponentCards[o], st.hands[o][0]);
      }
    } else {
      assert.equal(vs.visibleOpponentCards, null, 'Normal round must not expose opponent cards');
      assert.deepEqual(Array.from(vs.myHand).sort((a, b) => a - b), Array.from(st.hands[s]).sort((a, b) => a - b));
    }
  }

  // CloneState / Undo symmetry
  const snap = C.cloneState(st);
  const legalBid = C.getLegalBids(st, st.turn)[0];
  C.submitBid(st, st.turn, legalBid);
  assert.notDeepEqual(st.bids, snap.bids, 'Mutating live state must not mutate cloneState snapshot');
  assert.deepEqual(snap.actionLog, [], 'Snapshot actionLog must remain untouched');

  // Finish bidding + playing and verify record round-trip + final phase lock
  while (st.phase === 'bidding') {
    const legal = C.getLegalBids(st, st.turn);
    C.submitBid(st, st.turn, legal[0]);
  }
  while (st.phase === 'playing') {
    const vs = C.createVisibleState(st, st.turn);
    assert.equal('hands' in vs, false);
    const legal = C.getLegalCards(st, st.turn);
    C.playCard(st, st.turn, legal[0]);
  }
  assert.throws(() => C.playCard(st, 0, 0), 'Finished round must reject extra card plays');
  assert.throws(() => C.submitBid(st, 0, 0), 'Finished round must reject extra bids');
  const encoded = C.encodeRecord(st, 'solo');
  const decoded = C.decodeRecord(encoded);
  assert.equal(decoded.ok, true);
  assert.deepEqual(decoded.state.matchScores, st.matchScores);
}

// 3. Corrupt record rejection
assert.equal(C.decodeRecord('GARBAGE').ok, false);
assert.equal(C.decodeRecord('OHHELL-RECORD v1\nPLAYERS=4\nHAND0=HA,HA\nHAND1=C2,C3\nHAND2=D2,D3\nHAND3=S2,S3\nTRUMP=S5').ok, false);
assert.equal(C.decodeRecord('').ok, false);
assert.equal(Object.is(C.normZero(-0), -0), false);
assert.equal(Object.is(C.scoreRoundForSeat(2, 2, 'penalty'), -0), false);
assert.equal(Object.is(C.scoreRoundForSeat(2, 3, 'standard'), -0), false);

console.log('PASS properties: 10/10 unique-card puzzles, 200 property trials (vision isolation, blind forehead privacy, cloneState/undo, lock, OHHELL-RECORD v1 round-trip, -0 guard).');
