import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { io } from 'socket.io-client'
import { Capacitor } from '@capacitor/core'
import QRCode from 'qrcode'
import './index.css'
import { makeSavedQuizRecord, upsertSavedQuiz } from './quiz-library.js'
import { makeEvent, EVENT } from './eventDirector'
import EffectLayers from './EffectLayers'
import * as SFX from './soundSystem'
import { pointsForElapsedMs } from './gameScoring'
import { enqueueProcessing, generateVariants, warmupLandmarker, clearAll as clearFaceCache } from './faceFilters'
import DuckBonkReveal from './DuckBonkReveal'
import { parseQuizText, QUIZ_IMPORT_EXAMPLE } from './quizImport'
import { DEFAULT_LIBRARY } from './chanukahQuiz'

const IS_NATIVE_APP = (() => { try { return Capacitor.isNativePlatform() } catch { return false } })()
const DEFAULT_SERVER_URL = import.meta.env.VITE_SERVER_URL || (
  import.meta.env.DEV
    ? `http://${window.location.hostname}:3001`
    : (IS_NATIVE_APP ? '' : window.location.origin)
)
export function getServerUrl() {
  try {
    // A browser page served by the game server always talks to the server that served it.
    if (!IS_NATIVE_APP && /^https?:$/.test(window.location.protocol)) return window.location.origin
    return (localStorage.getItem('pq_server_url') || '').trim() || DEFAULT_SERVER_URL
  } catch { return DEFAULT_SERVER_URL }
}
export function setServerUrl(url) {
  try { localStorage.setItem('pq_server_url', (url || '').trim()) } catch {}
}
const IS_JOIN_LINK = (() => { try { return /^\/join/.test(window.location.pathname) } catch { return false } })()
const JOIN_QUERY = (() => { try { return new URLSearchParams(window.location.search) } catch { return new URLSearchParams() } })()
const EXPECTED_SERVER_INSTANCE_ID = JOIN_QUERY.get('sid') || ''
const PRESET_JOIN_PIN = (JOIN_QUERY.get('pin') || '').replace(/\D/g, '').slice(0, 6)
function getHostToken() {
  try {
    let t = localStorage.getItem('pq_host_token')
    if (!t) { t = 'h' + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('pq_host_token', t) }
    return t
  } catch { return '' }
}
function getUser() {
  try { return JSON.parse(localStorage.getItem('pq_user') || 'null') } catch { return null }
}
let _socket = null
let _socketUrl = null
function getSocket() {
  const url = getServerUrl()
  if (!_socket || _socketUrl !== url) {
    if (_socket) { try { _socket.disconnect() } catch {} }
    // A packaged Android app must not silently connect to the WebView's own localhost.
    // When no host address is configured, create a dormant socket and ask the user to configure it.
    _socket = io(url || 'http://127.0.0.1:3001', {
      autoConnect: Boolean(url),
      reconnection: Boolean(url),
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1800,
      reconnectionDelayMax: 15000,
      randomizationFactor: 0.35,
      timeout: 10000,
      // Start with HTTP polling so the ngrok browser-warning bypass header is
      // actually sent by browsers; Socket.IO upgrades to WebSocket afterwards.
      transports: ['polling', 'websocket'],
      extraHeaders: { 'ngrok-skip-browser-warning': '1' },
    })
    _socketUrl = url
  }
  return _socket
}

export const SHAPES = ['▲', '◆', '●', '■']
const COLORS = ['#ff2d95', '#00a8ff', '#ffb800', '#00c853']
const AVATARS = [
  '🦊','🐶','🐱','🐯','🦁','🐼','🐨','🐸','🐵','🐰','🐻','🐷',
  '🐮','🐔','🐧','🐦','🦆','🦅','🦉','🦄','🐲','🐙','🦋','🐝',
  '🐢','🐬','🐳','🦈','🐊','🦖','🐘','🦒','🦓','🐎','🦔','🐿️',
  '😎','🤩','🥳','🤖','👽','👻','🤠','🥷','🦸','🦹','🧙','🧛',
  '🧟','🧞','🐺','🦝','🐪','🦩','🍕','⚡'
];

const DEFAULT_QUIZ = [
  { text: "כמה ימים יש בשבוע?", timeLimit: 15, points: 1000, options: [
    { text: "7", correct: true }, { text: "5", correct: false }, { text: "10", correct: false }, { text: "12", correct: false },
  ]},
  { text: "איזו חיה אומרת \"מיאו\"?", timeLimit: 15, points: 1000, options: [
    { text: "חתול", correct: true }, { text: "כלב", correct: false }, { text: "פרה", correct: false }, { text: "תרנגול", correct: false },
  ]},
  { text: "איזה צבע יש לבננה?", timeLimit: 15, points: 1000, options: [
    { text: "צהוב", correct: true }, { text: "כחול", correct: false }, { text: "שחור", correct: false }, { text: "סגול", correct: false },
  ]},
  { text: "כמה זה 2 + 2?", timeLimit: 15, points: 1000, options: [
    { text: "4", correct: true }, { text: "3", correct: false }, { text: "5", correct: false }, { text: "22", correct: false },
  ]},
  { text: "מהי עיר הבירה של ישראל?", timeLimit: 15, points: 1000, options: [
    { text: "ירושלים", correct: true }, { text: "תל אביב", correct: false }, { text: "חיפה", correct: false }, { text: "באר שבע", correct: false },
  ]},
  { text: "כמה אצבעות יש ביד אחת?", timeLimit: 15, points: 1000, options: [
    { text: "5", correct: true }, { text: "4", correct: false }, { text: "6", correct: false }, { text: "10", correct: false },
  ]},
  { type: "courtroom", text: "⚖️ מי אחראי לבלגן המסתורי?", timeLimit: 20, points: 0, options: [] },
  { text: "על איזה כוכב לכת אנחנו חיים?", timeLimit: 15, points: 1000, options: [
    { text: "כדור הארץ", correct: true }, { text: "מאדים", correct: false }, { text: "הירח", correct: false }, { text: "צדק", correct: false },
  ]},
  { text: "מה הטעם של לימון?", timeLimit: 15, points: 1000, options: [
    { text: "חמוץ", correct: true }, { text: "מתוק", correct: false }, { text: "מלוח", correct: false }, { text: "חריף", correct: false },
  ]},
  { text: "באיזו עונה בדרך כלל יורד שלג?", timeLimit: 15, points: 1000, options: [
    { text: "חורף", correct: true }, { text: "קיץ", correct: false }, { text: "אביב", correct: false }, { text: "סתיו", correct: false },
  ]},
  { text: "כמה רגליים יש לעכביש?", timeLimit: 15, points: 1000, options: [
    { text: "8", correct: true }, { text: "6", correct: false }, { text: "4", correct: false }, { text: "10", correct: false },
  ]},
  { text: "מה צבע הדם?", timeLimit: 15, points: 1000, options: [
    { text: "אדום", correct: true }, { text: "ירוק", correct: false }, { text: "כחול", correct: false }, { text: "צהוב", correct: false },
  ]},
  { text: "כמה חודשים יש בשנה?", timeLimit: 15, points: 1000, options: [
    { text: "12", correct: true }, { text: "10", correct: false }, { text: "7", correct: false }, { text: "24", correct: false },
  ]},
  { text: "איזו חיה נחשבת \"מלך החיות\"?", timeLimit: 15, points: 1000, options: [
    { text: "אריה", correct: true }, { text: "פיל", correct: false }, { text: "דולפין", correct: false }, { text: "נשר", correct: false },
  ]},
];
// --- WebAudio SFX / Music (layered) ---
function ensureAudio() { SFX.unlockAudio() }
const sfxJoin = () => SFX.sfxJoin()
const sfxCorrect = () => SFX.sfxCorrect()
const sfxWrong = () => SFX.sfxWrong()
const sfxTick = () => SFX.sfxTick()
const sfxTickFinal = () => SFX.sfxTickFinal()
const sfxGo = () => SFX.sfxGo()
const sfxWin = () => SFX.sfxWin()
const sfxCombo = (l) => SFX.sfxCombo(l)
const sfxEvent = (t) => SFX.sfxEvent(t)

function useTimer(startTime, timeLimit, active) {
  const [left, setLeft] = useState(timeLimit)
  useEffect(() => {
    if (!active || !startTime) { setLeft(timeLimit); return }
    const tick = () => {
      const elapsed = (Date.now() - startTime) / 1000
      setLeft(Math.max(0, Math.ceil(timeLimit - elapsed)))
    }
    tick()
    const id = setInterval(tick, 200)
    return () => clearInterval(id)
  }, [startTime, timeLimit, active])
  return left
}

function PsyBg({ intense=false }) {
  return (
    <>
      <div className="psy-bg" style={intense?{filter:'saturate(1.6) brightness(1.1)'}:undefined} />
      <div className="warp" style={intense?{opacity:0.35, animationDuration:'12s'}:undefined} />
      <div className="grain" />
    </>
  )
}

function canvasToCompactJpeg(canvas) {
  for (const quality of [0.76, 0.68, 0.58]) {
    const value = canvas.toDataURL('image/jpeg', quality)
    if (value.length <= 135000) return value
  }
  const small = document.createElement('canvas')
  small.width = 256
  small.height = 256
  const ctx = small.getContext('2d')
  if (!ctx) throw new Error('לא ניתן לדחוס את התמונה')
  ctx.drawImage(canvas, 0, 0, 256, 256)
  return small.toDataURL('image/jpeg', 0.62)
}

async function fileToAvatarDataUrl(file) {
  if (!file) return null
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file)
  })
  const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = data })
  const size = 320
  const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size
  const ctx = canvas.getContext('2d')
  const scale = Math.max(size/img.width, size/img.height)
  const w = img.width*scale, h = img.height*scale
  ctx.drawImage(img, (size-w)/2, (size-h)/2, w, h)
  return canvasToCompactJpeg(canvas)
}

function convertQr(text, size) {
  return QRCode.toDataURL(text, { width: size, margin: 1, color: { dark: '#111111', light: '#ffffff' } }).catch(()=>'')
}

function QrBox({ text, size = 160 }) {
  const [src, setSrc] = useState('')
  useEffect(() => { let alive = true; convertQr(text, size).then(d => { if (alive) setSrc(d) }); return () => { alive = false } }, [text, size])
  return src
    ? <img src={src} alt="QR" style={{ width: size, height: size, borderRadius: 8, background: '#fff', display: 'block' }} />
    : <div style={{ width: size, height: size, background: '#fff', borderRadius: 8 }} />
}


function compactPhotoVariants(variants) {
  if (!variants || typeof variants !== 'object') return null
  const selected = {}
  let bytes = 0
  for (const [key, value] of Object.entries(variants)) {
    if (typeof value !== 'string' || !value.startsWith('data:image/webp;base64,') || value.length > 110000) continue
    if (bytes + value.length > 2_650_000) continue
    selected[key] = value
    bytes += value.length
  }
  return Object.keys(selected).length >= 3 ? selected : null
}

function normalizeQuiz(quiz) {
  return quiz.map(q => ({
    type: q.type === 'courtroom' ? 'courtroom' : 'classic',
    text: q.text || '',
    timeLimit: Math.min(120, Math.max(5, Math.round(Number(q.timeLimit) || 20))),
    points: q.type === 'courtroom' ? 0 : (Number(q.points) || 1000),
    options: q.type === 'courtroom' ? [] : (q.options || []).slice(0,4).map((o,i)=>({ text: o.text || '', correct: !!o.correct, color: COLORS[i%4] }))
  }))
}

function CourtroomScene({ result, isHost = false, onContinue, continuePending = false, reducedMotion = false }) {
  const [animationDone, setAnimationDone] = useState(!!reducedMotion)
  useEffect(() => {
    setAnimationDone(!!reducedMotion || !!result?.noVotes)
    if (reducedMotion || result?.noVotes) return undefined
    const doneTimer = setTimeout(() => setAnimationDone(true), 3200)
    return () => clearTimeout(doneTimer)
  }, [result?.phaseId, result?.targetId, result?.noVotes, reducedMotion])

  const hasTarget = !result?.noVotes && !!result?.targetId
  const hasSourcePhoto = !!result?.photo
  const hasFunnyPhoto = !!result?.funnyPhoto
  const level = Math.max(0, Math.min(5, Math.round(Number(result?.accusationLevel) || 0)))
  const sharePct = Math.round((Number(result?.voteShare) || 0) * 100)
  return (
    <div className="courtroom-screen" dir="rtl">
      <style>{`
        .courtroom-screen{min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:clamp(14px,3vw,32px);background:radial-gradient(circle at 50% 22%,#493078 0,#21103b 58%,#12091f 100%);color:#fff;overflow:hidden;text-align:center;position:relative}
        .courtroom-screen:before,.courtroom-screen:after{content:"";position:absolute;top:0;bottom:0;width:9%;background:linear-gradient(90deg,#a72d70,#50184f);opacity:.75;z-index:0}
        .courtroom-screen:before{left:0}.courtroom-screen:after{right:0}
        .courtroom-title{z-index:1;font-size:clamp(28px,5vw,54px);font-weight:1000;color:#ffe66d;text-shadow:0 5px 0 #6c3d1a,0 0 24px #ffcf5a}
        .courtroom-subtitle{z-index:1;font-size:clamp(16px,2.3vw,24px);font-weight:800;max-width:900px}
        .courtroom-stage{z-index:1;position:relative;width:min(760px,94vw);height:clamp(250px,43vh,410px);display:flex;align-items:center;justify-content:center;border:5px solid rgba(255,222,130,.72);border-radius:28px;background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(0,0,0,.24));box-shadow:0 20px 60px rgba(0,0,0,.35),inset 0 0 40px rgba(255,255,255,.08);overflow:hidden}
        .courtroom-duck-face{width:100%;height:100%;border:0;border-radius:inherit;box-shadow:none;background:transparent}
        .courtroom-verdict{z-index:1;font-size:clamp(19px,3vw,30px);font-weight:1000;color:#fff}
        .courtroom-note{z-index:1;font-size:13px;font-weight:800;color:rgba(255,255,255,.7)}
        .courtroom-continue{z-index:1;border:0;border-radius:14px;padding:14px 30px;font-size:21px;font-weight:1000;color:#26113d;background:linear-gradient(180deg,#fff3a3,#ffc64a);box-shadow:0 5px 0 #a96b1f;cursor:pointer}
        .courtroom-continue:disabled{opacity:.5;cursor:wait}
        @media(max-width:520px){.courtroom-stage{height:clamp(240px,42vh,330px)}}
      `}</style>
      <div className="courtroom-title">⚖️ בית המשפט של QUIZPOP</div>
      <div className="courtroom-subtitle">{result?.noVotes ? 'אף אחד לא קיבל מספיק קולות הפעם' : `הקהל בחר: ${result?.targetName || 'המשתתף הנבחר'} · ${result?.votes || 0} מתוך ${result?.totalVotes || 0} הצבעות (${sharePct}%)`}</div>
      <div className="courtroom-stage">
        {hasTarget && (
          <DuckBonkReveal
            originalPhoto={hasSourcePhoto ? result.photo : null}
            funnyPhoto={hasFunnyPhoto ? result.funnyPhoto : null}
            fallback={result?.targetAvatar || '🙂'}
            animateWithoutPhoto={!hasFunnyPhoto}
            visible
            reducedMotion={reducedMotion}
            variant="cinematic"
            intensity={level || 3}
            alt="הפתעת ברווז מצחיקה"
            className="courtroom-duck-face"
          />
        )}
        {result?.noVotes && <div style={{fontSize:90,zIndex:3,filter:'drop-shadow(0 8px 12px rgba(0,0,0,.3))'}}>🦆</div>}
      </div>
      <div className="courtroom-verdict">{result?.noVotes ? 'התיק נסגר מחוסר ראיות 🦆' : result?.tie ? 'היה תיקו — הברווז הכריע!' : 'פסק הדין נקבע! 🦆'}</div>
      {!result?.noVotes && (
        <div style={{zIndex:1,display:'flex',alignItems:'center',gap:8,fontWeight:900,color:'#ffd977',fontSize:'clamp(13px,1.6vw,17px)'}}>
          <span>רמת ההאשמה:</span>
          <span style={{display:'flex',gap:4}}>
            {[1,2,3,4,5].map(n => (
              <span key={n} style={{width:22,height:12,borderRadius:4,background:n<=level?'linear-gradient(180deg,#ffe066,#ff9b2f)':'rgba(255,255,255,.16)',boxShadow:n<=level?'0 0 10px rgba(255,190,60,.8)':'none',transition:'background .25s ease'}} />
            ))}
          </span>
          {hasFunnyPhoto && <span style={{color:'rgba(255,255,255,.7)',fontWeight:800}}>· העיוות נבחר לפי חומרת ההאשמה</span>}
        </div>
      )}
      <div className="courtroom-note">קטע קומדיה בלבד · ללא פגיעה או שינוי בניקוד</div>
      {isHost
        ? <button className="courtroom-continue" onClick={onContinue} disabled={(!animationDone && !result?.noVotes) || continuePending}>{continuePending ? 'מעבירים לשלב הבא…' : 'המשך לשאלה הבאה ➜'}</button>
        : <div className="courtroom-subtitle">{animationDone || result?.noVotes ? 'מחכים למנחה להמשיך…' : 'רגע… 🦆'}</div>}
    </div>
  )
}

function PhotoConsentRevokeButton({ visible, onRevoke }) {
  if (!visible) return null
  return <button type="button" onClick={onRevoke} style={{position:'fixed',right:10,bottom:10,zIndex:12000,border:'1px solid rgba(255,255,255,.45)',borderRadius:10,padding:'8px 11px',background:'rgba(27,12,48,.92)',color:'#fff',fontSize:12,fontWeight:900,boxShadow:'0 3px 12px rgba(0,0,0,.3)'}}>ביטול שימוש בתמונה</button>
}

const PLAYER_REACTIONS = ['😂', '🔥', '😱', '👏', '🤯', '👑']

function ReactionDock({ onReact, compact = false }) {
  return (
    <div className={`qp-reaction-dock${compact ? ' is-compact' : ''}`} role="group" aria-label="שליחת תגובה למנחה">
      <span>תנו תגובה:</span>
      {PLAYER_REACTIONS.map((emoji) => (
        <button key={emoji} type="button" onClick={() => onReact(emoji)} aria-label={`שליחת תגובה ${emoji}`} title={`שליחת ${emoji}`}>
          {emoji}
        </button>
      ))}
    </div>
  )
}

function LiveReactionWall({ reactions = [] }) {
  if (!reactions.length) return null
  return (
    <div className="qp-live-reaction-wall" aria-live="polite" aria-label="תגובות השחקנים">
      {reactions.slice(-7).map((reaction, index) => (
        <div className="qp-live-reaction" key={reaction.id || `${reaction.playerId}-${reaction.at || index}`} style={{ '--reaction-index': index }}>
          <span>{reaction.emoji}</span>
          <b>{reaction.name || 'שחקן'}</b>
        </div>
      ))}
    </div>
  )
}

function FullscreenButton({ compact = false }) {
  const [active, setActive] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement)
  useEffect(() => {
    const update = () => setActive(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  async function toggle() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {}
  }
  return <button type="button" onClick={toggle} className="kahoot-fullscreen-btn" title={active ? 'יציאה ממסך מלא' : 'מסך מלא'}>{active ? '⤢ יציאה ממסך מלא' : (compact ? '⛶' : '⛶ מסך מלא')}</button>
}


function GlobalQuickSettings() {
  const [open, setOpen] = useState(false)
  const readBool = (key, fallback) => { try { const value = localStorage.getItem(key); return value == null ? fallback : value === 'true' } catch { return fallback } }
  const readNumber = (key, fallback) => { try { const raw = localStorage.getItem(key); const value = Number(raw); return raw != null && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback } catch { return fallback } }
  const [fxOn, setFxOn] = useState(() => readBool('pq_fx_on', true))
  const [musicOn, setMusicOn] = useState(() => readBool('pq_music_on', true))
  const [fxVol, setFxVol] = useState(() => readNumber('pq_fx_vol', .7))
  const [musicVol, setMusicVol] = useState(() => readNumber('pq_music_vol', .35))
  const [reducedMotion, setReducedMotion] = useState(() => readBool('pq_reduced_motion', false))
  const [sounds, setSounds] = useState(() => SFX.getSoundPresets())
  const options = SFX.getSoundPresetOptions()
  const soundRows = [
    ['join','הצטרפות שחקן'], ['start','תחילת המשחק'], ['countdown','ספירה לאחור'],
    ['answer','בחירת תשובה'], ['correct','תשובה נכונה'], ['wrong','תשובה שגויה'],
    ['reveal','חשיפת תוצאות'], ['leaderboard','טבלת מובילים'], ['podium','פודיום וניצחון'],
    ['fastest','תשובה מהירה'], ['courtroom','בית משפט'], ['combo','רצף / קומבו'], ['event','אפקטים מיוחדים'],
  ]
  useEffect(() => {
    SFX.setFxEnabled(fxOn); SFX.setMusicEnabled(musicOn)
    SFX.setFxVolume(fxVol); SFX.setMusicVolume(musicVol)
    try {
      localStorage.setItem('pq_fx_on', String(fxOn)); localStorage.setItem('pq_music_on', String(musicOn))
      localStorage.setItem('pq_fx_vol', String(fxVol)); localStorage.setItem('pq_music_vol', String(musicVol))
      localStorage.setItem('pq_reduced_motion', String(reducedMotion))
    } catch {}
    window.dispatchEvent(new CustomEvent('quizpop:audio-settings', { detail: { fxOn, musicOn, fxVol, musicVol, reducedMotion } }))
  }, [fxOn, musicOn, fxVol, musicVol, reducedMotion])
  useEffect(() => {
    const syncExternalControls = (event) => {
      const value = event?.detail || {}
      if (typeof value.fxOn === 'boolean') setFxOn(value.fxOn)
      if (typeof value.musicOn === 'boolean') setMusicOn(value.musicOn)
      if (Number.isFinite(value.fxVol)) setFxVol(Math.max(0, Math.min(1, value.fxVol)))
      if (Number.isFinite(value.musicVol)) setMusicVol(Math.max(0, Math.min(1, value.musicVol)))
      if (typeof value.reducedMotion === 'boolean') setReducedMotion(value.reducedMotion)
    }
    window.addEventListener('quizpop:audio-settings', syncExternalControls)
    return () => window.removeEventListener('quizpop:audio-settings', syncExternalControls)
  }, [])
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const changeSound = (key, value) => {
    SFX.setSoundPreset(key, value)
    setSounds(current => ({ ...current, [key]: value }))
  }
  return <>
    <button type="button" className="qp-global-gear" aria-label="פתח הגדרות מהירות" title="הגדרות מהירות" onClick={() => setOpen(value => !value)}>
      <span aria-hidden="true">⚙</span>
    </button>
    {open && <div className="qp-quick-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false) }}>
      <section className="qp-quick-panel" role="dialog" aria-modal="true" aria-label="הגדרות מהירות של QUIZPOP">
        <header className="qp-quick-head">
          <div><span className="qp-quick-kicker">CONTROL ROOM</span><h2>הגדרות מופע</h2><p>הצלילים, העוצמות והאפקטים שלך — בכל מסך.</p></div>
          <button type="button" className="qp-quick-close" onClick={() => setOpen(false)} aria-label="סגור">×</button>
        </header>
        <div className="qp-quick-section-title">עוצמת המופע</div>
        <div className="qp-quick-toggle-row"><label><input type="checkbox" checked={fxOn} onChange={event => setFxOn(event.target.checked)} /> אפקטים קוליים</label><span>{fxOn ? 'פעיל' : 'כבוי'}</span></div>
        <label className="qp-quick-range"><span>עוצמת אפקטים</span><b>{Math.round(fxVol*100)}%</b><input type="range" min="0" max="1" step=".05" value={fxVol} onChange={event => setFxVol(Number(event.target.value))} /></label>
        <div className="qp-quick-toggle-row"><label><input type="checkbox" checked={musicOn} onChange={event => setMusicOn(event.target.checked)} /> מוזיקת רקע</label><span>{musicOn ? 'פעילה' : 'כבויה'}</span></div>
        <label className="qp-quick-range"><span>עוצמת מוזיקה</span><b>{Math.round(musicVol*100)}%</b><input type="range" min="0" max="1" step=".05" value={musicVol} onChange={event => setMusicVol(Number(event.target.value))} /></label>
        <div className="qp-quick-divider" />
        <div className="qp-quick-section-title">צליל אישי לכל אירוע</div>
        <p className="qp-quick-hint">בחר צליל נפרד לכל רגע במשחק ולחץ על ▶ כדי לשמוע אותו.</p>
        <div className="qp-quick-sounds">{soundRows.map(([key, label]) => <div className="qp-quick-sound-row" key={key}>
          <label htmlFor={`qp-sound-${key}`}>{label}</label>
          <select id={`qp-sound-${key}`} value={sounds[key] || 'original'} onChange={event => changeSound(key, event.target.value)}>{Object.entries(options).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
          <button type="button" className="qp-quick-preview" title={`השמע ${label}`} onClick={() => SFX.previewSound(key, sounds[key] || 'original')}>▶</button>
        </div>)}</div>
        <div className="qp-quick-divider" />
        <label className="qp-quick-motion"><input type="checkbox" checked={reducedMotion} onChange={event => setReducedMotion(event.target.checked)} /> הפחתת תנועה ואנימציות</label>
        <footer className="qp-quick-footer"><span>נשמר אוטומטית במכשיר הזה</span><button type="button" onClick={() => setOpen(false)}>סיום</button></footer>
      </section>
    </div>}
  </>
}

export default function App() {
  const socket = getSocket()
  const [screen, setScreen] = useState(() => {
    try {
      if (IS_JOIN_LINK) return 'player_join'
      return IS_NATIVE_APP && !getServerUrl() ? 'server_setup' : 'home'
    } catch { return 'home' }
  })
  const [role, setRole] = useState(IS_JOIN_LINK ? 'player' : null)
  const [error, setError] = useState('')
  const [serverAddress, setServerAddress] = useState(() => { try { return localStorage.getItem('pq_server_url') || '' } catch { return '' } })
  const [connectionStatus, setConnectionStatus] = useState(() => getServerUrl() ? 'connecting' : 'not_configured')
  const lastServerErrorRef = useRef({ message: '', at: 0 })
  const [pin, setPin] = useState(PRESET_JOIN_PIN)
  const [name, setName] = useState('')
  const [avatarPhoto, setAvatarPhoto] = useState(null)
  const [photoConsent, setPhotoConsent] = useState(false)
  const [preparedVariants, setPreparedVariants] = useState(null)
  const [cameraOn, setCameraOn] = useState(false)
  const videoRef = useRef(null)
  const camStreamRef = useRef(null)
  const [joinStep, setJoinStep] = useState('code')
  const [checkingPin, setCheckingPin] = useState(false)
  const [homeTab, setHomeTab] = useState('home')
  const [searchQ, setSearchQ] = useState('')
  const [profileName, setProfileName] = useState(() => { try { return localStorage.getItem('pq_profile_name') || '' } catch { return '' } })
  const [myQuizzes, setMyQuizzes] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('pq_my_quizzes') || '[]')
      const list = Array.isArray(stored) ? stored : []
      const ids = new Set(list.map((item) => item && item.id))
      return [...list, ...DEFAULT_LIBRARY.filter((item) => !ids.has(item.id))]
    } catch { return DEFAULT_LIBRARY }
  })
  const [editingLibraryId, setEditingLibraryId] = useState(null)
  const [saveNotice, setSaveNotice] = useState('')
  const [editingQuizId, setEditingQuizId] = useState(null)
  const [history, setHistory] = useState(() => { try { return JSON.parse(localStorage.getItem('pq_history')||'[]') } catch { return [] } })
  const [createMeta, setCreateMeta] = useState({ name: '', description: '', category: 'ידע כללי', isPublic: false })
  useEffect(() => { try { localStorage.setItem('pq_my_quizzes', JSON.stringify(myQuizzes)) } catch {} }, [myQuizzes])
  const [podiumStage, setPodiumStage] = useState(3)
  const [podiumIntroCount, setPodiumIntroCount] = useState(null)
  const [bonusOffer, setBonusOffer] = useState(null)
  const [x2Active, setX2Active] = useState(false)
  const [serverClockOffset, setServerClockOffset] = useState(0)
  const [copied, setCopied] = useState(false)
  const [publicUrl, setPublicUrl] = useState('')
  const [serverInstanceId, setServerInstanceId] = useState('')
  const [avatarEmoji, setAvatarEmoji] = useState('🦊')
  const [playerId, setPlayerId] = useState('')
  const [quizTitle, setQuizTitle] = useState('החידון הפסיכדלי שלי')
  const [quiz, setQuiz] = useState(DEFAULT_QUIZ.map(q=>({ ...q, options: q.options.map(o=>({...o})) })))
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [importMode, setImportMode] = useState('append')
  const [importParsed, setImportParsed] = useState(() => ({ title: '', questions: [], warnings: [], skipped: 0 }))
  const [gameMode, setGameMode] = useState('classic')
  const [fastMode, setFastMode] = useState(false)
  const [lateJoin, setLateJoin] = useState(false)
  const [autoCourtroom, setAutoCourtroom] = useState(() => { try { return localStorage.getItem('pq_auto_courtroom') !== 'false' } catch { return true } })
  const [randomize, setRandomize] = useState(() => { try { return localStorage.getItem('pq_randomize_questions') === 'true' } catch { return false } })
  const [randomizeAnswers, setRandomizeAnswers] = useState(() => { try { return localStorage.getItem('pq_randomize_answers') === 'true' } catch { return false } })
  const [showQuestionsOnDevices, setShowQuestionsOnDevices] = useState(() => { try { return localStorage.getItem('pq_show_questions_on_devices') !== 'false' } catch { return true } })
  const [myFinalFace, setMyFinalFace] = useState(null)
  const [photoProcessing, setPhotoProcessing] = useState(false)
  const [faceEffectAccepted, setFaceEffectAccepted] = useState(null)
  const [teamCount, setTeamCount] = useState(2)
  const [players, setPlayers] = useState([])
  const [question, setQuestion] = useState(null)
  const [playerQuestion, setPlayerQuestion] = useState(null)
  const [answerCount, setAnswerCount] = useState({count:0,total:0})
  const [reveal, setReveal] = useState(null)
  const [revealStatsVisible, setRevealStatsVisible] = useState(false)
  const [courtroomResult, setCourtroomResult] = useState(null)
  const [courtVoteSubmitted, setCourtVoteSubmitted] = useState(false)
  const [courtVotedForName, setCourtVotedForName] = useState('')
  const [myResult, setMyResult] = useState(null)
  const [leaderboard, setLeaderboard] = useState([])
  const [leaderboardMeta, setLeaderboardMeta] = useState({ question: null, total: null, fastest: null, roundStartQuestion: null, roundEndQuestion: null, phaseId: 0 })
  const [leaderboardBefore, setLeaderboardBefore] = useState({})
  const [podium, setPodium] = useState([])
  const [teams, setTeams] = useState([])
  const [botBusy, setBotBusy] = useState(false)
  const [autoDemo, setAutoDemo] = useState(false)
  const [answered, setAnswered] = useState(false)
  const [picked, setPicked] = useState(null)
  const lastTick = useRef(99)
  const [eventQueue, setEventQueue] = useState([])
  const activeEvent = eventQueue[0] || null
  const comboCueKeysRef = useRef(new Set())
  const compactComboEvent = !!activeEvent && /COMBO|LEGENDARY|DOMINANCE/.test(String(activeEvent.type || '').toUpperCase())

  // One event -> one sound source. The old path played a combo SFX, an event
  // SFX and a looping event track together; that made the mix harsh and busy.
  useEffect(() => {
    if (!activeEvent) return
    try {
      const t = String(activeEvent.type || '').toUpperCase()
      if (t.includes('COMBO') || t.includes('LEGENDARY') || t.includes('DOMINANCE')) SFX.sfxCombo(activeEvent.streak || 6)
      else if (t === 'FASTEST') SFX.sfxEvent('SPEED')
      else if (t.includes('FINAL')) SFX.sfxEvent('FINAL')
      else SFX.sfxEvent(t)
    } catch {}
  }, [activeEvent?.id])
  const [debugMode, setDebugMode] = useState(false)
  const answerSentAtRef = useRef(null)
  const answerLockRef = useRef(false)
  const phaseIdRef = useRef(0)
  const hostAdvancePendingRef = useRef(false)
  const hostAdvanceActionRef = useRef(null)
  const [hostAdvancePending, setHostAdvancePending] = useState(false)
  const liveStateRef = useRef({})
  liveStateRef.current = { pin, screen, role }
  const myStatsRef = useRef({ answered: 0, correct: 0, totalMs: 0, bestStreak: 0 })
  const questionStartRef = useRef(null)
  const playerQuestionRef = useRef(null)
  const hostQuestionRef = useRef(null)
  const [fxOn, setFxOn] = useState(() => { try { return localStorage.getItem('pq_fx_on') !== 'false' } catch { return true } })
  const [musicOn, setMusicOn] = useState(() => { try { return localStorage.getItem('pq_music_on') !== 'false' } catch { return true } })
  const [fxVol, setFxVol] = useState(() => { try { const n = Number(localStorage.getItem('pq_fx_vol')); return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.7 } catch { return 0.7 } })
  const [musicVol, setMusicVol] = useState(() => { try { const n = Number(localStorage.getItem('pq_music_vol')); return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.35 } catch { return 0.35 } })
  const [reducedMotion, setReducedMotion] = useState(() => { try { return localStorage.getItem('pq_reduced_motion') === 'true' } catch { return false } })

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('quizpop:audio-settings', { detail: { fxOn, musicOn, fxVol, musicVol, reducedMotion } }))
  }, [fxOn, musicOn, fxVol, musicVol, reducedMotion])
  useEffect(() => {
    const syncQuickSettings = (event) => {
      const value = event?.detail || {}
      if (typeof value.fxOn === 'boolean') setFxOn(value.fxOn)
      if (typeof value.musicOn === 'boolean') setMusicOn(value.musicOn)
      if (Number.isFinite(value.fxVol)) setFxVol(Math.max(0, Math.min(1, value.fxVol)))
      if (Number.isFinite(value.musicVol)) setMusicVol(Math.max(0, Math.min(1, value.musicVol)))
      if (typeof value.reducedMotion === 'boolean') setReducedMotion(value.reducedMotion)
    }
    window.addEventListener('quizpop:audio-settings', syncQuickSettings)
    return () => window.removeEventListener('quizpop:audio-settings', syncQuickSettings)
  }, [])
  useEffect(() => {
    const host = document.createElement('div')
    host.id = 'quizpop-global-quick-settings'
    document.body.appendChild(host)
    const quickRoot = createRoot(host)
    quickRoot.render(<GlobalQuickSettings />)
    return () => { quickRoot.unmount(); host.remove() }
  }, [])
  const [questionIntro, setQuestionIntro] = useState(null)
  const [leaderboardStep, setLeaderboardStep] = useState(0)
  const [fastestOverlay, setFastestOverlay] = useState(null)
  const [liveReactions, setLiveReactions] = useState([])

  // A single controlled transition system gives every screen change the same
  // broadcast-style arrival. It never delays game timers or socket events.
  useEffect(() => {
    const root = document.querySelector('.app')
    if (!root) return undefined
    root.classList.remove('qp-screen-enter')
    void root.offsetWidth
    root.classList.add('qp-screen-enter')
    const timer = window.setTimeout(() => root.classList.remove('qp-screen-enter'), 560)
    return () => window.clearTimeout(timer)
  }, [screen])

  useEffect(() => {
    document.documentElement.dataset.qpMotion = reducedMotion ? 'reduced' : 'full'
  }, [reducedMotion])

  useEffect(() => {
    if (!questionIntro) return
    const ms = Math.max(0, (questionIntro.until || 0) - Date.now())
    const t = setTimeout(() => setQuestionIntro(null), ms)
    return () => clearTimeout(t)
  }, [questionIntro?.until, questionIntro?.index])

  useEffect(() => {
    if (screen !== 'host_leaderboard' && screen !== 'player_leaderboard') { setLeaderboardStep(0); return }
    setLeaderboardStep(0)
    // Let the fastest-player bumper breathe first, then open both curtains,
    // then reveal each of the five places one by one with a score count-up.
    const intro = fastestOverlay?.name ? 1550 : 450
    const timers = [
      setTimeout(() => { setLeaderboardStep(1); try { SFX.sfxLeaderboard() } catch {} }, intro),
      setTimeout(() => setLeaderboardStep(2), intro + 1050),
      setTimeout(() => setLeaderboardStep(3), intro + 1700),
      setTimeout(() => setLeaderboardStep(4), intro + 2350),
      setTimeout(() => setLeaderboardStep(5), intro + 3000),
      setTimeout(() => setLeaderboardStep(6), intro + 3650),
      setTimeout(() => setLeaderboardStep(7), intro + 5100),
    ]
    return () => timers.forEach(clearTimeout)
  }, [screen, leaderboardMeta.phaseId, fastestOverlay?.name])

  useEffect(() => {
    if (!liveReactions.length) return undefined
    const timer = setInterval(() => {
      const now = Date.now()
      setLiveReactions((current) => current.filter((reaction) => reaction.expiresAt > now))
    }, 250)
    return () => clearInterval(timer)
  }, [liveReactions.length > 0])

  // The leaderboard loop is the sole audio cue for this screen; avoid stacking a second sting.

  useEffect(() => {
    if (screen !== 'host_reveal') { setRevealStatsVisible(false); return }
    setRevealStatsVisible(false)
    const timer = setTimeout(() => { setRevealStatsVisible(true); const hasCombo = Object.values(reveal?.playerResults || {}).some(result => result?.unlockedX2); if (!hasCombo) { try { SFX.sfxReveal() } catch {} } }, 1450)
    return () => clearTimeout(timer)
  }, [screen, reveal?.phaseId])

  function enqueueEvent(event, { replace = false } = {}) {
    if (!event) return
    const normalized = { durationMs: 3000, ...event, id: event.id || `${event.type || 'event'}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` }
    setEventQueue((current) => {
      if (replace) return [normalized]
      if (current.some(item => item.id === normalized.id)) return current
      if (!current.length) return [normalized]
      const [playing, ...pending] = current
      const queued = [...pending, normalized].sort((a, b) => (b.priority || 1) - (a.priority || 1))
      return [playing, ...queued].slice(0, 8)
    })
  }

  useEffect(() => {
    if (!activeEvent) return
    const eventId = activeEvent.id
    const timer = setTimeout(() => {
      setEventQueue(current => current[0]?.id === eventId ? current.slice(1) : current.filter(item => item.id !== eventId))
    }, Math.max(1200, Math.min(6000, Number(activeEvent.durationMs) || 3000)))
    return () => clearTimeout(timer)
  }, [activeEvent?.id])

  useEffect(() => {
    const onConnect = () => {
      setConnectionStatus('connected')
      // Reclaim a room that was left open when the host tab reloaded or the network blinked.
      try {
        const savedPin = localStorage.getItem('pq_host_pin')
        const st = liveStateRef.current || {}
        if (savedPin && !st.pin && st.role !== 'player') socket.emit('host_rejoin', { pin: savedPin, hostToken: getHostToken() })
      } catch {}
    }
    const onDisconnect = () => setConnectionStatus('disconnected')
    // Socket.IO can retry in the background; update one status indicator instead of
    // spamming a new visible error on every retry.
    const onConnectError = () => {
      setConnectionStatus('error')
      try {
        const stored = localStorage.getItem('pq_server_url')
        if (IS_NATIVE_APP && stored && DEFAULT_SERVER_URL && stored !== DEFAULT_SERVER_URL && !window.__pqAutoReset) {
          window.__pqAutoReset = true
          localStorage.removeItem('pq_server_url')
          setTimeout(() => { try { window.location.reload() } catch {} }, 500)
        }
      } catch {}
    }
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onConnectError)
    if (socket.connected) onConnect()
    else if (!getServerUrl()) setConnectionStatus('not_configured')
    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onConnectError)
    }
  }, [socket])

  useEffect(() => {
    const onError = (p) => {
      const message = p?.message || 'שגיאה'
      const now = Date.now()
      const previous = lastServerErrorRef.current
      if (previous.message === message && now - previous.at < 1800) return
      lastServerErrorRef.current = { message, at: now }
      setError(message)
    }
    const onCreated = (p) => { setPin(p.pin); setQuizTitle(p.quizTitle); if (p.serverInstanceId) setServerInstanceId(p.serverInstanceId); setScreen('host_lobby'); setError(''); try { localStorage.setItem('pq_host_pin', p.pin) } catch {}; SFX.sfxJoin() }
    const onHostRejoined = (p) => {
      setPin(p.pin); setQuizTitle(p.quizTitle); if (p.serverInstanceId) setServerInstanceId(p.serverInstanceId); setRole('host'); setError(''); phaseIdRef.current = Number(p.phaseId) || 0; hostAdvancePendingRef.current = false; setHostAdvancePending(false); hostAdvanceActionRef.current = null
      const scr = p.status === 'question' ? (hostQuestionRef.current?.type === 'courtroom' ? 'host_courtroom_vote' : 'host_question') : p.status === 'courtroom_reveal' ? 'host_courtroom' : p.status === 'reveal' ? 'host_reveal' : p.status === 'leaderboard' ? 'host_leaderboard' : 'host_lobby'
      setScreen(scr)
    }
    const onLobby = (p) => { setPlayers(p.players || []); if (p.quizTitle) setQuizTitle(p.quizTitle); }
    const onPlayerJoined = (p) => { 
      setPin(p.pin); setPlayerId(p.playerId); setFaceEffectAccepted(p.faceEffectReady === true); setScreen(p.reconnect ? 'player_wait' : 'player_lobby'); setError(''); sfxJoin();
      if (!p.reconnect) myStatsRef.current = { answered: 0, correct: 0, totalMs: 0, bestStreak: 0 };
      if (p.playerToken) localStorage.setItem('pq_player_token_' + p.pin, p.playerToken);
    }
    const onQShow = (p) => { phaseIdRef.current = Number(p.phaseId) || 0; hostAdvancePendingRef.current = false; setHostAdvancePending(false); setQuestion(p); hostQuestionRef.current = p; setReveal(null); setCourtroomResult(null); setAnswerCount({count:0,total:p.playersCount||0}); setScreen(p.type === 'courtroom' ? 'host_courtroom_vote' : 'host_question'); setError(''); hostAdvanceActionRef.current = null; lastTick.current=99 }
    const onQShowPlayer = (p) => { answerLockRef.current = false; phaseIdRef.current = Number(p.phaseId) || phaseIdRef.current; setPlayerQuestion(p); playerQuestionRef.current = p; if (Number.isFinite(Number(p.serverTime))) setServerClockOffset(Number(p.serverTime) - Date.now()); setAnswered(false); setPicked(null); setMyResult(null); setCourtVoteSubmitted(false); setCourtVotedForName(''); setScreen(p.type === 'courtroom' ? 'player_courtroom_vote' : 'player_question'); lastTick.current=99; questionStartRef.current = p.startTime || Date.now(); answerSentAtRef.current = null; setX2Active(!!p.x2Active) }
    // The server sends this after question_show_player when a reconnecting
    // player has already answered. Keep the UI locked just like the original session.
    const onAnswerLocked = (p) => { answerLockRef.current = true; setAnswered(true); setPicked(Number.isInteger(p?.choice) ? p.choice : null); setScreen('player_wait'); answerSentAtRef.current = null }
    const onCourtVoteLocked = (p) => { setCourtVoteSubmitted(true); setCourtVotedForName(p?.targetName || ''); setScreen('player_wait') }
    const onAnswerCount = (p) => setAnswerCount(p)
    const onReveal = (p) => {
      phaseIdRef.current = Number(p.phaseId ?? p.question?.phaseId) || phaseIdRef.current;
      hostAdvancePendingRef.current = false; setHostAdvancePending(false); hostAdvanceActionRef.current = null;
      setReveal(p); setPlayers(p.players || []); setScreen('host_reveal');
      const comboUnlocked = Object.values(p.playerResults || {}).some(result => result?.unlockedX2);
      if (!comboUnlocked) setEventQueue([])
    }
    const onCourtVoteCount = (p) => setAnswerCount({ count: Number(p?.count) || 0, total: Number(p?.total) || 0 })
    const onCourtroomShow = (p) => {
      phaseIdRef.current = Number(p.phaseId) || phaseIdRef.current
      hostAdvancePendingRef.current = false; setHostAdvancePending(false); hostAdvanceActionRef.current = null
      setCourtroomResult(p)
      setScreen(role === 'host' ? 'host_courtroom' : 'player_courtroom')
      if (p?.noVotes) { try { SFX.sfxEvent('courtroom') } catch {} }
    }
    const onAnswerResult = (p) => {
      answerLockRef.current = true;
      setMyResult(p); setScreen('player_result');
      // The sixth-correct milestone has its own fanfare; do not stack the
      // ordinary correct-answer chirp on the same beat.
      if (p.correct && !p.unlockedX2) sfxCorrect(); else if (!p.correct) sfxWrong();
      try {
        const st = myStatsRef.current;
        st.answered += 1;
        if (p.correct) st.correct += 1;
        if (answerSentAtRef.current && questionStartRef.current) st.totalMs += Math.max(0, answerSentAtRef.current - questionStartRef.current);
        st.bestStreak = Math.max(st.bestStreak, p.streak || 0);
      } catch {}
    }
    const onLeaderboard = (p) => {
      setEventQueue([]); // clear any queued celebration before the leaderboard cue
      phaseIdRef.current = Number(p.phaseId) || phaseIdRef.current;
      setCourtroomResult(null);
      hostAdvancePendingRef.current = false; setHostAdvancePending(false); hostAdvanceActionRef.current = null;
      setLeaderboard(p.players || []);
      setLeaderboardMeta({
        question: Number.isFinite(p.index) ? p.index + 1 : null,
        total: Number.isFinite(p.total) ? p.total : null,
        fastest: p.fastest || null,
        roundStartQuestion: Number.isFinite(p.roundStartQuestion) ? p.roundStartQuestion : null,
        roundEndQuestion: Number.isFinite(p.roundEndQuestion) ? p.roundEndQuestion : (Number.isFinite(p.index) ? p.index + 1 : null),
        phaseId: Number(p.phaseId) || 0,
      });
      setTeams(p.teams || []);
      setLeaderboardBefore(p.beforeScores || {});
      setLeaderboardStep(0);
      setFastestOverlay(p.fastest && p.fastest.name ? { ...p.fastest } : null);
      setScreen(role === 'host' ? 'host_leaderboard' : 'player_leaderboard');
    }
    const onPodium = (p) => {
      setCourtroomResult(null);
      hostAdvancePendingRef.current = false; setHostAdvancePending(false); hostAdvanceActionRef.current = null;
      setEventQueue([]); setBonusOffer(null); setPodium(p.players || []); setTeams(p.teams || []); setPodiumStage(0); setPodiumIntroCount(3); setScreen(role === 'host' ? 'host_podium' : 'player_podium');
      try { localStorage.removeItem('pq_host_pin') } catch {}
      try {
        const prev = JSON.parse(localStorage.getItem('pq_history')||'[]')
        const h = [{ date: Date.now(), title: p.quizTitle || 'משחק', count: (p.players||[]).length, top: (p.players||[]).slice(0,3).map(x=>({name:x.name,score:x.score})) }, ...prev].slice(0,20)
        localStorage.setItem('pq_history', JSON.stringify(h)); setHistory(h)
      } catch {}
    }
    const onHostLeft = () => { setError('המנחה יצא מהמשחק.'); setScreen('home'); setRole(null); try { localStorage.removeItem('pq_host_pin') } catch {} }
    const onPlayerReaction = (p) => {
      if (!p?.emoji || role !== 'host') return
      setLiveReactions((current) => [...current, { ...p, expiresAt: Date.now() + 3400 }].slice(-10))
    }

    socket.on('error_msg', onError)
    socket.on('host_created', onCreated)
    socket.on('host_rejoined', onHostRejoined)
    socket.on('host_rejoin_failed', () => { try { localStorage.removeItem('pq_host_pin') } catch {} })
    socket.on('lobby_update', onLobby)
    socket.on('player_joined', onPlayerJoined)
    socket.on('question_show', onQShow)
    socket.on('question_show_player', onQShowPlayer)
    socket.on('answer_locked', onAnswerLocked)
    socket.on('court_vote_locked', onCourtVoteLocked)
    socket.on('answer_count', onAnswerCount)
    socket.on('question_reveal', onReveal)
    socket.on('court_vote_count', onCourtVoteCount)
    socket.on('courtroom_show', onCourtroomShow)
    socket.on('answer_result', onAnswerResult)
    socket.on('leaderboard_show', onLeaderboard)
    socket.on('podium_show', onPodium)
    socket.on('host_left', onHostLeft)
    socket.on('player_reaction', onPlayerReaction)
    const onBonusAvailable = (p) => { setX2Active(true) }
    const onBonusState = (p) => {
      setBonusOffer(null); setX2Active(!!p?.x2Active)
      
    }
    const onPlayerFinalFace = (p) => { if (p?.photo) setMyFinalFace(p) }
    const onFinalPhase = (p) => {
      const left = Number(p?.questionsLeft)
      // The final-five tension is carried by the dedicated five-second music
      // bed. Keep only one visual announcement for the actual last question.
      if (left !== 1) return
      enqueueEvent({ type: 'FINAL_QUESTION', priority: 95, durationMs: 1900, id: `final-${p?.questionNumber || Date.now()}` }, { replace: false })
    }
    const onComboMilestone = (p) => {
      const streak = Number(p?.streak || 0)
      if (streak < 6) return
      const questionNo = Number(p?.questionNumber || 0)
      const cueKey = `${questionNo}:${streak}`
      if (comboCueKeysRef.current.has(cueKey)) return
      comboCueKeysRef.current.add(cueKey)
      if (comboCueKeysRef.current.size > 48) comboCueKeysRef.current = new Set([...comboCueKeysRef.current].slice(-24))
      const type = streak >= 10 ? 'LEGENDARY' : streak >= 8 ? 'COMBO_8' : 'COMBO_6'
      enqueueEvent({ type, priority: 96, durationMs: 2300, id: `combo-${questionNo}-${streak}`, name: p?.name || 'שחקן', streak, points: p?.points || 0, title: streak >= 10 ? 'קומבו אגדי!' : 'קומבו מטורף!', subtitle: `${p?.name || 'שחקן'} הגיע ל-${streak} תשובות נכונות ברצף!` }, { replace: false })
    }
    socket.on('bonus_available', onBonusAvailable)
    socket.on('bonus_state', onBonusState)
    socket.on('player_final_face', onPlayerFinalFace)
    socket.on('final_phase', onFinalPhase)
    socket.on('combo_milestone', onComboMilestone)
    return () => {
      socket.off('error_msg', onError); socket.off('host_created', onCreated); socket.off('lobby_update', onLobby)
      socket.off('player_joined', onPlayerJoined); socket.off('question_show', onQShow); socket.off('question_show_player', onQShowPlayer); socket.off('answer_locked', onAnswerLocked); socket.off('court_vote_locked', onCourtVoteLocked)
      socket.off('answer_count', onAnswerCount); socket.off('question_reveal', onReveal); socket.off('court_vote_count', onCourtVoteCount); socket.off('courtroom_show', onCourtroomShow); socket.off('answer_result', onAnswerResult)
      socket.off('leaderboard_show', onLeaderboard); socket.off('podium_show', onPodium); socket.off('host_left', onHostLeft); socket.off('player_reaction', onPlayerReaction); socket.off('bonus_available', onBonusAvailable); socket.off('bonus_state', onBonusState); socket.off('player_final_face', onPlayerFinalFace); socket.off('final_phase', onFinalPhase); socket.off('combo_milestone', onComboMilestone)
    }
  }, [role])

  const hostTimeLeft = useTimer(question?.startTime, question?.timeLimit || 20, screen === 'host_question' || screen === 'host_courtroom_vote')
  const playerClockStartTime = playerQuestion?.startTime ? Number(playerQuestion.startTime) - serverClockOffset : playerQuestion?.startTime
  const playerTimeLeft = useTimer(playerClockStartTime, playerQuestion?.timeLimit || 20, screen === 'player_question' || screen === 'player_courtroom_vote')
  const playerMaxPoints = Math.max(0, Number(playerQuestion?.points) || 1000)
  const playerLimitSeconds = Math.max(1, Number(playerQuestion?.timeLimit) || 20)
  const playerElapsedMs = playerQuestion?.startTime ? Math.max(0, Date.now() + serverClockOffset - Number(playerQuestion.startTime)) : 0
  const playerLivePoints = pointsForElapsedMs(playerMaxPoints, playerLimitSeconds, playerElapsedMs, x2Active ? 2 : 1)

  useEffect(() => {
    const t = (screen === 'host_question' || screen === 'host_courtroom_vote') ? hostTimeLeft : (screen === 'player_question' || screen === 'player_courtroom_vote') ? playerTimeLeft : null
    if (t === null || t <= 0) return
    if (t <= 3 && t !== lastTick.current) {
      lastTick.current = t
      if (t <= 2) sfxTickFinal(); else sfxTick()
    }
  }, [hostTimeLeft, playerTimeLeft, screen])

  function goHome() { SFX.stopMusic(); stopCamera(); clearFaceCache(); setAutoDemo(false); setAvatarPhoto(null); setPhotoConsent(false); setPhotoProcessing(false); setPreparedVariants(null); setFaceEffectAccepted(null); setMyFinalFace(null); setBonusOffer(null); setX2Active(false); setEventQueue([]); setPodiumStage(0); setPodiumIntroCount(null); setScreen('home'); setRole(null); setError(''); setPin(''); setReveal(null); setQuestion(null); setPlayerQuestion(null); }
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'd' && (e.ctrlKey || e.metaKey)) { setDebugMode(v=>!v); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [])
  // Warm the face model while the player is still typing their name. This is
  // the difference between a 6-second failure and a ready effect on submit.
  useEffect(() => {
    if (screen === 'player_join') warmupLandmarker()
  }, [screen])
  // Optional end-game photo surprise is prepared silently in the background.
  // It never blocks joining, and the effect preview/progress is deliberately hidden.
  useEffect(() => {
    if (!photoConsent || !avatarPhoto) {
      setPreparedVariants(null)
      return
    }
    let alive = true
    setPreparedVariants(null)
    const draftKey = `draft-${pin || 'game'}-${Date.now()}`
    enqueueProcessing(draftKey, avatarPhoto, (_key, variants) => {
      if (!alive) return
      setPreparedVariants(variants || null)
    })
    return () => { alive = false }
  }, [avatarPhoto, photoConsent, pin])

  // Upload the completed pack only after the player has joined. This keeps the
  // lobby responsive even on older phones; the image remains local while it is
  // being prepared. If preparation finishes first, this effect sends it on join.
  const faceUploadKeyRef = useRef('')
  useEffect(() => {
    if (!playerId || !photoConsent || !avatarPhoto || !preparedVariants || !socket.connected) return
    const variants = compactPhotoVariants(preparedVariants)
    if (!variants) return
    const uploadKey = `${pin}:${playerId}:${avatarPhoto.length}:${Object.keys(variants).sort().join(',')}`
    if (faceUploadKeyRef.current === uploadKey) return
    faceUploadKeyRef.current = uploadKey
    let attempts = 0
    let retryTimer = null
    const send = () => {
      attempts += 1
      socket.timeout(9000).emit('player_photo_variants', {
        variants,
        originalAvatarPhoto: avatarPhoto,
      }, (error, acknowledgement) => {
        if (!error && acknowledgement?.ok) {
          setFaceEffectAccepted(acknowledgement.faceEffectReady === true)
          return
        }
        faceUploadKeyRef.current = ''
        if (attempts < 2 && socket.connected) retryTimer = setTimeout(send, 800)
      })
    }
    send()
    return () => { if (retryTimer) clearTimeout(retryTimer) }
  }, [playerId, photoConsent, avatarPhoto, preparedVariants, pin, socket, connectionStatus])

  useEffect(() => () => stopCamera(), [])
  useEffect(() => { try { localStorage.setItem('pq_show_questions_on_devices', String(showQuestionsOnDevices)) } catch {} }, [showQuestionsOnDevices])
  useEffect(() => { try { localStorage.setItem('pq_auto_courtroom', String(autoCourtroom)) } catch {} }, [autoCourtroom])
  useEffect(() => { try { localStorage.setItem('pq_randomize_questions', String(randomize)) } catch {} }, [randomize])
  useEffect(() => { try { localStorage.setItem('pq_randomize_answers', String(randomizeAnswers)) } catch {} }, [randomizeAnswers])
  useEffect(() => { try { localStorage.setItem('pq_fx_on', String(fxOn)) } catch {} }, [fxOn])
  useEffect(() => { try { localStorage.setItem('pq_music_on', String(musicOn)) } catch {} }, [musicOn])
  useEffect(() => { try { localStorage.setItem('pq_fx_vol', String(fxVol)) } catch {} }, [fxVol])
  useEffect(() => { try { localStorage.setItem('pq_music_vol', String(musicVol)) } catch {} }, [musicVol])
  useEffect(() => { try { localStorage.setItem('pq_reduced_motion', String(reducedMotion)) } catch {} }, [reducedMotion])
  useEffect(() => { SFX.setFxEnabled(fxOn) }, [fxOn])
  useEffect(() => { SFX.setMusicEnabled(musicOn) }, [musicOn])
  useEffect(() => { SFX.setFxVolume(fxVol) }, [fxVol])
  useEffect(() => { SFX.setMusicVolume(musicVol) }, [musicVol])
  useEffect(() => () => SFX.stopMusic(), [])
  useEffect(() => {
    // public join address (tunnel) for the QR code on the host lobby
    let alive = true
    ;(async () => {
      try {
        const base = getServerUrl()
        if (!base) return
        const [publicResponse, healthResponse] = await Promise.all([
          fetch(base.replace(/\/$/, '') + '/api/public-url', { cache: 'no-store' }),
          fetch(base.replace(/\/$/, '') + '/api/health', { cache: 'no-store' }),
        ])
        const [j, health] = await Promise.all([publicResponse.json(), healthResponse.json()])
        if (alive && j && j.url) setPublicUrl(j.url)
        if (alive && health?.instanceId) setServerInstanceId(health.instanceId)
      } catch {}
    })()
    return () => { alive = false }
  }, [])
  useEffect(() => {
    // One screen router owns the soundtrack: lobby, live question, tension,
    // answer/reveal/leaderboard interludes, and the final victory podium.
    if (screen === 'host_podium' || screen === 'player_podium') SFX.playMusic('victory')
    else if (screen === 'host_lobby' || screen === 'player_lobby') SFX.playMusic('idle')
    else if (screen === 'host_question' || screen === 'player_question') {
      const t = Number(screen === 'host_question' ? hostTimeLeft : playerTimeLeft)
      // Last five seconds switch to the urgent countdown loop, and it keeps
      // running when the clock hits zero until the reveal screen takes over.
      if (Number.isFinite(t) && t <= 5) SFX.playMusic('tension')
      else SFX.playMusic('game')
    } else if (
      screen === 'host_leaderboard' || screen === 'player_leaderboard'
    ) {
      SFX.playMusic('leaderboard')
    } else if (
      screen === 'host_reveal' || screen === 'player_reveal' || screen === 'player_result' ||
      screen === 'host_courtroom' || screen === 'player_courtroom' ||
      screen === 'host_courtroom_vote' || screen === 'player_courtroom_vote' ||
      screen === 'player_wait'
    ) {
      SFX.playMusic('idle')
    } else SFX.stopMusic()
  }, [screen, hostTimeLeft, playerTimeLeft, musicOn])
  useEffect(() => {
    if ((screen !== 'host_leaderboard' && screen !== 'player_leaderboard') || !fastestOverlay?.name) return undefined
    // A single quick flourish plays over the ducked leaderboard music bed.
    const timer = setTimeout(() => { try { SFX.sfxFastest() } catch {} }, 180)
    return () => clearTimeout(timer)
  }, [screen, leaderboardMeta.phaseId, fastestOverlay?.id, fastestOverlay?.name])

  useEffect(() => {
    if (screen !== 'host_podium' && screen !== 'player_podium') return
    setPodiumStage(0)
    setPodiumIntroCount(3)
    const t0 = setTimeout(()=>{ setPodiumIntroCount(2); try { SFX.sfxTick() } catch {} }, 850)
    const t1 = setTimeout(()=>{ setPodiumIntroCount(1); try { SFX.sfxTickFinal() } catch {} }, 1700)
    const t2 = setTimeout(()=>{ setPodiumIntroCount(null); setPodiumStage(1); try{ SFX.sfxReveal() }catch{} }, 2550)
    const t3 = setTimeout(()=>{ setPodiumStage(2); try{ SFX.sfxReveal() }catch{} }, 6250)
    const t4 = setTimeout(()=>{ setPodiumStage(3); try{ SFX.sfxWin() }catch{} }, 9950)
    const t5 = setTimeout(()=>{ setPodiumStage(4) }, 13200)
    return () => [t0,t1,t2,t3,t4,t5].forEach(clearTimeout)
  }, [screen])
  // Auto-demo: the host can watch a whole game without clicking. Virtual
  // players answer on their own (server side) and this effect only advances the
  // intermission screens the host would normally press "next" on.
  useEffect(() => {
    if (!autoDemo) return
    if (screen === 'host_podium') { setAutoDemo(false); return }
    const delay = screen === 'host_reveal' ? 4000
      : screen === 'host_leaderboard' ? 8000
      : screen === 'host_courtroom' ? 4400
      : 0
    if (!delay) return
    const timer = setTimeout(() => { try { hostNext() } catch {} }, delay)
    return () => clearTimeout(timer)
  }, [autoDemo, screen, reveal?.phaseId, courtroomResult?.phaseId, leaderboardMeta.phaseId])
  function addVirtualPlayers(count, { demo = false, autoplay = false } = {}) {
    if (botBusy) return
    setBotBusy(true)
    ensureAudio()
    socket.timeout(5000).emit('host_add_bots', { count, demo }, (err, ack) => {
      setBotBusy(false)
      if (err || !ack?.ok) {
        setError(ack?.reason === 'already_started'
          ? 'אי אפשר להוסיף שחקנים וירטואליים אחרי שהמשחק התחיל.'
          : 'לא הצלחתי להוסיף שחקנים וירטואליים. נסה שוב.')
        return
      }
      setError('')
      if (autoplay) { setAutoDemo(true); setTimeout(() => { try { hostStart() } catch {} }, 250) }
    })
  }
  function startHost() {
    ensureAudio()
    if (!getServerUrl() && IS_NATIVE_APP) { setScreen('server_setup'); setError('צריך להגדיר כתובת שרת לפני יצירת משחק.'); return }
    const sock = getSocket()
    if (!sock.connected) { try { sock.connect() } catch {} }
    setRole('host'); setScreen('host_edit'); setError('')
    setEditingLibraryId(null)
  }
  function startJoin() {
    ensureAudio()
    if (!getServerUrl() && IS_NATIVE_APP) { setScreen('server_setup'); setError('צריך להגדיר כתובת שרת לפני הצטרפות למשחק.'); return }
    const sock = getSocket()
    if (!sock.connected) { try { sock.connect() } catch {} }
    setPhotoConsent(false); setAvatarPhoto(null); setPreparedVariants(null); setRole('player'); setScreen('player_join'); setError('')
  }

  async function submitPin() {
    ensureAudio()
    const cleanPin = String(pin || '').replace(/\D/g, '').slice(0, 6)
    if (cleanPin.length !== 6) { setError('קוד המשחק חייב להכיל 6 ספרות.'); return }
    setPin(cleanPin)
    setError('')
    setCheckingPin(true)
    const sock = getSocket()

    try {
      // Connect first, then use a Socket.IO acknowledgement. This avoids a stale
      // pin_check event being mistaken for the result of a newer lookup.
      const result = await new Promise((resolve, reject) => {
        let settled = false
        const cleanup = () => {
          clearTimeout(timer)
          sock.off('connect', onConnect)
          sock.off('connect_error', onConnectError)
        }
        const finish = (error, value) => {
          if (settled) return
          settled = true
          cleanup()
          if (error) reject(error)
          else resolve(value)
        }
        const onConnect = () => {
          sock.emit('check_pin', { pin: cleanPin }, (value) => finish(null, value))
        }
        const onConnectError = () => {
          // Socket.IO keeps retrying; the single deadline below gives it time
          // to recover without making the player press the button repeatedly.
        }
        const timer = setTimeout(() => finish(new Error('השרת לא החזיר תשובה בתוך 12 שניות.')), 12000)
        sock.on('connect', onConnect)
        sock.on('connect_error', onConnectError)
        if (sock.connected) onConnect()
        else {
          try { sock.connect() } catch (error) { finish(error) }
        }
      })

      if (!result) { setError('לא התקבלה תשובה מהשרת. בדוק את החיבור ונסה שוב.'); return }
      // Bind the entire manual-PIN flow to the exact process that answered
      // check_pin. If routing changes before player_join, the server rejects
      // the join explicitly instead of returning a misleading room-not-found.
      if (result.serverInstanceId) setServerInstanceId(result.serverInstanceId)
      if (EXPECTED_SERVER_INSTANCE_ID && result.serverInstanceId !== EXPECTED_SERVER_INSTANCE_ID) {
        setError('הגעת לשרת אחר מזה של המנחה. סרוק מחדש את קוד ה-QR שמופיע במסך המנחה; אל תפתח כתובת ישנה מהיסטוריית הדפדפן.')
        return
      }
      if (!result.exists) {
        setError(`החדר ${cleanPin} לא קיים בשרת הזה (מזהה שרת: ${String(result.serverInstanceId || 'לא ידוע').slice(0, 18)}). המנחה והטלפון כנראה לא משתמשים באותו שרת. פתח את קישור ה-QR העדכני שמופיע אצל המנחה.`)
        return
      }
      if (!result.hostConnected) {
        setError('החדר קיים, אבל המנחה כרגע מנותק מהשרת. בקש ממנו לפתוח מחדש את המשחק דרך הקישור הציבורי.')
        return
      }
      if (result.started && !result.lateJoin) {
        setError('המשחק כבר התחיל. בקש מהמנחה להפעיל אפשרות הצטרפות מאוחרת או לפתוח חדר חדש.')
        return
      }
      setJoinStep('name')
    } catch (error) {
      setError(`לא הצלחתי לבדוק את קוד המשחק: ${error?.message || 'אין חיבור לשרת'}`)
    } finally {
      setCheckingPin(false)
    }
  }

  async function joinGame() {
    ensureAudio()
    setMyFinalFace(null)
    if (!pin.trim()) return setError('הכנס קוד חדר.')
    if (!name.trim()) return setError('הכנס כינוי.')
    setError('')
    const playerToken = localStorage.getItem('pq_player_token_' + pin.trim()) || ''
    let hasPhotoOptIn = !!(photoConsent && avatarPhoto)
    let readyVariants = null
    if (hasPhotoOptIn) {
      setPhotoProcessing(true)
      try {
        readyVariants = compactPhotoVariants(preparedVariants) || compactPhotoVariants(await generateVariants(avatarPhoto))
      } catch { readyVariants = null }
      setPhotoProcessing(false)
      if (!readyVariants) {
        // Never lock a player out of the game because an optional effect failed.
        // They join normally and can retry the selfie from the lobby.
        hasPhotoOptIn = false
        setPhotoConsent(false)
        setPreparedVariants(null)
        setError('לא הצלחנו לזהות פנים בסלפי הזה, אז ממשיכים בלי אפקט פנים. אפשר לנסות שוב עם "צלם מחדש".')
      } else {
        setPreparedVariants(readyVariants)
      }
    }
    const expectedInstance = EXPECTED_SERVER_INSTANCE_ID || serverInstanceId || undefined
    const payload = { pin: pin.trim(), name: name.trim(), playerToken, avatarEmoji, faceConsent: hasPhotoOptIn, photoVariants: readyVariants, originalAvatarPhoto: hasPhotoOptIn ? avatarPhoto : null, expectedServerInstanceId: expectedInstance }
    if (!socket.connected) {
      setError('מתחבר לשרת...')
      try { socket.connect() } catch {}
      let done = false
      const onConnect = () => { if (done) return; done = true; clearTimeout(timer); try { socket.off('connect', onConnect) } catch {}; setError(''); socket.emit('player_join', payload) }
      const timer = setTimeout(() => {
        if (done) return; done = true
        try { socket.off('connect', onConnect) } catch {}
        setError('לא מצליח להתחבר לשרת המשחק (' + (getServerUrl() || 'לא הוגדר שרת') + '). ודא שיש אינטרנט בטלפון ושהמחשב מריץ את QUIZPOP_START.bat, או הגדר כתובת שרת נכונה בהגדרות החיבור.')
      }, 6000)
      socket.once('connect', onConnect)
      return
    }
    socket.emit('player_join', payload)
  }
  function answer(choice) {
    if (answerLockRef.current || answered || screen !== 'player_question') return
    answerLockRef.current = true;
    ensureAudio()
    try { SFX.sfxAnswer() } catch {}
    answerSentAtRef.current = Date.now()
    setAnswered(true); setPicked(choice)
    setScreen('player_wait')
    socket.timeout(5000).emit('player_answer', { choice }, (err, ack) => {
      if (!err && ack?.ok) return
      if (!err && (ack?.reason === 'already_answered' || ack?.locked)) {
        answerLockRef.current = true
        setAnswered(true)
        if (Number.isInteger(ack?.choice)) setPicked(ack.choice)
        if (Number.isFinite(Number(ack?.responseMs)) && questionStartRef.current) {
          answerSentAtRef.current = Number(questionStartRef.current) + Number(ack.responseMs)
        }
        setError('')
        setScreen('player_wait')
        return
      }
      if (!err && (ack?.reason === 'question_closed' || ack?.reason === 'too_late' || ack?.reason === 'player_missing')) {
        setError('השאלה כבר נסגרה. מחכים לתוצאה...')
        return
      }
      if (!err && ack?.reason === 'invalid_choice') {
        answerLockRef.current = false; setAnswered(false); setPicked(null); setScreen('player_question')
        return
      }
      answerLockRef.current = false
      setAnswered(false)
      setPicked(null)
      answerSentAtRef.current = null
      setError('התשובה לא נשלחה (בעיה בחיבור). נסה לבחור שוב.')
      setScreen('player_question')
    })
  }
  function castCourtVote(targetId) {
    if (courtVoteSubmitted || !targetId) return
    setCourtVoteSubmitted(true)
    setError('')
    socket.timeout(4500).emit('player_court_vote', { targetId }, (err, ack) => {
      if (err || !ack?.ok) {
        if (ack?.reason === 'already_voted') { setCourtVotedForName(ack.targetName || ''); setScreen('player_wait'); return }
        setCourtVoteSubmitted(false)
        setError(ack?.reason === 'invalid_target' ? 'אי אפשר לבחור את עצמך או משתתף שהתנתק.' : 'לא הצלחתי לשלוח את ההצבעה. אפשר לנסות שוב.')
        return
      }
      setCourtVotedForName(ack.targetName || '')
      setScreen('player_wait')
    })
  }
  function chooseBonus(activate) {
    socket.emit('bonus_choice', { activate: !!activate })
    setBonusOffer(null)
  }
  function sendReaction(emoji) {
    if (role !== 'player' || !PLAYER_REACTIONS.includes(emoji) || !socket.connected) return
    socket.emit('player_reaction', { emoji })
  }
  function buildJoinUrl() {
    const base = (publicUrl || window.location.origin).replace(/\/$/, '')
    const url = new URL(base + '/join')
    if (serverInstanceId) url.searchParams.set('sid', serverInstanceId)
    if (pin) url.searchParams.set('pin', pin)
    return url.toString()
  }
  function copyJoinLink() {
    const url = buildJoinUrl()
    try { navigator.clipboard?.writeText(url) } catch {}
    setCopied(true)
    setTimeout(()=>setCopied(false), 1600)
  }
  function hostStart() { ensureAudio(); socket.emit('host_start', (ack) => { if (ack?.ok) sfxGo(); else if (ack && ack.reason !== 'no_players') setError('המשחק כבר התחיל או שהשרת דחה את ההפעלה.') }) }
  function hostNext() {
    if (hostAdvancePendingRef.current || !Number.isInteger(phaseIdRef.current)) return
    const expectedPhase = phaseIdRef.current
    const action = hostAdvanceActionRef.current?.phaseId === expectedPhase
      ? hostAdvanceActionRef.current
      : { phaseId: expectedPhase, actionId: `advance-${expectedPhase}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }
    hostAdvanceActionRef.current = action
    hostAdvancePendingRef.current = true
    setHostAdvancePending(true)
    ensureAudio()

    const resync = () => {
      try { socket.emit('host_rejoin', { pin, hostToken: getHostToken() }) } catch {}
    }
    const send = (attempt = 0) => {
      socket.timeout(5200).emit('host_next', action, (err, ack) => {
        if (err && attempt === 0) {
          // Retry the identical actionId/phaseId. The server remembers the
          // previous transition and responds without advancing twice.
          return send(1)
        }
        if (err || !ack?.ok) {
          hostAdvancePendingRef.current = false
          setHostAdvancePending(false)
          if (Number.isInteger(ack?.phaseId)) phaseIdRef.current = ack.phaseId
          hostAdvanceActionRef.current = null
          resync()
          setError(err
            ? 'החיבור מתעכב. מסנכרן מחדש את המשחק — אל תלחץ שוב.'
            : ack?.stale
              ? 'השלב כבר התקדם. סנכרנתי מחדש את המסך.'
              : 'לא ניתן להתקדם מהשלב הנוכחי. סנכרנתי מחדש את המשחק.')
          return
        }
        if (Number.isInteger(ack.phaseId)) phaseIdRef.current = ack.phaseId
        hostAdvancePendingRef.current = false
        setHostAdvancePending(false)
        hostAdvanceActionRef.current = null
        if (ack.duplicate) resync()
      })
    }
    send()
  }
  function hostEnd() { socket.emit('host_end') }
  async function startCamera() {
    // A single explicit selfie action is the opt-in; no extra checklist is needed.
    setPhotoConsent(true)
    setError('')
    warmupLandmarker()
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      camStreamRef.current = stream
      setCameraOn(true)
      setTimeout(() => { if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play().catch(()=>{}) } }, 50)
    } catch (e) {
      setError('לא הצלחתי לפתוח מצלמה. אפשר להעלות תמונה במקום.')
    }
  }
  function stopCamera() {
    try { (camStreamRef.current?.getTracks?.()||[]).forEach(t=>t.stop()) } catch {}
    camStreamRef.current = null
    setCameraOn(false)
  }
  function revokePhotoConsent() {
    try { socket.emit('player_clear_photo_variants') } catch {}
    setPhotoConsent(false)
    setAvatarPhoto(null)
    setPreparedVariants(null)
    setMyFinalFace(null)
    stopCamera()
    clearFaceCache()
  }
  function capturePhoto() {
    if (!photoConsent) { setError('יש לאשר שימוש בתמונה לפני הצילום.'); return }
    const v = videoRef.current
    if (!v) return
    const size = 320
    const canvas = document.createElement('canvas')
    canvas.width = size; canvas.height = size
    const ctx = canvas.getContext('2d')
    const vw = v.videoWidth || 640, vh = v.videoHeight || 480
    const scale = Math.max(size/vw, size/vh)
    const w = vw*scale, h = vh*scale
    ctx.translate(size, 0); ctx.scale(-1, 1) // mirror selfie
    ctx.drawImage(v, (size-w)/2, (size-h)/2, w, h)
    const data = canvasToCompactJpeg(canvas)
    setAvatarPhoto(data)
    setPreparedVariants(null)
    stopCamera()
  }

  function saveCurrentQuizToLibrary() {
    const id = editingQuizId || `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const previous = myQuizzes.find(item => item?.id === id)
    try {
      const record = makeSavedQuizRecord({
        id,
        name: quizTitle,
        description: createMeta.description,
        category: createMeta.category,
        questions: quiz,
        played: previous?.played || 0,
      })
      setMyQuizzes(current => upsertSavedQuiz(current, record))
      setEditingQuizId(id)
      return record
    } catch (error) {
      setError(error?.message || 'לא הצלחתי לשמור את החידון במכשיר.')
      return null
    }
  }

  function createGame() {
    ensureAudio()
    setError('')
    const cleaned = quiz
      .filter(q => q.text.trim() && (q.type === 'courtroom' || q.options.filter(o=>o.text.trim()).length >= 2))
      .map(q => q.type === 'courtroom' ? ({
        type: 'courtroom', text: q.text.trim(), timeLimit: Math.min(60, Math.max(8, Math.round(Number(q.timeLimit) || 20))), points: 0, options: [],
      }) : ({
        type: 'classic',
        text: q.text.trim(),
        timeLimit: Math.min(120, Math.max(5, Math.round(Number(q.timeLimit) || 20))),
        points: 1000,
        options: q.options.filter(o=>o.text.trim()).map(o=>({ text:o.text.trim(), correct: !!o.correct }))
      }))
    if (!cleaned.length) return setError('הוסף לפחות שאלה אחת תקינה.')
    if (cleaned.some(q => q.type !== 'courtroom' && !q.options.some(o=>o.correct))) return setError('בכל שאלה רגילה חייבת להיות תשובה נכונה אחת.')
    // Comedy break by default: if the quiz has no courtroom question yet, drop
    // one in the middle so every game gets the duck-hammer vote scene.
    let finalQuiz = cleaned
    if (autoCourtroom && cleaned.length >= 2 && !cleaned.some(q => q.type === 'courtroom')) {
      const at = Math.max(1, Math.floor(cleaned.length / 2))
      finalQuiz = [
        ...cleaned.slice(0, at),
        { type: 'courtroom', text: '⚖️ מי אחראי לבלגן המסתורי?', timeLimit: 20, points: 0, options: [] },
        ...cleaned.slice(at),
      ]
    }
    const sock = getSocket()
    if (!sock.connected) {
      if (!getServerUrl() && IS_NATIVE_APP) { setScreen('server_setup'); setError('צריך להגדיר כתובת שרת לפני יצירת משחק.'); return }
      setError('אין חיבור לשרת כרגע. מנסה להתחבר... נסה שוב בעוד רגע.')
      try { sock.connect() } catch {}
      return
    }
    const user = getUser()
    // Do not start a room if the local draft cannot be saved: that would make
    // the creator believe the quiz is safely stored when it is not.
    if (!saveCurrentQuizToLibrary()) return
    sock.emit('create_game', { quizTitle: quizTitle || 'QUIZPOP', quiz: finalQuiz, mode: gameMode, randomize, randomizeAnswers, lateJoin, teamCount, showQuestionsOnDevices, hostToken: getHostToken(), ownerId: user?.id||null })
  }

  function updateQuestion(i, patch) { setQuiz(qs => qs.map((q,idx)=> idx===i ? {...q, ...patch} : q)) }
  function updateOption(qi, oi, patch) {
    setQuiz(qs => qs.map((q,idx)=>{
      if(idx!==qi) return q
      const options = q.options.map((o,i)=> i===oi ? {...o, ...patch} : o)
      return {...q, options}
    }))
  }
  function setCorrect(qi, oi) {
    setQuiz(qs => qs.map((q,idx)=>{
      if(idx!==qi) return q
      return { ...q, options: q.options.map((o,i)=> ({...o, correct: i===oi})) }
    }))
  }
  function openQuizImport() {
    setImportText('')
    setImportParsed({ title: '', questions: [], warnings: [], skipped: 0 })
    setImportOpen(true)
  }
  function previewQuizImport(value) {
    setImportText(value)
    setImportParsed(parseQuizText(value))
  }
  function applyQuizImport() {
    const parsed = importParsed.questions.length ? importParsed : parseQuizText(importText)
    if (!parsed.questions.length) { setError('לא זוהו שאלות בטקסט. נסה שורה לשאלה, שורות עם א. ב. ג. ד. וסימון ✓ או "תשובה נכונה: ב".'); return }
    setQuiz(qs => importMode === 'replace' ? parsed.questions : [...qs, ...parsed.questions])
    if (parsed.title && (importMode === 'replace' || !String(quizTitle || '').trim())) setQuizTitle(parsed.title)
    setImportOpen(false)
    setImportText('')
    setImportParsed({ title: '', questions: [], warnings: [], skipped: 0 })
    setError('')
  }
  function saveQuizToLibrary() {
    const questions = (quiz || []).filter((question) => String(question?.text || '').trim())
    if (!questions.length) { setError('אין שאלות לשמור. הוסף לפחות שאלה אחת עם טקסט.'); return }
    const id = editingLibraryId || `local-${Date.now().toString(36)}`
    const record = {
      id,
      name: String(quizTitle || '').trim() || 'חידון ללא שם',
      count: questions.length,
      played: 0,
      questions: questions.map((question) => ({ ...question, options: (question.options || []).map((option) => ({ ...option })) })),
      updatedAt: new Date().toISOString(),
    }
    setMyQuizzes((list) => {
      const exists = list.some((item) => item.id === id)
      const next = exists ? list.map((item) => (item.id === id ? { ...item, ...record } : item)) : [record, ...list]
      try { localStorage.setItem('pq_my_quizzes', JSON.stringify(next)) } catch {}
      return next
    })
    setEditingLibraryId(id)
    setSaveNotice(`נשמר בספרייה: ${record.name} · ${record.count} שאלות`)
    setError('')
  }
  function addQuestion() {    setQuiz(qs => [...qs, { type:'classic', text:'', timeLimit:20, points:1000, options:[{text:'',correct:true},{text:'',correct:false},{text:'',correct:false},{text:'',correct:false}] }])
  }
  function addCourtroomQuestion() {
    setQuiz(qs => [...qs, { type:'courtroom', text:'מי אחראי לבלגן המסתורי?', timeLimit:20, points:0, options:[] }])
  }
  function removeQuestion(i) { setQuiz(qs => qs.length<=1 ? qs : qs.filter((_,idx)=>idx!==i)) }
  function addOption(qi) {
    setQuiz(qs => qs.map((q,idx)=>{
      if(idx!==qi || q.options.length>=6) return q
      return {...q, options:[...q.options, {text:'', correct:false}]}
    }))
  }
  function removeOption(qi, oi) {
    setQuiz(qs => qs.map((q,idx)=>{
      if(idx!==qi || q.options.length<=2) return q
      const opts = q.options.filter((_,i)=>i!==oi)
      if (!opts.some(o=>o.correct)) opts[0].correct = true
      return {...q, options: opts}
    }))
  }

  function saveServerAddress() {
    const raw = String(serverAddress || '').trim()
    if (!raw) { setError('נא להזין כתובת שרת, למשל http://192.168.1.20:3001'); return }
    let parsed
    try {
      parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`)
      if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) throw new Error('invalid')
      if (parsed.pathname !== '/' || parsed.search || parsed.hash) throw new Error('path')
    } catch {
      setError('כתובת לא תקינה. הכנס כתובת כמו http://192.168.1.20:3001')
      return
    }
    setServerUrl(parsed.origin)
    window.location.reload()
  }

  const connectionMessage = connectionStatus === 'connected'
    ? 'מחובר לשרת המשחק'
    : connectionStatus === 'not_configured'
      ? 'לא הוגדרה כתובת שרת. צריך להגדיר כתובת כדי להתחבר'
      : connectionStatus === 'error' || connectionStatus === 'disconnected'
        ? 'אין חיבור לשרת המשחק. ודא שהשרת רץ במחשב ושכתובת השרת נכונה.'
        : 'מתחבר לשרת המשחק...'
  if (screen === 'server_setup') return (
    <div className="app quizpop-v11 quizpop-server-setup" style={{ minHeight: '100dvh', background: 'linear-gradient(140deg,#351064,#6725a7 55%,#28104a)', display: 'grid', placeItems: 'center', padding: 20 }}>
      <div style={{ width: 'min(520px,96vw)', background: '#fff', borderRadius: 20, padding: 26, boxShadow: '0 18px 70px rgba(0,0,0,.28)', direction: 'rtl' }}>
        <div style={{ fontWeight: 1000, color: '#6725a7', fontSize: 30 }}>QUIZPOP</div>
        <h1 style={{ color: '#24163d', margin: '8px 0' }}>חיבור לשרת המשחק</h1>
        <p style={{ color: '#695d7b', lineHeight: 1.7, marginTop: 0 }}>האפליקציה כבר מגיעה מוגדרת לשרת שלך. אם אתה מחליף שרת, הזן כאן את הכתובת שלו (כולל הפורט).</p>
        <label style={{ display: 'block', color: '#3c2d55', fontWeight: 900, margin: '16px 0 6px' }}>כתובת שרת</label>
        <input className="input" value={serverAddress} onChange={e => setServerAddress(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveServerAddress() }} placeholder="http://192.168.1.20:3001" dir="ltr" style={{ background: '#f7f4fb', color: '#21172e', border: '1px solid #d8cce9', fontSize: 17 }} />
        {error && <div className="error" style={{ marginTop: 10 }}>{error}</div>}
        <button className="btn" onClick={saveServerAddress} style={{ width: '100%', marginTop: 14, background: '#6321a4', color: '#fff', fontWeight: 900 }}>שמור והתחבר</button>
        {DEFAULT_SERVER_URL && (
          <button className="btn btn-ghost" onClick={()=>{ try { localStorage.removeItem('pq_server_url') } catch {}; window.location.reload() }} style={{ width: '100%', marginTop: 8, color: '#6321a4', borderColor: '#d8cce9' }}>אפס לכתובת ברירת המחדל</button>
        )}
        <div style={{ marginTop: 10, fontSize: 12, color: '#8a7aa8', direction: 'ltr', textAlign: 'center', wordBreak: 'break-all' }}>{getServerUrl() || 'no server configured'}</div>
        <div style={{ background: '#f5f0fb', borderRadius: 12, padding: 12, marginTop: 16, color: '#5c4b75', fontSize: 13, lineHeight: 1.7 }}>
          <b>איך מוצאים כתובת?</b><br />ב-Windows פתח CMD, הקלד ipconfig וחפש IPv4 Address. הטלפון והמחשב צריכים להיות באותה רשת Wi-Fi. אם הם ברשתות שונות (למשל מחשב בכבל וטלפון בסלולר) השתמש בכתובת ציבורית של השרת (Tunnel, למשל https://....trycloudflare.com או https://....loca.lt) או חבר את שניהם לאותה רשת.
        </div>
      </div>
    </div>
  )

  if (screen === 'home') return (
    <div className="app quizpop-v11 quizpop-home" style={{background:'#f6f4fb', minHeight:'100dvh'}}>
      <div style={{minHeight:'100dvh', display:'flex', flexDirection:'column'}}>
        <header className="qp-home-topbar" style={{background:'#fff', borderBottom:'1px solid #e8e3f5', padding:'10px 22px', display:'flex', alignItems:'center', gap:20, flexWrap:'wrap', position:'sticky', top:0, zIndex:10}}>
          <div style={{fontWeight:900,fontSize:26,color:'#46178f',letterSpacing:-1,cursor:'pointer'}} onClick={()=>setHomeTab('home')}>QUIZPOP</div>
          <nav className="qp-home-nav">
            {[['home','בית'],['quizzes','החידונים שלי'],['discover','רעיונות'],['reports','דוחות']].map(([k,l])=>(
              <button key={k} className={`qp-home-nav-button${homeTab===k?' is-active':''}`} onClick={()=>setHomeTab(k)}>{l}</button>
            ))}
          </nav>
          <button onClick={()=>{ setServerAddress(getServerUrl()); setError(''); setScreen('server_setup') }} title="הגדרת חיבור לשרת"
            style={{border:'1px solid #e5def0',background:'#faf8fd',color:'#46178f',borderRadius:10,padding:'8px 11px',fontWeight:800,cursor:'pointer'}}>⚙️ חיבור</button>
          <button onClick={()=>setHomeTab('profile')} title="פרופיל"
            style={{width:38,height:38,borderRadius:'50%',background:'#46178f',color:'#fff',border:'none',fontWeight:900,fontSize:16,cursor:'pointer'}}>{profileName ? profileName.slice(0,1) : '🙂'}</button>
        </header>
        <main style={{flex:1, width:'min(1080px,94vw)', margin:'0 auto', padding:'26px 0 46px'}}>
          {connectionStatus !== 'connected' && <div role="status" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap',background:'#fff7e6',border:'1px solid #f2d18a',color:'#76520b',borderRadius:12,padding:'10px 13px',marginBottom:16,fontWeight:800,fontSize:13}}>
            <span>{connectionMessage}</span>
            <button onClick={()=>{ setServerAddress(getServerUrl()); setError(''); setScreen('server_setup') }} style={{border:0,borderRadius:8,padding:'7px 11px',background:'#6a2aad',color:'#fff',fontWeight:900,cursor:'pointer'}}>הגדר חיבור</button>
          </div>}

          {homeTab === 'home' && (
            <>
              <h1 style={{fontSize:'clamp(26px,4vw,40px)',fontWeight:900,color:'#2a1a4a',margin:'0 0 4px'}}>היי{profileName ? ', '+profileName : ''}! 👋</h1>
              <h2 style={{fontSize:20,fontWeight:700,color:'#7a6a99',margin:'0 0 22px'}}>מה משחקים היום?</h2>
              <section className="qp-home-hero">
                <div className="qp-home-hero-copy">
                  <span>🎉 QUIZPOP ARENA</span>
                  <h3>לא עוד חידון. זה מופע.</h3>
                  <p>שאלות מהירות, קומבואים, הפתעות וצחוקים — וכל החברים על המסך.</p>
                </div>
                <div className="qp-home-hero-stats">
                  <div><b>{myQuizzes.length}</b><span>חידונים שמורים</span></div>
                  <div><b>{history.length}</b><span>משחקים ששיחקת</span></div>
                  <div className="qp-home-hero-sticker">🦆<small>הברווז<br/>מוכן.</small></div>
                </div>
              </section>
              <div className="qp-home-actions">
                <button className="qp-home-action join" onClick={()=>{ ensureAudio(); setRole('player'); setJoinStep('code'); setPin(''); setScreen('player_join'); setError('') }}>
                  <span className="qp-home-action-icon">🎮</span>
                  <b>התחלת משחק</b>
                  <small>הצטרפות עם קוד משחק</small>
                  <i>יאללה, נכנסים ←</i>
                </button>
                <button className="qp-home-action create" onClick={()=>{ setCreateMeta({ name:'', description:'', category:'ידע כללי', isPublic:false }); setEditingQuizId(null); setScreen('create') }}>
                  <span className="qp-home-action-icon">✨</span>
                  <b>יצירת חידון חדש</b>
                  <small>בונים שאלות ומתחילים</small>
                  <i>ממציאים בלגן ←</i>
                </button>
                <button className="qp-home-action continue" onClick={()=>{ if(myQuizzes[0]){ setEditingQuizId(myQuizzes[0].id); setCreateMeta({name:myQuizzes[0].name||'',description:myQuizzes[0].description||'',category:myQuizzes[0].category||'ידע כללי',isPublic:false}); setQuiz(myQuizzes[0].questions||DEFAULT_QUIZ); setQuizTitle(myQuizzes[0].name||'חידון') } setRole('host'); setScreen('host_edit') }}>
                  <span className="qp-home-action-icon">🕹️</span>
                  <b>המשך מאיפה שעצרת</b>
                  <small>{myQuizzes[0] ? myQuizzes[0].name : 'עריכת החידון הנוכחי'}</small>
                  <i>חוזרים לזירה ←</i>
                </button>
              </div>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:12}}>
                <h3 style={{fontSize:20,fontWeight:900,color:'#2a1a4a',margin:0}}>החידונים שלך</h3>
                <button onClick={()=>setHomeTab('quizzes')} style={{background:'none',border:'none',color:'#46178f',fontWeight:800,cursor:'pointer'}}>הצג הכול</button>
              </div>
              <div className="qp-home-quiz-grid">
                {(myQuizzes.length ? myQuizzes : [{id:'demo', name:'החידון הפסיכדלי שלי', count:DEFAULT_QUIZ.length, played:0}]).slice(0,4).map(q=>(
                  <div key={q.id} className="qp-home-quiz-card">
                    <div style={{fontWeight:900,color:'#2a1a4a',fontSize:17,marginBottom:4,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{q.name}</div>
                    <div style={{color:'#8a7aa8',fontSize:13,fontWeight:700}}>{q.count} שאלות{q.played ? ' · '+q.played+' משחקים' : ''}</div>
                  </div>
                ))}
              </div>
            </>
          )}

          {homeTab === 'quizzes' && (
            <>
              <div style={{display:'flex',gap:10,flexWrap:'wrap',marginBottom:16}}>
                <input className="input" placeholder="⌕ חיפוש חידון..." value={searchQ} onChange={e=>setSearchQ(e.target.value)}
                  style={{flex:1,minWidth:200,background:'#fff',color:'#222',border:'1px solid #e0d8f0'}} />
                <button className="btn" onClick={()=>{ setCreateMeta({ name:'', description:'', category:'ידע כללי', isPublic:false }); setEditingQuizId(null); setScreen('create') }}
                  style={{background:'#46178f',color:'#fff',padding:'10px 18px'}}>+ חידון חדש</button>
              </div>
              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(250px,1fr))',gap:12}}>
                {myQuizzes.filter(q=>q.name.includes(searchQ)).map(q=>(
                  <div key={q.id} className="qp-home-quiz-card">
                    <div style={{fontWeight:900,color:'#2a1a4a',fontSize:17,marginBottom:4}}>{q.name}</div>
                    <div style={{color:'#8a7aa8',fontSize:13,fontWeight:700,marginBottom:10}}>{q.count} שאלות{q.played ? ' · '+q.played+' משחקים' : ''}</div>
                    <div style={{display:'flex',gap:8}}>
                      <button className="btn btn-ghost small" onClick={()=>{ setEditingQuizId(q.id); setCreateMeta({name:q.name||'',description:q.description||'',category:q.category||'ידע כללי',isPublic:false}); setQuiz(q.questions||DEFAULT_QUIZ); setQuizTitle(q.name); setRole('host'); setScreen('host_edit') }} style={{color:'#46178f',borderColor:'#d8cdf0'}}>עריכה</button>
                      <button className="btn btn-ghost small" onClick={()=>{ setEditingQuizId(q.id); setCreateMeta({name:q.name||'',description:q.description||'',category:q.category||'ידע כללי',isPublic:false}); setQuiz(q.questions||DEFAULT_QUIZ); setQuizTitle(q.name); setRole('host'); setScreen('host_settings') }} style={{color:'#46178f',borderColor:'#d8cdf0'}}>הפעלה</button>
                    </div>
                  </div>
                ))}
                {myQuizzes.length === 0 && <div style={{color:'#8a7aa8',fontWeight:700,padding:10}}>עוד אין חידונים שמורים. צור חידון חדש או פתח חדר כדי שיישמר כאן.</div>}
              </div>
            </>
          )}

          {homeTab === 'discover' && (
            <>
              <h2 style={{fontSize:'clamp(22px,3.4vw,32px)',fontWeight:900,color:'#2a1a4a',margin:'0 0 8px'}}>בוחרים נושא ומתחילים לבנות</h2>
              <p style={{margin:'0 0 18px',color:'#8a7aa8',fontWeight:700}}>אלה קיצורי דרך ליצירת חידון חדש, לא ספריית חידונים ציבורית.</p>
              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(160px,1fr))',gap:12}}>
                {[['🌍','ידע כללי','#46178f'],['⚛','מדע','#00a8ff'],['🏆','ספורט','#ffb800'],['♫','מוזיקה','#ff2d95'],['⌛','היסטוריה','#ff7a45'],['★','משחקים','#26890c']].map(([ic,label,col])=>(
                  <button key={label} onClick={()=>{ setEditingQuizId(null); setCreateMeta({name:'חידון '+label,description:'',category:label,isPublic:false}); setQuiz([{type:'classic',text:'',timeLimit:20,points:1000,options:[{text:'',correct:true},{text:'',correct:false},{text:'',correct:false},{text:'',correct:false}]}]); setQuizTitle('חידון '+label); setRole('host'); setScreen('host_edit') }}
                    style={{cursor:'pointer',border:'none',borderRadius:14,padding:'26px 14px',background:col,color:'#fff',fontWeight:900,fontSize:19,textAlign:'center'}}>
                    <div style={{fontSize:34,marginBottom:6}}>{ic}</div>{label}
                  </button>
                ))}
              </div>
            </>
          )}

          {homeTab === 'reports' && (
            <>
              <h2 style={{fontSize:'clamp(22px,3.4vw,32px)',fontWeight:900,color:'#2a1a4a',margin:'0 0 18px'}}>דוחות משחקים אחרונים</h2>
              {history.length === 0 && <div style={{color:'#8a7aa8',fontWeight:700}}>עוד אין דוחות. סיים משחק והתוצאות יופיעו כאן.</div>}
              <div style={{display:'flex',flexDirection:'column',gap:10}}>
                {history.map((h,i)=>(
                  <div key={i} style={{background:'#fff',borderRadius:12,padding:'14px 18px',border:'1px solid #eee7fa',display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,flexWrap:'wrap'}}>
                    <div>
                      <div style={{fontWeight:900,color:'#2a1a4a'}}>{h.title}</div>
                      <div style={{color:'#8a7aa8',fontSize:13,fontWeight:700}}>{new Date(h.date).toLocaleString('he-IL')} · {h.count} משתתפים</div>
                    </div>
                    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
                      {(h.top||[]).map((t,ti)=>(<span key={ti} style={{background:'rgba(70,23,143,0.08)',color:'#46178f',borderRadius:999,padding:'4px 10px',fontSize:13,fontWeight:800}}>{ti+1}. {t.name} · {t.score}</span>))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {homeTab === 'profile' && (
            <div style={{maxWidth:520}}>
              <h2 style={{fontSize:'clamp(22px,3.4vw,32px)',fontWeight:900,color:'#2a1a4a',margin:'0 0 18px'}}>פרופיל והישגים</h2>
              <div style={{background:'#fff',borderRadius:14,padding:22,border:'1px solid #eee7fa'}}>
                <div style={{display:'flex',alignItems:'center',gap:14,marginBottom:16}}>
                  <div style={{width:64,height:64,borderRadius:'50%',background:'#46178f',color:'#fff',display:'flex',alignItems:'center',justifyContent:'center',fontSize:28,fontWeight:900}}>{(profileName || '🙂').slice(0,1)}</div>
                  <input className="input" value={profileName} placeholder="השם שלך"
                    onChange={e=>{ setProfileName(e.target.value); try { localStorage.setItem('pq_profile_name', e.target.value) } catch {} }}
                    style={{background:'#f6f4fb',color:'#222',border:'1px solid #e0d8f0'}} />
                </div>
                <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:10,textAlign:'center'}}>
                  <div style={{background:'#f6f4fb',borderRadius:10,padding:'12px 6px'}}><div style={{fontWeight:900,fontSize:24,color:'#46178f'}}>{myQuizzes.length}</div><div style={{fontSize:13,fontWeight:700,color:'#8a7aa8'}}>חידונים</div></div>
                  <div style={{background:'#f6f4fb',borderRadius:10,padding:'12px 6px'}}><div style={{fontWeight:900,fontSize:24,color:'#46178f'}}>{history.length}</div><div style={{fontSize:13,fontWeight:700,color:'#8a7aa8'}}>משחקים</div></div>
                  <div style={{background:'#f6f4fb',borderRadius:10,padding:'12px 6px'}}><div style={{fontWeight:900,fontSize:24,color:'#46178f'}}>{history.reduce((a,h)=>a+(h.count||0),0)}</div><div style={{fontSize:13,fontWeight:700,color:'#8a7aa8'}}>משתתפים</div></div>
                </div>
                <div style={{marginTop:16,display:'flex',gap:8,flexWrap:'wrap'}}>
                  {['COMBO KING','PERFECT 10','FAST FINGER','COMEBACK'].map(a=>(<span key={a} style={{background:'rgba(255,205,0,0.15)',color:'#a07400',borderRadius:999,padding:'6px 12px',fontSize:13,fontWeight:900}}>★ {a}</span>))}
                </div>
              </div>
            </div>
          )}

        </main>
      </div>
    </div>
  )

  if (screen === 'create') return (
    <div className="app quizpop-v11 quizpop-create" style={{background:'#f6f4fb'}}>
      <div style={{minHeight:'100dvh',display:'flex',flexDirection:'column'}}>
        <header style={{background:'#fff',borderBottom:'1px solid #e8e3f5',padding:'12px 22px',display:'flex',alignItems:'center',gap:16}}>
          <button onClick={()=>setScreen('home')} style={{background:'none',border:'none',fontSize:20,cursor:'pointer',color:'#46178f'}}>→</button>
          <div style={{fontWeight:900,fontSize:22,color:'#46178f'}}>יצירת חידון חדש</div>
        </header>
        <main style={{flex:1,width:'min(720px,94vw)',margin:'0 auto',padding:'26px 0 40px'}}>
          <div style={{display:'flex',gap:8,marginBottom:22,flexWrap:'wrap'}}>
            {['פרטי החידון','הוספת שאלות','תצוגה מקדימה','פרסום ומשחק'].map((st,i)=>(
              <div key={st} style={{display:'flex',alignItems:'center',gap:8,background: i===0?'#46178f':'#fff',color: i===0?'#fff':'#7a6a99',borderRadius:999,padding:'8px 14px',fontWeight:800,fontSize:14,border:'1px solid #e8e3f5'}}>
                <span style={{width:22,height:22,borderRadius:'50%',background: i===0?'#fff':'#e8e3f5',color:'#46178f',display:'inline-flex',alignItems:'center',justifyContent:'center',fontSize:12,fontWeight:900}}>{i+1}</span>
                {st}
              </div>
            ))}
          </div>
          <div style={{background:'#fff',borderRadius:14,padding:24,border:'1px solid #eee7fa'}}>
            <h1 style={{margin:'0 0 18px',fontSize:30,fontWeight:900,color:'#2a1a4a'}}>בונים חידון חדש</h1>
            <div className="field">
              <label style={{color:'#5a4a7a',fontWeight:800}}>שם החידון</label>
              <input className="input" value={createMeta.name} onChange={e=>setCreateMeta(m=>({...m,name:e.target.value}))} placeholder="אתגר הידע הגדול"
                style={{background:'#f6f4fb',color:'#222',border:'1px solid #e0d8f0',fontSize:20,fontWeight:800}} />
            </div>
            <div className="field">
              <label style={{color:'#5a4a7a',fontWeight:800}}>תיאור קצר</label>
              <input className="input" value={createMeta.description} onChange={e=>setCreateMeta(m=>({...m,description:e.target.value}))} placeholder="חידון מהיר, כיפי ותחרותי לחברים"
                style={{background:'#f6f4fb',color:'#222',border:'1px solid #e0d8f0'}} />
            </div>
            <div className="field">
              <label style={{color:'#5a4a7a',fontWeight:800}}>קטגוריה</label>
              <select className="input" value={createMeta.category} onChange={e=>setCreateMeta(m=>({...m,category:e.target.value}))}
                style={{background:'#f6f4fb',color:'#222',border:'1px solid #e0d8f0'}}>
                {['ידע כללי','מדע','ספורט','מוזיקה','היסטוריה','משחקים'].map(c=><option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div style={{display:'flex',alignItems:'flex-start',gap:9,fontWeight:750,color:'#bdb4dc',margin:'10px 0 20px',padding:'11px 13px',borderRadius:12,background:'rgba(155,123,255,.09)',border:'1px solid rgba(155,123,255,.2)',lineHeight:1.55}}>
              <span aria-hidden="true">🔒</span><span>החידון נשמר כרגע באופן פרטי בדפדפן הזה. פרסום ושיתוף בספרייה ציבורית יופעלו רק אחרי שנוסיף הרשאות ובקרת פרסום.</span>
            </div>
            <button className="btn" style={{width:'100%',background:'#46178f',color:'#fff',fontSize:20,padding:'14px 18px',borderRadius:8}}
              onClick={()=>{ setEditingQuizId(null); setQuiz([{type:'classic',text:'',timeLimit:20,points:1000,options:[{text:'',correct:true},{text:'',correct:false},{text:'',correct:false},{text:'',correct:false}]}]); setQuizTitle(createMeta.name.trim() || 'החידון שלי'); setRole('host'); setScreen('host_edit') }}>
              שמירה והמשך לשאלות
            </button>
          </div>
        </main>
      </div>
    </div>
  )

  if (screen === 'host_settings') return (
    <div className="app quizpop-v11 quizpop-settings" style={{background:'#f6f4fb'}}>
      <div style={{minHeight:'100dvh',display:'flex',flexDirection:'column'}}>
        <header style={{background:'#fff',borderBottom:'1px solid #e8e3f5',padding:'12px 22px',display:'flex',alignItems:'center',gap:16}}>
          <button onClick={()=>setScreen('host_edit')} style={{background:'none',border:'none',fontSize:20,cursor:'pointer',color:'#46178f'}}>→</button>
          <div style={{fontWeight:900,fontSize:22,color:'#46178f'}}>הגדרות המשחק</div>
          <div style={{marginInlineStart:'auto',fontWeight:800,color:'#8a7aa8',fontSize:14}}>{quizTitle} · {quiz.length} שאלות</div>
        </header>
        <main style={{flex:1,width:'min(860px,94vw)',margin:'0 auto',padding:'26px 0 40px'}}>
          <div className="qp-mode-intro"><span>CHOOSE YOUR ARENA</span><strong>איך תרצו לשחק?</strong><small>כל מצב מקבל חוקים, קצב ואווירה משלו</small></div>
          <div className="qp-mode-grid">
            {[
              ['classic','🎯','מצב קלאסי','כולם נגד כולם','מתאים לחידון תחרותי רגיל'],
              ['team','👥','קרב קבוצות','ניקוד משותף','בנו קבוצות והתחרו יחד'],
              ['escape','🗝️','חדר בריחה','פותחים מנעולים','כל תשובה מקרבת אתכם לאוצר'],
              ['practice','🧠','מצב אימון','בקצב שלך','מצב תרגול ייעודי · בקרוב'],
              ['fast','⚡','אתגר מהיר','10 שניות לשאלה','קצב גבוה וסיבובים מהירים'],
            ].map(([key, icon, title, subtitle, detail], index) => {
              const selected = gameMode === key
              return <button key={key} type="button" aria-pressed={selected} disabled={key === 'practice'} title={key === 'practice' ? 'מצב תרגול ייעודי · בקרוב' : ''}
                className={`qp-mode-card qp-mode-${key}${selected ? ' is-selected' : ''}`}
                onClick={() => {
                  if (key === 'fast') { setGameMode('fast'); setQuiz(rows => rows.map(row => ({ ...row, timeLimit: 10 }))) }
                  else { if (gameMode === 'fast') setQuiz(rows => rows.map(row => ({ ...row, timeLimit: 20 }))); setGameMode(key) }
                }}>
                <span className="qp-mode-index">MODE 0{index + 1}</span>
                <span className="qp-mode-icon">{icon}</span>
                <strong>{title}</strong><b>{subtitle}</b><small>{detail}</small>
                <span className="qp-mode-state">{selected ? '✓ נבחר' : 'בחר מצב ←'}</span>
              </button>
            })}
          </div>
          {gameMode==='team' && (
            <div className="field">
              <label style={{color:'#5a4a7a',fontWeight:800}}>מספר קבוצות</label>
              <select className="input" value={teamCount} onChange={e=>setTeamCount(Number(e.target.value))} style={{background:'#fff',color:'#222',border:'1px solid #e0d8f0'}}>
                {[2,3,4,5,6].map(n=><option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          )}
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:12,marginBottom:24}}>
            <div style={{background:'#fff',borderRadius:12,padding:16,border:'1px solid #eee7fa'}}>
              <div style={{fontWeight:900,color:'#2a1a4a',marginBottom:6}}>זמן לשאלה</div>
              <select className="input" value={quiz[0]?.timeLimit || 20} onChange={e=>{ const v=Number(e.target.value); setFastMode(false); setQuiz(qs=>qs.map(q=>({...q,timeLimit:v}))) }} style={{background:'#f6f4fb',color:'#222',border:'1px solid #e0d8f0'}}>
                {[10,15,20,30,45,60].map(n=><option key={n} value={n}>{n} שניות</option>)}
              </select>
            </div>
            <div style={{background:'#fff',borderRadius:12,padding:16,border:'1px solid #eee7fa'}}>
              <div style={{fontWeight:900,color:'#2a1a4a',marginBottom:6}}>ניקוד</div>
              <div style={{color:'#8a7aa8',fontWeight:700}}>מהירות + נכונות (מחושב בשרת)</div>
            </div>
            <div style={{background:'#fff',borderRadius:12,padding:16,border:'1px solid #eee7fa'}}>
              <div style={{fontWeight:900,color:'#2a1a4a',marginBottom:6}}>הצטרפות מאוחרת</div>
              <label style={{display:'flex',alignItems:'center',gap:8,fontWeight:700,color:'#8a7aa8'}}>
                <input type="checkbox" checked={lateJoin} onChange={e=>setLateJoin(e.target.checked)} /> מותרת
              </label>
            </div>
            <div style={{background:'#fff',borderRadius:12,padding:16,border:'1px solid #eee7fa'}}>
              <div style={{fontWeight:900,color:'#2a1a4a',marginBottom:6}}>⚖️ שאלת בית משפט</div>
              <label style={{display:'flex',alignItems:'flex-start',gap:8,fontWeight:700,color:'#8a7aa8',lineHeight:1.5}}>
                <input type="checkbox" checked={autoCourtroom} onChange={e=>setAutoCourtroom(e.target.checked)} style={{marginTop:3}} />
                <span>להוסיף אוטומטית שאלת בית משפט באמצע המשחק אם אין כזו. ההצבעה מצחיקה ולא משנה ניקוד.</span>
              </label>
            </div>
            <div style={{background:'#fff',borderRadius:12,padding:16,border:'1px solid #eee7fa'}}>
              <div style={{fontWeight:900,color:'#2a1a4a',marginBottom:6}}>הצגת שאלות בטלפונים</div>
              <label style={{display:'flex',alignItems:'flex-start',gap:8,fontWeight:700,color:'#8a7aa8',lineHeight:1.5}}>
                <input type="checkbox" checked={showQuestionsOnDevices} onChange={e=>setShowQuestionsOnDevices(e.target.checked)} style={{marginTop:3}} />
                <span>להציג למשתתפים גם את נוסח השאלה ואת טקסט התשובות על מסך הטלפון, בנוסף לכפתורי הבחירה.</span>
              </label>
              <div style={{fontSize:12,color:'#9b8db4',marginTop:8}}>ההעדפה נשמרת גם למשחקים הבאים.</div>
            </div>
            <div style={{background:'#fff',borderRadius:12,padding:16,border:'1px solid #eee7fa'}}>
              <div style={{fontWeight:900,color:'#2a1a4a',marginBottom:6}}>אפקטים קוליים</div>
              <label style={{display:'flex',alignItems:'center',gap:8,fontWeight:700,color:'#8a7aa8',marginBottom:8}}>
                <input type="checkbox" checked={fxOn} onChange={e=>setFxOn(e.target.checked)} /> צלילי תשובה, קומבו וניצחון
              </label>
              <div style={{display:'flex',alignItems:'center',gap:8}}>
                <span style={{fontSize:13,color:'#8a7aa8',fontWeight:700}}>עוצמה</span>
                <input type='range' min='0' max='1' step='0.05' value={fxVol} onChange={e=>setFxVol(Number(e.target.value))} style={{flex:1}} />
              </div>
            </div>
            <div style={{background:'#fff',borderRadius:12,padding:16,border:'1px solid #eee7fa'}}>
              <div style={{fontWeight:900,color:'#2a1a4a',marginBottom:6}}>מוזיקת משחק</div>
              <label style={{display:'flex',alignItems:'center',gap:8,fontWeight:700,color:'#8a7aa8',marginBottom:8}}>
                <input type="checkbox" checked={musicOn} onChange={e=>setMusicOn(e.target.checked)} /> מוזיקת המתנה, שאלות וניצחון
              </label>
              <div style={{display:'flex',alignItems:'center',gap:8}}>
                <span style={{fontSize:13,color:'#8a7aa8',fontWeight:700}}>עוצמה</span>
                <input type='range' min='0' max='1' step='0.05' value={musicVol} onChange={e=>setMusicVol(Number(e.target.value))} style={{flex:1}} />
              </div>
            </div>
            <div style={{background:'#fff',borderRadius:12,padding:16,border:'1px solid #eee7fa'}}>
              <div style={{fontWeight:900,color:'#2a1a4a',marginBottom:6}}>ערבוב שאלות</div>
              <label style={{display:'flex',alignItems:'flex-start',gap:8,fontWeight:700,color:'#8a7aa8',lineHeight:1.5}}>
                <input type='checkbox' checked={randomize} onChange={e=>setRandomize(e.target.checked)} style={{marginTop:3}} />
                <span>לערבב את סדר השאלות בתחילת המשחק. השאלות והתשובות נשארות משויכות זו לזו.</span>
              </label>
            </div>
            <div style={{background:'#fff',borderRadius:12,padding:16,border:'1px solid #eee7fa'}}>
              <div style={{fontWeight:900,color:'#2a1a4a',marginBottom:6}}>ערבוב תשובות</div>
              <label style={{display:'flex',alignItems:'flex-start',gap:8,fontWeight:700,color:'#8a7aa8',lineHeight:1.5}}>
                <input type="checkbox" checked={randomizeAnswers} onChange={e=>setRandomizeAnswers(e.target.checked)} style={{marginTop:3}} />
                <span>לערבב את מיקום התשובות בכל שאלה. התשובה הנכונה נשארת נכונה.</span>
              </label>
            </div>
          </div>
          <div style={{background:'rgba(70,23,143,0.06)',borderRadius:12,padding:'12px 16px',color:'#5a4a7a',fontWeight:700,marginBottom:18}}>
            האפקטים לא חוסמים תשובות ולא משנים ניקוד. הניקוד מחושב בשרת.
          </div>
          <button className="btn" onClick={createGame} style={{width:'100%',background:'#46178f',color:'#fff',fontSize:22,padding:'16px 18px',borderRadius:8}}>
            הפעלת המשחק ▶
          </button>
          {error && <div className="error" style={{marginTop:12}}>{error}</div>}
        </main>
      </div>
    </div>
  )

  if (screen === 'host_edit') return (
    <div className="app quizpop-v11 quizpop-editor-shell"><PsyBg />
      <div className="screen" style={{justifyContent:'flex-start', paddingTop:30}}>
        <div className="editor">
          {importOpen && (
            <div
              style={{position:'fixed',inset:0,zIndex:20000,background:'rgba(18,7,36,.74)',display:'grid',placeItems:'center',padding:16}}
              onMouseDown={(e)=>{ if (e.target === e.currentTarget) setImportOpen(false) }}
            >
              <div className="card" style={{width:'min(940px,96vw)',maxHeight:'92vh',overflow:'auto',background:'#fff',color:'#24163d',padding:22,direction:'rtl',textAlign:'right'}}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
                  <div>
                    <div style={{fontWeight:1000,fontSize:26}}>📥 ייבוא חידון שלם</div>
                    <div style={{color:'#6b5c85',fontWeight:700,marginTop:4}}>הדבק כאן חידון מ־ChatGPT, Claude, קהוט או כל מקור אחר — והמערכת תזהה שאלות, תשובות וסימון נכון.</div>
                  </div>
                  <button className="btn btn-ghost small" onClick={()=>setImportOpen(false)}>✕ סגירה</button>
                </div>
                <textarea
                  className="input"
                  dir="auto"
                  value={importText}
                  onChange={e=>previewQuizImport(e.target.value)}
                  placeholder={'1. מהי עיר הבירה של ישראל?\nא. תל אביב\nב. ירושלים ✓\nג. חיפה\nד. באר שבע\n\n2. שאלה נוספת...\nתשובה נכונה: ב'}
                  style={{width:'100%',minHeight:250,marginTop:16,fontFamily:'ui-monospace,Consolas,monospace',fontSize:14,lineHeight:1.55,whiteSpace:'pre-wrap',background:'#faf8ff',border:'2px solid #d9cdf2',borderRadius:14,padding:14,color:'#24163d'}}
                />
                <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center',marginTop:12}}>
                  <span style={{fontWeight:1000,color:importParsed.questions.length?'#177245':'#b3261e'}}>
                    {importParsed.questions.length ? `✅ זוהו ${importParsed.questions.length} שאלות` : 'ממתין לטקסט…'}
                  </span>
                  {importParsed.skipped > 0 && <span style={{color:'#8a6d1f',fontWeight:800}}>· {importParsed.skipped} פסקאות דולגו</span>}
                  {importParsed.warnings.map((w,i)=><span key={i} style={{color:'#8a6d1f',fontWeight:700,fontSize:14}}>· {w}</span>)}
                  <button className="btn btn-ghost small" style={{marginInlineStart:'auto'}} onClick={()=>previewQuizImport(QUIZ_IMPORT_EXAMPLE)}>הדבק דוגמה</button>
                </div>
                {importParsed.questions.length > 0 && (
                  <div style={{marginTop:12,padding:'12px 14px',borderRadius:12,background:'#f4f0ff',border:'1px solid #ded2f5',fontSize:14,lineHeight:1.7}}>
                    {importParsed.questions.slice(0,3).map((q,qi)=>(
                      <div key={qi} style={{marginBottom:6}}>
                        <b>{qi+1}. {q.text || '(ללא טקסט)'}</b>
                        <span style={{color:'#5b4a7a'}}> — {q.type==='courtroom' ? '⚖️ בית משפט' : q.options.map(o=>o.correct?`✔ ${o.text}`:o.text).join(' · ')}</span>
                      </div>
                    ))}
                    {importParsed.questions.length > 3 && <div style={{color:'#6b5c85'}}>ועוד {importParsed.questions.length-3}…</div>}
                  </div>
                )}
                <div style={{display:'flex',gap:10,flexWrap:'wrap',marginTop:16,alignItems:'center'}}>
                  <label style={{display:'flex',alignItems:'center',gap:6,fontWeight:800}}>
                    <input type="radio" checked={importMode==='append'} onChange={()=>setImportMode('append')} /> הוסף לחידון הקיים
                  </label>
                  <label style={{display:'flex',alignItems:'center',gap:6,fontWeight:800}}>
                    <input type="radio" checked={importMode==='replace'} onChange={()=>setImportMode('replace')} /> החלף את כל החידון
                  </label>
                  <button className="btn btn-lime" disabled={!importParsed.questions.length} onClick={applyQuizImport} style={{marginInlineStart:'auto',opacity:importParsed.questions.length?1:.5}}>
                    {importMode==='replace' ? `📥 ייבא ${importParsed.questions.length} שאלות במקום הקיים` : `📥 הוסף ${importParsed.questions.length} שאלות`}
                  </button>
                </div>
                <div style={{marginTop:12,fontSize:12.5,color:'#7b6b94',lineHeight:1.6}}>
                  נתמך: JSON, טבלת עמודות עם |, רשימה ממוספרת, אותיות א/ב/ג/ד או A/B/C/D, סימון ✓ / * / (נכון), או שורת "תשובה נכונה: ב". אם לא סומנה תשובה — הראשונה תסומן אוטומטית ותוכל לתקן בעורך.
                </div>
              </div>
            </div>
          )}
          <div className="editor-header">
            <div>
              <h2 style={{margin:0,fontSize:42,fontFamily:"'Secular One',sans-serif",color:'#ffe600'}}>בונה החידון 🧪</h2>
              <div style={{color:'var(--muted)',marginTop:6}}>צור שאלות, סמן תשובה נכונה, ותתחיל טירוף.</div>
              {saveNotice && <div style={{marginTop:8,color:'#8ef0a8',fontWeight:900}}>{saveNotice}</div>}
            </div>
            <div className="row">
              <button className="btn btn-ghost small" onClick={goHome}>חזרה</button>
              <button className="btn small" onClick={openQuizImport} style={{background:'linear-gradient(135deg,#6d28d9,#c026d3)',color:'#fff',border:0}}>📥 ייבוא חידון</button>
              <button className="btn btn-lime" onClick={()=>{ if(saveCurrentQuizToLibrary()) setScreen('host_settings') }}>🚀 צור חדר</button>
            </div>
          </div>
          <div className="card" style={{marginBottom:18}}>
            <div className="field">
              <label>שם החידון</label>
              <input className="input" value={quizTitle} onChange={e=>setQuizTitle(e.target.value)} placeholder="למשל: טירוף יום חמישי" />
            </div>
            <div className="row" style={{gap:16, flexWrap:'wrap'}}>
              <div className="field" style={{minWidth:180}}>
                <label>מצב משחק</label>
                <select className="input" value={gameMode} onChange={e=>{ const next=e.target.value; setGameMode(next); if(next==='fast') setQuiz(qs=>qs.map(q=>({...q,timeLimit:10}))) }}>
                  <option value="classic">קלאסי</option>
                  <option value="team">קבוצות</option>
                  <option value="escape">🗝️ חדר בריחה</option>
                  <option value="fast">⚡ אתגר מהיר · 10 שניות</option>
                </select>
              </div>
              {gameMode==='team' && <div className="field" style={{minWidth:140}}>
                <label>מספר קבוצות</label>
                <select className="input" value={teamCount} onChange={e=>setTeamCount(Number(e.target.value))}>
                  {[2,3,4,5,6].map(n=><option key={n} value={n}>{n}</option>)}
                </select>
              </div>}
              <label style={{display:'flex',alignItems:'center',gap:8,fontWeight:700}}><input type="checkbox" checked={randomize} onChange={e=>setRandomize(e.target.checked)} /> סדר שאלות אקראי</label>
              <label style={{display:'flex',alignItems:'center',gap:8,fontWeight:700}}><input type="checkbox" checked={randomizeAnswers} onChange={e=>setRandomizeAnswers(e.target.checked)} /> סדר תשובות אקראי</label>
              <label style={{display:'flex',alignItems:'center',gap:8,fontWeight:700}}><input type="checkbox" checked={lateJoin} onChange={e=>setLateJoin(e.target.checked)} /> אפשר הצטרפות מאוחרת</label>
              {gameMode === 'escape' && <div style={{marginTop:8,padding:'10px 12px',borderRadius:10,background:'rgba(139,92,246,.12)',border:'1px solid rgba(139,92,246,.35)',fontWeight:800,color:'#6840a4'}}>🗝️ מצב חדר בריחה נפרד: כל שאלה רגילה היא מנעול שצריך לפתוח. שאלות בית משפט נשארות הפוגת קומדיה ואינן משנות ניקוד או התקדמות במנעולים.</div>}
            </div>
          </div>
          <div className="q-list">
            {quiz.map((q, qi) => (
              <div className="card q-edit-card" key={qi}>
                <div className="q-edit-top">
                  <div className="q-num">#{qi+1}</div>
                  <input className="input" style={{flex:1}} value={q.text} onChange={e=>updateQuestion(qi,{text:e.target.value})} placeholder={q.type==='courtroom'?'כתוב את ההאשמה או השאלה לבית המשפט...':'כתוב את השאלה...'} />
                  <button className="btn btn-ghost small" onClick={()=>removeQuestion(qi)}>מחק</button>
                </div>
                <div className="field" style={{maxWidth:320,marginTop:10}}>
                  <label>סוג השאלה</label>
                  <select className="input" value={q.type || 'classic'} onChange={e=>updateQuestion(qi, e.target.value==='courtroom' ? {type:'courtroom',points:0,options:[]} : {type:'classic',points:1000,options:q.options?.length>=2?q.options:[{text:'',correct:true},{text:'',correct:false},{text:'',correct:false},{text:'',correct:false}]})}>
                    <option value="classic">🎯 שאלה רגילה</option>
                    <option value="courtroom">⚖️ שאלת בית משפט</option>
                  </select>
                </div>
                {q.type === 'courtroom' ? (
                  <div style={{marginTop:12,padding:'14px 16px',borderRadius:14,background:'linear-gradient(135deg,rgba(255,201,72,.15),rgba(130,74,255,.12))',border:'1px solid rgba(255,210,100,.35)',color:'#fff'}}>
                    <div style={{fontWeight:1000,fontSize:18}}>⚖️ שאלת משפט – הצבעה בלי ניקוד</div>
                    <div style={{fontSize:14,lineHeight:1.6,marginTop:5,color:'rgba(255,255,255,.86)'}}>כל משתתף בוחר משתתף אחר. מי שמקבל הכי הרבה האשמות יופיע בקטע הקומדיה של הברווז. ההצבעה לא מוסיפה ולא מורידה נקודות ולא משנה רצף.</div>
                    <div className="meta-row" style={{marginTop:12}}>
                      <div className="field"><div className="mini-label">זמן להצבעה (שניות)</div><select value={q.timeLimit} onChange={e=>updateQuestion(qi,{timeLimit:Number(e.target.value)})}>{[10,15,20,30,45,60].map(s=><option key={s} value={s}>{s}</option>)}</select></div>
                      <div style={{fontWeight:900,color:'#ffe66d',alignSelf:'center'}}>0 נקודות · ללא תשובה נכונה</div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="opt-grid">
                      {q.options.map((o, oi) => (
                        <div className={`opt-row ${o.correct?'correct':''}`} key={oi}>
                          <div className="opt-color" style={{background:COLORS[oi % COLORS.length]}} />
                          <input className="opt-radio" type="radio" name={`correct-${qi}`} checked={!!o.correct} onChange={()=>setCorrect(qi,oi)} title="תשובה נכונה" />
                          <input className="input" style={{padding:'10px 12px', fontSize:16}} value={o.text} onChange={e=>updateOption(qi,oi,{text:e.target.value})} placeholder={`תשובה ${oi+1} ${SHAPES[oi] || ''}`} />
                          <button className="btn btn-ghost small" onClick={()=>removeOption(qi,oi)} disabled={q.options.length<=2}>✕</button>
                        </div>
                      ))}
                    </div>
                    <div className="row" style={{marginTop:10}}>
                      <button className="btn btn-ghost small" onClick={()=>addOption(qi)} disabled={q.options.length>=6}>+ תשובה</button>
                    </div>
                  </>
                )}
                <div className="meta-row">
                  {q.type !== 'courtroom' && <><div className="field">
                    <div className="mini-label">זמן (שניות)</div>
                    <select value={q.timeLimit} onChange={e=>updateQuestion(qi,{timeLimit:Number(e.target.value)})}>
                      {[10,15,20,30,45,60].map(s=><option key={s} value={s}>{s}</option>)}
                    </select>
                  </div><div className="field">
                    <div className="mini-label">נקודות</div>
                    <select value={q.points} onChange={e=>updateQuestion(qi,{points:Number(e.target.value)})}>
                      {[500,1000,2000].map(p=><option key={p} value={p}>{p}</option>)}
                    </select>
                  </div><div className="mini-label" style={{marginInlineStart:'auto'}}>סמן את התשובה הנכונה</div></>}
                </div>
              </div>
            ))}
          </div>
          <div className="row" style={{marginTop:18, justifyContent:'space-between'}}>
            <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
              <button className="btn btn-purple" onClick={addQuestion}>+ שאלה רגילה</button>
              <button className="btn" onClick={addCourtroomQuestion} style={{background:'linear-gradient(135deg,#7b3bd1,#e28b30)',color:'#fff'}}>⚖️ + שאלת בית משפט</button>
            </div>
            <button className="btn btn-lime" onClick={()=>{ if(saveCurrentQuizToLibrary()) setScreen('host_settings') }}>🚀 צור חדר</button>
          </div>
          {error && <div className="error" style={{marginTop:14}}>{error}</div>}
        </div>
      </div>
    </div>
  )

  if (screen === 'host_lobby') return (
    <div className="app quizpop-v11 quizpop-host-lobby">
      <PsyBg intense />
      <LiveReactionWall reactions={liveReactions} />
      <div className="qp-lobby-layout">
        <header className="qp-lobby-header">
          <div className="qp-lobby-brand">
            <span className="qp-lobby-live-pill"><i /> QUIZPOP LIVE</span>
            <h1>{quizTitle}</h1>
            <p>החדר פתוח. תנו לחברים להיכנס — ואז מתחיל הבלגן הטוב.</p>
          </div>
          <div className="qp-lobby-pin-card">
            <span>קוד הכניסה למשחק</span>
            <strong>{pin.slice(0, 3)} {pin.slice(3)}</strong>
            <small>{players.length} שחקנים כבר בפנים</small>
          </div>
        </header>

        <main className="qp-lobby-main">
          <section className="qp-lobby-join-card">
            <div className="qp-lobby-card-title"><span>📲</span><div><b>מצטרפים בשנייה</b><small>סרקו את הקוד או פתחו את הקישור</small></div></div>
            <div className="qp-lobby-qr-wrap"><QrBox text={buildJoinUrl()} size={190} /></div>
            <button className="qp-lobby-copy" onClick={copyJoinLink}>{copied ? '✓ הקישור הועתק!' : '🔗 העתקת קישור להצטרפות'}</button>
            <div className="qp-lobby-url" dir="ltr">{buildJoinUrl()}</div>
            <div className="qp-lobby-tip"><span>🦆 טיפ מהברווז</span><b>{players.length === 0 ? 'אל תדאגו, גם הברווז עוד לא יודע את התשובות.' : players.length < 4 ? 'תזכירו לחברים: ביטחון עצמי הוא לא תשובה נכונה.' : 'החדר מלא באנרגיה. מישהו פה בטוח ילחץ על הכפתור הלא נכון.'}</b></div>
          </section>

          <section className="qp-lobby-players-card">
            <div className="qp-lobby-players-head">
              <div><span>👥</span><div><b>הנבחרת שהגיעה</b><small>{players.length ? 'הם מוכנים להוכיח את עצמם' : 'מחכים לגיבורים הראשונים'}</small></div></div>
              <strong>{players.length}<small> / 40</small></strong>
            </div>
            <div className="qp-lobby-player-grid">
              {players.length === 0 && <div className="qp-lobby-empty"><span>🛸</span><b>החללית עדיין ריקה</b><small>שלחו את הקוד לחברים והם יופיעו כאן.</small></div>}
              {players.map((p, index) => (
                <div key={p.id} className="qp-lobby-player-chip" style={{'--player-order': index}}>
                  <span className="qp-lobby-player-avatar">{p.avatar || '🙂'}</span>
                  <b>{p.name}</b>
                  {p.isBot ? <small className="qp-lobby-bot">בוט</small> : <i className="qp-lobby-online-dot" />}
                  {p.team ? <small className="qp-lobby-team">{p.team}</small> : null}
                </div>
              ))}
            </div>
            <div className="qp-lobby-mode-line"><span>🎯 {quiz.length} שאלות</span><span>{gameMode==='team' ? `🧩 קבוצות · ${teamCount}` : gameMode==='escape' ? '🗝️ חדר בריחה' : gameMode==='practice' ? '🎧 אימון אישי' : gameMode==='fast' ? '⚡ אתגר מהיר' : '🎮 משחק רגיל'}</span></div>
          </section>
        </main>

        <footer className="qp-lobby-footer">
          <div className="qp-lobby-footer-note"><b>{players.length === 0 ? 'מוכנים? כמעט.' : players.length === 1 ? 'יש לנו שחקן ראשון!' : `${players.length} משתתפים כבר מוכנים!`}</b><span>אפשר להתחיל ברגע שיש לפחות שחקן אחד.</span></div>
          <div className="qp-lobby-actions">
            <FullscreenButton />
            <button className="qp-lobby-secondary" onClick={() => addVirtualPlayers(4)} disabled={botBusy}>{botBusy ? 'מוסיף...' : '🤖 הוסף שחקנים וירטואליים'}</button>
            <button className="qp-lobby-secondary" onClick={() => addVirtualPlayers(6, { demo: true, autoplay: true })} disabled={botBusy}>▶ דמו אוטומטי</button>
            <button className="qp-lobby-secondary" onClick={goHome}>ביטול</button>
            <button className="qp-lobby-start" onClick={hostStart} disabled={players.length === 0}>🚀 מתחילים את הטירוף</button>
          </div>
        </footer>
        {error && <div className="error qp-lobby-error">{error}</div>}
      </div>
    </div>
  )

  if (screen === 'host_courtroom_vote' && question) return (
    <div className="app quizpop-v11 quizpop-courtroom-vote" style={{background:'#211039'}}>
      <AudioMixer fxOn={fxOn} musicOn={musicOn} fxVol={fxVol} musicVol={musicVol} setFxOn={setFxOn} setMusicOn={setMusicOn} setFxVol={setFxVol} setMusicVol={setMusicVol} reducedMotion={reducedMotion} setReducedMotion={setReducedMotion} />
      <div style={{minHeight:'100dvh',display:'flex',flexDirection:'column',justifyContent:'center',alignItems:'center',padding:'28px 18px',gap:18,color:'#fff',position:'relative',zIndex:2}}>
        <div style={{fontSize:'clamp(32px,6vw,62px)',fontWeight:1000,color:'#ffe66d',textShadow:'0 5px 0 #6b3e17'}}>⚖️ בית המשפט של QUIZPOP</div>
        <div style={{width:'min(900px,95vw)',background:'#fff',color:'#28183d',borderRadius:22,padding:'24px 26px',fontSize:'clamp(22px,3.4vw,40px)',fontWeight:1000,textAlign:'center',boxShadow:'0 8px 0 rgba(0,0,0,.22)'}}>{question.text}</div>
        <div style={{display:'flex',alignItems:'center',gap:24,flexWrap:'wrap',justifyContent:'center'}}>
          <div className={`timer-ring ${hostTimeLeft<=5?'danger':''}`} style={{width:100,height:100,fontSize:38}}>{hostTimeLeft}</div>
          <div style={{textAlign:'center'}}><div style={{fontSize:54,fontWeight:1000}}>{answerCount.count} / {answerCount.total}</div><div style={{fontWeight:800,color:'#ffe66d'}}>הצבעות שהתקבלו</div></div>
        </div>
        <div style={{width:'min(850px,94vw)',display:'flex',flexWrap:'wrap',justifyContent:'center',gap:10}}>
          {(question.players || []).map(p=><div key={p.id} style={{background:'rgba(255,255,255,.13)',border:'1px solid rgba(255,255,255,.2)',borderRadius:999,padding:'10px 16px',fontWeight:900}}>{p.avatar || '🙂'} {p.name}</div>)}
        </div>
        <div style={{fontSize:16,fontWeight:800,color:'rgba(255,255,255,.8)'}}>ההצבעה היא בשביל הקומדיה בלבד — לא משתנות נקודות ולא משתנה הטבלה.</div>
        <div style={{display:'flex',gap:14,alignItems:'center'}}><FullscreenButton compact /><span style={{fontWeight:800}}>שאלה {question.index+1} / {question.total}</span></div>
      </div>
      <CenteredCountdown value={hostTimeLeft} reducedMotion={reducedMotion} />
    </div>
  )

  if ((screen === 'host_courtroom' || screen === 'player_courtroom') && courtroomResult) return (
    <CourtroomScene result={courtroomResult} isHost={screen === 'host_courtroom'} onContinue={hostNext} continuePending={hostAdvancePending} reducedMotion={reducedMotion} />
  )

  if (screen === 'host_question' && question) return (
    <div className="app quizpop-v11 quizpop-live-screen quizpop-host-question" style={{background:'#250942'}}>
      <AudioMixer fxOn={fxOn} musicOn={musicOn} fxVol={fxVol} musicVol={musicVol} setFxOn={setFxOn} setMusicOn={setMusicOn} setFxVol={setFxVol} setMusicVol={setMusicVol} reducedMotion={reducedMotion} setReducedMotion={setReducedMotion} />
      <LiveReactionWall reactions={liveReactions} />
      {questionIntro && <QuestionIntro intro={questionIntro} brand="QUIZPOP" />}
      {activeEvent && <EffectLayers event={activeEvent} reducedMotion={reducedMotion} />}
      {activeEvent && <EventOverlay event={activeEvent} reducedMotion={reducedMotion} compact={compactComboEvent && (screen === 'host_question' || screen === 'player_question' || screen === 'player_wait')} />}
      {debugMode && <DebugPanel onFire={(type)=>{ const e=makeEvent(type,{playerId:'debug',streak:type.includes('10')?10:type.includes('7')?7:type.includes('5')?5:type.includes('3')?3:2,score:1234,index:0,name:'בדיקה'}); enqueueEvent(e); sfxEvent(type); }} />}
      <div className="qp-cinema-stage" style={{minHeight:'100dvh',display:'flex',flexDirection:'column',position:'relative',zIndex:2}}>
        <div className="qp-question-hero" style={{background:'#fff',color:'#1a1030',padding:'18px 24px',textAlign:'center',fontSize:'clamp(22px,3.2vw,42px)',fontWeight:900,boxShadow:'0 2px 8px rgba(0,0,0,0.2)'}}>
          {question.mode === 'escape' && <div style={{fontSize:14,color:'#7541b8',fontWeight:1000,marginBottom:5}}>{question.type === 'courtroom' ? '⚖️ הפוגת בית משפט בדרך לאוצר' : `🗝️ חדר בריחה · מנעול ${question.lockIndex || 1} מתוך ${question.totalLocks || question.total}`}</div>}
          {question.text}
          <div className="qp-question-progress" aria-label={`שאלה ${question.index + 1} מתוך ${question.total}`}>
            <span>שאלה {question.index + 1} / {question.total}</span>
            <div><i style={{width:`${Math.max(0,Math.min(100,((question.index + 1) / Math.max(1, question.total)) * 100))}%`}} /></div>
          </div>
        </div>

        <div className="qp-question-meta-grid" style={{flex:1,display:'flex',alignItems:'center',justifyContent:'space-between',padding:'18px 28px',gap:16,flexWrap:'wrap'}}>
          <div style={{position:'relative'}}>
            <div className={`timer-ring ${hostTimeLeft<=5?'danger':''}`} style={{width:110,height:110,fontSize:42}}>{hostTimeLeft}</div>
          </div>
          <div style={{textAlign:'center',flex:1,minWidth:220}}>
            {question.imageUrl ? <img src={question.imageUrl} alt="" style={{maxWidth:'min(420px,70vw)',maxHeight:240,borderRadius:12,objectFit:'cover'}} /> : <div style={{fontSize:28,fontWeight:800,color:'rgba(255,255,255,0.75)'}}>QUIZPOP</div>}
          </div>
          <div style={{textAlign:'center',minWidth:140}}>
            <div style={{fontSize:56,fontWeight:900,color:'#fff',lineHeight:1}}>{answerCount.count}</div>
            <div style={{fontSize:20,fontWeight:800,color:'rgba(255,255,255,0.85)'}}>תשובות</div>
            <div style={{marginTop:10,fontSize:16,color:'rgba(255,255,255,0.7)'}}>מתוך {answerCount.total}</div>
          </div>
        </div>
        <div className="qp-question-answer-grid" style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,padding:'0 14px 14px'}}>
          {question.options.map((o,i)=>(
            <div className={`answer-btn qp-question-answer c${i}`} key={i} style={{borderRadius:6,minHeight:96,display:'flex',alignItems:'center',gap:16,padding:'18px 20px',boxShadow:'0 4px 0 rgba(0,0,0,0.2)'}}>
              <span className="shape" style={{fontSize:34}}>{SHAPES[i]}</span>
              <span style={{fontSize:'clamp(18px,2.2vw,30px)',fontWeight:800}}>{o.text}</span>
            </div>
          ))}
        </div>
        <div className="qp-question-footer" style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'8px 18px 14px',color:'rgba(255,255,255,0.85)',fontWeight:700}}>
          <div>PIN: <b style={{color:'#ffe600',fontSize:22}}>{pin}</b></div>
          <div>שאלה {question.index+1} / {question.total}</div>
          <FullscreenButton compact />
        </div>
      </div>
      <CenteredCountdown value={hostTimeLeft} reducedMotion={reducedMotion} />
    </div>
  )

  if (screen === 'host_reveal' && reveal) return (
    <div className="app quizpop-v11 quizpop-live-screen quizpop-host-reveal qp-reveal-screen">
      <AudioMixer fxOn={fxOn} musicOn={musicOn} fxVol={fxVol} musicVol={musicVol} setFxOn={setFxOn} setMusicOn={setMusicOn} setFxVol={setFxVol} setMusicVol={setMusicVol} reducedMotion={reducedMotion} setReducedMotion={setReducedMotion} />
      <LiveReactionWall reactions={liveReactions} />
      {activeEvent && <EffectLayers event={activeEvent} reducedMotion={reducedMotion} />}
      {activeEvent && <EventOverlay event={activeEvent} reducedMotion={reducedMotion} compact={compactComboEvent && (screen === 'host_question' || screen === 'player_question' || screen === 'player_wait')} />}
      {(() => {
        const totalResponses = (reveal.counts || []).reduce((sum, value) => sum + Number(value || 0), 0)
        const totalPlayers = (reveal.players || []).length
        const unanswered = Math.max(0, totalPlayers - totalResponses)
        return (
          <main className="qp-reveal-layout">
            <header className="qp-reveal-header">
              <div className="qp-reveal-kicker"><span>QUIZPOP</span><i /> תוצאות השאלה</div>
              <h1>{reveal.question.text}</h1>
              <div className="qp-reveal-summary">
                <span className="qp-reveal-correct-pill">✓ התשובה הנכונה: {reveal.question.options?.[reveal.correctIndex]?.text || '—'}</span>
                <span className="qp-reveal-response-pill">👥 {totalResponses} ענו · {unanswered} לא ענו</span>
              </div>
            </header>

            {reveal.question.mode === 'escape' && <div className="qp-reveal-escape">🔐 {Object.values(reveal.playerResults || {}).filter(result => result.correct).length} פתחו את המנעול · {Object.values(reveal.playerResults || {}).filter(result => !result.correct).length} עדיין בחוץ</div>}

            <section className="qp-reveal-answer-grid" aria-label="אפשרויות התשובה">
              {reveal.question.options.map((option, index) => {
                const correct = index === reveal.correctIndex
                return (
                  <div className={`qp-reveal-answer c${index}${correct ? ' is-correct' : ''}`} key={index}>
                    <span className="qp-reveal-answer-shape">{SHAPES[index]}</span>
                    <b>{option.text}</b>
                    {correct && <span className="qp-reveal-answer-check">✓ נכון</span>}
                  </div>
                )
              })}
            </section>

            <section className={`qp-reveal-stats${revealStatsVisible ? ' is-visible' : ''}`} aria-label="סטטיסטיקת תשובות">
              <div className="qp-reveal-stats-heading"><div><span>📊</span><h2>איך כולם ענו?</h2></div><small>מספר תשובות ואחוז מכלל העונים</small></div>
              <div className="qp-reveal-stat-list">
                {reveal.question.options.map((option, index) => {
                  const count = Number((reveal.counts && reveal.counts[index]) || 0)
                  const pct = totalResponses > 0 ? Math.round((count / totalResponses) * 100) : 0
                  return (
                    <div className={`qp-reveal-stat-row color-${index}${index === reveal.correctIndex ? ' is-correct' : ''}`} key={index}>
                      <div className="qp-reveal-stat-answer"><span>{SHAPES[index]}</span><b>{option.text}</b></div>
                      <div className="qp-reveal-stat-track"><i style={{ width: `${revealStatsVisible ? pct : 0}%` }} /></div>
                      <div className="qp-reveal-stat-number"><b><ScoreTicker from={0} to={count} start={revealStatsVisible} duration={reducedMotion ? 0 : 900} /></b><small><ScoreTicker from={0} to={pct} start={revealStatsVisible} duration={reducedMotion ? 0 : 900} />%</small></div>
                    </div>
                  )
                })}
              </div>
            </section>

            {Object.entries(reveal.playerResults || {}).filter(([, result]) => result?.unlockedX2).length > 0 && (
              <div className="quiz-x2-milestone"><b>🔥 רצף של 6 תשובות נכונות!</b><span>{Object.entries(reveal.playerResults || {}).filter(([, result]) => result?.unlockedX2).map(([id]) => reveal.players?.find(player => player.id === id)?.name || 'משתתף').join(' · ')} קיבלו X2 לשאלה הבאה</span></div>
            )}
            {reveal.explanation ? <div className="qp-reveal-explanation"><b>💡 ההסבר:</b> {reveal.explanation}</div> : null}

            <footer className="qp-reveal-footer">
              <div className="qp-reveal-pin">PIN <b>{pin}</b></div>
              <div className="qp-reveal-footer-actions">
                <FullscreenButton compact />
                <button className="qp-reveal-end" onClick={hostEnd}>סיים משחק</button>
                <button className="qp-reveal-next" onClick={hostNext} disabled={hostAdvancePending}>
                  {hostAdvancePending ? 'מעביר שלב…' : (reveal.question.index + 1 === reveal.question.total ? 'לחשיפת האלופים 🏆' : (reveal.question.index + 1) % 3 === 0 ? 'ללוח המובילים 🏆' : 'לשאלה הבאה ➜')}
                </button>
              </div>
            </footer>
          </main>
        )
      })()}
    </div>
  )

  if (screen === 'host_leaderboard') return (
    <div className={`app quizpop-v11 quizpop-board quiz-board-stage${leaderboardStep >= 1 ? ' is-curtains-open' : ''}`} style={{background:'#250942'}}>
      <div className="quiz-board-curtain left" aria-hidden="true" />
      <div className="quiz-board-curtain right" aria-hidden="true" />
      {activeEvent && <EffectLayers event={activeEvent} reducedMotion={reducedMotion} />}
      {activeEvent && <EventOverlay event={activeEvent} reducedMotion={reducedMotion} compact={compactComboEvent && (screen === 'host_question' || screen === 'player_question' || screen === 'player_wait')} />}
      {leaderboardStep === 0 && fastestOverlay && <EventOverlay event={{ id: `fast-${fastestOverlay.id||fastestOverlay.name}`, type:'FASTEST', priority:90, durationMs:1400, name: fastestOverlay.name, ms: fastestOverlay.ms, points: fastestOverlay.points, subtitle: `${fastestOverlay.name||''} · ${((fastestOverlay.ms||0)/1000).toFixed(2)}s · +${Number(fastestOverlay.points||0).toLocaleString('he-IL')}` }} reducedMotion={reducedMotion} />}
      <div className="quiz-board-content">
        <header className="quiz-board-header">
          <div className="quiz-board-kicker">QUIZPOP · תוצאות ביניים</div>
          <h2>השחקנים המובילים</h2>
          <div className="quiz-board-subtitle">{leaderboardMeta.question ? `אחרי שאלה ${leaderboardMeta.question}${leaderboardMeta.total ? ` מתוך ${leaderboardMeta.total}` : ''}` : 'דירוג ביניים'}</div>
          {leaderboardMeta.fastest?.name ? (
            <div className="quiz-fastest-round"><span className="quiz-fastest-icon">⚡</span><div><b>המהיר בסבב</b><span>{leaderboardMeta.fastest.name} · {(Math.max(0, leaderboardMeta.fastest.ms || 0) / 1000).toFixed(2)} שניות · שאלה {leaderboardMeta.fastest.questionNumber || leaderboardMeta.roundEndQuestion}{Number(leaderboardMeta.fastest.bonus || 0) > 0 ? ` · בונוס מהירות +${Number(leaderboardMeta.fastest.bonus).toLocaleString('he-IL')}` : ''}</span></div><strong>+{Number(leaderboardMeta.fastest.points || 0).toLocaleString('he-IL')}{Number(leaderboardMeta.fastest.bonus || 0) > 0 ? ` (+${Number(leaderboardMeta.fastest.bonus).toLocaleString('he-IL')})` : ''}</strong></div>
          ) : <div className="quiz-fastest-round quiet">לא נרשמה תשובה נכונה בסבב הזה</div>}
          {leaderboardMeta.roundStartQuestion && <div className="quiz-board-round-label">סיכום שאלות {leaderboardMeta.roundStartQuestion}–{leaderboardMeta.roundEndQuestion}</div>}
        </header>
        <div className="quiz-board-list">
          {leaderboard.slice(0,5).map((p,i)=>{
            const revealRank = i + 2; // after the curtains, reveal five places one by one
            const visible = leaderboardStep >= revealRank;
            const scoreNow = Number(p.score || 0);
            const scoreFrom = Number(leaderboardBefore[p.id] ?? Math.max(0, scoreNow - Number(p.lastPoints || 0)));
            const gained = Math.max(0, scoreNow - scoreFrom);
            return (
            <div key={p.id} className={`quiz-board-row rank-${i+1}${leaderboardStep===revealRank ? ' reveal-pop' : ''}`} style={{opacity: visible ? 1 : 0, transform: visible ? 'translateY(0) scale(1)' : 'translateY(28px) scale(.94)', transition:'opacity .7s ease, transform .7s cubic-bezier(.2,.9,.2,1)'}}>
              <div className="quiz-board-rank">{i===0?'🥇':i===1?'🥈':i===2?'🥉':i+1}</div>
              <div className="quiz-board-avatar">{p.avatar || '🙂'}</div>
              <div className="quiz-board-player"><b>{p.name}</b><span>בסיבוב האחרון: +{Number(p.lastPoints||0).toLocaleString('he-IL')}</span>{p.rankChange > 0 && <small className="rank-movement up">▲ עלה {p.rankChange} מקומות</small>}{p.rankChange < 0 && <small className="rank-movement down">▼ ירד {Math.abs(p.rankChange)} מקומות</small>}</div>
              <div className="quiz-board-total"><b><ScoreTicker from={scoreFrom} to={scoreNow} start={visible} duration={reducedMotion ? 0 : 1350} /></b><span className="quiz-round-points">+<ScoreTicker from={0} to={gained} start={visible} duration={reducedMotion ? 0 : 1350} /> בסיבוב</span></div>
            </div>
          )})}
        </div>
        {teams && teams.length > 0 && <div className="quiz-board-teams">{teams.map((t,i)=><span key={t.name}>{i+1}. {t.name} · {t.score}</span>)}</div>}
        <footer className="quiz-board-footer"><FullscreenButton compact /><button className="quiz-board-next" onClick={hostNext} disabled={hostAdvancePending || leaderboardStep < 7}>{hostAdvancePending ? 'מעביר שלב…' : leaderboardStep < 7 ? 'חושפים את הדירוג…' : leaderboardMeta.question === leaderboardMeta.total ? 'לפודיום 🏆' : 'לשאלה הבאה ➜'}</button></footer>
      </div>
    </div>
  )

  if (screen === 'host_podium') return (
    <div className="app quizpop-v11 quizpop-podium-shell quizpop-host-podium"><PsyBg intense />
      {podiumIntroCount !== null && <FinaleCountdown count={podiumIntroCount} reducedMotion={reducedMotion} />}
      <AudioMixer fxOn={fxOn} musicOn={musicOn} fxVol={fxVol} musicVol={musicVol} setFxOn={setFxOn} setMusicOn={setMusicOn} setFxVol={setFxVol} setMusicVol={setMusicVol} reducedMotion={reducedMotion} setReducedMotion={setReducedMotion} />
      {debugMode && <DebugPanel onFire={(type)=>{ const e=makeEvent(type,{playerId:'debug',streak:type.includes('10')?10:type.includes('7')?7:type.includes('5')?5:type.includes('3')?3:2,score:1234,index:0,name:'בדיקה'}); enqueueEvent(e); sfxEvent(type); }} />}

      <div className="screen">
        <h2 className="title" style={{fontSize:'clamp(42px,7vw,90px)'}}>{podiumStage < 3 ? 'THE FINAL RESULTS' : 'אלופי המשחק!'}</h2>
        <p className="subtitle">{podiumStage < 3 ? 'הדירוג ננעל... חושפים מקום-מקום' : quizTitle}</p>
        <div className="stage">
          <div className="stage-spot left" />
          <div className="stage-spot right" />
          <Podium players={podium} stage={podiumStage} reducedMotion={reducedMotion} />
          <div className="stage-floor" />
        </div>
        <div className="host-controls">
          <FullscreenButton />
          <button className="btn btn-pink" onClick={goHome}>מסך הבית</button>
        </div>
      </div>
    </div>
  )

  if (screen === 'player_join') return (
    <div className="app quizpop-v11 quizpop-player-join" style={{background:'linear-gradient(180deg,#32106a 0%, #46178f 40%, #5a1fb3 100%)'}}>
      <div className="screen">
        <div style={{width:'min(520px,94vw)', textAlign:'center'}}>
          <div style={{display:'inline-block',padding:'6px 14px',borderRadius:999,background:'rgba(255,255,255,0.12)',border:'1px solid rgba(255,255,255,0.22)',color:'#fff',fontWeight:800,fontSize:13,marginBottom:12}}>QUIZPOP LIVE</div>
          <h1 style={{fontSize:'clamp(44px,9vw,72px)',fontWeight:900,color:'#fff',margin:'0 0 8px',letterSpacing:-2,textShadow:'0 6px 0 rgba(0,0,0,0.2)'}}>QUIZPOP</h1>
          <div style={{color:'rgba(255,255,255,0.85)',fontWeight:700,marginBottom:22,fontSize:18}}>הכנס קוד והצטרף למשחק בשידור חי</div>
          {EXPECTED_SERVER_INSTANCE_ID && <div style={{fontSize:10,color:'rgba(255,255,255,.55)',direction:'ltr',marginTop:-14,marginBottom:12}}>SERVER {EXPECTED_SERVER_INSTANCE_ID}</div>}

          {joinStep === 'code' && (
            <div style={{background:'#fff',borderRadius:20,padding:'28px 26px',boxShadow:'0 14px 40px rgba(0,0,0,0.3)'}}>
              <div style={{fontSize:13,fontWeight:800,color:'#6b5a86',marginBottom:8,letterSpacing:0.5}}>GAME PIN</div>
              <h2 style={{margin:'0 0 18px',fontSize:32,fontWeight:900,color:'#2a1a45'}}>הצטרף למשחק</h2>
              <input className="input" autoFocus value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,'').slice(0,6))} placeholder="••••••"
                onKeyDown={e=>{ if(e.key==='Enter') submitPin() }}
                inputMode="numeric"
                style={{textAlign:'center',fontSize:42,fontWeight:900,letterSpacing:10,background:'#f7f4fb',color:'#2a1a45',border:'3px solid #ddd3ea',borderRadius:14,padding:'12px 10px'}} />
              <button className="btn" disabled={checkingPin} style={{width:'100%',marginTop:16,fontSize:24,padding:'15px 18px',background: checkingPin ? '#8a7aa8' : 'linear-gradient(180deg,#5a1fb3,#46178f)',color:'#fff',borderRadius:12,boxShadow:'0 5px 0 rgba(0,0,0,0.25)'}}
                onClick={submitPin}>{checkingPin ? 'בודק את הקוד...' : 'המשך'}</button>
              {error && <div className="error" style={{marginTop:12}}>{error}</div>}
              {!IS_JOIN_LINK && (<>
                <div style={{marginTop:16,display:'flex',alignItems:'center',gap:10}}>
                  <div style={{flex:1,height:1,background:'#e8e0f2'}} />
                  <span style={{fontSize:12,color:'#8a7a9a',fontWeight:700}}>הגדרות חיבור (למקרה של תקלה)</span>
                  <div style={{flex:1,height:1,background:'#e8e0f2'}} />
                </div>
                <button className="btn btn-ghost" onClick={()=>{ setScreen('server_setup'); setError(''); }} style={{marginTop:10,width:'100%',color:'#46178f',borderColor:'#d8cfee',background:'#faf7ff'}}>⚙️ הגדר כתובת שרת / בדוק חיבור</button>
                <div style={{marginTop:8,fontSize:12,color:'#7a6d8d'}}>אם הטלפון לא מוצא משחק: ודא שהשרת רץ. באותה רשת Wi‑Fi? הזן את ה-IP של המחשב (פורט 3001). ברשתות שונות? הזן כתובת Tunnel ציבורית (https).</div>
                <div style={{marginTop:6,fontSize:11,color:'#9a8fb0',direction:'ltr',wordBreak:'break-all'}}>{'שרת: ' + (getServerUrl() || 'לא הוגדר')}</div>
              </>)}
            </div>
          )}

          {joinStep === 'name' && (
            <div style={{background:'#fff',borderRadius:16,padding:26,boxShadow:'0 10px 30px rgba(0,0,0,0.25)'}}>
              <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,marginBottom:16,flexWrap:'wrap'}}>
                <div style={{background:'#f3effa',borderRadius:10,padding:'10px 14px',fontWeight:900,color:'#46178f',fontSize:20}}>קוד: {pin}</div>
                <div style={{fontSize:13,color:'#6b5a86',fontWeight:700}}>כמעט בפנים 🎉</div>
              </div>
              <h2 style={{margin:'0 0 14px',fontSize:30,fontWeight:900,color:'#2a1a45'}}>איך קוראים לך?</h2>
              <input className="input" value={name} onChange={e=>setName(e.target.value)} placeholder="הכינוי שלך" maxLength={18}
                style={{fontSize:22,fontWeight:700,background:'#f7f4fb',color:'#2a1a45',border:'2px solid #ddd3ea',borderRadius:10}} />
              <div style={{margin:'14px 0 6px',fontSize:13,fontWeight:900,color:'#5a3f86',textAlign:'right'}}>בחר דמות:</div>
              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(52px,1fr))',gap:8,maxHeight:240,overflowY:'auto',padding:'6px 2px',marginBottom:8,background:'#faf7ff',border:'1px solid #ece3f8',borderRadius:12}}>
                {AVATARS.map(e=>(
                  <button key={e} onClick={()=>setAvatarEmoji(e)} aria-label={'דמות '+e} style={{fontSize:30,padding:'8px 0',borderRadius:12,cursor:'pointer',background: avatarEmoji===e?'linear-gradient(180deg,#7b2ff2,#46178f)':'#fff', border: avatarEmoji===e?'2px solid #ffe36a':'2px solid #ece3f8', boxShadow: avatarEmoji===e?'0 0 0 2px rgba(255,227,106,.35), 0 6px 14px rgba(70,23,143,.25)':'0 1px 2px rgba(0,0,0,.04)', transform: avatarEmoji===e?'scale(1.08)':'scale(1)', transition:'transform .12s ease'}}>{e}</button>
                ))}
              </div>
              <label style={{display:'flex',gap:10,alignItems:'flex-start',fontSize:13,color:'#333',textAlign:'right',marginTop:10,lineHeight:1.5,background:'#fff8e6',border:'1px solid #f0d98a',padding:'10px 12px',borderRadius:10}}>
                <input type="checkbox" checked={photoConsent} onChange={e=>{ setPhotoConsent(e.target.checked); if (!e.target.checked) { setAvatarPhoto(null); setPreparedVariants(null); setPhotoProcessing(false); stopCamera(); clearFaceCache(); } }} style={{marginTop:3}} />
                <span><b>סלפי לאפקט מצחיק בסוף המשחק (אופציונלי)</b><br/>ייתכן שהתמונה והגרסה המעובדת יוצגו למשתתפי החדר. אפשר לשחק גם בלי סלפי.</span>
              </label>
              <div style={{display:'flex',alignItems:'center',gap:12,justifyContent:'center',flexWrap:'wrap',opacity:photoConsent?1:0.45,marginTop:12}}>
                <div style={{width:78,height:78,borderRadius:14,overflow:'hidden',background:'#f1ecf8',border:'2px solid #ddd3ea',display:'flex',alignItems:'center',justifyContent:'center',fontSize:36}}>
                  {avatarPhoto ? <img src={avatarPhoto} alt="תמונת פרופיל" style={{width:'100%',height:'100%',objectFit:'cover'}} /> : avatarEmoji}
                </div>
                {!cameraOn ? <button className="btn" disabled={!photoConsent} onClick={startCamera} style={{background:'#46178f',color:'#fff',padding:'10px 14px',fontSize:15,borderRadius:10}}>📷 סלפי (אופציונלי)</button>
                  : <button className="btn" disabled={!photoConsent} onClick={capturePhoto} style={{background:'#26890c',color:'#fff',padding:'10px 14px',fontSize:15,borderRadius:10}}>צלם!</button>}
                {cameraOn && <button className="btn btn-ghost" onClick={stopCamera} style={{padding:'8px 12px',fontSize:14,color:'#555',borderColor:'#ccc'}}>ביטול</button>}
                <label style={{fontSize:13,color:'#555',cursor:photoConsent?'pointer':'not-allowed',textDecoration:'underline'}}>
                  או העלה תמונה
                  <input type="file" accept="image/*" disabled={!photoConsent} style={{display:'none'}} onChange={async (e)=>{ const f=e.target.files?.[0]; if(!f) return; try{ const d=await fileToAvatarDataUrl(f); setAvatarPhoto(d); setPreparedVariants(null); }catch{ setError('לא הצלחתי לטעון את קובץ התמונה.'); } }} />
                </label>
              </div>
              <div style={{marginTop:7,textAlign:'center',fontSize:12,color:'#786b8d'}}>הסלפי ישמש לאפקט מצחיק שיוצג בבית המשפט ובפודיום.</div>
              {avatarPhoto && <div style={{marginTop:8,textAlign:'center',fontSize:13,color: preparedVariants ? '#26890c' : '#8a6d00',fontWeight:800}}>{preparedVariants ? '✅ אפקט הפנים מוכן' : 'הסלפי נקלט — טוענים את מנוע אפקטי הפנים… (בפעם הראשונה זה כמה שניות)'}</div>}
              {cameraOn && (
                <div style={{marginTop:12,borderRadius:12,overflow:'hidden',background:'#000',maxWidth:300,marginInline:'auto'}}>
                  <video ref={videoRef} autoPlay playsInline muted style={{width:'100%',display:'block',transform:'scaleX(-1)'}} />
                </div>
              )}
              {error && <div className="error" style={{marginTop:10}}>{error}</div>}
              <div style={{display:'flex',justifyContent:'space-between',marginTop:18,gap:10}}>
                <button className="btn btn-ghost" onClick={()=>{ stopCamera(); setJoinStep('code'); }} style={{color:'#555',borderColor:'#ccc'}}>חזרה</button>
                <button className="btn" onClick={joinGame} disabled={photoProcessing} style={{background:'#333',color:'#fff',fontSize:20,padding:'12px 22px',borderRadius:10,opacity:photoProcessing ? 0.65 : 1}} aria-label="הצטרף למשחק">{photoProcessing?'מכין את הסלפי…':'יאללה למשחק!'}</button>
              </div>
            </div>
          )}

          {!IS_JOIN_LINK && (<>
            <button className="btn btn-ghost" onClick={goHome} style={{marginTop:16,color:'rgba(255,255,255,0.85)',borderColor:'rgba(255,255,255,0.25)'}}>חזרה למסך הבית</button>
            <div style={{marginTop:24,color:'rgba(255,255,255,0.85)',textAlign:'right',fontSize:14,fontWeight:700,lineHeight:1.9}}>
              <div style={{fontWeight:900,color:'#fff',marginBottom:4,fontSize:16}}>איך מצטרפים?</div>
              <div>1. מקבלים מהמנחה את קוד המשחק</div>
              <div>2. מזינים את הקוד ובוחרים כינוי</div>
              <div>3. מחכים שהמנחה יתחיל</div>
              <div>4. ככל שעונים מהר יותר, צוברים יותר נקודות — הניקוד מחושב לפי זמן התגובה</div>
            </div>
          </>)}
        </div>
      </div>
    </div>
  )

  if (screen === 'player_lobby') return (
    <div className="app quizpop-v11 quizpop-player-lobby" style={{background:'#46178f'}}>
      <div className="screen">
        <div style={{textAlign:'center', width:'min(700px,94vw)'}}>
          <div style={{fontSize:26,color:'rgba(255,255,255,0.85)',fontWeight:700}}>נכנסת!</div>
          <h2 style={{fontSize:'clamp(44px,8vw,72px)',margin:'10px 0',fontWeight:900,color:'#fff'}}>{name}</h2>
          <div style={{fontSize:22,color:'rgba(255,255,255,0.9)'}}>קוד: <b style={{color:'#ffe600'}}>{pin}</b></div>
          <p style={{marginTop:30,fontSize:20,color:'rgba(255,255,255,0.75)',fontWeight:700,animation:'pulse 1.4s ease-in-out infinite'}}>מחכים שהמארח יתחיל... 🌀</p>
          <PhotoConsentRevokeButton visible={photoConsent} onRevoke={revokePhotoConsent} />
          <div style={{marginTop:26,fontSize:64}}>🎮</div>
        </div>
      </div>
    </div>
  )

  if (screen === 'player_courtroom_vote' && playerQuestion) return (
    <div className="app quizpop-v11 quizpop-courtroom-vote quizpop-player-courtroom" style={{background:'#211039'}}>
      <div style={{minHeight:'100dvh',display:'flex',flexDirection:'column',padding:14,position:'relative',zIndex:2,color:'#fff'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10}}>
          <div style={{fontWeight:900,background:'rgba(0,0,0,.24)',padding:'8px 12px',borderRadius:9}}>{playerQuestion.index+1} / {playerQuestion.total}</div>
          <div className={`timer-ring ${playerTimeLeft<=5?'danger':''}`} style={{width:68,height:68}}>{playerTimeLeft}</div>
          <div style={{fontWeight:900,background:'rgba(0,0,0,.24)',padding:'8px 12px',borderRadius:9}}>{name}</div>
        </div>
        <div style={{background:'#fff',color:'#25123d',borderRadius:16,padding:18,margin:'16px 0',textAlign:'center',boxShadow:'0 5px 0 rgba(0,0,0,.25)'}}>
          <div style={{fontSize:13,fontWeight:1000,color:'#875b23'}}>⚖️ שאלת בית משפט</div>
          <div style={{fontSize:'clamp(21px,5vw,30px)',fontWeight:1000,lineHeight:1.3,marginTop:6}}>{playerQuestion.text}</div>
          <div style={{fontSize:13,fontWeight:800,color:'#786b8d',marginTop:8}}>בחר/י משתתף אחר לבדיחה ידידותית — ההצבעה לא מוסיפה ולא מורידה נקודות.</div>
        </div>
        <div style={{fontWeight:1000,fontSize:18,marginBottom:10,textAlign:'center'}}>מי עומד במרכז הפרשה?</div>
        <div style={{flex:1,display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(135px,1fr))',gap:10,alignContent:'start'}}>
          {(playerQuestion.players || []).map((p,i)=><button key={p.id} onClick={()=>castCourtVote(p.id)} disabled={courtVoteSubmitted} style={{minHeight:112,border:0,borderRadius:16,padding:12,background:['#e95b74','#228bd4','#e0a92e','#209e70','#8c61d9','#df7133'][i%6],color:'#fff',fontWeight:1000,fontSize:18,boxShadow:'0 5px 0 rgba(0,0,0,.25)',opacity:courtVoteSubmitted ? 0.65 : 1}}><div style={{fontSize:34}}>{p.avatar || '🙂'}</div>{p.name}</button>)}
        </div>
        {(playerQuestion.players || []).length === 0 && <div style={{textAlign:'center',fontWeight:800,padding:20}}>צריך לפחות משתתף נוסף כדי להצביע.</div>}
        {error && <div className="error" style={{marginTop:10}}>{error}</div>}
      </div>
      <CenteredCountdown value={playerTimeLeft} reducedMotion={reducedMotion} />
      <PhotoConsentRevokeButton visible={photoConsent} onRevoke={revokePhotoConsent} />
    </div>
  )

  if (screen === 'player_question' && playerQuestion) return (
    <div className="app quizpop-v11 quizpop-live-screen quizpop-player-question" style={{background:'#250942'}}>
      {questionIntro && <QuestionIntro intro={questionIntro} brand="QUIZPOP" compact />}
      {activeEvent && <EffectLayers event={activeEvent} reducedMotion={reducedMotion} />}
      {activeEvent && <EventOverlay event={activeEvent} reducedMotion={reducedMotion} compact={compactComboEvent && (screen === 'host_question' || screen === 'player_question' || screen === 'player_wait')} />}
      <div className="qp-player-question-stage" style={{minHeight:'100dvh',display:'flex',flexDirection:'column',padding:10,position:'relative',zIndex:2}}>
        <div className="qp-player-question-top" style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'6px 4px 10px'}}>
          <div style={{fontWeight:900,fontSize:18,color:'#fff',background:'rgba(0,0,0,0.25)',padding:'8px 12px',borderRadius:8}}>{playerQuestion.index+1} / {playerQuestion.total}</div>
          <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4,flexShrink:0}}>
            <div className={`timer-ring ${playerTimeLeft<=5?'danger':''}`} style={{width:74,height:74}}>{playerTimeLeft}</div>
            <div aria-live="off" style={{fontSize:12,fontWeight:900,color:'#ffe66d',textShadow:'0 1px 5px rgba(0,0,0,.7)',whiteSpace:'nowrap'}}>
              {playerLivePoints.toLocaleString('he-IL')} נק׳ {x2Active ? '×2' : ''}
            </div>
          </div>
          <div style={{display:'flex',alignItems:'center',gap:8,maxWidth:'40%'}}>
            {x2Active && <span style={{fontWeight:900,color:'#0a2a00',background:'linear-gradient(180deg,#a8ff4d,#5fd000)',borderRadius:8,padding:'6px 10px',fontSize:14,boxShadow:'0 0 14px rgba(124,255,0,0.7)',animation:'pulse 1s ease-in-out infinite'}}>X2</span>}
            <div style={{fontWeight:800,fontSize:16,color:'#fff',background:'rgba(0,0,0,0.25)',padding:'8px 12px',borderRadius:8,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{name}</div>
          </div>
        </div>

        {bonusOffer && <BonusPanel offer={bonusOffer} onChoose={chooseBonus} avatar={avatarEmoji} compact />}
        {playerQuestion.mode === 'escape' && <div style={{textAlign:'center',color:'#ffe66d',fontWeight:1000,fontSize:14,margin:'3px 0 8px'}}>{playerQuestion.type === 'courtroom' ? '⚖️ הפוגת בית משפט בדרך לאוצר' : `🗝️ חדר בריחה · מנעול ${playerQuestion.lockIndex || 1} מתוך ${playerQuestion.totalLocks || playerQuestion.total}`}</div>}
        {playerQuestion.showQuestion && playerQuestion.text && (
          <div className="qp-player-question-card" style={{background:'#fff',color:'#241039',borderRadius:14,padding:'clamp(12px,2.5vw,22px)',margin:'0 2px 12px',boxShadow:'0 5px 0 rgba(0,0,0,.22)',textAlign:'center',flexShrink:0}}>
            <div style={{fontSize:11,fontWeight:900,letterSpacing:1,color:'#7652a5',marginBottom:5}}>השאלה</div>
            <div style={{fontSize:'clamp(19px,4vw,30px)',fontWeight:900,lineHeight:1.3}}>{playerQuestion.text}</div>
            {playerQuestion.imageUrl && <img src={playerQuestion.imageUrl} alt="תמונה לשאלה" style={{display:'block',maxWidth:'100%',maxHeight:150,objectFit:'contain',margin:'10px auto 0',borderRadius:10}} />}
          </div>
        )}
        <div className="qp-player-question-progress" aria-label={`שאלה ${playerQuestion.index + 1} מתוך ${playerQuestion.total}`}><span>התקדמות במשחק</span><div><i style={{width:`${Math.max(0,Math.min(100,((playerQuestion.index + 1) / Math.max(1, playerQuestion.total)) * 100))}%`}} /></div></div>
        <div className="qp-player-answer-grid" role="group" aria-label="אפשרויות תשובה" style={{flex:1,display:'grid',gridTemplateColumns:'1fr 1fr',gridTemplateRows:'1fr 1fr',gap:10,minHeight:playerQuestion.showQuestion ? 250 : 0}}>
          {playerQuestion.options.map((o,i)=>(
            <button key={i} className={`player-answer-btn c${i}`} aria-label={`תשובה ${i + 1}: ${o.text || SHAPES[i]}`} aria-pressed={picked === i} onClick={()=>answer(i)} disabled={answered || answerLockRef.current}
              style={{borderRadius:8,minHeight:playerQuestion.showQuestion?'112px':'30vh',display:'flex',flexDirection:playerQuestion.showQuestion?'column':'row',gap:playerQuestion.showQuestion?8:0,alignItems:'center',justifyContent:'center',padding:playerQuestion.showQuestion?'12px 10px':0,border:'none',cursor:answered?'wait':'pointer',opacity:answered?0.65:1,boxShadow:'0 4px 0 rgba(0,0,0,0.25)'}}>
              <span style={{fontSize:playerQuestion.showQuestion?'clamp(28px,6vw,48px)':'clamp(52px,10vw,110px)',lineHeight:1,filter:'drop-shadow(0 3px 2px rgba(0,0,0,0.3))',color:'#fff'}}>{SHAPES[i]}</span>
              {playerQuestion.showQuestion && <span style={{fontSize:'clamp(14px,3.2vw,20px)',fontWeight:900,color:'#fff',lineHeight:1.2,overflowWrap:'anywhere'}}>{o.text}</span>}
            </button>
          ))}
        </div>
      </div>
      <CenteredCountdown value={playerTimeLeft} reducedMotion={reducedMotion} />
      <PhotoConsentRevokeButton visible={photoConsent} onRevoke={revokePhotoConsent} />
    </div>
  )

  if (screen === 'player_wait') return (
    <div className="app quizpop-v11 quizpop-player-wait"><PsyBg intense />
      {activeEvent && <EffectLayers event={activeEvent} reducedMotion={reducedMotion} />}
      {activeEvent && <EventOverlay event={activeEvent} reducedMotion={reducedMotion} compact={compactComboEvent && (screen === 'host_question' || screen === 'player_question' || screen === 'player_wait')} />}
      {bonusOffer && <BonusPanel offer={bonusOffer} onChoose={chooseBonus} avatar={avatarEmoji} />}
      <div className="screen">
        <div className="card" style={{textAlign:'center', width:'min(700px,94vw)'}}>
          <div className="player-wait">
            {courtVotedForName ? 'ההצבעה נקלטה! ⚖️' : 'התשובה נקלטה! ✓'}
            <span className="sub">{courtVotedForName ? `בחרת ב־${courtVotedForName}. ההצבעה לא שינתה את הניקוד.` : 'מחכים לשאר השחקנים...'}</span>
          </div>
          <div style={{marginTop:20, fontSize:80}}>{courtVotedForName ? '⚖️🦆' : picked !== null ? SHAPES[picked] : '🌀'}</div>
          <ReactionDock onReact={sendReaction} />
          <div className="qp-reaction-footnote">התגובה תופיע אצל המנחה — בלי לשנות ניקוד 😎</div>
        </div>
      </div>
      <PhotoConsentRevokeButton visible={photoConsent} onRevoke={revokePhotoConsent} />
    </div>
  )

  if (screen === 'player_result' && myResult) {
    const resultQuestion = myResult.question || playerQuestion || {}
    const correctIndex = Number.isInteger(myResult.correctIndex) ? myResult.correctIndex : -1
    const answerOptions = Array.isArray(resultQuestion.options) ? resultQuestion.options : []
    const correctOption = correctIndex >= 0 ? answerOptions[correctIndex] : null
    const chosenOption = Number.isInteger(myResult.choice) ? answerOptions[myResult.choice] : null
    return (
      <div className={`app quizpop-v11 quizpop-player-result kahoot-result ${myResult.correct ? 'is-correct' : 'is-wrong'}`}>
        {activeEvent && <EffectLayers event={activeEvent} reducedMotion={reducedMotion} />}
        {activeEvent && <EventOverlay event={activeEvent} reducedMotion={reducedMotion} compact={compactComboEvent && (screen === 'host_question' || screen === 'player_question' || screen === 'player_wait')} />}
        {bonusOffer && <BonusPanel offer={bonusOffer} onChoose={chooseBonus} avatar={avatarEmoji} />}
        <PhotoConsentRevokeButton visible={photoConsent} onRevoke={revokePhotoConsent} />
        <div className="kahoot-result-layout">
          <div className="kahoot-result-topline">
            <span>{quizTitle}</span>
            <span>שאלה {(resultQuestion.index ?? playerQuestion?.index ?? 0) + 1} / {resultQuestion.total ?? playerQuestion?.total ?? quiz.length}</span>
          </div>
          <div className="kahoot-result-card">
            <div className="quiz-result-mascot" aria-hidden="true">{avatarEmoji || '🦊'}</div>
            <div className={`kahoot-result-mark ${myResult.correct ? 'good' : 'bad'}`}>{myResult.correct ? '✓' : '✕'}</div>
            <div className="kahoot-result-heading">{myResult.correct ? 'תשובה נכונה!' : 'לא הפעם'}</div>
            {resultQuestion.showQuestion && resultQuestion.text && <div className="kahoot-result-question">{resultQuestion.text}</div>}
            <div className="kahoot-result-score">+{Number(myResult.points || 0).toLocaleString('he-IL')} <small>נקודות</small></div>
            {resultQuestion.mode === 'escape' && <div className={`quiz-escape-result ${myResult.correct ? 'opened' : 'locked'}`}>{myResult.correct ? '🔓 פתחת את המנעול!' : '🔒 המנעול נשאר סגור הפעם'}</div>}
            <div className="kahoot-result-total">סה״כ במשחק: <b>{Number(myResult.total || 0).toLocaleString('he-IL')}</b></div>
            {correctOption && (
              <div className="kahoot-correct-answer">
                <div className="kahoot-answer-caption">התשובה הנכונה</div>
                <div className={`kahoot-answer-chip c${correctIndex}`}>
                  <span>{SHAPES[correctIndex]}</span>
                  <b>{correctOption.text || `תשובה ${correctIndex + 1}`}</b>
                </div>
                {chosenOption && !myResult.correct && <div className="kahoot-chosen-answer">בחרת: {chosenOption.text || `אפשרות ${myResult.choice + 1}`}</div>}
              </div>
            )}
            {myResult.streak > 1 && <div className="kahoot-streak-pill">🔥 רצף של {myResult.streak}</div>}
            {myResult.unlockedX2 && <div className="quiz-x2-milestone player">🔥 השלמת 6 תשובות נכונות ברצף · X2 נפתח לשאלה הבאה</div>}
            {myResult.x2Used && <div className="quiz-x2-used">X2 הופעל · הנקודות הוכפלו!</div>}
            {myResult.explanation && <div className="kahoot-result-explanation"><b>הסבר:</b> {myResult.explanation}</div>}
          </div>
          <div className="kahoot-result-wait">המתינו ללוח המובילים במסך הראשי…</div>
          <ReactionDock onReact={sendReaction} compact />
          <div className="qp-reaction-footnote on-result">שלחו תגובה למנחה בלי לעצור את המשחק</div>
        </div>
      </div>
    )
  }

  if (screen === 'player_leaderboard') return (
    <div className={`app quizpop-v11 quizpop-board quiz-board-stage${leaderboardStep >= 1 ? ' is-curtains-open' : ''}`} style={{background:'#250942'}}>
      <div className="quiz-board-curtain left" aria-hidden="true" />
      <div className="quiz-board-curtain right" aria-hidden="true" />
      {leaderboardStep === 0 && fastestOverlay && <EventOverlay event={{ id: `fast-player-${fastestOverlay.id||fastestOverlay.name}`, type:'FASTEST', priority:90, durationMs:1400, name: fastestOverlay.name, ms: fastestOverlay.ms, points: fastestOverlay.points, subtitle: `${fastestOverlay.name||''} · ${((fastestOverlay.ms||0)/1000).toFixed(2)} שניות · +${Number(fastestOverlay.points||0).toLocaleString('he-IL')}` }} reducedMotion={reducedMotion} />}
      <div className="quiz-board-content">
        <header className="quiz-board-header">
          <div className="quiz-board-kicker">QUIZPOP · תוצאות ביניים</div>
          <h2>השחקנים המובילים</h2>
          <div className="quiz-board-subtitle">{leaderboardMeta.question ? `אחרי שאלה ${leaderboardMeta.question}${leaderboardMeta.total ? ` מתוך ${leaderboardMeta.total}` : ''}` : 'דירוג ביניים'}</div>
          {leaderboardMeta.fastest?.name ? <div className="quiz-fastest-round"><span className="quiz-fastest-icon">⚡</span><div><b>המהיר בסבב</b><span>{leaderboardMeta.fastest.name} · {(Math.max(0, leaderboardMeta.fastest.ms || 0) / 1000).toFixed(2)} שניות{Number(leaderboardMeta.fastest.bonus || 0) > 0 ? ` · בונוס מהירות +${Number(leaderboardMeta.fastest.bonus).toLocaleString('he-IL')}` : ''}</span></div>{Number(leaderboardMeta.fastest.bonus || 0) > 0 && <strong>+{Number(leaderboardMeta.fastest.bonus).toLocaleString('he-IL')}</strong>}</div> : <div className="quiz-fastest-round quiet">לא נרשמה תשובה נכונה בסבב הזה</div>}
        </header>
        <div className="quiz-board-list player">
          {leaderboard.slice(0,5).map((p,i)=>{
            const revealRank = i + 2;
            const visible = leaderboardStep >= revealRank;
            const scoreNow = Number(p.score || 0);
            const scoreFrom = Number(leaderboardBefore[p.id] ?? Math.max(0, scoreNow - Number(p.lastPoints || 0)));
            const gained = Math.max(0, scoreNow - scoreFrom);
            return (
            <div key={p.id} className={`quiz-board-row rank-${i+1}${p.id===playerId?' is-me':''}${leaderboardStep===revealRank?' reveal-pop':''}`} style={{opacity: visible ? 1 : 0, transform: visible ? 'translateY(0) scale(1)' : 'translateY(28px) scale(.94)', transition:'opacity .7s ease, transform .7s cubic-bezier(.2,.9,.2,1)'}}>
              <div className="quiz-board-rank">{i===0?'🥇':i===1?'🥈':i===2?'🥉':i+1}</div>
              <div className="quiz-board-avatar">{p.avatar || '🙂'}</div>
              <div className="quiz-board-player"><b>{p.name}{p.id===playerId?' (את/ה)':''}</b><span>בסיבוב האחרון: +<ScoreTicker from={0} to={gained} start={visible} duration={reducedMotion ? 0 : 1350} /></span></div>
              <div className="quiz-board-total"><b><ScoreTicker from={scoreFrom} to={scoreNow} start={visible} duration={reducedMotion ? 0 : 1350} /></b><span>נקודות</span></div>
            </div>
          )})}
          {(() => {
            const myRank = leaderboard.findIndex(p => p.id === playerId) + 1
            const mine = myRank > 5 ? leaderboard[myRank - 1] : null
            const mineFrom = mine ? Number(leaderboardBefore[mine.id] ?? Math.max(0, Number(mine.score || 0) - Number(mine.lastPoints || 0))) : 0
            return mine && leaderboardStep >= 7 ? <div className="quiz-my-rank"><b>המקום שלך: #{myRank}</b><span>{mine.name}</span><strong><ScoreTicker from={mineFrom} to={Number(mine.score || 0)} start={leaderboardStep >= 4} duration={reducedMotion ? 0 : 1100} /> נקודות</strong></div> : null
          })()}
        </div>
        <div className="quiz-board-footer player"><span>{leaderboardStep < 7 ? 'חושפים את הדירוג…' : 'המשחק ממשיך בעוד רגע…'}</span></div>
      </div>
      <PhotoConsentRevokeButton visible={photoConsent} onRevoke={revokePhotoConsent} />
    </div>
  )

  if (screen === 'player_podium') return (
    <div className="app quizpop-v11 quizpop-podium-shell quizpop-player-podium"><PsyBg intense />
      {podiumIntroCount !== null && <FinaleCountdown count={podiumIntroCount} reducedMotion={reducedMotion} />}
      <AudioMixer fxOn={fxOn} musicOn={musicOn} fxVol={fxVol} musicVol={musicVol} setFxOn={setFxOn} setMusicOn={setMusicOn} setFxVol={setFxVol} setMusicVol={setMusicVol} reducedMotion={reducedMotion} setReducedMotion={setReducedMotion} />
      <div className="screen">
        <h2 className="title" style={{fontSize:'clamp(42px,7vw,90px)'}}>{podiumStage < 3 ? 'THE FINAL RESULTS' : 'אלופי המשחק!'}</h2>
        <div className="stage">
          <div className="stage-spot left" />
          <div className="stage-spot right" />
          <Podium players={podium} stage={podiumStage} reducedMotion={reducedMotion} />
          <div className="stage-floor" />
        </div>
        {teams && teams.length > 0 && <div className="card" style={{marginTop:18,width:'min(700px,94vw)'}}><div style={{fontWeight:900,fontSize:20,marginBottom:10,color:'#ffe600',textAlign:'center'}}>דירוג קבוצות</div>{teams.map((t,i)=>(<div key={t.name} className="lb-row"><div className="lb-rank">{i+1}</div><div className="lb-name">{t.name}</div><div className="lb-score">{t.score}</div></div>))}</div>}
        {myFinalFace?.photo ? (
          <div className="card" style={{marginTop:18,width:'min(360px,90vw)',textAlign:'center',background:'linear-gradient(145deg,#fff,#f2e9ff)'}}>
            <div style={{fontWeight:1000,color:'#46178f',fontSize:18,marginBottom:8}}>משהו קטן מחכה לך... 🎁</div>
            <DuckBonkReveal
              originalPhoto={myFinalFace?.originalPhoto || null}
              funnyPhoto={myFinalFace?.photo}
              visible
              reducedMotion={reducedMotion}
              className="player-final-duck-reveal"
              style={{width:170,height:170,margin:'0 auto',borderRadius:18,border:'4px solid #fff',boxShadow:'0 5px 22px rgba(70,23,143,.3)'}}
              alt="ההפתעה המצחיקה שלך"
            />
            <div style={{fontSize:13,color:'#654a8b',fontWeight:800,marginTop:8}}>קיבלת מזכרת מיוחדת 🪄</div>
          </div>
        ) : null}
        <div className="card" style={{marginTop:24, textAlign:'center'}}>
          <div style={{fontSize:24}}>המקום שלך: <b style={{color:'#ffe600'}}>
            {(() => { const i = podium.findIndex(p=>p.id===playerId); return i>=0 ? `#${i+1}` : '-'; })()}
          </b></div>
          <div style={{fontSize:20,color:'var(--muted)', marginTop:6}}>
            ניקוד: {podium.find(p=>p.id===playerId)?.score ?? 0}
          </div>
        </div>
        <div className="host-controls">
          <button className="btn btn-cyan" onClick={()=>setScreen('summary')}>הסיכום שלי</button>
          <button className="btn btn-pink" onClick={goHome}>מסך הבית</button>
        </div>
      </div>
      <PhotoConsentRevokeButton visible={photoConsent} onRevoke={revokePhotoConsent} />
    </div>
  )

  if (screen === 'summary') return (
    <div className="app quizpop-v11 quizpop-summary" style={{background:'#46178f'}}>
      <div className="screen">
        <div style={{width:'min(640px,94vw)'}}>
          <h2 style={{textAlign:'center',fontSize:'clamp(26px,4vw,40px)',fontWeight:900,color:'#fff',margin:'0 0 18px'}}>המשחק שלך במספרים</h2>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10}}>
            <div style={{background:'#fff',borderRadius:12,padding:'16px 18px',textAlign:'center'}}>
              <div style={{fontSize:13,fontWeight:800,color:'#8a7aa8'}}>ניקוד</div>
              <div style={{fontSize:34,fontWeight:900,color:'#46178f'}}>{podium.find(pp=>pp.id===playerId)?.score ?? 0}</div>
            </div>
            <div style={{background:'#fff',borderRadius:12,padding:'16px 18px',textAlign:'center'}}>
              <div style={{fontSize:13,fontWeight:800,color:'#8a7aa8'}}>דיוק</div>
              <div style={{fontSize:34,fontWeight:900,color:'#46178f'}}>{myStatsRef.current.answered ? Math.round((myStatsRef.current.correct/myStatsRef.current.answered)*100) : 0}%</div>
            </div>
            <div style={{background:'#fff',borderRadius:12,padding:'16px 18px',textAlign:'center'}}>
              <div style={{fontSize:13,fontWeight:800,color:'#8a7aa8'}}>זמן תגובה</div>
              <div style={{fontSize:34,fontWeight:900,color:'#46178f'}}>{myStatsRef.current.answered ? (myStatsRef.current.totalMs/myStatsRef.current.answered/1000).toFixed(1) : 0} שנ׳</div>
            </div>
            <div style={{background:'#fff',borderRadius:12,padding:'16px 18px',textAlign:'center'}}>
              <div style={{fontSize:13,fontWeight:800,color:'#8a7aa8'}}>רצף שיא</div>
              <div style={{fontSize:34,fontWeight:900,color:'#46178f'}}>{myStatsRef.current.bestStreak}</div>
            </div>
          </div>
          <div style={{display:'flex',gap:8,flexWrap:'wrap',justifyContent:'center',margin:'16px 0'}}>
            {myStatsRef.current.bestStreak >= 10 && <span style={{background:'rgba(255,230,0,0.18)',color:'#ffe600',borderRadius:999,padding:'6px 12px',fontWeight:900,fontSize:13}}>★ COMBO KING</span>}
            {myStatsRef.current.bestStreak >= 5 && <span style={{background:'rgba(0,229,255,0.15)',color:'#00e5ff',borderRadius:999,padding:'6px 12px',fontWeight:900,fontSize:13}}>⚡ FAST FINGER</span>}
            {myStatsRef.current.answered > 0 && myStatsRef.current.correct === myStatsRef.current.answered && <span style={{background:'rgba(124,255,0,0.15)',color:'#7CFF00',borderRadius:999,padding:'6px 12px',fontWeight:900,fontSize:13}}>◆ PERFECT</span>}
          </div>
          <div style={{display:'flex',gap:10,justifyContent:'center'}}>
            <button className="btn btn-cyan" onClick={()=>{ setScreen('home'); setRole(null); }}>חזרה לבית</button>
            <button className="btn btn-pink" onClick={goHome}>משחק חוזר</button>
          </div>
        </div>
      </div>
    </div>
  )

  return <div className="app quizpop-v11 quizpop-editor-shell"><PsyBg /><EffectLayers event={activeEvent} reducedMotion={reducedMotion} /><div className="screen">טוען...</div></div>
}

export function CenteredCountdown({ value, reducedMotion = false }) {
  if (!(Number(value) > 0 && Number(value) <= 5)) return null
  return (
    <div className={`quiz-central-countdown${reducedMotion ? ' reduced' : ''}`} aria-live="off" aria-label={`${Number(value)} שניות לסיום`}>
      <div className="quiz-central-countdown-ring" />
      <div className="quiz-central-countdown-core">
        <div className="quiz-central-countdown-number" key={value}>{Number(value)}</div>
        <div className="quiz-central-countdown-label">שניות לסיום</div>
      </div>
    </div>
  )
}

function DebugPanel({ onFire }) {
  const types = ['COMBO_6', 'COMBO_8', 'LEGENDARY', 'SPEED_BONUS', 'LAST_SECOND', 'FINAL_SURGE']
  return (
    <div style={{position:'fixed',left:8,bottom:8,zIndex:10010,display:'flex',gap:6,flexWrap:'wrap',background:'rgba(0,0,0,0.65)',padding:8,borderRadius:10}}>
      {types.map(t => <button key={t} onClick={()=>onFire(t)} style={{fontSize:10,padding:'4px 6px',borderRadius:6,cursor:'pointer'}}>{t}</button>)}
    </div>
  )
}

export function X2Burst({ show }) {
  if (!show) return null
  return (
    <div style={{position:'fixed',inset:0,zIndex:10002,pointerEvents:'none',display:'flex',alignItems:'center',justifyContent:'center'}}>
      <div style={{position:'absolute',inset:0,background:'radial-gradient(circle at 50% 45%, rgba(124,255,0,0.35), rgba(0,229,255,0.2) 45%, transparent 75%)',animation:'x2Fade 2.2s ease both'}} />
      <div style={{fontWeight:900,fontSize:'clamp(90px,22vw,200px)',color:'#7CFF00',textShadow:'0 0 30px #7CFF00, 0 0 80px rgba(0,229,255,0.8), 0 10px 0 rgba(0,0,0,0.3)',animation:'x2Pop 2.2s cubic-bezier(.2,.9,.3,1.3) both',fontStyle:'italic'}}>X2!</div>
    </div>
  )
}

function QuestionIntro({ intro, brand = 'QUIZPOP', compact = false }) {
  const n = intro?.index || 1
  const total = intro?.total || 0
  return (
    <div className="qintro" aria-live="polite">
      <div className="qintro-bg" />
      <div className="qintro-inner">
        <div className="qintro-brand">{brand}</div>
        <div className="qintro-logo" aria-hidden="true">
          <span className="qintro-shape s0">?</span>
          <span className="qintro-shape s1">?</span>
          <span className="qintro-shape s2">?</span>
          <span className="qintro-shape s3">?</span>
        </div>
        <div className="qintro-count">שאלה {n}{total ? ` מתוך ${total}` : ''}</div>
        <div className="qintro-ready">{compact ? 'תתכוננו...' : 'מוכנים?'}</div>
        <div className="qintro-bar"><div className="qintro-bar-fill" /></div>
      </div>
    </div>
  )
}

export function BonusPanel({ offer, onChoose, avatar, compact = false }) {
  if (!offer) return null
  return (
    <div style={compact ? {position:'relative',zIndex:12,width:'min(720px,100%)',margin:'0 auto 10px',display:'flex',justifyContent:'center'} : {position:'fixed',left:12,right:12,bottom:12,zIndex:10003,display:'flex',justifyContent:'center'}}>
      <div style={{width:compact?'100%':'min(440px,96vw)',borderRadius:compact?12:16,padding:compact?'9px 12px':'16px 18px',background:'linear-gradient(160deg, rgba(20,10,40,0.97), rgba(60,10,80,0.97))',border:'2px solid rgba(124,255,0,0.6)',boxShadow:'0 0 28px rgba(124,255,0,0.24), 0 8px 24px rgba(0,0,0,0.35)',animation:'popIn .3s ease'}}>

        <div style={{display:'flex',alignItems:'center',gap:compact?8:14}}>
          <div style={{position:'relative',width:compact?38:62,height:compact?38:62,borderRadius:'50%',border:'3px solid #7CFF00',boxShadow:'0 0 18px rgba(124,255,0,0.8)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:compact?20:30,background:'rgba(0,0,0,0.3)'}}>{avatar || '🙂'}</div>
          <div style={{perspective:420}}>
            <div style={{fontWeight:900,fontSize:compact?30:44,lineHeight:1,color:'#7CFF00',textShadow:'none',transform:'rotateY(14deg) rotateX(8deg)',display:'inline-block'}}>6</div>
          </div>
          <div style={{flex:1}}>
            <div style={{fontWeight:900,color:'#fff',fontSize:compact?14:17}}>DOUBLE POINTS!</div>
            <div style={{color:'rgba(255,255,255,0.75)',fontWeight:700,fontSize:compact?11:13}}>תואר: ENERGY OVERLOAD · רצף {offer.streak}</div>
          </div>
        </div>
        <div style={{color:'rgba(255,255,255,0.85)',fontWeight:700,fontSize:compact?11:13,margin:compact?'6px 0':'12px 0'}}>להפעיל X2 על השאלה הבאה? נקודות כפולות אם תענה נכון.</div>
        <div style={{display:'flex',gap:10}}>
          <button onClick={()=>onChoose(true)} style={{flex:1,padding:compact?'9px 8px':'13px 10px',borderRadius:10,border:'none',cursor:'pointer',fontWeight:900,fontSize:17,color:'#0a2a00',background:'linear-gradient(180deg,#a8ff4d,#5fd000)',boxShadow:'0 4px 0 rgba(0,80,0,0.5)'}}>ACTIVATE X2</button>
          <button onClick={()=>onChoose(false)} style={{padding:compact?'9px 12px':'13px 18px',borderRadius:10,cursor:'pointer',fontWeight:900,fontSize:15,color:'#fff',background:'rgba(255,255,255,0.08)',border:'1px solid rgba(255,255,255,0.25)'}}>SKIP</button>
        </div>
        <div style={{marginTop:compact?4:8,color:'rgba(255,255,255,0.5)',fontSize:10,textAlign:'center'}}>הבונוס הבא ייפתח ברצף של {offer.nextAt || (offer.streak + 6)}</div>
      </div>
    </div>
  )
}

function AudioMixer({ fxOn, musicOn, fxVol, musicVol, setFxOn, setMusicOn, setFxVol, setMusicVol, reducedMotion, setReducedMotion }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <div className={`qp-audio-mixer${expanded ? ' is-open' : ''}`} dir="rtl">
      <button className="qp-audio-toggle" type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        <span className="qp-audio-toggle-icon">♫</span>
        <span>בקרת מופע</span>
        <span className="qp-audio-toggle-state">{expanded ? '−' : '+'}</span>
      </button>
      {expanded && (
        <div className="qp-audio-panel">
          <div className="qp-audio-panel-head"><b>הגדרות חוויה</b><button type="button" onClick={() => setExpanded(false)} aria-label="סגירה">×</button></div>
          <label><input type="checkbox" checked={fxOn} onChange={e=>setFxOn(e.target.checked)} /> אפקטים קוליים</label>
          <div className="qp-audio-slider"><span>עוצמת אפקטים</span><input aria-label="עוצמת אפקטים" type="range" min="0" max="1" step="0.05" value={fxVol} onChange={e=>setFxVol(Number(e.target.value))} /></div>
          <label><input type="checkbox" checked={musicOn} onChange={e=>setMusicOn(e.target.checked)} /> מוזיקת רקע</label>
          <div className="qp-audio-slider"><span>עוצמת מוזיקה</span><input aria-label="עוצמת מוזיקה" type="range" min="0" max="1" step="0.05" value={musicVol} onChange={e=>setMusicVol(Number(e.target.value))} /></div>
          <label><input type="checkbox" checked={reducedMotion} onChange={e=>setReducedMotion(e.target.checked)} /> הפחתת תנועה והבהובים</label>
        </div>
      )}
    </div>
  )
}

export function ComboSequenceOverlay({ event, seq, stepIndex }) {
  if (!event || !seq || !seq.length) return null
  const step = seq[Math.min(stepIndex, seq.length-1)]
  const mega = (event.priority||0) >= 75
  return (
    <div style={{position:'fixed',left:'50%',top:18,transform:'translateX(-50%)',zIndex:10000,pointerEvents:'none',width:'min(92vw,760px)'}}>
      <div style={{padding:'10px 14px',borderRadius:16,background:'rgba(0,0,0,0.45)',border:'1px solid rgba(255,255,255,0.2)',backdropFilter:'blur(8px)',boxShadow: mega?'0 0 30px rgba(255,45,149,0.35)':'0 0 18px rgba(0,229,255,0.2)'}}>
        <div style={{display:'flex',justifyContent:'space-between',gap:10,alignItems:'center',marginBottom:8}}>
          <div style={{fontWeight:900,color:'#ffe600',fontSize:14}}>COMBO DIRECTOR {event.streak ? `x${event.streak}` : ''}</div>
          <div style={{fontSize:12,color:'#d7b7ff'}}>מחק {Math.min(stepIndex+1,seq.length)}/{seq.length}</div>
        </div>
        <div style={{height:8,background:'rgba(255,255,255,0.12)',borderRadius:999,overflow:'hidden',marginBottom:8}}>
          <div style={{height:'100%',width:`${((Math.min(stepIndex+1,seq.length))/seq.length)*100}%`,background:'linear-gradient(90deg,#ff2d95,#00e5ff,#ffe600)'}} />
        </div>
        <div style={{fontSize: mega?24:20,fontWeight:900,textAlign:'center',color:'#fff',textShadow:'0 0 18px rgba(255,45,149,0.6)'}}>{step?.text}</div>
        <div style={{marginTop:8,display:'flex',gap:6,justifyContent:'center',flexWrap:'wrap'}}>
          {seq.map((s,i)=>(
            <div key={i} title={s.text} style={{width:10,height:10,borderRadius:999,background:i<=stepIndex?'#00e5ff':'rgba(255,255,255,0.2)',boxShadow:i===stepIndex?'0 0 10px #00e5ff':'none'}} />
          ))}
        </div>
      </div>
    </div>
  )
}

const EVENT_DESIGN = {
  FINAL_10: { tone: 'blue', kicker: 'FINAL PHASE', hero: '10', title: '10 שאלות לסיום!', subtitle: 'המשחק נכנס לישורת האחרונה' },
  FINAL_5: { tone: 'gold', kicker: 'THE FINAL RUN', hero: '5', title: 'מתקרבים לסיום!', subtitle: 'כל תשובה יכולה לשנות את התוצאה' },
  FINAL_QUESTION: { tone: 'violet', kicker: 'ONE LAST CHANCE', hero: '1', title: 'השאלה האחרונה!', subtitle: 'זה הרגע להכריע את המשחק' },
  COMBO_6: { tone: 'gold', kicker: 'STREAK UNLOCKED', hero: '6', title: 'שש תשובות ברצף!', subtitle: 'נפתח לך בונוס נקודות כפולות' },
  POWER_UNLEASHED: { tone: 'orange', kicker: 'POWER UNLEASHED', hero: '5+', title: 'רצף אדיר!', subtitle: 'השחקן נכנס למצב עוצמה' },
  DOMINANCE: { tone: 'red', kicker: 'DOMINANCE', hero: '7', title: 'שליטה מוחלטת!', subtitle: 'שבע תשובות נכונות ברצף' },
  LEGENDARY: { tone: 'gold', kicker: 'LEGENDARY', hero: '10', title: 'רגע אגדי!', subtitle: 'עשר תשובות נכונות ברצף' },
  CINEMATIC_AWAKENING: { tone: 'cyan', kicker: 'STREAK AWAKENING', hero: '3', title: 'הרצף מתחיל!', subtitle: 'שלוש תשובות נכונות ברצף' },
  ENERGY_AWAKENING: { tone: 'cyan', kicker: 'ENERGY AWAKENING', hero: '2', title: 'אנרגיה מתעוררת!', subtitle: 'שתי תשובות נכונות ברצף' },
  COMBO_8: { tone: 'violet', kicker: 'UNSTOPPABLE', hero: '8', title: 'אי אפשר לעצור אותך!', subtitle: 'שמונה תשובות נכונות ברצף' },
  BONUS_X2: { tone: 'gold', kicker: 'BONUS UNLOCKED', hero: 'X2', title: 'בונוס נקודות כפולות!', subtitle: 'החלט אם לקחת את הסיכון' },
  X2_SUCCESS: { tone: 'lime', kicker: 'DOUBLE POINTS', hero: 'X2', title: 'הבונוס הצליח!', subtitle: 'הנקודות הוכפלו' },
  X2_MISSED: { tone: 'red', kicker: 'BONUS LOST', hero: 'X0', title: 'הבונוס לא הצליח', subtitle: 'לא נורא — אפשר לבנות רצף חדש' },
  COMEBACK: { tone: 'blue', kicker: 'COMEBACK', hero: '↑', title: 'מהפך בדירוג!', subtitle: 'התקדמות גדולה במשחק' },
  EPIC_COMEBACK: { tone: 'blue', kicker: 'EPIC COMEBACK', hero: '1', title: 'מהתחתית לפסגה!', subtitle: 'הובלת המשחק התחלפה' },
  OVERTAKE: { tone: 'cyan', kicker: 'OVERTAKE', hero: '↑', title: 'עקיפה!', subtitle: 'הדירוג משתנה' },
  RIVALRY: { tone: 'red', kicker: 'RIVALRY', hero: 'VS', title: 'הקרב על המקום הראשון!', subtitle: 'הפער בין המובילים קטן במיוחד' },
  PERFECT_CROWD: { tone: 'lime', kicker: 'PERFECT CROWD', hero: '✓', title: 'כולם פגעו!', subtitle: 'כל המשתתפים ענו נכון' },
  PERFECT_ROUND: { tone: 'gold', kicker: 'PERFECT ROUND', hero: '★', title: 'סבב מושלם!', subtitle: 'רצף תשובות ללא טעויות' },
  MYSTERY_REVEAL: { tone: 'violet', kicker: 'MYSTERY REVEAL', hero: '?', title: 'אף אחד לא ראה את זה בא!', subtitle: 'השאלה הזאת הפתיעה את כולם' },
  CLUTCH_VICTORY: { tone: 'orange', kicker: 'CLUTCH', hero: '⚡', title: 'ברגע האחרון!', subtitle: 'תשובה מכריעה בשניות האחרונות' },
  LAST_SECOND: { tone: 'orange', kicker: 'LAST SECOND', hero: '⚡', title: 'על הקצה!', subtitle: 'התשובה נקלטה ממש ברגע האחרון' },
  FINAL_STRIKE: { tone: 'red', kicker: 'FINAL STRIKE', hero: '!', title: 'מכת הסיום!', subtitle: 'השאלה האחרונה הכריעה' },
  FINAL_SURGE: { tone: 'violet', kicker: 'FINAL SURGE', hero: '↑', title: 'המתח עולה!', subtitle: 'נכנסים לשלב הסיום' },
  SPEED_LEGEND: { tone: 'cyan', kicker: 'SPEED LEGEND', hero: '⚡', title: 'מהירות מטורפת!', subtitle: 'תשובה מהירה במיוחד' },
  SPEED_BONUS: { tone: 'cyan', kicker: 'SPEED BONUS', hero: '⚡', title: 'מהיר כמו ברק!', subtitle: 'בונוס מהירות' },
  QUICK_THINKER: { tone: 'blue', kicker: 'QUICK THINKER', hero: '✦', title: 'חשיבה מהירה!', subtitle: 'תשובה נכונה בזמן קצר' },
  SOLO_HERO: { tone: 'gold', kicker: 'SOLO HERO', hero: '★', title: 'רק אחד הצליח!', subtitle: 'כל הכבוד על התשובה' },
  STREAK_BROKEN: { tone: 'orange', kicker: 'STREAK BROKEN', hero: '×', title: 'הרצף נשבר', subtitle: 'המשחק עוד פתוח' },
  FASTEST: { tone: 'cyan', kicker: 'FASTEST ANSWER', hero: '⚡', title: 'התשובה המהירה ביותר!', subtitle: '' },
}

export function EventOverlay({ event, reducedMotion = false, compact = false }) {
  if (!event) return null
  const design = EVENT_DESIGN[event.type] || {
    tone: 'violet', kicker: String(event.type || 'SPECIAL EVENT').replaceAll('_', ' '),
    hero: '✦', title: event.title || 'רגע מיוחד!', subtitle: event.subtitle || event.name || 'המשחק ממשיך',
  }
  const subtitle = event.subtitle || (event.type === 'FASTEST' && event.ms ? `${event.name || ''} · ${(event.ms / 1000).toFixed(2)} שניות` : design.subtitle)
  const particles = Array.from({ length: 28 }, (_, index) => index)
  const eventClass = String(event.type || 'event').toLowerCase().replaceAll('_', '-')
  return (
    <div key={event.id} className={`cinematic-overlay tone-${design.tone} event-${eventClass}${compact ? ' compact' : ''}${reducedMotion ? ' reduced' : ''}`} aria-live="polite" role="status">
      <div className="cinematic-backdrop" />
      <div className="cinematic-light cinematic-light-a" />
      <div className="cinematic-light cinematic-light-b" />
      <div className="cinematic-ring cinematic-ring-a" />
      <div className="cinematic-ring cinematic-ring-b" />
      <div className="cinematic-ring cinematic-ring-c" />
      <div className="cinematic-particle-field" aria-hidden="true">
        {particles.map(i => <i key={i} style={{
          '--particle-angle': `${i * (360 / particles.length)}deg`,
          '--particle-delay': `${(i % 7) * -0.13}s`,
          '--particle-size': `${2 + (i % 4)}px`,
          '--particle-radius': `${110 + (i % 8) * 23}px`,
        }} />)}
      </div>
      <div className={`cinematic-card${event.photo ? ' cinematic-card-face' : ''}${['FINAL_10','FINAL_5','FINAL_QUESTION','LEGENDARY','DOMINANCE','POWER_UNLEASHED','COMBO_6','BONUS_X2','X2_SUCCESS','EPIC_COMEBACK'].includes(event.type) ? ' cinematic-card-epic' : ''}`}>
        <div className="cinematic-kicker">{event.kicker || design.kicker}</div>
        {event.photo ? (
          <div className="cinematic-face-frame">
            <img src={event.photo} alt={`תמונת הפתעה מעוותת של ${event.name || 'משתתף'}`} />
          </div>
        ) : (
          <div className="cinematic-hero" key={`${event.id}-hero`}>{event.hero || design.hero}</div>
        )}
        <h2>{event.title || design.title}</h2>
        {subtitle ? <p>{subtitle}</p> : null}
        {event.photo && <div className="cinematic-player-name">{event.name || 'משתתף במשחק'}</div>}
        {!event.photo && Number.isFinite(event.streak) && event.streak > 0 ? <div className="cinematic-event-meta">COMBO ×{event.streak}</div> : null}
        {!event.photo && Number.isFinite(event.points) && event.points > 0 ? <div className="cinematic-event-meta">+{event.points.toLocaleString('he-IL')} נקודות</div> : null}
      </div>
      <div className="cinematic-bottom-glow" />
    </div>
  )
}

export function FastestOverlay({ fastest }) {
  if (!fastest) return null
  return <EventOverlay event={{
    id: `fastest-${fastest.id || fastest.name || fastest.ms}`,
    type: 'FASTEST', priority: 42, durationMs: 2400,
    name: fastest.name, ms: fastest.ms, points: fastest.points,
  }} />
}



// Counts a score up from the start of the round to the new total, so the
// leaderboard shows how many points each player just gained.
function FinaleCountdown({ count, reducedMotion = false }) {
  return <div className={`qp-finale-countdown${reducedMotion ? ' is-reduced' : ''}`}  aria-live="assertive">
    <div className="qp-finale-scanlines" />
    <span className="qp-finale-kicker">QUIZPOP ORIGINAL SHOW</span>
    <h2>הגמר הגדול</h2>
    <div key={count} className="qp-finale-number">{count}</div>
    <p>המקומות ייחשפו אחד אחרי השני</p>
    <div className="qp-finale-progress"><i /></div>
  </div>
}

function ScoreTicker({ from = 0, to = 0, start = true, duration = 1100 }) {
  const [value, setValue] = useState(start ? to : from)
  useEffect(() => {
    if (!start) { setValue(from); return undefined }
    if (duration <= 0 || from === to) { setValue(to); return undefined }
    let raf = 0
    const startedAt = performance.now()
    const step = (now) => {
      const t = Math.min(1, (now - startedAt) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      setValue(Math.round(from + (to - from) * eased))
      if (t < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [from, to, start, duration])
  return <>{Number(value).toLocaleString('he-IL')}</>
}

function PodiumCelebration({ stage = 0, reducedMotion = false }) {
  if (reducedMotion || stage < 1) return null
  const colors = ['#ffd93d', '#ff5cc8', '#6ee7ff', '#b3ff6e', '#ff9b3d', '#c8a2ff']
  const confetti = Array.from({ length: 54 }, (_, i) => ({
    left: (i * 37) % 100,
    delay: ((i * 13) % 44) / 10,
    dur: 3.2 + ((i * 7) % 22) / 10,
    color: colors[i % colors.length],
    w: 6 + (i % 4) * 3,
    h: 10 + (i % 5) * 4,
    drift: ((i % 7) - 3) * 22,
    round: i % 3 === 0,
  }))
  const fireworks = [
    { top: '16%', left: '20%', delay: 0, color: '#ffd93d' },
    { top: '10%', right: '18%', delay: 0.7, color: '#ff5cc8' },
    { top: '30%', left: '48%', delay: 1.3, color: '#6ee7ff' },
    { top: '22%', right: '34%', delay: 1.9, color: '#b3ff6e' },
  ]
  return (
    <div className={`podium-celebration${stage >= 3 ? ' is-final' : ''}`} aria-hidden="true">
      <div className="podium-spotlight s1" />
      <div className="podium-spotlight s2" />
      {stage >= 3 && fireworks.map((f, fi) => (
        <div key={fi} className="fw-burst" style={{ top: f.top, left: f.left, right: f.right, '--fw-color': f.color, animationDelay: `${f.delay}s` }}>
          {Array.from({ length: 12 }, (_, r) => <i key={r} style={{ '--angle': `${r * 30}deg`, animationDelay: `${f.delay}s` }} />)}
        </div>
      ))}
      <div className="podium-confetti">
        {confetti.map((c, i) => (
          <i key={i} style={{ left: `${c.left}%`, animationDelay: `${c.delay}s`, animationDuration: `${c.dur}s`, background: c.color, width: c.w, height: c.round ? c.w : c.h, borderRadius: c.round ? '50%' : 3, '--drift': `${c.drift}px` }} />
        ))}
      </div>
    </div>
  )
}

export function Podium({ players, stage = 4, reducedMotion = false }) {
  const top = (players || []).slice(0, 3)
  const [first, second, third] = [top[0], top[1], top[2]]
  const warpFor = (rank) => `podium-warp-${rank}${reducedMotion ? ' podium-warp-static' : ''}`
  // One big face in the middle of the screen per stage: third, then second,
  // then the champion, and finally the classic three-column podium.
  const spotlight = stage === 1 ? { rank: 3, player: third, medal: '🥉', place: 'מקום שלישי' }
    : stage === 2 ? { rank: 2, player: second, medal: '🥈', place: 'מקום שני' }
    : stage === 3 ? { rank: 1, player: first, medal: '🥇', place: 'מקום ראשון' }
    : null
  const spotlightFace = (player, rank) => {
    if (player?.funnyPhoto) return <img src={player.funnyPhoto} alt={`העיוות המצחיק של ${player?.name || 'משתתף'}`} />
    if (player?.originalPhoto) return <img className={warpFor(rank)} src={player.originalPhoto} alt={`העיוות המצחיק של ${player?.name || 'משתתף'}`} />
    return <span className={`podium-avatar ${warpFor(rank)}`}>{player?.avatar || '🙂'}</span>
  }
  const previousReveals = stage === 2 ? [{ player: third, rank: 3, medal: '🥉', place: 'מקום שלישי' }]
    : stage === 3 ? [{ player: third, rank: 3, medal: '🥉', place: 'מקום שלישי' }, { player: second, rank: 2, medal: '🥈', place: 'מקום שני' }]
    : []
  const card = (player, rank, height, gradient) => {
    const visible = rank === 3 ? stage >= 1 : rank === 1 ? stage >= 2 : stage >= 3
    const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : '🥉'
    // No selfie? The emoji still gets the "funny mirror" treatment so the
    // winner reveal is never a plain avatar.
    const warp = `podium-warp-${rank}${reducedMotion ? ' podium-warp-static' : ''}`
    return (
      <div className={`podium-reveal podium-rank-${rank}${visible && player ? ' is-visible' : ''}`} style={{ opacity: visible && player ? 1 : 0, transform: visible ? 'translateY(0) scale(1)' : 'translateY(32px) scale(.94)' }}>
        <div className="podium-medal">{medal}</div>
        <div className="podium-photo-frame">
          {player?.funnyPhoto
            ? <img className="podium-original" src={player.funnyPhoto} alt={`העיוות המצחיק של ${player?.name || 'משתתף'}`} />
            : player?.originalPhoto
              ? <img className={`podium-original ${warp}`} src={player.originalPhoto} alt={`התמונה המצחיקה של ${player?.name || 'משתתף'}`} />
              : <span className={`podium-avatar ${warp}`}>{player?.avatar || '🙂'}</span>}
        </div>
        <div className="podium-player-name">{player?.name || '---'}</div>
        <div className="podium-player-score">{Number(player?.score || 0).toLocaleString('he-IL')} נקודות</div>
        <div className="podium-column" style={{ height, background: gradient }}><span>{rank}</span></div>
      </div>
    )
  }
  return (
    <>
      <PodiumCelebration stage={stage} reducedMotion={reducedMotion} />
      {spotlight && spotlight.player && (
        <div className={`podium-spotlight-layout stage-${stage}`}>
          {previousReveals.length > 0 && <div className="podium-previous-stack">
            {previousReveals.map((entry) => entry.player ? <div key={`previous-${entry.rank}`} className={`podium-mini-card podium-mini-rank-${entry.rank}`}>
              <div className="podium-mini-photo">{spotlightFace(entry.player, entry.rank)}</div>
              <div className="podium-mini-copy"><strong>{entry.medal} {entry.place}</strong><span>{entry.player.name || '---'} · {Number(entry.player.score || 0).toLocaleString('he-IL')}</span></div>
            </div> : null)}
          </div>}
          <div key={`podium-spot-${stage}`} className={`podium-spotlight-card is-current podium-spotlight-rank-${spotlight.rank}`}>
            <div className="podium-spotlight-medal">{spotlight.medal}</div>
            <div className="podium-spotlight-photo">{spotlightFace(spotlight.player, spotlight.rank)}</div>
            <div className="podium-spotlight-name">{spotlight.player?.name || '---'}</div>
            <div className="podium-spotlight-score">{Number(spotlight.player?.score || 0).toLocaleString('he-IL')} נקודות</div>
            <div className="podium-spotlight-place">{spotlight.place}</div>
          </div>
        </div>
      )}
      {stage >= 4 && (
        <div className="podium-reveal-row">
          {card(second, 2, 175, 'linear-gradient(180deg,#e8efff,#8295bd)')}
          {card(first, 1, 240, 'linear-gradient(180deg,#fff19b,#e7a900)')}
          {card(third, 3, 135, 'linear-gradient(180deg,#ffc49e,#c96936)')}
        </div>
      )}
    </>
  )
}

// Winner images are already placed directly on the podium. Kept as a no-op
// export for older PreviewLab imports, preventing duplicate photo walls.
export function FunnyWall() { return null }