// Directed 10-step combo sequences for key combo levels.
// Each step is shown sequentially; total duration stays short so it doesn't block answering.
export const COMBO_SEQUENCES = {
  2: [
    { t:0,    ms:350, text:'זוהר ראשון מתעורר', kind:'spark' },
    { t:350,  ms:500, text:'הילה נבנית סביב השחקן', kind:'aura' },
    { t:850,  ms:450, text:'המספר 2 מופיע', kind:'number', num:2 },
    { t:1300, ms:450, text:'טעינת אנרגיה מתחילה', kind:'charge' },
    { t:1750, ms:450, text:'מד הקומבו מתמלא', kind:'hud' },
    { t:2200, ms:400, text:'פולס צליל אישי', kind:'sfx' },
    { t:2600, ms:400, text:'חזרה חלקה למשחק', kind:'flow' },
    { t:3000, ms:350, text:'האנרגיה נשארת פעילה', kind:'glow' },
    { t:3350, ms:350, text:'מומנטום נוצר...', kind:'beat' },
    { t:3700, ms:300, text:'מוכן לשלב הבא', kind:'end' },
  ],
  3: [
    { t:0,    ms:300, text:'המסך מגיב להצלחה', kind:'flash' },
    { t:300,  ms:450, text:'זום קולנועי אל השחקן', kind:'camera' },
    { t:750,  ms:500, text:'גל אנרגיה מתפשט', kind:'wave' },
    { t:1250, ms:550, text:'טבעת אנרגיה 3D מסתובבת', kind:'ring' },
    { t:1800, ms:450, text:'חלקיקים מתפוצצים', kind:'particles' },
    { t:2250, ms:350, text:'הבזקי תאורה צבעוניים', kind:'light' },
    { t:2600, ms:600, text:'PERFECT STREAK', kind:'title' },
    { t:3200, ms:450, text:'צליל בס + ניצחון', kind:'sfx' },
    { t:3650, ms:500, text:'המספר 3 מופיע בתלת־ממד', kind:'number', num:3 },
    { t:4150, ms:450, text:'מעבר חלק חזרה לחידון', kind:'end' },
  ],
  5: [
    { t:0,    ms:250, text:'POWER UNLEASHED', kind:'flash' },
    { t:250,  ms:450, text:'הילה חזקה יותר מתפרצת', kind:'aura' },
    { t:700,  ms:500, text:'התפרצות אנרגיה בצבע ייחודי', kind:'burst' },
    { t:1200, ms:500, text:'תואר אישי: COMBO KING', kind:'title' },
    { t:1700, ms:500, text:'רצף חלקיקים תלת־ממדי', kind:'particles' },
    { t:2200, ms:450, text:'צליל כוח חדש נכנס', kind:'sfx' },
    { t:2650, ms:450, text:'הדגשה בלוח התוצאות', kind:'leaderboard' },
    { t:3100, ms:450, text:'טבעת כפולה מסתחררת', kind:'ring' },
    { t:3550, ms:450, text:'המספר 5 בוהק', kind:'number', num:5 },
    { t:4000, ms:400, text:'הדמות במצב טורבו', kind:'end' },
  ],
  6: [
    { t:0,    ms:300, text:'ENERGY OVERLOAD', kind:'flash' },
    { t:300,  ms:450, text:'שישה ברצף – שער האנרגיה נפתח', kind:'ring' },
    { t:750,  ms:500, text:'המספר 6 נבנה בתלת־ממד', kind:'number', num:6 },
    { t:1250, ms:500, text:'הילה זהובה סביב האווטאר', kind:'aura' },
    { t:1750, ms:450, text:'פולס צליל עוצמתי', kind:'sfx' },
    { t:2200, ms:500, text:'DOUBLE POINTS READY', kind:'title' },
    { t:2700, ms:450, text:'מסגרת זוהרת ננעלת', kind:'hud' },
    { t:3150, ms:450, text:'הבחירה שלך: X2 או דילוג', kind:'charge' },
    { t:3600, ms:400, text:'האנרגיה נשמרת לשאלה הבאה', kind:'glow' },
    { t:4000, ms:400, text:'חזרה למשחק', kind:'end' },
  ],
  7: [
    { t:0,    ms:300, text:'DOMINANCE MODE', kind:'flash' },
    { t:300,  ms:500, text:'רקע המשחק משתנה זמנית', kind:'bg' },
    { t:800,  ms:550, text:'טבעת אנרגיה ענקית', kind:'ring' },
    { t:1350, ms:500, text:'תאורה דינמית מגיבה', kind:'light' },
    { t:1850, ms:500, text:'הכרזה על רצף ההצלחות', kind:'title' },
    { t:2350, ms:450, text:'פולס מצלמה חזק', kind:'shake' },
    { t:2800, ms:450, text:'הדגשה מיוחדת למנחה', kind:'hud' },
    { t:3250, ms:450, text:'שכבת סאונד מתעצמת', kind:'sfx' },
    { t:3700, ms:500, text:'המספר 7 זוהר', kind:'number', num:7 },
    { t:4200, ms:400, text:'שליטה מוחלטת בזירה', kind:'end' },
  ],
  10: [
    { t:0,    ms:350, text:'LEGENDARY ASCENSION', kind:'flash' },
    { t:350,  ms:600, text:'השחקן הופך למרכז הבמה', kind:'spotlight' },
    { t:950,  ms:600, text:'פיצוץ אור מרשים', kind:'burst' },
    { t:1550, ms:600, text:'מערבולת חלקיקים', kind:'vortex' },
    { t:2150, ms:550, text:'טבעת אנרגיה ענקית', kind:'ring' },
    { t:2700, ms:500, text:'תואר LEGENDARY נחשף', kind:'title' },
    { t:3200, ms:500, text:'מוזיקת ניצחון ייחודית', kind:'sfx' },
    { t:3700, ms:500, text:'הדגשה בטבלת הדירוג', kind:'leaderboard' },
    { t:4200, ms:500, text:'המספר 10 אגדי', kind:'number', num:10 },
    { t:4700, ms:500, text:'רגע שייזכר במשחק', kind:'end' },
  ],
};

export function getComboSequence(streak) {
  const key = Number(streak);
  if (COMBO_SEQUENCES[key]) return COMBO_SEQUENCES[key];
  const keys = Object.keys(COMBO_SEQUENCES).map(Number).sort((a,b)=>a-b);
  let best = null;
  for (const k of keys) if (k <= key) best = k;
  return best ? COMBO_SEQUENCES[best] : null;
}
