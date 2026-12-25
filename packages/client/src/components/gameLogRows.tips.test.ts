import { describe, expect, it } from 'vitest'

import { SERVER_EVENT_SAMPLES as S } from '../test/serverEventSamples.testutil'
import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { gameLogItems, lastVisibleSeq, newItemCount, type GameLogView } from './gameLogRows'
import { CHAT_STREAM_CHANNELS } from './streamChannel'

// 처음 생긴 일의 안내 줄이 보이는 탭과 자리(web-client-first-time-tips 스펙 §3.2).

const EVENTS: readonly LoggedEvent[] = [
  { seq: 0, event: S['combat:attacked'] },
  { seq: 3, event: S['chat:told'] },
  { seq: 5, event: S['mail:waiting'] },
  { seq: 7, event: S['combat:attacked'] },
]
const COMMANDS: readonly LoggedCommand[] = [
  { seq: 1, text: '싸움', tip: 'fight' },
  { seq: 2, text: '동' },
  { seq: 4, text: '이야기', tip: 'tell' },
  { seq: 6, text: '편지', tip: 'mail' },
  { seq: 8, text: '물건', tip: 'item' },
  { seq: 9, text: '알림', notice: true },
  { seq: 10, text: '수련', tip: 'train' },
]
const ALL_HIDDEN = new Set(CHAT_STREAM_CHANNELS.map(({ id }) => id))

const itemsOf = (overrides: Partial<GameLogView> = {}) =>
  gameLogItems(
    EVENTS,
    { tab: 'all', hidden: new Set(), selfCharacterId: 'c1', ...overrides },
    COMMANDS,
  )
const shapes = (overrides?: Partial<GameLogView>) =>
  itemsOf(overrides).map(({ kind, seq }) => `${seq}:${kind}`)

describe('gameLogItems 안내', () => {
  it('전체 탭에는 명령, 알림과 함께 번호 순서로 끼운다', () => {
    expect(shapes()).toEqual([
      '0:line',
      '1:tip',
      '2:command',
      '3:line',
      '4:tip',
      '5:line',
      '6:tip',
      '7:line',
      '8:tip',
      '9:notice',
      '10:tip',
    ])
    expect(itemsOf()[1]).toEqual({ kind: 'tip', seq: 1, text: '싸움' })
  })

  it('전투 탭과 대화 탭에는 그 탭의 안내만 그 일의 줄 뒤에 끼운다', () => {
    expect(shapes({ tab: 'combat' })).toEqual(['0:line', '1:tip', '7:line'])
    expect(shapes({ tab: 'chat' })).toEqual(['3:line', '4:tip'])
  })

  it('채널 표시로 거르지 않는다', () => {
    expect(shapes({ hidden: ALL_HIDDEN }).filter((shape) => shape.endsWith(':tip'))).toHaveLength(5)
    expect(shapes({ tab: 'chat', hidden: ALL_HIDDEN })).toEqual(['4:tip'])
  })

  it('알림처럼 새 글로 세고, 마지막 줄로 본다', () => {
    // 7 뒤의 안내 둘과 알림 하나다.
    expect(newItemCount(itemsOf(), 7, 'c1')).toBe(3)
    expect(newItemCount(itemsOf({ tab: 'chat' }), 3, 'c1')).toBe(1)
    expect(lastVisibleSeq(itemsOf(), 'c1')).toBe(10)
  })
})
