import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'
import { CHAT_TEXT_MAX, chatNoticeEventSchema } from './index.js'

/**
 * 전 서버 공지 chat:notice(social-actions-and-world-notices 스펙 §3.2·D10·D19).
 * 바깥은 `{ type: 'chat:notice', notice }` 한 variant이고, 공지 종류는 notice 안의 kind 판별 union이다.
 */

function notice(n: unknown) {
  return { type: 'chat:notice', notice: n }
}

describe('chat:notice — 다섯 kind 통과', () => {
  it.each([
    ['arrived', { kind: 'arrived', name: '철수', characterClass: 4 }],
    ['arrived(직업 0)', { kind: 'arrived', name: '철수', characterClass: 0 }],
    ['arrived(직업 12)', { kind: 'arrived', name: '철수', characterClass: 12 }],
    ['departed', { kind: 'departed', name: '철수' }],
    ['died(처치자 null)', { kind: 'died', name: '철수', killer: null }],
    [
      'died(몬스터 처치자)',
      { kind: 'died', name: '철수', killer: { kind: 'creature', name: '고블린' } },
    ],
    [
      'died(가려진 플레이어 처치자)',
      { kind: 'died', name: '철수', killer: { kind: 'player', name: null } },
    ],
    [
      'died(플레이어 처치자)',
      { kind: 'died', name: '철수', killer: { kind: 'player', name: '영희' } },
    ],
    ['levelUp', { kind: 'levelUp', name: '철수', level: 12, levelsGained: 1 }],
    ['levelUp(여러 단계)', { kind: 'levelUp', name: '철수', level: 12, levelsGained: 3 }],
    ['prestige', { kind: 'prestige', name: '철수' }],
  ])('%s', (_label, n) => {
    expect(chatNoticeEventSchema.safeParse(notice(n)).success).toBe(true)
    expect(serverEventSchema.safeParse(notice(n)).success).toBe(true)
  })
})

describe('chat:notice — 거부', () => {
  it.each([
    ['levelsGained 0', { kind: 'levelUp', name: '철수', level: 12, levelsGained: 0 }],
    ['level 0', { kind: 'levelUp', name: '철수', level: 0, levelsGained: 1 }],
    ['정수가 아닌 level', { kind: 'levelUp', name: '철수', level: 1.5, levelsGained: 1 }],
    ['characterClass 13', { kind: 'arrived', name: '철수', characterClass: 13 }],
    ['characterClass -1', { kind: 'arrived', name: '철수', characterClass: -1 }],
    ['모르는 kind', { kind: 'familyJoined', name: '철수' }],
    [
      '몬스터 처치자 이름 null',
      { kind: 'died', name: '철수', killer: { kind: 'creature', name: null } },
    ],
    [
      '몬스터 처치자 이름 금지 문자',
      { kind: 'died', name: '철수', killer: { kind: 'creature', name: '고블\u0000린' } },
    ],
    ['died에 killer 없음', { kind: 'died', name: '철수' }],
    ['이름 금지 문자(ZWJ)', { kind: 'departed', name: '철\u200d수' }],
    ['이름 금지 문자(제어문자)', { kind: 'prestige', name: '철\u0007수' }],
    [
      '플레이어 처치자 이름 금지 문자',
      { kind: 'died', name: '철수', killer: { kind: 'player', name: '영\u200d희' } },
    ],
    ['빈 이름', { kind: 'departed', name: '' }],
    ['모르는 필드', { kind: 'prestige', name: '철수', extra: 1 }],
  ])('%s', (_label, n) => {
    expect(serverEventSchema.safeParse(notice(n)).success).toBe(false)
  })

  it('바깥 이벤트의 모르는 필드는 거부한다', () => {
    const event = { ...notice({ kind: 'prestige', name: '철수' }), extra: 1 }
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })

  it('notice가 없으면 거부한다', () => {
    expect(serverEventSchema.safeParse({ type: 'chat:notice' }).success).toBe(false)
  })
})

describe('chat:notice — 운영자 공지(announcement)', () => {
  const announcement = (text: unknown, over: object = {}) =>
    notice({ kind: 'announcement', text, ...over })

  it.each([
    ['1자', '가'],
    ['상한 길이', '가'.repeat(CHAT_TEXT_MAX)],
  ])('%s 본문을 그대로 받는다', (_label, text) => {
    expect(chatNoticeEventSchema.parse(announcement(text))).toEqual(announcement(text))
    expect(serverEventSchema.safeParse(announcement(text)).success).toBe(true)
  })

  it.each([
    ['빈 본문', announcement('')],
    ['상한보다 한 자 긴 본문', announcement('가'.repeat(CHAT_TEXT_MAX + 1))],
    ['금지 문자(제어문자)', announcement('점검\u0007합니다')],
    ['금지 문자(줄바꿈)', announcement('점검\n합니다')],
    ['금지 문자(양방향 서식)', announcement('점검\u202e합니다')],
    ['본문 없음', notice({ kind: 'announcement' })],
    ['보낸 사람 이름', announcement('점검합니다', { name: '철수' })],
  ])('거부한다: %s', (_label, event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })
})
