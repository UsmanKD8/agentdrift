import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, toKey } from '../scripts/daily-check.js';

const finding = (message, line = 1) => ({ file: 'AGENTS.md', rule: 'missing-path', severity: 'warning', line, message });
const key = (repo, message) => toKey(repo, finding(message));

test('a finding that only moved to another line is not new', () => {
  assert.equal(toKey('a/b', finding('x in CLAUDE.md:3', 1)), toKey('a/b', finding('x in CLAUDE.md:9', 7)));
});

test('reports only additions, and keeps findings of repositories that failed', () => {
  const previous = `- a/b: 1 files, 1 findings\n- c/d: 1 files, 1 findings\n${key('a/b', 'old')}\n${key('c/d', 'kept')}\n`;
  const { keys, added } = compare(previous, [
    { repo: 'a/b', files: 1, keys: [key('a/b', 'old'), key('a/b', 'fresh')] },
    { repo: 'c/d', error: 'offline' },
    { repo: 'e/f', files: 1, keys: [key('e/f', 'first run')] },
  ]);
  assert.deepEqual(added, [key('a/b', 'fresh')]);
  assert.equal(keys.length, 4);
});

test('finding text cannot close the code block', () => {
  assert.ok(!key('a/b', '```\n@someone').includes('```'));
  assert.ok(!key('a/b', 'x\ny').includes('\n'));
});
