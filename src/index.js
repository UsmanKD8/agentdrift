import path from 'node:path';
import { discover } from './discover.js';
import { check, RULES } from './rules.js';

export { RULES };

/** Lint a repository. Returns the checked files and the findings. */
export function lint(root, { ignore = [], disable = [] } = {}) {
  const absolute = path.resolve(root);
  const found = discover(absolute, ignore);
  return {
    files: found.docs.map((doc) => doc.rel),
    findings: check(absolute, found).filter((finding) => !disable.includes(finding.rule)),
  };
}
