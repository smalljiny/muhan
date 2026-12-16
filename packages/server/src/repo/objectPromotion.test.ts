import { describe, it, expect } from 'vitest'
import { objectSchemaV2, type ObjectInstanceV1 } from 'shared'
import { promoteV1 } from './objectPromotion.js'
import { makeObjectTemplate, makeTemplateIndex } from '../items/objectFixtures.testutil.js'

/** 저장된 v1 문서 픽스처 — 템플릿과 다른 저장값을 일부러 싣는다. */
function makeV1(overrides: Partial<ObjectInstanceV1> = {}): ObjectInstanceV1 {
  return {
    _id: 'obj-1',
    objnum: 42,
    type: 3,
    owner: { type: 'character', id: 'char-1' },
    slot: 19,
    equipped: true,
    value: 777,
    shotscur: 5,
    schemaVersion: 1,
    ...overrides,
  }
}

const TEMPLATE = makeObjectTemplate({
  objnum: 42,
  name: '미스릴 창',
  description: '은빛으로 빛나는 창',
  keys: ['미스릴', '창'],
  type: 1,
  value: 5000,
  weight: 120,
  adjustment: 3,
  shotsmax: 30,
  ndice: 2,
  sdice: 4,
  pdice: 1,
  armor: 6,
  wearflag: 20,
  magicpower: 7,
  magicrealm: 2,
  special: 9,
  questnum: 11,
  flags: '0800000000000000',
  use_output: '창이 빛납니다.',
})
const TEMPLATES = makeTemplateIndex([TEMPLATE])

describe('promoteV1 — v1 소유 문서를 자기기술 v2 문서로 승격', () => {
  it('저장값(_id·objnum·type·value·shotscur·owner·slot·equipped)이 템플릿보다 우선한다', () => {
    const result = promoteV1(makeV1(), TEMPLATES)
    expect(result).toMatchObject({
      _id: 'obj-1',
      objnum: 42,
      type: 3,
      value: 777,
      shotscur: 5,
      owner: { type: 'character', id: 'char-1' },
      slot: 19,
      equipped: true,
    })
  })

  it('나머지 속성은 템플릿에서 오고 contains는 빈 배열, schemaVersion은 2다', () => {
    const result = promoteV1(makeV1(), TEMPLATES)
    expect(result).toEqual({
      _id: 'obj-1',
      objnum: 42,
      owner: { type: 'character', id: 'char-1' },
      slot: 19,
      equipped: true,
      name: '미스릴 창',
      description: '은빛으로 빛나는 창',
      keys: ['미스릴', '창'],
      type: 3,
      value: 777,
      weight: 120,
      adjustment: 3,
      shotsmax: 30,
      shotscur: 5,
      ndice: 2,
      sdice: 4,
      pdice: 1,
      armor: 6,
      wearflag: 20,
      magicpower: 7,
      magicrealm: 2,
      special: 9,
      questnum: 11,
      flags: '0800000000000000',
      use_output: '창이 빛납니다.',
      contains: [],
      schemaVersion: 2,
    })
  })

  it('use_output은 템플릿 문구에서 온다(v1 문서는 이 필드를 싣지 않는다)', () => {
    expect(promoteV1(makeV1(), TEMPLATES)?.use_output).toBe('창이 빛납니다.')
  })

  it('description은 템플릿에서 온다', () => {
    expect(promoteV1(makeV1(), TEMPLATES)?.description).toBe('은빛으로 빛나는 창')
  })

  it('keys는 템플릿 배열의 복사본이다(참조 공유 금지)', () => {
    const result = promoteV1(makeV1(), TEMPLATES)
    expect(result?.keys).toEqual(['미스릴', '창'])
    expect(result?.keys).not.toBe(TEMPLATE.keys)
  })

  it('objnum에 해당하는 템플릿이 없으면 undefined', () => {
    expect(promoteV1(makeV1({ objnum: 9999 }), TEMPLATES)).toBeUndefined()
  })

  it('비ASCII _id를 그대로 보존한다', () => {
    const id = '아이템-😀-é'
    expect(promoteV1(makeV1({ _id: id }), TEMPLATES)?._id).toBe(id)
  })

  it('bank 소유·미착용 문서도 저장값 그대로 승격한다', () => {
    const result = promoteV1(
      makeV1({ owner: { type: 'bank', id: 'acc-1' }, slot: null, equipped: false }),
      TEMPLATES,
    )
    expect(result).toMatchObject({
      owner: { type: 'bank', id: 'acc-1' },
      slot: null,
      equipped: false,
    })
  })

  it('결과가 objectSchemaV2.parse를 통과한다', () => {
    const result = promoteV1(makeV1({ _id: '비ASCII-아이디' }), TEMPLATES)
    expect(() => objectSchemaV2.parse(result)).not.toThrow()
  })

  it('입력 문서를 변형하지 않는다', () => {
    const doc = makeV1()
    promoteV1(doc, TEMPLATES)
    expect(doc).toEqual(makeV1())
  })
})
