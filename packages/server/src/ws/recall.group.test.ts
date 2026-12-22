import { describe, expect, it } from 'vitest'
import type { Character, RoomNode } from 'shared'
import { createFollowRegistry, type FollowRegistry } from '../group/followRegistry.js'
import { RECALL_ROOM_ID } from '../world/recall.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createRecallHandler } from './handlers/recall.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleRecallDeps } from './movementCommandDeps.js'
import { normalizeHandlerEvents } from './router.js'
import { ruleRejected } from './socialChatDeps.testutil.js'

/**
 * 귀환 그룹 게이트 연결(follow-group-commands 스펙 §3.8, D16) — 핸들러가 추종 저장소로 그룹 여부를 판정에 넘기고,
 * 조립기는 저장소가 있을 때만 싣는다. 판정 순서는 `world/recall.group.test.ts`가 고정한다.
 */

const SELF = 'char-self'
const OTHER = 'char-other'
const SOURCE = 7

/** 본인과 다른 한 사람이 출발 방에 있는 라이브 월드. 본인은 도력 박탈 대상(레벨 21)이다. */
function setup(other: Partial<Character> = {}) {
  const source = makeRoom(SOURCE, { occupants: new Set([SELF, OTHER]) })
  const plaza = makeRoom(RECALL_ROOM_ID)
  const world = new Map<number, RoomNode>([source, plaza].map((room) => [room.roomId, room]))
  const self = makeCharacter(SELF, SOURCE, { level: 21, mpCurrent: 30 })
  const { bundle, liveRegistry, markDirty } = makeBundle(world, self)
  for (const character of [self, makeCharacter(OTHER, SOURCE, other)]) {
    liveRegistry.register({ character, inventory: [] })
  }
  const { moveDeps, attackDeps } = createLiveWorldWiring(bundle)
  const followRegistry = createFollowRegistry()
  return {
    self,
    source,
    plaza,
    liveRegistry,
    markDirty,
    moveDeps,
    attackDeps,
    followRegistry,
    /** `registry`를 실은 묶음으로 귀환한다. 없으면 싣지 않는다. */
    recall: (registry?: FollowRegistry) =>
      normalizeHandlerEvents(
        createRecallHandler(assembleRecallDeps(moveDeps, attackDeps, registry))(
          { type: 'world:recall', id: 'r1' },
          { accountId: 'acct-1', characterId: SELF },
        ),
      ),
  }
}

describe('귀환 핸들러 — 그룹 게이트', () => {
  it.each<[string, string, string, Partial<Character>]>([
    ['대장', OTHER, SELF, {}],
    ['따르는 사람', SELF, OTHER, {}],
    ['PDMINV 따르는 사람만 있는 대장', OTHER, SELF, { dmInvisible: true }],
  ])(
    '%s은 거부되고 아무것도 바뀌지 않는다 // command1.c:787-796',
    (_name, follower, leader, other) => {
      const h = setup(other)
      h.followRegistry.follow(follower, leader)

      expect(h.recall(h.followRegistry)).toEqual(ruleRejected('먼저 그룹에서 나오세요.', 'r1'))

      expect(h.liveRegistry.get(SELF)?.character).toBe(h.self)
      expect(h.source.occupants.has(SELF)).toBe(true)
      expect(h.plaza.occupants.has(SELF)).toBe(false)
      expect(h.markDirty).not.toHaveBeenCalled()
      expect(h.followRegistry.leaderOf(follower)).toBe(leader)
    },
  )

  it('저장소가 있어도 그룹이 없으면 귀환한다', () => {
    const h = setup()

    expect(h.recall(h.followRegistry)[0]).toEqual({ type: 'world:recalled', mpDrained: true })
    expect(h.plaza.occupants.has(SELF)).toBe(true)
  })

  it('저장소가 없으면 그룹 단계 없이 귀환한다', () => {
    const h = setup()

    expect(h.recall()[0]).toEqual({ type: 'world:recalled', mpDrained: true })
    expect(h.plaza.occupants.has(SELF)).toBe(true)
  })
})

describe('assembleRecallDeps — 추종 저장소', () => {
  it('있으면 받은 참조 그대로 싣는다', () => {
    const { moveDeps, attackDeps, followRegistry } = setup()

    expect(assembleRecallDeps(moveDeps, attackDeps, followRegistry).followRegistry).toBe(
      followRegistry,
    )
  })

  it('없으면 키를 만들지 않는다', () => {
    const { moveDeps, attackDeps } = setup()

    expect('followRegistry' in assembleRecallDeps(moveDeps, attackDeps, undefined)).toBe(false)
  })
})
