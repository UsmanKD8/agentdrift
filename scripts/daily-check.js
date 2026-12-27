// Runs agentdrift on real repositories and reports findings that were not there last time.
// Usage: node scripts/daily-check.js <previous-report.md> <report.md> <new-findings.md>
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { lint } from '../src/index.js';

const REPOS = [
  'agentsmd/agents.md',
  'astral-sh/ruff',
  'cloudflare/workers-sdk',
  'langchain-ai/langchain',
  'modelcontextprotocol/typescript-sdk',
  'openai/codex',
  'openai/openai-agents-js',
  'openai/openai-agents-python',
  'pydantic/pydantic-ai',
  'vercel/ai',
  'vitest-dev/vitest',
  'withastro/astro',
];
const MAX_PER_REPO = 30; // keeps the report below GitHub's issue size limit

/** One line per finding, without line numbers: those move with every edit. */
export const toKey = (repo, { file, rule, severity, message }) =>
  `${repo} | ${file} | ${severity} | ${rule} | ${message.replace(/:\d+$|; did you mean .*$/, '')}`.replace(/\s+/g, ' ').replaceAll('```', "'''").slice(0, 160);

export const readKeys = (report) => report.split(/\r?\n/).filter((line) => /^[\w.-]+\/[\w.-]+ \| /.test(line));

/** Repositories that were never reported before have no baseline, so nothing in them counts as new. */
export function compare(previousReport, results) {
  const previous = new Set(readKeys(previousReport));
  const known = new Set([...previousReport.matchAll(/^- ([\w.-]+\/[\w.-]+):/gm)].map((m) => m[1]));
  const keys = results.flatMap((r) =>
    r.error ? [...previous].filter((key) => key.startsWith(`${r.repo} | `)) : r.keys);
  const added = results.filter((r) => !r.error && known.has(r.repo)).flatMap((r) => r.keys.filter((key) => !previous.has(key)));
  return { keys, added };
}

const fence = (lines) => ['```text', ...lines, '```'].join('\n');

async function checkRepo(repo, tmp) {
  const dir = path.join(tmp, repo.replace('/', '__'));
  try {
    await promisify(execFile)('git', ['clone', '--quiet', '--depth', '1', `https://github.com/${repo}.git`, dir], { timeout: 180_000 });
    const { files, findings } = lint(dir);
    const keys = [...new Set(findings.map((f) => toKey(repo, f)))].sort().slice(0, MAX_PER_REPO);
    return { repo, files: files.length, keys };
  } catch (error) {
    return { repo, error: String(error.message).split('\n')[0].slice(0, 200) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function main([previousFile, reportFile, newFile]) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agentdrift-daily-'));
  const results = [];
  const queue = [...REPOS];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) results.push(await checkRepo(queue.shift(), tmp));
  }));
  fs.rmSync(tmp, { recursive: true, force: true });
  results.sort((a, b) => (a.repo < b.repo ? -1 : 1));

  const { keys, added } = compare(fs.readFileSync(previousFile, 'utf8'), results);
  fs.writeFileSync(reportFile, [
    'Automated report: agentdrift runs on these repositories every day to catch crashes and false positives.',
    'A finding is not always a mistake in that repository.',
    '',
    ...results.map((r) => `- ${r.repo}: ${r.error ? 'could not be checked, earlier findings kept' : `${r.files} files, ${r.keys.length} findings`}`),
    '',
    fence(keys),
    '',
  ].join('\n'));
  fs.writeFileSync(newFile, added.length ? `New findings to review:\n\n${fence(added)}\n` : '');

  const failed = results.filter((r) => r.error);
  for (const r of failed) console.error(`${r.repo}: ${r.error}`);
  console.log(`${results.length - failed.length}/${results.length} repositories checked, ${keys.length} findings, ${added.length} new`);
  if (failed.length > results.length / 2) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
