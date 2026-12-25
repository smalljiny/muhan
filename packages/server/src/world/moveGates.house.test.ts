import { describe, expect, it } from 'vitest'
import type { RoomNode } from 'shared'
import { FIGHTER } from '../combat/constants.js'
import { hasFlag } from './door.js'
import { marriageGate, MOVE_GATE_CLASS, RONMAR, type MoveGateActor } from './moveGates.js'
import { makeExitTo, makeRoom, NO_FLAGS, roomFlags } from './roomFixtures.testutil.js'
import { loadWorldGraph } from './worldGraph.js'

// 결혼(20) 게이트의 집 번호와 초대 명단 — 원본 command2.c:534-549, private-house-invite 스펙 §3.3.

const REJECT = { ok: false, reason: '그곳은 사유지입니다' }
const PASS = { ok: true }

const BELOW_DM = MOVE_GATE_CLASS.DM - 1

/** 번호도 초대도 없는 이동자. */
const stranger: MoveGateActor = {
  characterId: 'me',
  level: 10,
  class: FIGHTER,
  flags: NO_FLAGS,
  gender: 1,
  carriedWeight: 0,
  familyId: 0,
  houseId: 0,
  isInvitedTo: () => false,
}

const invitedTo =
  (...houseIds: number[]) =>
  (houseId: number): boolean =>
    houseIds.includes(houseId)

/** special을 생략하면 키가 없는 방이다. */
const house = (special?: number): RoomNode =>
  makeRoom({
    roomId: 200,
    flags: roomFlags(RONMAR),
    ...(special === undefined ? {} : { special }),
  })

const enter = (targetRoom: RoomNode | undefined, actor: Partial<MoveGateActor> = {}) =>
  marriageGate({
    exit: makeExitTo('동', targetRoom?.roomId ?? 200),
    sourceRoom: makeRoom({ roomId: 100 }),
    targetRoom,
    actor: { ...stranger, ...actor },
    currentHour: 12,
  })

describe('결혼 게이트 — 집 번호와 초대 명단', () => {
  it.each<[string, RoomNode | undefined, Partial<MoveGateActor>, unknown]>([
    ['번호가 같으면 들어간다', house(5), { houseId: 5 }, PASS],
    ['번호가 다르면 막힌다', house(5), { houseId: 6 }, REJECT],
    ['번호도 초대도 없으면 막힌다', house(5), {}, REJECT],
    ['그 번호에 초대받으면 들어간다', house(5), { isInvitedTo: invitedTo(5) }, PASS],
    [
      '번호가 달라도 초대받으면 들어간다',
      house(5),
      { houseId: 6, isInvitedTo: invitedTo(5) },
      PASS,
    ],
    ['다른 번호의 초대로는 막힌다', house(5), { isInvitedTo: invitedTo(6) }, REJECT],
    [
      '내 번호의 명단에 있어도 남의 집은 막힌다',
      house(5),
      { houseId: 6, isInvitedTo: invitedTo(6) },
      REJECT,
    ],
    ['DM 바로 아래 계급도 막힌다', house(5), { class: BELOW_DM }, REJECT],
    ['DM은 번호와 명단 없이 들어간다', house(5), { class: MOVE_GATE_CLASS.DM }, PASS],
    ['번호가 없으면 special 0인 방에 들어간다', house(0), {}, PASS],
    ['번호를 받은 사람은 special 0인 방에서 막힌다', house(0), { houseId: 5 }, REJECT],
    ['번호를 받은 사람은 special 키가 없는 방에서도 막힌다', house(), { houseId: 5 }, REJECT],
    [
      'DM은 번호를 받았어도 special 0인 방에 들어간다',
      house(0),
      { houseId: 5, class: MOVE_GATE_CLASS.DM },
      PASS,
    ],
    ['집 번호가 없으면 special 키가 없는 방에 들어간다', house(), {}, PASS],
    ['familyId가 special과 같아도 집 번호가 아니면 막힌다', house(5), { familyId: 5 }, REJECT],
    [
      'RONMAR 없는 방은 집 번호를 보지 않고 들어간다',
      makeRoom({ roomId: 200, flags: roomFlags(), special: 5 }),
      {},
      PASS,
    ],
    ['도착 방이 없으면 집 번호를 보지 않고 통과한다', undefined, {}, PASS],
  ])('%s', (_name, target, actor, expected) => {
    expect(enter(target, actor)).toEqual(expected)
  })

  it('special 키가 없는 방의 초대는 번호 0으로 묻는다', () => {
    const asked: number[] = []
    const isInvitedTo = (houseId: number): boolean => {
      asked.push(houseId)
      return false
    }

    expect(enter(house(), { houseId: 5, isInvitedTo })).toEqual(REJECT)
    expect(asked).toEqual([0])
  })
})

describe('결혼 게이트 — 기준 월드의 사유지', () => {
  const houses = [...loadWorldGraph().values()].filter((room) => hasFlag(room.flags, RONMAR))

  it('사유지 방은 107개이고 번호 0인 방은 3439, 3445다', () => {
    expect(houses).toHaveLength(107)
    const unnumbered = houses.filter((room) => (room.special ?? 0) === 0)
    expect(unnumbered.map((room) => room.roomId).sort()).toEqual([3439, 3445])
  })

  it.each([0, 1, FIGHTER, MOVE_GATE_CLASS.INVINCIBLE, BELOW_DM, MOVE_GATE_CLASS.DM])(
    '거주자와 명단이 비었으면 계급 %i의 결과가 모든 사유지에서 번호를 보기 전과 같다',
    (playerClass) => {
      const actual = houses.map((room) => [room.roomId, enter(room, { class: playerClass })])
      // 고치기 전 식: DM 미만이고 special이 0이 아니면 거부한다.
      const before = houses.map((room) => [
        room.roomId,
        playerClass < MOVE_GATE_CLASS.DM && (room.special ?? 0) !== 0 ? REJECT : PASS,
      ])

      expect(actual).toEqual(before)
    },
  )
})
