import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'
import type { ClientCommand, RoomNode, ServerEvent } from 'shared'
import type { WebSocket } from 'ws'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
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
import { waitFor, type MessageReader } from './wsTestClient.testutil.js'

/**
 * 추종·그룹 실소켓 테스트 공용 — 실 소켓·실 Mongo 하네스에 여러 사람을 들여보내고 `debug:echo`를 표지로 프레임을 모은다.
 *
 * 명령 처리와 그 송신은 서버에서 동기로 끝난다. 그래서 행위자가 응답을 받은 뒤 다른 사람이 보낸 echo의 응답
 * 앞에는 그 명령이 낸 프레임이 모두 와 있다. "받지 않았다"나 "정확히 몇 건"도 고정 대기 없이 확정한다.
 */

export interface Person {
  readonly id: string
  readonly name: string
  readonly level: number
}

/** 진입한 한 사람. */
export interface Joined {
  readonly client: WebSocket
  readonly reader: MessageReader
}

export function send(j: Joined, command: ClientCommand): void {
  j.client.send(JSON.stringify(command))
}

/** echo를 보내고 그 응답이 올 때까지 도착한 프레임을 모은다. 소켓이 계속 응답하는지도 확인한다. */
export async function framesUntilEcho(j: Joined): Promise<ServerEvent[]> {
  send(j, { type: 'debug:echo', text: '표지' })
  const frames: ServerEvent[] = []
  for (;;) {
    const frame = await j.reader.next()
    if (frame.type === 'debug:echo:result') return frames
    frames.push(frame)
  }
}

export const roomIdsOf = (frames: readonly ServerEvent[]) =>
  frames.flatMap((e) => (e.type === 'world:room' ? [e.roomId] : []))

/** `person`이 `roomId`에 도착했다는 presence의 자리. 없으면 -1. */
export const arrivalIndex = (frames: readonly ServerEvent[], person: Person, roomId: number) =>
  frames.findIndex(
    (e) =>
      e.type === 'world:presence' &&
      e.roomId === roomId &&
      e.subject.characterId === person.id &&
      e.change.change === 'moved-in',
  )

/** 테스트마다 `people`을 출발 방에 새로 심는다. describe 안에서 부른다. */
export function useFollowLiveWorld(dbName: string, people: readonly Person[], startRoom: number) {
  let mongo: MongoTestDb
  let repos: MongoRepos
  let apps: MongoSocketApp[]

  beforeAll(async () => {
    mongo = await createMongoTestDb(dbName)
    repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
  }, 60_000)

  afterAll(async () => {
    await mongo.cleanup()
  })

  // afterEach는 등록의 역순이라, 먼저 부른 환경 복원이 앱을 닫은 뒤에 돈다.
  useLiveWorldTestEnv()

  beforeEach(async () => {
    apps = []
    await mongo.db.collection('characters').deleteMany({})
    for (const { id, name, level } of people) {
      await repos.characters.insert(
        makeCharacter({ _id: id, name, level, accountId: `${id}-account`, currentRoom: startRoom }),
      )
    }
  })

  afterEach(async () => {
    await closeApps(apps)
  })

  /** 앱을 띄우고 모두 들여보낸 뒤 입장 통지를 비운다. */
  return async function enterAll(rooms: readonly RoomNode[]) {
    const accounts = people.map(({ id, name, level }) => ({
      cookie: `${id}-cookie`,
      accountId: `${id}-account`,
      character: { characterId: id, name, class: 4, race: 1, level },
    }))
    const app = buildMongoSocketApp(repos, [...rooms], accounts, { warn: vi.fn(), error: vi.fn() })
    apps.push(app)
    const url = await listen(app)
    const joined = new Map<Person, Joined>()
    /** 새 소켓으로 들어와 그 사람의 연결로 삼고, 첫 진입 프레임의 종류를 돌려준다. */
    const enter = async (person: Person): Promise<ServerEvent['type']> => {
      const client = connect(url, `${person.id}-cookie`)
      const { reader, entered } = await enterWorld(client, person.id)
      joined.set(person, { client, reader })
      return entered.type
    }
    for (const person of people) await enter(person)
    for (const j of joined.values()) await framesUntilEcho(j)
    return {
      of: (person: Person): Joined => {
        const j = joined.get(person)
        if (j === undefined) throw new Error(`진입하지 않았다: ${person.name}`)
        return j
      },
      /** 소켓을 끊고 서버가 재접속 유예에 들 때까지 기다린다. */
      drop: async (person: Person): Promise<void> => {
        joined.get(person)?.client.terminate()
        await waitFor(() => app.app.wsSessionRegistry.get(person.id)?.link === 'link-dead')
      },
      /** 유예 안에 새 소켓으로 다시 들어온다. */
      rejoin: enter,
      /** 지금 있는 방, `people` 순서대로. */
      roomsNow: () => people.map(({ id }) => app.liveRegistry.get(id)?.character.currentRoom),
    }
  }
}
