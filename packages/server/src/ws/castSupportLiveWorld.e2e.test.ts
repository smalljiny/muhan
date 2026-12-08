import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { SPELL_NO, resolveHpMax, type Character } from 'shared'

// 굴림 결정성 — `castLiveWorld.e2e.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import type { WebSocket } from 'ws'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { resetConfigForTests } from '../config/env.js'
import { CLERIC } from '../combat/constants.js'
import { INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { spellFailChance } from '../magic/spellFail.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { CAST_OK, castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'
import {
  buildMongoSocketApp,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  nextOfType,
  type EnteredSession,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 실명 해제 end-to-end(스펙 G7·CP2 인수 조건) — 실 TCP 소켓 한 세션에서 실명 플레이어 B의 시전이 거부되고,
 * A의 개안술로 실명이 풀린 뒤 B가 같은 소켓으로 회복을 시전해 성공하는지 순서대로 확인한다.
 *
 * 조립은 실 Mongo 소켓 하네스(`mongoSocketHarness.testutil`)를 그대로 쓴다. 굴림은 `vi.mock`이
 * `defaultCombatRng`를 스크립트 큐로 바꿔 고정한다. 하네스 시계는 `now = 0`이라 `INDEFINITE_UNTIL` 실명은 활성이다.
 *
 * 공통 전제: A·B 모두 CLERIC(3) level 7, 시드 능력치 int 10 → bonus 0, piety 14 → bonus 1, L4 = 2.
 * 방(300)에는 RPMEXT·RNOMAG 플래그가 없다(`makeRoom` 기본 flags 0).
 *
 * 시드: A는 MP 30·개안술 습득, B는 HP 30(CLERIC L7 상한 66보다 낮다)·MP 20·회복 습득·실명.
 *
 * 굴림 예산:
 * 1. B의 회복(실명): 게이트 ① 거부 — 굴림 0.
 * 2. A의 개안술(SRMBLD): spell_fail `rng(1,100)` 1(failClasses 'all', D9). CLERIC chance = (2+0)*5+65 = 75 ≥ 1
 *    이라 굴림 1(CAST_OK)은 성공. cure는 효과 굴림 0.
 * 3. B의 회복(SVIGOR, CLERIC 자기 시전): spell_fail 0(failClasses [], D9) + 클래스 항 `rng(1, 1+L4/2)` =
 *    `rng(1,2)` 1 + `rng(1,6)` 1. 굴림 [2, 6] → N = MAX(0, 1) + (2 + 2) + 6 = 11(magic2.c:69-74 자기 시전 식).
 *    기대 stats: HP min(66, 30 + 11) = 41, MP 20 − 2(회복 마나, magic2.c:35) = 18.
 */

const ROOM_ID = 300
const LEVEL = 7

const HEALER = 'heal-e2e-healer'
const HEALER_NAME = '무한도사'
const BLIND = 'heal-e2e-blind'
const BLIND_NAME = '무한맹인'

/** 회복 굴림 — 클래스 항 `rng(1,2)` 최댓값, 기본 `rng(1,6)` 최댓값. */
const VIGOR_CLASS_ROLL = 2
const VIGOR_BASE_ROLL = 6

const cookieOf = (id: string): string => `${id}-cookie`
const accountOf = (id: string): string => `${id}-account`

/** 인증 시드 1건 — 쿠키·계정 id는 캐릭터 id에서 파생한다. */
function account(id: string, name: string): HarnessAccount {
  return {
    cookie: cookieOf(id),
    accountId: accountOf(id),
    character: { characterId: id, name, class: CLERIC, race: 1, level: LEVEL },
  }
}

/** 방 300에 있는 CLERIC L7 캐릭터 문서. */
function seed(id: string, name: string, overrides: Partial<Character>): Character {
  return makeCharacter({
    _id: id,
    name,
    accountId: accountOf(id),
    currentRoom: ROOM_ID,
    class: CLERIC,
    level: LEVEL,
    ...overrides,
  })
}

const ACCOUNTS: readonly HarnessAccount[] = [
  account(HEALER, HEALER_NAME),
  account(BLIND, BLIND_NAME),
]

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_cast_support_live_world_e2e_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('실명 해제 end-to-end (실 소켓)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await mongo.db.collection('characters').deleteMany({})
    await repos.characters.insert(
      seed(HEALER, HEALER_NAME, { mpCurrent: 30, spells: knownSpells(SPELL_NO.SRMBLD) }),
    )
    await repos.characters.insert(
      seed(BLIND, BLIND_NAME, {
        hpCurrent: 30,
        mpCurrent: 20,
        spells: knownSpells(SPELL_NO.SVIGOR),
        statusEffects: { blind: { until: INDEFINITE_UNTIL } },
      }),
    )
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '60000'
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

  it('실명 B의 회복 거부 → A의 개안술 → 같은 소켓에서 B의 회복 성공', async () => {
    // 굴림 전제 — 개안술 spell_fail 통과(chance 75), 회복 뒤 HP 41이 상한(66)에 묻히지 않음.
    expect(spellFailChance(CLERIC, LEVEL, 0)).toBe(75)
    expect(resolveHpMax({ class: CLERIC, level: LEVEL })).toBe(66)
    const room = makeRoom({ roomId: ROOM_ID, name: '수련장' })
    const h = buildMongoSocketApp(repos, [room], ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    const url = await listen(h)

    // B를 먼저 들여보내 A 리더에 B 진입 프레임이 끼지 않게 한다(B 리더의 A 진입 프레임은 1단계가 건너뛴다).
    const blindClient = connect(url, cookieOf(BLIND))
    const blind = await enterWorld(blindClient, BLIND)
    expect(blind.entered).toMatchObject({ type: 'session:entered', characterId: BLIND })
    const healerClient = connect(url, cookieOf(HEALER))
    const healer = await enterWorld(healerClient, HEALER)
    expect(healer.entered).toMatchObject({ type: 'session:entered', characterId: HEALER })

    await expectBlindRejected(blindClient, blind)
    await expectRmBlind(healerClient, healer, blind)
    await expectVigorSelfCast(blindClient, blind)
  })
})

function sendCast(client: WebSocket, spell: string, target?: string): void {
  const extra = target === undefined ? {} : { target }
  client.send(JSON.stringify(castCommand(spell, extra)))
}

/** 1단계 — 실명 B의 회복은 게이트 ①에서 거부되고 굴림을 쓰지 않는다. */
async function expectBlindRejected(client: WebSocket, blind: EnteredSession): Promise<void> {
  combatRngScript.load([])
  sendCast(client, nameOf(SPELL_NO.SVIGOR))
  const rejected = await nextOfType(blind.reader, 'error')
  expect(rejected).toMatchObject({ code: 'rule_rejected', message: '아무것도 보이지 않습니다!' })
  expect(combatRngScript.consumed()).toEqual([])
}

/** 2단계 — A의 개안술: A는 magic:cast{restored} → stats, B는 stats → magic:received. */
async function expectRmBlind(
  client: WebSocket,
  healer: EnteredSession,
  blind: EnteredSession,
): Promise<void> {
  combatRngScript.load([CAST_OK])
  sendCast(client, nameOf(SPELL_NO.SRMBLD), BLIND_NAME)

  expect(await healer.reader.next()).toEqual({
    type: 'magic:cast',
    outcome: 'restored',
    spellName: nameOf(SPELL_NO.SRMBLD),
    target: { kind: 'player', name: BLIND_NAME },
    effect: { kind: 'cure', status: 'blind' },
  })
  // 30 − 12(개안술 마나, magic8.c:92).
  expect(await healer.reader.next()).toMatchObject({ type: 'character:stats', mpCurrent: 18 })
  expect(combatRngScript.consumed()).toEqual([[1, 100, CAST_OK]])

  // cure는 자원을 바꾸지 않는다 — B의 HP·MP는 시드 그대로.
  expect(await blind.reader.next()).toMatchObject({
    type: 'character:stats',
    hpCurrent: 30,
    mpCurrent: 20,
  })
  expect(await blind.reader.next()).toEqual({
    type: 'magic:received',
    actor: { characterId: HEALER, name: HEALER_NAME },
    spellName: nameOf(SPELL_NO.SRMBLD),
    effect: { kind: 'cure', status: 'blind' },
  })
}

/** 3단계 — 실명이 풀린 B가 같은 소켓으로 회복을 자기 시전해 magic:cast{heal N} → stats를 받는다. */
async function expectVigorSelfCast(client: WebSocket, blind: EnteredSession): Promise<void> {
  combatRngScript.load([VIGOR_CLASS_ROLL, VIGOR_BASE_ROLL])
  sendCast(client, nameOf(SPELL_NO.SVIGOR))

  expect(await blind.reader.next()).toEqual({
    type: 'magic:cast',
    outcome: 'restored',
    spellName: '회복',
    target: { kind: 'self' },
    effect: { kind: 'heal', amount: 11 },
  })
  expect(await blind.reader.next()).toMatchObject({
    type: 'character:stats',
    hpCurrent: 41, // min(66, 30 + 11)
    mpCurrent: 18, // 20 − 2(회복 마나, magic2.c:35)
  })
  expect(combatRngScript.consumed()).toEqual([
    [1, 2, VIGOR_CLASS_ROLL],
    [1, 6, VIGOR_BASE_ROLL],
  ])
}
