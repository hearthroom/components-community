// The turn tests once more in a browser without AbortSignal.any (Safari before 17.4, older Android
// WebViews): an ordinary turn must never need it.
delete AbortSignal.any;
for (const name of ['conformance', 'channel', 'slots-mode', 'turn-errors', 'turn-network', 'turn-stop']) await import(`./${name}.test.mjs`);
