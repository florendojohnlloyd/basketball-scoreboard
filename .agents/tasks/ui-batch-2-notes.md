# UI batch 2 — working notes

## Findings (verified by reading code)
- Shot clock TV (`src/renderer/shotclock/ShotClockDisplay.tsx`) listens on `'gameState:update'`, but main broadcasts on
  `SCOREBOARD_STATE` = `'scoreboard:state'` (ipcRouter.broadcastState). Root cause of "not synced": TV only gets the initial GET_STATE.
- Main scoreboard shot clock widget (ScoreboardLayout.tsx ~824) shows `ceil(sec)` + `.hundredths` → e.g. 24.45 at 23.45s. Use floor + hundredths on both TVs.
- Switch Liga bug (App.tsx ~957): `setSelectedLigaId(null)` but `effectiveLigaId = selectedLigaId || gsLigaId` → still truthy → nothing happens.
- Bracket cramped: `.single-elim-tree` is border-box with padding + minHeight=totalHeight; abs children overflow → tiny scroll box. Round headers clipped.
- Almost all `tm__*` classes in TournamentManager.tsx have no CSS.
- Nav bar: every right button has `margin-left:auto` → spread out. `useLayoutStore` (Edit mode) only consumed by App.tsx → safe to remove Edit + template buttons/modal.
- Lock: 3 buttons toggle `controlsLocked` (App nav, ScoreTab, VolleyballScoreTab); overlay unlock has no password.
  roleStore.authenticate locks account after 3 fails → don't use it; add `verifyPassword` + `AUTH_VERIFY_PASSWORD` query with throttle.
- Main-process changes need `npm run dev` restart (no -w flag).
- Baseline `tsc -p tsconfig.web.json`: 102 errors (pre-existing). ScoreTab.tsx(67) setShowSubModal unused, App.tsx(1484) SafeLanguagePicker unused.

## Plan / status
1. [x] PTS/FOUL bordered table component (ScoreTab `PlayerStatsTable`, home+away)
2. [x] Shot clock TV: shotclock/SevenSegment.tsx + ShotClockDisplay.tsx rewrite (SCOREBOARD_STATE), shared/useSmoothCountdown.ts, clockUtils.splitShotClockMs, scoreboard/components/TvShotClockValue.tsx used in ScoreboardLayout
3. [x] Lock password: roleStore.verifyPassword + ipcRouter AUTH_VERIFY_PASSWORD (5 fails → 30s) + ControlLockOverlay (portal, .cp inert) + lock buttons lock-only
4. [x] Tournament: TournamentManager.css rewrite, components/TournamentTab.css (tt-*), Switch Liga fix (`pickingTournamentLiga`), TournamentManager keyed by liga, SingleElimTree canvas fix (CARD_HEIGHT 120), BracketViewer hint class + CSS
5. [x] Action buttons: icon stacked above label (`IconLabel` helper)
6. [x] Remove Edit button + layout template UI/state (useLayoutStore no longer imported in App.tsx)
7. [x] Modern nav bar (App.css .cp-tabs*, components/NavIcon.tsx)
8. [x] Verify: tsc web 102 = baseline, node 0 new; vitest roleStore/ipcRbac/BracketViewer/LoginScreen/clockDisplay pass;
   scoreboardDisplay "no button" test fails on HEAD too (pre-existing). Visual check: headless Edge + mocked IPC against a temp build
   (shot clock counts down with broadcasts, lock rejects wrong pw / inert / focus trapped, Switch Liga opens picker, bracket not clipped).
   Temp build + scripts deleted. User must restart the app (main process changed; running app is an older out/ build).
