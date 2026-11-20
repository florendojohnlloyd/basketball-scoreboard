# Graph Report - Scoreboard App  (2026-11-20)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 2833 nodes · 6256 edges · 130 communities (116 shown, 14 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 256 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `4e854334`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13
- Community 14
- Community 15
- Community 16
- Community 17
- Community 18
- Community 19
- Community 20
- Community 21
- Community 22
- Community 23
- Community 24
- Community 25
- Community 26
- Community 27
- Community 28
- Community 29
- Community 30
- Community 31
- Community 32
- Community 33
- Community 34
- Community 35
- Community 36
- Community 37
- Community 38
- Community 39
- Community 40
- Community 41
- Community 42
- Community 43
- Community 44
- Community 45
- Community 46
- Community 47
- Community 48
- Community 49
- Community 50
- Community 51
- Community 52
- Community 53
- Community 54
- Community 55
- Community 56
- Community 57
- Community 58
- Community 59
- Community 60
- Community 61
- Community 62
- Community 63
- Community 64
- Community 65
- Community 66
- Community 67
- Community 68
- Community 69
- Community 70
- Community 71
- Community 72
- Community 73
- Community 74
- Community 75
- Community 76
- Community 77
- Community 78
- Community 79
- Community 80
- Community 81
- Community 82
- Community 83
- Community 84
- Community 85
- Community 86
- Community 87
- Community 88
- Community 89
- Community 90
- Community 91
- Community 92
- Community 93
- Community 94
- Community 95
- Community 96
- Community 97
- Community 98
- Community 99
- Community 100
- Community 101
- Community 102
- Community 103
- Community 104
- Community 105
- Community 106
- Community 107
- Community 108
- Community 109
- Community 110
- Community 111
- Community 112
- Community 113
- Community 114
- Community 115
- Community 116
- Community 117
- Community 118
- Community 119
- Community 120
- Community 121
- Community 122
- Community 123
- Community 124
- Community 126
- Community 128

## God Nodes (most connected - your core abstractions)
1. `createIpcRouter()` - 150 edges
2. `react` - 126 edges
3. `vitest` - 72 edges
4. `sendCommand()` - 67 edges
5. `useControlPanelStore` - 57 edges
6. `GameState` - 51 edges
7. `DEFAULT_GAME_STATE()` - 39 edges
8. `LigaStore` - 36 edges
9. `uiConfirm()` - 35 edges
10. `SCOREBOARD_EVENT` - 33 edges

## Surprising Connections (you probably didn't know these)
- `SyncConflictItem` --references--> `SyncRecord`  [EXTRACTED]
  backup/login-pin-2026-11-10/src/renderer/controlPanel/App.tsx → src/shared/types.ts
- `PlayerRow` --references--> `PlayerStats`  [EXTRACTED]
  src/renderer/controlPanel/components/BoxScoreView.tsx → src/shared/types.ts
- `Props` --references--> `GameState`  [EXTRACTED]
  src/renderer/shared/QuarterScoreTable.tsx → src/shared/types.ts
- `UserRow` --references--> `Role`  [EXTRACTED]
  src/renderer/controlPanel/components/UserManagementView.tsx → src/shared/types.ts
- `ScheduleManagementViewProps` --references--> `LigaTeam`  [EXTRACTED]
  src/renderer/controlPanel/components/ScheduleManagementView.tsx → src/shared/types.ts

## Import Cycles
- None detected.

## Communities (130 total, 14 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.05
Nodes (76): activeVersion(), AMBER, appliedVars, applyColors(), baseColors(), BUILT_IN_VERSIONS, builtIn(), colorKey() (+68 more)

### Community 1 - "Community 1"
Cohesion: 0.05
Nodes (61): exceljs@^4.4.0, exceljs, SeasonStats, assertWritable(), autoFitColumns(), BOX_SCORE_HEADERS, boxScoreRowToCells(), boxScoreTotalsToCells() (+53 more)

### Community 2 - "Community 2"
Cohesion: 0.04
Nodes (20): ApiServer, AutosaveStore, GameStore, clockJustExpired(), createIpcRouter(), auditClock(), auditCommand(), auditPeriod() (+12 more)

### Community 3 - "Community 3"
Cohesion: 0.04
Nodes (39): App(), AppScreen, AuthenticatedApp(), handleSaveAndNewGame(), buildPlayerStats(), ControlPanel(), handleTabChange(), ligaSport() (+31 more)

### Community 4 - "Community 4"
Cohesion: 0.04
Nodes (66): allowScripts, electron@30.5.1, esbuild@0.21.5, author, description, devDependencies, electron-builder@26.15.3, @electron/rebuild@4.2.0 (+58 more)

### Community 5 - "Community 5"
Cohesion: 0.06
Nodes (54): BASKET_CYCLE, BASKET_SHOTS, hitterAt(), IDLE, LoginShowcase(), PoseState, reducedMotion(), Scene (+46 more)

### Community 6 - "Community 6"
Cohesion: 0.05
Nodes (35): base64Url(), BrowserOpenFn, createSafeStorageTokenStore(), createSocialShareService(), ensureAccessToken(), isExpired(), storeTokenFromResponse(), tryRefresh() (+27 more)

### Community 7 - "Community 7"
Cohesion: 0.05
Nodes (25): AdvanceResult, BracketEngine, readFile(), isValidTournamentData(), RevertResult, SeedResult, TournamentIndex, VALID_FORMATS (+17 more)

### Community 8 - "Community 8"
Cohesion: 0.07
Nodes (56): addRun(), legHeight(), PoseDef, smooth(), Vec3, along(), ARM_HIGH, ARM_LOW (+48 more)

### Community 9 - "Community 9"
Cohesion: 0.06
Nodes (36): JERSEYS, JerseyWithNumber(), PlayerStatsTableProps, TvShotClockValue(), TvShotClockValueProps, splitShotClockMs(), Monitor2View, onMonitor2ViewRequest() (+28 more)

### Community 10 - "Community 10"
Cohesion: 0.06
Nodes (52): Joint, ScoreState, sideSign(), spikeFocus(), timeScale(), applyPose(), athleteFactory(), bakeSkinned() (+44 more)

### Community 11 - "Community 11"
Cohesion: 0.09
Nodes (33): __dirname, doc, makeCoverPage(), OUT, spacer(), bullet(), __dirname, doc (+25 more)

### Community 12 - "Community 12"
Cohesion: 0.07
Nodes (45): BACK_AX, BACK_Z, ballInPlay(), blendPose(), BLOCK_GAP, BLOCKER, CameraView, cameraView() (+37 more)

### Community 13 - "Community 13"
Cohesion: 0.08
Nodes (24): checkNetwork(), fixFirewall(), psq(), runPowerShell(), detectImageType(), QueryMessage, REMOTE_STATS_ALLOWED_QUERIES, REMOTE_STATS_SENDER_ID (+16 more)

### Community 14 - "Community 14"
Cohesion: 0.07
Nodes (21): BracketEngineDeps, buildRtmpOutputUrl(), defaultFfmpegSpawner(), FfmpegProcess, FfmpegSpawner, isValidRtmpUrl(), OverlayServer, OverlayServerOptions (+13 more)

### Community 15 - "Community 15"
Cohesion: 0.08
Nodes (26): ApiPagination, ApiRequestAudit, ApiResponse, buildOpenApiSpec(), createApiServer(), attachAudit(), authMiddleware(), buildApp() (+18 more)

### Community 16 - "Community 16"
Cohesion: 0.07
Nodes (12): LigaStore, GameLogSummary, ScheduleManagementViewProps, mockAlert, mockConfirm, mockInvoke, TEAMS, Liga (+4 more)

### Community 17 - "Community 17"
Cohesion: 0.09
Nodes (25): ScoreTab(), ScoreTabProps, ScoreTab(), ScoreTabProps, monogram(), TeamScorePad(), C, Pad() (+17 more)

### Community 18 - "Community 18"
Cohesion: 0.09
Nodes (19): react, @testing-library/react, @testing-library/user-event, zustand, TimeoutPanelProps, GS, Store, GS (+11 more)

### Community 19 - "Community 19"
Cohesion: 0.09
Nodes (31): FoulPanel(), handleAdd(), handleSubtract(), handleThresholdChange(), FoulPanelProps, GameClockControl(), commitSetClock(), handleInputKeyDown() (+23 more)

### Community 20 - "Community 20"
Cohesion: 0.20
Nodes (35): bullet(), codeBlock(), __dirname, doc, heading1(), heading3(), hr(), imgBlock() (+27 more)

### Community 21 - "Community 21"
Cohesion: 0.07
Nodes (22): API_KEY_LABEL_MAX, API_PORT_MAX, API_PORT_MIN, ApiKeysPanel(), handleRevoke(), handleStart(), ApiStatus, DEFAULT_API_PORT (+14 more)

### Community 22 - "Community 22"
Cohesion: 0.06
Nodes (3): AppScreen, LigaSummary, Tab

### Community 23 - "Community 23"
Cohesion: 0.10
Nodes (32): three@^0.160.1, three, BALL_R, BallAnchor, dunkFocus(), Hand, timeScale(), AthleteModel (+24 more)

### Community 24 - "Community 24"
Cohesion: 0.07
Nodes (21): ExtendedClockEngine, PREDEFINED_ROLES, handleAdd(), StaffManagementViewProps, validateStaffName(), validateStaffRole(), StatAction, ApiServerStatus (+13 more)

### Community 25 - "Community 25"
Cohesion: 0.11
Nodes (19): BUILT_IN_NAMES, BUILT_IN_PRESETS, createPresetStore(), PresetStore, StoreSchema, validateGameConfig(), validatePresetName(), makeStore() (+11 more)

### Community 26 - "Community 26"
Cohesion: 0.13
Nodes (24): clamp(), clearFouls(), createGameStore(), gameReducer(), makeEvent(), other(), resetGameClock(), restoreAutoShotClock() (+16 more)

### Community 27 - "Community 27"
Cohesion: 0.14
Nodes (19): AdvancedMetricsPanel(), formatMinutes(), formatPEI(), formatPlusMinus(), PlayerMetricsRow(), PlayerMetricsRowProps, TeamMetricsSection(), TeamMetricsSectionProps (+11 more)

### Community 28 - "Community 28"
Cohesion: 0.07
Nodes (29): dependencies, bcryptjs@^3.0.3, electron-log@^5.4.4, electron-store@^8.2.0, electron-updater@^6.8.9, express-rate-limit@8.5.2, fluent-ffmpeg@2.1.3, form-data@4.0.6 (+21 more)

### Community 29 - "Community 29"
Cohesion: 0.12
Nodes (23): boundsStore, createWindowManager(), assignScoreboardToDisplay(), createWindows(), dispose(), emitDisplayDisconnected(), ensureScreenListeners(), getAvailableDisplays() (+15 more)

### Community 30 - "Community 30"
Cohesion: 0.11
Nodes (16): ws, getLocalIPv4(), TYPES, createVolleyLinkServer(), loadHtml(), onConnection(), start(), isLoopback() (+8 more)

### Community 31 - "Community 31"
Cohesion: 0.11
Nodes (13): API_KEY_LABEL_MAX, API_KEY_LABEL_MIN, ApiConfig, ApiKeyStore, CreateApiKeyResult, createApiKeyStore(), isValidLabel(), MAX_ACTIVE_API_KEYS (+5 more)

### Community 32 - "Community 32"
Cohesion: 0.08
Nodes (6): QueryMessage, REMOTE_STATS_ALLOWED_QUERIES, REMOTE_STATS_SENDER_ID, REMOTE_STATS_USER_ID, Session, sessionMap

### Community 33 - "Community 33"
Cohesion: 0.12
Nodes (19): electron@^30.0.0, electron, createAutosaveStore(), writeNow(), dataDir(), savePath(), checkForUpdates(), initAutoUpdater() (+11 more)

### Community 34 - "Community 34"
Cohesion: 0.11
Nodes (9): createIpcRouter(), auditClock(), auditCommand(), auditPeriod(), auditSummary(), extractEntityId(), detectImageType(), requiredCategory() (+1 more)

### Community 35 - "Community 35"
Cohesion: 0.12
Nodes (20): ClientInfo, DEFAULT_REMOTE_STATS_PORT, defaultRendererDir(), generateRemotePin(), isValidRemotePin(), isValidRemotePort(), REMOTE_SHIM_JS, REMOTE_STATS_PIN_LENGTH (+12 more)

### Community 36 - "Community 36"
Cohesion: 0.11
Nodes (21): seamAt(), Sport, ballTexture(), cells(), EDGE_COS, featherTexture(), glowTexture(), HOLE_COS (+13 more)

### Community 37 - "Community 37"
Cohesion: 0.13
Nodes (20): DeleteConfirmModal(), DeleteConfirmModalProps, FieldState, GameConfigPanel(), handleApplyConfig(), handleLoadPreset(), handleSaveAsConfirm(), validateAll() (+12 more)

### Community 38 - "Community 38"
Cohesion: 0.14
Nodes (20): hasWebGL(), ShotState, Arena(), ArenaSport, EyeIcon(), loadBestStreak(), LoginScreen(), handleLogin() (+12 more)

### Community 39 - "Community 39"
Cohesion: 0.13
Nodes (19): createRemoteStatsServer(), broadcastEvent(), broadcastRaw(), broadcastState(), clearFailures(), getClientCount(), getLocalUrl(), getStatus() (+11 more)

### Community 40 - "Community 40"
Cohesion: 0.13
Nodes (19): DEFAULT_CONFIG, formatElapsed(), isValidOverlayPort(), isValidRtmpUrl(), LiveStreamingPanel(), handleFontScale(), handleStartOverlay(), handleStartStream() (+11 more)

### Community 41 - "Community 41"
Cohesion: 0.13
Nodes (17): CreateErrors, formatLabel(), statusClass(), statusLabel(), TournamentManager(), handleCreate(), handleDelete(), handleDragOver() (+9 more)

### Community 43 - "Community 43"
Cohesion: 0.13
Nodes (18): Blob, createLiquidFire(), emit(), fit(), frame(), EmitterState, FireEmitter, LiquidFire (+10 more)

### Community 44 - "Community 44"
Cohesion: 0.11
Nodes (21): COLORS, SHORTCUTS, Sport, TERMS, englishVoices(), hasSpeech(), M1_BASKETBALL, M1_VOLLEYBALL (+13 more)

### Community 45 - "Community 45"
Cohesion: 0.14
Nodes (17): createRemoteStatsServer(), broadcastEvent(), broadcastRaw(), broadcastState(), clearFailures(), getClientCount(), getLocalUrl(), getStatus() (+9 more)

### Community 46 - "Community 46"
Cohesion: 0.18
Nodes (18): BracketSectionProps, DoubleElimViewProps, MatchCard(), MatchCardProps, statusLabel(), statusModifier(), TeamRow(), TeamRowProps (+10 more)

### Community 47 - "Community 47"
Cohesion: 0.14
Nodes (17): GameHistoryView(), handleDeleteLog(), GameLogSummary, LogDetailView(), PeriodControl(), handleFormatChange(), handleNewGame(), handleNextPeriod() (+9 more)

### Community 48 - "Community 48"
Cohesion: 0.16
Nodes (19): EditableText(), EditableTextProps, FitText(), loadToLabels(), loadToLayout(), measureTextWidth(), saveToLabels(), saveToLayout() (+11 more)

### Community 49 - "Community 49"
Cohesion: 0.12
Nodes (8): AuditLogSink, CloudSyncServiceConfig, HttpsResponse, HttpsTransmitter, RecordSource, SyncCheckpointStore, CloudSyncConfig, SyncEnvelope

### Community 50 - "Community 50"
Cohesion: 0.12
Nodes (16): Blob, createLiquidFire(), emit(), ensureField(), fit(), frame(), goLite(), EmitterState (+8 more)

### Community 51 - "Community 51"
Cohesion: 0.13
Nodes (17): ContentProps, formatDate(), getPasswordStrength(), ROLES, StrengthMeter(), StrengthResult, UserManagementContent(), closeDeleteModal() (+9 more)

### Community 52 - "Community 52"
Cohesion: 0.10
Nodes (20): build, appId, asarUnpack, directories, extraResources, files, icon, nsis (+12 more)

### Community 53 - "Community 53"
Cohesion: 0.15
Nodes (9): computeLeaderboards(), buildLeaderboard(), computeSeasonAverages(), buildTeamAvg(), emptyLeaderboards(), round1(), TEST_USER_DATA, GameLogRecord (+1 more)

### Community 54 - "Community 54"
Cohesion: 0.17
Nodes (15): buildLocalUrl(), createMobileViewerServer(), broadcast(), broadcastMessage(), closeDisabledResponder(), disable(), generateQrCode(), getLocalUrl() (+7 more)

### Community 55 - "Community 55"
Cohesion: 0.17
Nodes (16): createOverlayServer(), broadcast(), broadcastMessage(), clearRtmpTimers(), currentRtmpStatus(), getRtmpStatus(), handleRtmpConnectionLoss(), spawnRtmpProcess() (+8 more)

### Community 56 - "Community 56"
Cohesion: 0.20
Nodes (15): action(), ballAt(), BallState, BOUNCE, bump(), clamp01(), FLOOR_Y, lerp() (+7 more)

### Community 57 - "Community 57"
Cohesion: 0.18
Nodes (17): isLowEndDevice(), bezier(), CONFETTI_COLORS, Frame, HeatTier, heatTier(), LEVELS, LoginCourt() (+9 more)

### Community 58 - "Community 58"
Cohesion: 0.20
Nodes (10): ClockDisplay(), ShotClockDisplay(), PlayerPhoto(), TeamSection(), TeamSectionProps, ScoreboardStore, useScoreboardStore, GS (+2 more)

### Community 59 - "Community 59"
Cohesion: 0.11
Nodes (7): APP_MAIN, ELECTRON_EXE, LaunchResult, APP_MAIN, ELECTRON_EXE, @playwright/test@^1.49.1, @playwright/test

### Community 60 - "Community 60"
Cohesion: 0.15
Nodes (8): PlayerRow, RosterManagementViewProps, TeamRosterModalProps, mockAlert, mockConfirm, mockInvoke, LigaPlayer, LigaTeam

### Community 61 - "Community 61"
Cohesion: 0.19
Nodes (12): App(), measureTextWidth(), ScoreboardName(), VolleyballScoreboardLayout(), DEFAULTS, load(), save(), TimeoutLayout (+4 more)

### Community 62 - "Community 62"
Cohesion: 0.18
Nodes (12): Arena(), EyeIcon(), LoginScreen(), handleLogin(), handleSetup(), miss(), score(), startLockoutCountdown() (+4 more)

### Community 63 - "Community 63"
Cohesion: 0.17
Nodes (11): audioEngine, ScoreboardEvent, DraggableWidget(), DraggableWidgetProps, WidgetLayout, DEFAULT_CONTROL_LAYOUTS, LayoutEditor(), resetLayouts() (+3 more)

### Community 64 - "Community 64"
Cohesion: 0.15
Nodes (14): ScheduleManagementView(), handleAdd(), handleAssignStaff(), handleDelete(), handleDeleteVenue(), handleLinkLog(), handleSaveAttendance(), handleUnassignStaff() (+6 more)

### Community 65 - "Community 65"
Cohesion: 0.18
Nodes (15): formatTimestamp(), formatValue(), SyncConflictDialog(), handleCancel(), handleKeepLocal(), handleKeyDown(), handleUseRemote(), resolve() (+7 more)

### Community 66 - "Community 66"
Cohesion: 0.20
Nodes (15): node-cron@4.6.0, node-cron, BackupServiceOptions, collectFiles(), createBackupService(), cancelAutoBackup(), collectBackupFiles(), createBackup() (+7 more)

### Community 67 - "Community 67"
Cohesion: 0.23
Nodes (4): BridgeStatusCallback, RelayBridgeBuzzEvent, RelayBridgeServer, relayBridgeServer

### Community 68 - "Community 68"
Cohesion: 0.20
Nodes (13): createBracketEngine(), allMatchesResolved(), applyResult(), broadcastFull(), buildFullPayload(), buildIndex(), findLigaIdForTournament(), getDataDir() (+5 more)

### Community 69 - "Community 69"
Cohesion: 0.15
Nodes (11): BracketViewer(), handleRevertMatchScore(), BracketViewerProps, formatLabel(), LoadingState, statusLabel(), mockInvoke, mockMatchNode (+3 more)

### Community 70 - "Community 70"
Cohesion: 0.15
Nodes (10): ControlLockOverlayProps, VerifyResult, QuickStartScreen(), QuickStartScreenProps, FakeIpc, Listener, mountLoginScreen(), SessionStore (+2 more)

### Community 71 - "Community 71"
Cohesion: 0.20
Nodes (11): isValidViewerPort(), MobileViewerPanel(), handleStart(), handleStop(), handleToggle(), NetworkHelp(), mockInvoke, mockOn (+3 more)

### Community 72 - "Community 72"
Cohesion: 0.15
Nodes (12): express@5.2.1, qrcode@1.5.4, express, qrcode, extractPlayers(), extractTeam(), isPrivateIPv4(), listLocalIPv4s() (+4 more)

### Community 73 - "Community 73"
Cohesion: 0.18
Nodes (11): CloudSyncPanel(), handleSave(), handleTestConnection(), formatTimestamp(), isHttpsUrl(), SyncStatus, TestResult, mockInvoke (+3 more)

### Community 74 - "Community 74"
Cohesion: 0.19
Nodes (7): fast-check@4.9.0, fast-check, vitest, loadFreshAudioEngine(), makeMockAudioContext(), makeMockGainNode(), makeMockOscillatorNode()

### Community 75 - "Community 75"
Cohesion: 0.14
Nodes (14): scripts, build, build:win, build:win32, build:win-all, dev, package, package:dir (+6 more)

### Community 76 - "Community 76"
Cohesion: 0.20
Nodes (11): actionList(), AuditRow, buildWhere(), createAuditStore(), createInMemoryAuditStore(), CSV_HEADERS, csvLine(), escapeCsvField() (+3 more)

### Community 77 - "Community 77"
Cohesion: 0.29
Nodes (11): generateDoubleElimBracket(), generateRoundRobinSchedule(), generateSeedPositions(), generateSingleElimBracket(), lbRoundName(), nextPowerOfTwo(), roundName(), wbRoundName() (+3 more)

### Community 78 - "Community 78"
Cohesion: 0.21
Nodes (11): EditableWidget(), onMouseMove(), onMove(), onTouchMove(), EditableWidgetProps, DEFAULTS, LayoutStore, loadLayout() (+3 more)

### Community 79 - "Community 79"
Cohesion: 0.16
Nodes (9): DisplayInfo, displayLabel(), MonitorSelector(), ScoreboardEvent, DUAL, FakeIpc, Listener, mount() (+1 more)

### Community 80 - "Community 80"
Cohesion: 0.20
Nodes (13): ACCEPTED_LOGO_EXTENSIONS, ACCEPTED_LOGO_MIME, isLogoFileValid(), TeamConfigPanel(), commitName(), handleColorChange(), handleFileChange(), handleNameBlur() (+5 more)

### Community 81 - "Community 81"
Cohesion: 0.20
Nodes (11): ScoreboardLayout(), handleLogoUpload(), onFullscreenChange(), syncFullscreen(), sendCommand(), AppLanguage, LanguageStore, loadLang() (+3 more)

### Community 82 - "Community 82"
Cohesion: 0.22
Nodes (11): ACTION_LABELS, asSummary(), AuditLogContent(), changeText(), COMMON_ACTIONS, formatDate(), GROUPS, PlayerInfo (+3 more)

### Community 83 - "Community 83"
Cohesion: 0.27
Nodes (10): relativeLuminance(), toLinear(), contrastRatio(), getContrastTextColor(), parseHex(), relativeLuminance(), validateBonusThreshold(), validateShotClockDuration() (+2 more)

### Community 84 - "Community 84"
Cohesion: 0.17
Nodes (9): ClientInfo, DEFAULT_REMOTE_STATS_PORT, defaultRendererDir(), generateRemotePin(), REMOTE_SHIM_JS, REMOTE_STATS_PIN_LENGTH, RemoteCommandHandler, RemoteQueryHandler (+1 more)

### Community 85 - "Community 85"
Cohesion: 0.17
Nodes (5): App(), AuthenticatedApp(), handleSaveAndNewGame(), buildPlayerStats(), withFinalPeriodSnapshot()

### Community 86 - "Community 86"
Cohesion: 0.18
Nodes (7): better-sqlite3@12.11.1, better-sqlite3, CloudSyncTransmitter, OfflineSyncConfig, PendingChangeRow, DnsResolveArgs, mockDnsResolve

### Community 88 - "Community 88"
Cohesion: 0.27
Nodes (10): PhotoThumb(), RosterManagementView(), commitEdit(), handleAdd(), handleAddKeyDown(), handlePhotoAssign(), handleRemove(), reloadTeam() (+2 more)

### Community 89 - "Community 89"
Cohesion: 0.24
Nodes (8): TeamStatsPanel(), handleAddTurnover(), handleSubtractTurnover(), TeamStatsPanelProps, teamFgPct(), teamRebounds(), GS, Store

### Community 90 - "Community 90"
Cohesion: 0.18
Nodes (9): archiver@8.0.0, unzipper@0.12.5, archiver, unzipper, backupDirArb, { cronCalls }, filePathArrayArb, relativePathArb (+1 more)

### Community 91 - "Community 91"
Cohesion: 0.33
Nodes (10): createClockEngine(), dispose(), startGameClock(), startShotClock(), startTimer(), stopGameClock(), stopShotClock(), stopTimeoutClock() (+2 more)

### Community 92 - "Community 92"
Cohesion: 0.31
Nodes (10): createCloudSyncService(), doSync(), getLastSyncAt(), handleAuthError(), makeAuditEntry(), sendEvent(), setLastSyncAt(), stopPeriodicSync() (+2 more)

### Community 94 - "Community 94"
Cohesion: 0.33
Nodes (10): buildMatchLookup(), cellClass(), cellScore(), formatDiff(), MatrixGrid(), RoundRobinGrid(), sortedStandings(), StandingsTable() (+2 more)

### Community 95 - "Community 95"
Cohesion: 0.25
Nodes (9): EditableWidgetProps, DEFAULTS, exportLayoutToFile(), importLayoutFromFile(), loadLayout(), saveLayout(), TvLayoutStore, useTvLayoutStore (+1 more)

### Community 96 - "Community 96"
Cohesion: 0.22
Nodes (3): ControlPanel(), SafeTimeoutSettings(), SafeWrap

### Community 97 - "Community 97"
Cohesion: 0.29
Nodes (3): AuditStore, AuditEntry, AuditFilter

### Community 99 - "Community 99"
Cohesion: 0.22
Nodes (6): IpcRouter, fresh(), ControlPanelStore, makePlayer(), GameState, makeDefaultPlayer()

### Community 100 - "Community 100"
Cohesion: 0.33
Nodes (9): arbitraryClockState(), arbitraryGameConfig(), arbitraryGameState(), arbitraryShotClockState(), arbitraryTeamState(), fresh(), withState(), ClockState (+1 more)

### Community 101 - "Community 101"
Cohesion: 0.24
Nodes (8): detectImageType(), fresh(), freshWithPlayer(), GIF_MAGIC, JPEG_MAGIC, PDF_MAGIC, PNG_MAGIC, validatePhotoFile()

### Community 102 - "Community 102"
Cohesion: 0.31
Nodes (9): ActionResult, EMPTY_STATUS, isValidRemoteStatsPin(), isValidRemoteStatsPort(), RemoteStatsPanel(), handleSavePin(), handleStart(), handleStop() (+1 more)

### Community 103 - "Community 103"
Cohesion: 0.22
Nodes (6): RFC-4180, yearStartIso(), auditEntryArb, CSV_HEADERS, nonEmptyString, VALID_ROLES

### Community 104 - "Community 104"
Cohesion: 0.22
Nodes (8): @electron-toolkit/tsconfig/tsconfig.node.json, compilerOptions, composite, paths, types, extends, include, @shared/*

### Community 105 - "Community 105"
Cohesion: 0.22
Nodes (8): @electron-toolkit/tsconfig/tsconfig.web.json, compilerOptions, composite, paths, extends, include, @renderer/*, @shared/*

### Community 107 - "Community 107"
Cohesion: 0.36
Nodes (8): BracketSection(), buildConnectors(), buildNodeMap(), buildTeamNames(), CardPosition, computeLayout(), Connector, DoubleElimView()

### Community 108 - "Community 108"
Cohesion: 0.28
Nodes (6): DisplayInfo, formatElapsed(), makeId(), ScoreboardEvent, StatusBar(), Warning

### Community 109 - "Community 109"
Cohesion: 0.22
Nodes (4): ElectronIpcRenderer, *.mp3, *.mp4, Window

### Community 110 - "Community 110"
Cohesion: 0.29
Nodes (3): ControlLockOverlay(), ControlLockOverlayProps, VerifyResult

### Community 113 - "Community 113"
Cohesion: 0.48
Nodes (6): createOfflineSyncService(), checkConnectivity(), pollConnectivity(), scheduleReplay(), sendEvent(), startPolling()

### Community 114 - "Community 114"
Cohesion: 0.40
Nodes (6): clockJustExpired(), broadcastState(), broadcastWithBuzzerCheck(), checkAndSendBuzzerEvents(), checkFoulOutAlerts(), sendEventToControlPanel()

### Community 115 - "Community 115"
Cohesion: 0.33
Nodes (3): ligaSport(), sportIcon(), TournamentLigaPicker()

### Community 117 - "Community 117"
Cohesion: 0.60
Nodes (6): TeamRosterModal(), handleAddPlayer(), handleKeyDown(), handleRemovePlayer(), handleUpdatePlayer(), reloadPlayers()

### Community 118 - "Community 118"
Cohesion: 0.33
Nodes (3): mockInvoke, mockOn, mockSend

### Community 119 - "Community 119"
Cohesion: 0.40
Nodes (4): SyncConflictItem, SyncConflictItem, SyncConflictDialogProps, SyncRecord

### Community 120 - "Community 120"
Cohesion: 0.40
Nodes (4): electron-vite@^2.3.0, @vitejs/plugin-react@^4.3.0, electron-vite, @vitejs/plugin-react

### Community 121 - "Community 121"
Cohesion: 0.40
Nodes (3): AppLanguage, OPTIONS, TRANSLATIONS

### Community 122 - "Community 122"
Cohesion: 0.60
Nodes (4): EditableWidget(), onMouseMove(), onMove(), onTouchMove()

### Community 124 - "Community 124"
Cohesion: 0.67
Nodes (3): repository, type, url

## Knowledge Gaps
- **3 isolated node(s):** `RFC-4180`, `@electron-toolkit/tsconfig/tsconfig.node.json`, `@electron-toolkit/tsconfig/tsconfig.web.json`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 993 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **14 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `Community 18` to `Community 0`, `Community 1`, `Community 3`, `Community 4`, `Community 5`, `Community 6`, `Community 8`, `Community 9`, `Community 10`, `Community 12`, `Community 16`, `Community 17`, `Community 19`, `Community 21`, `Community 22`, `Community 23`, `Community 24`, `Community 25`, `Community 27`, `Community 28`, `Community 36`, `Community 37`, `Community 38`, `Community 40`, `Community 41`, `Community 43`, `Community 44`, `Community 46`, `Community 47`, `Community 48`, `Community 51`, `Community 56`, `Community 57`, `Community 58`, `Community 60`, `Community 61`, `Community 62`, `Community 63`, `Community 65`, `Community 69`, `Community 70`, `Community 71`, `Community 73`, `Community 78`, `Community 79`, `Community 80`, `Community 82`, `Community 89`, `Community 94`, `Community 95`, `Community 102`, `Community 107`, `Community 108`, `Community 110`, `Community 118`, `Community 121`?**
  _High betweenness centrality (0.246) - this node is a cross-community bridge._
- **Are the 122 inferred relationships involving `createIpcRouter()` (e.g. with `.createKey()` and `.getConfig()`) actually correct?**
  _`createIpcRouter()` has 122 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-4180`, `@electron-toolkit/tsconfig/tsconfig.node.json`, `@electron-toolkit/tsconfig/tsconfig.web.json` to the rest of the system?**
  _3 weakly-connected nodes found - possible missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.054363796650014694 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `Community 74` to `Community 1`, `Community 4`, `Community 5`, `Community 6`, `Community 7`, `Community 8`, `Community 12`, `Community 13`, `Community 14`, `Community 15`, `Community 16`, `Community 18`, `Community 21`, `Community 24`, `Community 25`, `Community 26`, `Community 27`, `Community 30`, `Community 31`, `Community 35`, `Community 40`, `Community 46`, `Community 49`, `Community 53`, `Community 54`, `Community 56`, `Community 57`, `Community 58`, `Community 60`, `Community 65`, `Community 67`, `Community 69`, `Community 70`, `Community 71`, `Community 73`, `Community 77`, `Community 79`, `Community 86`, `Community 89`, `Community 90`, `Community 99`, `Community 100`, `Community 101`, `Community 103`, `Community 118`?**
  _High betweenness centrality (0.105) - this node is a cross-community bridge._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.05333333333333334 - nodes in this community are weakly interconnected._
- **Why does `electron` connect `Community 33` to `Community 32`, `Community 34`, `Community 66`, `Community 4`, `Community 2`, `Community 6`, `Community 7`, `Community 76`, `Community 13`, `Community 49`, `Community 86`, `Community 25`, `Community 29`?**
  _High betweenness centrality (0.046) - this node is a cross-community bridge._