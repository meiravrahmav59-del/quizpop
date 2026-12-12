'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const stateFile = path.join(root, '.runtime', 'launcher.json');
const { getInstanceId } = require('../server/build-info');
const buildId = getInstanceId(root);

function health(port, expectedInstanceId) {
  return new Promise(resolve => {
    const req = http.get({ hostname: '127.0.0.1', port, path: '/api/health', timeout: 900 }, res => {
      let body = '';
      res.on('data', part => body += part);
      res.on('end', () => {
        try { const data = JSON.parse(body); resolve(res.statusCode === 200 && data.service === 'PsychoQuiz' && data.buildId === buildId && data.instanceId === expectedInstanceId); }
        catch { resolve(false); }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });
}

(async () => {
  if (!fs.existsSync(stateFile)) {
    console.log('לא נמצא שרת שנוהל על ידי קובץ ההפעלה החדש. אם השרת רץ בחלון CMD, לחץ Ctrl+C בחלון שלו.');
    return;
  }
  let state;
  try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); }
  catch { console.log('קובץ מצב ההפעלה פגום. לא בוצעה סגירה.'); return; }
  if (path.resolve(state.root || '') !== root || state.buildId !== buildId || !Number.isInteger(state.port) || (state.pid !== null && !Number.isInteger(state.pid))) {
    console.log('קובץ מצב ההפעלה אינו תואם לתיקייה הזו. לא בוצעה סגירה.');
    return;
  }
  let serverStopped = false;
  if (Number.isInteger(state.pid)) {
    if (await health(state.port, state.instanceId)) {
      if (process.platform === 'win32') {
        const result = spawnSync('taskkill', ['/PID', String(state.pid), '/T', '/F'], { stdio: 'inherit', windowsHide: true });
        if (result.status !== 0) { console.log('לא ניתן היה לעצור את תהליך השרת. נסה לסגור אותו דרך מנהל המשימות.'); return; }
      } else {
        try { process.kill(state.pid, 'SIGTERM'); } catch (error) { console.log(`לא ניתן לעצור את תהליך השרת: ${error.message}`); return; }
      }
      serverStopped = true;
    }
  }
  if (!state.tunnelManaged && Number.isInteger(state.ngrokApiPort) && state.ngrokTunnelName) {
    await new Promise(resolve => {
      const request = http.request({ hostname: '127.0.0.1', port: state.ngrokApiPort, path: `/api/tunnels/${encodeURIComponent(state.ngrokTunnelName)}`, method: 'DELETE', timeout: 1200 }, response => { response.resume(); response.on('end', resolve); });
      request.on('timeout', () => request.destroy());
      request.on('error', resolve);
      request.end();
    });
  }
  if (state.tunnelManaged && Number.isInteger(state.tunnelPid)) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(state.tunnelPid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      try { process.kill(state.tunnelPid, 'SIGTERM'); } catch {}
    }
  }
  fs.rmSync(stateFile, { force: true });
  console.log(serverStopped ? 'שרת PsychoQuiz והמנהרה הציבורית נעצרו.' : 'המנהרה הציבורית נעצרה. שרת שכבר רץ באופן עצמאי נשאר פעיל.');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
