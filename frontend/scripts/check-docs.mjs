// The guards that read Markdown (committed media, doc links, the decision-log index, ADR numbers)
// and their tests, as one command: the declared check `docs` in ci/checks.json, which the default
// suite runs on every pull request, so a documentation-only change is checked without the
// frontend's lint and tests. The web-app suite's lint runs them again with the rest (ADR-0645).
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const steps = [
  ['check-no-committed-media.mjs'],
  ['check-doc-links.mjs'],
  ['--test', 'check-doc-links.node-test.mjs'],
  ['check-decision-log-index.mjs'],
  ['--test', 'check-decision-log-index.node-test.mjs'],
  ['check-adr-numbers.mjs'],
  ['--test', 'check-adr-numbers.node-test.mjs'],
];
let failed = 0;
for (const step of steps) {
  const args = step.map(arg => arg.endsWith('.mjs') ? path.join(scripts, arg) : arg);
  const result = spawnSync(process.execPath, args, {stdio: 'inherit', cwd: path.dirname(scripts)});
  if (result.status !== 0) { console.error(`failed: node ${step.join(' ')}`); failed++; }
}
process.exitCode = failed ? 1 : 0;
