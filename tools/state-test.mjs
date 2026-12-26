/*
 * Oh Hell Classic — 1,000-game headless state-machine stress test & invariants verifier.
 * Covers KNOWN_BUGS #1-#34: idempotent reqId, stale seq drop, controllerEpoch handover,
 * Undo monotonic seq, serialization symmetry, strict info isolation (normal + blind 1-card
 * + spectator + P2P filterForSpectator without MentalPoker), 52-card conservation, Hook Rule,
 * -0/NaN/falsy guards, full multi-round matches, and heap stability.
 * Run: node tools/state-test.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Invariants, runStressTest } from '../../webapp-kit/tools/shared-invariants.mjs';

const require = createRequire(import.meta.url);
const C = require('../oh-hell-core.js');
const AI = require('../oh-hell-ai.js');
const PC = require('../poker-cards.js');
const P2P = require('../p2p-net.js');

const SECRET_KEYS = [
  'holeCards', 'hand', 'initialHands', 'actionLog', 'seenReqIds',
  'undoStack', 'redoStack', 'seed', 'deck', 'wall', 'stock',
  'uraInd', 'rinshan', 'swapSelected', 'proof', 'lastProofBundle',
  'visibleOpponentCards'
];

const LADDER_MODES = ['7_1_7', '1_7_1', '1_max', '5_1'];
const SCORING_MODES = ['standard', 'squared', 'penalty'];

function countUniqueCards(state) {
  const seen = new Set();
  const add = (cid, where) => {
    assert.equal(Number.isInteger(cid) && cid >= 0 && cid <= 51, true, `Invalid card ${cid} at ${where}`);
    assert.equal(seen.has(cid), false, `Duplicate card ${PC.cardCode(cid)} at ${where}`);
    seen.add(cid);
  };
  if (state.trumpCard !== null && state.trumpCard !== undefined) add(state.trumpCard, 'trumpCard');
  for (let s = 0; s < state.numPlayers; s++) {
    const h = state.hands[s];
    assert.equal(Array.isArray(h), true, `hands[${s}] must be array`);
    for (const c of h) add(c, `hands[${s}]`);
  }
  for (const p of state.currentTrick) add(p.card, 'currentTrick');
  for (const t of state.completedTricks) {
    for (const p of t.plays) add(p.card, `completedTricks[${t.trickNo}]`);
  }
  return seen.size;
}

function assertNoNegZero(val, label) {
  if (typeof val === 'number') {
    assert.equal(Number.isFinite(val), true, `Non-finite number at ${label}: ${val}`);
    assert.equal(Number.isInteger(val), true, `Non-integer score at ${label}: ${val}`);
    assert.equal(Object.is(val, -0), false, `Negative zero at ${label}`);
  }
}

function assertSanitized(state, viewerSeat) {
  const payload = C.sanitizeStateForPlayer(state, viewerSeat);
  assert.ok(payload && typeof payload === 'object');
  const isSpec = !Number.isInteger(viewerSeat) || viewerSeat < 0;
  const blindBid = C.isBlindBiddingRound(state);

  for (const badKey of ['initialHands', 'actionLog', 'seenReqIds', 'undoStack', 'redoStack', 'seed', 'deck', 'proof', 'lastProofBundle', 'visibleOpponentCards']) {
    assert.equal(badKey in payload, false, `Sanitized payload leaked key: ${badKey}`);
  }
  assert.equal(payload.hands.length, state.numPlayers);
  for (let s = 0; s < state.numPlayers; s++) {
    assert.equal(payload.handCounts[s], state.hands[s].length);
    if (isSpec) {
      assert.equal(payload.hands[s].every(c => c === -1), true, `Spectator saw card at seat ${s}`);
    } else if (blindBid) {
      if (s === viewerSeat) {
        assert.equal(payload.hands[s].every(c => c === -1), true, 'Blind bidder saw own card');
      }
    } else if (s !== viewerSeat) {
      assert.equal(payload.hands[s].every(c => c === -1), true, `Player ${viewerSeat} saw opponent seat ${s} hand`);
    }
  }
  return payload;
}

// ---------------------------------------------------------------------------
// A. Targeted edge-case unit assertions before the 1,000-game stress test
// ---------------------------------------------------------------------------
{
  // normalizeRules NaN/float/Infinity guards
  const nr = C.normalizeRules({ numPlayers: 3.9, maxCap: NaN, ladderMode: '7_1_7', scoringMode: 'standard' });
  assert.equal(nr.numPlayers, 3);
  assert.equal(nr.maxCap, 7);
  const nr2 = C.normalizeRules({ numPlayers: Infinity, maxCap: Infinity });
  assert.equal(nr2.numPlayers, 4);
  assert.equal(nr2.maxCap, 7);

  // submitBid rejects null/false/''/NaN/Infinity/float
  const s0 = C.createMatch({ rules: { numPlayers: 4, ladderMode: '5_1', maxCap: 5, scoringMode: 'standard', hookRule: true, blindOneCard: false }, rng: C.mulberry32(7) });
  for (const badBid of [null, false, true, '', '0', NaN, Infinity, 1.5, -1, 99]) {
    assert.throws(() => C.submitBid(s0, s0.turn, badBid), `submitBid must reject ${String(badBid)}`);
  }
  assert.throws(() => C.submitBid(s0, 1.5, 0));

  // decodeRecord rejects malformed empty token '0:'
  const validRec = C.encodeRecord(s0, 'solo');
  assert.equal(C.decodeRecord(validRec + '\n').ok, true);
  const badRec = validRec.replace(/^BIDS=.*$/m, 'BIDS=1:');
  assert.equal(C.decodeRecord(badRec).ok, false, 'decodeRecord must reject BIDS=1:');

  // finalizeRound idempotency (calling twice must not double-add scores)
  const sFin = C.createRound({
    rules: { numPlayers: 4, ladderMode: '5_1', maxCap: 5, scoringMode: 'penalty', hookRule: true, blindOneCard: false },
    k: 1, dealer: 0, rng: C.mulberry32(11)
  });
  while (sFin.phase === 'bidding') C.submitBid(sFin, sFin.turn, C.getLegalBids(sFin, sFin.turn)[0]);
  while (sFin.phase === 'playing') C.playCard(sFin, sFin.turn, C.getLegalCards(sFin, sFin.turn)[0]);
  const scoresAfterEnd = sFin.matchScores.slice();
  C.finalizeRound(sFin);
  assert.deepEqual(sFin.matchScores, scoresAfterEnd, 'finalizeRound must be idempotent');

  // applyAction checks reqId / seq / controllerEpoch BEFORE terminal phase
  const dupRes = C.applyAction(sFin, { type: 'play', seat: 0, card: 0, seq: sFin.seq - 1 });
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.reason, 'stale_seq', 'stale_seq must be checked before phase check');
  C.bumpControllerEpoch(sFin);
  const epochRes = C.applyAction(sFin, { type: 'play', seat: 0, card: 0, controllerEpoch: sFin.controllerEpoch - 1 });
  assert.equal(epochRes.ok, false);
  assert.equal(epochRes.reason, 'stale_epoch', 'stale_epoch must be checked before phase check');

  // applyAction Undo restores snapshot with strictly increasing seq
  const sUndo = C.createMatch({ rng: C.mulberry32(19) });
  const snap0 = C.cloneState(sUndo);
  const b0 = C.getLegalBids(sUndo, sUndo.turn)[0];
  assert.equal(C.applyAction(sUndo, { type: 'bid', seat: sUndo.turn, bid: b0, reqId: 'u_b0' }).ok, true);
  assert.equal(C.applyAction(sUndo, { type: 'bid', seat: sUndo.turn, bid: b0, reqId: 'u_b0' }).reason, 'duplicate');
  const seqBeforeUndo = sUndo.seq;
  const undoRes = C.applyAction(sUndo, { type: 'undo', snapshot: snap0, reqId: 'u_undo1' });
  assert.equal(undoRes.ok, true);
  assert.equal(undoRes.state.seq, seqBeforeUndo + 1, 'Undo must advance seq monotonically');
  assert.deepEqual(undoRes.state.bids, snap0.bids);

  // Blind 1-card spectator isolation in createVisibleState & sanitizeStateForPlayer
  const sBlind = C.createRound({
    rules: { numPlayers: 4, ladderMode: '5_1', maxCap: 5, scoringMode: 'standard', hookRule: true, blindOneCard: true },
    k: 1, dealer: 0, rng: C.mulberry32(23)
  });
  const specVis = C.createVisibleState(sBlind, -1);
  assert.equal(specVis.visibleOpponentCards, null, 'Spectator visibleState must not reveal blind forehead cards');
  assertSanitized(sBlind, -1);
  assertSanitized(sBlind, 0);

  // P2P.filterForSpectator built-in blacklist works even without globalThis.MentalPoker
  const prevMP = globalThis.MentalPoker;
  delete globalThis.MentalPoker;
  try {
    assert.equal(P2P.filterForSpectator({ type: 'mp_card_key', scope: 'private', d: 'x' }), null);
    assert.equal(P2P.filterForSpectator({ type: 'mp_hand_private', cards: [1] }), null);
    assert.equal(P2P.filterForSpectator({ type: 'mp_key_handover', keys: {} }), null);
    assert.ok(P2P.filterForSpectator({ type: 'mp_card_key', scope: 'public', d: 'ok' }));
    const scrubbed = P2P.filterForSpectator({
      type: 'state_sync',
      state: {
        hands: [[1, 2], [3, 4]],
        initialHands: [[1, 2], [3, 4]],
        actionLog: [{ type: 'play', card: 1 }],
        seenReqIds: ['r1'],
        undoStack: [{}],
        redoStack: [{}],
        seed: 123,
        deck: [0, 1],
        proof: { secret: true },
        lastProofBundle: { secret: true },
        visibleOpponentCards: [1, 2]
      }
    });
    assert.deepEqual(scrubbed.state.hands, [[-1, -1], [-1, -1]]);
    for (const k of ['initialHands', 'actionLog', 'seenReqIds', 'undoStack', 'redoStack', 'seed', 'deck', 'proof', 'lastProofBundle', 'visibleOpponentCards']) {
      assert.equal(k in scrubbed.state, false, `filterForSpectator leaked ${k}`);
    }
  } finally {
    if (prevMP !== undefined) globalThis.MentalPoker = prevMP;
  }

  // Verify AI Lv.6 exact endgame search & blind 1-card enumeration never produce illegal moves
  const vsBlind = C.createVisibleState(sBlind, sBlind.turn);
  const blindBidPick = AI.chooseBid(vsBlind, 6, { rng: C.mulberry32(31) });
  assert.equal(C.getLegalBids(sBlind, sBlind.turn).includes(blindBidPick), true);
}

// ---------------------------------------------------------------------------
// B. 1,000-game headless stress test via shared-invariants.mjs
// ---------------------------------------------------------------------------
const adapter = {
  createGame(seed) {
    const numPlayers = 3 + (seed % 4); // 3..6
    const ladderMode = LADDER_MODES[seed % LADDER_MODES.length];
    const scoringMode = SCORING_MODES[seed % SCORING_MODES.length];
    const hookRule = (seed % 5) !== 0; // 80% Hook Rule ON, 20% OFF
    const blindOneCard = (seed % 2) === 0;
    const maxCap = (ladderMode === '1_max' && numPlayers === 4 && (seed % 3) === 0)
      ? 13
      : Math.min(7, C.maxTricksWithTrump(numPlayers));
    const rng = C.mulberry32(seed * 2654435761 >>> 0);

    // Mix full-match ladder games (for round_end -> next_round -> match_end) with single 1..max rounds
    const st = C.createMatch({
      rules: { numPlayers, ladderMode, maxCap, scoringMode, hookRule, blindOneCard },
      dealer: seed % numPlayers,
      rng
    });
    // Start half of the longer 7_1_7 matches near the end of the ladder so we hit match_end quickly too
    if (ladderMode === '7_1_7' && (seed % 3) === 0) {
      st.roundIndex = Math.max(0, st.ladder.length - 3);
      st.k = st.ladder[st.roundIndex];
      const fresh = C.createRound({
        rules: st.rules,
        ladder: st.ladder,
        roundIndex: st.roundIndex,
        dealer: seed % numPlayers,
        matchScores: new Array(numPlayers).fill(0),
        rng
      });
      return fresh;
    }
    return st;
  },

  isGameOver(state) {
    return state.phase === 'match_end';
  },

  getCurrentActor(state) {
    if (state.phase === 'bidding' || state.phase === 'playing') return state.turn;
    return state.dealer;
  },

  // Constant 52 iff every card in this round's active deal (hands + current + completed + trump) is accounted for & unique.
  getTotalResources(state) {
    const expectedThisRound = state.numPlayers * state.k + (state.trumpCard !== null && state.trumpCard !== undefined ? 1 : 0);
    const actualUnique = countUniqueCards(state);
    return 52 + (actualUnique - expectedThisRound);
  },

  generateRandomAction(state, actorId, actionSeed) {
    const rng = C.mulberry32(actionSeed >>> 0);
    if (state.phase === 'round_end') {
      return { type: 'next_round', seat: actorId, rngSeed: actionSeed >>> 0 };
    }
    if (state.phase === 'bidding') {
      const legal = C.getLegalBids(state, actorId);
      assert.ok(legal.length >= 1, 'At least 1 legal bid must always exist');
      // Mix real AI bids (L1..L6) with pure random legal bids
      if ((actionSeed % 4) === 0) {
        const vs = C.createVisibleState(state, actorId);
        const lv = 1 + (actionSeed % 6);
        const bid = AI.chooseBid(vs, lv, { rng });
        return { type: 'bid', seat: actorId, bid };
      }
      return { type: 'bid', seat: actorId, bid: legal[Math.floor(rng() * legal.length)] };
    }
    if (state.phase === 'playing') {
      const legal = C.getLegalCards(state, actorId);
      assert.ok(legal.length >= 1, 'At least 1 legal card must always exist');
      if ((actionSeed % 5) === 0) {
        const vs = C.createVisibleState(state, actorId);
        const lv = 1 + (actionSeed % 4); // keep 1,000-game suite snappy while exercising AI heuristics
        const card = AI.chooseCard(vs, lv, { rng });
        return { type: 'play', seat: actorId, card };
      }
      return { type: 'play', seat: actorId, card: legal[Math.floor(rng() * legal.length)] };
    }
    throw new Error(`Unexpected phase for action generation: ${state.phase}`);
  },

  applyAction(state, action) {
    if (action.type === 'next_round') {
      const curSeq = Number.isInteger(state.seq) ? state.seq : 0;
      const curEpoch = Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0;
      if (action.reqId && Array.isArray(state.seenReqIds) && state.seenReqIds.includes(action.reqId)) {
        return state;
      }
      if (typeof action.seq === 'number' && action.seq < curSeq) return state;
      if (typeof action.controllerEpoch === 'number' && action.controllerEpoch < curEpoch) return state;
      if (state.phase !== 'round_end') return state;
      const next = C.createNextRound(state, {
        rng: C.mulberry32((action.rngSeed || 1) >>> 0),
        seq: curSeq + 1,
        controllerEpoch: curEpoch
      });
      if (action.reqId) next.seenReqIds.push(action.reqId);
      return next;
    }

    const work = C.cloneState(state);
    const res = C.applyAction(work, action);
    if (!res.ok) return state;
    return res.state;
  },

  simulateReconnectTakeover(state) {
    const next = C.cloneState(state);
    const oldEpoch = next.controllerEpoch;
    C.bumpControllerEpoch(next);
    // Old epoch intent must be rejected immediately
    const rejected = C.applyAction(next, { type: 'bid', seat: next.turn, bid: 0, controllerEpoch: oldEpoch });
    assert.equal(rejected.ok, false);
    assert.equal(rejected.reason, 'stale_epoch');
    return next;
  },

  serialize(state) {
    return JSON.stringify(state);
  },

  deserialize(raw) {
    return JSON.parse(raw);
  },

  sanitizeStateForPlayer(state, actorId) {
    const payload = assertSanitized(state, actorId);
    // Also check spectator view has zero card leaks
    assertSanitized(state, -1);
    return payload;
  },

  deriveUIState(state, actorId) {
    return C.createVisibleState(state, actorId);
  },

  checkCustomInvariants(state) {
    // Score integrity: finite integer, zero -0
    for (let s = 0; s < state.numPlayers; s++) {
      assertNoNegZero(state.matchScores[s], `matchScores[${s}]`);
      assert.equal(state.handCounts[s], state.hands[s].length, `handCounts mismatch at seat ${s}`);
    }
    const wonSum = state.tricksWon.reduce((a, b) => a + b, 0);
    assert.equal(wonSum, state.completedTricks.length, 'sum(tricksWon) !== completedTricks.length');

    // Hook Rule enforcement once all bids are placed
    if (state.rules.hookRule && state.bids.every(b => b !== null && b !== undefined)) {
      const bidSum = state.bids.reduce((a, b) => a + b, 0);
      assert.notEqual(bidSum, state.k, `Hook Rule violated: sum(bids)=${bidSum} === k=${state.k}`);
    }

    // Visible state never leaks internal arrays
    const vis = C.createVisibleState(state, state.turn);
    assert.equal('hands' in vis, false);
    assert.equal('initialHands' in vis, false);
    assert.equal('actionLog' in vis, false);
    assert.equal('seenReqIds' in vis, false);

    // Terminal phase checks
    if (state.phase === 'round_end' || state.phase === 'match_end') {
      assert.equal(state.hands.every(h => h.length === 0), true, 'Terminal round must have empty hands');
      assert.equal(state.currentTrick.length, 0, 'Terminal round must have empty currentTrick');
      assert.equal(state.completedTricks.length, state.k, 'Terminal round must complete k tricks');
      assert.equal(Array.isArray(state.lastRoundScore) && state.lastRoundScore.length === state.numPlayers, true);
      for (const r of state.lastRoundScore) {
        assertNoNegZero(r.delta, 'lastRoundScore.delta');
        assertNoNegZero(r.total, 'lastRoundScore.total');
      }
      // Verify idempotent finalizeRound on a clone
      const clone = C.cloneState(state);
      C.finalizeRound(clone);
      assert.deepEqual(clone.matchScores, state.matchScores, 'Duplicate finalizeRound altered scores');

      // Spot-check OHHELL-RECORD v1 round-trip
      if ((state.seq % 17) === 0) {
        const rec = C.encodeRecord(state, 'solo');
        const dec = C.decodeRecord(rec);
        assert.equal(dec.ok, true, `Record decode failed: ${dec.error}`);
        assert.deepEqual(dec.state.matchScores, state.matchScores);
      }
    }

    // Bound seenReqIds
    assert.equal(state.seenReqIds.length <= 64, true, 'seenReqIds exceeded bound of 64');
  },

  cleanup() {
    if (typeof globalThis.gc === 'function') globalThis.gc();
  }
};

runStressTest(adapter, {
  games: 1000,
  maxActionsPerGame: 1200,
  baseSeed: 42,
  allowedStates: ['bidding', 'playing', 'round_end', 'match_end'],
  allowNegativeChips: true,
  maxHeapGrowthMB: 50,
  secretKeys: SECRET_KEYS,
  label: 'oh-hell'
});
