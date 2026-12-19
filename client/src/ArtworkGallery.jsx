import { useMemo, useState } from 'react'
import './cinematic-art-gallery.css'

const ROOT = '/assets/generated-designs'
const stageArt = [
  ['במת הבית', '/assets/cinematic/quizpop-arena-home.webp', 'רקע חי למסך הבית'],
  ['כניסה והמתנה', '/assets/cinematic/quizpop-player-entry.webp', 'רקע חי להצטרפות ולובי'],
  ['במת השאלה', '/assets/cinematic/quizpop-question-platform.webp', 'רקע חי לשאלה ולתשובות'],
  ['חשיפת תשובות', '/assets/cinematic/quizpop-answer-chamber.webp', 'רקע חי לגרפי התשובות'],
  ['לוח המובילים', '/assets/cinematic/quizpop-champion-screen.webp', 'רקע חי לטבלת המובילים'],
  ['מסך הפודיום', '/assets/cinematic/quizpop-winners-podium.webp', 'במה חיה לשמות ולניקוד'],
  ['בית המשפט', '/assets/cinematic/quizpop-courtroom-gavel.webp', 'רקע חי לסבב בית המשפט'],
  ['חדר הבריחה', '/assets/cinematic/quizpop-escape-portal.webp', 'רקע חי למצב חדר הבריחה'],
  ['במת הווילונות', '/assets/cinematic/quizpop-curtain-stage.webp', 'רקע חי לפתיחת הווילונות'],
  ['פודיום ריק', '/assets/cinematic/quizpop-victory-podium-empty.webp', 'תמונה נקייה לשילוב נתונים דינמיים'],
  ['פודיום לדוגמה', '/assets/cinematic/quizpop-victory-podium-showcase.webp', 'המחשה סטטית בלבד, לא נתוני משחק'],
]

const boards = [
  { id: 'stage-environments', title: 'תמונת הבמות המקורית', note: 'תשעה עיצובים נקיים ללא שמות או ניקוד לדוגמה', cols: 3, rows: 3, src: `${ROOT}/originals/stage-environments-original.png` },
  { id: 'quizpop-board-a', title: 'לוח עיצובים ראשון', note: 'תצוגת קונספט מלאה עם מסכי בית, חדר, שאלות, דירוגים ובית משפט', cols: 3, rows: 3, src: `${ROOT}/originals/quizpop-board-a-original.png` },
  { id: 'quizpop-board-b', title: 'לוח עיצובים שני', note: 'תצוגת קונספט מורחבת של מסכי המשחק, התוצאות וההגדרות', cols: 4, rows: 4, src: `${ROOT}/originals/quizpop-board-b-original.png` },
  { id: 'quizpop-board-c', title: 'לוח עיצובים שלישי', note: 'גרסה נוספת של מסכי המשחק והגמר', cols: 3, rows: 3, src: `${ROOT}/originals/quizpop-board-c-original.png` },
]

const referencePanels = boards.flatMap(board =>
  Array.from({ length: board.rows * board.cols }, (_, index) => {
    const row = Math.floor(index / board.cols) + 1
    const col = (index % board.cols) + 1
    return {
      id: `${board.id}-${row}-${col}`,
      board: board.title,
      title: `מסך ${row}.${col}`,
      src: `${ROOT}/${board.id}-panel-${String(row).padStart(2, '0')}-${String(col).padStart(2, '0')}.webp`,
    }
  })
)

export default function ArtworkGallery({ onBack }) {
  const [selected, setSelected] = useState(null)
  const totalAssets = useMemo(() => stageArt.length + boards.length + referencePanels.length, [])

  return (
    <div className="qp-art-gallery" dir="rtl">
      <header className="qp-art-gallery__header">
        <button className="qp-art-gallery__back" onClick={onBack}>← חזרה לתוכנה</button>
        <div className="qp-art-gallery__brand"><span>QUIZPOP</span><small>CINEMATIC ART VAULT</small></div>
        <div className="qp-art-gallery__count">{totalAssets} פריטי עיצוב</div>
      </header>

      <main className="qp-art-gallery__main">
        <section className="qp-art-gallery__hero">
          <div className="qp-art-gallery__eyebrow">THE VISUAL COLLECTION</div>
          <h1>כל העיצובים במקום אחד</h1>
          <p>כאן נמצאים גם הרקעים שמפעילים את מסכי המשחק וגם לוחות ההמחשה המלאים שנוצרו. התמונות עם נתוני דוגמה מוצגות כהשראה בלבד, כדי שלא יחליפו שמות, קודים וניקוד אמיתיים בזמן משחק.</p>
          <div className="qp-art-gallery__hero-stats"><b>4</b><span>לוחות מקור</span><i></i><b>43</b><span>חיתוכי מסכים</span><i></i><b>9</b><span>רקעים שמחוברים למשחק</span></div>
        </section>

        <section className="qp-art-gallery__section">
          <div className="qp-art-gallery__section-head"><div><span>GAME ART ASSETS</span><h2>רקעים ונכסי במה של המשחק</h2></div><p>תשעת הרקעים הראשיים מחוברים למסכים; תמונות הפודיום הנוספות הן וריאציות הדגמה.</p></div>
          <div className="qp-art-gallery__stage-grid">
            {stageArt.map(([title, src, note]) => <button className="qp-art-gallery__stage-card" key={src + title} onClick={() => setSelected({ title, src, note })}>
              <img src={src} alt={title} loading="lazy" />
              <span>{title}</span><small>{note}</small>
            </button>)}
          </div>
        </section>

        <section className="qp-art-gallery__section">
          <div className="qp-art-gallery__section-head"><div><span>ORIGINAL GENERATED BOARDS</span><h2>שלושת לוחות המסכים המלאים</h2></div><p>לחץ על תמונה כדי לפתוח אותה בגודל מלא.</p></div>
          <div className="qp-art-gallery__board-grid">
            {boards.map(board => <button key={board.id} className="qp-art-gallery__board-card" onClick={() => setSelected({ title: board.title, note: board.note, src: board.src })}>
              <img src={board.src} alt={board.title} loading="lazy" />
              <span>{board.title}</span><small>{board.note}</small>
            </button>)}
          </div>
        </section>

        <section className="qp-art-gallery__section">
          <div className="qp-art-gallery__section-head"><div><span>ALL INDIVIDUAL PANELS</span><h2>כל המסכים מתוך לוחות ההמחשה</h2></div><p>43 תמונות נפרדות — אפשר לפתוח כל אחת.</p></div>
          <div className="qp-art-gallery__panel-grid">
            {referencePanels.map(panel => <button key={panel.id} className="qp-art-gallery__panel-card" onClick={() => setSelected({ title: `${panel.board} · ${panel.title}`, note: 'תמונת המחשה סטטית; בזמן משחק התוכן נבנה מנתוני החדר.', src: panel.src })}>
              <img src={panel.src} alt={`${panel.board} ${panel.title}`} loading="lazy" />
              <span>{panel.title}</span><small>{panel.board}</small>
            </button>)}
          </div>
        </section>
        <footer className="qp-art-gallery__footer">התמונות עם טקסט, QR, שמות או ניקוד לדוגמה נשארות בגלריה. במשחק עצמו מוצגים הנתונים האמיתיים מעל רקעי הבמה הנקיים.</footer>
      </main>

      {selected && <div className="qp-art-gallery__lightbox" role="dialog" aria-modal="true" aria-label={selected.title} onClick={() => setSelected(null)}>
        <div className="qp-art-gallery__lightbox-inner" onClick={event => event.stopPropagation()}>
          <button className="qp-art-gallery__close" onClick={() => setSelected(null)} aria-label="סגור">×</button>
          <img src={selected.src} alt={selected.title} />
          <div><b>{selected.title}</b><p>{selected.note}</p></div>
        </div>
      </div>}
    </div>
  )
}
