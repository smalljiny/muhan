import { describe, it, expect, vi, beforeEach } from 'vitest'
import { serverEventSchema } from 'shared'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { F_ISSET, MBEFUD, MENONL, MMALES, MMGONL, MUNKIL, PHIDDN } from '../../world/hexFlags.js'
import { makeFragileCreature, receivedByOthers, statsCalls } from './attack.testutil.js'
import {
  ACTOR,
  CARETAKER,
  FIGHTER,
  NOW,
  PRIOR_ATTACK_AT,
  SINVIS_KEY,
  THIEF,
  arrange,
  barbarian,
  makeWeapon,
  observerEvents,
  rejected,
  stateOf,
  thief,
  tough,
  types,
} from './meleeSkillCreature.testutil.js'

/**
 * 직업 전투 기술 몬스터 대상 실행 모듈(melee-attack-skills 스펙 §3.3 실행 순서표, Story 5).
 *
 * 입력은 사전 단계(클래스·실명·무기·대기·대상·적대·MUNKIL(기습)·매혹2)를 모두 통과한 준비값이다 — 실행 단계
 * 거부는 사전 단계 통과 입력으로만 만든다(다층 guard 원칙). 라이브·전투 레지스트리·원장·사망 seam·투명 해제는
 * 근접 공격 하네스(`attack.testutil.ts`)의 실 구현을 쓰고, 굴림은 스크립트 rng로 순서·범위·개수를 고정한다.
 */

// 하네스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싼다(실 구현 위임).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

// ── 기습 ───────────────────────────────────────────────────────────────────

describe('기습(backstab) — command7.c:428-520', () => {
  it('투명 해제 → 재조립·등록 → 대기(민첩 19 → 1) → 적대 → 은신 해제 → 굴림 1d20·mdice·mrand(20,35)', () => {
    const r = arrange('backstab', {
      character: thief(),
      creature: tough(),
      inventory: [makeWeapon()],
      rolls: [20, 4, 30],
    })

    const events = r.exec()

    expect(types(events)).toEqual(['world:unveiled', 'skill:meleeResult', 'character:stats'])
    expect(events[0]).toMatchObject({ type: 'world:unveiled', cause: 'skill' })
    expect(events[1]).toEqual({
      type: 'skill:meleeResult',
      skill: 'backstab',
      target: { kind: 'creature', instanceId: '1:c0', name: '고블린' },
      succeeded: true,
      damage: 12,
      died: false,
      targetHealth: null,
    })
    for (const e of events) expect(serverEventSchema.safeParse(e).success).toBe(true)
    expect(r.h.releaseInvisibility).toHaveBeenCalledWith(ACTOR, 'skill')
    expect(r.h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(r.h.liveRegistry.get(ACTOR)?.character.hidden).toBeNull()
    expect(F_ISSET(stateOf(r.h).flags, PHIDDN)).toBe(false)
    expect(stateOf(r.h).nextAttackAt).toBe(NOW + 1)
    expect(r.creature.enemies).toEqual([ACTOR])
    expect(r.creature.hpcur).toBe(500 - 12)
    expect(r.h.ledgers.for('1:c0').get(ACTOR)).toBe(12)
    expect(r.calls).toEqual([
      [1, 20],
      [1, 4],
      [20, 35],
    ])
  })

  it('민첩 18이면 nextAttackAt = now + 2', () => {
    const r = arrange('backstab', {
      character: thief({ stats: [16, 18, 12, 10, 14] }),
      creature: tough(),
      inventory: [makeWeapon()],
      rolls: [20, 4, 30],
    })
    r.exec()
    expect(stateOf(r.h).nextAttackAt).toBe(NOW + 2)
  })

  it('비은신이면 1d20 20에서도 빗맞음이고 nextAttackAt = now + interval*3', () => {
    const r = arrange('backstab', {
      character: thief({ hidden: null, buffs: {} }),
      creature: tough(),
      inventory: [makeWeapon()],
      rolls: [20],
    })

    const events = r.exec()

    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats'])
    expect(events[0]).toMatchObject({ succeeded: false, damage: 0, died: false })
    expect(stateOf(r.h).nextAttackAt).toBe(NOW + 3)
    expect(r.creature.hpcur).toBe(500)
    expect(r.calls).toEqual([[1, 20]])
  })

  it.each([
    {
      line: 'command7.c:443-446',
      flag: MMGONL,
      adjustment: 5,
      cls: THIEF,
      message: '당신의 무기는 고블린에게는 아무 소용이 없습니다.',
    },
    {
      line: 'command7.c:447-453',
      flag: MENONL,
      adjustment: 0,
      cls: CARETAKER,
      message: '당신의 무기는 고블린에게 아무 소용이 없습니다.',
    },
  ])(
    '$line 거부 — [lead, error]만, 적대 등록·대기 소모·은신 유지·관찰자 없음·stats 없음(OQ1·OQ7)',
    ({ flag, adjustment, cls, message }) => {
      const r = arrange('backstab', {
        character: thief({ class: cls }),
        creature: tough({ flags: flagsHex(flag) }),
        inventory: [makeWeapon({ adjustment })],
      })

      const events = r.exec()

      expect(types(events)).toEqual(['world:unveiled', 'error'])
      expect(events[1]).toEqual(rejected(message))
      expect(r.creature.enemies).toEqual([ACTOR])
      expect(stateOf(r.h).nextAttackAt).toBe(NOW + 1)
      expect(r.h.releaseStealth).not.toHaveBeenCalled()
      expect(r.h.liveRegistry.get(ACTOR)?.character.hidden).toEqual({ until: NOW + 30 })
      expect(observerEvents(r.h).filter((e) => e.type === 'skill:meleeObserved')).toEqual([])
      expect(statsCalls(r.h.sendToCharacter)).toEqual([])
      expect(r.calls).toEqual([])
    },
  )

  it('MENONL이어도 무기 adjustment ≥ 1이면 통과해 굴린다', () => {
    const r = arrange('backstab', {
      character: thief(),
      creature: tough({ flags: flagsHex(MENONL) }),
      inventory: [makeWeapon({ adjustment: 1 })],
      rolls: [1],
    })
    const events = r.exec()
    expect(types(events)).toEqual(['world:unveiled', 'skill:meleeResult', 'character:stats'])
    expect(r.calls).toEqual([[1, 20]])
  })
})

// ── 교란 ───────────────────────────────────────────────────────────────────

describe('교란(circle) — command8.c:422-473', () => {
  it('MUNKIL — 해제 뒤 거부, [unveiled, error], revealed 송신, 대기 미소모, 적대 미등록(OQ4)', () => {
    const r = arrange('circle', {
      character: barbarian({
        hidden: { until: NOW + 30 },
        buffs: { [SINVIS_KEY]: { until: NOW + 30 } },
      }),
      creature: tough({ flags: flagsHex(MUNKIL) }),
    })

    const events = r.exec()

    expect(types(events)).toEqual(['world:unveiled', 'error'])
    expect(events[0]).toMatchObject({ cause: 'skill' })
    expect(events[1]).toEqual(rejected('당신은 그녀를 해칠수 없습니다.'))
    expect(r.h.broadcastVisibility).toHaveBeenCalledWith(
      r.h.room,
      { characterId: ACTOR },
      'revealed',
    )
    expect(r.h.liveRegistry.get(ACTOR)?.character.hidden).toBeNull()
    expect(stateOf(r.h).nextAttackAt).toBe(PRIOR_ATTACK_AT)
    expect(r.creature.enemies).toEqual([])
    expect(statsCalls(r.h.sendToCharacter)).toEqual([])
    expect(r.calls).toEqual([])
  })

  it('성공 — MBEFUD·befuddledUntil = now + 지속(권법가 6~9), nextAttackAt = now + 2, damage 0', () => {
    const r = arrange('circle', { character: barbarian(), creature: tough(), rolls: [1, 7] })

    const events = r.exec()

    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats'])
    expect(events[0]).toMatchObject({ skill: 'circle', succeeded: true, damage: 0, died: false })
    expect(F_ISSET(r.creature.flags, MBEFUD)).toBe(true)
    expect(r.creature.befuddledUntil).toBe(NOW + 7)
    expect(stateOf(r.h).nextAttackAt).toBe(NOW + 2)
    expect(r.creature.enemies).toEqual([ACTOR])
    expect(r.creature.hpcur).toBe(500)
    expect(r.calls).toEqual([
      [1, 100],
      [6, 9],
    ])
  })

  it('검사 성공 지속은 mrand(6,12)', () => {
    const r = arrange('circle', {
      character: barbarian({ class: FIGHTER }),
      creature: tough(),
      rolls: [1, 12],
    })
    r.exec()
    expect(r.creature.befuddledUntil).toBe(NOW + 12)
    expect(r.calls).toEqual([
      [1, 100],
      [6, 12],
    ])
  })

  it('실패 — nextAttackAt = now + 3, 혼동 없음, 적대 등록, character:stats 있음(OQ7)', () => {
    const r = arrange('circle', { character: barbarian(), creature: tough(), rolls: [100] })

    const events = r.exec()

    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats'])
    expect(events[0]).toMatchObject({ succeeded: false, damage: 0, died: false })
    expect(F_ISSET(r.creature.flags, MBEFUD)).toBe(false)
    expect(stateOf(r.h).nextAttackAt).toBe(NOW + 3)
    expect(r.creature.enemies).toEqual([ACTOR])
    expect(observerEvents(r.h)).toEqual([
      expect.objectContaining({ type: 'skill:meleeObserved', skill: 'circle', succeeded: false }),
    ])
  })
})

// ── 차기 ───────────────────────────────────────────────────────────────────

describe('차기(kick) — command8.c:1240-1332', () => {
  it('실패 — nextKickAt = now + 2, nextAttackAt 불변', () => {
    const r = arrange('kick', { character: barbarian(), creature: tough(), rolls: [100] })

    const events = r.exec()

    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats'])
    expect(events[0]).toMatchObject({ skill: 'kick', succeeded: false, damage: 0 })
    expect(stateOf(r.h).nextKickAt).toBe(NOW + 2)
    expect(stateOf(r.h).nextAttackAt).toBe(PRIOR_ATTACK_AT)
    expect(r.creature.enemies).toEqual([ACTOR])
  })

  it('명중 — 굴림 1d100 → 1d20 → mdice(자기), 피해 ×8, nextKickAt = now + 3', () => {
    // 권법가 2d3+1: 3+3+1 = 7 → ×8 = 56.
    const r = arrange('kick', { character: barbarian(), creature: tough(), rolls: [1, 20, 3, 3] })

    const events = r.exec()

    expect(events[0]).toMatchObject({ succeeded: true, damage: 56, died: false })
    expect(r.creature.hpcur).toBe(500 - 56)
    expect(r.h.ledgers.for('1:c0').get(ACTOR)).toBe(56)
    expect(stateOf(r.h).nextKickAt).toBe(NOW + 3)
    expect(stateOf(r.h).nextAttackAt).toBe(PRIOR_ATTACK_AT)
    expect(F_ISSET(r.creature.flags, MBEFUD)).toBe(false)
    expect(r.calls).toEqual([
      [1, 100],
      [1, 20],
      [1, 3],
      [1, 3],
    ])
  })

  it('첫 사용(미등록 전투상태)도 nextKickAt을 쓴다', () => {
    const r = arrange('kick', { character: barbarian(), creature: tough(), rolls: [100] })
    r.exec({ registered: undefined })
    expect(stateOf(r.h).nextKickAt).toBe(NOW + 2)
  })

  it('command8.c:1251-1255 MUNKIL 거부 — 대명사 MMALES, nextKickAt 소모, 적대 미등록', () => {
    const r = arrange('kick', {
      character: barbarian(),
      creature: tough({ flags: flagsHex(MUNKIL, MMALES) }),
    })
    const events = r.exec()
    expect(events).toEqual([rejected('당신은 그를 해칠 수 없습니다.')])
    expect(stateOf(r.h).nextKickAt).toBe(NOW + 2)
    expect(r.creature.enemies).toEqual([])
  })

  it('command8.c:1256-1260 MMGONL 거부', () => {
    const r = arrange('kick', {
      character: barbarian(),
      creature: tough({ flags: flagsHex(MMGONL) }),
    })
    expect(r.exec()).toEqual([rejected('당신의 공격이 고블린에게 아무소용이 없는듯 합니다.')])
  })

  it('command8.c:1261-1268 MENONL은 class < CARETAKER일 때만 거부', () => {
    const low = arrange('kick', {
      character: barbarian(),
      creature: tough({ flags: flagsHex(MENONL) }),
    })
    expect(low.exec()).toEqual([rejected('당신의 공격이 고블린에게 아무 소용이 없는듯 합니다.')])
    expect(low.creature.enemies).toEqual([])
    expect(stateOf(low.h).nextKickAt).toBe(NOW + 2)

    const caretaker = arrange('kick', {
      character: barbarian({ class: CARETAKER }),
      creature: tough({ flags: flagsHex(MENONL) }),
      rolls: [100],
    })
    expect(types(caretaker.exec())).toEqual(['skill:meleeResult', 'character:stats'])
    expect(caretaker.creature.enemies).toEqual([ACTOR])
  })
})

// ── 대상의 체력 막대 ────────────────────────────────────────────────────────

describe('대상의 체력 막대 — 차기만 싣는다(command8.c:1301)', () => {
  it('차기 명중 — 공격자만 피해를 뺀 체력의 막대를 받는다', () => {
    // 피해 56: 500 → 444는 15칸에서 14칸이 된다.
    const r = arrange('kick', { character: barbarian(), creature: tough(), rolls: [1, 20, 3, 3] })

    const events = r.exec()

    expect(r.creature.hpcur).toBe(444)
    expect(events[0]).toMatchObject({ damage: 56, targetHealth: { cells: 14, tier: 'cyan' } })
    const others = receivedByOthers(r.h.sendToCharacter, ACTOR)
    expect(others.length).toBeGreaterThan(0)
    expect(JSON.stringify(others)).not.toContain('targetHealth')
  })

  it('차기 실패는 null이다', () => {
    const r = arrange('kick', { character: barbarian(), creature: tough(), rolls: [100] })

    expect(r.exec()[0]).toMatchObject({ succeeded: false, targetHealth: null })
  })

  it('차기로 처치하면 빈 막대다', () => {
    const r = arrange('kick', {
      character: barbarian(),
      creature: makeFragileCreature({ armor: 80 }),
      rolls: [1, 20, 1, 1],
    })

    expect(r.exec()[0]).toMatchObject({ died: true, targetHealth: { cells: 0, tier: 'red' } })
  })

  it.each([
    ['backstab', thief({ buffs: {} }), [20, 4, 30]],
    ['circle', barbarian(), [1, 7]],
    ['bash', barbarian(), [1, 20, 6, 3, 3, 40]],
  ] as const)('%s는 성공해도 null이다', (skill, character, rolls) => {
    const r = arrange(skill, {
      character,
      creature: tough(),
      inventory: skill === 'backstab' ? [makeWeapon()] : [],
      rolls,
    })

    expect(r.exec()[0]).toMatchObject({ skill, succeeded: true, targetHealth: null })
  })
})
