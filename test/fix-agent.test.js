import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyEdits } from '../scripts/fix-agent.js';

const files = { 'src/rules.js': 'a b b', 'test/agentdrift.test.js': 't' };
const code = { file: 'src/rules.js', old: 'a', new: '$& c' };
const spec = { file: 'test/agentdrift.test.js', old: 't', new: 't2' };

test('applies exact edits literally', () => {
  assert.deepEqual(applyEdits([code, spec], files), { 'src/rules.js': '$& c b b', 'test/agentdrift.test.js': 't2' });
});

test('refuses ambiguous, untested and out-of-scope edits', () => {
  for (const edits of [[], [code], [spec], [{ ...code, old: 'b' }, spec], [{ ...code, old: 'zzz' }, spec], [{ ...code, file: '.github/workflows/ci.yml' }, spec], [{ ...code, file: '__proto__' }, spec]]) {
    assert.throws(() => applyEdits(edits, files));
  }
});
