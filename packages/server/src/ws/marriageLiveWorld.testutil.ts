import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest'
import type { WebSocket } from 'ws'
import type { Character, ClientCommand, ServerEvent } from 'shared'
import { resetConfigForTests } from '../config/env.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { loadObjectTemplates } from '../items/objectTemplate.js'
import { createMailStore } from '../mail/mailStore.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import {
  buildMongoSocketApp,
  closeAndWaitForRelease,
  closeApps,
  connect,
  createMongoRepos,
  enterWorld,
  listen,
  type MongoRepos,
  type MongoSocketApp,
} from './mongoSocketHarness.testutil.js'
import { DEFAULT_TEST_ORIGIN, type MessageReader } from './wsTestClient.testutil.js'

/**
 * 결혼 실소켓 테스트 공용 — 실 소켓·실 Mongo 하네스에 우편 저장소(배우자 이름 조회)를 얹고, 실데이터 예식장에
 * 여러 사람을 들여보낸다(marriage-commands 스펙 §3.10).
 *
 * 명령 처리와 다른 사람에게 가는 송신은 서버에서 동기로 끝난다. 그래서 행위자가 echo 응답을 받은 뒤 다른 사람이 보낸
 * echo의 응답 앞에는 그 명령이 낸 프레임이 모두 와 있다(`followLiveWorld.testutil.ts` 선례). "받지 않았다"도 시간
 * 대기 없이 확정한다. 접속하지 않은 배우자를 조회하는 이혼만 결과가 늦게 오므로 `until`로 기다린다.
 */

/** 원본 예식장(RMARRI)과 결혼 전용 반지(OMARRI). */
const WEDDING_HALL = 3299
const WEDDING_RING = 559

/** 저장 반영을 기다리는 상한. */
const FLUSH_WAIT = { timeout: 5_000, interval: 10 }
const FRAME_TIMEOUT_MS = 5_000

/** 시드 한 사람. `key`는 결과 표의 열 이름이고 캐릭터 id의 끝이다. */
export interface MarriageSeed {
  readonly key: string
  readonly name: string
  readonly character: Partial<Character>
  readonly ring?: boolean
}

export const idOf = (person: MarriageSeed): string => `marriage-live-${person.key}`
export const ringIdOf = (person: MarriageSeed): string => `${idOf(person)}-ring`

/** 청혼·이혼 흐름이 내는 프레임만 남긴다. 거부 `error`도 남겨 뜻밖의 거부를 드러낸다. */
export function marriageFrames(frames: readonly ServerEvent[]): ServerEvent[] {
  return frames.filter(
    (e) =>
      e.type === 'marriage:result' ||
      e.type === 'marriage:notice' ||
      e.type === 'marriage:said' ||
      e.type === 'error' ||
      (e.type === 'chat:notice' && ['married', 'divorced'].includes(e.notice.kind)),
  )
}

function ringFor(person: MarriageSeed) {
  const template = loadObjectTemplates().get(WEDDING_RING)
  if (template === undefined) throw new Error(`실데이터 물건 ${WEDDING_RING}이 없다`)
  return makeObjectInstance({
    ...template,
    keys: [...template.keys],
    _id: ringIdOf(person),
    owner: { type: 'character', id: idOf(person) },
  })
}

interface Joined {
  readonly client: WebSocket
  readonly reader: MessageReader
}

/** 앱 한 벌과 그 위의 접속자들. */
export class MarriageWorld {
  private readonly joined = new Map<MarriageSeed, Joined>()

  constructor(
    readonly h: MongoSocketApp,
    private readonly url: string,
    /** 월드 시계를 옮긴다. 저장 시계 `h.clock`과는 다르다. */
    readonly advance: (seconds: number) => void,
  ) {}

  /** 새로 들어온다. 저장소에서 읽은 새 세션인지 확인한다. */
  async enter(person: MarriageSeed): Promise<void> {
    const client = connect(this.url, `${idOf(person)}-cookie`)
    const { reader, entered } = await enterWorld(client, idOf(person))
    expect(entered).toMatchObject({ type: 'session:entered', characterId: idOf(person) })
    this.joined.set(person, { client, reader })
  }

  /** 접속을 끝내고 라이브에서 빠질 때까지 기다린다. */
  async leave(person: MarriageSeed): Promise<void> {
    const { client } = this.of(person)
    this.joined.delete(person)
    await closeAndWaitForRelease(this.h, client, idOf(person), WEDDING_HALL)
  }

  send(person: MarriageSeed, command: ClientCommand): void {
    this.of(person).client.send(JSON.stringify(command))
  }

  /** `type` 프레임이 올 때까지 읽고, 그 프레임까지 온 것을 모두 돌려준다. */
  async until(person: MarriageSeed, type: ServerEvent['type']): Promise<ServerEvent[]> {
    const frames: ServerEvent[] = []
    for (;;) {
      const frame = await this.of(person).reader.next(FRAME_TIMEOUT_MS)
      frames.push(frame)
      if (frame.type === type) return frames
    }
  }

  /** echo 응답이 올 때까지 온 프레임. */
  async drain(person: MarriageSeed): Promise<ServerEvent[]> {
    this.send(person, { type: 'debug:echo', text: '표지' })
    return (await this.until(person, 'debug:echo:result')).slice(0, -1)
  }

  /** 접속자 모두의 남은 프레임을 `key`별로 모은다. `first`를 먼저 비운다. */
  async drainAll(first?: MarriageSeed): Promise<Record<string, ServerEvent[]>> {
    const rest = [...this.joined.keys()].filter((person) => person !== first)
    const frames: Record<string, ServerEvent[]> = {}
    for (const person of first === undefined ? rest : [first, ...rest]) {
      frames[person.key] = await this.drain(person)
    }
    return frames
  }

  /** 명령을 보내고 그 명령 때문에 접속자마다 받은 프레임을 모은다. */
  async act(actor: MarriageSeed, command: ClientCommand): Promise<Record<string, ServerEvent[]>> {
    this.send(actor, command)
    return this.drainAll(actor)
  }

  /** `act`에서 결혼 흐름의 프레임만 남긴다. */
  async marriageAct(
    actor: MarriageSeed,
    command: ClientCommand,
  ): Promise<Record<string, ServerEvent[]>> {
    const frames = await this.act(actor, command)
    return Object.fromEntries(Object.entries(frames).map(([key, e]) => [key, marriageFrames(e)]))
  }

  private of(person: MarriageSeed): Joined {
    const joined = this.joined.get(person)
    if (joined === undefined) throw new Error(`접속하지 않았다: ${person.name}`)
    return joined
  }
}

/** 테스트마다 빈 DB에서 시작한다. describe 안에서 부른다. */
export function useMarriageLiveWorld(dbName: string) {
  let mongo: MongoTestDb
  let repos: MongoRepos
  let apps: MongoSocketApp[]
  let savedEnv: NodeJS.ProcessEnv

  beforeAll(async () => {
    mongo = await createMongoTestDb(dbName)
    repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  }, 60_000)

  afterAll(async () => {
    await mongo.cleanup()
  })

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
    // 단계마다 모두가 echo를 보내므로 유량 제한에 걸리지 않게 넉넉히 둔다.
    process.env.WS_MSG_RATE_CAPACITY = '1000'
    process.env.WS_MSG_RATE_ACCOUNT_CAPACITY = '1000'
    resetConfigForTests()
    apps = []
  })

  afterEach(async () => {
    await closeApps(apps)
    process.env = savedEnv
    resetConfigForTests()
  })

  const docOf = (person: MarriageSeed) =>
    mongo.db.collection<Character>('characters').findOne({ _id: idOf(person) })

  return {
    docOf,
    ringOf: (person: MarriageSeed) => repos.objects.findById(ringIdOf(person)),
    softDelete: (person: MarriageSeed) => repos.characters.softDelete(idOf(person)),

    /** 모두를 예식장에 심고 앱을 띄운다. 접속은 하지 않는다. */
    async start(people: readonly MarriageSeed[]): Promise<MarriageWorld> {
      for (const person of people) {
        await repos.characters.insert(
          makeCharacter({
            _id: idOf(person),
            name: person.name,
            accountId: `${idOf(person)}-account`,
            currentRoom: WEDDING_HALL,
            ...person.character,
          }),
        )
        if (person.ring === true) await repos.objects.insert(ringFor(person))
      }
      const hall = loadWorldGraph().get(WEDDING_HALL)
      if (hall === undefined) throw new Error(`실데이터 방 ${WEDDING_HALL}이 없다`)
      const accounts = people.map((person) => ({
        cookie: `${idOf(person)}-cookie`,
        accountId: `${idOf(person)}-account`,
        character: { characterId: idOf(person), name: person.name, class: 4, race: 1, level: 7 },
      }))
      let worldSeconds = 0
      const h = buildMongoSocketApp(
        repos,
        [hall],
        accounts,
        { warn: vi.fn(), error: vi.fn() },
        {
          mailStore: createMailStore(repos.mails, repos.characters),
          now: () => worldSeconds,
        },
      )
      apps.push(h)
      return new MarriageWorld(h, await listen(h), (seconds) => {
        worldSeconds += seconds
      })
    },

    /** 주기 저장을 한 번 돌리고, 저장 문서의 배우자가 `spouseName`이 되고 보류가 빌 때까지 기다린다. */
    async flushSpouse(
      world: MarriageWorld,
      person: MarriageSeed,
      spouseName: string | null,
    ): Promise<void> {
      world.h.clock.tick()
      await vi.waitFor(async () => {
        expect((await docOf(person))?.spouseName).toBe(spouseName)
        expect(world.h.bundle.peekPending('characters', idOf(person))).toBeUndefined()
      }, FLUSH_WAIT)
    },
  }
}
