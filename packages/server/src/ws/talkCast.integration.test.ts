import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SPELL_CATALOG,
  type Character,
  type ServerEvent,
  type TalkEntry,
  type TalkObservedEvent,
  type TalkRepliedEvent,
} from 'shared'
import type { WebSocket } from 'ws'
import { grantPoison, INDEFINITE_UNTIL, isPoisonActive } from '../combat/statusEffects.js'
import { resetConfigForTests } from '../config/env.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { MDINVI, MTALKS } from '../world/hexFlags.js'
import { flagsHex, makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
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
import { spellBits } from './handlers/talkCast.testutil.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'

/**
 * 대화 주문 행동 실소켓 통합 테스트(monster-talk-cast 스펙 §3.11) — 실 소켓·실 Mongo 위에서 프로덕션 조립을
 * 관통한다. A가 말을 걸고 B가 지켜본다. 말뭉치만 합성으로 바꾸고 굴림은 실제 난수다 — 시전 몬스터가 class 0이라
 * 주문에 실패하지 않는다.
 */

const ROOM = 300
/** 부활 방(`DEFAULT_REVIVE_ROOM`). */
const REVIVE_ROOM = 1008
/** 뇌전 최대 피해보다 큰 체력. */
const FULL_HP = 100

vi.mock('../talk/talkCorpus.js', async (importOriginal) => {
  const cast = (key: string, spell: string): TalkEntry => ({
    key,
    response: `${key} 응답`,
    action: { kind: 'cast', spell },
  })
  const plain = (key: string, action: TalkEntry['action']): TalkEntry => ({
    key,
    response: `${key} 응답`,
    action,
  })
  return {
    ...(await importOriginal<typeof import('../talk/talkCorpus.js')>()),
    loadTalkCorpus: () =>
      new Map([
        ['아미타불-25', [cast('독치료', '해독'), cast('치료', '치료'), cast('은둔', '은둔법')]],
        ['검객-60', [cast('이놈', '뇌전'), plain('안녕', null)]],
        ['포졸-57', [plain('덤벼', { kind: 'attack' }), cast('치료', '회복')]],
      ]),
  }
})

interface Person {
  readonly id: string
  readonly name: string
  readonly cookie: string
  readonly accountId: string
}

function person(key: string, name: string): Person {
  const id = `talk-cast-${key}`
  return { id, name, cookie: `${id}-cookie`, accountId: `${id}-account` }
}

const PA = person('a', '철수')
const PB = person('b', '영희')

const ACCOUNTS: readonly HarnessAccount[] = [PA, PB].map((p) => ({
  cookie: p.cookie,
  accountId: p.accountId,
  character: { characterId: p.id, name: p.name, class: 4, race: 1, level: 7 },
}))

function rooms() {
  const everySpell = SPELL_CATALOG.map(({ koreanName }) => koreanName)
  return [
    makeRoom({
      roomId: ROOM,
      name: '치료소',
      creatures: [
        makeCreature('mon-monk', '아미타불', {
          level: 25,
          mpmax: 9999,
          mpcur: 9999,
          spells: spellBits(...everySpell),
          flags: flagsHex(MTALKS, MDINVI),
        }),
        makeCreature('mon-sword', '검객', {
          level: 60,
          mpmax: 100,
          mpcur: 100,
          spells: spellBits('뇌전'),
          flags: flagsHex(MTALKS),
        }),
        makeCreature('mon-guard', '포졸', {
          level: 57,
          mpmax: 100,
          mpcur: 100,
          spells: spellBits('회복'),
          flags: flagsHex(MTALKS),
        }),
      ],
    }),
    makeRoom({ roomId: REVIVE_ROOM, name: '부활의 방' }),
  ]
}

const said = (key: string) => ({ kind: 'said' as const, text: `${key} 응답` })

function replied(
  creatureName: string,
  key: string,
  action?: TalkRepliedEvent['action'],
): ServerEvent {
  const event = { type: 'talk:replied' as const, creatureName, reply: said(key) }
  return action === undefined ? event : { ...event, action }
}

function observed(
  creatureName: string,
  key: string,
  action?: TalkObservedEvent['action'],
): ServerEvent {
  const actor = { characterId: PA.id, name: PA.name }
  const event = {
    type: 'talk:observed' as const,
    actor,
    creatureName,
    keyword: key,
    reply: said(key),
  }
  return action === undefined ? event : { ...event, action }
}

let mongo: MongoTestDb
let repos: MongoRepos

beforeAll(async () => {
  mongo = await createMongoTestDb('muhan_talk_cast_test')
  repos = await createMongoRepos(mongo.db, makeTemplateIndex([]), { warn: vi.fn() })
}, 60_000)

afterAll(async () => {
  await mongo.cleanup()
})

describe('대화 주문 행동 → 본인·관찰자 이벤트·사망·저장 (실 소켓 · 실 Mongo)', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: MongoSocketApp[]

  beforeEach(async () => {
    await mongo.db.collection('characters').deleteMany({})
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

  /** A(주어진 문서 값)와 B를 저장하고 앱을 띄워 차례로 진입시킨다. */
  async function start(adjust: (character: Character) => Character = (character) => character) {
    const seed = ({ id: _id, name, accountId }: Person): Character =>
      makeCharacter({ _id, name, accountId, currentRoom: ROOM, hpCurrent: FULL_HP })
    await repos.characters.insert(adjust(seed(PA)))
    await repos.characters.insert(seed(PB))
    const h = buildMongoSocketApp(repos, rooms(), ACCOUNTS, { warn: vi.fn(), error: vi.fn() })
    apps.push(h)
    const url = await listen(h)
    const a = await join(url, PA)
    const b = await join(url, PB)
    // B의 입장 통지 둘(점유자 변화·접속 알림)을 A의 프레임에서 걷어 낸다.
    expect(await a.s.reader.next()).toMatchObject({ type: 'world:presence' })
    expect(await a.s.reader.next()).toMatchObject({ type: 'chat:notice' })
    const live = (): Character => {
      const entry = h.liveRegistry.get(PA.id)
      if (entry === undefined) throw new Error('A의 라이브 엔트리가 없다')
      return entry.character
    }
    const mpOf = (name: string): number | undefined =>
      h.worldGraph.get(ROOM)?.creatures.find((creature) => creature.name === name)?.mpcur
    return { h, a, b, live, mpOf }
  }

  async function join(url: string, p: Person): Promise<{ client: WebSocket; s: EnteredSession }> {
    const client = connect(url, p.cookie)
    const s = await enterWorld(client, p.id)
    expect(s.entered).toMatchObject({ type: 'session:entered', characterId: p.id })
    return { client, s }
  }

  function ask(j: { client: WebSocket }, target: string, keyword: string): void {
    j.client.send(JSON.stringify({ type: 'talk:ask', target, keyword }))
  }

  /** 프레임을 `count`개 읽는다 — 순서가 단언 대상이라 건너뛰지 않는다. */
  async function take(j: { s: EnteredSession }, count: number): Promise<ServerEvent[]> {
    const frames: ServerEvent[] = []
    while (frames.length < count) frames.push(await j.s.reader.next())
    return frames
  }

  it('① 해독은 중독을 풀고 stats를 응답보다 먼저 보낸다', async () => {
    const t = await start((character) => grantPoison(character, INDEFINITE_UNTIL, 10))
    expect(isPoisonActive(t.live(), 0)).toBe(true)

    ask(t.a, '아미타불', '독치료')
    const effect = { kind: 'cure' as const, status: 'poison' as const }
    const [stats, reply] = await take(t.a, 2)
    expect(stats).toMatchObject({ type: 'character:stats' })
    expect(reply).toEqual(
      replied('아미타불', '독치료', {
        kind: 'cast',
        spellName: '해독',
        result: { kind: 'support', effect },
      }),
    )
    expect(await take(t.b, 1)).toEqual([
      observed('아미타불', '독치료', {
        kind: 'cast',
        spellName: '해독',
        result: { kind: 'support' },
      }),
    ])
    expect(isPoisonActive(t.live(), 0)).toBe(false)
  })

  it('② 직업 게이트에 막힌 치료는 A에게만 사과한다', async () => {
    const t = await start()
    ask(t.a, '아미타불', '치료')

    expect(await take(t.a, 1)).toEqual([replied('아미타불', '치료', { kind: 'castApology' })])
    expect(await take(t.b, 1)).toEqual([observed('아미타불', '치료')])
    expect(t.mpOf('아미타불')).toBe(9999)
  })

  it('③ 뇌전은 응답 뒤에 줄어든 체력을 보내고 B에게는 수치를 보이지 않는다', async () => {
    const t = await start()
    ask(t.a, '검객', '이놈')

    const [reply, stats] = await take(t.a, 2)
    const hp = t.live().hpCurrent
    expect(hp).toBeLessThan(FULL_HP)
    expect(reply).toEqual(
      replied('검객', '이놈', {
        kind: 'cast',
        spellName: '뇌전',
        result: { kind: 'offensive', damage: FULL_HP - hp, died: false },
      }),
    )
    expect(stats).toMatchObject({ type: 'character:stats', hpCurrent: hp })
    expect(await take(t.b, 1)).toEqual([
      observed('검객', '이놈', {
        kind: 'cast',
        spellName: '뇌전',
        result: { kind: 'offensive', died: false },
      }),
    ])
  })

  it('④ 은둔법 대화는 B도 본 뒤에 A가 사라지고, 투명해진 A에게 검객은 사과한다', async () => {
    const t = await start()
    const action = {
      kind: 'cast' as const,
      spellName: '은둔법',
      result: { kind: 'buff' as const, effect: 'invisibility' as const },
    }
    ask(t.a, '아미타불', '은둔')
    expect(await take(t.a, 1)).toEqual([replied('아미타불', '은둔', action)])
    const [seen, presence] = await take(t.b, 2)
    expect(seen).toEqual(observed('아미타불', '은둔', action))
    expect(presence).toMatchObject({ type: 'world:presence', change: { change: 'concealed' } })

    ask(t.a, '검객', '이놈')
    expect(await take(t.a, 1)).toEqual([replied('검객', '이놈', { kind: 'castApology' })])
    expect(t.mpOf('검객')).toBe(100)
    // 이미 투명한 A의 대화는 B에게 가지 않는다 — B의 다음 프레임은 자기 대화의 응답이다.
    ask(t.b, '검객', '안녕')
    expect(await take(t.b, 1)).toEqual([replied('검객', '안녕')])
  })

  it('⑤ 적대하는 포졸은 회복을 거부한다', async () => {
    const t = await start()
    ask(t.a, '포졸', '덤벼')
    ask(t.a, '포졸', '치료')

    const attack = { kind: 'attack' } as const
    expect(await take(t.a, 3)).toEqual([
      replied('포졸', '덤벼', attack),
      { type: 'combat:state', fighting: true, opponentIds: ['mon-guard'] },
      replied('포졸', '치료', { kind: 'castRefused' }),
    ])
    expect(await take(t.b, 2)).toEqual([observed('포졸', '덤벼', attack), observed('포졸', '치료')])
    expect(t.mpOf('포졸')).toBe(100)
  })

  it('⑥⑦ 뇌전에 죽으면 응답 → 사망 공지 → 부활 순서이고 부활한 체력이 저장된다', async () => {
    const t = await start((character) => ({ ...character, hpCurrent: 1 }))
    ask(t.a, '검객', '이놈')

    const mine = await take(t.a, 5)
    const types = mine.map(({ type }) => type)
    expect(types.indexOf('talk:replied')).toBeLessThan(types.indexOf('chat:notice'))
    expect(types).toEqual([
      'talk:replied',
      'chat:notice',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    const notice = {
      type: 'chat:notice',
      notice: { kind: 'died', name: PA.name, killer: { kind: 'creature', name: '검객' } },
    }
    expect(mine[0]).toMatchObject({ action: { result: { kind: 'offensive', died: true } } })
    expect(mine[1]).toEqual(notice)
    expect(mine[2]).toMatchObject({ name: '부활의 방' })

    const [seen, died] = await take(t.b, 2)
    expect(seen).toEqual(
      observed('검객', '이놈', {
        kind: 'cast',
        spellName: '뇌전',
        result: { kind: 'offensive', died: true },
      }),
    )
    expect(died).toEqual(notice)

    const revived = t.live()
    expect(revived).toMatchObject({ currentRoom: REVIVE_ROOM })
    expect(revived.hpCurrent).toBeGreaterThan(1)
    await closeAndWaitForRelease(t.h, t.a.client, PA.id, REVIVE_ROOM)
    await closeAndWaitForRelease(t.h, t.b.client, PB.id, ROOM)
    await t.h.saveEngine.shutdown()
    const stored = await mongo.db.collection<Character>('characters').findOne({ _id: PA.id })
    expect(stored).toMatchObject({ hpCurrent: revived.hpCurrent, currentRoom: REVIVE_ROOM })
  })
})
