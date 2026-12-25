import { describe, it, expect, vi } from 'vitest'
import { mobBuyPrice } from 'shared'
import { flagsHex, makeCreature } from '../../world/roomFixtures.testutil.js'
import { MPURIT } from '../../world/hexFlags.js'
import { MERCHANT_MESSAGES } from '../merchantGates.js'
import {
  actor,
  DAGGER,
  OBSERVER,
  POTION,
  ruleError,
  seller,
  setupMerchant,
} from './merchantCommand.testutil.js'

/**
 * item:merchant 선택(list) 흐름 — 스펙 §3.2(c10:597). 판정 표 → 판매 항목(슬롯 순서, 해석 실패 칸 null, 가격
 * `mobBuyPrice(value)`) → 본인에게 `merchant:list`. 상태·관찰 통지는 없다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

describe('선택 list — 성공', () => {
  it('merchant:list{merchant, items}를 슬롯 순서로 싣고 해석 실패 칸은 null이다', () => {
    const h = setupMerchant()

    const events = h.run({ action: 'list', merchant: '문주' })

    expect(events).toEqual([
      {
        type: 'merchant:list',
        merchant: '문주',
        items: [
          { name: DAGGER.name, price: mobBuyPrice(DAGGER.value) },
          null,
          { name: POTION.name, price: mobBuyPrice(POTION.value) },
        ],
      },
    ])
    // 단검 값 5는 최소 가격 10으로 올라간다(max(10, value)).
    expect(mobBuyPrice(DAGGER.value)).toBe(10)
  })

  it('관찰 통지·상태 변경·dirty 마킹이 없다', () => {
    const h = setupMerchant({ character: { gold: 500 } })

    h.run({ action: 'list', merchant: '문주' })

    expect(h.observedBy(OBSERVER)).toEqual([])
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.marks).toEqual([])
    expect(h.live().character.gold).toBe(500)
    expect(h.live().inventory).toEqual([])
  })

  it('target·ordinal을 무시한다', () => {
    const h = setupMerchant()

    const events = h.run({ action: 'list', merchant: '문주', target: '없는물건', ordinal: 9 })

    expect(events[0]?.type).toBe('merchant:list')
  })

  it('몬스터 서수로 같은 이름의 두 번째 몬스터를 고른다', () => {
    const second = makeCreature('crt-2', '문주', { flags: flagsHex(MPURIT), carry: [20] })
    const h = setupMerchant({ creatures: [seller(), second] })

    const events = h.run({ action: 'list', merchant: '문주', merchantOrdinal: 2 })

    expect(events).toEqual([
      { type: 'merchant:list', merchant: '문주', items: [{ name: '회복약', price: 100 }] },
    ])
  })
})

describe('선택 list — 거부(4단계)', () => {
  it('1. 몬스터 인자 없음 → "누구의 물건을 봅니까?"', () => {
    const h = setupMerchant()

    expect(h.run({ action: 'list' })).toEqual([ruleError(MERCHANT_MESSAGES.listWho)])
  })

  it('2. 몬스터 미해석 → "그런 사람은 없습니다."', () => {
    const h = setupMerchant()

    expect(h.run({ action: 'list', merchant: '없는놈' })).toEqual([
      ruleError(MERCHANT_MESSAGES.listNoSuchPerson),
    ])
  })

  it('3. MPURIT 아님 → "{M}는 아무것도 없습니다."', () => {
    const h = setupMerchant({ creatures: [makeCreature('crt-3', '문지기', { carry: [10] })] })

    expect(h.run({ action: 'list', merchant: '문지기' })).toEqual([
      ruleError(MERCHANT_MESSAGES.listNotMerchant('문지기')),
    ])
  })

  it('4. 판매 항목 없음 → "{M}은 팔 물건이 없습니다."', () => {
    const h = setupMerchant({ creatures: [seller({ carry: [0, 0, 0] })] })

    expect(h.run({ action: 'list', merchant: '문주' })).toEqual([
      ruleError(MERCHANT_MESSAGES.listNoStock('문주')),
    ])
  })

  it('거부해도 관찰 통지·dirty 마킹이 없다', () => {
    const h = setupMerchant()

    h.run({ action: 'list', merchant: '없는놈' })

    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.marks).toEqual([])
  })

  it('라이브 엔트리가 없으면 error{internal}이다', () => {
    const h = setupMerchant()
    h.liveRegistry.remove(actor.characterId)

    const events = h.run({ action: 'list', merchant: '문주' })

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: 'm1' })
  })
})
