import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import type { ServerEvent } from 'shared'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { unworded } from '../test/serverEventSamples.testutil'
import { appendBounded } from '../transport/appendBounded'
import { EVENT_LOG_LIMIT } from '../transport/wsClient'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'

// 원본 이벤트 배열을 수신 순서대로 seq를 매긴 기록 형태로 감싼다.
function logged(events: readonly ServerEvent[]): LoggedEvent[] {
  return events.map((event, seq) => ({ seq, event }))
}

describe('GameLog memoized rows', () => {
  let spy: MockInstance<typeof JSON.stringify>

  // 대상 이벤트 객체와 참조가 같은 첫 인자로 호출된 횟수만 센다(다른 경로의 직렬화는 무시).
  function callsFor(event: ServerEvent): number {
    return spy.mock.calls.filter(([arg]) => arg === event).length
  }

  beforeEach(() => {
    spy = vi.spyOn(JSON, 'stringify')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('serializes only the appended event when a new event is added', () => {
    const initial = [unworded('하나'), unworded('둘'), unworded('셋')]
    const events = logged(initial)
    const { rerender } = render(<GameLog events={events} />)
    spy.mockClear()

    const added = unworded('넷')
    rerender(<GameLog events={[...events, { seq: 3, event: added }]} />)

    // 마지막으로 보이는 줄을 찾을 때 한 번, 줄을 그릴 때 한 번이다.
    expect(callsFor(added)).toBe(2)
    for (const event of initial) {
      expect(callsFor(event)).toBe(0)
    }
  })

  it('preserves the line break of an obscured world:room row', () => {
    const room = roomEvent(makeRoom({ name: '', obscured: 'blind' }))
    render(<GameLog events={logged([room])} />)

    const code = screen.getByRole('listitem').querySelector('code')
    expect(code?.textContent).toBe(
      '당신은 눈이 멀어 아무것도 볼 수 없습니다.\n너무 어두워서 볼 수가 없습니다.',
    )
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
  })

  it('draws an appended world:room as a band without serializing it', () => {
    const events = logged([unworded('하나')])
    const { rerender } = render(<GameLog events={events} />)
    spy.mockClear()

    const room = roomEvent(makeRoom())
    const withRoom = [...events, { seq: 1, event: room }]
    rerender(<GameLog events={withRoom} />)

    expect(callsFor(room)).toBe(0)
    const last = screen.getAllByRole('listitem').at(-1)
    expect(last).toHaveAttribute('data-event-type', 'world:room')
    expect(last).toHaveTextContent('무한의 광장')

    const unnamed = roomEvent(makeRoom({ name: '', roomId: 5 }))
    rerender(<GameLog events={[...withRoom, { seq: 2, event: unnamed }]} />)

    expect(callsFor(unnamed)).toBe(0)
    const lastRow = screen.getAllByRole('listitem').at(-1)
    expect(lastRow).toHaveTextContent('이름 없는 곳')
  })

  it('does not serialize anything when rerendered with the same array', () => {
    const initial = [unworded('하나'), unworded('둘'), unworded('셋')]
    const events = logged(initial)
    const { rerender } = render(<GameLog events={events} />)
    spy.mockClear()

    rerender(<GameLog events={events} />)

    for (const event of initial) {
      expect(callsFor(event)).toBe(0)
    }
  })

  it('keeps remaining rows unserialized when the bound drops the oldest row', () => {
    const initial = Array.from({ length: EVENT_LOG_LIMIT }, (_, i) => unworded(`항목 ${i}`))
    const events = logged(initial)
    const { rerender } = render(<GameLog events={events} />)
    spy.mockClear()

    const added = unworded('새 항목')
    rerender(
      <GameLog
        events={appendBounded(events, { seq: EVENT_LOG_LIMIT, event: added }, EVENT_LOG_LIMIT)}
      />,
    )

    for (const event of initial.slice(1)) {
      expect(callsFor(event)).toBe(0)
    }
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(EVENT_LOG_LIMIT)
    expect(items[0]?.querySelector('code')?.textContent).toBe(JSON.stringify(initial[1]))
  })

  it('renders a combat:aggro row with the self sentence when selfCharacterId matches the target', () => {
    const aggro: ServerEvent = {
      type: 'combat:aggro',
      creature: { instanceId: '3001:c7', name: '고블린' },
      target: { characterId: 'c1', name: '개발전사' },
    }

    render(<GameLog events={logged([aggro])} selfCharacterId="c1" />)

    const item = screen.getByRole('listitem')
    expect(item.querySelector('code')?.textContent).toBe('고블린이 당신을 공격합니다.')
  })
})
