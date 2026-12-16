import { describe, it, expect, expectTypeOf } from 'vitest'
import fc from 'fast-check'
import type { z } from 'zod'
import type { ObjectProperties } from '../worldGraph.js'
import {
  objectPropertiesSchema,
  containedObjectSchema,
  objectSchemaV1,
  objectSchemaV2,
  objectSchema,
  objectTombstoneSchema,
  compareIdBytes,
  type OwnedObject,
  type ContainedObject,
  type ObjectTombstone,
  type ObjectInstance,
  type ObjectInstanceV1,
} from './index.js'

// 오라클 struct object 속성 전부를 채운 유효 속성 묶음.
function validProperties(): ObjectProperties {
  return {
    name: '단검',
    description: '날이 선 단검이다.',
    keys: ['단검', 'dagger'],
    type: 5,
    value: 100,
    weight: 3,
    adjustment: 0,
    shotsmax: 10,
    shotscur: 10,
    ndice: 1,
    sdice: 4,
    pdice: 0,
    armor: 0,
    wearflag: 0,
    magicpower: 0,
    magicrealm: 0,
    special: 0,
    questnum: 0,
    flags: '0000000000000000',
    use_output: '',
  }
}

function validContained(): ContainedObject {
  return { ...validProperties(), contains: [] }
}

function validOwned(): OwnedObject {
  return {
    _id: 'obj-1',
    owner: { type: 'character', id: 'char-1' },
    slot: null,
    equipped: false,
    objnum: 42,
    schemaVersion: 2,
    ...validProperties(),
    contains: [],
  }
}

describe('objectPropertiesSchema', () => {
  it('추론 타입이 ObjectProperties와 같다', () => {
    expectTypeOf<z.infer<typeof objectPropertiesSchema>>().toEqualTypeOf<ObjectProperties>()
  })

  it('유효한 속성을 통과시킨다', () => {
    expect(objectPropertiesSchema.safeParse(validProperties()).success).toBe(true)
  })

  it('flags가 16자 hex가 아니면 거부한다', () => {
    expect(objectPropertiesSchema.safeParse({ ...validProperties(), flags: '00' }).success).toBe(
      false,
    )
    expect(
      objectPropertiesSchema.safeParse({ ...validProperties(), flags: 'zz00000000000000' }).success,
    ).toBe(false)
  })

  it('정수가 아닌 수치를 거부한다', () => {
    expect(objectPropertiesSchema.safeParse({ ...validProperties(), weight: 1.5 }).success).toBe(
      false,
    )
  })

  it('keys가 문자열 배열이 아니면 거부한다', () => {
    expect(objectPropertiesSchema.safeParse({ ...validProperties(), keys: [1] }).success).toBe(
      false,
    )
  })

  it('use_output 문자열을 보존한다(공백 한 칸 포함)', () => {
    const dragon = { ...validProperties(), use_output: '용의 울음소리가 들립니다.' }
    expect(objectPropertiesSchema.parse(dragon).use_output).toBe('용의 울음소리가 들립니다.')
    const blank = { ...validProperties(), use_output: ' ' }
    expect(objectPropertiesSchema.parse(blank).use_output).toBe(' ')
  })

  it('use_output이 문자열이 아니면 거부한다', () => {
    expect(objectPropertiesSchema.safeParse({ ...validProperties(), use_output: 1 }).success).toBe(
      false,
    )
  })
})

describe('use_output 기본값 — 필드가 없는 기존 문서(마이그레이션 없음)', () => {
  it('use_output 없는 v2 문서는 빈 문자열로 읽힌다', () => {
    const { use_output: _omit, ...legacy } = validOwned()
    expect(Object.hasOwn(legacy, 'use_output')).toBe(false)
    expect(objectSchemaV2.parse(legacy).use_output).toBe('')
  })

  it('use_output 없는 내용물도 빈 문자열로 읽힌다', () => {
    const { use_output: _omit, ...legacyChild } = validContained()
    const parsed = objectSchemaV2.parse({ ...validOwned(), contains: [legacyChild] })
    expect(parsed.contains[0]?.use_output).toBe('')
  })
})

describe('objectSchemaV2', () => {
  it('유효한 소유 문서를 통과시킨다', () => {
    expect(objectSchemaV2.safeParse(validOwned()).success).toBe(true)
  })

  it('필수 필드가 빠지면 거부한다', () => {
    for (const key of ['_id', 'owner', 'name', 'flags', 'contains', 'schemaVersion'] as const) {
      const doc: Partial<OwnedObject> = validOwned()
      delete doc[key]
      expect(objectSchemaV2.safeParse(doc).success, key).toBe(false)
    }
  })

  it('objnum 생략을 허용한다', () => {
    const doc: Partial<OwnedObject> = validOwned()
    delete doc.objnum
    expect(objectSchemaV2.safeParse(doc).success).toBe(true)
  })

  it('type 14는 허용하고 15는 거부한다', () => {
    expect(objectSchemaV2.safeParse({ ...validOwned(), type: 14 }).success).toBe(true)
    expect(objectSchemaV2.safeParse({ ...validOwned(), type: 15 }).success).toBe(false)
  })

  it('value -1을 거부한다', () => {
    expect(objectSchemaV2.safeParse({ ...validOwned(), value: -1 }).success).toBe(false)
  })

  it('schemaVersion 1을 거부한다', () => {
    expect(objectSchemaV2.safeParse({ ...validOwned(), schemaVersion: 1 }).success).toBe(false)
  })

  it('알 수 없는 필드를 거부한다 (strict)', () => {
    expect(objectSchemaV2.safeParse({ ...validOwned(), extra: 1 }).success).toBe(false)
  })

  it('중첩 contains 2단을 파싱한다', () => {
    const doc: OwnedObject = {
      ...validOwned(),
      contains: [{ ...validContained(), name: '주머니', contains: [validContained()] }],
    }
    const result = objectSchemaV2.safeParse(doc)
    expect(result.success).toBe(true)
    expect(result.data?.contains[0]?.contains[0]?.name).toBe('단검')
  })

  it('중첩 내용물의 속성이 잘못되면 거부한다', () => {
    const doc = {
      ...validOwned(),
      contains: [{ ...validContained(), contains: [{ ...validContained(), type: 15 }] }],
    }
    expect(objectSchemaV2.safeParse(doc).success).toBe(false)
  })
})

describe('containedObjectSchema', () => {
  it('소유 필드(_id)를 거부한다 (strict)', () => {
    expect(containedObjectSchema.safeParse({ ...validContained(), _id: 'x' }).success).toBe(false)
  })
})

describe('objectSchema 현행 별칭', () => {
  it('objectSchema는 v2와 같은 스키마다', () => {
    expect(objectSchema).toBe(objectSchemaV2)
    expectTypeOf<ObjectInstance>().toEqualTypeOf<OwnedObject>()
  })

  it('v1 스키마는 별도로 남는다', () => {
    expect(objectSchema).not.toBe(objectSchemaV1)
    expectTypeOf<ObjectInstanceV1>().not.toEqualTypeOf<OwnedObject>()
  })
})

describe('objectTombstoneSchema', () => {
  it('툼스톤을 파싱한다', () => {
    const doc: ObjectTombstone = { _id: 'obj-1', deleted: true }
    expect(objectTombstoneSchema.safeParse(doc).success).toBe(true)
  })

  it('deleted가 false이거나 _id가 비면 거부한다', () => {
    expect(objectTombstoneSchema.safeParse({ _id: 'obj-1', deleted: false }).success).toBe(false)
    expect(objectTombstoneSchema.safeParse({ _id: '', deleted: true }).success).toBe(false)
    expect(objectTombstoneSchema.safeParse({ _id: 'a', deleted: true, x: 1 }).success).toBe(false)
  })
})

// Node Buffer 기준 — 테스트 전용 오라클(Mongo simple 콜레이션과 같은 UTF-8 바이트 비교).
function bufferSign(a: string, b: string): number {
  return Math.sign(Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')))
}

// 짝 없는 서로게이트를 섞는 문자열 생성기 — 16비트 코드 단위 + 고립 상·하위 서로게이트 + 보충 평면.
const loneSurrogate = fc
  .oneof(fc.integer({ min: 0xd800, max: 0xdbff }), fc.integer({ min: 0xdc00, max: 0xdfff }))
  .map((u) => String.fromCharCode(u))
const idPiece = fc.oneof(
  fc.string16bits({ maxLength: 4 }),
  fc.fullUnicodeString({ maxLength: 4 }),
  loneSurrogate,
  fc.constantFrom('�', '￿', '￼', 'a', '가'),
)
const idString = fc.array(idPiece, { maxLength: 6 }).map((parts) => parts.join(''))

describe('compareIdBytes', () => {
  it('부호가 Buffer.compare(UTF-8)와 일치한다 (property)', () => {
    fc.assert(
      fc.property(idString, idString, (a, b) => {
        expect(Math.sign(compareIdBytes(a, b))).toBe(bufferSign(a, b))
      }),
      { numRuns: 2000 },
    )
  })

  it('같은 문자열이면 0이다', () => {
    fc.assert(fc.property(idString, (a) => compareIdBytes(a, a) === 0))
  })

  it('보충 평면 문자는 U+FFFF 뒤에 온다 (JS 기본 비교와 반대)', () => {
    expect('\u{1D11E}' < '￿').toBe(true)
    expect(compareIdBytes('\u{1D11E}', '￿')).toBeGreaterThan(0)
    expect(compareIdBytes('￿', '\u{1D11E}')).toBeLessThan(0)
  })

  it('짝 없는 서로게이트는 U+FFFD로 인코딩되어 U+FFFC 뒤에 온다', () => {
    // JS 기본 비교에서는 '\uD800'이 '￼'보다 앞이다.
    expect('\uD800' < '￼').toBe(true)
    expect(compareIdBytes('\uD800', '￼')).toBeGreaterThan(0)
    expect(compareIdBytes('\uD800', '�')).toBe(0)
    expect(compareIdBytes('\uD800', '')).toBeGreaterThan(0)
  })

  it('ASCII·한글 혼합을 바이트 사전순으로 비교한다', () => {
    expect(compareIdBytes('seed-book', '6650a1b2c3d4e5f600112233')).toBeGreaterThan(0)
    expect(compareIdBytes('a가', 'a나')).toBeLessThan(0)
    expect(compareIdBytes('z', '가')).toBeLessThan(0)
    expect(compareIdBytes('ab', 'abc')).toBeLessThan(0)
    expect(compareIdBytes('abc', 'ab')).toBeGreaterThan(0)
  })
})
