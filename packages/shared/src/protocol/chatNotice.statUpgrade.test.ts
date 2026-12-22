import { describe, it, expect } from 'vitest'
import { chatNoticeEventSchema, serverEventSchema } from './index.js'

/** 향상 전 서버 공지 kind(stat-upgrade-purchase 스펙 §3.3·D16, `command11.c:1103`). */

const notice = (over: object = {}) => ({
  type: 'chat:notice',
  notice: { kind: 'statUpgrade', name: '철수', ...over },
})

describe('chat:notice — statUpgrade', () => {
  it('이름을 담은 공지를 받는다', () => {
    expect(chatNoticeEventSchema.parse(notice())).toEqual(notice())
    expect(serverEventSchema.parse(notice())).toEqual(notice())
  })

  it.each([
    ['이름 없음', { name: undefined }],
    ['빈 이름', { name: '' }],
    ['null 이름', { name: null }],
    ['금지 문자가 든 이름', { name: '철\u202e수' }],
    ['여분 키', { target: 'hp' }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(chatNoticeEventSchema.safeParse(notice(over)).success).toBe(false)
  })
})
