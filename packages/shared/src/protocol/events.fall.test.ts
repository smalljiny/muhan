import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

/**
 * 등반 낙상 본인·관찰자 이벤트 와이어 계약 테스트(movement-gate-climb-family 스펙 §3.3 D9, v40).
 * - world:fell — 본인 결과. outcome은 hurt{damage ≥ 1 정수} | died 판별 유니온이다.
 * - world:fellObserved — 관찰자 통지. actor는 occupantRef, died는 필수 boolean이다.
 * 둘 다 상태 이벤트라 correlationId를 싣지 않는다.
 */
function accepts(event: Record<string, unknown>): boolean {
  return serverEventSchema.safeParse(event).success
}

const actor = { characterId: 'c1', name: '홍길동' }

describe('serverEventSchema (world:fell)', () => {
  it.each([{ kind: 'hurt', damage: 1 }, { kind: 'hurt', damage: 37 }, { kind: 'died' }])(
    'outcome %o를 받는다',
    (outcome) => {
      expect(accepts({ type: 'world:fell', outcome })).toBe(true)
    },
  )

  it.each([0, 1.5, -3])('hurt damage %s는 거부한다', (damage) => {
    expect(accepts({ type: 'world:fell', outcome: { kind: 'hurt', damage } })).toBe(false)
  })

  it('hurt에 damage가 없거나 died에 damage가 붙으면 거부한다', () => {
    expect(accepts({ type: 'world:fell', outcome: { kind: 'hurt' } })).toBe(false)
    expect(accepts({ type: 'world:fell', outcome: { kind: 'died', damage: 3 } })).toBe(false)
  })

  it('미정의 키·correlationId를 거부한다', () => {
    expect(accepts({ type: 'world:fell', outcome: { kind: 'died' }, extra: 1 })).toBe(false)
    expect(accepts({ type: 'world:fell', outcome: { kind: 'died' }, correlationId: 'r1' })).toBe(
      false,
    )
  })
})

describe('serverEventSchema (world:fellObserved)', () => {
  it.each([true, false])('died:%s 통지를 받는다', (died) => {
    expect(accepts({ type: 'world:fellObserved', actor, died })).toBe(true)
  })

  it('died 누락을 거부한다', () => {
    expect(accepts({ type: 'world:fellObserved', actor })).toBe(false)
  })

  it('actor 누락·null을 거부한다(occupantRef 필수, null 마스킹 없음)', () => {
    expect(accepts({ type: 'world:fellObserved', died: false })).toBe(false)
    expect(accepts({ type: 'world:fellObserved', actor: null, died: false })).toBe(false)
  })

  it('미정의 키·correlationId·actor 미정의 키를 거부한다', () => {
    expect(accepts({ type: 'world:fellObserved', actor, died: false, extra: 1 })).toBe(false)
    expect(accepts({ type: 'world:fellObserved', actor, died: false, correlationId: 'r1' })).toBe(
      false,
    )
    expect(accepts({ type: 'world:fellObserved', actor: { ...actor, hp: 1 }, died: false })).toBe(
      false,
    )
  })
})
