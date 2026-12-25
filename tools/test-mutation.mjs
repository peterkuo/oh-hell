// Gate 4: Targeted P0/P1 Mutation Testing (12/12 must be KILLED in isolated temp copies)
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const root = resolve('.');
const baseCore = readFileSync(join(root, 'oh-hell-core.js'), 'utf8');
const baseCards = readFileSync(join(root, 'poker-cards.js'), 'utf8');

const MUTATIONS = [
  { name: 'M1_hook_disabled', find: 'if (!state.rules.hookRule) return null;', replace: 'return null;' },
  { name: 'M2_hook_wrong_formula', find: 'const forbidden = state.k - total;', replace: 'const forbidden = state.k + total;' },
  { name: 'M3_follow_suit_broken', find: 'return follow.length > 0 ? follow : hand.slice();', replace: 'return hand.slice();' },
  { name: 'M4_ace_low', find: 'return f === 0 ? 14 : f + 1;', replace: 'return f + 1;' },
  { name: 'M5_trump_ignored', find: 'if (curIsTrump && !bestIsTrump) {', replace: 'if (false) {' },
  { name: 'M6_std_score_broken', find: 'return hit ? normZero(10 + bid) : 0;', replace: 'return hit ? normZero(bid) : 0;' },
  { name: 'M7_squared_score_broken', find: 'return hit ? normZero(10 + bid * bid) : 0;', replace: 'return hit ? normZero(10 + bid) : 0;' },
  { name: 'M8_penalty_sign_flipped', find: 'return hit ? normZero(10 + bid) : normZero(-Math.abs(won - bid) * 2);', replace: 'return hit ? normZero(10 + bid) : normZero(Math.abs(won - bid) * 2);' },
  { name: 'M9_blind_leaks_hand', find: 'const myHand = blindBid\n      ? [-1]', replace: 'const myHand = false\n      ? [-1]' },
  { name: 'M10_record_header_broken', find: "lines.push('OHHELL-RECORD v1');", replace: "lines.push('OHHELL-RECORD v0');" },
  { name: 'M11_ladder_off_by_one', find: 'for (let k = cap; k >= 1; k--) out.push(k);', replace: 'for (let k = cap; k >= 2; k--) out.push(k);' },
  { name: 'M12_nt_trump_wrong', find: 'else trumpCard = null;', replace: 'else trumpCard = 0;' }
];

const dir = mkdtempSync(join(tmpdir(), 'ohl-mut-'));
let killed = 0;
try {
  writeFileSync(join(dir, 'poker-cards.js'), baseCards);
  writeFileSync(join(dir, 'test-differential.mjs'), readFileSync(join(root, 'tools/test-differential.mjs'), 'utf8').replace('../oh-hell-core.js', './oh-hell-core.js'));
  writeFileSync(join(dir, 'test-properties.mjs'), readFileSync(join(root, 'tools/test-properties.mjs'), 'utf8').replace('../oh-hell-core.js', './oh-hell-core.js').replace('../poker-cards.js', './poker-cards.js'));

  for (const m of MUTATIONS) {
    assert.ok(baseCore.includes(m.find), `Mutation anchor not found: ${m.name}`);
    writeFileSync(join(dir, 'oh-hell-core.js'), baseCore.replace(m.find, m.replace));
    let failed = false;
    try {
      execFileSync(process.execPath, [join(dir, 'test-differential.mjs')], { stdio: 'pipe', timeout: 15000 });
      execFileSync(process.execPath, [join(dir, 'test-properties.mjs')], { stdio: 'pipe', timeout: 15000 });
    } catch {
      failed = true;
    }
    if (failed) killed++;
    else throw new Error(`SURVIVED mutation: ${m.name}`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`PASS mutation: ${killed}/${MUTATIONS.length} P0/P1 mutations KILLED (100%).`);
