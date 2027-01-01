// 모르는 명령의 판정과 고쳐 쓴 글(web-client-unknown-command 스펙 §3.1·§3.2).
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import { expectAllSeen, resolveSeed } from '../test/property.testutil.js'
import { commandCorrections, unknownVerbOf } from './commandCorrections.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { ORACLE_VERB_TABLE } from './oracleVerbTable.js'

describe('unknownVerbOf', () => {
  it.each([
    ['명령표에 없는 동사', '공겨', '공겨'],
    ['인자가 있는 줄의 마지막 낱말', '공격 늑대', '늑대'],
    ['소문자로 바꾼 ASCII', 'Hello', 'hello'],
    ['앞에 공백이 있는 !', ' !공격', '!공격'],
  ])('%s는 모르는 명령이다', (_name, line, verb) => {
    expect(unknownVerbOf(line)).toBe(verb)
  })

  it.each([
    ['빈 줄', ''],
    ['명령으로 풀리는 줄', '늑대 공격'],
    ['거부되는 줄', '공격'],
    ['앞글자로 풀리는 동사', '소지'],
    // `쥐`는 `쥐어`의 앞글자라 `공격`을 쥐는 명령이 된다.
    ['낱말 순서가 틀렸지만 앞글자로 풀리는 줄', '공격 쥐'],
    ['방 말하기', '안녕하세요.'],
    ['아직 옮기지 않은 명령', '*활성'],
    ['운영자 명령', '*방번호'],
    ['!로 시작하는 줄', '!공겨'],
    ['너무 길어 거부되는 줄', '갸'.repeat(513)],
  ])('%s은 모르는 명령이 아니다', (_name, line) => {
    expect(unknownVerbOf(line)).toBeNull()
  })
})

describe('commandCorrections 순서', () => {
  it.each([
    ['공격 늑대', '늑대 공격'],
    ['  공격  큰 늑대', '큰 늑대 공격'],
    ['공격 늑대 5', '늑대 5 공격'],
    ['미소 늑대', '늑대 미소'],
    ['ZAP 늑대', '늑대 zap'],
    ['Zap 늑대', '늑대 zap'],
    ['공격 Rat', 'Rat 공격'],
  ])('%s → %s', (line, expected) => {
    expect(commandCorrections(line)).toEqual([expected])
  })

  it.each([
    ['첫 낱말이 동사의 앞글자일 뿐이다', '소지 늑대'],
    ['옮기면 방 말하기가 된다', '말 늑대'],
    ['옮기면 말하기 줄이 된다', '? 늑대'],
    ['옮기지 않은 명령이다', '*활성 늑대'],
    ['옮기면 !로 시작한다', '공격 !늑대'],
  ])('%s: %s는 고치지 않는다', (_name, line) => {
    expect(commandCorrections(line)).toEqual([])
  })
})

describe('commandCorrections 글자', () => {
  it.each([
    ['쥐 공겨', ['쥐 공격']],
    ['쥐 2 공겨', ['쥐 2 공격']],
    ['Rat  공겨', ['Rat  공격']],
    ['zab', ['zap']],
    ['공격'.normalize('NFD'), ['공격']],
    ['선전포가', ['선전포고']],
  ])('%s → %j', (line, expected) => {
    expect(commandCorrections(line)).toEqual(expected)
  })

  it('대상이 빠져 거부될 글도 둔다', () => {
    expect(interpretCommandLine('공격').kind).toBe('reject')
    expect(commandCorrections('공겨')).toEqual(['공격'])
  })

  it.each([
    ['자모 여섯, 거리 1', '소지푸', ['소지품']],
    ['자모 여섯, 거리 2', '소치푸', []],
    ['자모 일곱, 거리 2', '소치풍', ['소지품']],
    ['자모 일곱, 거리 3', '조치풍', []],
  ])('%s: %s → %j', (_name, line, expected) => {
    expect(commandCorrections(line)).toEqual(expected)
  })

  it('거리가 가까운 것이 먼저다', () => {
    // 명령표에서는 패거리원이 앞이다.
    expect(commandCorrections('패거리만')).toEqual(['패거리말', '패거리원'])
  })

  it('거리가 같으면 명령표의 순서로 셋까지다', () => {
    // 밀어도 거리 1이지만 네 번째다.
    expect(commandCorrections('일어')).toEqual(['입어', '열어', '읽어'])
  })

  it('명령표에 두 번 있는 동사는 한 번만 나온다', () => {
    expect(commandCorrections('북덩')).toEqual(['북동'])
  })

  it.each([
    ['친 동사가 한 글자다', '곡'],
    ['명령표의 동사가 한 글자다', '가ㅋ'],
    ['감정표현이다', '미수'],
    ['옮기지 않은 명령이다', '*활서'],
    ['화면에 깨져 보이는 항목이다', 'a＂'],
    ['비슷한 동사가 없다', '아무말대잔치'],
  ])('%s: %s는 고치지 않는다', (_name, line) => {
    expect(unknownVerbOf(line)).not.toBeNull()
    expect(commandCorrections(line)).toEqual([])
  })
})

describe('commandCorrections 관리 명령', () => {
  it.each(['*누그', '*방송 늑대', '*제힌', '늑대 *brod', '*lock 철수', '*users 철수'])(
    '%s: 관리 명령을 권하지 않는다',
    (line) => {
      expect(unknownVerbOf(line)).not.toBeNull()
      expect(commandCorrections(line)).toEqual([])
    },
  )

  // `안녕`은 감정표현이라 그대로 명령이다.
  it('*방송 안녕: 고쳐 쓴 글이 없다', () => {
    expect(commandCorrections('*방송 안녕')).toEqual([])
  })

  it('함께 나올 다른 글은 그대로 권한다', () => {
    expect(commandCorrections('*방송 소지푸')).toEqual(['*방송 소지품'])
  })

  it.each(['안녕 *방송', '*누구', '*제'])('%s은 모르는 명령이 아니다', (line) => {
    expect(unknownVerbOf(line)).toBeNull()
  })
})

describe('commandCorrections', () => {
  it('순서를 고친 글이 글자를 고친 글보다 먼저다', () => {
    expect(commandCorrections('공격 소지푸')).toEqual(['소지푸 공격', '공격 소지품'])
  })

  it.each([[''], ['쥐 공격'], ['공격 쥐'], ['*활성'], ['!공겨']])(
    '모르는 명령이 아닌 %j에는 없다',
    (line) => {
      expect(commandCorrections(line)).toEqual([])
    },
  )
})

const verb = fc.constantFrom(...ORACLE_VERB_TABLE.map((entry) => entry.verb))
const jamo = fc.constantFrom(...'가깅넣몫쥐'.normalize('NFD'), 'ㄱ', 'a')

/** 동사의 자모 하나를 바꾸거나 빼거나 더한 말. */
const misspelled = fc
  .tuple(verb, fc.nat(), jamo, fc.constantFrom('replace', 'remove', 'insert'))
  .map(([text, at, other, edit]) => {
    const parts = [...text.normalize('NFD')]
    const index = at % parts.length
    const inserted = edit === 'remove' ? [] : [other]
    const kept = parts.slice(edit === 'insert' ? index : index + 1)
    return [...parts.slice(0, index), ...inserted, ...kept].join('').normalize('NFC')
  })
const word = fc.oneof(
  fc.constantFrom('쥐', '늑대', '2', '-1', '!쥐', '늑대#2', ''),
  verb,
  misspelled,
)
const words = fc.array(word, { maxLength: 3 })
/** 비슷한 동사가 셋 넘게 있는 말. 위의 말로는 드물게만 나온다. */
const crowded = fc.constant('일어')
const line = fc.oneof(
  fc.tuple(words, crowded).map(([head, last]) => [...head, last].join(' ')),
  fc.string({ unit: 'binary' }),
  fc.tuple(words, misspelled).map(([head, last]) => [...head, last].join(' ')),
  fc.tuple(verb, words, word).map(([first, middle, last]) => [first, ...middle, last].join(' ')),
)

describe('commandCorrections properties', () => {
  it('고쳐 쓴 글은 셋까지이고 겹치지 않으며 보낼 수 있는 글이다', () => {
    const seed = resolveSeed()
    const seen = { moved: 0, respelled: 0, full: 0, none: 0 }
    fc.assert(
      fc.property(line, (typed) => {
        const texts = commandCorrections(typed)
        expect(texts.length).toBeLessThanOrEqual(3)
        expect(new Set(texts).size).toBe(texts.length)
        if (unknownVerbOf(typed) === null) expect(texts).toEqual([])
        if (texts.length === 0) seen.none += 1
        if (texts.length === 3) seen.full += 1

        const [first = '', ...others] = typed.trimStart().split(' ')
        const moved = `${others.join(' ').trimStart()} ${first}`
        for (const text of texts) {
          expect(text).not.toBe(typed)
          expect(text).not.toMatch(/ $/)
          const result = interpretCommandLine(text)
          expect(result.kind).not.toBe('passthrough')
          if (result.kind === 'command') {
            expect(result.command).not.toMatchObject({ type: 'chat:message', channel: 'say' })
          }
          if (text === moved) {
            seen.moved += 1
            continue
          }
          seen.respelled += 1
          const head = typed.slice(0, typed.lastIndexOf(' ') + 1)
          expect(text.startsWith(head)).toBe(true)
          const entry = ORACLE_VERB_TABLE.find((it) => it.verb === text.slice(head.length))
          expect(entry).toBeDefined()
          expect(entry?.handler).not.toBe('action')
        }
      }),
      { seed, numRuns: 2000 },
    )
    expectAllSeen(seen, seed)
  })
})
