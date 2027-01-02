import { describe, expect, it } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared/protocol'

import { SERVER_EVENT_SAMPLES, SERVER_EVENT_TYPES } from '../test/serverEventSamples.testutil'
import { describeEvent } from './describeEvent'
import { describeSystemEvent } from './describeSystemEvent'

type PresenceEvent = Extract<ServerEvent, { type: 'world:presence' }>
type WanderedEvent = Extract<ServerEvent, { type: 'world:wandered' }>

const presence = (change: PresenceEvent['change']): PresenceEvent => ({
  type: 'world:presence',
  roomId: 1,
  subject: { kind: 'player', characterId: 'c2', name: '나래' },
  change,
})

// 전용 함수와 로그 진입점의 결과가 같아야 한다.
function expectText(event: ServerEvent, expected: string | null): void {
  expect(serverEventSchema.safeParse(event).success).toBe(true)
  expect(describeSystemEvent(event)).toBe(expected)
  expect(describeEvent(event)).toBe(expected)
}

describe('describeSystemEvent world:presence', () => {
  it.each<[PresenceEvent['change'], string]>([
    [{ change: 'moved-in', announce: true }, '나래님이 도착하였습니다.'],
    [{ change: 'entered', announce: true }, '나래님이 도착하였습니다.'],
    [
      { change: 'moved-out', direction: '북', announce: true, fled: false },
      '나래님이 북쪽으로 갔습니다.',
    ],
    [
      { change: 'moved-out', direction: '북', announce: true, fled: true },
      '나래님이 북쪽으로 도망을 갑니다.',
    ],
  ])('announce인 %o는 입퇴장 문장이다', (change, expected) => {
    expectText(presence(change), expected)
  })

  it.each<[PresenceEvent['change']]>([
    [{ change: 'moved-in', announce: false }],
    [{ change: 'entered', announce: false }],
    [{ change: 'moved-out', direction: '북', announce: false, fled: true }],
    [{ change: 'exited', announce: false }],
    [{ change: 'concealed', announce: false }],
    [{ change: 'revealed', announce: false }],
  ])('announce가 아닌 %o는 그리지 않는다', (change) => {
    expectText(presence(change), null)
  })
})

describe('describeSystemEvent world:wandered', () => {
  it.each<[string, WanderedEvent['change'], string]>([
    ['건달', { change: 'arrived', count: 1 }, '건달이 도착하였습니다.'],
    ['건달', { change: 'arrived', count: 3 }, '(x3) 건달이 도착하였습니다.'],
    ['건달', { change: 'left' }, '건달이 주위를 방황하다 떠났습니다.'],
    ['왕박쥐', { change: 'arrived', count: 1 }, '왕박쥐가 도착하였습니다.'],
    ['왕박쥐', { change: 'left' }, '왕박쥐가 주위를 방황하다 떠났습니다.'],
  ])('%s의 %o는 배회 문장이다', (name, change, expected) => {
    expectText({ type: 'world:wandered', roomId: 1, name, change }, expected)
  })
})

describe('describeSystemEvent error·debug:echo:result', () => {
  it('error는 message를 그대로 쓴다', () => {
    expectText(
      { type: 'error', code: 'rule_rejected', message: '그런 사람은 없습니다.' },
      '그런 사람은 없습니다.',
    )
  })

  it.each([
    ['공겨', '"공겨": 이런 명령어는 없네요.'],
    ['공격 늑대', '"늑대": 이런 명령어는 없네요.'],
    ['Hello', '"hello": 이런 명령어는 없네요.'],
  ])('명령표에 없는 동사의 %s에는 원본의 문구로 답한다', (text, expected) => {
    expectText({ type: 'debug:echo:result', text }, expected)
  })

  it.each([
    ['아직 옮기지 않은 명령', '늑대 *활성'],
    ['!로 시작하는 줄', '!공겨'],
    ['명령으로 풀리는 줄', '춤춰 봐'],
  ])('%s은 해석하지 못한 명령으로 알린다', (_name, text) => {
    expectText({ type: 'debug:echo:result', text }, `해석하지 못한 명령: ${text}`)
  })
})

describe('describeSystemEvent 그리지 않는 이벤트', () => {
  it.each([
    'system:hello',
    'system:reload',
    'session:characterList',
    'session:nameRejected',
    'session:entered',
    'session:resumed',
    'inventory:added',
  ] as const)('%s', (type) => {
    expectText(SERVER_EVENT_SAMPLES[type], null)
  })

  it('다른 이벤트는 undefined다', () => {
    expect(describeSystemEvent(SERVER_EVENT_SAMPLES['session:farewell'])).toBeUndefined()
    expect(describeSystemEvent(SERVER_EVENT_SAMPLES['item:got'])).toBeUndefined()
  })
})

describe('describeEvent 전체 표본', () => {
  it.each(SERVER_EVENT_TYPES)('%s는 JSON으로 나오지 않는다', (type) => {
    const event = SERVER_EVENT_SAMPLES[type]
    expect(serverEventSchema.parse(event)).toEqual(event)
    const text = describeEvent(event, 'c1')
    if (text !== null) expect(text).not.toMatch(/^\{/)
  })

  // 품목(shop:list), 글(board:article), 편지(mail:letters), 설정 목록(character:options), 그룹원 목록(group:members)은
  // 줄 대신 표로 그린다. 설정의 바뀐 줄은 gameLogRows가 만든다.
  // 편지와 게시글의 쓰기 허락(mail:composing, board:composing)은 글쓰기 칸이 안내를 대신한다.
  it('줄을 쓰지 않는 표본은 아래 타입뿐이다', () => {
    const silent = SERVER_EVENT_TYPES.filter(
      (type) => describeEvent(SERVER_EVENT_SAMPLES[type], 'c1') === null,
    )
    expect([...silent].sort()).toEqual([
      'board:article',
      'board:composing',
      'character:options',
      'character:spells',
      'character:stats',
      'combat:state',
      'group:members',
      'inventory:added',
      'inventory:removed',
      'inventory:updated',
      'mail:composing',
      'mail:letters',
      'map:result',
      'session:characterList',
      'session:entered',
      'session:nameRejected',
      'session:resumed',
      'shop:list',
      'system:hello',
      'system:reload',
    ])
  })
})
