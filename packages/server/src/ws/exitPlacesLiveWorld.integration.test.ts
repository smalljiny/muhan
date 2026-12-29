import { describe, expect, it, vi } from 'vitest'
import type { ClientCommand } from 'shared'

// 굴림 결정성 — `exploredRoomsLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { addExploredRoom } from '../exploration/exploredRooms.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { makeExitTo } from '../world/roomFixtures.testutil.js'
import {
  MISS,
  monster,
  MONSTER_HIT,
  only,
  player,
  useTrackedHarness,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import {
  createHookControl,
  DEST,
  EXIT,
  harnessOptions,
  LOOK,
  MOVER,
  openExit,
  run,
  SOURCE,
  worldMapWith,
  type MoveCase,
} from './roomHookFailure.testutil.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'

/**
 * 옆방 이름(region-map-exploration 스펙 §3.4) — 실제 `createLiveWorldWiring` 조립에서 방 화면을 보내는 경로가
 * 받는 사람의 기록으로 `exitPlaces`를 싣는지 본다. 규칙 자체는 `revealExit.test.ts`가 맡는다.
 */

const OTHER = 'char-other'
const VISITOR = 'char-visitor'
const BACK = '남'
const COIN_ID = 'obj-coin'

const go = (direction: string): ClientCommand => ({ type: 'world:move', direction })

const harness = useTrackedHarness()

/** 전투장(출발 방)과 광장(도착 방)이 서로 이어진 하네스. */
async function enter(
  options: Partial<HarnessOptions> = {},
  scene: Pick<MoveCase, 'character' | 'creature' | 'inventory'> = {},
): Promise<LiveWorldHarness> {
  const h = harness({
    ...harnessOptions(scene, createHookControl(), [player(OTHER, '길손', SOURCE)]),
    worldMap: worldMapWith(),
    ...options,
  })
  openExit(h)
  h.wiring.liveWorldBinding.resolveRoom(DEST)?.exits.push(makeExitTo(BACK, SOURCE))
  await h.enter(MOVER)
  await h.enter(OTHER)
  h.clearSent()
  return h
}

function look(h: LiveWorldHarness) {
  const event = only(run(h.wiring, MOVER, LOOK), 'info:result')
  if (event.action !== 'look' || event.kind !== 'room') throw new Error('방 뷰가 아니다')
  return event
}

describe('옆방 이름 — 라이브 조립', () => {
  it('안 가 본 옆방은 모름이고 `봐` 결과에 그 이름과 번호가 없다', async () => {
    const h = await enter()

    const event = look(h)

    expect(event.view).toMatchObject({ exits: [EXIT], exitPlaces: [null] })
    expect(JSON.stringify(event)).not.toContain('광장')
    expect(JSON.stringify(event)).not.toContain(String(DEST))
  })

  it('이동하면 떠나온 방의 이름이 도착 화면에 오고, 돌아오면 가 본 방의 이름이 온다', async () => {
    const h = await enter()

    const arrived = only(run(h.wiring, MOVER, go(EXIT)), 'world:room')
    const returned = only(run(h.wiring, MOVER, go(BACK)), 'world:room')

    expect(arrived).toMatchObject({ roomId: DEST, exits: [BACK], exitPlaces: ['전투장'] })
    expect(returned).toMatchObject({ roomId: SOURCE, exits: [EXIT], exitPlaces: ['광장'] })
    expect(JSON.stringify(returned)).not.toContain(String(DEST))
  })

  it('출구 너머를 엿본 화면도 보는 사람의 기록을 쓰고, 엿본 방은 여전히 모름이다', async () => {
    const h = await enter()

    const peeked = only(run(h.wiring, MOVER, { ...LOOK, target: EXIT }), 'info:result')

    expect(peeked).toMatchObject({ view: { exits: [BACK], exitPlaces: ['전투장'] } })
    expect(look(h).view.exitPlaces).toEqual([null])
  })

  it('한 동작으로 여러 명에게 가는 방 화면이 저마다의 기록을 쓴다', async () => {
    const coin = makeObjectInstance({
      _id: COIN_ID,
      name: '구슬',
      owner: { type: 'character', id: MOVER },
    })
    // 관찰자가 둘이라야 한 투영기를 나눠 쓴다. 한 사람은 광장을 다녀왔고 한 사람은 아니다.
    const seeds = [
      player(MOVER, '나그네', SOURCE),
      player(OTHER, '길손', SOURCE),
      player(VISITOR, '유람객', SOURCE, { exploredRooms: addExploredRoom('', DEST) }),
    ]
    const h = await enter({ seeds }, { inventory: [coin] })
    await h.enter(VISITOR)
    h.clearSent()

    const events = run(h.wiring, MOVER, { type: 'item:drop', objectId: COIN_ID })

    expect(only(events, 'world:room').exitPlaces).toEqual([null])
    expect(only(h.eventsFor(OTHER), 'world:room').exitPlaces).toEqual([null])
    expect(only(h.eventsFor(VISITOR), 'world:room').exitPlaces).toEqual(['광장'])
  })

  it('죽어서 부활하면 부활한 방의 화면에 죽은 방의 이름이 온다', async () => {
    const creature = monster(`${String(SOURCE)}:c0`, '고블린', { enemies: [MOVER] })
    const h = await enter({ omitReviveRoom: false }, { character: { hpCurrent: 1 }, creature })
    h.revive.exits.push(makeExitTo(BACK, SOURCE), makeExitTo(EXIT, DEST))
    combatRngScript.load([MONSTER_HIT, MISS])

    h.runCreatureTick()

    const revived = only(h.eventsFor(MOVER), 'world:room')
    expect(revived).toMatchObject({ name: '부활의 방', exitPlaces: ['전투장', null] })
  })

  it('처음부터 보이는 방은 가 보지 않아도 이름이 온다', async () => {
    const h = await enter({ worldMap: worldMapWith(DEST) })
    expect(look(h).view.exitPlaces).toEqual(['광장'])
  })

  it('배치가 없는 조립은 다녀온 방도 모름으로 보낸다', async () => {
    const h = await enter({ worldMap: undefined })

    const events = run(h.wiring, MOVER, go(EXIT))
    run(h.wiring, MOVER, go(BACK))

    expect(only(events, 'world:room').exitPlaces).toEqual([null])
    expect(look(h).view.exitPlaces).toEqual([null])
  })
})
