import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { CreatureInstance, RoomNode, ServerEvent } from 'shared'
import type { HealthPulseHandler } from '../world/healthPulseBinding.js'
import type { UpDmgExpiryHandler } from '../world/upDmgExpiryBinding.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import { makeCreature, flagsHex } from '../world/roomFixtures.testutil.js'
import { MSUMMO } from '../world/hexFlags.js'
import { resolveRoomCreatureById } from '../world/roomTargetResolvers.js'
import type { SpawnTemplate, SpawnTemplateIndex } from '../world/spawn.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { accumulateDamage } from '../combat/enmity.js'
import { defaultCombatRng } from '../combat/dice.js'
import { composeCharacterFlags } from '../character/flags.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { NOW_TICK, makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createHealthPulseHandler } from './healthPulseWiring.js'
import { assembleDeathSeams } from './assembleDeathSeams.js'

// health-pulse 처리기 생성 인자(조립 deps)를 관측하려고 실물로 위임하는 spy로 감싼다 — 동작은 그대로다.
vi.mock('./healthPulseWiring.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./healthPulseWiring.js')>()
  return { ...actual, createHealthPulseHandler: vi.fn(actual.createHealthPulseHandler) }
})

// 사망 seam 조립 인자(playerDeathDeps)를 관측하려고 실물로 위임하는 spy로 감싼다 — 동작은 그대로다.
vi.mock('./assembleDeathSeams.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./assembleDeathSeams.js')>()
  return { ...actual, assembleDeathSeams: vi.fn(actual.assembleDeathSeams) }
})

/**
 * 전투 연결 테스트(Story 7) — `combatRegistry`를 세션 수명에 연결하고 `combat:attack`을 명령
 * 레지스트리에 등록하는 연결을 고정한다.
 *
 * 규칙 산술(명중·피해·보상 공식)은 각 규칙 모듈의 단위 테스트가 이미 담당한다. 여기서 검증하는 것은
 * **연결**뿐이다: (a) 월드 입장 시 전투상태가 등록되는가, (b) 세션 종료가 되쓰기→markDirty→release→
 * remove 순서를 지키는가, (c) 공유 인스턴스(원장·발급기·템플릿)가 갈라지지 않는가, (d) 명령이
 * 레지스트리에 실리는가. 몬스터 전투 tick 조립은 `combatWiring.combatTick.test.ts`, 공용 하네스는
 * `combatWiring.testutil.ts`에 있다.
 */

/** 소환 대상 스폰 템플릿 — CreatureSource 필수 필드 + numwander. */
function makeSpawnTemplate(name: string): SpawnTemplate {
  return {
    name,
    level: 2,
    hpmax: 8,
    mpmax: 0,
    dexterity: 10,
    gold: 0,
    special: 0,
    armor: 0,
    thaco: 20,
    ndice: 1,
    sdice: 4,
    pdice: 0,
    flags: flagsHex(),
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 10,
    piety: 10,
    experience: 5,
    alignment: 0,
    keys: [],
    numwander: 1,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('createLiveWorldWiring — 전투상태 세션 수명 연결', () => {
  it('entry.place 직후 전투상태가 등록되고 캐릭터에서 파생된 값을 싣는다', () => {
    const room = makeRoom(4)
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const character = makeCharacter('char-1', 4)
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })

    expect(wiring.combatRegistry.has('char-1')).toBe(true)
    const state = wiring.combatRegistry.get('char-1')
    expect(state).toBeDefined()
    // 캐릭터 파생 확인 — level은 문서 값 그대로, armor/thaco는 조립기가 캐릭터에서 파생한 값이다.
    const reference = assemblePlayerCombatState(
      { character, inventory: [] },
      composeCharacterFlags(character, NOW_TICK),
    )
    expect(state?.level).toBe(character.level)
    expect(state?.armor).toBe(reference.armor)
    expect(state?.thaco).toBe(reference.thaco)
    expect(state?.hpCurrent).toBe(character.hpCurrent)
  })

  it('레벨이 다른 캐릭터는 다른 thaco로 등록된다(상수 하드코딩 방어)', () => {
    const lowRoom = makeRoom(4)
    const lowGraph = new Map<number, RoomNode>([[4, lowRoom]])
    const low = makeCharacter('char-low', 4, { level: 1 })
    const lowWiring = createLiveWorldWiring(makeBundle(lowGraph, low).bundle)
    lowWiring.liveWorldBinding.entry.place({ character: low, inventory: [] })

    const highRoom = makeRoom(4)
    const highGraph = new Map<number, RoomNode>([[4, highRoom]])
    const high = makeCharacter('char-high', 4, { level: 20 })
    const highWiring = createLiveWorldWiring(makeBundle(highGraph, high).bundle)
    highWiring.liveWorldBinding.entry.place({ character: high, inventory: [] })

    expect(lowWiring.combatRegistry.get('char-low')?.thaco).not.toBe(
      highWiring.combatRegistry.get('char-high')?.thaco,
    )
  })

  // 재접속은 `place`를 다시 부른다(hydrate가 등록된 엔트리를 그대로 반환 → enterCommand가 place 재호출).
  // `entryCore.place`는 멱등이라 조기 반환하는데, 래퍼가 무조건 새 상태를 덮으면 진행 중 전투가 초기화된다.
  it('재접속(place 재호출)이 진행 중 전투상태를 초기화하지 않는다', () => {
    const room = makeRoom(4)
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const character = makeCharacter('char-1', 4)
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)
    const live = { character, inventory: [] }
    wiring.liveWorldBinding.entry.place(live)

    // 전투가 진행돼 hp가 깎이고 쿨다운이 걸린 상태를 만든다.
    const state = wiring.combatRegistry.get('char-1')
    expect(state).toBeDefined()
    if (state !== undefined) {
      state.hpCurrent = 5
      state.mpCurrent = 2
      state.nextAttackAt = 999
    }

    // 재접속 — 같은 엔트리로 place가 다시 불린다.
    wiring.liveWorldBinding.entry.place(live)

    const after = wiring.combatRegistry.get('char-1')
    expect(after?.hpCurrent).toBe(5)
    expect(after?.mpCurrent).toBe(2)
    // 이 값이 0으로 돌아가면 재접속으로 공격 쿨다운을 지울 수 있다.
    expect(after?.nextAttackAt).toBe(999)
  })

  it('종결 뒤 다시 들어오면 남은 대기가 이어진다(#426)', async () => {
    const worldGraph = new Map<number, RoomNode>([[4, makeRoom(4)]])
    const wiring = createLiveWorldWiring(makeBundle(worldGraph, makeCharacter('char-1', 4)).bundle)
    const { entry } = wiring.liveWorldBinding
    entry.place(await entry.hydrate('char-1'))
    const before = wiring.combatRegistry.get('char-1')
    if (before === undefined) throw new Error('전투상태가 없다')
    before.nextTurnAt = 999

    entry.release('char-1')
    entry.place(await entry.hydrate('char-1'))

    const after = wiring.combatRegistry.get('char-1')
    expect(after).not.toBe(before)
    expect(after?.nextTurnAt).toBe(999)
  })

  it('세션 종료는 되쓰기 → markCharacterDirty → release → combatRegistry.remove 순서로 처리한다', () => {
    const room = makeRoom(4)
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const character = makeCharacter('char-1', 4)
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })

    const order: string[] = []
    // 팩토리가 클로저로 Map을 소유하므로 this는 무의미하지만, 분리 참조를 lint가 막아 bind로 고정한다.
    const realGet = wiring.combatRegistry.get.bind(wiring.combatRegistry)
    vi.spyOn(wiring.combatRegistry, 'get').mockImplementation((id: string) => {
      order.push('combat.get')
      return realGet(id)
    })
    const realRemove = wiring.combatRegistry.remove.bind(wiring.combatRegistry)
    vi.spyOn(wiring.combatRegistry, 'remove').mockImplementation((id: string) => {
      order.push('combat.remove')
      realRemove(id)
    })
    h.markDirty.mockImplementation(() => order.push('markDirty'))
    // release는 occupants.delete → onRoomLeft → registry.remove 순서를 담당한다 — 훅이 실행 마커다.
    h.onRoomLeft.mockImplementation(() => order.push('release'))

    wiring.lifecyclePort.onSessionEnd({
      accountId: 'acct-1',
      characterId: 'char-1',
      reason: 'idleTimeout',
    })

    // 제거는 lifecyclePort가 아니라 조립 팩토리의 release 래퍼가 담당한다(place와 대칭) —
    // 그래서 release 훅 마커 뒤에 온다.
    expect(order).toEqual(['combat.get', 'markDirty', 'release', 'combat.get', 'combat.remove'])
  })

  it('전투로 깎인 hp가 종료 시 markCharacterDirty 스냅샷에 실린다', () => {
    const room = makeRoom(4)
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const character = makeCharacter('char-1', 4)
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })

    // 전투 resolver가 in-place로 차감하는 경로를 그대로 흉내낸다(라이브 가변 carve-out).
    const state = wiring.combatRegistry.get('char-1')
    expect(state).toBeDefined()
    if (state === undefined) return
    state.hpCurrent = 11
    state.mpCurrent = 3

    wiring.lifecyclePort.onSessionEnd({
      accountId: 'acct-1',
      characterId: 'char-1',
      reason: 'shutdown',
    })

    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ _id: 'char-1', hpCurrent: 11, mpCurrent: 3 }),
    )
    expect(wiring.combatRegistry.has('char-1')).toBe(false)
  })

  it('hp·mp 되쓰기는 하한 0으로 클램프한다(characterSchema min(0))', () => {
    const room = makeRoom(4)
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const character = makeCharacter('char-1', 4)
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })
    const state = wiring.combatRegistry.get('char-1')
    if (state === undefined) throw new Error('전투상태 미등록')
    state.hpCurrent = -9
    state.mpCurrent = -2

    wiring.lifecyclePort.onSessionEnd({
      accountId: 'acct-1',
      characterId: 'char-1',
      reason: 'graceExpired',
    })

    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ hpCurrent: 0, mpCurrent: 0 }),
    )
  })

  it('전투를 한 번도 하지 않아 등록 상태가 없으면 기존 종료 동작을 그대로 유지한다', () => {
    const room = makeRoom(4)
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const character = makeCharacter('char-1', 4)
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)
    // place를 거치지 않고 레지스트리에만 등록한다(전투상태 미등록 상태 재현).
    h.liveRegistry.register({ character, inventory: [] })
    room.occupants.add('char-1')

    wiring.lifecyclePort.onSessionEnd({
      accountId: 'acct-1',
      characterId: 'char-1',
      reason: 'evictedByNewLogin',
    })

    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      'char-1',
      expect.objectContaining({ hpCurrent: 42, mpCurrent: 15 }),
    )
    expect(h.liveRegistry.has('char-1')).toBe(false)
  })
})

describe('createLiveWorldWiring — attackDeps 파생', () => {
  it('attackDeps는 팩토리가 이미 만든 seam 인스턴스를 그대로 싣는다', () => {
    const room = makeRoom(4)
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const character = makeCharacter('char-1', 4)
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.attackDeps.liveRegistry).toBe(h.liveRegistry)
    expect(wiring.attackDeps.combatRegistry).toBe(wiring.combatRegistry)
    expect(wiring.attackDeps.resolveRoom).toBe(wiring.resolveRoom)
    expect(wiring.attackDeps.resolveRoomCreature).toBe(wiring.resolveRoomCreature)
    expect(wiring.attackDeps.resolveRoomPlayer).toBe(wiring.resolveRoomPlayer)
    expect(wiring.attackDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    expect(wiring.attackDeps.resolveCharacterName).toBe(
      wiring.liveWorldBinding.resolveCharacterName,
    )
    expect(wiring.attackDeps.now).toBe(h.bundle.now)
    expect(wiring.attackDeps.rng).toBe(defaultCombatRng)
  })

  it('attackDeps는 id 지목용 크리처 리졸버로 모듈 순수 함수를 그대로 싣는다(재생성 없음)', () => {
    const room = makeRoom(4)
    const h = makeBundle(new Map<number, RoomNode>([[4, room]]), makeCharacter('char-1', 4))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.attackDeps.resolveRoomCreatureById).toBe(resolveRoomCreatureById)
    // castDeps는 createCastDeps로 attackDeps를 이어받으므로 같은 참조다.
    expect(wiring.castDeps.resolveRoomCreatureById).toBe(resolveRoomCreatureById)
  })

  it('원장은 1회만 생성돼 공격 핸들러와 사망 seam이 같은 참조를 공유한다', () => {
    const dead = makeCreature('4:c0', '고블린', {
      experience: 100,
      hpmax: 10,
      hpcur: 0,
      enemies: ['char-1'],
    })
    const room = makeRoom(4, { creatures: [dead] })
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const character = makeCharacter('char-1', 4)
    const h = makeBundle(worldGraph, character)

    const wiring = createLiveWorldWiring(h.bundle)
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })

    // 공격 핸들러가 쓰는 원장에 누적한 데미지가, 사망 seam이 읽는 원장과 같아야 보상이 나온다.
    accumulateDamage(wiring.attackDeps.ledgers.for(dead.instanceId), 'char-1', 10)
    wiring.attackDeps.fireCreatureDeath(dead, room, NOW_TICK)

    expect(h.liveRegistry.get('char-1')?.character.experience).toBe(100)
  })

  it('사망 seam은 묶음의 alloc·spawnTemplates 인스턴스를 그대로 쓴다(instanceId 충돌 방지)', () => {
    const summonTemplateId = 42
    const dead = makeCreature('4:c0', '소환사', {
      flags: flagsHex(MSUMMO),
      special: summonTemplateId,
      enemies: [],
    })
    const room = makeRoom(4, { creatures: [dead] })
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const character = makeCharacter('char-1', 4)

    // index.ts boot와 같은 구성 — worldRuntime이 만든 발급기·템플릿을 묶음에 그대로 싣는다.
    const templates: SpawnTemplateIndex = new Map<number, SpawnTemplate>([
      [summonTemplateId, makeSpawnTemplate('부하')],
    ])
    const worldRuntime = createWorldRuntime(worldGraph, {
      now: () => NOW_TICK,
      templates,
      events: [],
    })
    const h = makeBundle(worldGraph, character, {
      alloc: worldRuntime.alloc,
      spawnTemplates: worldRuntime.templates,
    })

    const wiring = createLiveWorldWiring(h.bundle)

    // 공유 발급기라면 카운터가 이어진다: seed=1(pristine creatures.length) → 스폰이 1을 먹고 → 소환은 2.
    expect(worldRuntime.alloc.next(room)).toBe(1)
    wiring.attackDeps.fireCreatureDeath(dead, room, NOW_TICK)

    const summoned = room.creatures.find((c: CreatureInstance) => c.name === '부하')
    expect(summoned).toBeDefined()
    // instanceId 형식은 `${roomId}:c${idx}`다(creatureFactory).
    expect(summoned?.instanceId).toBe('4:c2')
  })
})

describe('createLiveWorldWiring — attackDeps 방 송신기', () => {
  it('attackDeps.sendToRoom은 transport sendToCharacter로 방 점유자에게 보낸다', () => {
    const room = makeRoom(4, { occupants: new Set(['char-1', 'char-2', 'char-3']) })
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const h = makeBundle(worldGraph, makeCharacter('char-1', 4))
    const send = vi.fn<(characterId: string, event: ServerEvent) => void>()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: send })
    const event: ServerEvent = {
      type: 'world:room',
      roomId: 4,
      name: '방',
      longDesc: '',
      exits: [],
      exitPlaces: [],
      occupants: [],
      items: [],
      creatures: [],
      trainingClass: null,
      services: [],
    }
    wiring.attackDeps.sendToRoom(room, event, new Set(['char-1']))

    expect(send.mock.calls).toEqual([
      ['char-2', event],
      ['char-3', event],
    ])
    // 관찰자 전송 격리 로그는 묶음 logger로 남는다.
    expect(wiring.attackDeps.logger).toBe(h.bundle.logger)
  })
})

describe('createCommandRegistry — combat:attack 조건부 등록', () => {
  const actor = { accountId: 'acct-1', characterId: 'char-1' }
  const permission = createPermissivePermissionAdapter()
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }

  function makeWiring() {
    const room = makeRoom(4)
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const character = makeCharacter('char-1', 4)
    const h = makeBundle(worldGraph, character)
    return { wiring: createLiveWorldWiring(h.bundle), room, character, h }
  }

  it('attack deps를 주입하면 combat:attack이 레지스트리에 등록된다', () => {
    const { wiring } = makeWiring()
    const registry = createCommandRegistry(createNoopChannelAdapter(logger), {
      attack: wiring.attackDeps,
    })

    expect(registry.has('combat:attack')).toBe(true)
  })

  it('attack deps 미주입이면 combat:attack은 unknown_type으로 떨어진다', () => {
    const registry = createCommandRegistry(createNoopChannelAdapter(logger))

    const result = dispatch(
      registry,
      { type: 'combat:attack', target: '고블린' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})

describe('createLiveWorldWiring — health-pulse 조립', () => {
  it('bindHealthPulse가 처리기 함수를 정확히 1회 받는다', () => {
    const h = makeBundle(new Map([[4, makeRoom(4)]]), makeCharacter('char-1', 4))
    const bind = vi.fn<(handler: HealthPulseHandler) => void>()

    createLiveWorldWiring({ ...h.bundle, bindHealthPulse: bind }, { sendToCharacter: vi.fn() })

    expect(bind).toHaveBeenCalledTimes(1)
    expect(bind.mock.calls[0]?.[0]).toBeTypeOf('function')
  })

  it('health-pulse 처리기는 라이브 월드와 같은 방 송신기(sendToRoom) 인스턴스를 받는다(#3)', () => {
    const h = makeBundle(new Map([[4, makeRoom(4)]]), makeCharacter('char-1', 4))
    vi.mocked(createHealthPulseHandler).mockClear()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(createHealthPulseHandler).toHaveBeenCalledTimes(1)
    const deps = vi.mocked(createHealthPulseHandler).mock.calls[0]?.[0]
    expect(deps?.sendToRoom).toBeTypeOf('function')
    expect(deps?.sendToRoom).toBe(wiring.attackDeps.sendToRoom)
    expect(deps?.sendToRoom).toBe(wiring.getDeps.sendToRoom)
  })

  it('사망 seam의 objects 마킹 두 개는 아이템 명령 묶음과 같은 인스턴스다(#3)', () => {
    const h = makeBundle(new Map([[4, makeRoom(4)]]), makeCharacter('char-1', 4))
    vi.mocked(assembleDeathSeams).mockClear()

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(assembleDeathSeams).toHaveBeenCalledTimes(1)
    const deps = vi.mocked(assembleDeathSeams).mock.calls[0]?.[0]
    expect(deps?.playerDeathDeps.markObjectDirty).toBeTypeOf('function')
    expect(deps?.playerDeathDeps.markObjectDirty).toBe(wiring.itemDeps.markObjectDirty)
    expect(deps?.playerDeathDeps.markObjectDeleted).toBeTypeOf('function')
    expect(deps?.playerDeathDeps.markObjectDeleted).toBe(wiring.itemDeps.markObjectDeleted)
  })

  it('bindHealthPulse 미주입 묶음도 throw 없이 조립된다', () => {
    const h = makeBundle(new Map([[4, makeRoom(4)]]), makeCharacter('char-1', 4))

    expect(() => createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })).not.toThrow()
  })
})

describe('createLiveWorldWiring — 잠력격발 만료 슬롯 조립(#249)', () => {
  it('bindUpDmgExpiry가 처리기 함수를 정확히 1회 받는다', () => {
    const h = makeBundle(new Map([[4, makeRoom(4)]]), makeCharacter('char-1', 4))
    const bind = vi.fn<(handler: UpDmgExpiryHandler) => void>()

    createLiveWorldWiring({ ...h.bundle, bindUpDmgExpiry: bind }, { sendToCharacter: vi.fn() })

    expect(bind).toHaveBeenCalledTimes(1)
    expect(bind.mock.calls[0]?.[0]).toBeTypeOf('function')
  })

  it('bindUpDmgExpiry 미주입 묶음도 throw 없이 조립되고 만료 정리 루틴을 노출한다', () => {
    const h = makeBundle(new Map([[4, makeRoom(4)]]), makeCharacter('char-1', 4))

    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })

    expect(wiring.upDmgExpiry).toBeTypeOf('function')
    expect(wiring.upDmgExpiry('char-1', NOW_TICK)).toBe('none')
  })

  it('바인딩된 처리기는 노출된 루틴과 같은 라이브 레지스트리·전송으로 정리 전 만료값을 정리·통지한다', async () => {
    const character = makeCharacter('char-1', 4, {
      lastSeenTick: NOW_TICK,
      upDmg: { until: NOW_TICK - 1, readyAt: 2200 },
    })
    const h = makeBundle(new Map([[4, makeRoom(4)]]), character)
    const send = vi.fn<(characterId: string, event: ServerEvent) => void>()
    const bind = vi.fn<(handler: UpDmgExpiryHandler) => void>()
    const wiring = createLiveWorldWiring(
      { ...h.bundle, bindUpDmgExpiry: bind },
      { sendToCharacter: send },
    )
    wiring.liveWorldBinding.entry.place(await wiring.liveWorldBinding.entry.hydrate('char-1'))
    const handler = bind.mock.calls[0]?.[0]
    if (handler === undefined) throw new Error('bindUpDmgExpiry에 처리기가 꽂히지 않았다')

    handler(1)

    expect(h.liveRegistry.get('char-1')?.character.upDmg).toEqual({ until: null, readyAt: 2200 })
    expect(send.mock.calls.map(([, event]) => event.type)).toEqual([
      'combat:upDmgExpired',
      'character:stats',
    ])
    // 정리된 뒤 노출된 루틴은 같은 엔트리를 대상 아님으로 본다(라이브 until=null이 처리 표시).
    expect(wiring.upDmgExpiry('char-1', NOW_TICK)).toBe('none')
  })
})
