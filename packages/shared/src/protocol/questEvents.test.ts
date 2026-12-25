import { describe, expect, it } from 'vitest'
import { QUEST_TEXT, questCompletedEventSchema, serverEventSchema } from './index.js'

/** 임무 완료 이벤트와 원문 문구(quest-completion-rewards 스펙 §1.1.1·§3.5). 기대값은 원문 글자 그대로다. */

const SOURCES = ['get', 'getAll', 'trade', 'talk', 'kill'] as const
const EVENT = { type: 'quest:completed', source: 'get', experience: 120 }

const accepts = (event: unknown): boolean => questCompletedEventSchema.safeParse(event).success

describe('questCompletedEventSchema', () => {
  it.each(SOURCES)('source %s를 받고 serverEventSchema도 통과한다', (source) => {
    const event = { ...EVENT, source }
    expect(accepts(event)).toBe(true)
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it('경험치 0을 받는다', () => {
    expect(accepts({ ...EVENT, experience: 0 })).toBe(true)
  })

  it.each([
    ['모르는 source', { ...EVENT, source: 'steal' }],
    ['source 누락', { type: 'quest:completed', experience: 120 }],
    ['경험치 누락', { type: 'quest:completed', source: 'get' }],
    ['음수 경험치', { ...EVENT, experience: -1 }],
    ['소수 경험치', { ...EVENT, experience: 1.5 }],
    ['여분 키', { ...EVENT, questnum: 2 }],
    ['상관 키', { ...EVENT, correlationId: 'q1' }],
  ])('%s를 거부한다', (_label, event) => {
    expect(accepts(event)).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })
})

// 처치했지만 이미 완료한 임무의 안내(monster-kill-quests 스펙 §3.5). 필드가 없는 상태 이벤트다.
describe('quest:alreadyCompleted', () => {
  it('필드 없이 serverEventSchema를 통과한다', () => {
    const event = { type: 'quest:alreadyCompleted' }
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    ['경험치', { type: 'quest:alreadyCompleted', experience: 120 }],
    ['source', { type: 'quest:alreadyCompleted', source: 'kill' }],
    ['상관 키', { type: 'quest:alreadyCompleted', correlationId: 'q1' }],
  ])('여분 키 %s를 거부한다', (_label, event) => {
    const result = serverEventSchema.safeParse(event)
    expect(result.error?.issues.map(({ code }) => code)).toEqual(['unrecognized_keys'])
  })

  it('안내 문장이 원문과 같다', () => {
    expect(QUEST_TEXT.alreadyCompleted).toBe(
      '당신은 이미 임무를 달성하여 경험치를 받을 자격이 없습니다.', // creature.c:607
    )
  })
})

describe('QUEST_TEXT', () => {
  it.each([
    [
      'get',
      [
        '임무를 완수하였습니다. 버리지 마십시요!.', // command2.c:796
        '버리면 다시는 주울 수가 없습니다.', // command2.c:797
        '당신은 경험치 120를 받았습니다.', // command2.c:800
      ],
    ],
    [
      'getAll',
      [
        '임무를 완수하였습니다! 버리지 마십시요!.', // command2.c:972
        '버리면 다시 주울 수 없습니다.', // command2.c:973
        '당신은 경험치 120 을 받았습니다.', // command2.c:977
      ],
    ],
    [
      'trade',
      [
        '임무를 완수했습니다! 버리지 마십시요!', // command10.c:778
        '당신은 버리면 그걸 다시 주울 수 없습니다.', // command10.c:779
        '당신은 경험치 120 를 얻었습니다.', // command10.c:782
      ],
    ],
    [
      'talk',
      [
        '임무 달성!  그것을 버리지 마십시요.', // command8.c:995 — `!` 뒤 공백 둘
        '당신은 경험치 120를 얻었습니다.', // command8.c:998
      ],
    ],
    [
      'kill',
      [
        '축하합니다. 당신은 임무를 달성하였습니다.', // creature.c:600
        '당신은 경험치 120를 얻었습니다.', // creature.c:603
      ],
    ],
  ] as const)('%s 완료 문장이 원문과 같다', (source, lines) => {
    expect(QUEST_TEXT[source](120)).toEqual(lines)
  })
})
