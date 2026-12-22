import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'
import { FAMILY_ROOM, useFamilyLiveWorld } from './familyLiveWorld.testutil.js'
import { framesUntilEcho, send, type Joined } from './followLiveWorld.testutil.js'
import { nextOfType } from './mongoSocketHarness.testutil.js'

/**
 * 패거리 가입부터 탈퇴까지의 실소켓·실 Mongo 통합(family-guild-membership 스펙 §3.11) — 신청 → 허가 → 조회 세
 * 갈래 → 패거리 방(RFAMIL) 이동 → 탈퇴를 세 사람의 소켓에서 관통한다.
 *
 * 신청·허가·탈퇴는 저장소를 기다린 뒤 응답한다. 그 명령의 마지막 송신을 받은 다음에 다른 사람의 echo를 보내면,
 * 그 사람에게 간 프레임은 모두 echo 응답 앞에 있다.
 */

const GOLD = 500_000
const SUBSIDY = 100_000
const LEAVE_FEE = 200_000
const BOSS = { id: 'boss', name: '가람', member: true }
const JOINER = { id: 'joiner', name: '나래' }
const ONLOOKER = { id: 'onlooker', name: '다솜' }

const JOINED: ServerEvent = {
  type: 'chat:notice',
  notice: { kind: 'familyJoined', name: JOINER.name, family: '낭인' },
}
const LEFT: ServerEvent = {
  type: 'chat:notice',
  notice: { kind: 'familyLeft', name: JOINER.name, family: '낭인' },
}

/** 금화가 바뀐 사람이 마지막으로 받는 능력치 창 갱신까지 모은다. */
async function framesUntilStats({ reader }: Joined): Promise<ServerEvent[]> {
  const frames: ServerEvent[] = []
  for (;;) {
    const frame = await reader.next()
    frames.push(frame)
    if (frame.type === 'character:stats') return frames
  }
}

describe('패거리 가입에서 탈퇴까지 (실 소켓 · 실 Mongo)', () => {
  const start = useFamilyLiveWorld('muhan_family_live_world_test', [BOSS, JOINER, ONLOOKER], {
    gold: GOLD,
  })

  it('신청하고 허가받아 명부·누구·패거리 방을 쓰고, 탈퇴비를 내고 나온다', async () => {
    const { families, enter, characterOf } = await start()
    const boss = await enter(BOSS)
    const joiner = await enter(JOINER)
    const onlooker = await enter(ONLOOKER)
    const everyone = [boss, joiner, onlooker]
    // 입장 통지를 비운다.
    await Promise.all(everyone.map(framesUntilEcho))

    // 신청
    send(joiner, { type: 'family:joinOpen' })
    expect(await joiner.reader.next()).toEqual({
      type: 'family:composing',
      step: 'join',
      families: [{ name: '낭인', boss: BOSS.name, bossOnline: true }],
    })
    send(joiner, { type: 'family:apply', name: '낭인' })
    expect(await joiner.reader.next()).toEqual({
      type: 'family:result',
      result: { kind: 'applied', family: '낭인' },
    })
    expect(await boss.reader.next()).toEqual({
      type: 'family:notice',
      notice: { kind: 'applicationReceived', name: JOINER.name },
    })
    expect(characterOf(JOINER)?.family).toBeNull()

    // 허가 — 두목, 전 서버, 대상 순서로 알린다.
    send(boss, { type: 'family:approve', target: JOINER.name })
    expect(await framesUntilStats(joiner)).toEqual([
      JOINED,
      { type: 'family:notice', notice: { kind: 'joinApproved', gold: GOLD + SUBSIDY } },
      expect.objectContaining({ type: 'character:stats', gold: GOLD + SUBSIDY }),
    ])
    expect(await framesUntilEcho(boss)).toEqual([
      { type: 'family:result', result: { kind: 'approved', name: JOINER.name } },
      expect.objectContaining({ type: 'character:stats', gold: GOLD - SUBSIDY }),
      JOINED,
    ])
    expect(await framesUntilEcho(onlooker)).toEqual([JOINED])
    expect(characterOf(JOINER)?.family).toEqual({ id: 1 })

    // 조회 — 패거리누구, 패거리원, 누구
    send(joiner, { type: 'family:who' })
    expect(await joiner.reader.next()).toEqual({
      type: 'family:listing',
      view: {
        kind: 'online',
        family: '낭인',
        status: 'member',
        people: [
          { name: BOSS.name, applicant: false },
          { name: JOINER.name, applicant: false },
        ],
      },
    })
    send(joiner, { type: 'family:members' })
    expect(await joiner.reader.next()).toMatchObject({
      view: {
        kind: 'roster',
        family: '낭인',
        members: [{ name: BOSS.name }, { name: JOINER.name }],
      },
    })
    send(joiner, { type: 'info:query', action: 'who', long: false })
    expect(await joiner.reader.next()).toMatchObject({
      type: 'info:result',
      players: [
        { name: BOSS.name, familyId: 1, familyName: '낭인' },
        { name: JOINER.name, familyId: 1, familyName: '낭인' },
        { name: ONLOOKER.name, familyId: null, familyName: null },
      ],
    })

    // 패거리 방 — 소속이 없으면 막히고, 허가받은 사람은 들어간다.
    send(onlooker, { type: 'world:move', direction: '북' })
    expect(await nextOfType(onlooker.reader, 'error')).toMatchObject({
      message: '그곳에는 패거리 가입자만 갈 수 있습니다',
    })
    send(joiner, { type: 'world:move', direction: '북' })
    expect(await nextOfType(joiner.reader, 'world:room')).toMatchObject({ roomId: FAMILY_ROOM })
    await Promise.all(everyone.map(framesUntilEcho))

    // 탈퇴 — 본인, 전 서버 순서로 알린다.
    send(joiner, { type: 'family:leaveOpen' })
    expect(await joiner.reader.next()).toEqual({ type: 'family:composing', step: 'leave' })
    send(joiner, { type: 'family:leave' })
    const goldLeft = GOLD + SUBSIDY - LEAVE_FEE
    expect(await framesUntilStats(joiner)).toEqual([
      { type: 'family:result', result: { kind: 'left', gold: goldLeft } },
      expect.objectContaining({ type: 'character:stats', gold: goldLeft }),
    ])
    expect(await joiner.reader.next()).toEqual(LEFT)
    expect(await framesUntilEcho(boss)).toEqual([LEFT])
    expect(await framesUntilEcho(onlooker)).toEqual([LEFT])
    expect(characterOf(JOINER)).toMatchObject({ gold: goldLeft, family: null })
    expect(characterOf(BOSS)?.gold).toBe(GOLD - SUBSIDY)
    expect(await families.findMembership(JOINER.id)).toBeNull()
  })
})
