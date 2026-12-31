import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import { BARLESS_EVENTS, LANDED_EVENTS } from '../test/targetHealthEvents.testutil'
import { describeEvent } from './describeEvent'
import { GameLog } from './GameLog'
import styles from './GameLog.module.css'

function renderRow(event: ServerEvent): HTMLElement {
  render(<GameLog events={[{ seq: 0, event }]} selfCharacterId="c1" />)
  return screen.getByRole('listitem')
}

const textOf = (row: HTMLElement) => row.querySelector('code')?.textContent

const ATTACKED = SERVER_EVENT_SAMPLES['combat:attacked']
const EMPTY_BAR = { cells: 0, tier: 'red' } as const

describe('GameLog 대상의 체력 막대', () => {
  it.each(LANDED_EVENTS)('%s의 명중 줄은 문장, 빈칸 하나, 막대다', (_name, landed) => {
    const event = landed({ cells: 8, tier: 'yellow' })
    const row = renderRow(event)

    expect(textOf(row)).toBe(`${describeEvent(event, 'c1')} [========       ]`)
    expect(within(row).getByRole('img', { name: '남은 체력 15칸 중 8칸' })).toHaveTextContent(
      /^\[=+ +\]$/,
      { normalizeWhitespace: false },
    )
  })

  it('처치 줄은 빈 막대다', () => {
    const row = renderRow({ ...ATTACKED, died: true, targetHealth: EMPTY_BAR })

    expect(textOf(row)).toBe('당신 → 들쥐 · 피해 5 · 처치 [               ]')
    expect(within(row).getByRole('img', { name: '남은 체력 15칸 중 0칸' })).toBeInTheDocument()
  })

  it.each(BARLESS_EVENTS)('%s 줄에는 막대가 없다', (_name, event) => {
    const row = renderRow(event)

    expect(textOf(row)).toBe(describeEvent(event, 'c1'))
    expect(within(row).queryByRole('img')).toBeNull()
  })
})

describe('GameLog 막대가 있는 줄의 분류', () => {
  it.each([
    ['공격', 'attack', false, ATTACKED],
    ['공격', 'attack', true, { ...ATTACKED, critical: true }],
    ['처치', 'kill', true, { ...ATTACKED, died: true, targetHealth: EMPTY_BAR }],
  ] as const)('이름 %s, 색 %s, 굵기 %s는 막대와 상관없다', (label, tone, strong, event) => {
    const row = renderRow(event)

    expect(row.firstElementChild?.textContent).toBe(label)
    expect(row).toHaveClass(styles[tone] ?? '')
    expect(row.getAttribute('style')).toBeNull()
    expect(row.querySelector('code')?.classList.contains(styles['strong'] ?? '')).toBe(strong)
  })

  it('상태 줄은 글도, 줄 전체에 거는 색도 그대로다', () => {
    const row = renderRow({
      type: 'info:result',
      action: 'status',
      name: '오크',
      cells: 6,
      tier: 'magenta',
    })

    expect(textOf(row)).toBe('오크 : [======         ]')
    expect(row.style.color).toBe('var(--health-magenta)')
    expect(within(row).queryByRole('img')).toBeNull()
  })
})
