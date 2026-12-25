import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { SERVER_EVENT_SAMPLES as S, SERVER_EVENT_TYPES } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { nextUnseenTells, titlePrefix, type TellWatch } from './unseenTells'

const TOLD = S['chat:told']
const SAID = S['chat:said']

const AWAY: TellWatch = { watching: false, tab: 'all' }
const WATCHING_ALL: TellWatch = { watching: true, tab: 'all' }
const WATCHING_CHAT: TellWatch = { watching: true, tab: 'chat' }

/** from부터 번호를 매긴 기록. */
function logged(events: readonly ServerEvent[], from = 0): LoggedEvent[] {
  return events.map((event, index) => ({ seq: from + index, event }))
}

describe('nextUnseenTells', () => {
  it('보는 중이 아닐 때 온 이야기의 번호를 온 순서로 더한다', () => {
    const events = logged([SAID, TOLD, SAID, TOLD, TOLD])
    expect(nextUnseenTells([], events, -1, AWAY)).toEqual([1, 3, 4])
    expect(nextUnseenTells([1], events, 2, AWAY)).toEqual([1, 3, 4])
  })

  it('나에게 온 이야기만 센다', () => {
    const counted = SERVER_EVENT_TYPES.filter(
      (type) => nextUnseenTells([], logged([S[type]]), -1, AWAY).length > 0,
    )
    expect(counted).toEqual(['chat:told'])
  })

  it.each([AWAY, { watching: false, tab: 'chat' } as const])(
    '이미 판정한 이야기는 다시 세지 않고, 바뀐 것이 없으면 같은 참조를 돌려준다 (%o)',
    (watch) => {
      const unseen = [3]
      expect(nextUnseenTells(unseen, logged([TOLD, TOLD, SAID, TOLD]), 3, watch)).toBe(unseen)
    },
  )

  it('`전체` 탭에서 보는 중이면 새로 온 것을 더하지 않고, 있던 것은 지킨다', () => {
    const unseen = [0]
    expect(nextUnseenTells(unseen, logged([TOLD, TOLD]), 0, WATCHING_ALL)).toBe(unseen)
  })

  it('`대화` 탭에서 보는 중이면 새로 온 것까지 모두 본 것이 된다', () => {
    expect(nextUnseenTells([0], logged([TOLD, TOLD]), 0, WATCHING_CHAT)).toEqual([])
    const none: readonly number[] = []
    expect(nextUnseenTells(none, logged([TOLD]), -1, WATCHING_CHAT)).toBe(none)
  })

  it('밀려난 대화에도 없는 이야기는 빼고 남은 첫 이야기는 지킨다', () => {
    const events = logged([TOLD, SAID, TOLD], 5)
    expect(nextUnseenTells([3, 4, 5], events, 6, AWAY)).toEqual([5, 7])
    expect(nextUnseenTells([3, 4, 5], events, 7, WATCHING_ALL)).toEqual([5])
  })

  it('로그에서 빠졌어도 밀려난 대화에 있으면 지키고, 거기서도 빠지면 뺀다', () => {
    const events = logged([SAID, TOLD], 9)
    const unseen = [3, 5]
    expect(nextUnseenTells(unseen, events, 10, AWAY, logged([TOLD, SAID, TOLD], 3))).toBe(unseen)
    expect(nextUnseenTells(unseen, events, 10, AWAY, logged([SAID, TOLD], 4))).toEqual([5])
    expect(nextUnseenTells(unseen, events, 10, AWAY, logged([SAID], 6))).toEqual([])
  })

  it('밀려난 대화가 있어도 새로 온 이야기는 로그에서만 더한다', () => {
    const olderChat = logged([TOLD, TOLD], 3)
    expect(nextUnseenTells([3], logged([SAID, TOLD], 9), 9, AWAY, olderChat)).toEqual([3, 10])
    expect(nextUnseenTells([3], logged([TOLD], 9), 8, WATCHING_CHAT, olderChat)).toEqual([])
  })

  it('기록이 비면 안 본 이야기도 없다', () => {
    expect(nextUnseenTells([3], [], 3, AWAY)).toEqual([])
  })
})

describe('titlePrefix', () => {
  it.each([
    [0, ''],
    [1, '(1) '],
    [99, '(99) '],
    [100, '(99+) '],
  ])('%i개면 `%s`', (count, expected) => {
    expect(titlePrefix(count)).toBe(expected)
  })
})
