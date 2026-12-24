import { describe, it, expect } from 'vitest'
import { serverEventSchema } from '../index.js'

/** 물건 숨기기 이벤트(`world:itemHid`·`world:itemHideObserved`, hide-room-object 스펙 §3.1). */

const HID = { type: 'world:itemHid', succeeded: true }
const OBSERVED = {
  type: 'world:itemHideObserved',
  actor: { characterId: 'c2', name: '철수' },
  itemName: '사과',
  succeeded: true,
}

describe('물건 숨기기 이벤트', () => {
  it.each([HID, { ...HID, succeeded: false }, OBSERVED, { ...OBSERVED, succeeded: false }])(
    '$type{succeeded:$succeeded}를 받아 입력과 같은 값으로 돌려준다',
    (event) => {
      expect(serverEventSchema.parse(event)).toEqual(event)
    },
  )

  it.each([
    ['본인 — succeeded 누락', { type: 'world:itemHid' }],
    ['본인 — 불리언이 아닌 succeeded', { ...HID, succeeded: 1 }],
    ['본인 — 상관 키', { ...HID, correlationId: 'h1' }],
    ['본인 — 물건 이름', { ...HID, itemName: '사과' }],
    ['관찰자 — succeeded 누락', { ...OBSERVED, succeeded: undefined }],
    ['관찰자 — 상관 키', { ...OBSERVED, correlationId: 'h1' }],
    ['관찰자 — 빈 물건 이름', { ...OBSERVED, itemName: '' }],
    ['관찰자 — 물건 이름 누락', { ...OBSERVED, itemName: undefined }],
    ['관찰자 — null 행위자', { ...OBSERVED, actor: null }],
    ['관찰자 — 빈 행위자 이름', { ...OBSERVED, actor: { characterId: 'c2', name: '' } }],
    ['관찰자 — 행위자의 미지 키', { ...OBSERVED, actor: { ...OBSERVED.actor, level: 1 } }],
  ])('%s를 거부한다', (_label, event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })
})
