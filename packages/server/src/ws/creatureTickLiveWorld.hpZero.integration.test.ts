import { describe, it, expect, vi } from 'vitest'
import { resolveHpMax } from 'shared'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  REVIVE,
  MONSTER_HIT,
  MISS,
  CAST_PASS,
  SPELL_PICK,
  SHURTS_ROLL,
  RICH_EXP,
  COUNTER_HIT,
  SHURTS,
  monster,
  player,
  spellsWith,
  only,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { MMAGIC } from '../world/hexFlags.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'

/**
 * #234 G3 — 시전 시점 HP 0 라이브 대상 발생 경로 조사(몬스터 전투 tick 호출자). 프로덕션 조립 하네스로 실제
 * 몬스터 tick을 돌려 플레이어 사망 seam에 도달시키고, 그 뒤 "실효 HP ≤ 0 라이브 엔트리"가 남는지 현재 동작을
 * 그대로 고정한다. 이 파일은 프로덕션 코드를 바꾸지 않는다.
 *
 * 실효 HP(스펙 D10): 등록 전투상태(`combatRegistry.get(id)`)가 있으면 그 `hpCurrent`, 없으면 라이브 문서
 * `hpCurrent`. 실효 HP ≤ 0이고 라이브 레지스트리에 있으면 "HP 0 라이브 대상"이다.
 */

const P = 'char-p'

const harness = useTrackedHarness()

/** 등록 전투상태 우선, 없으면 라이브 문서의 hp. 라이브 엔트리가 없으면 undefined. */
function effectiveHp(h: LiveWorldHarness, id: string): number | undefined {
  const registered = h.wiring.combatRegistry.get(id)
  if (registered !== undefined) return registered.hpCurrent
  return h.liveRegistry.get(id)?.character.hpCurrent
}

/** 근접 치사 시나리오 몬스터 — 반격 1회로 죽지 않는다(기본 hp 1000). */
function meleeKiller(): ReturnType<typeof monster> {
  return monster(`${ARENA}:c0`, '고블린', { enemies: [P] })
}

/** 시전 치사 시나리오 몬스터 — MMAGIC + 삭풍만 안다. */
function casterKiller(): ReturnType<typeof monster> {
  return monster(`${ARENA}:c0`, '요술쟁이', {
    flags: flagsHex(MMAGIC),
    spells: spellsWith(SHURTS),
    mpmax: 30,
    mpcur: 30,
    enemies: [P],
  })
}

describe('#234 G3 정상 사망 → 부활: 이 경로는 실효 HP ≤ 0 라이브 엔트리를 남기지 않는다', () => {
  it('(a-근접) 몬스터 근접 치사 → 부활 뒤 등록 상태·라이브 문서 hp 모두 최대치(실효 HP > 0), 위치 1008', async () => {
    const h = harness({
      arenaCreatures: [meleeKiller()],
      seeds: [player(P, '갑돌', ARENA, { hpCurrent: 1, experience: RICH_EXP })],
    })
    await h.enter(P)
    const hpMax = resolveHpMax(h.live(P))

    // 굴림 예산 4: 몬스터 근접 명중 1(P HP<1 → 사망 대기) + P 반격 명중 3(몬스터 생존).
    combatRngScript.load([MONSTER_HIT, ...COUNTER_HIT])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    expect(only(h.eventsFor(P), 'combat:round').youDied).toBe(true)
    expect(h.logger.error).not.toHaveBeenCalled()
    expect(h.state(P).hpCurrent).toBe(hpMax)
    expect(h.live(P).hpCurrent).toBe(hpMax)
    expect(effectiveHp(h, P)).toBeGreaterThan(0)
    expect(h.live(P).currentRoom).toBe(REVIVE)
    expect(h.revive.occupants.has(P)).toBe(true)
  })

  it('(a-시전) MMAGIC 삭풍 치사 → 부활 뒤 등록 상태·라이브 문서 hp 모두 최대치(실효 HP > 0)', async () => {
    const h = harness({
      arenaCreatures: [casterKiller()],
      seeds: [player(P, '갑돌', ARENA, { hpCurrent: 1, experience: RICH_EXP })],
    })
    await h.enter(P)
    const hpMax = resolveHpMax(h.live(P))

    // 굴림 예산 3: 시전 확률 1 + 주문 선택 1 + 삭풍 피해 1. 시전 치사라 반격 굴림 없음.
    combatRngScript.load([CAST_PASS, SPELL_PICK, SHURTS_ROLL])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    expect(only(h.eventsFor(P), 'combat:round').youDied).toBe(true)
    expect(h.logger.error).not.toHaveBeenCalled()
    expect(h.state(P).hpCurrent).toBe(hpMax)
    expect(h.live(P).hpCurrent).toBe(hpMax)
    expect(effectiveHp(h, P)).toBeGreaterThan(0)
    expect(h.live(P).currentRoom).toBe(REVIVE)
  })
})

describe('#234 G3 정상 사망 취소(오라클 D8): 이 경로는 실효 HP ≤ 0 라이브 엔트리를 남긴다', () => {
  // 정상 동작 — update.c의 사망 취소(마지막 반격이 몬스터를 죽이면 `goto crt_died; if(rtn) continue`)다.
  // seam 결함이 아니며, 다음 health-pulse 재생이 hp를 1 이상으로 되돌린다(healthPulseLiveWorld (2)).
  it('정상 사망 취소: 근접 명중으로 HP<1 → 반격 처치로 사망 취소 → 전투 방에 실효 HP ≤ 0 라이브 엔트리로 남고 저장 hp는 0', async () => {
    const opener = monster(`${ARENA}:c0`, '고블린', { hpmax: 10, hpcur: 1, enemies: [P] })
    const h = harness({
      arenaCreatures: [opener],
      seeds: [player(P, '갑돌', ARENA, { hpCurrent: 1, experience: RICH_EXP })],
    })
    await h.enter(P)

    // 굴림 예산 4: 고블린 근접 명중 1(P HP<1 → 사망 대기) + P 반격 명중 3(고블린 처치 → 사망 취소).
    combatRngScript.load([MONSTER_HIT, ...COUNTER_HIT])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    const round = only(h.eventsFor(P), 'combat:round')
    expect(round.monsterDied).toBe(true)
    expect(round.youDied).toBe(false)
    expect(h.logger.error).not.toHaveBeenCalled()
    // 라이브 등록·전투 방 점유 상태 유지.
    expect(h.liveRegistry.get(P)).toBeDefined()
    expect(h.live(P).currentRoom).toBe(ARENA)
    expect(h.arena.occupants.has(P)).toBe(true)
    // 실효 HP = 등록 상태 hp < 1 — "HP 0 라이브 대상"이 남는다.
    expect(h.state(P).hpCurrent).toBeLessThan(1)
    expect(effectiveHp(h, P)).toBeLessThanOrEqual(0)
    // 저장 스냅샷은 applyVitals 하한 클램프로 hp 0.
    expect(h.lastSaved(P)?.hpCurrent).toBe(0)
  })
})

describe('#234 G3 사망 seam 조립 오류(부활 방 미해석, 전투 tick 호출자): 이 경로는 실효 HP ≤ 0 라이브 엔트리를 남긴다', () => {
  // 조립 오류 — 부팅이 부활 방 존재를 검증하므로(D9) 프로덕션에서는 도달하지 않는 방어 분기다. 분기 진입 시
  // seam은 아무것도 바꾸지 않고 로그만 남기므로, 치사 피해를 받은 전투상태가 그대로 남는다(seam 결함, 이슈 초안).
  it('부활 방이 월드 그래프에 없으면 근접 치사 뒤 로그 1건 → 전투 방에 실효 HP ≤ 0 라이브 엔트리가 남는다', async () => {
    const h = harness({
      arenaCreatures: [meleeKiller()],
      seeds: [player(P, '갑돌', ARENA, { hpCurrent: 1, experience: RICH_EXP })],
      omitReviveRoom: true,
    })
    await h.enter(P)
    const expBefore = h.live(P).experience

    // 굴림 예산 4: 몬스터 근접 명중 1(P HP<1 → 사망 대기) + P 반격 명중 3(몬스터 생존).
    combatRngScript.load([MONSTER_HIT, ...COUNTER_HIT])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    // 사망 seam 분기 진입 — '부활 방을 찾을 수 없다' 1건.
    const reviveErrors = h.logger.error.mock.calls.filter(
      ([, msg]) => typeof msg === 'string' && msg.includes('부활 방을 찾을 수 없다'),
    )
    expect(reviveErrors).toHaveLength(1)
    expect(only(h.eventsFor(P), 'combat:round').youDied).toBe(true)

    // 아무것도 바뀌지 않았다 — 라이브 등록·전투 방 점유·경험치 그대로.
    expect(h.liveRegistry.get(P)).toBeDefined()
    expect(h.live(P).currentRoom).toBe(ARENA)
    expect(h.arena.occupants.has(P)).toBe(true)
    expect(h.live(P).experience).toBe(expBefore)
    // 실효 HP ≤ 0 — 등록 전투상태가 치사 피해를 받은 채 남는다.
    expect(h.state(P).hpCurrent).toBeLessThan(1)
    expect(effectiveHp(h, P)).toBeLessThanOrEqual(0)
  })

  it('빗맞음 대조: 부활 방이 없어도 사망하지 않으면 seam 분기에 들어가지 않는다', async () => {
    const h = harness({
      arenaCreatures: [meleeKiller()],
      seeds: [player(P, '갑돌', ARENA, { hpCurrent: 1 })],
      omitReviveRoom: true,
    })
    await h.enter(P)

    // 굴림 예산 2: 몬스터 빗맞음 1 + P 반격 빗맞음 1.
    combatRngScript.load([MISS, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    expect(h.logger.error).not.toHaveBeenCalled()
    expect(effectiveHp(h, P)).toBe(1)
  })
})
