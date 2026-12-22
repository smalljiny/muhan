import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { createFamilyStore } from '../family/familyStore.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { FamilyRepository } from '../repo/familyRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { RFAMIL } from '../world/moveGates.js'
import { makeExitTo, makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { send } from './followLiveWorld.testutil.js'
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
 * 오프라인 추방과 접속 정리의 실소켓·실 Mongo 통합(family-guild-membership 스펙 §3.4·§3.5, D10) — 추방은 소속
 * 행만 지우고, 대상이 다음에 접속할 때 거울이 꺼져 패거리 방(RFAMIL)에 들어가지 못한다.
 */

const OUTSIDE = 3300
const FAMILY_ROOM = 3301
const BOSS = 'boss'
const TARGET = 'target'
const PEOPLE = [
  { id: BOSS, name: '가람' },
  { id: TARGET, name: '다솜' },
]
const SINCE = new Date(Date.UTC(2026, 0, 1))

let mongo: MongoTestDb
let repos: MongoRepos
let families: FamilyRepository
let apps: MongoSocketApp[]

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_family_expel_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  families = new FamilyRepository(mongo.db)
  await families.init()
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('패거리추방 — 접속하지 않은 대상 (실 소켓 · 실 Mongo)', () => {
  // afterEach는 등록의 역순이라, 먼저 부른 환경 복원이 앱을 닫은 뒤에 돈다.
  useLiveWorldTestEnv()

  beforeEach(async () => {
    apps = []
    await Promise.all(
      ['characters', 'families', 'familyMembers'].map((name) =>
        mongo.db.collection(name).deleteMany({}),
      ),
    )
    await families.putFamily(makeFamily())
    for (const { id, name } of PEOPLE) {
      await repos.characters.insert(
        makeCharacter({
          _id: id,
          name,
          accountId: `${id}-account`,
          currentRoom: OUTSIDE,
          family: { id: 1 },
        }),
      )
      await families.restoreMember(id, 1, SINCE)
    }
  })

  afterEach(async () => {
    await closeApps(apps)
  })

  async function start() {
    const h = buildMongoSocketApp(
      repos,
      [
        makeRoom({ roomId: OUTSIDE, exits: [makeExitTo('북', FAMILY_ROOM)] }),
        makeRoom({ roomId: FAMILY_ROOM, flags: roomFlags(RFAMIL), special: 1 }),
      ],
      PEOPLE.map(({ id, name }) => ({
        cookie: `${id}-cookie`,
        accountId: `${id}-account`,
        character: { characterId: id, name, class: 4, race: 1, level: 1 },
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
      { store: createFamilyStore(families, repos.characters) },
    )
    apps.push(h)
    const url = await listen(h)
    const enter = async (id: string) => {
      const client = connect(url, `${id}-cookie`)
      const { reader } = await enterWorld(client, id)
      return { client, reader }
    }
    return { h, enter }
  }

  it('소속 행만 지우고, 대상이 접속하면 거울이 꺼져 패거리 방에 들어가지 못한다', async () => {
    const { h, enter } = await start()
    const mirrorOf = (id: string) => h.liveRegistry.get(id)?.character.family
    const boss = await enter(BOSS)
    send(boss, { type: 'family:expel', target: '다솜' })

    expect(await nextOfType(boss.reader, 'family:result')).toEqual({
      type: 'family:result',
      result: { kind: 'expelled', name: '다솜' },
    })
    expect(await families.findMembership(TARGET)).toBeNull()
    // 캐릭터 문서는 쓰지도, 저장 대기에 올리지도 않는다.
    expect((await repos.characters.findById(TARGET))?.family).toEqual({ id: 1 })
    expect(h.saveEngine.peekPending('characters', TARGET)).toBeUndefined()

    const target = await enter(TARGET)
    await waitFor(() => mirrorOf(TARGET) === null)
    send(target, { type: 'world:move', direction: '북', id: 'mv' })
    expect(await nextOfType(target.reader, 'error')).toMatchObject({
      message: '그곳에는 패거리 가입자만 갈 수 있습니다',
      correlationId: 'mv',
    })
    expect(h.liveRegistry.get(TARGET)?.character.currentRoom).toBe(OUTSIDE)

    // 소속이 남은 두목은 같은 출구로 들어간다.
    send(boss, { type: 'world:move', direction: '북' })
    expect(await nextOfType(boss.reader, 'world:room')).toMatchObject({ roomId: FAMILY_ROOM })
  })
})
