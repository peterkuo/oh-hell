// Gate 5: Mental Poker 257-bit SRA (Mode A + Mode B Trump Flip + Blind Forehead Delay) & P2P Security Tests
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MP = require('../mental-poker.js');
globalThis.MentalPoker = MP;
const P2P = require('../p2p-net.js');

// 1. Full 4-player Oh Hell SRA round: Mode A (k=7 private cards each) + Mode B flipNextPublicCard() trump
for (const [n, k] of [[3, 7], [4, 7], [5, 6], [6, 8]]) {
  const pids = Array.from({ length: n }, (_, i) => 'seat' + i);
  const proto = MP.runFullProtocol(pids, { deckSize: 52, handSize: k });
  const hands = proto.dealHands();
  const seen = new Set();
  for (const pid of pids) {
    assert.equal(hands[pid].length, k);
    for (const c of hands[pid]) {
      assert.ok(c >= 0 && c < 52 && !seen.has(c), 'Duplicate or invalid card in SRA Mode A');
      seen.add(c);
    }
  }
  const trumpFlip = proto.flipNextPublicCard();
  assert.ok(trumpFlip && trumpFlip.card >= 0 && trumpFlip.card < 52);
  assert.ok(!seen.has(trumpFlip.card), 'Mode B trump flip must not overlap dealt hands');
  const proof = proto.buildProofBundle();
  const v = MP.verifyProofBundle(proof);
  assert.equal(v.ok, true, `SRA proof must verify for ${n}P k=${k}`);
  assert.equal(v.deckOrder.length, 52);

  // Tamper detection: alter one cipher element in shuffle transcript
  const bad = JSON.parse(JSON.stringify(proof));
  bad.shuffleTranscript[1][0] = bad.shuffleTranscript[1][1];
  assert.equal(MP.verifyProofBundle(bad).ok, false, 'Shuffle tampering must be caught');

  // Tamper detection: swap relock key
  const badRelock = JSON.parse(JSON.stringify(proof));
  badRelock.participants[0].cardKeys[0] = badRelock.participants[0].cardKeys[1];
  assert.equal(MP.verifyProofBundle(badRelock).ok, false, 'Relock tampering must be caught');
}

// 2. Blind 1-card forehead SRA isolation: owner withholds own final decryption key until peers release theirs
{
  const pids = ['p0', 'p1', 'p2', 'p3'];
  const proto = MP.runFullProtocol(pids, { deckSize: 52, handSize: 1 });
  const slot0 = proto.plan.hands.p0[0];
  // Peers release keys for slot0, owner does NOT decrypt yet — remaining ciphertext stays opaque!
  const peerKeys = proto.participants.slice(1).map(p => MP.releaseSlotKey(p, slot0).d);
  assert.throws(() => MP.unsealSlotCard(proto.relockedDeck, slot0, peerKeys, MP.buildCardLookup(52)),
    'Without owner final key, blind card must stay cryptographically sealed!');
  // Full decrypt succeeds once bidding ends and owner adds own key
  const allKeys = peerKeys.concat([MP.releaseSlotKey(proto.participants[0], slot0).d]);
  const card = MP.unsealSlotCard(proto.relockedDeck, slot0, allKeys, MP.buildCardLookup(52));
  assert.ok(card >= 0 && card < 52);
}

// 3. Key handover export/import when a player voluntarily leaves for AI takeover
{
  const pids = ['p0', 'p1', 'p2', 'p3'];
  const proto = MP.runFullProtocol(pids, { deckSize: 52, handSize: 5 });
  const departing = proto.participants[2];
  const bundle = MP.exportRemainingKeys(departing, proto.plan.publicStock.slice(0, 5));
  const clone = MP.createParticipantState('p2-ai', 52);
  MP.importSeatKeys(clone, bundle);
  const slot = proto.plan.publicStock[0];
  assert.equal(clone.cardKeys[slot].d, departing.cardKeys[slot].d);
}

// 4. Spectator sanitization & BroadcastChannel replay/prefix checks
assert.equal(P2P.PEER_PREFIX, 'taione-ohl-');
assert.equal(P2P.MAX_SPECTATORS, 8);
assert.ok(P2P.RECONNECT_WINDOW_MS >= 60000 && P2P.RECONNECT_WINDOW_MS <= 120000);
assert.equal(P2P.filterForSpectator({ type: 'private_hand', cards: [1, 2, 3] }), null);
assert.equal(P2P.filterForSpectator({ type: 'mp_card_key', scope: 'private', d: 'abc' }), null);
assert.equal(P2P.filterForSpectator({ type: 'blind_forehead_key', d: 'abc' }), null);
const safeSync = P2P.filterForSpectator({ type: 'state_sync', state: { hands: [[10, 11], [12, 13]] } });
assert.deepEqual(safeSync.state.hands, [[-1, -1], [-1, -1]], 'Spectator state_sync must scrub concealed hands');
// Malformed state_sync defensive check
const malformedSync = P2P.filterForSpectator({ type: 'state_sync', state: { hands: null } });
assert.deepEqual(malformedSync.state.hands, [], 'Malformed hands array must default to []');

console.log('PASS crypto-p2p: SRA Mode A+B (3-6P), blind 1-card seal, tamper checks, handover, spectator zero-leak & defensive state_sync.');
