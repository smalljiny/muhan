import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'
import type { Character } from 'shared'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { createFamilyStore } from '../family/familyStore.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { FamilyRepository } from '../repo/familyRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { RFAMIL } from '../world/moveGates.js'
import { makeExitTo, makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import type { Joined } from './followLiveWorld.testutil.js'
import {
  buildMongoSocketApp,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'
import { useLiveWorldTestEnv } from './multiAccountLiveWorld.testutil.js'
import { waitFor } from './wsTestClient.testutil.js'

/** 패거리 실소켓 테스트 공용 — 패거리 1(`낭인`)과 사람들을 심고, 패거리 방(RFAMIL)이 북쪽에 있는 앱을 띄운다. */

export const OUTSIDE = 3300
export const FAMILY_ROOM = 3301

export interface FamilyPerson {
  readonly id: string
  readonly name: string
  /** 패거리 1의 소속 행과 거울을 함께 심는다. */
  readonly member?: boolean
}

/** 테스트마다 `people`을 패거리 방 앞에 새로 심는다. describe 안에서 부른다. */
export function useFamilyLiveWorld(
  dbName: string,
  people: readonly FamilyPerson[],
  overrides: Partial<Character> = {},
) {
  let mongo: MongoTestDb
  let repos: MongoRepos
  let families: FamilyRepository
  let stops: (() => void)[]
  let apps: MongoSocketApp[]

  beforeAll(async () => {
    mongo = await createMongoTestDb(dbName)
    repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
    families = new FamilyRepository(mongo.db)
    await families.init()
  }, 60_000)

  afterAll(async () => {
    await mongo.cleanup()
  })

  // afterEach는 등록의 역순이라, 먼저 부른 환경 복원이 앱을 닫은 뒤에 돈다.
  useLiveWorldTestEnv()

  beforeEach(async () => {
    apps = []
    stops = []
    await Promise.all(
      ['characters', 'families', 'familyMembers', 'familyNews'].map((name) =>
        mongo.db.collection(name).deleteMany({}),
      ),
    )
    await families.putFamily(makeFamily())
    for (const { id, name, member = false } of people) {
      await repos.characters.insert(
        makeCharacter({
          ...overrides,
          _id: id,
          name,
          accountId: `${id}-account`,
          currentRoom: OUTSIDE,
          family: member ? { id: 1 } : null,
        }),
      )
      if (member) await families.restoreMember(id, 1, new Date(Date.UTC(2026, 0, 1)))
    }
  })

  afterEach(async () => {
    for (const stop of stops) stop()
    await closeApps(apps)
  })

  /** 앱을 띄운다. `enter`가 한 사람을 들여보내고 접속 소속 정리가 끝나기를 기다린다. */
  return async function start() {
    // 부팅(`index.ts`)처럼 표 캐시를 시작한다. 누구 목록은 이 캐시만 본다.
    const store = createFamilyStore(families, repos.characters)
    store.directory.start(vi.fn())
    stops.push(() => store.directory.stop())
    await waitFor(() => store.directory.get(1) !== undefined)
    const h = buildMongoSocketApp(
      repos,
      [
        makeRoom({ roomId: OUTSIDE, exits: [makeExitTo('북', FAMILY_ROOM)] }),
        makeRoom({ roomId: FAMILY_ROOM, flags: roomFlags(RFAMIL), special: 1 }),
      ],
      people.map(({ id, name }) => ({
        cookie: `${id}-cookie`,
        accountId: `${id}-account`,
        character: { characterId: id, name, class: 4, race: 1, level: 1 },
      })),
      { warn: vi.fn(), error: vi.fn() },
      { familyStore: store },
    )
    apps.push(h)
    const url = await listen(h)
    const enter = async ({ id }: FamilyPerson): Promise<Joined> => {
      const client = connect(url, `${id}-cookie`)
      const { reader } = await enterWorld(client, id)
      // 접속 소속 정리는 진입 프레임과 따로 돈다. 남겨 두면 뒤이은 명령이 소속 행을 바꾸는 틈에 읽어 거울을 끈다.
      await waitFor(() => !store.tracker.isUnverified(id))
      return { client, reader }
    }
    const characterOf = ({ id }: FamilyPerson) => h.liveRegistry.get(id)?.character
    return { h, repos, families, enter, characterOf }
  }
}
