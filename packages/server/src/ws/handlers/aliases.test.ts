import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema, type AliasEntry, type Character, type ClientCommand } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createAliasHandler } from './aliases.js'

/**
 * alias:list·alias:define·alias:delete 핸들러 — 원본 `ply_aliases`(alias.c:153-228)의 목록·정의·삭제 판정을
 * 고정한다(command-aliases 스펙 §3.3, D4·D6·D14). 정의 거부 순서는 중복(:206) → "이름 본문" 70바이트(:213) →
 * 50개(:139)이고, 성공은 새 배열을 라이브 `register` → `markCharacterDirty` 1회 순서로 확정한다.
 * 기대 문구는 원본(`iconv -f euc-kr alias.c`)에서 옮긴 리터럴이다.
 */

const ACTOR = 'char-alias'

interface HarnessOptions {
  readonly aliases?: readonly AliasEntry[]
  readonly registered?: boolean
}

/** fake 레지스트리 — register·markCharacterDirty 호출 순서를 한 목록에 기록한다. */
function makeHarness(opts: HarnessOptions = {}) {
  const calls: string[] = []
  const entries = new Map<string, LiveCharacter>()
  const character: Character =
    opts.aliases === undefined
      ? makeCharacter({ _id: ACTOR })
      : makeCharacter({ _id: ACTOR, aliases: opts.aliases.map((e) => ({ ...e })) })
  const original: LiveCharacter = { character, inventory: [] }
  if (opts.registered !== false) entries.set(ACTOR, original)
  const get = vi.fn((id: string) => entries.get(id))
  const register = vi.fn((l: LiveCharacter) => {
    calls.push('register')
    entries.set(l.character._id, l)
  })
  const markCharacterDirty = vi.fn<MarkCharacterDirty>(() => {
    calls.push('markCharacterDirty')
  })
  const handler = createAliasHandler({ liveRegistry: { get, register }, markCharacterDirty })
  const actor = { accountId: 'a-1', characterId: ACTOR }
  return {
    calls,
    original,
    register,
    markCharacterDirty,
    run: (command: ClientCommand) => handler(command, actor),
  }
}

/** register에 넘긴 캐릭터 문서. */
function registered(h: ReturnType<typeof makeHarness>): Character | undefined {
  return h.register.mock.calls[0]?.[0].character
}

/** n개의 서로 다른 짧은 항목. */
function fill(n: number): AliasEntry[] {
  return Array.from({ length: n }, (_, i) => ({ name: `a${i}`, body: '북' }))
}

const SEED: AliasEntry[] = [
  { name: 'ㄱ', body: '북' },
  { name: '공', body: '$1 때려' },
  { name: 'ㅂ', body: '$1 버려' },
]

describe('createAliasHandler — alias:list', () => {
  it.each([
    ['show', 'list'],
    ['sync', 'sync'],
  ] as const)(
    'purpose %s → alias:table{reason:%s, entries}이고 확정하지 않는다',
    (purpose, reason) => {
      const h = makeHarness({ aliases: SEED })

      const result = h.run({ type: 'alias:list', purpose })

      expect(result).toEqual([{ type: 'alias:table', reason, entries: SEED }])
      expect(h.calls).toEqual([])
    },
  )

  it('aliases 키가 없으면 entries는 빈 배열이다', () => {
    const h = makeHarness()

    expect(h.run({ type: 'alias:list', purpose: 'show' })).toEqual([
      { type: 'alias:table', reason: 'list', entries: [] },
    ])
    expect(h.calls).toEqual([])
  })

  it('응답은 와이어 스키마를 통과한다', () => {
    const h = makeHarness({ aliases: SEED })
    const result = h.run({ type: 'alias:list', purpose: 'sync', id: 'l1' })

    for (const event of [result].flat()) {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    }
  })
})

describe('createAliasHandler — alias:define 성공', () => {
  it('끝에 붙인 새 배열을 register → markCharacterDirty 각 1회 순서로 확정하고 set 표를 돌려준다', () => {
    const h = makeHarness({ aliases: SEED })
    const before = structuredClone(h.original)

    const result = h.run({ type: 'alias:define', name: 'ㅈ', body: '$* 잡담', id: 'd1' })

    const expected = [...SEED, { name: 'ㅈ', body: '$* 잡담' }]
    expect(h.calls).toEqual(['register', 'markCharacterDirty'])
    const doc = registered(h)
    expect(doc?.aliases).toEqual(expected)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ACTOR, doc)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toBe(doc)
    expect(result).toEqual([{ type: 'alias:table', reason: 'set', entries: expected }])
    // 라이브 원본 엔트리·배열은 바뀌지 않는다.
    expect(h.original).toEqual(before)
    expect(doc?.aliases).not.toBe(h.original.character.aliases)
  })

  it('aliases 키가 없는 문서에 첫 항목을 정의한다', () => {
    const h = makeHarness()

    const result = h.run({ type: 'alias:define', name: 'ㄱ', body: '북' })

    expect(registered(h)?.aliases).toEqual([{ name: 'ㄱ', body: '북' }])
    expect(result).toEqual([
      { type: 'alias:table', reason: 'set', entries: [{ name: 'ㄱ', body: '북' }] },
    ])
  })

  it('49개에서 50번째는 통과한다', () => {
    const h = makeHarness({ aliases: fill(49) })

    h.run({ type: 'alias:define', name: 'z', body: '북' })

    expect(registered(h)?.aliases).toHaveLength(50)
  })
})

describe('createAliasHandler — alias:define 거부 판정 순서(alias.c:204-214, :138-141)', () => {
  const longBody = 'x'.repeat(69) // 이름 a(1) + 1 + 69 = 71바이트
  const rows = [
    {
      line: ':206',
      label: '같은 이름 + 70바이트 초과 + 50개',
      aliases: [{ name: 'a', body: '북' }, ...fill(49)],
      body: longBody,
      message: '그 줄임말은 이미 설정되어 있습니다.',
    },
    {
      line: ':213',
      label: '70바이트 초과 + 50개',
      aliases: fill(50),
      body: longBody,
      message: '줄임말의 전체적 길이가 너무 깁니다.',
    },
    {
      line: ':139',
      label: '50개만',
      aliases: fill(50),
      body: '북',
      message: '더이상 줄임말을 설정할 수 없습니다.',
    },
  ]

  it.each(rows)(
    '$line $label → rule_rejected "$message", 확정 0회',
    ({ aliases, body, message }) => {
      const h = makeHarness({ aliases })

      const result = h.run({ type: 'alias:define', name: 'a', body, id: 'd9' })

      expect(result).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message,
        correlationId: 'd9',
      })
      expect(h.calls).toEqual([])
    },
  )
})

describe('createAliasHandler — 70바이트 경계(alias.c:211-214)', () => {
  it.each([
    ['a + 1 + 본문 68바이트 = 70 통과', 'a', 'x'.repeat(68), true],
    ['a + 1 + 본문 69바이트 = 71 거부', 'a', 'x'.repeat(69), false],
    ['공(2) + 1 + 한글 33자 + ASCII 1자(67) = 70 통과', '공', `${'가'.repeat(33)}x`, true],
    ['공(2) + 1 + 한글 34자(68) = 71 거부', '공', '가'.repeat(34), false],
  ] as const)('%s', (_label, name, body, accepted) => {
    const h = makeHarness({ aliases: [] })

    const result = h.run({ type: 'alias:define', name, body, id: 'b1' })

    if (accepted) {
      expect(h.calls).toEqual(['register', 'markCharacterDirty'])
      expect(registered(h)?.aliases).toEqual([{ name, body }])
    } else {
      expect(result).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message: '줄임말의 전체적 길이가 너무 깁니다.',
        correlationId: 'b1',
      })
      expect(h.calls).toEqual([])
    }
  })
})

describe('createAliasHandler — alias:delete', () => {
  it('가운데 항목을 지우면 나머지 순서를 유지하고 1회 확정한 뒤 deleted 표를 돌려준다', () => {
    const h = makeHarness({ aliases: SEED })
    const before = structuredClone(h.original)

    const result = h.run({ type: 'alias:delete', name: '공', id: 'x1' })

    const expected = [SEED[0], SEED[2]]
    expect(h.calls).toEqual(['register', 'markCharacterDirty'])
    expect(registered(h)?.aliases).toEqual(expected)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toBe(registered(h))
    expect(result).toEqual([{ type: 'alias:table', reason: 'deleted', entries: expected }])
    expect(h.original).toEqual(before)
  })

  it('마지막 하나를 지우면 저장 값은 빈 배열이다(키 삭제 아님)', () => {
    const h = makeHarness({ aliases: [{ name: 'ㄱ', body: '북' }] })

    const result = h.run({ type: 'alias:delete', name: 'ㄱ' })

    const doc = registered(h)
    expect(doc !== undefined && 'aliases' in doc).toBe(true)
    expect(doc?.aliases).toEqual([])
    expect(result).toEqual([{ type: 'alias:table', reason: 'deleted', entries: [] }])
  })

  it.each([
    { line: ':191', aliases: SEED, message: '그 이름으로 설정된 줄임말이 없습니다.' },
    { line: ':191', aliases: undefined, message: '그 이름으로 설정된 줄임말이 없습니다.' },
  ])('$line 없는 이름 → rule_rejected "$message", 확정 0회', ({ aliases, message }) => {
    const h = makeHarness({ aliases })

    const result = h.run({ type: 'alias:delete', name: '없음', id: 'x2' })

    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message,
      correlationId: 'x2',
    })
    expect(h.calls).toEqual([])
  })
})

describe('createAliasHandler — 라이브 미등록·다른 type', () => {
  it.each<ClientCommand>([
    { type: 'alias:list', purpose: 'show', id: 'm1' },
    { type: 'alias:define', name: 'ㄱ', body: '북', id: 'm1' },
    { type: 'alias:delete', name: 'ㄱ', id: 'm1' },
  ])('%o → error{internal, correlationId}이고 확정하지 않는다', (command) => {
    const h = makeHarness({ registered: false })

    const result = h.run(command)

    expect(result).toMatchObject({ type: 'error', code: 'internal', correlationId: 'm1' })
    expect(h.calls).toEqual([])
  })

  it('id가 없으면 correlationId를 싣지 않는다', () => {
    const h = makeHarness({ registered: false })

    const result = h.run({ type: 'alias:list', purpose: 'sync' })

    expect(result).toMatchObject({ type: 'error', code: 'internal' })
    expect(result).not.toHaveProperty('correlationId')
  })

  it('다른 type은 undefined다', () => {
    const h = makeHarness({ aliases: SEED })

    expect(h.run({ type: 'character:setOption', option: 'wimpy' })).toBeUndefined()
    expect(h.calls).toEqual([])
  })
})
