import { render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import type { ServerEvent } from 'shared'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { appendBounded } from '../transport/appendBounded'
import { EVENT_LOG_LIMIT } from '../transport/wsClient'
import type { LoggedEvent } from '../transport/wsClient'
import { EventLog } from './EventLog'

// 원본 이벤트 배열을 수신 순서대로 seq를 매긴 기록 형태로 감싼다.
function logged(events: readonly ServerEvent[]): LoggedEvent[] {
  return events.map((event, seq) => ({ seq, event }))
}

describe('EventLog', () => {
  it('renders received events in reception order', () => {
    const events: ServerEvent[] = [
      { type: 'system:hello', protocolVersion: 1 },
      { type: 'debug:echo:result', text: '퐁' },
      { type: 'session:entered', characterId: 'char-1' },
    ]

    render(<EventLog events={logged(events)} />)

    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent('system:hello')
    expect(items[1]).toHaveTextContent('debug:echo:result')
    expect(items[1]).toHaveTextContent('퐁')
    expect(items[2]).toHaveTextContent('session:entered')
  })

  it('shows the original type and payload content of each event', () => {
    const events: ServerEvent[] = [{ type: 'debug:echo:result', text: '메아리' }]

    render(<EventLog events={logged(events)} />)

    const item = screen.getByRole('listitem')
    expect(within(item).getByText('debug:echo:result')).toBeInTheDocument()
    expect(item).toHaveTextContent('메아리')
  })

  it('renders an empty list when there are no events', () => {
    render(<EventLog events={[]} />)

    expect(screen.getByRole('list')).toBeInTheDocument()
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })
})

describe('EventLog inventory snapshots', () => {
  it('does not render a row for an entry inventory snapshot', () => {
    const events: ServerEvent[] = [
      { type: 'debug:echo:result', text: '퐁' },
      { type: 'inventory:snapshot', reason: 'entry', items: [] },
      { type: 'session:entered', characterId: 'char-1' },
    ]

    render(<EventLog events={logged(events)} />)

    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('debug:echo:result')
    expect(items[1]).toHaveTextContent('session:entered')
  })

  it('renders a list inventory snapshot row with the inventory sentence', () => {
    const events: ServerEvent[] = [
      {
        type: 'inventory:snapshot',
        reason: 'list',
        items: [{ id: 'o1', name: '단검', equipped: false, slot: null }],
      },
    ]

    render(<EventLog events={logged(events)} />)

    const item = screen.getByRole('listitem')
    expect(item.querySelector('code')?.textContent).toBe('소지품: 단검.')
  })
})

describe('EventLog memoized rows', () => {
  let spy: MockInstance<typeof JSON.stringify>

  // 대상 이벤트 객체와 참조가 같은 첫 인자로 호출된 횟수만 센다(다른 경로의 직렬화는 무시).
  function callsFor(event: ServerEvent): number {
    return spy.mock.calls.filter(([arg]) => arg === event).length
  }

  function echo(text: string): ServerEvent {
    return { type: 'debug:echo:result', text }
  }

  beforeEach(() => {
    spy = vi.spyOn(JSON, 'stringify')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('serializes only the appended event when a new event is added', () => {
    const initial = [echo('하나'), echo('둘'), echo('셋')]
    const events = logged(initial)
    const { rerender } = render(<EventLog events={events} />)
    spy.mockClear()

    const added = echo('넷')
    rerender(<EventLog events={[...events, { seq: 3, event: added }]} />)

    expect(callsFor(added)).toBe(1)
    for (const event of initial) {
      expect(callsFor(event)).toBe(0)
    }
  })

  it('summarizes an appended world:room without serializing it', () => {
    const events = logged([echo('하나')])
    const { rerender } = render(<EventLog events={events} />)
    spy.mockClear()

    const room = roomEvent(makeRoom())
    const withRoom = [...events, { seq: 1, event: room }]
    rerender(<EventLog events={withRoom} />)

    expect(callsFor(room)).toBe(0)
    const last = screen.getAllByRole('listitem').at(-1)
    expect(last?.querySelector('span')).toHaveTextContent('world:room')
    expect(last?.querySelector('code')?.textContent).toBe('무한의 광장 (#1)')

    const unnamed = roomEvent(makeRoom({ name: '', roomId: 5 }))
    rerender(<EventLog events={[...withRoom, { seq: 2, event: unnamed }]} />)

    const lastRow = screen.getAllByRole('listitem').at(-1)
    expect(lastRow?.querySelector('code')?.textContent).toBe(' (#5)')
  })

  it('does not serialize anything when rerendered with the same array', () => {
    const initial = [echo('하나'), echo('둘'), echo('셋')]
    const events = logged(initial)
    const { rerender } = render(<EventLog events={events} />)
    spy.mockClear()

    rerender(<EventLog events={events} />)

    for (const event of initial) {
      expect(callsFor(event)).toBe(0)
    }
  })

  it('keeps remaining rows unserialized when the bound drops the oldest row', () => {
    const initial = Array.from({ length: EVENT_LOG_LIMIT }, (_, i) => echo(`항목 ${i}`))
    const events = logged(initial)
    const { rerender } = render(<EventLog events={events} />)
    spy.mockClear()

    const added = echo('새 항목')
    rerender(
      <EventLog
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

    render(<EventLog events={logged([aggro])} selfCharacterId="c1" />)

    const item = screen.getByRole('listitem')
    expect(item.querySelector('code')?.textContent).toBe('고블린이(가) 당신을 공격합니다.')
  })
})

// 설정 목록 행만 공백·개행을 접지 않는다(D13). 다른 행의 표시는 바뀌지 않는다.
describe('EventLog option rows', () => {
  const events: ServerEvent[] = [
    { type: 'character:options', wimpy: 30 },
    { type: 'character:optionCleared', option: 'wimpy' },
    { type: 'debug:echo:result', text: '퐁' },
  ]

  function codeOf(item: HTMLElement): HTMLElement {
    const code = item.querySelector('code')
    expect(code).not.toBeNull()
    return code as HTMLElement
  }

  it('applies pre-wrap to the character:options row and keeps its newline and alignment spaces', () => {
    render(<EventLog events={logged(events)} />)

    const code = codeOf(screen.getAllByRole('listitem')[0] as HTMLElement)
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code.textContent).toBe('현재 설정 상태:\n  도망수치  : 30    ')
  })

  it('leaves white-space unset on the other rows in the same log', () => {
    render(<EventLog events={logged(events)} />)

    const items = screen.getAllByRole('listitem')
    expect(codeOf(items[1] as HTMLElement).textContent).toBe('도망수치 설정이 해제되었습니다.')
    for (const item of items.slice(1)) {
      expect(codeOf(item).style.whiteSpace).toBe('')
    }
  })
})

describe('EventLog chat:said speaker element', () => {
  function chatSaid(
    channel: 'say' | 'yell',
    speakerName: string | null,
    text: string,
  ): ServerEvent {
    return {
      type: 'chat:said',
      channel,
      speakerCharacterId: speakerName === null ? null : 'c2',
      speakerName,
      text,
    }
  }

  it('renders the speaker name in its own strong element', () => {
    render(<EventLog events={logged([chatSaid('say', '가람', '반가워')])} />)

    const item = screen.getByRole('listitem')
    const speaker = within(item).getByTestId('chat-speaker')
    expect(speaker.tagName).toBe('STRONG')
    expect(speaker).toHaveTextContent(/^가람$/)
    expect(item).toHaveTextContent('[말] 가람: 반가워')
  })

  it('isolates the speaker name direction with a bdi element', () => {
    render(<EventLog events={logged([chatSaid('say', '가\u202E람', '반가워')])} />)

    const speaker = within(screen.getByRole('listitem')).getByTestId('chat-speaker')
    expect(speaker.parentElement?.tagName).toBe('BDI')
  })

  it('keeps a spoofed speaker prefix in the body outside the speaker element', () => {
    render(<EventLog events={logged([chatSaid('say', '가람', '안녕 [말] 나래: 돈 좀 줘')])} />)

    const item = screen.getByRole('listitem')
    const speakers = within(item).getAllByTestId('chat-speaker')
    expect(speakers).toHaveLength(1)
    expect(speakers[0]).toHaveTextContent(/^가람$/)
    expect(speakers[0]).not.toHaveTextContent('나래')
    expect(item).toHaveTextContent('[말] 가람: 안녕 [말] 나래: 돈 좀 줘')
  })

  it('renders 누군가 in the speaker element for a transparent speaker', () => {
    render(<EventLog events={logged([chatSaid('say', null, '쉿')])} />)

    const item = screen.getByRole('listitem')
    expect(within(item).getByTestId('chat-speaker')).toHaveTextContent(/^누군가$/)
    expect(item).toHaveTextContent('[말] 누군가: 쉿')
  })

  it('uses the channel name as the label for non-say channels', () => {
    render(<EventLog events={logged([chatSaid('yell', '가람', '어이')])} />)

    const item = screen.getByRole('listitem')
    expect(item).toHaveTextContent('[yell] 가람: 어이')
    expect(within(item).getByTestId('chat-speaker')).toHaveTextContent(/^가람$/)
  })
})
