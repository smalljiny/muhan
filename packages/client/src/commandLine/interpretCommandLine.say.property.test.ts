// 입력란 말하기 해석 property(command-line-say 스펙 §3.4 property 1~3) — 임의 본문의 말하기 줄과
// 말·"·' 동사 줄은 passthrough로 새지 않고, 명령이면 와이어 스키마를 통과한다.
// property 4(기존 interpretCommandLine.property.test.ts 무수정 통과)는 그 파일이 맡는다.
import fc from 'fast-check'
import { chatMessageCommandSchema, clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'

// 거부 문구는 리터럴로 적는다 — 구현 상수(CHAT_LOCAL_REJECT)로 기대값을 만들지 않는다.
const SAY_EMPTY = '뭘 말하고 싶으세요?' // command2.c:664
const TOO_LONG = '너무 깁니다.' // 포트 문구 — 채팅 동사 상한 거부 선례

const SPEECH_ENDINGS = [' ', '.', '!', '?'] as const
const SAY_VERBS = ['말', '"', "'"] as const
const REPEAT_PREFIX = '!'

// 임의 본문 — 짧은 임의 유니코드 문자열과 상한(512)을 넘는·경계 근처의 긴 본문을 섞는다.
const body = fc.oneof(
  { arbitrary: fc.fullUnicodeString({ maxLength: 60 }), weight: 6 },
  { arbitrary: fc.constantFrom('가'.repeat(600), '가'.repeat(511), '가'.repeat(512)), weight: 1 },
  { arbitrary: fc.constantFrom('😀'.repeat(300), '😀'.repeat(600)), weight: 1 },
  {
    arbitrary: fc
      .tuple(fc.fullUnicodeString({ maxLength: 20 }), fc.integer({ min: 500, max: 700 }))
      .map(([s, n]) => s + 'a'.repeat(n)),
    weight: 1,
  },
)

// 생성기 A(말하기 줄): 본문 + 끝 글자. `!`로 시작하는 줄은 직전 명령 반복(범위 밖)이라 뺀다.
const speechLine = fc
  .tuple(body, fc.constantFrom(...SPEECH_ENDINGS))
  .map(([text, ending]) => text + ending)
  .filter((line) => !line.startsWith(REPEAT_PREFIX))

// 생성기 B(말 동사 줄): 머리 + ' ' + 말·"·'. 동사가 마지막 ' ' 뒤 한 글자라 말하기 끝 글자로
// 끝나지 않지만, 생성기가 바뀌어 말하기 줄이 섞이지 않도록 끝 글자 방어 필터를 둔다. `!`로 시작하는 줄은 뺀다.
const sayVerbLine = fc
  .tuple(body, fc.constantFrom(...SAY_VERBS))
  .map(([head, verb]) => `${head} ${verb}`)
  .filter((line) => !line.startsWith(REPEAT_PREFIX))
  .filter((line) => !(SPEECH_ENDINGS as readonly string[]).includes(line.slice(-1)))

/** 테스트 안 머리 계산 — trim → 마지막 ' ' 앞 → trim, 공백이 없으면 ''. */
function expectedHead(line: string): string {
  const trimmed = line.trim()
  const lastSpace = trimmed.lastIndexOf(' ')
  return lastSpace < 0 ? '' : trimmed.slice(0, lastSpace).trim()
}

/**
 * 결과가 정확한 say 명령이거나 두 거부 중 하나인지 단언한다. 어느 쪽인지는 shared 스키마로 정한다
 * (zod max는 UTF-16 길이가 넘으면 코드 포인트로 다시 세므로 UTF-16 길이로 직접 판정하지 않는다).
 */
function assertSayOutcome(line: string, text: string): void {
  const result = interpretCommandLine(line)
  expect(result.kind).not.toBe('passthrough')
  if (text === '') {
    expect(result).toEqual({ kind: 'reject', message: SAY_EMPTY })
  } else if (chatMessageCommandSchema.shape.text.safeParse(text).success) {
    expect(result).toEqual({
      kind: 'command',
      command: { type: 'chat:message', channel: 'say', text },
    })
  } else {
    expect(result).toEqual({ kind: 'reject', message: TOO_LONG })
  }
}

/** property 3 — 명령이면 서버와 같은 와이어 스키마를 통과한다(bad_payload 없음). */
function assertSchemaValid(line: string): void {
  const result = interpretCommandLine(line)
  if (result.kind === 'command') {
    expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
  }
}

describe('interpretCommandLine say properties', () => {
  it('property 1: 말하기 줄은 trim한 줄을 방 말하기로 보내거나 빈 본문·상한으로 거부한다', () => {
    fc.assert(
      fc.property(speechLine, (line) => assertSayOutcome(line, line.trim())),
      { numRuns: 1000 },
    )
  })

  it('property 2: 말·"·\' 동사 줄은 동사 앞 원문을 방 말하기로 보내거나 같은 두 문구로 거부한다', () => {
    fc.assert(
      fc.property(sayVerbLine, (line) => assertSayOutcome(line, expectedHead(line))),
      { numRuns: 1000 },
    )
  })

  it('property 3: 두 생성기 모두 명령이면 clientCommandSchema를 통과한다', () => {
    fc.assert(fc.property(speechLine, assertSchemaValid), { numRuns: 500 })
    fc.assert(fc.property(sayVerbLine, assertSchemaValid), { numRuns: 500 })
  })

  it('긴 본문 생성기가 상한 거부 갈래를 밟는다', () => {
    expect(interpretCommandLine(`${'가'.repeat(600)}.`)).toEqual({
      kind: 'reject',
      message: TOO_LONG,
    })
    expect(interpretCommandLine(`${'가'.repeat(600)} 말`)).toEqual({
      kind: 'reject',
      message: TOO_LONG,
    })
  })
})
