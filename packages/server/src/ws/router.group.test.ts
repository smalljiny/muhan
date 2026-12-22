import { describe, expect, it } from 'vitest'
import type { ClientCommand, RoomNode } from 'shared'
import type { ChannelPort } from './channelPort.js'
import type { ResolveConnection } from './chatSessionState.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { withFollowGroups } from './followGroupWiring.js'
import { SELF, setupFollow } from './handlers/follow.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import type { PermissionPort } from './permissionPort.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 라우터 등록 — 추종·그룹 묶음(`deps.group`)이 있을 때만 `group:*` 명령이 등록된다(D2). 핸들러 동작은
 * `handlers/follow.*.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const ACTOR = { accountId: 'acct-1', characterId: SELF }

describe('createCommandRegistry — group:*', () => {
  it.each<ClientCommand>([
    { type: 'group:follow', target: '검객' },
    { type: 'group:lose' },
    { type: 'group:list' },
    { type: 'group:say', text: '안녕' },
  ])('묶음이 없으면 $type은 unknown_type이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, ACTOR, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('묶음이 있으면 따라·내보내가 등록되고 같은 저장소로 동작한다', () => {
    const { deps, followRegistry } = setupFollow({ others: [{ _id: 'a', name: '검객' }] })
    const registry = createCommandRegistry(channelPort, { group: deps })
    const send = (command: ClientCommand) => dispatch(registry, command, ACTOR, permission)

    expect(send({ type: 'group:follow', target: '검객' })).toEqual({
      outcome: 'handled',
      events: [{ type: 'group:followed', previousLeader: null, leader: '검객' }],
    })
    expect(followRegistry.leaderOf(SELF)).toBe('a')

    expect(send({ type: 'group:lose' })).toEqual({
      outcome: 'handled',
      events: [{ type: 'group:lost', role: 'leader', name: '검객' }],
    })
    expect(followRegistry.leaderOf(SELF)).toBeUndefined()
  })

  it('묶음이 있으면 그룹·그룹말도 등록된다', () => {
    const { deps, sent } = setupFollow({
      others: [{ _id: 'a', name: '검객' }],
      follows: [['a', SELF]],
    })
    const registry = createCommandRegistry(channelPort, { group: deps })
    const send = (command: ClientCommand) => dispatch(registry, command, ACTOR, permission)

    expect(send({ type: 'group:list' })).toMatchObject({
      outcome: 'handled',
      events: [
        { type: 'group:members', leader: { name: '무한도사' }, members: [{ name: '검객' }] },
      ],
    })
    expect(send({ type: 'group:say', text: '안녕' })).toMatchObject({
      outcome: 'handled',
      events: [{ type: 'group:said', speakerCharacterId: SELF, text: '안녕' }],
    })
    expect(sent.map(({ to, event }) => [to, event.type])).toEqual([['a', 'group:said']])
  })
})

describe('buildGameCommandDeps — group', () => {
  const makeWiring = () => {
    const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
    return createLiveWorldWiring(makeBundle(world, makeCharacter('char-1', 7)).bundle)
  }

  it('추종 저장소가 없는 묶음이면 group이 undefined다', () => {
    expect(buildGameCommandDeps(makeWiring(), undefined)?.group).toBeUndefined()
  })

  it('withFollowGroups가 만든 저장소와 전투 레지스트리·연결 리졸버를 참조 그대로 싣는다', () => {
    const wiring = withFollowGroups(makeWiring())
    const resolveConnection: ResolveConnection = () => undefined

    const group = buildGameCommandDeps(wiring, undefined, undefined, resolveConnection)?.group

    expect(group?.followRegistry).toBe(wiring.followRegistry)
    expect(group?.combatRegistry).toBe(wiring.attackDeps.combatRegistry)
    expect(group?.resolveConnection).toBe(resolveConnection)
  })
})
