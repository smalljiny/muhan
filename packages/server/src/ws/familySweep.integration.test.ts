import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { FAMILY_TEXT, type ServerEvent } from 'shared'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { createFamilyStore } from '../family/familyStore.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { runFamilyCli } from '../ops/familyCli.js'
import { FamilyRepository } from '../repo/familyRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { FakeClock } from '../util/clock.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createFamilySweep } from './familySweep.js'
import { NOW_DATE, SELF_NAME, setupFamily } from './handlers/family.testutil.js'
import { SELF } from './handlers/follow.testutil.js'
import { ruleError } from './handlers/mail.testutil.js'
import { createMongoRepos, type MongoRepos } from './mongoSocketHarness.testutil.js'
import { waitFor } from './wsTestClient.testutil.js'

/**
 * 해체 → 점검 → 번호 재사용의 실 Mongo 통합(family-membership-hardening 스펙 §3.4·§3.5). 해체와 창설은 운영
 * CLI가 서버의 저장소 묶음을 거치지 않고 쓴다. 옛 패거리원이 새 패거리의 말을 듣거나 하지 못해야 한다.
 */

const FELLOW = 'a'
const NEW_BOSS = { _id: 'n', name: '나래' }
const IN_1 = { family: { id: 1 } }
const WAIT_MS = 5 * 60_000

let mongo: MongoTestDb
let repos: MongoRepos
let families: FamilyRepository

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_family_sweep_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  families = new FamilyRepository(mongo.db)
  await families.init()
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

/** 해체 시각(`NOW_DATE`)에서 `ms` 뒤에 운영 명령을 돌리고 종료 코드를 돌려준다. */
const ops = (ms: number, ...argv: readonly string[]): Promise<number> =>
  runFamilyCli(argv, {
    parseEnv: () => ({ ok: true, env: { MONGODB_URI: '', MONGODB_DB_NAME: '' } }),
    connect: () =>
      Promise.resolve({
        repo: families,
        characters: repos.characters,
        target: '',
        close: () => Promise.resolve(),
      }),
    now: () => new Date(NOW_DATE.getTime() + ms),
    out: () => undefined,
    err: () => undefined,
  })

it('해체한 번호를 다시 써도 옛 패거리원은 새 패거리의 말을 듣지도 하지도 못한다', async () => {
  await families.putFamily(makeFamily({ bossName: SELF_NAME }))
  await families.restoreMember(SELF, 1, NOW_DATE)
  await families.restoreMember(FELLOW, 1, NOW_DATE)
  await repos.characters.insert(makeCharacter(NEW_BOSS))
  const h = setupFamily({
    self: IN_1,
    others: [{ _id: FELLOW, name: '검객', ...IN_1 }, NEW_BOSS],
    store: createFamilyStore(families, repos.characters),
  })
  const { store, liveRegistry } = h
  const clock = new FakeClock()
  const onError = vi.fn()
  const sweep = createFamilySweep(
    { store, liveRegistry, markCharacterDirty: h.deps.markCharacterDirty },
    clock,
  )
  sweep.start(onError)
  const say = (id: string) => h.run({ type: 'family:say', id: 'm1', text: '안녕' }, id)

  // 해체는 서버 메모리를 바꾸지 않으므로 점검 전에는 옛 거울이 남는다.
  expect(await ops(0, 'dissolve', '1', '--yes')).toBe(0)
  expect([h.mirrorOf(), h.mirrorOf(FELLOW)]).toEqual([{ id: 1 }, { id: 1 }])
  expect(await ops(WAIT_MS - 1, 'create', '1', '무영문', '나래', '3', '--yes')).toBe(1)

  clock.tick()
  await waitFor(() => h.mirrorOf() === null && h.mirrorOf(FELLOW) === null, 5000)
  expect(h.marks.map(({ id }) => id).sort()).toEqual([FELLOW, SELF].sort())
  expect(h.sent).toEqual([])

  expect(await ops(WAIT_MS, 'create', '1', '무영문', '나래', '3', '--yes')).toBe(0)
  h.run({ type: 'family:members' }, NEW_BOSS._id)
  await waitFor(() => h.eventsTo(NEW_BOSS._id).length > 0, 5000)
  expect(h.mirrorOf(NEW_BOSS._id)).toEqual({ id: 1 })

  const said: ServerEvent = {
    type: 'family:said',
    speakerCharacterId: NEW_BOSS._id,
    speakerName: NEW_BOSS.name,
    text: '안녕',
  }
  const sentBefore = h.sent.length
  expect(say(NEW_BOSS._id)).toEqual([said])
  expect(say(SELF)).toEqual(ruleError(FAMILY_TEXT.sayNotMember))
  expect(say(FELLOW)).toEqual(ruleError(FAMILY_TEXT.sayNotMember))
  expect(h.sent).toHaveLength(sentBefore)

  sweep.stop()
  expect(onError).not.toHaveBeenCalled()
})
