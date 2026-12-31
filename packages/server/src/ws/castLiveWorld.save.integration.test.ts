import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { emptySpellStore, setKnown } from 'shared'

// 굴림 결정성 — `castLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { resetConfigForTests } from '../config/env.js'
import { MAGE } from '../combat/constants.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { CAST_OK, SHURTS, SHURTS_MAX, SHURTS_OSP } from './castFixtures.testutil.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'
import {
  buildMongoSocketApp,
  closeAndWaitForRelease,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 주문 시전 저장 통합 테스트(스펙 G5·D6·D13) — 몬스터에 공격 주문을 맞힌 뒤 write-behind 경로
 * (`SaveEngine.shutdown()`의 dirty flush)를 비우면 Mongo 캐릭터 문서의 `realm[osp.realm-1]`이 성장량만큼
 * 늘고 `mpCurrent`가 `osp.mp`만큼 줄어 있다. 재시전 대기시간 `nextCastAt`은 전투상태에만 있고 문서에는
 * 저장되지 않는다(D6 비영속).
 *
 * 조립은 `getLiveWorld.save.integration.test.ts`의 실 소켓·실 Mongo 케이스와 같은 하네스
 * (`mongoSocketHarness.testutil` — 인메모리 Mongo + 실 저장소 4종 + FakeClock SaveEngine)를 쓴다.
 * 주기 flush가 돌지 않으므로 영속은 오직 `shutdown()`이다.
 *
 * 굴림 예산(MAGE 레벨7 삭풍 몬스터 명중): spell_fail `rng(1,100)` 1 + 피해 `rng(1,8)` 1.
 */

const ROOM_ID = 400
const CREATURE_ID = `${ROOM_ID}:c0`
const CREATURE_NAME = '고블린'
/**
 * 성장량 공식 입력 — 삭풍 최대 피해로도 죽지 않는다(처치 경험치가 섞이지 않는다). exp ≠ hpmax라
 * 성장량(= trunc(m·exp/hpmax))이 피해와 다른 값이 되어, 공식의 비례 항이 실제로 적용됐는지 구별된다.
 */
const CREATURE_HP = 1000
const CREATURE_EXP = 3000

const CHAR = 'cast-save-char'
const CHAR_NAME = '무한술사'
const COOKIE = 'cast-save-cookie'
const ACCOUNT = 'cast-save-account'
const CHAR_LEVEL = 7
const START_MP = 50
/** 시작 realm — 0이 아닌 값으로 두어 "덮어쓰기"가 아니라 "더하기"임을 구별한다. */
const START_REALM: [number, number, number, number] = [3, 5, 7, 11]

/**
 * 고정 굴림의 기대 피해 — `dice(1, 8, 0 + bns)`에 굴림 8. bns = intBonus(지능 10 → bonus[10] = 0)
 * + trunc(mprofic(MAGE, WIND 숙련 5) = 0 / k) = 0, 방 상성 플래그 없음, 몬스터 MRMAGI 없음 → 8.
 */
const EXPECTED_DAMAGE = 8
/**
 * 기대 영역 성장량 — magic1.c:1122-1130 `min(trunc(min(hpcur, dmg)·exp / max(1, hpmax)), exp)`
 * = min(trunc(8·3000/1000), 3000) = 24. exp 상한(3000)에 닿지 않는다.
 */
const EXPECTED_GROWTH = 24
/** 성장 후 realm — 삭풍은 WIND(realm 2)라 인덱스 1 슬롯만 5 + 24 = 29가 된다. */
const EXPECTED_REALM = [3, 29, 7, 11]
/** MAGE 재시전 대기 3초(magic1.c:103-112)를 now 0에서 건 직후의 ⑤ 거부 문구(misc.c `please_wait`). */
const COOLDOWN_MESSAGE = '3초동안 기다리세요.'

const ACCOUNTS: readonly HarnessAccount[] = [
  {
    cookie: COOKIE,
    accountId: ACCOUNT,
    character: { characterId: CHAR, name: CHAR_NAME, class: MAGE, race: 1, level: CHAR_LEVEL },
  },
]

/** 원시 characters 문서(검증 전) — 키 존재를 그대로 본다. */
interface RawCharacterDocument {
  _id: string
  [key: string]: unknown
}

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_cast_live_world_save_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('주문 시전 → write-behind 저장 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await mongo.db.collection('characters').deleteMany({})
    await repos.characters.insert(
      makeCharacter({
        _id: CHAR,
        name: CHAR_NAME,
        accountId: ACCOUNT,
        currentRoom: ROOM_ID,
        class: MAGE,
        level: CHAR_LEVEL,
        mpCurrent: START_MP,
        realm: START_REALM,
        spells: setKnown(emptySpellStore(), SHURTS),
      }),
    )
    // 재접속 grace를 스키마 최소값(1ms)으로 낮춰 close 뒤 엔트리가 곧 해제되게 한다(형제 스위트 관례).
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '1'
    resetConfigForTests()
    apps = []
  })

  afterEach(async () => {
    await closeApps(apps)
    process.env = savedEnv
    resetConfigForTests()
    combatRngScript.reset()
    vi.clearAllMocks()
  })

  it('명중 뒤 shutdown()의 flush가 realm 성장·MP 감소를 남기고, 걸린 대기시간(nextCastAt)은 저장하지 않는다', async () => {
    const creature = makeCreature(CREATURE_ID, CREATURE_NAME, {
      hpmax: CREATURE_HP,
      hpcur: CREATURE_HP,
      experience: CREATURE_EXP,
    })
    const room = makeRoom({ roomId: ROOM_ID, name: '수련장', creatures: [creature] })
    const h = buildMongoSocketApp(repos, [room], ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    const url = await listen(h)

    const client = connect(url, COOKIE)
    const s = await enterWorld(client, CHAR)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: CHAR })

    combatRngScript.load([CAST_OK, SHURTS_MAX])
    client.send(JSON.stringify({ type: 'progress:cast', spell: '삭풍', target: CREATURE_NAME }))
    expect(await s.reader.next()).toMatchObject({
      type: 'magic:cast',
      outcome: 'hit',
      damage: EXPECTED_DAMAGE,
      killed: false,
    })
    expect(await s.reader.next()).toMatchObject({ type: 'character:stats' })
    expect(await s.reader.next()).toEqual({
      type: 'combat:state',
      fighting: true,
      opponentIds: [CREATURE_ID],
    })
    expect(combatRngScript.remaining()).toBe(0)
    // 전제 — 성장량이 피해와 다르다(exp/hpmax 비례가 적용된다).
    expect(EXPECTED_GROWTH).not.toBe(EXPECTED_DAMAGE)

    // 대기시간이 실제로 걸렸다 — 같은 시각(now 고정 0)의 재시전은 ⑤로 거부되고 굴림을 소비하지 않는다.
    // 그래야 아래 "문서에 nextCastAt 없음"이 '걸린 대기시간을 저장하지 않는다'를 뜻한다(D6).
    client.send(
      JSON.stringify({ type: 'progress:cast', spell: '삭풍', target: CREATURE_NAME, id: 'c2' }),
    )
    expect(await s.reader.next()).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: COOLDOWN_MESSAGE,
      correlationId: 'c2',
    })
    expect(combatRngScript.remaining()).toBe(0)

    // write-behind — flush 전 Mongo는 아직 시작값이다.
    const before = await repos.characters.findById(CHAR)
    expect(before?.realm).toEqual(START_REALM)
    expect(before?.mpCurrent).toBe(START_MP)

    await closeAndWaitForRelease(h, client, CHAR, ROOM_ID)
    await h.saveEngine.shutdown()

    const raw = await mongo.db.collection<RawCharacterDocument>('characters').findOne({ _id: CHAR })
    expect(raw).not.toBeNull()
    expect(raw?.realm).toEqual(EXPECTED_REALM)
    expect(raw?.mpCurrent).toBe(START_MP - SHURTS_OSP.mp)
    // D6 — 재시전 대기시간은 문서 키로 남지 않는다.
    expect(raw !== null && Object.hasOwn(raw, 'nextCastAt')).toBe(false)
  })
})
