import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { MARRIAGE_TEXT, type Character, type ClientCommand } from 'shared'
import { resolvePropertySeed } from '../../bank/bankGoldCoordinator.testutil.js'
import { FEMALE, MALE } from '../../items/flags.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { settle } from './mail.testutil.js'
import { secondsForAge, setupMarriage } from './marriage.testutil.js'
import { createDivorceHandler } from './marriageDivorce.js'
import { createMarryHandler } from './marriageMarry.js'
import { createMarriageSayHandler } from './marriageSay.js'

/**
 * 결혼 관계의 순서 성질(marriage-commands 스펙 §3.10) — 3~6명이 결혼·이혼·사랑말·접속 종료·재접속을 아무
 * 순서로 해도 매 단계 뒤 다섯 불변식이 지켜진다. 실제 핸들러·원장·레지스트리를 쓴다.
 *
 * 완전 무작위로는 성혼에 거의 닿지 않으므로, 지금 가능한 청혼·수락·이혼 신청·이혼 수락을 골라 하는 명령을 함께
 * 섞는다. 모델은 그 선택에 쓰는 직전 단계의 관계 사본이다.
 */

type Pair = readonly [from: string, to: string]

/** 한 단계 뒤의 관계 — 접속하지 않은 사람은 저장 문서로 본다. */
interface Relations {
  people: readonly Character[]
  online: ReadonlySet<string>
  /** 청혼 대기 [청혼자, 상대]. */
  proposals: readonly Pair[]
  divorceRequests: ReadonlySet<string>
}

/** 한 실행에서 각 결과에 닿은 횟수. */
type Reached = Record<string, number>

function createWorld(males: readonly boolean[], reached: Reached) {
  const saved = new Map(
    males.map((male, i) => {
      const character = makeCharacter({
        _id: `p${String(i)}`,
        name: `사람${String(i)}`,
        gender: male ? MALE : FEMALE,
        currentRoom: 1,
        playedSeconds: secondsForAge(30),
      })
      return [character._id, character] as const
    }),
  )
  const h = setupMarriage({ groom: null, bride: null, others: [...saved.values()] })
  // 저장은 마킹된 문서로만 한다 — 마킹을 빠뜨리면 재접속이 옛 관계를 되살려 대칭이 깨진다.
  h.markCharacterDirty.mockImplementation((id, character) => {
    saved.set(id, character)
  })
  // 모두 존재하는 캐릭터다. 답은 `finishLookups`까지 미뤄 조회 중에 다른 명령이 끼어들게 한다.
  let waiting: Array<() => void> = []
  h.findActiveByName.mockImplementation(
    (name) =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve({ _id: name, name })
        })
      }),
  )
  const count = (key: string): void => {
    reached[key] = (reached[key] ?? 0) + 1
  }
  const tally = (events: readonly unknown[]): void => {
    for (const event of events as ReturnType<typeof h.fire>) {
      if (event.type === 'marriage:result') count(event.result.kind)
      if (event.type === 'marriage:said') count(event.direction)
      if (event.type === 'error') {
        expect(event.code).toBe('rule_rejected')
        if (event.message === MARRIAGE_TEXT.spouseOffline) count('spouseOffline')
      }
    }
  }

  return {
    send(who: string, command: ClientCommand): void {
      const create = {
        'marriage:marry': createMarryHandler,
        'marriage:divorce': createDivorceHandler,
        'marriage:say': createMarriageSayHandler,
      }[command.type as 'marriage:marry' | 'marriage:divorce' | 'marriage:say']
      const before = h.sent.length
      const spouseName = h.liveRegistry.get(who)?.character.spouseName
      tally(h.fire(create, who, command))
      // 사랑말은 배우자에게만 간다.
      for (const { to, event } of h.sent.slice(before)) {
        if (event.type === 'marriage:said') expect(saved.get(to)?.name).toBe(spouseName)
      }
    },
    toggle(who: string): void {
      const character = saved.get(who)
      if (h.liveRegistry.has(who)) h.liveRegistry.remove(who)
      else if (character !== undefined) h.liveRegistry.register({ character, inventory: [] })
    },
    async finishLookups(): Promise<void> {
      while (waiting.length > 0) {
        const answers = waiting
        const before = h.sent.length
        const settledBefore = reached['divorceRequested'] ?? 0
        waiting = []
        for (const answer of answers) answer()
        await settle()
        // 접속하지 않은 사람에게 보낸 것은 실제 송신기가 버린다.
        tally(
          h.sent
            .slice(before)
            .filter(({ to }) => h.liveRegistry.has(to))
            .map(({ event }) => event)
            .filter((event) => event.type === 'marriage:result' || event.type === 'error'),
        )
        if ((reached['divorceRequested'] ?? 0) > settledBefore) count('requestedAfterLookup')
      }
    },
    relations(): Relations {
      const people = [...saved.values()].map((c) => h.liveRegistry.get(c._id)?.character ?? c)
      return {
        people,
        online: new Set(h.liveRegistry.list().map(({ character }) => character._id)),
        proposals: people.flatMap(({ _id }): Pair[] => {
          const to = h.ledger.proposalOf(_id)
          return to === undefined ? [] : [[_id, to]]
        }),
        divorceRequests: new Set(
          people.map(({ _id }) => _id).filter((id) => h.ledger.hasDivorceRequest(id)),
        ),
      }
    },
    errors: () => h.logError.mock.calls,
  }
}

type World = ReturnType<typeof createWorld>

const spouseOf = (relations: Relations, person: Character): Character | undefined =>
  relations.people.find(({ name }) => name === person.spouseName)

/** 매 단계의 다섯 불변식. */
function checkInvariants(relations: Relations): void {
  const { people, proposals, divorceRequests } = relations
  const partnersOf = new Map<string, string[]>()
  for (const person of people) {
    const { name, spouseName } = person
    if (typeof spouseName !== 'string') continue
    expect(spouseOf(relations, person)?.spouseName, `${name}의 결혼이 대칭이다`).toBe(name)
    expect(spouseName, `${name}은 자신의 배우자가 아니다`).not.toBe(name)
    partnersOf.set(spouseName, [...(partnersOf.get(spouseName) ?? []), name])
  }
  for (const [name, partners] of partnersOf) {
    expect(partners, `${name}은 한 사람의 배우자다`).toHaveLength(1)
  }
  const married = new Set(
    people.filter((p) => typeof p.spouseName === 'string').map(({ _id }) => _id),
  )
  for (const [from] of proposals) expect(married.has(from), `${from} 청혼은 미혼`).toBe(false)
  for (const id of divorceRequests) expect(married.has(id), `${id} 이혼 신청은 기혼`).toBe(true)
}

/** 지금 가능한 선택지 가운데 하나를 골라 하는 명령. 선택지가 없으면 건너뛴다. */
class Step<T> implements fc.AsyncCommand<Relations, World> {
  constructor(
    private readonly label: string,
    private readonly pick: number,
    private readonly choices: (model: Readonly<Relations>) => readonly T[],
    private readonly act: (world: World, choice: T) => void | Promise<void>,
  ) {}

  check(model: Readonly<Relations>): boolean {
    return this.choices(model).length > 0
  }

  async run(model: Relations, world: World): Promise<void> {
    const choices = this.choices(model)
    const choice = choices[this.pick % choices.length]
    if (choice !== undefined) await this.act(world, choice)
    expect(world.errors()).toEqual([])
    const after = world.relations()
    checkInvariants(after)
    Object.assign(model, after)
  }

  toString(): string {
    return `${this.label}(${String(this.pick)})`
  }
}

const onlinePeople = (m: Readonly<Relations>) => m.people.filter(({ _id }) => m.online.has(_id))
const pairs = (from: readonly Character[], to: readonly Character[]) =>
  from.flatMap((a) => to.map((b) => [a, b] as const))
const marry = (world: World, [who, target]: readonly [Character, Character]): void => {
  world.send(who._id, { type: 'marriage:marry', target: target.name })
}
const divorce = (world: World, who: Character): void => {
  world.send(who._id, { type: 'marriage:divorce' })
}

const step = <T>(
  label: string,
  choices: (model: Readonly<Relations>) => readonly T[],
  act: (world: World, choice: T) => void | Promise<void>,
) => fc.nat({ max: 999 }).map((pick) => new Step(label, pick, choices, act))

/** 아무나 고르는 명령 — 자기 자신·동성·미접속·기혼 상대도 나온다. */
const anyMarry = step('아무나 결혼', (m) => pairs(onlinePeople(m), m.people), marry)
const anyDivorce = step('아무나 이혼', onlinePeople, divorce)
const say = step('사랑말', onlinePeople, (world, who) => {
  world.send(who._id, { type: 'marriage:say', text: '안녕' })
})
const toggle = step(
  '접속 전환',
  (m) => m.people,
  (world, who) => {
    world.toggle(who._id)
  },
)
const finishLookups = step(
  '조회 완료',
  () => [null],
  (world) => world.finishLookups(),
)
const propose = step(
  '청혼',
  (m) => {
    const busy = new Set(m.proposals.map(([from]) => from))
    const free = onlinePeople(m).filter((p) => !busy.has(p._id) && spouseOf(m, p) === undefined)
    return pairs(free, free).filter(([a, b]) => a.gender !== b.gender)
  },
  marry,
)
const accept = step(
  '수락',
  (m) => {
    const online = onlinePeople(m)
    return pairs(online, online).filter(([a, b]) =>
      m.proposals.some(([from, to]) => from === b._id && to === a._id),
    )
  },
  marry,
)
const requestDivorce = step(
  '이혼 신청',
  (m) =>
    onlinePeople(m).filter((p) => spouseOf(m, p) !== undefined && !m.divorceRequests.has(p._id)),
  divorce,
)
const acceptDivorce = step(
  '이혼 수락',
  (m) =>
    onlinePeople(m).filter((p) => {
      const spouse = spouseOf(m, p)
      return spouse !== undefined && m.divorceRequests.has(spouse._id)
    }),
  divorce,
)

/** 이름을 조회하는 사이 배우자가 돌아온다 — 답이 와도 처음부터 다시 판정해야 한다. */
const spouseReturns = step(
  '조회 중 배우자 접속',
  (m) =>
    onlinePeople(m).filter((p) => spouseOf(m, p) !== undefined && !m.divorceRequests.has(p._id)),
  (world, who) => {
    const spouse = world.relations().people.find(({ name }) => name === who.spouseName)
    if (spouse === undefined) return undefined
    if (world.relations().online.has(spouse._id)) world.toggle(spouse._id)
    divorce(world, who)
    world.toggle(spouse._id)
    return world.finishLookups()
  },
)

const STEPS = [
  anyMarry,
  anyDivorce,
  say,
  toggle,
  finishLookups,
  propose,
  accept,
  requestDivorce,
  acceptDivorce,
  spouseReturns,
]

// 남녀가 적어도 한 명씩 있고 나머지 1~4명은 아무 성별이다.
const malesArb = fc
  .array(fc.boolean(), { minLength: 1, maxLength: 4 })
  .map((rest) => [true, false, ...rest])

describe('결혼 관계 — 명령 순서 성질', () => {
  it('어떤 순서에서도 다섯 불변식을 지키고 성혼·이혼 신청·이혼 성립에 닿는다', async () => {
    const seed = resolvePropertySeed()
    const reached: Reached = {}
    await fc.assert(
      fc.asyncProperty(
        malesArb,
        fc.commands<Relations, World, false>(STEPS, { maxCommands: 40, size: 'max' }),
        async (males, commands) => {
          const world = createWorld(males, reached)
          await fc.asyncModelRun(() => ({ model: world.relations(), real: world }), commands)
          await world.finishLookups()
          checkInvariants(world.relations())
        },
      ),
      { numRuns: 200, seed },
    )

    // 비-vacuity — 각 상태에 실제로 닿았다. `FC_SEED`로 재현한다.
    for (const kind of [
      'accepted',
      'divorceRequested',
      'divorced',
      'sent',
      'spouseOffline',
      'requestedAfterLookup',
    ]) {
      expect(reached[kind] ?? 0, `${kind} seed=${String(seed)}`).toBeGreaterThanOrEqual(1)
    }
  })
})
