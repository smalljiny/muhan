import { describe, it, expect, vi, beforeEach } from 'vitest'
import { accumulateDamage } from '../../combat/enmity.js'
import { F_ISSET, MPOISN } from '../../world/hexFlags.js'
import { receivedBy, statsCalls } from './attack.testutil.js'
import { stateOf } from './meleeSkillCreature.testutil.js'
import {
  ACTOR,
  FAIL,
  NOW,
  OBSERVER,
  SKILL_CLASS,
  arrange,
  caster,
  eventOf,
  expectWireValid,
  goblin,
  skeleton,
  types,
} from './turnCooldownSkill.testutil.js'

/**
 * 직업 대기 공유 기술 핸들러 — 결과 적용·처치·통지(turn-cooldown-skills 스펙 §3.2·§3.3, D5~D7·D10·D17).
 *
 * 굴림 스크립트(첫 굴림 1 = 성공): 혈도봉쇄 `[1d100, mrand(25,100), 2×mrand(1,6)]`, 독살포 `[1d100, mrand(10,100),
 * 2×mrand(1,6)]`, 방혼술 `[1d100, 1d100]`(둘째 > 89면 소멸 — 신앙심 14, bonus 1), 흡성대법 `[1d100]`.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

const TARGET = { instanceId: '1:c0', name: '고블린' }
const SKELETON = { instanceId: '1:c0', name: '해골' }

describe('대상 상태(D5)', () => {
  it('독살포 성공 → 대상 flags에 MPOISN(16) 비트', () => {
    const target = goblin()
    const a = arrange({
      character: caster(SKILL_CLASS.poison_mon),
      creatures: [target],
      rolls: [1, 100, 1, 1],
    })
    const events = a.send('poison_mon')
    expect(eventOf(events, 'skill:turnCooldownResult')).toEqual({
      type: 'skill:turnCooldownResult',
      skill: 'poison_mon',
      target: TARGET,
      outcome: 'applied',
      damage: 0,
      died: false,
    })
    expect(F_ISSET(target.flags, MPOISN)).toBe(true)
    expect(target.hpcur).toBe(500)
    expect(a.scripted.remaining()).toBe(0)
  })

  it('독살포 실패 → MPOISN 없음', () => {
    const target = goblin()
    const a = arrange({
      character: caster(SKILL_CLASS.poison_mon),
      creatures: [target],
      rolls: FAIL,
    })
    expect(eventOf(a.send('poison_mon'), 'skill:turnCooldownResult').outcome).toBe('resisted')
    expect(F_ISSET(target.flags, MPOISN)).toBe(false)
  })

  it('독살포 피해 → MPOISN과 trunc(hpmax/3) 피해', () => {
    const target = goblin()
    const a = arrange({
      character: caster(SKILL_CLASS.poison_mon),
      creatures: [target],
      rolls: [1, 10, 1, 1],
    })
    const result = eventOf(a.send('poison_mon'), 'skill:turnCooldownResult')
    expect(result).toMatchObject({ outcome: 'damaged', damage: 166, died: false })
    expect(F_ISSET(target.flags, MPOISN)).toBe(true)
    expect(target.hpcur).toBe(334)
  })

  it('혈도봉쇄 성공 → 대상 flags·타이머 무변화(LT_SPELL 미기록)', () => {
    const target = goblin()
    const before = structuredClone(target)
    const a = arrange({
      character: caster(SKILL_CLASS.magic_stop),
      creatures: [target],
      rolls: [1, 100, 1, 1],
    })
    expect(eventOf(a.send('magic_stop'), 'skill:turnCooldownResult').outcome).toBe('applied')
    expect(target).toEqual({ ...before, enemies: [ACTOR] })
    expect(a.scripted.remaining()).toBe(0)
  })
})

describe('흡성대법 본인 HP/MP(D7)', () => {
  it('흡수 → 본인 hp가 최대치를 넘어 되쓰이고 character:stats.hpCurrent > hpMax', () => {
    const target = goblin()
    const a = arrange({ character: caster(SKILL_CLASS.absorb), creatures: [target], rolls: [1] })
    const events = a.send('absorb')
    expect(eventOf(events, 'skill:turnCooldownResult')).toMatchObject({
      outcome: 'damaged',
      damage: 200,
      died: false,
    })
    const stats = eventOf(events, 'character:stats')
    expect(stats.hpCurrent).toBe(242)
    expect(stats.hpCurrent > stats.hpMax).toBe(true)
    expect(a.h.liveRegistry.get(ACTOR)?.character.hpCurrent).toBe(242)
    expect(target.hpcur).toBe(300)
  })

  it('언데드 반동 → 본인 mp 0, 대상 hp 무변화', () => {
    const target = skeleton()
    const a = arrange({ character: caster(SKILL_CLASS.absorb), creatures: [target], rolls: [1] })
    const events = a.send('absorb')
    expect(eventOf(events, 'skill:turnCooldownResult')).toEqual({
      type: 'skill:turnCooldownResult',
      skill: 'absorb',
      target: SKELETON,
      outcome: 'backlash',
      damage: 0,
      died: false,
    })
    const stats = eventOf(events, 'character:stats')
    expect(stats.mpCurrent === 0).toBe(true)
    expect(stateOf(a.h).mpCurrent).toBe(0)
    expect(a.h.liveRegistry.get(ACTOR)?.character.mpCurrent).toBe(0)
    expect(target.hpcur).toBe(500)
  })
})

describe('사망 취소 상태 대상(D10)', () => {
  it('대상 hp < 1 → 굴림·피해·원장·사망 없이 resisted, 대기는 소모', () => {
    const target = goblin({ hpcur: 0 })
    const a = arrange({ character: caster(SKILL_CLASS.absorb), creatures: [target] })
    const events = a.send('absorb')
    expect(eventOf(events, 'skill:turnCooldownResult')).toMatchObject({
      outcome: 'resisted',
      damage: 0,
      died: false,
    })
    expect(a.scripted.consumed()).toEqual([])
    expect(a.fireCreatureDeath).not.toHaveBeenCalled()
    expect(a.h.ledgers.for(target.instanceId).size).toBe(0)
    expect(target.hpcur).toBe(0)
    expect(stateOf(a.h).nextTurnAt).toBe(NOW + 30)
  })
})

describe('처치', () => {
  const fragile = { hpmax: 10, hpcur: 10, experience: 100 }

  it('흡성대법 처치 — 사망 seam 1회, 본인 [result{died}, stats, world:room], 관찰자 [observed{died}, world:room]', () => {
    const target = goblin(fragile)
    const a = arrange({ character: caster(SKILL_CLASS.absorb), creatures: [target], rolls: [1] })
    const events = a.send('absorb')
    expect(types(events)).toEqual(['skill:turnCooldownResult', 'character:stats', 'world:room'])
    expect(eventOf(events, 'skill:turnCooldownResult')).toMatchObject({
      outcome: 'damaged',
      damage: 200,
      died: true,
    })
    expect(a.fireCreatureDeath).toHaveBeenCalledTimes(1)
    // 경험치는 사망 seam이 갱신한 재조회 문서에서 읽힌다.
    expect(eventOf(events, 'character:stats').experience).toBe(100)
    const observed = receivedBy(a.h.sendToCharacter, OBSERVER)
    expect(types(observed)).toEqual(['skill:turnCooldownObserved', 'world:room'])
    expect(observed[0]).toMatchObject({ died: true, outcome: 'damaged' })
    expectWireValid(events)
    expectWireValid(observed)
  })

  it('방혼술 소멸 — outcome destroyed, 와이어 damage 0(D6), died true', () => {
    const target = skeleton(fragile)
    const a = arrange({ character: caster(SKILL_CLASS.turn), creatures: [target], rolls: [1, 90] })
    const events = a.send('turn')
    expect(eventOf(events, 'skill:turnCooldownResult')).toEqual({
      type: 'skill:turnCooldownResult',
      skill: 'turn',
      target: SKELETON,
      outcome: 'destroyed',
      damage: 0,
      died: true,
    })
    expect(a.fireCreatureDeath).toHaveBeenCalledTimes(1)
    expect(types(events)).toEqual(['skill:turnCooldownResult', 'character:stats', 'world:room'])
    const observed = receivedBy(a.h.sendToCharacter, OBSERVER)
    expect(observed[0]).toMatchObject({ outcome: 'destroyed', damage: 0, died: true })
    expectWireValid(events)
    expectWireValid(observed)
  })

  it('방혼술 피해 처치 — hp 1이면 max(1, 0) = 1로 죽는다', () => {
    const target = skeleton({ hpmax: 10, hpcur: 1, experience: 100 })
    const a = arrange({ character: caster(SKILL_CLASS.turn), creatures: [target], rolls: [1, 1] })
    const result = eventOf(a.send('turn'), 'skill:turnCooldownResult')
    expect(result).toMatchObject({ outcome: 'damaged', damage: 1, died: true })
    expect(a.fireCreatureDeath).toHaveBeenCalledTimes(1)
  })

  it('독살포 피해 처치 — trunc(hpmax/3) ≥ hpcur', () => {
    const target = goblin({ hpmax: 30, hpcur: 10, experience: 100 })
    const a = arrange({
      character: caster(SKILL_CLASS.poison_mon),
      creatures: [target],
      rolls: [1, 10, 1, 1],
    })
    const events = a.send('poison_mon')
    expect(eventOf(events, 'skill:turnCooldownResult')).toMatchObject({
      outcome: 'damaged',
      damage: 10,
      died: true,
    })
    expect(a.fireCreatureDeath).toHaveBeenCalledTimes(1)
    expect(types(events)).toEqual(['skill:turnCooldownResult', 'character:stats', 'world:room'])
  })

  it('기여자 통지 — 원장의 다른 기여자가 character:stats를 받는다', () => {
    const target = goblin({ ...fragile, enemies: [OBSERVER] })
    const a = arrange({ character: caster(SKILL_CLASS.absorb), creatures: [target], rolls: [1] })
    accumulateDamage(a.h.ledgers.for(target.instanceId), OBSERVER, 5)
    a.send('absorb')
    expect(statsCalls(a.h.sendToCharacter).map(([id]) => id)).toContain(OBSERVER)
  })
})

describe('와이어 damage·수신자별 순서(§3.2)', () => {
  it('혈도봉쇄 급소가 hp 1 대상이면 damaged, damage 0, 생존', () => {
    const target = goblin({ hpcur: 1 })
    const a = arrange({
      character: caster(SKILL_CLASS.magic_stop),
      creatures: [target],
      rolls: [1, 25, 1, 1],
    })
    const events = a.send('magic_stop')
    expect(eventOf(events, 'skill:turnCooldownResult')).toMatchObject({
      outcome: 'damaged',
      damage: 0,
      died: false,
    })
    expect(target.hpcur).toBe(1)
    expect(a.fireCreatureDeath).not.toHaveBeenCalled()
    expectWireValid(events)
  })

  it('생존 시 관찰자는 skill:turnCooldownObserved 하나(actor·수치 포함, 대명사 없음)', () => {
    const a = arrange({ character: caster(SKILL_CLASS.poison_mon), rolls: [1, 10, 1, 1] })
    const events = a.send('poison_mon')
    expect(types(events)).toEqual(['skill:turnCooldownResult', 'character:stats'])
    const observed = receivedBy(a.h.sendToCharacter, OBSERVER)
    expect(observed).toEqual([
      {
        type: 'skill:turnCooldownObserved',
        skill: 'poison_mon',
        actor: { characterId: ACTOR, name: '공격자' },
        target: TARGET,
        outcome: 'damaged',
        damage: 166,
        died: false,
      },
    ])
    expectWireValid(events)
    expectWireValid(observed)
  })

  it('실패(resisted)에도 본인 결과·character:stats·관찰자 통지가 나간다(D17)', () => {
    const a = arrange({ character: caster(SKILL_CLASS.absorb), rolls: FAIL })
    const events = a.send('absorb')
    expect(types(events)).toEqual(['skill:turnCooldownResult', 'character:stats'])
    const observed = receivedBy(a.h.sendToCharacter, OBSERVER)
    expect(types(observed)).toEqual(['skill:turnCooldownObserved'])
    expect(observed[0]).toMatchObject({ outcome: 'resisted', damage: 0, died: false })
    expectWireValid(events)
  })
})
