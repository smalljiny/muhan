import { describe, expect, it } from 'vitest'
import type { RoomNode } from 'shared'
import { FIGHTER } from '../combat/constants.js'
import { PFAMIL } from './hexFlags.js'
import {
  evaluateDestinationGates,
  familyGate,
  familyOnlyGate,
  marriageGate,
  MOVE_GATE_CLASS,
  RFAMIL,
  RONEPL,
  RONFML,
  RONMAR,
  type MoveGateActor,
  type MoveGateInput,
} from './moveGates.js'
import { flagsHex, makeExitTo, makeRoom, NO_FLAGS, roomFlags } from './roomFixtures.testutil.js'

// 패거리(18)·패거리 전용(19)·결혼(20) 목적지 게이트 — 원본 command2.c:526-549.

const REJECT_FAMILY = { ok: false, reason: '그곳에는 패거리 가입자만 갈 수 있습니다' }
const REJECT_FAMILY_ONLY = { ok: false, reason: '그곳은 당신이 갈수 없는 곳입니다' }
const REJECT_MARRIAGE = { ok: false, reason: '그곳은 사유지입니다' }
const PASS = { ok: true }

// 도착 방 — 방 flags 비트와 special을 지정한다. special 생략 시 키 자체가 없다(리터럴 픽스처 호환 경로).
function room(bits: number[], extra: Partial<RoomNode> = {}): RoomNode {
  return makeRoom({ roomId: 200, flags: roomFlags(...bits), ...extra })
}

// 중립 이동자 — FIGHTER·패거리 없음(familyId 0, PFAMIL 없음).
const baseActor: MoveGateActor = {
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

function input(
  targetRoom: RoomNode | undefined,
  actor: Partial<MoveGateActor> = {},
): MoveGateInput {
  return {
    exit: makeExitTo('동', 200),
    sourceRoom: room([]),
    targetRoom,
    actor: { ...baseActor, ...actor },
    currentHour: 12,
  }
}

describe('패거리·결혼 상수', () => {
  it('방 플래그 비트가 mtype.h 값과 같다(RFAMIL 37·RONFML 38·RONMAR 40)', () => {
    expect([RFAMIL, RONFML, RONMAR]).toEqual([37, 38, 40])
  })
})

describe('패거리 게이트 (18)', () => {
  it('RFAMIL 방에 PFAMIL 없는 이동자를 거부한다', () => {
    expect(familyGate(input(room([RFAMIL])))).toEqual(REJECT_FAMILY)
  })
  it('PFAMIL이 있으면 통과한다', () => {
    expect(familyGate(input(room([RFAMIL]), { flags: flagsHex(PFAMIL) }))).toEqual(PASS)
  })
  it('class DM 이상도 면제 없이 거부한다', () => {
    expect(familyGate(input(room([RFAMIL]), { class: MOVE_GATE_CLASS.DM }))).toEqual(REJECT_FAMILY)
  })
  it('RFAMIL 없는 방은 통과한다', () => {
    expect(familyGate(input(room([])))).toEqual(PASS)
  })
  it('targetRoom undefined는 통과한다(직접 호출 방어)', () => {
    expect(familyGate(input(undefined))).toEqual(PASS)
  })
})

describe('패거리 전용 게이트 (19)', () => {
  it('DM 미만이고 familyId가 special과 다르면 거부한다', () => {
    expect(familyOnlyGate(input(room([RONFML], { special: 3 }), { familyId: 4 }))).toEqual(
      REJECT_FAMILY_ONLY,
    )
    expect(familyOnlyGate(input(room([RONFML], { special: 3 })))).toEqual(REJECT_FAMILY_ONLY)
  })
  it('familyId와 special이 같으면 통과한다', () => {
    expect(familyOnlyGate(input(room([RONFML], { special: 3 }), { familyId: 3 }))).toEqual(PASS)
  })
  it('familyId = special = 0이면 통과한다(special 키 없음도 0으로 읽는다)', () => {
    expect(familyOnlyGate(input(room([RONFML], { special: 0 })))).toEqual(PASS)
    expect(familyOnlyGate(input(room([RONFML])))).toEqual(PASS)
  })
  it('special 키가 없는 방은 familyId ≠ 0이면 거부한다', () => {
    expect(familyOnlyGate(input(room([RONFML]), { familyId: 2 }))).toEqual(REJECT_FAMILY_ONLY)
  })
  it('class DM 이상은 통과하고 DM 바로 아래는 거부한다', () => {
    const target = room([RONFML], { special: 3 })
    expect(familyOnlyGate(input(target, { class: MOVE_GATE_CLASS.DM }))).toEqual(PASS)
    expect(familyOnlyGate(input(target, { class: MOVE_GATE_CLASS.DM - 1 }))).toEqual(
      REJECT_FAMILY_ONLY,
    )
  })
  it('RONFML 없는 방과 targetRoom undefined는 통과한다', () => {
    expect(familyOnlyGate(input(room([], { special: 3 })))).toEqual(PASS)
    expect(familyOnlyGate(input(undefined))).toEqual(PASS)
  })
})

describe('결혼 게이트 (20)', () => {
  it('special = 0(또는 키 없음)이면 통과한다 — 미혼 결혼 번호 0과 같다', () => {
    expect(marriageGate(input(room([RONMAR], { special: 0 })))).toEqual(PASS)
    expect(marriageGate(input(room([RONMAR])))).toEqual(PASS)
  })
  it('special ≠ 0이면 DM 미만을 거부한다(초대 목록 없음)', () => {
    expect(
      marriageGate(input(room([RONMAR], { special: 5 }), { class: MOVE_GATE_CLASS.DM - 1 })),
    ).toEqual(REJECT_MARRIAGE)
  })
  it('familyId가 special과 같아도 결혼 게이트는 거부한다(결혼 번호는 familyId가 아니다)', () => {
    expect(marriageGate(input(room([RONMAR], { special: 5 }), { familyId: 5 }))).toEqual(
      REJECT_MARRIAGE,
    )
  })
  it('class DM 이상은 통과한다', () => {
    expect(
      marriageGate(input(room([RONMAR], { special: 5 }), { class: MOVE_GATE_CLASS.DM })),
    ).toEqual(PASS)
  })
  it('RONMAR 없는 방과 targetRoom undefined는 통과한다', () => {
    expect(marriageGate(input(room([], { special: 5 })))).toEqual(PASS)
    expect(marriageGate(input(undefined))).toEqual(PASS)
  })
})

describe('목적지 게이트 순서', () => {
  it('정원 거부가 패거리 거부보다 먼저다', () => {
    const target = room([RONEPL, RFAMIL], { occupants: new Set(['other']) })
    expect(evaluateDestinationGates(input(target))).toEqual({
      ok: false,
      reason: '그 방에 있는 사용자가 너무 많습니다',
    })
  })
  it('패거리(18)가 패거리 전용(19)보다 먼저 거부한다', () => {
    const target = room([RFAMIL, RONFML, RONMAR], { special: 3 })
    expect(evaluateDestinationGates(input(target))).toEqual(REJECT_FAMILY)
  })
  it('패거리 전용(19)이 결혼(20)보다 먼저 거부한다', () => {
    const target = room([RFAMIL, RONFML, RONMAR], { special: 3 })
    expect(evaluateDestinationGates(input(target, { flags: flagsHex(PFAMIL) }))).toEqual(
      REJECT_FAMILY_ONLY,
    )
  })
  it('패거리·패거리 전용을 통과하면 결혼(20)이 거부한다', () => {
    const target = room([RFAMIL, RONFML, RONMAR], { special: 3 })
    expect(
      evaluateDestinationGates(input(target, { flags: flagsHex(PFAMIL), familyId: 3 })),
    ).toEqual(REJECT_MARRIAGE)
  })
  it('세 플래그가 모두 없으면 목적지 게이트를 통과한다', () => {
    expect(evaluateDestinationGates(input(room([], { special: 3 }), { familyId: 1 }))).toEqual(PASS)
  })
})
