import { describe, expect, it } from 'vitest'
import type { ClientCommand, RoomNode, ServerEvent } from 'shared'
import { makeCreature, makeExitTo } from '../world/roomFixtures.testutil.js'
import type { ChannelPort } from './channelPort.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { withFollowGroups } from './followGroupWiring.js'
import { connectionOf } from './handlers/follow.testutil.js'
import { createMoveHandler } from './handlers/move.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import type { PermissionPort } from './permissionPort.js'
import { createCommandRegistry, dispatch, normalizeHandlerEvents } from './router.js'

/**
 * 라우터 등록 — 추종·그룹 묶음이 있을 때만 `world:move`·`world:go`가 따르는 사람을 데려간다(D5). 라이브 월드
 * 조립을 그대로 써서 실제 이동·도망·귀환 핸들러로 본다. 연쇄 규칙은 `followMovement.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const [START, NORTH, PLAZA] = [7, 8, 1001]
const [LEADER, FOLLOWER] = ['lead', 'fol']
const actorOf = (characterId: string) => ({ accountId: `acct-${characterId}`, characterId })

/** 대장과 따르는 사람이 출발 방에 있는 라이브 월드. */
async function setup() {
  const world = new Map<number, RoomNode>([
    [
      START,
      makeRoom(START, {
        exits: [makeExitTo('북', NORTH)],
        creatures: [makeCreature('mon-1', '고블린')],
      }),
    ],
    [NORTH, makeRoom(NORTH)],
    [PLAZA, makeRoom(PLAZA)],
  ])
  const { bundle } = makeBundle(world, makeCharacter(LEADER, START), {
    characterRepo: {
      findById: (id) => Promise.resolve(makeCharacter(id, START, { name: id })),
      hydrateInventory: () => Promise.resolve([]),
    },
  })
  const sent: Array<[string, ServerEvent]> = []
  const sendToCharacter = (to: string, event: ServerEvent) => {
    sent.push([to, event])
  }
  const wiring = withFollowGroups(createLiveWorldWiring(bundle, { sendToCharacter }))
  const { entry } = wiring.liveWorldBinding
  for (const id of [LEADER, FOLLOWER]) entry.place(await entry.hydrate(id))
  wiring.followRegistry.follow(FOLLOWER, LEADER)
  sent.length = 0

  const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding, undefined, connectionOf)
  if (deps?.move === undefined || deps.flee === undefined) throw new Error('이동 묶음이 없다')
  const fixed = {
    ...deps,
    move: deps.move,
    // 도망 출구 굴림을 늘 성공하게 고정한다.
    flee: { ...deps.flee, rng: () => 1 },
    // 귀환 그룹 게이트와 무관하게 재배치만 보려고 추종 저장소 없이 조립한 귀환 묶음을 쓴다.
    recall: buildGameCommandDeps({ ...wiring, followRegistry: undefined }, undefined)?.recall,
  }
  return {
    deps: fixed,
    world,
    send: (command: ClientCommand, withGroup = true) =>
      dispatch(
        createCommandRegistry(channelPort, withGroup ? fixed : { ...fixed, group: undefined }),
        command,
        actorOf(LEADER),
        permission,
      ),
    roomOf: (id: string) => bundle.liveRegistry.get(id)?.character.currentRoom,
    roomsSentTo: (id: string) =>
      sent.flatMap(([to, e]) => (to === id && e.type === 'world:room' ? [e.roomId] : [])),
  }
}

const MOVE: ClientCommand = { type: 'world:move', direction: '북', id: 'm1' }
const MOVES: readonly ClientCommand[] = [MOVE, { type: 'world:go', exit: '북', id: 'g1' }]

describe('createCommandRegistry — 따르는 사람 이동', () => {
  it.each(MOVES)('묶음이 있으면 $type이 따르는 사람을 데려간다', async (command) => {
    const h = await setup()

    // 응답은 이미 보냈으므로 돌려주는 이벤트가 없다.
    expect(h.send(command)).toEqual({ outcome: 'handled', events: [] })

    expect([h.roomOf(LEADER), h.roomOf(FOLLOWER)]).toEqual([NORTH, NORTH])
    expect(h.roomsSentTo(LEADER)).toEqual([NORTH])
    expect(h.roomsSentTo(FOLLOWER)).toEqual([NORTH])
  })

  it.each(MOVES)('묶음이 없으면 $type은 대장만 움직인다', async (command) => {
    const h = await setup()

    const result = h.send(command, false)

    expect(result.events.map((e) => e.type)).toEqual(['world:room'])
    expect([h.roomOf(LEADER), h.roomOf(FOLLOWER)]).toEqual([NORTH, START])
  })

  it('묶음이 없으면 결과가 감싸지 않은 이동 핸들러와 같다', async () => {
    const [routed, direct] = [await setup(), await setup()]

    const expected = createMoveHandler(direct.deps.move)(MOVE, actorOf(LEADER))

    expect(routed.send(MOVE, false).events).toEqual(normalizeHandlerEvents(expected))
  })

  it('도망은 따르는 사람을 데려가지 않는다', async () => {
    const h = await setup()
    h.world.get(START)?.creatures[0]?.enemies.push(LEADER)

    const result = h.send({ type: 'combat:flee' })

    expect(result.events.map((e) => e.type)).toContain('world:room')
    expect([h.roomOf(LEADER), h.roomOf(FOLLOWER)]).toEqual([NORTH, START])
  })

  it('귀환은 따르는 사람을 데려가지 않는다', async () => {
    const h = await setup()

    const result = h.send({ type: 'world:recall' })

    expect(result.events.map((e) => e.type)).toContain('world:room')
    expect([h.roomOf(LEADER), h.roomOf(FOLLOWER)]).toEqual([PLAZA, START])
  })
})
