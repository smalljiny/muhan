import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES, SERVER_EVENT_TYPES } from '../test/serverEventSamples.testutil'
import { makeStats, statsEvent } from '../test/statsFixtures.testutil'
import type { PresenceEvent } from '../transport/presence'
import type { LoggedEvent } from '../transport/wsClient'
import { describeEvent } from './describeEvent'
import { GameLog } from './GameLog'
import styles from './GameLog.module.css'

// 원본 이벤트 배열을 수신 순서대로 seq를 매긴 기록 형태로 감싼다.
function logged(events: readonly ServerEvent[]): LoggedEvent[] {
  return events.map((event, seq) => ({ seq, event }))
}

const gameLog = () => screen.getByRole('log', { name: '기록' })
const typeOf = (row: HTMLElement) => row.getAttribute('data-event-type')
// 대상의 체력 막대와 그 앞의 빈칸은 문장이 아니다. 막대는 GameLog.healthBar.test.tsx가 본다.
function sentenceOf(row: HTMLElement): string | undefined {
  const text = row.querySelector('code')?.textContent
  const bar = row.querySelector('code [role="img"]')?.textContent
  return bar === undefined ? text : text?.replace(` ${bar}`, '')
}

describe('GameLog', () => {
  it('renders received events in reception order', () => {
    const events: ServerEvent[] = [
      { type: 'mail:waiting' },
      { type: 'debug:echo:result', text: '퐁' },
      { type: 'session:farewell' },
    ]

    render(<GameLog events={logged(events)} />)

    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(items.map(typeOf)).toEqual(['mail:waiting', 'debug:echo:result', 'session:farewell'])
    expect(items[1]).toHaveTextContent('퐁')
  })

  it('puts the event type in data-event-type and shows the payload content', () => {
    const events: ServerEvent[] = [{ type: 'debug:echo:result', text: '메아리' }]

    render(<GameLog events={logged(events)} />)

    const item = screen.getByRole('listitem')
    expect(typeOf(item)).toBe('debug:echo:result')
    expect(item).toHaveTextContent('메아리')
  })

  it('renders an empty list when there are no events', () => {
    render(<GameLog events={[]} />)

    expect(gameLog()).toBeInTheDocument()
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })
})

describe('GameLog inventory snapshots', () => {
  it('does not render a row for an entry inventory snapshot', () => {
    const events: ServerEvent[] = [
      { type: 'debug:echo:result', text: '퐁' },
      { type: 'inventory:snapshot', reason: 'entry', items: [] },
      { type: 'session:farewell' },
    ]

    render(<GameLog events={logged(events)} />)

    const items = screen.getAllByRole('listitem')
    expect(items.map(typeOf)).toEqual(['debug:echo:result', 'session:farewell'])
  })

  it('renders a list inventory snapshot row with the inventory sentence', () => {
    const events: ServerEvent[] = [
      {
        type: 'inventory:snapshot',
        reason: 'list',
        items: [{ id: 'o1', name: '단검', equipped: false, slot: null }],
      },
    ]

    render(<GameLog events={logged(events)} />)

    const item = screen.getByRole('listitem')
    expect(item.querySelector('code')?.textContent).toBe('소지품: 단검.')
  })
})

describe('GameLog chat:said speaker element', () => {
  function chatSaid(
    channel: Extract<ServerEvent, { type: 'chat:said' }>['channel'],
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
    render(<GameLog events={logged([chatSaid('say', '가람', '반가워')])} />)

    const item = screen.getByRole('listitem')
    const speaker = within(item).getByTestId('chat-speaker')
    expect(speaker.tagName).toBe('STRONG')
    expect(speaker).toHaveTextContent(/^가람$/)
    expect(item).toHaveTextContent(/^말 가람: 반가워$/)
  })

  it('isolates the speaker name direction with a bdi element', () => {
    render(<GameLog events={logged([chatSaid('say', '가\u202E람', '반가워')])} />)

    const speaker = within(screen.getByRole('listitem')).getByTestId('chat-speaker')
    expect(speaker.parentElement?.tagName).toBe('BDI')
  })

  it('keeps a spoofed speaker prefix in the body outside the speaker element', () => {
    render(<GameLog events={logged([chatSaid('say', '가람', '안녕 [말] 나래: 돈 좀 줘')])} />)

    const item = screen.getByRole('listitem')
    const speakers = within(item).getAllByTestId('chat-speaker')
    expect(speakers).toHaveLength(1)
    expect(speakers[0]).toHaveTextContent(/^가람$/)
    expect(speakers[0]).not.toHaveTextContent('나래')
    expect(item).toHaveTextContent(/^말 가람: 안녕 \[말\] 나래: 돈 좀 줘$/)
  })

  it('본문이 `[말] 나래: 안녕`이어도 화자 요소는 실제 화자다', () => {
    render(<GameLog events={logged([chatSaid('say', '가람', '[말] 나래: 안녕')])} />)

    const item = screen.getByRole('listitem')
    expect(within(item).getByTestId('chat-speaker')).toHaveTextContent(/^가람$/)
    expect(sentenceOf(item)).toBe('가람: [말] 나래: 안녕')
  })

  it.each([
    ['say', '말'],
    ['yell', '외침'],
    ['pose', '표현'],
    ['broadcast', '잡담'],
    ['cheer', '환호'],
  ] as const)('%s 줄의 분류 이름은 %s이고 문장은 되풀이하지 않는다', (channel, label) => {
    render(<GameLog events={logged([chatSaid(channel, '가람', '안녕')])} />)

    const item = screen.getByRole('listitem')
    expect(item.firstElementChild?.textContent).toBe(label)
    expect(sentenceOf(item)).toBe('가람: 안녕')
  })

  it('renders 누군가 in the speaker element for a transparent speaker', () => {
    render(<GameLog events={logged([chatSaid('say', null, '쉿')])} />)

    const item = screen.getByRole('listitem')
    expect(within(item).getByTestId('chat-speaker')).toHaveTextContent(/^누군가$/)
    expect(item).toHaveTextContent(/^말 누군가: 쉿$/)
  })

  it('uses the Korean channel label for non-say channels', () => {
    render(<GameLog events={logged([chatSaid('yell', '가람', '어이')])} />)

    const item = screen.getByRole('listitem')
    expect(item).toHaveTextContent(/^외침 가람: 어이$/)
    expect(within(item).getByTestId('chat-speaker')).toHaveTextContent(/^가람$/)
  })

  it('renders tell and yell-echo results as plain sentence rows', () => {
    render(
      <GameLog
        events={logged([
          { type: 'chat:told', speakerName: '철수', text: '안녕' },
          { type: 'chat:yellEchoed', text: '도와줘' },
        ])}
      />,
    )

    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('철수가 당신에게 "안녕"라고 이야기합니다.')
    expect(items[1]).toHaveTextContent('누군가가 "도와줘!"라고 외쳤습니다.')
    expect(screen.queryByTestId('chat-speaker')).toBeNull()
  })
})

const ATTACKED = { ...SERVER_EVENT_SAMPLES['combat:attacked'], targetInstanceId: 'm-42' }

function aggro(targetCharacterId = 'c9'): ServerEvent {
  return {
    type: 'combat:aggro',
    creature: { instanceId: 'm1', name: '몬스터' },
    target: { characterId: targetCharacterId, name: '개발전사' },
  }
}

describe('GameLog rendering', () => {
  it('is a log region named 기록', () => {
    render(<GameLog events={[]} />)

    expect(within(gameLog()).getByRole('list')).toBeInTheDocument()
    expect(within(gameLog()).queryAllByRole('listitem')).toHaveLength(0)
  })

  it('키보드로 스크롤할 수 있게 초점을 받는다', () => {
    render(<GameLog events={[]} />)

    expect(gameLog()).toHaveAttribute('tabindex', '0')
  })

  it('renders received rows in order as describeEvent strings', () => {
    const events: ServerEvent[] = [aggro(), { type: 'debug:echo:result', text: '퐁' }, ATTACKED]

    render(<GameLog events={logged(events)} />)

    const items = within(gameLog()).getAllByRole('listitem')
    expect(items.map(sentenceOf)).toEqual(events.map((event) => describeEvent(event)))
  })

  it('passes selfCharacterId to describeEvent', () => {
    const event = aggro('c1')

    render(<GameLog events={logged([event])} selfCharacterId="c1" />)

    const sentence = sentenceOf(within(gameLog()).getByRole('listitem'))
    expect(sentence).toBe(describeEvent(event, 'c1'))
    expect(sentence).not.toBe(describeEvent(event, null))
  })

  it('does not render a row for an event whose description is null', () => {
    render(<GameLog events={logged([aggro(), statsEvent(makeStats())])} />)

    expect(within(gameLog()).getAllByRole('listitem')).toHaveLength(1)
  })

  it('puts data-target-instance-id only on combat:attacked rows', () => {
    render(<GameLog events={logged([aggro(), ATTACKED])} />)

    const [aggroRow, attackedRow] = within(gameLog()).getAllByRole('listitem')
    expect(attackedRow).toHaveAttribute('data-target-instance-id', 'm-42')
    expect(aggroRow).not.toHaveAttribute('data-target-instance-id')
  })
})

describe('GameLog 분류 이름과 문장', () => {
  // 방은 띠, 품목과 글, 편지, 그룹원 목록은 표라서 분류 이름이 없다.
  const TABLE_TYPES = [
    'shop:list',
    'board:article',
    'mail:letters',
    'character:options',
    'group:members',
  ] as const
  const LINE_TYPES = SERVER_EVENT_TYPES.filter(
    (type) => type !== 'world:room' && !TABLE_TYPES.some((table) => table === type),
  )

  it.each<[string, ServerEvent, string]>([
    ['처치', { ...ATTACKED, died: true }, 'kill'],
    ['피격', aggro('c1'), 'hurt'],
    ['공격', ATTACKED, 'attack'],
    ['이야기', SERVER_EVENT_SAMPLES['chat:told'], 'tell'],
    ['물건', SERVER_EVENT_SAMPLES['item:got'], 'item'],
    ['이동', SERVER_EVENT_SAMPLES['world:presence'], 'move'],
    ['이동', SERVER_EVENT_SAMPLES['world:wandered'], 'move'],
    ['알림', SERVER_EVENT_SAMPLES['mail:waiting'], 'notice'],
  ])('%s 줄은 분류 이름과 문장을 따로 그리고 분류의 색 클래스를 쓴다', (label, event, tone) => {
    render(<GameLog events={logged([event])} selfCharacterId="c1" />)

    const row = screen.getByRole('listitem')
    expect(row.children).toHaveLength(2)
    expect(row.firstElementChild).toHaveTextContent(new RegExp(`^${label}$`))
    expect(sentenceOf(row)).toBe(describeEvent(event, 'c1'))
    expect(row).toHaveClass(styles[tone] ?? '')
    expect(row.getAttribute('style')).toBeNull()
  })

  it('처치와 치명타 줄의 문장만 굵다', () => {
    const events = [ATTACKED, { ...ATTACKED, critical: true }, { ...ATTACKED, died: true }]
    render(<GameLog events={logged(events)} />)

    const strong = styles['strong'] ?? ''
    const sentences = screen.getAllByRole('listitem').map((row) => row.lastElementChild)
    expect(sentences.map((el) => el?.classList.contains(strong))).toEqual([false, true, true])
  })

  it.each(LINE_TYPES)('%s 표본은 JSON이나 타입 이름을 보이지 않는다', (type) => {
    const event = SERVER_EVENT_SAMPLES[type]
    render(<GameLog events={logged([event])} selfCharacterId="c1" />)

    const expected = describeEvent(event, 'c1')
    const items = screen.queryAllByRole('listitem')
    expect(items.map(sentenceOf)).toEqual(expected === null ? [] : [expected])
    for (const item of items) {
      expect(sentenceOf(item)).not.toMatch(/^\{/)
      expect(item.firstElementChild?.textContent).not.toBe('')
      expect(item).not.toHaveTextContent(type === 'error' ? /\berror\b/ : type)
    }
  })

  it.each(TABLE_TYPES)('%s 표본은 표이고 JSON이나 타입 이름을 보이지 않는다', (type) => {
    render(<GameLog events={logged([SERVER_EVENT_SAMPLES[type]])} selfCharacterId="c1" />)

    const table = within(gameLog()).getByRole('region')
    expect(table.closest('li')).toHaveAttribute('data-event-type', type)
    expect(table.textContent).not.toMatch(/[{}]/)
    expect(gameLog()).not.toHaveTextContent(type)
  })
})

// 입퇴장 문장은 방 패널이 아니라 로그의 이동 줄이다.
describe('GameLog 입퇴장', () => {
  function presence(change: PresenceEvent['change'], name = '개발전사'): PresenceEvent {
    return {
      type: 'world:presence',
      roomId: 1,
      subject: { kind: 'player', characterId: 'c2', name },
      change,
    }
  }
  const IN = presence({ change: 'moved-in', announce: true })
  const OUT = presence({ change: 'moved-out', direction: '북', announce: true, fled: false })
  const sentences = () => screen.queryAllByRole('listitem').map(sentenceOf)

  it('renders presence sentences in order', () => {
    render(<GameLog events={logged([IN, OUT])} />)

    expect(sentences()).toEqual(['개발전사님이 도착하였습니다.', '개발전사님이 북쪽으로 갔습니다.'])
  })

  it('renders repeated identical sentences as separate rows', () => {
    render(<GameLog events={logged([IN, IN])} />)

    expect(sentences()).toEqual(['개발전사님이 도착하였습니다.', '개발전사님이 도착하였습니다.'])
  })

  it('renders a sentence with a markup name as text only', () => {
    const event = presence({ change: 'entered', announce: true }, '<b>x</b>')
    const { container } = render(<GameLog events={logged([event])} />)

    expect(container.querySelector('b')).toBeNull()
    expect(sentences()).toEqual(['<b>x</b>님이 도착하였습니다.'])
  })

  it('draws no row for unannounced changes', () => {
    render(
      <GameLog
        events={logged([
          presence({ change: 'moved-in', announce: false }),
          presence({ change: 'moved-out', direction: '북', announce: false, fled: true }),
          presence({ change: 'entered', announce: false }),
          presence({ change: 'exited', announce: false }),
          presence({ change: 'concealed', announce: false }),
          presence({ change: 'revealed', announce: false }),
        ])}
      />,
    )

    expect(sentences()).toEqual([])
  })

  it('같은 방 갱신이 와도 문장이 남는다', () => {
    const plaza = roomEvent(makeRoom())
    render(<GameLog events={logged([plaza, IN, { ...plaza, refresh: true }])} />)

    const items = screen.getAllByRole('listitem')
    expect(items.map(typeOf)).toEqual(['world:room', 'world:presence'])
  })

  it('가려진 방에서도 문장을 그린다', () => {
    const dark = roomEvent(makeRoom({ name: '', obscured: 'dark' }))
    render(<GameLog events={logged([dark, IN])} />)

    expect(sentences()).toEqual(['너무 어두워서 볼 수가 없습니다.', '개발전사님이 도착하였습니다.'])
  })
})
