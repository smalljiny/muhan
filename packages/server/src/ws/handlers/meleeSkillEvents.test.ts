import { describe, it, expect } from 'vitest'
import { serverEventSchema } from 'shared'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import {
  buildMeleeObserved,
  buildMeleeReceived,
  buildMeleeResult,
  creatureMeleeTarget,
} from './meleeSkillEvents.js'

/**
 * 직업 전투 기술 이벤트 빌더(스펙 §3.2) — 세 이벤트를 한 함수씩으로 짓는다. 와이어 스키마가 strict라 키가 하나
 * 새면 프레임 전체가 거부되므로 키 집합을 완전 일치로 고정한다.
 */

const actor = { characterId: 'char-1', name: '공격자' }
const creature = makeCreature('1:c0', '고블린')
const playerTarget = { kind: 'player' as const, characterId: 'char-2', name: '피해자' }
const hit = { succeeded: true, damage: 12, died: false }

describe('creatureMeleeTarget', () => {
  it('몬스터 인스턴스를 creature 판별 대상으로 옮긴다', () => {
    expect(creatureMeleeTarget(creature)).toEqual({
      kind: 'creature',
      instanceId: '1:c0',
      name: '고블린',
    })
  })
})

describe('buildMeleeResult', () => {
  it('skill:meleeResult를 짓고 와이어 계약을 통과한다', () => {
    const event = buildMeleeResult('bash', creatureMeleeTarget(creature), hit, null)

    expect(event).toEqual({
      type: 'skill:meleeResult',
      skill: 'bash',
      target: { kind: 'creature', instanceId: '1:c0', name: '고블린' },
      succeeded: true,
      damage: 12,
      died: false,
      targetHealth: null,
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(Object.keys(event).sort()).toEqual(
      ['damage', 'died', 'skill', 'succeeded', 'target', 'targetHealth', 'type'].sort(),
    )
  })

  it('사람 대상도 와이어 계약을 통과한다', () => {
    const event = buildMeleeResult(
      'kick',
      playerTarget,
      { succeeded: false, damage: 0, died: false },
      null,
    )
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('차기가 맞으면 넘겨받은 체력 막대를 싣는다', () => {
    const bar = { cells: 8, tier: 'yellow' } as const
    const event = buildMeleeResult('kick', playerTarget, hit, bar)
    expect(event.targetHealth).toEqual(bar)
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('교란은 died를 항상 false로 싣는다(스키마 refine)', () => {
    const event = buildMeleeResult(
      'circle',
      creatureMeleeTarget(creature),
      { succeeded: true, damage: 0, died: true },
      null,
    )
    expect(event.died).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})

describe('buildMeleeReceived', () => {
  it('skill:meleeReceived를 짓고 와이어 계약을 통과한다', () => {
    const event = buildMeleeReceived('backstab', actor, true, { ...hit, died: true })

    expect(event).toEqual({
      type: 'skill:meleeReceived',
      skill: 'backstab',
      attacker: actor,
      attackerMale: true,
      succeeded: true,
      damage: 12,
      died: true,
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(Object.keys(event).sort()).toEqual(
      ['attacker', 'attackerMale', 'damage', 'died', 'skill', 'succeeded', 'type'].sort(),
    )
  })

  it('보이지 않는 공격자는 null로 싣는다', () => {
    const event = buildMeleeReceived('kick', null, false, hit)
    expect(event.attacker).toBeNull()
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('교란은 died를 항상 false로 싣는다', () => {
    const event = buildMeleeReceived('circle', actor, false, { ...hit, damage: 0, died: true })
    expect(event.died).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})

describe('buildMeleeObserved', () => {
  it('skill:meleeObserved를 짓고 damage 키를 싣지 않는다', () => {
    const event = buildMeleeObserved('bash', actor, false, creatureMeleeTarget(creature), hit)

    expect(event).toEqual({
      type: 'skill:meleeObserved',
      skill: 'bash',
      actor,
      actorMale: false,
      target: { kind: 'creature', instanceId: '1:c0', name: '고블린' },
      succeeded: true,
      died: false,
    })
    expect('damage' in event).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(Object.keys(event).sort()).toEqual(
      ['actor', 'actorMale', 'died', 'skill', 'succeeded', 'target', 'type'].sort(),
    )
  })

  it('교란은 died를 항상 false로 싣는다', () => {
    const event = buildMeleeObserved('circle', actor, true, playerTarget, {
      succeeded: true,
      damage: 0,
      died: true,
    })
    expect(event.died).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})
