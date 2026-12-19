import { useEffect, useRef, useState } from 'react'
import './index.css'
import EffectLayers from './EffectLayers'
import { EventOverlay, BonusPanel, Podium, SHAPES } from './App'
import { EVENT, makeEvent } from './eventDirector'
import { PRESET_NAMES } from './faceWarp.js'

const FACE_SAMPLES = [
  '27_extreme_wide_grin', '02_round_oversized_eyes', '03_puffed_lips', '05_oversized_nose', '11_stretched_vertical_face',
  '13_double_chin', '14_long_open_mouth', '20_asymmetric_smile', '24_asymmetric_eye_warp', '30_spiral_face_warp',
]
const BASE_PLAYERS = [
  { id: 'demo-1', name: 'מאיר', avatar: '🦊', score: 15780, funnyPhoto: '/assets/face-filter-reference/27_extreme_wide_grin.webp' },
  { id: 'demo-2', name: 'דניאל', avatar: '🐯', score: 12450, funnyPhoto: '/assets/face-filter-reference/02_round_oversized_eyes.webp' },
  { id: 'demo-3', name: 'נועם', avatar: '🐸', score: 11920, funnyPhoto: '/assets/face-filter-reference/11_stretched_vertical_face.webp' },
  { id: 'demo-4', name: 'אורי', avatar: '🐙', score: 10820 },
  { id: 'demo-5', name: 'איתי', avatar: '🦁', score: 9970 },
  { id: 'demo-6', name: 'יונתן', avatar: '🦄', score: 9240 },
]

const EVENTS = [
  { label: 'FINAL 10', type: 'FINAL_10', title: '10 שאלות לסיום!', subtitle: 'המשחק נכנס לישורת האחרונה', priority: 120, durationMs: 3400 },
  { label: 'FINAL 5', type: 'FINAL_5', title: 'מתקרבים לסיום!', subtitle: 'כל תשובה יכולה לשנות את התוצאה', priority: 120, durationMs: 3400 },
  { label: 'FINAL QUESTION', type: 'FINAL_QUESTION', title: 'השאלה האחרונה!', subtitle: 'זה הרגע להכריע את המשחק', priority: 120, durationMs: 3600 },
  { label: 'COMBO ×3', type: EVENT.CINEMATIC_AWAKENING, streak: 3, priority: 75, durationMs: 3000 },
  { label: 'COMBO ×5', type: EVENT.POWER_UNLEASHED, streak: 5, priority: 80, durationMs: 3100 },
  { label: 'COMBO ×6', type: EVENT.COMBO_6, streak: 6, priority: 88, durationMs: 3200 },
  { label: 'COMBO ×7', type: EVENT.DOMINANCE, streak: 7, priority: 85, durationMs: 3200 },
  { label: 'LEGENDARY ×10', type: EVENT.LEGENDARY, streak: 10, priority: 100, durationMs: 3900 },
  { label: 'X2 SUCCESS', type: 'X2_SUCCESS', title: 'הבונוס הצליח!', subtitle: 'הנקודות הוכפלו', points: 2000, priority: 82, durationMs: 2500 },
  { label: 'X2 MISSED', type: 'X2_MISSED', title: 'הבונוס נשרף', subtitle: 'לא נורא — בונים רצף חדש', priority: 68, durationMs: 2500 },
  { label: 'COMEBACK', type: EVENT.EPIC_COMEBACK, priority: 90, durationMs: 3000 },
  { label: 'CLUTCH', type: EVENT.CLUTCH_VICTORY, priority: 92, durationMs: 3000 },
  { label: 'RIVALRY', type: EVENT.RIVALRY, priority: 40, durationMs: 2800 },
  { label: 'PERFECT CROWD', type: EVENT.PERFECT_CROWD, priority: 58, durationMs: 2800 },
  { label: 'PERFECT ROUND', type: EVENT.PERFECT_ROUND, priority: 76, durationMs: 3000 },
  { label: 'MYSTERY DROP', type: EVENT.MYSTERY_REVEAL, priority: 55, durationMs: 2800 },
  { label: 'SPEED LEGEND', type: EVENT.SPEED_LEGEND, priority: 62, durationMs: 2800 },
  { label: 'FINAL SURGE', type: EVENT.FINAL_SURGE, priority: 56, durationMs: 2800 },
  { label: 'FASTEST ANSWER', type: 'FASTEST', title: 'התשובה המהירה ביותר!', subtitle: 'מאיר · 0.84 שניות', name: 'מאיר', ms: 840, priority: 42, durationMs: 2600 },
]

function buttonStyle(active = false, primary = false) {
  return {
    width: '100%', textAlign: 'right', cursor: 'pointer', borderRadius: 10, padding: '10px 12px',
    fontWeight: 900, fontSize: 13, color: active || primary ? '#fff' : '#38245c',
    background: active || primary ? 'linear-gradient(135deg,#5520a3,#8b42d8)' : '#f6f2fc',
    border: active || primary ? '1px solid #8d5bd5' : '1px solid #e6ddf4',
    boxShadow: active ? '0 0 0 2px rgba(139,66,216,.16)' : 'none',
  }
}

function EventButtonGroup({ title, children }) {
  return <section style={{ marginBottom: 16 }}>
    <h3 style={{ margin: '0 0 8px', color: '#352052', fontSize: 14 }}>{title}</h3>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>{children}</div>
  </section>
}

export default function PreviewLab() {
  const [event, setEvent] = useState(null)
  const [bonusOffer, setBonusOffer] = useState(null)
  const [players, setPlayers] = useState(BASE_PLAYERS)
  const [podiumStage, setPodiumStage] = useState(0)
  const [showPodium, setShowPodium] = useState(false)
  const [view, setView] = useState('both')
  const [phoneMode, setPhoneMode] = useState(false)
  const [showFaces, setShowFaces] = useState(false)
  const [selectedFace, setSelectedFace] = useState(FACE_SAMPLES[0])
  const [lastTriggered, setLastTriggered] = useState('')
  const timers = useRef([])

  const later = (fn, ms) => {
    const id = setTimeout(fn, ms)
    timers.current.push(id)
    return id
  }
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = [] }

  useEffect(() => () => clearTimers(), [])

  const reset = () => {
    clearTimers()
    setEvent(null); setBonusOffer(null); setShowPodium(false); setPodiumStage(0); setShowFaces(false); setLastTriggered('')
    setPlayers(BASE_PLAYERS.map(player => ({ ...player })))
  }

  const trigger = (preset) => {
    clearTimers()
    setBonusOffer(null)
    setShowPodium(false)
    const context = { playerId: 'demo-1', name: 'מאיר', score: players[0]?.score || 0, index: 4, ...preset }
    const generated = Object.values(EVENT).includes(preset.type)
      ? makeEvent(preset.type, context)
      : { id: `${preset.type}-${Date.now()}`, ...preset }
    setEvent({ durationMs: 3000, ...generated, ...preset, id: `${preset.type}-${Date.now()}` })
    setLastTriggered(preset.label || preset.type)
    later(() => setEvent(null), Math.max(1600, Number(preset.durationMs) || 3000))
  }

  const triggerBonus = () => {
    const preset = EVENTS.find(item => item.type === EVENT.COMBO_6)
    trigger(preset)
    later(() => setBonusOffer({ streak: 6, nextAt: 12 }), 3650)
  }

  const chooseBonus = (activate) => {
    setBonusOffer(null)
    trigger({
      type: activate ? 'X2_SUCCESS' : 'X2_MISSED',
      label: activate ? 'X2 activated' : 'X2 skipped',
      title: activate ? 'X2 הופעל!' : 'בחרת לוותר על הבונוס',
      subtitle: activate ? 'השאלה הבאה שווה פי שניים אם תענה נכון' : 'הרצף נשמר. ממשיכים לשאלה הבאה.',
      priority: 80,
      durationMs: 2500,
    })
  }

  const revealPodium = () => {
    clearTimers()
    setEvent(null); setBonusOffer(null); setShowFaces(false); setPodiumStage(0); setShowPodium(true)
    later(() => setPodiumStage(1), 1200) // 3rd place
    later(() => setPodiumStage(2), 2700) // 1st place
    later(() => setPodiumStage(3), 4200) // 2nd place
  }


  const sortedPlayers = [...players].sort((a, b) => b.score - a.score)

  return (
    <div className="app preview-lab-page" style={{ minHeight: '100vh', background: '#f4f0fb', color: '#24163d' }}>
      {event && <EffectLayers event={event} />}
      {event && <EventOverlay event={event} />}
      {bonusOffer && !event && <BonusPanel offer={bonusOffer} onChoose={chooseBonus} avatar={players[0]?.avatar} />}
      <div style={{ maxWidth: 1540, margin: '0 auto', padding: '14px 16px 42px' }}>
        <header style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
          <div style={{ fontSize: 25, fontWeight: 1000, color: '#46178f' }}>QUIZPOP <span style={{ color: '#ff2d95' }}>PREVIEW LAB</span></div>
          <span style={{ background: '#ff2d95', color: '#fff', borderRadius: 999, padding: '4px 11px', fontWeight: 900, fontSize: 11 }}>DEMO MODE</span>
          <span style={{ color: '#84769b', fontSize: 12, fontWeight: 700 }}>תצוגת בדיקה בלבד · ללא שרת · ללא מצלמה</span>
          <div style={{ marginInlineStart: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {['both', 'host', 'player'].map(key => <button key={key} onClick={() => setView(key)} style={buttonStyle(view === key)}>{key === 'both' ? 'שני המסכים' : key === 'host' ? 'מסך מנחה' : 'מסך משתתף'}</button>)}
            <button onClick={() => setPhoneMode(value => !value)} style={buttonStyle(phoneMode)}> {phoneMode ? 'מסך מלא' : 'מסך צר'} </button>
            <button onClick={reset} style={{ ...buttonStyle(false, true), width: 'auto' }}>איפוס</button>
          </div>
        </header>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(250px,300px) minmax(0,1fr)', gap: 14, alignItems: 'start' }}>
          <aside style={{ background: '#fff', borderRadius: 16, padding: 14, border: '1px solid #e7def3', boxShadow: '0 8px 28px rgba(40,20,70,.06)' }}>
            <h2 style={{ margin: '0 0 12px', fontSize: 19, color: '#35165b' }}>הפעלת אפקטים</h2>
            <EventButtonGroup title="רצפים ובונוסים">
              {EVENTS.slice(3, 10).map(preset => <button key={preset.label} onClick={() => trigger(preset)} style={buttonStyle(lastTriggered === preset.label)}>{preset.label}</button>)}
              <button onClick={triggerBonus} style={buttonStyle(false, true)}>הצג בחירת בונוס X2</button>
            </EventButtonGroup>
            <EventButtonGroup title="ספירה לאחור">
              {EVENTS.slice(0, 3).map(preset => <button key={preset.label} onClick={() => trigger(preset)} style={buttonStyle(lastTriggered === preset.label)}>{preset.label}</button>)}
            </EventButtonGroup>
            <EventButtonGroup title="אירועים מיוחדים">
              {EVENTS.slice(10).map(preset => <button key={preset.label} onClick={() => trigger(preset)} style={buttonStyle(lastTriggered === preset.label)}>{preset.label}</button>)}
            </EventButtonGroup>
            <EventButtonGroup title="תוצאות וזוכים">
              <button onClick={revealPodium} style={buttonStyle(showPodium, true)}>חשיפת זוכים: 3 → 1 → 2</button>
              <button onClick={() => { setShowPodium(false); setShowFaces(value => !value); }} style={buttonStyle(showFaces)}>הצג 30 סגנונות עיוות</button>
              <button onClick={() => { setShowPodium(false); setEvent(null); setBonusOffer(null); }} style={buttonStyle(false)}>סגור אפקט פתוח</button>
            </EventButtonGroup>
            <div style={{ fontSize: 12, color: '#837598', lineHeight: 1.6, borderTop: '1px solid #eee7f5', paddingTop: 10 }}>
              האירועים בתצוגה משתמשים באותם רכיבי אפקט של המשחק. לחיצה על אפקט חדש מחליפה את הקודם כדי שלא יהיו חלונות חופפים.
            </div>
          </aside>

          <main style={{ minWidth: 0 }}>
            {showPodium ? (
              <section style={{ minHeight: 560, borderRadius: 18, padding: '25px 14px 0', textAlign: 'center', overflow: 'hidden', position: 'relative', background: 'radial-gradient(circle at 50% 5%,#6137a1,#230a49 60%,#120526)', border: '1px solid rgba(255,255,255,.25)' }}>
                <div style={{ color: '#fff', fontSize: 12, letterSpacing: 3, fontWeight: 900 }}>THE GRAND FINALE</div>
                <h2 style={{ color: '#ffe77a', fontSize: 'clamp(28px,4vw,46px)', margin: '8px 0 0', fontWeight: 1000 }}>הזוכים הגדולים</h2>
                <p style={{ color: 'rgba(255,255,255,.75)', margin: '6px 0 0', fontWeight: 700 }}>חשיפה הדרגתית: מקום שלישי, ראשון, שני</p>
                <Podium players={sortedPlayers} stage={podiumStage} />
                <div style={{ color: '#fff', fontWeight: 900, padding: 18 }}>{podiumStage === 0 ? 'מכינים את הבמה…' : podiumStage === 1 ? 'מקום שלישי!' : podiumStage === 2 ? 'המנצח נחשף!' : 'גם המקום השני על הפודיום!'}</div>
                <button onClick={revealPodium} style={{ ...buttonStyle(false, true), width: 'auto', margin: '10px auto' }}>הפעל מחדש חשיפה</button>
              </section>
            ) : showFaces ? (
              <section style={{ background: '#fff', borderRadius: 18, padding: 18, border: '1px solid #e7def3' }}>
                <div style={{ fontSize: 22, fontWeight: 1000, color: '#35165b', marginBottom: 5 }}>30 סגנונות עיוות גאומטרי</div>
                <div style={{ color: '#7b6a94', fontSize: 13, marginBottom: 14 }}>ללא אביזרים — רק שינויי צורה של הפנים.</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(112px,1fr))', gap: 9 }}>
                  {PRESET_NAMES.map(preset => <button key={preset} onClick={() => setSelectedFace(preset)} style={{ border: selectedFace === preset ? '3px solid #8b42d8' : '1px solid #e7def3', borderRadius: 12, padding: 6, background: selectedFace === preset ? '#f6efff' : '#fff', cursor: 'pointer' }}>
                    <img src={`/assets/face-filter-reference/${preset}.webp`} alt={preset} style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 8, display: 'block' }} />
                    <div style={{ fontSize: 10, fontWeight: 800, color: '#493162', marginTop: 5, overflowWrap: 'anywhere' }}>{preset.replace(/^\d+_/, '').replaceAll('_', ' ')}</div>
                  </button>)}
                </div>
              </section>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 14, alignItems: 'stretch', flexWrap: 'wrap' }}>
                  {view !== 'player' && <section style={{ flex: '1 1 480px', minWidth: 0, background: '#46178f', borderRadius: 16, padding: 14, boxShadow: '0 10px 28px rgba(30,10,60,.18)', position: 'relative' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#fff', marginBottom: 12 }}><b>HOST SCREEN · LIVE QUIZ</b><span style={{ fontSize: 12, opacity: .8 }}>שאלה 7 / 15 · 18 שניות</span></div>
                    <div style={{ background: '#fff', color: '#24163d', borderRadius: 12, minHeight: 130, padding: 25, display: 'grid', placeItems: 'center', textAlign: 'center', fontWeight: 1000, fontSize: 'clamp(22px,3vw,34px)', boxShadow: '0 4px 0 rgba(0,0,0,.12)' }}>איזה כוכב לכת הוא הגדול ביותר במערכת השמש?</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
                      {['שבתאי', 'מאדים', 'צדק', 'נוגה'].map((answer, index) => <div key={answer} style={{ minHeight: 92, display: 'flex', alignItems: 'center', gap: 12, padding: 16, borderRadius: 10, color: '#fff', fontWeight: 1000, fontSize: 22, background: ['#e73666','#1687db','#d9a20e','#24a55b'][index], boxShadow: '0 4px 0 rgba(0,0,0,.18)' }}><span style={{ fontSize: 30 }}>{SHAPES[index]}</span>{answer}</div>)}
                    </div>
                    <div style={{ color: 'rgba(255,255,255,.72)', textAlign: 'center', padding: '12px 0 2px', fontWeight: 800, fontSize: 12 }}>השאלה והתשובות נשארות גלויות גם כשהאפקטים מסתיימים</div>
                  </section>}
                  {view !== 'host' && <section style={{ flex: phoneMode ? '0 1 320px' : '0 1 360px', width: phoneMode ? 'min(340px,100%)' : undefined, minWidth: 240, margin: phoneMode ? '0 auto' : undefined, background: '#201037', borderRadius: 20, padding: 12, border: '5px solid #171020', boxShadow: '0 10px 28px rgba(30,10,60,.18)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#fff', fontSize: 12, fontWeight: 900, marginBottom: 12 }}><span>PLAYER / PHONE</span><span>00:18</span></div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      {SHAPES.map((shape, index) => <div key={shape} style={{ height: 132, display: 'grid', placeItems: 'center', borderRadius: 10, background: ['#e73666','#1687db','#d9a20e','#24a55b'][index], color: '#fff', fontSize: 60, fontWeight: 1000 }}>{shape}</div>)}
                    </div>
                    <div style={{ color: '#fff', textAlign: 'center', marginTop: 12, fontWeight: 900 }}>בחר תשובה בטלפון</div>
                  </section>}
                </div>
                <section style={{ background: '#fff', borderRadius: 16, padding: 14, marginTop: 14, border: '1px solid #e7def3' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><b style={{ color: '#35165b' }}>שחקנים לדוגמה ולוח תוצאות כל 3 שאלות</b><span style={{ fontSize: 12, color: '#8a7aa8' }}>האווטאר בלבד — בלי תמונת מצלמה</span></div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 8, marginTop: 10 }}>
                    {sortedPlayers.slice(0, 6).map((player, index) => <div key={player.id} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: 9, borderRadius: 10, background: index === 0 ? '#fff6d6' : '#f7f3fc' }}><b style={{ color: '#46178f' }}>{index + 1}</b><span style={{ fontSize: 25 }}>{player.avatar}</span><span style={{ flex: 1, fontWeight: 900, overflow: 'hidden', textOverflow: 'ellipsis' }}>{player.name}</span><b>{player.score.toLocaleString('he-IL')}</b></div>)}
                  </div>
                </section>
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  )
}
