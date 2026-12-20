import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'
import {
  recalledEventSchema,
  recallObservedEventSchema,
  preparedEventSchema,
  prepareObservedEventSchema,
} from '../index.js'

/**
 * 이동 확장(귀환·경계) 본인·관찰자 이벤트 와이어 계약 테스트(movement-command-extensions 스펙 §3.3 D10, v45).
 * - world:recalled{mpDrained} — 본인 귀환 결과.
 * - world:recallObserved{actor, phase: vanished|appeared} — 출발·도착 방 관찰자 통지.
 * - world:prepared{} — 본인 경계 결과.
 * - world:prepareObserved{actor} — 관찰자 통지.
 * 상태 이벤트라 correlationId를 싣지 않는다.
 */
function accepts(event: Record<string, unknown>): boolean {
  return serverEventSchema.safeParse(event).success
}

const actor = { characterId: 'c1', name: '홍길동' }

describe('이동 확장 이벤트 스키마 배럴 노출', () => {
  it('네 스키마를 루트 배럴로 노출한다', () => {
    expect(recalledEventSchema).toBeDefined()
    expect(recallObservedEventSchema).toBeDefined()
    expect(preparedEventSchema).toBeDefined()
    expect(prepareObservedEventSchema).toBeDefined()
  })
})

describe('serverEventSchema (world:recalled)', () => {
  it.each([true, false])('mpDrained %s를 받는다', (mpDrained) => {
    expect(accepts({ type: 'world:recalled', mpDrained })).toBe(true)
  })

  it('mpDrained 누락·잘못된 타입·여분 키를 거부한다', () => {
    expect(accepts({ type: 'world:recalled' })).toBe(false)
    expect(accepts({ type: 'world:recalled', mpDrained: 'yes' })).toBe(false)
    expect(accepts({ type: 'world:recalled', mpDrained: true, correlationId: 'x' })).toBe(false)
  })
})

describe('serverEventSchema (world:recallObserved)', () => {
  it.each(['vanished', 'appeared'])('phase %s를 받는다', (phase) => {
    expect(accepts({ type: 'world:recallObserved', actor, phase })).toBe(true)
  })

  it('잘못된 phase·phase 누락·actor 누락을 거부한다', () => {
    expect(accepts({ type: 'world:recallObserved', actor, phase: 'arrived' })).toBe(false)
    expect(accepts({ type: 'world:recallObserved', actor })).toBe(false)
    expect(accepts({ type: 'world:recallObserved', phase: 'vanished' })).toBe(false)
  })

  it('actor 필드 누락·여분 키를 거부한다', () => {
    expect(
      accepts({ type: 'world:recallObserved', actor: { name: '홍길동' }, phase: 'vanished' }),
    ).toBe(false)
    expect(
      accepts({ type: 'world:recallObserved', actor: { ...actor, x: 1 }, phase: 'vanished' }),
    ).toBe(false)
  })
})

describe('serverEventSchema (world:prepared)', () => {
  it('필드 없는 이벤트를 받는다', () => {
    expect(accepts({ type: 'world:prepared' })).toBe(true)
  })

  it('여분 키를 거부한다', () => {
    expect(accepts({ type: 'world:prepared', correlationId: 'x' })).toBe(false)
  })
})

describe('serverEventSchema (world:prepareObserved)', () => {
  it('actor를 받는다', () => {
    expect(accepts({ type: 'world:prepareObserved', actor })).toBe(true)
  })

  it('actor 누락·actor 필드 누락을 거부한다', () => {
    expect(accepts({ type: 'world:prepareObserved' })).toBe(false)
    expect(accepts({ type: 'world:prepareObserved', actor: { characterId: 'c1' } })).toBe(false)
  })
})
