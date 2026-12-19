'use strict';
const { spawnSync } = require('node:child_process');
const candidates = [
  process.env.JAVA_HOME && require('node:path').join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'),
  'java',
].filter(Boolean);
for (const executable of candidates) {
  const result = spawnSync(executable, ['-version'], { encoding: 'utf8', windowsHide: true });
  const output = `${result.stderr || ''}\n${result.stdout || ''}`;
  const match = output.match(/version\s+["']?(\d+)/i) || output.match(/openjdk\s+(\d+)/i);
  if (!match) continue;
  const major = Number(match[1]);
  console.log(`זוהתה גרסת Java ${major}.`);
  if (major >= 21) process.exit(0);
  console.error('נדרשת Java 21 ומעלה עבור הגדרות Android בפרויקט הזה.');
  process.exit(2);
}
console.error('Java לא נמצאה. התקן Android Studio או JDK 21 והגדר JAVA_HOME.');
process.exit(1);
