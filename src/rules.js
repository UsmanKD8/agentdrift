import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { affirmative, parse } from './parse.js';

export const RULES = {
  'missing-path': 'A referenced file or directory does not exist.',
  'missing-script': 'A documented npm script or make target does not exist.',
  'lockfile-mismatch': 'The documented package manager differs from the lockfile.',
  'conflicting-tools': 'Two instruction files name different tools for the same job.',
  'conflicting-style': 'Two instruction files ask for different code style.',
};

const LOCKFILES = { 'package-lock.json': 'npm', 'pnpm-lock.yaml': 'pnpm', 'yarn.lock': 'yarn', 'bun.lock': 'bun', 'bun.lockb': 'bun' };
const GENERATED = /(^|\/)(node_modules|dist|build|out|coverage|target|\.next|\.venv|venv|tmp)(\/|$)|(^|\/)\.env/;
const LANGUAGE = /\b(python|yaml|go|golang|makefiles?|rust|java|json|html|css|sql|c\+\+|c#|php|ruby|kotlin|swift)\b/i;

const matches = (text, regex) => [...text.matchAll(regex)].map((m) => m[1].toLowerCase());

const PM_COMMAND = /(?:^|[\s;&|(])(npm|pnpm|yarn|bun)\s+(?:install|i|ci|add|run|test|dev|build|lint)\b(?!.*\s(?:-g|--global)\b)/g;

/** Each topic returns the values a line endorses. */
const TOPICS = [
  {
    name: 'package manager',
    rule: 'conflicting-tools',
    values: (line, prose) => [
      ...matches(line.code ? line.commands[0] : prose, PM_COMMAND),
      ...(line.code ? [] : matches(prose, /\b(?:use|using|prefer|with|via)\s+(npm|pnpm|yarn|bun)\b/gi)),
    ],
  },
  {
    name: 'Python package manager',
    rule: 'conflicting-tools',
    values: (line, prose) =>
      matches(line.code ? line.commands[0] : prose, /(?:^|[\s;&|(])(poetry|pipenv|uv)\s+(?:install|add|run|sync|pip)\b/g),
  },
  {
    name: 'JavaScript test runner',
    rule: 'conflicting-tools',
    values: (line, prose) => (line.code ? [] : matches(prose, /\b(?:use|using|prefer|with|via)\s+(jest|vitest|mocha|ava)\b/gi)),
  },
  {
    name: 'indentation',
    rule: 'conflicting-style',
    values: (line, prose) => {
      if (line.code || LANGUAGE.test(prose)) return [];
      if (/\b(?:use|with|prefer)\s+tabs\b|\btabs for indent/i.test(prose)) return ['tabs'];
      const spaces = /\b(2|two|4|four)[- ]spaces?\b/i.exec(prose);
      return spaces ? [/^(2|two)$/i.test(spaces[1]) ? '2 spaces' : '4 spaces'] : [];
    },
  },
  {
    name: 'quotes',
    rule: 'conflicting-style',
    values: (line, prose) => (line.code || LANGUAGE.test(prose) ? [] : matches(prose, /\b(single|double)[- ]quotes?\b/gi)),
  },
  {
    name: 'semicolons',
    rule: 'conflicting-style',
    values: (line) => {
      if (line.code) return [];
      if (/\b(?:no|omit|avoid|without|never use|don['’]t use|do not use)\s+semicolons\b/i.test(line.text)) return ['never'];
      return /\b(?:use|always use|require|with)\s+semicolons\b/i.test(line.text) ? ['always'] : [];
    },
  },
];

// `./api` in prose is often an import of `./api.ts`.
const MODULE_EXTENSIONS = ['', '.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.py'];
const existsAsModule = (file) => MODULE_EXTENSIONS.some((ext) => fs.existsSync(file + ext));

/** `./api` is relative to the source file being described, which can be anywhere below the document. */
function isImportBelow(target, scope, paths) {
  if (!/^\.\/(?:[\w-]+\/)*[\w-]+$/.test(target)) return false;
  const base = scope === '.' ? '/' : `/${scope}/`;
  const endings = MODULE_EXTENSIONS.map((ext) => target.slice(1) + ext);
  return paths.some((p) => p.startsWith(base) && endings.some((ending) => p.endsWith(ending)));
}

const list = (values) => [...values].join(' and ');

/** Paths git ignores are usually generated, so their absence means nothing. */
function gitIgnored(root, paths) {
  if (!paths.length) return new Set();
  const { stdout } = spawnSync('git', ['-C', root, 'check-ignore', '--stdin', '-z'], { input: paths.join('\0'), encoding: 'utf8' });
  return new Set((stdout ?? '').split('\0').filter(Boolean));
}

// `.pax/settings.json` and `.claude/settings.json` belong to different tools.
const dotDirs = (file) => file.split('/').slice(0, -1).filter((part) => /^\.[^.]/.test(part)).join('/');

/** The only file with the same name, ignoring case, is probably the one that was meant. */
function suggest(target, paths) {
  const name = path.posix.basename(target).toLowerCase();
  if (!name.includes('.', 1)) return '';
  const same = paths.filter((p) => path.posix.basename(p).toLowerCase() === name && dotDirs(p) === dotDirs(target));
  return same.length === 1 ? `; did you mean \`${same[0].slice(1)}\`?` : '';
}

function checkPaths(doc, line, root, paths, missing) {
  if (line.code) return;
  const candidates = new Map(); // path -> severity
  for (const m of line.text.matchAll(/\]\(\s*<?([^)\s>]+)/g)) {
    if (!/^(?:[a-z][a-z\d+.-]*:|#|\/\/)/i.test(m[1])) candidates.set(m[1], 'error');
  }
  for (const code of line.inline) {
    if (!/^\.{0,2}\/?[\w.-]+(?:\/[\w.-]+)*\/?(?::\d+)?$/.test(code) || !code.includes('/')) continue;
    if (code.startsWith('/')) continue; // URL route or machine path
    if (/^[\w.-]+\/$/.test(code)) continue; // `gateway/` is as often a prefix as a directory
    const first = code.split('/')[0];
    // `origin/main` and `text/html` look like paths, so ask for stronger evidence.
    if (/^\.{1,2}\//.test(code) || /\/$/.test(code) || /\.[a-z]\w{0,4}(?::\d+)?$/i.test(code) || fs.existsSync(path.join(root, first))) {
      if (!candidates.has(code)) candidates.set(code, 'warning'); // prose may name an example or a runtime file
    }
  }
  if (/^(CLAUDE|GEMINI)\.md$/.test(path.posix.basename(doc.rel))) {
    const prose = line.text.replace(/`[^`]*`/g, '');
    for (const m of prose.matchAll(/(?:^|\s)@((?:\.{1,2}\/)?[\w-][\w./-]*\.md)\b/g)) candidates.set(m[1], 'error');
  }
  for (const [candidate, severity] of candidates) {
    let target = candidate.replace(/[#?].*$/, '').replace(/:\d+$/, '');
    try { target = decodeURIComponent(target); } catch { /* keep the literal text */ }
    if (!target || /[*{}<>$]|\.{3}/.test(target) || GENERATED.test(target)) continue;
    const options = target.startsWith('/') ? [path.join(root, target)] : [path.resolve(root, doc.dir, target), path.resolve(root, doc.scope, target), path.resolve(root, target)];
    const inside = options.filter((p) => !path.relative(root, p).startsWith('..'));
    if (!inside.length || inside.some(existsAsModule)) continue;
    if (severity === 'warning' && isImportBelow(target, doc.scope, paths)) continue;
    // Docs often write `ui/menu.py` for `src/pkg/ui/menu.py`.
    const suffix = `/${path.posix.normalize(target).replace(/^\/|\/$/g, '')}`;
    if (!/^\.{0,2}\//.test(target) && paths.some((p) => p.endsWith(suffix))) continue;
    const tried = inside.map((p) => path.relative(root, p).replaceAll('\\', '/') + (target.endsWith('/') ? '/' : ''));
    missing.push({ doc, line, candidate, severity, tried, hint: suggest(target, paths) });
  }
}

function checkScripts(doc, line, project, report) {
  for (const command of line.commands) {
    for (const part of command.split(/&&|\|\||;|\|/)) {
      const text = part.trim();
      const script = /^(npm|pnpm|yarn|bun)\s+(?:run\s+([\w:.\/-]+)|(test)\b)/.exec(text);
      if (script && project.hasPackage) {
        const name = script[2] ?? script[3];
        const builtin = script[1] === 'bun' && (script[3] || /[./]/.test(name));
        if (!builtin && !name.startsWith('-') && !project.scripts.has(name) && !project.bins.has(name)) {
          report('missing-script', 'error', doc, line, `script "${name}" is not defined in any package.json`);
        }
      }
      const target = /^make\s+([\w-]+)$/.exec(text);
      if (target && project.targets && !project.targets.has(target[1])) {
        report('missing-script', 'error', doc, line, `make target "${target[1]}" is not defined in any Makefile`);
      }
    }
  }
}

function describeProject({ packages, makefiles }) {
  // A Makefile using includes or pattern rules can define targets we cannot see.
  const readable = makefiles.length > 0 && !makefiles.some((m) => /^-?s?include\b|^[^\t#\n]*[%$][^=\n]*:(?!=)/m.test(m));
  return {
    hasPackage: packages.length > 0,
    scripts: new Set(packages.flatMap((p) => Object.keys(p?.scripts ?? {}))),
    bins: new Set(packages.flatMap((p) => Object.keys({ ...p?.dependencies, ...p?.devDependencies }))),
    targets: readable
      ? new Set(makefiles.flatMap((m) => [...m.matchAll(/^([^\s#:=][^#:=\n]*):(?!=)/gm)].flatMap((t) => t[1].trim().split(/\s+/))))
      : null,
  };
}

export function check(root, found) {
  const findings = [];
  const report = (rule, severity, doc, line, message) => findings.push({ rule, severity, file: doc.rel, line: line.number, message });
  const project = describeProject(found);
  const missing = [];
  const stances = []; // { doc, topic, values: Map<value, line> }

  for (const doc of found.docs) {
    const byTopic = new Map(TOPICS.map((topic) => [topic, new Map()]));
    for (const line of parse(doc.text)) {
      checkPaths(doc, line, root, found.paths, missing);
      checkScripts(doc, line, project, report);
      const prose = affirmative(line.text);
      for (const [topic, values] of byTopic) {
        for (const value of topic.values(line, prose)) if (!values.has(value)) values.set(value, line);
      }
    }
    for (const [topic, values] of byTopic) if (values.size) stances.push({ doc, topic, values });
  }

  const ignored = gitIgnored(root, missing.flatMap((m) => m.tried));
  for (const { doc, line, candidate, severity, tried, hint } of missing) {
    if (!tried.some((p) => ignored.has(p))) report('missing-path', severity, doc, line, `\`${candidate}\` does not exist${hint}`);
  }

  for (const { doc, topic, values } of stances) {
    if (topic.name !== 'package manager') continue;
    const locks = Object.entries(LOCKFILES).filter(([file]) => fs.existsSync(path.join(root, doc.scope, file)));
    if (locks.length && !locks.some(([, manager]) => values.has(manager))) {
      const [[value, line]] = values;
      report('lockfile-mismatch', 'error', doc, line, `uses ${value}, but the repository has ${list(locks.map(([file]) => file))}`);
    }
  }

  stances.forEach((later, index) => {
    if (later.doc.globScoped) return;
    const earlier = stances.slice(0, index).find(
      (s) => s.topic === later.topic && s.doc.scope === later.doc.scope && !s.doc.globScoped && ![...s.values.keys()].some((v) => later.values.has(v)),
    );
    if (!earlier) return;
    const [, line] = [...later.values][0];
    const [, otherLine] = [...earlier.values][0];
    const severity = later.topic.rule === 'conflicting-tools' ? 'error' : 'warning';
    report(later.topic.rule, severity, later.doc, line,
      `${later.topic.name}: ${list(later.values.keys())} here, but ${list(earlier.values.keys())} in ${earlier.doc.rel}:${otherLine.number}`);
  });

  return findings.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1));
}
