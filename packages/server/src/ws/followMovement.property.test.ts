import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'
import { withFollowers } from './followMovement.js'
import { arrivedEvent, AWAY, connectionOf, HERE, setupFollow } from './handlers/follow.testutil.js'
import type { CommandHandler } from './commandHandler.js'
import { makeErrorEvent } from './serverEvent.js'

/**
 * 이동 연쇄 성질(follow-group-commands 스펙 §3.12) — 임의 추종 그래프(순환 포함) × 임의 통과·거부·위치·연결.
 * 가짜 안쪽 핸들러는 통과면 라이브 `currentRoom`을 바꾸고 `world:room`을, 아니면 거부를 낸다. p0이 명령을 친다.
 */

interface Walker {
  readonly passes: boolean
  readonly present: boolean
  readonly connected: boolean
}

interface Scenario {
  readonly walkers: readonly Walker[]
  /** `[따르는 사람, 대장]` 번호, 맺는 순서대로. */
  readonly follows: ReadonlyArray<readonly [number, number]>
}

const LEADER = 'p0'
const idOf = (index: number) => `p${index}`

// 통과를 자주 뽑아야 연쇄가 길어진다.
const mostly = fc.oneof({ weight: 4, arbitrary: fc.constant(true) }, fc.boolean())
const walkerArb = fc.record({ passes: mostly, present: mostly, connected: mostly })

const scenarioArb: fc.Arbitrary<Scenario> = fc.integer({ min: 3, max: 7 }).chain((size) => {
  const index = fc.integer({ min: 0, max: size - 1 })
  const edges = fc.array(fc.tuple(index, index), { maxLength: 12 })
  // 절반은 끝에 3-순환 p0 ← p1 ← p2 ← p0을 맺어 순환이 반드시 섞이게 한다.
  const cycle = fc.constantFrom<ReadonlyArray<readonly [number, number]>>(
    [],
    [
      [1, 0],
      [2, 1],
      [0, 2],
    ],
  )
  return fc.record({
    walkers: fc.array(walkerArb, { minLength: size, maxLength: size }),
    follows: fc
      .tuple(edges, cycle)
      .map(([some, loop]) =>
        [...some, ...loop].filter(([follower, leader]) => follower !== leader),
      ),
  })
})

function run({ walkers, follows }: Scenario) {
  const walkerOf = (id: string) => walkers[Number(id.slice(1))]
  const { deps, followRegistry, sent } = setupFollow({
    self: null,
    others: walkers.map(({ present }, i) => ({
      _id: idOf(i),
      name: idOf(i),
      currentRoom: present || i === 0 ? HERE : AWAY,
    })),
    follows: follows.map(([follower, leader]) => [idOf(follower), idOf(leader)] as const),
    overrides: {
      resolveConnection: (id) => (walkerOf(id)?.connected === true ? connectionOf(id) : undefined),
    },
  })
  const idsIn = (roomId: number) =>
    deps.liveRegistry
      .list()
      .filter(({ character }) => character.currentRoom === roomId)
      .map(({ character }) => character._id)
  const occupants = idsIn(HERE)

  const calls: string[] = []
  const inner: CommandHandler = (_command, { characterId }): ServerEvent => {
    calls.push(characterId)
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined || walkerOf(characterId)?.passes !== true) {
      return makeErrorEvent('rule_rejected', '갈 수 없습니다', undefined)
    }
    live.character.currentRoom = AWAY
    return arrivedEvent('새 방')
  }
  const actor = { accountId: 'acct-p0', characterId: LEADER }
  const result = withFollowers(inner, deps)({ type: 'world:move', direction: '북' }, actor)
  const remaining = new Set(idsIn(HERE))
  const moved = occupants.filter((id) => !remaining.has(id))
  return { occupants, calls, moved, sent, result, followRegistry, walkerOf }
}

/** 기대 집합 — 통과한 대장에서 시작해 더 늘지 않을 때까지 넓힌다(구현의 재귀와 다른 방식). */
function expectedMoved({ occupants, followRegistry, walkerOf }: ReturnType<typeof run>): string[] {
  if (walkerOf(LEADER)?.passes !== true) return []
  const moved = new Set([LEADER])
  let before = 0
  while (before !== moved.size) {
    before = moved.size
    for (const id of occupants) {
      const walker = walkerOf(id)
      const leader = followRegistry.leaderOf(id)
      if (leader === undefined || !moved.has(leader)) continue
      if (walker?.passes === true && walker.connected) moved.add(id)
    }
  }
  return occupants.filter((id) => moved.has(id))
}

describe('withFollowers 이동 연쇄', () => {
  it('핸들러 호출 횟수는 출발 방 점유자 수 이하고 같은 캐릭터는 한 번만 처리한다', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const { calls, occupants } = run(scenario)
        expect(calls.length).toBeLessThanOrEqual(occupants.length)
        expect(new Set(calls).size).toBe(calls.length)
      }),
    )
  })

  it('움직인 사람은 통과한 사람을 따라 닿는 출발 방 사람 가운데 통과한 사람과 같다', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const outcome = run(scenario)
        expect(outcome.moved).toEqual(expectedMoved(outcome))
      }),
    )
  })

  it('대장 이벤트가 어느 따르는 사람 이벤트보다 먼저고 처리한 사람마다 한 건만 간다', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const { calls, sent, result } = run(scenario)
        // 돌려준 결과는 라우터가 대장에게 보낸다. 직접 보낸 것과 겹치면 안 된다.
        const recipients = sent.map(({ to }) => to)
        expect(result === undefined ? recipients : [LEADER, ...recipients]).toEqual(calls)
        expect(calls[0]).toBe(LEADER)
      }),
    )
  })
})
