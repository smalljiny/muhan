import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { makeEmptyRoom, makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES as S } from '../test/serverEventSamples.testutil'
import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { gameLogItems, lastVisibleSeq, newItemCount, type GameLogView } from './gameLogRows'
import type { ChatStreamChannel } from './streamChannel'

// 상한에 밀려난 대화를 `대화` 탭에만 잇는 규칙(chat-log-retention 스펙 §3.2). 본인은 c1이다.

const COMBAT = S['combat:attacked']
const said = (
  channel: 'say' | 'broadcast',
  speakerCharacterId: string,
  text: string,
): ServerEvent => ({ type: 'chat:said', channel, speakerCharacterId, speakerName: '가람', text })

const OLDER: readonly LoggedEvent[] = [
  { seq: 2, event: said('broadcast', 'c2', '남의 잡담') },
  { seq: 5, event: said('broadcast', 'c1', '내 잡담') },
  { seq: 7, event: S['chat:told'] },
]
/** 밀려난 대화의 뒤에 남은 로그. 방 띠와 표가 함께 있다. */
const EVENTS: readonly LoggedEvent[] = [
  { seq: 10, event: roomEvent(makeRoom({ roomId: 1 })) },
  { seq: 11, event: { type: 'shop:list', items: [{ name: '단검', price: 30, kind: null }] } },
  { seq: 12, event: said('say', 'c2', '남은 말') },
  { seq: 13, event: COMBAT },
  { seq: 14, event: roomEvent(makeEmptyRoom({ roomId: 2 })) },
  { seq: 15, event: said('broadcast', 'c2', '남은 잡담') },
]
const COMMANDS: readonly LoggedCommand[] = [{ seq: 16, text: '쥐 공격' }]

const view = (overrides: Partial<GameLogView> = {}): GameLogView => ({
  tab: 'chat',
  hidden: new Set<ChatStreamChannel>(),
  selfCharacterId: 'c1',
  ...overrides,
})
const chatSeqs = (hidden: readonly ChatStreamChannel[] = []) =>
  gameLogItems(EVENTS, view({ hidden: new Set(hidden) }), COMMANDS, OLDER).map(({ seq }) => seq)

describe('gameLogItems 밀려난 대화', () => {
  it('`대화` 탭은 밀려난 대화와 남은 대화를 번호 순서로 잇는다', () => {
    const items = gameLogItems(EVENTS, view(), COMMANDS, OLDER)

    expect(items.map(({ kind, seq }) => [kind, seq])).toEqual([
      ['line', 2],
      ['line', 5],
      ['line', 7],
      ['line', 12],
      ['line', 15],
    ])
    expect(items.slice(0, 3)).toEqual(OLDER.map(({ seq, event }) => ({ kind: 'line', seq, event })))
  })

  it.each(['all', 'combat'] as const)('%s 탭의 항목은 밀려난 대화가 없을 때와 같다', (tab) => {
    const items = gameLogItems(EVENTS, view({ tab }), COMMANDS, OLDER)

    expect(items.length).toBeGreaterThan(0)
    expect(items).toEqual(gameLogItems(EVENTS, view({ tab }), COMMANDS))
  })

  it('끈 채널의 밀려난 말은 숨고, 본인이 보낸 말은 남고, 다시 켜면 돌아온다', () => {
    expect(chatSeqs()).toEqual([2, 5, 7, 12, 15])
    expect(chatSeqs(['broadcast'])).toEqual([5, 7, 12])
    expect(chatSeqs(['broadcast', 'tell'])).toEqual([5, 12])
    expect(chatSeqs([])).toEqual([2, 5, 7, 12, 15])
  })

  it('남은 로그에 대화가 없으면 밀려난 마지막 말이 화면의 마지막 줄이다', () => {
    const items = gameLogItems([{ seq: 13, event: COMBAT }], view(), [], OLDER)

    expect(lastVisibleSeq(items, 'c1')).toBe(7)
  })
})

describe('newItemCount와 밀려난 대화', () => {
  const log = [...OLDER, ...EVENTS]
  /** 앞의 dropped건이 밀려난 로그에서 afterSeq 뒤의 새 글을 센다. */
  const countAfter = (afterSeq: number, dropped: number) => {
    const older = log.slice(0, dropped).filter(({ event }) => event.type.startsWith('chat:'))
    return newItemCount(gameLogItems(log.slice(dropped), view(), [], older), afterSeq, 'c1')
  }

  it('떠나기 전에 온 말이 밀려나도 세지 않는다', () => {
    expect(countAfter(7, 0)).toBe(2)
    expect(countAfter(7, 3)).toBe(2)
  })

  it('떠난 뒤에 온 말은 밀려나도 센다', () => {
    expect(countAfter(2, 0)).toBe(4)
    for (const dropped of [1, 2, 3, 6, 9]) expect(countAfter(2, dropped)).toBe(4)
  })
})
