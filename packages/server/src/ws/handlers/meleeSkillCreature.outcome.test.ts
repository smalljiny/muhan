import { describe, it, expect, vi, beforeEach } from 'vitest'
import { serverEventSchema } from 'shared'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { F_ISSET, MBEFUD, MENONL, MMGONL, MUNKIL, PHIDDN, PINVIS } from '../../world/hexFlags.js'
import { makeFragileCreature, statsCalls } from './attack.testutil.js'
import {
  ACTOR,
  CARRY,
  FIGHTER,
  NOW,
  OBSERVER,
  PRIOR_ATTACK_AT,
  SINVIS_KEY,
  arrange,
  barbarian,
  makeWeapon,
  observerEvents,
  rejected,
  stateOf,
  thief,
  tough,
  types,
  type Run,
} from './meleeSkillCreature.testutil.js'

/**
 * 직업 전투 기술 몬스터 대상 실행 — 맹공 굴림 순서, 피해 적용(운영진 상한·사망 취소 상태 D10), 처치(사망 seam·
 * 기여자·관찰자), 관찰자 대명사(OQ3), 무기 마모 미이식(D11), 되쓰기. 하네스는 `meleeSkillCreature.testutil.ts`.
 */

// 하네스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싼다(실 구현 위임).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

// ── 맹공 ───────────────────────────────────────────────────────────────────

describe('맹공(bash) — command8.c:575-699', () => {
  it('명중 — 굴림 1d100 → 1d20 → mrand(5,8) → mdice(자기) → 1d100, MBEFUD·피해·원장, nextAttackAt = now + 1', () => {
    // 권법가 자기 주사위 2d3+1: 3+3+1 = 7 → 맨손 ×3 = 21, 권법가 굴림 40(≤ 50) → 그대로.
    const r = arrange('bash', {
      character: barbarian(),
      creature: tough(),
      rolls: [1, 20, 6, 3, 3, 40],
    })

    const events = r.exec()

    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats'])
    expect(events[0]).toMatchObject({ skill: 'bash', succeeded: true, damage: 21, died: false })
    expect(F_ISSET(r.creature.flags, MBEFUD)).toBe(true)
    expect(r.creature.befuddledUntil).toBe(NOW + 6)
    expect(r.creature.hpcur).toBe(500 - 21)
    expect(r.h.ledgers.for('1:c0').get(ACTOR)).toBe(21)
    expect(stateOf(r.h).nextAttackAt).toBe(NOW + 1)
    expect(r.creature.enemies).toEqual([ACTOR])
    expect(r.calls).toEqual([
      [1, 100],
      [1, 20],
      [5, 8],
      [1, 3],
      [1, 3],
      [1, 100],
    ])
  })

  it('검사 — 원장 m은 max 보정 전 값, 피해는 max(trunc(hp/4), n)', () => {
    // 무기 1d4: 4 → trunc(4*1.5) = 6, 검사 굴림 40 → 그대로. 원장 min(500, 6) = 6, 피해 max(125, 6) = 125.
    const r = arrange('bash', {
      character: barbarian({ class: FIGHTER }),
      creature: tough(),
      inventory: [makeWeapon()],
      rolls: [1, 20, 5, 4, 40],
    })

    const events = r.exec()

    expect(events[0]).toMatchObject({ succeeded: true, damage: 125 })
    expect(r.h.ledgers.for('1:c0').get(ACTOR)).toBe(6)
    expect(r.creature.hpcur).toBe(500 - 125)
  })

  it('성공률 실패 — 빗맞음, nextAttackAt = now + 1, character:stats 있음', () => {
    const r = arrange('bash', { character: barbarian(), creature: tough(), rolls: [100] })
    const events = r.exec()
    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats'])
    expect(events[0]).toMatchObject({ succeeded: false, damage: 0 })
    expect(F_ISSET(r.creature.flags, MBEFUD)).toBe(false)
    expect(stateOf(r.h).nextAttackAt).toBe(NOW + 1)
    expect(r.calls).toEqual([[1, 100]])
  })

  it.each([
    { line: 'command8.c:587-591', flag: MUNKIL, message: '당신은 그녀를 해칠 수 없습니다.' },
    {
      line: 'command8.c:592-596',
      flag: MMGONL,
      message: '당신의 무기가 고블린에게 아무소용이 없는듯 합니다.',
    },
    {
      line: 'command8.c:597-603',
      flag: MENONL,
      message: '당신의 무기가 고블린에게 아무 소용이 없는듯 합니다.',
    },
  ])('$line 거부 — 대기 소모·해제 뒤, 적대 미등록, stats 없음', ({ flag, message }) => {
    const r = arrange('bash', {
      character: barbarian({ hidden: { until: NOW + 30 } }),
      creature: tough({ flags: flagsHex(flag) }),
    })

    const events = r.exec()

    expect(events).toEqual([rejected(message)])
    expect(stateOf(r.h).nextAttackAt).toBe(NOW + 1)
    // 해제 뒤 재등록 — 등록 상태에 PHIDDN이 남지 않고 소모한 대기를 이어받는다.
    expect(F_ISSET(stateOf(r.h).flags, PHIDDN)).toBe(false)
    expect(r.h.liveRegistry.get(ACTOR)?.character.hidden).toBeNull()
    expect(r.creature.enemies).toEqual([])
    expect(statsCalls(r.h.sendToCharacter)).toEqual([])
    expect(r.calls).toEqual([])
  })
})

describe('은신·투명 해제 재등록 뒤 대기 유지', () => {
  const veiled = (): ReturnType<typeof barbarian> =>
    barbarian({ hidden: { until: NOW + 30 }, buffs: { [SINVIS_KEY]: { until: NOW + 30 } } })

  it('맹공 명중 — 해제가 두 번 재등록해도 등록 객체의 nextAttackAt = now + 1', () => {
    const r = arrange('bash', {
      character: veiled(),
      creature: tough(),
      rolls: [1, 20, 6, 3, 3, 40],
    })

    const events = r.exec()

    expect(types(events)).toEqual(['world:unveiled', 'skill:meleeResult', 'character:stats'])
    expect(events[1]).toMatchObject({ succeeded: true, damage: 21 })
    const state = stateOf(r.h)
    expect(state.nextAttackAt).toBe(NOW + 1)
    expect(F_ISSET(state.flags, PHIDDN)).toBe(false)
    expect(F_ISSET(state.flags, PINVIS)).toBe(false)
  })

  it('차기 명중 — 등록 객체의 nextKickAt = now + 3, nextAttackAt 불변', () => {
    const r = arrange('kick', { character: veiled(), creature: tough(), rolls: [1, 20, 3, 3] })

    const events = r.exec()

    expect(events[1]).toMatchObject({ succeeded: true, damage: 56 })
    const state = stateOf(r.h)
    expect(state.nextKickAt).toBe(NOW + 3)
    expect(state.nextAttackAt).toBe(PRIOR_ATTACK_AT)
    expect(F_ISSET(state.flags, PHIDDN)).toBe(false)
    expect(F_ISSET(state.flags, PINVIS)).toBe(false)
  })
})

describe('관찰자 대명사·무기 마모(OQ3·D11)', () => {
  it('관찰자 actorMale — gender 1은 true, 미설정은 false(OQ3)', () => {
    const male = arrange('backstab', {
      character: thief({ hidden: null, buffs: {} }),
      creature: tough(),
      inventory: [makeWeapon()],
      rolls: [1],
    })
    male.exec()
    expect(observerEvents(male.h)).toEqual([
      {
        type: 'skill:meleeObserved',
        skill: 'backstab',
        actor: { characterId: ACTOR, name: '공격자' },
        actorMale: true,
        target: { kind: 'creature', instanceId: '1:c0', name: '고블린' },
        succeeded: false,
        died: false,
      },
    ])

    const unset = arrange('backstab', {
      character: thief({ hidden: null, buffs: {}, gender: undefined }),
      creature: tough(),
      inventory: [makeWeapon()],
      rolls: [1],
    })
    unset.exec()
    expect(observerEvents(unset.h)[0]).toMatchObject({ actorMale: false })
  })

  it('처치해도 소지품의 shotscur와 전투상태의 숙련 환산값은 그대로다(D11)', () => {
    // 성장 확정을 연결하지 않은 조립이다. 실제 성장은 `meleeSkillCreature.weaponGrowth.test.ts`가 본다.
    const weapon = makeWeapon()
    const r = arrange('backstab', {
      character: thief(),
      creature: makeFragileCreature({ armor: 80 }),
      inventory: [weapon],
      rolls: [20, 4, 30],
    })

    const events = r.exec()

    expect(events.find((e) => e.type === 'skill:meleeResult')).toMatchObject({ died: true })
    const inventory = r.h.liveRegistry.get(ACTOR)?.inventory ?? []
    expect(inventory.find((o) => o._id === 'obj-w')?.shotscur).toBe(7)
    expect(stateOf(r.h).weapon?.proficiency).toBe(0)
  })
})

// ── 피해 적용 ───────────────────────────────────────────────────────────────

describe('피해 적용', () => {
  it('대상 class > CARETAKER면 피해 1, 원장은 상한 전 min(hp, n)', () => {
    const r = arrange('kick', {
      character: barbarian(),
      creature: tough({ class: 11 }),
      rolls: [1, 20, 3, 3],
    })
    const events = r.exec()
    expect(events[0]).toMatchObject({ succeeded: true, damage: 1 })
    expect(r.creature.hpcur).toBe(499)
    expect(r.h.ledgers.for('1:c0').get(ACTOR)).toBe(56)
  })

  it('대상 hp < 1(사망 취소 상태)이면 굴림·피해·원장·사망 없이 빗맞음(D10)', () => {
    const r = arrange('kick', { character: barbarian(), creature: tough({ hpcur: 0 }) })

    const events = r.exec()

    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats'])
    expect(events[0]).toMatchObject({ succeeded: false, damage: 0, died: false })
    expect(r.creature.hpcur).toBe(0)
    expect(r.h.ledgers.for('1:c0').get(ACTOR)).toBeUndefined()
    expect(r.fireCreatureDeath).not.toHaveBeenCalled()
    expect(stateOf(r.h).nextKickAt).toBe(NOW + 2)
    expect(r.calls).toEqual([])
  })
})

// ── 처치 ───────────────────────────────────────────────────────────────────

describe('처치', () => {
  function arrangeKill(): Run {
    const r = arrange('kick', {
      character: barbarian(),
      creature: makeFragileCreature({ armor: 80, enemies: [OBSERVER] }),
      rolls: [1, 20, 1, 1],
      carry: { ...CARRY, charmList: ['고블린'] },
    })
    // 다른 기여자 — 사망 seam이 경험치를 나눠 받고 기여자 통지를 받는다.
    r.h.ledgers.for('1:c0').set(OBSERVER, 1)
    return r
  }

  it('응답 [meleeResult{died}, character:stats, world:room], stats 경험치는 사망 seam이 등록한 문서 값', () => {
    const r = arrangeKill()

    const events = r.exec()

    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats', 'world:room'])
    expect(events[0]).toMatchObject({ succeeded: true, died: true })
    const saved = r.h.liveRegistry.get(ACTOR)?.character
    expect(saved?.experience).toBeGreaterThan(0)
    expect(events[1]).toMatchObject({ type: 'character:stats', experience: saved?.experience })
    expect(r.h.room.creatures).toEqual([])
    for (const e of events) expect(serverEventSchema.safeParse(e).success).toBe(true)
  })

  it('forgetCharmOnKill → fireCreatureDeath 1회 → 기여자 통지(공격자 제외) → 관찰자 meleeObserved{died} → world:room', () => {
    const r = arrangeKill()

    r.exec()

    expect(stateOf(r.h).charmList).toEqual([])
    expect(r.fireCreatureDeath).toHaveBeenCalledTimes(1)
    expect(r.fireCreatureDeath).toHaveBeenCalledWith(r.creature, r.h.room, NOW)
    const stats = statsCalls(r.h.sendToCharacter)
    expect(stats.map(([id]) => id)).toEqual([OBSERVER])
    expect(types(observerEvents(r.h))).toEqual([
      'character:stats',
      'skill:meleeObserved',
      'world:room',
    ])
    expect(observerEvents(r.h)[1]).toMatchObject({ skill: 'kick', succeeded: true, died: true })
  })
})

// ── 되쓰기 ─────────────────────────────────────────────────────────────────

describe('되쓰기', () => {
  it('전투상태 hp를 라이브 문서에 얹고 마킹한다', () => {
    const r = arrange('kick', { character: barbarian(), creature: tough(), rolls: [100] })
    stateOf(r.h).hpCurrent = 30
    const events = r.exec()
    expect(r.h.liveRegistry.get(ACTOR)?.character.hpCurrent).toBe(30)
    expect(r.h.markCharacterDirty).toHaveBeenCalled()
    expect(events[1]).toMatchObject({ type: 'character:stats' })
  })

  it('재조회 실패는 [lead, error{internal}]', () => {
    const r = arrange('circle', {
      character: barbarian({ buffs: { [SINVIS_KEY]: { until: NOW + 30 } } }),
      creature: tough(),
      rolls: [100],
    })
    const live = r.h.liveRegistry.get(ACTOR)
    r.h.liveGet.mockReturnValue(undefined)

    const events = r.exec({ live })

    expect(types(events)).toEqual(['world:unveiled', 'error'])
    expect(events[1]).toMatchObject({ code: 'internal', correlationId: 'cmd-1' })
  })
})
