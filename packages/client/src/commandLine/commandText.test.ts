// 버튼 조작을 다시 칠 수 있는 글로 적는 표(web-client-command-log 스펙 §3.3). 줄마다 글과, 그 글을 입력줄
// 해석기로 푼 명령을 함께 본다. 기대값은 리터럴로 적는다.
import { MAIL_RECIPIENT_MAX, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import {
  callableExitText,
  callableTargetText,
  callsTarget,
  castCommandText,
  exitCommandText,
  PLAIN_COMMAND_TEXT,
  productCall,
  replyCommandText,
  setWimpyCommandText,
  targetCommandText,
  type TargetVerb,
} from './commandText.js'
import { interpretCommandLine } from './interpretCommandLine.js'

function commandOf(text: string | null): ClientCommand | null {
  if (text === null) return null
  const result = interpretCommandLine(text)
  return result.kind === 'command' ? result.command : null
}

const TARGET_VERBS: readonly (readonly [TargetVerb, ClientCommand['type']])[] = [
  ['공격', 'combat:attack'],
  ['대화', 'talk:ask'],
  ['주워', 'item:get'],
  ['버려', 'item:drop'],
  ['벗어', 'item:remove'],
  ['마셔', 'item:drink'],
  ['읽어', 'item:read'],
  ['사용', 'item:use'],
  ['입어', 'item:wear'],
  ['무장', 'item:wield'],
  ['쥐어', 'item:hold'],
]
const VERBS = TARGET_VERBS.map(([verb]) => verb)

describe('targetCommandText', () => {
  describe.each(TARGET_VERBS)('%s', (verb, type) => {
    const spiders = ['작은 거미', '큰 거미', '작은 쥐']

    it('첫 단어로 적고 첫 대상의 번호는 적지 않는다', () => {
      const text = targetCommandText(verb, spiders, 0)
      expect(text).toBe(`작은 ${verb}`)
      expect(commandOf(text)).toStrictEqual({ type, target: '작은' })
    })

    it('같은 단어로 시작하는 이름을 세어 번호를 적는다', () => {
      const text = targetCommandText(verb, spiders, 2)
      expect(text).toBe(`작은 2 ${verb}`)
      expect(commandOf(text)).toStrictEqual({ type, target: '작은', ordinal: 2 })
    })

    it('단어가 더 긴 이름의 앞부분이어도 센다', () => {
      expect(targetCommandText(verb, ['거미줄', '거미'], 1)).toBe(`거미 2 ${verb}`)
    })

    it.each(['30 백금 조각들', '!표식', 'Old 검', `${'가'.repeat(33)} 검`])(
      '%s은(는) 이름 전체를 적는다',
      (name) => {
        expect(targetCommandText(verb, [name], 0)).toBe(`${name} ${verb}`)
      },
    )

    it('32자 단어는 부를 수 있다', () => {
      const word = '가'.repeat(32)
      expect(targetCommandText(verb, [`${word} 검`], 0)).toBe(`${word} ${verb}`)
    })

    it('번호 99까지 적고 100이면 이름 전체를 적는다', () => {
      const names = Array.from({ length: 100 }, () => '작은 거미')
      expect(targetCommandText(verb, names, 98)).toBe(`작은 99 ${verb}`)
      expect(targetCommandText(verb, names, 99)).toBe(`작은 거미 ${verb}`)
    })

    it('목록에 없는 자리면 null이다', () => {
      expect(targetCommandText(verb, spiders, -1)).toBeNull()
      expect(targetCommandText(verb, spiders, 3)).toBeNull()
    })
  })

  // 전체 지목과 돈은 그렇게 읽는 동사에서만 이름 전체가 남는다.
  it.each<[string, string, readonly TargetVerb[]]>([
    ['모두 검', '모두', ['주워', '버려', '벗어', '사용', '입어']],
    ['모든 검', '모든', ['주워', '버려']],
    ['모든것의 검', '모든것의', ['주워', '버려']],
    ['백냥 주머니', '백냥', ['버려']],
    // 해석기는 `모두`와 똑같은 단어만 전체로 읽으므로 `모두의`는 모든 동사에서 부를 수 있다.
    ['모두의 검', '모두의', []],
  ])('%s은(는) 전체나 돈으로 읽는 동사에서만 이름 전체를 적는다', (name, word, wholeNameVerbs) => {
    const texts = VERBS.map((verb) => targetCommandText(verb, [name], 0))
    expect(texts).toStrictEqual(
      VERBS.map((verb) => `${wholeNameVerbs.includes(verb) ? name : word} ${verb}`),
    )
  })
})

// 소지품 패널의 가치, 팔아, 수리(pawn-repair-buttons 스펙 §3.3). 명령에 action이 있어 위의 표와 따로 둔다.
describe('targetCommandText: 상점', () => {
  describe.each([
    ['가치', 'value'],
    ['팔아', 'sell'],
    ['수리', 'repair'],
  ] as const)('%s', (verb, action) => {
    const names = ['붉은 검', '푸른 검', '붉은 방패']

    it('첫 단어와 번호로 적고, 그 글이 같은 action으로 풀린다', () => {
      const first = targetCommandText(verb, names, 0)
      expect(first).toBe(`붉은 ${verb}`)
      expect(commandOf(first)).toStrictEqual({ type: 'item:shop', action, target: '붉은' })

      const second = targetCommandText(verb, names, 2)
      expect(second).toBe(`붉은 2 ${verb}`)
      expect(commandOf(second)).toStrictEqual({
        type: 'item:shop',
        action,
        target: '붉은',
        ordinal: 2,
      })
    })

    // 글로 부를 수 없어도 적는다. 구현 전에도 통과하는 회귀 시험이다.
    it.each(['30 백금 조각들', '!표식', 'Old 검', `${'가'.repeat(33)} 검`, '불;검 조각'])(
      '%s은(는) 이름 전체를 적는다',
      (name) => {
        expect(targetCommandText(verb, [name], 0)).toBe(`${name} ${verb}`)
      },
    )
  })
})

// 추천 버튼만 쓰는 동사(web-client-suggestions 스펙 §3.1).
describe('callableTargetText: 봐와 따라', () => {
  const names = ['작은 거미', '큰 거미', '작은 쥐']

  it.each<['봐' | '따라', number, string, ClientCommand]>([
    ['봐', 0, '작은 봐', { type: 'info:query', action: 'look', target: '작은' }],
    ['봐', 2, '작은 2 봐', { type: 'info:query', action: 'look', target: '작은', ordinal: 2 }],
    ['따라', 0, '작은 따라', { type: 'group:follow', target: '작은' }],
    ['따라', 2, '작은 2 따라', { type: 'group:follow', target: '작은', ordinal: 2 }],
  ])('%s: %i번째 대상은 %s', (verb, index, expected, command) => {
    const text = callableTargetText(verb, names, index)
    expect(text).toBe(expected)
    expect(commandOf(text)).toStrictEqual(command)
  })

  it.each(['봐', '따라'] as const)('%s: 부를 수 없는 이름은 null이다', (verb) => {
    expect(callableTargetText(verb, ['30 백금 조각들'], 0)).toBeNull()
  })

  // 월드 데이터에 이름이 공백뿐인 물건이 있다. `봐`만 보내면 대상이 아니라 방을 본다.
  it.each(['봐', '따라'] as const)('%s: 공백으로 시작하는 이름은 null이다', (verb) => {
    expect(callableTargetText(verb, [' '], 0)).toBeNull()
  })
})

// 싸움 버튼만 쓰는 동사(fight-buttons 스펙 §3.1).
describe('callableTargetText: 기술', () => {
  const names = ['작은 거미', '큰 거미', '작은 쥐']

  it.each([
    ['교란', { type: 'skill:melee', skill: 'circle' }],
    ['차기', { type: 'skill:melee', skill: 'kick' }],
    ['혈도봉쇄', { type: 'skill:turnCooldown', skill: 'magic_stop' }],
    ['독살포', { type: 'skill:turnCooldown', skill: 'poison_mon' }],
    ['방혼술', { type: 'skill:turnCooldown', skill: 'turn' }],
    ['흡성대법', { type: 'skill:turnCooldown', skill: 'absorb' }],
  ] as const)('%s', (verb, command) => {
    const first = callableTargetText(verb, names, 0)
    expect(first).toBe(`작은 ${verb}`)
    expect(commandOf(first)).toStrictEqual({ ...command, target: '작은' })

    const second = callableTargetText(verb, names, 2)
    expect(second).toBe(`작은 2 ${verb}`)
    expect(commandOf(second)).toStrictEqual({ ...command, target: '작은', ordinal: 2 })

    expect(callableTargetText(verb, ['30 백금 조각들'], 0)).toBeNull()
    expect(callableTargetText(verb, ['불;검 조각'], 0)).toBeNull()
  })
})

// 줄임말은 본문에 이름을 넣은 뒤 `;`로 명령을 나눈다(expandAlias).
describe('이름의 ;', () => {
  const SPLIT_NAMES = ['불;검 조각', ';검', '검;'] as const
  const ALL_VERBS = [...VERBS, '봐', '따라', '가', '사', '가치', '팔아', '수리'] as const

  describe.each(SPLIT_NAMES)('첫 단어에 있는 %j', (name) => {
    // 가치, 팔아, 수리는 구현 전에도 통과하는 회귀 시험이다.
    it.each(ALL_VERBS)('%s의 대상으로 부를 수 없다', (verb) => {
      expect(callableTargetText(verb, [name], 0)).toBeNull()
    })

    it('주문의 대상, 출구, 상품으로 부를 수 없다', () => {
      expect({
        cast: callableTargetText('주문', [name], 0, '회복'),
        exit: callableExitText([name], 0),
        product: productCall([name], 0),
      }).toStrictEqual({ cast: null, exit: null, product: null })
    })
  })

  describe('둘째 단어에만 있으면 첫 단어로 부른다', () => {
    const names = ['검 불;꽃']

    it.each(ALL_VERBS)('%s', (verb) => {
      expect(callableTargetText(verb, names, 0)).toBe(`검 ${verb}`)
    })

    it('주문의 대상, 출구, 상품', () => {
      expect(callableTargetText('주문', names, 0, '회복')).toBe('회복 검 주문')
      expect(callableExitText(names, 0)).toBe('검 가')
      expect(productCall(names, 0)).toStrictEqual({ callWord: '검', buyText: '검 사' })
    })
  })

  it('로그에는 이름 전체를 적는다', () => {
    const names = ['불;검 조각']
    expect(targetCommandText('공격', names, 0)).toBe('불;검 조각 공격')
    expect(exitCommandText(names, 0)).toBe('불;검 조각 가')
    expect(castCommandText('회복', { names, index: 0 })).toBe('회복 불;검 조각 주문')
  })
})

describe('callsTarget', () => {
  it('사는 같은 item:shop이라도 뜻이 다른 팔아를 인정하지 않는다', () => {
    expect(commandOf('단검 팔아')).toStrictEqual({
      type: 'item:shop',
      action: 'sell',
      target: '단검',
    })
    expect(callsTarget('단검 사', '사', '단검', 1)).toBe(true)
    expect(callsTarget('단검 팔아', '사', '단검', 1)).toBe(false)
  })

  const SHOP_VERBS = ['사', '가치', '팔아', '수리'] as const

  // `사`는 구현 전에도 통과하는 회귀 시험이다.
  it.each(SHOP_VERBS)('%s는 상점의 동사 가운데 자기 글만 인정한다', (verb) => {
    const called = SHOP_VERBS.filter((written) => callsTarget(`단검 ${written}`, verb, '단검', 1))
    expect(called).toStrictEqual([verb])
  })

  it('봐는 같은 info:query라도 뜻이 다른 상태를 인정하지 않는다', () => {
    expect(commandOf('거미 상태')).toStrictEqual({
      type: 'info:query',
      action: 'status',
      target: '거미',
    })
    expect(callsTarget('거미 봐', '봐', '거미', 1)).toBe(true)
    expect(callsTarget('거미 상태', '봐', '거미', 1)).toBe(false)
  })

  it('대화는 이름의 뒷말이 물어볼 말로 읽힌 글을 인정하지 않는다', () => {
    expect(commandOf('작은 거미 대화')).toStrictEqual({
      type: 'talk:ask',
      target: '작은',
      keyword: '거미',
    })
    expect(callsTarget('작은 대화', '대화', '작은', 1)).toBe(true)
    expect(callsTarget('작은 거미 대화', '대화', '작은', 1)).toBe(false)
  })

  it('기술은 와이어 종류가 같은 다른 기술을 인정하지 않는다', () => {
    expect(callsTarget('쥐 교란', '교란', '쥐', 1)).toBe(true)
    expect(callsTarget('쥐 차기', '교란', '쥐', 1)).toBe(false)
    expect(callsTarget('쥐 기습', '교란', '쥐', 1)).toBe(false)
    expect(callsTarget('쥐 맹공', '교란', '쥐', 1)).toBe(false)
    expect(callsTarget('쥐 독살포', '독살포', '쥐', 1)).toBe(true)
    expect(callsTarget('쥐 방혼술', '독살포', '쥐', 1)).toBe(false)
  })
})

// 품목 표의 줄(web-client-log-tables 스펙 §3.3).
describe('productCall', () => {
  const names = ['단검', '단검집', '긴 칼', '긴 창']

  it.each<[number, string, string, ClientCommand]>([
    [0, '단검', '단검 사', { type: 'item:shop', action: 'buy', target: '단검' }],
    // 앞의 `단검`과 겹치지 않게 제 이름으로 부른다.
    [1, '단검집', '단검집 사', { type: 'item:shop', action: 'buy', target: '단검집' }],
    [2, '긴', '긴 사', { type: 'item:shop', action: 'buy', target: '긴' }],
    [3, '긴 2', '긴 2 사', { type: 'item:shop', action: 'buy', target: '긴', ordinal: 2 }],
  ])('%i번째 상품은 %s', (index, callWord, buyText, command) => {
    expect(productCall(names, index)).toStrictEqual({ callWord, buyText })
    expect(commandOf(buyText)).toStrictEqual(command)
  })

  it('이름이 같은 상품과, 이름이 더 긴 앞의 상품을 센다', () => {
    expect(productCall(['단검집', '단검', '단검'], 1)?.buyText).toBe('단검 2 사')
    expect(productCall(['단검집', '단검', '단검'], 2)?.buyText).toBe('단검 3 사')
  })

  it.each(['30 백금 조각들', '!표식', 'Old 검', `${'가'.repeat(33)} 검`, ' ', ''])(
    '부를 수 없는 이름 %j은(는) null이다',
    (name) => {
      expect(productCall([name], 0)).toBeNull()
    },
  )

  it('번호 99까지 부르고, 목록에 없는 자리는 null이다', () => {
    const daggers = Array.from({ length: 100 }, () => '단검')
    expect(productCall(daggers, 98)?.buyText).toBe('단검 99 사')
    expect(productCall(daggers, 99)).toBeNull()
    expect(productCall(names, -1)).toBeNull()
    expect(productCall(names, 4)).toBeNull()
  })
})

describe('exitCommandText', () => {
  it.each(['동', '서', '남', '북', '위', '밑', '밖'])(
    '방향 %s은(는) 이름 그대로 적는다',
    (name) => {
      const text = exitCommandText(['문', name], 1)
      expect(text).toBe(name)
      expect(commandOf(text)).toStrictEqual({ type: 'world:move', direction: name })
    },
  )

  it.each<[readonly string[], number, string, ClientCommand]>([
    [['동', '승강기'], 1, '승강기 가', { type: 'world:go', exit: '승강기' }],
    [['낡은 문', '낡은 다리'], 1, '낡은 2 가', { type: 'world:go', exit: '낡은', exitOrdinal: 2 }],
    // 이동 동사지만 다른 방향으로 바뀌는 이름이다.
    [['나가'], 0, '나가 가', { type: 'world:go', exit: '나가' }],
  ])('%j의 %i번째는 %s', (names, index, expected, command) => {
    const text = exitCommandText(names, index)
    expect(text).toBe(expected)
    expect(commandOf(text)).toStrictEqual(command)
  })

  it('부를 수 없는 이름은 전체를 적고, 목록에 없는 자리면 null이다', () => {
    expect(exitCommandText(['30 계단'], 0)).toBe('30 계단 가')
    expect(exitCommandText(['동'], -1)).toBeNull()
  })
})

describe('callableExitText', () => {
  it.each<[readonly string[], number, string | null]>([
    [['문', '동'], 1, '동'],
    [['낡은 문', '낡은 다리'], 1, '낡은 2 가'],
    [['30 계단'], 0, null],
    [['동'], -1, null],
  ])('%j의 %i번째는 %s', (names, index, expected) => {
    expect(callableExitText(names, index)).toBe(expected)
  })
})

describe('castCommandText', () => {
  it('대상이 없으면 주문만 적는다', () => {
    const text = castCommandText('회복')
    expect(text).toBe('회복 주문')
    expect(commandOf(text)).toStrictEqual({ type: 'progress:cast', spell: '회복' })
  })

  it.each<[number, string, ClientCommand]>([
    [0, '회복 작은 주문', { type: 'progress:cast', spell: '회복', target: '작은' }],
    [1, '회복 작은 2 주문', { type: 'progress:cast', spell: '회복', target: '작은', ordinal: 2 }],
  ])('%i번째 대상은 %s', (index, expected, command) => {
    const text = castCommandText('회복', { names: ['작은 거미', '작은 쥐'], index })
    expect(text).toBe(expected)
    expect(commandOf(text)).toStrictEqual(command)
  })

  it('부를 수 없는 대상은 이름 전체를 적고, 목록에 없는 자리면 null이다', () => {
    expect(castCommandText('회복', { names: ['30 백금 조각들'], index: 0 })).toBe(
      '회복 30 백금 조각들 주문',
    )
    expect(castCommandText('회복', { names: ['거미'], index: -1 })).toBeNull()
  })
})

describe('replyCommandText', () => {
  it.each<[string, string]>([
    ['나래', '나래'],
    ['Narae', 'narae'],
    ['나래2', '나래2'],
    ['가'.repeat(MAIL_RECIPIENT_MAX), '가'.repeat(MAIL_RECIPIENT_MAX)],
  ])('%s에게 쓰는 글은 받는 사람이 %s(으)로 풀린다', (sender, recipient) => {
    const text = replyCommandText(sender)
    expect(text).toBe(`${sender} 편지보내기`)
    expect(commandOf(text)).toStrictEqual({ type: 'mail:compose', recipient })
  })

  it.each([
    ['두 단어', '검은 나래'],
    ['공백으로 시작', ' 나래'],
    ['번호', '30'],
    ['음수 번호', '-2'],
    ['`!`로 시작', '!나래'],
    ['`#`이 든', '나래#둘'],
    // 줄임말이 이름을 본문에 넣은 뒤 나눌 수 있다.
    ['`;`이 든', '가;나래'],
    ['상한보다 긴', '가'.repeat(MAIL_RECIPIENT_MAX + 1)],
    ['금지 문자가 든', '나\u200b래'],
    ['빈', ''],
  ])('%s 이름이면 null이다', (_name, sender) => {
    expect(replyCommandText(sender)).toBeNull()
  })
})

describe('대상이 없는 글', () => {
  it.each<[string, string, ClientCommand['type']]>([
    [PLAIN_COMMAND_TEXT.train, '수련', 'progress:train'],
    [PLAIN_COMMAND_TEXT.flee, '도망', 'combat:flee'],
    [PLAIN_COMMAND_TEXT.hide, '숨어', 'world:hide'],
    [PLAIN_COMMAND_TEXT.upDmg, '잠력격발', 'combat:upDmg'],
    [PLAIN_COMMAND_TEXT.map, '지도', 'map:view'],
    [PLAIN_COMMAND_TEXT.clearWimpy, '도망수치 해제', 'character:clearOption'],
    [PLAIN_COMMAND_TEXT.options, '설정', 'character:setOption'],
    [PLAIN_COMMAND_TEXT.help, '도움말', 'info:query'],
    [PLAIN_COMMAND_TEXT.deleteLetters, '편지삭제', 'mail:delete'],
    [setWimpyCommandText(30), '도망수치 30 설정', 'character:setOption'],
  ])('%s', (text, expected, type) => {
    expect(text).toBe(expected)
    expect(commandOf(text)?.type).toBe(type)
  })

  it('도망수치 값이 그대로 풀린다', () => {
    expect(commandOf(setWimpyCommandText(30))).toStrictEqual({
      type: 'character:setOption',
      option: 'wimpy',
      value: 30,
    })
  })
})
