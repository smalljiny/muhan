import { render, screen, within } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'
import { peopleTable } from './peopleTable'

// 그룹원 목록은 표로 그리고(group-family-log-tables 스펙 §3.2), 대장을 바꾼 두 줄은 줄바꿈을 보존한다
// (follow-group-commands 스펙 §3.9). 표의 글은 peopleTable.test.ts가 본다.

// 표의 내용은 그릴 때마다 한 번 만든다. 부른 횟수로 다시 그렸는지 본다.
vi.mock('./peopleTable', { spy: true })

const MEMBERS: ServerEvent = {
  type: 'group:members',
  leader: { name: '철수', invisible: false, hp: 1234, mp: 50 },
  members: [
    { name: '영희', invisible: true, hp: 7, mp: 0 },
    { name: null, invisible: true, hp: 8, mp: 1 },
  ],
}

function logged(events: readonly ServerEvent[]): LoggedEvent[] {
  return events.map((event, seq) => ({ seq, event }))
}

const table = () => screen.getByRole('region', { name: '그룹' })

function renderCode(event: ServerEvent): HTMLElement | null {
  render(<GameLog events={[{ seq: 0, event }]} />)
  return screen.getByRole('listitem').querySelector('code')
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('GameLog 그룹원의 표', () => {
  it('이름 있는 구역에 사람마다 한 줄을 그린다', () => {
    render(<GameLog events={logged([MEMBERS])} />)

    const region = table()
    expect(within(region).getByRole('heading', { level: 3 }).textContent).toBe('그룹')
    expect(within(region).getByText('3명')).toBeInTheDocument()
    expect(region.closest('li')).toHaveAttribute('data-event-type', 'group:members')
    expect(screen.getByRole('log').querySelector('code')).toBeNull()

    const list = within(region).getByRole('list')
    expect(list).toHaveAttribute('role', 'list')
    const rows = within(list).getAllByRole('listitem')
    expect(rows.map((row) => [...row.children].map(({ textContent }) => textContent))).toEqual([
      ['철수님', '대장', '체력 1,234', '도력 50'],
      ['영희(*)님', '', '체력 7', '도력 0'],
      ['누군가', '', '체력 8', '도력 1'],
    ])
    // 글로 읽을 때 칸이 붙지 않는다.
    expect(rows[0]?.textContent).toBe('철수님 대장 체력 1,234 도력 50')
  })

  it('이름을 글자로만 그린다', () => {
    const leader = { name: '<b>철수</b>', invisible: false, hp: 1, mp: 1 }
    render(<GameLog events={logged([{ type: 'group:members', leader, members: [] }])} />)

    expect(within(table()).getByText('<b>철수</b>님').childElementCount).toBe(0)
    expect(table().querySelector('b')).toBeNull()
  })

  it('누르거나 초점을 받는 것이 없다', () => {
    render(<GameLog events={logged([MEMBERS])} />)

    expect(within(table()).queryAllByRole('button')).toEqual([])
    expect(table().querySelector('button, a, input, [tabindex]')).toBeNull()
  })

  it('방을 옮기거나 새 표가 와도 다시 그리거나 흐리게 하지 않는다', () => {
    const events = logged([roomEvent(makeRoom({ roomId: 1 })), MEMBERS])
    const { rerender } = render(<GameLog events={events} />)
    const region = table()
    const before = region.outerHTML

    const moved: LoggedEvent[] = [...events, { seq: 2, event: roomEvent(makeRoom({ roomId: 2 })) }]
    rerender(<GameLog events={moved} />)

    expect(table()).toBe(region)
    expect(region.outerHTML).toBe(before)
    expect(region.querySelector('[aria-disabled], [class*="faded"]')).toBeNull()
    expect(peopleTable).toHaveBeenCalledTimes(1)

    rerender(<GameLog events={[...moved, { seq: 3, event: MEMBERS }]} />)

    expect(screen.getAllByRole('region', { name: '그룹' })[0]).toBe(region)
    expect(region.outerHTML).toBe(before)
    expect(peopleTable).toHaveBeenCalledTimes(2)
  })
})

describe('GameLog group rows', () => {
  it('shows leaving the old leader and following the new one on two lines', () => {
    const code = renderCode({ type: 'group:followed', previousLeader: '영희', leader: '철수' })

    expect(code?.style.whiteSpace).toBe('pre-wrap')
    expect(code?.textContent?.split('\n')).toHaveLength(2)
  })

  it('does not preserve whitespace for group talk', () => {
    const code = renderCode({
      type: 'group:said',
      speakerCharacterId: 'c1',
      speakerName: '철수',
      text: '안녕',
    })

    expect(code).not.toBeNull()
    expect(code?.getAttribute('style')).toBeNull()
  })
})
