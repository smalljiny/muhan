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

  it('preserves the line break of an obscured world:room row', () => {
    const room = roomEvent(makeRoom({ name: '', obscured: 'blind' }))
    render(<EventLog events={logged([room])} />)

    const code = screen.getByRole('listitem').querySelector('code')
    expect(code?.textContent).toBe(
      '당신은 눈이 멀어 아무것도 볼 수 없습니다.\n너무 어두워서 볼 수가 없습니다.',
    )
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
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
    {
      type: 'character:options',
      wimpy: 30,
      familyRecall: true,
      tells: true,
      broadcast: true,
      cheer: true,
    },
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
    expect(code.textContent).toBe(
      '현재 설정 상태:\n  이야기듣기:  설정 \n  잡담듣기  :  설정 \n  환호듣기  :  설정 \n  도망수치  : 30    \n  패거리귀환:  설정 ',
    )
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

  it('uses the Korean channel label for non-say channels', () => {
    render(<EventLog events={logged([chatSaid('yell', '가람', '어이')])} />)

    const item = screen.getByRole('listitem')
    expect(item).toHaveTextContent('[외침] 가람: 어이')
    expect(within(item).getByTestId('chat-speaker')).toHaveTextContent(/^가람$/)
  })

  it('renders tell and yell-echo results as plain sentence rows', () => {
    render(
      <EventLog
        events={logged([
          { type: 'chat:told', speakerName: '철수', text: '안녕' },
          { type: 'chat:yellEchoed', text: '도와줘' },
        ])}
      />,
    )

    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('철수이(가) 당신에게 "안녕"라고 이야기합니다.')
    expect(items[1]).toHaveTextContent('누군가가 "도와줘!"라고 외쳤습니다.')
    expect(screen.queryByTestId('chat-speaker')).toBeNull()
  })
})

// 정보 명령 결과 행은 줄바꿈·정렬 공백을 보존하고, 상태(status) 행만 <li>에 색 단계 클래스와 글자색을 건다
// (info-compare-status-time 스펙 §3.2, 계획 P5).
describe('EventLog info:result rows', () => {
  const statusEvent: ServerEvent = {
    type: 'info:result',
    action: 'status',
    name: '오크',
    cells: 13,
    tier: 'cyan',
  }
  const compareEvent: ServerEvent = {
    type: 'info:result',
    action: 'compare',
    item: '장검',
    kind: 'weapon',
    minLevel: null,
    perClass: { fighter: 27, assassinThief: 39, paladinRanger: 42, others: 48 },
  }
  const timeEvent: ServerEvent = {
    type: 'info:result',
    action: 'time',
    gameHour: 13,
    realTimeMs: new Date(2026, 11, 20, 9, 5, 3).getTime(),
  }

  function codeOf(item: HTMLElement): HTMLElement {
    const code = item.querySelector('code')
    expect(code).not.toBeNull()
    return code as HTMLElement
  }

  // jsdom은 요소의 색 이름을 rgb()로 정규화하므로 같은 정규화를 거친 기대값과 비교한다.
  function normalizedColor(color: string): string {
    const probe = document.createElement('span')
    probe.style.color = color
    expect(probe.style.color).not.toBe('')
    return probe.style.color
  }

  it('sets the hp-bar-cyan class and darkcyan color on the status row and keeps its bar spaces', () => {
    render(<EventLog events={logged([statusEvent])} />)

    const item = screen.getByRole('listitem')
    expect(item).toHaveClass('hp-bar-cyan')
    expect(item.style.color).toBe(normalizedColor('darkcyan'))
    const code = codeOf(item)
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code.textContent).toBe(`오크 : [${'='.repeat(13)}  ]`)
  })

  it.each([
    ['cyan', 'darkcyan'],
    ['green', 'green'],
    ['yellow', 'darkgoldenrod'],
    ['magenta', 'darkmagenta'],
    ['red', 'red'],
  ] as const)('sets the hp-bar-%s class with color %s on the status row', (tier, color) => {
    render(<EventLog events={logged([{ ...statusEvent, tier }])} />)

    const item = screen.getByRole('listitem')
    expect(item.className).toBe(`hp-bar-${tier}`)
    expect(item.style.color).toBe(normalizedColor(color))
  })

  it('applies pre-wrap to compare and time rows without a class or style on their <li>', () => {
    render(<EventLog events={logged([compareEvent, timeEvent])} />)

    const items = screen.getAllByRole('listitem')
    expect(codeOf(items[0] as HTMLElement).textContent).toBe(
      '장검은(는) 검사는 27레벨, 자객 도둑은 39레벨, 무사 포졸은 42레벨,\n권법가 불제자 도술사는 48레벨부터 사용할 수 있습니다.',
    )
    expect(codeOf(items[1] as HTMLElement).textContent).toBe(
      '현재 시간: 오후 1시.\n실제 시간: 2026-12-20 09:05:03.',
    )
    for (const item of items) {
      expect(codeOf(item)).toHaveStyle({ whiteSpace: 'pre-wrap' })
      expect(item.getAttribute('class')).toBeNull()
      expect(item.getAttribute('style')).toBeNull()
    }
  })

  it('applies pre-wrap to a look room row and keeps its blank line and exit spacing', () => {
    const lookEvent: ServerEvent = {
      type: 'info:result',
      action: 'look',
      kind: 'room',
      view: {
        roomId: 1,
        name: '',
        longDesc: '',
        exits: [],
        occupants: [],
        items: [],
        creatures: [{ instanceId: 'm1', name: '노동자', level: 3 }],
      },
    }
    render(<EventLog events={logged([lookEvent])} />)

    const code = codeOf(screen.getByRole('listitem'))
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code.textContent).toBe('== 이름 없는 곳 ==\n\n[ 출구 : 없음  ]\n노동자')
  })

  it('keeps shop:list pre-wrap and leaves other rows without class, style, or white-space', () => {
    const events: ServerEvent[] = [
      statusEvent,
      { type: 'shop:list', items: [{ name: '단검', price: 30 }] },
      { type: 'debug:echo:result', text: '퐁' },
    ]
    render(<EventLog events={logged(events)} />)

    const items = screen.getAllByRole('listitem')
    expect(codeOf(items[1] as HTMLElement)).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(codeOf(items[2] as HTMLElement).style.whiteSpace).toBe('')
    for (const item of items.slice(1)) {
      expect(item.getAttribute('class')).toBeNull()
      expect(item.getAttribute('style')).toBeNull()
    }
  })
})

// 은행 입금·출금 결과는 두 print 사이의 줄바꿈을 화면에서도 보존한다(bank-command-wiring 스펙 §3.8).
describe('EventLog bank:result rows', () => {
  it('applies pre-wrap to a deposit row and keeps its newline', () => {
    const event: ServerEvent = {
      type: 'bank:result',
      action: 'deposit',
      amount: 100,
      bankGold: 300,
    }
    render(<EventLog events={logged([event])} />)

    const code = screen.getByRole('listitem').querySelector('code')
    expect(code).not.toBeNull()
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code?.textContent).toBe(
      '당신은 100냥을 입금했습니다.\n은행의 잔고가 300냥이 되었습니다.',
    )
  })
})

// 은행 보관함 목록은 머리 줄과 목록 줄 사이의 줄바꿈을 화면에서도 보존한다(bank.c:88·91).
describe('EventLog bank:list rows', () => {
  it('applies pre-wrap to a vault list row and keeps its newline', () => {
    const event: ServerEvent = { type: 'bank:list', hasAccount: true, items: ['칼', '방패'] }
    render(<EventLog events={logged([event])} />)

    const code = screen.getByRole('listitem').querySelector('code')
    expect(code).not.toBeNull()
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code?.textContent).toBe('당신의 이름이 새겨진 보관함입니다.\n보관품의 목록 : 칼, 방패.')
  })
})
