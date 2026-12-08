import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import type { ServerEvent } from 'shared'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  REVIVE,
  START_TICK,
  monster,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { alwaysFireRng } from '../world/autonomic.js'
import { buildSpawnTemplateIndex, type SpawnTemplate } from '../world/spawn.js'
import type { SpawnRng } from '../world/randomSpawn.js'

/**
 * 틱 처리로 방 몬스터 목록이 바뀌면 그 방에 머무는 플레이어가 새 `world:room`을 받는다 — 프로덕션 조립 경로.
 *
 * 클라이언트는 `world:room` 스냅샷을 받아야 방 목록을 교체한다. wander-out(몬스터가 떠남)과 random 배회 스폰
 * (몬스터가 들어옴)은 플레이어 이동 없이 방을 바꾸므로, 통지가 없으면 같은 방 플레이어 화면이 낡는다.
 * 단위 테스트는 각 고리를 따로 고정했다: `world/creatureTick.test.ts`·`world/randomSpawn.test.ts`(방당 1회
 * 통지), `world/roomChangedBinding.test.ts`(지연 바인딩 위임), `ws/roomChangedNotifier.test.ts`(뷰 전송·예외 격리).
 * 이 파일은 boot 순서로 만든 슬롯이 worldRuntime의 두 슬롯에 전달되고, wiring이 방 송신기로 만든 핸들러를 그
 * 슬롯에 꽂는지를 한 경로로 관통한다.
 */

const P = 'char-p'
const Q = 'char-q'
/** autonomic wander 게이트(마지막 배회 판정 후 20초 초과) 너머의 시각. 활성화 시각이 `START_TICK`이다. */
const PAST_WANDER_GATE = START_TICK + 21
/** random 배회 후보 몬스터 번호. */
const WANDERER_NO = 13

const harness = useTrackedHarness()

/** traffic 게이트 통과(roll100=1)·첫 후보 슬롯·그룹 크기 1. */
const passingSpawnRng: SpawnRng = { roll100: () => 1, pickIndex: () => 0, groupSize: () => 1 }

function wandererTemplate(): SpawnTemplate & { id: number } {
  return {
    id: WANDERER_NO,
    name: '떠돌이 늑대',
    level: 2,
    hpmax: 10,
    mpmax: 0,
    dexterity: 14,
    gold: 0,
    special: 0,
    armor: 0,
    thaco: 0,
    ndice: 0,
    sdice: 0,
    pdice: 0,
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 0,
    piety: 0,
    flags: '0000000000000000',
    numwander: 1,
  }
}

type RoomEvent = Extract<ServerEvent, { type: 'world:room' }>

function roomEvents(h: LiveWorldHarness, characterId: string): RoomEvent[] {
  return h.eventsFor(characterId).filter((e): e is RoomEvent => e.type === 'world:room')
}

function lastRoomEvent(h: LiveWorldHarness, characterId: string): RoomEvent {
  const events = roomEvents(h, characterId)
  const last = events[events.length - 1]
  if (last === undefined) throw new Error(`${characterId}가 받은 world:room이 없다`)
  return last
}

describe('몬스터 tick 프로덕션 조립 — 틱 처리로 바뀐 방 뷰 재전송', () => {
  it('wander-out으로 몬스터가 떠나면 같은 방 플레이어가 그 몬스터 없는 world:room을 받고, 다른 방 플레이어는 받지 않는다', async () => {
    const leaves = monster(`${ARENA}:c0`, '들쥐')
    const stays = monster(`${ARENA}:c1`, '오크', { nextActionAt: PAST_WANDER_GATE + 100 })
    const h = harness({
      arenaCreatures: [leaves, stays],
      arenaTraffic: 100,
      autonomicRng: alwaysFireRng, // wander-out 굴림을 항상 통과시킨다
      seeds: [player(P, '갑돌', ARENA), player(Q, '을순', REVIVE)],
    })
    await h.enter(P)
    await h.enter(Q)
    h.clearSent()

    h.setNow(PAST_WANDER_GATE)
    h.runCreatureTick()

    expect(combatRngScript.remaining()).toBe(0)
    expect(h.creatureIn(h.arena, leaves.instanceId)).toBeUndefined()
    expect(roomEvents(h, P)).toHaveLength(1)
    const view = lastRoomEvent(h, P)
    expect(view.roomId).toBe(ARENA)
    expect(view.refresh).toBe(true)
    expect(view.creatures.map((c) => c.instanceId)).toEqual([stays.instanceId])
    expect(roomEvents(h, Q)).toHaveLength(0)
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('random 배회 스폰으로 몬스터가 들어오면 같은 방 플레이어가 새 몬스터가 있는 world:room을 받고, 다른 방 플레이어는 받지 않는다', async () => {
    const h = harness({
      arenaTraffic: 50,
      arenaRandom: [WANDERER_NO, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      spawnRng: passingSpawnRng,
      templates: buildSpawnTemplateIndex([wandererTemplate()]),
      seeds: [player(P, '갑돌', ARENA), player(Q, '을순', REVIVE)],
    })
    await h.enter(P)
    await h.enter(Q)
    h.clearSent()

    h.runRandomSpawn()

    const spawned = h.arena.creatures.filter((c) => c.templateId === WANDERER_NO)
    expect(spawned).toHaveLength(1)
    expect(roomEvents(h, P)).toHaveLength(1)
    const view = lastRoomEvent(h, P)
    expect(view.roomId).toBe(ARENA)
    expect(view.refresh).toBe(true)
    expect(view.creatures.map((c) => c.instanceId)).toEqual([spawned[0]?.instanceId])
    expect(view.creatures[0]?.name).toBe('떠돌이 늑대')
    expect(roomEvents(h, Q)).toHaveLength(0)
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
