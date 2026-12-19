// Opens a public tunnel to the local PsychoQuiz server so phones on ANY network can join.
// Tries Cloudflare quick tunnel first, then Pinggy (SSH), then Serveo (SSH).
// When the public address is ready it is printed and the game is opened in the browser.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const MIN_PORT = 3001;
const MAX_PORT = 3020;
const PROVIDER_TIMEOUT_MS = 30000;

function stripAnsi(text) {
  return text.replace(/\x1B\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1B\][^\x07]*\x07/g, '');
}

async function findServerPort() {
  for (let port = MIN_PORT; port <= MAX_PORT; port++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (!res.ok) continue;
      const data = await res.json();
      if (data && data.service === 'PsychoQuiz') return port;
    } catch {}
  }
  return null;
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true }).unref();
    else spawn('xdg-open', [url], { detached: true }).unref();
  } catch {}
}

function banner(url) {
  console.log('\n============================================================');
  console.log('  ONLINE ADDRESS - works from any phone, any network:');
  console.log('  ' + url);
  console.log('');
  console.log('  The game just opened in your browser with this address.');
  console.log('  On the phone: scan the QR code from the room screen');
  console.log('  (or type the address), enter the game PIN and play.');
  console.log('  Keep this window open during the game.');
  console.log('============================================================\n');
}

let activeChild = null;

function startProvider(provider, port, onUrl, onFail) {
  const child = provider.spawn(port);
  activeChild = child;
  let buffer = '';
  let settled = false;
  const finish = (url, ok) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (ok) { onUrl(url); return; }
    try { child.kill() } catch {}
    onFail();
  };
  const timer = setTimeout(() => finish(null, false), PROVIDER_TIMEOUT_MS);

  const handle = (chunk) => {
    const text = stripAnsi(chunk.toString());
    process.stdout.write(text);
    buffer = (buffer + text).slice(-8000);
    const match = buffer.match(provider.urlPattern);
    if (match) finish(match[0], true);
    else if (!settled && provider.failPattern && provider.failPattern.test(text)) finish(null, false);
  };
  child.stdout.on('data', handle);
  child.stderr.on('data', handle);
  child.on('exit', () => finish(null, false));
  return child;
}

(async () => {
  const port = await findServerPort();
  if (!port) {
    console.error('\n[ERROR] PsychoQuiz server is not running. Start it first (RUN_PsychoQuiz.bat).\n');
    process.exit(1);
  }
  console.log(`PsychoQuiz server found on port ${port}. Opening public tunnel...\n`);

  const root = path.resolve(__dirname, '..');
  const cloudflared = path.join(root, 'tools', 'cloudflared.exe');
  const providers = [];
  if (fs.existsSync(cloudflared)) {
    providers.push({
      name: 'cloudflare',
      spawn: (p) => spawn(cloudflared, ['tunnel', '--url', `http://127.0.0.1:${p}`, '--loglevel', 'info', '--no-autoupdate'], { windowsHide: true }),
      urlPattern: /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i,
      failPattern: /429|failed to request quick tunnel|failed to create tunnel/i,
    });
  }
  providers.push({
    name: 'pinggy',
    spawn: (p) => spawn('ssh', ['-p', '443', '-o', 'StrictHostKeyChecking=no', '-o', 'ServerAliveInterval=30', `-R0:127.0.0.1:${p}`, 'a.pinggy.io'], { windowsHide: true }),
    urlPattern: /https:\/\/[a-z0-9.-]+\.(?:pinggy\.net|pinggy-free\.link)/i,
  });
  providers.push({
    name: 'serveo',
    spawn: (p) => spawn('ssh', ['-o', 'StrictHostKeyChecking=no', '-o', 'ServerAliveInterval=30', '-R', `80:127.0.0.1:${p}`, 'serveo.net'], { windowsHide: true }),
    urlPattern: /https:\/\/[a-z0-9-]+\.serveousercontent\.com/i,
  });

  let index = 0;
  const tryNext = () => {
    if (index >= providers.length) {
      console.error('\n[ERROR] Could not open a public tunnel. Check the internet connection and try again.\n');
      process.exit(1);
    }
    const provider = providers[index++];
    console.log(`Trying ${provider.name}...`);
    startProvider(provider, port, (url) => { banner(url); openBrowser(url); }, tryNext);
  };
  tryNext();

  process.on('SIGINT', () => { try { activeChild && activeChild.kill() } catch {} process.exit(0); });
})();
