/**
 * Color Layout — user-customizable colors for the Score screens (Settings → Color Layout).
 *
 * "Version 1" is the original design. It is built in, never edited and never deleted.
 * Users save their own versions (stored in localStorage) and pick which one is active.
 *
 * Colors reach the UI as CSS variables named --sb-<role>-<slot>, set on <html>.
 * Every var() reference carries its Version 1 color as the fallback, and only colors
 * that differ from Version 1 are set, so Version 1 renders exactly as the original
 * hardcoded design (and still renders if nothing was ever saved).
 */
import { create } from 'zustand'

export type SlotName =
  | 'color' | 'on' | 'top' | 'bottom' | 'mid' | 'low'
  | 'border' | 'text' | 'glow' | 'sub' | 'accent' | 'lowBorder'

type Kind = 'solid' | 'pair' | 'gloss' | 'flat' | 'panel' | 'inset' | 'card' | 'cardSel' | 'ledShot' | 'input' | 'relay'

type PreviewKind =
  | 'button' | 'team' | 'led' | 'period' | 'clock' | 'shot' | 'bg' | 'panel' | 'inset'
  | 'frame' | 'card' | 'cardSel' | 'input' | 'usb' | 'mode'

export type GroupKey = 'team' | 'surface' | 'cards' | 'bbPlayer' | 'bbShot' | 'bbClock' | 'controls' | 'relay'

interface RoleDef {
  label: string
  group: GroupKey
  kind: Kind
  preview: PreviewKind
  /** Text shown on the preview button ("\n" = new line, for stacked labels) */
  short?: string
  /** Small second line on the preview button (e.g. "RESET" under 24s) */
  subText?: string
  /** Version 1 (original) color of every slot this role has */
  v1: Readonly<Partial<Record<SlotName, string>>>
  /** Editable slots with their labels (defaults come from the kind) */
  edit?: ReadonlyArray<readonly [SlotName, string]>
  /** false = the 'sub' color is independent (not derived from the main color) */
  linkSub?: boolean
}

export const GROUPS: ReadonlyArray<{ key: GroupKey; label: string; scope: string }> = [
  { key: 'team', label: 'Team colors & LED displays', scope: 'Basketball' },
  { key: 'surface', label: 'Background & panels', scope: 'Basketball & Volleyball' },
  { key: 'cards', label: 'Player cards', scope: 'Basketball & Volleyball' },
  { key: 'bbPlayer', label: 'Player buttons', scope: 'Basketball' },
  { key: 'bbShot', label: 'Shot clock & possession', scope: 'Basketball' },
  { key: 'bbClock', label: 'Game clock', scope: 'Basketball' },
  { key: 'controls', label: 'Controls', scope: 'Basketball & Volleyball' },
  { key: 'relay', label: 'Relay bar', scope: 'Basketball & Volleyball' },
]

const W = '#ffffff'

/** Every customizable color, with its Version 1 (original) value. Order = display order. */
export const ROLES = {
  // ── Team colors & LED displays (basketball header) ──
  home: { label: 'Home team', group: 'team', kind: 'solid', preview: 'team', short: 'HOME', v1: { color: '#4a9eff' } },
  away: { label: 'Away team', group: 'team', kind: 'solid', preview: 'team', short: 'AWAY', v1: { color: '#ff4a4a' } },
  ledScore: { label: 'Score digits', group: 'team', kind: 'solid', preview: 'led', v1: { color: '#ff3030' } },
  ledPeriod: { label: 'Quarter (Q1)', group: 'team', kind: 'solid', preview: 'period', v1: { color: '#ffaa00' } },
  ledClock: {
    label: 'Game clock', group: 'team', kind: 'pair', preview: 'clock',
    v1: { color: '#ffaa00', on: '#00ff66' }, edit: [['color', 'Stopped'], ['on', 'Running']],
  },
  ledShot: {
    label: 'Shot clock', group: 'team', kind: 'ledShot', preview: 'shot',
    v1: { color: '#ffaa00', border: '#f59e0b', low: '#ff3d00', lowBorder: '#ef4444' },
    edit: [['color', 'Normal'], ['low', '5s & below']],
  },

  // ── Background & panels ──
  bg: { label: 'Background', group: 'surface', kind: 'solid', preview: 'bg', v1: { color: '#0a0d14' } },
  panel: {
    label: 'Panels', group: 'surface', kind: 'panel', preview: 'panel',
    v1: { top: '#161b26', bottom: '#0d111a', border: '#2a3447' },
  },
  inset: {
    label: 'Inner bars', group: 'surface', kind: 'inset', preview: 'inset',
    v1: { top: '#0d131f', border: '#1e293b' },
  },
  frame: { label: 'Console frame', group: 'surface', kind: 'solid', preview: 'frame', v1: { color: '#ffffff' } },

  // ── Player cards (normal / selected) ──
  card: {
    label: 'Player card', group: 'cards', kind: 'card', preview: 'card',
    v1: { top: '#3e4c5b', mid: '#2a3848', low: '#1a2030' },
  },
  cardSel: {
    label: 'Selected player', group: 'cards', kind: 'cardSel', preview: 'cardSel',
    v1: { top: '#f0a020', mid: '#b06010', low: '#7c460a', accent: '#ffcc00' },
  },

  // ── Basketball player buttons (home & away grids) ──
  plus3: { label: '+3', group: 'bbPlayer', kind: 'gloss', preview: 'button', short: '+3', v1: { top: '#10b981', bottom: '#047857', border: '#34d399', text: W, glow: '#10b981' } },
  plus2: { label: '+2', group: 'bbPlayer', kind: 'gloss', preview: 'button', short: '+2', v1: { top: '#10b981', bottom: '#047857', border: '#34d399', text: W, glow: '#10b981' } },
  plus1: { label: '+1', group: 'bbPlayer', kind: 'gloss', preview: 'button', short: '+1', v1: { top: '#d97706', bottom: '#92400e', border: '#fbbf24', text: W, glow: '#d97706' } },
  minus1: { label: '−1', group: 'bbPlayer', kind: 'gloss', preview: 'button', short: '−1', v1: { top: '#b91c1c', bottom: '#7f1d1d', border: '#f87171', text: W, glow: '#b91c1c' } },
  foulAdd: { label: '+FL (add foul)', group: 'bbPlayer', kind: 'gloss', preview: 'button', short: '+FL', v1: { top: '#dc2626', bottom: '#991b1b', border: '#ef4444', text: W } },
  foulSub: { label: '−FL (remove foul)', group: 'bbPlayer', kind: 'flat', preview: 'button', short: '−FL', v1: { top: '#374151', border: '#4b5563', text: '#fca5a5' } },
  reb: { label: '+REB', group: 'bbPlayer', kind: 'gloss', preview: 'button', short: '+REB', v1: { top: '#2563eb', bottom: '#1d4ed8', border: '#3b82f6', text: W } },
  ast: { label: '+AST', group: 'bbPlayer', kind: 'gloss', preview: 'button', short: '+AST', v1: { top: '#7c3aed', bottom: '#6d28d9', border: '#8b5cf6', text: W } },
  stl: { label: '+STL', group: 'bbPlayer', kind: 'gloss', preview: 'button', short: '+STL', v1: { top: '#d97706', bottom: '#b45309', border: '#f59e0b', text: W } },
  blk: { label: '+BLK', group: 'bbPlayer', kind: 'gloss', preview: 'button', short: '+BLK', v1: { top: '#059669', bottom: '#047857', border: '#10b981', text: W } },
  fgm: { label: '+FGM', group: 'bbPlayer', kind: 'gloss', preview: 'button', short: '+FGM', v1: { top: '#16a34a', bottom: '#15803d', border: '#22c55e', text: W, glow: '#16a34a' } },
  timeout: {
    label: 'TO (timeout)', group: 'bbPlayer', kind: 'gloss', preview: 'button', short: 'TO', subText: '5 REM',
    v1: { top: '#7c3aed', bottom: '#581c87', border: '#a855f7', text: W, glow: '#a855f7', sub: '#ffd700' },
    edit: [['top', 'Color'], ['border', 'Border'], ['text', 'Text'], ['sub', 'Badge']], linkSub: false,
  },

  // ── Basketball shot clock & possession row ──
  shot24: { label: '24s reset', group: 'bbShot', kind: 'gloss', preview: 'button', short: '24s', subText: 'RESET', v1: { top: '#1e3a8a', bottom: '#172554', border: '#3b82f6', text: W, glow: '#3b82f6', sub: '#93c5fd' } },
  shot14: { label: '14s reset', group: 'bbShot', kind: 'gloss', preview: 'button', short: '14s', subText: 'OFF. REB', v1: { top: '#1e3a8a', bottom: '#172554', border: '#3b82f6', text: W, glow: '#3b82f6', sub: '#93c5fd' } },
  possHome: { label: '◀ POSS (home, on)', group: 'bbShot', kind: 'gloss', preview: 'button', short: '◀ POSS', subText: 'HOME', v1: { top: '#1d4ed8', bottom: '#1e40af', border: '#60a5fa', text: W, glow: '#3b82f6', sub: '#93c5fd' } },
  possAway: { label: 'POSS ▶ (away, on)', group: 'bbShot', kind: 'gloss', preview: 'button', short: 'POSS ▶', subText: 'AWAY', v1: { top: '#dc2626', bottom: '#991b1b', border: '#f87171', text: W, glow: '#ef4444', sub: '#fca5a5' } },
  shotReload: { label: 'Shot reload', group: 'bbShot', kind: 'gloss', preview: 'button', short: '↺ SHOT', subText: 'RELOAD', v1: { top: '#6b21a8', bottom: '#4c1d95', border: '#a855f7', text: W, glow: '#a855f7', sub: '#d8b4fe' } },
  shotOn: { label: 'Shot clock ON', group: 'bbShot', kind: 'gloss', preview: 'button', short: '⚡ ON', subText: 'ENABLE', v1: { top: '#059669', bottom: '#064e3b', border: '#34d399', text: W, glow: '#10b981', sub: '#a7f3d0' } },

  // ── Basketball game clock ──
  start: { label: 'START', group: 'bbClock', kind: 'gloss', preview: 'button', short: '▶ START', v1: { top: '#10b981', bottom: '#047857', border: '#34d399', text: W, glow: '#10b981' } },
  stop: { label: 'STOP', group: 'bbClock', kind: 'gloss', preview: 'button', short: '⏸ STOP', v1: { top: '#ef4444', bottom: '#b91c1c', border: '#fca5a5', text: W, glow: '#ef4444' } },
  resetClock: { label: 'RESET (clock)', group: 'bbClock', kind: 'gloss', preview: 'button', short: '↺ RESET', v1: { top: '#d97706', bottom: '#92400e', border: '#fbbf24', text: W, glow: '#d97706' } },
  clockInput: {
    label: 'SET CLOCK box', group: 'bbClock', kind: 'input', preview: 'input',
    v1: { top: '#030712', text: '#38bdf8', border: '#38bdf8' },
  },
  setTime: { label: 'SET TIME', group: 'bbClock', kind: 'gloss', preview: 'button', short: '⏱ SET TIME', v1: { top: '#0284c7', bottom: '#0369a1', border: '#38bdf8', text: W } },
  nextQ: { label: 'NEXT Q', group: 'bbClock', kind: 'flat', preview: 'button', short: '⏭ NEXT Q', v1: { top: '#6b3fa0', border: '#8550c0', text: W } },
  shotTv: { label: 'SHOT CLOCK TV', group: 'bbClock', kind: 'flat', preview: 'button', short: '⏱\nSHOT CLOCK\nTV', v1: { top: '#047857', border: '#10b981', text: W } },

  // ── Controls shared by both sports ──
  lock: { label: 'LOCK', group: 'controls', kind: 'flat', preview: 'button', short: '🔒 LOCK', v1: { top: '#1e293b', border: '#22c55e', text: '#4ade80' } },
  switch: { label: 'SWITCH', group: 'controls', kind: 'gloss', preview: 'button', short: '⇄ SWITCH', v1: { top: '#f43f5e', bottom: '#be123c', border: '#fda4af', text: W, glow: '#f43f5e' } },
  undo: { label: 'UNDO', group: 'controls', kind: 'gloss', preview: 'button', short: '↶ UNDO', v1: { top: '#78350f', bottom: '#451a03', border: '#f59e0b', text: '#fbbf24' } },
  stats: { label: 'STATS', group: 'controls', kind: 'gloss', preview: 'button', short: '📊 STATS', v1: { top: '#7c3aed', bottom: '#5b21b6', border: '#a78bfa', text: W } },
  tv: { label: 'TV', group: 'controls', kind: 'flat', preview: 'button', short: '📺 TV', v1: { top: '#2d3748', border: '#4a5568', text: W } },
  resetAll: { label: 'RESET (game)', group: 'controls', kind: 'gloss', preview: 'button', short: '🔄 RESET', v1: { top: '#b91c1c', bottom: '#7f1d1d', border: '#f87171', text: W } },

  // ── Relay bar ──
  usb: {
    label: 'USB', group: 'relay', kind: 'relay', preview: 'usb',
    v1: { top: '#0369a1', on: '#064e3b', text: W },
    edit: [['top', 'Color'], ['on', 'Connected'], ['text', 'Text']],
  },
  mode: {
    label: 'MODE (NC / NO)', group: 'relay', kind: 'pair', preview: 'mode',
    v1: { color: '#450a0a', on: '#78350f' }, edit: [['color', 'NC'], ['on', 'NO']],
  },
  buzzer: { label: 'BUZZER', group: 'relay', kind: 'gloss', preview: 'button', short: '⚡ BUZZER', v1: { top: '#ea580c', bottom: '#c2410c', border: '#fb923c', text: W } },
} as const satisfies Record<string, RoleDef>

export type RoleKey = keyof typeof ROLES
type V1Of<R extends RoleKey> = (typeof ROLES)[R]['v1']
type SlotOf<R extends RoleKey> = Extract<keyof V1Of<R>, SlotName>
type GradientRole = { [K in RoleKey]: V1Of<K> extends { top: string; bottom: string } ? K : never }[RoleKey]

export const ROLE_ORDER = Object.keys(ROLES) as RoleKey[]

export function roleDef(role: RoleKey): RoleDef {
  return ROLES[role]
}

/** Slots of a role, in definition order */
export function roleSlots(role: RoleKey): SlotName[] {
  return Object.keys(roleDef(role).v1) as SlotName[]
}

const KIND_EDIT: Record<Kind, ReadonlyArray<readonly [SlotName, string]>> = {
  solid: [['color', 'Color']],
  pair: [['color', 'Color'], ['on', 'On']],
  gloss: [['top', 'Color'], ['border', 'Border'], ['text', 'Text']],
  flat: [['top', 'Color'], ['border', 'Border'], ['text', 'Text']],
  panel: [['top', 'Color'], ['border', 'Border']],
  inset: [['top', 'Color'], ['border', 'Border']],
  card: [['mid', 'Color']],
  cardSel: [['mid', 'Color'], ['accent', 'Glow']],
  ledShot: [['color', 'Normal'], ['low', 'Low']],
  input: [['top', 'Background'], ['text', 'Numbers']],
  relay: [['top', 'Color'], ['on', 'On'], ['text', 'Text']],
}

/** The color pickers shown for a role: [slot, label] */
export function editSlots(role: RoleKey): ReadonlyArray<readonly [SlotName, string]> {
  const def = roleDef(role)
  return (def.edit ?? KIND_EDIT[def.kind]).filter(([slot]) => def.v1[slot] !== undefined)
}

/** One color slot of one role */
export type ColorTarget = readonly [RoleKey, SlotName]

/** The main color of a role (a button's fill, an LED's color, …) */
export function mainSlot(role: RoleKey): SlotName {
  return editSlots(role)[0]?.[0] ?? roleSlots(role)[0]
}

/** Color fields shared by many roles, used when several parts are edited at once */
export type Field = 'main' | 'border' | 'text'
export const FIELDS: readonly Field[] = ['main', 'border', 'text']
export const FIELD_LABEL: Record<Field, string> = { main: 'Color', border: 'Border', text: 'Text' }

/** The slot a shared field edits on a role, or null if the role has no such field */
export function fieldSlot(role: RoleKey, field: Field): SlotName | null {
  if (field === 'main') return mainSlot(role)
  return editSlots(role).some(([slot]) => slot === field) ? field : null
}

// ---------------------------------------------------------------------------
// Color keys, Version 1 and CSS-variable helpers
// ---------------------------------------------------------------------------

export type ColorMap = Record<string, string>

export const colorKey = (role: RoleKey, slot: SlotName): string => `${role}.${slot}`
const cssVarName = (key: string): string => `--sb-${key.replace('.', '-')}`

/** Every "role.slot" key, in display order */
export const SLOT_KEYS: readonly string[] = ROLE_ORDER.flatMap(role => roleSlots(role).map(slot => colorKey(role, slot)))

export const VERSION_1_COLORS: Readonly<ColorMap> = Object.freeze(
  Object.fromEntries(ROLE_ORDER.flatMap(role => roleSlots(role).map(slot => [colorKey(role, slot), roleDef(role).v1[slot] as string]))),
)

/** var() reference for one color slot, with its Version 1 color as the fallback */
export function slotVar(role: RoleKey, slot: SlotName): string {
  const v1 = roleDef(role).v1[slot]
  if (!v1) throw new Error(`[colorLayout] "${role}" has no "${slot}" color`)
  return `var(${cssVarName(colorKey(role, slot))}, ${v1})`
}

/** Themed color of a role slot, e.g. sb('plus3', 'border') */
export function sb<R extends RoleKey>(role: R, slot: SlotOf<R>): string {
  return slotVar(role, slot)
}

/**
 * Fill for a gradient-capable role. The modern design is flat, so this is the solid
 * top color (the 'bottom' slot is still stored and editable for older layouts).
 */
export function sbGrad(role: GradientRole): string {
  return slotVar(role, 'top')
}

/** A role color at `percent` opacity, for glows (renders exactly like the matching rgba()) */
export function sbTint<R extends RoleKey>(role: R, slot: SlotOf<R>, percent: number): string {
  return `color-mix(in srgb, ${slotVar(role, slot)} ${percent}%, transparent)`
}

// ---------------------------------------------------------------------------
// Color math for the linked colors (shade / border / glow follow the main color)
// ---------------------------------------------------------------------------

export const HEX_COLOR = /^#[0-9a-f]{6}$/i

function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16)
  const pb = parseInt(b.slice(1), 16)
  const ch = (shift: number): string => {
    const x = (pa >> shift) & 255
    const y = (pb >> shift) & 255
    return Math.round(x + (y - x) * t).toString(16).padStart(2, '0')
  }
  return `#${ch(16)}${ch(8)}${ch(0)}`
}
const shade = (c: string, t: number): string => mixHex(c, '#000000', t)
const tint = (c: string, t: number): string => mixHex(c, '#ffffff', t)

/** Colors that change when one slot is edited (the main color also restyles its shade/border/glow) */
function linkedUpdates(role: RoleKey, slot: SlotName, c: string): ColorMap {
  const def = roleDef(role)
  const u: Partial<Record<SlotName, string>> = { [slot]: c }
  if ((def.kind === 'gloss' || def.kind === 'flat') && slot === 'top') {
    u.bottom = shade(c, 0.38)
    u.border = tint(c, 0.3)
    u.glow = c
    if (def.linkSub !== false) u.sub = tint(c, 0.6)
  } else if (def.kind === 'panel' && slot === 'top') {
    u.bottom = shade(c, 0.4)
  } else if (def.kind === 'card' && slot === 'mid') {
    u.top = tint(c, 0.14)
    u.low = shade(c, 0.4)
  } else if (def.kind === 'cardSel' && slot === 'mid') {
    u.top = tint(c, 0.25)
    u.low = shade(c, 0.35)
    u.accent = tint(c, 0.35)
  } else if (def.kind === 'ledShot') {
    if (slot === 'color') u.border = c
    if (slot === 'low') u.lowBorder = c
  } else if (def.kind === 'input' && slot === 'text') {
    u.border = c
  }
  const out: ColorMap = {}
  for (const [s, v] of Object.entries(u) as Array<[SlotName, string]>) {
    if (def.v1[s] !== undefined) out[colorKey(role, s)] = v
  }
  return out
}

/** True when a role differs from `base` (the built-in version the active one was made from) */
export function isRoleCustomized(colors: ColorMap, role: RoleKey, base: Readonly<ColorMap> = VERSION_1_COLORS): boolean {
  return roleSlots(role).some(slot => colors[colorKey(role, slot)] !== base[colorKey(role, slot)])
}

// ---------------------------------------------------------------------------
// Versions, persistence and the store
// ---------------------------------------------------------------------------

export interface ColorVersion {
  id: string
  name: string
  colors: ColorMap
  /** Built-in version this one was copied from (Reset goes back to it). Older saves: Version 1. */
  baseId?: string
}

export const V1_ID = 'v1'
export const VERSION_1: Readonly<ColorVersion> = Object.freeze({ id: V1_ID, name: 'Version 1', colors: VERSION_1_COLORS })

// ── "Modern": one restrained palette (slate neutrals + amber accent + team blue/red,
//    green only for scoring/running, red only for fouls/stop/danger) ──
const SLATE = { top: '#1e293b', bottom: '#151d2b', border: '#334155' } as const
const neutral = (text = '#e2e8f0'): Record<string, string> => ({ ...SLATE, text, glow: '#334155' })
const GREEN = { top: '#1f7a57', bottom: '#1a6a4c', border: '#2f9a70', text: '#ffffff', glow: '#1f7a57' } as const
const RED = { top: '#b33a3a', bottom: '#9a3232', border: '#c85a5a', text: '#ffffff', glow: '#b33a3a' } as const
const AMBER = { top: '#c4841d', bottom: '#9a6a1c', border: '#d9a040', text: '#1c1203', glow: '#c4841d' } as const

const MODERN_ROLES: Partial<Record<RoleKey, Record<string, string>>> = {
  home: { color: '#3b82f6' },
  away: { color: '#ef4444' },
  ledScore: { color: '#f8fafc' },
  ledPeriod: { color: '#fbbf24' },
  ledClock: { color: '#fbbf24', on: '#34d399' },
  ledShot: { color: '#fbbf24', border: '#f59e0b', low: '#f87171', lowBorder: '#ef4444' },
  bg: { color: '#0b0f17' },
  panel: { top: '#171f2d', bottom: '#111723', border: '#232d3d' },
  inset: { top: '#0d121b', border: '#232d3d' },
  frame: { color: '#334155' },
  card: { top: '#273449', mid: '#1e293b', low: '#131a26' },
  cardSel: { top: '#fbbf24', mid: '#d97706', low: '#92400e', accent: '#fbbf24' },
  plus3: { ...GREEN }, plus2: { ...GREEN }, plus1: { ...GREEN }, fgm: { ...GREEN },
  minus1: neutral('#fca5a5'),
  foulAdd: { ...RED },
  foulSub: { top: '#1e293b', border: '#334155', text: '#fca5a5' },
  reb: neutral(), ast: neutral(), stl: neutral(), blk: neutral(),
  timeout: { ...AMBER, sub: '#ffffff' },
  shot24: { ...neutral('#ffffff'), border: '#f59e0b', glow: '#f59e0b', sub: '#fbbf24' },
  shot14: { ...neutral('#ffffff'), border: '#f59e0b', glow: '#f59e0b', sub: '#fbbf24' },
  possHome: { top: '#3567b5', bottom: '#2f5a9e', border: '#60a5fa', text: '#ffffff', glow: '#3b82f6', sub: '#bfdbfe' },
  possAway: { top: '#b33a3a', bottom: '#9a3232', border: '#f87171', text: '#ffffff', glow: '#ef4444', sub: '#fecaca' },
  shotReload: { ...neutral('#ffffff'), sub: '#cbd5e1' },
  shotOn: { ...GREEN, sub: '#a7f3d0' },
  start: { ...GREEN },
  stop: { ...RED },
  resetClock: { ...neutral('#fbbf24'), border: '#f59e0b' },
  clockInput: { top: '#0b0f17', text: '#fbbf24', border: '#f59e0b' },
  setTime: { ...neutral('#ffffff'), border: '#f59e0b' },
  nextQ: { top: '#1e293b', border: '#334155', text: '#ffffff' },
  shotTv: { top: '#1e293b', border: '#334155', text: '#ffffff' },
  lock: { top: '#1e293b', border: '#10b981', text: '#34d399' },
  switch: neutral('#ffffff'),
  undo: { ...neutral('#fbbf24'), border: '#f59e0b' },
  stats: neutral('#ffffff'),
  tv: { top: '#1e293b', border: '#334155', text: '#ffffff' },
  resetAll: { ...RED },
  usb: { top: '#1e293b', on: '#047857', text: '#ffffff' },
  mode: { color: '#1e293b', on: '#78350f' },
  buzzer: { ...AMBER },
}

const MODERN_COLORS: Readonly<ColorMap> = Object.freeze({
  ...VERSION_1_COLORS,
  ...Object.fromEntries(
    (Object.entries(MODERN_ROLES) as Array<[RoleKey, Record<string, string>]>).flatMap(([role, slots]) =>
      Object.entries(slots)
        .filter(([slot]) => roleDef(role).v1[slot as SlotName] !== undefined)
        .map(([slot, c]) => [colorKey(role, slot as SlotName), c.toLowerCase()]),
    ),
  ),
})

export const MODERN_ID = 'modern'
export const VERSION_MODERN: Readonly<ColorVersion> = Object.freeze({ id: MODERN_ID, name: 'Modern', colors: MODERN_COLORS })

/** Locked versions shipped with the app, in menu order. Modern is the default. */
export const BUILT_IN_VERSIONS: ReadonlyArray<Readonly<ColorVersion>> = [VERSION_MODERN, VERSION_1]
export const DEFAULT_VERSION_ID = MODERN_ID

export function isBuiltIn(id: string): boolean {
  return BUILT_IN_VERSIONS.some(v => v.id === id)
}

function builtIn(id: string | undefined): Readonly<ColorVersion> | undefined {
  return BUILT_IN_VERSIONS.find(v => v.id === id)
}

/** Colors a version is compared with / reset to */
export function baseColors(v: Readonly<ColorVersion>): Readonly<ColorMap> {
  if (isBuiltIn(v.id)) return v.colors
  return (builtIn(v.baseId) ?? VERSION_1).colors
}

export const MAX_VERSIONS = 20
const STORAGE_KEY = 'scoreboard-color-layouts'
/** Saved-data format; 2 = knows about the built-in "Modern" version */
const SCHEMA = 2

function sanitizeColors(src: unknown): ColorMap {
  const raw = src && typeof src === 'object' ? (src as Record<string, unknown>) : {}
  const out: ColorMap = {}
  for (const key of SLOT_KEYS) {
    const val = raw[key]
    out[key] = typeof val === 'string' && HEX_COLOR.test(val) ? val.toLowerCase() : VERSION_1_COLORS[key]
  }
  return out
}

function load(): { versions: ColorVersion[]; activeId: string } {
  const empty = { versions: [] as ColorVersion[], activeId: DEFAULT_VERSION_ID }
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
    if (!raw) return empty
    const parsed = JSON.parse(raw) as { activeId?: unknown; versions?: unknown; schema?: unknown }
    const seen = new Set<string>()
    const versions: ColorVersion[] = []
    for (const v of Array.isArray(parsed?.versions) ? parsed.versions : []) {
      const { id, name, colors, baseId } = (v ?? {}) as Record<string, unknown>
      if (typeof id !== 'string' || !id || isBuiltIn(id) || seen.has(id)) continue
      seen.add(id)
      const cleanName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 40) : `Version ${versions.length + 2}`
      const base = typeof baseId === 'string' && isBuiltIn(baseId) ? baseId : V1_ID
      versions.push({ id, name: cleanName, colors: sanitizeColors(colors), baseId: base })
      if (versions.length >= MAX_VERSIONS) break
    }
    let savedActive = typeof parsed?.activeId === 'string' ? parsed.activeId : ''
    // Saves from before "Modern" existed stored Version 1 as the default — move them to Modern once.
    if (parsed?.schema !== SCHEMA && savedActive === V1_ID) savedActive = DEFAULT_VERSION_ID
    const activeId = seen.has(savedActive) || isBuiltIn(savedActive) ? savedActive : DEFAULT_VERSION_ID
    return { versions, activeId }
  } catch (e) {
    console.warn('[colorLayout] Ignoring unreadable saved color layouts:', e)
    return empty
  }
}

function save(versions: ColorVersion[], activeId: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ schema: SCHEMA, activeId, versions }))
  } catch (e) {
    console.warn('[colorLayout] Could not save color layouts:', e)
  }
}

/** CSS custom properties currently set on <html>, by color key */
const appliedVars = new Map<string, string>()

/** Push a version's colors to the page. Colors equal to Version 1 are removed (their fallback renders). */
export function applyColors(colors: ColorMap): void {
  if (typeof document === 'undefined') return
  const style = document.documentElement.style
  for (const key of SLOT_KEYS) {
    const value = colors[key] ?? VERSION_1_COLORS[key]
    const custom = value === VERSION_1_COLORS[key] ? '' : value
    if ((appliedVars.get(key) ?? '') === custom) continue
    if (custom) style.setProperty(cssVarName(key), custom)
    else style.removeProperty(cssVarName(key))
    appliedVars.set(key, custom)
  }
}

function nextVersionName(versions: ColorVersion[]): string {
  const used = new Set(versions.map(v => v.name.trim().toLowerCase()))
  let n = 2
  while (used.has(`version ${n}`)) n++
  return `Version ${n}`
}

const newId = (): string => `cl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

interface ColorLayoutState {
  /** Saved custom versions (Version 1 is built in and not part of this list) */
  versions: ColorVersion[]
  activeId: string
  /** One-line message for the Settings panel (e.g. "saved as Version 2") */
  notice: string | null
  select: (id: string) => void
  createVersion: () => void
  rename: (id: string, name: string) => void
  remove: (id: string) => void
  /** Set one color on every target at once (main colors also restyle their shade/border/glow) */
  setColor: (targets: ReadonlyArray<ColorTarget>, value: string) => void
  /** Give `targets` the same colors as `source` */
  matchRoles: (source: RoleKey, targets: ReadonlyArray<RoleKey>) => void
  /** Put these roles back to their Version 1 colors */
  resetRoles: (roles: ReadonlyArray<RoleKey>) => void
  clearNotice: () => void
}

export function activeVersion(s: Pick<ColorLayoutState, 'versions' | 'activeId'>): Readonly<ColorVersion> {
  return s.versions.find(v => v.id === s.activeId) ?? builtIn(s.activeId) ?? VERSION_MODERN
}

/**
 * Write color changes to the active version. Built-in versions are locked, so the first change
 * made while one is active is saved as a new version. Changes that alter nothing are ignored.
 */
function writeColors(s: ColorLayoutState, updates: ColorMap): Partial<ColorLayoutState> {
  const active = activeVersion(s)
  const current = active.colors
  if (Object.entries(updates).every(([key, value]) => current[key] === value)) return {}
  if (isBuiltIn(active.id)) {
    if (s.versions.length >= MAX_VERSIONS) {
      return { notice: `"${active.name}" can't be changed and you already have ${MAX_VERSIONS} versions. Delete one first.` }
    }
    const v: ColorVersion = { id: newId(), name: nextVersionName(s.versions), colors: { ...current, ...updates }, baseId: active.id }
    return { versions: [...s.versions, v], activeId: v.id, notice: `"${active.name}" stays unchanged. Your change was saved as "${v.name}".` }
  }
  return { versions: s.versions.map(v => (v.id === s.activeId ? { ...v, colors: { ...v.colors, ...updates } } : v)) }
}

/** Updates that make `target` look like `source` in the given colors */
function matchUpdates(colors: ColorMap, source: RoleKey, target: RoleKey): ColorMap {
  if (roleDef(source).kind === roleDef(target).kind) {
    // Same kind of part: copy every color they share exactly (keeps gradients identical)
    const out: ColorMap = {}
    for (const slot of roleSlots(target)) {
      if (roleDef(source).v1[slot] !== undefined) out[colorKey(target, slot)] = colors[colorKey(source, slot)]
    }
    return out
  }
  // Different kinds: copy the shared fields (main color first, it also restyles the shade)
  const out: ColorMap = { ...linkedUpdates(target, mainSlot(target), colors[colorKey(source, mainSlot(source))]) }
  for (const field of ['border', 'text'] as const) {
    const from = fieldSlot(source, field)
    const to = fieldSlot(target, field)
    if (from && to) out[colorKey(target, to)] = colors[colorKey(source, from)]
  }
  return out
}

export const useColorLayoutStore = create<ColorLayoutState>((set) => ({
  ...load(),
  notice: null,

  select: (id) => set(s => ({ activeId: s.versions.some(v => v.id === id) || isBuiltIn(id) ? id : DEFAULT_VERSION_ID, notice: null })),

  createVersion: () => set(s => {
    if (s.versions.length >= MAX_VERSIONS) return { notice: `You can save up to ${MAX_VERSIONS} versions. Delete one first.` }
    const from = activeVersion(s)
    const baseId = isBuiltIn(from.id) ? from.id : (from.baseId ?? V1_ID)
    const v: ColorVersion = { id: newId(), name: nextVersionName(s.versions), colors: { ...from.colors }, baseId }
    return { versions: [...s.versions, v], activeId: v.id, notice: `Created "${v.name}" as a copy of "${from.name}".` }
  }),

  rename: (id, name) => set(s => {
    const clean = name.trim().slice(0, 40)
    if (!clean || BUILT_IN_VERSIONS.some(b => b.name.toLowerCase() === clean.toLowerCase())) {
      return { notice: `Choose another name. It can't be empty or the name of a built-in version.` }
    }
    return { versions: s.versions.map(v => (v.id === id ? { ...v, name: clean } : v)) }
  }),

  remove: (id) => set(s => {
    const target = s.versions.find(v => v.id === id)
    if (!target) return {}
    return {
      versions: s.versions.filter(v => v.id !== id),
      activeId: s.activeId === id ? (target.baseId ?? DEFAULT_VERSION_ID) : s.activeId,
      notice: `Deleted "${target.name}".`,
    }
  }),

  setColor: (targets, value) => set(s => {
    if (!HEX_COLOR.test(value) || targets.length === 0) return {}
    const updates: ColorMap = {}
    for (const [role, slot] of targets) Object.assign(updates, linkedUpdates(role, slot, value.toLowerCase()))
    return writeColors(s, updates)
  }),

  matchRoles: (source, targets) => set(s => {
    const colors = activeVersion(s).colors
    const updates: ColorMap = {}
    for (const role of targets) {
      if (role !== source) Object.assign(updates, matchUpdates(colors, source, role))
    }
    return writeColors(s, updates)
  }),

  resetRoles: (roles) => set(s => {
    if (isBuiltIn(s.activeId)) return {}
    const base = baseColors(activeVersion(s))
    const original: ColorMap = {}
    for (const role of roles) {
      for (const slot of roleSlots(role)) original[colorKey(role, slot)] = base[colorKey(role, slot)]
    }
    return writeColors(s, original)
  }),

  clearNotice: () => set({ notice: null }),
}))

// Keep the page colors and localStorage in sync with the store
useColorLayoutStore.subscribe((s, prev) => {
  if (s.versions === prev.versions && s.activeId === prev.activeId) return
  applyColors(activeVersion(s).colors)
  save(s.versions, s.activeId)
})

// Apply the saved active version as soon as this module loads (before the Score screens render)
applyColors(activeVersion(useColorLayoutStore.getState()).colors)
