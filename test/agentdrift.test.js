import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lint } from '../src/index.js';

const CLI = fileURLToPath(new URL('../bin/agentdrift.js', import.meta.url));

function repo(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agentdrift-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return root;
}
const rules = (root, options) => lint(root, options).findings.map((f) => f.rule);

test('reports missing paths, with the line number', (t) => {
  const root = repo(t, { 'AGENTS.md': '# Hi\nSee `src/gone.js` and [guide](docs/no.md).\n' });
  const { findings } = lint(root);
  assert.deepEqual(findings.map((f) => [f.severity, f.line]), [['error', 2], ['warning', 2]]);
});

test('accepts existing paths and things that only look like paths', (t) => {
  const root = repo(t, {
    'src/a.js': '',
    'AGENTS.md': 'Edit `src/a.js:3`, `src/`, [a](src/a.js#L1), [web](https://x.test/a.md).\nPush to `origin/main`, send `text/html`, call `/api/users`, output in `dist/a.js`, match `src/*.ts`.\n',
  });
  assert.deepEqual(rules(root), []);
});

test('resolves paths from a nested file and from the root', (t) => {
  const root = repo(t, { 'pkg/lib/a.js': '', 'pkg/AGENTS.md': '`lib/a.js` `pkg/lib/a.js`', '.github/copilot-instructions.md': '`pkg/lib/a.js`' });
  assert.deepEqual(rules(root), []);
});

test('accepts paths written relative to a package directory', (t) => {
  const root = repo(t, { 'src/pkg/ui/menu.py': '', 'AGENTS.md': '`ui/menu.py` `ui/` `ui/gone.py` `./ui/menu.py`' });
  assert.deepEqual(lint(root).findings.map((f) => f.message), ['`ui/gone.py` does not exist', '`./ui/menu.py` does not exist; did you mean `src/pkg/ui/menu.py`?']);
});

test('accepts module imports without an extension and elided paths', (t) => {
  const root = repo(t, { 'src/api.ts': '', 'src/AGENTS.md': 'Import from `./api` or `./gone`. See `src/pkg/...`.' });
  assert.deepEqual(lint(root).findings.map((f) => f.message), ['`./gone` does not exist']);
});

test('accepts imports relative to a source file below the document', (t) => {
  const root = repo(t, {
    'other/src/far.ts': '',
    'pkg/src/api/index.ts': '',
    'pkg/src/auth-url.ts': '',
    'pkg/AGENTS.md': 'Re-exports `./api` and `./auth-url`, not `./url`, `./far` or `./auth-url.js`. See [api](./api).',
  });
  assert.deepEqual(lint(root).findings.map((f) => f.message).sort(), ['./api', './auth-url.js', './far', './url'].map((p) => `\`${p}\` does not exist`));
});

test('accepts missing paths that git ignores', (t) => {
  const root = repo(t, { '.gitignore': 'plans/\ngen.json\n', 'AGENTS.md': '`plans/a.md` `docs/gen.json` `docs/gone.json`' });
  assert.equal(spawnSync('git', ['init', '-q', root]).status, 0);
  assert.deepEqual(lint(root).findings.map((f) => f.message), ['`docs/gone.json` does not exist']);
});

test('checks CLAUDE.md imports', (t) => {
  const root = repo(t, { 'AGENTS.md': 'ok', 'CLAUDE.md': '@AGENTS.md\n@docs/gone.md\n' });
  assert.deepEqual(lint(root).findings.map((f) => f.line), [2]);
});

test('reports missing scripts and make targets', (t) => {
  const root = repo(t, {
    'package.json': '{"scripts":{"test":"x"}}',
    Makefile: 'all: a\n\techo\n',
    'AGENTS.md': '```sh\nnpm test\nnpm run lint && npm test\nmake all\nmake deploy\n```\n',
  });
  assert.deepEqual(lint(root).findings.map((f) => [f.rule, f.line]), [['missing-script', 3], ['missing-script', 5]]);
});

test('finds scripts in workspace packages', (t) => {
  const root = repo(t, { 'package.json': '{}', 'packages/a/package.json': '{"scripts":{"dev":"x"}}', 'AGENTS.md': 'Run `npm run dev`.' });
  assert.deepEqual(rules(root), []);
});

test('reports a package manager that differs from the lockfile', (t) => {
  const root = repo(t, { 'pnpm-lock.yaml': '', 'AGENTS.md': 'Run `npm install`.' });
  assert.deepEqual(rules(root), ['lockfile-mismatch']);
});

test('reports conflicts between files and points at both places', (t) => {
  const root = repo(t, { 'AGENTS.md': 'Use pnpm.\nUse single quotes.', 'CLAUDE.md': '\nUse yarn.\nUse double quotes.' });
  const { findings } = lint(root);
  assert.deepEqual(findings.map((f) => [f.rule, f.severity, f.line]), [['conflicting-tools', 'error', 2], ['conflicting-style', 'warning', 3]]);
  assert.match(findings[0].message, /yarn here, but pnpm in AGENTS\.md:1/);
});

test('understands negation', (t) => {
  const root = repo(t, { 'AGENTS.md': 'Use `pnpm`, not `npm install`.\nNo semicolons.', 'CLAUDE.md': "Don't use npm. Prefer pnpm over yarn.\nUse semicolons." });
  assert.deepEqual(rules(root), ['conflicting-style']);
});

test('does not compare files with different scopes', (t) => {
  const root = repo(t, {
    'AGENTS.md': 'Indent with 2 spaces.',
    'legacy/AGENTS.md': 'Indent with 4 spaces.',
    '.cursor/rules/old.mdc': '---\nglobs: old/**\n---\nIndent with 4 spaces.',
    '.cursor/rules/all.mdc': '---\nglobs:\nalwaysApply: true\n---\nUse tabs.',
  });
  assert.deepEqual(lint(root).findings.map((f) => f.file), ['AGENTS.md']);
});

test('supports ignore comments, ignored paths and disabled rules', (t) => {
  const root = repo(t, { 'AGENTS.md': '<!-- agentdrift-ignore-next-line -->\n`a/gone.js`\n', 'x/AGENTS.md': '`b/gone.js`' });
  assert.deepEqual(rules(root), ['missing-path']);
  assert.deepEqual(rules(root, { ignore: ['x'] }), []);
  assert.deepEqual(rules(root, { disable: ['missing-path'] }), []);
});

test('suggests the only file with the same name', (t) => {
  const root = repo(t, { 'guides/Setup.md': '', 'a/x.md': '', 'b/x.md': '', '.one/set.json': '', 'AGENTS.md': '[s](docs/setup.md) [x](docs/x.md) [j](.two/set.json)' });
  assert.deepEqual(lint(root).findings.map((f) => f.message), [
    '`docs/setup.md` does not exist; did you mean `guides/Setup.md`?',
    '`docs/x.md` does not exist',
    '`.two/set.json` does not exist',
  ]);
});

test('CLI reads .agentdrift.json and rejects mistakes in it', (t) => {
  const run = (config, ...args) => {
    const root = repo(t, { '.agentdrift.json': config, 'AGENTS.md': '`a/gone.js`', 'old/AGENTS.md': '[x](gone.md)' });
    return spawnSync(process.execPath, [CLI, root, ...args], { encoding: 'utf8' });
  };
  assert.equal(run('{}').status, 1);
  assert.equal(run('{"ignore":["old"]}').status, 0);
  assert.equal(run('{"ignore":["old"],"strict":true}').status, 1);
  assert.equal(run('{"ignore":["old"],"strict":true}', '--disable', 'missing-path').status, 0);
  for (const bad of ['{', '[]', '{"ignored":[]}', '{"ignore":"old"}', '{"disable":["nope"]}']) {
    assert.equal(run(bad).status, 2, bad);
  }
});

test('CLI exit codes and formats', (t) => {
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  const bad = repo(t, { 'AGENTS.md': '[a](a/gone.js)' });
  const warn = repo(t, { 'AGENTS.md': 'Use tabs.', 'CLAUDE.md': 'Use 2 spaces.' });
  assert.equal(run(bad).status, 1);
  assert.equal(run(warn).status, 0);
  assert.equal(run(warn, '--strict').status, 1);
  assert.equal(run(bad, '--format', 'nope').status, 2);
  assert.equal(run(path.join(bad, 'missing')).status, 2);
  assert.equal(JSON.parse(run(bad, '--format', 'json').stdout).findings.length, 1);
  assert.match(run(bad, '--format', 'github').stdout, /^::error file=AGENTS\.md,line=1,title=agentdrift missing-path::/);
});
