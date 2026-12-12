'use strict';

// Regression test: Node's CommonJS resolver does not append `.cjs` when a
// relative require has no extension. This test checks every static relative
// require used by launcher scripts before the user starts the BAT workflow.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const scriptsDir = path.resolve(__dirname, '..', 'scripts');
const files = fs.readdirSync(scriptsDir)
  .filter(name => /\.(?:cjs|js)$/.test(name))
  .sort();
const failures = [];
let checked = 0;

for (const filename of files) {
  const fullPath = path.join(scriptsDir, filename);
  const source = fs.readFileSync(fullPath, 'utf8');
  const requirePattern = /\brequire\s*\(\s*(['"])(\.\.?\/[^'"]+)\1\s*\)/g;
  let match;
  while ((match = requirePattern.exec(source))) {
    const request = match[2];
    checked++;
    try {
      require.resolve(request, { paths: [scriptsDir] });
    } catch (error) {
      failures.push(`${filename}: ${request} (${error.code || error.message})`);
    }
  }
}

// Explicit regression assertion for the exact failure reported by the user.
const expectedModule = path.join(scriptsDir, 'server-discovery.cjs');
assert.ok(fs.existsSync(expectedModule), 'scripts/server-discovery.cjs must be included in the release archive');
assert.equal(
  require.resolve('./server-discovery.cjs', { paths: [scriptsDir] }),
  expectedModule,
  'The public launcher must resolve the .cjs helper using its explicit extension.'
);

assert.deepEqual(failures, [], `Unresolvable relative launcher imports:\n${failures.join('\n')}`);
process.stdout.write(`[PASS] ${checked} relative launcher imports resolve; server-discovery.cjs is present and resolvable.\n`);
