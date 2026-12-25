import { describe, it, expect } from 'vitest'
import { serverEventSchema } from 'shared'
import type { TurnCooldownResolution } from '../../combat/turnCooldownSkill.js'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import {
  buildTurnCooldownObserved,
  buildTurnCooldownResult,
  turnCooldownTarget,
  wireDamage,
} from './turnCooldownSkillEvents.js'

/**
 * 직업 대기 공유 기술 이벤트 빌더(turn-cooldown-skills 스펙 §3.2, D6).
 *
 * 와이어 `damage`는 `outcome === 'damaged' ? damage.amount : 0`이다 — 방혼술 소멸의 내부 보고
 * `damage:{amount: hpcur, ledger: hpcur}`는 사망 경로 재사용용이라 와이어에 싣지 않는다.
 */

const target = turnCooldownTarget(makeCreature('1:c7', '해골'))
const actor = { characterId: 'char-1', name: '공격자' }

describe('wireDamage(D6)', () => {
  it.each<readonly [string, TurnCooldownResolution, number]>([
    ['damaged → amount', { outcome: 'damaged', damage: { amount: 37, ledger: 10 } }, 37],
    [
      'damaged amount 0(혈도봉쇄 급소 hp 1)',
      { outcome: 'damaged', damage: { amount: 0, ledger: 0 } },
      0,
    ],
    ['destroyed → 0', { outcome: 'destroyed', damage: { amount: 10, ledger: 10 } }, 0],
    ['backlash → 0', { outcome: 'backlash', drainSelfMp: true }, 0],
    ['applied → 0', { outcome: 'applied', poison: true }, 0],
    ['resisted → 0', { outcome: 'resisted' }, 0],
  ])('%s', (_name, resolution, expected) => {
    expect(wireDamage(resolution)).toBe(expected)
  })
})

describe('turnCooldownTarget', () => {
  it('몬스터 instanceId·name만 싣는다', () => {
    expect(target).toEqual({ instanceId: '1:c7', name: '해골' })
  })
})

describe('buildTurnCooldownResult', () => {
  it('방혼술 destroyed는 damage: 0, died: true이고 스키마를 통과한다', () => {
    const event = buildTurnCooldownResult(
      'turn',
      target,
      { outcome: 'destroyed', damage: { amount: 10, ledger: 10 } },
      true,
    )
    expect(event).toEqual({
      type: 'skill:turnCooldownResult',
      skill: 'turn',
      target,
      outcome: 'destroyed',
      damage: 0,
      died: true,
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('흡성대법 반동은 damage 0, died false', () => {
    const event = buildTurnCooldownResult(
      'absorb',
      target,
      { outcome: 'backlash', drainSelfMp: true },
      false,
    )
    expect(event).toMatchObject({ outcome: 'backlash', damage: 0, died: false })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('독살포 피해 처치는 damage = amount, died true', () => {
    const event = buildTurnCooldownResult(
      'poison_mon',
      target,
      { outcome: 'damaged', poison: true, damage: { amount: 10, ledger: 10 } },
      true,
    )
    expect(event).toMatchObject({ outcome: 'damaged', damage: 10, died: true })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('실패는 damage 0, died false', () => {
    const event = buildTurnCooldownResult('magic_stop', target, { outcome: 'resisted' }, false)
    expect(event).toMatchObject({ outcome: 'resisted', damage: 0, died: false })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})

describe('buildTurnCooldownObserved', () => {
  it('actor{characterId, name}를 싣고 대명사 필드가 없다', () => {
    const event = buildTurnCooldownObserved(
      'magic_stop',
      actor,
      target,
      { outcome: 'damaged', damage: { amount: 250, ledger: 250 } },
      false,
    )
    expect(event).toEqual({
      type: 'skill:turnCooldownObserved',
      skill: 'magic_stop',
      actor,
      target,
      outcome: 'damaged',
      damage: 250,
      died: false,
    })
    expect('actorMale' in event).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('방혼술 destroyed 관찰 이벤트도 damage: 0', () => {
    const event = buildTurnCooldownObserved(
      'turn',
      actor,
      target,
      { outcome: 'destroyed', damage: { amount: 10, ledger: 10 } },
      true,
    )
    expect(event).toMatchObject({ outcome: 'destroyed', damage: 0, died: true })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})
