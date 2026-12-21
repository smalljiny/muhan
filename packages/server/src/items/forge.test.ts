import { describe, it, expect } from 'vitest'
import { FORGE_TEXT, type ItemInstance, type ForgeVariant } from 'shared'
import { F_ISSET } from '../world/hexFlags.js'
import { RFORGE } from '../world/roomFlags.js'
import { flagsHex, makeItem, roomFlags } from '../world/roomFixtures.testutil.js'
import { ONSHAT } from './flags.js'
import {
  FORGE_RECIPES,
  FORGE_TEMPLATE_BASE,
  NEWFORGE_ROOM_ID,
  craftForgedItem,
  forgeCost,
  isForgeClassBarred,
  judgeForgeRoom,
} from './forge.js'

/**
 * 대장간 순수 판정·재료 표 — 원본 `forge`·`select_arm`(command7.c:669-861)과
 * `newforge`·`select_newarm`(:871-1103)의 표를 줄 번호와 함께 고정한다.
 */

/** hex flags에서 세팅된 비트 집합(0~63). */
function setBits(hex: string): number[] {
  return Array.from({ length: 64 }, (_, b) => b).filter((b) => F_ISSET(hex, b))
}

/** 템플릿 900(무명도)을 닮은 입력 물건 — ndice 4·sdice 0·pdice 3·ONSHAT(41)만. */
function templateItem(): ItemInstance {
  return makeItem('forge:t', '무명도', flagsHex(ONSHAT), [], {
    value: 100000,
    weight: 5,
    adjustment: 10,
    shotsmax: 1,
    shotscur: 1,
    ndice: 4,
    pdice: 3,
    wearflag: 20,
  })
}

/** 방 flags(8바이트) — 주어진 비트만 세팅. */
function roomWith(roomId: number, bits: readonly number[]) {
  return { roomId, flags: roomFlags(...bits) }
}

describe('FORGE_RECIPES 재료 표', () => {
  it('제련 재료 1~3은 sdice·값·플래그를 원본대로 갖는다', () => {
    expect(FORGE_RECIPES.forge.materials).toEqual([
      // command7.c:742-745
      { sdice: 3, cost: 50000, flags: [] },
      // command7.c:746-749
      { sdice: 4, cost: 200000, flags: [] },
      // command7.c:750-764 — OCLSEL·OASSNO·OBARBO·OFIGHO·ORNGRO·OTHIEO
      { sdice: 5, cost: 300000, flags: [31, 32, 33, 35, 38, 39] },
    ])
  })

  it('무기만들기 재료 1~3은 ndice·sdice·pdice·값·OENCHA를 원본대로 갖는다', () => {
    expect(FORGE_RECIPES.newforge.materials).toEqual([
      // command7.c:964-969
      { ndice: 4, sdice: 5, pdice: 5, cost: 1000000, flags: [14] },
      // command7.c:971-976
      { ndice: 5, sdice: 5, pdice: 5, cost: 2000000, flags: [14] },
      // command7.c:978-983
      { ndice: 6, sdice: 5, pdice: 5, cost: 3000000, flags: [14] },
    ])
  })
})

describe('FORGE_RECIPES 담금질 표', () => {
  it('제련 담금질 1~5', () => {
    expect(FORGE_RECIPES.forge.tempers).toEqual([
      { shots: 100, cost: 50000 }, // command7.c:781-784
      { shots: 200, cost: 200000 }, // command7.c:786-789
      { shots: 300, cost: 500000 }, // command7.c:791-794
      { shots: 400, cost: 1000000 }, // command7.c:796-799
      { shots: 500, cost: 2000000 }, // command7.c:801-804
    ])
  })

  it('무기만들기 담금질 1~5 — 메뉴(100·300·500·700·900번)가 아니라 코드 수치(D9)', () => {
    expect(FORGE_RECIPES.newforge.tempers).toEqual([
      { shots: 100, cost: 1000000 }, // command7.c:1005-1008
      { shots: 200, cost: 2000000 }, // command7.c:1010-1013
      { shots: 300, cost: 3000000 }, // command7.c:1016-1019
      { shots: 400, cost: 4000000 }, // command7.c:1022-1025
      { shots: 500, cost: 5000000 }, // command7.c:1028-1031
    ])
  })

  it('템플릿 기준 번호와 무기만들기 방 번호', () => {
    expect(FORGE_TEMPLATE_BASE).toBe(900) // command7.c:722
    expect(NEWFORGE_ROOM_ID).toBe(611) // command7.c:892
  })
})

describe('forgeCost', () => {
  it('제련 경계 — (1,1) 100,000 · (3,5) 2,300,000', () => {
    expect(forgeCost('forge', 1, 1)).toBe(100000)
    expect(forgeCost('forge', 3, 5)).toBe(2300000)
  })

  it('무기만들기 경계 — (1,1) 2,000,000 · (3,5) 8,000,000', () => {
    expect(forgeCost('newforge', 1, 1)).toBe(2000000)
    expect(forgeCost('newforge', 3, 5)).toBe(8000000)
  })

  it('표 밖 선택은 RangeError', () => {
    expect(() => forgeCost('forge', 0, 1)).toThrow(RangeError)
    expect(() => forgeCost('forge', 4, 1)).toThrow(RangeError)
    expect(() => forgeCost('newforge', 1, 0)).toThrow(RangeError)
    expect(() => forgeCost('newforge', 1, 6)).toThrow(RangeError)
  })
})

describe('craftForgedItem', () => {
  it('제련 재료 3 — flags 비트가 정확히 {31,32,33,35,38,39} ∪ 템플릿 {41}', () => {
    const out = craftForgedItem(templateItem(), 'forge', { material: 3, temper: 1 }, '용검')
    expect(setBits(out.flags)).toEqual([31, 32, 33, 35, 38, 39, 41])
    expect(out.sdice).toBe(5)
  })

  it.each([1, 2])('제련 재료 %i은 템플릿 flags 그대로', (material) => {
    const out = craftForgedItem(templateItem(), 'forge', { material, temper: 1 }, '용검')
    expect(setBits(out.flags)).toEqual([41])
  })

  it.each([
    [1, 3],
    [2, 4],
    [3, 5],
  ])('제련 재료 %i → sdice %i, ndice·pdice는 템플릿 값(4·3)', (material, sdice) => {
    const out = craftForgedItem(templateItem(), 'forge', { material, temper: 1 }, '용검')
    expect([out.ndice, out.sdice, out.pdice]).toEqual([4, sdice, 3])
  })

  it.each([
    [1, 4],
    [2, 5],
    [3, 6],
  ])('무기만들기 재료 %i → %id5+5, flags는 템플릿 ∪ {14}', (material, ndice) => {
    const out = craftForgedItem(templateItem(), 'newforge', { material, temper: 1 }, '용검')
    expect([out.ndice, out.sdice, out.pdice]).toEqual([ndice, 5, 5])
    expect(setBits(out.flags)).toEqual([14, 41])
  })

  it.each([1, 2, 3, 4, 5])('담금질 %i → shotsmax = shotscur = 100 × n(두 명령)', (temper) => {
    for (const variant of ['forge', 'newforge'] as const) {
      const out = craftForgedItem(templateItem(), variant, { material: 1, temper }, '용검')
      expect(out.shotsmax).toBe(100 * temper)
      expect(out.shotscur).toBe(100 * temper)
    }
  })

  it('무기만들기 담금질 2 → 200(메뉴 "300번"과 다름, D9)', () => {
    // command7.c:1011-1012
    const out = craftForgedItem(templateItem(), 'newforge', { material: 1, temper: 2 }, '용검')
    expect(out.shotsmax).toBe(200)
    expect(out.shotscur).toBe(200)
  })

  it('이름을 덮어쓰고 나머지 필드는 템플릿 값을 둔다', () => {
    const item = templateItem()
    const out = craftForgedItem(item, 'forge', { material: 2, temper: 3 }, '나의 검')
    expect(out.name).toBe('나의 검')
    const { name: _n, sdice: _s, shotsmax: _m, shotscur: _c, ...rest } = out
    const { name: _n2, sdice: _s2, shotsmax: _m2, shotscur: _c2, ...restIn } = item
    expect(rest).toEqual(restIn)
  })

  it('입력 객체를 바꾸지 않고 새 객체를 만든다', () => {
    const item = Object.freeze(templateItem())
    const snapshot = structuredClone(item)
    const out = craftForgedItem(item, 'newforge', { material: 3, temper: 5 }, '용검')
    expect(out).not.toBe(item)
    expect(out.keys).not.toBe(item.keys)
    expect(out.contains).not.toBe(item.contains)
    expect(item).toEqual(snapshot)
  })

  it('표 밖 선택은 RangeError', () => {
    expect(() =>
      craftForgedItem(templateItem(), 'forge', { material: 0, temper: 1 }, '용검'),
    ).toThrow(RangeError)
  })
})

describe('isForgeClassBarred', () => {
  it('제련은 CLERIC(3)·MAGE(5)·PALADIN(6)만 true — command7.c:751', () => {
    const barred = Array.from({ length: 16 }, (_, c) => c).filter((c) =>
      isForgeClassBarred(c, 'forge'),
    )
    expect(barred).toEqual([3, 5, 6])
  })

  it('무기만들기는 0~15 전부 false', () => {
    for (let c = 0; c < 16; c++) expect(isForgeClassBarred(c, 'newforge')).toBe(false)
  })
})

describe('judgeForgeRoom', () => {
  const variants: readonly ForgeVariant[] = ['forge', 'newforge']

  it.each(variants)('RFORGE 없음 → 대장간 아님(%s, command7.c:683·887)', (variant) => {
    expect(judgeForgeRoom(roomWith(1042, []), variant)).toEqual({
      ok: false,
      message: FORGE_TEXT.notForge,
    })
  })

  it('RFORGE + 1042 → 제련 통과, 무기만들기 거부(command7.c:892-895)', () => {
    const room = roomWith(1042, [RFORGE])
    expect(judgeForgeRoom(room, 'forge')).toEqual({ ok: true })
    expect(judgeForgeRoom(room, 'newforge')).toEqual({
      ok: false,
      message: FORGE_TEXT.cannotMakeHere,
    })
  })

  it.each(variants)('RFORGE + 611 → 통과(%s)', (variant) => {
    expect(judgeForgeRoom(roomWith(611, [RFORGE]), variant)).toEqual({ ok: true })
  })

  it.each(variants)('RFORGE 없는 611 → 대장간 아님이 먼저(%s, E1 → E2)', (variant) => {
    expect(judgeForgeRoom(roomWith(611, [34, 36]), variant)).toEqual({
      ok: false,
      message: FORGE_TEXT.notForge,
    })
  })

  it('RFORGE 비트는 35(mtype.h:336)', () => {
    expect(RFORGE).toBe(35)
  })
})
