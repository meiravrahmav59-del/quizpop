import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const require = createRequire(import.meta.url);
const { io } = require(path.join(root, 'client', 'node_modules', 'socket.io-client'));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function waitHealth(url, child) {
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}).`);
    try {
      const response = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(800) });
      if (response.ok) return await response.json();
    } catch {}
    await wait(150);
  }
  throw new Error(`Health check timed out for ${url}.`);
}

async function connect(url) {
  const socket = io(url, { forceNew: true, reconnection: false, timeout: 5000, transports: ['websocket'] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Socket connection timeout: ${url}`)), 6000);
    socket.once('connect', () => { clearTimeout(timer); resolve(); });
    socket.once('connect_error', error => { clearTimeout(timer); reject(error); });
  });
  return socket;
}

function ack(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Acknowledgement timeout: ${event}`)), 6000);
    socket.emit(event, payload, value => { clearTimeout(timer); resolve(value); });
  });
}

function waitEvent(socket, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Event timeout: ${event}`)), 6000);
    socket.once(event, value => { clearTimeout(timer); resolve(value); });
  });
}

async function main() {
  const portA = await freePort();
  let portB = await freePort();
  while (portB === portA) portB = await freePort();
  const urlA = `http://127.0.0.1:${portA}`;
  const urlB = `http://127.0.0.1:${portB}`;
  const env = { ...process.env };
  const serverA = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...env, PORT: String(portA) }, stdio: 'ignore' });
  const serverB = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...env, PORT: String(portB) }, stdio: 'ignore' });
  let hostA; let clientA; let clientB; let pin = null; const probeToken = `test-${process.pid}-${Date.now()}`;

  try {
    const [healthA, healthB] = await Promise.all([waitHealth(urlA, serverA), waitHealth(urlB, serverB)]);
    const joinPage = await fetch(`${urlA}/join?pin=123456&sid=${encodeURIComponent(healthA.instanceId)}`);
    const joinHtml = await joinPage.text();
    assert(joinPage.ok && joinHtml.includes('id=\"root\"'), 'The QR /join deep link must serve the SPA entry page.');
    assert(healthA.buildId === healthB.buildId, 'Both test servers should come from the exact same source build.');
    assert(healthA.instanceId !== healthB.instanceId, 'Each Node process must have a distinct runtime instance ID.');

    hostA = await connect(urlA);
    const createdPromise = waitEvent(hostA, 'host_created');
    hostA.emit('host_create', {
      title: 'JOIN ROUTE CANARY',
      quiz: [{ text: 'Probe question', timeLimit: 5, points: 500, options: [{ text: 'A', correct: true }, { text: 'B', correct: false }] }],
      options: { mode: 'classic', lateJoin: true },
      probeToken,
    });
    const created = await createdPromise;
    pin = created.pin;
    assert(pin && created.serverInstanceId === healthA.instanceId, 'Created room must report the exact local runtime instance.');

    clientA = await connect(urlA);
    const localCheck = await ack(clientA, 'check_pin', { pin });
    assert(localCheck.exists === true, 'The room must be visible through another Socket.IO client on the same process.');
    assert(localCheck.serverInstanceId === healthA.instanceId, 'Local PIN lookup must report the local process instance.');

    // A phone's full successful path is check_pin followed by player_join,
    // both pinned to the same process ID returned by the check.
    const localPlayerJoined = waitEvent(clientA, 'player_joined');
    clientA.emit('player_join', { pin, name: 'Same process player', expectedServerInstanceId: localCheck.serverInstanceId });
    const localJoin = await localPlayerJoined;
    assert(localJoin.pin === pin && localJoin.playerId, 'A player must be able to join the room through the checked process.');

    clientB = await connect(urlB);
    const publicWrongProcessCheck = await ack(clientB, 'check_pin', { pin });
    assert(publicWrongProcessCheck.exists === false, 'A second process must not see an in-memory room from the first process.');
    assert(publicWrongProcessCheck.serverInstanceId === healthB.instanceId, 'Wrong-process lookup must report the second process ID.');

    const joinErrorPromise = waitEvent(clientB, 'error_msg');
    clientB.emit('player_join', { pin, name: 'Wrong server', expectedServerInstanceId: healthA.instanceId });
    const joinError = await joinErrorPromise;
    assert(String(joinError.message || '').includes('תהליכי שרת שונים'), 'A join with the host process ID must receive a precise mismatch error.');

    const cleanup = await ack(hostA, 'diagnostic_cleanup', { pin, probeToken });
    assert(cleanup?.ok === true, 'The diagnostic canary room must be removed after verification.');
    pin = null;

    console.log('PUBLIC JOIN PROCESS PROBE PASS', JSON.stringify({
      sameBuild: healthA.buildId,
      joinDeepLinkServed: true,
      processA: healthA.instanceId,
      processB: healthB.instanceId,
      pinVisibleOnSameProcess: true,
      playerJoinOnSameProcess: true,
      crossProcessMismatchDetected: true,
      diagnosticRoomCleaned: true,
    }));
  } finally {
    if (pin && hostA) {
      try { await ack(hostA, 'diagnostic_cleanup', { pin, probeToken }); } catch {}
    }
    for (const socket of [clientA, clientB, hostA]) socket?.disconnect();
    for (const child of [serverA, serverB]) {
      try { child.kill('SIGTERM'); } catch {}
    }
  }
}

main().catch(error => {
  console.error('PUBLIC JOIN PROCESS PROBE FAIL:', error.message || error);
  process.exitCode = 1;
});
