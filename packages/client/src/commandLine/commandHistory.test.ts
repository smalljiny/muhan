import { describe, expect, it } from 'vitest'

import {
  COMMAND_HISTORY_LIMIT,
  recallNewer,
  recallOlder,
  rememberCommand,
  typedLine,
  type InputLine,
} from './commandHistory'

// 이전 명령의 순수 상태(web-client-command-log 스펙 §3.4).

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
    const second = recallNewer(older(typedLine('쓰던 글'), 3), ENTRIES)
    const latest = recallNewer(second, ENTRIES)

    expect(second.text).toBe('사과 버려')
    expect(latest.text).toBe('남')
    expect(recallNewer(latest, ENTRIES)).toEqual(typedLine('쓰던 글'))
  })

  it('쓰던 글이 비어 있었으면 빈 글로 돌아온다', () => {
    expect(recallNewer(older(typedLine(''), 1), ENTRIES)).toEqual(typedLine(''))
  })

  it('불러온 글이 아니면 같은 줄을 돌려준다', () => {
    const line = typedLine('쓰던 글')

    expect(recallNewer(line, ENTRIES)).toBe(line)
  })
})
