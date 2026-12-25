import { describe, it, expect } from 'vitest'
import {
  worldSearchedEventSchema,
  worldSearchObservedEventSchema,
  worldTrackedEventSchema,
  worldTrackObservedEventSchema,
} from '../index.js'

/**
 * 검색·추적 이벤트 스키마(search-track-skills 스펙 §3.2). 찾은 것(finds[])은 kind 네 종류와 빈 문자열이 아닌
 * 표시 이름이고, world:tracked는 outcome이 found일 때만 direction이 문자열이다(refine). 관찰 이벤트의 actor는
 * occupantRef 형태다. 모두 strictObject라 알 수 없는 키를 거부한다.
 */

const ACTOR = { characterId: 'c2', name: '철수' }

const accepts = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success

describe('worldSearchedEventSchema', () => {
  it('찾은 것이 없는 finds: []를 받는다', () => {
    const event = { type: 'world:searched', finds: [] }
    expect(worldSearchedEventSchema.parse(event)).toEqual(event)
  })

  it('네 kind를 섞은 finds를 순서 그대로 받는다', () => {
    const event = {
      type: 'world:searched',
      finds: [
        { kind: 'exit', name: '비밀문' },
        { kind: 'item', name: '단검' },
        { kind: 'player', name: '영희' },
        { kind: 'creature', name: '도깨비' },
      ],
    }
    expect(worldSearchedEventSchema.parse(event)).toEqual(event)
  })

  it('빈 name을 거부한다', () => {
    expect(
      accepts(worldSearchedEventSchema, {
        type: 'world:searched',
        finds: [{ kind: 'item', name: '' }],
      }),
    ).toBe(false)
  })

  it('알 수 없는 kind를 거부한다', () => {
    expect(
      accepts(worldSearchedEventSchema, {
        type: 'world:searched',
        finds: [{ kind: 'door', name: '문' }],
      }),
    ).toBe(false)
  })

  it('find 항목의 알 수 없는 키를 거부한다', () => {
    const find = { kind: 'player', name: '영희', characterId: 'c3' }
    expect(accepts(worldSearchedEventSchema, { type: 'world:searched', finds: [find] })).toBe(false)
  })

  it('이벤트의 알 수 없는 키를 거부한다', () => {
    expect(accepts(worldSearchedEventSchema, { type: 'world:searched', finds: [], id: 'q1' })).toBe(
      false,
    )
  })
})

describe('worldSearchObservedEventSchema', () => {
  it.each([
    { found: true, actorMale: true },
    { found: false, actorMale: false },
  ])('found=$found·actorMale=$actorMale을 받는다', ({ found, actorMale }) => {
    const event = { type: 'world:searchObserved', actor: ACTOR, found, actorMale }
    expect(worldSearchObservedEventSchema.parse(event)).toEqual(event)
  })

  it('actorMale이 빠지면 거부한다', () => {
    expect(
      accepts(worldSearchObservedEventSchema, {
        type: 'world:searchObserved',
        actor: ACTOR,
        found: true,
      }),
    ).toBe(false)
  })

  it('actor의 빈 name을 거부한다', () => {
    const event = {
      type: 'world:searchObserved',
      actor: { ...ACTOR, name: '' },
      found: true,
      actorMale: true,
    }
    expect(accepts(worldSearchObservedEventSchema, event)).toBe(false)
  })

  it('알 수 없는 키를 거부한다', () => {
    const event = {
      type: 'world:searchObserved',
      actor: ACTOR,
      found: true,
      actorMale: true,
      finds: [],
    }
    expect(accepts(worldSearchObservedEventSchema, event)).toBe(false)
  })
})

describe('worldTrackedEventSchema', () => {
  it.each([
    { outcome: 'found', direction: '서' },
    { outcome: 'failed', direction: null },
    { outcome: 'none', direction: null },
  ])('outcome=$outcome·direction=$direction을 받는다', ({ outcome, direction }) => {
    const event = { type: 'world:tracked', outcome, direction }
    expect(worldTrackedEventSchema.parse(event)).toEqual(event)
  })

  it('found인데 direction이 null이면 거부한다', () => {
    expect(
      accepts(worldTrackedEventSchema, {
        type: 'world:tracked',
        outcome: 'found',
        direction: null,
      }),
    ).toBe(false)
  })

  it.each(['failed', 'none'])('%s인데 direction이 문자열이면 거부한다', (outcome) => {
    expect(
      accepts(worldTrackedEventSchema, { type: 'world:tracked', outcome, direction: '서' }),
    ).toBe(false)
  })

  it('빈 direction을 거부한다', () => {
    expect(
      accepts(worldTrackedEventSchema, { type: 'world:tracked', outcome: 'found', direction: '' }),
    ).toBe(false)
  })

  it('알 수 없는 outcome을 거부한다', () => {
    expect(
      accepts(worldTrackedEventSchema, { type: 'world:tracked', outcome: 'lost', direction: null }),
    ).toBe(false)
  })

  it('알 수 없는 키를 거부한다', () => {
    const event = { type: 'world:tracked', outcome: 'none', direction: null, roomId: 1 }
    expect(accepts(worldTrackedEventSchema, event)).toBe(false)
  })
})

describe('worldTrackObservedEventSchema', () => {
  it('actor만 실은 형태를 받는다', () => {
    const event = { type: 'world:trackObserved', actor: ACTOR }
    expect(worldTrackObservedEventSchema.parse(event)).toEqual(event)
  })

  it('actor가 없으면 거부한다', () => {
    expect(accepts(worldTrackObservedEventSchema, { type: 'world:trackObserved' })).toBe(false)
  })

  it('알 수 없는 키를 거부한다', () => {
    const event = { type: 'world:trackObserved', actor: ACTOR, direction: '서' }
    expect(accepts(worldTrackObservedEventSchema, event)).toBe(false)
  })
})
