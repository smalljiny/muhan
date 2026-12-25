import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import { hasFlag, XINVIS, XNOSEE, XSECRT } from './door.js'
import { F_ISSET, MHIDDN, MINVIS, OHIDDN, OINVIS, PDMINV, PHIDDN, PINVIS } from './hexFlags.js'
import {
  exitFlags,
  flagsHex,
  makeCreature,
  makeExit,
  makeItem,
  makeRoom,
  roomFlags,
} from './roomFixtures.testutil.js'
import { RPTRAK } from './roomFlags.js'
import { type SearchFind, collectSearchFinds, recordTrack } from './searchTrack.js'

/**
 * 검색 후보 굴림·흔적 기록 property(스펙 §3.10, command5.c:591-631·command2.c:495-496).
 *
 * 임의의 방(출구·바닥 물건·몬스터 플래그, 점유자 PHIDDN·PINVIS·PDMINV)·확률·PDINVI·굴림 열에 대해
 * - roll 호출 수 = XSECRT 출구 수(XNOSEE·XINVIS 포함) + OHIDDN 바닥 물건 수 + 본인 외 PHIDDN·!PDMINV 사람 수
 *   + 살아 있는 MHIDDN 몬스터 수
 * - finds는 후보 순서(exit → item → player → creature)의 부분열이다
 * - chance ≥ 100이면 보이는 후보 전부, chance ≤ 0이면 빈 배열이다
 * - 입력 방 노드는 호출 전 structuredClone과 깊게 같다
 * 를 확인한다. 후보·가시성 오라클은 원본 줄을 그대로 옮겨 테스트 안에 따로 둔다.
 */

const SEARCHER = 'me'

const occupantArb = fc.record({
  bits: fc.subarray([PHIDDN, PINVIS, PDMINV]),
  named: fc.boolean(),
})

const roomArb = fc.record({
  exitBits: fc.array(fc.subarray([XSECRT, XINVIS, XNOSEE]), { maxLength: 5 }),
  items: fc.array(fc.record({ bits: fc.subarray([OHIDDN, OINVIS]), nestedHidden: fc.boolean() }), {
    maxLength: 5,
  }),
  creatures: fc.array(
    fc.record({ bits: fc.subarray([MHIDDN, MINVIS]), hpcur: fc.integer({ min: 0, max: 3 }) }),
    { maxLength: 5 },
  ),
  others: fc.array(occupantArb, { maxLength: 5 }),
  searcherBits: fc.subarray([PHIDDN, PINVIS]),
})

type RoomSpec = typeof roomArb extends fc.Arbitrary<infer T> ? T : never

/** 임의 명세로 방과 점유자 리졸버를 만든다. 이름은 종류별로 유일하다. */
function buildRoom(spec: RoomSpec) {
  const room = makeRoom({
    exits: spec.exitBits.map((bits, i) => makeExit(`출구${i}`, exitFlags(...bits))),
    items: spec.items.map((it, i) =>
      makeItem(
        `i${i}`,
        `물건${i}`,
        flagsHex(...it.bits),
        it.nestedHidden ? [makeItem(`n${i}`, `속${i}`, flagsHex(OHIDDN))] : [],
      ),
    ),
    creatures: spec.creatures.map((c, i) =>
      makeCreature(`c${i}`, `몬스터${i}`, { flags: flagsHex(...c.bits), hpcur: c.hpcur }),
    ),
    occupants: new Set([SEARCHER, ...spec.others.map((_, i) => `p${i}`)]),
  })
  const flags = new Map<string, string>([[SEARCHER, flagsHex(...spec.searcherBits)]])
  const names = new Map<string, string>([[SEARCHER, '본인']])
  spec.others.forEach((o, i) => {
    flags.set(`p${i}`, flagsHex(...o.bits))
    if (o.named) names.set(`p${i}`, `사람${i}`)
  })
  return {
    room,
    resolveFlags: (id: string) => flags.get(id) ?? flagsHex(),
    resolveName: (id: string) => names.get(id),
  }
}

/** 오라클 후보 목록 — 굴림을 쓰는 후보와 그 후보가 보이는지(이름 해석 포함). */
function candidates(spec: RoomSpec, seesInvisible: boolean) {
  const seen = (invisible: boolean) => !invisible || seesInvisible
  const list: { find: SearchFind; visible: boolean }[] = []
  spec.exitBits.forEach((bits, i) => {
    const f = exitFlags(...bits)
    if (!hasFlag(f, XSECRT)) return // command5.c:593
    list.push({
      find: { kind: 'exit', name: `출구${i}` },
      visible: seen(hasFlag(f, XINVIS)) && !hasFlag(f, XNOSEE), // command5.c:594-595
    })
  })
  spec.items.forEach((it, i) => {
    const f = flagsHex(...it.bits)
    if (!F_ISSET(f, OHIDDN)) return // command5.c:604
    list.push({ find: { kind: 'item', name: `물건${i}` }, visible: seen(F_ISSET(f, OINVIS)) })
  })
  spec.others.forEach((o, i) => {
    const f = flagsHex(...o.bits)
    if (!F_ISSET(f, PHIDDN) || F_ISSET(f, PDMINV)) return // command5.c:614
    list.push({
      find: { kind: 'player', name: `사람${i}` },
      visible: o.named && seen(F_ISSET(f, PINVIS)), // command5.c:616
    })
  })
  spec.creatures.forEach((c, i) => {
    const f = flagsHex(...c.bits)
    if (c.hpcur <= 0 || !F_ISSET(f, MHIDDN)) return // command5.c:625
    list.push({ find: { kind: 'creature', name: `몬스터${i}` }, visible: seen(F_ISSET(f, MINVIS)) })
  })
  return list
}

/** room과 리졸버로 collectSearchFinds를 부르고, 순환 굴림 열을 vi.fn으로 감싸 호출 수를 센다. */
function run(spec: RoomSpec, chance: number, seesInvisible: boolean, rolls: readonly number[]) {
  const { room, resolveFlags, resolveName } = buildRoom(spec)
  const before = structuredClone(room)
  let i = 0
  const roll = vi.fn(() => rolls[i++ % rolls.length] ?? 1)
  const finds = collectSearchFinds(
    {
      exits: room.exits,
      items: room.items,
      creatures: room.creatures,
      occupants: [...room.occupants],
      searcherId: SEARCHER,
      seesInvisible,
      chance,
      resolveFlags,
      resolveName,
    },
    roll,
  )
  return { room, before, roll, finds }
}

function visibleFinds(spec: RoomSpec, sees: boolean): SearchFind[] {
  return candidates(spec, sees)
    .filter((c) => c.visible)
    .map((c) => c.find)
}

const chanceArb = fc.integer({ min: -10, max: 120 })
const rollsArb = fc.array(fc.integer({ min: 1, max: 100 }), { minLength: 1, maxLength: 20 })

describe('collectSearchFinds property', () => {
  it('roll 호출 수 = 후보 수(XNOSEE·XINVIS 비밀 출구 포함)', () => {
    fc.assert(
      fc.property(roomArb, chanceArb, fc.boolean(), rollsArb, (spec, chance, sees, rolls) => {
        const { roll } = run(spec, chance, sees, rolls)
        expect(roll).toHaveBeenCalledTimes(candidates(spec, sees).length)
      }),
    )
  })

  it('finds는 후보 순서의 부분열이고 보이는 후보만 담는다', () => {
    fc.assert(
      fc.property(roomArb, chanceArb, fc.boolean(), rollsArb, (spec, chance, sees, rolls) => {
        const { finds } = run(spec, chance, sees, rolls)
        const visible = visibleFinds(spec, sees)
        let cursor = 0
        for (const find of finds) {
          while (cursor < visible.length && !isSame(visible[cursor], find)) cursor++
          expect(cursor).toBeLessThan(visible.length)
          cursor++
        }
        // k번째 후보는 k번째 굴림을 쓴다 — 굴림에 성공하고 보이는 후보만 정확히 남는다.
        const expected = candidates(spec, sees)
          .filter((c, k) => c.visible && (rolls[k % rolls.length] ?? 1) <= chance)
          .map((c) => c.find)
        expect(finds).toEqual(expected)
      }),
    )
  })

  it('chance ≥ 100이면 보이는 후보 전부, chance ≤ 0이면 빈 배열', () => {
    fc.assert(
      fc.property(roomArb, fc.boolean(), rollsArb, fc.boolean(), (spec, sees, rolls, sure) => {
        const { finds } = run(spec, sure ? 100 : 0, sees, rolls)
        const visible = visibleFinds(spec, sees)
        expect(finds).toEqual(sure ? visible : [])
      }),
    )
  })

  it('입력 방 노드를 바꾸지 않는다', () => {
    fc.assert(
      fc.property(roomArb, chanceArb, fc.boolean(), rollsArb, (spec, chance, sees, rolls) => {
        const { room, before } = run(spec, chance, sees, rolls)
        expect(room).toEqual(before)
      }),
    )
  })
})

function isSame(a: SearchFind | undefined, b: SearchFind): boolean {
  return a !== undefined && a.kind === b.kind && a.name === b.name
}

describe('recordTrack property', () => {
  it('RPTRAK 방은 그대로, 그 밖의 방은 마지막 호출의 출구 이름', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.option(fc.string(), { nil: undefined }),
        fc.array(fc.string({ minLength: 1 }), { maxLength: 6 }),
        (rptrak, initial, names) => {
          const room = makeRoom({ flags: rptrak ? roomFlags(RPTRAK) : roomFlags(), track: initial })
          for (const name of names) recordTrack(room, name) // command2.c:495-496
          const last = names.at(-1)
          expect(room.track).toBe(rptrak || last === undefined ? initial : last)
        },
      ),
    )
  })
})
