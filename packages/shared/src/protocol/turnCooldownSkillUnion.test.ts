import { describe, it, expect } from 'vitest'
import { clientCommandSchema, serverEventSchema, unveilCauseSchema } from './index.js'

/**
 * 직업 대기 공유 기술 와이어의 판별 union 등록(turn-cooldown-skills 스펙 §3.2·D11·D15) 테스트.
 * 개별 스키마 계약은 turnCooldownSkillWire.test.ts가 맡고, 여기서는 clientCommandSchema·serverEventSchema가
 * 새 명령·이벤트를 받아들이는지와 world:unveiled cause 'turnCooldown'만 확인한다.
 */
const TARGET = { instanceId: 'r1:c0', name: '해골' }
const ACTOR = { characterId: 'char-1', name: '아무개' }

describe('clientCommandSchema — skill:turnCooldown', () => {
  it.each(['magic_stop', 'poison_mon', 'turn', 'absorb'] as const)(
    'skill %s를 파싱한다',
    (skill) => {
      const command = { type: 'skill:turnCooldown', skill, target: '해골', ordinal: 2, id: 'c-1' }
      expect(clientCommandSchema.parse(command)).toEqual(command)
    },
  )

  it('instanceId 지목은 union에서도 거부한다 (strict)', () => {
    const command = {
      type: 'skill:turnCooldown',
      skill: 'turn',
      target: '해골',
      instanceId: 'r1:c0',
    }
    expect(clientCommandSchema.safeParse(command).success).toBe(false)
  })
})

describe('serverEventSchema — 대기 공유 기술 이벤트', () => {
  it('skill:turnCooldownResult를 파싱한다', () => {
    const event = {
      type: 'skill:turnCooldownResult',
      skill: 'turn',
      target: TARGET,
      outcome: 'destroyed',
      damage: 0,
      died: true,
    }
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it('skill:turnCooldownObserved를 파싱한다', () => {
    const event = {
      type: 'skill:turnCooldownObserved',
      skill: 'magic_stop',
      actor: ACTOR,
      target: TARGET,
      outcome: 'damaged',
      damage: 12,
      died: false,
    }
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it('union에서도 refine이 적용된다 — 혈도봉쇄 destroyed 거부', () => {
    const event = {
      type: 'skill:turnCooldownResult',
      skill: 'magic_stop',
      target: TARGET,
      outcome: 'destroyed',
      damage: 0,
      died: true,
    }
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })
})

describe('world:unveiled cause turnCooldown (D11)', () => {
  it('unveilCauseSchema 선택지에 turnCooldown이 있다', () => {
    expect(unveilCauseSchema.options).toContain('turnCooldown')
  })

  it('cause turnCooldown을 통과시킨다', () => {
    const event = { type: 'world:unveiled', actor: ACTOR, cause: 'turnCooldown' }
    expect(serverEventSchema.parse(event)).toEqual(event)
  })
})
