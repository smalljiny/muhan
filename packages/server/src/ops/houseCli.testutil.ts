import { afterAll, beforeAll, beforeEach, vi } from 'vitest'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { HouseRepository } from '../repo/houseRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import type { HouseRoom } from './houseArgs.js'
import { runHouseCli } from './houseCli.js'

/** CLI가 쓰는 시각. 심어 둔 거주자의 `since`와 달라 새로 쓴 값이 구별된다. */
export const CLI_NOW = new Date(Date.UTC(2026, 11, 24, 1, 2, 3))

/** 5번은 방이 둘, 7번은 하나다. */
export const HOUSE_ROOMS: readonly HouseRoom[] = [
  { houseId: 5, roomId: 3401, name: '침실' },
  { houseId: 7, roomId: 3387, name: '다락방' },
  { houseId: 5, roomId: 3402, name: '작은 아파트의 거실' },
]

const TARGET = 'house_cli (test)'

/** 실 Mongo 저장소로 `ops:house`를 돌리는 하네스. `describe` 안에서 부르고 테스트마다 비운다. */
export function setupHouseCli(dbName: string) {
  let harness: MongoTestDb
  let repo: HouseRepository
  let characters: CharacterRepository

  beforeAll(async () => {
    harness = await createMongoTestDb(dbName)
    const { db } = harness
    repo = new HouseRepository(db)
    characters = new CharacterRepository(
      db,
      new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() }),
    )
    await characters.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all(
      ['houseResidents', 'houseInvites', 'characters'].map((name) =>
        harness.db.collection(name).deleteMany({}),
      ),
    )
  })

  return {
    get repo() {
      return repo
    },
    get characters() {
      return characters
    },
    /** 명령을 한 번 돌리고 종료 코드와 두 출력의 줄을 모은다. 대상 DB 줄은 뺀다(order 테스트가 본다). */
    async run(argv: readonly string[], target: HouseRepository = repo) {
      const out: string[] = []
      const err: string[] = []
      const code = await runHouseCli(argv, {
        loadHouseRooms: () => HOUSE_ROOMS,
        parseEnv: () => ({ ok: true, env: { MONGODB_URI: '', MONGODB_DB_NAME: '' } }),
        connect: () =>
          Promise.resolve({
            repo: target,
            characters,
            target: TARGET,
            close: () => Promise.resolve(),
          }),
        now: () => CLI_NOW,
        out: (line) => out.push(line),
        err: (line) => err.push(line),
      })
      return { code, out, err: err.filter((line) => line !== `대상 DB: ${TARGET}`) }
    },
  }
}
