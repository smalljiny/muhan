import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import {
  ARENA,
  REVIVE,
  START_TICK,
  monster,
  player,
  useTrackedHarness,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { alwaysFireRng } from '../world/autonomic.js'
import { MSUMMO } from '../world/hexFlags.js'
import type { SpawnRng } from '../world/randomSpawn.js'
import { flagsHex, makeCreature } from '../world/roomFixtures.testutil.js'
import { buildSpawnTemplateIndex } from '../world/spawn.js'

/**
 * 배회 몬스터가 오고 떠나면 그 방에 머무는 사람이 `world:wandered`를 받고 `world:room`이 뒤따른다 — 프로덕션
 * 조립 경로.
 *
 * 단위 테스트는 각 고리를 따로 고정했다: `world/creatureTick.test.ts`·`world/randomSpawn.test.ts`(통지 횟수와
 * 순서), `world/wanderNoticeBinding.test.ts`(지연 바인딩 위임), `ws/wanderNoticeNotifier.test.ts`(받는 사람·예외
 * 격리). 이 파일은 boot 순서로 만든 슬롯과 wiring이 꽂은 핸들러를 한 경로로 관통한다.
 */

/** `ARENA`에 머무는 두 사람. */
const P = 'char-p'
const Q = 'char-q'
/** 다른 방(`REVIVE`)에 있는 사람. */
const FAR = 'char-far'
/** autonomic wander 게이트(마지막 배회 판정 후 20초 초과) 너머의 시각. 활성화 시각이 `START_TICK`이다. */
const PAST_WANDER_GATE = START_TICK + 21
/** 배회 후보이자 소환 대상인 몬스터 번호. */
const TEMPLATE_NO = 13

const harness = useTrackedHarness()

/** traffic 게이트 통과(roll100=1)·첫 후보 슬롯·그룹 크기 최댓값. */
const passingSpawnRng: SpawnRng = { roll100: () => 1, pickIndex: () => 0, groupSize: (max) => max }

const templates = buildSpawnTemplateIndex([
  { ...makeCreature('', '건달'), id: TEMPLATE_NO, numwander: 3 },
])

/** 세 사람이 들어온 하네스. 진입 때 보낸 이벤트는 지운다. */
async function enteredHarness(options: Omit<HarnessOptions, 'seeds'>): Promise<LiveWorldHarness> {
  const h = harness({
    ...options,
    seeds: [player(P, '갑돌', ARENA), player(Q, '을순', ARENA), player(FAR, '병수', REVIVE)],
  })
  for (const id of [P, Q, FAR]) await h.enter(id)
  h.clearSent()
  return h
}

function typesFor(h: LiveWorldHarness, characterId: string): string[] {
  return h.eventsFor(characterId).map((e) => e.type)
}

describe('몬스터 tick 프로덕션 조립 — 배회 몬스터의 등장과 퇴장 알림', () => {
  it('여러 마리가 나타나면 같은 방의 두 사람이 수를 실은 알림 한 건과 world:room을 이 순서로 받는다', async () => {
    const h = await enteredHarness({
      arenaTraffic: 50,
      arenaRandom: [TEMPLATE_NO, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      spawnRng: passingSpawnRng,
      templates,
    })

    h.runRandomSpawn()

    expect(h.arena.creatures).toHaveLength(3)
    for (const id of [P, Q]) {
      expect(typesFor(h, id)).toEqual(['world:wandered', 'world:room'])
      expect(h.eventsFor(id)[0]).toEqual({
        type: 'world:wandered',
        roomId: ARENA,
        name: '건달',
        change: { change: 'arrived', count: 3 },
      })
    }
    expect(h.eventsFor(FAR)).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('몬스터가 떠나면 같은 방의 두 사람이 알림과 world:room을 이 순서로 받는다', async () => {
    const leaves = monster(`${ARENA}:c0`, '들쥐')
    const stays = monster(`${ARENA}:c1`, '오크', { nextActionAt: PAST_WANDER_GATE + 100 })
    const h = await enteredHarness({
      arenaCreatures: [leaves, stays],
      arenaTraffic: 100,
      autonomicRng: alwaysFireRng, // wander-out 굴림을 항상 통과시킨다
    })

    h.setNow(PAST_WANDER_GATE)
    h.runCreatureTick()

    expect(h.arena.creatures.map((c) => c.instanceId)).toEqual([stays.instanceId])
    for (const id of [P, Q]) {
      expect(typesFor(h, id)).toEqual(['world:wandered', 'world:room'])
      expect(h.eventsFor(id)[0]).toEqual({
        type: 'world:wandered',
        roomId: ARENA,
        name: '들쥐',
        change: { change: 'left' },
      })
    }
    expect(h.eventsFor(FAR)).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('몬스터를 처치하고 그 자리에 몬스터가 소환돼도 아무도 world:wandered를 받지 않는다', async () => {
    const summoner = monster(`${ARENA}:c0`, '소환사', {
      flags: flagsHex(MSUMMO),
      special: TEMPLATE_NO,
    })
    const h = await enteredHarness({ arenaCreatures: [summoner], templates })

    h.wiring.attackDeps.fireCreatureDeath(summoner, h.arena, h.now())

    expect(h.arena.creatures.map((c) => c.templateId)).toEqual([TEMPLATE_NO])
    expect(h.allSent().filter(([, event]) => event.type === 'world:wandered')).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
