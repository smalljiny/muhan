import { describe, it, expect } from 'vitest'
import { loadWorldFile } from 'shared'
import {
  buildObjectTemplateIndex,
  instantiateObjectTemplate,
  loadObjectTemplates,
  type RawObjectTemplate,
} from './objectTemplate.js'
import { makeObjectTemplate } from './objectFixtures.testutil.js'

/** 소규모 인메모리 raw 엔트리 팩토리 — 필드 복사·필터를 실파일 의존 없이 검증한다. */
function rawObject(over: Partial<RawObjectTemplate> = {}): RawObjectTemplate {
  return {
    id: 1,
    name: '롱소드     ',
    description: '날카로운 검',
    keys: ['롱소드', '소드', '검'],
    value: 100,
    weight: 30,
    type: 0,
    adjustment: 2,
    shotsmax: 25,
    shotscur: 25,
    ndice: 1,
    sdice: 6,
    pdice: 3,
    armor: 0,
    wearflag: 20,
    magicpower: 0,
    magicrealm: 0,
    special: 0,
    questnum: 0,
    flags: '0000000000000000',
    ...over,
  }
}

describe('buildObjectTemplateIndex — objnum → ObjectTemplate 인덱스', () => {
  it('objnum(=raw.id) 키의 ReadonlyMap을 반환한다', () => {
    const index = buildObjectTemplateIndex([rawObject({ id: 7 })])
    expect(index.get(7)).toBeDefined()
    expect(index.get(7)?.objnum).toBe(7)
    expect(index.size).toBe(1)
  })

  it('템플릿 스탯 필드를 raw 엔트리에서 정확히 복사한다', () => {
    const raw = rawObject({
      id: 42,
      name: '미스릴 갑옷 ',
      description: '은빛으로 빛나는 갑옷',
      keys: ['미스릴', '갑옷'],
      type: 5,
      value: 5000,
      weight: 120,
      adjustment: 3,
      shotsmax: 1,
      ndice: 2,
      sdice: 4,
      pdice: 1,
      armor: 45,
      wearflag: 1,
      magicpower: 7,
      magicrealm: 2,
      special: 9,
      questnum: 11,
      flags: '0800000000000000',
      use_output: '찰칵 열렸다.',
    })
    const t = buildObjectTemplateIndex([raw]).get(42)
    expect(t).toEqual({
      objnum: 42,
      name: '미스릴 갑옷 ',
      description: '은빛으로 빛나는 갑옷',
      keys: ['미스릴', '갑옷'],
      type: 5,
      value: 5000,
      weight: 120,
      adjustment: 3,
      shotsmax: 1,
      shotscur: 25,
      ndice: 2,
      sdice: 4,
      pdice: 1,
      armor: 45,
      wearflag: 1,
      magicpower: 7,
      magicrealm: 2,
      special: 9,
      questnum: 11,
      flags: '0800000000000000',
      use_output: '찰칵 열렸다.',
    })
  })

  it('use_output 문구를 raw 엔트리에서 그대로 싣는다(공백 한 칸 포함, trim 없음)', () => {
    const t = buildObjectTemplateIndex([rawObject({ id: 5, use_output: ' ' })]).get(5)
    expect(t?.use_output).toBe(' ')
  })

  it('use_output 미보유 raw 엔트리(합성 픽스처)에 빈 문자열을 넣는다', () => {
    const t = buildObjectTemplateIndex([rawObject({ id: 6 })]).get(6)
    expect(t?.use_output).toBe('')
  })

  it('flags를 hex 문자열 비트필드로 그대로 보존한다(파싱하지 않음)', () => {
    const t = buildObjectTemplateIndex([rawObject({ id: 3, flags: '0800000000000000' })]).get(3)
    expect(t?.flags).toBe('0800000000000000')
  })

  it('raw의 shotscur를 새 인스턴스 초기값으로 싣는다', () => {
    const t = buildObjectTemplateIndex([rawObject({ id: 1, shotscur: 25 })]).get(1)
    expect(t?.shotscur).toBe(25)
  })

  it('description을 raw 엔트리에서 복사해 싣는다 — v1 승격이 템플릿에서 description을 가져온다', () => {
    const t = buildObjectTemplateIndex([rawObject({ id: 1, description: '날카로운 검' })]).get(1)
    expect(t?.description).toBe('날카로운 검')
  })

  it('type>14(게시판 엔트리)를 인덱스에서 제외한다', () => {
    const index = buildObjectTemplateIndex([
      rawObject({ id: 1, type: 0 }),
      rawObject({ id: 2, type: 14 }),
      rawObject({ id: 100, type: 100 }),
      rawObject({ id: 120, type: 120 }),
    ])
    expect(index.size).toBe(2)
    expect(index.get(1)).toBeDefined()
    expect(index.get(2)).toBeDefined()
    expect(index.get(100)).toBeUndefined()
    expect(index.get(120)).toBeUndefined()
    expect([...index.values()].every((t) => t.type >= 0 && t.type <= 14)).toBe(true)
  })
})

describe('buildObjectTemplateIndex — keys 별칭 위생', () => {
  it('raw 엔트리의 keys 원소를 순서대로 싣는다', () => {
    const t = buildObjectTemplateIndex([rawObject({ id: 5, keys: ['단도', '도', '단'] })]).get(5)
    expect(t?.keys).toEqual(['단도', '도', '단'])
  })

  it('빈 문자열·공백 전용 원소를 드롭한다', () => {
    const t = buildObjectTemplateIndex([
      rawObject({ id: 5, keys: ['단도', '', '   ', '\t', '도'] }),
    ]).get(5)
    expect(t?.keys).toEqual(['단도', '도'])
  })

  it('원소의 앞뒤 공백을 제거해 보관한다 — 소비자가 접두 매칭이라 선행 공백이 매칭을 깬다', () => {
    const t = buildObjectTemplateIndex([
      rawObject({ id: 9, keys: ['  단도  ', '\t도\n', ' 단'] }),
    ]).get(9)
    expect(t?.keys).toEqual(['단도', '도', '단'])
  })

  it('keys 미보유 raw 엔트리에 빈 배열을 넣는다(undefined 아님)', () => {
    const { keys: _dropped, ...withoutKeys } = rawObject({ id: 6 })
    const t = buildObjectTemplateIndex([withoutKeys]).get(6)
    expect(t?.keys).toEqual([])
  })

  it('빈 배열 keys를 그대로 빈 배열로 싣는다', () => {
    const t = buildObjectTemplateIndex([rawObject({ id: 7, keys: [] })]).get(7)
    expect(t?.keys).toEqual([])
  })

  it('raw 엔트리의 keys 배열을 복사해 인덱스와 분리한다(같은 참조 금지)', () => {
    const source = ['단도', '도']
    const t = buildObjectTemplateIndex([rawObject({ id: 8, keys: source })]).get(8)
    expect(t?.keys).not.toBe(source)
    expect(t?.keys).toEqual(['단도', '도'])
  })
})

describe('loadObjectTemplates — data/world/objects.json', () => {
  // 206KB JSON을 테스트마다 재파싱하지 않는다. 반환값이 ReadonlyMap이고 아래 테스트가
  // 읽기만 하므로 공유해도 격리가 깨지지 않는다.
  const index = loadObjectTemplates()

  it('objects.json을 objnum 인덱스로 로드하고 게시판(type>14) 엔트리를 제외한다', () => {
    expect(index.size).toBe(691)
    expect([...index.values()].every((t) => t.type >= 0 && t.type <= 14)).toBe(true)
  })

  it('단도(id 1) 별칭을 기준 데이터에서 그대로 로드한다', () => {
    const dagger = index.get(1)
    expect(dagger?.name).toBe('단도')
    expect(dagger?.keys).toEqual(['단도', '도', '단'])
  })

  it('별칭이 없는 기준 엔트리는 빈 배열을 갖는다(undefined 없음)', () => {
    const templates = [...index.values()]
    expect(templates.every((t) => Array.isArray(t.keys))).toBe(true)
    expect(templates.some((t) => t.keys.length === 0)).toBe(true)
  })

  it('동전(id 0, type 10 MONEY) 템플릿 필드를 정확히 로드한다', () => {
    const money = index.get(0)
    expect(money).toBeDefined()
    expect(money?.type).toBe(10)
    expect(money?.flags).toBe('0800000000000000')
    const rawMoney = loadWorldFile<RawObjectTemplate[]>('objects.json').find((o) => o.id === 0)
    expect(money?.shotscur).toBe(rawMoney?.shotscur)
    expect(typeof money?.description).toBe('string')
  })
})

describe('instantiateObjectTemplate — 템플릿 → 새 아이템 인스턴스', () => {
  it('템플릿 필드를 옮기고 objnum은 싣지 않으며 contains는 빈 배열이다', () => {
    const template = makeObjectTemplate({
      objnum: 7,
      name: '단검',
      keys: ['단', '검'],
      value: 30,
      shotscur: 4,
      use_output: '번쩍',
    })
    const item = instantiateObjectTemplate(template, 'inst-1')
    expect(item).toMatchObject({
      instanceId: 'inst-1',
      name: '단검',
      keys: ['단', '검'],
      value: 30,
      shotscur: 4,
      flags: template.flags,
      use_output: '번쩍',
      contains: [],
    })
    expect('objnum' in item).toBe(false)
  })

  it('keys는 새 배열이다(템플릿과 공유하지 않는다)', () => {
    const template = makeObjectTemplate({ keys: ['a'] })
    expect(instantiateObjectTemplate(template, 'x').keys).not.toBe(template.keys)
  })
})
