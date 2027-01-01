const IGNORE_NEXT = /<!--\s*agentdrift-ignore-next-line\s*-->/;

/**
 * Split a document into lines tagged as prose or fenced code.
 * `commands` holds the text that may be a shell command: a code line or inline code.
 * `context` holds the section headings and list items that the line sits under.
 */
export function parse(text) {
  const lines = [];
  let fence = null;
  let ignoreNext = false;
  let parents = []; // { depth, text }, outermost first
  let context = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(raw);
    if (marker && (!fence || (marker[1].startsWith(fence) && !marker[2].trim()))) {
      fence = fence ? null : marker[1];
      return;
    }
    if (!fence && IGNORE_NEXT.test(raw)) {
      ignoreNext = true;
      return;
    }
    if (!fence && raw.trim()) {
      const heading = /^ {0,3}(#{1,6})\s/.exec(raw)?.[1].length;
      const depth = heading ? heading - 10 : /^\s*/.exec(raw)[0].replaceAll('\t', '    ').length; // headings enclose lists
      parents = parents.filter((p) => p.depth < depth);
      context = parents.map((p) => p.text);
      // The title names the project, not a section.
      if (heading ? heading > 1 : /^\s*(?:[-*+]|\d+[.)])\s/.test(raw)) parents.push({ depth, text: raw });
    }
    if (ignoreNext) {
      ignoreNext = false;
      return;
    }
    const inline = fence ? [] : [...raw.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
    lines.push({
      number: index + 1,
      text: raw,
      code: Boolean(fence),
      inline,
      context,
      commands: fence ? [raw.replace(/(^|\s)#.*$/, '').replace(/^\s*\$\s*/, '').trim()] : inline,
    });
  });
  return lines;
}

/** Drop negated clauses, so "use pnpm, not npm" only mentions pnpm. */
export const affirmative = (text) =>
  text
    .replace(/[`*_]/g, '')
    .replaceAll('’', "'")
    .replace(/\b(?:not|never|don't|avoid|instead of|rather than|over|no|without)\b[^.;,)]*/gi, '');
