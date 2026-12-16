import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { ExitEdge, RoomNode } from 'shared'
import { intInRangeArb } from 'shared/property/arbitraries.testutil'
import { hasFlag, setFlag, XLOCKD, XCLOSD, XLOCKS, XCLOSS } from './door.js'
import { checkRoomExits } from './checkExits.js'

/**
 * checkRoomExits property 테스트 — 입장 시 출구 재설정(room.c:469)의 불변식.
 *
 * - 멱등: 같은 now로 두 번 불러도 한 번 부른 결과와 같다.
 * - 단조: 재설정은 비트를 세팅만 하고 지우지 않는다.
 * - 능력 없는 출구: XLOCKS·XCLOSS가 모두 없으면 flags가 바뀌지 않는다.
 * - 만료 XLOCKS: XLOCKD ∧ XCLOSD가 동시에 세팅된다(잠겼지만 열린 모순 없음).
 *
 * in-place mutation 주의: checkRoomExits는 exit.flags를 in-place 변경하므로 실행마다 새
 * fixture를 만든다(공유 금지).
 */

function makeRoom(exits: ExitEdge[]): RoomNode {
  return {
    roomId: 1,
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

function makeExit(bits: number[], ltime: number, interval: number): ExitEdge {
  const flags = [0, 0, 0, 0]
  for (const bit of bits) setFlag(flags, bit)
  return { name: '문', targetRoomId: 100, flags, key: 0, ltime, interval }
}

// 출구 flags 4바이트 — 임의 비트 조합(능력·상태 비트가 섞이도록).
const flagsArb = fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 4, maxLength: 4 })
const ltimeArb = intInRangeArb(0, 100000)
const intervalArb = intInRangeArb(0, 3600)
const nowArb = intInRangeArb(0, 200000)
const deltaArb = intInRangeArb(1, 1000) // >=1 → strict less-than 만료 보장

function exitFrom(flags: number[], ltime: number, interval: number): ExitEdge {
  return { name: '문', targetRoomId: 100, flags: [...flags], key: 0, ltime, interval }
}

describe('checkRoomExits — 불변식 (property)', () => {
  it('멱등이다(두 번 불러도 한 번 부른 결과와 같다)', () => {
    fc.assert(
      fc.property(flagsArb, ltimeArb, intervalArb, nowArb, (flags, ltime, interval, now) => {
        const once = exitFrom(flags, ltime, interval)
        const twice = exitFrom(flags, ltime, interval)
        checkRoomExits(makeRoom([once]), now)
        checkRoomExits(makeRoom([twice]), now)
        checkRoomExits(makeRoom([twice]), now)
        expect(twice.flags).toEqual(once.flags)
      }),
    )
  })

  it('비트를 지우지 않는다(이전에 세팅된 비트는 모두 남는다)', () => {
    fc.assert(
      fc.property(flagsArb, ltimeArb, intervalArb, nowArb, (flags, ltime, interval, now) => {
        const exit = exitFrom(flags, ltime, interval)
        checkRoomExits(makeRoom([exit]), now)
        exit.flags.forEach((byte, i) => {
          const before = flags[i] ?? 0
          expect(byte & before).toBe(before)
        })
      }),
    )
  })

  it('XLOCKS·XCLOSS가 없는 출구는 flags가 바뀌지 않는다', () => {
    fc.assert(
      fc.property(flagsArb, ltimeArb, intervalArb, nowArb, (flags, ltime, interval, now) => {
        const exit = exitFrom(flags, ltime, interval)
        // 능력 비트를 지운 입력을 만든다(테스트 입력 구성용 — 판정 대상과 무관).
        const mask = makeExit([XLOCKS, XCLOSS], 0, 0).flags
        exit.flags = exit.flags.map((b, i) => b & ~(mask[i] ?? 0))
        const before = [...exit.flags]
        checkRoomExits(makeRoom([exit]), now)
        expect(exit.flags).toEqual(before)
      }),
    )
  })

  it('만료된 XLOCKS 출구는 XLOCKD ∧ XCLOSD가 동시에 세팅된다', () => {
    fc.assert(
      fc.property(ltimeArb, intervalArb, deltaArb, (ltime, interval, delta) => {
        const exit = makeExit([XLOCKS], ltime, interval)
        checkRoomExits(makeRoom([exit]), ltime + interval + delta)
        expect(hasFlag(exit.flags, XLOCKD)).toBe(true)
        expect(hasFlag(exit.flags, XCLOSD)).toBe(true)
      }),
    )
  })

  it('미만료(now == ltime + interval) 출구는 바뀌지 않는다', () => {
    fc.assert(
      fc.property(ltimeArb, intervalArb, (ltime, interval) => {
        const exit = makeExit([XLOCKS, XCLOSS], ltime, interval)
        checkRoomExits(makeRoom([exit]), ltime + interval)
        expect(hasFlag(exit.flags, XLOCKD)).toBe(false)
        expect(hasFlag(exit.flags, XCLOSD)).toBe(false)
      }),
    )
  })
})
