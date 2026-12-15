import { describe, it, expect } from 'vitest'
import { toItemInstance, type RawItem } from './itemInstance.js'

// 19개 속성이 모두 다른 값을 갖는 raw 아이템 — 필드를 서로 바꿔 옮겨도 잡히게 한다.
function rawItem(name: string, contains: RawItem[] = []): RawItem {
  return {
    name,
    description: `${name} 설명`,
    keys: [name, '물건'],
    type: 3,
    value: 120,
    weight: 4,
    adjustment: 2,
    shotsmax: 10,
    shotscur: 7,
    ndice: 1,
    sdice: 6,
    pdice: 3,
    armor: 5,
    wearflag: 8,
    magicpower: 9,
    magicrealm: 11,
    special: 12,
    questnum: 13,
    flags: '0000000000200000',
    contains,
  }
}

const PROPERTY_KEYS = [
  'name',
  'description',
  'keys',
  'type',
  'value',
  'weight',
  'adjustment',
  'shotsmax',
  'shotscur',
  'ndice',
  'sdice',
  'pdice',
  'armor',
  'wearflag',
  'magicpower',
  'magicrealm',
  'special',
  'questnum',
  'flags',
] as const

describe('toItemInstance — id 규칙', () => {
  it('방 아이템은 `${방 id}:${경로}`, 중첩은 경로에 .<m>을 잇는다', () => {
    const item = toItemInstance(rawItem('상자', [rawItem('쪽지')]), '50', '0')
    expect(item.instanceId).toBe('50:0')
    expect(item.contains[0]?.instanceId).toBe('50:0.0')
  })

  it('몬스터 소지품은 `${몬스터 id}:i<n>`, 중첩은 .<m>, 2단 중첩도 잇는다', () => {
    const raw = rawItem('주머니', [rawItem('작은 주머니', [rawItem('구슬')]), rawItem('쪽지')])
    const item = toItemInstance(raw, '135:c0', 'i0')
    expect(item.instanceId).toBe('135:c0:i0')
    expect(item.contains.map((c) => c.instanceId)).toEqual(['135:c0:i0.0', '135:c0:i0.1'])
    expect(item.contains[0]?.contains[0]?.instanceId).toBe('135:c0:i0.0.0')
  })
})

describe('toItemInstance — 속성', () => {
  it('19개 속성을 raw와 같은 값으로 싣는다(중첩 포함)', () => {
    const child = rawItem('쪽지')
    const raw = rawItem('상자', [child])
    const item = toItemInstance(raw, '1', '0')
    for (const key of PROPERTY_KEYS) {
      expect(item[key], key).toEqual(raw[key])
      expect(item.contains[0]?.[key], `contains.${key}`).toEqual(child[key])
    }
  })
})

describe('toItemInstance — 격리', () => {
  it('결과의 keys·contains는 raw 배열과 다른 참조다', () => {
    const raw = rawItem('상자', [rawItem('쪽지')])
    const item = toItemInstance(raw, '1', '0')
    expect(item.keys).not.toBe(raw.keys)
    expect(item.contains).not.toBe(raw.contains)
    expect(item.contains[0]?.keys).not.toBe(raw.contains[0]?.keys)
  })

  it('같은 raw로 두 번 만든 결과의 keys·contains도 서로 다른 참조다', () => {
    const raw = rawItem('상자', [rawItem('쪽지')])
    const a = toItemInstance(raw, '135:c0', 'i0')
    const b = toItemInstance(raw, '135:c1', 'i0')
    expect(a.keys).not.toBe(b.keys)
    expect(a.contains).not.toBe(b.contains)
    expect(a.contains[0]).not.toBe(b.contains[0])
  })

  it('입력 raw를 바꾸지 않는다', () => {
    const raw = rawItem('상자', [rawItem('쪽지', [rawItem('구슬')])])
    const before = structuredClone(raw)
    toItemInstance(raw, '135:c0', 'i0')
    expect(raw).toEqual(before)
  })
})
