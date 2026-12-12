'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

/**
 * Fingerprint the complete web-game source used by the public launcher.
 * A server from an older folder, or an old frontend paired with a current
 * server, must never be mistaken for this build.
 */
function getInstanceId(projectRoot) {
  const root = path.resolve(projectRoot);
  const hash = crypto.createHash('sha256');
  hash.update(root.replace(/\\/g, '/').toLowerCase());

  const files = new Set([
    'package.json',
    'QUIZPOP_START.bat',
    'RUN_PUBLIC_SERVER.bat',
    'server/build-info.js',
    'server/index.js',
    'server/game-utils.js',
    'server/db.js',
    'server/package.json',
    'server/package-lock.json',
    'client/index.html',
    'client/vite.config.js',
    'client/package.json',
    'client/package-lock.json',
    'scripts/launch-public.cjs',
    'scripts/server-discovery.cjs',
  ]);

  const addTree = (relativeRoot, allowedExtensions) => {
    const absoluteRoot = path.join(root, relativeRoot);
    const visit = (directory) => {
      let entries;
      try { entries = fs.readdirSync(directory, { withFileTypes: true }); }
      catch { return; }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (entry.isDirectory() && ['node_modules', '.git', '.runtime', 'coverage', 'dist', 'build'].includes(entry.name.toLowerCase())) continue;
        const absolute = path.join(directory, entry.name);
        const relative = path.relative(root, absolute).replace(/\\/g, '/');
        if (entry.isDirectory()) visit(absolute);
        else if (entry.isFile() && allowedExtensions.has(path.extname(entry.name).toLowerCase())) files.add(relative);
      }
    };
    visit(absoluteRoot);
  };

  addTree('server', new Set(['.js', '.cjs']));
  addTree('client/src', new Set(['.js', '.jsx', '.ts', '.tsx', '.css', '.json']));
  addTree('client/public', new Set(['.js', '.jsx', '.ts', '.tsx', '.css', '.json', '.html', '.svg', '.webmanifest']));

  for (const relative of [...files].sort()) {
    const absolute = path.join(root, relative);
    hash.update(`\0${relative}\0`);
    try { hash.update(fs.readFileSync(absolute)); }
    catch { hash.update('missing'); }
  }
  return hash.digest('hex').slice(0, 16);
}

module.exports = { getInstanceId };
