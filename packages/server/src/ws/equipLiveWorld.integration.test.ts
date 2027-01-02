import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`creatureTickLiveWorld.integration.test.ts` 선례). 나머지 dice export(dice·mdice)는 실제 구현 그대로다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import {
  objectSchema,
  serverEventSchema,
  type Character,
  type ClientCommand,
  type ItemInstance,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  NO_CRIT,
  PLAYER_HIT,
  START_TICK,
  expectAllSentWireValid,
  monster,
  only,
  player,
  useTrackedHarness,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { playerBaseDamage } from '../combat/attackStats.js'
import { toCombatant } from '../combat/combatant.js'
import { ARMOR, BODY, FINGER1, SHARP, WIELD } from '../items/taxonomy.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { F_SET, OCURSE } from '../world/hexFlags.js'
import { NO_FLAGS, makeItem } from '../world/roomFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createConnectionContext, type ConnectionContext } from './connection.js'
import { assembleRoomChannelPort } from './liveWorldWiring.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createSessionRegistry } from './sessionRegistry.js'

/**
 * 착용 명령 라이브 통합 테스트(#201 Story 11, 스펙 §3.5 T-L1·T-L3·T-L4) — 명령 deps를 plugin과 같은
 * `buildGameCommandDeps`로, 방 채널을 plugin과 같은 `assembleRoomChannelPort`로 라우터 레지스트리에 연결해
 * 줍기 → 입어 → 장비 → 벗어 → 무장 → 몬스터 공격 1회 → `모두` 벗기를 관통한다(조립은
 * `itemDropContainer.integration.test.ts`의 `buildWorld` 선례).
 *
 * 무장 1타의 굴림은 코드로 확정한 5회다(구현 계획 "무장 1타 굴림 순서"): 명중 `rng(1,30)` → 무기 주사위
 * `rng(1,10)`(장검 1d10) → 크리 `rng(1,100)` → 불발 `rng(1,100)` → 내구도 `rng(0,3)`. 맨손이었다면 두 번째 굴림이
 * `rng(1,5)`라 무기 주사위 값 8이 범위 밖이 되어 큐가 throw한다.
 *
 * 관측: 본인 이벤트는 `dispatch` 반환(`run`이 와이어 스키마로 검증), 관찰자 통지·방 뷰는 wiring transport
 * spy(`h.send`, 각 `it` 끝에서 전송 이벤트 전체를 와이어 검증). 성향 튕김은 이 시나리오가 다루지 않는다(착용 성향
 * 경계는 `items/flags.test.ts`가 고정한다).
 */

const A = 'char-a'
const B = 'char-b'
const A_NAME = '갑돌'
const B_NAME = '을순'
const ARMOR_NAME = '가죽갑옷'
const SWORD_NAME = '장검'
const DUMMY_ID = 'm-dummy'
const DUMMY_NAME = '허수아비'
const DUMMY_HP = 1000

/** 장검 1d10 무기 주사위 굴림 값 — 맨손 FIGHTER 1d5 범위 밖이라 맨손 분기로는 소비될 수 없다. */
const WEAPON_ROLL = 8
/** 불발 굴림 `rng(1,100)` — 숙련 0에서 `roll <= 5`가 거짓(불발 없음). */
const NO_FUMBLE = 50
/** 내구도 굴림 `rng(0,3)` — `roll === 0`이 거짓(내구도 감소 없음). */
const NO_DURABILITY = 2

/** 바닥 방어구(BODY) — 게이트 통과 근거는 구현 계획 Story 11 "픽스처 게이트 대조". */
function floorArmor(): ItemInstance {
  return makeItem(`${ARENA}:i-armor`, ARMOR_NAME, NO_FLAGS, [], {
    type: ARMOR,
    wearflag: BODY,
    armor: 2,
    shotscur: 10,
    shotsmax: 10,
    weight: 2,
    value: 30,
  })
}

/** 바닥 무기(WIELD, 1d10). */
function floorSword(): ItemInstance {
  return makeItem(`${ARENA}:i-sword`, SWORD_NAME, NO_FLAGS, [], {
    type: SHARP,
    wearflag: WIELD,
    ndice: 1,
    sdice: 10,
    pdice: 0,
    shotscur: 10,
    shotsmax: 10,
    weight: 2,
    value: 30,
  })
}

/** 진입 소지품 — 스키마를 통과한 저주 착용 반지(FINGER1, slot 8). */
const cursedRing = objectSchema.parse(
  makeObjectInstance({
    _id: 'cursed-ring-a',
    owner: { type: 'character', id: A },
    name: '저주반지',
    type: ARMOR,
    wearflag: FINGER1,
    equipped: true,
    slot: 8,
    shotscur: 10,
    shotsmax: 10,
    flags: F_SET(NO_FLAGS, OCURSE),
  }),
)

/** 진입 소지품 — 스키마를 통과한 저주 없는 착용 갑옷(BODY, slot 0). */
const plainArmor = objectSchema.parse(
  makeObjectInstance({
    _id: 'plain-armor-a',
    owner: { type: 'character', id: A },
    name: '무명갑옷',
    type: ARMOR,
    wearflag: BODY,
    equipped: true,
    slot: 0,
    shotscur: 10,
    shotsmax: 10,
    flags: NO_FLAGS,
  }),
)

interface World {
  readonly h: LiveWorldHarness
  run(actorId: string, command: ClientCommand): readonly ServerEvent[]
}

interface WorldOptions {
  readonly seeds: readonly Character[]
  readonly arenaCreatures?: HarnessOptions['arenaCreatures']
  readonly inventories?: HarnessOptions['inventories']
}

const harness = useTrackedHarness()

/** 등장인물을 입장·세션 등록하고 plugin과 같은 조립으로 레지스트리를 만든다(가짜 소켓 = characterId). */
async function buildWorld(options: WorldOptions): Promise<World> {
  const h = harness({
    seeds: options.seeds,
    arenaCreatures: options.arenaCreatures,
    inventories: options.inventories,
  })
  const sessionRegistry = createSessionRegistry()
  const socketByCtx = new Map<ConnectionContext, string>()
  for (const seed of options.seeds) {
    await h.enter(seed._id)
    const ctx = createConnectionContext()
    sessionRegistry.register(seed._id, `acct-${seed._id}`, ctx, () => {})
    socketByCtx.set(ctx, seed._id)
  }
  const channelPort = assembleRoomChannelPort<string>({
    resolveRoom: h.wiring.resolveRoom,
    resolveRoomById: h.wiring.resolveRoomById,
    registry: sessionRegistry,
    resolveSocket: (connection) => socketByCtx.get(connection),
    safeSend: (socket, event) => {
      h.send(socket, event)
      return true
    },
    resolveActorFlags: h.wiring.getDeps.resolveActorFlags,
    logger: { error: vi.fn() },
  })
  const registry = createCommandRegistry(
    channelPort,
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  h.clearSent()
  return {
    h,
    run(actorId, command) {
      const result = dispatch(
        registry,
        command,
        { accountId: `acct-${actorId}`, characterId: actorId },
        createPermissivePermissionAdapter(),
      )
      expect(result.outcome).toBe('handled')
      // 본인 이벤트는 전송 spy를 거치지 않으므로 여기서 와이어 스키마로 직접 검증한다.
      for (const event of result.events) {
        expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
      }
      return result.events
    },
  }
}

function seedsAB(): Character[] {
  return [
    player(A, A_NAME, ARENA, { lastSeenTick: START_TICK }),
    player(B, B_NAME, ARENA, { lastSeenTick: START_TICK }),
  ]
}

function typesOf(events: readonly ServerEvent[]): string[] {
  return events.map((e) => e.type)
}

/** 라이브 소지품에서 이름으로 찾는다(없으면 throw). */
function ownedByName(h: LiveWorldHarness, characterId: string, name: string): ObjectInstance {
  const live = h.liveRegistry.get(characterId)
  if (live === undefined) throw new Error(`라이브 엔트리 없음: ${characterId}`)
  const found = live.inventory.find((o) => o.name === name)
  if (found === undefined) throw new Error(`소지품에 없음: ${name}`)
  return found
}

describe('착용 명령 라이브 왕복 (줍기 → 입어 → 장비 → 벗어 → 무장 → 공격 → 모두 벗기)', () => {
  it('착용 변경이 라이브 소지품·전투상태에 반영되고 장검 무기 주사위가 공격 피해가 된다', async () => {
    const { h, run } = await buildWorld({
      seeds: seedsAB(),
      arenaCreatures: [monster(DUMMY_ID, DUMMY_NAME, { hpmax: DUMMY_HP, hpcur: DUMMY_HP })],
    })
    h.arena.items.push(floorArmor(), floorSword())

    // 1. 줍기 — 방어구·무기.
    expect(typesOf(run(A, { type: 'item:get', target: ARMOR_NAME }))).toEqual([
      'item:got',
      'inventory:added',
      'world:room',
    ])
    expect(typesOf(run(A, { type: 'item:get', target: SWORD_NAME }))).toEqual([
      'item:got',
      'inventory:added',
      'world:room',
    ])
    const armorId = ownedByName(h, A, ARMOR_NAME)._id
    const swordId = ownedByName(h, A, SWORD_NAME)._id

    // 2. 입어 — 게이트를 통과해 BODY slot 0에 착용한다.
    h.clearSent()
    expect(run(A, { type: 'item:wear', target: ARMOR_NAME })).toEqual([
      {
        type: 'inventory:updated',
        items: [{ id: armorId, name: ARMOR_NAME, equipped: true, slot: 0, equipVerb: 'wear' }],
      },
      { type: 'item:equipped', action: 'wear', items: [ARMOR_NAME], wearflag: BODY },
    ])
    expect(ownedByName(h, A, ARMOR_NAME)).toMatchObject({ equipped: true, slot: 0 })
    expect(only(h.eventsFor(B), 'item:observed')).toMatchObject({
      action: 'wear',
      itemNames: [ARMOR_NAME],
      wearflag: BODY,
    })

    // 3. 장비 조회 — 착용품을 포함한 소지품 전체를 싣는다(스펙 §3.2, 기존 투영 그대로).
    expect(run(A, { type: 'equipment:list' })).toEqual([
      {
        type: 'inventory:snapshot',
        reason: 'equipment',
        items: [
          { id: armorId, name: ARMOR_NAME, equipped: true, slot: 0, equipVerb: 'wear' },
          { id: swordId, name: SWORD_NAME, equipped: false, slot: null, equipVerb: 'wield' },
        ],
      },
    ])

    // 4. 벗어.
    expect(run(A, { type: 'item:remove', target: ARMOR_NAME })).toEqual([
      {
        type: 'inventory:updated',
        items: [{ id: armorId, name: ARMOR_NAME, equipped: false, slot: null, equipVerb: 'wear' }],
      },
      { type: 'item:unequipped', items: [ARMOR_NAME] },
    ])
    expect(ownedByName(h, A, ARMOR_NAME)).toMatchObject({ equipped: false, slot: null })

    // 5. 무장 — WIELD slot 19. 공격 전에 등록 전투상태가 즉시 재조립됐는지 본다.
    expect(run(A, { type: 'item:wield', target: SWORD_NAME })).toEqual([
      {
        type: 'inventory:updated',
        items: [{ id: swordId, name: SWORD_NAME, equipped: true, slot: 19, equipVerb: 'wield' }],
      },
      { type: 'item:equipped', action: 'wield', items: [SWORD_NAME], wearflag: null },
    ])
    expect(h.state(A).weapon).toMatchObject({ ndice: 1, sdice: 10, pdice: 0 })

    // 6. 공격 1회 — 명중 → 무기 주사위 → 크리 → 불발 → 내구도.
    // 피해 기대값은 공격 전 상태로 계산한다(공격이 숙련도 등 상태를 바꿔도 흔들리지 않게).
    const beforeAttack = h.state(A)
    combatRngScript.load([PLAYER_HIT, WEAPON_ROLL, NO_CRIT, NO_FUMBLE, NO_DURABILITY])
    const attackEvents = run(A, { type: 'combat:attack', target: DUMMY_NAME })
    expect(typesOf(attackEvents)).not.toContain('error')
    const attacked = only(attackEvents, 'combat:attacked')
    expect(attacked).toMatchObject({ hit: true, died: false, critical: false, fumble: false })
    expect(combatRngScript.consumed()).toEqual([
      [1, 30, 30],
      [1, 10, 8],
      [1, 100, 50],
      [1, 100, 50],
      [0, 3, 2],
    ])
    expect(combatRngScript.remaining()).toBe(0)
    const expectedDamage = Math.max(
      1,
      playerBaseDamage(toCombatant(beforeAttack), () => WEAPON_ROLL),
    )
    const maxBareHanded = Math.max(
      1,
      playerBaseDamage(toCombatant({ ...beforeAttack, weapon: null }), (_min, max) => max),
    )
    expect(attacked.damage).toBe(expectedDamage)
    expect(expectedDamage).toBeGreaterThan(maxBareHanded)
    expect(h.creatureIn(h.arena, DUMMY_ID)?.hpcur).toBe(DUMMY_HP - attacked.damage)

    // 7. 모두 벗기 — 착용품은 장검 하나.
    expect(run(A, { type: 'item:remove', all: true })).toEqual([
      {
        type: 'inventory:updated',
        items: [{ id: swordId, name: SWORD_NAME, equipped: false, slot: null, equipVerb: 'wield' }],
      },
      { type: 'item:unequipped', items: [SWORD_NAME] },
    ])
    expect(ownedByName(h, A, SWORD_NAME)).toMatchObject({ equipped: false, slot: null })
    expect(h.state(A).weapon).toBeNull()

    expectAllSentWireValid(h)
  })
})

describe('저주 착용품 (진입 소지품 주입)', () => {
  it('저주반지 벗기는 상관 키를 반향해 거부되고, 모두 벗기에서 저주반지만 착용 상태로 남는다', async () => {
    const { h, run } = await buildWorld({
      seeds: seedsAB(),
      inventories: { [A]: [cursedRing, plainArmor] },
    })

    expect(run(A, { type: 'item:remove', target: '저주반지', id: 'r1' })).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '이쿠! 그것이 몸에서 떨어지지 않습니다! 저주받은 물건 같군요.',
        correlationId: 'r1',
      },
    ])
    expect(ownedByName(h, A, '저주반지')).toMatchObject({ equipped: true, slot: 8 })

    expect(run(A, { type: 'item:remove', all: true })).toEqual([
      {
        type: 'inventory:updated',
        items: [
          { id: plainArmor._id, name: '무명갑옷', equipped: false, slot: null, equipVerb: 'wear' },
        ],
      },
      { type: 'item:unequipped', items: ['무명갑옷'] },
    ])
    expect(ownedByName(h, A, '저주반지')).toMatchObject({ equipped: true, slot: 8 })
    expect(ownedByName(h, A, '무명갑옷')).toMatchObject({ equipped: false, slot: null })

    expectAllSentWireValid(h)
  })
})
