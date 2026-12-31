import { fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { Suggestion } from '../commandLine/suggestions'
import { alignClocks } from '../test/alignedClock.testutil'
import { bar, button, enterAt, renderBar, scrollBar, tapAt } from '../test/suggestionBar.testutil'
import type { SuggestionBarProps } from './SuggestionBar'

const castAt = (name: string, instanceId: string): Suggestion => ({
  kind: 'cast',
  label: `${name}에게 주문`,
  spell: '삭풍',
  target: { kind: 'creature', instanceId },
})

const LOOK: Suggestion = { kind: 'run', label: '봐', text: '봐', chat: false }
const NAME: Suggestion = { kind: 'fill', label: '늙은 해적', text: '늙은 ' }
const A = castAt('해적', 'm1')
const B = castAt('늑대', 'm2')
const C = castAt('곰', 'm3')
const ON_A = '해적에게 주문'
const ON_B = '늑대에게 주문'
const ON_C = '곰에게 주문'

function renderLine(...items: readonly Suggestion[]) {
  const onCast = vi.fn<SuggestionBarProps['onCast']>(() => true)
  let shown = items
  const { update, updateAt } = renderBar({
    suggestions: { items, hint: null },
    text: '삭풍 ',
    idle: false,
    onCast,
  })
  return {
    /** 이 시각에 글은 그대로 두고 줄을 이 버튼들로 바꾼다. */
    showAt: (ms: number, ...next: readonly Suggestion[]) => {
      shown = next
      updateAt(ms, { suggestions: { items: next, hint: null } })
    },
    /** 이 시각에 글과 줄을 한 번에 바꾼다. */
    retypeAt: (ms: number, text: string, ...next: readonly Suggestion[]) => {
      shown = next
      updateAt(ms, { text, suggestions: { items: next, hint: null } })
    },
    /** 이 시각에 글과 버튼은 그대로 두고 안내만 바꾼다. */
    hintAt: (ms: number, hint: string) => updateAt(ms, { suggestions: { items: shown, hint } }),
    /** 이 시각에 고른 말을 보인다. text를 주면 글도 함께 바꾼다. */
    pickAt: (ms: number, text = '삭풍 ') =>
      updateAt(ms, { text, picked: { text: text.trim(), onClear: vi.fn() } }),
    setDisabled: (disabled: boolean) => update({ disabled }),
    /** 다음 주문 하나를 부르는 쪽이 연타로 보고 보내지 않는다. */
    refuseNext: () => onCast.mockReturnValueOnce(false),
    /** 주문이 나간 대상. */
    sent: () =>
      onCast.mock.calls
        .filter((_call, index) => onCast.mock.results[index]?.value === true)
        .map(([, target]) => target),
  }
}

const targetsOf = (...items: readonly Suggestion[]) =>
  items.map((item) => (item.kind === 'cast' ? item.target : null))

alignClocks(0)

describe('SuggestionBar의 막 온 대상', () => {
  const ARRIVALS: readonly [string, readonly Suggestion[], readonly Suggestion[]][] = [
    ['빈자리에 새로 온', [], [B]],
    ['첫 누름 전에 바뀐', [A], [B]],
    ['앞의 대상이 떠나 당겨진', [A, B], [B]],
    ['앞에 다른 추천이 끼어 밀린', [B], [LOOK, B]],
    ['다른 추천이 있던 자리에 온', [LOOK], [B]],
  ]

  it.each(ARRIVALS)('%s 대상에게는 온 때부터 699ms까지 걸지 않는다', (_name, before, after) => {
    const { showAt, sent } = renderLine(...before)
    showAt(5000, ...after)

    tapAt(5699, ON_B)

    expect(sent()).toEqual([])
  })

  it.each(ARRIVALS)('%s 대상에게도 700ms 뒤에는 건다', (_name, before, after) => {
    const { showAt, sent } = renderLine(...before)
    showAt(5000, ...after)

    tapAt(5700, ON_B)

    expect(sent()).toEqual(targetsOf(B))
  })

  it('키보드로 누른 것도 699ms까지 막고, 700ms를 쉬면 건다', async () => {
    const { showAt, sent } = renderLine(A)
    showAt(5000, B)

    await enterAt(5699, ON_B)
    expect(sent()).toEqual([])

    await enterAt(5699 + 700, ON_B)
    expect(sent()).toEqual(targetsOf(B))
  })

  it('쉬지 않고 두드리면 계속 막고, 700ms를 쉬고 누르면 건다', () => {
    const { showAt, sent } = renderLine()
    showAt(5000, B)

    for (const ms of [5100, 5600, 6100, 6799]) tapAt(ms, ON_B)
    expect(sent()).toEqual([])

    tapAt(6799 + 700, ON_B)
    expect(sent()).toEqual(targetsOf(B))
  })

  it('Enter 유지로 막은 것도 누름으로 세어 온 때를 미룬다', () => {
    const { showAt, sent } = renderLine()
    showAt(5000, B)
    vi.setSystemTime(5600)
    fireEvent.keyDown(button(ON_B), { key: 'Enter', repeat: true })

    tapAt(6299, ON_B)

    expect(sent()).toEqual([])
  })

  it('이어 누른 click으로 막은 것도 누름으로 세어 온 때를 미룬다', () => {
    const { showAt, sent } = renderLine(NAME)
    tapAt(4900, '늙은 해적')
    showAt(5000, B)
    tapAt(5600, ON_B, 2)

    tapAt(6299, ON_B)

    expect(sent()).toEqual([])
  })

  it('그리기 전에 일어난 누름도 막고, 온 때를 앞당기지 않는다', () => {
    const { showAt, sent } = renderLine(A)
    showAt(5000, B)

    tapAt(4900, ON_B)
    tapAt(5699, ON_B)

    expect(sent()).toEqual([])
  })

  it('다른 대상에게 막 걸었어도 막 온 대상에게는 걸지 않는다', () => {
    const { showAt, sent } = renderLine(A)
    showAt(5000, A, B)
    tapAt(5100, ON_A)

    tapAt(5200, ON_B)

    expect(sent()).toEqual(targetsOf(A))
  })

  it('마지막으로 건 대상도 떠났다가 돌아오면 막 온 것이다', () => {
    const { showAt, sent } = renderLine(A)
    tapAt(1000, ON_A)
    showAt(5000, B)
    showAt(9000, A)

    tapAt(9050, ON_A)
    expect(sent()).toEqual(targetsOf(A))

    tapAt(9750, ON_A)
    expect(sent()).toEqual(targetsOf(A, A))
  })

  // 막 온 것이 아니어도 앞서 건 뒤의 연타는 막는다.
  it('건 대상이 떠난 직후의 연타는 자리를 지킨 다른 대상에게도 걸지 않는다', () => {
    const { showAt, sent } = renderLine(A, B)
    tapAt(5000, ON_B)
    showAt(5050, A)

    tapAt(5100, ON_A)

    expect(sent()).toEqual(targetsOf(B))
  })

  it('못 쓰는 동안 온 대상은 다시 쓸 수 있게 된 때가 아니라 온 때로 가른다', () => {
    const { showAt, setDisabled, sent } = renderLine(A)
    setDisabled(true)
    showAt(5000, B)
    vi.setSystemTime(5690)
    setDisabled(false)

    tapAt(5699, ON_B)
    expect(sent()).toEqual([])

    setDisabled(true)
    showAt(8000, C)
    vi.setSystemTime(8690)
    setDisabled(false)

    tapAt(8700, ON_C)
    expect(sent()).toEqual(targetsOf(C))
  })
})

describe('SuggestionBar에서 화면의 자리만 바뀐 대상', () => {
  it('앞의 대상이 바뀌면 차례가 그대로인 뒤의 대상도 699ms까지 막는다', () => {
    const { showAt, sent } = renderLine(A, B)
    showAt(5000, C, B)

    tapAt(5699, ON_B)
    expect(sent()).toEqual([])

    tapAt(5699 + 700, ON_B)
    expect(sent()).toEqual(targetsOf(B))
  })

  it.each<[string, () => void]>([
    ['스크롤 이벤트가 온 뒤', () => scrollBar(120)],
    // 이벤트는 다음 프레임에 온다.
    ['스크롤 이벤트가 오기 전', () => void (bar().scrollLeft = 120)],
    // 줄이 짧아져 넘치지 않게 되면 브라우저가 effect보다 먼저 0으로 맞춘다.
    [
      '브라우저가 먼저 되돌린 뒤',
      () => {
        scrollBar(120)
        bar().scrollLeft = 0
      },
    ],
  ])('%s: 밀어 둔 줄이 처음으로 돌아가면 차례가 그대로인 대상도 막는다', (_name, scroll) => {
    const { showAt, sent } = renderLine(A, B, C)
    scroll()
    showAt(5000, A, B)

    tapAt(5699, ON_A)
    tapAt(5699, ON_B)

    expect(sent()).toEqual([])
  })

  it('안내만 바뀌어 처음으로 돌아가도 막는다', () => {
    const { hintAt, sent } = renderLine(A, B)
    scrollBar(120)
    hintAt(5000, '도력 3')

    tapAt(5699, ON_A)

    expect(sent()).toEqual([])
  })

  it('글은 그대로인데 고른 말이 나타나면 뒤로 밀린 대상을 699ms까지 막는다', () => {
    const { pickAt, sent } = renderLine(A)
    pickAt(5000)

    tapAt(5699, ON_A)
    expect(sent()).toEqual([])

    tapAt(5699 + 700, ON_A)
    expect(sent()).toEqual(targetsOf(A))
  })

  it('처음으로 돌아간 줄은 다시 밀지 않았으면 다음에 바뀔 때 앞의 대상을 바로 건다', () => {
    const { showAt, sent } = renderLine(A, B, C)
    scrollBar(120)
    showAt(5000, A, B)
    showAt(9000, A, C)

    tapAt(9001, ON_A)

    expect(sent()).toEqual(targetsOf(A))
  })

  it.each<[string, number, readonly Suggestion[]]>([
    ['앞의 대상이 바뀌어도', 0, [C, B]],
    ['처음으로 돌아가도', 120, [A, B, C]],
  ])('마지막으로 건 대상은 %s 바로 건다', (_name, scrollLeft, after) => {
    const { showAt, sent } = renderLine(A, B)
    tapAt(1000, ON_B)
    scrollBar(scrollLeft)
    showAt(5000, ...after)

    tapAt(5001, ON_B)

    expect(sent()).toEqual(targetsOf(B, B))
  })
})

describe('SuggestionBar에서 부르는 쪽이 보내지 않은 주문', () => {
  it('그 대상이 자리를 옮기면 막 온 대상으로 막는다', () => {
    const { refuseNext, showAt, sent } = renderLine(A, B)
    refuseNext()
    tapAt(5000, ON_B)
    showAt(5100, B)

    // 앞의 누름에서 700ms가 지나 연타로는 막히지 않는다.
    tapAt(5750, ON_B)
    expect(sent()).toEqual([])

    tapAt(5750 + 700, ON_B)
    expect(sent()).toEqual(targetsOf(B))
  })

  it('앞서 실제로 건 대상은 자리를 옮겨도 여전히 바로 건다', () => {
    const { refuseNext, showAt, sent } = renderLine(A, B)
    tapAt(1000, ON_B)
    refuseNext()
    tapAt(5000, ON_A)
    showAt(5800, LOOK, A, B)

    tapAt(5801, ON_B)

    expect(sent()).toEqual(targetsOf(B, B))
  })

  it('누른 시각으로는 세어, 이어서 두드리는 동안 다른 대상에게 넘어가지 않는다', () => {
    const { refuseNext, showAt, sent } = renderLine(A, B)
    tapAt(5000, ON_B)
    // A는 자리를 지켜 막 온 대상이 아니다.
    showAt(5050, A)
    refuseNext()
    tapAt(5750, ON_A)

    tapAt(6449, ON_A)
    expect(sent()).toEqual(targetsOf(B))

    tapAt(6449 + 700, ON_A)
    expect(sent()).toEqual(targetsOf(B, A))
  })
})

describe('SuggestionBar의 바로 걸리는 대상', () => {
  it('처음 그린 줄은 바로 건다', () => {
    const { sent } = renderLine(A, B)

    tapAt(0, ON_B)

    expect(sent()).toEqual(targetsOf(B))
  })

  it.each([0, 120])('글을 바꿔 새로 나온 버튼은 %ipx 밀어 둔 줄이어도 바로 건다', (scrollLeft) => {
    const { retypeAt, sent } = renderLine(A)
    scrollBar(scrollLeft)
    retypeAt(5000, '삭풍 늑', B)

    tapAt(5001, ON_B)

    expect(sent()).toEqual(targetsOf(B))
  })

  it('글과 함께 고른 말이 나타나도 바로 건다', () => {
    const { pickAt, sent } = renderLine(A)
    pickAt(5000, '삭풍 해')

    tapAt(5001, ON_A)

    expect(sent()).toEqual(targetsOf(A))
  })

  it('막 온 대상도 글을 바꾸면 바로 건다', () => {
    const { showAt, retypeAt, sent } = renderLine(A)
    showAt(5000, B)
    retypeAt(5100, '삭풍 늑', B)

    tapAt(5101, ON_B)

    expect(sent()).toEqual(targetsOf(B))
  })

  it('다른 대상이 드나들어도 자리를 지킨 대상은 바로 건다', () => {
    const { showAt, sent } = renderLine(A, B)
    showAt(5000, A, C)

    tapAt(5001, ON_A)

    expect(sent()).toEqual(targetsOf(A))
  })

  it('방 정보가 거듭 와도 자리를 지킨 대상의 온 때는 그대로다', () => {
    const { showAt, sent } = renderLine()
    showAt(5000, B)
    showAt(5400, castAt('늑대', 'm2'))
    showAt(5600, castAt('늑대', 'm2'), C)

    tapAt(5700, ON_B)

    expect(sent()).toEqual(targetsOf(B))
  })

  it('이름의 번호만 바뀐 대상은 바로 건다', () => {
    const { showAt, sent } = renderLine(castAt('늑대 2', 'm2'))
    showAt(5000, B)

    tapAt(5001, ON_B)

    expect(sent()).toEqual(targetsOf(B))
  })

  it.each<[string, readonly Suggestion[]]>([
    ['당겨져도', [B]],
    ['밀려도', [LOOK, A, B]],
  ])('마지막으로 건 대상은 자리가 %s 바로 건다', (_name, after) => {
    const { showAt, sent } = renderLine(A, B)
    tapAt(1000, ON_B)
    showAt(5000, ...after)

    tapAt(5001, ON_B)

    expect(sent()).toEqual(targetsOf(B, B))
  })

  it('자리를 옮긴 대상에게 건 뒤 다른 대상에게 걸었다가 돌아와도 바로 건다', () => {
    const { showAt, sent } = renderLine(A, B, C)
    tapAt(1000, ON_B)
    showAt(5000, B, C)
    tapAt(5100, ON_B)
    tapAt(5750, ON_C)

    tapAt(5790, ON_B)

    expect(sent()).toEqual(targetsOf(B, B, C, B))
  })

  it('온 지 700ms가 지난 대상은 막힌 누름이 있어도 다시 막 온 것이 되지 않는다', () => {
    const { showAt, sent } = renderLine(NAME)
    showAt(5000, NAME, B)
    tapAt(6000, '늙은 해적')
    tapAt(6100, ON_B, 2)
    expect(sent()).toEqual([])

    tapAt(6200, ON_B)

    expect(sent()).toEqual(targetsOf(B))
  })
})

describe('저절로 돌아온 SuggestionBar', () => {
  const RUN = (label: string, chat = false): Suggestion => ({
    kind: 'run',
    label,
    text: label,
    chat,
  })

  /** 5000에 돌아온 줄을 그린다. 어느 버튼이든 나가면 sent가 불린다. */
  function renderReturned(arriving = true) {
    const sent = vi.fn()
    const flee = vi.fn()
    vi.setSystemTime(5000)
    renderBar({
      arriving,
      suggestions: {
        items: [NAME, RUN('버려'), RUN('말', true), RUN('잡담', true), B],
        hint: null,
      },
      picked: { text: '물약', onClear: sent },
      onFill: sent,
      onRun: sent,
      onCast: () => {
        sent()
        return true
      },
      onHide: sent,
      onTrain: sent,
      onUpDmg: sent,
      onFlee: flee,
    })
    return { sent, flee }
  }

  const GUARDED = ['물약 지우기', '버려', '말', '잡담', ON_B, '숨어', '수련', '잠력격발']

  it.each(GUARDED)('%s에 떨어진 손가락은 700ms 동안 막고, 막은 누름부터 다시 잰다', (name) => {
    const { sent } = renderReturned()
    tapAt(5699, name)
    tapAt(6398, name)
    expect(sent).not.toHaveBeenCalled()
    tapAt(7098, name)
    expect(sent).toHaveBeenCalledTimes(1)
  })

  it('이름과 도망은 막지 않는다', () => {
    const { sent, flee } = renderReturned()
    tapAt(5001, NAME.label)
    tapAt(5002, '도망')
    expect(sent).toHaveBeenCalledTimes(1)
    expect(flee).toHaveBeenCalledTimes(1)
  })

  it.each(GUARDED)('사람이 연 줄의 %s은 바로 눌린다', (name) => {
    const { sent } = renderReturned(false)
    tapAt(5001, name)
    expect(sent).toHaveBeenCalledTimes(1)
  })
})
