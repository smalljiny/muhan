import { describe, it, expect, vi } from 'vitest'
import { chatActedEventSchema } from 'shared'
import { F_SET, PDINVI, PINVIS } from '../world/hexFlags.js'
import {
  buildActedEvent,
  isTargetedBranch,
  perspectiveOf,
  resolveModifier,
  type ActedInput,
} from './socialAction.js'

/**
 * 감정표현 순수 판정(스펙 §1.1.1 5·6, §3.3 4~7, D5·D6·D7·D20) — 부사 시작점, 수신자 시점, 수신자별 이름 가림.
 */

const NONE = ''
const INVIS = F_SET(NONE, PINVIS)
const DETECT = F_SET(NONE, PDINVI)

const ACTOR_ID = 'actor-1'
const TARGET_ID = 'target-1'
const OBSERVER_ID = 'observer-1'

describe('resolveModifier', () => {
  it('대상을 찾았으면 첫 단어(대상) 뒤를 부사로 쓴다', () => {
    expect(resolveModifier({ text: '철수 크게', targetResolved: true, group: '웃어' })).toBe('크게')
  })

  it('대상을 찾지 못했으면 원문 전체가 부사다', () => {
    expect(resolveModifier({ text: '철수 크게', targetResolved: false, group: '웃어' })).toBe(
      '철수 크게',
    )
  })

  it('대상을 찾았고 원문이 대상 한 단어뿐이면 부사가 없다', () => {
    expect(resolveModifier({ text: '철수', targetResolved: true, group: '웃어' })).toBeUndefined()
  })

  it('생각은 대상을 찾아도 원문 전체가 부사다', () => {
    expect(resolveModifier({ text: '철수 조용히', targetResolved: true, group: '생각' })).toBe(
      '철수 조용히',
    )
  })

  it('감정표현은 어떤 원문이든 부사가 없다', () => {
    expect(
      resolveModifier({ text: '철수 크게', targetResolved: true, group: '감정표현' }),
    ).toBeUndefined()
    expect(
      resolveModifier({ text: '아무 말', targetResolved: false, group: '감정표현' }),
    ).toBeUndefined()
  })

  it('원문이 없으면 부사가 없다', () => {
    expect(resolveModifier({ targetResolved: false, group: '웃어' })).toBeUndefined()
    expect(resolveModifier({ targetResolved: true, group: '웃어' })).toBeUndefined()
  })

  it('공백만 있는 원문은 부사가 없다', () => {
    expect(resolveModifier({ text: '   ', targetResolved: false, group: '웃어' })).toBeUndefined()
    expect(resolveModifier({ text: '  ', targetResolved: true, group: '웃어' })).toBeUndefined()
  })

  it('서수 숫자는 첫 단어 뒤에 있으므로 부사에 남는다', () => {
    expect(resolveModifier({ text: '고블린 2', targetResolved: true, group: '찔러' })).toBe('2')
  })

  it('줄바꿈·제어문자는 normalizeChatText로 정규화한 결과를 쓴다', () => {
    expect(
      resolveModifier({ text: '철수\n아주\u0007크게', targetResolved: true, group: '웃어' }),
    ).toBe('아주 크게')
    expect(
      resolveModifier({ text: '\n철수  크게\r\n', targetResolved: false, group: '웃어' }),
    ).toBe('철수  크게')
  })

  it('대상 뒤 부사의 앞뒤 공백을 버린다', () => {
    expect(resolveModifier({ text: '철수   크게  ', targetResolved: true, group: '웃어' })).toBe(
      '크게',
    )
  })
})

describe('isTargetedBranch', () => {
  it('대상을 찾았고 대상 갈래가 있는 갈래면 true', () => {
    expect(isTargetedBranch('웃어', true)).toBe(true)
  })

  it('대상을 못 찾았으면 false', () => {
    expect(isTargetedBranch('웃어', false)).toBe(false)
  })

  it('부끄러·생각·감정표현은 대상을 찾아도 false', () => {
    expect(isTargetedBranch('부끄러', true)).toBe(false)
    expect(isTargetedBranch('생각', true)).toBe(false)
    expect(isTargetedBranch('감정표현', true)).toBe(false)
  })
})

describe('perspectiveOf', () => {
  const playerTarget = {
    kind: 'player',
    characterId: TARGET_ID,
    name: '영희',
    flags: NONE,
  } as const
  const creatureTarget = { kind: 'creature', name: '고블린' } as const

  it('행위자 본인은 actor', () => {
    expect(perspectiveOf(ACTOR_ID, ACTOR_ID, playerTarget)).toBe('actor')
    expect(perspectiveOf(ACTOR_ID, ACTOR_ID, undefined)).toBe('actor')
  })

  it('플레이어 대상 본인은 target', () => {
    expect(perspectiveOf(TARGET_ID, ACTOR_ID, playerTarget)).toBe('target')
  })

  it('그 밖의 수신자는 observer', () => {
    expect(perspectiveOf(OBSERVER_ID, ACTOR_ID, playerTarget)).toBe('observer')
    expect(perspectiveOf(OBSERVER_ID, ACTOR_ID, undefined)).toBe('observer')
  })

  it('몬스터 대상이면 행위자 외 전원 observer', () => {
    expect(perspectiveOf(OBSERVER_ID, ACTOR_ID, creatureTarget)).toBe('observer')
    expect(perspectiveOf(TARGET_ID, ACTOR_ID, creatureTarget)).toBe('observer')
    expect(perspectiveOf(ACTOR_ID, ACTOR_ID, creatureTarget)).toBe('actor')
  })
})

function input(over: Partial<ActedInput> = {}): ActedInput {
  return {
    action: '웃어',
    group: '웃어',
    actor: { characterId: ACTOR_ID, name: '철수', flags: NONE },
    target: { kind: 'player', characterId: TARGET_ID, name: '영희', flags: NONE },
    targeted: true,
    ...over,
  }
}

function flagsOf(table: Record<string, string>): (id: string) => string {
  return (id) => table[id] ?? NONE
}

describe('buildActedEvent — 시점과 대상 필드', () => {
  const deps = { resolveActorFlags: flagsOf({}) }

  it('대상 갈래면 세 시점 모두 target을 싣고 스키마를 통과한다', () => {
    const recipients = [
      [ACTOR_ID, 'actor'],
      [TARGET_ID, 'target'],
      [OBSERVER_ID, 'observer'],
    ] as const
    for (const [id, perspective] of recipients) {
      const event = buildActedEvent(input({ modifier: '크게' }), id, deps)
      expect(event).toEqual({
        type: 'chat:acted',
        action: '웃어',
        perspective,
        actorCharacterId: ACTOR_ID,
        actorName: '철수',
        target: { kind: 'player', name: '영희' },
        modifier: '크게',
      })
      expect(() => chatActedEventSchema.parse(event)).not.toThrow()
    }
  })

  it('무대상 갈래면 target을 싣지 않고 대상 본인도 observer다', () => {
    const event = buildActedEvent(input({ target: undefined, targeted: false }), OBSERVER_ID, deps)
    expect(event).not.toHaveProperty('target')
    expect(event.perspective).toBe('observer')
    expect(() => chatActedEventSchema.parse(event)).not.toThrow()
  })

  it('부끄러 + 대상 찾음이면 target이 없고 대상 본인은 observer다', () => {
    const shy = input({ action: '부끄러', group: '부끄러', targeted: false })
    for (const id of [ACTOR_ID, TARGET_ID, OBSERVER_ID]) {
      const event = buildActedEvent(shy, id, deps)
      expect(event).not.toHaveProperty('target')
      expect(() => chatActedEventSchema.parse(event)).not.toThrow()
    }
    expect(buildActedEvent(shy, TARGET_ID, deps).perspective).toBe('observer')
  })

  it('targeted가 true여도 대상 갈래가 없는 갈래면 target을 싣지 않는다', () => {
    const shy = input({ action: '부끄러', group: '부끄러', targeted: true })
    expect(buildActedEvent(shy, TARGET_ID, deps)).not.toHaveProperty('target')
  })

  it('modifier가 없으면 키가 없다', () => {
    const event = buildActedEvent(input(), ACTOR_ID, deps)
    expect(event).not.toHaveProperty('modifier')
  })

  it('별칭 동사는 action에 그대로 싣는다', () => {
    const event = buildActedEvent(input({ action: '껴안아', group: '안아' }), ACTOR_ID, deps)
    expect(event.action).toBe('껴안아')
  })

  it('몬스터 대상은 kind creature로 싣고 행위자 외 전원 observer다', () => {
    const creature = input({ target: { kind: 'creature', name: '고블린' } })
    const actor = buildActedEvent(creature, ACTOR_ID, deps)
    const observer = buildActedEvent(creature, OBSERVER_ID, deps)
    expect(actor.target).toEqual({ kind: 'creature', name: '고블린' })
    expect(actor.perspective).toBe('actor')
    expect(observer.perspective).toBe('observer')
    expect(() => chatActedEventSchema.parse(actor)).not.toThrow()
    expect(() => chatActedEventSchema.parse(observer)).not.toThrow()
  })
})

describe('buildActedEvent — 이름 가림', () => {
  it('투명 행위자는 PDINVI 없는 관찰자에게 null 쌍이다', () => {
    const resolveActorFlags = flagsOf({ [ACTOR_ID]: INVIS })
    const event = buildActedEvent(
      input({ actor: { characterId: ACTOR_ID, name: '철수', flags: INVIS } }),
      OBSERVER_ID,
      { resolveActorFlags },
    )
    expect(event.actorCharacterId).toBeNull()
    expect(event.actorName).toBeNull()
    expect(() => chatActedEventSchema.parse(event)).not.toThrow()
  })

  it('투명 행위자는 PDINVI 관찰자와 행위자 본인에게 이름이 보인다', () => {
    const resolveActorFlags = flagsOf({ [ACTOR_ID]: INVIS, [OBSERVER_ID]: DETECT })
    const invisibleActor = input({ actor: { characterId: ACTOR_ID, name: '철수', flags: INVIS } })
    const toObserver = buildActedEvent(invisibleActor, OBSERVER_ID, { resolveActorFlags })
    const toSelf = buildActedEvent(invisibleActor, ACTOR_ID, { resolveActorFlags })
    expect(toObserver.actorName).toBe('철수')
    expect(toObserver.actorCharacterId).toBe(ACTOR_ID)
    expect(toSelf.actorName).toBe('철수')
    expect(() => chatActedEventSchema.parse(toSelf)).not.toThrow()
  })

  it('투명 행위자는 PDINVI 없는 대상에게도 가려진다', () => {
    const event = buildActedEvent(
      input({ actor: { characterId: ACTOR_ID, name: '철수', flags: INVIS } }),
      TARGET_ID,
      { resolveActorFlags: flagsOf({}) },
    )
    expect(event.perspective).toBe('target')
    expect(event.actorName).toBeNull()
  })

  it('투명 플레이어 대상은 PDINVI 없는 관찰자에게 name null이다', () => {
    const invisibleTarget = input({
      target: { kind: 'player', characterId: TARGET_ID, name: '영희', flags: INVIS },
    })
    const event = buildActedEvent(invisibleTarget, OBSERVER_ID, {
      resolveActorFlags: flagsOf({}),
    })
    expect(event.target).toEqual({ kind: 'player', name: null })
    expect(() => chatActedEventSchema.parse(event)).not.toThrow()
  })

  it('투명 플레이어 대상은 행위자·대상 본인·PDINVI 관찰자에게 이름이 보인다', () => {
    const resolveActorFlags = vi.fn(flagsOf({ [OBSERVER_ID]: DETECT }))
    const invisibleTarget = input({
      target: { kind: 'player', characterId: TARGET_ID, name: '영희', flags: INVIS },
    })
    for (const id of [ACTOR_ID, TARGET_ID, OBSERVER_ID]) {
      const event = buildActedEvent(invisibleTarget, id, { resolveActorFlags })
      expect(event.target).toEqual({ kind: 'player', name: '영희' })
    }
    // 행위자·대상 본인의 flags는 읽지 않는다.
    expect(resolveActorFlags).not.toHaveBeenCalledWith(ACTOR_ID)
    expect(resolveActorFlags).not.toHaveBeenCalledWith(TARGET_ID)
  })

  it('몬스터 대상 이름은 가리지 않는다', () => {
    const event = buildActedEvent(
      input({ target: { kind: 'creature', name: '고블린' } }),
      OBSERVER_ID,
      { resolveActorFlags: flagsOf({}) },
    )
    expect(event.target).toEqual({ kind: 'creature', name: '고블린' })
  })

  it('행위자·대상이 투명이 아니면 수신자 flags를 읽지 않는다', () => {
    const resolveActorFlags = vi.fn(flagsOf({}))
    buildActedEvent(input(), OBSERVER_ID, { resolveActorFlags })
    expect(resolveActorFlags).not.toHaveBeenCalled()
  })

  it('행위자 flags는 입력값을 쓰고 리졸버로 다시 읽지 않는다', () => {
    const resolveActorFlags = vi.fn(flagsOf({ [ACTOR_ID]: NONE }))
    const event = buildActedEvent(
      input({ actor: { characterId: ACTOR_ID, name: '철수', flags: INVIS } }),
      OBSERVER_ID,
      { resolveActorFlags },
    )
    expect(event.actorName).toBeNull()
    expect(resolveActorFlags).toHaveBeenCalledTimes(1)
    expect(resolveActorFlags).toHaveBeenCalledWith(OBSERVER_ID)
  })

  it('가림 판정이 던지면 그 수신자에게만 이름을 가리고 로그를 남긴다(fail-closed)', () => {
    const logError = vi.fn()
    const resolveActorFlags = (id: string): string => {
      if (id === OBSERVER_ID) throw new Error('flags 합성 실패')
      return NONE
    }
    const both = input({
      actor: { characterId: ACTOR_ID, name: '철수', flags: INVIS },
      target: { kind: 'player', characterId: TARGET_ID, name: '영희', flags: INVIS },
    })
    const failed = buildActedEvent(both, OBSERVER_ID, { resolveActorFlags, logError })
    expect(failed.actorCharacterId).toBeNull()
    expect(failed.actorName).toBeNull()
    expect(failed.target).toEqual({ kind: 'player', name: null })
    expect(() => chatActedEventSchema.parse(failed)).not.toThrow()
    expect(logError).toHaveBeenCalledTimes(1)
    expect(logError.mock.calls[0]?.[0]).toMatchObject({
      characterId: OBSERVER_ID,
      actorId: ACTOR_ID,
    })

    const other = buildActedEvent(both, 'observer-2', {
      resolveActorFlags: flagsOf({ 'observer-2': DETECT }),
    })
    expect(other.actorName).toBe('철수')
    expect(other.target).toEqual({ kind: 'player', name: '영희' })
  })

  it('logError가 없어도 가림 판정 예외를 삼키고 가린다', () => {
    const event = buildActedEvent(
      input({ actor: { characterId: ACTOR_ID, name: '철수', flags: INVIS } }),
      OBSERVER_ID,
      {
        resolveActorFlags: () => {
          throw new Error('boom')
        },
      },
    )
    expect(event.actorName).toBeNull()
  })
})
