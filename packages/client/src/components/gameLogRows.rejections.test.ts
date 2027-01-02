import type { ErrorCode, ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { SERVER_EVENT_SAMPLES as S } from '../test/serverEventSamples.testutil'
import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { gameLogItems, lastVisibleSeq, newItemCount, type GameLogView } from './gameLogRows'
import { logCategoryOf, type LogTab } from './logCategory'
import { CHAT_STREAM_CHANNELS } from './streamChannel'

// 게임 규칙에 따른 거절 줄이 보이는 탭(quiet-rule-rejections 스펙 §3.3). 서버의 거절과 클라이언트가 만든 거절은
// 모든 탭에 있고, 다른 오류와 거절이 아닌 알림은 전체 탭에만 있다. 게임에 들어가기 전에 받은 거절은 예외로 전체 탭에만
// 있다(entry-rejection-tabs 스펙 §3.2).

const TABS: readonly LogTab[] = ['all', 'combat', 'chat']
const ALL_HIDDEN = new Set(CHAT_STREAM_CHANNELS.map(({ id }) => id))

const errorEvent = (code: ErrorCode): ServerEvent => ({
  type: 'error',
  code,
  message: '안 됩니다.',
})

const EVENTS: readonly LoggedEvent[] = [
  { seq: 0, event: S['combat:attacked'] },
  { seq: 1, event: S['chat:told'] },
  { seq: 2, event: errorEvent('rule_rejected') },
  { seq: 4, event: errorEvent('internal') },
]
const COMMANDS: readonly LoggedCommand[] = [
  { seq: 3, text: '무엇을 버리실려구요?', notice: true, rejection: true },
  { seq: 5, text: '편지 쓰기를 그만두었습니다.', notice: true },
  { seq: 6, text: '동' },
]

const itemsOf = (overrides: Partial<GameLogView> = {}) =>
  gameLogItems(
    EVENTS,
    { tab: 'all', hidden: new Set(), selfCharacterId: 'c1', ...overrides },
    COMMANDS,
  )
const seqsOf = (overrides?: Partial<GameLogView>) => itemsOf(overrides).map(({ seq }) => seq)

describe('gameLogItems 거절', () => {
  it('서버의 거절과 로컬 거절을 세 탭에 한 번씩 번호 순서로 둔다', () => {
    expect(seqsOf()).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(seqsOf({ tab: 'combat' })).toEqual([0, 2, 3])
    expect(seqsOf({ tab: 'chat' })).toEqual([1, 2, 3])
  })

  it.each(TABS)('%s 탭에서 채널을 모두 꺼도 거절은 남는다', (tab) => {
    const seqs = seqsOf({ tab, hidden: ALL_HIDDEN })

    expect(seqs).not.toContain(1)
    expect(seqs.filter((seq) => seq === 2 || seq === 3)).toEqual([2, 3])
  })

  it.each(TABS)('%s 탭에서 새 글로 센다', (tab) => {
    const items = itemsOf({ tab }).filter(({ seq }) => seq <= 3)

    expect(newItemCount(items, 1, 'c1')).toBe(2)
    expect(newItemCount(items, 2, 'c1')).toBe(1)
    expect(lastVisibleSeq(items, 'c1')).toBe(3)
  })

  it.each<ErrorCode>(['internal', 'forbidden', 'unauthorized', 'session_state'])(
    '%s 오류는 전체 탭에만 둔다',
    (code) => {
      const shown = TABS.filter(
        (tab) =>
          gameLogItems([{ seq: 0, event: errorEvent(code) }], {
            tab,
            hidden: new Set(),
            selfCharacterId: 'c1',
          }).length > 0,
      )

      expect(shown).toEqual(['all'])
    },
  )

  it('거절의 분류는 다른 오류와 같은 `알림`이다', () => {
    const { label, tone } = logCategoryOf(errorEvent('rule_rejected'), 'c1')

    expect({ label, tone }).toEqual({ label: '알림', tone: 'notice' })
    expect(itemsOf({ tab: 'combat' }).at(-1)).toEqual({
      kind: 'notice',
      seq: 3,
      text: '무엇을 버리실려구요?',
    })
  })
})

describe('gameLogItems 진입 전에 받은 거절', () => {
  const LOG: readonly LoggedEvent[] = [
    { seq: 0, event: errorEvent('rule_rejected'), beforeEntry: true },
    { seq: 1, event: S['combat:attacked'] },
    { seq: 2, event: errorEvent('rule_rejected') },
    { seq: 3, event: errorEvent('rule_rejected'), beforeEntry: true },
    { seq: 4, event: S['chat:told'] },
  ]
  const itemsIn = (tab: LogTab) =>
    gameLogItems(LOG, { tab, hidden: new Set(), selfCharacterId: 'c1' })

  it('전체 탭에만 받은 순서대로 둔다', () => {
    const seqsIn = (tab: LogTab) => itemsIn(tab).map(({ seq }) => seq)

    expect(seqsIn('all')).toEqual([0, 1, 2, 3, 4])
    expect(seqsIn('combat')).toEqual([1, 2])
    expect(seqsIn('chat')).toEqual([2, 4])
  })

  it('전투와 대화 탭의 새 글로 세지 않고 전체 탭에서는 센다', () => {
    const countIn = (tab: LogTab) => newItemCount(itemsIn(tab), 2, 'c1')

    expect(countIn('all')).toBe(2)
    expect(countIn('combat')).toBe(0)
    expect(countIn('chat')).toBe(1)
  })

  it.each(TABS)('표시가 없는 거절은 함께 있어도 %s 탭에 남는다', (tab) => {
    expect(itemsIn(tab)).toContainEqual({ kind: 'line', seq: 2, event: LOG[2]?.event })
  })
})
