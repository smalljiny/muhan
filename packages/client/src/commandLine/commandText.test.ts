// 버튼·폼 조작을 다시 칠 수 있는 글로 적는 표(web-client-command-log 스펙 §3.3). 줄마다 글과, 그 글을 입력줄
// 해석기로 푼 명령을 함께 본다. 기대값은 리터럴로 적는다.
import type { ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import {
  callableExitText,
  callableTargetText,
  callsTarget,
  castCommandText,
  exitCommandText,
  PLAIN_COMMAND_TEXT,
  sayCommandText,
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
  ['주워', 'item:get'],
  ['버려', 'item:drop'],
  ['벗어', 'item:remove'],
  ['마셔', 'item:drink'],
  ['읽어', 'item:read'],
  ['사용', 'item:use'],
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
    ['모두 검', '모두', ['주워', '버려', '벗어', '사용']],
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

describe('callsTarget', () => {
  it('봐는 같은 info:query라도 뜻이 다른 상태를 인정하지 않는다', () => {
    expect(commandOf('거미 상태')).toStrictEqual({
      type: 'info:query',
      action: 'status',
      target: '거미',
    })
    expect(callsTarget('거미 봐', '봐', '거미', 1)).toBe(true)
    expect(callsTarget('거미 상태', '봐', '거미', 1)).toBe(false)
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

describe('대상이 없는 글', () => {
  it.each<[string, string, ClientCommand['type']]>([
    [PLAIN_COMMAND_TEXT.train, '수련', 'progress:train'],
    [PLAIN_COMMAND_TEXT.listInventory, '소지품', 'inventory:list'],
    [PLAIN_COMMAND_TEXT.flee, '도망', 'combat:flee'],
    [PLAIN_COMMAND_TEXT.hide, '숨어', 'world:hide'],
    [PLAIN_COMMAND_TEXT.upDmg, '잠력격발', 'combat:upDmg'],
    [PLAIN_COMMAND_TEXT.clearWimpy, '도망수치 해제', 'character:clearOption'],
    [setWimpyCommandText(), '도망수치 설정', 'character:setOption'],
    [setWimpyCommandText(30), '도망수치 30 설정', 'character:setOption'],
    [sayCommandText('안녕 여러분'), '안녕 여러분 말', 'chat:message'],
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

  it('말은 확인하지 않고 그대로 적는다', () => {
    expect(sayCommandText('!안녕')).toBe('!안녕 말')
  })
})
