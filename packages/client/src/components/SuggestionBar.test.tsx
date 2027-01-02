import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Suggestion, Suggestions } from '../commandLine/suggestions'
import { SuggestionBar, type SpellToggle, type SuggestionBarProps } from './SuggestionBar'
import styles from './SuggestionBar.module.css'

const LOOK: Suggestion = { kind: 'run', label: '봐', text: '봐', chat: false }
const INVENTORY: Suggestion = { kind: 'run', label: '소지품', text: '소지품', chat: false }
const PIRATE: Suggestion = { kind: 'fill', label: '늙은 해적', text: '늙은 ' }
const SAY: Suggestion = { kind: 'run', label: '말', text: '안녕 말', chat: true }

const castAt = (name: string, instanceId: string): Suggestion => ({
  kind: 'cast',
  label: `${name}에게 주문`,
  spell: '삭풍',
  target: { kind: 'creature', instanceId },
})

const makeToggle = (patch: Partial<SpellToggle> = {}): SpellToggle => ({
  open: false,
  disabled: false,
  onPress: vi.fn(),
  ...patch,
})

const suggestions = (...items: readonly Suggestion[]): Suggestions => ({ items, hint: null })

function makeProps(overrides: Partial<SuggestionBarProps> = {}): SuggestionBarProps {
  return {
    suggestions: suggestions(LOOK, INVENTORY, PIRATE),
    text: '',
    idle: true,
    spellToggle: null,
    canTrain: true,
    canUpDmg: true,
    onFill: vi.fn(),
    onRun: vi.fn(),
    onCast: vi.fn(() => true),
    onFlee: vi.fn(),
    onHide: vi.fn(),
    onTrain: vi.fn(),
    onUpDmg: vi.fn(),
    ...overrides,
  }
}

function renderBar(overrides: Partial<SuggestionBarProps> = {}) {
  const props = makeProps(overrides)
  const { rerender } = render(<SuggestionBar {...props} />)
  return {
    props,
    update: (next: Partial<SuggestionBarProps>) => rerender(<SuggestionBar {...props} {...next} />),
  }
}

const bar = () => screen.getByRole('group', { name: '이어 쓸 말' })
const button = (name: string) => screen.getByRole('button', { name })
const labels = () =>
  within(bar())
    .queryAllByRole('button')
    .map((it) => it.textContent)

/** 부른 콜백의 이름. */
function calledNames(props: SuggestionBarProps): readonly string[] {
  return Object.entries(props)
    .filter(([, value]) => vi.isMockFunction(value) && value.mock.calls.length > 0)
    .map(([name]) => name)
}

const FIXED = [
  ['도망', 'onFlee'],
  ['숨어', 'onHide'],
  ['수련', 'onTrain'],
  ['잠력격발', 'onUpDmg'],
] as const

describe('SuggestionBar의 순서', () => {
  it('입력줄이 비었으면 도망, 추천, 숨어, 수련, 잠력격발이다', () => {
    renderBar()

    expect(labels()).toEqual(['도망', '봐', '소지품', '늙은 해적', '숨어', '수련', '잠력격발'])
  })

  it('글이 있으면 도망, 추천, 안내만 있다', () => {
    renderBar({ idle: false, suggestions: { items: [SAY], hint: '어디에 말할까요?' } })

    expect(labels()).toEqual(['도망', '말'])
    expect(bar().lastElementChild).toHaveTextContent('어디에 말할까요?')
  })

  it.each<[boolean, boolean, readonly string[]]>([
    [true, false, ['숨어', '수련']],
    [false, true, ['숨어', '잠력격발']],
    [false, false, ['숨어']],
  ])('수련 %s, 잠력격발 %s이면 끝의 버튼은 %j이다', (canTrain, canUpDmg, tail) => {
    renderBar({ canTrain, canUpDmg })

    expect(labels()).toEqual(['도망', '봐', '소지품', '늙은 해적', ...tail])
  })

  it('안내가 없으면 빈 안내도 그리지 않는다', () => {
    renderBar({ idle: false, suggestions: suggestions(SAY) })

    expect(bar().children).toHaveLength(2)
  })

  it('추천이 없으면 도망만 남는다', () => {
    renderBar({ idle: false, suggestions: suggestions() })

    expect(labels()).toEqual(['도망'])
  })

  it('추천이 바뀌어도 도망은 같은 버튼이고 초점을 잃지 않는다', () => {
    const { update } = renderBar()
    const flee = button('도망')
    flee.focus()

    update({ idle: false, suggestions: suggestions(SAY) })

    expect(button('도망')).toBe(flee)
    expect(flee).toHaveFocus()
    expect(labels()[0]).toBe('도망')
  })

  it('이름이나 채울 글이 같은 버튼도 모두 그린다', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    renderBar({
      idle: false,
      suggestions: suggestions(
        { kind: 'run', label: '봐', text: '낡은 2 봐', chat: false },
        { kind: 'run', label: '봐', text: '낡은 봐', chat: false },
        { kind: 'fill', label: '타이', text: '타이 ' },
        { kind: 'fill', label: '타이 왕', text: '타이 ' },
      ),
    })

    expect(labels()).toEqual(['도망', '봐', '봐', '타이', '타이 왕'])
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })
})

describe('SuggestionBar의 고른 말', () => {
  const picked = (text = '해적') => ({ text, onClear: vi.fn() })

  it('도망 바로 뒤에 있고, 이름은 고른 말을 지운다고 알린다', () => {
    renderBar({ idle: false, picked: picked(), spellToggle: makeToggle() })

    expect(labels()).toEqual(['도망', '해적✕', '주문', '봐', '소지품', '늙은 해적'])
    expect(bar().children[1]).toBe(button('해적 지우기'))
  })

  it('미연결이어도 누르면 지우고, 이어 누른 click으로는 지우지 않는다', () => {
    const word = picked()
    renderBar({ idle: false, picked: word, disabled: true })

    fireEvent.click(button('해적 지우기'), { detail: 2 })
    expect(word.onClear).not.toHaveBeenCalled()

    fireEvent.click(button('해적 지우기'), { detail: 1 })
    expect(word.onClear).toHaveBeenCalledTimes(1)
  })

  it('나타나면 밀어 둔 줄이 처음으로 돌아가 보인다', () => {
    const { update } = renderBar({ idle: false })
    fireEvent.scroll(bar(), { target: { scrollLeft: 120 } })

    update({ picked: picked() })

    expect(bar().scrollLeft).toBe(0)
  })
})

describe('SuggestionBar의 버튼', () => {
  it.each(FIXED)('%s은(는) 인자 없이 %s만 한 번 부른다', async (label, callback) => {
    const { props } = renderBar()

    await userEvent.click(button(label))

    expect(calledNames(props)).toEqual([callback])
    expect(props[callback]).toHaveBeenCalledTimes(1)
    expect(props[callback]).toHaveBeenCalledWith()
  })

  it('이름은 채울 글을 넘긴다', async () => {
    const { props } = renderBar()

    await userEvent.click(button('늙은 해적'))

    expect(calledNames(props)).toEqual(['onFill'])
    expect(props.onFill).toHaveBeenCalledWith('늙은 ', expect.any(Number))
  })

  it('소지품은 친 것과 같은 글을 넘긴다', async () => {
    const { props } = renderBar()

    await userEvent.click(button('소지품'))

    expect(calledNames(props)).toEqual(['onRun'])
    expect(props.onRun).toHaveBeenCalledTimes(1)
    expect(props.onRun).toHaveBeenCalledWith('소지품', true, expect.any(Number))
  })

  it('키보드로 누른 것을 포인터와 가른다', async () => {
    const { props } = renderBar()
    button('봐').focus()

    await userEvent.keyboard('{Enter}')

    expect(props.onRun).toHaveBeenCalledWith('봐', false, expect.any(Number))
  })

  it('감싼 폼을 제출하지 않게 모두 type="button"이다', () => {
    renderBar()

    for (const it of within(bar()).getAllByRole('button')) {
      expect(it).toHaveAttribute('type', 'button')
    }
  })

  // `연마`는 오라클에서 학습(study)의 다른 이름이다.
  it('수련 버튼에 연마라는 이름을 쓰지 않는다', () => {
    renderBar()

    expect(screen.queryByRole('button', { name: '연마' })).not.toBeInTheDocument()
  })
})

describe('SuggestionBar의 주문 버튼', () => {
  const renderCasts = (...items: readonly Suggestion[]) =>
    renderBar({ idle: false, suggestions: { items, hint: '도력 3' } })

  it('주문의 이름과 대상을 넘긴다', async () => {
    const { props } = renderCasts(castAt('해적', 'm1'), castAt('해적 2', 'm2'))

    await userEvent.click(button('해적 2에게 주문'))

    expect(calledNames(props)).toEqual(['onCast'])
    expect(props.onCast).toHaveBeenCalledTimes(1)
    expect(props.onCast).toHaveBeenCalledWith(
      '삭풍',
      { kind: 'creature', instanceId: 'm2' },
      expect.any(Number),
    )
  })

  it('같은 버튼을 빠르게 이어 누르면 누른 만큼 건다', () => {
    const { props } = renderCasts(castAt('해적', 'm1'))

    for (const detail of [1, 2, 3]) fireEvent.click(button('해적에게 주문'), { detail })

    expect(props.onCast).toHaveBeenCalledTimes(3)
  })

  it('Enter를 누르고 있어 거듭 나는 click은 막는다', () => {
    renderCasts(castAt('해적', 'm1'))
    const held = { key: 'Enter', repeat: true }

    // 기본 동작을 막으면 fireEvent가 false를 돌려준다.
    expect(fireEvent.keyDown(button('해적에게 주문'), held)).toBe(false)
    expect(fireEvent.keyDown(button('해적에게 주문'), { key: 'Enter' })).toBe(true)
  })

  it('이름을 두 번 누를 때 그 자리로 온 주문은 걸지 않는다', () => {
    const { props, update } = renderBar({ idle: false, suggestions: suggestions(PIRATE) })
    fireEvent.click(button('늙은 해적'), { detail: 1 })
    update({ suggestions: suggestions(castAt('해적', 'm1')) })

    for (const detail of [2, 3]) fireEvent.click(button('해적에게 주문'), { detail })

    expect(props.onCast).not.toHaveBeenCalled()
  })

  it('주문을 건 뒤 이름을 두 번 누를 때 그 자리로 온 같은 주문은 다시 걸지 않는다', () => {
    const { props, update } = renderCasts(castAt('해적', 'm1'))
    fireEvent.click(button('해적에게 주문'), { detail: 1 })
    update({ suggestions: suggestions(PIRATE) })
    fireEvent.click(button('늙은 해적'), { detail: 1 })
    update({ suggestions: suggestions(castAt('해적', 'm1')) })

    fireEvent.click(button('해적에게 주문'), { detail: 2 })

    expect(props.onCast).toHaveBeenCalledTimes(1)
  })

  it('이어 누르는 사이에 그 자리로 온 다른 대상에게는 걸지 않는다', () => {
    const { props, update } = renderCasts(castAt('해적', 'm1'), castAt('해적 2', 'm2'))
    fireEvent.click(button('해적에게 주문'), { detail: 1 })
    update({ suggestions: suggestions(castAt('해적', 'm2')) })

    fireEvent.click(button('해적에게 주문'), { detail: 2 })

    expect(props.onCast).toHaveBeenCalledTimes(1)
  })

  it('앞의 몬스터가 떠나 번호가 바뀌어도 같은 대상의 버튼은 초점을 잃지 않는다', () => {
    const { update } = renderCasts(castAt('해적', 'm1'), castAt('해적 2', 'm2'))
    button('해적 2에게 주문').focus()

    update({ suggestions: suggestions(castAt('해적', 'm2')) })

    expect(button('해적에게 주문')).toHaveFocus()
  })

  it('끊긴 동안에는 못 쓴다', async () => {
    const { props } = renderBar({ disabled: true, suggestions: suggestions(castAt('해적', 'm1')) })
    expect(button('해적에게 주문')).toBeDisabled()

    await userEvent.click(button('해적에게 주문'))

    expect(calledNames(props)).toEqual([])
  })

  it('글자는 주문 대상의 색이다', () => {
    renderCasts(castAt('해적', 'm1'))

    expect(button('해적에게 주문')).toHaveClass(styles.cast!)
  })
})

describe('SuggestionBar의 연타 중에 바뀐 대상', () => {
  const A = castAt('해적', 'm1')
  const B = castAt('늑대', 'm2')
  const PERSON: Suggestion = {
    kind: 'cast',
    label: '용사에게 주문',
    spell: '삭풍',
    target: { kind: 'player', characterId: 'c1' },
  }
  const FLAME_ON_B: Suggestion = {
    kind: 'cast',
    label: '늑대에게 주문',
    spell: '화염',
    target: { kind: 'creature', instanceId: 'm2' },
  }
  const ON_A = '해적에게 주문'
  const ON_B = '늑대에게 주문'
  const ON_PERSON = '용사에게 주문'

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: 0 })
    // jsdom의 event.timeStamp는 Date.now()다. 브라우저처럼 두 시각이 같은 시계를 따르게 한다.
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
  })

  afterEach(() => {
    vi.mocked(performance.now).mockRestore()
    vi.useRealTimers()
  })

  function renderLine(...items: readonly Suggestion[]) {
    let text = '삭풍 '
    const { props, update } = renderBar({ idle: false, text, suggestions: suggestions(...items) })
    const show = (...next: readonly Suggestion[]) =>
      update({ text, suggestions: suggestions(...next) })
    return {
      /** 글은 그대로 두고 줄을 이 버튼들로 바꾼다. */
      show,
      /** 글과 줄을 한 번에 바꾼다. */
      retype: (typed: string, ...next: readonly Suggestion[]) => {
        text = typed
        show(...next)
      },
      /** 주문이 나간 대상. */
      sent: () => vi.mocked(props.onCast).mock.calls.map(([, target]) => target),
    }
  }

  /** 이 시각에 버튼을 누른다. 휴대폰의 연속 탭은 탭마다 detail이 1이다. */
  const tapAt = (ms: number, name: string, detail = 1) => {
    vi.setSystemTime(ms)
    fireEvent.click(button(name), { detail })
  }
  const targetOf = (suggestion: Suggestion) =>
    suggestion.kind === 'cast' ? suggestion.target : null

  it('누르던 몬스터가 떠난 자리로 온 사람에게는 걸지 않는다', () => {
    const { show, sent } = renderLine(A, PERSON)
    tapAt(0, ON_A)
    show(PERSON)

    tapAt(200, ON_PERSON)

    expect(sent()).toEqual([targetOf(A)])
  })

  it('쉬지 않고 두드리면 줄이 바뀐 지 오래되어도 막고, 700ms를 쉬면 건다', () => {
    const { show, sent } = renderLine(A, B)
    tapAt(0, ON_A)
    vi.setSystemTime(100)
    show(B)

    for (const ms of [300, 600, 900]) tapAt(ms, ON_B)
    expect(sent()).toEqual([targetOf(A)])

    tapAt(1600, ON_B)
    expect(sent()).toEqual([targetOf(A), targetOf(B)])
  })

  it.each([
    [699, 1],
    [700, 2],
  ])('마지막 누름에서 %ims 뒤에 누르면 모두 %i번 나간다', (ms, count) => {
    const { show, sent } = renderLine(A, B)
    tapAt(0, ON_A)
    show(B)

    tapAt(ms, ON_B)

    expect(sent()).toHaveLength(count)
  })

  it('앞의 다른 몬스터가 떠나 줄이 당겨져도 누르던 대상은 거듭 건다', () => {
    const { show, sent } = renderLine(A, castAt('해적 2', 'm2'))
    tapAt(0, '해적 2에게 주문')
    show(castAt('해적', 'm2'))

    tapAt(200, ON_A)

    expect(sent()).toEqual([targetOf(B), targetOf(B)])
  })

  it('줄이 바뀌지 않았으면 다른 대상도 곧바로 건다', () => {
    const { sent } = renderLine(A, B)
    tapAt(0, ON_A)

    tapAt(100, ON_B)

    expect(sent()).toEqual([targetOf(A), targetOf(B)])
  })

  it('줄이 바뀐 뒤 누르던 대상에게 보내고 나도 막 온 대상에게는 걸지 않는다', () => {
    const { show, sent } = renderLine(A, B)
    tapAt(0, ON_A)
    show(A, PERSON, B)
    tapAt(100, ON_A)

    tapAt(200, ON_PERSON)

    expect(sent()).toEqual([targetOf(A), targetOf(A)])
  })

  it('연타 중이 아니어도 줄이 바뀐 직후의 첫 누름은 걸지 않는다', () => {
    const { show, sent } = renderLine(A, B)
    show(B)
    tapAt(0, ON_B)
    expect(sent()).toEqual([])
    vi.setSystemTime(5000)
    show(A)

    tapAt(5001, ON_A)

    expect(sent()).toEqual([])
  })

  it('키보드로 누른 것도 막는다', async () => {
    const { show, sent } = renderLine(A, B)
    button(ON_A).focus()
    await userEvent.keyboard('{Enter}')
    show(B)
    button(ON_B).focus()

    vi.setSystemTime(699)
    await userEvent.keyboard('{Enter}')
    expect(sent()).toEqual([targetOf(A)])

    vi.setSystemTime(699 + 700)
    await userEvent.keyboard('{Enter}')
    expect(sent()).toEqual([targetOf(A), targetOf(B)])
  })

  it.each([
    ['이어 누른 클릭', () => fireEvent.click(button(ON_B), { detail: 2 })],
    ['Enter 유지', () => fireEvent.keyDown(button(ON_B), { key: 'Enter', repeat: true })],
  ])('%s(으)로 막은 누름부터 다시 700ms를 센다', (_name, pressBlocked) => {
    const { show, sent } = renderLine(A, B)
    tapAt(0, ON_A)
    show(B)
    vi.setSystemTime(600)
    pressBlocked()

    tapAt(1299, ON_B)
    expect(sent()).toEqual([targetOf(A)])

    tapAt(1299 + 700, ON_B)
    expect(sent()).toEqual([targetOf(A), targetOf(B)])
  })

  it('이름표만 바뀐 것은 줄이 바뀐 것으로 세지 않는다', () => {
    const { show, sent } = renderLine(A, B)
    tapAt(0, ON_A)
    show(A, castAt('늑대 2', 'm2'))

    tapAt(100, '늑대 2에게 주문')

    expect(sent()).toEqual([targetOf(A), targetOf(B)])
  })

  it('차례만 바뀐 것도 줄이 바뀐 것이다', () => {
    const { show, sent } = renderLine(A, B)
    tapAt(0, ON_A)
    show(B, A)

    tapAt(100, ON_B)

    expect(sent()).toEqual([targetOf(A)])
  })

  it('대상이 같아도 주문이 바뀐 것은 줄이 바뀐 것이다', () => {
    const { show, sent } = renderLine(A)
    tapAt(0, ON_A)
    show({
      kind: 'cast',
      label: ON_A,
      spell: '화염',
      target: { kind: 'creature', instanceId: 'm1' },
    })

    tapAt(100, ON_A)
    expect(sent()).toHaveLength(1)

    tapAt(800, ON_A)
    expect(sent()).toHaveLength(2)
  })

  it('글과 줄이 한 번에 바뀌면 곧바로 건다', () => {
    const { retype, sent } = renderLine(A)
    tapAt(0, ON_A)
    retype('화염 ', FLAME_ON_B)

    tapAt(100, ON_B)

    expect(sent()).toEqual([targetOf(A), targetOf(FLAME_ON_B)])
  })

  it('주문은 그대로 두고 글만 바꿔도 곧바로 건다', () => {
    const { retype, sent } = renderLine(A)
    tapAt(0, ON_A)
    retype('삭풍 늑', B)

    tapAt(100, ON_B)

    expect(sent()).toEqual([targetOf(A), targetOf(B)])
  })

  it('글을 바꿔 하나를 보낸 뒤 글은 그대로이고 줄만 다시 바뀌면 다시 막는다', () => {
    const { show, retype, sent } = renderLine(A)
    tapAt(0, ON_A)
    retype('화염 ', FLAME_ON_B, PERSON)
    tapAt(100, ON_B)
    expect(sent()).toEqual([targetOf(A), targetOf(FLAME_ON_B)])
    show(PERSON)

    tapAt(200, ON_PERSON)

    expect(sent()).toHaveLength(2)
  })

  // 지금의 추천은 한 글에 한 주문의 버튼만 보여 App에서는 만들 수 없다.
  it('글이 그대로면 함께 있던 다른 주문의 버튼이 그 자리로 와도 막는다', () => {
    const { show, sent } = renderLine(A, FLAME_ON_B)
    tapAt(0, ON_A)
    show(FLAME_ON_B)

    tapAt(100, ON_B)

    expect(sent()).toEqual([targetOf(A)])
  })

  it('이름을 두 번 눌러 온 줄에서는 아직 보낸 주문이 없으므로 곧바로 건다', () => {
    const { retype, sent } = renderLine(PIRATE)
    tapAt(0, '늙은 해적')
    retype('삭풍 늙은 ', A)
    tapAt(100, ON_A, 2)
    expect(sent()).toEqual([])

    tapAt(400, ON_A)

    expect(sent()).toEqual([targetOf(A)])
  })
})

describe('SuggestionBar의 서랍을 여닫는 버튼', () => {
  it('도망 바로 뒤에 있고, 여닫음을 알린다', () => {
    const { update } = renderBar({ spellToggle: makeToggle() })
    expect(labels().slice(0, 3)).toEqual(['도망', '주문', '봐'])
    expect(button('주문')).toHaveAttribute('aria-expanded', 'false')

    update({ spellToggle: makeToggle({ open: true }) })

    expect(button('주문')).toHaveAttribute('aria-expanded', 'true')
  })

  it('누르면 인자 없이 알리고, 끊긴 동안에도 쓸 수 있다', async () => {
    const spellToggle = makeToggle()
    const { props } = renderBar({ spellToggle, disabled: true })

    await userEvent.click(button('주문'))

    expect(spellToggle.onPress).toHaveBeenCalledTimes(1)
    expect(spellToggle.onPress).toHaveBeenCalledWith()
    expect(calledNames(props)).toEqual([])
  })

  it('못 쓰는 버튼이면 눌러도 알리지 않는다', async () => {
    const spellToggle = makeToggle({ disabled: true })
    renderBar({ spellToggle })
    expect(button('주문')).toBeDisabled()

    await userEvent.click(button('주문'))

    expect(spellToggle.onPress).not.toHaveBeenCalled()
  })

  it('여닫아도 옮긴 스크롤을 둔다', () => {
    const { update } = renderBar({ spellToggle: makeToggle() })
    fireEvent.scroll(bar(), { target: { scrollLeft: 120 } })

    update({ spellToggle: makeToggle({ open: true }) })

    expect(button('주문')).toHaveAttribute('aria-expanded', 'true')
    expect(bar().scrollLeft).toBe(120)
  })
})

describe('SuggestionBar의 미연결', () => {
  it.each([...FIXED.map(([label]) => label), '봐', '소지품'])(
    '%s은(는) 못 쓰고 눌러도 부르지 않는다',
    async (label) => {
      const { props } = renderBar({ disabled: true })
      expect(button(label)).toBeDisabled()

      await userEvent.click(button(label))

      expect(calledNames(props)).toEqual([])
    },
  )

  it('이름은 채우기만 하므로 쓸 수 있다', async () => {
    const { props } = renderBar({ disabled: true })
    expect(button('늙은 해적')).toBeEnabled()

    await userEvent.click(button('늙은 해적'))

    expect(props.onFill).toHaveBeenCalledWith('늙은 ', expect.any(Number))
  })
})

describe('SuggestionBar의 모양', () => {
  it('동작, 이름, 말과 안내의 색을 가른다', () => {
    renderBar({ suggestions: { items: [LOOK, PIRATE, SAY], hint: '안내' } })

    expect(button('도망')).toHaveClass(styles.action!)
    expect(button('봐')).toHaveClass(styles.action!)
    expect(button('늙은 해적')).toHaveClass(styles.name!)
    expect(button('말')).toHaveClass(styles.chat!)
    expect(screen.getByText('안내')).toHaveClass(styles.hint!)
  })

  it('라이브 영역이 아니다', () => {
    renderBar({ suggestions: { items: [LOOK], hint: '안내' } })

    expect(bar().closest('[aria-live], [role="status"], [role="log"], [role="alert"]')).toBeNull()
    expect(
      bar().querySelector('[aria-live], [role="status"], [role="log"], [role="alert"]'),
    ).toBeNull()
  })
})

describe('SuggestionBar의 스크롤', () => {
  it.each<[string, Partial<SuggestionBarProps>]>([
    ['추천이 바뀌면', { suggestions: suggestions(LOOK) }],
    ['글만 바뀌면', { suggestions: suggestions(LOOK, INVENTORY, { ...PIRATE, text: '늙은 2 ' }) }],
    ['입력줄에 글이 생기면', { idle: false }],
  ])('%s 처음으로 돌아간다', (_name, next) => {
    const { update } = renderBar()
    fireEvent.scroll(bar(), { target: { scrollLeft: 120 } })

    update(next)

    expect(bar().scrollLeft).toBe(0)
  })

  it('내용이 같으면 다시 그려도 옮긴 자리에 있다', () => {
    const { update } = renderBar()
    fireEvent.scroll(bar(), { target: { scrollLeft: 120 } })

    update({ suggestions: suggestions({ ...LOOK }, { ...INVENTORY }, { ...PIRATE }) })

    expect(bar().scrollLeft).toBe(120)
  })
})
