import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClientCommand, ServerEvent } from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeExitTo, makeRoom } from '../world/roomFixtures.testutil.js'
import {
  buildMongoSocketApp,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  type HarnessAccount,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'
import { DEFAULT_TEST_ORIGIN, type MessageReader } from './wsTestClient.testutil.js'

/**
 * 따르는 사람 이동 라이브 월드 통합 테스트(follow-group-commands 스펙 §3.6) — 실 소켓·실 Mongo 하네스 위에서
 * `group:follow` → `world:move` → 따르는 사람 연쇄를 프로덕션 조립(`buildApp`)으로 관통한다.
 *
 * 한 명령의 연쇄는 서버에서 동기로 끝난다. 그래서 대장의 `debug:echo` 응답을 받은 뒤 다른 사람이 echo를 보내면,
 * 그 사람의 echo 응답 앞에 연쇄가 낸 프레임이 모두 와 있다. 고정 대기 없이 "정확히 몇 건"을 볼 수 있다.
 */

const [START, NORTH, HIGH] = [300, 301, 302]
/** HIGH 방의 레벨 하한. 대장만 넘는다. */
const HIGH_LEVEL = 50

interface Person {
  readonly id: string
  readonly name: string
  readonly level: number
}

const PA: Person = { id: 'follow-live-a', name: '철수', level: HIGH_LEVEL }
const PB: Person = { id: 'follow-live-b', name: '영희', level: 7 }
const PC: Person = { id: 'follow-live-c', name: '민수', level: 7 }
const PEOPLE = [PA, PB, PC]

const ACCOUNTS: readonly HarnessAccount[] = PEOPLE.map(({ id, name, level }) => ({
  cookie: `${id}-cookie`,
  accountId: `${id}-account`,
  character: { characterId: id, name, class: 4, race: 1, level },
}))

const rooms = () => [
  makeRoom({
    roomId: START,
    name: '광장',
    exits: [makeExitTo('북', NORTH), makeExitTo('남', HIGH)],
  }),
  makeRoom({ roomId: NORTH, name: '북쪽 길' }),
  makeRoom({ roomId: HIGH, name: '고수의 방', lolevel: HIGH_LEVEL }),
]

/** 진입한 한 사람. */
interface Joined {
  readonly client: WebSocket
  readonly reader: MessageReader
}

function send(j: Joined, command: ClientCommand): void {
  j.client.send(JSON.stringify(command))
}

/** echo를 보내고 그 응답이 올 때까지 도착한 프레임을 모은다. 소켓이 계속 응답하는지도 확인한다. */
async function framesUntilEcho(j: Joined): Promise<ServerEvent[]> {
  send(j, { type: 'debug:echo', text: '표지' })
  const frames: ServerEvent[] = []
  for (;;) {
    const frame = await j.reader.next()
    if (frame.type === 'debug:echo:result') return frames
    frames.push(frame)
  }
}

const roomIdsOf = (frames: readonly ServerEvent[]) =>
  frames.flatMap((e) => (e.type === 'world:room' ? [e.roomId] : []))

/** `person`이 `roomId`에 도착했다는 presence의 자리. 없으면 -1. */
const arrivalIndex = (frames: readonly ServerEvent[], person: Person, roomId: number) =>
  frames.findIndex(
    (e) =>
      e.type === 'world:presence' &&
      e.roomId === roomId &&
      e.subject.characterId === person.id &&
      e.change.change === 'moved-in',
  )

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_follow_movement_live_world_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('따르는 사람 이동 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await mongo.db.collection('characters').deleteMany({})
    for (const { id, name, level } of PEOPLE) {
      await repos.characters.insert(
        makeCharacter({ _id: id, name, level, accountId: `${id}-account`, currentRoom: START }),
      )
    }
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
  })

  /** 앱을 띄우고 세 사람이 출발 방에 들어온 뒤 `[따르는 사람, 대장]` 순서대로 따라간다. */
  async function start(follows: ReadonlyArray<readonly [Person, Person]>) {
    const h = buildMongoSocketApp(repos, rooms(), ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    const url = await listen(h)
    const joined = new Map<Person, Joined>()
    for (const person of PEOPLE) {
      const client = connect(url, `${person.id}-cookie`)
      const { reader } = await enterWorld(client, person.id)
      joined.set(person, { client, reader })
    }
    const of = (person: Person): Joined => {
      const j = joined.get(person)
      if (j === undefined) throw new Error(`진입하지 않았다: ${person.name}`)
      return j
    }
    for (const [follower, leader] of follows) {
      send(of(follower), { type: 'group:follow', target: leader.name })
      expect(await framesUntilEcho(of(follower))).toContainEqual({
        type: 'group:followed',
        previousLeader: null,
        leader: leader.name,
      })
    }
    // 입장·따라 통지를 비운다.
    for (const person of PEOPLE) await framesUntilEcho(of(person))
    return {
      of,
      /** 대장 A가 움직이고, 세 사람이 그 연쇄로 받은 프레임을 A부터 모은다. */
      async lead(direction: string) {
        send(of(PA), { type: 'world:move', direction, id: 'm1' })
        const a = await framesUntilEcho(of(PA))
        return { a, b: await framesUntilEcho(of(PB)), c: await framesUntilEcho(of(PC)) }
      },
      roomsNow: () => PEOPLE.map(({ id }) => h.liveRegistry.get(id)?.character.currentRoom),
    }
  }

  it('사슬 — A를 따르는 B, B를 따르는 C가 모두 새 방에 오고 A가 새 방을 먼저 본다', async () => {
    const h = await start([
      [PB, PA],
      [PC, PB],
    ])

    const { a, b, c } = await h.lead('북')

    expect(h.roomsNow()).toEqual([NORTH, NORTH, NORTH])
    expect([a, b, c].map(roomIdsOf)).toEqual([[NORTH], [NORTH], [NORTH]])
    const own = a.findIndex((e) => e.type === 'world:room')
    expect(arrivalIndex(a, PB, NORTH)).toBeGreaterThan(own)
    expect(arrivalIndex(a, PC, NORTH)).toBeGreaterThan(arrivalIndex(a, PB, NORTH))
    // B도 자기 새 방을 본 뒤에 C의 도착을 본다.
    expect(arrivalIndex(b, PC, NORTH)).toBeGreaterThan(b.findIndex((e) => e.type === 'world:room'))
  })

  it('순환 — 세 사람이 돌아가며 따라도 각자 한 번만 도착하고 소켓이 계속 응답한다', async () => {
    const h = await start([
      [PA, PC],
      [PB, PA],
      [PC, PB],
    ])

    // 연쇄가 끝나지 않으면 `framesUntilEcho`가 echo 응답을 받지 못해 실패한다.
    const { a, b, c } = await h.lead('북')

    expect(h.roomsNow()).toEqual([NORTH, NORTH, NORTH])
    expect([a, b, c].map(roomIdsOf)).toEqual([[NORTH], [NORTH], [NORTH]])
  })

  it('따르는 사람만 레벨 제한에 걸리면 그 사람만 거부를 받고 관계는 남는다', async () => {
    const h = await start([[PB, PA]])

    const { a, b, c } = await h.lead('남')

    expect(h.roomsNow()).toEqual([HIGH, START, START])
    expect(roomIdsOf(a)).toEqual([HIGH])
    expect(b.filter((e) => e.type === 'error')).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: `레벨 ${HIGH_LEVEL} 이상이어야 그 곳으로 갈 수 있습니다`,
      },
    ])
    expect(roomIdsOf(b)).toEqual([])
    for (const frames of [a, c]) expect(frames.filter((e) => e.type === 'error')).toEqual([])

    send(h.of(PB), { type: 'group:list' })
    expect(await framesUntilEcho(h.of(PB))).toMatchObject([
      { type: 'group:members', leader: { name: PA.name }, members: [{ name: PB.name }] },
    ])
  })
})
