import { describe, it, expect, vi } from 'vitest'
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
 * 캐릭터 이름 상한 교차 검증 — 정의는 와이어(`payloads.ts`) 하나이고 영속(`schema/character.ts`)은 그것을
 * 다시 내보낸다. 같은 정의를 가리키는지와 실제 accept/reject 경계가 어긋나지 않는지를 여기서 강제한다.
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

  it('영속 상수는 와이어 상수의 정의를 가리킨다 (40)', async () => {
    expect(PERSISTED_CHARACTER_NAME_MAX).toBe(WIRE_CHARACTER_NAME_MAX)
    expect(WIRE_CHARACTER_NAME_MAX).toBe(40)

    // 원시값은 비교만으로 출처를 알 수 없다. 와이어 정의를 바꾸면 영속 쪽이 따라오는지 본다.
    vi.resetModules()
    vi.doMock('./payloads.js', async (importOriginal) => ({
      ...(await importOriginal<object>()),
      CHARACTER_NAME_MAX: 7,
    }))
    try {
      const persisted = await import('../schema/character.js')
      expect(persisted.CHARACTER_NAME_MAX).toBe(7)
      expect(persisted.characterSchema.shape.name.safeParse('가'.repeat(8)).success).toBe(false)
    } finally {
      vi.doUnmock('./payloads.js')
      vi.resetModules()
    }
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
 * chat:said.speakerName 이름 금지 문자 거부 — 생성 이름(checkCharacterName)과 같은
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
      channel: 'pose',
      target: `나${ch}래`,
    })
    expect(result.success).toBe(false)
    expect(result.error?.issues.some((i) => i.path.join('.') === 'target')).toBe(true)
  })

  it('정상 target은 통과한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      ...SPEAKER,
      channel: 'pose',
      target: 'char-2',
    })
    expect(result.success).toBe(true)
  })

  it('ZWJ(U+200D)가 든 target은 본문과 같이 통과한다', () => {
    const result = serverEventSchema.safeParse({
      ...BASE,
      ...SPEAKER,
      channel: 'pose',
      target: '👨\u200D👩',
    })
    expect(result.success).toBe(true)
  })

  it('target을 생략해도 통과한다', () => {
    const result = serverEventSchema.safeParse({ ...BASE, ...SPEAKER, channel: 'pose' })
    expect(result.success).toBe(true)
  })
})

/**
 * chat:said 채널 확장(chat-channels-and-tell D1·D7) — 표현(pose)과 환호(cheer)를 싣는다.
 */
describe('chat:said 채널 확장', () => {
  const SPEAKER = { speakerCharacterId: 'char-1', speakerName: '가람' } as const

  it.each(['pose', 'cheer'])('%s 채널이 통과한다', (channel) => {
    expect(serverEventSchema.safeParse({ ...BASE, ...SPEAKER, channel }).success).toBe(true)
  })

  it('삭제된 emote 채널을 거부한다', () => {
    expect(serverEventSchema.safeParse({ ...BASE, ...SPEAKER, channel: 'emote' }).success).toBe(
      false,
    )
  })
})

/**
 * 외침 인접 전파·이야기·듣기거부 이벤트(chat-channels-and-tell §2.3). 본문은 chat:said.text와 같은
 * 금지 문자 규칙, 이름은 chat:said.speakerName과 같은 이름 금지 문자 규칙을 건다. 모두 strict이고
 * 응답 상관 키(correlationId)를 싣지 않는다.
 */
const VALID_NEW_EVENTS = [
  ['chat:yellEchoed', { type: 'chat:yellEchoed', text: '도와줘' }],
  ['chat:tellSent', { type: 'chat:tellSent', targetName: '철수', text: '안녕' }],
  ['chat:told', { type: 'chat:told', speakerName: '철수', text: '안녕' }],
  ['chat:ignoreList', { type: 'chat:ignoreList', names: ['철수', '영희'] }],
  ['chat:ignoreChanged', { type: 'chat:ignoreChanged', name: '철수', change: 'added' }],
] as const

describe('새 채팅 이벤트 기본 계약', () => {
  it.each(VALID_NEW_EVENTS)('%s 정상 프레임이 통과한다', (_label, ev) => {
    expect(serverEventSchema.safeParse(ev).success).toBe(true)
  })

  it.each(VALID_NEW_EVENTS)('%s는 correlationId를 거부한다', (_label, ev) => {
    expect(serverEventSchema.safeParse({ ...ev, correlationId: 'c1' }).success).toBe(false)
  })

  it.each(VALID_NEW_EVENTS)('%s는 모르는 키를 거부한다', (_label, ev) => {
    expect(serverEventSchema.safeParse({ ...ev, extra: 1 }).success).toBe(false)
  })

  it('chat:told의 speakerName: null(투명 발신자)이 통과한다', () => {
    expect(
      serverEventSchema.safeParse({ type: 'chat:told', speakerName: null, text: '안녕' }).success,
    ).toBe(true)
  })

  it('chat:ignoreList{names: []}가 통과한다', () => {
    expect(serverEventSchema.safeParse({ type: 'chat:ignoreList', names: [] }).success).toBe(true)
  })

  it.each(['added', 'removed'])('chat:ignoreChanged.change %s가 통과한다', (change) => {
    expect(
      serverEventSchema.safeParse({ type: 'chat:ignoreChanged', name: '철수', change }).success,
    ).toBe(true)
  })

  it('chat:ignoreChanged.change에 added·removed 밖의 값을 거부한다', () => {
    expect(
      serverEventSchema.safeParse({ type: 'chat:ignoreChanged', name: '철수', change: 'toggled' })
        .success,
    ).toBe(false)
  })
})

describe('새 채팅 이벤트 금지 문자 거부', () => {
  it.each([
    ['chat:yellEchoed', { type: 'chat:yellEchoed', text: '도와\u0007줘' }],
    ['chat:tellSent', { type: 'chat:tellSent', targetName: '철수', text: '안\u0007녕' }],
    ['chat:told', { type: 'chat:told', speakerName: '철수', text: '안\u0007녕' }],
  ])('%s.text에 제어문자가 있으면 text 경로로 거부한다', (_label, ev) => {
    const result = serverEventSchema.safeParse(ev)
    expect(result.success).toBe(false)
    expect(result.error?.issues.some((i) => i.path.join('.') === 'text')).toBe(true)
  })

  it.each([
    ['targetName', { type: 'chat:tellSent', targetName: '철\u200d수', text: '안녕' }],
    ['name', { type: 'chat:ignoreChanged', name: '철\u200d수', change: 'added' }],
    ['names.1', { type: 'chat:ignoreList', names: ['영희', '철\u200d수'] }],
  ])('%s에 ZWJ가 있으면 그 경로로 거부한다', (path, ev) => {
    const result = serverEventSchema.safeParse(ev)
    expect(result.success).toBe(false)
    expect(result.error?.issues.some((i) => i.path.join('.') === path)).toBe(true)
  })
})

/**
 * chat:acted 감정표현 결과(social-actions-and-world-notices §3.2) — 시점별 수신자에게 행위자·대상 표시
 * 이름과 사용자 부사를 싣는다. 행위자 쌍은 함께 null(투명)이고, 행위자 본인 시점은 이름이 있어야 한다.
 */
describe('chat:acted', () => {
  const ACTED = {
    type: 'chat:acted',
    action: '찔러',
    perspective: 'observer',
    actorCharacterId: 'char-1',
    actorName: '가람',
  } as const

  it.each(['actor', 'target', 'observer'])('%s 시점이 통과한다', (perspective) => {
    expect(serverEventSchema.safeParse({ ...ACTED, perspective }).success).toBe(true)
  })

  it('대상·부사를 함께 실어도 통과한다', () => {
    const parsed = serverEventSchema.safeParse({
      ...ACTED,
      target: { kind: 'creature', name: '고블린' },
      modifier: '살짝',
    })
    expect(parsed.success).toBe(true)
  })

  it('행위자 쌍이 함께 null이면 통과한다(투명 행위자)', () => {
    expect(
      serverEventSchema.safeParse({ ...ACTED, actorCharacterId: null, actorName: null }).success,
    ).toBe(true)
  })

  it.each([
    ['actorCharacterId', { actorCharacterId: null }],
    ['actorName', { actorName: null }],
  ])('%s만 null이면 거부한다', (_label, patch) => {
    expect(serverEventSchema.safeParse({ ...ACTED, ...patch }).success).toBe(false)
  })

  it('actor 시점에 actorName이 null이면 거부한다', () => {
    expect(
      serverEventSchema.safeParse({
        ...ACTED,
        perspective: 'actor',
        actorCharacterId: null,
        actorName: null,
      }).success,
    ).toBe(false)
  })

  it('몬스터 대상 이름이 null이면 거부한다', () => {
    expect(
      serverEventSchema.safeParse({ ...ACTED, target: { kind: 'creature', name: null } }).success,
    ).toBe(false)
  })

  it('플레이어 대상 이름이 null이면 통과한다(투명 대상)', () => {
    expect(
      serverEventSchema.safeParse({ ...ACTED, target: { kind: 'player', name: null } }).success,
    ).toBe(true)
  })

  it('허용 목록 밖 action을 거부한다', () => {
    expect(serverEventSchema.safeParse({ ...ACTED, action: '춤춰' }).success).toBe(false)
  })

  it('알 수 없는 perspective를 거부한다', () => {
    expect(serverEventSchema.safeParse({ ...ACTED, perspective: 'room' }).success).toBe(false)
  })

  it('modifier에 제어문자가 있으면 modifier 경로로 거부한다', () => {
    const result = serverEventSchema.safeParse({ ...ACTED, modifier: '살\u0007짝' })
    expect(result.success).toBe(false)
    expect(result.error?.issues.some((i) => i.path.join('.') === 'modifier')).toBe(true)
  })

  it.each([
    ['actorName', { actorName: '가\u200d람' }],
    ['target.name', { target: { kind: 'player', name: '철\u200d수' } }],
  ])('%s에 이름 금지 문자가 있으면 거부한다', (_label, patch) => {
    expect(serverEventSchema.safeParse({ ...ACTED, ...patch }).success).toBe(false)
  })

  it('몬스터 이름에 제어문자가 있으면 거부한다', () => {
    expect(
      serverEventSchema.safeParse({ ...ACTED, target: { kind: 'creature', name: '고\u0007블린' } })
        .success,
    ).toBe(false)
  })

  it('알 수 없는 키를 거부한다 (strict)', () => {
    expect(serverEventSchema.safeParse({ ...ACTED, extra: true }).success).toBe(false)
  })
})
