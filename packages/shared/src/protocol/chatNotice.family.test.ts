import { describe, expect, it } from 'vitest'
import { chatNoticeEventSchema } from './chatEvents.js'

/** 패거리 가입·탈퇴 전 서버 공지 kind(family-guild-membership 스펙 §3.6, `command11.c:642·716`). */

describe.each(['familyJoined', 'familyLeft'])('chat:notice — %s', (kind) => {
  const notice = (over: object = {}) => ({
    type: 'chat:notice',
    notice: { kind, name: '철수', family: '낭인', ...over },
  })

  it('이름과 패거리를 담은 공지를 받는다', () => {
    expect(chatNoticeEventSchema.parse(notice())).toEqual(notice())
  })

  it.each([
    ['빈 이름', { name: '' }],
    ['빈 패거리 이름', { family: '' }],
    ['여분 키', { gold: 1 }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(chatNoticeEventSchema.safeParse(notice(over)).success).toBe(false)
  })
})
