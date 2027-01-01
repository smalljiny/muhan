import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { unknownVerbOf } from '../commandLine/commandCorrections'
import { interpretCommandLine } from '../commandLine/interpretCommandLine'
import { FirstSteps } from './FirstSteps'

// 처음 들어온 사람의 안내(docs/specs/transport-shell.md 「처음 들어온 사람의 안내」). 자리는 GameLog.firstSteps.test.tsx가 본다.

function renderSteps(props: { touch?: boolean } = {}) {
  const onDismiss = vi.fn()
  render(
    <ol>
      <FirstSteps {...props} onDismiss={onDismiss} />
    </ol>,
  )
  return { onDismiss, box: screen.getByRole('region', { name: '처음 오셨나요?' }) }
}

const commandsIn = (box: HTMLElement) =>
  [...box.querySelectorAll('code')].map((code) => code.textContent ?? '')

const rowsIn = (box: HTMLElement) =>
  within(box)
    .getAllByRole('term')
    .map((term) => [term.textContent, term.nextElementSibling?.textContent])

describe('FirstSteps', () => {
  it('칠 글과 하는 일을 다섯 줄로 적는다', () => {
    const { box } = renderSteps()

    expect(rowsIn(box)).toEqual([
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

describe('FirstSteps 터치 배치', () => {
  /** 앞 칸에서 칠 글이 아니라 화면의 버튼인 것. */
  const BUTTONS = ['늑대›', '입력', '메뉴']

  it('화면에 보이는 버튼의 글자와 하는 일을 다섯 줄로 적는다', () => {
    const { box } = renderSteps({ touch: true })

    expect(rowsIn(box)).toEqual([
      ['봐', '지금 있는 곳을 둘러봅니다'],
      ['동 서 남 북', '그쪽으로 갑니다'],
      ['늑대›', '이름을 누르면 할 일이 나옵니다'],
      ['입력', "'안녕하세요 말'처럼 써서 말합니다"],
      ['메뉴', '지도, 소지품, 도움말을 엽니다'],
    ])
    expect(commandsIn(box)).toEqual(['봐', '동', '서', '남', '북', '늑대›', '입력', '메뉴'])
  })

  it('이름 뒤의 `›`는 스크린 리더에 읽히지 않는다', () => {
    const { box } = renderSteps({ touch: true })

    expect(within(box).getByText('›')).toHaveAttribute('aria-hidden', 'true')
  })

  it('적힌 칠 글은 모두 아는 명령으로 풀린다', () => {
    const { box } = renderSteps({ touch: true })

    const quoted = within(box)
      .getAllByRole('definition')
      .flatMap((effect) => [...(effect.textContent ?? '').matchAll(/'([^']+)'/g)])
      .map((match) => match[1] ?? '')
    const typed = [...commandsIn(box).filter((text) => !BUTTONS.includes(text)), ...quoted]
    expect(typed).toEqual(['봐', '동', '서', '남', '북', '안녕하세요 말'])
    expect(
      typed.map((text) => ({
        text,
        kind: interpretCommandLine(text).kind,
        unknown: unknownVerbOf(text),
      })),
    ).toEqual(typed.map((text) => ({ text, kind: 'command', unknown: null })))
  })

  it('앞 칸의 글자는 버튼이 아니고, 버튼은 `다시 보지 않기` 하나다', () => {
    const { box } = renderSteps({ touch: true })

    expect(within(box).getByRole('button')).toHaveAccessibleName('다시 보지 않기')
  })
})
