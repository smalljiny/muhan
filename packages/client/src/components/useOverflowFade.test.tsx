import { act, fireEvent, render, screen } from '@testing-library/react'
import { Profiler } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Suggestion } from '../commandLine/suggestions'
import { makeEmptyRoom, makeRoom } from '../test/roomFixtures.testutil'
import { ExitRow, type ExitRowProps } from './ExitRow'
import { SuggestionBar, type SpellToggle, type SuggestionBarProps } from './SuggestionBar'

// 넘친 쪽의 판정. jsdom에는 레이아웃과 ResizeObserver, document.fonts가 없어 셋을 흉내 낸다.

const layout = { scrollWidth: 0, clientWidth: 0, scrollLeft: 0 }
const observers = new Set<FakeResizeObserver>()

class FakeResizeObserver {
  private readonly targets = new Set<Element>()
  constructor(private readonly callback: () => void) {
    observers.add(this)
  }
  observe(target: Element): void {
    this.targets.add(target)
  }
  unobserve(target: Element): void {
    this.targets.delete(target)
  }
  disconnect(): void {
    this.targets.clear()
  }
  isWatching(target: Element): boolean {
    return this.targets.has(target)
  }
  notify(): void {
    this.callback()
  }
}

const watchersOf = (target: Element) => [...observers].filter((it) => it.isWatching(target))

function resizeTo(target: Element, clientWidth: number): void {
  layout.clientWidth = clientWidth
  // 브라우저처럼 끝을 넘은 자리는 끝으로 맞춘다.
  layout.scrollLeft = Math.min(layout.scrollLeft, layout.scrollWidth - clientWidth)
  act(() => watchersOf(target).forEach((it) => it.notify()))
}

function scrollTo(target: Element, scrollLeft: number): void {
  layout.scrollLeft = scrollLeft
  fireEvent.scroll(target)
}

/** 글꼴을 읽는 중인 문서로 바꾸고, 다 읽게 하는 함수를 돌려준다. */
function stubLoadingFonts(): () => Promise<void> {
  let finish = () => {}
  const ready = new Promise<void>((resolve) => {
    finish = resolve
  })
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } })
  return () =>
    act(async () => {
      finish()
      await ready
    })
}

beforeEach(() => {
  Object.assign(layout, { scrollWidth: 300, clientWidth: 100, scrollLeft: 0 })
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(() => layout.scrollWidth)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => layout.clientWidth)
  vi.spyOn(Element.prototype, 'scrollLeft', 'get').mockImplementation(() => layout.scrollLeft)
  vi.spyOn(Element.prototype, 'scrollLeft', 'set').mockImplementation((value) => {
    layout.scrollLeft = value
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'fonts')
  observers.clear()
})

const LOOK: Suggestion = { kind: 'run', label: '봐', text: '봐', chat: false }
const INVENTORY: Suggestion = { kind: 'run', label: '소지품', text: '소지품', chat: false }
const SPELLS: SpellToggle = { open: false, disabled: false, onPress: vi.fn() }

const BAR: SuggestionBarProps = {
  suggestions: { items: [LOOK], hint: null },
  text: '',
  idle: true,
  spellToggle: null,
  canTrain: true,
  canUpDmg: true,
  onFill: vi.fn(),
  onRun: vi.fn(),
  onCast: vi.fn(),
  onFlee: vi.fn(),
  onHide: vi.fn(),
  onTrain: vi.fn(),
  onUpDmg: vi.fn(),
}

function renderBar() {
  const { rerender } = render(<SuggestionBar {...BAR} />)
  return {
    bar: screen.getByRole('group', { name: '이어 쓸 말' }),
    update: (next: Partial<SuggestionBarProps>) => rerender(<SuggestionBar {...BAR} {...next} />),
  }
}

const EXITS: ExitRowProps = {
  room: makeRoom(),
  onMove: vi.fn(),
  disabled: false,
  menu: null,
  covered: false,
  inert: false,
}

function renderExits(room: ExitRowProps['room']) {
  const { rerender } = render(<ExitRow {...EXITS} room={room} />)
  return (next: ExitRowProps['room']) => rerender(<ExitRow {...EXITS} room={next} />)
}

const exitList = () => screen.getByRole('list', { name: '출구' })

describe('넘친 쪽', () => {
  // 내용 300px, 칸 100px이라 끝의 자리는 200px이다.
  it.each([
    ['처음', 0, 'end'],
    ['앞쪽 1px', 1, 'end'],
    ['앞쪽 1px 초과', 1.5, 'both'],
    ['가운데', 100, 'both'],
    ['뒤쪽 1px 초과', 198.5, 'both'],
    ['뒤쪽 1px', 199, 'start'],
    ['끝', 200, 'start'],
  ])('%s(%dpx)이면 %s이다', (_name, scrollLeft, expected) => {
    const { bar } = renderBar()

    scrollTo(bar, scrollLeft)

    expect(bar).toHaveAttribute('data-fade', expected)
  })

  it('1px보다 많이 넘치면 끝이 가려진 것이다', () => {
    layout.scrollWidth = 102

    expect(renderBar().bar).toHaveAttribute('data-fade', 'end')
  })

  it.each([100, 101])('내용이 %dpx이면 칸 100px에서 넘치지 않은 것이다', (scrollWidth) => {
    const { bar } = renderBar()
    expect(bar).toHaveAttribute('data-fade', 'end')

    layout.scrollWidth = scrollWidth
    fireEvent.scroll(bar)

    expect(bar).not.toHaveAttribute('data-fade')
  })
})

describe('판정하는 때', () => {
  it('처음 그릴 때', () => {
    renderExits(makeRoom())

    expect(exitList()).toHaveAttribute('data-fade', 'end')
  })

  it('추천이 바뀌면 스크롤을 처음으로 되돌린 뒤의 자리로 정한다', () => {
    const { bar, update } = renderBar()
    scrollTo(bar, 100)
    expect(bar).toHaveAttribute('data-fade', 'both')

    update({ suggestions: { items: [LOOK, INVENTORY], hint: null } })

    expect(bar).toHaveAttribute('data-fade', 'end')
  })

  it('`주문` 버튼만 생기거나 사라져도 다시 정하고, 스크롤은 그대로 둔다', () => {
    layout.scrollWidth = 200
    const { bar, update } = renderBar()
    scrollTo(bar, 100)
    expect(bar).toHaveAttribute('data-fade', 'start')

    layout.scrollWidth = 250
    update({ spellToggle: SPELLS })
    expect(bar).toHaveAttribute('data-fade', 'both')

    layout.scrollWidth = 200
    update({ spellToggle: null })
    expect(bar).toHaveAttribute('data-fade', 'start')
    expect(layout.scrollLeft).toBe(100)
  })

  it.each(['canTrain', 'canUpDmg'] as const)(
    '%s만 바뀌어도 다시 정하고, 스크롤은 그대로 둔다',
    (shown) => {
      layout.scrollWidth = 250
      const { bar, update } = renderBar()
      scrollTo(bar, 100)
      expect(bar).toHaveAttribute('data-fade', 'both')

      layout.scrollWidth = 200
      update({ [shown]: false })
      expect(bar).toHaveAttribute('data-fade', 'start')

      layout.scrollWidth = 250
      update({ [shown]: true })
      expect(bar).toHaveAttribute('data-fade', 'both')
      expect(layout.scrollLeft).toBe(100)
    },
  )

  it('채우는 버튼의 표시만 켜고 꺼도 다시 정하고, 스크롤은 그대로 둔다', () => {
    const suggestions = {
      items: [{ kind: 'fill', label: '들쥐', text: '들쥐 ' } as const],
      hint: null,
    }
    layout.scrollWidth = 200
    const { bar, update } = renderBar()
    update({ suggestions })
    scrollTo(bar, 100)
    expect(bar).toHaveAttribute('data-fade', 'start')

    // ResizeObserver에는 알리지 않는다.
    layout.scrollWidth = 250
    update({ suggestions, marksNext: true })
    expect(bar).toHaveAttribute('data-fade', 'both')

    layout.scrollWidth = 200
    update({ suggestions, marksNext: false })
    expect(bar).toHaveAttribute('data-fade', 'start')
    expect(layout.scrollLeft).toBe(100)
  })

  it('`더 보기`만 나타나거나 사라져도 다시 정하고, 스크롤은 그대로 둔다', () => {
    layout.scrollWidth = 200
    const { bar, update } = renderBar()
    scrollTo(bar, 100)
    expect(bar).toHaveAttribute('data-fade', 'start')

    layout.scrollWidth = 250
    update({ onMore: vi.fn() })
    expect(bar).toHaveAttribute('data-fade', 'both')

    layout.scrollWidth = 200
    update({ onMore: null })
    expect(bar).toHaveAttribute('data-fade', 'start')
    expect(layout.scrollLeft).toBe(100)
  })

  it('출구가 바뀔 때', () => {
    const moveTo = renderExits(makeRoom())
    expect(exitList()).toHaveAttribute('data-fade', 'end')

    layout.scrollWidth = 100
    moveTo(makeRoom({ exits: ['남'] }))

    expect(exitList()).not.toHaveAttribute('data-fade')
  })

  it('칸의 폭이 바뀔 때', () => {
    const { bar } = renderBar()

    resizeTo(bar, 300)
    expect(bar).not.toHaveAttribute('data-fade')

    resizeTo(bar, 200)
    expect(bar).toHaveAttribute('data-fade', 'end')
  })

  it('칸의 폭은 그대로인 채 안의 버튼만 넓어지거나 좁아질 때', () => {
    layout.scrollWidth = 100
    const { bar } = renderBar()
    const last = screen.getByRole('button', { name: '봐' })
    const resizeButton = (scrollWidth: number) => {
      layout.scrollWidth = scrollWidth
      act(() => watchersOf(last).forEach((it) => it.notify()))
    }
    expect(bar).not.toHaveAttribute('data-fade')

    resizeButton(130)
    expect(bar).toHaveAttribute('data-fade', 'end')

    resizeButton(100)
    expect(bar).not.toHaveAttribute('data-fade')
  })

  it('글꼴을 다 읽은 때', async () => {
    const finishFonts = stubLoadingFonts()
    layout.scrollWidth = 100
    const { bar } = renderBar()
    expect(bar).not.toHaveAttribute('data-fade')

    layout.scrollWidth = 300
    await finishFonts()

    expect(bar).toHaveAttribute('data-fade', 'end')
  })
})

describe('칸이 생기고 사라질 때', () => {
  it('출구가 없던 방에서 있는 방으로 옮겨 새로 생긴 줄도 판정한다', () => {
    const moveTo = renderExits(makeEmptyRoom({ exits: [] }))
    expect(screen.queryByRole('list', { name: '출구' })).not.toBeInTheDocument()

    moveTo(makeRoom())
    const row = exitList()
    expect(row).toHaveAttribute('data-fade', 'end')

    scrollTo(row, 200)
    expect(row).toHaveAttribute('data-fade', 'start')
    resizeTo(row, 300)
    expect(row).not.toHaveAttribute('data-fade')
  })

  it('사라진 줄에는 더 쓰지 않는다', async () => {
    const finishFonts = stubLoadingFonts()
    layout.scrollWidth = 100
    const moveTo = renderExits(makeRoom())
    const row = exitList()
    expect(watchersOf(row)).toHaveLength(1)

    moveTo(makeEmptyRoom({ exits: [] }))
    layout.scrollWidth = 300
    fireEvent.scroll(row)
    await finishFonts()

    expect(watchersOf(row)).toHaveLength(0)
    expect(row).not.toHaveAttribute('data-fade')
  })

  it('내용이 여러 번 바뀌어도 듣는 것은 하나다', () => {
    const { bar, update } = renderBar()

    update({ suggestions: { items: [INVENTORY], hint: null } })
    update({ suggestions: { items: [LOOK, INVENTORY], hint: null } })

    expect(watchersOf(bar)).toHaveLength(1)
  })
})

describe('버튼에 초점이 갈 때', () => {
  const scrollIntoView = vi.fn()

  beforeEach(() => {
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    })
  })

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    scrollIntoView.mockClear()
  })

  // jsdom은 무엇으로 초점을 옮겼는지 모르므로 :focus-visible의 답을 정해 준다.
  const focusLook = (visible: boolean) => {
    renderBar()
    const look = screen.getByRole('button', { name: '봐' })
    vi.spyOn(look, 'matches').mockImplementation(
      (selector) => selector === ':focus-visible' && visible,
    )
    act(() => look.focus())
    return look
  }

  it('키보드로 옮겼으면 그 버튼을 흐린 자리 밖으로 민다', () => {
    const look = focusLook(true)

    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', inline: 'nearest' })
    expect(scrollIntoView.mock.contexts).toEqual([look])
  })

  it('넘치지 않은 줄의 버튼은 밀지 않는다', () => {
    layout.scrollWidth = 100

    focusLook(true)

    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('넘치던 줄이 넓어졌으면 표시를 고치기 전이어도 밀지 않는다', () => {
    const { bar } = renderBar()
    const look = screen.getByRole('button', { name: '봐' })
    vi.spyOn(look, 'matches').mockReturnValue(true)
    layout.clientWidth = 300
    expect(bar).toHaveAttribute('data-fade', 'end')

    act(() => look.focus())

    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it.each([
    ['넘친', 300],
    ['넘치지 않은', 100],
  ])('%s 줄 자체에 초점이 가면 밀지 않는다', (_name, scrollWidth) => {
    layout.scrollWidth = scrollWidth
    const { bar } = renderBar()
    vi.spyOn(bar, 'matches').mockReturnValue(true)

    fireEvent.focusIn(bar)

    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('마우스나 손가락으로 눌렀으면 누르는 버튼을 움직이지 않는다', () => {
    focusLook(false)

    expect(scrollIntoView).not.toHaveBeenCalled()
  })
})

it('스크롤해도 React가 다시 그리지 않는다', () => {
  const onRender = vi.fn()
  render(
    <Profiler id="bar" onRender={onRender}>
      <SuggestionBar {...BAR} />
    </Profiler>,
  )
  const bar = screen.getByRole('group', { name: '이어 쓸 말' })
  onRender.mockClear()

  scrollTo(bar, 100)
  scrollTo(bar, 200)

  expect(bar).toHaveAttribute('data-fade', 'start')
  expect(onRender).not.toHaveBeenCalled()
})

it('ResizeObserver가 없는 환경에서도 판정한다', () => {
  vi.stubGlobal('ResizeObserver', undefined)

  expect(renderBar().bar).toHaveAttribute('data-fade', 'end')
})
