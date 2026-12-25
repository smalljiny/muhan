import { describe, expect, it } from 'vitest'
import { makeExitTo, makeRoom } from '../world/roomFixtures.testutil.js'
import {
  arrivalIndex,
  framesUntilEcho,
  roomIdsOf,
  send,
  useFollowLiveWorld,
  type Person,
} from './followLiveWorld.testutil.js'

/**
 * 따르는 사람 이동 라이브 월드 통합 테스트(follow-group-commands 스펙 §3.6) — 실 소켓·실 Mongo 하네스 위에서
 * `group:follow` → `world:move` → 따르는 사람 연쇄를 프로덕션 조립(`buildApp`)으로 관통한다.
 */

const [START, NORTH, HIGH] = [300, 301, 302]
/** HIGH 방의 레벨 하한. 대장만 넘는다. */
const HIGH_LEVEL = 50

const PA: Person = { id: 'follow-live-a', name: '철수', level: HIGH_LEVEL }
const PB: Person = { id: 'follow-live-b', name: '영희', level: 7 }
const PC: Person = { id: 'follow-live-c', name: '민수', level: 7 }
const PEOPLE = [PA, PB, PC]

const rooms = () => [
  makeRoom({
    roomId: START,
    name: '광장',
    exits: [makeExitTo('북', NORTH), makeExitTo('남', HIGH)],
  }),
  makeRoom({ roomId: NORTH, name: '북쪽 길', exits: [makeExitTo('남', START)] }),
  makeRoom({ roomId: HIGH, name: '고수의 방', lolevel: HIGH_LEVEL }),
]

describe('따르는 사람 이동 (실 소켓 · 실 Mongo)', () => {
  const enterAll = useFollowLiveWorld('muhan_follow_movement_live_world_test', PEOPLE, START)

  /** 세 사람이 출발 방에 들어온 뒤 `[따르는 사람, 대장]` 순서대로 따라간다. */
  async function start(follows: ReadonlyArray<readonly [Person, Person]>) {
    const { of, roomsNow, drop, rejoin } = await enterAll(rooms())
    for (const [follower, leader] of follows) {
      send(of(follower), { type: 'group:follow', target: leader.name })
      expect(await framesUntilEcho(of(follower))).toContainEqual({
        type: 'group:followed',
        previousLeader: null,
        leader: leader.name,
      })
    }
    // 따라 통지를 비운다.
    for (const person of PEOPLE) await framesUntilEcho(of(person))
    return {
      of,
      /** 대장 A가 움직이고, 세 사람이 그 연쇄로 받은 프레임을 A부터 모은다. */
      async lead(direction: string) {
        send(of(PA), { type: 'world:move', direction, id: 'm1' })
        const a = await framesUntilEcho(of(PA))
        return { a, b: await framesUntilEcho(of(PB)), c: await framesUntilEcho(of(PC)) }
      },
      roomsNow,
      drop,
      rejoin,
    }
  }

  it('사슬 — A를 따르는 B, B를 따르는 C가 모두 새 방에 오고 A가 새 방을 먼저 본다', async () => {
    const h = await start([
      [PB, PA],
      [PC, PB],
    ])

    const { a, b, c } = await h.lead('북')

    expect(h.roomsNow()).toEqual([NORTH, NORTH, NORTH])
    expect([a, b, c].map(roomIdsOf)).toEqual([[NORTH], [NORTH], [NORTH]])
    const own = a.findIndex((e) => e.type === 'world:room')
    expect(arrivalIndex(a, PB, NORTH)).toBeGreaterThan(own)
    expect(arrivalIndex(a, PC, NORTH)).toBeGreaterThan(arrivalIndex(a, PB, NORTH))
    // B도 자기 새 방을 본 뒤에 C의 도착을 본다.
    expect(arrivalIndex(b, PC, NORTH)).toBeGreaterThan(b.findIndex((e) => e.type === 'world:room'))
  })

  it('순환 — 세 사람이 돌아가며 따라도 각자 한 번만 도착하고 소켓이 계속 응답한다', async () => {
    const h = await start([
      [PA, PC],
      [PB, PA],
      [PC, PB],
    ])

    // 연쇄가 끝나지 않으면 `framesUntilEcho`가 echo 응답을 받지 못해 실패한다.
    const { a, b, c } = await h.lead('북')

    expect(h.roomsNow()).toEqual([NORTH, NORTH, NORTH])
    expect([a, b, c].map(roomIdsOf)).toEqual([[NORTH], [NORTH], [NORTH]])
  })

  it('따르는 사람만 레벨 제한에 걸리면 그 사람만 거부를 받고 관계는 남는다', async () => {
    const h = await start([[PB, PA]])

    const { a, b, c } = await h.lead('남')

    expect(h.roomsNow()).toEqual([HIGH, START, START])
    expect(roomIdsOf(a)).toEqual([HIGH])
    expect(b.filter((e) => e.type === 'error')).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: `레벨 ${HIGH_LEVEL} 이상이어야 그 곳으로 갈 수 있습니다`,
      },
    ])
    expect(roomIdsOf(b)).toEqual([])
    for (const frames of [a, c]) expect(frames.filter((e) => e.type === 'error')).toEqual([])

    send(h.of(PB), { type: 'group:list' })
    expect(await framesUntilEcho(h.of(PB))).toMatchObject([
      { type: 'group:members', leader: { name: PA.name }, members: [{ name: PB.name }] },
    ])
  })

  it('소켓이 끊긴 사람은 남고, 유예 안에 돌아오면 관계가 그대로라 다시 따라온다', async () => {
    const h = await start([[PB, PA]])
    const moveLeader = async (direction: string) => {
      send(h.of(PA), { type: 'world:move', direction })
      await framesUntilEcho(h.of(PA))
    }

    await h.drop(PB)
    await moveLeader('북')
    expect(h.roomsNow()).toEqual([NORTH, START, START])

    expect(await h.rejoin(PB)).toBe('session:resumed')
    await framesUntilEcho(h.of(PB))
    send(h.of(PB), { type: 'group:list' })
    expect(await framesUntilEcho(h.of(PB))).toMatchObject([
      { type: 'group:members', leader: { name: PA.name }, members: [{ name: PB.name }] },
    ])

    await moveLeader('남')
    await moveLeader('북')
    expect(h.roomsNow()).toEqual([NORTH, NORTH, START])
  })
})
