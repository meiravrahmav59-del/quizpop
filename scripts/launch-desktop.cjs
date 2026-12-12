'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SERVER_FILE = path.join(ROOT, 'server', 'index.js');
const DIST_INDEX = path.join(ROOT, 'client', 'dist', 'index.html');
const RUNTIME_DIR = path.join(ROOT, '.runtime');
const STATE_FILE = path.join(RUNTIME_DIR, 'launcher.json');
const LOG_FILE = path.join(RUNTIME_DIR, 'server.log');
const APP_MODE = process.argv.includes('--app');
const DEFAULT_PORT = Number(process.env.PQ_PORT || 3001);
const LAST_PORT = 3020;
const { getInstanceId } = require('../server/build-info');
const BUILD_ID = getInstanceId(ROOT);

function log(message = '') { process.stdout.write(`${message}\n`); }

function getHealth(port, timeoutMs = 650) {
  return new Promise(resolve => {
    const req = http.get({ hostname: '127.0.0.1', port, path: '/api/health', timeout: timeoutMs }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve(res.statusCode === 200 && parsed && parsed.ok === true ? parsed : null);
        } catch { resolve(null); }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

function isPortFree(port) {
  return new Promise(resolve => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

async function findExistingQuiz() {
  for (let port = Math.min(DEFAULT_PORT, LAST_PORT); port <= LAST_PORT; port++) {
    const health = await getHealth(port);
    if (health && health.service === 'PsychoQuiz' && health.buildId === BUILD_ID) return { port, health };
  }
  return null;
}

async function findFreePort() {
  for (let port = Math.max(1024, DEFAULT_PORT); port <= LAST_PORT; port++) {
    if (await isPortFree(port)) return port;
  }
  throw new Error(`לא נמצאה יציאה פנויה בטווח ${DEFAULT_PORT}-${LAST_PORT}. סגור תוכנות אחרות או פנה את אחת היציאות.`);
}

function getWindowsBrowserCandidates() {
  const candidates = [];
  const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
  for (const root of roots) {
    candidates.push(path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    candidates.push(path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    candidates.push(path.join(root, 'Programs', 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    candidates.push(path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  }
  return [...new Set(candidates)];
}

function launchBrowser(url) {
  if (process.platform === 'win32') {
    if (APP_MODE) {
      for (const candidate of getWindowsBrowserCandidates()) {
        if (!fs.existsSync(candidate)) continue;
        try {
          const child = spawn(candidate, [`--app=${url}`, '--new-window'], { detached: true, stdio: 'ignore', windowsHide: true });
          child.unref();
          return 'app';
        } catch { /* try the next browser */ }
      }
    }
    const args = ['/d', '/c', 'start', '', url];
    const child = spawn('cmd.exe', args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    return 'browser';
  }

  const command = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(command, [url], { detached: true, stdio: 'ignore' });
  child.unref();
  return 'browser';
}

function getLocalIPv4() {
  const found = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const item of entries || []) {
      if (item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.')) found.push(item.address);
    }
  }
  return [...new Set(found)];
}

function readRecentLog() {
  try { return fs.readFileSync(LOG_FILE, 'utf8').split(/\r?\n/).filter(Boolean).slice(-20).join('\n'); }
  catch { return ''; }
}

async function main() {
  if (!fs.existsSync(SERVER_FILE)) throw new Error(`קובץ השרת חסר: ${SERVER_FILE}`);
  if (!fs.existsSync(DIST_INDEX)) throw new Error('קובצי הממשק לא נבנו. הפעל את קובץ BAT מתוך תיקיית הפרויקט וודא שהבנייה הסתיימה בהצלחה.');

  let server = await findExistingQuiz();
  if (server) {
    log(`[INFO] נמצא שרת PsychoQuiz שכבר פועל ביציאה ${server.port}; לא יופעל עותק נוסף.`);
  } else {
    const port = await findFreePort();
    fs.mkdirSync(RUNTIME_DIR, { recursive: true });
    const logFd = fs.openSync(LOG_FILE, 'a');
    const child = spawn(process.execPath, [SERVER_FILE], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port) },
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
    });
    fs.closeSync(logFd);
    child.unref();
    fs.writeFileSync(STATE_FILE, JSON.stringify({ pid: child.pid, port, root: ROOT, buildId: BUILD_ID, instanceId: null, startedAt: new Date().toISOString() }, null, 2));

    for (let attempt = 0; attempt < 35; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 500));
      server = await findExistingQuiz();
      if (server) break;
      if (child.exitCode !== null) break;
    }
    if (!server) {
      const recent = readRecentLog();
      throw new Error(`שרת PsychoQuiz לא עלה. בדוק את קובץ הלוג:\n${LOG_FILE}${recent ? `\n\nהודעות אחרונות:\n${recent}` : ''}`);
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify({ pid: child.pid, port: server.port, root: ROOT, buildId: BUILD_ID, instanceId: server.health.instanceId, startedAt: new Date().toISOString() }, null, 2));
  }

  if (!fs.existsSync(STATE_FILE) || (() => { try { const st = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); return st.instanceId !== server.health.instanceId || st.port !== server.port; } catch { return true; } })()) {
    fs.mkdirSync(RUNTIME_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify({ pid: server.health.pid || null, port: server.port, root: ROOT, buildId: BUILD_ID, instanceId: server.health.instanceId, startedAt: new Date().toISOString() }, null, 2));
  }

  const url = `http://127.0.0.1:${server.port}`;
  const mode = launchBrowser(url);
  log('');
  log('==============================================');
  log('  PsychoQuiz מוכן להפעלה');
  log('==============================================');
  log(`כתובת במחשב: ${url}`);
  for (const ip of getLocalIPv4()) log(`כתובת לטלפון באותה רשת: http://${ip}:${server.port}`);
  log(`מצב פתיחה: ${mode === 'app' ? 'חלון אפליקציה של Edge/Chrome' : 'דפדפן ברירת מחדל'}`);
  log(`לוג שרת: ${LOG_FILE}`);
  log('אפשר לסגור את החלון הזה; השרת ימשיך לפעול ברקע.');
}

main().catch(error => {
  log(`[ERROR] ${error.message || error}`);
  log('');
  process.exitCode = 1;
});
