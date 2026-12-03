import { describe, it, expect, vi } from 'vitest'
import type { ObjectInstance } from 'shared'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import {
  logInventoryIntegrity,
  MAX_LOGGED_ITEMS,
  reportInventoryIntegrity,
} from './inventoryIntegrityLog.js'

/**
 * inventoryIntegrityLog — 세션 진입 진단 결과를 종류별 경고 1건으로 남기는 형식(스펙 §3.5 G3).
 *
 * 종류별 1건·항목 상한 20·`count`는 전체 개수·빈 목록 무로그를 고정하고, 진단·로그를 묶은
 * `reportInventoryIntegrity`가 어떤 예외도 밖으로 던지지 않음을 고정한다.
 */

const CHARACTER_ID = 'char-1'

function invalidSlotItems(n: number): ObjectInstance[] {
  return Array.from({ length: n }, (_, i) =>
    makeObjectInstance({ _id: `w${i}`, objnum: 900 + i, equipped: true, slot: null }),
  )
}

describe('logInventoryIntegrity', () => {
  it('착용 slot 무효 인스턴스를 warn 1건으로 남긴다', () => {
    const warn = vi.fn()
    const broken = makeObjectInstance({ _id: 'w0', objnum: 100, equipped: true, slot: -1 })

    logInventoryIntegrity({ warn }, CHARACTER_ID, { invalidSlot: [broken] })

    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toEqual({
      characterId: CHARACTER_ID,
      count: 1,
      items: [{ _id: 'w0', objnum: 100, slot: -1 }],
    })
  })

  it('목록이 비면 로그를 내지 않는다', () => {
    const warn = vi.fn()

    logInventoryIntegrity({ warn }, CHARACTER_ID, { invalidSlot: [] })

    expect(warn).not.toHaveBeenCalled()
  })

  it('25건이면 items는 앞 20개, count는 25다', () => {
    const warn = vi.fn()
    const items = invalidSlotItems(25)

    logInventoryIntegrity({ warn }, CHARACTER_ID, { invalidSlot: items })

    expect(MAX_LOGGED_ITEMS).toBe(20)
    const fields = warn.mock.calls[0]?.[0] as { count: number; items: { _id: string }[] }
    expect(fields.count).toBe(25)
    expect(fields.items).toHaveLength(20)
    expect(fields.items.map((i) => i._id)).toEqual(items.slice(0, 20).map((i) => i._id))
  })

  it('항목에는 _id·objnum·slot만 싣는다(인스턴스 전체 문서·소유자 식별자 제외)', () => {
    const warn = vi.fn()

    logInventoryIntegrity({ warn }, CHARACTER_ID, { invalidSlot: invalidSlotItems(1) })

    const fields = warn.mock.calls[0]?.[0] as { items: Record<string, unknown>[] }
    expect(Object.keys(fields.items[0] ?? {}).sort()).toEqual(['_id', 'objnum', 'slot'])
  })
})

describe('reportInventoryIntegrity', () => {
  it('진단 결과를 경고로 남긴다 — 템플릿 번호가 미지여도 미해석 경고는 없다', () => {
    const logger = { warn: vi.fn(), error: vi.fn() }
    const inventory = [
      makeObjectInstance({ objnum: 999 }),
      makeObjectInstance({ objnum: 100, equipped: true, slot: null }),
    ]

    reportInventoryIntegrity(logger, CHARACTER_ID, inventory)

    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('정상 인벤토리면 로그가 없다', () => {
    const logger = { warn: vi.fn(), error: vi.fn() }

    reportInventoryIntegrity(logger, CHARACTER_ID, [makeObjectInstance({ objnum: 100 })])

    expect(logger.warn).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('logger.warn이 던지면 삼키고 { err, step, characterId } error 로그 1건을 남긴다', () => {
    const logger = {
      warn: vi.fn(() => {
        throw new Error('로거 실패')
      }),
      error: vi.fn(),
    }

    expect(() =>
      reportInventoryIntegrity(logger, CHARACTER_ID, [
        makeObjectInstance({ equipped: true, slot: null }),
      ]),
    ).not.toThrow()
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error.mock.calls[0]?.[0]).toMatchObject({
      step: 'inventoryIntegrity',
      characterId: CHARACTER_ID,
    })
    expect(logger.error.mock.calls[0]?.[0]).toHaveProperty('err', expect.any(Error))
  })

  it('인벤토리 순회가 던지고 error 로거까지 던져도 던지지 않는다', () => {
    const logger = {
      warn: vi.fn(),
      error: vi.fn(() => {
        throw new Error('로거 실패')
      }),
    }
    const broken = new Proxy([] as ObjectInstance[], {
      get() {
        throw new Error('인벤토리 손상')
      },
    })

    expect(() => reportInventoryIntegrity(logger, CHARACTER_ID, broken)).not.toThrow()
    expect(logger.warn).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledTimes(1)
  })
})
