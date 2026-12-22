import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { BANK_LANE_MAX_QUEUED } from '../bank/bankLane.js'
import type { VoteStore } from '../repo/voteRepository.js'
import type { ChannelPort } from './channelPort.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { actor, settle } from './handlers/mail.testutil.js'
import { fakeVoteStore, setupVote, voteCast, voteOpen } from './handlers/vote.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import type { PermissionPort } from './permissionPort.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 라우터 등록 — 투표 묶음(`deps.vote`)이 있을 때만 `vote:open`·`vote:cast`가 등록되고, 묶음은 라이브 월드
 * 묶음의 `voteStore`가 있을 때만 실린다(vote-booth-ballot 스펙 §3.5.4). 핸들러 동작은 `handlers/vote.test.ts`가
 * 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — vote:open·vote:cast', () => {
  it.each([voteOpen(), voteCast('ABG')])(
    'vote deps가 없으면 $type은 unknown_type이다',
    (command) => {
      const result = dispatch(createCommandRegistry(channelPort), command, actor, permission)

      expect(result.outcome).toBe('rejected')
      expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
    },
  )

  it('vote deps가 있으면 두 명령을 처리하고 레인 하나를 나눠 쓴다', async () => {
    const h = setupVote()
    const registry = createCommandRegistry(channelPort, { vote: h.deps })
    const send = (command = voteOpen()) => dispatch(registry, command, actor, permission)

    expect(send()).toMatchObject({ outcome: 'handled', events: [] })
    for (let i = 0; i < BANK_LANE_MAX_QUEUED; i += 1) {
      expect(send(voteCast('ABG'))).toMatchObject({ outcome: 'handled', events: [] })
    }
    // 확정으로 찬 레인이 열기도 막는다.
    expect(send().events).toMatchObject([{ type: 'error', code: 'rule_rejected' }])
    await settle()

    expect(h.sent().map((event) => event.type)).toEqual([
      'vote:composing',
      ...Array.from({ length: BANK_LANE_MAX_QUEUED }, () => 'vote:recorded'),
    ])
  })
})

describe('라이브 월드 묶음 → 명령 deps — voteStore', () => {
  function voteDepsOf(voteStore?: VoteStore) {
    const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
    const { bundle } = makeBundle(world, makeCharacter('char-1', 7), { voteStore })
    const wiring = createLiveWorldWiring(bundle)
    return { wiring, vote: buildGameCommandDeps(wiring, undefined)?.vote }
  }

  it('묶음에 voteStore가 없으면 vote가 undefined다', () => {
    expect(voteDepsOf().vote).toBeUndefined()
  })

  it('묶음의 voteStore와 시전 deps, 방 리졸버를 참조 그대로 vote에 싣는다', () => {
    const store = fakeVoteStore()

    const { wiring, vote } = voteDepsOf(store)

    expect(wiring.voteStore).toBe(store)
    expect(vote?.store).toBe(store)
    expect(vote?.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(vote?.sendToCharacter).toBe(wiring.castDeps.sendToCharacter)
    expect(vote?.logger).toBe(wiring.castDeps.logger)
    expect(vote?.resolveRoomById).toBe(wiring.resolveRoomById)
  })
})
