'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const SERVER_FILE = path.join(ROOT, 'server', 'index.js');
const DIST_INDEX = path.join(ROOT, 'client', 'dist', 'index.html');
const NGROK_EXE = path.join(ROOT, 'tools', 'ngrok.exe');
const NGROK_CONFIG = path.join(ROOT, 'tools', 'ngrok.yml');
const DOMAIN_FILE = path.join(ROOT, 'ngrok_domain.txt');
const RUNTIME_DIR = path.join(ROOT, '.runtime');
const STATE_FILE = path.join(RUNTIME_DIR, 'launcher.json');
const SERVER_LOG = path.join(RUNTIME_DIR, 'server.log');
const NGROK_LOG = path.join(RUNTIME_DIR, 'ngrok.log');
const FIRST_PORT = Number(process.env.PQ_PORT || 3001);
const LAST_PORT = Math.min(65535, Math.max(1024, FIRST_PORT) + 19);
const SERVER_SCAN_LAST_PORT = Math.min(65535, LAST_PORT + 19);
const { getInstanceId } = require('../server/build-info');
const { findLaunchedServer } = require('./server-discovery.cjs');
const { hasNgrokAuthtoken, classifyNgrokFailure } = require('./ngrok-config.cjs');
const BUILD_ID = getInstanceId(ROOT);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function log(message = '') { process.stdout.write(`${message}\n`); }

function ensureNgrokCredentials() {
  let configText = '';
  try { configText = fs.readFileSync(NGROK_CONFIG, 'utf8'); } catch {}
  const envToken = process.env.NGROK_AUTHTOKEN || '';
  if (!hasNgrokAuthtoken(configText, envToken)) {
    throw new Error('לא הוגדר authtoken של ngrok. לפני ההפעלה הראשונה, פתח את SET_NGROK_TOKEN.bat שבתיקיית הפרויקט, הזן שם את האסימון מחשבון ngrok שלך, וודא שמופיעה הודעת Token saved. לאחר מכן הפעל שוב את RUN_PUBLIC_SERVER.bat. אין לשלוח את האסימון לאף אחד.');
  }

  // Validate the exact same config file that the tunnel process will use.
  // Do not print config contents: they contain the private credential.
  if (!envToken.trim()) {
    const checked = spawnSync(NGROK_EXE, ['config', 'check', '--config', NGROK_CONFIG], {
      cwd: ROOT,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 10000,
    });
    if (checked.error || checked.status !== 0) {
      const details = [checked.stderr, checked.stdout].filter(Boolean).join('\n').trim();
      throw new Error(`קובץ הגדרות ngrok אינו תקין או שלא ניתן לקרוא אותו. הפעל שוב את SET_NGROK_TOKEN.bat כדי לשמור ולאמת את האסימון. ${details ? `\n${details}` : ''}`);
    }
  }
}

function localGet(port, route, timeoutMs = 800) {
  return new Promise(resolve => {
    const req = http.get({ hostname: '127.0.0.1', port, path: route, timeout: timeoutMs }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(body) }); }
        catch { resolve({ status: res.statusCode, data: null, body }); }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

function localDelete(port, route, timeoutMs = 1800) {
  return new Promise(resolve => {
    const req = http.request({ hostname: '127.0.0.1', port, path: route, method: 'DELETE', timeout: timeoutMs }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode >= 200 && res.statusCode < 300));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
    req.end();
  });
}

async function getHealth(port) {
  const result = await localGet(port, '/api/health', 650);
  if (result?.status === 200 && result.data?.ok === true && result.data?.service === 'PsychoQuiz') return result.data;
  return null;
}

async function findOurServer() {
  const ports = Array.from({ length: LAST_PORT - Math.max(1024, FIRST_PORT) + 1 }, (_, i) => Math.max(1024, FIRST_PORT) + i);
  const checks = await Promise.all(ports.map(async port => ({ port, health: await getHealth(port) })));
  return checks.find(item => item.health?.buildId === BUILD_ID) || null;
}

function isPortFree(port) {
  return new Promise(resolve => {
    const net = require('node:net');
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

async function findFreePort() {
  for (let port = Math.max(1024, FIRST_PORT); port <= LAST_PORT; port++) {
    if (await isPortFree(port)) return port;
  }
  throw new Error(`לא נמצאה יציאה פנויה בטווח ${FIRST_PORT}-${LAST_PORT}. סגור שרת ישן או פנה יציאה.`);
}

function normalizeDomain() {
  if (!fs.existsSync(DOMAIN_FILE)) throw new Error('הקובץ ngrok_domain.txt חסר.');
  const raw = fs.readFileSync(DOMAIN_FILE, 'utf8').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const domain = raw.toLowerCase();
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
    throw new Error('הדומיין שב-ngrok_domain.txt אינו תקין. ודא שמופיע בו דומיין מלא בלבד.');
  }
  return domain;
}

function tunnelHost(tunnel) {
  try { return new URL(tunnel.public_url).hostname.toLowerCase(); }
  catch { return ''; }
}

function tunnelPort(tunnel) {
  const target = String(tunnel?.config?.addr || '');
  const match = target.match(/:(\d+)(?:\/|$)/);
  return match ? Number(match[1]) : null;
}

async function listNgrokApis() {
  const ports = [4040, 4041, 4042, 4043, 4044, 4045];
  const results = await Promise.all(ports.map(async port => ({ port, result: await localGet(port, '/api/tunnels', 450) })));
  return results.filter(item => item.result?.status === 200 && Array.isArray(item.result.data?.tunnels))
    .map(item => ({ port: item.port, tunnels: item.result.data.tunnels }));
}

async function locateDomainTunnel(domain) {
  const apis = await listNgrokApis();
  for (const api of apis) {
    const tunnel = api.tunnels.find(item => tunnelHost(item) === domain);
    if (tunnel) return { apiPort: api.port, tunnel };
  }
  return null;
}

async function waitForServer(child, wantedPort, launchToken) {
  // Startup on Windows can be delayed by antivirus / first-run module scanning.
  // The server can also lose a port bind race and self-select the next port.
  // Search the full configured range and identify this exact launch by its
  // one-run token rather than checking only the originally requested port.
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const found = await findLaunchedServer({
      getHealth,
      launchToken,
      buildId: BUILD_ID,
      firstPort: Math.max(1024, FIRST_PORT),
      lastPort: SERVER_SCAN_LAST_PORT,
    });
    if (found) {
      const actualPort = Number(found.health.port) || found.port;
      if (actualPort !== wantedPort) {
        log(`[WARN] השרת התחיל בפורט ${actualPort} במקום ${wantedPort}; המפעיל עודכן לפורט הפעיל.`);
      }
      return { port: actualPort, health: found.health };
    }
    if (child && child.exitCode !== null) break;
    await sleep(350);
  }
  let recent = '';
  try { recent = fs.readFileSync(SERVER_LOG, 'utf8').split(/\r?\n/).filter(Boolean).slice(-24).join('\n'); } catch {}
  const exitInfo = child?.exitCode !== null && child?.exitCode !== undefined ? `\nתהליך השרת הסתיים בקוד ${child.exitCode}.` : '';
  throw new Error(`שרת PsychoQuiz לא אותר בטווח ${Math.max(1024, FIRST_PORT)}-${SERVER_SCAN_LAST_PORT} בתוך 60 שניות. הפורט שביקשנו: ${wantedPort}.\n${exitInfo}${recent ? `\n\nלוג שרת מההפעלה הנוכחית:\n${recent}` : '\nלא נכתבו הודעות ללוג השרת.'}`);
}

function openBrowser(url) {
  if (process.platform === 'win32') {
    const child = spawn('cmd.exe', ['/d', '/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    return;
  }
  const command = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(command, [url], { detached: true, stdio: 'ignore' });
  child.unref();
}

async function waitForTunnel(domain, port, tunnelProcess = null) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const match = await locateDomainTunnel(domain);
    if (match && tunnelPort(match.tunnel) === port) return match;
    if (tunnelProcess && (tunnelProcess.exitCode !== null || tunnelProcess.signalCode !== null)) break;
    await sleep(500);
  }
  const current = await locateDomainTunnel(domain);
  if (current) throw new Error(`ngrok מציג את ${domain}, אבל הוא מפנה ליציאה ${tunnelPort(current.tunnel) ?? 'לא ידועה'} במקום ${port}. סגור מנהרה ישנה של הדומיין ונסה שוב.`);
  let ngrokTail = '';
  try { ngrokTail = fs.readFileSync(NGROK_LOG, 'utf8').split(/\r?\n/).filter(Boolean).slice(-16).join('\n'); } catch {}
  const classified = classifyNgrokFailure(ngrokTail);
  if (classified) throw new Error(`${classified.message}\n\nקוד שגיאה: ${classified.code}`);
  throw new Error(`ngrok לא הצליח להעלות את המנהרה. בדוק אינטרנט ואת קובץ tools\\ngrok.yml.${ngrokTail ? `\n\nהודעות אחרונות מ-ngrok:\n${ngrokTail}` : ''}`);
}

async function verifyPublicServer(url, expectedInstanceId) {
  const deadline = Date.now() + 25000;
  let lastError = 'השרת הציבורי עדיין אינו מגיב';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}/api/health?probe=${Date.now()}`, {
        headers: { 'ngrok-skip-browser-warning': '1', 'cache-control': 'no-cache' },
        signal: AbortSignal.timeout(4000),
      });
      const health = await response.json();
      if (response.ok && health?.ok && health?.service === 'PsychoQuiz') {
        if (health.buildId !== BUILD_ID) {
          throw new Error('הכתובת הציבורית מגיעה לגרסה אחרת של PsychoQuiz. יש מנהרה או שרת ישן פעיל.');
        }
        if (health.instanceId !== expectedInstanceId) {
          throw new Error(`הדומיין הציבורי מגיע לתהליך שרת אחר (ציבורי ${health.instanceId}, מקומי ${expectedInstanceId}).`);
        }
        return health;
      }
      lastError = `תשובת שרת לא צפויה (${response.status})`;
    } catch (error) {
      if (/תהליך שרת אחר|גרסה אחרת/.test(error.message || '')) throw error;
      lastError = error.message || lastError;
    }
    await sleep(700);
  }
  throw new Error(`המנהרה קיימת, אבל אימות השרת הציבורי נכשל: ${lastError}. לא פתחתי את המשחק כדי למנוע יצירת חדר בשרת הלא נכון.`);
}

function stopOldServerProcesses(previousState) {
  if (process.platform !== 'win32') return [];
  const target = SERVER_FILE.replace(/'/g, "''").toLowerCase();
  const knownPid = Number.isInteger(previousState?.pid) ? previousState.pid : 0;
  const script = [
    "$ProgressPreference = 'SilentlyContinue'",
    "$target = '" + target + "'",
    "$known = " + knownPid,
    "$killed = @()",
    "Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'node*' -and $_.CommandLine } | ForEach-Object {",
    "  $cmd = $_.CommandLine.ToLowerInvariant()",
    "  $isThisProject = $cmd.Contains($target) -or ($known -gt 0 -and $_.ProcessId -eq $known -and $cmd -match 'server[\\\\/]+index\\.js')",
    "  if ($isThisProject) { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $killed += [string]$_.ProcessId }",
    "}",
    "$killed -join ','",
  ].join('; ');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  try {
    const result = execFileSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-OutputFormat', 'Text', '-EncodedCommand', encoded], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
    return result.trim() ? result.trim().split(',').map(Number).filter(Number.isFinite) : [];
  } catch (error) {
    throw new Error(`לא הצלחתי לעצור שרת PsychoQuiz קודם בצורה בטוחה. סגור את חלון השרת הישן והפעל שוב. ${error.message || ''}`);
  }
}

function connectSocket(io, url, label) {
  return new Promise((resolve, reject) => {
    const socket = io(url, {
      forceNew: true,
      reconnection: false,
      timeout: 10000,
      transports: ['polling', 'websocket'],
      extraHeaders: { 'ngrok-skip-browser-warning': '1' },
    });
    const timer = setTimeout(() => { socket.disconnect(); reject(new Error(`${label}: חיבור Socket.IO לא הושלם בתוך 12 שניות.`)); }, 12000);
    socket.once('connect', () => { clearTimeout(timer); resolve(socket); });
    socket.once('connect_error', error => { clearTimeout(timer); socket.disconnect(); reject(new Error(`${label}: ${error.message || 'Socket.IO connection error'}`)); });
  });
}

function emitWithAck(socket, event, payload, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Socket.IO timeout: ${event}`)), timeoutMs);
    socket.emit(event, payload, result => { clearTimeout(timer); resolve(result); });
  });
}

function waitForSocketEvent(socket, successEvent, failureEvent, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      socket.off(successEvent, onSuccess);
      if (failureEvent) socket.off(failureEvent, onFailure);
    };
    const onSuccess = value => { cleanup(); resolve(value); };
    const onFailure = value => { cleanup(); reject(new Error(value?.message || `Socket.IO event failed: ${failureEvent}`)); };
    const timer = setTimeout(() => { cleanup(); reject(new Error(`Socket.IO timeout: ${successEvent}`)); }, timeoutMs);
    socket.once(successEvent, onSuccess);
    if (failureEvent) socket.once(failureEvent, onFailure);
  });
}

async function verifySocketRoomPath(localUrl, publicUrl, expectedInstanceId) {
  let localSocket = null;
  let publicSocket = null;
  const probeToken = crypto.randomBytes(24).toString('hex');
  let probePin = null;
  try {
    const socketClientPath = path.join(ROOT, 'client', 'node_modules', 'socket.io-client');
    if (!fs.existsSync(socketClientPath)) throw new Error('חסרה חבילת socket.io-client. הרץ את QUIZPOP_START.bat כדי להתקין את תלויות האתר.');
    const { io } = require(socketClientPath);
    localSocket = await connectSocket(io, localUrl, 'השרת המקומי');
    const createdPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('השרת המקומי לא החזיר host_created לבדיקת המנהרה.')), 8000);
      localSocket.once('host_created', data => { clearTimeout(timer); resolve(data); });
      localSocket.once('error_msg', data => { clearTimeout(timer); reject(new Error(data?.message || 'שגיאה ביצירת חדר בדיקה מקומי.')); });
    });
    localSocket.emit('host_create', {
      title: '[בדיקת חיבור אוטומטית]',
      quiz: [{ text: 'Probe', timeLimit: 5, points: 500, options: [{ text: 'A', correct: true }, { text: 'B', correct: false }] }],
      options: { mode: 'classic', lateJoin: true },
      probeToken,
    });
    const created = await createdPromise;
    probePin = created?.pin;
    if (!probePin || created.serverInstanceId !== expectedInstanceId) {
      throw new Error('השרת המקומי לא החזיר מזהה תהליך תואם בזמן יצירת חדר בדיקה.');
    }

    // Crucial canary: create a room through local Socket.IO and check that exact
    // PIN through the public Socket.IO endpoint. HTTP health alone cannot prove
    // the in-memory room Map is shared by the two connections.
    publicSocket = await connectSocket(io, publicUrl, 'הכתובת הציבורית');
    const checked = await emitWithAck(publicSocket, 'check_pin', { pin: probePin }, 12000);
    if (!checked?.exists) {
      throw new Error(`בדיקת Socket.IO ציבורית נכשלה: החדר הזמני ${probePin} נוצר מקומית אך לא נמצא דרך ngrok. התהליך הציבורי: ${checked?.serverInstanceId || 'לא ידוע'}; התהליך המקומי: ${expectedInstanceId}.`);
    }
    if (checked.serverInstanceId !== expectedInstanceId) {
      throw new Error(`NGROK מפנה לתהליך Node אחר: הציבורי ${checked.serverInstanceId}; המקומי ${expectedInstanceId}. לא פתחתי את המשחק.`);
    }

    // Exercise the second half of the real phone flow too: the phone checks the
    // PIN, then joins through the public endpoint using the exact checked SID.
    const joinedPromise = waitForSocketEvent(publicSocket, 'player_joined', 'error_msg', 10000);
    publicSocket.emit('player_join', {
      pin: probePin,
      name: 'בדיקת חיבור אוטומטית',
      expectedServerInstanceId: expectedInstanceId,
    });
    const joined = await joinedPromise;
    if (joined?.pin !== probePin || !joined?.playerId) {
      throw new Error('בדיקת הצטרפות Socket.IO ציבורית החזירה תשובת שחקן לא תקינה.');
    }
    log(`[PASS] Socket.IO end-to-end: נוצר חדר זמני ${probePin}, בדיקת הקוד הצליחה, ושחקן בדיקה הצטרף דרך ngrok לאותו תהליך.`);
  } finally {
    if (localSocket && probePin) {
      try { await emitWithAck(localSocket, 'diagnostic_cleanup', { pin: probePin, probeToken }, 3000); } catch {}
    }
    if (publicSocket) publicSocket.disconnect();
    if (localSocket) localSocket.disconnect();
  }
}

async function main() {
  if (!fs.existsSync(SERVER_FILE)) throw new Error(`קובץ השרת חסר: ${SERVER_FILE}`);
  if (!fs.existsSync(DIST_INDEX)) throw new Error('ממשק האתר עדיין לא נבנה. הפעל את QUIZPOP_START.bat לאחר התקנת התלויות.');
  if (!fs.existsSync(NGROK_EXE) || !fs.existsSync(NGROK_CONFIG)) throw new Error('חסר tools\\ngrok.exe או tools\\ngrok.yml.');
  ensureNgrokCredentials();
  const domain = normalizeDomain();
  const publicUrl = `https://${domain}`;
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });

  let previousState = null;
  try { previousState = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch {}

  // A previous Node process can retain its own in-memory room Map. Restart only
  // processes whose command line points to this exact project's server file.
  const stoppedPids = stopOldServerProcesses(previousState);
  if (stoppedPids.length) log(`[INFO] נסגרו תהליכי שרת קודמים של אותו פרויקט: ${stoppedPids.join(', ')}.`);
  await sleep(900);

  const serverPort = await findFreePort();
  const launchToken = crypto.randomBytes(24).toString('hex');
  const startedAt = new Date().toISOString();
  // Start a fresh log per run so an old process cannot make a failed launch
  // look like a successful one (or hide the actual startup order).
  fs.writeFileSync(SERVER_LOG, `=== PsychoQuiz launcher start ${startedAt} | requestedPort=${serverPort} ===\n`, 'utf8');
  const logFd = fs.openSync(SERVER_LOG, 'a');
  const child = spawn(process.execPath, [SERVER_FILE], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(serverPort), PQ_LAUNCH_TOKEN: launchToken },
    detached: true,
    windowsHide: true,
    stdio: ['ignore', logFd, logFd],
  });
  fs.closeSync(logFd);
  child.unref();
  const serverPid = child.pid;
  const server = await waitForServer(child, serverPort, launchToken);
  log(`[INFO] הופעל שרת חדש בתהליך ${server.health.pid}, יציאה ${server.port}, מזהה ${server.health.instanceId}.`);

  const writeState = extra => fs.writeFileSync(STATE_FILE, JSON.stringify({
    pid: serverPid, port: server.port, root: ROOT, buildId: BUILD_ID, instanceId: server.health.instanceId, startedAt, publicUrl, ...extra,
  }, null, 2));
  writeState({ tunnelPid: null, tunnelManaged: false });

  // Never reuse a similarly named PsychoQuiz from another directory. Its rooms
  // live in a different in-memory Map and the phone would see “room not found”.
  let tunnel = await locateDomainTunnel(domain);
  if (tunnel && tunnelPort(tunnel.tunnel) !== server.port) {
    const name = encodeURIComponent(String(tunnel.tunnel.name || ''));
    if (!name || !(await localDelete(tunnel.apiPort, `/api/tunnels/${name}`))) {
      throw new Error(`קיימת מנהרת ngrok עבור ${domain}, אבל היא מפנה ליציאה ${tunnelPort(tunnel.tunnel) ?? 'לא ידועה'} ולא לשרת ${server.port}. עצור את מנהרת ngrok הישנה ונסה שוב.`);
    }
    for (let i = 0; i < 15; i++) {
      await sleep(300);
      tunnel = await locateDomainTunnel(domain);
      if (!tunnel) break;
    }
    if (tunnel) throw new Error('לא הצלחתי להחליף את מנהרת ngrok הישנה. עצור אותה דרך חלון ngrok ונסה שוב.');
  }

  let tunnelPid = null;
  let tunnelManaged = false;
  if (!tunnel) {
    fs.writeFileSync(NGROK_LOG, `=== ngrok launcher start ${new Date().toISOString()} | targetPort=${server.port} ===\n`, 'utf8');
    const logFd = fs.openSync(NGROK_LOG, 'a');
    const child = spawn(NGROK_EXE, [
      '--config', NGROK_CONFIG,
      'http', String(server.port),
      `--url=${publicUrl}`,
      `--log=${NGROK_LOG}`,
    ], {
      cwd: ROOT,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
    });
    fs.closeSync(logFd);
    child.unref();
    tunnelPid = child.pid;
    tunnelManaged = true;
    writeState({ tunnelPid, tunnelManaged, publicUrl });
    tunnel = await waitForTunnel(domain, server.port, child);
    log(`[INFO] מנהרת ngrok מפנה ליציאה ${server.port}.`);
  } else {
    log(`[INFO] נמצאה מנהרת ngrok קיימת שמפנה ליציאה הנכונה ${server.port}.`);
  }
  writeState({ tunnelPid, tunnelManaged, ngrokApiPort: tunnel.apiPort, ngrokTunnelName: tunnel.tunnel.name || '', publicUrl });

  const health = await verifyPublicServer(publicUrl, server.health.instanceId);
  await verifySocketRoomPath(`http://127.0.0.1:${server.port}`, publicUrl, server.health.instanceId);
  writeState({
    tunnelPid, tunnelManaged, ngrokApiPort: tunnel.apiPort,
    ngrokTunnelName: tunnel.tunnel.name || '', publicUrl,
    verifiedAt: new Date().toISOString(),
    socketIoRoomProbePassed: true,
  });

  openBrowser(publicUrl);
  log('');
  log('================================================');
  log('  PsychoQuiz ציבורי מוכן');
  log('================================================');
  log(`כתובת למנחה ולטלפונים: ${publicUrl}`);
  log(`שרת אחיד ומאומת: יציאה ${health.port}, תהליך ${health.pid}, מזהה ${health.instanceId}`);
  log('בדיקת חדר אמיתית דרך Socket.IO המקומי והציבורי: עברה.');
  log('חשוב: המנחה וכל המשתתפים צריכים לפתוח את אותה כתובת ציבורית.');
  log(`לוג שרת: ${SERVER_LOG}`);
  log(`לוג ngrok: ${NGROK_LOG}`);
  log('אפשר לסגור את החלון הזה; השרת והמנהרה ימשיכו לפעול ברקע.');
}

main().catch(error => {
  log(`[ERROR] ${error.message || error}`);
  process.exitCode = 1;
});
