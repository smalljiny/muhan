import { describe, expect, it } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared/protocol'

import { isCombatLogEvent } from './combatLogFilter'
import { describeEvent } from './describeEvent'
import { describeHouseEvent } from './describeHouseEvent'
import { logCategoryOf } from './logCategory'
import { streamChannelOf } from './streamChannel'

/** 초대 명단의 로그 문구와 분류(private-house-invite 스펙 §3.4, command12.c:363-424). */

type InviteChange = Extract<ServerEvent, { type: 'house:inviteChanged' }>['change']

const list = (names: string[]): ServerEvent => ({ type: 'house:inviteList', names })
const changed = (change: InviteChange): ServerEvent => ({
  type: 'house:inviteChanged',
  name: '가람',
  change,
})

const CHANGES: Record<InviteChange, string> = {
  first: '초대 대상에 추가했습니다.',
  added: '초대 대상에 추가하였습니다.',
  removed: '초대 대상에서 삭제하였습니다.',
}

const CHANGE_CASES = Object.entries(CHANGES) as [InviteChange, string][]

describe('describeHouseEvent', () => {
  it('명단은 제목 줄 다음에 한 줄에 한 명씩 넣은 순서로 적는다', () => {
    const event = list(['나래', 'arin', '가람'])
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(describeHouseEvent(event)?.split('\n')).toEqual([
      '당신이 초대한 사람들 : ',
      '나래',
      'arin',
      '가람',
    ])
    expect(describeEvent(event)).toBe(describeHouseEvent(event))
  })

  it.each(CHANGE_CASES)('%s 문구는 원문이고 이름을 넣지 않는다', (change, expected) => {
    const event = changed(change)
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(describeHouseEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
    expect(describeEvent(event)).not.toContain('가람')
  })

  it('다른 이벤트는 undefined다', () => {
    expect(describeHouseEvent({ type: 'mail:sent' })).toBeUndefined()
  })
})

describe('초대 이벤트의 분류', () => {
  // 스펙의 `안내`는 notice 분류이고 화면 표지는 `알림`이다.
  it.each([list(['가람']), changed('added')])('$type은 안내이고 전투 탭에서 빠진다', (event) => {
    expect(logCategoryOf(event, null)).toEqual({ label: '알림', tab: 'all', tone: 'notice' })
    expect(isCombatLogEvent(event)).toBe(false)
    expect(streamChannelOf(event)).toBe('game')
  })
})
