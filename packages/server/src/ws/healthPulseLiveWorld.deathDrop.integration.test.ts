import { describe, it, expect, vi } from 'vitest'
import type { ObjectInstance } from 'shared'

// 굴림 결정성 — `healthPulseLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  REVIVE,
  START_TICK,
  player,
  only,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { INITIAL_HEAL_INTERVAL_SEC } from './healthPulseWiring.js'
import { INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { floorInstanceIdOf } from '../items/toFloorItem.js'
import { ARMOR, SHARP, WIELD_SLOT } from '../items/taxonomy.js'
import { F_ISSET, OPERM2, OTEMPP } from '../world/hexFlags.js'
import { skipWorldNotices } from './worldNotice.testutil.js'

/**
 * 플레이어 사망 장비 처리 — health-pulse(DoT) 프로덕션 조립 통합 테스트(#226, 스펙 §3.1~§3.3).
 *
 * 독 DoT 사망은 `killer`가 없어 `'player'` 원인이다(스펙 D2) — 무기를 포함한 착용품이 모두 사망한 방 바닥으로
 * 가고, temp_perm(OPERM2·OTEMPP)은 무기에만 켜진다. health-pulse 처리기가 부활 이동 알림 뒤 본인 death 스냅샷과
 * 사망한 방 관찰자 world:room을 보내고 stats로 끝나는지 boot 순서 조립 하네스로 관통한다.
 *
 * 굴림 예산: 독 피해 1(HP 1 → 사망 래치). 다른 굴림은 없다.
 */

const P = 'char-p'
const O = 'char-o'
/** 첫 pulse 실행 시각 — START_TICK 초기화 뒤 처음으로 도래하는 tick. */
const FIRST_PULSE = START_TICK + INITIAL_HEAL_INTERVAL_SEC + 1
/** 독 피해 굴림 `rng(1, trunc(hpmax/5))`. */
const POISON_ROLL = 5

const sword: ObjectInstance = makeObjectInstance({
  _id: 'obj-sword',
  name: '장검',
  owner: { type: 'character', id: P },
  type: SHARP,
  equipped: true,
  slot: WIELD_SLOT,
  ndice: 1,
  sdice: 6,
  shotsmax: 10,
  shotscur: 10,
})
const armor: ObjectInstance = makeObjectInstance({
  _id: 'obj-armor',
  name: '갑옷',
  owner: { type: 'character', id: P },
  type: ARMOR,
  equipped: true,
  slot: 0,
  armor: 10,
})
/** 비착용 소지품 — 사망 장비 처리 대상이 아니다(스펙 D1). */
const bread: ObjectInstance = makeObjectInstance({
  _id: 'obj-bread',
  name: '빵',
  owner: { type: 'character', id: P },
})

const harness = useTrackedHarness()

function floorItem(h: LiveWorldHarness, objectId: string) {
  const item = h.arena.items.find((i) => i.instanceId === floorInstanceIdOf(objectId))
  if (item === undefined) throw new Error(`바닥에 없음: ${objectId}`)
  return item
}

describe('사망 장비 처리 — health-pulse DoT 프로덕션 조립(#226)', () => {
  it('DoT로 죽으면 착용품이 모두 사망한 방 바닥으로 가고 OPERM2·OTEMPP는 무기에만 켜진다', async () => {
    const h = harness({
      inventories: { [P]: [sword, armor, bread] },
      seeds: [
        player(P, '갑돌', ARENA, {
          hpCurrent: 1,
          statusEffects: { poison: { until: INDEFINITE_UNTIL, interval: 0 } },
        }),
        player(O, '구경꾼', ARENA),
      ],
    })
    await h.enter(P)
    await h.enter(O)
    // 입장 직후 스케줄을 심는다(이 실행은 초기화만 한다).
    h.runHealthPulse()

    h.setNow(FIRST_PULSE)
    h.clearSent()
    combatRngScript.load([POISON_ROLL])
    h.runHealthPulse()
    skipWorldNotices(h.send)
    expect(combatRngScript.remaining()).toBe(0)
    expect(h.logger.error).not.toHaveBeenCalled()

    expect(h.live(P).currentRoom).toBe(REVIVE)
    // 바닥: 무기가 먼저(규칙 a), 이어서 나머지 착용품(규칙 b, 원인 'player') 순서로 하나씩 이름 순서 자리에
    // 넣는다(D9) — '갑옷' < '장검'이라 갑옷이 앞이다. temp_perm은 무기뿐이다.
    const floorSword = floorItem(h, sword._id)
    const floorArmor = floorItem(h, armor._id)
    expect(h.arena.items.map((i) => i.instanceId)).toEqual([
      floorInstanceIdOf(armor._id),
      floorInstanceIdOf(sword._id),
    ])
    expect([F_ISSET(floorSword.flags, OPERM2), F_ISSET(floorSword.flags, OTEMPP)]).toEqual([
      true,
      true,
    ])
    expect([F_ISSET(floorArmor.flags, OPERM2), F_ISSET(floorArmor.flags, OTEMPP)]).toEqual([
      false,
      false,
    ])
    // 소지품에는 비착용 빵만 남는다.
    expect(h.liveRegistry.get(P)?.inventory.map((o) => o._id)).toEqual([bread._id])
    expect(h.state(P).weapon).toBeNull()

    // 본인: 부활 방 world:room → death 스냅샷 → stats(pulse 사망 순서).
    const events = h.eventsFor(P)
    expect(events.map((e) => e.type)).toEqual([
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    expect(only(events, 'inventory:snapshot')).toEqual({
      type: 'inventory:snapshot',
      reason: 'death',
      items: [{ id: bread._id, name: '빵', equipped: false, slot: null }],
    })
    // 사망한 방 관찰자: exited presence → 낙하 아이템이 보이는 world:room. O 자신의 재생 pulse stats는 뺀다.
    const observed = h.eventsFor(O).filter((e) => e.type !== 'character:stats')
    expect(observed.map((e) => e.type)).toEqual(['world:presence', 'world:room'])
    const view = only(observed, 'world:room')
    expect(view.roomId).toBe(ARENA)
    expect(view.items.map((i) => i.name)).toEqual(['갑옷', '장검'])
  })
})
