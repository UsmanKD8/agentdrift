# Contributing

You need Node.js 20 or later. There is nothing to install.

1. Fork and clone the repository.
2. Make your change, with a test in `test/`.
3. Run `npm test` and `npm run check`.
4. Open a pull request that says what the change fixes.

False positives are the most useful bug reports: include the exact line that was flagged.

A daily workflow runs agentdrift on public repositories and comments on one tracking issue when a new finding appears. Those comments are a good place to look for false positives to fix.
