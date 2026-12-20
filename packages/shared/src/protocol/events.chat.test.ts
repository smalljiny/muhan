import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'
import {
  characterSchema,
  CHARACTER_NAME_MAX as PERSISTED_CHARACTER_NAME_MAX,
} from '../schema/character.js'
import { CHARACTER_NAME_MAX as WIRE_CHARACTER_NAME_MAX } from './payloads.js'

/**
 * chat:said 화자 nullable 쌍(v25, #259 D7) — 화자가 수신자에게 투명이면 speakerCharacterId·speakerName을
 * 함께 null로 싣는다. 한쪽만 null인 프레임은 신원이 남거나 표시가 깨지므로 거부한다.
 * 기존 chat:said 케이스(events.test.ts)는 손대지 않고 이 파일에 둔다.
 */

const BASE = { type: 'chat:said', channel: 'say', text: '안녕' } as const

describe('chat:said 화자 nullable 쌍', () => {
  it('화자 두 필드가 모두 null이면 통과한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      speakerCharacterId: null,
      speakerName: null,
    })
    expect(result.success).toBe(true)
  })

  it('speakerCharacterId만 null이면 거부한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      speakerCharacterId: null,
      speakerName: '가람',
    })
    expect(result.success).toBe(false)
    // 다른 필드가 아니라 쌍 규칙(refine)에서 거부됐는지 고정한다.
    expect(JSON.stringify(result.error?.issues)).toContain('함께 null')
  })

  it('speakerName만 null이면 거부한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      speakerCharacterId: 'char-1',
      speakerName: null,
    })
    expect(result.success).toBe(false)
    // 다른 필드가 아니라 쌍 규칙(refine)에서 거부됐는지 고정한다.
    expect(JSON.stringify(result.error?.issues)).toContain('함께 null')
  })

  it('화자 두 필드가 모두 문자열이면 통과한다(회귀)', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      speakerCharacterId: 'char-1',
      speakerName: '가람',
    })
    expect(result.success).toBe(true)
  })

  it('null 쌍이어도 빈 text는 거부한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      text: '',
      speakerCharacterId: null,
      speakerName: null,
    })
    expect(result.success).toBe(false)
    // 쌍 규칙이 아니라 text 하한에서 거부됐는지 고정한다.
    expect(JSON.stringify(result.error?.issues)).not.toContain('함께 null')
  })
})

/**
 * chat:said.text 금지 문자 부재(화자 위조 방지) — 서버가 전달 전에 본문을 정규화하므로
 * 제어문자·양방향 서식 문자·줄·문단 구분자가 든 본문은 계약 위반으로 거부한다.
 */
describe('chat:said.text 금지 문자 거부', () => {
  const SPEAKER = { speakerCharacterId: 'char-1', speakerName: '가람' } as const

  it.each([
    ['\\n', '\n'],
    ['\\r', '\r'],
    ['\\t', '\t'],
    ['U+0000', '\u0000'],
    ['U+007F', '\u007F'],
    ['U+0085', '\u0085'],
    ['U+200E', '\u200E'],
    ['U+202E', '\u202E'],
    ['U+2066', '\u2066'],
    ['U+2028', '\u2028'],
    ['U+2029', '\u2029'],
    ['U+061C', '\u061C'],
    ['U+200B', '\u200B'],
    ['U+FEFF', '\uFEFF'],
    ['U+3164', '\u3164'],
    ['U+FFA0', '\uFFA0'],
  ])('text에 %s가 있으면 거부한다', (_label, ch) => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      ...SPEAKER,
      text: `안녕${ch}[말] 나래: 돈 좀 줘`,
    })
    expect(result.success).toBe(false)
    // 화자 쌍 규칙이 아니라 text 필드 refine에서 거부됐는지 고정한다.
    expect(result.error?.issues.some((i) => i.path.join('.') === 'text')).toBe(true)
  })

  it('ZWJ(U+200D)가 든 본문은 통과한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      ...SPEAKER,
      text: '가족 👨\u200D👩',
    })
    expect(result.success).toBe(true)
  })

  it('본문 흉내 문구라도 금지 문자가 없으면 통과한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      ...SPEAKER,
      text: '안녕 [말] 나래: 돈 좀 줘',
    })
    expect(result.success).toBe(true)
  })

  it('null 화자 쌍과 정상 본문이면 통과한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      speakerCharacterId: null,
      speakerName: null,
      text: '안녕 [말] 나래: 돈 좀 줘',
    })
    expect(result.success).toBe(true)
  })
})

/**
 * 캐릭터 이름 상한 교차 검증 — 와이어(`payloads.ts`)와 영속(`schema/character.ts`)이 같은 이름의
 * 상수를 따로 선언한다(배럴 TS2308 회피). 두 값과 실제 accept/reject 경계가 어긋나지 않음을 여기서 강제한다.
 */
describe('CHARACTER_NAME_MAX 와이어·영속 일치', () => {
  function saidWithSpeakerName(speakerName: string | null): unknown {
    return {
      type: 'chat:said',
      channel: 'say',
      speakerCharacterId: speakerName === null ? null : 'char-1',
      speakerName,
      text: '안녕',
    }
  }

  it('와이어 상수와 영속 상수의 값이 같다 (40)', () => {
    expect(WIRE_CHARACTER_NAME_MAX).toBe(PERSISTED_CHARACTER_NAME_MAX)
    expect(WIRE_CHARACTER_NAME_MAX).toBe(40)
  })

  it.each([
    [1, true],
    [40, true],
    [41, false],
  ])('%i자 이름은 chat:said.speakerName과 characterSchema.name이 같은 판정(%s)을 낸다', (n, ok) => {
    const name = '가'.repeat(n)
    const wire = serverEventSchema.safeParse(saidWithSpeakerName(name)).success
    const persisted = characterSchema.shape.name.safeParse(name).success
    expect(wire).toBe(ok)
    expect(persisted).toBe(ok)
  })

  it('speakerCharacterId·speakerName이 함께 null인 쌍은 그대로 허용한다', () => {
    expect(serverEventSchema.safeParse(saidWithSpeakerName(null)).success).toBe(true)
  })
})

/**
 * chat:said.speakerName 이름 금지 문자 거부 — 생성 이름(createNameSchema)과 같은
 * containsForbiddenNameChars 규칙을 쓴다. 본문과 달리 ZWJ(U+200D)·한글 채움 문자도 거부한다.
 */
describe('chat:said.speakerName 금지 문자 거부', () => {
  it.each([
    ['\\n', '\n'],
    ['U+202E', '\u202E'],
    ['U+200B', '\u200B'],
    ['U+200D', '\u200D'],
    ['U+3164', '\u3164'],
  ])('speakerName에 %s가 있으면 speakerName 경로 이슈로 거부한다', (_label, ch) => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      speakerCharacterId: 'char-1',
      speakerName: `가${ch}람`,
    })
    expect(result.success).toBe(false)
    expect(result.error?.issues.some((i) => i.path.join('.') === 'speakerName')).toBe(true)
    // 화자 쌍 규칙이 아니라 이름 금지 문자 refine에서 거부됐는지 고정한다.
    expect(JSON.stringify(result.error?.issues)).not.toContain('함께 null')
  })
})

/**
 * chat:said.target 금지 문자 거부 — 서버 채팅 핸들러가 전달 전에 target을 normalizeChatText로 정규화하므로
 * 본문과 같은 containsForbiddenChatChars 규칙을 계약으로 건다.
 */
describe('chat:said.target 금지 문자 거부', () => {
  const SPEAKER = { speakerCharacterId: 'char-1', speakerName: '가람' } as const

  it.each([
    ['\\n', '\n'],
    ['U+202E', '\u202E'],
    ['U+200B', '\u200B'],
    ['U+3164', '\u3164'],
  ])('target에 %s가 있으면 target 경로 이슈로 거부한다', (_label, ch) => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      ...SPEAKER,
      channel: 'emote',
      target: `나${ch}래`,
    })
    expect(result.success).toBe(false)
    expect(result.error?.issues.some((i) => i.path.join('.') === 'target')).toBe(true)
  })

  it('정상 target은 통과한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      ...SPEAKER,
      channel: 'emote',
      target: 'char-2',
    })
    expect(result.success).toBe(true)
  })

  it('ZWJ(U+200D)가 든 target은 본문과 같이 통과한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      ...SPEAKER,
      channel: 'emote',
      target: '👨\u200D👩',
    })
    expect(result.success).toBe(true)
  })

  it('target을 생략해도 통과한다', () => {
    const result = serverEventSchema.safeParse({ ...BASE, ...SPEAKER, channel: 'emote' })
    expect(result.success).toBe(true)
  })
})
