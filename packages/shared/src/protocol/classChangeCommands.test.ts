import { describe, it, expect } from 'vitest'
import {
  CLASS_CHANGE_TEXT,
  classChangeCommandSchema,
  classChangeOpenCommandSchema,
  clientCommandSchema,
} from '../index.js'

/**
 * 직업전환 명령 스키마(스펙 §3.2)와 원문 문구 표(§3.7). 두 명령은 인자가 없고 새 직업은 서버가 지금 방에서
 * 정한다(D8) — 직업·확인 필드를 실은 프레임은 strictObject가 거부한다.
 */

const accepts = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success

describe.each([
  ['progress:classChangeOpen', classChangeOpenCommandSchema],
  ['progress:classChange', classChangeCommandSchema],
] as const)('%s', (type, schema) => {
  it('인자 없는 최소 형태를 받는다', () => {
    expect(schema.parse({ type })).toEqual({ type })
  })

  it('상관 키 id를 실은 형태를 받는다', () => {
    expect(schema.parse({ type, id: 'c1' })).toEqual({ type, id: 'c1' })
  })

  it.each([{ class: 2 }, { newClass: 2 }, { confirm: true }])(
    '여분 키 %o를 거부한다(strict, D8)',
    (extra) => {
      expect(accepts(schema, { type, ...extra })).toBe(false)
    },
  )

  it('문자열이 아닌 id를 거부한다', () => {
    expect(accepts(schema, { type, id: 42 })).toBe(false)
  })

  it('clientCommandSchema가 정상 프레임을 받는다', () => {
    expect(accepts(clientCommandSchema, { type })).toBe(true)
    expect(accepts(clientCommandSchema, { type, id: 'c2' })).toBe(true)
  })

  it('clientCommandSchema가 여분 키를 거부한다', () => {
    expect(accepts(clientCommandSchema, { type, newClass: 2 })).toBe(false)
  })
})

// [키, 원문, 원본 줄] — 행 이름에 원본 줄을 싣는다(P-R).
const TEXT_ROWS: readonly [keyof typeof CLASS_CHANGE_TEXT, string, string][] = [
  // command7.c:1119-1124
  ['blind', '당신은 눈이 멀어 직업전환을 할 수 없습니다!', 'command7.c:1119-1124'],
  // command7.c:1125-1128
  ['notTrainingRoom', '이 곳은 수련장이 아닙니다!', 'command7.c:1125-1128'],
  // command7.c:1134-1137
  ['classLocked', '당신은 직업전환을 할 수 없는 직업을 갖고 있습니다.', 'command7.c:1134-1137'],
  // command7.c:1138-1141
  [
    'sameClass',
    '직업전환을 하려면 자신이 수련하는곳에서는 할 수 없습니다.',
    'command7.c:1138-1141',
  ],
  // command7.c:1142-1145
  ['insufficientExp', '직업전환을 하려면 경험치 10만이 필요합니다.', 'command7.c:1142-1145'],
  // command7.c:1181-1187 (프롬프트 끝 ": "는 버린다)
  ['confirmQuestion', '정말로 직업전환을 하시겠습니까?(예/아니오)', 'command7.c:1181-1187'],
  // command7.c:1193-1194 (마침표 없음)
  ['cancelled', '직업전환이 되지 않았습니다', 'command7.c:1193-1194'],
  // command7.c:1168
  ['changed', '당신의 직업이 전환되었습니다.', 'command7.c:1168'],
]

describe('CLASS_CHANGE_TEXT', () => {
  it.each(TEXT_ROWS)('%s는 원문 그대로다 (%s, %s)', (key, text) => {
    expect(CLASS_CHANGE_TEXT[key]).toBe(text)
  })

  it('문구 키는 위 표의 여덟 개뿐이다', () => {
    expect(Object.keys(CLASS_CHANGE_TEXT).sort()).toEqual(TEXT_ROWS.map(([key]) => key).sort())
    expect(TEXT_ROWS).toHaveLength(8)
  })
})
