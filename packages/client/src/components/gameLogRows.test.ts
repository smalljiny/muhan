import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { makeEmptyRoom, makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES, SERVER_EVENT_TYPES } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { gameLogItems, lastVisibleSeq, type GameLogView } from './gameLogRows'
import type { ChatStreamChannel } from './streamChannel'

const S = SERVER_EVENT_SAMPLES
const PLAZA = roomEvent(makeRoom({ roomId: 1 }))
const PLAZA_REFRESHED = roomEvent(makeRoom({ roomId: 1, creatures: [] }))
const ALLEY = roomEvent(makeEmptyRoom({ roomId: 2 }))
const PLAZA_DARK = roomEvent(makeRoom({ roomId: 1, name: '', obscured: 'dark' }))
const ALLEY_DARK = roomEvent(makeRoom({ roomId: 2, name: '', obscured: 'dark' }))
const NOTICE = S['mail:waiting']

function logged(events: readonly ServerEvent[], from = 0): LoggedEvent[] {
  return events.map((event, index) => ({ seq: from + index, event }))
}

const view = (overrides: Partial<GameLogView> = {}): GameLogView => ({
  tab: 'all',
  hidden: new Set<ChatStreamChannel>(),
  selfCharacterId: 'c1',
  ...overrides,
})

// 항목을 `<seq>:<모양>`으로 줄여 비교한다.
function shapes(events: readonly LoggedEvent[], overrides: Partial<GameLogView> = {}): string[] {
  return gameLogItems(events, view(overrides)).map((item) => {
    if (item.kind === 'line') return `${item.seq}:줄`
    return `${item.seq}:${item.current ? '지금 띠' : '지난 띠'}`
  })
}

describe('gameLogItems 방 띠', () => {
  it('처음 받은 방은 지금 띠다', () => {
    expect(shapes(logged([PLAZA]))).toEqual(['0:지금 띠'])
  })

  it('방 번호가 바뀌면 띠를 더하고 마지막 띠만 지금 방이다', () => {
    expect(shapes(logged([PLAZA, NOTICE, ALLEY, PLAZA]))).toEqual([
      '0:지난 띠',
      '1:줄',
      '2:지난 띠',
      '3:지금 띠',
    ])
  })

  it('같은 방의 갱신은 사이에 다른 줄이 있어도 그리지 않는다', () => {
    expect(shapes(logged([PLAZA, NOTICE, PLAZA_REFRESHED, PLAZA_REFRESHED]))).toEqual([
      '0:지금 띠',
      '1:줄',
    ])
  })

  it('가려진 방은 방 번호가 같아도 늘 줄이다', () => {
    expect(shapes(logged([PLAZA, PLAZA_DARK, PLAZA_DARK]))).toEqual(['0:지금 띠', '1:줄', '2:줄'])
  })

  it('가려졌던 방이 보이면 번호가 같아도 띠를 그린다', () => {
    expect(shapes(logged([PLAZA_DARK, PLAZA, PLAZA_REFRESHED]))).toEqual(['0:줄', '1:지금 띠'])
    expect(shapes(logged([PLAZA, PLAZA_DARK, PLAZA]))).toEqual(['0:지난 띠', '1:줄', '2:지금 띠'])
  })

  it('가려진 다른 방으로 옮기면 지금 띠가 없다', () => {
    expect(shapes(logged([PLAZA, ALLEY_DARK]))).toEqual(['0:지난 띠', '1:줄'])
  })

  it('버퍼 앞이 잘려도 받을 때 적은 앞의 방으로 판정한다', () => {
    const after = (event: ServerEvent, roomId: number, obscured?: 'dark'): LoggedEvent[] => [
      { seq: 200, event: NOTICE },
      { seq: 201, event, previousRoom: { roomId, obscured } },
    ]
    expect(shapes(after(PLAZA_REFRESHED, 1))).toEqual(['200:줄'])
    expect(shapes(after(ALLEY, 1))).toEqual(['200:줄', '201:지금 띠'])
    expect(shapes(after(PLAZA, 1, 'dark'))).toEqual(['200:줄', '201:지금 띠'])
  })

  it('입력 배열을 바꾸지 않는다', () => {
    const events = logged([PLAZA, NOTICE, ALLEY])
    const before = [...events]
    gameLogItems(events, view())
    expect(events).toEqual(before)
  })
})

describe('gameLogItems 탭과 채널', () => {
  const TELL = S['chat:told']
  const events = logged([PLAZA, S['combat:attacked'], TELL, NOTICE, S['item:got'], ALLEY])

  it.each<[GameLogView['tab'], string[]]>([
    ['all', ['0:지난 띠', '1:줄', '2:줄', '3:줄', '4:줄', '5:지금 띠']],
    ['combat', ['1:줄']],
    ['chat', ['2:줄']],
  ])('%s 탭', (tab, expected) => {
    expect(shapes(events, { tab })).toEqual(expected)
  })

  it('끈 채널은 전체와 대화 탭에서 빠지고 전투 탭은 그대로다', () => {
    const hidden = new Set<ChatStreamChannel>(['tell'])
    expect(shapes(events, { hidden })).toEqual(['0:지난 띠', '1:줄', '3:줄', '4:줄', '5:지금 띠'])
    expect(shapes(events, { hidden, tab: 'chat' })).toEqual([])
    expect(shapes(events, { hidden, tab: 'combat' })).toEqual(['1:줄'])
  })

  it('끈 채널이어도 본인이 보낸 줄은 전체와 대화 탭에 남는다', () => {
    const hidden = new Set<ChatStreamChannel>(['tell'])
    const own = logged([TELL, S['chat:tellSent']])
    expect(shapes(own, { hidden })).toEqual(['1:줄'])
    expect(shapes(own, { hidden, tab: 'chat' })).toEqual(['1:줄'])
  })

  it('가려진 방 줄은 전체 탭에만 있다', () => {
    const dark = logged([PLAZA_DARK])
    expect(shapes(dark)).toEqual(['0:줄'])
    expect(shapes(dark, { tab: 'combat' })).toEqual([])
    expect(shapes(dark, { tab: 'chat' })).toEqual([])
  })

  it('방이 아닌 모든 타입은 전체 탭에서 한 줄이다', () => {
    const others = SERVER_EVENT_TYPES.filter((type) => type !== 'world:room')
    const all = logged(others.map((type) => S[type]))
    expect(shapes(all)).toEqual(all.map(({ seq }) => `${seq}:줄`))
  })
})

describe('lastVisibleSeq', () => {
  const STATS = S['character:stats']
  const lastSeq = (events: readonly ServerEvent[]) =>
    lastVisibleSeq(gameLogItems(logged(events), view()), 'c1')

  it('문장이 없는 뒤쪽 줄을 건너뛴다', () => {
    expect(lastSeq([NOTICE, NOTICE, STATS, STATS])).toBe(1)
    expect(lastSeq([NOTICE, STATS, NOTICE])).toBe(2)
  })

  it('방 띠는 늘 그리는 항목이다', () => {
    expect(lastSeq([NOTICE, PLAZA, STATS])).toBe(1)
  })

  it('그리는 항목이 없으면 null이다', () => {
    expect(lastSeq([])).toBeNull()
    expect(lastSeq([STATS, STATS])).toBeNull()
  })
})
