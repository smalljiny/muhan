import { describe, it, expect } from 'vitest'
import type { ObjectInstance, ObjectProperties } from 'shared'
import { pairObject, pairObjects, projectStats } from './objectPairing.js'
import { projectEquipStats, type EquippedPair } from './equipStats.js'
import { makeObjectInstance as makeInstance } from './objectFixtures.testutil.js'

describe('pairObject', () => {
  it('인스턴스 속성을 투영한 {instance, template} 쌍을 반환한다', () => {
    const instance = makeInstance({
      _id: 'obj-a',
      name: '비법서',
      keys: ['책'],
      type: 7,
      magicpower: 13,
    })

    const result = pairObject(instance)

    expect(result).toEqual({ instance, template: projectStats(instance) })
  })

  it('instance는 입력 참조 그대로, template은 projectStats와 deep-equal인 새 객체다', () => {
    const instance = makeInstance({ armor: 5 })

    const result = pairObject(instance)

    expect(result.instance).toBe(instance)
    expect(result.template).toEqual(projectStats(instance))
    expect(result.template).not.toBe(instance)
    expect(result.template.keys).not.toBe(instance.keys)
  })

  it('objnum 없는 v2 인스턴스도 쌍이 된다(템플릿 번호에 의존하지 않는다)', () => {
    const { objnum: _omit, ...rest } = makeInstance({ name: '바닥검', ndice: 2, sdice: 4 })
    const instance: ObjectInstance = rest

    const result = pairObject(instance)

    expect(result.template.name).toBe('바닥검')
    expect(result.template.ndice).toBe(2)
    expect(result.template.sdice).toBe(4)
  })

  it('입력 인스턴스를 변형하지 않는다(immutability)', () => {
    const instance = makeInstance({ keys: ['칼'] })
    const snapshot = structuredClone(instance)

    pairObject(instance)

    expect(instance).toEqual(snapshot)
  })
})

describe('pairObjects', () => {
  it('입력 순서를 그대로 보존하고 인스턴스 참조를 유지한다', () => {
    const instances = [
      makeInstance({ _id: 'c', name: '방패' }),
      makeInstance({ _id: 'a', name: '단도' }),
      makeInstance({ _id: 'b', name: '비법서' }),
    ]

    const result = pairObjects(instances)

    expect(result.map((p) => p.instance._id)).toEqual(['c', 'a', 'b'])
    expect(result.map((p) => p.template.name)).toEqual(['방패', '단도', '비법서'])
    expect(result[0]?.instance).toBe(instances[0])
    expect(result[1]?.instance).toBe(instances[1])
    expect(result[2]?.instance).toBe(instances[2])
  })

  it('모든 인스턴스가 쌍이 된다(제외 없음) — 각 template은 projectStats와 같다', () => {
    const instances = [
      makeInstance({ _id: 'a', objnum: 1 }),
      makeInstance({ _id: 'orphan', objnum: 999_999 }),
      makeInstance({ _id: 'c', objnum: 3 }),
    ]

    const result = pairObjects(instances)

    expect(result).toHaveLength(3)
    result.forEach((pair, i) => {
      expect(pair.template).toEqual(projectStats(instances[i]!))
    })
  })

  it('빈 입력이면 빈 배열을 반환한다', () => {
    expect(pairObjects([])).toEqual([])
  })

  it('입력 배열과 원소를 변형하지 않는다(immutability)', () => {
    const instances = [makeInstance({ _id: 'a' }), makeInstance({ _id: 'b' })]
    const snapshot = structuredClone(instances)

    const result = pairObjects(instances)

    expect(instances).toEqual(snapshot)
    expect(instances).toHaveLength(2)
    expect(result).not.toBe(instances)
  })

  it('산출물이 EquippedPair 계약을 만족한다(캐스팅 없이 projectEquipStats 입력 타입에 대입 가능)', () => {
    const paired = pairObjects([makeInstance({ armor: 5, equipped: true, slot: 0 })])

    const equipStatsInput: Parameters<typeof projectEquipStats>[0] = paired
    const pairs: ReadonlyArray<EquippedPair> = paired

    expect(equipStatsInput).toHaveLength(1)
    expect(pairs).toHaveLength(1)
    expect(projectEquipStats(paired, 0).equipArmor).toBe(5)
  })
})

describe('projectStats — 인스턴스 속성을 ObjectStats로 투영', () => {
  /** objnum 없는 인스턴스 속성(자기기술 문서·바닥 아이템 형태). */
  function makeProperties(overrides: Partial<ObjectProperties> = {}): ObjectProperties {
    return {
      name: '롱소드',
      description: '날카로운 검',
      keys: ['롱소드', '검'],
      type: 1,
      value: 100,
      weight: 30,
      adjustment: 2,
      shotsmax: 25,
      shotscur: 20,
      ndice: 1,
      sdice: 6,
      pdice: 3,
      armor: 0,
      wearflag: 20,
      magicpower: 0,
      magicrealm: 0,
      special: 4,
      questnum: 5,
      flags: '0800000000000000',
      use_output: '',
      ...overrides,
    }
  }

  it('objnum 없는 인스턴스도 스탯 필드를 그대로 투영한다', () => {
    const result = projectStats(makeProperties())
    expect(result).toEqual({
      name: '롱소드',
      keys: ['롱소드', '검'],
      type: 1,
      value: 100,
      weight: 30,
      adjustment: 2,
      shotsmax: 25,
      ndice: 1,
      sdice: 6,
      pdice: 3,
      armor: 0,
      wearflag: 20,
      magicpower: 0,
      magicrealm: 0,
      special: 4,
      questnum: 5,
      flags: '0800000000000000',
    })
  })

  it('결과 키에 description·shotscur가 없다', () => {
    const result = projectStats(makeProperties())
    expect(result).not.toHaveProperty('description')
    expect(result).not.toHaveProperty('shotscur')
  })

  it('새 객체를 만들고 keys 배열을 복사한다(입력과 참조 분리)', () => {
    const input = makeProperties()
    const result = projectStats(input)
    expect(result).not.toBe(input)
    expect(result.keys).not.toBe(input.keys)
    expect(input).toEqual(makeProperties())
  })

  it('투영 결과를 착용 쌍에 넣어 착용 스탯을 계산할 수 있다', () => {
    const template = projectStats(makeProperties({ armor: 4 }))
    const pair: EquippedPair = { instance: makeInstance({ equipped: true, slot: 0 }), template }
    expect(projectEquipStats([pair], 0).equipArmor).toBe(4)
  })
})
