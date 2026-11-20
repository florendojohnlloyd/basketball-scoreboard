# UI batch 3 — working notes

## Requests
1. Remove horn sound
2. −1 with a selected player must also subtract that player's points
3. Volleyball: icons on buttons (icon on top, like basketball)
4. Volleyball: PNG jerseys (user added files in Basketball_Scoreboard_Deployment\design jersey) + bordered PTS / FAULT table
5. Small gap between every button ("para makahinga")
6. "may 413 na error message" — likely IDE Problems count (TS errors); confirm
7. Volleyball liga shows 🏀 icon (tournament liga cards + matchup START GAME)

## Findings
- PC horn = audioEngine.playEndOfPeriod (horn.mp3) on BUZZER_END_PERIOD + ManualBuzzerButton. Relay hardware horn separate (kept).
- Basketball −1 sent SUBTRACT_SCORE without player → player points never dropped. Volleyball already did SUBTRACT_PLAYER_STAT.
- Ligas had no sport field → every liga card 🏀; START GAME hardcoded 🏀.
- "413": tsc web 102 + node 82 = 184, so 413 is the IDE Problems count incl. other sources (files outside tsconfigs: vitest.config/setup, playwright.config, e2e/*).
- gameStore.test.ts: 13 failures already on HEAD; +1 ("twenty-second kind") caused by earlier uncommitted DEFAULT_GAME_STATE NBA→FIBA change, not by this batch.

## Status
- [x] 1 horn (HORN_SOUND_ENABLED=false in audioEngine.ts)
- [x] 2 minus player points (SUBTRACT_SCORE.playerId; ScoreTab −1 passes selected player)
- [x] 3 volleyball icons (IconLabel ×22, +FAULT/−FAULT)
- [x] 4 volleyball jerseys + PTS/FAULT (components/PlayerCardParts.tsx shared; images jersey-volleyball-*.png)
- [x] 5 button gaps (grids 6→10px, console 4/5→8–10px, both tabs)
- [x] 6 errors: tsc web 102→0, node 82→0, config/e2e files 0 (shared/reportTypes.ts, shared/vitest-globals.d.ts, env.d.ts on() returns unsubscribe, vitest.config unsupported `projects` removed)
- [x] 7 sport icon (Liga.sport, LIGA_CREATE sport, ligaSport() name fallback, START GAME icon)
- [x] verify: full vitest 1118/1150 pass; all 29 HEAD failures still fail, +3 not from this batch (flaky property test passes on rerun, FIBA default change, scoreboard test that didn't load on HEAD). Visual check (headless Edge, mocked IPC): VB jerseys + PTS|FAULT, icons on top, wider gaps, −1 sends playerId, 🏐 liga cards + START GAME. Temp files deleted. App restart needed (main process changed).
