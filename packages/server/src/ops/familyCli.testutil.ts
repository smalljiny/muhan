import { afterAll, beforeAll, beforeEach, vi } from 'vitest'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { FamilyRepository } from '../repo/familyRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { runFamilyCli } from './familyCli.js'

/** CLI가 쓰는 시각. `makeFamily`의 픽스처 시각과 달라 새로 쓴 값이 구별된다. */
export const CLI_NOW = new Date(Date.UTC(2026, 11, 23, 1, 2, 3))

const TARGET = 'family_cli (test)'

/** 한 줄로 거부한 결과 — 종료 코드 1, stdout은 비어 있다. */
export const rejected = (line: string) => ({ code: 1, out: [], err: [line] })

/** 실 Mongo 저장소로 `ops:family`를 돌리는 하네스. `describe` 안에서 부르고 테스트마다 비운다. */
export function setupFamilyCli(dbName: string) {
  let harness: MongoTestDb
  let repo: FamilyRepository
  let characters: CharacterRepository

  beforeAll(async () => {
    harness = await createMongoTestDb(dbName)
    const { db } = harness
    repo = new FamilyRepository(db)
    characters = new CharacterRepository(
      db,
      new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() }),
    )
    await Promise.all([repo.init(), characters.init()])
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all(
      ['families', 'familyMembers', 'characters'].map((name) =>
        harness.db.collection(name).deleteMany({}),
      ),
    )
  })

  return {
    get db() {
      return harness.db
    },
    get repo() {
      return repo
    },
    get characters() {
      return characters
    },
    /**
     * 명령을 `now`에 한 번 돌리고 종료 코드와 두 출력의 줄을 모은다. 연결할 때마다 찍는 대상 DB 줄은
     * 뺀다 — 그 줄과 실행 순서는 familyCli.order.test.ts가 본다.
     */
    async run(argv: readonly string[], target: FamilyRepository = repo, now: Date = CLI_NOW) {
      const out: string[] = []
      const err: string[] = []
      const code = await runFamilyCli(argv, {
        parseEnv: () => ({ ok: true, env: { MONGODB_URI: '', MONGODB_DB_NAME: '' } }),
        connect: () =>
          Promise.resolve({
            repo: target,
            characters,
            target: TARGET,
            close: () => Promise.resolve(),
          }),
        now: () => now,
        out: (line) => out.push(line),
        err: (line) => err.push(line),
      })
      return { code, out, err: err.filter((line) => line !== `대상 DB: ${TARGET}`) }
    },
  }
}
