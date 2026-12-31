import { describe, it, expect, vi, beforeEach } from 'vitest'
import { serverEventSchema } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { receivedBy, receivedByOthers, type AttackHarness } from './attack.testutil.js'
import {
  ACTOR,
  CARETAKER,
  CARRY,
  NOW,
  OBSERVER,
  SINVIS_KEY,
  barbarian,
  stateOf,
  thief,
  types,
} from './meleeSkillCreature.testutil.js'
import { VICTIM, arrange, victimDoc } from './meleeSkillPlayer.testutil.js'

/**
 * 직업 전투 기술 사람 대상 실행(melee-attack-skills Story 8, 스펙 §3.2·§3.3, D7·D8·D10·D16, OQ6·OQ8).
 * 근접 공격 하네스(`attack.testutil.ts` `setup`)의 실 레지스트리·사망 seam·투명 해제 위에 사전 단계 통과 준비값을
 * 지어 실행 모듈을 직접 부른다(하네스 `meleeSkillPlayer.testutil.ts`). 사망 갈래는 `meleeSkillPlayer.death.test.ts`.
 */

// 하네스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싼다(실 구현 위임).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

/** 맹공 명중 임계 `thaco − trunc(armor/8)` — 공격자·피해자 등록 상태에서 계산한다. */
function bashThreshold(h: AttackHarness, armor: number): number {
  return stateOf(h, ACTOR).thaco - Math.trunc(armor / 8)
}

describe('피해자 재조립(OQ8 — 실행 첫 단계)', () => {
  it('피해자 등록 전투상태를 다시 조립해 등록한다', () => {
    const r = arrange('kick', { character: barbarian(), rolls: [100] })
    const before = stateOf(r.h, VICTIM)

    r.exec()

    const after = stateOf(r.h, VICTIM)
    expect(after).not.toBe(before)
    expect(after.hpCurrent).toBe(before.hpCurrent)
  })

  it('피해자 전투상태 미등록이면 [error{internal}]만 — 굴림·대기 소모 없음', () => {
    const r = arrange('kick', { character: barbarian(), victimInCombat: false, rolls: [] })

    const events = r.exec()

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'cmd-1' }),
    ])
    expect(r.calls).toEqual([])
    expect(stateOf(r.h, ACTOR).nextKickAt).toBe(CARRY.nextKickAt)
  })
})

describe('명중 임계와 PvP 대기 증분', () => {
  it('명중 임계는 재조립된 피해자 armor를 쓴다(등록된 옛 armor가 아니다)', () => {
    const probe = arrange('bash', { character: barbarian() })
    const fresh = stateOf(probe.h, VICTIM).armor
    const n = bashThreshold(probe.h, fresh)
    // 옛 armor 160이면 임계가 20 낮아 n − 1 굴림도 명중했을 것이다.
    const r = arrange('bash', { character: barbarian(), rolls: [1, n - 1] })
    r.h.combatRegistry.register({ ...stateOf(r.h, VICTIM), armor: 160 })

    const events = r.exec()

    expect(events?.[0]).toMatchObject({ type: 'skill:meleeResult', succeeded: false, damage: 0 })
    expect(stateOf(r.h, VICTIM).armor).toBe(fresh)
  })

  it('맹공 명중 뒤 nextAttackAt = now + 1 — 근접 공격 PvP +3이 없다', () => {
    const r = arrange('bash', { character: barbarian(), rolls: [1, 20, 6, 1, 1, 40] })

    r.exec()

    expect(stateOf(r.h, ACTOR).nextAttackAt).toBe(NOW + 1)
    // 굴림 순서 1d100 → 1d20 → mrand(5,8)(지속, 사람에게는 굴리고 버림) → mdice(자기 2d3) → 권법가 1d100.
    expect(r.calls).toEqual([
      [1, 100],
      [1, 20],
      [5, 8],
      [1, 3],
      [1, 3],
      [1, 100],
    ])
  })

  it('피해자 class > CARETAKER면 피해 1(운영진 상한)', () => {
    const r = arrange('kick', {
      character: barbarian(),
      victim: victimDoc({ class: CARETAKER + 1 }),
      rolls: [1, 20, 3, 3],
    })

    const events = r.exec() ?? []

    expect(events[0]).toMatchObject({ succeeded: true, damage: 1, died: false })
    expect(stateOf(r.h, VICTIM).hpCurrent).toBe(39)
  })

  it('기습 명중(민첩 19) 뒤 nextAttackAt = now + 1, 빗맞음 ×3', () => {
    const hit = arrange('backstab', { character: thief(), withWeapon: true, rolls: [20, 2, 20] })
    hit.exec()
    expect(stateOf(hit.h, ACTOR).nextAttackAt).toBe(NOW + 1)
    expect(hit.calls).toEqual([
      [1, 20],
      [1, 4],
      [20, 35],
    ])

    const miss = arrange('backstab', { character: thief(), withWeapon: true, rolls: [1] })
    miss.exec()
    expect(stateOf(miss.h, ACTOR).nextAttackAt).toBe(NOW + 3)
  })
})

describe('생존 — 통지와 되쓰기(스펙 §3.2 수신자별 순서)', () => {
  it('피해자 meleeReceived → character:stats, 관찰자 meleeObserved, 공격자 [result, stats]', () => {
    // 권법가 자기 주사위 2d3+1: 1+1+1 = 3 → 맨손 ×3 = 9, 권법가 굴림 40 → 그대로.
    const r = arrange('bash', { character: barbarian(), rolls: [1, 20, 6, 1, 1, 40] })

    const events = r.exec() ?? []

    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats'])
    expect(events[0]).toEqual({
      type: 'skill:meleeResult',
      skill: 'bash',
      target: { kind: 'player', characterId: VICTIM, name: '홍길동' },
      succeeded: true,
      damage: 9,
      died: false,
      targetHealth: null,
    })
    const victimEvents = receivedBy(r.h.sendToCharacter, VICTIM)
    expect(types(victimEvents)).toEqual(['skill:meleeReceived', 'character:stats'])
    expect(victimEvents[0]).toEqual({
      type: 'skill:meleeReceived',
      skill: 'bash',
      attacker: { characterId: ACTOR, name: '공격자' },
      attackerMale: true,
      succeeded: true,
      damage: 9,
      died: false,
    })
    expect(victimEvents[1]).toMatchObject({ type: 'character:stats', hpCurrent: 31 })
    expect(r.h.liveRegistry.get(VICTIM)?.character.hpCurrent).toBe(31)
    expect(r.h.markCharacterDirty).toHaveBeenCalledWith(VICTIM, expect.anything())
    expect(receivedBy(r.h.sendToCharacter, OBSERVER)).toEqual([
      {
        type: 'skill:meleeObserved',
        skill: 'bash',
        actor: { characterId: ACTOR, name: '공격자' },
        actorMale: true,
        target: { kind: 'player', characterId: VICTIM, name: '홍길동' },
        succeeded: true,
        died: false,
      },
    ])
    expect(receivedBy(r.h.sendToCharacter, ACTOR)).toEqual([])
    for (const [, event] of r.h.sendToCharacter.mock.calls) {
      expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
    }
  })

  it('피해자를 못 보는 관찰자는 meleeObserved를 받지 않는다', () => {
    const hiddenVictim = victimDoc({ buffs: { [SINVIS_KEY]: { until: NOW + 30 } } })
    const victimFlags = composeCharacterFlags(hiddenVictim, NOW)
    const r = arrange('kick', {
      character: barbarian(),
      victim: hiddenVictim,
      rolls: [100],
      resolveActorFlags: (id) => (id === VICTIM ? victimFlags : ''),
    })

    r.exec()

    expect(receivedBy(r.h.sendToCharacter, OBSERVER)).toEqual([])
    expect(types(receivedBy(r.h.sendToCharacter, VICTIM))).toEqual([
      'skill:meleeReceived',
      'character:stats',
    ])
  })

  it('피해자에게 투명한 공격자는 attacker: null(실제로는 해제 뒤라 도달하지 않는다)', () => {
    const invisible = composeCharacterFlags(
      barbarian({ buffs: { [SINVIS_KEY]: { until: NOW + 30 } } }),
      NOW,
    )
    const r = arrange('kick', {
      character: barbarian(),
      rolls: [100],
      resolveActorFlags: (id) => (id === ACTOR ? invisible : ''),
    })

    r.exec()

    expect(receivedBy(r.h.sendToCharacter, VICTIM)[0]).toMatchObject({
      type: 'skill:meleeReceived',
      attacker: null,
    })
  })

  it('피해자 hp < 1(사망 취소 상태)이면 굴림·피해·사망 없이 빗맞음(D10)', () => {
    const r = arrange('kick', { character: barbarian(), rolls: [] })
    r.h.combatRegistry.register({ ...stateOf(r.h, VICTIM), hpCurrent: 0 })
    r.h.liveRegistry.register({
      character: victimDoc({ hpCurrent: 0 }),
      inventory: [],
    })

    const events = r.exec() ?? []

    expect(events[0]).toMatchObject({ succeeded: false, damage: 0, died: false })
    expect(r.firePvpDeath).not.toHaveBeenCalled()
    expect(r.calls).toEqual([])
    expect(stateOf(r.h, VICTIM).hpCurrent).toBe(0)
  })
})

describe('교란 사람 대상 — 혼동 없음(OQ6)', () => {
  it.each([
    { label: '성공', rolls: [1, 7], interval: 2, succeeded: true },
    { label: '실패', rolls: [100], interval: 3, succeeded: false },
  ])(
    '$label — nextAttackAt = now + $interval, 피해자 상태 불변',
    ({ rolls, interval, succeeded }) => {
      const r = arrange('circle', { character: barbarian(), rolls })
      const before = stateOf(r.h, VICTIM)
      const beforeDoc = r.h.liveRegistry.get(VICTIM)?.character

      const events = r.exec() ?? []

      expect(events[0]).toMatchObject({ skill: 'circle', succeeded, damage: 0, died: false })
      expect(stateOf(r.h, ACTOR).nextAttackAt).toBe(NOW + interval)
      const after = stateOf(r.h, VICTIM)
      // 사람 전투상태에는 혼동 필드가 없다 — 문서(상태 효과)도 그대로다.
      expect(r.h.liveRegistry.get(VICTIM)?.character).toEqual(beforeDoc)
      expect(after.flags).toBe(before.flags)
      expect(after.nextAttackAt).toBe(before.nextAttackAt)
      expect(after.hpCurrent).toBe(before.hpCurrent)
      // 원본은 사람에게도 지속(권법가 6~9)을 굴리지만 읽는 곳이 없다.
      expect(r.calls).toEqual(
        succeeded
          ? [
              [1, 100],
              [6, 9],
            ]
          : [[1, 100]],
      )
    },
  )
})

describe('대상의 체력 막대 — 차기만 싣는다', () => {
  it.each([
    ['기본 최대치', {}, 9],
    ['잠력격발 중이면 최대치 +100', { upDmg: { until: NOW + 600, readyAt: NOW + 1200 } }, 8],
  ])('차기 명중 — 공격자만 피해를 뺀 체력의 막대를 받는다: %s', (_label, over, cells) => {
    // 기본 최대 체력 1400, 피해 24: 796은 1400에서 9칸, 1500에서 8칸이다.
    const r = arrange('kick', {
      character: barbarian(),
      victim: victimDoc({ class: CARETAKER, hpMaxBonus: 600, hpCurrent: 820, ...over }),
      rolls: [1, 20, 1, 1],
    })

    const events = r.exec() ?? []

    expect(stateOf(r.h, VICTIM).hpCurrent).toBe(796)
    expect(events[0]).toMatchObject({ succeeded: true, targetHealth: { cells, tier: 'yellow' } })
    expect(receivedBy(r.h.sendToCharacter, VICTIM).length).toBeGreaterThan(0)
    expect(receivedBy(r.h.sendToCharacter, OBSERVER).length).toBeGreaterThan(0)
    expect(JSON.stringify(receivedByOthers(r.h.sendToCharacter, ACTOR))).not.toContain(
      'targetHealth',
    )
  })

  it('차기 실패는 null이다', () => {
    const r = arrange('kick', { character: barbarian(), rolls: [100] })

    expect(r.exec()?.[0]).toMatchObject({ succeeded: false, targetHealth: null })
  })

  it.each([
    ['backstab', thief({ buffs: {} }), [20, 2, 20]],
    ['circle', barbarian(), [1, 7]],
    ['bash', barbarian(), [1, 20, 6, 1, 1, 40]],
  ] as const)('%s는 성공해도 null이다', (skill, character, rolls) => {
    const r = arrange(skill, { character, withWeapon: skill === 'backstab', rolls })

    expect(r.exec()?.[0]).toMatchObject({ skill, succeeded: true, targetHealth: null })
  })
})
