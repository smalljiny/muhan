import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { FightButton } from '../commandLine/fightButtons'
import type { Suggestion } from '../commandLine/suggestions'
import { bar, button, renderBar } from '../test/suggestionBar.testutil'
import type { SuggestionBarProps } from './SuggestionBar'

// 채우기만 하는 버튼 끝의 `›`. 언제 켜는지는 App.suggestionCues.test.tsx가, 켜고 끌 때의 흐림과 스크롤은
// useOverflowFade.test.tsx가 본다.

const LOOK: Suggestion = { kind: 'run', label: '봐', text: '봐', chat: false }
const SAY: Suggestion = { kind: 'run', label: '말', text: '안녕 말', chat: true }
const RAT: Suggestion = { kind: 'fill', label: '들쥐', text: '들쥐 ' }
const FIXED: Suggestion = { kind: 'fill', label: '들쥐 공격', text: '들쥐 공격' }
const HEAL: Suggestion = {
  kind: 'cast',
  label: '타이에게 주문',
  spell: '회복',
  target: { kind: 'player', characterId: 'c2' },
}
const ATTACK: FightButton = { kind: 'attack', label: '해적 공격', instanceId: 'm1' }

/** 모든 종류의 버튼이 있는 줄. */
const EVERY_KIND: Partial<SuggestionBarProps> = {
  suggestions: { items: [LOOK, SAY, RAT, FIXED, HEAL], hint: '안내' },
  fight: { buttons: [ATTACK], onPress: vi.fn() },
  picked: { text: '고른 말', onClear: vi.fn() },
  spellToggle: { open: false, disabled: false, onPress: vi.fn() },
}
const NAMES = [
  '도망',
  '해적 공격',
  '고른 말 지우기',
  '주문',
  '봐',
  '말',
  '들쥐',
  '들쥐 공격',
  '타이에게 주문',
  '숨어',
  '수련',
  '잠력격발',
]

const markedTexts = () =>
  screen
    .getAllByRole('button')
    .map(({ textContent }) => textContent)
    .filter((text) => text.includes('›'))

/** 이름은 글자 그대로 견준다. `›`가 접근 이름에 들면 찾지 못한다. */
const expectNames = () => {
  expect(screen.getAllByRole('button')).toEqual(NAMES.map(button))
}

describe('채우기만 하는 버튼의 표시', () => {
  it('켜면 이름과 고쳐 쓴 글의 끝에만 있고, 접근 이름은 그대로다', () => {
    renderBar({ ...EVERY_KIND, marksNext: true })

    expect(markedTexts()).toEqual(['들쥐›', '들쥐 공격›'])
    for (const name of ['들쥐', '들쥐 공격']) {
      const mark = button(name).lastElementChild
      expect(mark).toHaveTextContent(/^›$/)
      expect(mark).toHaveAttribute('aria-hidden', 'true')
    }
    expectNames()
  })

  it('주지 않으면 없다', () => {
    renderBar(EVERY_KIND)

    expect(bar()).not.toHaveTextContent('›')
    expectNames()
  })

  it('켜고 꺼도 같은 버튼이라 초점이 남는다', () => {
    const { update } = renderBar({ ...EVERY_KIND, marksNext: true })
    expect(markedTexts()).toHaveLength(2)
    const rat = button('들쥐')
    rat.focus()

    update({ marksNext: false })

    expect(markedTexts()).toEqual([])
    expect(button('들쥐')).toBe(rat)
    expect(rat).toHaveFocus()
  })
})
