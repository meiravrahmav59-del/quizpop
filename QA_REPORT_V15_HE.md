# דוח QA – QUIZPOP V15

## עבר
- 18 בדיקות game-utils.
- 6 בדיקות courtroom/privacy.
- בדיקות launcher modules.
- בדיקת תחביר Node לשרת.
- בדיקת זרימת מקור: selfie variants נכללים ב־player_join; אין fallback שמציג originalPhoto כעיוות; final question בודק לפני פתיחת leaderboard.

## לא ניתן לאמת בסביבה זו
- התקנת תלויות npm חרגה מזמן ההרצה.
- לא בוצע Vite production build.
- לא בוצע חיבור Socket.IO אמיתי מול כמה מכשירים.
- לא בוצעה בדיקת מצלמה/MediaPipe במכשיר Android פיזי. יש לבדוק צילום פנים ברור, תאורה קדמית, הרשאת מצלמה וטעינת `/assets/models/face_landmarker.task`.

## נקודת בדיקה למכשיר
אם עיבוד הסלפי נכשל, כעת מוצגת הודעה והמשתתף יכול לבחור להמשיך ללא סלפי. אין יותר הצגת תמונה רגילה כאילו היא מעוותת.
