import { describe, it, expect } from 'vitest'
import {
  serverEventSchema,
  worldPeekedEventSchema,
  worldPeekNoticedEventSchema,
  worldPeekObservedEventSchema,
  worldStoleEventSchema,
  worldStealNoticedEventSchema,
  worldStealObservedEventSchema,
} from '../index.js'

/**
 * 엿봐·훔쳐 이벤트 스키마(peek-steal-skills 스펙 §3.5, D4). world:peeked는 failed ⇔ targetMale === null,
 * failed ⇒ items가 비어 있음을 refine으로 강제한다. 관찰·통지 이벤트의 actor는 occupantRef 형태다. 모두
 * strictObject라 알 수 없는 키(상관 키 correlationId 포함)를 거부한다.
 */

const ACTOR = { characterId: 'c2', name: '철수' }

const accepts = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success

const SAMPLES = [
  { type: 'world:peeked', outcome: 'seen', targetMale: true, items: ['소주', '단검'] },
  { type: 'world:peekNoticed', actor: ACTOR },
  { type: 'world:peekObserved', actor: ACTOR, targetName: '주정뱅이', targetKind: 'creature' },
  { type: 'world:stole', outcome: 'stolen', victimKind: 'creature', itemName: '소주' },
  { type: 'world:stealNoticed', actor: ACTOR, itemName: '단검' },
  { type: 'world:stealObserved', actor: ACTOR, victimName: '영희', victimKind: 'player' },
] as const

describe('worldPeekedEventSchema', () => {
  it.each([
    { type: 'world:peeked', outcome: 'failed', targetMale: null, items: [] },
    { type: 'world:peeked', outcome: 'seen', targetMale: false, items: [] },
    { type: 'world:peeked', outcome: 'seen', targetMale: true, items: ['소주', '소주'] },
  ])('정상 형태 $outcome·$targetMale을 받는다', (event) => {
    expect(worldPeekedEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    { outcome: 'failed', targetMale: true, items: [] },
    { outcome: 'seen', targetMale: null, items: [] },
    { outcome: 'failed', targetMale: null, items: ['소주'] },
  ])('refine 위반 $outcome·$targetMale·$items를 거부한다', (fields) => {
    expect(accepts(worldPeekedEventSchema, { type: 'world:peeked', ...fields })).toBe(false)
  })

  it('items 원소의 빈 문자열을 거부한다', () => {
    const event = { type: 'world:peeked', outcome: 'seen', targetMale: true, items: [''] }
    expect(accepts(worldPeekedEventSchema, event)).toBe(false)
  })

  it('알 수 없는 outcome을 거부한다', () => {
    const event = { type: 'world:peeked', outcome: 'stolen', targetMale: true, items: [] }
    expect(accepts(worldPeekedEventSchema, event)).toBe(false)
  })
})

describe('엿봐 통지·관찰 이벤트', () => {
  it('peekNoticed의 actor는 occupantRef 형태여야 한다', () => {
    const event = { type: 'world:peekNoticed', actor: { characterId: 'c2', name: '' } }
    expect(accepts(worldPeekNoticedEventSchema, event)).toBe(false)
  })

  it('peekObserved의 targetKind는 player·creature만 받는다', () => {
    const event = { ...SAMPLES[2], targetKind: 'item' }
    expect(accepts(worldPeekObservedEventSchema, event)).toBe(false)
    expect(accepts(worldPeekObservedEventSchema, { ...SAMPLES[2], targetKind: 'player' })).toBe(
      true,
    )
  })

  it('peekObserved의 빈 targetName을 거부한다', () => {
    expect(accepts(worldPeekObservedEventSchema, { ...SAMPLES[2], targetName: '' })).toBe(false)
  })
})

describe('훔쳐 결과·통지·관찰 이벤트', () => {
  it.each(['stolen', 'failed'])('stole outcome %s를 받는다', (outcome) => {
    expect(accepts(worldStoleEventSchema, { ...SAMPLES[3], outcome })).toBe(true)
  })

  it('stole의 victimKind enum 밖 값을 거부한다', () => {
    expect(accepts(worldStoleEventSchema, { ...SAMPLES[3], victimKind: 'item' })).toBe(false)
  })

  it('stole의 빈 itemName을 거부한다', () => {
    expect(accepts(worldStoleEventSchema, { ...SAMPLES[3], itemName: '' })).toBe(false)
  })

  it('stealNoticed의 빈 itemName을 거부한다', () => {
    expect(accepts(worldStealNoticedEventSchema, { ...SAMPLES[4], itemName: '' })).toBe(false)
  })

  it('stealObserved의 victimKind enum 밖 값과 빈 victimName을 거부한다', () => {
    expect(accepts(worldStealObservedEventSchema, { ...SAMPLES[5], victimKind: 'exit' })).toBe(
      false,
    )
    expect(accepts(worldStealObservedEventSchema, { ...SAMPLES[5], victimName: '' })).toBe(false)
  })

  it('stealObserved의 actor 누락을 거부한다', () => {
    const { actor: _actor, ...rest } = SAMPLES[5]
    expect(accepts(worldStealObservedEventSchema, rest)).toBe(false)
  })
})

describe('serverEventSchema — 엿봐·훔쳐 이벤트', () => {
  it.each(SAMPLES)('$type 견본을 받아 입력과 같은 값으로 돌려준다', (event) => {
    const result = serverEventSchema.safeParse(event)
    expect(result.success).toBe(true)
    expect(result.data).toEqual(event)
  })

  it.each(SAMPLES)('$type에 correlationId 키를 실으면 거부한다', (event) => {
    expect(accepts(serverEventSchema, { ...event, correlationId: 'q1' })).toBe(false)
  })

  it.each(SAMPLES)('$type에 알 수 없는 키를 실으면 거부한다', (event) => {
    expect(accepts(serverEventSchema, { ...event, extra: 1 })).toBe(false)
  })
})
