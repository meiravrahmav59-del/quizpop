# QUIZPOP — Cinematic Restore V7

Windows live quiz application. This release restores the stable V5 code base and applies targeted fixes without replacing the existing game flow.

## Main changes
- Every question shows question-only for 5 seconds. Answers/voting open and the answer timer starts afterwards; the server rejects early submissions.
- Existing classic, team, escape, courtroom, combo, scoring, leaderboard, podium, selfie-consent, and ngrok flows are preserved.
- Cinematic stage images are connected to live screens; generated storyboard panels are also available in the in-app design gallery.
- Music and sound controls are centralized in the game settings. Five separate MP3 tracks can be selected by game phase and previewed; no generated live background-melody fallback is used.
- Camera readiness is event-based, capture zoom is applied to the saved image, and optional face detection/warping is performed by Web Workers without blocking player join.

## Run on Windows
1. Extract the ZIP to a regular folder.
2. Install Node.js 24 or later.
3. Open CMD in the project folder and run `npm run install:all`.
4. For local play, run `QUIZPOP_START.bat`.
5. For public play, configure your private ngrok token with `SET_NGROK_TOKEN.bat`, then run `RUN_PUBLIC_SERVER.bat`.

Do not share your ngrok token or `tools/ngrok.yml` credentials.

See `README_CINEMATIC_RESTORE_V7_HE.md` and `QA_REPORT_CINEMATIC_RESTORE_V7_HE.md` for the full setup, test results, and limitations. The static and server test suites passed; Vite production build and live device/browser tests were not completed in the preparation environment because npm dependencies could not be fetched.
