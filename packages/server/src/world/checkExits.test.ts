import { describe, it, expect } from 'vitest'
import type { ExitEdge, RoomNode } from 'shared'
import { setFlag, hasFlag, XLOCKD, XCLOSD, XLOCKS, XCLOSS } from './door.js'
import { checkRoomExits } from './checkExits.js'

// ── 테스트 fixture 헬퍼 ───────────────────────────────────────────────────────

// 테스트용 출구 엣지 팩토리. flags는 4바이트(32비트) number[]로 주어진 비트를
// setFlag로 세팅한다. ltime/interval로 타이머 만료 경계를 제어한다(만료 = ltime+interval<now).
function makeExit(bits: number[], ltime: number, interval: number): ExitEdge {
  const flags = [0, 0, 0, 0]
  for (const bit of bits) setFlag(flags, bit)
  return { name: '문', targetRoomId: 100, flags, key: 0, ltime, interval }
}

// 출구 배열을 담는 최소 방 노드. checkRoomExits는 exits만 읽으므로 나머지는 기본값으로 채운다.
function makeRoom(roomId: number, exits: ExitEdge[]): RoomNode {
  return {
    roomId,
    name: '방',
    shortDesc: '',
    longDesc: '',
    exits,
    items: [],
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    occupants: new Set<string>(),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
  }
}

describe('checkRoomExits — 만료 재설정 (room.c:469)', () => {
  it('만료된 XLOCKS 출구는 잠기고 닫힌다', () => {
    // XCLOSS 없는 XLOCKS-only 출구라도 원본은 XCLOSD를 함께 세팅한다("잠금은 닫힘을 포함").
    const exit = makeExit([XLOCKS], 0, 5)

    checkRoomExits(makeRoom(1, [exit]), 6)

    expect(hasFlag(exit.flags, XLOCKD)).toBe(true)
    expect(hasFlag(exit.flags, XCLOSD)).toBe(true)
  })

  it('만료된 XCLOSS 출구는 닫히기만 한다', () => {
    const exit = makeExit([XCLOSS], 0, 5)

    checkRoomExits(makeRoom(1, [exit]), 6)

    expect(hasFlag(exit.flags, XCLOSD)).toBe(true)
    expect(hasFlag(exit.flags, XLOCKD)).toBe(false)
  })

  it('XLOCKS·XCLOSS를 함께 가진 출구는 XLOCKS 분기로 잠기고 닫힌다', () => {
    const exit = makeExit([XLOCKS, XCLOSS], 0, 5)

    checkRoomExits(makeRoom(1, [exit]), 6)

    expect(hasFlag(exit.flags, XLOCKD)).toBe(true)
    expect(hasFlag(exit.flags, XCLOSD)).toBe(true)
  })

  it('한 방의 여러 출구를 모두 평가한다', () => {
    const e1 = makeExit([XLOCKS], 0, 0)
    const e2 = makeExit([XCLOSS], 0, 0)

    checkRoomExits(makeRoom(1, [e1, e2]), 1)

    expect(hasFlag(e1.flags, XLOCKD)).toBe(true)
    expect(hasFlag(e2.flags, XCLOSD)).toBe(true)
  })

  // 순수 함수 계약의 문서화 케이스다. 그래프 수준 검증은 worldRuntime.test.ts
  // `다른 방의 출구는 입장으로 바뀌지 않는다`가 맡는다.
  it('인자로 받은 방의 출구만 바꾼다', () => {
    const inside = makeExit([XCLOSS], 0, 0)
    const outside = makeExit([XCLOSS], 0, 0)
    const room = makeRoom(1, [inside])
    makeRoom(2, [outside])
    const outsideBefore = [...outside.flags]

    checkRoomExits(room, 100)

    expect(hasFlag(inside.flags, XCLOSD)).toBe(true)
    expect(outside.flags).toEqual(outsideBefore)
  })

  it('ltime을 바꾸지 않는다', () => {
    const exit = makeExit([XLOCKS, XCLOSS], 7, 0)

    checkRoomExits(makeRoom(1, [exit]), 100)

    expect(exit.ltime).toBe(7)
    expect(exit.interval).toBe(0)
  })
})

describe('checkRoomExits — 불변 케이스', () => {
  it('능력 비트 없는 출구는 만료돼도 flags가 바뀌지 않는다', () => {
    const exit = makeExit([], 0, 0)
    const before = [...exit.flags]

    checkRoomExits(makeRoom(1, [exit]), 100)

    expect(exit.flags).toEqual(before)
  })

  it('출구 없는 방은 아무 일도 하지 않는다', () => {
    const room = makeRoom(1, [])

    expect(() => checkRoomExits(room, 100)).not.toThrow()
    expect(room.exits).toEqual([])
  })
})

describe('checkRoomExits — 만료 경계 (strict less-than, OQ2)', () => {
  it('ltime + interval == now면 바뀌지 않는다(OQ2 strict less-than)', () => {
    // interval 0: 문을 연 그 초(ltime == now)에 입장하면 문은 열린 채다.
    const exit = makeExit([XLOCKS, XCLOSS], 42, 0)

    checkRoomExits(makeRoom(1, [exit]), 42)

    expect(hasFlag(exit.flags, XLOCKD)).toBe(false)
    expect(hasFlag(exit.flags, XCLOSD)).toBe(false)
  })

  it('now = ltime + interval + 1이면 재설정한다', () => {
    const exit = makeExit([XCLOSS], 42, 0)

    checkRoomExits(makeRoom(1, [exit]), 43)

    expect(hasFlag(exit.flags, XCLOSD)).toBe(true)
  })

  it('now < ltime + interval이면 바뀌지 않는다', () => {
    const exit = makeExit([XLOCKS], 10, 5)

    checkRoomExits(makeRoom(1, [exit]), 14)

    expect(hasFlag(exit.flags, XLOCKD)).toBe(false)
    expect(hasFlag(exit.flags, XCLOSD)).toBe(false)
  })
})
