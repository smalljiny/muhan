import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSE_TEXT, type ServerEvent } from 'shared'
import { createHouseDirectory, type HouseDirectory } from '../house/houseDirectory.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { HouseRepository } from '../repo/houseRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { FakeClock } from '../util/clock.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { DEFAULT_START_ROOM } from '../world/liveCharacterEntry.js'
import { RONMAR } from '../world/moveGates.js'
import { makeExitTo, makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { framesUntilEcho, send, type Joined } from './followLiveWorld.testutil.js'
import {
  buildMongoSocketApp,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  nextOfType,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'
import { useLiveWorldTestEnv } from './multiAccountLiveWorld.testutil.js'
import { waitFor } from './wsTestClient.testutil.js'

/**
 * 집 번호와 초대의 실소켓·실 Mongo 통합(private-house-invite 스펙 §3.7) — 번호 받기에서 초대를 푼 뒤까지와, 손님이
 * 집 안에서 접속을 끊는 두 경우를 프로덕션 조립(`buildApp`)으로 관통한다.
 */

const HALL = 100
const HOUSE = 200
const HOUSE_ID = 5
const OWNER = { id: 'house-live-owner', name: '주인' }
// 입력란은 영문을 소문자로 바꿔 보낸다. 이름의 대문자는 비교에서 무시한다.
const GUEST = { id: 'house-live-guest', name: 'Arin' }
const GUEST_TYPED = 'arin'
const STRANGER = { id: 'house-live-stranger', name: '나그네' }
const PEOPLE = [OWNER, GUEST, STRANGER]
type Person = (typeof PEOPLE)[number]

const PRIVATE = { type: 'error', code: 'rule_rejected', message: '그곳은 사유지입니다' }

const makeRooms = () => [
  makeRoom({ roomId: DEFAULT_START_ROOM, name: '시작 방' }),
  makeRoom({ roomId: HALL, name: '복도', exits: [makeExitTo('동', HOUSE)] }),
  makeRoom({
    roomId: HOUSE,
    name: '집',
    flags: roomFlags(RONMAR),
    special: HOUSE_ID,
    exits: [makeExitTo('서', HALL)],
  }),
]

describe('집 번호와 초대 (실 소켓 · 실 Mongo)', () => {
  let mongo: MongoTestDb
  let repos: MongoRepos
  let houses: HouseRepository
  let apps: MongoSocketApp[]
  let directories: HouseDirectory[]

  beforeAll(async () => {
    mongo = await createMongoTestDb('muhan_house_invite_live_world_test')
    repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
    houses = new HouseRepository(mongo.db)
  }, 60_000)

  afterAll(async () => {
    await mongo.cleanup()
  })

  // afterEach는 등록의 역순이라, 먼저 부른 환경 복원이 앱을 닫은 뒤에 돈다.
  useLiveWorldTestEnv()

  beforeEach(async () => {
    apps = []
    directories = []
    await Promise.all(
      ['characters', 'houseResidents', 'houseInvites'].map((name) =>
        mongo.db.collection(name).deleteMany({}),
      ),
    )
    for (const { id, name } of PEOPLE) {
      await repos.characters.insert(
        makeCharacter({ _id: id, name, accountId: `${id}-account`, currentRoom: HALL }),
      )
    }
  })

  afterEach(async () => {
    await closeApps(apps)
    for (const directory of directories) directory.stop()
  })

  /** 부팅(`index.ts`)처럼 저장소에서 표를 새로 읽는다. */
  async function openDirectory(clock = new FakeClock()): Promise<HouseDirectory> {
    const directory = createHouseDirectory({
      loadResidents: () => houses.listResidents(),
      loadInvites: () => houses.listInvites(),
      clock,
    })
    directories.push(directory)
    await directory.start((error) => {
      throw error
    })
    return directory
  }

  /** 앱을 띄우고 세 사람을 복도에 들여보낸다. */
  async function start() {
    const clock = new FakeClock()
    const directory = await openDirectory(clock)
    const h = buildMongoSocketApp(
      repos,
      makeRooms(),
      PEOPLE.map(({ id, name }) => ({
        cookie: `${id}-cookie`,
        accountId: `${id}-account`,
        character: { characterId: id, name, class: 4, race: 1, level: 7 },
      })),
      { warn: vi.fn(), error: vi.fn() },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { houseDirectory: directory, houseInviteStore: houses },
    )
    apps.push(h)
    const url = await listen(h)
    const joined = new Map<string, Joined>()
    const of = ({ id }: Person): Joined => {
      const j = joined.get(id)
      if (j === undefined) throw new Error(`접속하지 않았다: ${id}`)
      return j
    }
    /** 들어와서 진입 프레임의 종류와 방을 돌려준다. */
    const enter = async ({ id }: Person) => {
      const client = connect(url, `${id}-cookie`)
      const { reader, entered, room } = await enterWorld(client, id)
      joined.set(id, { client, reader })
      return { entered: entered.type, room }
    }
    for (const person of PEOPLE) await enter(person)
    for (const person of PEOPLE) await framesUntilEcho(of(person))

    const move = async (person: Person, direction: string): Promise<ServerEvent[]> => {
      send(of(person), { type: 'world:move', direction })
      return framesUntilEcho(of(person))
    }
    return {
      of,
      enter,
      move,
      roomOf: ({ id }: Person) => h.liveRegistry.get(id)?.character.currentRoom,
      /** 운영자가 번호를 주고, 서버가 다음 주기에 읽는다. */
      assign: async ({ id }: Person) => {
        await houses.assignResident(id, HOUSE_ID, new Date())
        clock.tick()
        await waitFor(() => directory.houseIdOf(id) === HOUSE_ID)
      },
      invite: async (target: string) => {
        send(of(OWNER), { type: 'house:invite', target })
        return nextOfType(of(OWNER).reader, 'house:inviteChanged')
      },
      quit: async (person: Person) => {
        send(of(person), { type: 'session:quit' })
        await waitFor(() => h.app.wsSessionRegistry.get(person.id) === undefined, 2000)
        await waitFor(() => h.liveRegistry.get(person.id) === undefined, 2000)
      },
      /** 소켓을 끊고 서버가 재접속 유예에 들 때까지 기다린다. */
      drop: async (person: Person) => {
        of(person).client.terminate()
        await waitFor(() => h.app.wsSessionRegistry.get(person.id)?.link === 'link-dead')
      },
    }
  }

  /** 주인과 초대받은 손님이 집 안에 있는 상태. */
  async function startInside() {
    const w = await start()
    await w.assign(OWNER)
    await w.move(OWNER, '동')
    await w.invite(GUEST_TYPED)
    await w.move(GUEST, '동')
    expect([OWNER, GUEST].map(w.roomOf)).toEqual([HOUSE, HOUSE])
    return w
  }

  it('번호를 받아 들어가고, 초대한 손님이 들어오고, 빼면 막힌다', async () => {
    const w = await start()
    expect(await w.move(OWNER, '동')).toContainEqual(PRIVATE)

    await w.assign(OWNER)
    await w.move(OWNER, '동')
    expect(w.roomOf(OWNER)).toBe(HOUSE)
    expect(await w.move(GUEST, '동')).toContainEqual(PRIVATE)

    expect(await w.invite(GUEST_TYPED)).toEqual({
      type: 'house:inviteChanged',
      name: GUEST_TYPED,
      change: 'first',
    })
    // 손님에게는 알리지 않는다.
    expect(await framesUntilEcho(w.of(GUEST))).toEqual([])
    await w.move(GUEST, '동')
    expect(w.roomOf(GUEST)).toBe(HOUSE)
    expect(await w.move(STRANGER, '동')).toContainEqual(PRIVATE)

    // 빼도 안에 있는 손님은 그대로이고, 나가면 다시 들어오지 못한다.
    expect(await w.invite(GUEST.name)).toMatchObject({ name: GUEST_TYPED, change: 'removed' })
    expect(w.roomOf(GUEST)).toBe(HOUSE)
    await w.move(GUEST, '서')
    expect(await w.move(GUEST, '동')).toContainEqual(PRIVATE)
    expect(w.roomOf(GUEST)).toBe(HALL)
    expect(await houses.listInvites()).toEqual([])
  })

  it('명단은 서버를 다시 띄워도 남는다', async () => {
    const w = await startInside()
    await w.invite('없는사람')

    const restarted = await openDirectory()

    expect(restarted.invitesOf(HOUSE_ID)).toEqual([GUEST_TYPED, '없는사람'])
    expect(restarted.isInvited(HOUSE_ID, GUEST.name)).toBe(true)
    expect(restarted.houseIdOf(OWNER.id)).toBe(HOUSE_ID)
  })

  it('명단을 보고, 번호 없는 사람은 거부된다', async () => {
    const w = await startInside()

    send(w.of(OWNER), { type: 'house:invite', target: '' })
    expect(await nextOfType(w.of(OWNER).reader, 'house:inviteList')).toEqual({
      type: 'house:inviteList',
      names: [GUEST_TYPED],
    })
    send(w.of(GUEST), { type: 'house:invite', target: STRANGER.name })
    expect(await nextOfType(w.of(GUEST).reader, 'error')).toMatchObject({
      message: HOUSE_TEXT.noHouse,
    })
  })

  it('집 안에서 끝내고 새로 접속하면 손님은 시작 방, 주인은 집이다', async () => {
    const w = await startInside()

    await w.quit(GUEST)
    await w.quit(OWNER)

    expect(await w.enter(GUEST)).toMatchObject({
      entered: 'session:entered',
      room: { type: 'world:room', roomId: DEFAULT_START_ROOM },
    })
    expect(await w.enter(OWNER)).toMatchObject({
      entered: 'session:entered',
      room: { type: 'world:room', roomId: HOUSE },
    })
  })

  it('유예 안에 돌아온 손님은 초대가 풀렸어도 그 자리다', async () => {
    const w = await startInside()

    await w.drop(GUEST)
    await w.invite(GUEST_TYPED)

    expect(await w.enter(GUEST)).toMatchObject({
      entered: 'session:resumed',
      room: { type: 'world:room', roomId: HOUSE },
    })
    expect(w.roomOf(GUEST)).toBe(HOUSE)
  })

  it('주인을 따라가는 사람은 자기 이름으로 판정한다', async () => {
    const w = await start()
    await w.assign(OWNER)
    await w.move(OWNER, '동')
    await w.invite(GUEST_TYPED)
    await w.move(OWNER, '서')
    for (const follower of [GUEST, STRANGER]) {
      send(w.of(follower), { type: 'group:follow', target: OWNER.name })
      await nextOfType(w.of(follower).reader, 'group:followed')
    }

    await w.move(OWNER, '동')

    expect(PEOPLE.map(w.roomOf)).toEqual([HOUSE, HOUSE, HALL])
    expect(await framesUntilEcho(w.of(STRANGER))).toContainEqual(PRIVATE)
  })
})
