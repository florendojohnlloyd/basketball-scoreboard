import { describe, it, expect } from 'vitest'
import * as os from 'os'
import * as fs from 'fs'
import * as path from 'path'
import { clampBuzzDuration, signBuzz, loadOrCreateBridgeKey } from '../relayBridgeServer'

describe('relayBridgeServer security helpers', () => {
  it('clamps duration to 0.2-10s and rejects non-numeric', () => {
    expect(clampBuzzDuration(0)).toBe(0.2)
    expect(clampBuzzDuration(99)).toBe(10)
    expect(clampBuzzDuration('abc')).toBe(3)
    expect(clampBuzzDuration(2.5)).toBe(2.5)
  })

  it('signs deterministically and depends on key and fields', () => {
    const a = signBuzz('k'.repeat(32), 3, 'MANUAL', 1000)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(signBuzz('k'.repeat(32), 3, 'MANUAL', 1000)).toBe(a)
    expect(signBuzz('j'.repeat(32), 3, 'MANUAL', 1000)).not.toBe(a)
    expect(signBuzz('k'.repeat(32), 4, 'MANUAL', 1000)).not.toBe(a)
  })

  it('generates the key once and persists it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relaykey-'))
    const k1 = loadOrCreateBridgeKey(dir)
    expect(k1).toMatch(/^[0-9a-f]{32}$/)
    expect(loadOrCreateBridgeKey(dir)).toBe(k1)
  })
})
