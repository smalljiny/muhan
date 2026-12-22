import { describe, expect, it } from 'vitest'
import { GROUP_TEXT, type ClientCommand, type GroupNotice, type ServerEvent } from 'shared'
import { makeExitTo, makeRoom } from '../world/roomFixtures.testutil.js'
import {
  arrivalIndex,
  framesUntilEcho,
  roomIdsOf,
  send,
  useFollowLiveWorld,
  type Joined,
  type Person,
} from './followLiveWorld.testutil.js'
import { nextOfType } from './mongoSocketHarness.testutil.js'
import { ruleRejected } from './socialChatDeps.testutil.js'
import { departedNotice } from './worldNotice.js'

/**
 * 추종·그룹 라이브 월드 통합 테스트(follow-group-commands 스펙 §3.12 실소켓) — 실 소켓·실 Mongo 하네스 위에서
 * 따라 → 이동 → 그룹 → 그룹말 → 귀환 → 끝을 프로덕션 조립(`buildApp`)으로 관통한다. `plugin.ts`가
 * `withWorldNotices(withFollowGroups(...))` 순서로 감싸는지는 ①(저장소가 있음)과 ⑥(통지 순서)이 잡는다.
 */

const [START, NORTH] = [300, 301]

const PA: Person = { id: 'group-live-a', name: '철수', level: 7 }
const PB: Person = { id: 'group-live-b', name: '영희', level: 7 }
const PC: Person = { id: 'group-live-c', name: '민수', level: 7 }
const PEOPLE = [PA, PB, PC]

const rooms = () => [
  makeRoom({ roomId: START, name: '남쪽 길', exits: [makeExitTo('북', NORTH)] }),
  makeRoom({ roomId: NORTH, name: '북쪽 길' }),
]

/** 명령을 보내고 그 명령이 낸 프레임을 모은다. */
function run(j: Joined, command: ClientCommand): Promise<ServerEvent[]> {
  send(j, command)
  return framesUntilEcho(j)
}

const noticeOf = (notice: GroupNotice): ServerEvent => ({ type: 'group:notice', notice })

describe('추종·그룹 (실 소켓 · 실 Mongo)', () => {
  const enterAll = useFollowLiveWorld('muhan_follow_group_live_world_test', PEOPLE, START)

  it('따라 → 이동 → 그룹 → 그룹말 → 귀환 거부 → 대장의 끝이 한 흐름으로 이어진다', async () => {
    const { of, roomsNow } = await enterAll(rooms())
    const [a, b, c] = [of(PA), of(PB), of(PC)]

    // ① 따라 — 본인 결과, 대장 통지, 방 통지.
    expect(await run(b, { type: 'group:follow', target: PA.name })).toEqual([
      { type: 'group:followed', previousLeader: null, leader: PA.name },
    ])
    expect(await framesUntilEcho(a)).toEqual([noticeOf({ kind: 'followStarted', name: PB.name })])
    expect(await framesUntilEcho(c)).toEqual([
      noticeOf({ kind: 'followObserved', follower: PB.name, leader: PA.name }),
    ])

    // ② 이동 — A가 새 방을 본 뒤 B의 도착을 보고, B도 새 방에 온다. C는 남는다.
    const moved = await run(a, { type: 'world:move', direction: '북' })
    const ownRoom = moved.findIndex((e) => e.type === 'world:room' && e.roomId === NORTH)
    expect(ownRoom).toBeGreaterThanOrEqual(0)
    expect(arrivalIndex(moved, PB, NORTH)).toBeGreaterThan(ownRoom)
    expect(roomIdsOf(await framesUntilEcho(b))).toEqual([NORTH])
    expect(roomIdsOf(await framesUntilEcho(c))).toEqual([])
    expect(roomsNow()).toEqual([NORTH, NORTH, START])

    // ③ 그룹 — 따르는 사람이 봐도 대장의 목록이다.
    expect(await run(b, { type: 'group:list' })).toMatchObject([
      { type: 'group:members', leader: { name: PA.name }, members: [{ name: PB.name }] },
    ])

    // ④ 그룹말 — 그룹원만 받는다.
    const said: ServerEvent = {
      type: 'group:said',
      speakerCharacterId: PA.id,
      speakerName: PA.name,
      text: '안녕',
    }
    expect(await run(a, { type: 'group:say', text: '안녕' })).toEqual([said])
    expect(await framesUntilEcho(b)).toEqual([said])
    expect(await framesUntilEcho(c)).toEqual([])

    // ⑤ 귀환 — 그룹 게이트가 막는다.
    expect(await run(a, { type: 'world:recall', id: 'r1' })).toEqual(
      ruleRejected('먼저 그룹에서 나오세요.', 'r1'),
    )
    expect(roomsNow()).toEqual([NORTH, NORTH, START])

    // ⑥ 끝 — 추종 통지(player.c:286)가 퇴장 공지(:327)보다 먼저다. 종료는 작별을 보낸 뒤 같은 턴에 끝난다.
    send(a, { type: 'session:quit' })
    await nextOfType(a.reader, 'session:farewell')
    const afterQuit = await framesUntilEcho(b)
    const leaderLeft = afterQuit.findIndex(
      (e) => e.type === 'group:notice' && e.notice.kind === 'leaderLeft',
    )
    const departed = afterQuit.findIndex((e) => e.type === 'chat:notice')
    expect(afterQuit[leaderLeft]).toEqual(noticeOf({ kind: 'leaderLeft', name: PA.name }))
    expect(afterQuit[departed]).toEqual(departedNotice(PA.name))
    expect(leaderLeft).toBeLessThan(departed)
    expect(await run(b, { type: 'group:list', id: 'g1' })).toEqual(
      ruleRejected(GROUP_TEXT.groupNone, 'g1'),
    )
  })
})
