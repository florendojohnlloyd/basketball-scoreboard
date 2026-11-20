# Color Layout (Settings → Color Layout)

User asks:
1. Keep the current Score screen look as "Version 1" (never removed) and let them customize colors in Settings.
2. "Wag sabog-sabog": the first version (a grid of 46 color cards) was too messy. Make it clean, in a dropdown,
   and let them give many parts the same color at once instead of one by one.

## How it works
- `src/renderer/controlPanel/colorLayout.ts`: role list (46 colors, each with its Version 1 value), zustand store,
  localStorage key `scoreboard-color-layouts` (`{ activeId, versions[] }`), CSS vars `--sb-<role>-<slot>` on `<html>`.
- Every `var()` carries the Version 1 color as fallback and only non-Version-1 colors are set, so Version 1 renders
  exactly like the old hardcoded styles. Helpers for inline styles: `sb(role, slot)`, `sbGrad(role)`, `sbTint(role, slot, pct)`.
- Version 1 is built in and locked: the first change while it is active creates "Version N" (copy + change).
  Store actions: `setColor(targets[], hex)` (one color → many parts), `matchRoles(source, targets)`,
  `resetRoles(roles)`, `createVersion`, `rename`, `remove`, `select`.
- Picking a main color also derives the shade/border/glow (and sub-label) so one pick gives a coherent button.

## UI (`components/ColorLayoutSettings.tsx/.css`, in the Settings tab after "Display")
- Version row: native `<select>` (🔒 Version 1 (original) + saved versions), ＋ New, ✎ Rename, 🗑 Delete.
- Parts row: button that opens a multi-select checklist grouped like the Score screen. Group title checkbox selects
  the whole group (shows a dash when partly ticked). Select all / Clear / Done; closes on outside click or Escape.
- Editor (only when parts are ticked): live previews (max 6 + "+N"), then color fields.
  One part → all its own colors (e.g. Stopped / Running). Several parts → shared Color / Border / Text fields;
  each pick changes every ticked part. "Mixed" shows when they differ. "⇆ Make all like <first part>" copies the
  first ticked part's colors to the others. "↺ Original colors" resets the ticked parts to Version 1.
- Themed: whole basketball Score tab (`ScoreTab.tsx`); shared parts of `VolleyballScoreTab.tsx` (background, panels,
  inner bars, console frame, LOCK/SWITCH/UNDO/STATS/TV/RESET, USB/MODE/BUZZER); player cards (`PlayerCard3D.css`).
- Not themed yet: volleyball-only buttons and volleyball team colors (they come from team config), TV/shot clock windows.

## Later label tweaks (basketball Score tab, all versions)
- "⏱ Set Time" → "⏱ SET TIME": caps, 1.25rem (was 0.95rem), letter-spacing 0.06em like START/STOP.
- "⏱ SHOT TV" → "SHOT CLOCK TV": icon on top, then "SHOT CLOCK" / "TV" (aria-label "Shot Clock TV").
- Both buttons use `containerType: 'inline-size'` and a `min(<size>, <n>cqi)` label font, so the label shrinks
  instead of spilling out on narrow windows (old "⏱ SHOT TV" stuck out of its button at 1280 and 1366 wide).
- Color Layout part names/previews updated (`short` supports "\n" for stacked preview labels).
- Checked at 1536x843 (user's screen), 1280x720, 1366x768, 1600x900, 1920x1080: no overflow, no page scroll,
  and screenshots changed only inside these two buttons.

## Verified
- tsc web/node 0 errors; vitest: 31 failures, all in 4 files that already failed before this work
  (`integration.servers.test.ts` failed in one earlier run and passed later, so it is flaky).
- Headless Edge, software rendering: Version 1 screenshots (3 basketball + 2 volleyball states) byte-identical to the
  pre-change build, also with a custom version saved but Version 1 selected.
- 46-step Settings flow check: dropdown open/close (Done, outside click, Escape), group and multi select, one pick
  colors many parts, single version created, Make all like, reset, rename rules, delete, persistence after reload,
  dropdown fits a 1024 px wide window.
