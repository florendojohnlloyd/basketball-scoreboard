import { uiConfirm } from '../../shared/uiDialog'
/**
 * Settings → Color Layout.
 *
 * Two dropdowns keep it compact:
 *  - Version: a built-in design (Modern = default, Version 1 = original; both locked) or a saved version.
 *  - Parts: tick one or more Score screen parts (or a whole group). The color fields
 *    below then change every ticked part at once.
 * Editing while a built-in version is active saves the change as a new version.
 */
import React, { useEffect, useRef, useState } from 'react'
import {
  BUILT_IN_VERSIONS, FIELDS, FIELD_LABEL, GROUPS, ROLE_ORDER, V1_ID, activeVersion, baseColors, colorKey, editSlots, fieldSlot,
  isBuiltIn,
  isRoleCustomized, mainSlot, roleDef, slotVar, useColorLayoutStore,
  type ColorMap, type ColorTarget, type RoleKey, type SlotName,
} from '../colorLayout'
import './GlossyButtons.css'
import './PlayerCard3D.css'
import './ColorLayoutSettings.css'

/** How many part previews are shown above the color fields */
const PREVIEW_LIMIT = 6

const grad = (role: RoleKey): string => `linear-gradient(180deg, ${slotVar(role, 'top')} 0%, ${slotVar(role, 'bottom')} 100%)`
const glow = (role: RoleKey, slot: 'glow' | 'color' | 'border' | 'lowBorder', pct: number): string =>
  `color-mix(in srgb, ${slotVar(role, slot)} ${pct}%, transparent)`

/** Small live sample of a part, painted with the same CSS variables as the Score screen */
function RolePreview({ role }: { role: RoleKey }): React.ReactElement {
  const def = roleDef(role)
  const v = (slot: SlotName): string => slotVar(role, slot)
  switch (def.preview) {
    case 'button': {
      const has = (slot: string): boolean => slot in def.v1
      return (
        <div
          className="cl-pv-btn cl-gloss"
          style={{
            background: has('bottom') ? grad(role) : v('top'),
            border: `2px solid ${v('border')}`,
            color: v('text'),
            boxShadow: has('glow') ? `0 2px 8px ${glow(role, 'glow', 40)}` : undefined,
          }}
        >
          {def.short?.includes('\n') ? (
            <span className="cl-pv-btn__stack">
              {def.short.split('\n').map((line, i) => <span key={i}>{line}</span>)}
            </span>
          ) : (
            <span>{def.short}</span>
          )}
          {has('sub') && (
            <small className={role === 'timeout' ? 'cl-pv-btn__badge' : undefined} style={{ color: v('sub') }}>
              {def.subText}
            </small>
          )}
        </div>
      )
    }
    case 'team':
      return <div className="cl-pv-team" style={{ color: v('color'), borderTopColor: v('color') }}>{def.short}</div>
    case 'led':
      return <div className="cl-pv-led" style={{ color: v('color') }}>88</div>
    case 'period':
      return (
        <div className="cl-pv-ledbox" style={{ color: v('color'), borderColor: v('color'), boxShadow: `0 0 10px ${glow(role, 'color', 35)}` }}>
          Q1
        </div>
      )
    case 'clock':
      return (
        <div className="cl-pv-pair">
          <span className="cl-pv-led cl-pv-led--sm" style={{ color: v('color') }}>10:00</span>
          <span className="cl-pv-led cl-pv-led--sm" style={{ color: v('on') }}>9:59</span>
        </div>
      )
    case 'shot':
      return (
        <div className="cl-pv-pair cl-pv-pair--row">
          <span className="cl-pv-ledbox" style={{ color: v('color'), borderColor: v('border'), boxShadow: `0 0 10px ${glow(role, 'border', 35)}` }}>24</span>
          <span className="cl-pv-ledbox" style={{ color: v('low'), borderColor: v('lowBorder'), boxShadow: `0 0 10px ${glow(role, 'lowBorder', 40)}` }}>03</span>
        </div>
      )
    case 'bg':
      return <div className="cl-pv-box" style={{ background: v('color') }} />
    case 'panel':
      return <div className="cl-pv-box" style={{ background: grad('panel'), border: `1.5px solid ${slotVar('panel', 'border')}` }} />
    case 'inset':
      return (
        <div className="cl-pv-box cl-pv-box--bar" style={{ background: v('top'), border: `1px solid ${v('border')}` }}>
          🎯 #1 USER
        </div>
      )
    case 'frame':
      return <div className="cl-pv-box" style={{ background: grad('panel'), border: `2px solid ${v('color')}` }} />
    case 'card':
      return <div className="player-card-3d cl-pv-card">USER</div>
    case 'cardSel':
      return <div className="player-card-3d is-selected cl-pv-card">JUAN</div>
    case 'input':
      return <div className="cl-pv-input" style={{ background: v('top'), color: v('text'), border: `1.5px solid ${v('border')}` }}>10:00</div>
    case 'usb':
      return (
        <div className="cl-pv-pair">
          <span className="cl-pv-mini" style={{ background: v('top'), color: v('text') }}>🔌 USB</span>
          <span className="cl-pv-mini" style={{ background: v('on'), color: v('text') }}>🔌 DISCONN</span>
        </div>
      )
    case 'mode':
      return (
        <div className="cl-pv-pair">
          <span className="cl-pv-mini" style={{ background: v('color') }}>MODE: NC</span>
          <span className="cl-pv-mini" style={{ background: v('on') }}>MODE: NO</span>
        </div>
      )
  }
}

// ---------------------------------------------------------------------------
// Color fields
// ---------------------------------------------------------------------------

interface FieldSpec {
  key: string
  label: string
  targets: ColorTarget[]
  values: string[]
}

/**
 * One part selected: every color it has, with its own labels (e.g. Stopped / Running).
 * Several parts: the shared fields (Color, Border, Text); each one changes all parts that have it.
 */
function fieldSpecs(selected: RoleKey[], colors: ColorMap): FieldSpec[] {
  if (selected.length === 1) {
    const role = selected[0]
    return editSlots(role).map(([slot, label]) => ({
      key: slot, label, targets: [[role, slot] as const], values: [colors[colorKey(role, slot)]],
    }))
  }
  return FIELDS.flatMap(field => {
    const targets: ColorTarget[] = []
    for (const role of selected) {
      const slot = fieldSlot(role, field)
      if (slot) targets.push([role, slot])
    }
    if (targets.length === 0) return []
    return [{ key: field, label: FIELD_LABEL[field], targets, values: targets.map(([r, s]) => colors[colorKey(r, s)]) }]
  })
}

function ColorField({ spec }: { spec: FieldSpec }): React.ReactElement {
  const distinct = [...new Set(spec.values)]
  const mixed = distinct.length > 1
  return (
    <label className="cl-field" data-field={spec.key}>
      <span className="cl-field__label">{spec.label}</span>
      <span
        className="cl-field__swatch"
        style={{ background: mixed ? `linear-gradient(135deg, ${distinct[0]} 50%, ${distinct[1]} 50%)` : distinct[0] }}
      >
        <input
          type="color"
          value={distinct[0]}
          onChange={e => useColorLayoutStore.getState().setColor(spec.targets, e.target.value)}
          aria-label={spec.targets.length > 1 ? `${spec.label} for ${spec.targets.length} parts` : spec.label}
        />
      </span>
      <span className="cl-field__hex">{mixed ? 'Mixed' : distinct[0].toUpperCase()}</span>
    </label>
  )
}

// ---------------------------------------------------------------------------
// Parts dropdown (multi-select)
// ---------------------------------------------------------------------------

function GroupCheckbox({ checked, mixed, onChange, label }: {
  checked: boolean; mixed: boolean; onChange: () => void; label: string
}): React.ReactElement {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = mixed }, [mixed])
  return <input ref={ref} type="checkbox" checked={checked} onChange={onChange} aria-label={label} />
}

function summary(selected: RoleKey[]): string {
  if (selected.length === 0) return 'Choose parts to color…'
  if (selected.length <= 3) return selected.map(r => roleDef(r).label).join(', ')
  return `${selected.length} parts selected`
}

function PartsDropdown({ selected, onChange, colors, base, locked }: {
  selected: RoleKey[]
  onChange: (next: RoleKey[]) => void
  colors: ColorMap
  base: Readonly<ColorMap>
  locked: boolean
}): React.ReactElement {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    panelRef.current?.scrollIntoView({ block: 'nearest' })
    const onPointer = (e: PointerEvent): void => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const isOn = (r: RoleKey): boolean => selected.includes(r)
  const toggle = (r: RoleKey): void => onChange(isOn(r) ? selected.filter(x => x !== r) : [...selected, r])
  const toggleGroup = (roles: RoleKey[]): void => {
    if (roles.every(isOn)) onChange(selected.filter(r => !roles.includes(r)))
    else onChange([...selected, ...roles.filter(r => !isOn(r))])
  }

  return (
    <div className="cl-parts" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`cl-select cl-chev${open ? ' cl-chev--open' : ''}${selected.length ? '' : ' cl-select--empty'}`}
        aria-expanded={open}
        aria-controls="cl-parts-panel"
        onClick={() => setOpen(o => !o)}
      >
        {summary(selected)}
      </button>

      {open && (
        <div id="cl-parts-panel" className="cl-pop" ref={panelRef} role="group" aria-label="Score screen parts">
          <div className="cl-pop__bar">
            <span className="cl-pop__count">{selected.length ? `${selected.length} selected` : 'Tick one or more parts'}</span>
            <button type="button" className="cl-btn cl-btn--sm" onClick={() => onChange([...ROLE_ORDER])}>Select all</button>
            <button type="button" className="cl-btn cl-btn--sm" onClick={() => onChange([])} disabled={selected.length === 0}>Clear</button>
            <button type="button" className="cl-btn cl-btn--sm cl-btn--primary" onClick={() => setOpen(false)}>Done</button>
          </div>
          <div className="cl-pop__list">
            {GROUPS.map(g => {
              const roles = ROLE_ORDER.filter(r => roleDef(r).group === g.key)
              const count = roles.filter(isOn).length
              return (
                <div key={g.key} className="cl-pop__group">
                  <label className="cl-pop__head">
                    <GroupCheckbox
                      checked={count === roles.length}
                      mixed={count > 0 && count < roles.length}
                      onChange={() => toggleGroup(roles)}
                      label={`All ${g.label}`}
                    />
                    <span className="cl-pop__title">{g.label}</span>
                    <span className="cl-pop__scope">{g.scope}</span>
                  </label>
                  <div className="cl-pop__items">
                    {roles.map(r => (
                      <label key={r} className={`cl-opt${isOn(r) ? ' cl-opt--on' : ''}`} data-role={r}>
                        <input type="checkbox" checked={isOn(r)} onChange={() => toggle(r)} />
                        <span className="cl-opt__dot" style={{ background: colors[colorKey(r, mainSlot(r))] }} />
                        <span className="cl-opt__label">{roleDef(r).label}</span>
                        {!locked && isRoleCustomized(colors, r, base) && <span className="cl-opt__changed" title="Changed in this version" />}
                      </label>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export function ColorLayoutSettings(): React.ReactElement {
  const versions = useColorLayoutStore(s => s.versions)
  const activeId = useColorLayoutStore(s => s.activeId)
  const notice = useColorLayoutStore(s => s.notice)
  const active = activeVersion({ versions, activeId })
  const isV1 = isBuiltIn(active.id)
  const base = baseColors(active)
  const store = useColorLayoutStore.getState()

  const [selected, setSelected] = useState<RoleKey[]>([])
  const [renaming, setRenaming] = useState(false)
  const [draftName, setDraftName] = useState('')

  useEffect(() => { setRenaming(false) }, [active.id])

  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => useColorLayoutStore.getState().clearNotice(), 7000)
    return () => window.clearTimeout(t)
  }, [notice])

  function startRename(): void {
    setDraftName(active.name)
    setRenaming(true)
  }

  function saveName(): void {
    store.rename(active.id, draftName)
    setRenaming(false)
  }

  async function handleDelete(): Promise<void> {
    if (isV1) return
    if (await uiConfirm(`Delete "${active.name}"?\n\nThe Score screen goes back to its built-in version.`)) store.remove(active.id)
  }

  const specs = fieldSpecs(selected, active.colors)
  const anyMixed = specs.some(s => new Set(s.values).size > 1)
  const canReset = !isV1 && selected.some(r => isRoleCustomized(active.colors, r, base))

  return (
    <section className="color-layout" aria-labelledby="color-layout-title">
      <div className="color-layout__head">
        <h3 id="color-layout-title" className="color-layout__title">🎨 Color Layout</h3>
        <span className="color-layout__sub">Score screen colors</span>
      </div>

      {/* ── Version ── */}
      <div className="cl-row">
        <span className="cl-row__label">Version</span>
        {renaming ? (
          <>
            <input
              className="cl-input"
              type="text"
              value={draftName}
              maxLength={40}
              autoFocus
              aria-label="Version name"
              onChange={e => setDraftName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') saveName()
                if (e.key === 'Escape') setRenaming(false)
              }}
            />
            <button type="button" className="cl-btn cl-btn--primary" onClick={saveName}>Save</button>
            <button type="button" className="cl-btn" onClick={() => setRenaming(false)}>Cancel</button>
          </>
        ) : (
          <>
            <span className="cl-chev cl-select-wrap">
              <select
                className="cl-select"
                value={active.id}
                onChange={e => store.select(e.target.value)}
                aria-label="Color layout version"
              >
                {BUILT_IN_VERSIONS.map(b => (
                  <option key={b.id} value={b.id}>🔒 {b.name}{b.id === V1_ID ? ' (original)' : ' (default)'}</option>
                ))}
                {versions.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </span>
            <button type="button" className="cl-btn" onClick={() => store.createVersion()} title="New version (copy of the one shown)">＋ New</button>
            {!isV1 && <button type="button" className="cl-btn" onClick={startRename}>✎ Rename</button>}
            {!isV1 && <button type="button" className="cl-btn cl-btn--danger" onClick={handleDelete}>🗑 Delete</button>}
          </>
        )}
      </div>
      <p className="cl-status">
        {isV1
          ? `🔒 Built-in "${active.name}" colors, locked. Any change you make is saved as a new version.`
          : 'Changes are saved automatically. Choose Modern or Version 1 to see a built-in design.'}
      </p>

      {notice && <div className="cl-notice" role="status">{notice}</div>}

      {/* ── Parts ── */}
      <div className="cl-row cl-row--top">
        <span className="cl-row__label">Parts</span>
        <PartsDropdown selected={selected} onChange={setSelected} colors={active.colors} base={base} locked={isV1} />
      </div>

      {selected.length === 0 ? (
        <p className="cl-empty">
          Open <strong>Parts</strong> and tick one or more parts, or tick a group title to select the whole group.
          Then pick a color once to change all of them.
        </p>
      ) : (
        <div className="cl-editor">
          <div className="cl-editor__previews" aria-hidden="true">
            {selected.slice(0, PREVIEW_LIMIT).map(r => (
              <div key={r} className="cl-tile" title={roleDef(r).label}>
                <RolePreview role={r} />
              </div>
            ))}
            {selected.length > PREVIEW_LIMIT && (
              <div className="cl-tile cl-tile--more">+{selected.length - PREVIEW_LIMIT}</div>
            )}
          </div>

          <div className="cl-editor__fields">
            {specs.map(spec => <ColorField key={spec.key} spec={spec} />)}
            <div className="cl-editor__actions">
              {selected.length > 1 && anyMixed && (
                <button type="button" className="cl-btn" onClick={() => store.matchRoles(selected[0], selected.slice(1))}>
                  ⇆ Make all like {roleDef(selected[0]).label}
                </button>
              )}
              <button
                type="button"
                className="cl-btn"
                onClick={() => store.resetRoles(selected)}
                disabled={!canReset}
                title="Put the selected parts back to the colors of the built-in version this one came from"
              >
                ↺ Original colors
              </button>
            </div>
          </div>

          <p className="cl-editor__note">
            {selected.length > 1
              ? `Each color you pick changes all ${selected.length} selected parts.`
              : 'Tip: tick more parts in Parts to give them the same color in one go.'}
          </p>
        </div>
      )}
    </section>
  )
}
