import { describe, it, expect } from 'vitest'
import { characterPatchSchema } from './characterSchemas.js'

/**
 * characterPatchSchema — characterSchema에서 `.extend().partial()`로 파생된다. 성격 플래그 5종이
 * 별도 수정 없이 같은 범위 검증을 받는지 고정한다(파생이 끊기면 flush·hydrate 검증이 갈라진다).
 */
describe('characterPatchSchema 성격 플래그', () => {
  it('켜짐 값 하나만 담은 부분 패치를 통과시킨다', () => {
    expect(characterPatchSchema.safeParse({ hidden: { until: 5 } }).success).toBe(true)
  })

  it('꺼짐 값(null/false) 5종을 담은 패치를 통과시킨다 (D3 — 끄기는 명시 대입)', () => {
    const result = characterPatchSchema.safeParse({
      hidden: null,
      dmInvisible: false,
      chaos: false,
      wimpy: null,
      family: null,
    })
    expect(result.success).toBe(true)
  })

  it.each([
    ['wimpy.threshold 1', { wimpy: { threshold: 1 } }],
    ['family.id 0', { family: { id: 0 } }],
    ['hidden.until -1', { hidden: { until: -1 } }],
  ])('범위 밖 값을 거부한다: %s', (_label, patch) => {
    expect(characterPatchSchema.safeParse(patch).success).toBe(false)
  })

  it('familyRecall false만 담은 패치를 통과시킨다 (D7 — 끄기는 false 대입)', () => {
    expect(characterPatchSchema.safeParse({ familyRecall: false }).success).toBe(true)
  })

  // 수신 거부 세 필드도 파생으로 같은 검증을 받는다(chat-channels-and-tell D11).
  it.each([true, false])('noTells·noBroadcast·noCheer %s를 담은 패치를 통과시킨다', (on) => {
    expect(
      characterPatchSchema.safeParse({ noTells: on, noBroadcast: on, noCheer: on }).success,
    ).toBe(true)
  })

  it.each([
    ['dmInvisible 문자열', { dmInvisible: 'yes' }],
    ['dmInvisible 숫자', { dmInvisible: 1 }],
    ['chaos 문자열', { chaos: 'yes' }],
    ['chaos 숫자', { chaos: 1 }],
    ['familyRecall 문자열', { familyRecall: 'yes' }],
    ['familyRecall 숫자', { familyRecall: 1 }],
    ['noTells 문자열', { noTells: 'yes' }],
    ['noBroadcast 문자열', { noBroadcast: 'yes' }],
    ['noCheer 문자열', { noCheer: 'yes' }],
  ])('boolean 필드의 타입 위반을 거부한다: %s', (_label, patch) => {
    expect(characterPatchSchema.safeParse(patch).success).toBe(false)
  })
})

// lastSeenTick도 파생으로 같은 범위 검증을 받는다(G2) — 패치 스키마를 따로 고치지 않는다.
describe('characterPatchSchema lastSeenTick', () => {
  it('lastSeenTick 하나만 담은 부분 패치를 통과시킨다', () => {
    expect(characterPatchSchema.safeParse({ lastSeenTick: 5 }).success).toBe(true)
  })

  it('음수 lastSeenTick을 거부한다', () => {
    expect(characterPatchSchema.safeParse({ lastSeenTick: -1 }).success).toBe(false)
  })

  it.each([
    ['소수', 1.5],
    ['문자열', '1'],
  ])('%s lastSeenTick을 거부한다', (_label, lastSeenTick) => {
    expect(characterPatchSchema.safeParse({ lastSeenTick }).success).toBe(false)
  })
})

describe('characterPatchSchema exploredRooms', () => {
  it('exploredRooms 하나만 담은 부분 패치를 통과시킨다', () => {
    const patch = { exploredRooms: 'AQ==' }
    expect(characterPatchSchema.safeParse(patch)).toMatchObject({ success: true, data: patch })
  })

  it.each([
    ['base64가 아닌 글자', '가나다라'],
    ['최대 길이를 넘는 글', 'A'.repeat(1508)],
    ['숫자', 1],
  ])('거부한다: %s', (_label, exploredRooms) => {
    expect(characterPatchSchema.safeParse({ exploredRooms }).success).toBe(false)
  })
})
