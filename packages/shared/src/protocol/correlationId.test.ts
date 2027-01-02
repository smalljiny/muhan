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

/** 스키마 자체에 refine 같은 검사가 붙어 있는지 — 객체라면 필드가 아니라 객체 수준 검사다. */
function hasChecks(schema: z.ZodObject | z.ZodUnion): boolean {
  return (schema.def.checks ?? []).length > 0
}

/**
 * 스키마를 명령 갈래로 편다. 유니온은 멤버마다 재귀하고(판별 유니온도 ZodUnion이다), Zod 4의 refine은
 * ZodObject를 그대로 돌려줘 따로 풀 것이 없다. 그 밖의 종류(pipe·lazy 등)는 건너뛰지 않고 던진다 —
 * 조용히 빠진 갈래가 없어야 전수다.
 */
function listBranches(schema: unknown): CommandBranch[] {
  if (schema instanceof z.ZodUnion) {
    // 유니온에 붙은 검사는 갈래만 봐서는 보이지 않는다.
    if (hasChecks(schema)) throw new Error('유니온에 붙은 검사는 갈래로 펼 수 없다')
    return schema.options.flatMap(listBranches)
  }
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

type CommandSample = Readonly<Record<string, unknown>> & { readonly type: string }

/**
 * 객체 수준 검사가 붙은 갈래마다 하나씩 두는 올바른 프레임(`id` 없음). Zod는 필수 필드가 빠지면 객체 수준
 * 검사를 돌리지 않으므로, 그 검사가 `id`를 막는지는 나머지가 다 맞는 프레임으로만 보인다.
 */
const REFINED_SAMPLES: readonly CommandSample[] = [
  { type: 'chat:action', action: '웃어', target: '상인', ordinal: 2 },
  { type: 'world:door', action: 'unlock', exit: '동', key: '열쇠', keyOrdinal: 2 },
  { type: 'item:shop', action: 'buy', target: '검', ordinal: 2 },
  { type: 'item:merchant', action: 'buy', merchant: '상인', merchantOrdinal: 2, target: '검' },
  { type: 'combat:attack', target: '토끼', ordinal: 2 },
  { type: 'talk:ask', target: '포졸', ordinal: 2 },
  { type: 'item:get', target: '검', ordinal: 2 },
  { type: 'item:drop', target: '검', ordinal: 2 },
  { type: 'item:put', target: '검', containerTarget: '상자', containerOrdinal: 2 },
  { type: 'item:take', target: '검', containerTarget: '상자', containerOrdinal: 2 },
  { type: 'item:wear', target: '갑옷', ordinal: 2 },
  { type: 'item:remove', target: '갑옷', ordinal: 2 },
  { type: 'item:wield', target: '검', ordinal: 2 },
  { type: 'item:hold', target: '횃불', ordinal: 2 },
  { type: 'progress:cast', spell: '회복', target: '토끼', ordinal: 2 },
  { type: 'item:drink', target: '물약', ordinal: 2 },
  { type: 'item:read', target: '두루마리', castTarget: '토끼', castOrdinal: 2 },
  { type: 'item:zap', target: '막대', castTarget: '토끼', castOrdinal: 2 },
  { type: 'item:use', target: '막대', castTarget: '토끼', castOrdinal: 2 },
  { type: 'character:setOption', option: 'wimpy', value: 10 },
  { type: 'item:bank', action: 'deposit', amount: 100 },
  { type: 'item:bank', action: 'withdraw', amount: 100 },
  { type: 'item:bank', action: 'store', target: '검', ordinal: 2 },
  { type: 'item:bank', action: 'retrieve', target: '검', ordinal: 2 },
  { type: 'world:push', target: '바위', ordinal: 2 },
  { type: 'world:go', exit: '동굴', exitOrdinal: 2 },
  { type: 'group:lose', target: '친구', ordinal: 2 },
  { type: 'world:hideItem', target: '사과', ordinal: 2 },
]

/** 실패 출력에 보일 갈래 이름 — 같은 type의 갈래는 나머지 리터럴 필드(action)로 가른다. */
function branchLabel({ schema }: CommandBranch): string {
  return Object.values(schema.shape)
    .flatMap((field) => (field instanceof z.ZodLiteral ? [String(field.value)] : []))
    .join(' ')
}

function accepts(branch: CommandBranch, sample: CommandSample): boolean {
  return branch.schema.safeParse(sample).success
}

/** 통과하는 견본이 하나도 없는 갈래의 이름. */
function unsampledLabels(
  targets: readonly CommandBranch[],
  samples: readonly CommandSample[],
): string[] {
  return targets
    .filter((branch) => !samples.some((sample) => accepts(branch, sample)))
    .map(branchLabel)
}

/** 견본에 id를 실었을 때 난 문제 전부. 경로 없는 객체 수준 문제도 보이게 거르지 않는다. */
function sampleIssues(branch: CommandBranch, sample: CommandSample, id: string): string[] {
  const result = branch.schema.safeParse({ ...sample, id })
  if (result.success) return []
  return result.error.issues.map((issue) => `${issue.path.join('.')}:${issue.code}`)
}

const branches = listBranches(clientCommandSchema)
const withId = branches.filter((branch) => 'id' in branch.schema.shape)
const withoutId = branches.filter((branch) => !('id' in branch.schema.shape))
// 같은 type의 갈래(info:query 등)를 실패 출력에서 구분하려고 번호를 붙인다.
const cases = withId.map((branch, index) => [`${index} ${branch.type}`, branch] as const)
const refined = withId.filter((branch) => hasChecks(branch.schema))
const sampleCases = refined.flatMap((branch) =>
  REFINED_SAMPLES.filter((sample) => accepts(branch, sample)).map(
    (sample) => [branchLabel(branch), branch, sample] as const,
  ),
)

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

  it('유니온에 검사가 붙어 있으면 던진다', () => {
    const union = z.union([z.strictObject({ type: z.literal('x') })])

    expect(listBranches(union)).toHaveLength(1)
    expect(() => listBranches(union.refine(() => true))).toThrow('유니온에 붙은 검사')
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

describe('객체 수준 검사와 상관 키', () => {
  it('객체 수준 검사가 붙은 갈래마다 견본이 있다', () => {
    expect(unsampledLabels(refined, REFINED_SAMPLES)).toEqual([])
  })

  it.each(REFINED_SAMPLES.map((sample) => [JSON.stringify(sample), sample] as const))(
    '%s — 견본은 검사가 붙은 갈래 하나에 쓰인다',
    (_label, sample) => {
      expect(refined.filter((branch) => accepts(branch, sample))).toHaveLength(1)
    },
  )

  it.each(sampleCases)('%s — 견본의 65자 id는 too_big 하나만 난다', (_label, branch, sample) => {
    expect(sampleIssues(branch, sample, 'x'.repeat(65))).toEqual(['id:too_big'])
  })

  it.each(sampleCases)(
    '%s — 견본은 생략·빈 문자열·64자 id로 통과한다',
    (_label, branch, sample) => {
      expect(accepts(branch, sample)).toBe(true)
      expect(sampleIssues(branch, sample, '')).toEqual([])
      expect(sampleIssues(branch, sample, 'x'.repeat(64))).toEqual([])
    },
  )

  describe.each([
    ['id 경로로', ['id'], 'id:custom'],
    ['경로 없이', [], ':custom'],
  ])('가짜 명령의 객체 수준 검사가 %s id를 막을 때', (_label, path, expected) => {
    const schema = z
      .strictObject({
        type: z.literal('fake:refined'),
        target: z.string(),
        id: correlationIdFieldSchema,
      })
      .refine((command) => command.id === undefined, { path })
    const [fake] = listBranches(schema)
    const sample = { type: 'fake:refined', target: '검' }

    it('필수 필드가 빠진 프레임으로는 걸리지 않고 견본으로는 걸린다', () => {
      expect(idIssueCodes(fake!, { id: '' })).toEqual([])
      expect(idIssueCodes(fake!, { id: 'x'.repeat(64) })).toEqual([])
      expect(idIssueCodes(fake!, { id: 'x'.repeat(65) })).toEqual(['too_big'])

      expect(sampleIssues(fake!, sample, '')).toEqual([expected])
      expect(sampleIssues(fake!, sample, 'x'.repeat(64))).toEqual([expected])
      expect(sampleIssues(fake!, sample, 'x'.repeat(65))).toEqual(['id:too_big', expected])
    })

    it('견본이 없으면 명령 이름을 돌려준다', () => {
      expect(hasChecks(fake!.schema)).toBe(true)
      expect(unsampledLabels([fake!], [])).toEqual(['fake:refined'])
      expect(unsampledLabels([fake!], [sample])).toEqual([])
    })
  })
})
