# Implementation Plan: Basketball Scoreboard UI Fixes

This plan addresses five UI issues in the basketball scoreboard control panel: button text cutoff, missing icons, player roster redesign, TIMEOUT label change, and team color assignment bug.

---

## Issue Analysis

### 1. Button Text Cutoff (+FL, +AST, +BLK, +STL)
**Location**: `src/renderer/controlPanel/components/ScoreTab.tsx` lines ~731-1231
**Problem**: Button text labels are truncated due to insufficient button width or excessive font size.
**Root Cause**: 3-column grid layout with `fontSize: '1.05rem'` in buttons with short text like "+FL", "+AST", "+BLK", "+STL".

### 2. Missing Icons on Buttons
**Location**: Same file, all action buttons (points, fouls, stats, timeouts)
**Problem**: Buttons lack visual icons to enhance UX and quick recognition.
**Solution**: Add emoji icons matching the button purpose.

### 3. Player Roster Design
**Location**: Player roster section in left/right columns (HOME/AWAY)
**Current**: Simple button list with player number and name
**Desired**: Card design with:
- Jersey visual (colored rectangle with number)
- Blue jersey for HOME team, Red jersey for AWAY team
- Player name beside jersey
- Stats table below showing Points (PTS) and Fouls (FOU)
- Grid layout

### 4. TIMEOUT Button Label
**Location**: TIMEOUT buttons in both HOME and AWAY control columns
**Problem**: Button shows "⏸ TIMEOUT" but should be "⏸ TO"
**Solution**: Change label text while keeping icon.

### 5. Team Color Assignment Bug
**Location**: `src/renderer/controlPanel/App.tsx` lines ~423-443
**Problem**: When creating new liga and adding teams, both teams get `color: '#1D428A'` (blue) instead of Blue for first team (HOME) and Red for second team (AWAY).
**Root Cause**: Hardcoded `color: '#1D428A'` in both `LIGA_ADD_TEAM` invocations.

---

## Implementation Plan

- [ ] 1. **Fix button text cutoff for +FL, +AST, +BLK, +STL buttons**
      
      **What**: Reduce font size from `1.05rem` to `0.95rem` for stat action buttons to prevent text truncation. Buttons are in a 3-column grid and need to fit labels like "+AST", "+BLK", "+STL" without overflow.
      
      **Files**: 
      - `src/renderer/controlPanel/components/ScoreTab.tsx` (lines ~450-550 for HOME team, mirror for AWAY team around lines ~1100-1200)
      
      **Changes**:
      - Locate all stat buttons (+FL, +REB, +AST, +STL, +BLK, +FGM) in both HOME and AWAY sections
      - Change `fontSize: '1.05rem'` to `fontSize: '0.95rem'` for these buttons
      - Verify TIMEOUT button layout adjusts if needed (it has multi-line content)
      
      **Verify**: Run `npm run dev`, open control panel, check that all button labels (+FL, +AST, +BLK, +STL, +REB, +FGM) display completely without truncation on both HOME and AWAY sides.

- [ ] 2. **Add icons to all action buttons**
      
      **What**: Add emoji icons to points, fouls, stats, and special action buttons to enhance visual recognition and match the design aesthetic. Icons will be prepended to existing text labels.
      
      **Files**: 
      - `src/renderer/controlPanel/components/ScoreTab.tsx` (all button sections for HOME and AWAY teams)
      
      **Icon Mapping**:
      - Points buttons (+3, +2, +1, -1): `🏀` (basketball)
      - +FL (Foul): `🚫` (prohibited sign)
      - +REB (Rebound): `🔄` (counterclockwise arrows)
      - +AST (Assist): `🤝` (handshake)
      - +STL (Steal): `⚡` (lightning bolt, represents quick action)
      - +BLK (Block): `🛡️` (shield)
      - +FGM (Field Goal Made): `🎯` (bullseye)
      - −FL (Minus Foul): `↩️` (arrow curving left)
      - TIMEOUT: Keep existing `⏸` icon
      
      **Changes**:
      - Update button content from `+3` to `🏀 +3`, `+FL` to `🚫 +FL`, etc.
      - Apply to both HOME and AWAY team button grids
      - Adjust button fontSize if icons cause layout issues (reduce by 0.05-0.1rem if needed)
      
      **Verify**: Run `npm run dev`, confirm all buttons show icons correctly, text remains readable, and buttons fit within grid layout without overflow.

- [ ] 3. **Redesign player roster with jersey card layout**
      
      **What**: Transform the simple player list into a card design with jersey visual (colored box with player number), player name beside it, and a stats table showing Points (PTS) and Fouls (FOU). Jersey color: Blue (#4a9eff) for HOME, Red (#ff4a4a) for AWAY.
      
      **Files**: 
      - `src/renderer/controlPanel/components/ScoreTab.tsx` (player roster rendering sections for HOME starting ~line 350, AWAY starting ~line 1050)
      
      **Current Structure** (per team):
      ```tsx
      <button key={p.id} onClick={...} style={{...}}>
        <div>
          <span>#{p.number}</span>
          <span>{p.name}</span>
        </div>
        <div>{p.points}P | {p.fouls}F</div>
      </button>
      ```
      
      **New Structure** (card design):
      ```tsx
      <button key={p.id} onClick={...} style={{...card-container...}}>
        <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
          {/* Jersey Visual */}
          <div style={{
            background: team === 'home' ? '#4a9eff' : '#ff4a4a',
            width: '48px', height: '56px',
            borderRadius: '6px',
            border: `2px solid ${team === 'home' ? '#6db3ff' : '#ff6a6a'}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '1.5rem', fontWeight: 900, color: '#fff'
          }}>
            {p.number}
          </div>
          
          {/* Player Name */}
          <div style={{flex: 1, textAlign: 'left'}}>
            <div style={{fontSize: '0.95rem', fontWeight: 800}}>{p.name}</div>
            
            {/* Stats Table */}
            <table style={{fontSize: '0.75rem', marginTop: '4px', width: '100%'}}>
              <thead>
                <tr style={{color: '#94a3b8'}}>
                  <th style={{padding: '2px 4px'}}>PTS</th>
                  <th style={{padding: '2px 4px'}}>FOU</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{fontWeight: 700}}>
                  <td style={{padding: '2px 4px', color: '#4ade80'}}>{p.points}</td>
                  <td style={{padding: '2px 4px', color: p.fouls >= 5 ? '#ff4a4a' : p.fouls >= 4 ? '#ffaa00' : '#4ade80'}}>{p.fouls}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </button>
      ```
      
      **Changes**:
      - Replace current player button content with jersey card layout
      - Jersey dimensions: 48px wide, 56px tall (basketball jersey aspect ratio)
      - Jersey border slightly lighter than background for depth
      - Stats table uses abbreviations: PTS (Points), FOU (Fouls)
      - Apply to both `homeDisplayPlayers` and `awayDisplayPlayers` map functions
      - Maintain existing selection state styling (amber background when selected)
      - Adjust button minHeight if needed to accommodate new layout
      
      **Verify**: Run `npm run dev`, verify players display with jersey cards, blue jerseys for HOME (left side), red jerseys for AWAY (right side), stats table is readable, and clicking players still selects them correctly.

- [ ] 4. **Change TIMEOUT button label from "TIMEOUT" to "TO"**
      
      **What**: Update the TIMEOUT button text label to display "TO" instead of "TIMEOUT" while keeping the ⏸ icon. This applies to both HOME and AWAY team timeout buttons.
      
      **Files**: 
      - `src/renderer/controlPanel/components/ScoreTab.tsx` (HOME TIMEOUT button ~line 500, AWAY TIMEOUT button ~line 1200)
      
      **Current Code** (example from HOME):
      ```tsx
      <span style={{ fontSize: '0.9rem', fontWeight: 900 }}>TIMEOUT</span>
      ```
      
      **New Code**:
      ```tsx
      <span style={{ fontSize: '0.9rem', fontWeight: 900 }}>TO</span>
      ```
      
      **Changes**:
      - Find both TIMEOUT buttons (one in HOME controls grid row 4, one in AWAY controls grid row 4)
      - Change inner text from "TIMEOUT" to "TO"
      - Keep the icon: `<span style={{ fontSize: '1rem' }}>⏸</span>`
      - Verify button structure remains: icon + "TO" text + remaining timeouts count badge
      
      **Verify**: Run `npm run dev`, check both HOME and AWAY TIMEOUT buttons show "⏸ TO" label with timeout count badge below.

- [ ] 5. **Fix team color assignment bug when creating new teams in liga**
      
      **What**: When adding teams to a new liga, assign different default colors: Blue (#4a9eff) for the first team (HOME) and Red (#ff4a4a) for the second team (AWAY). Currently both teams get `#1D428A` (blue).
      
      **Files**: 
      - `src/renderer/controlPanel/App.tsx` (lines 423-426 and 440-443)
      
      **Current Code** (both team additions):
      ```tsx
      team: { name, color: '#1D428A', logoPath: null, playerImagePath: null, players: [] }
      ```
      
      **Root Cause**: The `LIGA_ADD_TEAM` command always uses hardcoded `#1D428A` regardless of team order.
      
      **Solution Approach**: Track team count in liga before adding and assign color based on position:
      - First team (index 0): `#4a9eff` (Blue - HOME)
      - Second team (index 1): `#ff4a4a` (Red - AWAY)
      - Third+ teams: alternate or use `#1D428A` as fallback
      
      **Changes**:
      1. In the "Add Team" button handler (lines 440-443), before calling `LIGA_ADD_TEAM`:
         - Get current team count: `const teamIndex = currentLiga.teams.length`
         - Determine color: `const teamColor = teamIndex === 0 ? '#4a9eff' : teamIndex === 1 ? '#ff4a4a' : '#1D428A'`
         - Pass `color: teamColor` instead of hardcoded value
      
      2. In the "Enter key" handler (lines 423-426), apply same logic before the `invoke` call
      
      **Updated Code Pattern**:
      ```tsx
      const teamIndex = currentLiga.teams.length
      const teamColor = teamIndex === 0 ? '#4a9eff' : teamIndex === 1 ? '#ff4a4a' : '#1D428A'
      
      const result = await window.electron.ipcRenderer.invoke('scoreboard:query', { 
        type: 'LIGA_ADD_TEAM',
        ligaId: currentLiga.id,
        team: { name, color: teamColor, logoPath: null, playerImagePath: null, players: [] }
      })
      ```
      
      **Verify**: 
      1. Run `npm run dev`
      2. Create a new liga (e.g., "Test Liga 2026")
      3. Add first team (e.g., "Baesa") → should get Blue color (#4a9eff)
      4. Add second team (e.g., "Baste") → should get Red color (#ff4a4a)
      5. Go to matchup screen, select Team A (Baesa) vs Team B (Baste)
      6. Start game and verify HOME team (Baesa) has blue accent, AWAY team (Baste) has red accent in the scoreboard banner

---

## Build and Test Commands

**Build**: `npm run build` (compiles TypeScript to `out/` directory)
**Dev Server**: `npm run dev` (launches Electron app with hot reload)
**Tests**: `npm run test` (runs vitest unit tests)
**Full Verification**: `npm run dev` then manually test each fix in the control panel UI

---

## Notes

- All changes preserve the dark hardware scoreboard console aesthetic defined in `.agents/AGENTS.md`
- Font sizes and colors follow existing design tokens (LED amber, button color coding)
- Jersey colors (#4a9eff blue, #ff4a4a red) match team default colors for visual consistency
- Button icons use emojis for cross-platform compatibility without requiring icon library imports
- Team color fix ensures proper visual distinction between HOME (blue) and AWAY (red) teams from liga creation through game display
