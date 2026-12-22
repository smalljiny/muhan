import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import {
  STAT_UPGRADE_TEXT,
  type Character,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { CARETAKER, INVINCIBLE } from '../combat/constants.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'
import {
  buildMongoSocketApp,
  closeAndWaitForRelease,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  type EnteredSession,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'

/**
 * 향상 라이브 월드 통합 테스트(stat-upgrade-purchase 스펙 §3.10 "실소켓 통합", #346) — 실 소켓·실 Mongo
 * 하네스 위에서 프로덕션 조립 경로로 `progress:statUpgrade`를 보낸다.
 *
 * 굴림은 주입하지 않는다(부팅 조립의 `defaultCombatRng`). 굴림에 의존하지 않는 불변식으로만 단언하고, 굴림
 * 값별 결과는 `progression/statUpgrade.test.ts`가 맡는다.
 */

const ROOM = 1001
const STATS: Character['stats'] = [20, 21, 22, 23, 24]

interface Person {
  readonly id: string
  readonly name: string
  readonly cookie: string
  readonly accountId: string
  readonly characterClass: number
}

function person(key: string, name: string, characterClass: number): Person {
  const id = `stat-upgrade-live-${key}`
  return { id, name, cookie: `${id}-cookie`, accountId: `${id}-account`, characterClass }
}

const PA = person('a', '철수', CARETAKER)
const PB = person('b', '민수', INVINCIBLE)
const PEOPLE: readonly Person[] = [PA, PB]

const ACCOUNTS: readonly HarnessAccount[] = PEOPLE.map((p) => ({
  cookie: p.cookie,
  accountId: p.accountId,
  character: { characterId: p.id, name: p.name, class: p.characterClass, race: 1, level: 127 },
}))

const NOTICE = { type: 'chat:notice', notice: { kind: 'statUpgrade', name: PA.name } }

/** 실데이터 방을 새로 읽는다(occupants가 앱 사이에 섞이지 않게). */
function realRoom(): RoomNode {
  const room = loadWorldGraph().get(ROOM)
  if (room === undefined) throw new Error(`실데이터 방 ${ROOM}이 없다`)
  return room
}

interface Joined {
  readonly client: WebSocket
  readonly s: EnteredSession
}

function send(client: WebSocket, command: ClientCommand): void {
  client.send(JSON.stringify(command))
}

/** 지금까지 온 프레임을 모은다 — 확인 명령의 응답이 올 때까지 읽는다. */
async function drain(j: Joined, marker: string): Promise<ServerEvent[]> {
  send(j.client, { type: 'debug:echo', text: marker, id: marker })
  const frames: ServerEvent[] = []
  for (;;) {
    const frame = await j.s.reader.next()
    if (frame.type === 'debug:echo:result' && frame.correlationId === marker) return frames
    frames.push(frame)
  }
}

function statsOf(
  event: ServerEvent | undefined,
): Extract<ServerEvent, { type: 'character:stats' }> {
  if (event?.type !== 'character:stats') throw new Error(`character:stats가 아니다: ${event?.type}`)
  return event
}

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_stat_upgrade_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('향상 → 본인 응답·전 서버 공지·저장·재접속 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await Promise.all([
      mongo.db.collection('characters').deleteMany({}),
      mongo.db.collection('objects').deleteMany({}),
    ])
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
    vi.clearAllMocks()
  })

  async function startApp(): Promise<{ h: MongoSocketApp; url: string }> {
    const h = buildMongoSocketApp(repos, [realRoom()], ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    return { h, url: await listen(h) }
  }

  async function join(url: string, p: Person): Promise<Joined> {
    const client = connect(url, p.cookie)
    const s = await enterWorld(client, p.id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: p.id })
    return { client, s }
  }

  it('① 힘 → ② 체력 → ③ 저장·재접속 → ④ 무적 거부', async () => {
    for (const p of PEOPLE) {
      await repos.characters.insert(
        makeCharacter({
          _id: p.id,
          name: p.name,
          accountId: p.accountId,
          class: p.characterClass,
          level: 127,
          currentRoom: ROOM,
          stats: STATS,
          experience: 103_000_000,
          gold: 10_000_000,
        }),
      )
    }
    const first = await startApp()
    const a = await join(first.url, PA)
    const b = await join(first.url, PB)
    // 입장 통지를 비운다 — 뒤의 프레임은 모두 향상이 만든 것이다.
    await drain(a, 'a0')
    await drain(b, 'b0')

    // ① 힘 — 경험치 −2백만·금화 −1백만, 최대 체력 +4 또는 최대 도력 +3
    send(a.client, { type: 'progress:statUpgrade', target: 'strength', id: 'su1' })
    const strengthFrames = await drain(a, 'a1')
    expect(strengthFrames).toHaveLength(3)
    expect(strengthFrames.slice(0, 2)).toEqual([NOTICE, { type: 'progress:statUpgraded' }])
    const afterStrength = statsOf(strengthFrames[2])
    expect(afterStrength).toMatchObject({
      stats: [21, 21, 22, 23, 24],
      experience: 101_000_000,
      gold: 9_000_000,
    })
    expect([
      [804, 600],
      [800, 603],
    ]).toContainEqual([afterStrength.hpMax, afterStrength.mpMax])
    expect(await drain(b, 'b1')).toEqual([NOTICE])

    // ② 체력 — 남은 1억 초과분 1백만(units 1)을 모두 쓴다. 증가량은 [3·1−1, 6·1−1]
    send(a.client, { type: 'progress:statUpgrade', target: 'hp', id: 'su2' })
    const hpFrames = await drain(a, 'a2')
    expect(hpFrames).toHaveLength(3)
    expect(hpFrames.slice(0, 2)).toEqual([NOTICE, { type: 'progress:statUpgraded' }])
    const afterHp = statsOf(hpFrames[2])
    expect(afterHp).toMatchObject({ experience: 100_000_000, gold: 8_000_000 })
    expect(afterHp.hpMax).toBeGreaterThan(800)
    expect(afterHp.hpMax - afterStrength.hpMax).toBeGreaterThanOrEqual(2)
    expect(afterHp.hpMax - afterStrength.hpMax).toBeLessThanOrEqual(5)
    expect(afterHp.hpCurrent).toBe(afterHp.hpMax)
    expect(afterHp.mpMax).toBe(afterStrength.mpMax)
    expect(await drain(b, 'b2')).toEqual([NOTICE])

    // ③ 연결 종료 → 저장 문서 → 새 앱에서 재접속
    await Promise.all([
      closeAndWaitForRelease(first.h, a.client, PA.id, ROOM),
      closeAndWaitForRelease(first.h, b.client, PB.id, ROOM),
    ])
    await first.h.saveEngine.shutdown()
    const saved = await mongo.db.collection<Character>('characters').findOne({ _id: PA.id })
    expect(saved).toMatchObject({
      hpMaxBonus: afterHp.hpMax - 800,
      stats: [21, 21, 22, 23, 24],
      experience: 100_000_000,
      gold: 8_000_000,
    })
    expect(saved?.mpMaxBonus ?? 0).toBe(afterHp.mpMax - 600)

    const second = await startApp()
    const reA = await join(second.url, PA)
    expect(statsOf(reA.s.stats)).toMatchObject({
      hpMax: 800 + (saved?.hpMaxBonus ?? 0),
      mpMax: afterHp.mpMax,
      stats: [21, 21, 22, 23, 24],
    })

    // ④ 무적 — 인자가 없어도 직업 판정이 먼저다
    const reB = await join(second.url, PB)
    await drain(reB, 'b3')
    send(reB.client, { type: 'progress:statUpgrade', id: 'su4' })
    expect(await drain(reB, 'b4')).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: STAT_UPGRADE_TEXT.notCaretaker,
        correlationId: 'su4',
      },
    ])
  })
})
