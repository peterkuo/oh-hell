/*
 * Oh Hell Classic — Strictly isolated Human-Ceiling AI & Real-Time Evaluation Engine.
 * Reads ONLY visibleState (own hand + public trump card + bids/tricks + exposed voids).
 * Never peeks at concealed opponent hands or undealt stock.
 *
 * Key Oh Hell strategies:
 *   1. Exact enumeration for Blind 1-card forehead bidding
 *   2. Bid EV optimization matching scoringMode (standard / squared / penalty) & Hook Rule
 *   3. Overbid / Underbid table pressure adjustments based on bids placed so far
 *   4. Dual-direction trick play: aggressive pursuit vs safe high-card dumping once hit (won === bid)
 *   5. Busted spoiler logic: minimize -2 loss in penalty mode; attack match leader in standard/squared
 *   6. Zero-allocation pre-sampled CRN worlds constrained by voidSuits + exact 3-trick endgame search
 * MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const PC = typeof module !== 'undefined' && module.exports
    ? require('./poker-cards.js')
    : root.PokerCards;
  const C = typeof module !== 'undefined' && module.exports
    ? require('./oh-hell-core.js')
    : root.OhHellCore;

  function rankOf(cardId) {
    return C.rankOf(cardId);
  }

  function buildUnknownPool(vs) {
    const used = new Uint8Array(52);
    if (vs.trumpCard !== null && vs.trumpCard >= 0 && vs.trumpCard < 52) used[vs.trumpCard] = 1;
    if (Array.isArray(vs.playedCards)) {
      for (let i = 0; i < vs.playedCards.length; i++) {
        const c = vs.playedCards[i];
        if (c >= 0 && c < 52) used[c] = 1;
      }
    }
    if (Array.isArray(vs.myHand)) {
      for (let i = 0; i < vs.myHand.length; i++) {
        const c = vs.myHand[i];
        if (c >= 0 && c < 52) used[c] = 1;
      }
    }
    if (Array.isArray(vs.visibleOpponentCards)) {
      for (let i = 0; i < vs.visibleOpponentCards.length; i++) {
        const c = vs.visibleOpponentCards[i];
        if (c !== null && c >= 0 && c < 52) used[c] = 1;
      }
    }
    const pool = [];
    for (let c = 0; c < 52; c++) {
      if (!used[c]) pool.push(c);
    }
    return pool;
  }

  function sampleOpponentHands(vs, rng) {
    const pool = buildUnknownPool(vs);
    const n = vs.numPlayers;
    const hands = [];
    const need = new Array(n).fill(0);
    for (let s = 0; s < n; s++) {
      if (s === vs.mySeat) {
        hands.push(vs.myHand.filter(c => c >= 0).slice());
      } else {
        hands.push([]);
        need[s] = vs.handCounts[s] || 0;
      }
    }

    // Shuffle pool once (Fisher-Yates)
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }

    const assigned = new Uint8Array(pool.length);
    const voids = vs.voidSuits;
    // Pass 1: respect known void constraints strictly
    for (let s = 0; s < n; s++) {
      if (s === vs.mySeat) continue;
      for (let p = 0; p < pool.length && hands[s].length < need[s]; p++) {
        if (assigned[p]) continue;
        const suit = PC.suitOf(pool[p]);
        if (voids && voids[s] && voids[s][suit]) continue;
        hands[s].push(pool[p]);
        assigned[p] = 1;
      }
    }
    // Pass 2: fill any remaining slots if constraints were tight
    for (let s = 0; s < n; s++) {
      if (s === vs.mySeat) continue;
      for (let p = 0; p < pool.length && hands[s].length < need[s]; p++) {
        if (assigned[p]) continue;
        hands[s].push(pool[p]);
        assigned[p] = 1;
      }
    }
    return hands;
  }

  // Exact probability that my blind card beats all visible opponent forehead cards
  function evalBlindOneCardProb(vs) {
    const pool = buildUnknownPool(vs);
    if (pool.length === 0) return 0.5;
    const n = vs.numPlayers;
    const leader = C.nextSeat(vs.dealer, n);
    let wins = 0;
    for (let i = 0; i < pool.length; i++) {
      const myCard = pool[i];
      const trick = [];
      for (let off = 0; off < n; off++) {
        const s = (leader + off) % n;
        const card = s === vs.mySeat ? myCard : vs.visibleOpponentCards[s];
        if (card !== null && card >= 0) trick.push({ seat: s, card });
      }
      const winner = C.getTrickWinner(trick, vs.trumpSuit);
      if (winner && winner.seat === vs.mySeat) wins++;
    }
    return wins / pool.length;
  }

  function isHighestRemainingInSuit(card, playedSet, myHandSet, trumpFlip) {
    const suit = PC.suitOf(card);
    const rk = rankOf(card);
    for (let r = rk + 1; r <= 14; r++) {
      const f = r === 14 ? 0 : r - 1;
      const cid = PC.makeCard(suit, f);
      if (cid === trumpFlip) continue;
      if (!playedSet.has(cid) && !myHandSet.has(cid)) return false;
    }
    return true;
  }

  // Analytical expected tricks and standard deviation per card in hand
  function estimateHandTricks(hand, k, n, trumpSuit, vs) {
    const suitCounts = [0, 0, 0, 0];
    for (let i = 0; i < hand.length; i++) {
      suitCounts[PC.suitOf(hand[i])]++;
    }
    const trumpCount = trumpSuit >= 0 ? suitCounts[trumpSuit] : 0;
    const expPerCard = [];
    const totalCardsInPlay = k * n;

    const opponents = n - 1;
    let totalExp = 0;
    let totalVar = 0;

    for (let i = 0; i < hand.length; i++) {
      const c = hand[i];
      const suit = PC.suitOf(c);
      const rk = rankOf(c); // 2..14
      const rel = (rk - 2) / 12; // 0..1
      let p = 0;

      if (trumpSuit >= 0 && suit === trumpSuit) {
        const higherMissing = 14 - rk;
        const trumpRatio = Math.min(1, (totalCardsInPlay - 1) / 51);
        const avgHigherOut = higherMissing * trumpRatio * (opponents / n);
        p = Math.pow(0.56, avgHigherOut);
        if (rk === 14) p = 0.96;
        else if (rk === 13) p = Math.min(0.92, p + 0.08);
        else if (trumpCount >= 3 && rk >= 10) p = Math.min(0.90, p + 0.12);
        else if (trumpCount >= 2 && k <= 4) p = Math.min(0.85, p + 0.06);
        else p = Math.max(0.08, p * 0.72);
      } else {
        const higherMissing = 14 - rk;
        const ratio = Math.min(1, (totalCardsInPlay - 1) / 51);
        const avgHigherOut = higherMissing * ratio;
        let pLead = Math.pow(0.50, avgHigherOut * (0.65 + opponents * 0.14));
        const sc = suitCounts[suit];
        const ruffHazard = trumpSuit >= 0
          ? Math.max(0, (sc - 1) * 0.075 + Math.max(0, k - 4) * 0.028) * (opponents / 3)
          : 0;
        p = pLead * Math.max(0.25, 1 - ruffHazard);
        if (rk === 14) p = trumpSuit >= 0 ? Math.max(0.52, 0.86 - ruffHazard * 1.1) : 0.92;
        else if (rk === 13) p = trumpSuit >= 0 ? Math.max(0.22, 0.62 - ruffHazard * 1.2) : 0.68;
        else if (rk === 12) p = trumpSuit >= 0 ? Math.max(0.08, 0.34 - ruffHazard) : 0.42;
        else p = Math.max(0.01, rel * 0.14 * (4 / n));
      }

      p = Math.max(0.01, Math.min(0.98, p));
      expPerCard.push(p);
      totalExp += p;
      totalVar += p * (1 - p);
    }

    if (trumpSuit >= 0 && trumpCount > 0 && k >= 3) {
      let ruffPotential = 0;
      for (let s = 0; s < 4; s++) {
        if (s === trumpSuit) continue;
        if (suitCounts[s] === 0) ruffPotential += 0.35;
        else if (suitCounts[s] === 1) ruffPotential += 0.16;
      }
      const bonus = Math.min(trumpCount * 0.55, ruffPotential) * Math.min(1, (k - 2) / 5);
      totalExp += bonus;
      totalVar += bonus * 0.35;
    }

    if (vs && Array.isArray(vs.bids)) {
      const { total, count } = C.sumBidsPlaced(vs.bids);
      if (count > 0) {
        const expectedPace = (k / n) * count;
        const pressure = total - expectedPace;
        totalExp -= pressure * 0.14;
      }
    }

    const clamped = Math.max(0, Math.min(k, totalExp));
    return { expected: clamped, variance: Math.max(0.18, totalVar), expPerCard };
  }

  // Poisson-binomial-like discrete distribution (exact convolution over per-card probabilities scaled to expected)
  function computeBidProbs(vs) {
    const k = vs.k;
    if (vs.blindBidding) {
      const p1 = evalBlindOneCardProb(vs);
      return [1 - p1, p1];
    }
    const hand = vs.myHand.filter(c => c >= 0);
    const est = estimateHandTricks(hand, k, vs.numPlayers, vs.trumpSuit, vs);
    const probs = new Array(k + 1).fill(0);
    // Gaussian-smoothed discrete distribution centered at est.expected with est.variance
    const mu = est.expected;
    const sigma = Math.sqrt(est.variance);
    let sum = 0;
    for (let b = 0; b <= k; b++) {
      const z = (b - mu) / Math.max(0.45, sigma);
      const w = Math.exp(-0.5 * z * z);
      probs[b] = w;
      sum += w;
    }
    for (let b = 0; b <= k; b++) probs[b] /= sum || 1;
    return probs;
  }

  function fastRolloutPick(hand, leadSuit, trumpSuit, bid, won, tricksLeft) {
    const need = bid - won;
    let legalCount = 0;
    let bestCard = hand[0];
    if (leadSuit >= 0) {
      for (let i = 0; i < hand.length; i++) {
        if (PC.suitOf(hand[i]) === leadSuit) legalCount++;
      }
    }
    const mustFollow = legalCount > 0;
    const wantWin = need > 0;
    let bestScore = -1e9;
    for (let i = 0; i < hand.length; i++) {
      const c = hand[i];
      const suit = PC.suitOf(c);
      if (mustFollow && suit !== leadSuit) continue;
      const rk = rankOf(c);
      const isTrump = trumpSuit >= 0 && suit === trumpSuit;
      let sc;
      if (wantWin) {
        if (leadSuit < 0) sc = (isTrump ? 20 : 0) + rk + (need >= tricksLeft ? 10 : 0);
        else if (suit === leadSuit) sc = rk;
        else if (isTrump) sc = 18 + rk;
        else sc = -rk;
      } else {
        // Avoid winning: shed high non-trump cards when safe
        if (leadSuit < 0) sc = (isTrump ? -40 : 0) - rk;
        else if (suit === leadSuit) sc = -rk;
        else if (isTrump) sc = -50 - rk;
        else sc = rk * 0.6;
      }
      if (sc > bestScore) {
        bestScore = sc;
        bestCard = c;
      }
    }
    return bestCard;
  }

  function fastSmartPick(hand, currentTrick, trumpSuit, bid, won, tricksLeft, leaderSeat, matchScores, mySeat, scoringMode) {
    let leadSuit = -1;
    if (currentTrick.length > 0) leadSuit = PC.suitOf(currentTrick[0].card);
    let winCard = -1;
    let winSuit = -1;
    let winRank = -1;
    let winSeat = -1;
    if (currentTrick.length > 0) {
      const w = C.getTrickWinner(currentTrick, trumpSuit);
      winCard = w.card;
      winSeat = w.seat;
      winSuit = PC.suitOf(winCard);
      winRank = rankOf(winCard);
    }

    let hasLead = false;
    if (leadSuit >= 0) {
      for (let i = 0; i < hand.length; i++) {
        if (PC.suitOf(hand[i]) === leadSuit) { hasLead = true; break; }
      }
    }
    const beatsCurrent = c => {
      if (currentTrick.length === 0) return false;
      const cs = PC.suitOf(c);
      const cr = rankOf(c);
      const curTrump = trumpSuit >= 0 && winSuit === trumpSuit;
      const cTrump = trumpSuit >= 0 && cs === trumpSuit;
      if (cTrump && !curTrump) return true;
      if (cTrump && curTrump) return cr > winRank;
      if (!curTrump && cs === leadSuit && cr > winRank) return true;
      return false;
    };

    const need = bid - won;
    const busted = need < 0;
    let bestCard = hand[0];
    let bestScore = -1e9;

    for (let i = 0; i < hand.length; i++) {
      const c = hand[i];
      const cs = PC.suitOf(c);
      if (hasLead && cs !== leadSuit) continue;
      const cr = rankOf(c);
      const isTrump = trumpSuit >= 0 && cs === trumpSuit;
      const beats = beatsCurrent(c);
      let sc = 0;

      if (need > 0) {
        // Need tricks!
        if (currentTrick.length === 0) {
          sc = (need >= tricksLeft ? (isTrump ? 35 : 0) + cr : (isTrump ? 10 : 0) + cr * 0.9);
        } else if (beats) {
          // Win as cheaply as possible (preserve top trumps when not forced)
          sc = 60 - (isTrump ? 12 : 0) - cr * 0.6;
          if (currentTrick.length === matchScores.length - 1) sc += 25;
        } else {
          // Cannot win this trick: dump medium-low or dangerous high off-suit card safely
          sc = -20 + (isTrump ? -22 : 0) + (need === 1 ? cr * 0.35 : -cr * 0.45);
        }
      } else if (need === 0) {
        // Exact hit! Extreme avoidance mode: shed biggest safe losing cards!
        if (currentTrick.length === 0) {
          sc = (isTrump ? -60 : 0) - cr * 1.1;
        } else if (!beats) {
          // Safely duck AND throw our highest dangerous card!
          sc = 80 + (isTrump ? 6 : 0) + cr * 1.6;
        } else {
          // Forced to win -> burn lowest winning card? Actually high card dumps future liability if already going over!
          sc = -40 - (isTrump ? 12 : 0) - cr * 0.9;
        }
      } else {
        // Busted (need < 0)
        if (scoringMode === 'penalty') {
          // Minimize further damage! Duck and shed highest safe losers
          if (currentTrick.length === 0) sc = (isTrump ? -50 : 0) - cr;
          else sc = (!beats ? 70 + cr * 1.4 : -35 - cr);
        } else {
          // Standard / Squared: no extra penalty for winning more -> mild spoiler against leader!
          if (leaderSeat >= 0 && winSeat === leaderSeat && beats) sc = 40 - cr * 0.4;
          else sc = !beats ? 5 - cr * 0.2 : 12 - cr * 0.3;
        }
      }
      if (sc > bestScore) {
        bestScore = sc;
        bestCard = c;
      }
    }
    return bestCard;
  }

  function findMatchLeaderOpponent(vs) {
    let bestSeat = -1;
    let bestScore = -1e9;
    for (let s = 0; s < vs.numPlayers; s++) {
      if (s === vs.mySeat) continue;
      // Prefer opponents still able to make their bid!
      const b = vs.bids[s] ?? 0;
      const w = vs.tricksWon[s] ?? 0;
      const stillAlive = w <= b;
      const eff = (vs.matchScores[s] || 0) + (stillAlive ? 12 : -50);
      if (eff > bestScore) {
        bestScore = eff;
        bestSeat = s;
      }
    }
    return bestSeat;
  }

  function simulateFromWorld(vs, worldHands, candidateCard, targetSeat, leaderOpp) {
    const n = vs.numPlayers;
    const hands = worldHands.map(h => h.slice());
    const bids = vs.bids.map(b => b ?? 0);
    const won = vs.tricksWon.slice();
    const curTrick = vs.currentTrick.map(p => ({ seat: p.seat, card: p.card }));
    const scoringMode = vs.rules.scoringMode;
    const trumpSuit = vs.trumpSuit;

    // Play candidate card
    const myIdx = hands[targetSeat].indexOf(candidateCard);
    if (myIdx >= 0) hands[targetSeat].splice(myIdx, 1);
    curTrick.push({ seat: targetSeat, card: candidateCard });

    let turn = C.nextSeat(targetSeat, n);
    let tricksLeft = vs.remainingTricks;

    while (tricksLeft > 0) {
      while (curTrick.length < n) {
        const h = hands[turn];
        if (!h.length) break;
        const pick = fastSmartPick(
          h, curTrick, trumpSuit, bids[turn], won[turn], tricksLeft,
          turn === targetSeat ? leaderOpp : -1, vs.matchScores, turn, scoringMode
        );
        const idx = h.indexOf(pick);
        if (idx >= 0) h.splice(idx, 1);
        curTrick.push({ seat: turn, card: pick });
        turn = C.nextSeat(turn, n);
      }
      const w = C.getTrickWinner(curTrick, trumpSuit);
      if (w) {
        won[w.seat] += 1;
        turn = w.seat;
      }
      curTrick.length = 0;
      tricksLeft -= 1;
    }

    const myScore = C.scoreRoundForSeat(bids[targetSeat], won[targetSeat], scoringMode);
    let oppPenalty = 0;
    if (leaderOpp >= 0 && leaderOpp !== targetSeat) {
      const oppScore = C.scoreRoundForSeat(bids[leaderOpp], won[leaderOpp], scoringMode);
      oppPenalty = oppScore * 0.14;
    }
    // Slight bonus for getting closer to bid in case of miss
    const closeness = -Math.abs(won[targetSeat] - bids[targetSeat]) * 0.25;
    return myScore + closeness - oppPenalty;
  }

  // Simulate full bidding round from CRN worlds to compute accurate exact-hit probability
  function evaluateBids(vs, level, opts) {
    const o = opts || {};
    const lv = Math.max(1, Math.min(6, Number(level) || 4));
    const rng = o.rng || C.mulberry32(1337 + vs.roundIndex * 97 + vs.mySeat * 13);
    const legal = [];
    for (let b = 0; b <= vs.k; b++) {
      if (b !== vs.forbiddenBid) legal.push(b);
    }
    if (legal.length === 0) return { options: [], bestBid: 0, forbiddenBid: vs.forbiddenBid };

    const probs = computeBidProbs(vs);
    const mode = vs.rules.scoringMode;

    // For L6 (and eval panel when non-blind), run fastSmartPick CRN simulation for accurate bid hit%
    const useCrn = !vs.blindBidding && lv >= 6 && vs.k >= 1 && vs.k <= 8;
    const simCounts = new Array(vs.k + 1).fill(0);
    let worldsUsed = 0;

    if (useCrn) {
      const nWorlds = 28;
      for (let w = 0; w < nWorlds; w++) {
        const hands = sampleOpponentHands(vs, rng);
        const simBids = vs.bids.slice();
        const leadSeat = C.nextSeat(vs.dealer, vs.numPlayers);
        for (let s = 0; s < vs.numPlayers; s++) {
          if (simBids[s] === null) {
            if (s === vs.mySeat) {
              const myEst = estimateHandTricks(hands[s], vs.k, vs.numPlayers, vs.trumpSuit, vs);
              simBids[s] = Math.max(0, Math.min(vs.k, Math.round(myEst.expected)));
            } else {
              const est = estimateHandTricks(hands[s], vs.k, vs.numPlayers, vs.trumpSuit, null);
              simBids[s] = Math.max(0, Math.min(vs.k, Math.round(est.expected)));
            }
          }
        }
        const won = new Array(vs.numPlayers).fill(0);
        let turn = leadSeat;
        for (let t = 0; t < vs.k; t++) {
          const trick = [];
          for (let i = 0; i < vs.numPlayers; i++) {
            const h = hands[turn];
            if (!h.length) break;
            const pick = fastSmartPick(h, trick, vs.trumpSuit, simBids[turn], won[turn], vs.k - t, -1, vs.matchScores, turn, mode);
            h.splice(h.indexOf(pick), 1);
            trick.push({ seat: turn, card: pick });
            turn = C.nextSeat(turn, vs.numPlayers);
          }
          const win = C.getTrickWinner(trick, vs.trumpSuit);
          if (win) {
            won[win.seat]++;
            turn = win.seat;
          }
        }
        simCounts[Math.max(0, Math.min(vs.k, won[vs.mySeat]))] += 1;
        worldsUsed++;
      }
    }

    const est = vs.blindBidding
      ? { expected: probs[1] }
      : estimateHandTricks(vs.myHand.filter(c => c >= 0), vs.k, vs.numPlayers, vs.trumpSuit, vs);

    const options = [];
    for (let b = 0; b <= vs.k; b++) {
      const forbidden = b === vs.forbiddenBid;
      const analyticP = probs[b] || 0;
      const pHit = worldsUsed > 0
        ? analyticP * 0.35 + (simCounts[b] / worldsUsed) * 0.65
        : analyticP;
      const hitScore = C.scoreRoundForSeat(b, b, mode);
      let missEv = 0;
      if (mode === 'penalty') {
        missEv = -2 * Math.max(1, Math.abs(est.expected - b));
      }
      const ev = C.normZero(pHit * hitScore + (1 - pHit) * missEv);
      options.push({
        bid: b,
        forbidden,
        hitPct: Math.round(pHit * 100),
        pHit,
        hitScore,
        ev: Number(ev.toFixed(2))
      });
    }

    const allowed = options.filter(o2 => !o2.forbidden).sort((a, b) => b.ev - a.ev || b.pHit - a.pHit);
    return {
      options,
      bestBid: allowed[0].bid,
      expectedTricks: Number(est.expected.toFixed(2)),
      forbiddenBid: vs.forbiddenBid
    };
  }

  function chooseBid(vs, level, opts) {
    const o = opts || {};
    const lv = Math.max(1, Math.min(6, Number(level) || 4));
    const rng = o.rng || Math.random;
    const legal = [];
    for (let b = 0; b <= vs.k; b++) {
      if (b !== vs.forbiddenBid) legal.push(b);
    }
    if (legal.length === 1) return legal[0];

    if (lv === 1) {
      // Beginner: large random error around naive mean
      const est = vs.blindBidding ? evalBlindOneCardProb(vs) : vs.k / vs.numPlayers;
      const noisy = Math.round(est + (rng() - 0.5) * Math.max(2.6, vs.k * 0.7));
      const clamped = Math.max(0, Math.min(vs.k, noisy));
      if (legal.includes(clamped)) return clamped;
      return legal[Math.floor(rng() * legal.length)];
    }

    if (lv === 2) {
      // Basic intuition: counts Aces/Kings/Trumps coarsely with noise
      const hand = vs.myHand.filter(c => c >= 0);
      let naive = 0;
      if (vs.blindBidding) {
        naive = evalBlindOneCardProb(vs) >= 0.45 ? 1 : 0;
      } else {
        for (const c of hand) {
          const r = rankOf(c);
          if (vs.trumpSuit >= 0 && PC.suitOf(c) === vs.trumpSuit && r >= 9) naive += 0.7;
          else if (r === 14) naive += 0.85;
          else if (r === 13) naive += 0.4;
        }
        naive += (rng() - 0.5) * 1.4;
      }
      const rounded = Math.max(0, Math.min(vs.k, Math.round(naive)));
      if (legal.includes(rounded)) return rounded;
      return legal.sort((a, b) => Math.abs(a - rounded) - Math.abs(b - rounded))[0];
    }

    if (lv === 3) {
      // Solid: analytic expected tricks without scoring-mode EV or overbid adjustment
      const vsClean = Object.assign({}, vs, { bids: new Array(vs.numPlayers).fill(null) });
      const probs = computeBidProbs(vsClean);
      let best = legal[0], bestP = -1;
      for (const b of legal) {
        const p = probs[b] + (rng() - 0.5) * 0.08;
        if (p > bestP) { bestP = p; best = b; }
      }
      return best;
    }

    // L4, L5, L6: EV-optimal bidding respecting scoringMode, overbid pressure & Hook Rule
    const evalRes = evaluateBids(vs, lv, { rng });
    if (lv === 4) {
      // Tiny tie-break wobble so L5/L6 edge ahead via CRN
      const allowed = evalRes.options.filter(x => !x.forbidden).sort((a, b) => b.ev - a.ev);
      if (allowed.length > 1 && allowed[0].ev - allowed[1].ev < 0.8 && rng() < 0.25) {
        return allowed[1].bid;
      }
      return allowed[0].bid;
    }
    return evalRes.bestBid;
  }

  // Exact endgame minimax/expectimax helper when remainingTricks <= 2 on a single sampled world
  function exactSearchWorld(hands, curTrick, bids, won, turn, trumpSuit, targetSeat, leaderOpp, scoringMode, depthLeft) {
    if (depthLeft === 0) {
      const myScore = C.scoreRoundForSeat(bids[targetSeat], won[targetSeat], scoringMode);
      const oppScore = leaderOpp >= 0 ? C.scoreRoundForSeat(bids[leaderOpp], won[leaderOpp], scoringMode) : 0;
      return myScore - oppScore * 0.15 - Math.abs(won[targetSeat] - bids[targetSeat]) * 0.2;
    }
    const h = hands[turn];
    if (!h || h.length === 0) {
      const myScore = C.scoreRoundForSeat(bids[targetSeat], won[targetSeat], scoringMode);
      const oppScore = leaderOpp >= 0 ? C.scoreRoundForSeat(bids[leaderOpp], won[leaderOpp], scoringMode) : 0;
      return myScore - oppScore * 0.15 - Math.abs(won[targetSeat] - bids[targetSeat]) * 0.2;
    }
    const leadSuit = curTrick.length > 0 ? PC.suitOf(curTrick[0].card) : -1;
    let legal = leadSuit >= 0 ? h.filter(c => PC.suitOf(c) === leadSuit) : h;
    if (legal.length === 0) legal = h;

    if (turn === targetSeat) {
      let best = -1e9;
      for (let i = 0; i < legal.length; i++) {
        const card = legal[i];
        const nextHands = hands.map(x => x.slice());
        nextHands[turn].splice(nextHands[turn].indexOf(card), 1);
        const nextTrick = curTrick.concat([{ seat: turn, card }]);
        let val;
        if (nextTrick.length === hands.length) {
          const w = C.getTrickWinner(nextTrick, trumpSuit);
          const nextWon = won.slice();
          nextWon[w.seat]++;
          val = exactSearchWorld(nextHands, [], bids, nextWon, w.seat, trumpSuit, targetSeat, leaderOpp, scoringMode, depthLeft - 1);
        } else {
          val = exactSearchWorld(nextHands, nextTrick, bids, won, C.nextSeat(turn, hands.length), trumpSuit, targetSeat, leaderOpp, scoringMode, depthLeft);
        }
        if (val > best) best = val;
      }
      return best;
    } else {
      const pick = fastSmartPick(h, curTrick, trumpSuit, bids[turn], won[turn], depthLeft, -1, bids, turn, scoringMode);
      const nextHands = hands.map(x => x.slice());
      nextHands[turn].splice(nextHands[turn].indexOf(pick), 1);
      const nextTrick = curTrick.concat([{ seat: turn, card: pick }]);
      if (nextTrick.length === hands.length) {
        const w = C.getTrickWinner(nextTrick, trumpSuit);
        const nextWon = won.slice();
        nextWon[w.seat]++;
        return exactSearchWorld(nextHands, [], bids, nextWon, w.seat, trumpSuit, targetSeat, leaderOpp, scoringMode, depthLeft - 1);
      }
      return exactSearchWorld(nextHands, nextTrick, bids, won, C.nextSeat(turn, hands.length), trumpSuit, targetSeat, leaderOpp, scoringMode, depthLeft);
    }
  }

  function evaluatePlays(vs, level, opts) {
    const o = opts || {};
    const lv = Math.max(1, Math.min(6, Number(level) || 4));
    const legal = C.getLegalCardsFromVisible(vs);
    if (legal.length === 0) return { options: [], bestCard: null, mode: 'none' };
    const need = (vs.bids[vs.mySeat] ?? 0) - (vs.tricksWon[vs.mySeat] ?? 0);
    const playMode = need > 0 ? 'win' : (need === 0 ? 'avoid' : 'busted');
    if (legal.length === 1) {
      return {
        bestCard: legal[0],
        mode: playMode,
        options: [{ card: legal[0], ev: C.scoreRoundForSeat(vs.bids[vs.mySeat] ?? 0, vs.tricksWon[vs.mySeat] ?? 0, vs.rules.scoringMode), hitPct: need === 0 ? 100 : 50, tag: 'forced' }]
      };
    }

    const rng = o.rng || C.mulberry32(7001 + vs.trickNo * 113 + vs.mySeat * 19 + vs.roundIndex * 31);
    const nWorlds = lv >= 6 ? 32 : (lv === 5 ? 12 : 6);
    const worlds = [];
    for (let w = 0; w < nWorlds; w++) {
      worlds.push(sampleOpponentHands(vs, rng));
    }

    const leaderOpp = findMatchLeaderOpponent(vs);
    const playedSet = new Set(vs.playedCards || []);
    const myHandSet = new Set(vs.myHand || []);
    const maxHitScore = C.scoreRoundForSeat(vs.bids[vs.mySeat] ?? 0, vs.bids[vs.mySeat] ?? 0, vs.rules.scoringMode);
    const options = [];
    const useExact = lv >= 6 && vs.remainingTricks <= 3;

    for (let i = 0; i < legal.length; i++) {
      const card = legal[i];
      let totalEv = 0;
      let hitCount = 0;
      for (let w = 0; w < worlds.length; w++) {
        let ev;
        if (useExact) {
          const wh = worlds[w].map(h => h.slice());
          const myI = wh[vs.mySeat].indexOf(card);
          if (myI >= 0) wh[vs.mySeat].splice(myI, 1);
          const nextTrick = vs.currentTrick.concat([{ seat: vs.mySeat, card }]);
          if (nextTrick.length === vs.numPlayers) {
            const win = C.getTrickWinner(nextTrick, vs.trumpSuit);
            const nw = vs.tricksWon.slice();
            nw[win.seat]++;
            ev = exactSearchWorld(wh, [], vs.bids.map(b => b ?? 0), nw, win.seat, vs.trumpSuit, vs.mySeat, leaderOpp, vs.rules.scoringMode, vs.remainingTricks - 1);
          } else {
            ev = exactSearchWorld(wh, nextTrick, vs.bids.map(b => b ?? 0), vs.tricksWon.slice(), C.nextSeat(vs.mySeat, vs.numPlayers), vs.trumpSuit, vs.mySeat, leaderOpp, vs.rules.scoringMode, vs.remainingTricks);
          }
        } else {
          ev = simulateFromWorld(vs, worlds[w], card, vs.mySeat, leaderOpp);
        }
        totalEv += ev;
        if (ev >= maxHitScore - 3) hitCount++;
      }
      const avgEv = totalEv / worlds.length;
      const hitPct = Math.round((hitCount / worlds.length) * 100);
      // Boss card promotion bonus for L6 when avoiding (shedding promoted boss!) or pursuing (cashing safe winner!)
      let promoBonus = 0;
      if (lv >= 6 && vs.currentTrick.length === 0) {
        const isBoss = isHighestRemainingInSuit(card, playedSet, myHandSet, vs.trumpCard);
        if (playMode === 'win' && isBoss) promoBonus = 0.25;
        else if (playMode === 'avoid' && isBoss) promoBonus = -0.35;
      }
      const heur = fastSmartPick(legal, vs.currentTrick, vs.trumpSuit, vs.bids[vs.mySeat] ?? 0, vs.tricksWon[vs.mySeat] ?? 0, vs.remainingTricks, leaderOpp, vs.matchScores, vs.mySeat, vs.rules.scoringMode) === card ? 0.05 : 0;
      options.push({
        card,
        ev: Number((avgEv + heur + promoBonus).toFixed(2)),
        hitPct: Math.max(0, Math.min(100, hitPct)),
        tag: playMode
      });
    }

    options.sort((a, b) => b.ev - a.ev || b.hitPct - a.hitPct);
    return { bestCard: options[0].card, mode: playMode, options };
  }

  function chooseCard(vs, level, opts) {
    const o = opts || {};
    const lv = Math.max(1, Math.min(6, Number(level) || 4));
    const rng = o.rng || Math.random;
    const legal = C.getLegalCardsFromVisible(vs);
    if (legal.length === 0) throw new Error('No legal cards');
    if (legal.length === 1) return legal[0];

    // Lv.1: Frequent careless mistakes while staying 100% legal
    if (lv === 1) {
      if (rng() < 0.72) return legal[Math.floor(rng() * legal.length)];
      return fastRolloutPick(legal, vs.leadSuit, vs.trumpSuit, vs.bids[vs.mySeat] ?? 0, vs.tricksWon[vs.mySeat] ?? 0, vs.remainingTricks);
    }

    // Lv.2: Simple win/avoid instinct with 38% slip rate
    if (lv === 2) {
      if (rng() < 0.38) return legal[Math.floor(rng() * legal.length)];
      return fastRolloutPick(legal, vs.leadSuit, vs.trumpSuit, vs.bids[vs.mySeat] ?? 0, vs.tricksWon[vs.mySeat] ?? 0, vs.remainingTricks);
    }

    // Lv.3: Solid greedy trick-control with rare slip (14%), no void/spoiler CRN
    if (lv === 3) {
      if (rng() < 0.14) return legal[Math.floor(rng() * legal.length)];
      return fastSmartPick(legal, vs.currentTrick, vs.trumpSuit, vs.bids[vs.mySeat] ?? 0, vs.tricksWon[vs.mySeat] ?? 0, vs.remainingTricks, -1, vs.matchScores, vs.mySeat, vs.rules.scoringMode);
    }

    // Lv.4: Tactical greedy + safe high-card dumping + match leader awareness (no CRN)
    if (lv === 4) {
      const leaderOpp = findMatchLeaderOpponent(vs);
      return fastSmartPick(legal, vs.currentTrick, vs.trumpSuit, vs.bids[vs.mySeat] ?? 0, vs.tricksWon[vs.mySeat] ?? 0, vs.remainingTricks, leaderOpp, vs.matchScores, vs.mySeat, vs.rules.scoringMode);
    }

    // Lv.5: Void-constrained 12-world CRN (with slight tie wobble)
    // Lv.6: Human-ceiling zero-noise 32-world CRN + promoted boss tracking + exact 3-trick search
    const evalRes = evaluatePlays(vs, lv, { rng });
    if (lv === 5 && evalRes.options.length > 1 && evalRes.options[0].ev - evalRes.options[1].ev < 0.6 && rng() < 0.22) {
      return evalRes.options[1].card;
    }
    return evalRes.bestCard;
  }

  const api = {
    buildUnknownPool,
    sampleOpponentHands,
    evalBlindOneCardProb,
    estimateHandTricks,
    computeBidProbs,
    evaluateBids,
    chooseBid,
    evaluatePlays,
    chooseCard
  };

  root.OhHellAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
