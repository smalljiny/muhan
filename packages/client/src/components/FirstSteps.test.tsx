import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { unknownVerbOf } from '../commandLine/commandCorrections'
import { interpretCommandLine } from '../commandLine/interpretCommandLine'
import { FirstSteps } from './FirstSteps'

// 처음 들어온 사람의 안내(docs/specs/transport-shell.md 「처음 들어온 사람의 안내」). 자리는 GameLog.firstSteps.test.tsx가 본다.

function renderSteps() {
  const onDismiss = vi.fn()
  render(
    <ol>
      <FirstSteps onDismiss={onDismiss} />
    </ol>,
  )
  return { onDismiss, box: screen.getByRole('region', { name: '처음 오셨나요?' }) }
}

const commandsIn = (box: HTMLElement) =>
  [...box.querySelectorAll('code')].map((code) => code.textContent ?? '')

describe('FirstSteps', () => {
  it('칠 글과 하는 일을 다섯 줄로 적는다', () => {
    const { box } = renderSteps()

    const rows = within(box)
      .getAllByRole('term')
      .map((term) => [term.textContent, term.nextElementSibling?.textContent])
    expect(rows).toEqual([
      ['봐', '지금 있는 곳을 둘러봅니다'],
      ['동 서 남 북', '그쪽으로 갑니다'],
      ['늑대 공격', '대상을 먼저 쓰고 할 일을 뒤에 씁니다'],
      ['안녕하세요 말', '같은 방에 있는 사람에게 말합니다'],
      ['도움말', '명령을 모두 봅니다'],
    ])
    expect(commandsIn(box)).toEqual([
      '봐',
      '동',
      '서',
      '남',
      '북',
      '늑대 공격',
      '안녕하세요 말',
      '도움말',
    ])
  })

  it('적힌 글은 모두 아는 명령으로 풀린다', () => {
    const { box } = renderSteps()

    const results = commandsIn(box).map((text) => ({
      text,
      kind: interpretCommandLine(text).kind,
      unknown: unknownVerbOf(text),
    }))
    expect(results).toHaveLength(8)
    expect(results).toEqual(results.map(({ text }) => ({ text, kind: 'command', unknown: null })))
  })

  it('버튼은 `다시 보지 않기` 하나이고, 누르면 알린다', async () => {
    const { box, onDismiss } = renderSteps()
    const button = within(box).getByRole('button')
    expect(button).toHaveAccessibleName('다시 보지 않기')

    await userEvent.setup().click(button)

    expect(onDismiss).toHaveBeenCalledOnce()
  })
})
