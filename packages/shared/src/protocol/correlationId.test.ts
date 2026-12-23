import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import { CORRELATION_ID_MAX, clientCommandSchema, correlationIdFieldSchema } from '../index.js'

/**
 * 상관 키 `id`의 전수 테스트(command-id-length-cap 스펙 §3.1). 명령을 손으로 적지 않고 clientCommandSchema에서
 * 직접 열거하므로, 새 명령이 상한 없는 `id`를 두면 여기서 실패한다. 이름은 열거가 빠지지
 * 않았는지 보는 확인에만 적고, 상한 단언에는 적지 않는다.
 */

interface CommandBranch {
  readonly type: string
  readonly schema: z.ZodObject
}

/** 판별 필드의 값을 읽는다 — 리터럴이 아니면 이 열거가 모르는 모양이므로 던진다. */
function commandType(schema: z.ZodObject): string {
  const field: unknown = schema.shape.type
  if (!(field instanceof z.ZodLiteral) || typeof field.value !== 'string') {
    throw new Error('명령의 type이 문자열 리터럴이 아니다')
  }
  return field.value
}

/**
 * 스키마를 명령 갈래로 편다. 유니온은 멤버마다 재귀하고(판별 유니온도 ZodUnion이다), Zod 4의 refine은
 * ZodObject를 그대로 돌려줘 따로 풀 것이 없다. 그 밖의 종류(pipe·lazy 등)는 건너뛰지 않고 던진다 —
 * 조용히 빠진 갈래가 없어야 전수다.
 */
function listBranches(schema: unknown): CommandBranch[] {
  if (schema instanceof z.ZodUnion) return schema.options.flatMap(listBranches)
  if (schema instanceof z.ZodObject) return [{ type: commandType(schema), schema }]
  const kind = schema instanceof z.ZodType ? schema.def.type : typeof schema
  throw new Error(`열거할 줄 모르는 명령 스키마 종류다: ${kind}`)
}

/** 이 갈래에 id를 실었을 때 `id` 필드에서 난 문제의 코드만 모은다(다른 필수 필드의 누락은 뺀다). */
function idIssueCodes(branch: CommandBranch, frame: Record<string, unknown>): string[] {
  const result = branch.schema.safeParse({ type: branch.type, ...frame })
  if (result.success) return []
  return result.error.issues.filter((issue) => issue.path[0] === 'id').map((issue) => issue.code)
}

const branches = listBranches(clientCommandSchema)
const withId = branches.filter((branch) => 'id' in branch.schema.shape)
const withoutId = branches.filter((branch) => !('id' in branch.schema.shape))
// 같은 type의 갈래(info:query 등)를 실패 출력에서 구분하려고 번호를 붙인다.
const cases = withId.map((branch, index) => [`${index} ${branch.type}`, branch] as const)

describe('명령 열거', () => {
  it('최상위 갈래가 하나도 빠지지 않고, 안에 든 유니온도 펴진다', () => {
    const count = (type: string) => branches.filter((branch) => branch.type === type).length

    for (const option of clientCommandSchema.options) {
      expect(listBranches(option).length).toBeGreaterThan(0)
    }
    expect(branches.length).toBeGreaterThan(clientCommandSchema.options.length)
    expect(withId.length).toBeGreaterThan(100)
    expect(count('info:query')).toBeGreaterThan(1)
    expect(count('item:bank')).toBeGreaterThan(1)
  })

  it('refine이 붙은 명령과 칭호·묘사 명령이 id 있는 명령에 들어 있다', () => {
    expect(withId.map((branch) => branch.type)).toEqual(
      expect.arrayContaining([
        'combat:attack',
        'item:use',
        'character:showTitle',
        'character:setTitle',
        'character:clearTitle',
        'character:setDescription',
      ]),
    )
  })

  it('id가 없는 명령은 핸드셰이크뿐이다', () => {
    expect(withoutId.map((branch) => branch.type)).toEqual(['system:ready'])
  })

  it('모르는 스키마 종류를 만나면 건너뛰지 않고 던진다', () => {
    const piped = z.strictObject({ type: z.literal('x') }).transform((value) => value)

    expect(() => listBranches(piped)).toThrow('열거할 줄 모르는')
    expect(() => listBranches(z.union([z.strictObject({ type: z.literal('x') }), piped]))).toThrow(
      '열거할 줄 모르는',
    )
  })
})

describe('상관 키 상한', () => {
  it('상한은 64자다', () => {
    expect(CORRELATION_ID_MAX).toBe(64)
  })

  it.each(cases)('%s — 65자 id를 id 때문에 거부한다', (_label, branch) => {
    expect(idIssueCodes(branch, { id: 'x'.repeat(65) })).toEqual(['too_big'])
  })

  it.each(cases)('%s — 생략·빈 문자열·64자 id를 받는다', (_label, branch) => {
    expect(idIssueCodes(branch, {})).toEqual([])
    expect(idIssueCodes(branch, { id: '' })).toEqual([])
    expect(idIssueCodes(branch, { id: 'x'.repeat(64) })).toEqual([])
  })

  it.each(cases)('%s — 문자열이 아닌 id를 거부한다', (_label, branch) => {
    expect(idIssueCodes(branch, { id: 42 })).toEqual(['invalid_type'])
    expect(idIssueCodes(branch, { id: null })).toEqual(['invalid_type'])
  })

  it.each(cases)('%s — 공통 스키마를 그대로 쓴다', (_label, branch) => {
    expect(branch.schema.shape.id).toBe(correlationIdFieldSchema)
  })
})
