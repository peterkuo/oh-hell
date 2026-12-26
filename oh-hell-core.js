/*
 * Oh Hell Classic (Nomination Whist) — Pure rules engine, 3-6 seats,
 * round ladders, trump flip / NT, Hook Rule (Screw the Dealer),
 * Blind 1-card forehead variant, 3 scoring modes, strict visibleState,
 * hand-written cloneState, OHHELL-RECORD v1 codec, and 10 curated puzzles.
 * Zero DOM dependencies. MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const PC = typeof module !== 'undefined' && module.exports
    ? require('./poker-cards.js')
    : root.PokerCards;

  const MIN_PLAYERS = 3;
  const MAX_PLAYERS = 6;
  const DECK_SIZE = 52;

  function normZero(n) {
    return n === 0 ? 0 : n;
  }

  function rankOf(cardId) {
    const f = PC.faceOf(cardId);
    return f === 0 ? 14 : f + 1; // 2..14, Ace high
  }

  function maxTricksWithTrump(numPlayers) {
    return Math.floor((DECK_SIZE - 1) / numPlayers);
  }

  function maxTricksTotal(numPlayers, allowNT) {
    return allowNT ? Math.floor(DECK_SIZE / numPlayers) : maxTricksWithTrump(numPlayers);
  }

  const DEFAULT_RULES = Object.freeze({
    numPlayers: 4,
    ladderMode: '7_1_7',     // '7_1_7' | '1_7_1' | '1_max' | '5_1'
    maxCap: 7,               // 7 | 10 | 12 | 13 (clamped safely unless allowNT and k*N===52)
    scoringMode: 'standard', // 'standard' (10+b) | 'squared' (10+b^2) | 'penalty' (10+b / -2*|w-b|)
    hookRule: true,          // Screw the Dealer: sum(bids) !== k
    blindOneCard: false      // 1-card forehead round (cannot see own card during bidding)
  });

  const RULE_PRESETS = Object.freeze({
    classic: Object.freeze({
      numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'standard', hookRule: true, blindOneCard: false
    }),
    upDown: Object.freeze({
      numPlayers: 4, ladderMode: '1_7_1', maxCap: 7, scoringMode: 'standard', hookRule: true, blindOneCard: false
    }),
    squared: Object.freeze({
      numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'squared', hookRule: true, blindOneCard: false
    }),
    penalty: Object.freeze({
      numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'penalty', hookRule: true, blindOneCard: false
    }),
    quick: Object.freeze({
      numPlayers: 4, ladderMode: '5_1', maxCap: 5, scoringMode: 'standard', hookRule: true, blindOneCard: false
    }),
    blindFun: Object.freeze({
      numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'standard', hookRule: true, blindOneCard: true
    })
  });

  function normalizeRules(input) {
    const r = input && typeof input === 'object' ? input : {};
    const rawN = Number(r.numPlayers);
    const numPlayers = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Number.isFinite(rawN) ? Math.trunc(rawN) : 4));
    const ladderMode = ['7_1_7', '1_7_1', '1_max', '5_1'].includes(r.ladderMode) ? r.ladderMode : '7_1_7';
    const scoringMode = ['standard', 'squared', 'penalty'].includes(r.scoringMode) ? r.scoringMode : 'standard';
    const hookRule = r.hookRule !== false;
    const blindOneCard = Boolean(r.blindOneCard);
    const maxSafe = maxTricksWithTrump(numPlayers);
    const rawCap = Number(r.maxCap);
    let maxCap = Number.isFinite(rawCap) && rawCap > 0 ? Math.trunc(rawCap) : 7;
    if (ladderMode === '5_1') maxCap = Math.min(5, maxSafe);
    else if (ladderMode === '1_max') {
      if (numPlayers === 4 && maxCap === 13) maxCap = 13; // Optional 13-card NT finale for 4P
      else maxCap = Math.max(2, Math.min(maxCap === 10 || maxCap === 12 ? maxCap : maxSafe, maxSafe));
    } else {
      maxCap = Math.max(2, Math.min(maxCap, maxSafe));
    }
    return { numPlayers, ladderMode, maxCap, scoringMode, hookRule, blindOneCard };
  }

  function buildLadder(rulesInput) {
    const rules = normalizeRules(rulesInput);
    const safeCap = maxTricksWithTrump(rules.numPlayers);
    const cap = (rules.ladderMode === '1_max' && rules.numPlayers === 4 && rules.maxCap === 13)
      ? 13
      : Math.max(2, Math.min(rules.maxCap, safeCap));

    const out = [];
    if (rules.ladderMode === '5_1') {
      const top = Math.min(5, safeCap);
      for (let k = top; k >= 1; k--) out.push(k);
    } else if (rules.ladderMode === '1_7_1') {
      for (let k = 1; k <= cap; k++) out.push(k);
      for (let k = cap - 1; k >= 1; k--) out.push(k);
    } else if (rules.ladderMode === '1_max') {
      for (let k = 1; k <= cap; k++) out.push(k);
    } else {
      // Default classic '7_1_7'
      for (let k = cap; k >= 1; k--) out.push(k);
      for (let k = 2; k <= cap; k++) out.push(k);
    }
    return out;
  }

  function detectPreset(rules) {
    const nr = normalizeRules(rules);
    if (nr.ladderMode === '5_1' && nr.scoringMode === 'standard' && nr.hookRule && !nr.blindOneCard) return 'quick';
    if (nr.ladderMode === '1_7_1' && nr.scoringMode === 'standard' && nr.hookRule && !nr.blindOneCard) return 'upDown';
    if (nr.scoringMode === 'squared' && nr.ladderMode === '7_1_7' && nr.hookRule && !nr.blindOneCard) return 'squared';
    if (nr.scoringMode === 'penalty' && nr.ladderMode === '7_1_7' && nr.hookRule && !nr.blindOneCard) return 'penalty';
    if (nr.blindOneCard && nr.ladderMode === '7_1_7' && nr.scoringMode === 'standard' && nr.hookRule) return 'blindFun';
    if (nr.ladderMode === '7_1_7' && nr.scoringMode === 'standard' && nr.hookRule && !nr.blindOneCard) return 'classic';
    return 'custom';
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleDeck(rng) {
    const deck = [];
    for (let i = 0; i < DECK_SIZE; i++) deck.push(i);
    const r = rng || Math.random;
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck;
  }

  function scoreRoundForSeat(bid, won, scoringMode) {
    const hit = won === bid;
    if (scoringMode === 'squared') {
      return hit ? normZero(10 + bid * bid) : 0;
    }
    if (scoringMode === 'penalty') {
      return hit ? normZero(10 + bid) : normZero(-Math.abs(won - bid) * 2);
    }
    return hit ? normZero(10 + bid) : 0;
  }

  function nextSeat(seat, n) {
    return (seat + 1) % n;
  }

  function sortHand(cards, mode, trumpSuit) {
    const out = cards.slice();
    if (mode === 'rank') {
      out.sort((a, b) => rankOf(b) - rankOf(a) || PC.suitOf(b) - PC.suitOf(a));
    } else {
      // Group suits with trump suit pinned at the right/end or left — pin trump first for immediate visibility
      out.sort((a, b) => {
        const sa = PC.suitOf(a);
        const sb = PC.suitOf(b);
        const ta = sa === trumpSuit ? 4 : sa;
        const tb = sb === trumpSuit ? 4 : sb;
        if (ta !== tb) return tb - ta;
        return rankOf(b) - rankOf(a);
      });
    }
    return out;
  }

  function handCountOf(state, seat) {
    if (state.handCounts && Number.isInteger(state.handCounts[seat])) {
      return state.handCounts[seat];
    }
    return Array.isArray(state.hands?.[seat]) ? state.hands[seat].length : 0;
  }

  function sumBidsPlaced(bids) {
    let total = 0;
    let count = 0;
    for (let i = 0; i < bids.length; i++) {
      if (bids[i] !== null && bids[i] !== undefined) {
        total += bids[i];
        count++;
      }
    }
    return { total, count };
  }

  function getForbiddenBid(state, seat) {
    if (!state.rules.hookRule) return null;
    if (seat !== state.dealer) return null;
    const { total, count } = sumBidsPlaced(state.bids);
    if (count !== state.numPlayers - 1) return null;
    const forbidden = state.k - total;
    if (forbidden >= 0 && forbidden <= state.k) return forbidden;
    return null;
  }

  function getLegalBids(state, seat) {
    if (state.phase !== 'bidding' || state.turn !== seat) return [];
    const forbidden = getForbiddenBid(state, seat);
    const out = [];
    for (let b = 0; b <= state.k; b++) {
      if (b !== forbidden) out.push(b);
    }
    return out;
  }

  function isBlindBiddingRound(state) {
    return Boolean(state.rules.blindOneCard && state.k === 1 && state.phase === 'bidding');
  }

  function getLeadSuit(trick) {
    if (!Array.isArray(trick) || trick.length === 0) return -1;
    return PC.suitOf(trick[0].card);
  }

  function getTrickWinner(trick, trumpSuit) {
    if (!Array.isArray(trick) || trick.length === 0) return null;
    const leadSuit = PC.suitOf(trick[0].card);
    let best = trick[0];
    for (let i = 1; i < trick.length; i++) {
      const cur = trick[i];
      const bestSuit = PC.suitOf(best.card);
      const curSuit = PC.suitOf(cur.card);
      const bestIsTrump = trumpSuit >= 0 && bestSuit === trumpSuit;
      const curIsTrump = trumpSuit >= 0 && curSuit === trumpSuit;
      if (curIsTrump && !bestIsTrump) {
        best = cur;
      } else if (curIsTrump && bestIsTrump) {
        if (rankOf(cur.card) > rankOf(best.card)) best = cur;
      } else if (!bestIsTrump && curSuit === leadSuit) {
        if (bestSuit !== leadSuit || rankOf(cur.card) > rankOf(best.card)) best = cur;
      }
    }
    return best;
  }

  function getLegalCards(state, seat) {
    if (state.phase !== 'playing' || state.turn !== seat) return [];
    const hand = state.hands[seat];
    if (!Array.isArray(hand) || hand.length === 0) return [];
    const leadSuit = getLeadSuit(state.currentTrick);
    if (leadSuit < 0) return hand.slice();
    const follow = hand.filter(c => c >= 0 && PC.suitOf(c) === leadSuit);
    return follow.length > 0 ? follow : hand.slice();
  }

  function computeVoidSuits(completedTricks, currentTrick, numPlayers) {
    const voids = [];
    for (let s = 0; s < numPlayers; s++) voids.push([false, false, false, false]);
    const checkTrick = trick => {
      if (!Array.isArray(trick) || trick.length < 2) return;
      const leadSuit = PC.suitOf(trick[0].card);
      if (leadSuit < 0) return;
      for (let i = 1; i < trick.length; i++) {
        const play = trick[i];
        if (play.card >= 0 && PC.suitOf(play.card) !== leadSuit) {
          voids[play.seat][leadSuit] = true;
        }
      }
    };
    if (Array.isArray(completedTricks)) {
      for (let t = 0; t < completedTricks.length; t++) {
        const plays = completedTricks[t].plays || completedTricks[t];
        checkTrick(plays);
      }
    }
    checkTrick(currentTrick);
    return voids;
  }

  function computePlayedCards(completedTricks, currentTrick) {
    const played = [];
    if (Array.isArray(completedTricks)) {
      for (let t = 0; t < completedTricks.length; t++) {
        const plays = completedTricks[t].plays || completedTricks[t];
        for (let i = 0; i < plays.length; i++) {
          if (plays[i].card >= 0) played.push(plays[i].card);
        }
      }
    }
    if (Array.isArray(currentTrick)) {
      for (let i = 0; i < currentTrick.length; i++) {
        if (currentTrick[i].card >= 0) played.push(currentTrick[i].card);
      }
    }
    return played;
  }

  // Hand-written deep clone (never JSON.parse(JSON.stringify(...)))
  function cloneState(st) {
    const copiedHands = st.hands.map(h => h.slice());
    const copiedInitialHands = st.initialHands.map(h => h.slice());
    const copiedCurrent = st.currentTrick.map(p => ({ seat: p.seat, card: p.card }));
    const copiedCompleted = st.completedTricks.map(t => ({
      trickNo: t.trickNo,
      leader: t.leader,
      winner: t.winner,
      leadSuit: t.leadSuit,
      plays: t.plays.map(p => ({ seat: p.seat, card: p.card }))
    }));
    const copiedLog = st.actionLog.map(a => Object.assign({}, a));
    const copiedLastScore = st.lastRoundScore ? st.lastRoundScore.map(r => Object.assign({}, r)) : null;
    const copiedStandings = st.finalStandings ? st.finalStandings.map(r => Object.assign({}, r)) : null;
    return {
      rules: Object.assign({}, st.rules),
      numPlayers: st.numPlayers,
      ladder: st.ladder.slice(),
      roundIndex: st.roundIndex,
      k: st.k,
      dealer: st.dealer,
      matchScores: st.matchScores.slice(),
      startMatchScores: st.startMatchScores.slice(),
      hands: copiedHands,
      initialHands: copiedInitialHands,
      handCounts: copiedHands.map(h => h.length),
      trumpCard: st.trumpCard,
      trumpSuit: st.trumpSuit,
      bids: st.bids.slice(),
      tricksWon: st.tricksWon.slice(),
      trickNo: st.trickNo,
      leader: st.leader,
      turn: st.turn,
      phase: st.phase, // 'bidding' | 'playing' | 'round_end' | 'match_end'
      currentTrick: copiedCurrent,
      completedTricks: copiedCompleted,
      lastRoundScore: copiedLastScore,
      finalStandings: copiedStandings,
      actionLog: copiedLog,
      puzzleId: st.puzzleId || null,
      cryptoProofOk: st.cryptoProofOk === undefined ? null : st.cryptoProofOk,
      blindRevealed: Boolean(st.blindRevealed),
      seq: Number.isInteger(st.seq) ? st.seq : 0,
      controllerEpoch: Number.isInteger(st.controllerEpoch) ? st.controllerEpoch : 0,
      seenReqIds: Array.isArray(st.seenReqIds) ? st.seenReqIds.slice(-64) : []
    };
  }

  function createRound(opts) {
    const o = opts || {};
    const rules = normalizeRules(o.rules || DEFAULT_RULES);
    const numPlayers = rules.numPlayers;
    const ladder = Array.isArray(o.ladder) && o.ladder.length > 0 ? o.ladder.slice() : buildLadder(rules);
    const rawIdx = Number(o.roundIndex);
    const roundIndex = Math.max(0, Math.min(ladder.length - 1, Number.isFinite(rawIdx) ? Math.trunc(rawIdx) : 0));
    const rawK = Number(o.k);
    const k = o.k != null && Number.isFinite(rawK)
      ? Math.max(1, Math.min(Math.floor(DECK_SIZE / numPlayers), Math.trunc(rawK)))
      : ladder[roundIndex];
    const rawDealer = Number(o.dealer);
    const dealer = (((Number.isFinite(rawDealer) ? Math.trunc(rawDealer) : 0) % numPlayers) + numPlayers) % numPlayers;
    const matchScores = Array.isArray(o.matchScores) && o.matchScores.length === numPlayers
      ? o.matchScores.map(v => {
          const n = Number(v);
          return normZero(Number.isFinite(n) ? Math.round(n) : 0);
        })
      : new Array(numPlayers).fill(0);

    let hands;
    let trumpCard = null;
    if (Array.isArray(o.hands) && o.hands.length === numPlayers) {
      hands = o.hands.map(h => sortHand(h, 'suit', o.trumpCard != null ? PC.suitOf(o.trumpCard) : -1));
      trumpCard = o.trumpCard === undefined ? null : o.trumpCard;
    } else {
      const deck = shuffleDeck(o.rng);
      hands = [];
      let cursor = 0;
      for (let s = 0; s < numPlayers; s++) {
        hands.push(deck.slice(cursor, cursor + k));
        cursor += k;
      }
      if (cursor < DECK_SIZE) trumpCard = deck[cursor];
      else trumpCard = null; // 52 cards completely dealt -> No Trump (NT)
    }

    const trumpSuit = o.trumpSuit !== undefined
      ? o.trumpSuit
      : (trumpCard !== null && trumpCard >= 0 ? PC.suitOf(trumpCard) : -1);
    const sortedHands = hands.map(h => sortHand(h, 'suit', trumpSuit));
    const bids = Array.isArray(o.bids) && o.bids.length === numPlayers
      ? o.bids.slice()
      : new Array(numPlayers).fill(null);
    const tricksWon = Array.isArray(o.tricksWon) && o.tricksWon.length === numPlayers
      ? o.tricksWon.slice()
      : new Array(numPlayers).fill(0);
    const completedTricks = Array.isArray(o.completedTricks) ? o.completedTricks.map(t => ({
      trickNo: t.trickNo,
      leader: t.leader,
      winner: t.winner,
      leadSuit: t.leadSuit,
      plays: t.plays.map(p => ({ seat: p.seat, card: p.card }))
    })) : [];
    const currentTrick = Array.isArray(o.currentTrick) ? o.currentTrick.map(p => ({ seat: p.seat, card: p.card })) : [];
    const firstTurn = nextSeat(dealer, numPlayers);
    const phase = o.phase || 'bidding';
    const leader = o.leader != null ? o.leader : firstTurn;
    const turn = o.turn != null ? o.turn : firstTurn;

    return {
      rules,
      numPlayers,
      ladder,
      roundIndex,
      k,
      dealer,
      matchScores: matchScores.slice(),
      startMatchScores: matchScores.slice(),
      hands: sortedHands,
      initialHands: sortedHands.map(h => h.slice()),
      handCounts: sortedHands.map(h => h.length),
      trumpCard,
      trumpSuit,
      bids,
      tricksWon,
      trickNo: o.trickNo != null ? o.trickNo : completedTricks.length + 1,
      leader,
      turn,
      phase,
      currentTrick,
      completedTricks,
      lastRoundScore: null,
      finalStandings: null,
      actionLog: [],
      puzzleId: o.puzzleId || null,
      cryptoProofOk: null,
      blindRevealed: phase !== 'bidding' || !(rules.blindOneCard && k === 1),
      seq: Number.isInteger(o.seq) && o.seq >= 0 ? o.seq : 0,
      controllerEpoch: Number.isInteger(o.controllerEpoch) && o.controllerEpoch >= 0 ? o.controllerEpoch : 0,
      seenReqIds: []
    };
  }

  function createMatch(opts) {
    const o = opts || {};
    const rules = normalizeRules(o.rules || DEFAULT_RULES);
    const ladder = buildLadder(rules);
    return createRound({
      rules,
      ladder,
      roundIndex: 0,
      dealer: o.dealer != null ? o.dealer : 0,
      matchScores: new Array(rules.numPlayers).fill(0),
      rng: o.rng,
      seq: o.seq,
      controllerEpoch: o.controllerEpoch
    });
  }

  function createNextRound(prevState, opts) {
    const o = opts || {};
    const nextIdx = prevState.roundIndex + 1;
    const nextSeq = Number.isInteger(o.seq) ? o.seq : (Number.isInteger(prevState.seq) ? prevState.seq + 1 : 0);
    const nextEpoch = Number.isInteger(o.controllerEpoch) ? o.controllerEpoch : (Number.isInteger(prevState.controllerEpoch) ? prevState.controllerEpoch : 0);
    if (nextIdx >= prevState.ladder.length) return createMatch({ rules: prevState.rules, rng: o.rng, seq: nextSeq, controllerEpoch: nextEpoch });
    return createRound({
      rules: prevState.rules,
      ladder: prevState.ladder,
      roundIndex: nextIdx,
      dealer: nextSeat(prevState.dealer, prevState.numPlayers),
      matchScores: prevState.matchScores.slice(),
      rng: o.rng,
      seq: nextSeq,
      controllerEpoch: nextEpoch
    });
  }

  function finalizeRound(state) {
    if (state.phase === 'round_end' || state.phase === 'match_end') {
      return state.lastRoundScore || [];
    }
    const rows = [];
    for (let s = 0; s < state.numPlayers; s++) {
      const bid = state.bids[s] ?? 0;
      const won = state.tricksWon[s] ?? 0;
      const delta = scoreRoundForSeat(bid, won, state.rules.scoringMode);
      const nextScore = normZero((state.matchScores[s] || 0) + delta);
      state.matchScores[s] = nextScore;
      rows.push({
        seat: s,
        bid,
        won,
        hit: won === bid,
        delta,
        total: nextScore
      });
    }
    state.lastRoundScore = rows;
    if (state.roundIndex >= state.ladder.length - 1 && !state.puzzleId) {
      state.phase = 'match_end';
      let best = -Infinity;
      for (let s = 0; s < state.numPlayers; s++) {
        if (state.matchScores[s] > best) best = state.matchScores[s];
      }
      state.finalStandings = rows
        .map(r => ({ seat: r.seat, total: r.total, isWinner: r.total === best }))
        .sort((a, b) => b.total - a.total || a.seat - b.seat);
    } else {
      state.phase = 'round_end';
      state.finalStandings = null;
    }
    return rows;
  }

  function submitBid(state, seat, bid) {
    if (state.phase !== 'bidding') throw new Error('Not in bidding phase');
    if (!Number.isInteger(seat) || state.turn !== seat) throw new Error('Not seat turn to bid');
    if (typeof bid !== 'number' || !Number.isInteger(bid) || bid < 0 || bid > state.k) throw new Error('Bid out of range');
    const b = bid;
    const forbidden = getForbiddenBid(state, seat);
    if (forbidden !== null && b === forbidden) throw new Error('Forbidden by Hook Rule');

    state.bids[seat] = b;
    state.actionLog.push({ type: 'bid', seat, bid: b, forbidden });
    state.seq = (Number.isInteger(state.seq) ? state.seq : 0) + 1;

    const { count } = sumBidsPlaced(state.bids);
    if (count === state.numPlayers) {
      state.phase = 'playing';
      state.blindRevealed = true;
      state.leader = nextSeat(state.dealer, state.numPlayers);
      state.turn = state.leader;
    } else {
      state.turn = nextSeat(seat, state.numPlayers);
    }
    return state;
  }

  function playCard(state, seat, card) {
    if (state.phase !== 'playing') throw new Error('Not in playing phase');
    if (!Number.isInteger(seat) || state.turn !== seat) throw new Error('Not seat turn to play');
    if (!Number.isInteger(card)) throw new Error('Invalid card id: ' + card);
    const legal = getLegalCards(state, seat);
    if (!legal.includes(card)) throw new Error('Illegal card play: ' + card);

    const idx = state.hands[seat].indexOf(card);
    state.hands[seat].splice(idx, 1);
    state.handCounts[seat] = state.hands[seat].length;
    state.currentTrick.push({ seat, card });
    state.actionLog.push({ type: 'play', seat, card, trickNo: state.trickNo });
    state.seq = (Number.isInteger(state.seq) ? state.seq : 0) + 1;

    if (state.currentTrick.length < state.numPlayers) {
      state.turn = nextSeat(seat, state.numPlayers);
      return { trickCompleted: false, roundCompleted: false, winner: null };
    }

    const leadSuit = getLeadSuit(state.currentTrick);
    const winningPlay = getTrickWinner(state.currentTrick, state.trumpSuit);
    const winner = winningPlay.seat;
    state.tricksWon[winner] += 1;
    const completed = {
      trickNo: state.trickNo,
      leader: state.leader,
      winner,
      leadSuit,
      plays: state.currentTrick.map(p => ({ seat: p.seat, card: p.card }))
    };
    state.completedTricks.push(completed);
    state.currentTrick = [];

    if (state.completedTricks.length >= state.k || state.hands.every(h => h.length === 0)) {
      finalizeRound(state);
      return { trickCompleted: true, roundCompleted: true, winner, trick: completed };
    }

    state.trickNo += 1;
    state.leader = winner;
    state.turn = winner;
    return { trickCompleted: true, roundCompleted: false, winner, trick: completed };
  }

  // Strictly isolated visibleState — AI and Eval NEVER receive hidden opponent cards or unrevealed stock!
  function createVisibleState(state, viewerSeat) {
    const blindBid = isBlindBiddingRound(state);
    const playedCards = computePlayedCards(state.completedTricks, state.currentTrick);
    const voidSuits = computeVoidSuits(state.completedTricks, state.currentTrick, state.numPlayers);
    const myHand = blindBid
      ? [-1]
      : (Array.isArray(state.hands[viewerSeat]) ? state.hands[viewerSeat].slice() : []);

    let visibleOpponentCards = null;
    if (blindBid && viewerSeat >= 0) {
      visibleOpponentCards = [];
      for (let s = 0; s < state.numPlayers; s++) {
        visibleOpponentCards.push(s === viewerSeat ? null : (state.hands[s][0] ?? null));
      }
    }

    return {
      rules: Object.assign({}, state.rules),
      numPlayers: state.numPlayers,
      ladder: state.ladder.slice(),
      roundIndex: state.roundIndex,
      k: state.k,
      dealer: state.dealer,
      mySeat: viewerSeat,
      myHand,
      visibleOpponentCards,
      handCounts: state.hands.map(h => h.length),
      blindBidding: blindBid,
      trumpCard: state.trumpCard,
      trumpSuit: state.trumpSuit,
      bids: state.bids.slice(),
      forbiddenBid: getForbiddenBid(state, viewerSeat),
      tricksWon: state.tricksWon.slice(),
      trickNo: state.trickNo,
      leader: state.leader,
      turn: state.turn,
      phase: state.phase,
      currentTrick: state.currentTrick.map(p => ({ seat: p.seat, card: p.card })),
      leadSuit: getLeadSuit(state.currentTrick),
      completedTricks: state.completedTricks.map(t => ({
        trickNo: t.trickNo,
        leader: t.leader,
        winner: t.winner,
        leadSuit: t.leadSuit,
        plays: t.plays.map(p => ({ seat: p.seat, card: p.card }))
      })),
      playedCards,
      voidSuits,
      matchScores: state.matchScores.slice(),
      remainingTricks: Math.max(0, state.k - state.completedTricks.length)
    };
  }

  // Authoritative outlet sanitizer for P2P clients and spectators.
  // Never leaks initialHands, actionLog, seenReqIds, seed, deck, proof, or concealed hands.
  function sanitizeStateForPlayer(state, viewerSeat) {
    if (!state || typeof state !== 'object') return null;
    const isSpectator = !Number.isInteger(viewerSeat) || viewerSeat < 0;
    const blindBid = isBlindBiddingRound(state);
    const safeHands = (Array.isArray(state.hands) ? state.hands : []).map((h, s) => {
      const arr = Array.isArray(h) ? h : [];
      if (isSpectator) return arr.map(() => -1);
      if (blindBid) return s === viewerSeat ? arr.map(() => -1) : arr.slice();
      return s === viewerSeat ? arr.slice() : arr.map(() => -1);
    });
    return {
      rules: Object.assign({}, state.rules),
      numPlayers: state.numPlayers,
      ladder: Array.isArray(state.ladder) ? state.ladder.slice() : [],
      roundIndex: state.roundIndex,
      k: state.k,
      dealer: state.dealer,
      matchScores: Array.isArray(state.matchScores) ? state.matchScores.slice() : [],
      startMatchScores: Array.isArray(state.startMatchScores) ? state.startMatchScores.slice() : [],
      hands: safeHands,
      handCounts: Array.isArray(state.hands) ? state.hands.map(h => Array.isArray(h) ? h.length : 0) : [],
      trumpCard: state.trumpCard === undefined ? null : state.trumpCard,
      trumpSuit: state.trumpSuit === undefined ? -1 : state.trumpSuit,
      bids: Array.isArray(state.bids) ? state.bids.slice() : [],
      tricksWon: Array.isArray(state.tricksWon) ? state.tricksWon.slice() : [],
      trickNo: state.trickNo,
      leader: state.leader,
      turn: state.turn,
      phase: state.phase,
      currentTrick: Array.isArray(state.currentTrick) ? state.currentTrick.map(p => ({ seat: p.seat, card: p.card })) : [],
      completedTricks: Array.isArray(state.completedTricks) ? state.completedTricks.map(t => ({
        trickNo: t.trickNo,
        leader: t.leader,
        winner: t.winner,
        leadSuit: t.leadSuit,
        plays: Array.isArray(t.plays) ? t.plays.map(p => ({ seat: p.seat, card: p.card })) : []
      })) : [],
      lastRoundScore: state.lastRoundScore ? state.lastRoundScore.map(r => Object.assign({}, r)) : null,
      finalStandings: state.finalStandings ? state.finalStandings.map(r => Object.assign({}, r)) : null,
      cryptoProofOk: state.cryptoProofOk === undefined ? null : state.cryptoProofOk,
      blindRevealed: Boolean(state.blindRevealed),
      seq: Number.isInteger(state.seq) ? state.seq : 0,
      controllerEpoch: Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0
    };
  }

  function bumpControllerEpoch(state) {
    if (!state || typeof state !== 'object') return state;
    state.controllerEpoch = (Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0) + 1;
    state.seq = (Number.isInteger(state.seq) ? state.seq : 0) + 1;
    return state;
  }

  function recordReqId(state, reqId) {
    if (typeof reqId !== 'string' || !reqId) return;
    if (!Array.isArray(state.seenReqIds)) state.seenReqIds = [];
    state.seenReqIds.push(reqId);
    if (state.seenReqIds.length > 64) state.seenReqIds.splice(0, state.seenReqIds.length - 64);
  }

  // Idempotent, sequence- and epoch-checked state transition helper.
  // Checks reqId, stale seq, and controllerEpoch BEFORE terminal-phase checks.
  function applyAction(state, action) {
    if (!state || !action || typeof action !== 'object') return { ok: false, state, reason: 'invalid' };
    const curSeq = Number.isInteger(state.seq) ? state.seq : 0;
    const curEpoch = Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0;
    if (typeof action.reqId === 'string' && action.reqId && Array.isArray(state.seenReqIds) && state.seenReqIds.includes(action.reqId)) {
      return { ok: false, state, reason: 'duplicate' };
    }
    if (typeof action.seq === 'number' && Number.isFinite(action.seq) && action.seq < curSeq) {
      return { ok: false, state, reason: 'stale_seq' };
    }
    if (typeof action.controllerEpoch === 'number' && Number.isFinite(action.controllerEpoch) && action.controllerEpoch < curEpoch) {
      return { ok: false, state, reason: 'stale_epoch' };
    }
    if (action.type === 'undo' && action.snapshot && typeof action.snapshot === 'object') {
      const restored = cloneState(action.snapshot);
      restored.seq = curSeq + 1;
      restored.controllerEpoch = curEpoch;
      restored.seenReqIds = Array.isArray(state.seenReqIds) ? state.seenReqIds.slice(-64) : [];
      recordReqId(restored, action.reqId);
      return { ok: true, state: restored, reason: 'undo' };
    }
    if (!Number.isInteger(action.seat)) return { ok: false, state, reason: 'bad_seat' };
    if (action.type === 'bid') {
      try {
        submitBid(state, action.seat, action.bid);
        recordReqId(state, action.reqId);
        return { ok: true, state, reason: 'bid' };
      } catch (err) {
        return { ok: false, state, reason: err && err.message ? err.message : 'illegal_bid' };
      }
    }
    if (action.type === 'play') {
      try {
        const res = playCard(state, action.seat, action.card);
        recordReqId(state, action.reqId);
        return { ok: true, state, res, reason: 'play' };
      } catch (err) {
        return { ok: false, state, reason: err && err.message ? err.message : 'illegal_play' };
      }
    }
    return { ok: false, state, reason: 'unknown_type' };
  }

  function getLegalCardsFromVisible(vs) {
    if (vs.phase !== 'playing' || vs.turn !== vs.mySeat) return [];
    const hand = vs.myHand.filter(c => c >= 0);
    if (vs.leadSuit < 0) return hand.slice();
    const follow = hand.filter(c => PC.suitOf(c) === vs.leadSuit);
    return follow.length > 0 ? follow : hand.slice();
  }

  // ---- OHHELL-RECORD v1 Codec ----
  function encodeRecord(state, modeLabel) {
    const lines = [];
    lines.push('OHHELL-RECORD v1');
    lines.push('MODE=' + (modeLabel || (state.puzzleId ? 'puzzle' : 'solo')));
    lines.push('PLAYERS=' + state.numPlayers);
    lines.push('RULES=' + JSON.stringify(state.rules));
    lines.push('LADDER=' + state.ladder.join(','));
    lines.push('ROUND=' + state.roundIndex);
    lines.push('DEALER=' + state.dealer);
    lines.push('SCORES=' + state.startMatchScores.join(','));
    lines.push('TRUMP=' + (state.trumpCard !== null && state.trumpCard >= 0 ? PC.cardCode(state.trumpCard) : 'NT'));
    if (state.puzzleId) lines.push('PUZZLE=' + state.puzzleId);
    for (let s = 0; s < state.numPlayers; s++) {
      lines.push('HAND' + s + '=' + state.initialHands[s].map(PC.cardCode).join(','));
    }
    const bidTokens = [];
    const playTokens = [];
    for (const act of state.actionLog) {
      if (act.type === 'bid') bidTokens.push(act.seat + ':' + act.bid);
      else if (act.type === 'play') playTokens.push(act.seat + ':' + PC.cardCode(act.card));
    }
    lines.push('BIDS=' + bidTokens.join(','));
    lines.push('PLAYS=' + playTokens.join(','));
    return lines.join('\n');
  }

  function decodeRecord(text) {
    if (typeof text !== 'string' || !text.trim()) {
      return { ok: false, error: 'Empty record text' };
    }
    const rawLines = text.replaceAll('\r\n', '\n').split('\n').map(l => l.trim()).filter(Boolean);
    if (rawLines[0] !== 'OHHELL-RECORD v1') {
      return { ok: false, error: 'Invalid header (expected OHHELL-RECORD v1)' };
    }
    const map = {};
    for (let i = 1; i < rawLines.length; i++) {
      const eq = rawLines[i].indexOf('=');
      if (eq < 1) return { ok: false, error: 'Malformed line: ' + rawLines[i] };
      map[rawLines[i].slice(0, eq).trim().toUpperCase()] = rawLines[i].slice(eq + 1).trim();
    }
    try {
      const numPlayers = Number(map.PLAYERS);
      if (!Number.isInteger(numPlayers) || numPlayers < MIN_PLAYERS || numPlayers > MAX_PLAYERS) {
        return { ok: false, error: 'Invalid player count' };
      }
      const parsedRules = map.RULES ? JSON.parse(map.RULES) : {};
      parsedRules.numPlayers = numPlayers;
      const rules = normalizeRules(parsedRules);
      const ladder = map.LADDER ? map.LADDER.split(',').map(Number).filter(n => Number.isInteger(n) && n >= 1) : buildLadder(rules);
      if (!ladder.length) return { ok: false, error: 'Invalid ladder' };
      const roundIndex = Math.max(0, Math.min(ladder.length - 1, Number(map.ROUND) || 0));
      const dealer = Number(map.DEALER) || 0;
      const matchScores = map.SCORES ? map.SCORES.split(',').map(v => normZero(Number(v) || 0)) : new Array(numPlayers).fill(0);
      if (matchScores.length !== numPlayers) return { ok: false, error: 'Scores count mismatch' };

      const seenCards = new Set();
      let trumpCard = null;
      if (map.TRUMP && map.TRUMP !== 'NT') {
        const tc = PC.parseCard(map.TRUMP);
        if (tc < 0 || tc > 51) return { ok: false, error: 'Invalid trump card: ' + map.TRUMP };
        trumpCard = tc;
        seenCards.add(tc);
      }

      const hands = [];
      for (let s = 0; s < numPlayers; s++) {
        const line = map['HAND' + s];
        if (!line) return { ok: false, error: 'Missing HAND' + s };
        const cards = line.split(',').filter(Boolean).map(c => PC.parseCard(c));
        for (const cid of cards) {
          if (cid < 0 || cid > 51) return { ok: false, error: 'Invalid card in HAND' + s };
          if (seenCards.has(cid)) return { ok: false, error: 'Duplicate card detected: ' + PC.cardCode(cid) };
          seenCards.add(cid);
        }
        hands.push(cards);
      }
      const k = hands[0].length;
      if (k < 1 || hands.some(h => h.length !== k)) {
        return { ok: false, error: 'All hands must have identical size' };
      }

      const st = createRound({
        rules,
        ladder,
        roundIndex,
        k,
        dealer,
        matchScores,
        hands,
        trumpCard,
        puzzleId: map.PUZZLE || null
      });

      if (map.BIDS) {
        for (const tok of map.BIDS.split(',').filter(Boolean)) {
          const [sStr, bStr] = tok.split(':');
          if (sStr === undefined || sStr.trim() === '' || bStr === undefined || bStr.trim() === '') {
            return { ok: false, error: 'Malformed bid token: ' + tok };
          }
          submitBid(st, Number(sStr), Number(bStr));
        }
      }
      if (map.PLAYS) {
        for (const tok of map.PLAYS.split(',').filter(Boolean)) {
          const [sStr, cStr] = tok.split(':');
          if (sStr === undefined || sStr.trim() === '' || !cStr) {
            return { ok: false, error: 'Malformed play token: ' + tok };
          }
          const cid = PC.parseCard(cStr);
          if (cid < 0) return { ok: false, error: 'Invalid played card: ' + cStr };
          playCard(st, Number(sStr), cid);
        }
      }
      return { ok: true, state: st, mode: map.MODE || 'solo' };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  // ---- 10 Curated Classic Oh Hell Tactical Puzzles (zero duplicate cards verified!) ----
  const parseList = str => str.trim().split(/\s+/).filter(Boolean).map(c => {
    const id = PC.parseCard(c);
    if (id < 0 || id > 51) throw new Error('Bad puzzle card: ' + c);
    return id;
  });

  const PUZZLES = [
    {
      id: 'p1-hook-avoid',
      titleKey: 'pz1Title',
      descKey: 'pz1Desc',
      hintKey: 'pz1Hint',
      build() {
        // Dealer Hook Rule: k=4, others bid 1,1,0 (sum=2), so forbidden bid = 2! Must pick 1 or 3.
        const st = createRound({
          rules: { numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'standard', hookRule: true, blindOneCard: false },
          roundIndex: 3, k: 4, dealer: 0, matchScores: [34, 30, 26, 20],
          trumpCard: PC.parseCard('H5'),
          hands: [
            parseList('HA HQ S10 C4'),
            parseList('HK H9 D10 C8'),
            parseList('SA SK C7 D3'),
            parseList('H3 H2 D6 C2')
          ],
          puzzleId: 'p1-hook-avoid'
        });
        submitBid(st, 1, 1);
        submitBid(st, 2, 1);
        submitBid(st, 3, 0);
        return st; // Seat 0 (Dealer) to bid, forbidden = 2
      }
    },
    {
      id: 'p2-exact-dump',
      titleKey: 'pz2Title',
      descKey: 'pz2Desc',
      hintKey: 'pz2Hint',
      build() {
        // Already hit bid (2/2)! Must safely lead low H4 instead of HK to avoid extra trick!
        const s2 = createRound({
          rules: { numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'standard', hookRule: true, blindOneCard: false },
          roundIndex: 3, k: 4, dealer: 3, matchScores: [40, 32, 30, 24],
          trumpCard: PC.parseCard('S2'),
          hands: [
            parseList('SA SK HK H4'),
            parseList('S3 S4 H9 H8'),
            parseList('S5 S6 H7 H6'),
            parseList('S7 S8 D10 DQ')
          ],
          puzzleId: 'p2-exact-dump'
        });
        submitBid(s2, 0, 2); submitBid(s2, 1, 1); submitBid(s2, 2, 1); submitBid(s2, 3, 1);
        playCard(s2, 0, PC.parseCard('SA')); playCard(s2, 1, PC.parseCard('S3')); playCard(s2, 2, PC.parseCard('S5')); playCard(s2, 3, PC.parseCard('S7'));
        playCard(s2, 0, PC.parseCard('SK')); playCard(s2, 1, PC.parseCard('S4')); playCard(s2, 2, PC.parseCard('S6')); playCard(s2, 3, PC.parseCard('S8'));
        return s2;
      }
    },
    {
      id: 'p3-force-over',
      titleKey: 'pz3Title',
      descKey: 'pz3Desc',
      hintKey: 'pz3Hint',
      build() {
        // Underbid round: total bids 3/4. Leader (Seat 1) already hit 1/1. Dump under or lead low to force Seat 1 to win!
        const st = createRound({
          rules: { numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'standard', hookRule: true, blindOneCard: false },
          roundIndex: 4, k: 3, dealer: 3, matchScores: [38, 45, 22, 18],
          trumpCard: PC.parseCard('D2'),
          hands: [
            parseList('CK C5 H4'),
            parseList('CA H10 C6'),
            parseList('CQ C9 H8'),
            parseList('C2 C3 D7')
          ],
          puzzleId: 'p3-force-over'
        });
        submitBid(st, 0, 1); submitBid(st, 1, 1); submitBid(st, 2, 0); submitBid(st, 3, 0);
        playCard(st, 0, PC.parseCard('CK')); playCard(st, 1, PC.parseCard('CA')); playCard(st, 2, PC.parseCard('C9')); playCard(st, 3, PC.parseCard('C2'));
        playCard(st, 1, PC.parseCard('H10')); playCard(st, 2, PC.parseCard('H8')); playCard(st, 3, PC.parseCard('D7'));
        return st; // Seat 0 holds C5, H4; follow H4 to avoid trick and let Seat 3 take it, or check eval!
      }
    },
    {
      id: 'p4-under-trump',
      titleKey: 'pz4Title',
      descKey: 'pz4Desc',
      hintKey: 'pz4Hint',
      build() {
        // Need 1 more trick (bid 2, won 1). West led H5, Seat 0 void in Hearts, cuts with D9 over D5/D3!
        const s3 = createRound({
          rules: { numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'standard', hookRule: true, blindOneCard: false },
          roundIndex: 3, k: 3, dealer: 3, matchScores: [28, 28, 26, 20],
          trumpCard: PC.parseCard('D2'),
          hands: [
            parseList('CA D9 S4'),
            parseList('C2 SA H5'),
            parseList('C4 S6 D5'),
            parseList('C9 S7 D3')
          ],
          puzzleId: 'p4-under-trump'
        });
        submitBid(s3, 0, 2); submitBid(s3, 1, 1); submitBid(s3, 2, 0); submitBid(s3, 3, 1);
        playCard(s3, 0, PC.parseCard('CA')); playCard(s3, 1, PC.parseCard('C2')); playCard(s3, 2, PC.parseCard('C4')); playCard(s3, 3, PC.parseCard('C9'));
        playCard(s3, 0, PC.parseCard('S4')); playCard(s3, 1, PC.parseCard('SA')); playCard(s3, 2, PC.parseCard('S6')); playCard(s3, 3, PC.parseCard('S7'));
        playCard(s3, 1, PC.parseCard('H5')); playCard(s3, 2, PC.parseCard('D5')); playCard(s3, 3, PC.parseCard('D3'));
        return s3;
      }
    },
    {
      id: 'p5-bust-spoiler',
      titleKey: 'pz5Title',
      descKey: 'pz5Desc',
      hintKey: 'pz5Hint',
      build() {
        // Already busted (1/0). Seat 2 (leader, 58 pts) bid 1 and holds SK; play SA to break Seat 2's contract!
        const s3 = createRound({
          rules: { numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'standard', hookRule: true, blindOneCard: false },
          roundIndex: 8, k: 3, dealer: 3, matchScores: [42, 36, 58, 22],
          trumpCard: PC.parseCard('C2'),
          hands: [
            parseList('HA SA S3'),
            parseList('H5 S8 D2'),
            parseList('H3 SK S6'),
            parseList('H7 S9 D4')
          ],
          puzzleId: 'p5-bust-spoiler'
        });
        submitBid(s3, 0, 0); submitBid(s3, 1, 0); submitBid(s3, 2, 1); submitBid(s3, 3, 1);
        playCard(s3, 0, PC.parseCard('HA')); playCard(s3, 1, PC.parseCard('H5')); playCard(s3, 2, PC.parseCard('H3')); playCard(s3, 3, PC.parseCard('H7'));
        return s3;
      }
    },
    {
      id: 'p6-penalty-save',
      titleKey: 'pz6Title',
      descKey: 'pz6Desc',
      hintKey: 'pz6Hint',
      build() {
        // Penalty mode: Seat 0 busted (1/0). Must duck with D4 instead of winning with DA to avoid extra -2 penalty!
        const st = createRound({
          rules: { numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'penalty', hookRule: true, blindOneCard: false },
          roundIndex: 4, k: 3, dealer: 3, matchScores: [24, 30, 18, 22],
          trumpCard: PC.parseCard('S2'),
          hands: [
            parseList('CA DA D4'),
            parseList('C3 DQ D7'),
            parseList('C4 DK D8'),
            parseList('C5 D6 D9')
          ],
          puzzleId: 'p6-penalty-save'
        });
        submitBid(st, 0, 0); submitBid(st, 1, 1); submitBid(st, 2, 1); submitBid(st, 3, 0);
        playCard(st, 0, PC.parseCard('CA')); playCard(st, 1, PC.parseCard('C3')); playCard(st, 2, PC.parseCard('C4')); playCard(st, 3, PC.parseCard('C5'));
        return st; // Seat 0 won 1/0 in penalty mode: lead D4 (duck) rather than DA (lose extra -2)!
      }
    },
    {
      id: 'p7-blind-one',
      titleKey: 'pz7Title',
      descKey: 'pz7Desc',
      hintKey: 'pz7Hint',
      build() {
        // Blind 1-card forehead round: see opponents' cards (trump S9, H2, C4) and trump suit S; decide bid 0 or 1!
        const st = createRound({
          rules: { numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'standard', hookRule: true, blindOneCard: true },
          roundIndex: 6, k: 1, dealer: 2, matchScores: [52, 48, 50, 44],
          trumpCard: PC.parseCard('S5'),
          hands: [
            parseList('SK'),
            parseList('S9'),
            parseList('H2'),
            parseList('C4')
          ],
          puzzleId: 'p7-blind-one'
        });
        submitBid(st, 3, 0);
        return st; // Seat 0 (blind!) to bid 0 or 1!
      }
    },
    {
      id: 'p8-overbid-trim',
      titleKey: 'pz8Title',
      descKey: 'pz8Desc',
      hintKey: 'pz8Hint',
      build() {
        // Heavy overbid: k=5, others already bid 2,2,2 (sum=6). Seat 0 (dealer) cannot bid -1, must bid carefully!
        const st = createRound({
          rules: { numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'standard', hookRule: true, blindOneCard: false },
          roundIndex: 2, k: 5, dealer: 0, matchScores: [20, 24, 22, 18],
          trumpCard: PC.parseCard('D3'),
          hands: [
            parseList('DA D8 HK S10 C4'),
            parseList('DK DQ D9 CA C7'),
            parseList('DJ D10 SA SK H2'),
            parseList('HA HQ H9 SQ SJ')
          ],
          puzzleId: 'p8-overbid-trim'
        });
        submitBid(st, 1, 2); submitBid(st, 2, 2); submitBid(st, 3, 2);
        return st; // Seat 0 to bid (heavy overbid competition!)
      }
    },
    {
      id: 'p9-squared-gamble',
      titleKey: 'pz9Title',
      descKey: 'pz9Desc',
      hintKey: 'pz9Hint',
      build() {
        // Squared scoring (10 + bid^2): 4 trumps AKQJ! Comparing bid 3 (19 pts) vs 4 (26 pts).
        const st = createRound({
          rules: { numPlayers: 4, ladderMode: '7_1_7', maxCap: 7, scoringMode: 'squared', hookRule: true, blindOneCard: false },
          roundIndex: 2, k: 5, dealer: 2, matchScores: [26, 35, 29, 19],
          trumpCard: PC.parseCard('H2'),
          hands: [
            parseList('HA HK HQ HJ S9'),
            parseList('H10 H8 SA D4 C3'),
            parseList('H7 H6 SK D5 C4'),
            parseList('H5 H4 SQ D6 C5')
          ],
          puzzleId: 'p9-squared-gamble'
        });
        submitBid(st, 3, 0);
        return st; // Seat 0 to bid in squared mode!
      }
    },
    {
      id: 'p10-nt-squeeze',
      titleKey: 'pz10Title',
      descKey: 'pz10Desc',
      hintKey: 'pz10Hint',
      build() {
        // No Trump (NT) endgame squeeze (trumpCard=null, trumpSuit=-1), Seat 0 bid 1 won 0, 2 tricks left.
        // Must cash SA first then yield HQ; leading HQ first lets Seat 2 win HA and lead C5 to Seat 3's C7, stranding SA for 0 tricks!
        const st = createRound({
          rules: { numPlayers: 4, ladderMode: '1_max', maxCap: 13, scoringMode: 'standard', hookRule: true, blindOneCard: false },
          roundIndex: 1, k: 2, dealer: 3, matchScores: [12, 11, 10, 10],
          trumpCard: null, trumpSuit: -1,
          hands: [
            parseList('SA HQ'),
            parseList('S4 HK'),
            parseList('C5 HA'),
            parseList('C7 H3')
          ],
          puzzleId: 'p10-nt-squeeze'
        });
        submitBid(st, 0, 1); submitBid(st, 1, 1); submitBid(st, 2, 1); submitBid(st, 3, 1);
        return st; // Seat 0 leads SA (1/1) then yields HQ to HK/HA; leading HQ first gets stranded for 0 tricks!
      }
    }
  ];

  function getPuzzleById(id) {
    return PUZZLES.find(p => p.id === id) || null;
  }

  const api = {
    MIN_PLAYERS,
    MAX_PLAYERS,
    DECK_SIZE,
    DEFAULT_RULES,
    RULE_PRESETS,
    normZero,
    rankOf,
    maxTricksWithTrump,
    maxTricksTotal,
    normalizeRules,
    buildLadder,
    detectPreset,
    mulberry32,
    shuffleDeck,
    scoreRoundForSeat,
    nextSeat,
    sortHand,
    handCountOf,
    sumBidsPlaced,
    getForbiddenBid,
    getLegalBids,
    isBlindBiddingRound,
    getLeadSuit,
    getTrickWinner,
    getLegalCards,
    getLegalCardsFromVisible,
    computeVoidSuits,
    computePlayedCards,
    cloneState,
    createRound,
    createMatch,
    createNextRound,
    finalizeRound,
    submitBid,
    playCard,
    applyAction,
    bumpControllerEpoch,
    sanitizeStateForPlayer,
    createVisibleState,
    encodeRecord,
    decodeRecord,
    PUZZLES,
    getPuzzleById
  };

  root.OhHellCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
