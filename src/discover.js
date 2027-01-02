import fs from 'node:fs';
import path from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'vendor', 'coverage', 'target', '.next', '.venv', 'venv', 'worktrees']);
const ROOT_NAMES = new Set(['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', 'QWEN.md', 'WARP.md', '.cursorrules', '.windsurfrules', '.clinerules', '.goosehints']);

const isInstructionFile = (rel) =>
  ROOT_NAMES.has(path.posix.basename(rel)) ||
  rel === '.rules' || rel === 'AGENT.md' || // Zed reads these at the project root; elsewhere the names can mean anything
  rel === 'replit.md' || // Replit does not look in subdirectories
  /(^|\/)\.github\/copilot-instructions\.md$/.test(rel) ||
  /(^|\/)\.github\/instructions\/.+\.instructions\.md$/.test(rel) ||
  /(^|\/)\.cursor\/rules\/.+\.mdc$/.test(rel) ||
  /(^|\/)\.(?:claude|augment|continue)\/rules\/.+\.md$/.test(rel) ||
  /(^|\/)\.roo\/rules(?:-[\w-]+)?\/.+\.md$/.test(rel) ||
  /(^|\/)\.trae\/rules\/(?:[^/]+\/){0,3}[^/]+\.md$/.test(rel) || // Trae reads three levels of folders
  /(^|\/)\.(?:devin|windsurf|kilocode)\/rules\/[^/]+\.md$/.test(rel) ||
  /(^|\/)\.devin\/global_rules\.md$/.test(rel) ||
  /(^|\/)\.junie\/(?:guidelines|playbook|(?:guidelines|rules)\/[^/]+)\.md$/.test(rel) ||
  /(^|\/)\.amazonq\/rules\/[^/]+\.md$/.test(rel) ||
  /(^|\/)\.agents?\/rules\/[^/]+\.md$/.test(rel) || // Antigravity
  /(^|\/)\.kiro\/steering\/[^/]+\.md$/.test(rel) ||
  /(^|\/)\.(?:clinerules|cline\/rules)\/[^/]+\.md$/.test(rel); // subdirectories hold workflows and skills

/** Directory whose code the file describes: `.github/x.md` describes the repo root. */
const scopeOf = (rel) => {
  const dir = path.posix.dirname(rel);
  const scope = dir.replace(/(^|\/)\.(github|cursor|claude|clinerules|cline|devin|windsurf|kiro|augment|continue|junie|amazonq|roo|kilocode|trae)(\/.*)?$|(^|\/)\.agents?(\/rules)?$/, ''); // `.agents/skills/x` describes only itself
  return scope === '' ? '.' : scope;
};

/** Files limited to certain globs, or loaded only on demand, may legitimately differ from repo-wide ones. */
const isScoped = (rel, text) => {
  if (/(^|\/)\.roo\/rules-/.test(rel)) return true; // only for one Roo Code mode
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
  // Antigravity discards a rule without a valid trigger.
  if (/(^|\/)\.agents?\/rules\//.test(rel)) return !/^trigger:[ \t]*["']?always_on\b/m.test(frontmatter);
  if (/^trigger:[ \t]*["']?(?:manual|model_decision|agent)\b/m.test(frontmatter)) return true; // Devin and Windsurf
  if (/^inclusion:[ \t]*["']?(?:fileMatch|manual|auto)\b/m.test(frontmatter)) return true; // Kiro
  if (/^type:[ \t]*["']?(?:agent_requested|manual)\b/m.test(frontmatter)) return true; // Augment
  if (/^regex:/m.test(frontmatter)) return true; // Continue
  if (/^scene:/m.test(frontmatter) && !/^alwaysApply:[ \t]*["']?true\b/m.test(frontmatter)) return true; // Trae: only for commit messages
  const onDemand = /^alwaysApply:[ \t]*["']?false\b/m.test(frontmatter); // Cursor, Continue and Trae
  const value = /^(?:globs|applyTo|paths):[ \t]*(.*)$/m.exec(frontmatter);
  if (!value) return onDemand;
  const glob = value[1].replace(/["']/g, '').trim();
  if (glob === '**' || glob === '**/*' || glob === '*') return false;
  return onDemand || glob !== '' || /^(?:globs|applyTo|paths):[ \t]*\r?\n[ \t]*-/m.test(frontmatter);
};

export function discover(root, ignore = []) {
  const ignored = ignore.map((p) => p.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, ''));
  const found = { docs: [], packages: [], makefiles: [], paths: [] };
  const seen = new Set();

  const walk = (dir, relDir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (ignored.some((p) => rel === p || rel.startsWith(`${p}/`))) continue;
      const full = path.join(dir, entry.name);
      found.paths.push(`/${rel}`);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full, rel);
      } else if (isInstructionFile(rel)) {
        if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue;
        const real = fs.realpathSync(full);
        if (seen.has(real)) continue; // CLAUDE.md symlinked to AGENTS.md
        seen.add(real);
        const text = fs.readFileSync(full, 'utf8');
        found.docs.push({ rel, text, dir: path.posix.dirname(rel), scope: scopeOf(rel), scoped: isScoped(rel, text) });
      } else if (entry.isFile() && entry.name === 'package.json') {
        try {
          found.packages.push(JSON.parse(fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '')));
        } catch { /* malformed package.json is not ours to report */ }
      } else if (entry.isFile() && /^(GNUm|M|m)akefile$/.test(entry.name)) {
        found.makefiles.push(fs.readFileSync(full, 'utf8'));
      }
    }
  };
  walk(root, '');
  found.docs.sort((a, b) => (a.rel < b.rel ? -1 : 1));
  return found;
}
