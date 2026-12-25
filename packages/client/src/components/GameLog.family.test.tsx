import { render, screen, within } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'
import { peopleTable } from './peopleTable'

// 줄이 있는 패거리 목록은 표로 그린다(group-family-log-tables 스펙 §3.2). 표의 글은 peopleTable.test.ts가 본다.

// 표의 내용은 그릴 때마다 한 번 만든다. 부른 횟수로 다시 그렸는지 본다.
vi.mock('./peopleTable', { spy: true })

const FAMILIES = [
  { name: '낭인', boss: '철수', bossOnline: true },
  { name: '<b>사악파</b>', boss: null, bossOnline: false },
]
const JOIN: ServerEvent = { type: 'family:composing', step: 'join', families: FAMILIES }

const TABLES: readonly [title: string, note: string, rows: string[][], event: ServerEvent][] = [
  [
    '당신은 [낭인] 패거리에 소속되어 있습니다.',
    '이용중 2명',
    [
      ['철수', ''],
      ['영희', '신청중'],
    ],
    {
      type: 'family:listing',
      view: {
        kind: 'online',
        family: '낭인',
        status: 'member',
        people: [
          { name: '철수', applicant: false },
          { name: '영희', applicant: true },
        ],
      },
    },
  ],
  [
    '당신은 [낭인] 패거리에 가입되어 있습니다.',
    '1명',
    [['철수', '불제자']],
    {
      type: 'family:listing',
      view: { kind: 'roster', family: '낭인', members: [{ name: '철수', class: 3 }] },
    },
  ],
  [
    '모든 패거리',
    '1개',
    [['낭인', '두목 철수']],
    { type: 'family:listing', view: { kind: 'all', families: [{ name: '낭인', boss: '철수' }] } },
  ],
  [
    '가입할 수 있는 패거리',
    '2개',
    [
      ['낭인', '두목 철수'],
      ['<b>사악파</b>', '*해체*'],
    ],
    JOIN,
  ],
]

function logged(events: readonly ServerEvent[]): LoggedEvent[] {
  return events.map((event, seq) => ({ seq, event }))
}

const joinTable = () => screen.getByRole('region', { name: '가입할 수 있는 패거리' })

afterEach(() => {
  vi.clearAllMocks()
})

describe('GameLog 패거리의 표', () => {
  it.each(TABLES)('%s: 표 하나로만 그리고 누를 것이 없다', (title, note, expected, event) => {
    render(<GameLog events={logged([event])} />)

    const region = screen.getByRole('region', { name: title })
    expect(within(region).getByText(note)).toBeInTheDocument()
    expect(region.closest('li')).toHaveAttribute('data-event-type', event.type)
    expect(screen.getByRole('log').querySelector('code, b')).toBeNull()
    const rows = within(within(region).getByRole('list')).getAllByRole('listitem')
    expect(rows.map((row) => [...row.children].map(({ textContent }) => textContent))).toEqual(
      expected,
    )
    expect(region.querySelector('button, a, input, [tabindex]')).toBeNull()
  })

  it('가입의 질문 두 줄은 목록 아래에 순서대로 있다', () => {
    render(<GameLog events={logged([JOIN])} />)

    const questions = [...joinTable().querySelectorAll('p')]
    expect(questions.map(({ textContent }) => textContent?.trim())).toEqual([
      '당신은 어떤 패거리에 가입을 원하십니까?',
      '패거리의 이름을 입력해 주십시요.',
    ])
    const list = within(joinTable()).getByRole('list')
    for (const question of questions) {
      expect(list.compareDocumentPosition(question)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    }
  })

  it('질문이 없는 표에는 목록 아래에 아무것도 없다', () => {
    const [, , , roster] = TABLES[1]!
    render(<GameLog events={logged([roster])} />)

    expect(within(screen.getByRole('region')).getByRole('list').nextElementSibling).toBeNull()
  })

  it('방을 옮겨도 다시 그리거나 흐리게 하지 않는다', () => {
    const events = logged([roomEvent(makeRoom({ roomId: 1 })), JOIN])
    const { rerender } = render(<GameLog events={events} />)
    const before = joinTable().outerHTML

    rerender(
      <GameLog events={[...events, { seq: 2, event: roomEvent(makeRoom({ roomId: 2 })) }]} />,
    )

    expect(joinTable().outerHTML).toBe(before)
    expect(peopleTable).toHaveBeenCalledTimes(1)
  })
})

// 글로 남는 패거리 이벤트의 줄바꿈과 칸 맞춤 공백을 pre-wrap으로 보존한다(family-guild-membership 스펙 §3.7).
it.each<ServerEvent>([
  { type: 'family:composing', step: 'leave' },
  { type: 'family:composing', step: 'join', families: [] },
  { type: 'family:result', result: { kind: 'applied', family: '낭인' } },
  { type: 'family:notice', notice: { kind: 'joinApproved', gold: 1 } },
  { type: 'family:listing', view: { kind: 'all', families: [] } },
  { type: 'family:newsShown', lines: ['  앞 공백', '', '끝'] },
])('$type 행은 공백을 보존한다', (event) => {
  render(<GameLog events={[{ seq: 0, event }]} />)
  const code = screen.getByRole('listitem').querySelector('code')
  expect(code?.style.whiteSpace).toBe('pre-wrap')
  expect(screen.queryByRole('region')).toBeNull()
})
