// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { VolleyPlayer, shadeColor, type VolleyPose } from '../components/VolleyPlayer'
import { VolleyHands } from '../components/VolleyHands'

const POSES: VolleyPose[] = ['idle', 'run-left', 'run-right', 'hit', 'serve', 'celebrate', 'sad']

describe('VolleyPlayer', () => {
  it('renders every pose with its pose class and the label', () => {
    for (const pose of POSES) {
      const { container, getByText, unmount } = render(<VolleyPlayer color="#ef4444" label="CPU" pose={pose} />)
      const root = container.querySelector('.volley-player')
      expect(root).not.toBeNull()
      expect(root?.classList.contains(`vp--${pose}`)).toBe(true)
      expect(getByText('CPU').className).toBe('volley-player__label')
      expect(container.querySelector('svg')).not.toBeNull()
      unmount()
    }
  })

  it('changes the pose class when the prop changes (same DOM node, so CSS can transition)', () => {
    const { container, rerender } = render(<VolleyPlayer color="#ef4444" label="P2" pose="idle" />)
    const root = container.querySelector('.volley-player')
    expect(root?.className).toContain('vp--idle')
    rerender(<VolleyPlayer color="#ef4444" label="P2" pose="hit" />)
    expect(container.querySelector('.volley-player')).toBe(root)
    expect(root?.className).toContain('vp--hit')
    expect(root?.className).not.toContain('vp--idle')
  })

  it('shows the jersey number and the label colour, and accepts a skin tone', () => {
    const { container, getByText } = render(<VolleyPlayer color="#22c55e" label="P2" pose="idle" number={12} skin="#8d5524" />)
    expect(container.querySelector('.vp-number')?.textContent).toBe('12')
    expect(getByText('P2')).toBeTruthy()
    expect((container.querySelector('.volley-player') as HTMLElement).style.getPropertyValue('--vp-color')).toBe('#22c55e')
  })

  it('gives two players different gradient ids', () => {
    const { container } = render(
      <>
        <VolleyPlayer color="#ef4444" label="A" pose="idle" />
        <VolleyPlayer color="#3b82f6" label="B" pose="sad" />
      </>,
    )
    const ids = Array.from(container.querySelectorAll('[id]')).map(e => e.id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('shadeColor lightens, darkens and leaves non-hex colours alone', () => {
    expect(shadeColor('#000000', 1)).toBe('#ffffff')
    expect(shadeColor('#ffffff', -1)).toBe('#000000')
    expect(shadeColor('#f00', 0)).toBe('#ff0000')
    expect(shadeColor('rebeccapurple', 0.5)).toBe('rebeccapurple')
  })
})

describe('VolleyHands', () => {
  it('rests on mount and bumps (with a fresh node) each time bumpKey changes', () => {
    const { container, rerender } = render(<VolleyHands bumpKey={0} />)
    expect(container.querySelector('.volley-hands')).not.toBeNull()
    const rest = container.querySelector('.volley-hands__arms') as HTMLElement
    expect(rest.classList.contains('is-bump')).toBe(false)

    rerender(<VolleyHands bumpKey={1} side={-1} />)
    const first = container.querySelector('.volley-hands__arms') as HTMLElement
    expect(first).not.toBe(rest)
    expect(first.classList.contains('is-bump')).toBe(true)
    expect(first.style.getPropertyValue('--vh-side')).toBe('-1')

    rerender(<VolleyHands bumpKey={2} side={5} />)
    const second = container.querySelector('.volley-hands__arms') as HTMLElement
    expect(second).not.toBe(first)
    expect(second.classList.contains('is-bump')).toBe(true)
    expect(second.style.getPropertyValue('--vh-side')).toBe('1') // clamped
  })

  it('keeps the arms apart while waiting and clasps them for the hit', () => {
    const { container, rerender } = render(<VolleyHands bumpKey={0} open />)
    const arms = (): HTMLElement => container.querySelector('.volley-hands__arms') as HTMLElement
    expect(arms().classList.contains('is-open')).toBe(true)
    expect(container.querySelectorAll('.volley-hands__half')).toHaveLength(2)
    rerender(<VolleyHands bumpKey={1} open={false} />)
    expect(arms().classList.contains('is-open')).toBe(false)
    expect(arms().classList.contains('is-bump')).toBe(true)
  })
})
