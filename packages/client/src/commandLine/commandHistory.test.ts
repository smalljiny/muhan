import { describe, expect, it } from 'vitest'

import {
  COMMAND_HISTORY_LIMIT,
  recallNewer,
  recallOlder,
  rememberCommand,
  typedLine,
  type InputLine,
} from './commandHistory'

// 이전 명령의 순수 상태(web-client-command-log 스펙 §3.4, web-client-history-prefix 스펙 §3.1).

const ENTRIES = ['북', '사과 버려', '남'] as const

/** 위쪽을 times번 누른 줄. */
function older(line: InputLine, times: number, entries: readonly string[] = ENTRIES): InputLine {
  return Array.from({ length: times }).reduce<InputLine>((now) => recallOlder(now, entries), line)
}

describe('rememberCommand', () => {
  it('끝에 붙인 새 목록을 돌려주고 받은 목록은 바꾸지 않는다', () => {
    const before = ['북']

    expect(rememberCommand(before, '남')).toEqual(['북', '남'])
    expect(before).toEqual(['북'])
  })

  it('바로 앞과 같은 글은 한 번만 넣는다', () => {
    expect(rememberCommand(['남', '북'], '북')).toEqual(['남', '북'])
  })

  it('바로 앞이 아니면 같은 글도 다시 넣는다', () => {
    expect(rememberCommand(['북', '남'], '북')).toEqual(['북', '남', '북'])
  })

  it('띄어쓰기가 다르면 다른 글이다', () => {
    expect(rememberCommand(['사과 버려'], '사과  버려')).toEqual(['사과 버려', '사과  버려'])
  })

  it('100개를 넘으면 오래된 것부터 빠진다', () => {
    const typed = Array.from({ length: 102 }, (_, index) => `명령${index}`)

    const entries = typed.reduce<readonly string[]>(rememberCommand, [])

    expect(COMMAND_HISTORY_LIMIT).toBe(100)
    expect(entries).toEqual(typed.slice(2))
  })
})

describe('recallOlder', () => {
  it('최근 명령부터 하나씩 이전으로 간다', () => {
    expect([1, 2, 3].map((times) => older(typedLine(''), times).text)).toEqual([
      '남',
      '사과 버려',
      '북',
    ])
  })

  it('가장 오래된 명령에서는 같은 줄을 돌려준다', () => {
    const oldest = older(typedLine(''), 3)

    expect(recallOlder(oldest, ENTRIES)).toBe(oldest)
  })

  it('기억한 명령이 없으면 같은 줄을 돌려준다', () => {
    const line = typedLine('쓰던 글')

    expect(recallOlder(line, [])).toBe(line)
  })
})

describe('recallNewer', () => {
  it('하나씩 다음으로 오고, 가장 최근 명령에서는 쓰던 글로 돌아온다', () => {
    const entries = ['사과 봐', '사과 버려', '사과 먹어']
    const second = recallNewer(older(typedLine('사과'), 3, entries), entries)
    const latest = recallNewer(second, entries)

    expect(second.text).toBe('사과 버려')
    expect(latest.text).toBe('사과 먹어')
    expect(recallNewer(latest, entries)).toEqual(typedLine('사과'))
  })

  it('쓰던 글이 비어 있었으면 빈 글로 돌아온다', () => {
    expect(recallNewer(older(typedLine(''), 1), ENTRIES)).toEqual(typedLine(''))
  })

  it('불러온 글이 아니면 같은 줄을 돌려준다', () => {
    const line = typedLine('쓰던 글')

    expect(recallNewer(line, ENTRIES)).toBe(line)
  })
})

describe('치던 글로 시작하는 명령 찾기', () => {
  const WOLF = ['늑대 공격', '북', '늑대 봐', '사과 버려', '늑대 따라', '남'] as const

  /** 위쪽을 1번부터 times번까지 누른 글들. */
  const olderTexts = (text: string, times: number, entries: readonly string[]) =>
    Array.from({ length: times }, (_, index) => older(typedLine(text), index + 1, entries).text)

  it('맞는 명령만 최근 것부터 나오고, 계속 눌러도 찾는 글이 바뀌지 않는다', () => {
    expect(olderTexts('늑', 4, WOLF)).toEqual(['늑대 따라', '늑대 봐', '늑대 공격', '늑대 공격'])
  })

  it('아래쪽도 맞는 명령만 거치고, 끝에서는 쓰던 줄을 받은 객체 그대로 돌려준다', () => {
    const draft = typedLine('늑')
    const second = recallNewer(older(draft, 3, WOLF), WOLF)
    const latest = recallNewer(second, WOLF)

    expect(second.text).toBe('늑대 봐')
    expect(latest.text).toBe('늑대 따라')
    expect(recallNewer(latest, WOLF)).toBe(draft)
  })

  it.each(['', '   '])('%j에서는 모든 명령이 나오고 같은 글도 건너뛰지 않는다', (blank) => {
    const entries = ['북', '남', '남', '북']
    const draft = typedLine(blank)

    expect(olderTexts(blank, 4, entries)).toEqual(['북', '남', '남', '북'])

    const oldest = older(draft, 4, entries)
    const second = recallNewer(oldest, entries)
    const third = recallNewer(second, entries)
    const latest = recallNewer(third, entries)
    expect([second, third, latest].map((line) => line.text)).toEqual(['남', '남', '북'])
    expect(recallNewer(latest, entries)).toBe(draft)
  })

  it('지금 보이는 글과 같은 명령은 위아래 모두 건너뛴다', () => {
    const entries = ['늑대 공격', '늑대 봐', '북', '늑대 봐']
    const draft = typedLine('늑대')

    expect(olderTexts('늑대', 2, entries)).toEqual(['늑대 봐', '늑대 공격'])

    const newer = recallNewer(older(draft, 2, entries), entries)
    expect(newer.text).toBe('늑대 봐')
    expect(recallNewer(newer, entries)).toBe(draft)
  })

  it('쓰던 글과 같은 명령은 위아래 모두 건너뛰어, 돌아올 때 쓰던 줄이 바로 나온다', () => {
    const entries = ['늑대 봐라', '늑대 봐']
    const draft = typedLine('늑대 봐')
    const recalled = recallOlder(draft, entries)

    expect(recalled.text).toBe('늑대 봐라')
    expect(recallNewer(recalled, entries)).toBe(draft)
  })

  it('맞는 것이 없으면 같은 줄을 돌려준다', () => {
    const line = typedLine('해적')
    const oldest = older(typedLine('사과'), 1, WOLF)

    expect(recallOlder(line, WOLF)).toBe(line)
    expect(oldest.text).toBe('사과 버려')
    expect(recallOlder(oldest, WOLF)).toBe(oldest)
  })

  it('끝에 공백이 있는 글은 공백까지 맞아야 한다', () => {
    expect(olderTexts('늑대 ', 2, ['늑대 봐', '늑대공격'])).toEqual(['늑대 봐', '늑대 봐'])
  })

  it('대소문자와 공백을 고치지 않고, 가운데에 든 글은 찾지 않는다', () => {
    const entries = ['ABC 봐', ' abc 봐', '큰 abc 봐']
    const line = typedLine('abc')

    expect(recallOlder(line, entries)).toBe(line)
    expect(older(typedLine(' abc'), 1, entries).text).toBe(' abc 봐')
  })
})
