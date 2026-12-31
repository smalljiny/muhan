import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { FightButton } from '../commandLine/fightButtons'
import type { Suggestion } from '../commandLine/suggestions'
import { alignClocks } from '../test/alignedClock.testutil'
import { bar, button, enterAt, renderBar, scrollBar, tapAt } from '../test/suggestionBar.testutil'
import type { SuggestionBarProps } from './SuggestionBar'

// `더 보기`의 자리와 누름. 언제 있고 무엇을 여는지는 App.suggestionCues.test.tsx가, 흐림은 useOverflowFade.test.tsx가
// 본다. 휴대폰의 연속 탭은 탭마다 detail이 1이다.

const MORE = '더 보기'
const LOOK: Suggestion = { kind: 'run', label: '봐', text: '봐', chat: false }
const RAT: Suggestion = { kind: 'fill', label: '들쥐', text: '들쥐 ' }
const ATTACK: FightButton = { kind: 'attack', label: '해적 공격', instanceId: 'm1' }

/** 누른 자리, 같은 자리로 보는 끝과 그 밖. */
const [SPOT, NEAR, FAR] = [
  { x: 100, y: 0 },
  { x: 100, y: 23 },
  { x: 124, y: 0 },
]

/** 이름과 `더 보기`가 있는 빈 입력줄. sent는 눌러서 나간 고정 버튼의 이름이다. */
function renderMore(first: Partial<SuggestionBarProps> = {}) {
  const sent: string[] = []
  const send = (name: string) => () => void sent.push(name)
  const onMore = vi.fn<(at: number) => void>()
  const { updateAt } = renderBar({
    suggestions: { items: [LOOK, RAT], hint: null },
    onHide: send('숨어'),
    onTrain: send('수련'),
    onUpDmg: send('잠력격발'),
    onMore,
    ...first,
  })
  return { onMore, sent, updateAt }
}

const queryMore = () => screen.queryByRole('button', { name: MORE })
const labels = () => screen.getAllByRole('button').map(({ textContent }) => textContent)

alignClocks(0)

describe('SuggestionBar의 `더 보기`', () => {
  it('이름 뒤이고 숨어 앞에 있으며, `›`는 접근 이름에 들지 않는다', () => {
    renderMore()

    expect(labels()).toEqual(['도망', '봐', '들쥐', '더 보기›', '숨어', '수련', '잠력격발'])
    expect(button(MORE).lastElementChild).toHaveAttribute('aria-hidden', 'true')
  })

  it.each<[string, Partial<SuggestionBarProps>]>([
    ['주지 않으면', {}],
    ['null이면', { onMore: null }],
  ])('%s 없다', (_name, props) => {
    renderBar({ suggestions: { items: [RAT], hint: null }, ...props })
    expect(queryMore()).toBeNull()
  })

  it('명령을 보내지 않으므로 미연결이어도 누른다', () => {
    const { onMore } = renderMore({ disabled: true })
    expect(button('숨어')).toBeDisabled()

    tapAt(5000, MORE)

    expect(onMore).toHaveBeenCalledOnce()
  })

  it('화면이 밀려 늦게 처리해도 누른 때를 넘긴다', () => {
    const { onMore } = renderMore()
    vi.setSystemTime(5000)
    const press = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })
    vi.setSystemTime(9000)

    fireEvent(button(MORE), press)

    expect(onMore).toHaveBeenCalledExactlyOnceWith(5000)
  })

  it.each([2, 3])('이어 누른 click(detail %i)은 버린다', (detail) => {
    const { onMore } = renderMore()
    tapAt(5000, MORE, detail)
    expect(onMore).not.toHaveBeenCalled()
  })

  it('누르고 있는 Enter가 거듭 내는 click을 막는다', () => {
    renderMore()
    expect(fireEvent.keyDown(button(MORE), { key: 'Enter' })).toBe(true)
    expect(fireEvent.keyDown(button(MORE), { key: 'Enter', repeat: true })).toBe(false)
  })

  it('막 나타난 때에도 바로 눌린다', () => {
    const onMore = vi.fn()
    const { updateAt } = renderMore({ onMore: null })
    updateAt(5000, { onMore })
    tapAt(5001, MORE)
    expect(onMore).toHaveBeenCalledOnce()
  })
})

describe('SuggestionBar의 `더 보기`를 막는 때', () => {
  const fight = { buttons: [ATTACK], onPress: vi.fn() }

  it('싸움 버튼을 누른 자리로 왔으면 700ms를 쉰 뒤에 눌린다', () => {
    const { onMore } = renderMore({ fight })
    tapAt(5000, '해적 공격', 1, SPOT)

    tapAt(5699, MORE, 1, NEAR)
    // 막은 누름부터 다시 잰다.
    tapAt(5699 + 699, MORE, 1, NEAR)
    expect(onMore).not.toHaveBeenCalled()

    tapAt(5699 + 699 + 700, MORE, 1, NEAR)
    expect(onMore).toHaveBeenCalledOnce()
  })

  it('이어 누른 click도 막은 누름으로 센다', () => {
    const { onMore } = renderMore({ fight })
    tapAt(5000, '해적 공격', 1, SPOT)

    tapAt(5600, MORE, 2, SPOT)
    tapAt(5600 + 699, MORE, 1, SPOT)
    expect(onMore).not.toHaveBeenCalled()
  })

  it('싸움 버튼에서 떨어진 자리는 막지 않는다', () => {
    const { onMore } = renderMore({ fight })
    tapAt(5000, '해적 공격', 1, SPOT)
    tapAt(5100, MORE, 1, FAR)
    expect(onMore).toHaveBeenCalledOnce()
  })

  it('줄이 저절로 돌아온 뒤 700ms를 쉬어야 눌린다', () => {
    const { onMore, updateAt } = renderMore()
    updateAt(5000, { arriving: true })

    tapAt(5699, MORE)
    expect(onMore).not.toHaveBeenCalled()

    tapAt(5699 + 700, MORE)
    expect(onMore).toHaveBeenCalledOnce()
  })

  it('부르는 쪽이 막는 때에는 눌리지 않는다', () => {
    const blocksPress = vi.fn(() => true)
    const { onMore, updateAt } = renderMore({ blocksPress })
    tapAt(5000, MORE)
    expect(blocksPress).toHaveBeenCalledExactlyOnceWith(5000)
    expect(onMore).not.toHaveBeenCalled()

    updateAt(5001, { blocksPress: () => false })
    tapAt(5002, MORE)
    expect(onMore).toHaveBeenCalledOnce()
  })

  it('키보드로 누른 것은 막지 않는다', async () => {
    const { onMore, updateAt } = renderMore({ fight, blocksPress: () => true })
    tapAt(5000, '해적 공격', 1, { x: 0, y: 0 })
    updateAt(5050, { arriving: true })

    await enterAt(5100, MORE)

    expect(onMore).toHaveBeenCalledOnce()
  })
})

describe('`더 보기`가 나타나거나 사라진 때의 다른 버튼', () => {
  const [SHOWN, HIDDEN] = [{ onMore: vi.fn() }, { onMore: null }]

  it.each<[string, Partial<SuggestionBarProps>, Partial<SuggestionBarProps>]>([
    ['나타나면', HIDDEN, SHOWN],
    ['사라지면', SHOWN, HIDDEN],
  ])('%s 뒤로 밀린 수련과 잠력격발만 700ms 동안 막고, 스크롤은 둔다', (_name, before, after) => {
    const { sent, updateAt } = renderMore(before)
    scrollBar(120)
    updateAt(5000, after)
    expect(bar().scrollLeft).toBe(120)

    tapAt(5699, '수련')
    tapAt(5699, '잠력격발')
    expect(sent).toEqual([])
    tapAt(5699, '숨어')
    expect(sent).toEqual(['숨어'])

    tapAt(5699 + 700, '수련')
    tapAt(5699 + 700, '잠력격발')
    expect(sent).toEqual(['숨어', '수련', '잠력격발'])
  })

  it('앞의 주문 버튼은 옮겨지지 않아 바로 걸린다', () => {
    const heal: Suggestion = {
      kind: 'cast',
      label: '타이에게 주문',
      spell: '회복',
      target: { kind: 'player', characterId: 'c2' },
    }
    const onCast = vi.fn(() => true)
    const { updateAt } = renderMore({
      suggestions: { items: [heal], hint: null },
      onCast,
      ...HIDDEN,
    })
    updateAt(5000, SHOWN)
    tapAt(5001, '타이에게 주문')
    expect(onCast).toHaveBeenCalledOnce()
  })

  it('다시 그려 누르는 함수만 바뀌면 막지 않는다', () => {
    const { sent, updateAt } = renderMore()
    updateAt(5000, { onMore: vi.fn() })
    tapAt(5001, '수련')
    expect(sent).toEqual(['수련'])
  })
})
