import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { CombatStateCarry } from '../../combat/assemblePlayerCombatState.js'
import { INVINCIBLE } from '../../combat/constants.js'
import type { TurnCooldownSkill } from '../../combat/turnCooldownSkill.js'
import { F_ISSET, MMALES, MUNKIL, PHIDDN, PINVIS } from '../../world/hexFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { SINVIS_KEY, stateOf } from './meleeSkillCreature.testutil.js'
import {
  ACTOR,
  CARRY,
  FAIL,
  NOW,
  OBSERVER,
  SKILLS,
  SKILL_CLASS,
  arrange,
  caster,
  eligibleTarget,
  eventOf,
  goblin,
  hiddenCaster,
  invisibleCaster,
  rejected,
  skeleton,
  types,
  unveiled,
} from './turnCooldownSkill.testutil.js'
import { receivedBy } from './attack.testutil.js'

/**
 * 직업 대기 공유 기술 핸들러 — 실행 단계 순서와 대기 슬롯(turn-cooldown-skills 스펙 §3.3·§3.4, D8·D9·D11).
 *
 * 투명 해제 → 대기(LT_TURNS = `nextTurnAt`, 네 기술 공유) → MUNKIL → 등록·적대 → 대기 소모(`nextTurnAt = now +
 * 간격`, `nextAttackAt = max(기존, now + 1)`) 순서다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

/** LT_TURNS 간격(초) — command7.c:1253·1360, magic3.c:223·344. 기대값은 리터럴이다. */
const INTERVALS: ReadonlyArray<readonly [TurnCooldownSkill, number]> = [
  ['magic_stop', 20], // command7.c:1253
  ['poison_mon', 15], // command7.c:1360
  ['turn', 30], // magic3.c:223
  ['absorb', 30], // magic3.c:344
]
const INTERVAL_OF = Object.fromEntries(INTERVALS) as Record<TurnCooldownSkill, number>

const waitCarry = (nextTurnAt: number): CombatStateCarry => ({ ...CARRY, nextTurnAt })

describe('투명 해제가 대기보다 먼저(D11)', () => {
  it('대기 중 + 투명 → [world:unveiled{turnCooldown}, error(남은 초)]', () => {
    const a = arrange({
      character: invisibleCaster(SKILL_CLASS.magic_stop),
      carry: waitCarry(NOW + 10),
    })
    expect(a.send('magic_stop')).toEqual([unveiled(), rejected('10초동안 기다리세요.')])
    expect(a.h.releaseInvisibility).toHaveBeenCalledWith(ACTOR, 'turnCooldown')
    expect(F_ISSET(stateOf(a.h).flags, PINVIS)).toBe(false)
    expect(stateOf(a.h).nextTurnAt).toBe(NOW + 10)
    expect(a.creatures[0]?.enemies).toEqual([])
    expect(a.scripted.consumed()).toEqual([])
    // 관찰자는 해제 방송만 받는다 — 기술 통지·character:stats 없음(D17).
    expect(types(receivedBy(a.h.sendToCharacter, OBSERVER))).toEqual(['world:unveiled'])
  })

  it('투명이 아니면 대기 거부는 error 하나다', () => {
    const a = arrange({ character: caster(SKILL_CLASS.absorb), carry: waitCarry(NOW + 1) })
    expect(a.send('absorb')).toEqual([rejected('1초만 기다리세요.')])
    expect(a.h.sendToCharacter).not.toHaveBeenCalled()
  })
})

describe('대기 공유(LT_TURNS, D8)', () => {
  const pairs = SKILLS.flatMap((first) =>
    SKILLS.filter((second) => second !== first).map((second) => [first, second] as const),
  )

  it.each(pairs)('%s 직후 %s는 남은 초 문구로 거부된다', (first, second) => {
    const a = arrange({ character: caster(INVINCIBLE), creatures: [skeleton()], rolls: FAIL })
    expect(types(a.send(first))).toEqual(['skill:turnCooldownResult', 'character:stats'])
    const before = stateOf(a.h)
    expect(a.send(second)).toEqual([rejected(`${INTERVAL_OF[first]}초동안 기다리세요.`)])
    expect(stateOf(a.h)).toBe(before)
    expect(stateOf(a.h).nextTurnAt).toBe(NOW + INTERVAL_OF[first])
  })

  it.each(SKILLS)('%s: 첫 사용(전투상태 미등록)은 대기 없이 실행하고 등록한다', (skill) => {
    const a = arrange({
      character: caster(SKILL_CLASS[skill]),
      creatures: [eligibleTarget(skill)],
      rolls: FAIL,
      carry: null,
    })
    expect(eventOf(a.send(skill), 'skill:turnCooldownResult').outcome).toBe('resisted')
    expect(stateOf(a.h).nextTurnAt).toBe(NOW + INTERVAL_OF[skill])
  })

  it.each(INTERVALS)('%s: 대기 소모는 nextTurnAt = now + %i', (skill, interval) => {
    const a = arrange({
      character: caster(SKILL_CLASS[skill]),
      creatures: [eligibleTarget(skill)],
      rolls: FAIL,
    })
    a.send(skill)
    expect(stateOf(a.h).nextTurnAt).toBe(NOW + interval)
  })

  it('대기 끝 경계 — now = nextTurnAt − 1은 거부, now = nextTurnAt은 실행', () => {
    const a = arrange({ character: caster(SKILL_CLASS.poison_mon), rolls: [100, 100] })
    a.send('poison_mon')
    a.h.nowFn.mockReturnValue(NOW + 14)
    expect(a.send('poison_mon')).toEqual([rejected('1초만 기다리세요.')])
    a.h.nowFn.mockReturnValue(NOW + 15)
    expect(eventOf(a.send('poison_mon'), 'skill:turnCooldownResult').outcome).toBe('resisted')
    expect(stateOf(a.h).nextTurnAt).toBe(NOW + 30)
  })
})

describe('MUNKIL은 대기 뒤 — 미소모·미등록·미적대', () => {
  /** command7.c:1246·1353, magic3.c:214·335. */
  const UNKILLABLE: ReadonlyArray<readonly [TurnCooldownSkill, boolean, string]> = [
    ['magic_stop', true, '당신은 그의 혈도를 봉쇄할수 없습니다.'], // command7.c:1246
    ['magic_stop', false, '당신은 그녀의 혈도를 봉쇄할수 없습니다.'], // command7.c:1246
    ['poison_mon', true, '당신은 그를 중독시킬수 없습니다.'], // command7.c:1353
    ['poison_mon', false, '당신은 그녀를 중독시킬수 없습니다.'], // command7.c:1353
    ['turn', true, '당신은 그의 혼을 소멸시킬 수 없습니다.'], // magic3.c:214
    ['turn', false, '당신은 그녀의 혼을 소멸시킬 수 없습니다.'], // magic3.c:214
    ['absorb', true, '당신은 그의 기를 흡수할수 없습니다.'], // magic3.c:335
    ['absorb', false, '당신은 그녀의 기를 흡수할수 없습니다.'], // magic3.c:335
  ]

  const unkillable = (skill: TurnCooldownSkill, male: boolean) => {
    const bits = male ? [MUNKIL, MMALES] : [MUNKIL]
    return skill === 'turn' ? skeleton({}, bits) : goblin({ flags: flagsHex(...bits) })
  }

  it.each(UNKILLABLE)('%s (male=%s) → 무적 문구, 등록 상태 그대로', (skill, male, text) => {
    const target = unkillable(skill, male)
    const a = arrange({ character: caster(SKILL_CLASS[skill]), creatures: [target] })
    const before = stateOf(a.h)
    const copy = structuredClone(before)
    expect(a.send(skill)).toEqual([rejected(text)])
    expect(stateOf(a.h)).toBe(before)
    expect(stateOf(a.h)).toEqual(copy)
    expect(stateOf(a.h).nextTurnAt).toBeUndefined()
    expect(a.register).not.toHaveBeenCalled()
    expect(target.enemies).toEqual([])
    expect(a.scripted.consumed()).toEqual([])
    expect(a.h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('미등록 상태면 무적 거부 뒤에도 전투상태를 등록하지 않는다', () => {
    const target = unkillable('absorb', true)
    const a = arrange({ character: caster(SKILL_CLASS.absorb), creatures: [target], carry: null })
    expect(a.send('absorb')).toEqual([rejected('당신은 그의 기를 흡수할수 없습니다.')])
    expect(a.h.combatRegistry.get(ACTOR)).toBeUndefined()
    expect(target.enemies).toEqual([])
  })

  it('투명 + 무적 → [world:unveiled, error]', () => {
    const a = arrange({
      character: invisibleCaster(SKILL_CLASS.poison_mon),
      creatures: [unkillable('poison_mon', true)],
    })
    expect(a.send('poison_mon')).toEqual([unveiled(), rejected('당신은 그를 중독시킬수 없습니다.')])
  })
})

describe('대기 소모의 다른 슬롯', () => {
  it('LT_ATTCK — 소모 때 nextAttackAt = max(기존, now + 1)', () => {
    const a = arrange({ character: caster(SKILL_CLASS.absorb), rolls: FAIL })
    expect(stateOf(a.h).nextAttackAt).toBe(NOW - 50)
    a.send('absorb')
    expect(stateOf(a.h).nextAttackAt).toBe(NOW + 1)
  })

  it('LT_ATTCK — 기존 nextAttackAt이 now + 1보다 크면 줄이지 않는다(D9)', () => {
    const a = arrange({
      character: caster(SKILL_CLASS.absorb),
      rolls: FAIL,
      carry: { ...CARRY, nextAttackAt: NOW + 5 },
    })
    a.send('absorb')
    expect(stateOf(a.h).nextAttackAt).toBe(NOW + 5)
  })

  it('nextKickAt·nextCastAt은 바뀌지 않는다', () => {
    const a = arrange({
      character: caster(SKILL_CLASS.magic_stop),
      rolls: FAIL,
      carry: { ...CARRY, nextCastAt: NOW + 7 },
    })
    a.send('magic_stop')
    expect(stateOf(a.h).nextKickAt).toBe(NOW - 40)
    expect(stateOf(a.h).nextCastAt).toBe(NOW + 7)
  })

  it('은신(PHIDDN)은 풀지 않는다(D11)', () => {
    const a = arrange({ character: hiddenCaster(SKILL_CLASS.absorb), rolls: FAIL })
    const events = a.send('absorb')
    expect(types(events)).toEqual(['skill:turnCooldownResult', 'character:stats'])
    expect(a.h.releaseStealth).not.toHaveBeenCalled()
    expect(a.h.liveRegistry.get(ACTOR)?.character.hidden).toEqual({ until: NOW + 30 })
    expect(F_ISSET(stateOf(a.h).flags, PHIDDN)).toBe(true)
  })

  it('투명 해제 실행은 응답 선두에 world:unveiled를 싣고 대기를 소모한다', () => {
    const a = arrange({ character: invisibleCaster(SKILL_CLASS.absorb), rolls: FAIL })
    expect(types(a.send('absorb'))).toEqual([
      'world:unveiled',
      'skill:turnCooldownResult',
      'character:stats',
    ])
    expect(stateOf(a.h).nextTurnAt).toBe(NOW + 30)
    expect(F_ISSET(stateOf(a.h).flags, PINVIS)).toBe(false)
  })

  it('재조립 carry — 투명 해제가 재조립해도 소모한 nextTurnAt이 이어진다', () => {
    const a = arrange({ character: caster(SKILL_CLASS.absorb), rolls: FAIL })
    a.send('absorb')
    const consumed = stateOf(a.h)
    // 다시 투명해진다 — 다음 명령의 해제가 등록 상태를 재조립한다.
    const live = a.h.liveRegistry.get(ACTOR)
    if (live === undefined) throw new Error('라이브 미등록')
    a.h.liveRegistry.register({
      ...live,
      character: { ...live.character, buffs: { [SINVIS_KEY]: { until: NOW + 30 } } },
    })
    expect(a.send('absorb')).toEqual([unveiled(), rejected('30초동안 기다리세요.')])
    expect(stateOf(a.h)).not.toBe(consumed)
    expect(stateOf(a.h).nextTurnAt).toBe(NOW + 30)
  })
})
