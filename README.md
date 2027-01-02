# agentdrift

[![CI](https://github.com/UsmanKD8/agentdrift/actions/workflows/ci.yml/badge.svg)](https://github.com/UsmanKD8/agentdrift/actions/workflows/ci.yml)

Many repositories now carry several instruction files for AI coding agents: `AGENTS.md`, `CLAUDE.md`, Cursor rules, Copilot instructions. They get edited separately and start to disagree. One agent uses pnpm, another uses yarn, and a third runs a script that was deleted.

agentdrift finds those conflicts. It works offline, calls no AI model and has no dependencies.

```text
AGENTS.md:8  warning  `src/server/index.ts` does not exist  [missing-path]
CLAUDE.md:3  error  package manager: yarn here, but pnpm in AGENTS.md:5  [conflicting-tools]
CLAUDE.md:9  warning  quotes: double here, but single in AGENTS.md:12  [conflicting-style]
```

## Use

Needs Node.js 20 or later.

```sh
npx agentdrift
```

As a GitHub Action, with annotations on the pull request:

```yaml
- uses: actions/checkout@v4
- uses: UsmanKD8/agentdrift@v0.2.0
```

Errors fail the run. Warnings do so only with `--strict`. Run with `--help` for all options.

## Rules

| Rule | Reports |
| --- | --- |
| `missing-path` | Links and `@file.md` imports that do not exist, and inline code paths (warning) |
| `missing-script` | `npm run` scripts and `make` targets that are not defined |
| `lockfile-mismatch` | A JavaScript or Python package manager that differs from the lockfile |
| `conflicting-tools` | Files that name different package managers or test runners |
| `conflicting-style` | Files that disagree on indentation, quotes or semicolons (warning) |

Files it reads: `AGENTS.md`, `AGENT.md`, `.rules` and `replit.md` in the root, `CLAUDE.md`, `GEMINI.md`, `QWEN.md`, `WARP.md`, `.cursorrules`, `.windsurfrules`, `.goosehints`, `.claude/rules/*.md`, `.augment/rules/*.md`, `.continue/rules/*.md`, `.clinerules`, `.clinerules/*.md`, `.cline/rules/*.md`, `.cursor/rules/*.mdc`, `.devin/rules/*.md`, `.devin/global_rules.md`, `.windsurf/rules/*.md`, `.kiro/steering/*.md`, `.junie/AGENTS.md`, `.junie/playbook.md`, `.junie/rules/*.md`, `.junie/guidelines.md`, `.junie/guidelines/*.md`, `.amazonq/rules/*.md`, `.roo/rules/*.md`, `.roo/rules-*/*.md`, `.kilocode/rules/*.md`, `.trae/rules/**/*.md`, `.agents/rules/*.md`, `.agent/rules/*.md`, `.github/copilot-instructions.md` and `.github/instructions/*.instructions.md`.

Only files that cover the same directory are compared. A nested `AGENTS.md`, or a rule limited to certain globs or loaded only on demand, may differ on purpose.

To skip one line, put this above it:

```md
<!-- agentdrift-ignore-next-line -->
```

To skip whole paths or rules, for example in the GitHub Action, add `.agentdrift.json` to the directory you check:

```json
{
  "ignore": ["examples"],
  "disable": ["conflicting-style"],
  "strict": true
}
```

## Limits

Conflicts are found by matching common English phrases, not by understanding the text. Unusual wording is missed.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Reports of false positives are especially welcome.

## License

MIT
