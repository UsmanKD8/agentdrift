#!/usr/bin/env node
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { CONFIG_FILE, loadConfig } from '../src/config.js';
import { lint, RULES } from '../src/index.js';
import { formats } from '../src/report.js';

const HELP = `Usage: agentdrift [directory] [options]

Options:
  --format <text|json|github>  Output format (default: text)
  --ignore <path>              Skip a path relative to the directory (repeatable)
  --disable <rule>             Turn a rule off (repeatable)
  --strict                     Exit with 1 on warnings too
  --version                    Print the version
  --help                       Print this help

The same settings can go in ${CONFIG_FILE}: { "ignore": [], "disable": [], "strict": false }

Rules:
${Object.entries(RULES).map(([name, text]) => `  ${name.padEnd(20)} ${text}`).join('\n')}

Exit codes: 0 clean, 1 problems found, 2 usage error`;

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      format: { type: 'string', default: 'text' },
      ignore: { type: 'string', multiple: true, default: [] },
      disable: { type: 'string', multiple: true, default: [] },
      strict: { type: 'boolean', default: false },
      version: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) return console.log(HELP);
  if (values.version) {
    return console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  }
  if (positionals.length > 1) throw new Error('Pass one directory at most');
  if (!Object.hasOwn(formats, values.format)) throw new Error(`Unknown format "${values.format}"`);
  const root = positionals[0] ?? '.';
  if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Not a directory: ${root}`);

  const config = loadConfig(root);
  const ignore = [...config.ignore, ...values.ignore];
  const disable = [...config.disable, ...values.disable];
  const strict = config.strict || values.strict;
  const unknown = disable.find((rule) => !Object.hasOwn(RULES, rule));
  if (unknown !== undefined) throw new Error(`Unknown rule "${unknown}"`);

  const result = lint(root, { ignore, disable });
  const output = formats[values.format](result);
  if (output) console.log(output);
  if (result.findings.some((f) => strict || f.severity === 'error')) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(`agentdrift: ${error.message}`);
  process.exitCode = 2;
}
