'use strict';

const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const { findLaunchedServer } = require('../scripts/server-discovery.cjs');

const ROOT = path.resolve(__dirname, '..');
const SERVER_FILE = path.join(ROOT, 'server', 'index.js');

function listen(server, port = 0) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function availableNextPort(basePort) {
  const probe = net.createServer();
  try {
    await listen(probe, basePort + 1);
    await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
    return true;
  } catch {
    try { probe.close(); } catch {}
    return false;
  }
}

async function reservePortWithFreeNextPort() {
  for (let attempt = 0; attempt < 50; attempt++) {
    const blocker = net.createServer();
    const port = await listen(blocker, 0);
    if (port < 1024 || port >= 65000 || !(await availableNextPort(port))) {
      await new Promise(resolve => blocker.close(() => resolve()));
      continue;
    }
    return { blocker, port };
  }
  throw new Error('Could not reserve a test port with a free next port.');
}

async function getHealth(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(350) });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

async function main() {
  const { blocker, port: occupiedPort } = await reservePortWithFreeNextPort();
  const launchToken = `port-fallback-${process.pid}-${Date.now()}`;
  const child = spawn(process.execPath, [SERVER_FILE], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(occupiedPort), PQ_LAUNCH_TOKEN: launchToken },
    stdio: 'ignore',
  });

  try {
    let found = null;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`Server exited with code ${child.exitCode}`);
      found = await findLaunchedServer({
        getHealth,
        launchToken,
        buildId: require('../server/build-info').getInstanceId(ROOT),
        firstPort: occupiedPort,
        lastPort: occupiedPort + 5,
      });
      if (found) break;
      await sleep(120);
    }

    assert.ok(found, 'Launcher discovery must find the launched process after it falls back from the occupied port.');
    assert.equal(found.port, occupiedPort + 1, 'The server should move to the next available port.');
    assert.equal(found.health.port, occupiedPort + 1, 'The health response must report the actual active port.');
    assert.equal(found.health.launchToken, launchToken, 'The found server must be the exact process started by this launcher.');
    assert.equal(found.health.pid, child.pid, 'The discovered server must be the spawned Node process.');
    process.stdout.write(`[PASS] occupied port ${occupiedPort} -> server listening and discovered on ${found.port}; PID and launch token match.\n`);
  } finally {
    try { child.kill(); } catch {}
    await new Promise(resolve => blocker.close(() => resolve()));
  }
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
