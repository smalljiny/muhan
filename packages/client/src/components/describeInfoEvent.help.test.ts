import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeInfoEvent } from './describeInfoEvent'

// 도움말·환영 결과 행(help-welcome-commands 스펙 §3.6). 문서 한 편의 줄 배열을 `\n`으로 이은 한 행이다.
// info:result 행은 pre-wrap이라 탭·줄 끝 공백·빈 줄이 그대로 보존된다.

describe('describeInfoEvent 도움말(help)·환영(welcome)', () => {
  it('help 결과는 줄을 `\\n`으로 잇고 탭·줄 끝 공백·빈 줄을 보존한다', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'help',
      lines: ['\t말 <문장>', '', '다른 사람에게 말합니다.  ', '\t\t끝'],
    }
    expect(describeInfoEvent(event)).toBe('\t말 <문장>\n\n다른 사람에게 말합니다.  \n\t\t끝')
  })

  it('welcome 결과도 같은 규칙으로 잇는다', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'welcome',
      lines: ['  무한대전에 오신 것을', '', '환영합니다.\t'],
    }
    expect(describeInfoEvent(event)).toBe('  무한대전에 오신 것을\n\n환영합니다.\t')
  })

  it.each(['help', 'welcome'] as const)('%s 결과의 빈 lines는 빈 문자열이다', (action) => {
    const event: ServerEvent = { type: 'info:result', action, lines: [] }
    expect(describeInfoEvent(event)).toBe('')
  })
})
