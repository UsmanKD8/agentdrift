# agentdrift

Node.js CLI with no runtime dependencies. Keep it that way.

- `src/discover.js` finds instruction files, `src/parse.js` splits them into lines, `src/rules.js` holds every rule.
- Run `npm test` and `npm run check` before you finish.
- A false positive is worse than a missed problem. Add a test for text that must not be reported with each rule change.
