import { describe, expect, it } from 'vitest'
import {
  TALK_TEXT,
  type ServerEvent,
  type TalkActorAction,
  type TalkReply,
  type TalkSeenAction,
  type TalkSeenReply,
} from 'shared/protocol'

import { describeEvent } from './describeEvent'
import { describeTalkEvent } from './describeTalkEvent'
import { SOCIAL_ACTION_PHRASES, type PhraseLines } from './socialActionPhrases'

// 대화 이벤트의 로그 문구 표(monster-keyword-talk 스펙 §3.8). 여러 원문 줄은 한 행에 공백 하나로 잇는다(P-J 6).
// 조립한 기대값과 함께 완성 문장을 그대로 적어, 표와 구현이 같이 틀리는 조립 실수를 잡는다.

const SAID = { kind: 'said', text: '어서 오게' } as const
const RED = '\u001B[31m'
const RESET = '\u001B[m'

function replied(reply: TalkReply, action?: TalkActorAction): ServerEvent {
  return {
    type: 'talk:replied',
    creatureName: '포졸',
    reply,
    ...(action === undefined ? {} : { action }),
  }
}

function observed(
  keyword: string | null,
  reply: TalkSeenReply,
  action?: TalkSeenAction,
): ServerEvent {
  return {
    type: 'talk:observed',
    actor: { characterId: 'c-1', name: '철수' },
    creatureName: '포졸',
    keyword,
    reply,
    ...(action === undefined ? {} : { action }),
  }
}

/** 문구 표의 줄에서 토큰을 채워 기대값을 만든다. */
function fill(template: string, modifier: string, target = '', josa = ''): string {
  return template
    .trim()
    .replace('{행이}', '포졸이')
    .replace('{대}', target)
    .replace('{j}', josa)
    .replace('{s}', modifier)
}

const POKE = SOCIAL_ACTION_PHRASES['찔러']
const KISS = SOCIAL_ACTION_PHRASES['뽀뽀']
const HANDSHAKE = SOCIAL_ACTION_PHRASES['악수']
const observerLine = (lines: PhraseLines, modifier = lines.defaultModifier): string =>
  fill(lines.observer, modifier)

type Case = readonly [string, ServerEvent, readonly string[], string]

const SAYS_TO_YOU = TALK_TEXT.saysToYou('포졸', '어서 오게')
const ASKS = TALK_TEXT.asks('철수', '포졸', '도둑')
const TALKS_WITH = TALK_TEXT.talksWith('철수', '포졸')
const SAYS_TO = TALK_TEXT.saysTo('포졸', '철수', '어서 오게')

const REPLIED_CASES: readonly Case[] = [
  ['said', replied(SAID), [SAYS_TO_YOU], '포졸이 당신에게 "어서 오게"라고 이야기합니다.'],
  [
    'stare',
    replied({ kind: 'stare' }),
    [TALK_TEXT.stares('포졸')],
    '포졸은 단지 당신을 멍하니 바라봅니다.',
  ],
  ['shrug', replied({ kind: 'shrug' }), [TALK_TEXT.shrugs('포졸')], '포졸이 어깨를 으쓱 거립니다.'],
  [
    'attack',
    replied(SAID, { kind: 'attack' }),
    [SAYS_TO_YOU, TALK_TEXT.attacksYou('포졸')],
    '포졸이 당신에게 "어서 오게"라고 이야기합니다. 포졸이 당신을 공격합니다.',
  ],
  [
    'given — 원문에 마침표가 없다',
    replied(SAID, { kind: 'given', itemName: '열쇠' }),
    [SAYS_TO_YOU, TALK_TEXT.givesYou('포졸', '열쇠')],
    '포졸이 당신에게 "어서 오게"라고 이야기합니다. 포졸이 당신에게 열쇠를 줍니다',
  ],
  [
    'giveRefused noTemplate',
    replied(SAID, { kind: 'giveRefused', reason: 'noTemplate' }),
    [SAYS_TO_YOU, TALK_TEXT.nothingToGive('포졸')],
    '포졸이 당신에게 "어서 오게"라고 이야기합니다. 포졸은 당신에게 줄 물건을 아무것도 가지고 있지 않습니다.',
  ],
  [
    'giveRefused full',
    replied(SAID, { kind: 'giveRefused', reason: 'full' }),
    [SAYS_TO_YOU, TALK_TEXT.cannotCarry],
    '포졸이 당신에게 "어서 오게"라고 이야기합니다. 당신은 더이상 가질 수 없습니다.',
  ],
  [
    'giveRefused questItem',
    replied(SAID, { kind: 'giveRefused', reason: 'questItem' }),
    [SAYS_TO_YOU, TALK_TEXT.questItem],
    '포졸이 당신에게 "어서 오게"라고 이야기합니다. 당신은 그것을 가질 수 없습니다. 당신은 이미 이 임무를 달성했습니다.',
  ],
  [
    'social 대상(본인)',
    replied(SAID, { kind: 'social', verb: '찔러', perspective: 'target' }),
    [SAYS_TO_YOU, fill(POKE.targeted?.target ?? '', '쿡쿡 ')],
    '포졸이 당신에게 "어서 오게"라고 이야기합니다. 포졸이 당신을 쿡쿡 찌릅니다.',
  ],
  [
    'social 대상 없음 — 기본 부사',
    replied(SAID, { kind: 'social', verb: '뽀뽀', perspective: 'observer' }),
    [SAYS_TO_YOU, observerLine(KISS.untargeted)],
    '포졸이 당신에게 "어서 오게"라고 이야기합니다. 포졸이 자기 손바닥에다 뽀뽀를 합니다.',
  ],
  [
    'social 부사가 행동 이름',
    replied(SAID, { kind: 'social', verb: '뽀뽀', perspective: 'observer', modifier: '뽀뽀' }),
    [SAYS_TO_YOU, observerLine(KISS.untargeted, '뽀뽀 ')],
    '포졸이 당신에게 "어서 오게"라고 이야기합니다. 포졸이 뽀뽀 뽀뽀를 합니다.',
  ],
  [
    'social 다른 이름의 갈래(감사 → 감)',
    replied(SAID, { kind: 'social', verb: '감사', perspective: 'observer' }),
    [SAYS_TO_YOU, observerLine(SOCIAL_ACTION_PHRASES['감'].untargeted)],
    '포졸이 당신에게 "어서 오게"라고 이야기합니다. 포졸이 진심으로 감사해 합니다.',
  ],
  [
    'silent 뒤 행동이 있으면 행동만 그린다',
    replied({ kind: 'silent' }, { kind: 'attack' }),
    [TALK_TEXT.attacksYou('포졸')],
    '포졸이 당신을 공격합니다.',
  ],
]

const OBSERVED_CASES: readonly Case[] = [
  [
    '기본 대화 said',
    observed(null, SAID),
    [TALKS_WITH, SAYS_TO],
    '철수님이 포졸과 이야기를 합니다. 포졸이 철수님에게 "어서 오게"라고 이야기합니다.',
  ],
  [
    '기본 대화 stare — 관찰자도 원문 그대로 "당신을"로 본다',
    observed(null, { kind: 'stare' }),
    [TALKS_WITH, TALK_TEXT.stares('포졸')],
    '철수님이 포졸과 이야기를 합니다. 포졸은 단지 당신을 멍하니 바라봅니다.',
  ],
  [
    '키워드 shrug',
    observed('도둑', { kind: 'shrug' }),
    [ASKS, TALK_TEXT.shrugs('포졸')],
    '철수님이 포졸에게 "도둑"에 관해 물어봅니다. 포졸이 어깨를 으쓱 거립니다.',
  ],
  [
    '키워드 said + attack',
    observed('도둑', SAID, { kind: 'attack' }),
    [ASKS, SAYS_TO, TALK_TEXT.attacks('포졸', '철수')],
    '철수님이 포졸에게 "도둑"에 관해 물어봅니다. 포졸이 철수님에게 "어서 오게"라고 이야기합니다. 포졸이 철수님을 공격합니다.',
  ],
  [
    '키워드 said + given',
    observed('도둑', SAID, { kind: 'given', itemName: '열쇠' }),
    [ASKS, SAYS_TO, TALK_TEXT.gives('포졸', '철수', '열쇠')],
    '철수님이 포졸에게 "도둑"에 관해 물어봅니다. 포졸이 철수님에게 "어서 오게"라고 이야기합니다. 포졸이 철수님에게 열쇠를 줍니다.',
  ],
  [
    'social 대상 — 조사 을',
    observed('도둑', SAID, { kind: 'social', verb: '찔러', targeted: true }),
    [ASKS, SAYS_TO, fill(POKE.targeted?.observer ?? '', '쿡쿡 ', '철수님', '을')],
    '철수님이 포졸에게 "도둑"에 관해 물어봅니다. 포졸이 철수님에게 "어서 오게"라고 이야기합니다. 포졸이 철수님을 쿡쿡 찌릅니다.',
  ],
  [
    'social 대상 — 조사 과',
    observed('도둑', SAID, { kind: 'social', verb: '악수', targeted: true }),
    [ASKS, SAYS_TO, fill(HANDSHAKE.targeted?.observer ?? '', '', '철수님', '과')],
    '철수님이 포졸에게 "도둑"에 관해 물어봅니다. 포졸이 철수님에게 "어서 오게"라고 이야기합니다. 포졸이 철수님과 악수를 합니다.',
  ],
  [
    'social 대상 없음 — 기본 부사',
    observed('도둑', SAID, { kind: 'social', verb: '뽀뽀', targeted: false }),
    [ASKS, SAYS_TO, observerLine(KISS.untargeted)],
    '철수님이 포졸에게 "도둑"에 관해 물어봅니다. 포졸이 철수님에게 "어서 오게"라고 이야기합니다. 포졸이 자기 손바닥에다 뽀뽀를 합니다.',
  ],
  [
    'social 부사가 행동 이름',
    observed('도둑', SAID, { kind: 'social', verb: '뽀뽀', targeted: false, modifier: '뽀뽀' }),
    [ASKS, SAYS_TO, observerLine(KISS.untargeted, '뽀뽀 ')],
    '철수님이 포졸에게 "도둑"에 관해 물어봅니다. 포졸이 철수님에게 "어서 오게"라고 이야기합니다. 포졸이 뽀뽀 뽀뽀를 합니다.',
  ],
]

describe('describeTalkEvent — 본인', () => {
  it.each(REPLIED_CASES)('%s', (_label, event, lines, expected) => {
    expect(lines.join(' ')).toBe(expected)
    expect(describeTalkEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })

  it('silent만 있으면 행을 그리지 않는다(null)', () => {
    const event = replied({ kind: 'silent' })
    expect(describeTalkEvent(event)).toBeNull()
    expect(describeEvent(event)).toBeNull()
  })
})

describe('describeTalkEvent — 관찰자', () => {
  it.each(OBSERVED_CASES)('%s', (_label, event, lines, expected) => {
    expect(lines.join(' ')).toBe(expected)
    expect(describeTalkEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeTalkEvent — 받침 없는 몬스터 이름', () => {
  it.each<readonly [TalkActorAction & { kind: 'social' }, string]>([
    [{ kind: 'social', verb: '찔러', perspective: 'target' }, '나래가 당신을 쿡쿡 찌릅니다.'],
    [
      { kind: 'social', verb: '뽀뽀', perspective: 'observer' },
      '나래가 자기 손바닥에다 뽀뽀를 합니다.',
    ],
  ])('본인이 보는 사회 행동: %j', (action, expected) => {
    const event: ServerEvent = {
      type: 'talk:replied',
      creatureName: '나래',
      reply: { kind: 'silent' },
      action,
    }
    expect(describeTalkEvent(event)).toBe(expected)
  })

  it('관찰자가 보는 사회 행동', () => {
    const event: ServerEvent = {
      type: 'talk:observed',
      actor: { characterId: 'c-1', name: '철수' },
      creatureName: '나래',
      keyword: null,
      reply: { kind: 'shrug' },
      action: { kind: 'social', verb: '악수', targeted: true },
    }
    expect(describeTalkEvent(event)).toBe(
      '철수님이 나래와 이야기를 합니다. 나래가 어깨를 으쓱 거립니다. 나래가 철수님과 악수를 합니다.',
    )
  })
})

describe('describeTalkEvent — 원문 제어 문자', () => {
  const creatureName = `${RED}포${RESET}졸\u0008`
  const reply = {
    kind: 'said',
    text: `'${RED}용사\u0007${RESET}'\u009B의 \u001B[1;31m증표`,
  } as const
  const action = { kind: 'given', itemName: `${RED}열쇠${RESET}\u007F` } as const

  it('본인 줄에서 색 코드와 제어 문자를 찌꺼기 없이 지운다', () => {
    expect(describeTalkEvent({ type: 'talk:replied', creatureName, reply, action })).toBe(
      `포졸이 당신에게 "'용사'의 증표"라고 이야기합니다. 포졸이 당신에게 열쇠를 줍니다`,
    )
  })

  it('관찰자 줄에서도 지운다', () => {
    const event: ServerEvent = {
      type: 'talk:observed',
      actor: { characterId: 'c-1', name: '철수' },
      creatureName,
      keyword: '도둑',
      reply,
      action,
    }
    expect(describeTalkEvent(event)).toBe(
      `철수님이 포졸에게 "도둑"에 관해 물어봅니다. 포졸이 철수님에게 "'용사'의 증표"라고 이야기합니다. 포졸이 철수님에게 열쇠를 줍니다.`,
    )
  })

  it('사회 행동 줄의 몬스터 이름에서도 지운다', () => {
    const social = { kind: 'social', verb: '찔러', perspective: 'target' } as const
    expect(
      describeTalkEvent({
        type: 'talk:replied',
        creatureName,
        reply: { kind: 'silent' },
        action: social,
      }),
    ).toBe('포졸이 당신을 쿡쿡 찌릅니다.')
  })

  it('백스페이스로 덮어쓴 이름과 대사를 원본 화면처럼 푼다', () => {
    const event = { type: 'talk:replied', creatureName: '안개유련\b\b령' } as const
    const covered = { kind: 'said', text: '날 찾을수 있는 사람이 엇\b\b없지.' } as const
    expect(describeTalkEvent({ ...event, reply: covered })).toBe(
      '안개유령이 당신에게 "날 찾을수 있는 사람이 없지."라고 이야기합니다.',
    )
  })

  it('ESC가 앞서지 않은 대괄호 글은 그대로 둔다', () => {
    expect(describeTalkEvent(replied({ kind: 'said', text: '[31m] 보게' }))).toBe(
      '포졸이 당신에게 "[31m] 보게"라고 이야기합니다.',
    )
  })
})

describe('describeTalkEvent — 치환 오염', () => {
  const poke = { kind: 'social', verb: '찔러' } as const

  // 이름에 문구 토큰이나 치환 특수 문자가 있어도 다시 치환하지 않는다.
  it.each(['{대}', '{s}', '{j}', '$&'])('몬스터 이름이 %s여도 글자 그대로다', (creatureName) => {
    const reply = { kind: 'shrug' } as const
    const mine = { ...poke, perspective: 'target' } as const
    expect(describeTalkEvent({ type: 'talk:replied', creatureName, reply, action: mine })).toBe(
      `${creatureName}가 어깨를 으쓱 거립니다. ${creatureName}가 당신을 쿡쿡 찌릅니다.`,
    )
    const event: ServerEvent = {
      type: 'talk:observed',
      actor: { characterId: 'c-1', name: '{s}$&' },
      creatureName,
      keyword: '{대}$&',
      reply: { kind: 'said', text: '{행이}$&' },
      action: { ...poke, targeted: true },
    }
    expect(describeTalkEvent(event)).toBe(
      `{s}$&님이 ${creatureName}에게 "{대}$&"에 관해 물어봅니다. ` +
        `${creatureName}가 {s}$&님에게 "{행이}$&"라고 이야기합니다. ` +
        `${creatureName}가 {s}$&님을 쿡쿡 찌릅니다.`,
    )
  })

  it('원문 끝의 줄바꿈을 버린다(노래)', () => {
    const lines = SOCIAL_ACTION_PHRASES['노래']
    expect(lines.targeted?.target).toMatch(/\n$/)
    const text = describeTalkEvent(
      replied({ kind: 'silent' }, { kind: 'social', verb: '노래', perspective: 'target' }),
    )
    expect(text).toBe(fill(lines.targeted?.target ?? '', lines.targeted?.defaultModifier ?? ''))
  })
})

it('대화 이벤트가 아니면 undefined다', () => {
  const burned: ServerEvent = { type: 'item:burned', action: 'wear', itemName: '사과' }
  expect(describeTalkEvent(burned)).toBeUndefined()
})
