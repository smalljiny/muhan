import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema, type AliasEntry, type ClientCommand } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createAliasHandler } from './aliases.js'

/**
 * alias:delete가 지울 항목을 고르는 순서(stored-name-rule-gaps 스펙 §3.2, G2). 이름이 정확히 같은 항목이 먼저고,
 * 없으면 이름 금지 문자를 지운 이름이 같은 첫 항목이다. 보이지 않는 문자는 모두 이스케이프로 적는다.
 */

const ACTOR = 'char-alias-delete'
const NOT_FOUND = '그 이름으로 설정된 줄임말이 없습니다.'

const PLAIN: AliasEntry = { name: '북', body: '북쪽' }
const HIDDEN: AliasEntry = { name: '북\u200B', body: '숨은 북' }
const HIDDEN_TOO: AliasEntry = { name: '\uFE0F북', body: '숨은 북 둘' }
const BLANK: AliasEntry = { name: '\u2800', body: '빈칸' }
const OTHER: AliasEntry = { name: 'ㄱ', body: '남' }

/** 확정된 표가 다음 요청에 이어지는 fake 레지스트리. */
function makeHarness(aliases: readonly AliasEntry[]) {
  const character = makeCharacter({ _id: ACTOR, aliases: aliases.map((e) => ({ ...e })) })
  let live: LiveCharacter = { character, inventory: [] }
  const register = vi.fn((next: LiveCharacter) => {
    live = next
  })
  const markCharacterDirty = vi.fn<MarkCharacterDirty>()
  const handler = createAliasHandler({
    liveRegistry: { get: () => live, register },
    markCharacterDirty,
  })
  const remove = (name: string) => {
    const command: ClientCommand = { type: 'alias:delete', name, id: 'x1' }
    return handler(command, { accountId: 'a-1', characterId: ACTOR })
  }
  return { register, markCharacterDirty, remove, table: () => live.character.aliases }
}

type Harness = ReturnType<typeof makeHarness>

/** 한 번 지우면 rest만 남고, 등록과 마킹이 1회씩 는다. */
function expectDeleted(h: Harness, name: string, rest: readonly AliasEntry[]): void {
  h.register.mockClear()
  h.markCharacterDirty.mockClear()

  const result = h.remove(name)

  expect(result).toEqual([{ type: 'alias:table', reason: 'deleted', entries: rest }])
  for (const event of [result].flat()) {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  }
  expect(h.table()).toEqual(rest)
  expect(h.register).toHaveBeenCalledTimes(1)
  expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
}

/** 원문 문구로 거부하고 표·등록·마킹이 그대로다. */
function expectNotFound(h: Harness, name: string): void {
  const before = structuredClone(h.table())

  expect(h.remove(name)).toEqual({
    type: 'error',
    code: 'rule_rejected',
    message: NOT_FOUND,
    correlationId: 'x1',
  })
  expect(h.table()).toEqual(before)
  expect(h.register).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
}

describe('alias:delete — 금지 문자가 든 항목', () => {
  it('저장된 이름을 그대로 보내면 그 항목을 지운다', () => {
    expectDeleted(makeHarness([OTHER, HIDDEN]), HIDDEN.name, [OTHER])
  })

  it('보이는 글자만 보내도 지운다', () => {
    expectDeleted(makeHarness([OTHER, HIDDEN]), '북', [OTHER])
  })

  it('요청에만 금지 문자가 있어도 보이는 글자가 같은 항목을 지운다', () => {
    expectDeleted(makeHarness([OTHER, PLAIN]), '북\u200D', [OTHER])
  })
})

describe('alias:delete — 보이는 글자가 같은 항목이 둘', () => {
  it.each([
    ['정확한 항목이 앞', [PLAIN, HIDDEN]],
    ['정확한 항목이 뒤', [HIDDEN, PLAIN]],
  ])('%s: 정확한 쪽을 먼저, 다음 요청에서 나머지를 지운다', (_label, aliases) => {
    const h = makeHarness(aliases)

    expectDeleted(h, '북', [HIDDEN])
    expectDeleted(h, '북', [])
  })

  it.each([
    ['정확한 항목이 앞', [HIDDEN, PLAIN]],
    ['정확한 항목이 뒤', [PLAIN, HIDDEN]],
  ])('%s: 금지 문자가 든 이름을 그대로 보내면 그쪽을 먼저 지운다', (_label, aliases) => {
    expectDeleted(makeHarness(aliases), HIDDEN.name, [PLAIN])
  })

  it('정확히 같은 항목이 없으면 첫 항목 하나만 지운다', () => {
    expectDeleted(makeHarness([OTHER, HIDDEN_TOO, HIDDEN]), '북', [OTHER, HIDDEN])
  })
})

describe('alias:delete — 금지 문자뿐인 이름', () => {
  it('정확히 같은 항목을 지운다', () => {
    expectDeleted(makeHarness([PLAIN, BLANK]), BLANK.name, [PLAIN])
  })

  it('정확히 같은 항목이 없으면 다른 금지 문자뿐인 항목이 있어도 거부한다', () => {
    expectNotFound(makeHarness([BLANK, PLAIN]), '\u200B')
  })

  it('금지 문자뿐인 항목은 보통 이름 요청에 지워지지 않는다', () => {
    expectNotFound(makeHarness([BLANK, OTHER]), '북')
  })
})
