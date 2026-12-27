const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const escapeData = (s) => s.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProperty = (s) => escapeData(s).replaceAll(':', '%3A').replaceAll(',', '%2C');

export const formats = {
  json: (result) => JSON.stringify(result, null, 2),
  github: ({ findings }) =>
    findings
      .map((f) => `::${f.severity} file=${escapeProperty(f.file)},line=${f.line},title=agentdrift ${f.rule}::${escapeData(f.message)}`)
      .join('\n'),
  text: ({ files, findings }) => {
    if (!files.length) return 'No agent instruction files found.';
    const rows = findings.map((f) => `${f.file}:${f.line}  ${f.severity}  ${f.message}  [${f.rule}]`);
    const errors = findings.filter((f) => f.severity === 'error').length;
    rows.push(`${plural(files.length, 'file')} checked: ${plural(errors, 'error')}, ${plural(findings.length - errors, 'warning')}`);
    return rows.join('\n');
  },
};
