// 상한이 없던 세 명령 필드의 길이 상한(alias-followups 스펙 §3.2). 명령만 좁히고, 서버가 만드는 값을 싣는
// 이벤트는 좁히지 않는다 — 좁히면 클라이언트가 프레임을 버릴 위험만 생긴다.
import { describe, expect, it } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { serverEventSchema } from './events.js'
import { CHAT_TEXT_MAX, COMMAND_ID_MAX } from './payloads.js'

interface FieldCase {
  readonly field: string
  readonly max: number
  readonly frame: (value: string) => Record<string, unknown>
}

const COMMAND_FIELDS: readonly FieldCase[] = [
  {
    field: 'promptId',
    max: 64,
    frame: (promptId) => ({ type: 'session:reply', promptId, value: '1' }),
  },
  {
    field: 'characterId',
    max: 64,
    frame: (characterId) => ({ type: 'session:selectCharacter', characterId }),
  },
  { field: 'text', max: 512, frame: (text) => ({ type: 'debug:echo', text }) },
]

const EVENT_FIELDS: readonly FieldCase[] = [
  {
    field: 'promptId',
    max: COMMAND_ID_MAX,
    frame: (promptId) => ({ type: 'session:prompt', promptId, kind: 'createField' }),
  },
  { field: 'text', max: CHAT_TEXT_MAX, frame: (text) => ({ type: 'debug:echo:result', text }) },
]

/** 거부된 프레임의 문제를 `필드: 코드`로 모은다 — 다른 필드 때문에 거부된 것과 구분한다. */
function commandIssues(frame: Record<string, unknown>): string[] {
  const result = clientCommandSchema.safeParse(frame)
  if (result.success) return []
  return result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.code}`)
}

describe('명령 필드 상한', () => {
  it.each(COMMAND_FIELDS)('$field — $max자는 받고 한 글자 더 길면 거부한다', (row) => {
    expect(commandIssues(row.frame('가'.repeat(row.max)))).toEqual([])
    expect(commandIssues(row.frame('가'.repeat(row.max + 1)))).toEqual([`${row.field}: too_big`])
  })

  it.each(COMMAND_FIELDS)('$field — 빈 문자열을 거부한다', (row) => {
    expect(commandIssues(row.frame(''))).toEqual([`${row.field}: too_small`])
  })
})

describe('이벤트 필드는 좁히지 않는다', () => {
  it.each(EVENT_FIELDS)('$field — 명령 상한을 넘는 값도 받는다', (row) => {
    expect(serverEventSchema.safeParse(row.frame('가'.repeat(row.max + 1))).success).toBe(true)
  })
})
