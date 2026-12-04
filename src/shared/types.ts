/**
 * Shared TypeScript types and data models — LigaControl V17.11
 */

// ---------------------------------------------------------------------------
// IPC Channel Constants
// ---------------------------------------------------------------------------

export const SCOREBOARD_COMMAND = 'scoreboard:command';
export const SCOREBOARD_STATE   = 'scoreboard:state';
export const SCOREBOARD_EVENT   = 'scoreboard:event';
export const SCOREBOARD_QUERY   = 'scoreboard:query';

// ---------------------------------------------------------------------------
// Liga System
// ---------------------------------------------------------------------------

export interface LigaTeam {
  id: string;
  name: string;
  color: string;
  logoPath: string | null;
  playerImagePath: string | null;
  players: LigaPlayer[];
  createdAt: string;
}

export interface LigaPlayer {
  id: string;
  number: string;   // 1–99, unique within team
  name: string;     // 1–50 chars
  photoPath?: string | null; // path relative to userData dir; null/undefined when not assigned
}

export interface Liga {
  id: string;
  name: string;
  year: number;
  createdAt: string;
  /** Sport the liga was created for (older ligas don't have it) */
  sport?: 'basketball' | 'volleyball';
  teams: LigaTeam[];
  schedule?: ScheduledGame[];   // Requirement 24 — persisted schedule array
  venues?: Venue[];             // Requirement 25 — persisted venues array
  staff?: StaffMember[];        // Requirement 26 — persisted staff array
}

// ---------------------------------------------------------------------------
// Game Event Log
// ---------------------------------------------------------------------------

export type GameEventType =
  | 'SCORE'
  | 'SCORE_UNDO'
  | 'FOUL'
  | 'FOUL_UNDO'
  | 'PLAYER_FOUL'
  | 'PLAYER_FOUL_UNDO'
  | 'PLAYER_FOUL_OUT'
  | 'REBOUND'
  | 'REBOUND_UNDO'
  | 'ASSIST'
  | 'ASSIST_UNDO'
  | 'TIMEOUT'
  | 'TIMEOUT_UNDO'
  | 'SUBSTITUTION'
  | 'PERIOD_START'
  | 'PERIOD_END'
  | 'OVERTIME_START'
  | 'POSSESSION_CHANGE'
  | 'UNDO'
  | 'GAME_START'
  | 'GAME_RESET';

export interface GameEvent {
  id: string;
  timestamp: string;        // ISO 8601
  clockMs: number;          // game clock value when event happened
  period: number;
  type: GameEventType;
  team?: 'home' | 'away';
  playerId?: string;
  playerName?: string;
  points?: number;
  description: string;
}

// ---------------------------------------------------------------------------
// Substitution entry (referenced by Player)
// ---------------------------------------------------------------------------

/** Substitution entry recorded when a player's active status changes. */
export interface SubstitutionEntry {
  clockMs: number;
  period: number;
  active: boolean; // true = entering, false = exiting
}

// ---------------------------------------------------------------------------
// Core Game Interfaces
// ---------------------------------------------------------------------------

export interface TeamConfig {
  name: string;
  color: string;
  logoPath: string | null;
  playerImagePath: string | null;
}

export interface TimeoutState {
  fullRemaining: number;
  twentyRemaining: number;
  // Per-half tracking for custom rules
  firstHalfUsed: number;    // timeouts used in Q1-Q2 (max 2)
  secondHalfUsed: number;   // timeouts used in Q3-Q4 (max 3)
  overtimeUsed: number;     // timeouts used in OT (max 1)
  /** Full timeouts taken inside the last 2 minutes of the last regulation period (max 2, FIBA). Missing in old saves = 0. */
  lastTwoMinUsed?: number;
}

export interface Player {
  id: string;
  number: string;
  name: string;
  fouls: number;
  points: number;
  rebounds: number;
  assists: number;
  active: boolean;
  fouledOut: boolean;
  // Extended per-player stats (Requirement 13)
  steals: number;
  blocks: number;
  fga: number;               // field goal attempts
  fgm: number;               // field goal makes (fgm <= fga always)
  fta?: number;              // free throw attempts (optional, default 0)
  ftm?: number;              // free throw makes (ftm <= fta always, optional, default 0)
  turnovers?: number;        // per-player turnovers (optional)
  minutesPlayed: number;     // seconds of game-clock time while active
  substitutions: SubstitutionEntry[];
  // Player photo (Requirement 16)
  photoPath: string | null;  // path relative to userData dir; null when not assigned
  /** Kind of each foul in the order called (missing = all personal). −FOUL removes the last one. */
  foulKinds?: FoulKind[];
  /** Ejected under FIBA (2 technical, 2 unsportsmanlike, or 1 of each) — not by foul count */
  disqualified?: boolean;
}

/** Personal, technical (T) or unsportsmanlike (U). T and U also count as personal + team fouls. */
export type FoulKind = 'personal' | 'technical' | 'unsportsmanlike'

/** Technical and unsportsmanlike counts from a player's foul list */
export function countSpecialFouls(kinds: FoulKind[] | undefined): { technical: number; unsportsmanlike: number } {
  let technical = 0, unsportsmanlike = 0
  for (const k of kinds ?? []) {
    if (k === 'technical') technical++
    else if (k === 'unsportsmanlike') unsportsmanlike++
  }
  return { technical, unsportsmanlike }
}

/** FIBA: a player is disqualified after 2 T, 2 U, or 1 T + 1 U. */
export function isDisqualifiedBySpecialFouls(kinds: FoulKind[] | undefined): boolean {
  const { technical, unsportsmanlike } = countSpecialFouls(kinds)
  return technical + unsportsmanlike >= 2
}

export interface TeamState {
  config: TeamConfig;
  score: number;
  fouls: number;
  timeouts: TimeoutState;
  players: Player[];
  turnovers: number;  // >= 0, reset to 0 on NEW_GAME (Requirement 14)
}

export interface ClockState {
  displayMs: number;
  running: boolean;
  configuredDurationMs: number;
}

export interface ShotClockState {
  displayMs: number;
  running: boolean;
  configuredDurationSeconds: number;
  enabled: boolean;
}

export interface PeriodState {
  current: number;
  format: 'quarters' | 'halves';
  isOvertime: boolean;
  overtimeNumber: number;
}

export interface GameConfig {
  periodDurationMinutes: number;
  periodCount: 2 | 4;
  overtimeDurationMinutes: number;
  shotClockDurationSeconds: number;
  bonusThreshold: number;
  foulOutLimit: number;           // personal fouls before foul-out (default 5)
  fullTimeoutsPerTeam: number;
  twentySecTimeoutsPerTeam: number;
  timeoutDurationSeconds: number; // timeout countdown duration (default 60)
  /** Turn the shot clock off when the game clock has less time left than the shot clock (default on) */
  autoShotClockOff?: boolean;
  /** Halftime countdown in seconds (default 600 = 10 min) */
  halftimeDurationSeconds?: number;
  /** Break between quarters in seconds (default 120 = 2 min) */
  quarterBreakDurationSeconds?: number;
}

// ---------------------------------------------------------------------------
// Volleyball State (Volleyball Support)
// ---------------------------------------------------------------------------

export interface VolleyballState {
  currentSet: number;
  setsWon: { home: number; away: number };
  timeoutsUsed: { home: number; away: number };
  substitutionsUsed: { home: number; away: number };
  servingTeam: 'home' | 'away' | null;
  pointsCurrentSet: { home: number; away: number };
  setScores?: Array<{ set: number; homeScore: number; awayScore: number }>;
}

/** Points needed to win a volleyball set: 25, or 15 in the deciding 5th set. */
export function volleyballSetTarget(setNumber: number): number {
  return setNumber >= 5 ? 15 : 25
}

/**
 * Who has won the set under FIVB rules (reach the target AND lead by 2), or null while the
 * set is still being played.
 */
export function volleyballSetWinner(
  points: { home: number; away: number },
  setNumber: number,
): 'home' | 'away' | null {
  const target = volleyballSetTarget(setNumber)
  if (points.home >= target && points.home - points.away >= 2) return 'home'
  if (points.away >= target && points.away - points.home >= 2) return 'away'
  return null
}

export interface GameState {
  sport: 'basketball' | 'volleyball';
  gamePhase: 'pre-game' | 'in-game' | 'post-game';
  gameConfig: GameConfig;
  home: TeamState;
  away: TeamState;
  gameClock: ClockState;
  shotClock: ShotClockState;
  period: PeriodState;
  volume: number;
  possession: 'home' | 'away' | null;
  /** Alternating-possession arrow: the team that gets the NEXT held ball / jump ball */
  possessionArrow?: 'home' | 'away' | null;
  /** Shot clock auto-off: 'off' = turned off because game clock < shot clock, 'dismissed' = operator turned it back on */
  shotClockAuto?: 'off' | 'dismissed' | null;
  events: GameEvent[];
  // Liga context for this game session
  ligaId: string | null;
  ligaName: string | null;
  // Timeout state
  timeout: TimeoutActiveState | null;
  // Sponsor logos (up to 5 file paths)
  sponsorLogos: string[];
  // Period snapshots for box score (Requirement 17)
  periodSnapshots: PeriodSnapshot[];
  // Settings
  showPhotosOnScoreboard: boolean;  // Requirement 16
  // Volleyball state (only populated when sport === 'volleyball')
  volleyball?: VolleyballState;
}

export interface TimeoutActiveState {
  team: 'home' | 'away';
  remainingMs: number;
  running: boolean;
  /** 'break' = halftime / quarter break countdown (no team). Missing = a team timeout. */
  kind?: 'timeout' | 'break';
  /** label shown on the TV for a break, e.g. HALFTIME */
  label?: string;
}

export interface Preset {
  name: string;
  config: GameConfig;
  builtIn: boolean;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// ClockEngine interface
// ---------------------------------------------------------------------------

export interface ClockEngine {
  startGameClock(): void;
  stopGameClock(): void;
  startShotClock(): void;
  stopShotClock(): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Command Type — full discriminated union
// ---------------------------------------------------------------------------

export type CommandType =
  // Score
  | { type: 'ADD_SCORE';      team: 'home' | 'away'; points: 1 | 2 | 3 }
  /** −1 point. With `playerId`, the point is also taken off that player's points. */
  | { type: 'SUBTRACT_SCORE'; team: 'home' | 'away'; playerId?: string }
  // Game Clock
  | { type: 'START_GAME_CLOCK' }
  | { type: 'STOP_GAME_CLOCK' }
  | { type: 'RESET_GAME_CLOCK' }
  | { type: 'SET_GAME_CLOCK'; seconds: number }
  // Shot Clock
  | { type: 'START_SHOT_CLOCK' }
  | { type: 'STOP_SHOT_CLOCK' }
  | { type: 'RESET_SHOT_CLOCK' }
  | { type: 'SET_SHOT_CLOCK_ENABLED'; enabled: boolean }
  | { type: 'SET_SHOT_CLOCK_DURATION'; seconds: number }
  // Internal tick
  | { type: 'CLOCK_TICK'; deltaMs: number }
  // Fouls (team-level)
  | { type: 'ADD_FOUL';      team: 'home' | 'away' }
  | { type: 'SUBTRACT_FOUL'; team: 'home' | 'away' }
  // Timeouts
  | { type: 'USE_TIMEOUT';     team: 'home' | 'away'; kind: 'full' | 'twenty' }
  | { type: 'RESTORE_TIMEOUT'; team: 'home' | 'away'; kind: 'full' | 'twenty' }
  /** Take back a full timeout called by mistake: +1 remaining, -1 used this phase, ends its countdown */
  | { type: 'UNDO_TIMEOUT'; team: 'home' | 'away' }
  // Period
  | { type: 'ADVANCE_PERIOD' }
  // Team Config
  | { type: 'SET_TEAM_CONFIG'; team: 'home' | 'away'; config: Partial<TeamConfig> }
  // Preset / Game
  | { type: 'LOAD_PRESET'; preset: GameConfig }
  | { type: 'NEW_GAME'; clearTeams: boolean; forceReset?: boolean }
  // Volume
  | { type: 'SET_VOLUME'; level: number }
  // Possession
  | { type: 'SET_POSSESSION'; team: 'home' | 'away' | null }
  // Players
  | { type: 'ADD_PLAYER';    team: 'home' | 'away'; player: Player }
  | { type: 'REMOVE_PLAYER'; team: 'home' | 'away'; playerId: string }
  | { type: 'ADD_PLAYER_FOUL';      team: 'home' | 'away'; playerId: string; kind?: FoulKind }
  | { type: 'SUBTRACT_PLAYER_FOUL'; team: 'home' | 'away'; playerId: string }
  | { type: 'ADD_PLAYER_POINTS';    team: 'home' | 'away'; playerId: string; points: 1 | 2 | 3 }
  | { type: 'ADD_PLAYER_REBOUND';   team: 'home' | 'away'; playerId: string }
  | { type: 'ADD_PLAYER_ASSIST';    team: 'home' | 'away'; playerId: string }
  | { type: 'UPDATE_PLAYER_NAME';   team: 'home' | 'away'; playerId: string; name: string }
  | { type: 'UPDATE_PLAYER_NUMBER'; team: 'home' | 'away'; playerId: string; number: string }
  | { type: 'TOGGLE_PLAYER_ACTIVE'; team: 'home' | 'away'; playerId: string }
  // Utility
  | { type: 'SWITCH_SIDES' }
  | { type: 'LOAD_LIGA_TEAMS'; home: Pick<TeamState, 'config' | 'players'>; away: Pick<TeamState, 'config' | 'players'>; ligaId: string; ligaName: string }
  // Timeout countdown
  | { type: 'START_TIMEOUT'; team: 'home' | 'away' }
  | { type: 'TIMEOUT_TICK'; deltaMs: number }
  | { type: 'END_TIMEOUT' }
  /** Halftime / quarter break countdown on the TV (uses the timeout screen) */
  | { type: 'START_BREAK'; seconds: number; label: string }
  /** Change optional game options without resetting the clock or timeouts (LOAD_PRESET does reset) */
  | { type: 'SET_GAME_OPTIONS'; options: Pick<GameConfig, 'autoShotClockOff' | 'halftimeDurationSeconds' | 'quarterBreakDurationSeconds'> }
  // Alternating possession
  | { type: 'SET_POSSESSION_ARROW'; team: 'home' | 'away' | null }
  | { type: 'USE_ALTERNATING_POSSESSION' }
  // Sponsors
  | { type: 'SET_SPONSOR_LOGOS'; logos: string[] }
  // Undo (handled at store level, not in reducer)
  | { type: 'UNDO' }
  // Extended player stats (Requirement 13)
  /** Credit points to a player for the box score without changing the team score (Monitor 2) */
  | { type: 'CREDIT_PLAYER_POINTS'; team: 'home' | 'away'; playerId: string; points: number; shot?: 'fg2' | 'fg3' | 'ft' | 'vb' }
  | { type: 'ADD_PLAYER_STAT';      team: 'home' | 'away'; playerId: string; stat: 'steals' | 'blocks' | 'fga' | 'fgm' | 'fta' | 'ftm' | 'rebounds' | 'assists' | 'points' | 'fouls' }
  | { type: 'SUBTRACT_PLAYER_STAT'; team: 'home' | 'away'; playerId: string; stat: 'steals' | 'blocks' | 'fga' | 'fgm' | 'fta' | 'ftm' | 'rebounds' | 'assists' | 'points' | 'fouls' }
  | { type: 'UPDATE_PLAYER_STAT';   team: 'home' | 'away'; playerId: string; stat: string; delta: number }
  // Team turnovers (Requirement 14)
  | { type: 'ADD_TURNOVER';      team: 'home' | 'away' }
  | { type: 'SUBTRACT_TURNOVER'; team: 'home' | 'away' }
  // Period snapshot (Requirement 17)
  | { type: 'CAPTURE_PERIOD_SNAPSHOT' }
  // Player photo (Requirement 16)
  | { type: 'ASSIGN_PLAYER_PHOTO'; team: 'home' | 'away'; playerId: string; photoPath: string | null }
  // Show player photos on scoreboard toggle (Requirement 16.4)
  | { type: 'TOGGLE_SHOW_PHOTOS_ON_SCOREBOARD'; enabled: boolean }
  // Authentication / session (Requirement 28)
  | { type: 'AUTH_LOGIN';           username: string; password: string }
  | { type: 'AUTH_LOGOUT' }
  // User management (Requirement 28)
  | { type: 'USER_LIST' }
  | { type: 'USER_CREATE';          username: string; passwordHash: string; role: Role }
  | { type: 'USER_UPDATE';          userId: string; updates: Partial<Pick<UserAccount, 'username' | 'role'>> }
  | { type: 'USER_DELETE';          userId: string }
  | { type: 'USER_CHANGE_PASSWORD'; userId: string; newPasswordHash: string }
  // Backup / restore (Requirement 29)
  | { type: 'BACKUP_CREATE';        destinationPath: string }
  | { type: 'BACKUP_RESTORE';       archivePath: string }
  | { type: 'BACKUP_SCHEDULE_SET';  config: BackupScheduleConfig }
  // Cloud sync (Requirement 30)
  | { type: 'CLOUD_SYNC_CONFIGURE'; config: CloudSyncConfig }
  | { type: 'CLOUD_SYNC_NOW' }
  // Offline sync conflict resolution (Requirement 30, Task 67)
  | { type: 'SYNC_CONFLICT_RESOLVED'; conflictId: string; choice: 'local' | 'remote' }
  // Overlay / streaming (Requirements 33–34)
  | { type: 'OVERLAY_CONFIG_SET';   config: OverlayConfig }
  | { type: 'RTMP_CONFIG_SET';      config: RtmpConfig }
  | { type: 'RTMP_START' }
  | { type: 'RTMP_STOP' }
  // REST API keys (Requirement 35)
  | { type: 'API_KEY_CREATE'; label: string }
  | { type: 'API_KEY_REVOKE';  keyId: string }
  // Layout file export/import
  | { type: 'LAYOUT_SAVE_FILE'; layoutData: string; defaultName: string }
  | { type: 'LAYOUT_LOAD_FILE' }
  // Scoreboard window state
  | { type: 'GET_WINDOW_STATE' }
  | { type: 'SET_WINDOW_FULLSCREEN' }
  | { type: 'SET_WINDOW_WINDOWED' }
  // Liga management
  | { type: 'LIGA_DELETE'; id: string }
  // Volleyball commands
  | { type: 'NEW_VOLLEYBALL_GAME'; clearTeams: boolean }
  | { type: 'ADD_VB_POINT'; team: 'home' | 'away' }
  | { type: 'SUBTRACT_VB_POINT'; team: 'home' | 'away' }
  | { type: 'ADVANCE_SET' }
  | { type: 'USE_VB_TIMEOUT'; team: 'home' | 'away' }
  | { type: 'USE_VB_SUBSTITUTION'; team: 'home' | 'away'; playerId: string }
  | { type: 'SET_SERVING_TEAM'; team: 'home' | 'away' | null };

// ---------------------------------------------------------------------------
// ValidationResult
// ---------------------------------------------------------------------------

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

// ---------------------------------------------------------------------------
// Role and ActionCategory — RBAC (Requirement 28)
// ---------------------------------------------------------------------------

/** The four user roles supported by the application. */
export type Role = 'Admin' | 'Scorekeeper' | 'Coach' | 'Viewer';

/**
 * The action categories used for RBAC permission checks.
 * Each IPC command maps to exactly one of these categories.
 */
export type ActionCategory =
  | 'SCORING'
  | 'CLOCK'
  | 'FOULS'
  | 'TIMEOUTS'
  | 'PLAYER_STATS'
  | 'LIGA_CONFIG'
  | 'USER_MGMT'
  | 'SYSTEM'
  | 'VIEWER'
  | 'STREAMING'
  | 'TOURNAMENT'
  | 'SHARE';

// ---------------------------------------------------------------------------
// Extended Player / Team Statistics (Requirements 13–17, 21)
// ---------------------------------------------------------------------------

// SubstitutionEntry is defined above (near the Player interface).

/**
 * Full in-game per-player statistics.
 * Extends the lightweight Player type with extended tracking fields.
 */
export interface PlayerStats {
  points: number;
  rebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  fga: number;          // field goal attempts
  fgm: number;          // field goal makes (fgm <= fga always)
  fta?: number;         // free throw attempts
  ftm?: number;         // free throw makes (ftm <= fta always)
  fouls: number;
  active: boolean;
  jerseyNumber: string | null;
  photoPath: string | null;
  minutesPlayed: number; // seconds of game-clock time while active
  substitutions: SubstitutionEntry[];
}

/**
 * Team-level stats — turnovers (FG% and total rebounds are derived).
 */
export interface TeamStats {
  turnovers: number;    // >= 0, reset to 0 on NEW_GAME
}

/**
 * Snapshot of all player stats at the end of a period.
 * Used for box-score per-period breakdown (Requirement 17).
 */
export interface PeriodSnapshot {
  period: number;
  teamId: string;       // 'home' | 'away' or Liga team id
  playerSnapshots: PlayerStats[];
  /** Team's cumulative score at the end of this period (absent in older logs). */
  teamScore?: number;
}

// ---------------------------------------------------------------------------
// Game Log (Requirement 18)
// ---------------------------------------------------------------------------

/** Final scores stored in a game log record. */
export interface FinalScores {
  home: number;
  away: number;
}

/**
 * A completed game record persisted to disk.
 */
export interface GameLogRecord {
  id: string;
  ligaId: string;
  date: string;                  // ISO 8601
  homeTeam: string;              // team name
  awayTeam: string;              // team name
  finalScores: FinalScores;
  playerStats: Record<string, PlayerStats>; // keyed by playerId
  events: GameEvent[];
  periodSnapshots: PeriodSnapshot[];
  scheduledGameId?: string;      // link to ScheduledGame if available
  attendance?: number;           // 0–99999, absent when not recorded
}

// ---------------------------------------------------------------------------
// Schedule Management (Requirements 24–27)
// ---------------------------------------------------------------------------

/** Status of a scheduled game entry. */
export type ScheduledGameStatus = 'Scheduled' | 'InProgress' | 'Completed';

/** A scheduled game entry in a Liga. */
export interface ScheduledGame {
  id: string;
  ligaId: string;
  date: string;                  // ISO 8601 date string
  homeTeamId: string;
  awayTeamId: string;
  venueId?: string;
  courtId?: string;              // only present when venueId is set
  assignedStaff: string[];       // array of StaffMember ids
  status: ScheduledGameStatus;
  gameLogId?: string;            // linked game log id when completed
  attendance?: number;           // 0–99999
  matchNodeId?: string;          // link to tournament MatchNode (bidirectional, Requirement 5.2)
}

/** A venue record. */
export interface Venue {
  id: string;
  name: string;                  // 1–80 chars
  address?: string;              // up to 200 chars
}

/** A staff member (referee, scorekeeper, etc.). */
export interface StaffMember {
  id: string;
  name: string;                  // 1–50 chars
  role: string;                  // e.g. 'Referee', 'Scorekeeper', or custom up to 30 chars
}

// ---------------------------------------------------------------------------
// User Accounts (Requirement 28)
// ---------------------------------------------------------------------------

/** A user account stored by RoleStore. */
export interface UserAccount {
  id: string;
  username: string;
  passwordHash: string;          // bcrypt hash — never store plain text
  role: Role;
  createdAt: string;             // ISO 8601
  failedAttempts: number;        // reset to 0 on successful login or lockout expiry
  lockedUntil?: string;          // ISO 8601; absent when not locked
}

// ---------------------------------------------------------------------------
// Audit Log (Requirement 31)
// ---------------------------------------------------------------------------

/** A single entry in the append-only audit log. */
export interface AuditEntry {
  id: string;
  timestamp: string;             // ISO 8601 UTC
  username: string;
  role: Role;
  actionType: string;            // command type or API endpoint
  entityId: string;              // affected entity id (e.g. playerId, ligaId)
  previousValue: unknown;        // serialised previous state
  newValue: unknown;             // serialised new state
}

/** Filter parameters for querying the audit log. */
export interface AuditFilter {
  fromDate?: string;             // ISO 8601
  toDate?: string;               // ISO 8601
  username?: string;
  actionType?: string;
  /** Any of these action types (quick-filter groups). Ignored when `actionType` is set. */
  actionTypes?: string[];
  /** Return only the newest N entries (still in ascending order). Used by the Audit Log view. */
  limit?: number;
}

/** Row counts for the Audit Log quick-filter chips (whole database, not just the loaded page). */
export interface AuditCounts {
  total: number;
  byAction: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Backup & Recovery (Requirement 29)
// ---------------------------------------------------------------------------

/** Manifest file included in every backup archive. */
export interface BackupManifest {
  createdAt: string;             // ISO 8601
  appVersion: string;
  files: string[];               // relative paths of all included files
}

/** Admin-configured automatic backup schedule. */
export interface BackupScheduleConfig {
  enabled: boolean;
  frequency: 'daily' | 'weekly' | 'monthly';
  destinationFolder: string;
}

/** One backup archive found in the backup folder. */
export interface BackupListEntry {
  path: string;
  name: string;
  /** File modification time, ISO 8601. */
  modifiedAt: string;
  sizeBytes: number;
  /** 'auto' = created by the automatic backup (scoreboard_auto_*.zip). */
  kind: 'auto' | 'manual';
  /** Where the file lives, e.g. 'OneDrive', 'USB BACKUP (E:)', 'Drive D:' (all-locations list). */
  location?: string;
}

/** One place automatic backups are copied to (primary folder, backup USB, second fixed drive). */
export interface BackupTargetInfo {
  id: string;
  kind: 'primary' | 'usb' | 'fixed';
  label: string;
  folder: string | null;
  /** Primary and fixed drives: true when present; USB: true when plugged in now. */
  connected: boolean;
  lastCopyAt: string | null;
  lastResult: 'success' | 'failed' | null;
  lastError: string | null;
}

/** Snapshot of the automatic-backup state, shown in Settings and the StatusBar. */
export interface BackupStatusInfo {
  folder: string;
  /** True when the folder is inside a OneDrive folder (synced off-PC). */
  isCloud: boolean;
  source: 'override' | 'onedrive' | 'documents';
  /** A OneDrive folder exists but nobody is signed in to OneDrive (nothing uploads) */
  oneDriveSignedOut?: boolean;
  folderOverride: string | null;
  autoEnabled: boolean;
  lastSuccessAt: string | null;
  lastSuccessPath: string | null;
  lastAttemptAt: string | null;
  lastResult: 'success' | 'failed' | null;
  lastError: string | null;
  backups: BackupListEntry[];
  /** Backups from every location (primary, D:, USBs), newest first, each with a location label. */
  allBackups?: BackupListEntry[];
  targets?: BackupTargetInfo[];
  /** Drive discovery works (Windows and the query succeeded) */
  drivesSupported?: boolean;
  /** A marked backup USB is plugged in right now */
  usbBackupConnected?: boolean;
}

// ---------------------------------------------------------------------------
// Offline Sync (Requirement 30)
// ---------------------------------------------------------------------------

/** A queued local change pending upload to the cloud endpoint. */
export interface PendingChange {
  id: string;
  timestamp: string;             // ISO 8601 UTC
  entityType: string;            // e.g. 'liga', 'gameLog', 'roster'
  entityId: string;
  changeType: 'CREATE' | 'UPDATE' | 'DELETE';
  payload: unknown;              // serialised entity or delta
}

/**
 * A record as seen from one side (local or remote) of a sync conflict.
 * Carries enough context for the operator to choose which version to keep.
 */
export interface SyncRecord {
  /** The entity type (e.g. 'gameState', 'liga', 'gameLog'). */
  entityType: string;
  /** The entity identifier. */
  entityId: string;
  /** ISO 8601 UTC timestamp of when this version was last modified. */
  lastModifiedAt: string;
  /** Human-readable description of the change (e.g. field name → old/new value). */
  fields: Array<{ field: string; value: unknown }>;
}

// ---------------------------------------------------------------------------
// Cloud Sync (Requirement 30)
// ---------------------------------------------------------------------------

/** Admin-configured cloud synchronisation settings. */
export interface CloudSyncConfig {
  enabled: boolean;
  endpointUrl: string;           // must start with https://
  apiKey: string;                // encrypted at rest via safeStorage
}

/**
 * A single record wrapped for transmission to the Cloud Sync endpoint.
 * The endpoint receives batches of these as a JSON array.
 */
export interface SyncEnvelope {
  entityType: 'liga' | 'gameLog' | 'auditLog' | 'roster';
  entityId: string;
  lastModified: string;          // ISO 8601 UTC
  operation: 'upsert' | 'delete';
  data: unknown;                 // entity-specific payload
}

/** Outcome of a single Cloud Sync attempt. */
export interface SyncResult {
  success: boolean;
  recordsTransmitted: number;
  startedAt: string;             // ISO 8601 UTC
  completedAt: string;           // ISO 8601 UTC
  error?: string;
}

// ---------------------------------------------------------------------------
// Live Streaming / Overlay (Requirements 33–34)
// ---------------------------------------------------------------------------

/** Configuration for the browser-source overlay webpage. */
export interface OverlayConfig {
  visibleElements: string[];     // e.g. ['score', 'clock', 'period', 'fouls']
  fontScaleFactor: number;       // e.g. 1.0 = 100%
  backgroundAlpha: number;       // 0.0 = fully transparent, 1.0 = fully opaque
}

/** RTMP streaming destination configuration. */
export interface RtmpConfig {
  destinationUrl: string;        // rtmp:// URL
  streamKey: string;
}

/** Live status of the RTMP stream (Requirement 33). */
export interface RtmpStatus {
  active: boolean;               // true while streaming (or attempting to reconnect)
  elapsedSeconds: number;        // seconds elapsed since the stream started
  error: string | null;         // last error message, or null when healthy
}

// ---------------------------------------------------------------------------
// Mobile Viewer (Requirement 36)
// ---------------------------------------------------------------------------

/** Status of the mobile-friendly viewer server (Requirement 36). */
export interface MobileViewerStatus {
  running: boolean;
  port: number;
  localUrl: string | null;       // http://<localIPv4>:<port> when running, else null
  qrCodeDataUri: string | null;  // base64 PNG data URI of the local URL when running, else null
}

// ---------------------------------------------------------------------------
// Remote Monitor 2 (Stats Control served over LAN)
// ---------------------------------------------------------------------------

export interface RemoteStatsStatus {
  running: boolean;
  port: number;
  localUrl: string | null;       // http://<localIPv4>:<port> when running, else null
  pin: string;                   // PIN the second operator types in the browser
  qrCodeDataUri: string | null;  // QR of localUrl when running, else null
  clientCount: number;           // authenticated browsers currently connected
  /** Other addresses to try when the PC has several networks (best first, excludes localUrl). */
  otherUrls?: string[];
}

/** Windows network/firewall check for the LAN servers (phone can't connect after a Wi-Fi change). */
export interface NetworkCheck {
  /** 'Public' | 'Private' | 'DomainAuthenticated' per connected adapter, e.g. "Wi-Fi: Private" */
  profiles: string[];
  /** true when an Allow rule for this app covers every connected profile */
  firewallOk: boolean | null;
  /** short reason shown to the operator */
  message: string;
}

// ---------------------------------------------------------------------------
// REST API Keys (Requirement 35)
// ---------------------------------------------------------------------------

/** An API key record issued to an external system. */
export interface ApiKey {
  id: string;
  label: string;                 // human-readable description (1–50 chars)
  keyHash: string;               // SHA-256 hex hash of the raw key (matches ApiServer.hashApiKey)
  createdAt: string;             // ISO 8601
  active: boolean;
}

/** Status of the local REST API server (Requirement 34.1). */
export interface ApiServerStatus {
  running: boolean;
  port: number;
  enabled: boolean;
  portConflict: boolean;
}

// ---------------------------------------------------------------------------
// Built-in Preset Constants
// ---------------------------------------------------------------------------

export const NBA_RULES: GameConfig = {
  periodDurationMinutes: 12,
  periodCount: 4,
  overtimeDurationMinutes: 5,
  shotClockDurationSeconds: 24,
  bonusThreshold: 5,
  foulOutLimit: 6,
  fullTimeoutsPerTeam: 7,
  twentySecTimeoutsPerTeam: 1,
  timeoutDurationSeconds: 60,
} as const;

export const FIBA_RULES: GameConfig = {
  periodDurationMinutes: 10,
  periodCount: 4,
  overtimeDurationMinutes: 5,
  shotClockDurationSeconds: 24,
  bonusThreshold: 4,
  foulOutLimit: 5,
  fullTimeoutsPerTeam: 5,
  twentySecTimeoutsPerTeam: 0,
  timeoutDurationSeconds: 60,
} as const;

// ---------------------------------------------------------------------------
// DEFAULT_GAME_STATE factory
// ---------------------------------------------------------------------------

export function makeDefaultPlayer(): Player {
  return {
    id: '', number: '', name: '', fouls: 0, points: 0, rebounds: 0, assists: 0,
    active: true, fouledOut: false,
    steals: 0, blocks: 0, fga: 0, fgm: 0, fta: 0, ftm: 0, minutesPlayed: 0, substitutions: [],
    photoPath: null,
  };
}

export function DEFAULT_GAME_STATE(): GameState {
  const config: GameConfig = { ...FIBA_RULES };
  const defaultStartingFive = (prefix: string): Player[] => [
    { ...makeDefaultPlayer(), id: `${prefix}-p1`, number: '1', name: 'Player 1', active: true },
    { ...makeDefaultPlayer(), id: `${prefix}-p2`, number: '2', name: 'Player 2', active: true },
    { ...makeDefaultPlayer(), id: `${prefix}-p3`, number: '3', name: 'Player 3', active: true },
    { ...makeDefaultPlayer(), id: `${prefix}-p4`, number: '4', name: 'Player 4', active: true },
    { ...makeDefaultPlayer(), id: `${prefix}-p5`, number: '5', name: 'Player 5', active: true },
  ];
  const defaultTeam = (name: string, color: string): TeamState => ({
    config: { name, color, logoPath: null, playerImagePath: null },
    score: 0,
    fouls: 0,
    turnovers: 0,
    timeouts: {
      fullRemaining: config.fullTimeoutsPerTeam,
      twentyRemaining: config.twentySecTimeoutsPerTeam,
      firstHalfUsed: 0,
      secondHalfUsed: 0,
      overtimeUsed: 0,
    },
    players: defaultStartingFive(name.toLowerCase()),
  });

  return {
    sport: 'basketball',
    gamePhase: 'in-game',  // Changed from 'pre-game' - skip pre-game screen by default
    gameConfig: config,
    home: defaultTeam('Home', '#3B82F6'),
    away: defaultTeam('Away', '#EF4444'),
    gameClock: {
      displayMs: config.periodDurationMinutes * 60 * 1000,
      running: false,
      configuredDurationMs: config.periodDurationMinutes * 60 * 1000,
    },
    shotClock: {
      displayMs: config.shotClockDurationSeconds * 1000,
      running: false,
      configuredDurationSeconds: config.shotClockDurationSeconds,
      enabled: true,
    },
    period: {
      current: 1,
      format: 'quarters',
      isOvertime: false,
      overtimeNumber: 0,
    },
    volume: 0.8,
    possession: null,
    events: [],
    ligaId: null,
    ligaName: null,
    timeout: null,
    sponsorLogos: [],
    periodSnapshots: [],
    showPhotosOnScoreboard: false,
    volleyball: undefined,
  };
}


// ---------------------------------------------------------------------------
// Tournament Bracketing (Requirements 1–10)
// ---------------------------------------------------------------------------

/** Supported bracket formats for tournament play. */
export type BracketFormat = 'single-elimination' | 'double-elimination' | 'round-robin';

/** Status of a tournament lifecycle. */
export type TournamentStatus = 'pending' | 'seeding' | 'in-progress' | 'completed';

/** Status of an individual match node within a bracket. */
export type MatchNodeStatus = 'pending' | 'scheduled' | 'in-progress' | 'completed' | 'bye';

/** Full tournament state persisted as JSON. */
export interface Tournament {
  id: string;
  ligaId: string;
  name: string;
  format: BracketFormat;
  status: TournamentStatus;
  createdAt: string;
  updatedAt: string;
  seeds: TournamentSeed[];
  rounds: Round[];
  matchNodes: MatchNode[];
  winnersBracket?: Round[];
  losersBracket?: Round[];
  grandFinal?: MatchNode;
  standings?: RoundRobinStanding[];
  championTeamId?: string;
  options: BracketOptions;
}

/** Options controlling bracket generation behavior. */
export interface BracketOptions {
  consolationMatch: boolean;
}

/** Lightweight tournament metadata for listing. */
export interface TournamentSummary {
  id: string;
  name: string;
  format: BracketFormat;
  status: TournamentStatus;
  createdAt: string;
  teamCount: number;
  championTeamId?: string;
}

/** A seeded team entry within a tournament. */
export interface TournamentSeed {
  seedNumber: number;
  teamId: string;
  teamName: string;
  record: { wins: number; losses: number };
  pointDifferential: number;
}

/** A single match/contest within the bracket structure. */
export interface MatchNode {
  id: string;
  roundIndex: number;
  position: number;
  bracketSection: 'winners' | 'losers' | 'final' | 'consolation' | 'round-robin';
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeSeed: number | null;
  awaySeed: number | null;
  homeSourceMatchId: string | null;
  awaySourceMatchId: string | null;
  homeSourceIsLoser: boolean;
  awaySourceIsLoser: boolean;
  status: MatchNodeStatus;
  homeScore: number | null;
  awayScore: number | null;
  winnerTeamId: string | null;
  loserTeamId: string | null;
  scheduledGameId: string | null;
  gameLogId: string | null;
  isBye: boolean;
}

/** A round within the bracket (ordered set of match nodes). */
export interface Round {
  index: number;
  name: string;
  matchNodeIds: string[];
}

/** Standing entry for round-robin format tournaments. */
export interface RoundRobinStanding {
  teamId: string;
  teamName: string;
  played: number;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDifferential: number;
}

/** Full bracket state payload sent over WebSocket on initial connection. */
export interface BracketPayload {
  tournamentId: string;
  name: string;
  format: BracketFormat;
  status: TournamentStatus;
  seeds: TournamentSeed[];
  matchNodes: MatchNode[];
  rounds: Round[];
  winnersBracket?: Round[];
  losersBracket?: Round[];
  grandFinal?: MatchNode;
  standings?: RoundRobinStanding[];
  championTeamId?: string;
}

/** Incremental bracket update payload sent over WebSocket after match results. */
export interface BracketUpdatePayload {
  tournamentId: string;
  updatedMatchNodes: MatchNode[];
  newScheduledGames?: string[];
  status: TournamentStatus;
  championTeamId?: string;
}

// ---------------------------------------------------------------------------
// Tournament IPC Query Types
// ---------------------------------------------------------------------------

/** Discriminated union of all tournament-related IPC query messages. */
export type TournamentQuery =
  | { type: 'TOURNAMENT_CREATE'; ligaId: string; name: string; format: BracketFormat }
  | { type: 'TOURNAMENT_DELETE'; tournamentId: string }
  | { type: 'TOURNAMENT_RESET'; tournamentId: string }
  | { type: 'TOURNAMENT_LIST'; ligaId: string }
  | { type: 'TOURNAMENT_LOAD'; tournamentId: string }
  | { type: 'TOURNAMENT_AUTO_SEED'; tournamentId: string }
  | { type: 'TOURNAMENT_MANUAL_SEED'; tournamentId: string; teamIds: string[] }
  | { type: 'TOURNAMENT_GENERATE_BRACKET'; tournamentId: string; options?: BracketOptions }
  | { type: 'TOURNAMENT_RECORD_RESULT'; tournamentId: string; matchNodeId: string; homeScore: number; awayScore: number }
  | { type: 'TOURNAMENT_REVERT_RESULT'; tournamentId: string; matchNodeId: string }
  | { type: 'TOURNAMENT_EXPORT_PDF'; tournamentId: string }
  | { type: 'TOURNAMENT_PRINT'; tournamentId: string };

// ---------------------------------------------------------------------------
// Social Media Sharing (Requirement 35)
// ---------------------------------------------------------------------------

/** Supported social media platforms for score sharing. */
export type SocialPlatform = 'twitter' | 'facebook';

/** The token status for a given platform. */
export type SocialTokenStatus = 'valid' | 'expired' | 'missing';

/** A share post assembled by the operator before dispatch. */
export interface SharePost {
  platform: SocialPlatform;
  text: string;              // editable by operator before posting
  imagePng?: Buffer;         // optional screenshot attachment
}

/** Discriminated union of all social-share IPC query messages. */
export type SocialShareQuery =
  | { type: 'SHARE_GENERATE_TEXT' }
  | { type: 'SHARE_CAPTURE_SCREENSHOT' }
  | { type: 'SHARE_POST'; platform: SocialPlatform; text: string; attachScreenshot: boolean }
  | { type: 'SHARE_OAUTH_INITIATE'; platform: SocialPlatform }
  | { type: 'SHARE_TOKEN_STATUS'; platform: SocialPlatform }
  | { type: 'SHARE_TOKEN_REVOKE'; platform: SocialPlatform };

// ---------------------------------------------------------------------------
// Cloud backup (phase 2)
// ---------------------------------------------------------------------------

export interface CloudBackupStatus {
  /** Endpoint configured (otherwise everything below is inert) */
  enabled: boolean;
  registered: boolean;
  pending: number;
  lastUploadAt: string | null;
  lastUploadName: string | null;
  lastResult: 'success' | 'failed' | null;
  lastError: string | null;
  /** Last attempt could not reach the server (venue offline) - informational, not an error */
  offline: boolean;
  nextAttemptAt: string | null;
  hasHardwareId: boolean;
  /** True when local secrets are stored unencrypted because OS safeStorage is unavailable. */
  secretsPlaintext?: boolean;
}
