import { describe, it, expect } from 'vitest'
import { serverEventSchema, wireAttackSchema } from './events.js'
import {
  pvpAttackedEventSchema,
  pvpObservedEventSchema,
  pvpReceivedEventSchema,
} from './pvpEvents.js'

/**
 * PvP 공격·피격·관찰 이벤트 와이어 계약 테스트(pvp-gate-opening 스펙 §3.6 D12, v41).
 * - combat:pvpAttacked — 공격자 본인. target + 판정 필드 + top-level fumble.
 * - combat:pvpReceived — 피해자. attacker는 occupantRef 또는 null(보이지 않는 공격자).
 * - combat:pvpObserved — 공격자·피해자를 뺀 관찰자. attacker·target 모두 occupantRef 필수.
 * 셋 다 상태 이벤트라 correlationId를 싣지 않고, strict라 미정의 키를 거부한다.
 */
function accepts(event: Record<string, unknown>): boolean {
  return serverEventSchema.safeParse(event).success
}

const attacker = { characterId: 'c1', name: '홍길동' }
const target = { characterId: 'c2', name: '임꺽정' }
const strike = {
  hit: true,
  damage: 34,
  critical: true,
  fumble: false,
  durabilityHit: false,
  weaponDropped: false,
}
const judgement = { hit: true, damage: 34, critical: true, died: false, attacks: [strike] }

const targetHealth = { cells: 8, tier: 'yellow' }
const attacked = {
  type: 'combat:pvpAttacked',
  target,
  ...judgement,
  fumble: false,
  targetHealth,
}
const received = { type: 'combat:pvpReceived', attacker, ...judgement }
const observed = { type: 'combat:pvpObserved', attacker, target, ...judgement }

describe('serverEventSchema (PvP 이벤트 정상 파싱)', () => {
  it.each([
    ['combat:pvpAttacked', attacked],
    ['combat:pvpReceived', received],
    ['combat:pvpObserved', observed],
  ])('%s를 받는다', (_type, event) => {
    expect(accepts(event)).toBe(true)
  })

  it('빈 attacks와 died:true 처치도 받는다', () => {
    expect(accepts({ ...attacked, attacks: [], died: true })).toBe(true)
    expect(accepts({ ...received, attacks: [], died: true })).toBe(true)
    expect(accepts({ ...observed, attacks: [], died: true })).toBe(true)
  })

  it('serverEventSchema 유니온과 개별 스키마가 모두 받는다', () => {
    expect(pvpAttackedEventSchema.safeParse(attacked).success).toBe(true)
    expect(pvpReceivedEventSchema.safeParse(received).success).toBe(true)
    expect(pvpObservedEventSchema.safeParse(observed).success).toBe(true)
  })
})

describe('serverEventSchema (PvP 이벤트 strict)', () => {
  it.each([
    ['combat:pvpAttacked', attacked],
    ['combat:pvpReceived', received],
    ['combat:pvpObserved', observed],
  ])('%s의 미정의 키·correlationId를 거부한다', (_type, event) => {
    expect(accepts({ ...event, extra: 1 })).toBe(false)
    expect(accepts({ ...event, correlationId: 'r1' })).toBe(false)
  })

  it('참조 객체의 미정의 키를 거부한다', () => {
    expect(accepts({ ...attacked, target: { ...target, hp: 1 } })).toBe(false)
    expect(accepts({ ...received, attacker: { ...attacker, hp: 1 } })).toBe(false)
    expect(accepts({ ...observed, attacker: { ...attacker, hp: 1 } })).toBe(false)
    expect(accepts({ ...observed, target: { ...target, hp: 1 } })).toBe(false)
  })

  it('damage가 정수가 아니면 거부한다', () => {
    expect(accepts({ ...attacked, damage: 1.5 })).toBe(false)
    expect(accepts({ ...received, damage: 1.5 })).toBe(false)
    expect(accepts({ ...observed, damage: 1.5 })).toBe(false)
  })
})

describe('serverEventSchema (attacker: null 허용 범위)', () => {
  it('combat:pvpReceived만 attacker: null을 받는다', () => {
    expect(accepts({ ...received, attacker: null })).toBe(true)
    expect(accepts({ ...observed, attacker: null })).toBe(false)
  })

  it('combat:pvpReceived도 attacker 누락은 거부한다', () => {
    const { attacker: _omit, ...withoutAttacker } = received
    expect(accepts(withoutAttacker)).toBe(false)
  })

  it('target은 null을 받지 않는다', () => {
    expect(accepts({ ...attacked, target: null })).toBe(false)
    expect(accepts({ ...observed, target: null })).toBe(false)
  })
})

describe('serverEventSchema (top-level fumble은 combat:pvpAttacked에만)', () => {
  it('combat:pvpAttacked는 fumble이 필수다', () => {
    const { fumble: _omit, ...withoutFumble } = attacked
    expect(accepts(withoutFumble)).toBe(false)
    expect(accepts({ ...attacked, fumble: true })).toBe(true)
  })

  it('combat:pvpReceived·combat:pvpObserved는 top-level fumble을 거부한다', () => {
    expect(accepts({ ...received, fumble: false })).toBe(false)
    expect(accepts({ ...observed, fumble: false })).toBe(false)
  })
})

describe('serverEventSchema (attacks 원소는 combat:attacked와 같은 6필드)', () => {
  it('공유 wireAttackSchema가 6필드 strict 객체다', () => {
    expect(Object.keys(wireAttackSchema.shape).sort()).toEqual(
      ['critical', 'damage', 'durabilityHit', 'fumble', 'hit', 'weaponDropped'].sort(),
    )
  })

  it.each([
    ['combat:pvpAttacked', attacked],
    ['combat:pvpReceived', received],
    ['combat:pvpObserved', observed],
  ])('%s의 attacks 원소에 필드가 빠지거나 더해지면 거부한다', (_type, event) => {
    const { weaponDropped: _omit, ...missing } = strike
    expect(accepts({ ...event, attacks: [missing] })).toBe(false)
    expect(accepts({ ...event, attacks: [{ ...strike, specialAttack: true }] })).toBe(false)
  })

  it('같은 원소가 combat:attacked에서도 통과한다(원소 스키마 공유)', () => {
    expect(
      accepts({
        type: 'combat:attacked',
        targetInstanceId: 'm1',
        targetName: '고블린',
        hit: true,
        damage: 34,
        critical: true,
        fumble: false,
        died: false,
        attacks: [strike],
        targetHealth,
      }),
    ).toBe(true)
  })
})
