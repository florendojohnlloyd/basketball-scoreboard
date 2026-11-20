# Stats Control Panel

## Overview

The **Stats Control Panel** is a separate window designed for basketball scoreboard operation with multiple operators. It allows one or more dedicated stat keepers to manage player statistics independently from the main control panel.

## Purpose

- **Separate operator stations**: Main operator handles clock/score, stats operator handles player stats
- **Multi-monitor setup**: Display stats control on a 2nd monitor for easier workflow
- **Focused interface**: Only shows player stats buttons (no clock controls to avoid confusion)
- **Real-time sync**: All changes sync instantly with main control panel and scoreboard display

## Features

### Player Stats Management

For each active player, you can track:

- **Points (PTS)**: +1, +2, +3 point buttons
- **Fouls (FOU)**: Add foul
- **Rebounds (REB)**: Add rebound
- **Assists (AST)**: Add assist
- **Steals (STL)**: Add steal
- **Blocks (BLK)**: Add block
- **Turnovers (TO)**: Add turnover
- **Miss FG**: Record missed field goal
- **Miss FT**: Record missed free throw
- **-1 PT**: Undo last point (correction)

### Interface Features

- **Connection status indicator**: Shows if connected to main app
- **Live score display**: Shows current game score
- **Team panels**: Separate columns for home and away teams
- **Player cards**: Visual cards showing player number, name, and current stats
- **Color-coded buttons**: Different colors for different stat types
- **Real-time updates**: Stats update immediately across all windows

## How to Use

### Opening the Stats Control Panel

1. Open the main Basketball Scoreboard app
2. In the **Score Tab**, click the **📊 STATS** button
3. The Stats Control Panel will open in a new window
4. Drag the window to your 2nd monitor if available

### Recording Stats

1. **Automatic mode (Recommended)**:
   - Select a player in the main control panel first
   - Stats recorded in both panels will be attributed to that player
   
2. **Direct mode (Stats Panel)**:
   - Click directly on stat buttons in the stats panel
   - Each button shows current value and increments on click

### Multi-Monitor Setup

**Recommended layout for 2-operator system:**

```
Monitor 1 (Main Operator):          Monitor 2 (Stats Operator):
┌─────────────────────────┐         ┌─────────────────────────┐
│   Main Control Panel    │         │   Stats Control Panel   │
│   - Clock controls      │         │   - Player stats        │
│   - Score buttons       │         │   - Fouls, rebounds     │
│   - Period management   │         │   - Assists, steals     │
│   - Timeout controls    │         │   - All player actions  │
└─────────────────────────┘         └─────────────────────────┘
```

**For 3+ monitors:**
- Monitor 1: Main Control Panel
- Monitor 2: Stats Control Panel
- Monitor 3: Scoreboard Display (for audience)

## Technical Details

### Synchronization

- Uses IPC (Inter-Process Communication) via Electron
- Real-time state updates broadcasted to all windows
- No manual refresh needed

### Commands Sent

All stats control actions send standard scoreboard commands:
- `ADD_POINTS` - Add points to score
- `UPDATE_PLAYER_STAT` - Update player statistics
- `ADD_PLAYER_FOUL` - Add foul to player
- etc.

### Security

The Stats Control window is automatically granted **Admin** access internally, meaning it has full permission to modify game state and player stats.

## Benefits

1. **Reduced workload**: Main operator focuses on game flow, stats operator focuses on details
2. **Accuracy**: Dedicated operator can focus solely on player actions
3. **Speed**: Parallel operation means faster stat recording
4. **Less confusion**: Separate interfaces prevent accidental clock stops
5. **Professional**: Mimics professional scoreboard operation setups

## Keyboard Shortcuts

Currently no specific keyboard shortcuts for Stats Control Panel. All operations are click-based for touch-screen compatibility.

## Troubleshooting

### Stats panel shows "Disconnected"
- Ensure the main control panel is running
- Try closing and reopening the stats window

### Stats not updating in real-time
- Check connection status indicator (top-right)
- Restart both main panel and stats panel

### No players showing
- Ensure players are added in the main control panel first
- Players must be marked as "active" to appear

### Stats panel won't open
- Check that you clicked the "📊 STATS" button in the Score tab
- Ensure Electron IPC is working (check console logs)

## Future Enhancements

Potential improvements for future versions:

- [ ] Keyboard shortcuts for common actions
- [ ] Undo/redo for last stats entry
- [ ] Quick player selection mode
- [ ] Stats entry history log
- [ ] Touch-optimized mode for tablets
- [ ] Dark/light theme toggle
- [ ] Customizable button layout
- [ ] Stats summary view

## Development

### File Locations

- Main component: `src/renderer/statsControl/StatsControlApp.tsx`
- HTML entry: `src/renderer/statsControl/index.html`
- Styles: `src/renderer/statsControl/stats-control.css`
- Window manager: `src/main/windowManager.ts`
- IPC router: `src/main/ipcRouter.ts`

### Adding the Entry Point

The stats control panel is registered as a separate renderer entry in `electron.vite.config.ts`:

```typescript
input: {
  controlPanel: resolve(__dirname, 'src/renderer/controlPanel/index.html'),
  scoreboard: resolve(__dirname, 'src/renderer/scoreboard/index.html'),
  shotclock: resolve(__dirname, 'src/renderer/shotclock/index.html'),
  statsControl: resolve(__dirname, 'src/renderer/statsControl/index.html'), // <-- New
}
```

---

**Version**: 1.0  
**Created**: December 2024  
**Last Updated**: December 2024
