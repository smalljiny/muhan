import { describe, it, expect, vi } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import { assembleDeathSeams } from './assembleDeathSeams.js'
import { NO_FLAGS, makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { createCreatureLedgers } from '../combat/creatureLedgers.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { distributeCreatureDeath } from '../combat/deathDistribution.js'
import { accumulateDamage, registerEnemy } from '../combat/enmity.js'
import type { PlayerCombatState } from '../combat/playerState.js'

/**
 * firePlayerDeath — 죽인 몬스터에서만 적 항목·원장 항목을 짝으로 지운다(스펙 G2b §3.4, D7·D8).
 *
 * 오라클 `die()`(`creature.c:400-413`)는 죽인 주체가 몬스터일 때 **그 몬스터 하나**에서만 `del_enm_crt`를
 * 부르고, etag를 free하므로 누적 피해도 함께 사라진다. 다른 몬스터는 적 항목과 누적 피해를 유지한다.
 * 그래서 부활한 플레이어가 죽인 몬스터를 다시 잡으면 보상은 부활 이후 피해로만 계산되고, 죽이지 않은
 * 몬스터를 잡으면 사망 전 피해가 보상에 들어간다. DoT 사망(죽인 주체 없음)은 어느 몬스터에서도 지우지 않는다.
 *
 * 원장·레지스트리는 실제 구현을 쓴다 — 보상은 원장 값으로 계산되므로 "원장 항목이 실제로 사라졌는가"를
 * 사망 분배 결과까지 이어서 관측한다.
 */

const P = 'char-1'
const Q = 'char-2'
const ROOM_ID = 50
const REVIVE_ROOM_ID = 1008

/** 몬스터 A·B — exp 100, hpmax 20이라 피해 1당 exp 5로 원장 값 차이가 보상에 그대로 드러난다. */
function makeMonster(instanceId: string, name: string, enemies: readonly string[]) {
  return makeCreature(instanceId, name, {
    hpmax: 20,
    hpcur: 20,
    experience: 100,
    alignment: 0,
    enemies: [...enemies],
  })
}

function makeDeadPlayer(): PlayerCombatState {
  return {
    characterId: P,
    hpCurrent: 0,
    mpCurrent: 3,
    level: 7,
    class: 4,
    effectiveStrength: 16,
    effectiveIntelligence: 10,
    piety: 0,
    armor: 5,
    thaco: 18,
    dexterity: 18,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    flags: NO_FLAGS,
    alignment: 1,
    weapon: null,
    nextAttackAt: 0,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
  }
}

/**
 * 한 방(50)에 몬스터 A·B, 플레이어 P가 둘 다의 `enemies`에 있고 두 원장에 피해가 누적된 상태.
 * A에는 다른 공격자 Q도 적·원장 항목으로 있어 "P 항목만 지운다"를 가른다.
 */
function arrange() {
  const liveRegistry = createLiveCharacterRegistry()
  const ledgers = createCreatureLedgers()
  const combatRegistry = createCombatRegistry()
  const reviveRoom = makeRoom({ roomId: REVIVE_ROOM_ID, name: '부활의 방' })
  const seams = assembleDeathSeams({
    liveRegistry,
    ledgers,
    markCharacterDirty: vi.fn(),
    creatureDeathDeps: {
      templates: buildSpawnTemplateIndex([]),
      alloc: createInstanceIdAllocator(),
    },
    logger: { error: vi.fn() },
    playerDeathDeps: {
      resolveRoom: (roomId) => (roomId === REVIVE_ROOM_ID ? reviveRoom : undefined),
      combatRegistry,
      onRoomEntered: vi.fn(),
      onRoomLeft: vi.fn(),
      markObjectDirty: vi.fn(),
      markObjectDeleted: vi.fn(),
    },
  })

  liveRegistry.register({
    character: makeCharacter({ _id: P, experience: 100_000, currentRoom: ROOM_ID }),
    inventory: [],
  })
  const dead = makeDeadPlayer()
  combatRegistry.register(dead)

  const a = makeMonster(`${ROOM_ID}:c0`, '몹A', [Q, P])
  const b = makeMonster(`${ROOM_ID}:c1`, '몹B', [P])
  const room: RoomNode = makeRoom({
    roomId: ROOM_ID,
    creatures: [a, b],
    occupants: new Set([P]),
  })
  accumulateDamage(ledgers.for(a.instanceId), Q, 3)
  accumulateDamage(ledgers.for(a.instanceId), P, 4)
  accumulateDamage(ledgers.for(b.instanceId), P, 5)

  return { liveRegistry, ledgers, seams, dead, room, a, b }
}

/** 원장 값을 그대로 담은 새 Map으로 사망 분배를 계산해 P의 보상 exp를 돌려준다(기대값 산출용). */
function expectedAward(dead: CreatureInstance, room: RoomNode, entries: [string, number][]) {
  const award = distributeCreatureDeath(dead, room, new Map(entries), {}).awards.find(
    (a) => a.playerId === P,
  )
  return award?.exp ?? 0
}

describe('assembleDeathSeams — firePlayerDeath killer 범위(G2b)', () => {
  it('(a) A에게 죽으면 A의 enemies·원장에서 P만 빠지고, Q 항목과 B의 enemies·원장은 그대로다', () => {
    const { ledgers, seams, dead, room, a, b } = arrange()

    seams.firePlayerDeath(dead, room, 500, a)

    expect(a.enemies).toEqual([Q])
    expect(ledgers.for(a.instanceId).has(P)).toBe(false)
    expect(ledgers.for(a.instanceId).get(Q)).toBe(3)
    expect(b.enemies).toEqual([P])
    expect(ledgers.for(b.instanceId).get(P)).toBe(5)
  })

  it('(a) 죽인 몬스터 원장에 P만 있었으면 원장 자체가 라우터에서 지워진다(D8)', () => {
    const { ledgers, seams, dead, room, b } = arrange()

    seams.firePlayerDeath(dead, room, 500, b)

    // for()는 원장을 만들므로 부르지 않고 has로만 관측한다.
    expect(ledgers.has(b.instanceId)).toBe(false)
    expect(b.enemies).toEqual([])
  })

  it('(b) 부활 뒤 A를 다시 잡으면 P의 보상은 부활 이후 피해만으로 계산된다', () => {
    const { liveRegistry, ledgers, seams, dead, room, a } = arrange()
    seams.firePlayerDeath(dead, room, 500, a)

    // 부활 이후 재교전 — 적 등록과 피해 누적만 다시 한다.
    registerEnemy(a, P)
    accumulateDamage(ledgers.for(a.instanceId), P, 6)
    const afterRevival = expectedAward(a, room, [
      [Q, 3],
      [P, 6],
    ])
    const withStaleDamage = expectedAward(a, room, [
      [Q, 3],
      [P, 10],
    ])
    expect(afterRevival).not.toBe(withStaleDamage) // 시나리오가 두 경우를 가른다는 전제.
    const before = liveRegistry.get(P)!.character.experience

    seams.fireCreatureDeath(a, room, 600)

    expect(liveRegistry.get(P)!.character.experience - before).toBe(afterRevival)
  })

  it('(c) 죽이지 않은 B를 잡으면 P의 보상에 사망 전 피해가 포함된다', () => {
    const { liveRegistry, seams, dead, room, a, b } = arrange()
    seams.firePlayerDeath(dead, room, 500, a)
    const withPreDeathDamage = expectedAward(b, room, [[P, 5]])
    expect(withPreDeathDamage).toBeGreaterThan(0)
    const before = liveRegistry.get(P)!.character.experience

    seams.fireCreatureDeath(b, room, 600)

    expect(liveRegistry.get(P)!.character.experience - before).toBe(withPreDeathDamage)
  })

  it('(d) killer 없이 죽으면(DoT) A·B 모두 enemies·원장이 그대로다', () => {
    const { ledgers, seams, dead, room, a, b } = arrange()

    seams.firePlayerDeath(dead, room, 500)

    expect(a.enemies).toEqual([Q, P])
    expect(b.enemies).toEqual([P])
    expect(ledgers.for(a.instanceId).get(P)).toBe(4)
    expect(ledgers.for(a.instanceId).get(Q)).toBe(3)
    expect(ledgers.for(b.instanceId).get(P)).toBe(5)
    // 부활 처리 자체는 일어났다 — "아무것도 안 했다"로 통과하지 않게 한다.
    expect(room.occupants.has(P)).toBe(false)
  })
})
