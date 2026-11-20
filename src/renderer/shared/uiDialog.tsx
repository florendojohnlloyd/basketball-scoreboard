/**
 * uiDialog — styled replacements for window.confirm / window.alert / window.prompt.
 *
 * Usage (inside an async handler):
 *   if (!(await uiConfirm('Delete "X"?\n\nThis cannot be undone.', { danger: true }))) return
 *   await uiAlert('Saved!')
 *   const name = await uiPrompt('Preset name', 'My preset')   // null when cancelled
 *
 * Renders into its own DOM root, so no provider/context is needed. Keyboard:
 * Enter = confirm, Esc = cancel. The first line of the message is used as the
 * title; the rest becomes the body.
 */
import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

type Kind = 'confirm' | 'alert' | 'prompt'

export interface DialogOptions {
  title?: string
  okText?: string
  cancelText?: string
  /** Red confirm button + warning icon (deletes, resets) */
  danger?: boolean
  defaultValue?: string
}

interface DialogProps extends DialogOptions {
  kind: Kind
  message: string
  onClose: (result: boolean | string | null) => void
}

const STYLE_ID = 'ui-dialog-styles'
const CSS = `
@keyframes uiDlgFade { from { opacity: 0 } to { opacity: 1 } }
@keyframes uiDlgPop { from { opacity: 0; transform: translateY(12px) scale(.96) } to { opacity: 1; transform: none } }
.ui-dlg-backdrop { position: fixed; inset: 0; z-index: 2147483000; display: flex; align-items: center; justify-content: center;
  background: rgba(7, 9, 14, .72); backdrop-filter: blur(4px); animation: uiDlgFade .15s ease-out; font-family: 'Segoe UI', system-ui, sans-serif; }
.ui-dlg { width: min(440px, calc(100vw - 32px)); background: linear-gradient(180deg,#171f2d 0%,#111723 100%); color: #e2e8f0;
  border: 1px solid #334155; border-radius: 16px; box-shadow: 0 24px 60px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.03) inset;
  padding: 22px 22px 18px; animation: uiDlgPop .18s cubic-bezier(.2,.9,.3,1.2); }
.ui-dlg__head { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
.ui-dlg__icon { flex: 0 0 40px; height: 40px; border-radius: 12px; display: flex; align-items: center; justify-content: center; font-size: 20px;
  background: rgba(59,130,246,.15); color: #60a5fa; border: 1px solid rgba(59,130,246,.35); }
.ui-dlg--danger .ui-dlg__icon { background: rgba(239,68,68,.15); color: #f87171; border-color: rgba(239,68,68,.4); }
.ui-dlg__title { font-size: 1.08rem; font-weight: 800; color: #fff; line-height: 1.3; word-break: break-word; }
.ui-dlg__body { font-size: .92rem; line-height: 1.5; color: #94a3b8; white-space: pre-line; margin: 4px 0 4px 52px; word-break: break-word; }
.ui-dlg__input { width: 100%; box-sizing: border-box; margin-top: 12px; padding: 10px 12px; border-radius: 10px; border: 1px solid #475569;
  background: #0d121b; color: #fff; font-size: .95rem; outline: none; }
.ui-dlg__input:focus { border-color: #3b82f6; box-shadow: 0 0 0 3px rgba(59,130,246,.25); }
.ui-dlg__actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px; }
.ui-dlg__btn { min-width: 96px; padding: 10px 18px; border-radius: 10px; font-weight: 800; font-size: .9rem; cursor: pointer; letter-spacing: .02em;
  border: 1px solid transparent; transition: transform .08s, filter .15s, background .15s; }
.ui-dlg__btn:active { transform: scale(.97); }
.ui-dlg__btn--ghost { background: transparent; color: #cbd5e1; border-color: #475569; }
.ui-dlg__btn--ghost:hover { background: rgba(148,163,184,.12); }
.ui-dlg__btn--primary { background: linear-gradient(180deg,#3b82f6,#2563eb); color: #fff; box-shadow: 0 4px 14px rgba(37,99,235,.4); }
.ui-dlg__btn--danger { background: linear-gradient(180deg,#ef4444,#dc2626); color: #fff; box-shadow: 0 4px 14px rgba(220,38,38,.4); }
.ui-dlg__btn--primary:hover, .ui-dlg__btn--danger:hover { filter: brightness(1.1); }
.ui-dlg__btn:focus-visible { outline: 2px solid #fbbf24; outline-offset: 2px; }
`

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return
  const el = document.createElement('style')
  el.id = STYLE_ID
  el.textContent = CSS
  document.head.appendChild(el)
}

function Dialog({ kind, message, title, okText, cancelText, danger, defaultValue, onClose }: DialogProps): React.ReactElement {
  const [value, setValue] = useState(defaultValue ?? '')
  const okRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // First line = title, rest = body (unless an explicit title is given)
  const lines = message.split('\n')
  const heading = title ?? lines[0]
  const body = (title ? message : lines.slice(1).join('\n')).trim()

  const ok = (): void => onClose(kind === 'prompt' ? value : true)
  const cancel = (): void => onClose(kind === 'prompt' ? null : false)

  useEffect(() => {
    if (kind === 'prompt') { inputRef.current?.focus(); inputRef.current?.select() }
    else okRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); kind === 'alert' ? ok() : cancel() }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ok() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  const icon = danger ? '⚠' : kind === 'alert' ? 'ℹ' : kind === 'prompt' ? '✎' : '?'

  return (
    <div className="ui-dlg-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && kind !== 'alert') cancel() }}>
      <div className={`ui-dlg${danger ? ' ui-dlg--danger' : ''}`} role="alertdialog" aria-modal="true" aria-label={heading}>
        <div className="ui-dlg__head">
          <div className="ui-dlg__icon" aria-hidden="true">{icon}</div>
          <div className="ui-dlg__title">{heading}</div>
        </div>
        {body && <div className="ui-dlg__body">{body}</div>}
        {kind === 'prompt' && (
          <input ref={inputRef} className="ui-dlg__input" value={value} onChange={e => setValue(e.target.value)} />
        )}
        <div className="ui-dlg__actions">
          {kind !== 'alert' && (
            <button type="button" className="ui-dlg__btn ui-dlg__btn--ghost" onClick={cancel}>{cancelText ?? 'Cancel'}</button>
          )}
          <button ref={okRef} type="button" className={`ui-dlg__btn ${danger ? 'ui-dlg__btn--danger' : 'ui-dlg__btn--primary'}`} onClick={ok}>
            {okText ?? (danger ? 'Delete' : 'OK')}
          </button>
        </div>
      </div>
    </div>
  )
}

function open(kind: Kind, message: string, opts: DialogOptions = {}): Promise<boolean | string | null> {
  ensureStyles()
  return new Promise(resolve => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const close = (result: boolean | string | null): void => {
      root.unmount()
      host.remove()
      resolve(result)
    }
    root.render(<Dialog kind={kind} message={String(message ?? '')} onClose={close} {...opts} />)
  })
}

export function uiConfirm(message: string, opts?: DialogOptions): Promise<boolean> {
  // Destructive actions get a red button labelled with the action verb
  const verb = /^\s*(delete|remove|revoke|reset|revert)\b/i.exec(String(message ?? ''))?.[1]
  const danger = opts?.danger ?? !!verb
  const okText = opts?.okText ?? (verb ? verb[0].toUpperCase() + verb.slice(1).toLowerCase() : 'Confirm')
  return open('confirm', message, { ...opts, danger, okText }) as Promise<boolean>
}

export function uiAlert(message: string, opts?: DialogOptions): Promise<void> {
  return open('alert', message, { okText: 'OK', ...opts, danger: opts?.danger ?? false }).then(() => undefined)
}

export function uiPrompt(message: string, defaultValue = '', opts?: DialogOptions): Promise<string | null> {
  return open('prompt', message, { okText: 'Save', ...opts, defaultValue }) as Promise<string | null>
}
