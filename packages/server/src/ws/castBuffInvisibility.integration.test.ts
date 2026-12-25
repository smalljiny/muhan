import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type ExitEdge,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — `castBuffLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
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
  expectAllSentWireValid,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { MAGE } from '../combat/constants.js'
import { SPELL_PVP_RULES } from '../combat/pvp.js'
import { F_ISSET, PINVIS } from '../world/hexFlags.js'
import { buildSpawnTemplateIndex, type SpawnTemplate } from '../world/spawn.js'
import type { SpawnRng } from '../world/randomSpawn.js'
import { castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 버프 시전이 만든 투명의 라이브 가시성 통합 테스트(#229 스펙 G5·G7·D13·D20, Story 13) — 프로덕션 조립의 deps를
 * plugin과 같은 `buildGameCommandDeps`로 라우터 레지스트리에 연결해, 은둔법이 켠 투명이 `world:presence`·
 * `world:room` 점유자·대상 통지(`actor: null`)·관찰자 통지(2a)·이동 퇴장·이름 지목에서 관찰자의 투명 감지(PDINVI)
 * 여부대로 보이는지를 관통한다.
 *
 * 공통 전제: A(MAGE level 7, 은둔법·수호진 습득, MP 50)·B(감지 없음)·C(감지 없음)·D(`buffs[SDINVI]` 활성)는 모두
 * ARENA에 있다. 시드 int 10 → bonus 0, MAGE spell_fail chance 85(굴림 1 성공).
 *
 * 굴림 예산: 버프 시전 spell_fail 1. 이동·random 배회 스폰(전용 spawnRng)·대상 거부 0.
 */

const A = 'char-a'
const B = 'char-b'
const C = 'char-c'
const D = 'char-d'
const A_NAME = '은둔자'
const B_NAME = '받는이'
const C_NAME = '맨눈'
const D_NAME = '감지자'
const EXIT_NAME = '북'
const CASTER_MP = 50
const CAST_OK = 1
const LONG = START_TICK + 600
const SINVIS_KEY = String(SPELL_NO.SINVIS)
/** random 배회 후보 몬스터 번호 — 방 표시 갱신(roomChanged) 유도용(`stealthLiveWorld` 선례). */
const WANDERER_NO = 13

const harness = useTrackedHarness()

/** ARENA → REVIVE 출구 '북'(flags 전부 0 — 닫힘·숨김·경비 없음). */
const NORTH_TO_REVIVE: ExitEdge = {
  name: EXIT_NAME,
  targetRoomId: REVIVE,
  flags: [0, 0, 0, 0],
  key: 0,
  ltime: 0,
  interval: 60,
}

/** traffic 게이트 통과·첫 후보 슬롯·그룹 크기 1 — 방 몬스터 목록을 바꿔 roomChanged 갱신을 유도한다. */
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

const invisible = { [SINVIS_KEY]: { until: LONG } }
const detecting = { [String(SPELL_NO.SDINVI)]: { until: LONG } }

function caster(overrides: Partial<Character> = {}): Character {
  return player(A, A_NAME, ARENA, {
    class: MAGE,
    mpCurrent: CASTER_MP,
    spells: knownSpells(SPELL_NO.SINVIS, SPELL_NO.SPROTE, SPELL_NO.SHURTS),
    ...overrides,
  })
}

interface World {
  readonly h: LiveWorldHarness
  run(actorId: string, command: ClientCommand): readonly ServerEvent[]
}

/** 하네스를 만들고 A·B·C·D를 입장시킨 뒤 plugin과 같은 명령 deps로 레지스트리를 조립한다. */
async function buildWorld(
  seeds: {
    readonly a?: Character
    readonly b?: Character
    readonly c?: Character
    readonly d?: Character
  } = {},
  options: Partial<Parameters<typeof harness>[0]> = {},
): Promise<World> {
  const h = harness({
    ...options,
    seeds: [
      seeds.a ?? caster(),
      seeds.b ?? player(B, B_NAME, ARENA),
      seeds.c ?? player(C, C_NAME, ARENA),
      seeds.d ?? player(D, D_NAME, ARENA, { buffs: detecting }),
    ],
  })
  for (const id of [A, B, C, D]) await h.enter(id)
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  h.clearSent()
  h.markDirty.mockClear()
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

/** 굴림을 싣고 실행한 뒤 소비 수·잔여 0을 단언한다(빈 큐 공허 통과 방지). */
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

type PresenceEvent = Extract<ServerEvent, { type: 'world:presence' }>
type RoomEvent = Extract<ServerEvent, { type: 'world:room' }>

/** 수신자가 받은 A 주체 presence 전이 목록. */
function presenceOfA(h: LiveWorldHarness, id: string): string[] {
  return h
    .eventsFor(id)
    .filter((e): e is PresenceEvent => e.type === 'world:presence' && e.subject.kind === 'player')
    .filter((e) => e.subject.kind === 'player' && e.subject.characterId === A)
    .map((e) => e.change.change)
}

function roomViewFor(h: LiveWorldHarness, id: string): RoomEvent {
  const views = h.eventsFor(id).filter((e): e is RoomEvent => e.type === 'world:room')
  expect(views).toHaveLength(1)
  const [view] = views
  if (view === undefined) throw new Error(`${id} world:room 없음`)
  return view
}

function occupantIds(view: RoomEvent): string[] {
  return view.occupants.map((o) => o.characterId)
}

function typesFor(h: LiveWorldHarness, id: string, type: ServerEvent['type']): ServerEvent[] {
  return h.eventsFor(id).filter((e) => e.type === type)
}

describe('버프 투명 라이브 — 은둔법 적용과 방 목록', () => {
  it('A 은둔법 자기 적용: C만 concealed를 받고, 이후 방 갱신에서 C 목록에서만 A가 빠진다', async () => {
    const { h, run } = await buildWorld(
      {},
      {
        arenaTraffic: 50,
        arenaRandom: [WANDERER_NO, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        spawnRng: passingSpawnRng,
        templates: buildSpawnTemplateIndex([wandererTemplate()]),
      },
    )

    const events = withRolls([CAST_OK], () => run(A, castCommand(nameOf(SPELL_NO.SINVIS))))

    expect(only(events, 'magic:cast')).toMatchObject({
      outcome: 'buffed',
      effect: 'invisibility',
      target: { kind: 'self' },
    })
    expect(F_ISSET(h.state(A).flags, PINVIS)).toBe(true)
    // 은둔법 자신의 시전 통지는 반영 전에 나가 C·D 모두 받는다(magic3.c:472→480).
    expect(typesFor(h, C, 'magic:buffObserved')).toHaveLength(1)
    expect(typesFor(h, D, 'magic:buffObserved')).toHaveLength(1)
    expect(presenceOfA(h, C)).toEqual(['concealed'])
    expect(presenceOfA(h, B)).toEqual(['concealed'])
    expect(presenceOfA(h, D)).toEqual([])
    expect(presenceOfA(h, A)).toEqual([])

    // roomChanged 갱신 유도 — random 배회 스폰이 ARENA 몬스터 목록을 바꾼다(굴림 큐 0).
    h.clearSent()
    withRolls([], () => {
      h.runRandomSpawn()
      return []
    })

    expect(occupantIds(roomViewFor(h, C))).not.toContain(A)
    expect(occupantIds(roomViewFor(h, B))).not.toContain(A)
    expect(occupantIds(roomViewFor(h, D))).toEqual(expect.arrayContaining([A, B, C, D]))
    expect(occupantIds(roomViewFor(h, A))).toContain(A)
    expect(h.logger.error).not.toHaveBeenCalled()
    expectAllSentWireValid(h)
  })
})

describe('버프 투명 라이브 — 투명 시전자의 통지(D20·2a)', () => {
  it('투명 A가 B에게 수호진: B buffReceived.actor null, C 관찰 0건, D 관찰 1건', async () => {
    const { h, run } = await buildWorld({ a: caster({ buffs: invisible }) })
    expect(F_ISSET(h.state(A).flags, PINVIS)).toBe(true)

    const events = withRolls([CAST_OK], () =>
      run(A, castCommand(nameOf(SPELL_NO.SPROTE), { target: B_NAME })),
    )

    expect(only(events, 'magic:cast')).toMatchObject({
      outcome: 'buffed',
      target: { kind: 'player', name: B_NAME },
    })
    expect(h.eventsFor(B)).toEqual([
      {
        type: 'magic:buffReceived',
        actor: null,
        spellName: nameOf(SPELL_NO.SPROTE),
        effect: 'protection',
      },
    ])
    expect(h.eventsFor(C)).toEqual([])
    expect(h.eventsFor(D)).toEqual([
      {
        type: 'magic:buffObserved',
        actor: { characterId: A, name: A_NAME },
        spellName: nameOf(SPELL_NO.SPROTE),
        effect: 'protection',
        target: { kind: 'player', name: B_NAME },
      },
    ])
    expect(h.live(B).buffs?.[String(SPELL_NO.SPROTE)]).toEqual({ until: START_TICK + 1200 })
    // 버프 시전은 투명을 풀지 않는다(D9).
    expect(F_ISSET(h.state(A).flags, PINVIS)).toBe(true)
    expectAllSentWireValid(h)
  })
})

describe('버프 투명 라이브 — 투명 주체의 이동(D13)', () => {
  it('투명 A가 북으로 이동: C는 moved-out 0건, D는 1건', async () => {
    const { h, run } = await buildWorld({ a: caster({ buffs: invisible }) })
    h.arena.exits.push(NORTH_TO_REVIVE)

    const events = withRolls([], () => run(A, { type: 'world:move', direction: EXIT_NAME }))

    expect(events.map((e) => e.type)).toEqual(['world:room'])
    expect(h.revive.occupants.has(A)).toBe(true)
    expect(presenceOfA(h, C)).toEqual([])
    expect(presenceOfA(h, B)).toEqual([])
    expect(presenceOfA(h, D)).toEqual(['moved-out'])
    expectAllSentWireValid(h)
  })
})

/** 공격 주문 이름 지목에서 사람·몬스터 모두 못 찾았을 때의 문구(공격 주문 대상 없음). */
const OFFENSIVE_NOT_FOUND = '그런 것은 여기에 존재하지 않습니다.'

describe('버프 투명 라이브 — 투명 대상 이름 지목', () => {
  const shurtsCaster = (id: string, name: string, overrides: Partial<Character> = {}): Character =>
    player(id, name, ARENA, {
      class: MAGE,
      mpCurrent: CASTER_MP,
      spells: knownSpells(SPELL_NO.SHURTS),
      ...overrides,
    })

  it('투명 B를 C(감지 없음)가 공격 주문 이름 지목: 대상 없음 거부, 굴림·MP·대기시간 불변', async () => {
    const { h, run } = await buildWorld({
      b: player(B, B_NAME, ARENA, { buffs: invisible }),
      c: shurtsCaster(C, C_NAME),
    })

    const events = withRolls([], () =>
      run(C, castCommand(nameOf(SPELL_NO.SHURTS), { target: B_NAME, id: 'q1' })),
    )

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: OFFENSIVE_NOT_FOUND, correlationId: 'q1' },
    ])
    expect(h.state(C).mpCurrent).toBe(CASTER_MP)
    expect(h.state(C).nextCastAt).toBe(0)
    expect(h.allSent()).toEqual([])
  })

  it('대조: D(PDINVI)가 같은 투명 B를 지목하면 사람으로 잡혀 주문 PvP 선악 거부로 갈린다', async () => {
    const { h, run } = await buildWorld({
      b: player(B, B_NAME, ARENA, { buffs: invisible }),
      d: shurtsCaster(D, D_NAME, { buffs: detecting }),
    })

    const events = withRolls([], () =>
      run(D, castCommand(nameOf(SPELL_NO.SHURTS), { target: B_NAME, id: 'q1' })),
    )

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: SPELL_PVP_RULES.messages.attackerGood,
        correlationId: 'q1',
      },
    ])
    expect(h.state(D).mpCurrent).toBe(CASTER_MP)
    expect(h.state(D).nextCastAt).toBe(0)
    expect(h.allSent()).toEqual([])
  })
})
