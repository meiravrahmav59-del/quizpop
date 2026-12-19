'use strict';

/**
 * Small, dependency-free helpers for checking the ngrok agent credential.
 * Never return or log the token itself.
 */
function extractAuthtokenValue(configText = '') {
  const text = String(configText || '');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/(?:^|[,{\s])authtoken\s*:\s*(?:"([^"]*)"|'([^']*)'|([^,}\s#]+))/i);
    if (!match) continue;
    const value = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (value && !/^(?:null|~|\{\}|your[_ -]?token|<.*>)$/i.test(value)) return value;
  }
  return '';
}

function hasNgrokAuthtoken(configText = '', envToken = '') {
  if (String(envToken || '').trim()) return true;
  return Boolean(extractAuthtokenValue(configText));
}

function classifyNgrokFailure(logText = '') {
  const text = String(logText || '');
  if (/ERR_NGROK_4018|authentication failed|session is not authenticated|not authenticated/i.test(text)) {
    return {
      code: 'ERR_NGROK_4018',
      message: 'ngrok לא קיבל אסימון התחברות תקף. פתח את SET_NGROK_TOKEN.bat שבתיקיית הפרויקט, הזן את ה-authtoken מחשבון ngrok שלך במחשב בלבד, ואז הפעל שוב את RUN_PUBLIC_SERVER.bat. אל תשלח את האסימון בצ׳אט ואל תפרסם אותו.'
    };
  }
  if (/ERR_NGROK_108|already.*online|session limit/i.test(text)) {
    return {
      code: 'ERR_NGROK_108',
      message: 'ngrok מדווח שכבר קיימת התחברות פעילה שמגיעה למגבלת החשבון. סגור מנהרות ngrok ישנות במחשב ונסה שוב.'
    };
  }
  return null;
}

module.exports = { extractAuthtokenValue, hasNgrokAuthtoken, classifyNgrokFailure };
