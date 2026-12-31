import { fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { FightButton } from '../commandLine/fightButtons'
import type { Suggestion } from '../commandLine/suggestions'
import { alignClocks } from '../test/alignedClock.testutil'
import { bar, button, enterAt, renderBar, scrollBar, tapAt } from '../test/suggestionBar.testutil'
import type { SpellToggle, SuggestionBarProps } from './SuggestionBar'

// 막 옮겨 온 `수련`, `잠력격발`, `숨어`의 누름을 본다. 주문 버튼은 SuggestionBar.arrival.test.tsx가 본다.

const LOOK: Suggestion = { kind: 'run', label: '봐', text: '봐', chat: false }
const PIRATE: Suggestion = { kind: 'fill', label: '늙은 해적', text: '늙은 ' }
const WOLF: Suggestion = { kind: 'fill', label: '늑대', text: '늑대 ' }
const SPELLS: SpellToggle = { open: false, disabled: false, onPress: vi.fn() }

const ATTACK: FightButton = { kind: 'attack', label: '늑대 공격', instanceId: 'm1' }

/** 직업마다 보이는 버튼. 검사는 수련만, 무적은 둘 다, 초인은 잠력격발만 쓴다. */
const FIGHTER = { canTrain: true, canUpDmg: false }
const INVINCIBLE = { canTrain: true, canUpDmg: true }
const CARETAKER = { canTrain: false, canUpDmg: true }

/** 줄이 짧아져 브라우저가 스크롤을 줄인다. 이벤트는 다음 프레임에 온다. */
const clampBar = (scrollLeft: number) => void (bar().scrollLeft = scrollLeft)

const line = (...items: readonly Suggestion[]) => ({ suggestions: { items, hint: null } })

function renderIdle(first: Partial<SuggestionBarProps> = {}) {
  const sent: string[] = []
  const send = (name: string) => () => void sent.push(name)
  const { updateAt } = renderBar({
    ...line(LOOK, PIRATE),
    onFlee: send('도망'),
    onHide: send('숨어'),
    onTrain: send('수련'),
    onUpDmg: send('잠력격발'),
    ...first,
  })
  /** sent는 보낸 고정 버튼의 이름이다. */
  return { sent, updateAt }
}

alignClocks(0)

describe('SuggestionBar의 막 온 고정 버튼', () => {
  it.each([
    [0, []],
    [699, []],
    [700, ['잠력격발']],
  ])('수련이 사라진 자리로 온 지 %ims인 잠력격발의 누름은 %j를 보낸다', (ms, expected) => {
    const { updateAt, sent } = renderIdle(INVINCIBLE)
    updateAt(5000, CARETAKER)

    tapAt(5000 + ms, '잠력격발')

    expect(sent).toEqual(expected)
  })

  it('막힌 누름부터 다시 700ms를 잰다', () => {
    const { updateAt, sent } = renderIdle(INVINCIBLE)
    updateAt(5000, CARETAKER)

    for (const ms of [5100, 5600, 6299]) tapAt(ms, '잠력격발')
    expect(sent).toEqual([])

    tapAt(6299 + 700, '잠력격발')
    expect(sent).toEqual(['잠력격발'])
  })

  it('키보드로 누른 것도 같은 규칙으로 막는다', async () => {
    const { updateAt, sent } = renderIdle(INVINCIBLE)
    updateAt(5000, CARETAKER)

    await enterAt(5699, '잠력격발')
    expect(sent).toEqual([])

    await enterAt(5699 + 700, '잠력격발')
    expect(sent).toEqual(['잠력격발'])
  })

  it('화면이 밀려 늦게 처리한 누름은 누른 때로 잰다', () => {
    const { updateAt, sent } = renderIdle(INVINCIBLE)
    updateAt(5000, CARETAKER)
    vi.setSystemTime(5100)
    const press = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })
    vi.setSystemTime(9000)

    fireEvent(button('잠력격발'), press)

    expect(sent).toEqual([])
  })

  it.each<[string, Partial<SuggestionBarProps>, Partial<SuggestionBarProps>]>([
    ['앞의 이름이 바뀌면', line(LOOK, PIRATE), line(LOOK, WOLF)],
    ['앞의 이름이 사라지면', line(LOOK, PIRATE), line(LOOK)],
    [
      '앞의 안내가 바뀌면',
      { suggestions: { items: [LOOK], hint: '안내' } },
      { suggestions: { items: [LOOK], hint: '더 긴 안내' } },
    ],
    ['주문 버튼이 생기면', { spellToggle: null }, { spellToggle: SPELLS }],
  ])('%s 699ms까지 막고, 700ms를 쉬면 보낸다', (_name, before, after) => {
    const { updateAt, sent } = renderIdle(before)
    updateAt(5000, after)

    tapAt(5699, '수련')
    tapAt(5699, '잠력격발')
    expect(sent).toEqual([])

    tapAt(5699 + 700, '수련')
    tapAt(5699 + 700, '잠력격발')
    expect(sent).toEqual(['수련', '잠력격발'])
  })

  it('새로 나타난 수련과 그 뒤로 밀린 잠력격발을 막는다', () => {
    const { updateAt, sent } = renderIdle(CARETAKER)
    updateAt(5000, INVINCIBLE)

    tapAt(5699, '수련')
    tapAt(5699, '잠력격발')

    expect(sent).toEqual([])
  })

  it('숨어와 도망은 자리가 옮겨져도 막지 않는다', () => {
    const { updateAt, sent } = renderIdle()
    updateAt(5000, { ...line(WOLF), ...CARETAKER })

    tapAt(5001, '숨어')
    tapAt(5001, '도망')

    expect(sent).toEqual(['숨어', '도망'])
  })
})

describe('SuggestionBar의 바로 눌리는 고정 버튼', () => {
  it('처음 그린 줄은 바로 보낸다', () => {
    const { sent } = renderIdle()

    tapAt(0, '수련')
    tapAt(0, '잠력격발')

    expect(sent).toEqual(['수련', '잠력격발'])
  })

  it('글을 지워 다시 나온 버튼은 바로 보낸다', () => {
    const { updateAt, sent } = renderIdle({ text: '늑대', idle: false })
    updateAt(5000, { text: '', idle: true })

    tapAt(5001, '수련')

    expect(sent).toEqual(['수련'])
  })

  it('다시 그려도 내용이 같으면 바로 보낸다', () => {
    const { updateAt, sent } = renderIdle()
    updateAt(5000, line({ ...LOOK }, { ...PIRATE }))

    tapAt(5001, '수련')

    expect(sent).toEqual(['수련'])
  })

  it.each([0, 120])(
    '%ipx 밀어 둔 줄에서 잠력격발이 뒤에 나타나도 수련은 이어 눌리고 잠력격발만 막는다',
    (scrollLeft) => {
      const { updateAt, sent } = renderIdle(FIGHTER)
      scrollBar(scrollLeft)
      tapAt(4900, '수련')
      updateAt(5000, INVINCIBLE)

      tapAt(5001, '수련')
      tapAt(5200, '수련')
      tapAt(5699, '잠력격발')

      expect(sent).toEqual(['수련', '수련', '수련'])
    },
  )
})

describe('SuggestionBar의 고정 버튼과 스크롤', () => {
  it.each([
    ['잠력격발이 나타나도', FIGHTER, INVINCIBLE],
    ['잠력격발이 사라져도', INVINCIBLE, FIGHTER],
    ['수련이 나타나도', CARETAKER, INVINCIBLE],
    ['수련이 사라져도', INVINCIBLE, CARETAKER],
  ])('%s 옮긴 스크롤을 둔다', (_name, before, after) => {
    const { updateAt } = renderIdle(before)
    scrollBar(120)

    updateAt(5000, after)

    expect(bar().scrollLeft).toBe(120)
  })

  it('버튼이 사라져 브라우저가 스크롤을 줄이면 남은 버튼이 옮겨진 것이다', () => {
    const { updateAt, sent } = renderIdle(INVINCIBLE)
    scrollBar(120)
    clampBar(80)
    updateAt(5000, FIGHTER)

    tapAt(5699, '수련')
    expect(sent).toEqual([])

    tapAt(5699 + 700, '수련')
    expect(sent).toEqual(['수련'])
  })

  it('같은 줄어듦을 다음 그림에서 다시 세지 않는다', () => {
    const { updateAt, sent } = renderIdle(INVINCIBLE)
    scrollBar(120)
    clampBar(80)
    updateAt(5000, FIGHTER)
    // 스크롤 이벤트가 오기 전에 다시 그린다.
    updateAt(5400, INVINCIBLE)

    tapAt(5700, '수련')

    expect(sent).toEqual(['수련'])
  })

  it('글이 바뀐 때의 줄어듦도 다음 그림에서 세지 않는다', () => {
    const { updateAt, sent } = renderIdle(INVINCIBLE)
    scrollBar(120)
    clampBar(80)
    updateAt(5000, { text: ' ', ...FIGHTER })
    updateAt(5400, INVINCIBLE)

    tapAt(5401, '수련')

    expect(sent).toEqual(['수련'])
  })

  it('추천이 바뀌어 줄이 처음으로 돌아가면 옮겨진 것이다', () => {
    const { updateAt, sent } = renderIdle()
    scrollBar(120)
    updateAt(5000, line(LOOK, { ...PIRATE, label: '늙은 해적 2' }))

    expect(bar().scrollLeft).toBe(0)
    tapAt(5699, '수련')
    expect(sent).toEqual([])
  })
})

describe('SuggestionBar의 막 옮겨 온 숨어', () => {
  const GUARDED = { guardsHide: true }
  const onMore = vi.fn()

  it.each<[string, Partial<SuggestionBarProps>, Partial<SuggestionBarProps>]>([
    ['앞의 이름이 바뀌면', line(LOOK, PIRATE), line(LOOK, WOLF)],
    ['더 보기가 생기면', { onMore: null }, { onMore }],
    ['더 보기가 사라지면', { onMore }, { onMore: null }],
    [
      '앞의 안내가 바뀌면',
      { suggestions: { items: [LOOK], hint: '안내' } },
      { suggestions: { items: [LOOK], hint: '더 긴 안내' } },
    ],
    ['싸움 버튼이 생기면', { fight: null }, { fight: { buttons: [ATTACK], onPress: vi.fn() } }],
  ])('%s 699ms까지 막고, 막힌 누름에서 700ms를 쉬면 보낸다', (_name, before, after) => {
    const { updateAt, sent } = renderIdle({ ...GUARDED, ...before })
    updateAt(5000, after)

    tapAt(5699, '숨어')
    expect(sent).toEqual([])

    tapAt(5699 + 700, '숨어')
    expect(sent).toEqual(['숨어'])
  })

  it('브라우저가 스크롤을 줄여 옮겨지면 699ms까지 막고, 막힌 누름에서 700ms를 쉬면 보낸다', () => {
    const { updateAt, sent } = renderIdle({ ...GUARDED, ...INVINCIBLE })
    scrollBar(120)
    clampBar(80)
    updateAt(5000, FIGHTER)

    tapAt(5699, '숨어')
    expect(sent).toEqual([])

    tapAt(5699 + 700, '숨어')
    expect(sent).toEqual(['숨어'])
  })

  it('옮겨 온 지 700ms인 첫 누름은 보낸다', () => {
    const { updateAt, sent } = renderIdle(GUARDED)
    updateAt(5000, line(LOOK, WOLF))

    tapAt(5700, '숨어')

    expect(sent).toEqual(['숨어'])
  })

  it('키보드로 누른 숨어는 바로 보내고 수련은 막는다', async () => {
    const { updateAt, sent } = renderIdle(GUARDED)
    updateAt(5000, line(LOOK, WOLF))

    await enterAt(5001, '수련')
    await enterAt(5001, '숨어')

    expect(sent).toEqual(['숨어'])
  })

  it('처음 그린 줄에서는 바로 보낸다', () => {
    const { sent } = renderIdle(GUARDED)

    tapAt(0, '숨어')

    expect(sent).toEqual(['숨어'])
  })

  it.each<[string, Partial<SuggestionBarProps>, Partial<SuggestionBarProps>]>([
    ['같은 내용으로 다시 그려도', {}, line({ ...LOOK }, { ...PIRATE })],
    ['뒤의 수련이 나타나도', CARETAKER, INVINCIBLE],
    ['뒤의 잠력격발이 나타나도', FIGHTER, INVINCIBLE],
    ['글을 지워 다시 나와도', { text: '늑대', idle: false }, { text: '', idle: true }],
  ])('%s 바로 보낸다', (_name, before, after) => {
    const { updateAt, sent } = renderIdle({ ...GUARDED, ...before })
    updateAt(5000, after)

    tapAt(5001, '숨어')

    expect(sent).toEqual(['숨어'])
  })

  it('도망은 옮겨진 줄에서도 바로 보낸다', () => {
    const { updateAt, sent } = renderIdle(GUARDED)
    updateAt(5000, line(LOOK, WOLF))

    tapAt(5001, '도망')

    expect(sent).toEqual(['도망'])
  })
})
