import { describe, expect, it, vi } from 'vitest'
import { CARETAKER } from '../combat/constants.js'
import { DWARF, ELF } from '../items/flags.js'
import { LIGHTSOURCE } from '../items/taxonomy.js'
import { F_SET, OLIGHT, PBLIND, PLIGHT } from './hexFlags.js'
import { RDARKN, RDARKR } from './roomFlags.js'
import {
  SIGHT_CARETAKER_CLASS,
  hasLight,
  isRoomDark,
  judgeSight,
  type LightCandidate,
  type SightTraits,
} from './roomSight.js'

const EMPTY_HEX = '0000000000000000'

/** 방 비트 하나를 켠 8바이트 number[]를 만든다(RoomNode.flags 표현). */
function roomFlagsWith(...bits: number[]): number[] {
  const flags = new Array<number>(8).fill(0)
  for (const bit of bits) {
    const idx = Math.floor(bit / 8)
    flags[idx] = (flags[idx] ?? 0) | (1 << (bit % 8))
  }
  return flags
}

function candidate(over: Partial<LightCandidate>): LightCandidate {
  return { flags: EMPTY_HEX, type: 5, shotscur: 0, ...over }
}

const HUMAN_TRAITS: SightTraits = { race: 0, charClass: 9, hasLight: false }
const BLIND_FLAGS = F_SET(EMPTY_HEX, PBLIND)

describe('isRoomDark', () => {
  it.each([0, 12, 23])('RDARKR 방은 %i시에도 어둡다', (hour) => {
    expect(isRoomDark(roomFlagsWith(RDARKR), hour)).toBe(true)
  })

  it.each([21, 23, 0, 5])('RDARKN 방은 밤 %i시에 어둡다', (hour) => {
    expect(isRoomDark(roomFlagsWith(RDARKN), hour)).toBe(true)
  })

  it.each([6, 12, 20])('RDARKN 방은 %i시에 밝다', (hour) => {
    expect(isRoomDark(roomFlagsWith(RDARKN), hour)).toBe(false)
  })

  it.each([0, 5, 12, 23])('어둠 비트가 없으면 %i시에도 밝다', (hour) => {
    expect(isRoomDark(roomFlagsWith(), hour)).toBe(false)
    expect(isRoomDark([], hour)).toBe(false)
  })
})

describe('hasLight (착용 후보만 넘긴다는 계약)', () => {
  it('착용한 OLIGHT 갑옷(type 5)은 빛이다', () => {
    expect(hasLight(EMPTY_HEX, [candidate({ flags: F_SET(EMPTY_HEX, OLIGHT), type: 5 })])).toBe(
      true,
    )
  })

  it('착용한 OLIGHT LIGHTSOURCE는 shotscur 0이면 빛이 없다', () => {
    expect(
      hasLight(EMPTY_HEX, [
        candidate({ flags: F_SET(EMPTY_HEX, OLIGHT), type: LIGHTSOURCE, shotscur: 0 }),
      ]),
    ).toBe(false)
  })

  it('착용한 OLIGHT LIGHTSOURCE는 shotscur 1이면 빛이다', () => {
    expect(
      hasLight(EMPTY_HEX, [
        candidate({ flags: F_SET(EMPTY_HEX, OLIGHT), type: LIGHTSOURCE, shotscur: 1 }),
      ]),
    ).toBe(true)
  })

  it('OLIGHT가 아닌 착용 후보는 빛이 아니다', () => {
    expect(hasLight(EMPTY_HEX, [candidate({ type: LIGHTSOURCE, shotscur: 5 })])).toBe(false)
  })

  it('후보 수집은 호출자 몫이다 — 미착용 OLIGHT는 후보에서 빠지므로 빛이 없다', () => {
    // equipped: false 물건은 호출자가 거른다. hasLight는 넘어온 후보를 모두 착용품으로 본다.
    const inventory = [{ flags: F_SET(EMPTY_HEX, OLIGHT), type: 5, shotscur: 0, equipped: false }]
    const equipped = inventory.filter((o) => o.equipped)
    expect(hasLight(EMPTY_HEX, equipped)).toBe(false)
  })

  it('PLIGHT만 있어도 빛이다', () => {
    expect(hasLight(F_SET(EMPTY_HEX, PLIGHT), [])).toBe(true)
  })

  it('후보도 PLIGHT도 없으면 빛이 없다', () => {
    expect(hasLight(EMPTY_HEX, [])).toBe(false)
  })
})

describe('judgeSight', () => {
  const never = (): boolean => false

  it('실명이면 밝은 방에서도 blind이고 anyOccupantLit을 부르지 않는다', () => {
    const anyOccupantLit = vi.fn(() => true)
    expect(
      judgeSight({
        observerFlags: BLIND_FLAGS,
        observerTraits: () => HUMAN_TRAITS,
        roomDark: false,
        anyOccupantLit,
      }),
    ).toBe('blind')
    expect(anyOccupantLit).not.toHaveBeenCalled()
  })

  it('실명이면 본인 빛이 있어도 blind다', () => {
    expect(
      judgeSight({
        observerFlags: BLIND_FLAGS,
        observerTraits: () => ({ ...HUMAN_TRAITS, hasLight: true }),
        roomDark: true,
        anyOccupantLit: never,
      }),
    ).toBe('blind')
  })

  it('밝은 방이면 clear이고 anyOccupantLit을 부르지 않는다', () => {
    const anyOccupantLit = vi.fn(() => false)
    expect(
      judgeSight({
        observerFlags: EMPTY_HEX,
        observerTraits: () => HUMAN_TRAITS,
        roomDark: false,
        anyOccupantLit,
      }),
    ).toBe('clear')
    expect(anyOccupantLit).not.toHaveBeenCalled()
  })

  it('어두운 방에서 본인 빛이 있으면 clear이고 anyOccupantLit을 부르지 않는다', () => {
    const anyOccupantLit = vi.fn(() => false)
    expect(
      judgeSight({
        observerFlags: EMPTY_HEX,
        observerTraits: () => ({ ...HUMAN_TRAITS, hasLight: true }),
        roomDark: true,
        anyOccupantLit,
      }),
    ).toBe('clear')
    expect(anyOccupantLit).not.toHaveBeenCalled()
  })

  it('어두운 방에서 다른 점유자 빛이 있으면 clear다', () => {
    const anyOccupantLit = vi.fn(() => true)
    expect(
      judgeSight({
        observerFlags: EMPTY_HEX,
        observerTraits: () => HUMAN_TRAITS,
        roomDark: true,
        anyOccupantLit,
      }),
    ).toBe('clear')
    expect(anyOccupantLit).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['ELF', ELF],
    ['DWARF', DWARF],
  ])('어두운 방에서 %s는 clear다', (_name, race) => {
    expect(
      judgeSight({
        observerFlags: EMPTY_HEX,
        observerTraits: () => ({ race, charClass: 1, hasLight: false }),
        roomDark: true,
        anyOccupantLit: never,
      }),
    ).toBe('clear')
  })

  it.each([10, 12])('어두운 방에서 class %i는 clear다', (charClass) => {
    expect(
      judgeSight({
        observerFlags: EMPTY_HEX,
        observerTraits: () => ({ race: 0, charClass, hasLight: false }),
        roomDark: true,
        anyOccupantLit: never,
      }),
    ).toBe('clear')
  })

  it('어두운 방에서 HUMAN·class 9·빛 없음이면 dark다', () => {
    expect(
      judgeSight({
        observerFlags: EMPTY_HEX,
        observerTraits: () => HUMAN_TRAITS,
        roomDark: true,
        anyOccupantLit: never,
      }),
    ).toBe('dark')
  })
})

describe('judgeSight — 필요할 때만 구한다', () => {
  it.each([
    ['실명', BLIND_FLAGS, true],
    ['밝은 방', EMPTY_HEX, false],
  ])('%s이면 관찰자의 시야 특성을 구하지 않는다', (_name, observerFlags, roomDark) => {
    const observerTraits = vi.fn(() => HUMAN_TRAITS)
    judgeSight({ observerFlags, observerTraits, roomDark, anyOccupantLit: () => false })
    expect(observerTraits).not.toHaveBeenCalled()
  })

  it.each([
    ['ELF', { ...HUMAN_TRAITS, race: ELF }],
    ['DWARF', { ...HUMAN_TRAITS, race: DWARF }],
    ['CARETAKER', { ...HUMAN_TRAITS, charClass: CARETAKER }],
  ])('어두운 방에서 %s는 anyOccupantLit을 부르지 않는다', (_name, traits) => {
    const anyOccupantLit = vi.fn(() => true)
    judgeSight({
      observerFlags: EMPTY_HEX,
      observerTraits: () => traits,
      roomDark: true,
      anyOccupantLit,
    })
    expect(anyOccupantLit).not.toHaveBeenCalled()
  })
})

describe('SIGHT_CARETAKER_CLASS', () => {
  it('combat/constants.ts의 CARETAKER와 같다', () => {
    expect(SIGHT_CARETAKER_CLASS).toBe(CARETAKER)
  })
})
