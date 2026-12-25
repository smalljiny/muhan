import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  MISS,
  MONSTER_HIT,
  START_TICK,
  monster,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { SEED_DEXTERITY } from '../world/characterFixtures.testutil.js'
import { F_ISSET, F_SET, MAGGRE, MMAGIC } from '../world/hexFlags.js'
import { SPELL_NO } from 'shared'

/**
 * 선공 → 통지 → 다음 행동 시각 근접 — 프로덕션 조립 경로(스펙 G5·G3, #195).
 *
 * 단위 테스트는 고리를 따로 고정했다: `combat/combatTick.test.ts`(선공 분기가 적대를 등록하고 `onAggro`를
 * 1회 부른다), `ws/aggroNotifier.test.ts`(보고서 → `combat:aggro` 방 전송). 이 파일은 wiring이 통지기를
 * 라운드 통지기와 같은 방 송신기로 `createCombatTick`에 꽂는지를 boot 순서 하네스로 관통한다.
 *
 * 굴림 예산(선공 tick): MAGGRE 표적 선택 pick `rng(1, 22)` 1개. 두 플레이어 모두 시드 piety 14라 가중치가
 * max(1, 25-14)=11씩, 합 22이고 pick 1이면 첫 점유자(먼저 진입한 표적)다. 몬스터 민첩이 플레이어 이상이라
 * 민첩 회피 굴림은 단축평가로 굴리지 않는다.
 * 굴림 예산(다음 행동 tick): 몬스터 근접 명중 1 + 표적 반격 빗맞음 1(관찰자는 적이 아니라 반격하지 않는다).
 * 굴림 예산(은신 단독): 은신 활성 tick엔 자격 후보가 없어 0개, 만료 뒤 첫 행동 tick엔 단일 후보 pick 1개.
 * 굴림 예산(은신 + 비은신 동석): 후보가 비은신 점유자 하나라 가중치 11, pick 1개가 그 점유자를 고른다.
 */

const T = 'char-t'
const O = 'char-o'
/** 선공 표적 선택 pick — 첫 점유자(표적)의 누적 가중치 11 이하. */
const PICK_FIRST = 1

const harness = useTrackedHarness()

function aggroEvents(h: LiveWorldHarness, characterId: string) {
  return h.eventsFor(characterId).filter((e) => e.type === 'combat:aggro')
}

function roundEvents(h: LiveWorldHarness, characterId: string) {
  return h.eventsFor(characterId).filter((e) => e.type === 'combat:round')
}

async function arenaWith(m: ReturnType<typeof monster>): Promise<LiveWorldHarness> {
  const h = harness({
    arenaCreatures: [m],
    seeds: [player(T, '갑돌', ARENA), player(O, '구경꾼', ARENA)],
  })
  // 진입 순서가 곧 `room.occupants` 순서다 — 표적이 첫 점유자.
  await h.enter(T)
  await h.enter(O)
  h.clearSent()
  h.setNow(START_TICK)
  return h
}

describe('몬스터 tick 프로덕션 조립 — 선공 통지(G5)', () => {
  it('공격형 몬스터가 선공 tick에 방 점유자 전원에게 combat:aggro를 보내고 다음 행동 시각에 근접한다', async () => {
    const m = monster(`${ARENA}:c0`, '고블린', {
      flags: F_SET('0000000000000000', MAGGRE),
      dexterity: SEED_DEXTERITY,
    })
    expect(F_ISSET(m.flags, MMAGIC)).toBe(false)
    const h = await arenaWith(m)
    // 민첩 회피 굴림 단축평가 전제 — 몬스터 민첩이 두 플레이어 이상이다.
    expect(m.dexterity).toBeGreaterThanOrEqual(h.state(T).dexterity)
    expect(m.dexterity).toBeGreaterThanOrEqual(h.state(O).dexterity)
    const hpBefore = h.state(T).hpCurrent

    // ── 선공 tick ──
    combatRngScript.load([PICK_FIRST])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    for (const id of [T, O]) {
      const aggro = only(aggroEvents(h, id), 'combat:aggro')
      expect(aggro).toEqual({
        type: 'combat:aggro',
        creature: { instanceId: m.instanceId, name: '고블린' },
        target: { characterId: T, name: '갑돌' },
      })
      expect(roundEvents(h, id)).toHaveLength(0)
    }
    // 같은 tick에 근접·시전 없음 — 표적 HP 불변.
    expect(h.state(T).hpCurrent).toBe(hpBefore)

    // ── 다음 행동 tick ── creatureTick이 객체를 교체하므로 방에서 다시 찾아 그 nextActionAt으로 시계를 옮긴다.
    const after = h.creatureIn(h.arena, m.instanceId)
    if (after === undefined) throw new Error('선공 몬스터가 방에 없다')
    expect(after.enemies).toEqual([T])
    const nextAt = after.nextActionAt
    if (nextAt === undefined) throw new Error('nextActionAt 미설정')
    expect(nextAt).toBeGreaterThan(START_TICK)
    h.clearSent()
    h.setNow(nextAt)

    combatRngScript.load([MONSTER_HIT, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    expect(h.state(T).hpCurrent).toBeLessThan(hpBefore)
    expect(roundEvents(h, T)).toHaveLength(1)
    // 이미 적대 중이므로 다시 선공 통지하지 않는다.
    expect(aggroEvents(h, T)).toHaveLength(0)
    expect(aggroEvents(h, O)).toHaveLength(0)
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('비공격형 몬스터는 선공하지 않는다 — combat:aggro·HP 변화·굴림·적대 등록 없음(G3)', async () => {
    const m = monster(`${ARENA}:c0`, '들쥐', { dexterity: SEED_DEXTERITY })
    const h = await arenaWith(m)
    const hpBefore = new Map([T, O].map((id) => [id, h.state(id).hpCurrent]))
    const enemiesBefore = [...m.enemies]

    combatRngScript.load([])
    h.runCreatureTick()
    expect(combatRngScript.consumed()).toHaveLength(0)

    for (const id of [T, O]) {
      expect(aggroEvents(h, id)).toHaveLength(0)
      expect(h.state(id).hpCurrent).toBe(hpBefore.get(id))
    }
    const after = h.creatureIn(h.arena, m.instanceId)
    if (after === undefined) throw new Error('몬스터가 방에 없다')
    expect(after.enemies).toEqual(enemiesBefore)
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('투명 버프는 선공 tick 시각으로 판정한다 — 활성 중엔 제외, 만료 뒤 첫 행동 tick엔 선공한다', async () => {
    // 진입 시각(START_TICK)에 SINVIS 활성 — 진입 때 조립한 전투상태 flags에는 PINVIS가 남는다.
    const invisUntil = START_TICK + 5
    const m = monster(`${ARENA}:c0`, '고블린', {
      flags: F_SET('0000000000000000', MAGGRE),
      dexterity: SEED_DEXTERITY,
    })
    const h = harness({
      arenaCreatures: [m],
      seeds: [
        player(T, '갑돌', ARENA, { buffs: { [String(SPELL_NO.SINVIS)]: { until: invisUntil } } }),
      ],
    })
    await h.enter(T)
    h.clearSent()
    h.setNow(START_TICK)
    expect(m.dexterity).toBeGreaterThanOrEqual(h.state(T).dexterity)

    // ── 버프 활성 tick ── 자격 플레이어가 없어 표적 선택 굴림도 없다.
    combatRngScript.load([])
    h.runCreatureTick()
    expect(combatRngScript.consumed()).toHaveLength(0)
    expect(aggroEvents(h, T)).toHaveLength(0)

    // ── 만료 뒤 첫 행동 tick ── 단일 후보라 pick 범위는 그 가중치(11) 안이다.
    const after = h.creatureIn(h.arena, m.instanceId)
    if (after === undefined) throw new Error('몬스터가 방에 없다')
    expect(after.enemies).toEqual([])
    const nextAt = Math.max(after.nextActionAt ?? 0, invisUntil + 1)
    h.clearSent()
    h.setNow(nextAt)

    combatRngScript.load([PICK_FIRST])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)
    expect(only(aggroEvents(h, T), 'combat:aggro').target).toEqual({ characterId: T, name: '갑돌' })
    expect(h.creatureIn(h.arena, m.instanceId)?.enemies).toEqual([T])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('영속 은신은 선공 tick 시각으로 판정한다 — 활성 중엔 제외, 만료 뒤 첫 행동 tick엔 선공한다', async () => {
    // 은신(PHIDDN)은 영속 `hidden` 필드에서 합성 경로(composeCharacterFlags)를 거쳐 flags에 실린다.
    const hiddenUntil = START_TICK + 5
    const m = monster(`${ARENA}:c0`, '고블린', {
      flags: F_SET('0000000000000000', MAGGRE),
      dexterity: SEED_DEXTERITY,
    })
    const h = harness({
      arenaCreatures: [m],
      seeds: [player(T, '갑돌', ARENA, { hidden: { until: hiddenUntil } })],
    })
    await h.enter(T)
    h.clearSent()
    h.setNow(START_TICK)
    expect(m.dexterity).toBeGreaterThanOrEqual(h.state(T).dexterity)

    // ── 은신 활성 tick ── 자격 플레이어가 없어 표적 선택 굴림도 없다.
    combatRngScript.load([])
    h.runCreatureTick()
    expect(combatRngScript.consumed()).toHaveLength(0)
    expect(aggroEvents(h, T)).toHaveLength(0)

    // ── 만료 뒤 첫 행동 tick ── 단일 후보라 pick 범위는 그 가중치(11) 안이다.
    const after = h.creatureIn(h.arena, m.instanceId)
    if (after === undefined) throw new Error('몬스터가 방에 없다')
    expect(after.enemies).toEqual([])
    const nextAt = Math.max(after.nextActionAt ?? 0, hiddenUntil + 1)
    h.clearSent()
    h.setNow(nextAt)

    combatRngScript.load([PICK_FIRST])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)
    expect(only(aggroEvents(h, T), 'combat:aggro').target).toEqual({ characterId: T, name: '갑돌' })
    expect(h.creatureIn(h.arena, m.instanceId)?.enemies).toEqual([T])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('은신 첫 점유자를 건너뛰고 비은신 동석자를 선공한다', async () => {
    const m = monster(`${ARENA}:c0`, '고블린', {
      flags: F_SET('0000000000000000', MAGGRE),
      dexterity: SEED_DEXTERITY,
    })
    const h = harness({
      arenaCreatures: [m],
      seeds: [
        player(T, '갑돌', ARENA, { hidden: { until: START_TICK + 5 } }),
        player(O, '구경꾼', ARENA),
      ],
    })
    // 진입 순서 T → O — 은신이 무시되면 pick 1은 첫 점유자 T를 고른다.
    await h.enter(T)
    await h.enter(O)
    h.clearSent()
    h.setNow(START_TICK)
    expect(m.dexterity).toBeGreaterThanOrEqual(h.state(O).dexterity)

    // ── 선공 tick ── 후보가 O 하나라 pick 1이 O를 고른다.
    combatRngScript.load([PICK_FIRST])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    const aggro = only(aggroEvents(h, O), 'combat:aggro')
    expect(aggro.target).toEqual({ characterId: O, name: '구경꾼' })
    expect(h.creatureIn(h.arena, m.instanceId)?.enemies).toEqual([O])
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
