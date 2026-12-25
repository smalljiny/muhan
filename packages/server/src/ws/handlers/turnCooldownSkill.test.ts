import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ClientCommand } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { FIGHTER, INVINCIBLE, PALADIN } from '../../combat/constants.js'
import type { TurnCooldownSkill } from '../../combat/turnCooldownSkill.js'
import { actor } from './attack.testutil.js'
import {
  ACTOR,
  CMD_ID,
  FAIL,
  OBSERVER_NAME,
  SKILLS,
  SKILL_CLASS,
  arrange,
  caster,
  eligibleTarget,
  eventOf,
  expectPreRejected,
  goblin,
  invisibleCaster,
  skeleton,
  snapshot,
  expectUntouched,
  rejected,
  types,
} from './turnCooldownSkill.testutil.js'

/**
 * 직업 대기 공유 기술 핸들러 — 사전 단계(읽기만)와 단계 순서(turn-cooldown-skills 스펙 §3.3, D1·D3·D17).
 *
 * 다층 guard 원칙 — 각 거부 케이스는 앞 단계를 모두 통과하는 입력으로 쓴다. 사전 거부는 `error{rule_rejected}`
 * 하나이고 투명·은신·대기·적대·등록 전투상태가 그대로이며 관찰자 통지·`character:stats`가 없다.
 */

// 하네스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싼다(실 구현 위임).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

/** 기술별 클래스 문구 — command7.c:1220·1325, magic3.c:176·303. */
const CLASS_TEXT: ReadonlyArray<readonly [TurnCooldownSkill, string]> = [
  ['magic_stop', '포졸만이 혈도봉쇄를 사용할수 있습니다.'], // command7.c:1220
  ['poison_mon', '자객만이 가능합니다.'], // command7.c:1325
  ['turn', '불제자와 무사만이 방혼술을 사용할수 있습니다.'], // magic3.c:176
  ['absorb', '도술사만이 흡성대법을 사용할수 있습니다.'], // magic3.c:303
]

const NO_CREATURE = '그런 괴물은 존재하지 않습니다.' // command7.c:1227·1333, magic3.c:185·312
const NOT_UNDEAD = '죽은 괴물에게만 사용가능합니다.' // magic3.c:191

describe('사전 단계 — 클래스', () => {
  it.each(CLASS_TEXT)(
    '%s: 허용되지 않는 클래스는 대상이 없어도 클래스 문구가 먼저다',
    (skill, text) => {
      const a = arrange({ character: invisibleCaster(FIGHTER) })
      expectPreRejected(a, skill, '없는괴물', text)
    },
  )

  it.each(SKILLS)('%s: 무적(class 9)은 클래스 단계를 통과한다', (skill) => {
    const a = arrange({
      character: caster(INVINCIBLE),
      creatures: [eligibleTarget(skill)],
      rolls: FAIL,
    })
    expect(types(a.send(skill))).toEqual(['skill:turnCooldownResult', 'character:stats'])
  })

  it('방혼술: 무사(class 6)도 쓸 수 있다', () => {
    const a = arrange({ character: caster(PALADIN), creatures: [skeleton()], rolls: FAIL })
    expect(eventOf(a.send('turn'), 'skill:turnCooldownResult').outcome).toBe('resisted')
  })

  it.each(SKILLS)('%s: 기술별 허용 클래스는 통과한다', (skill) => {
    const a = arrange({
      character: caster(SKILL_CLASS[skill]),
      creatures: [eligibleTarget(skill)],
      rolls: FAIL,
    })
    expect(eventOf(a.send(skill), 'skill:turnCooldownResult').skill).toBe(skill)
  })
})

describe('사전 단계 — 대상(몬스터만, D1)', () => {
  it.each(SKILLS)('%s: 방에 없는 이름은 "그런 괴물은 존재하지 않습니다."', (skill) => {
    const a = arrange({ character: invisibleCaster(SKILL_CLASS[skill]) })
    expectPreRejected(a, skill, '없는괴물', NO_CREATURE)
  })

  it.each(SKILLS)('%s: 같은 방 사람 이름만 맞으면 몬스터가 아니라 거부한다', (skill) => {
    const a = arrange({ character: invisibleCaster(SKILL_CLASS[skill]) })
    expectPreRejected(a, skill, OBSERVER_NAME, NO_CREATURE)
  })

  it('서수 지정 — 같은 이름 둘째 몬스터를 지목한다', () => {
    const first = goblin({ instanceId: '1:c0' })
    const second = goblin({ instanceId: '1:c1' })
    const a = arrange({
      character: caster(SKILL_CLASS.absorb),
      creatures: [first, second],
      rolls: FAIL,
    })
    const result = eventOf(a.send('absorb', '고블린', 2), 'skill:turnCooldownResult')
    expect(result.target).toEqual({ instanceId: '1:c1', name: '고블린' })
    expect(second.enemies).toEqual([ACTOR])
    expect(first.enemies).toEqual([])
  })

  it('서수가 몬스터 수를 넘으면 대상 없음', () => {
    const a = arrange({ character: caster(SKILL_CLASS.absorb) })
    expectPreRejected(a, 'absorb', '고블린', NO_CREATURE, 2)
  })
})

describe('사전 단계 — 방혼술 언데드 검사', () => {
  it('비언데드 대상 → "죽은 괴물에게만 사용가능합니다.", 투명이 유지된다(사전 = 읽기만, D3)', () => {
    const a = arrange({ character: invisibleCaster(SKILL_CLASS.turn, { hidden: true }) })
    expectPreRejected(a, 'turn', '고블린', NOT_UNDEAD)
    expect(a.h.liveRegistry.get(ACTOR)?.character.buffs).not.toEqual({})
  })

  it('언데드 검사는 클래스 뒤 — 허용되지 않는 클래스 + 비언데드는 클래스 문구', () => {
    const a = arrange({ character: caster(FIGHTER) })
    expectPreRejected(a, 'turn', '고블린', '불제자와 무사만이 방혼술을 사용할수 있습니다.')
  })

  it('언데드 검사는 대상 뒤 — 없는 대상은 대상 없음 문구', () => {
    const a = arrange({ character: caster(SKILL_CLASS.turn) })
    expectPreRejected(a, 'turn', '없는괴물', NO_CREATURE)
  })

  it.each(['magic_stop', 'poison_mon', 'absorb'] as const)(
    '%s: 언데드 검사가 없어 비언데드 대상도 실행한다',
    (skill) => {
      const a = arrange({ character: caster(SKILL_CLASS[skill]), rolls: FAIL })
      expect(eventOf(a.send(skill), 'skill:turnCooldownResult').outcome).toBe('resisted')
    },
  )
})

describe('사전 단계 — 공통 전처리', () => {
  it('사전 거부 응답은 error 하나이고 id를 반향한다', () => {
    const a = arrange({ character: caster(FIGHTER) })
    const before = snapshot(a)
    const events = a.send('absorb')
    expect(events).toEqual([rejected('도술사만이 흡성대법을 사용할수 있습니다.')])
    expect(events[0]).toMatchObject({ correlationId: CMD_ID })
    expectUntouched(a, before)
  })

  it('미등록(첫 사용) 상태의 사전 거부는 전투상태를 등록하지 않는다', () => {
    const a = arrange({ character: caster(SKILL_CLASS.turn), carry: null })
    expectPreRejected(a, 'turn', '고블린', NOT_UNDEAD)
    expect(a.h.combatRegistry.get(ACTOR)).toBeUndefined()
  })

  it('라이브 미등록 → error{internal}', () => {
    const a = arrange({ character: caster(SKILL_CLASS.absorb) })
    a.h.liveGet.mockReturnValue(undefined)
    const events = a.send('absorb')
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: CMD_ID })
    expect(a.register).not.toHaveBeenCalled()
  })

  it('방 미해석 → error{internal}', () => {
    const a = arrange({ character: caster(SKILL_CLASS.absorb), roomless: true })
    const events = a.send('absorb')
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: CMD_ID })
  })

  it('명령당 시각 1회·flags 합성 1회(사전 거부)', () => {
    const a = arrange({ character: caster(SKILL_CLASS.turn) })
    a.send('turn', '고블린')
    expect(a.h.nowFn).toHaveBeenCalledTimes(1)
    expect(vi.mocked(composeCharacterFlags)).toHaveBeenCalledTimes(1)
  })

  it('명령당 시각 1회(실행 끝까지)', () => {
    const a = arrange({ character: caster(SKILL_CLASS.absorb), rolls: FAIL })
    a.send('absorb')
    expect(a.h.nowFn).toHaveBeenCalledTimes(1)
  })

  it('다른 명령 타입은 undefined(라우터는 skill:turnCooldown에만 연결한다)', () => {
    const a = arrange({ character: caster(SKILL_CLASS.absorb) })
    const other: ClientCommand = { type: 'skill:melee', skill: 'kick', target: '고블린' }
    expect(a.handler(other, actor)).toBeUndefined()
  })
})
