import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type ObjectInstance,
  type RoomNode,
} from 'shared'

// 굴림 결정성 — `roomHookFailure.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

// 말뭉치를 넣을 자리가 조립에 없다. 키는 `roomHookFailure.testutil.ts`의 대화 몬스터와 키워드다.
vi.mock('../talk/talkCorpus.js', async (importOriginal) => {
  const action = { kind: 'cast', spell: '축지법' } as const
  return {
    ...(await importOriginal<typeof import('../talk/talkCorpus.js')>()),
    loadTalkCorpus: () => new Map([['길잡이-25', [{ key: '이동', response: '가거라', action }]]]),
  }
})

/** 값이 있으면 기록기가 새 방을 적을 때 던진다. 방 뷰가 읽는 판정은 그대로다. */
const recorderFailure = vi.hoisted((): { error: Error | undefined } => ({ error: undefined }))
vi.mock('../exploration/exploredRooms.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../exploration/exploredRooms.js')>()
  return {
    ...actual,
    addExploredRoom: (exploredRooms: string, roomId: number): string => {
      if (recorderFailure.error !== undefined) throw recorderFailure.error
      return actual.addExploredRoom(exploredRooms, roomId)
    },
  }
})

import { CLERIC } from '../combat/constants.js'
import { clearBlind, grantBlind, INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { hasExploredRoom } from '../exploration/exploredRooms.js'
import { HUMAN } from '../items/flags.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { ARMOR, HELD, LIGHTSOURCE } from '../items/taxonomy.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { F_SET, OLIGHT } from '../world/hexFlags.js'
import { makeExitTo, makeRoom, NO_FLAGS, roomFlags } from '../world/roomFixtures.testutil.js'
import { RDARKN, RDARKR } from '../world/roomFlags.js'
import { CAST_OK, castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import {
  COUNTER_HIT,
  MISS,
  monster,
  MONSTER_HIT,
  only,
  player,
  REVIVE,
  useTrackedHarness,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { withFollowGroups } from './followGroupWiring.js'
import { INITIAL_HEAL_INTERVAL_SEC } from './healthPulseWiring.js'
import {
  buildMongoSocketApp,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  nextOfType,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'
import { useLiveWorldTestEnv } from './multiAccountLiveWorld.testutil.js'
import {
  AUTO_FLEE,
  COMMAND_MOVES,
  createHookControl,
  DEST,
  EXIT,
  harnessOptions,
  LOOK,
  MOVER,
  openExit,
  run,
  SOURCE,
  TALK_TELEPORT,
  WALK,
  worldMapWith,
  type MoveCase,
} from './roomHookFailure.testutil.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { waitFor } from './wsTestClient.testutil.js'

/**
 * 가 본 방 기록(region-map-exploration 스펙 §3.2) — 실제 `createLiveWorldWiring` 조립으로 방에 들어가는 경로마다,
 * 동작이 모두 끝난 뒤 레지스트리의 문서와 저장 표시로 넘어간 마지막 사본 양쪽에 방이 남는지 본다. 기록한 뒤에
 * 라이브 문서를 바꿔 끼우는 경로가 기록을 덮으면 여기서 드러난다.
 *
 * 귀환과 부활의 도착 방은 실제 배치에서 처음부터 보이는 방이라 저장되지 않는다. 그래서 처음부터 보이는 방이
 * 없는 배치를 넣는다.
 */

const FOLLOWER = 'char-follower'
const OTHER = 'char-other'
const TORCH_ID = 'torch-1'
/** 실명 만료 — 하네스 시각보다 한참 뒤. */
const FAR_FUTURE = 1_000_000_000
/** 독 피해 굴림 — HP 1은 어떤 값에도 죽는다. */
const POISON_ROLL = 5
const RECORDER_ERROR = new Error('기록 실패')

const NOTHING_VISIBLE = worldMapWith()

const MOVE: ClientCommand = { type: 'world:move', direction: EXIT }

const harness = useTrackedHarness()

/** 이동자의 하네스 — 출발 방에서 도착 방으로 가는 출구가 열려 있고 아직 접속하지 않았다. */
function build(
  scene: Pick<MoveCase, 'character' | 'creature' | 'inventory'> = {},
  options: Partial<HarnessOptions> = {},
  control = createHookControl(),
): LiveWorldHarness {
  const h = harness({
    ...harnessOptions(scene, control),
    worldMap: NOTHING_VISIBLE,
    ...options,
  })
  openExit(h)
  return h
}

/** 굴림을 정해 두고 동작을 일으킨다. 정한 굴림을 모두 써야 한다. */
function withRolls(rolls: readonly number[], action: () => void): void {
  combatRngScript.load(rolls)
  action()
  expect(combatRngScript.remaining()).toBe(0)
}

const act = (h: LiveWorldHarness, moveCase: MoveCase): void =>
  withRolls(moveCase.rolls, () => moveCase.act(h))

/** 기록에 든 방. */
const roomsIn = (character: Pick<Character, 'exploredRooms'> | undefined): number[] =>
  [SOURCE, REVIVE, DEST].filter((id) => hasExploredRoom(character?.exploredRooms ?? '', id)).sort()

/** 레지스트리의 문서와 마지막 저장 사본에 `rooms`만 기록돼 있다. */
function expectRecorded(h: LiveWorldHarness, rooms: readonly number[], id = MOVER): void {
  const expected = [...rooms].sort()
  expect({ live: roomsIn(h.live(id)), saved: roomsIn(h.lastSaved(id)) }).toEqual({
    live: expected,
    saved: expected,
  })
}

/** 이동자의 저장 표시 횟수. */
const characterMarks = (h: LiveWorldHarness): number =>
  h.markDirty.mock.calls.filter(([collection, id]) => collection === 'characters' && id === MOVER)
    .length

const darkDestination = (): Partial<HarnessOptions> => ({
  extraRooms: [makeRoom({ roomId: DEST, name: '광장', flags: roomFlags(RDARKR) })],
})

const armor = makeObjectInstance({
  _id: 'obj-armor',
  name: '갑옷',
  owner: { type: 'character', id: MOVER },
  type: ARMOR,
  equipped: true,
  slot: 0,
})

const torch: ObjectInstance = makeObjectInstance({
  _id: TORCH_ID,
  name: '횃불',
  keys: ['횃불'],
  owner: { type: 'character', id: MOVER },
  type: LIGHTSOURCE,
  wearflag: HELD,
  flags: F_SET(NO_FLAGS, OLIGHT),
  shotsmax: 5,
  shotscur: 5,
})

/** 출발 방에서 맞아 죽는 이동자. 부활 방이 그래프에 있다. */
const DYING: Pick<MoveCase, 'character' | 'creature' | 'inventory'> = {
  character: { hpCurrent: 1 },
  creature: monster(`${String(SOURCE)}:c0`, '고블린', { enemies: [MOVER] }),
  inventory: [armor],
}

/** 몬스터에게 죽어 부활 방으로 옮긴다. */
function die(h: LiveWorldHarness): void {
  withRolls([MONSTER_HIT, MISS], () => h.runCreatureTick())
  expect(h.live(MOVER).currentRoom).toBe(REVIVE)
}

describe('가 본 방 기록 — 들어가는 경로마다 남는다', () => {
  it('접속하면 있던 방을 기록하고 한 번 저장 표시한다', async () => {
    const h = build()

    await h.enter(MOVER)

    expectRecorded(h, [SOURCE])
    expect(characterMarks(h)).toBe(1)
  })

  // 걷기, 들어가기, 도망, 귀환, 축지법, 초인의 돌, 자동 도주, 대화 축지법이다.
  it.each([...COMMAND_MOVES, AUTO_FLEE, TALK_TELEPORT])('$name', async (moveCase) => {
    const h = build(moveCase)
    await h.enter(MOVER)

    act(h, moveCase)

    expect(h.live(MOVER).currentRoom).toBe(DEST)
    expect(h.lastSaved(MOVER)?.currentRoom).toBe(DEST)
    expectRecorded(h, [SOURCE, DEST])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('따라가기 — 대장과 따르는 사람 모두에게 남는다', async () => {
    const seeds = [player(MOVER, '대장', SOURCE), player(FOLLOWER, '일행', SOURCE)]
    const h = build({}, { seeds })
    const wiring = withFollowGroups(h.wiring)
    await h.enter(MOVER)
    await h.enter(FOLLOWER)
    wiring.followRegistry.follow(FOLLOWER, MOVER)

    run(wiring, MOVER, MOVE)

    expect(h.live(FOLLOWER).currentRoom).toBe(DEST)
    expectRecorded(h, [SOURCE, DEST])
    expectRecorded(h, [SOURCE, DEST], FOLLOWER)
  })

  it('사망 부활 — 부활 방이 남고, 물건보다 먼저 넘긴 사본에 들어 있다', async () => {
    const h = build(DYING, { omitReviveRoom: false })
    await h.enter(MOVER)
    h.markDirty.mockClear()

    die(h)

    expectRecorded(h, [SOURCE, REVIVE])
    const calls = h.markDirty.mock.calls
    const firstObject = calls.findIndex(([collection]) => collection === 'objects')
    expect(firstObject).toBeGreaterThan(0)
    const [collection, id, snapshot] = calls[firstObject - 1] ?? []
    expect([collection, id]).toEqual(['characters', MOVER])
    expect(roomsIn(snapshot as Character)).toEqual([SOURCE, REVIVE].sort())
  })
})

describe('가 본 방 기록 — 남이 옮기거나 다르게 죽어도 남는다', () => {
  it('남이 건 공간이동 — 옮겨진 사람에게만 도착 방이 남는다', async () => {
    const caster = player(OTHER, '도사', SOURCE, {
      class: CLERIC,
      level: 50,
      mpCurrent: 50,
      spells: knownSpells(SPELL_NO.STELEP),
    })
    const h = build({}, { seeds: [player(MOVER, '나그네', SOURCE), caster] })
    await h.enter(MOVER)
    await h.enter(OTHER)

    // 시전 성공, 하나뿐인 목적지.
    withRolls([CAST_OK, 1], () => {
      run(h.wiring, OTHER, castCommand(nameOf(SPELL_NO.STELEP), { target: '나그네' }))
    })

    expect(h.live(MOVER).currentRoom).toBe(DEST)
    expectRecorded(h, [SOURCE, DEST])
    expectRecorded(h, [SOURCE], OTHER)
  })

  it('PvP 사망 — 죽은 사람에게만 부활 방이 남는다', async () => {
    const seeds = [
      player(MOVER, '나그네', SOURCE, { chaos: true, hpCurrent: 1 }),
      player(OTHER, '임꺽정', SOURCE, { chaos: true }),
    ]
    const h = build({}, { seeds, omitReviveRoom: false })
    await h.enter(MOVER)
    await h.enter(OTHER)

    withRolls(COUNTER_HIT, () => {
      run(h.wiring, OTHER, { type: 'combat:attack', target: '나그네' })
    })

    expect(h.live(MOVER).currentRoom).toBe(REVIVE)
    expectRecorded(h, [SOURCE, REVIVE])
    expectRecorded(h, [SOURCE], OTHER)
  })

  it('독 사망 — 부활 방이 남는다', async () => {
    const poisoned: Partial<Character> = {
      hpCurrent: 1,
      statusEffects: { poison: { until: INDEFINITE_UNTIL, interval: 0 } },
    }
    const h = build({ character: poisoned }, { omitReviveRoom: false })
    await h.enter(MOVER)
    // 첫 실행은 주기만 심는다.
    h.runHealthPulse()
    h.setNow(h.now() + INITIAL_HEAL_INTERVAL_SEC + 1)

    withRolls([POISON_ROLL], () => h.runHealthPulse())

    expect(h.live(MOVER).currentRoom).toBe(REVIVE)
    expectRecorded(h, [SOURCE, REVIVE])
  })
})

describe('가 본 방 기록 — 이미 있는 자리로 다시 접속', () => {
  const NIGHT = 0
  const NOON = 12

  /** 밤에만 어두운 방에 밤에 들어와 있는 이동자. `rejoin`은 낮에 같은 자리로 다시 접속한다. */
  async function enterAtNight(options: Partial<HarnessOptions> = {}) {
    let hour = NIGHT
    const hooks: string[] = []
    const control = createHookControl()
    control.onCall((hook) => hooks.push(hook))
    const h = build(
      { character: { race: HUMAN } },
      {
        seeds: [
          player(MOVER, '나그네', SOURCE, { race: HUMAN }),
          player(OTHER, '구경꾼', SOURCE, { race: HUMAN }),
        ],
        arenaFlags: roomFlags(RDARKN),
        currentHour: () => hour,
        ...options,
      },
      control,
    )
    await h.enter(OTHER)
    await h.enter(MOVER)
    expect(characterMarks(h)).toBe(0)
    hooks.length = 0
    h.clearSent()
    return {
      h,
      hooks,
      rejoin: async () => {
        hour = NOON
        await h.enter(MOVER)
      },
    }
  }

  it('어두워 적지 못한 방을 밝아진 뒤 다시 접속하면 적는다. 월드 훅과 입장 방송은 없다', async () => {
    const { h, hooks, rejoin } = await enterAtNight()

    await rejoin()

    expectRecorded(h, [SOURCE])
    expect(characterMarks(h)).toBe(1)
    expect(hooks).toEqual([])
    expect(h.eventsFor(OTHER)).toEqual([])

    await rejoin()
    expect(characterMarks(h)).toBe(1)
  })

  it('배치가 없는 조립은 다시 접속해도 저장 표시하지 않는다', async () => {
    const { h, rejoin } = await enterAtNight({ worldMap: undefined })

    await rejoin()

    expect(characterMarks(h)).toBe(0)
    expect(h.live(MOVER)).not.toHaveProperty('exploredRooms')
  })
})

describe('가 본 방 기록 — 보일 때만 적는다', () => {
  it('어두운 방은 들어가도 적지 않고, 불을 켜고 `봐`를 하면 적는다', async () => {
    const h = build({ character: { race: HUMAN }, inventory: [torch] }, darkDestination())
    await h.enter(MOVER)
    run(h.wiring, MOVER, MOVE)
    expect(h.live(MOVER).currentRoom).toBe(DEST)
    run(h.wiring, MOVER, LOOK)
    expectRecorded(h, [SOURCE])

    run(h.wiring, MOVER, { type: 'item:hold', objectId: TORCH_ID })
    expectRecorded(h, [SOURCE])
    run(h.wiring, MOVER, LOOK)

    expectRecorded(h, [SOURCE, DEST])
  })

  it('눈이 먼 채 들어간 방은 적지 않고, 눈을 뜨고 `봐`를 하면 적는다', async () => {
    const seeds = [grantBlind(player(MOVER, '나그네', SOURCE), FAR_FUTURE)]
    const h = build({}, { seeds })
    await h.enter(MOVER)
    run(h.wiring, MOVER, MOVE)
    run(h.wiring, MOVER, LOOK)
    expect(h.live(MOVER).currentRoom).toBe(DEST)
    expectRecorded(h, [])

    const live = h.liveRegistry.get(MOVER)
    if (live === undefined) throw new Error('라이브 엔트리 없음')
    h.liveRegistry.register({ ...live, character: clearBlind(live.character) })
    run(h.wiring, MOVER, LOOK)

    expectRecorded(h, [DEST])
  })

  it('출구 너머를 엿본 방은 적지 않는다', async () => {
    const h = build()
    await h.enter(MOVER)
    h.markDirty.mockClear()

    const events = run(h.wiring, MOVER, { ...LOOK, target: EXIT })

    expect(only(events, 'info:result')).toMatchObject({ kind: 'room', view: { roomId: DEST } })
    expect(roomsIn(h.live(MOVER))).toEqual([SOURCE])
    expect(h.markDirty).not.toHaveBeenCalled()
  })

  it('배치가 없는 조립은 적지도 저장 표시하지도 않는다', async () => {
    const h = build({}, { worldMap: undefined })
    await h.enter(MOVER)
    run(h.wiring, MOVER, LOOK)
    expect(characterMarks(h)).toBe(0)

    run(h.wiring, MOVER, MOVE)

    expect(characterMarks(h)).toBe(1)
    expect(h.live(MOVER)).not.toHaveProperty('exploredRooms')
  })
})

describe('가 본 방 기록 — 실패를 서로 옮기지 않는다', () => {
  afterEach(() => {
    recorderFailure.error = undefined
  })

  /** 기록 실패 로그만 `count`건 남았다. */
  function expectRecorderLogs(h: LiveWorldHarness, count: number): void {
    expect(h.logger.error.mock.calls).toEqual(
      Array.from({ length: count }, (): unknown[] => [
        expect.objectContaining({ err: RECORDER_ERROR, characterId: MOVER }),
        expect.any(String),
      ]),
    )
  }

  it('기록기가 던져도 접속, `봐`, 이동의 결과가 온다', async () => {
    recorderFailure.error = RECORDER_ERROR
    const h = build()

    await h.enter(MOVER)
    expect(h.state(MOVER).characterId).toBe(MOVER)
    expectRecorderLogs(h, 1)

    const looked = only(run(h.wiring, MOVER, LOOK), 'info:result')
    expect(looked).toMatchObject({ kind: 'room', view: { roomId: SOURCE } })
    expectRecorderLogs(h, 2)

    expect(only(run(h.wiring, MOVER, MOVE), 'world:room').roomId).toBe(DEST)
    expect(h.lastSaved(MOVER)?.currentRoom).toBe(DEST)
    expectRecorderLogs(h, 3)
  })

  it('기록기가 던져도 부활이 끝난다', async () => {
    recorderFailure.error = RECORDER_ERROR
    const h = build(DYING, { omitReviveRoom: false })
    await h.enter(MOVER)

    die(h)

    expect(only(h.eventsFor(MOVER), 'world:room').roomId).toBe(REVIVE)
    expect(h.lastSaved(MOVER)?.currentRoom).toBe(REVIVE)
    expect(h.markDirty.mock.calls.map(([collection]) => collection)).toContain('objects')
    expectRecorderLogs(h, 2)
  })

  it('월드 훅이 던져도 접속, 이동, 부활의 기록이 남는다', async () => {
    const hookError = new Error('방 훅 실패')
    const control = createHookControl()
    control.arm('onRoomEntered', hookError)
    const walker = build({}, {}, control)
    await walker.enter(MOVER)
    expectRecorded(walker, [SOURCE])
    act(walker, WALK)
    expectRecorded(walker, [SOURCE, DEST])

    const revivalControl = createHookControl()
    const dying = build(DYING, { omitReviveRoom: false }, revivalControl)
    await dying.enter(MOVER)
    // 접속 뒤에 켠다 — 접속 훅이 던지면 방이 활성화되지 않아 몬스터가 때리지 않는다.
    revivalControl.arm('onRoomEntered', hookError)
    die(dying)
    expectRecorded(dying, [SOURCE, REVIVE])
  })
})

describe('가 본 방 기록 — 저장과 재접속 (실 소켓 · 실 Mongo)', () => {
  const ACCOUNT = {
    cookie: 'explorer-cookie',
    accountId: `acct-${MOVER}`,
    character: { characterId: MOVER, name: '나그네', class: 4, race: 1, level: 7 },
  }
  const apps: MongoSocketApp[] = []
  let mongo: MongoTestDb

  beforeAll(async () => {
    mongo = await createMongoTestDb('muhan_explored_rooms_live_world_test')
  }, 60_000)
  afterAll(() => mongo.cleanup())
  useLiveWorldTestEnv()
  afterEach(() => closeApps(apps.splice(0)))

  const rooms = (): RoomNode[] => [
    makeRoom({ roomId: SOURCE, exits: [makeExitTo(EXIT, DEST)] }),
    makeRoom({ roomId: DEST }),
  ]

  /** 캐릭터를 새로 심고, 부를 때마다 같은 저장소 위에 새 앱(= 재시작)을 띄워 접속하는 함수를 돌려준다. */
  async function seedWorld(graph: () => RoomNode[]) {
    await mongo.db.collection('characters').deleteMany({})
    const repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
    await repos.characters.insert(player(MOVER, '나그네', SOURCE, { race: HUMAN }))
    const join = async () => {
      const logger = { warn: vi.fn(), error: vi.fn() }
      const app = buildMongoSocketApp(repos, graph(), [ACCOUNT], logger, {
        worldMap: NOTHING_VISIBLE,
      })
      apps.push(app)
      const url = await listen(app)
      const client = connect(url, ACCOUNT.cookie)
      return { app, url, client, session: await enterWorld(client, MOVER) }
    }
    return { repos, join }
  }

  it('유예 안에 다시 접속할 때 방이 밝아져 있으면 기록한다', async () => {
    const dark = () => [makeRoom({ roomId: SOURCE, flags: roomFlags(RDARKR) })]
    const { join } = await seedWorld(dark)
    const { app, url, client } = await join()
    const pending = () => app.saveEngine.peekPending('characters', MOVER) as Character | undefined
    expect(pending()).toBeUndefined()
    client.terminate()
    await waitFor(() => app.app.wsSessionRegistry.get(MOVER)?.link === 'link-dead')
    app.worldGraph.get(SOURCE)?.flags.splice(0, Infinity, ...roomFlags())
    const onRoomEntered = vi.spyOn(app.bundle, 'onRoomEntered')

    const { entered, room } = await enterWorld(connect(url, ACCOUNT.cookie), MOVER)

    expect(entered.type).toBe('session:resumed')
    expect(room).not.toHaveProperty('obscured')
    expect(roomsIn(app.liveRegistry.get(MOVER)?.character)).toEqual([SOURCE])
    expect(roomsIn(pending())).toEqual([SOURCE])
    expect(onRoomEntered).not.toHaveBeenCalled()
  })

  it('저장한 뒤 다시 접속해도 기록이 남아 있다', async () => {
    const { repos, join } = await seedWorld(rooms)
    const first = await join()
    first.client.send(JSON.stringify(MOVE))
    await nextOfType(first.session.reader, 'world:room')
    // 접속을 끊기 전에 비운다 — 종료 처리가 아니라 기록의 저장 표시에서 온다.
    await first.app.saveEngine.shutdown()
    const saved = await repos.characters.findById(MOVER)
    expect(roomsIn(saved ?? undefined)).toEqual([SOURCE, DEST].sort())

    const second = await join()
    expect(second.session.room).toMatchObject({ type: 'world:room', roomId: DEST })
    const live = second.app.liveRegistry.get(MOVER)
    expect(live?.character.exploredRooms).toBe(saved?.exploredRooms)
  })
})
