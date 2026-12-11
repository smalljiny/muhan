import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  StatIndex,
  bonusOf,
  type Character,
  type ClientCommand,
  type ItemInstance,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — `castBuffInvisibility.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
// 잠력격발 굴림 seam(upDmgRng)도 wiring이 `createUpDmgRng(defaultCombatRng)`로 만들므로 같은 큐에서 나간다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  START_TICK,
  expectAllSentWireValid,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { INVINCIBLE, MAGE } from '../combat/constants.js'
import { upDmgSucceeds } from '../combat/upDmg.js'
import { F_ISSET, PHIDDN, PINVIS } from '../world/hexFlags.js'
import { makeItem } from '../world/roomFixtures.testutil.js'
import { hideSucceeds } from '../world/stealth.js'
import { CAST_OK, castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createConnectionContext, type ConnectionContext } from './connection.js'
import { assembleRoomChannelPort } from './liveWorldWiring.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createSessionRegistry } from './sessionRegistry.js'

/**
 * 투명 인물 이름 가림 라이브 통합 테스트(#259 스펙 §3.6, Story 4) — 프로덕션 조립의 명령 deps를 plugin과 같은
 * `buildGameCommandDeps`로, 방 채널을 plugin과 같은 `assembleRoomChannelPort`로 라우터 레지스트리에 연결해
 * 투명 행위자의 줍기(`item:observed`)·방 채팅(`chat:said`)·잠력격발(`combat:upDmgObserved`)이 감지 못하는
 * 관찰자에게 이름을 내지 않고, 은둔감지술 관찰자에게는 이름을 주는 것을 관통한다.
 *
 * 등장인물: A(행위자), B(감지 없음), D(`buffs[SDINVI]` 활성). 모두 ARENA에 있다.
 * 전송 관측: 관찰 통지·방 뷰는 wiring transport(`h.send`)로, chat:said는 채널 포트의 safeSend로 나간다. 두 경로를
 * 같은 spy(`h.send`)로 모아 수신자별로 본다(`stealthLiveWorld.integration.test.ts` 선례).
 *
 * 투명은 세 시나리오 모두 은둔법을 실제로 시전해 켠다. MAGE는 spell_fail 굴림 1회(CAST_OK), INVINCIBLE은 chance
 * 표 밖 클래스라 굴림 없이 성공한다(castSupport.ts 머리 주석). 잠력격발은 `class >= INVINCIBLE`만 쓸 수 있다.
 *
 * 굴림 예산: MAGE 은둔법 1, INVINCIBLE 은둔법 0, 줍기·채팅 0, 잠력격발 `mrand(1,100)` 1.
 */

const A = 'char-a'
const B = 'char-b'
const D = 'char-d'
const A_NAME = '은둔자'
const B_NAME = '맨눈'
const D_NAME = '감지자'
const CASTER_MP = 50
const LONG = START_TICK + 600
/** 잠력격발 성공 굴림 — `mrand(1,100)` 최솟값(`upDmgLiveWorld.integration.test.ts` 선례). */
const UP_DMG_PASS = 1
const SWORD_ID = `${ARENA}:i-sword`
const SWORD_NAME = '장검'

const detecting = { [String(SPELL_NO.SDINVI)]: { until: LONG } }

const harness = useTrackedHarness()

/** 은둔법을 아는 행위자 A. 클래스만 시나리오마다 바꾼다(MAGE·INVINCIBLE). */
function actorA(cls: number): Character {
  return player(A, A_NAME, ARENA, {
    class: cls,
    mpCurrent: CASTER_MP,
    spells: knownSpells(SPELL_NO.SINVIS),
    lastSeenTick: START_TICK,
  })
}

/** 방 바닥 일반 아이템(장검, type 1). */
function sword(): ItemInstance {
  return { ...makeItem(SWORD_ID, SWORD_NAME), type: 1, weight: 10, value: 200 }
}

interface World {
  readonly h: LiveWorldHarness
  run(actorId: string, command: ClientCommand): readonly ServerEvent[]
}

/**
 * 하네스를 만들고 A·B·D를 입장·세션 등록한 뒤 plugin과 같은 조립으로 레지스트리를 만든다 — 명령 deps는
 * `buildGameCommandDeps`, 채널 포트는 `assembleRoomChannelPort`(가짜 소켓 = characterId 문자열).
 */
async function buildWorld(a: Character): Promise<World> {
  const h = harness({
    seeds: [
      a,
      player(B, B_NAME, ARENA, { lastSeenTick: START_TICK }),
      player(D, D_NAME, ARENA, { buffs: detecting, lastSeenTick: START_TICK }),
    ],
  })
  const sessionRegistry = createSessionRegistry()
  const socketByCtx = new Map<ConnectionContext, string>()
  for (const id of [A, B, D]) {
    await h.enter(id)
    const ctx = createConnectionContext()
    sessionRegistry.register(id, `acct-${id}`, ctx, () => {})
    socketByCtx.set(ctx, id)
  }
  const channelPort = assembleRoomChannelPort<string>({
    resolveRoom: h.wiring.resolveRoom,
    registry: sessionRegistry,
    resolveSocket: (connection) => socketByCtx.get(connection),
    safeSend: (socket, event) => h.send(socket, event),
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
      return result.events
    },
  }
}

/** 굴림을 싣고 실행한 뒤 소비 수·잔여 0을 단언한다(빈 큐 공허 통과 방지). 모든 시나리오가 이 헬퍼를 거친다. */
function withRolls(
  rolls: readonly number[],
  act: () => readonly ServerEvent[],
): readonly ServerEvent[] {
  combatRngScript.load([...rolls])
  const events = act()
  expect(combatRngScript.consumed()).toHaveLength(rolls.length)
  expect(combatRngScript.remaining()).toBe(0)
  return events
}

/** A가 은둔법을 실제로 자기 시전해 투명(PINVIS)을 켜고, 시전 통지를 지운다. */
function castInvisibility(world: World, rolls: readonly number[]): void {
  const events = withRolls(rolls, () => world.run(A, castCommand(nameOf(SPELL_NO.SINVIS))))
  expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'buffed', effect: 'invisibility' })
  expect(F_ISSET(world.h.state(A).flags, PINVIS)).toBe(true)
  world.h.clearSent()
}

function eventsOfType(h: LiveWorldHarness, id: string, type: ServerEvent['type']): ServerEvent[] {
  return h.eventsFor(id).filter((e) => e.type === type)
}

/** 수신자가 받은 모든 이벤트에 A의 이름·id가 실리지 않았는지 — 다른 이벤트 타입으로 새는 경로까지 잡는다. */
function expectNoTraceOfA(h: LiveWorldHarness, id: string): void {
  const wire = JSON.stringify(h.eventsFor(id))
  expect(wire).not.toContain(A_NAME)
  expect(wire).not.toContain(`"${A}"`)
}

type ChatSaid = Extract<ServerEvent, { type: 'chat:said' }>

/** 수신자가 받은 chat:said의 화자 쌍 목록(전송 순서). */
function speakersFor(h: LiveWorldHarness, id: string): Array<[string | null, string | null]> {
  return h
    .eventsFor(id)
    .filter((e): e is ChatSaid => e.type === 'chat:said')
    .map((e) => [e.speakerCharacterId, e.speakerName])
}

describe('투명 이름 가림 라이브 — 줍기(G1·D1)', () => {
  it('은둔법을 건 A가 장검을 주우면 B는 item:observed 없이 A가 빠진 world:room만, D는 A 이름의 item:observed를 받는다', async () => {
    const world = await buildWorld(actorA(MAGE))
    const { h } = world
    h.arena.items.push(sword())
    castInvisibility(world, [CAST_OK])

    const events = withRolls([], () =>
      world.run(A, { type: 'item:get', target: SWORD_NAME, id: 'g1' }),
    )

    expect(events.some((e) => e.type === 'error')).toBe(false)
    expect(h.arena.items.map((i) => i.instanceId)).not.toContain(SWORD_ID)

    // B: 줍기 관찰 통지 0건, 방 뷰 1건(장검 빠짐, 투명 A 미포함).
    expect(eventsOfType(h, B, 'item:observed')).toEqual([])
    expect(h.eventsFor(B).map((e) => e.type)).toEqual(['world:room'])
    expectNoTraceOfA(h, B)
    const bViews = eventsOfType(h, B, 'world:room')
    expect(bViews).toHaveLength(1)
    const [bView] = bViews
    if (bView?.type !== 'world:room') throw new Error('B world:room 없음')
    expect(bView.items).toEqual([])
    expect(bView.occupants.map((o) => o.characterId)).not.toContain(A)

    // D: 이름이 실린 관찰 통지 1건.
    expect(eventsOfType(h, D, 'item:observed')).toEqual([
      {
        type: 'item:observed',
        actor: { characterId: A, name: A_NAME },
        action: 'get',
        itemNames: [SWORD_NAME],
        containerName: null,
        amount: null,
        wearflag: null,
      },
    ])
    // 줍기는 투명을 풀지 않는다.
    expect(F_ISSET(h.state(A).flags, PINVIS)).toBe(true)
    expect(h.logger.error).not.toHaveBeenCalled()
    expectAllSentWireValid(h)
  })
})

describe('투명 이름 가림 라이브 — 방 채팅(G2·D2·D8)', () => {
  it('투명 A의 say·yell·emote는 B에게 화자 null 쌍으로, D와 A 본인에게는 A 이름으로 간다', async () => {
    const world = await buildWorld(actorA(MAGE))
    const { h } = world
    castInvisibility(world, [CAST_OK])

    withRolls([], () => world.run(A, { type: 'chat:message', channel: 'say', text: '안녕' }))
    withRolls([], () => world.run(A, { type: 'chat:message', channel: 'yell', text: '여보세요' }))
    withRolls([], () => world.run(A, { type: 'chat:emote', emote: '웃음' }))

    expect(h.eventsFor(B).map((e) => e.type)).toEqual(['chat:said', 'chat:said', 'chat:said'])
    expectNoTraceOfA(h, B)
    expect(h.eventsFor(B).filter((e) => e.type === 'chat:said')).toEqual([
      {
        type: 'chat:said',
        channel: 'say',
        speakerCharacterId: null,
        speakerName: null,
        text: '안녕',
      },
      {
        type: 'chat:said',
        channel: 'yell',
        speakerCharacterId: null,
        speakerName: null,
        text: '여보세요',
      },
      {
        type: 'chat:said',
        channel: 'emote',
        speakerCharacterId: null,
        speakerName: null,
        text: '웃음',
      },
    ])
    const named: Array<[string | null, string | null]> = [
      [A, A_NAME],
      [A, A_NAME],
      [A, A_NAME],
    ]
    expect(speakersFor(h, D)).toEqual(named)
    expect(speakersFor(h, A)).toEqual(named)
    // 채팅은 투명을 풀지 않는다(은신 해제와 별개).
    expect(F_ISSET(h.state(A).flags, PINVIS)).toBe(true)
    expectAllSentWireValid(h)
  })

  it('잡담(broadcast)은 가리지 않는다 — B도 A 이름을 받는다', async () => {
    const world = await buildWorld(actorA(MAGE))
    const { h } = world
    castInvisibility(world, [CAST_OK])

    withRolls([], () =>
      world.run(A, { type: 'chat:message', channel: 'broadcast', text: '모두 안녕' }),
    )

    expect(speakersFor(h, B)).toEqual([[A, A_NAME]])
    expect(speakersFor(h, D)).toEqual([[A, A_NAME]])
    expectAllSentWireValid(h)
  })
})

describe('투명 이름 가림 라이브 — 잠력격발(G1·D1)', () => {
  it('결정성 전제: INVINCIBLE 시드 A는 굴림 1에 잠력격발에 성공한다', () => {
    const seed = actorA(INVINCIBLE)
    const input = { level: seed.level, dexBonus: bonusOf(seed.stats[StatIndex.dexterity]) }
    expect(upDmgSucceeds(input, UP_DMG_PASS)).toBe(true)
  })

  it('은둔법을 건 INVINCIBLE A의 잠력격발은 B에게 combat:upDmgObserved를 보내지 않고 D에게는 A 이름으로 보낸다', async () => {
    const world = await buildWorld(actorA(INVINCIBLE))
    const { h } = world
    // INVINCIBLE은 chance 표 밖 클래스라 은둔법 spell_fail을 굴리지 않는다.
    castInvisibility(world, [])

    const events = withRolls([UP_DMG_PASS], () => world.run(A, { type: 'combat:upDmg', id: 'u1' }))

    expect(events[0]).toEqual({ type: 'combat:upDmgResult', succeeded: true })
    expect(eventsOfType(h, B, 'combat:upDmgObserved')).toEqual([])
    expect(h.eventsFor(B)).toEqual([])
    expect(eventsOfType(h, D, 'combat:upDmgObserved')).toEqual([
      { type: 'combat:upDmgObserved', actor: { characterId: A, name: A_NAME }, succeeded: true },
    ])
    expect(F_ISSET(h.state(A).flags, PINVIS)).toBe(true)
    expect(h.logger.error).not.toHaveBeenCalled()
    expectAllSentWireValid(h)
  })
})

/** 숨어 성공 굴림 — `mrand(1,100)` 최솟값(`stealthLiveWorld.integration.test.ts` 선례). */
const STEALTH_PASS = 1

type PresenceEvent = Extract<ServerEvent, { type: 'world:presence' }>

/** 수신자가 받은 world:presence의 (주체 id, 이름, 전이) 목록(전송 순서). */
function presenceFor(h: LiveWorldHarness, id: string): Array<[string, string, string]> {
  return h
    .eventsFor(id)
    .filter((e): e is PresenceEvent => e.type === 'world:presence')
    .map((e) => [
      e.subject.kind === 'player' ? e.subject.characterId : '',
      e.subject.name,
      e.change.change,
    ])
}

/**
 * 투명 A가 숨어(PHIDDN)까지 켠다 — 은둔법 시전이 은신을 풀기 때문에(cast.ts releaseStealth) 시전 뒤에 숨는다.
 * 숨어 단계의 통지(hideObserved·concealed)는 지우지 않고 남겨, 시나리오 끝의 흔적 검사가 함께 본다.
 */
function invisibleAndHidden(world: World): void {
  castInvisibility(world, [CAST_OK])
  const events = withRolls([STEALTH_PASS], () => world.run(A, { type: 'world:hide' }))
  expect(events).toEqual([{ type: 'world:hid', succeeded: true }])
  // PHIDDN은 라이브 문서 hidden에서 파생되므로 관찰자 판정과 같은 리졸버로 읽는다.
  const flags = world.h.wiring.liveWorldBinding.resolveActorFlags(A)
  expect(F_ISSET(flags, PINVIS)).toBe(true)
  expect(F_ISSET(flags, PHIDDN)).toBe(true)
}

/** 은신만 풀리고 투명은 남았는지 — 해제 경로가 투명을 건드리지 않음을 고정한다. */
function expectStealthReleasedInvisibleKept(h: LiveWorldHarness): void {
  expect(h.live(A).hidden).toBeNull()
  const flags = h.wiring.liveWorldBinding.resolveActorFlags(A)
  expect(F_ISSET(flags, PHIDDN)).toBe(false)
  expect(F_ISSET(flags, PINVIS)).toBe(true)
}

describe('투명 이름 가림 라이브 — 투명이면서 은신한 행위자의 은신 해제(presence revealed)', () => {
  it('결정성 전제: 시드 MAGE A의 숨어는 굴림 1에 성공한다', () => {
    const seed = actorA(MAGE)
    const input = {
      class: seed.class,
      level: seed.level,
      dexBonus: bonusOf(seed.stats[StatIndex.dexterity]),
      blind: false,
    }
    expect(hideSucceeds(input, STEALTH_PASS)).toBe(true)
  })

  it('투명·은신 A가 말하면 은신 해제 통지까지 B에게 A 흔적이 없고, D는 A 이름의 revealed·chat:said를 받는다', async () => {
    const world = await buildWorld(actorA(MAGE))
    const { h } = world
    invisibleAndHidden(world)

    withRolls([], () => world.run(A, { type: 'chat:message', channel: 'say', text: '안녕' }))

    // 말하기는 은신을 풀고(chat.ts releaseStealth) 투명은 유지한다.
    expectStealthReleasedInvisibleKept(h)

    // B: revealed 통지 없이 화자 null 쌍의 chat:said만.
    expect(presenceFor(h, B)).toEqual([])
    expect(speakersFor(h, B)).toEqual([[null, null]])
    expectNoTraceOfA(h, B)

    // D: 은둔감지 — 은신 해제 revealed와 채팅 모두 A 이름.
    expect(presenceFor(h, D)).toContainEqual([A, A_NAME, 'revealed'])
    expect(speakersFor(h, D)).toEqual([[A, A_NAME]])
    expect(h.logger.error).not.toHaveBeenCalled()
    expectAllSentWireValid(h)
  })

  it('투명·은신 A가 장검을 주우면 은신 해제 통지까지 B에게 A 흔적이 없고, D는 A 이름의 revealed·item:observed를 받는다', async () => {
    const world = await buildWorld(actorA(MAGE))
    const { h } = world
    h.arena.items.push(sword())
    invisibleAndHidden(world)

    const events = withRolls([], () =>
      world.run(A, { type: 'item:get', target: SWORD_NAME, id: 'g2' }),
    )

    expect(events.some((e) => e.type === 'error')).toBe(false)
    expect(h.arena.items.map((i) => i.instanceId)).not.toContain(SWORD_ID)
    // 줍기는 은신을 풀고(get.ts releaseStealth) 투명은 유지한다.
    expectStealthReleasedInvisibleKept(h)

    // B: revealed·item:observed 없이 흔적 0.
    expect(presenceFor(h, B)).toEqual([])
    expect(eventsOfType(h, B, 'item:observed')).toEqual([])
    expectNoTraceOfA(h, B)

    // D: 은둔감지 — 은신 해제 revealed와 줍기 관찰 통지 모두 A 이름.
    expect(presenceFor(h, D)).toContainEqual([A, A_NAME, 'revealed'])
    expect(eventsOfType(h, D, 'item:observed')).toEqual([
      {
        type: 'item:observed',
        actor: { characterId: A, name: A_NAME },
        action: 'get',
        itemNames: [SWORD_NAME],
        containerName: null,
        amount: null,
        wearflag: null,
      },
    ])
    expect(h.logger.error).not.toHaveBeenCalled()
    expectAllSentWireValid(h)
  })
})
