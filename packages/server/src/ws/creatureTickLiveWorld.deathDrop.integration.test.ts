import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema, type ObjectInstance, type ServerEvent } from 'shared'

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
  monster,
  player,
  only,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { floorInstanceIdOf } from '../items/toFloorItem.js'
import { ARMOR, SHARP, WIELD_SLOT } from '../items/taxonomy.js'
import { F_ISSET, OPERM2, OTEMPP } from '../world/hexFlags.js'
import { RSUVIV } from '../world/moveGates.js'
import { roomFlags } from '../world/roomFixtures.testutil.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { skipWorldNotices } from './worldNotice.testutil.js'

/**
 * 플레이어 사망 장비 처리 — 몬스터 전투 tick 프로덕션 조립 통합 테스트(#226, 스펙 §3.1~§3.3).
 *
 * boot 순서대로 조립한 하네스(`creatureTickLiveWorld.testutil.ts`)에서 착용 장비를 든 플레이어가 몬스터에게
 * 죽으면, 사망 seam이 무기를 사망한 방 바닥(OPERM2·OTEMPP)에 두고 나머지 착용품을 소지품으로 내리며, 라운드
 * 통지기가 부활 이동 알림 뒤 본인 death 스냅샷과 사망한 방 관찰자 world:room을 보내는지 끝까지 관통한다.
 *
 * 굴림 예산: 몬스터 근접 명중 1(표적 HP 1 → 사망 대기) + P 반격 빗맞음 1. 다른 굴림은 없다.
 */

const P = 'char-p'
const O = 'char-o'

/** 착용 무기(무기 칸) — 몬스터 처치든 자기 사망이든 바닥으로 가고 temp_perm 대상이다. */
const sword: ObjectInstance = makeObjectInstance({
  _id: 'obj-sword',
  name: '장검',
  owner: { type: 'character', id: P },
  type: SHARP,
  equipped: true,
  slot: WIELD_SLOT,
  ndice: 1,
  sdice: 6,
  adjustment: 3,
  shotsmax: 10,
  shotscur: 10,
})
/** 착용 갑옷(몸 칸) — 몬스터 처치면 소지품으로 내린다. */
const armor: ObjectInstance = makeObjectInstance({
  _id: 'obj-armor',
  name: '갑옷',
  owner: { type: 'character', id: P },
  type: ARMOR,
  equipped: true,
  slot: 0,
  armor: 10,
})

const harness = useTrackedHarness()

/** 몬스터가 HP 1의 P를 죽이는 시나리오. O는 사망한 방(전투장)에 남는 관찰자다. */
async function killedByMonster(options: { readonly arenaFlags?: readonly number[] } = {}) {
  const m = monster(`${ARENA}:c0`, '고블린', { enemies: [P] })
  const h = harness({
    arenaCreatures: [m],
    ...(options.arenaFlags === undefined ? {} : { arenaFlags: options.arenaFlags }),
    inventories: { [P]: [sword, armor] },
    seeds: [player(P, '갑돌', ARENA, { hpCurrent: 1 }), player(O, '구경꾼', ARENA)],
  })
  await h.enter(P)
  await h.enter(O)
  h.clearSent()
  const before = h.state(P)

  combatRngScript.load([MONSTER_HIT, MISS])
  h.runCreatureTick()
  expect(combatRngScript.remaining()).toBe(0)
  expect(h.live(P).currentRoom).toBe(REVIVE)
  return { h, before }
}

function inventoryOf(h: LiveWorldHarness, id: string): readonly ObjectInstance[] {
  const live = h.liveRegistry.get(id)
  if (live === undefined) throw new Error(`라이브 엔트리 없음: ${id}`)
  return live.inventory
}

describe('사망 장비 처리 — 몬스터 전투 tick 프로덕션 조립(#226)', () => {
  it('몬스터에게 죽으면 무기는 사망한 방 바닥에 OPERM2·OTEMPP로 생기고 나머지 착용품은 equipped:false로 소지품에 남는다', async () => {
    const { h } = await killedByMonster()
    skipWorldNotices(h.send)

    const floorSword = h.arena.items.find((i) => i.instanceId === floorInstanceIdOf(sword._id))
    expect(floorSword?.name).toBe('장검')
    expect(F_ISSET(floorSword?.flags ?? '', OPERM2)).toBe(true)
    expect(F_ISSET(floorSword?.flags ?? '', OTEMPP)).toBe(true)

    // 내린 착용품은 슬롯을 비운다(slot null).
    expect(inventoryOf(h, P).map((o) => [o._id, o.equipped, o.slot])).toEqual([
      [armor._id, false, null],
    ])

    // 본인: 부활 이동 알림 뒤 최신 소지품으로 death 스냅샷 1건.
    const events = h.eventsFor(P)
    expect(events.map((e) => e.type)).toEqual([
      'combat:round',
      'character:stats',
      'world:room',
      'inventory:snapshot',
    ])
    expect(only(events, 'inventory:snapshot')).toEqual({
      type: 'inventory:snapshot',
      reason: 'death',
      items: [{ id: armor._id, name: '갑옷', equipped: false, slot: null }],
    })
  })

  it('RSUVIV 방에서 죽으면 장비는 그대로이고 death 스냅샷은 나간다', async () => {
    const { h } = await killedByMonster({ arenaFlags: roomFlags(RSUVIV) })

    expect(h.arena.items).toEqual([])
    // 소지품은 진입 순서(`compareInventoryOrder` 정렬)를 그대로 둔다.
    expect(inventoryOf(h, P).map((o) => [o._id, o.equipped, o.slot])).toEqual([
      [armor._id, true, 0],
      [sword._id, true, WIELD_SLOT],
    ])
    const snapshot = only(h.eventsFor(P), 'inventory:snapshot')
    expect(snapshot.reason).toBe('death')
    expect(snapshot.items.map((i) => [i.id, i.equipped])).toEqual([
      [armor._id, true],
      [sword._id, true],
    ])
  })

  it('부활 뒤 전투상태 armor·thaco가 낙하 뒤 장비로 계산된다', async () => {
    const { h, before } = await killedByMonster()
    const after = h.state(P)
    // 착용품이 하나도 없는 같은 캐릭터의 전투상태 — 낙하 뒤 장비(무기 바닥, 갑옷 내림)와 같아야 한다.
    const postDrop = assemblePlayerCombatState(
      { character: h.live(P), inventory: inventoryOf(h, P) },
      after.flags,
    )
    const unequipped = assemblePlayerCombatState(
      { character: h.live(P), inventory: [] },
      after.flags,
    )

    expect(after.weapon).toBeNull()
    expect(after.armor).toBe(unequipped.armor)
    expect(after.thaco).toBe(unequipped.thaco)
    expect(after.armor).toBe(postDrop.armor)
    expect(after.thaco).toBe(postDrop.thaco)
    // 사망 전에는 갑옷·무기가 기여했다 — 같은 값이면 이 테스트가 장비 반영을 가르지 못한다.
    expect(before.weapon).not.toBeNull()
    expect([before.armor, before.thaco]).not.toEqual([after.armor, after.thaco])
  })

  it('사망한 방에 남은 점유자가 낙하 아이템이 보이는 world:room을 받는다', async () => {
    const { h } = await killedByMonster()
    skipWorldNotices(h.send)

    const observed = h.eventsFor(O)
    expect(observed.map((e) => e.type)).toEqual(['world:presence', 'world:room'])
    const view = only(observed, 'world:room')
    expect(view.roomId).toBe(ARENA)
    expect(view.items.map((i) => i.name)).toContain('장검')
    expect(view.occupants.map((o) => o.characterId)).not.toContain(P)
  })

  it('떨어진 무기를 주우면 OPERM2·OTEMPP가 해제된다', async () => {
    const { h } = await killedByMonster()
    const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), {
      get: h.wiring.getDeps,
    })

    const result = dispatch(
      registry,
      { type: 'item:get', instanceId: floorInstanceIdOf(sword._id), id: 'g1' },
      { accountId: `acct-${O}`, characterId: O },
      createPermissivePermissionAdapter(),
    )
    for (const event of result.events) {
      expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
    }

    expect(result.events.map((e: ServerEvent) => e.type)).toContain('inventory:added')
    expect(h.arena.items.some((i) => i.name === '장검')).toBe(false)
    const picked = inventoryOf(h, O).find((o) => o.name === '장검')
    expect(picked).toBeDefined()
    expect(F_ISSET(picked?.flags ?? '', OPERM2)).toBe(false)
    expect(F_ISSET(picked?.flags ?? '', OTEMPP)).toBe(false)
  })
})
