import { describe, it, expect } from 'vitest'
import { MONEY } from './taxonomy.js'
import {
  GOLD_DROP_FLAGS,
  GOLD_DROP_KEYS,
  GOLD_DROP_PROPERTIES,
  makeMoneyItem,
} from './moneyItem.js'

/**
 * 금화 바닥 아이템 생성기 — 오라클 `load_obj(0)` 뒤 이름 `%d냥`·value만 덮어쓰는 동작(command2.c:1466-1468,
 * creature.c:325-327)을 고정한다. 템플릿 0과의 일치 교차 테스트는 `combat/deathDistribution.test.ts`가 지킨다.
 */

describe('makeMoneyItem', () => {
  it('금화 템플릿 속성에 이름 `N냥`·value=N·빈 contains를 채운다', () => {
    const item = makeMoneyItem(37, 'drop:abc')

    expect(item).toEqual({
      ...GOLD_DROP_PROPERTIES,
      instanceId: 'drop:abc',
      name: '37냥',
      value: 37,
      keys: ['동전', '돈', '금'],
      contains: [],
    })
    expect(item.type).toBe(MONEY)
    expect(item.flags).toBe(GOLD_DROP_FLAGS)
    expect(item.use_output).toBe('번쩍이는 동전이 있습니다')
  })

  it('별칭은 호출마다 새 배열이다(상수를 공유하지 않는다)', () => {
    const a = makeMoneyItem(1, 'a')
    const b = makeMoneyItem(1, 'b')

    expect(a.keys).not.toBe(GOLD_DROP_KEYS)
    expect(a.keys).not.toBe(b.keys)
    expect(a.contains).not.toBe(b.contains)
  })
})
