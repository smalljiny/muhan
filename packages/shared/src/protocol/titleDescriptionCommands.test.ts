import { describe, it, expect } from 'vitest'
import {
  DESCRIPTION_LINE_MAX_BYTES,
  DESCRIPTION_MAX_BYTES,
  DESCRIPTION_STORE_MAX_BYTES,
  TITLE_DESCRIPTION_TEXT,
  TITLE_MAX_BYTES,
  clearTitleCommandSchema,
  clientCommandSchema,
  playerTitleTextSchema,
  setDescriptionCommandSchema,
  setTitleCommandSchema,
  showTitleCommandSchema,
  storedDescriptionSchema,
  storedTitleSchema,
} from '../index.js'

/**
 * 칭호·묘사 명령 스키마(스펙 §3.3)·저장 스키마(§3.2)·원문 문구 표. 와이어는 이름 금지 문자와 빈칸을 막고,
 * 저장 스키마는 길이만 본다(D3).
 */

const accepts = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success

// 이름 금지 문자 견본 — 제어문자·ZWJ·한글 채움 문자.
const FORBIDDEN: [label: string, text: string][] = [
  ['제어문자', '검\u0007객'],
  ['ZWJ', '검\u200D객'],
  ['한글 채움 문자', '검\u3164객'],
]

describe('상한 상수', () => {
  it('원본 바이트 상한을 그대로 둔다', () => {
    expect(TITLE_MAX_BYTES).toBe(78)
    expect(DESCRIPTION_LINE_MAX_BYTES).toBe(31)
    expect(DESCRIPTION_MAX_BYTES).toBe(28)
    expect(DESCRIPTION_STORE_MAX_BYTES).toBe(79)
  })
})

describe('playerTitleTextSchema', () => {
  it.each([
    ['폭 78(한글 39자)', '가'.repeat(39)],
    ['폭 78(ASCII 78자)', 'a'.repeat(78)],
    ['색 코드가 든 값', '{빨무한}검객'],
    ['앞뒤 공백이 있는 값', ' 검객 '],
  ])('%s을 원문 그대로 받는다', (_label, title) => {
    expect(playerTitleTextSchema.parse(title)).toBe(title)
  })

  it.each<[string, string]>([
    ['폭 79(한글 39자 + ASCII 1)', '가'.repeat(39) + 'a'],
    ['UTF-16 79자', 'a'.repeat(79)],
    ['빈 문자열', ''],
    ['공백만', '   '],
    ...FORBIDDEN,
  ])('%s을 거부한다', (_label, title) => {
    expect(accepts(playerTitleTextSchema, title)).toBe(false)
  })

  it.each([null, undefined, 42])('문자열이 아닌 %o를 거부한다', (title) => {
    expect(accepts(playerTitleTextSchema, title)).toBe(false)
  })
})

describe.each([
  ['character:showTitle', showTitleCommandSchema, {}],
  ['character:setTitle', setTitleCommandSchema, { title: '검객' }],
  ['character:clearTitle', clearTitleCommandSchema, {}],
  ['character:setDescription', setDescriptionCommandSchema, { description: '웃으며' }],
] as const)('%s', (type, schema, payload) => {
  it('id가 있든 없든 받고 clientCommandSchema에도 등록돼 있다', () => {
    for (const frame of [
      { type, ...payload },
      { type, ...payload, id: 'c1' },
    ]) {
      expect(schema.parse(frame)).toEqual(frame)
      expect(clientCommandSchema.safeParse(frame).success).toBe(true)
    }
  })

  it.each([{ name: '철수' }, { raw: '검객 칭호' }])('여분 키 %o를 거부한다(strict)', (extra) => {
    expect(accepts(schema, { type, ...payload, ...extra })).toBe(false)
    expect(accepts(clientCommandSchema, { type, ...payload, ...extra })).toBe(false)
  })

  it.each(['', 42, 'x'.repeat(65)])('잘못된 id %o를 거부한다', (id) => {
    expect(accepts(schema, { type, ...payload, id })).toBe(false)
  })
})

describe('character:setTitle.title', () => {
  it.each([undefined, '', '  ', '가'.repeat(40)])('%o를 거부한다', (title) => {
    expect(accepts(setTitleCommandSchema, { type: 'character:setTitle', title })).toBe(false)
  })
})

describe('character:setDescription.description', () => {
  const acceptsBody = (description: unknown) =>
    accepts(setDescriptionCommandSchema, { type: 'character:setDescription', description })

  it.each([
    ['빈 문자열(지우기, D2)', ''],
    ['폭 28(한글 14자)', '가'.repeat(14)],
    ['폭 28(ASCII 28자)', 'a'.repeat(28)],
    ['더 친 끝 공백', '웃으며 '],
  ])('%s을 받는다', (_label, body) => {
    expect(acceptsBody(body)).toBe(true)
  })

  it.each<[string, string | undefined]>([
    ['폭 29(한글 14자 + ASCII 1)', '가'.repeat(14) + 'a'],
    ['UTF-16 29자', 'a'.repeat(29)],
    ['공백만', '  '],
    ...FORBIDDEN,
    ['키 없음', undefined],
  ])('%s을 거부한다', (_label, body) => {
    expect(acceptsBody(body)).toBe(false)
  })
})

describe('저장 스키마는 길이만 본다(D3)', () => {
  it.each([
    ['storedTitleSchema', storedTitleSchema, 78],
    ['storedDescriptionSchema', storedDescriptionSchema, 79],
  ] as const)('%s — 폭 상한까지 받고 하나 넘으면 거부한다', (_label, schema, max) => {
    const wide = '가'.repeat(Math.floor(max / 2)) + 'a'.repeat(max % 2)
    expect(accepts(schema, '')).toBe(true)
    expect(accepts(schema, wide)).toBe(true)
    expect(accepts(schema, wide + 'a')).toBe(false)
    expect(accepts(schema, 'a'.repeat(max))).toBe(true)
    expect(accepts(schema, 'a'.repeat(max + 1))).toBe(false)
  })

  it.each<[string, string]>([...FORBIDDEN, ['공백만', '   ']])(
    '%s이 든 값도 받는다(기존 문서 로드 보호)',
    (_label, value) => {
      expect(accepts(storedTitleSchema, value)).toBe(true)
      expect(accepts(storedDescriptionSchema, value)).toBe(true)
    },
  )
})

describe('TITLE_DESCRIPTION_TEXT 원문', () => {
  const T = TITLE_DESCRIPTION_TEXT
  it.each([
    ['T2 alias.c:335-337', T.titleTooLong, '칭호가 너무 깁니다.'], // alias.c:335-337
    ['X1 alias.c:359-363', T.titleNotSet, '칭호가 설정되어 있지 않습니다.'], // alias.c:359-363
    ['D3 command12.c:487-490', T.descriptionTooLong, '묘사가 너무 깁니다.'], // command12.c:487-490
    ['D2 command12.c:480-485', T.descriptionCleared, '당신은 서 있습니다.'], // command12.c:480-485
    ['T1 alias.c:331', T.titleCurrent('검객', '철수'), '당신은 검객 철수입니다.'], // alias.c:331
    ['T3 alias.c:344', T.titleChanged('검객', '철수'), '당신은 이제부터 검객 철수입니다.'], // alias.c:344
    ['X3 alias.c:368', T.titleChanged('무사', '철수'), '당신은 이제부터 무사 철수입니다.'], // alias.c:368
    ['D5 command12.c:496', T.descriptionSet('웃으며 '), '당신은 이제부터 웃으며 서 있습니다.'], // command12.c:496
  ])('%s', (_row, actual, expected) => {
    expect(actual).toBe(expected)
  })
})
