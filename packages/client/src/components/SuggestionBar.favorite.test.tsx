import { cleanup, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { FightButton } from '../commandLine/fightButtons'
import type { Suggestion } from '../commandLine/suggestions'
import { alignClocks } from '../test/alignedClock.testutil'
import { bar, button, enterAt, renderBar, scrollBar, tapAt } from '../test/suggestionBar.testutil'
import type { SuggestionBarProps } from './SuggestionBar'

// 자주 쓰는 명령의 버튼을 그리고 누르는 규칙(favorite-command-buttons 스펙 §3.4, §3.5). 휴대폰의 연속 탭은 탭마다
// detail이 1이다. 언제 보이고 무엇을 보내는지는 App.favoriteButtons.test.tsx가 본다.

const attackOf = (name: string): FightButton => ({
  kind: 'attack',
  label: `${name} 공격`,
  instanceId: name,
})
const ATTACK = attackOf('해적')
const KICK: FightButton = { kind: 'skill', label: '해적 차기', verb: '차기', text: '해적 차기' }
const DRINK: FightButton = {
  kind: 'drink',
  label: '푸른 회복수 마셔',
  name: '푸른 회복수',
  objectId: 'p1',
}
const [LOOT, SELL, POTION] = ['모두 주워', '가죽 팔아', '회복수 마셔']

const LOOK: Suggestion = { kind: 'run', label: '봐', text: '봐', chat: false }
const PIRATE: Suggestion = { kind: 'fill', label: '해적', text: '해적 ' }
const line = (...items: readonly Suggestion[]) => ({ suggestions: { items, hint: null } })

/** 누른 자리, 같은 자리로 보는 끝과 그 밖. */
const [SPOT, NEAR, FAR] = [
  { x: 100, y: 0 },
  { x: 100, y: 23 },
  { x: 124, y: 0 },
]

interface Shown extends Omit<Partial<SuggestionBarProps>, 'favorites' | 'fight'> {
  favorites?: readonly string[]
  fight?: readonly FightButton[]
}

/** 자주 쓰는 명령을 둔 빈 입력줄. sent는 눌러서 나간 버튼의 이름이다. */
function renderFavorites(first: Shown = {}) {
  const sent: string[] = []
  const send = (name: string) => () => void sent.push(name)
  const propsOf = ({ favorites, fight, ...rest }: Shown): Partial<SuggestionBarProps> => ({
    ...rest,
    ...(favorites && {
      favorites: { commands: favorites, onPress: (text) => void sent.push(text) },
    }),
    ...(fight && { fight: { buttons: fight, onPress: ({ label }) => void sent.push(label) } }),
  })
  const { updateAt } = renderBar({
    ...line(LOOK, PIRATE),
    onRun: (text) => void sent.push(text),
    onFlee: send('도망'),
    onHide: send('숨어'),
    onTrain: send('수련'),
    onUpDmg: send('잠력격발'),
    onMore: send('더 보기'),
    ...propsOf({ favorites: [LOOT, SELL], ...first }),
  })
  /** 이 시각에 줄을 바꾼다. */
  const changeAt = (ms: number, next: Shown): void => updateAt(ms, propsOf(next))
  return { sent, changeAt }
}

const labels = () => [...bar().querySelectorAll('button')].map(({ textContent }) => textContent)

alignClocks(0)

describe('SuggestionBar의 자주 쓰는 명령', () => {
  it.each<[string, Shown, readonly string[]]>([
    ['싸우지 않으면 도망 바로 뒤', {}, ['도망', LOOT, SELL, '봐']],
    [
      '싸우면 싸움 버튼 뒤',
      { fight: [ATTACK, KICK, DRINK] },
      ['도망', '해적 공격', '해적 차기', '푸른 회복수 마셔', LOOT, SELL, '봐'],
    ],
    [
      '고른 말이 있으면 그 앞',
      { picked: { text: '해적', onClear: vi.fn() } },
      ['도망', LOOT, SELL, '해적✕', '봐'],
    ],
  ])('%s에 넣은 차례로 있다', (_name, shown, expected) => {
    renderFavorites(shown)
    expect(labels().slice(0, expected.length)).toEqual(expected)
  })

  it('빈 목록이면 주지 않은 때와 같다', () => {
    renderFavorites()
    expect(labels()).toContain(LOOT)
    cleanup()

    const onTrain = vi.fn()
    const { updateAt } = renderBar({ ...line(LOOK, PIRATE), onTrain })
    const without = bar().innerHTML
    scrollBar(30)
    updateAt(5000, { favorites: { commands: [], onPress: vi.fn() } })
    expect(bar().innerHTML).toBe(without)
    expect(bar().scrollLeft).toBe(30)
    tapAt(5001, '수련')
    expect(onTrain).toHaveBeenCalledOnce()
  })

  it('긴 글도 접근 이름은 전체 글이고, 누르면 그 글을 보낸다', () => {
    const long = '아주 오래된 은빛 여우 가죽 장화를 낡은 가죽 가방에 넣어'
    const { sent } = renderFavorites({ favorites: [long] })
    tapAt(5000, long)
    expect(sent).toEqual([long])
  })

  it('미연결이면 못 쓴다', () => {
    const { sent } = renderFavorites({ disabled: true })
    expect(button(LOOT)).toBeDisabled()
    tapAt(5000, LOOT)
    expect(sent).toEqual([])
  })

  it('눌러도 초점을 가져가지 않고, 누르고 있는 Enter만 막는다', () => {
    renderFavorites()
    expect(fireEvent.mouseDown(button(LOOT))).toBe(false)
    expect(fireEvent.keyDown(button(LOOT), { key: 'Enter' })).toBe(true)
    expect(fireEvent.keyDown(button(LOOT), { key: 'Enter', repeat: true })).toBe(false)
  })
})

type PressAt = (ms: number, name: string) => void | Promise<void>
const PRESSES: readonly (readonly [string, PressAt])[] = [
  ['손가락', (ms, name) => tapAt(ms, name, 1, FAR)],
  ['키보드', enterAt],
]

describe('SuggestionBar의 막 온 자주 쓰는 명령', () => {
  /** 이름, 앞의 줄, 바뀐 줄, 밀어 둔 거리. */
  const MOVES: readonly (readonly [string, Shown, Shown, number])[] = [
    ['앞의 명령이 빠져 당겨진', { favorites: [SELL, LOOT] }, { favorites: [LOOT] }, 0],
    ['싸움이 시작되어 밀린', {}, { fight: [ATTACK] }, 0],
    ['싸움이 끝나 당겨진', { fight: [ATTACK] }, { fight: [] }, 0],
    ['상대의 이름이 바뀌어 밀린', { fight: [ATTACK] }, { fight: [attackOf('늙은 해적')] }, 0],
    ['밀어 둔 줄이 돌아와 옮겨진', {}, line(LOOK), 120],
  ]

  describe.each(PRESSES)('%s', (_how, pressAt) => {
    it.each([['새로 나타난', { favorites: [] }, { favorites: [LOOT] }, 0] as const, ...MOVES])(
      '%s 것은 700ms를 쉰 뒤에 보내고, 막은 누름부터 다시 잰다',
      async (_name, before, after, scrollLeft) => {
        const { sent, changeAt } = renderFavorites(before)
        scrollBar(scrollLeft)
        changeAt(5000, after)

        await pressAt(5699, LOOT)
        await pressAt(5699 + 699, LOOT)
        expect(sent).toEqual([])
        await pressAt(5699 + 699 + 700, LOOT)
        expect(sent).toEqual([LOOT])
      },
    )
  })

  it.each(MOVES)(
    '%s 것도 마지막으로 보낸 것이면 바로 보내고, 그 뒤에 다른 것을 눌렀으면 막는다',
    (_name, before, after, scrollLeft) => {
      const pressMoved = (other: string | null): readonly string[] => {
        const { sent, changeAt } = renderFavorites(before)
        tapAt(1000, LOOT, 1, SPOT)
        if (other !== null) tapAt(1100, other, 1, FAR)
        scrollBar(scrollLeft)
        sent.length = 0
        changeAt(5000, after)
        tapAt(5001, LOOT, 1, SPOT)
        cleanup()
        return sent
      }
      expect(pressMoved(null)).toEqual([LOOT])
      expect(pressMoved('숨어')).toEqual([])
      expect(pressMoved(SELL)).toEqual([])
    },
  )

  it('마지막으로 보낸 것도 떠났다가 돌아왔으면 막는다', () => {
    const { sent, changeAt } = renderFavorites()
    tapAt(1000, LOOT, 1, SPOT)
    changeAt(3000, { favorites: [] })
    changeAt(5000, { favorites: [LOOT, SELL] })
    tapAt(5001, LOOT, 1, FAR)
    expect(sent).toEqual([LOOT])
  })

  it('처음 그린 줄의 것은 바로 보낸다', () => {
    const { sent } = renderFavorites()
    tapAt(0, LOOT)
    expect(sent).toEqual([LOOT])
  })
})

describe('SuggestionBar에서 자주 쓰는 명령과 같은 자리의 연타', () => {
  const fight = [ATTACK, KICK, DRINK]

  it.each([
    ...['해적 공격', '해적 차기', '푸른 회복수 마셔', SELL, '봐', '숨어', '더 보기'].map(
      (name) => [LOOT, name] as const,
    ),
    ...['해적 공격', '해적 차기', '푸른 회복수 마셔'].map((name) => [name, LOOT] as const),
  ])(
    '%s을(를) 누른 자리로 온 %s은(는) 700ms를 쉰 뒤에, 다른 자리의 것은 바로 보낸다',
    (pressed, name) => {
      const apart = renderFavorites({ fight })
      tapAt(5000, pressed, 1, SPOT)
      tapAt(5100, name, 1, FAR)
      expect(apart.sent).toEqual([pressed, name])
      cleanup()

      const { sent } = renderFavorites({ fight })
      tapAt(5000, pressed, 1, SPOT)
      tapAt(5699, name, 1, NEAR)
      tapAt(5699 + 699, name, 1, NEAR)
      expect(sent).toEqual([pressed])
      tapAt(5699 + 699 + 700, name, 1, NEAR)
      expect(sent).toEqual([pressed, name])
    },
  )

  it('고른 말을 누른 자리로 온 것도 막는다', () => {
    const { sent } = renderFavorites({ picked: { text: '해적', onClear: vi.fn() } })
    tapAt(5000, '해적 지우기', 1, SPOT)
    tapAt(5699, LOOT, 1, NEAR)
    expect(sent).toEqual([])
    tapAt(5699 + 700, LOOT, 1, NEAR)
    expect(sent).toEqual([LOOT])
  })

  it('두드리다 싸움이 시작되어 그 자리로 온 공격을 막는다', () => {
    const { sent, changeAt } = renderFavorites()
    for (const ms of [5000, 5100]) tapAt(ms, LOOT, 1, SPOT)
    changeAt(5150, { fight: [ATTACK] })
    for (let ms = 5200; ms <= 6400; ms += 100) tapAt(ms, '해적 공격', 1, SPOT)
    expect(sent).toEqual([LOOT])
    tapAt(6400 + 700, '해적 공격', 1, SPOT)
    expect(sent).toEqual([LOOT, '해적 공격'])
  })

  it('공격 다음에 다른 자리에서 누른 자주 쓰는 명령의 자리로 온 공격을 막는다', () => {
    const { sent, changeAt } = renderFavorites({ fight: [ATTACK] })
    tapAt(5000, '해적 공격', 1, FAR)
    tapAt(5100, LOOT, 1, SPOT)
    changeAt(5150, { fight: [attackOf('아주 늙은 해적')] })
    tapAt(5200, '아주 늙은 해적 공격', 1, SPOT)
    expect(sent).toEqual(['해적 공격', LOOT])
  })

  it('막은 누름의 자리도 적어, 사라진 자리로 온 봐를 막는다', () => {
    const { sent, changeAt } = renderFavorites()
    tapAt(5000, LOOT, 1, SPOT)
    tapAt(5600, LOOT, 1, SPOT)
    changeAt(5650, { favorites: [] })
    // 첫 누름에서는 700ms가 지났다.
    tapAt(5750, '봐', 1, SPOT)
    expect(sent).toEqual([LOOT])
  })

  it('밀어 둔 줄이 돌아와 그 자리로 온 도망을 막고, 막은 누름부터 다시 재지 않는다', () => {
    const still = renderFavorites()
    scrollBar(60)
    tapAt(5000, LOOT, 1, SPOT)
    tapAt(5100, '도망', 1, NEAR)
    expect(still.sent).toEqual([LOOT, '도망'])
    cleanup()

    const { sent, changeAt } = renderFavorites()
    scrollBar(60)
    tapAt(5000, LOOT, 1, SPOT)
    changeAt(5050, { fight: [ATTACK] })
    for (const ms of [5400, 5699]) tapAt(ms, '도망', 1, NEAR)
    expect(sent).toEqual([LOOT])
    tapAt(5700, '도망', 1, NEAR)
    expect(sent).toEqual([LOOT, '도망'])
  })
})

describe('SuggestionBar에서 자주 쓰는 명령을 보낸 뒤 700ms 안에 다시 누른 때', () => {
  it.each<[string, PressAt]>([
    ['같은 자리에서', (ms, name) => tapAt(ms, name, 1, SPOT)],
    ['이어 누른 click으로', (ms, name) => tapAt(ms, name, 2, SPOT)],
    ['자리를 바꿔 가며', (ms, name) => tapAt(ms, name, 1, { x: ms - 5000, y: 0 })],
    ['키보드로', enterAt],
  ])('%s 눌러도 보내지 않고, 막은 누름부터 다시 재지 않는다', async (_name, pressAt) => {
    const { sent } = renderFavorites()
    for (const ms of [5000, 5100, 5699]) await pressAt(ms, LOOT)
    expect(sent).toEqual([LOOT])
    await pressAt(5700, LOOT)
    expect(sent).toEqual([LOOT, LOOT])
  })

  it('사라졌다가 돌아와도 처음 보낸 때부터 잰다', () => {
    const { sent, changeAt } = renderFavorites()
    tapAt(5000, LOOT, 1, SPOT)
    // 글이 바뀌면 막 온 것으로 보지 않으므로, 이 규칙만 누름을 막는다.
    changeAt(5100, { favorites: [], text: '봐' })
    changeAt(5200, { favorites: [LOOT, SELL], text: '' })
    tapAt(5699, LOOT, 1, FAR)
    expect(sent).toEqual([LOOT])
    tapAt(5700, LOOT, 1, FAR)
    expect(sent).toEqual([LOOT, LOOT])
  })

  it('막힌 뒤 앞의 이름표가 바뀌어 밀려도 처음 보낸 때부터 700ms에 보낸다', () => {
    const { sent, changeAt } = renderFavorites({ fight: [ATTACK] })
    for (const ms of [5000, 5100]) tapAt(ms, LOOT, 1, SPOT)
    changeAt(5150, { fight: [attackOf('늙은 해적')] })
    tapAt(5699, LOOT, 1, SPOT)
    expect(sent).toEqual([LOOT])
    tapAt(5700, LOOT, 1, SPOT)
    expect(sent).toEqual([LOOT, LOOT])
  })

  it.each([
    ['다른 자주 쓰는 명령', LOOT, SELL],
    ['싸움 버튼의 마셔', POTION, '푸른 회복수 마셔'],
  ])('%s과(와)는 시계가 따로라, 다른 자리에서 차례로 누르면 둘 다 나간다', (_name, one, other) => {
    for (const [first, second] of [
      [one, other],
      [other, one],
    ] as const) {
      const { sent } = renderFavorites({ favorites: [LOOT, SELL, POTION], fight: [DRINK] })
      tapAt(5000, first, 1, SPOT)
      tapAt(5100, second, 1, FAR)
      expect(sent).toEqual([first, second])
      // 다른 것을 보내도 먼저 보낸 것의 시계는 그대로다.
      tapAt(5699, first, 1, { x: 200, y: 0 })
      expect(sent).toEqual([first, second])
      tapAt(5700, first, 1, { x: 200, y: 0 })
      expect(sent).toEqual([first, second, first])
      cleanup()
    }
  })

  it('그동안에도 공격은 누를 때마다 보낸다', () => {
    const { sent } = renderFavorites({ fight: [ATTACK] })
    tapAt(5000, LOOT, 1, FAR)
    for (const ms of [5100, 5200, 5300]) tapAt(ms, '해적 공격', 1, SPOT)
    expect(sent).toEqual([LOOT, '해적 공격', '해적 공격', '해적 공격'])
  })
})

describe('SuggestionBar가 저절로 바뀐 때의 자주 쓰는 명령', () => {
  it('저절로 돌아온 줄의 것은 700ms를 쉰 뒤에 보낸다', () => {
    vi.setSystemTime(5000)
    const { sent } = renderFavorites({ arriving: true })
    tapAt(5699, LOOT)
    tapAt(5699 + 699, LOOT)
    expect(sent).toEqual([])
    tapAt(5699 + 699 + 700, LOOT)
    expect(sent).toEqual([LOOT])
  })

  it('부르는 쪽이 막는 동안 보내지 않는다', () => {
    const { sent, changeAt } = renderFavorites({ blocksPress: () => true })
    tapAt(5000, LOOT)
    expect(sent).toEqual([])
    changeAt(5001, { blocksPress: () => false })
    tapAt(5001, LOOT)
    expect(sent).toEqual([LOOT])
  })
})

describe('SuggestionBar에서 자주 쓰는 명령이 바뀐 줄', () => {
  it.each<[string, readonly string[], readonly string[]]>([
    ['나타나면', [], [LOOT]],
    ['사라지면', [LOOT], []],
    ['끝에 하나를 더하면', [LOOT], [LOOT, SELL]],
    ['하나를 빼면', [LOOT, SELL], [SELL]],
  ])(
    '%s 스크롤이 처음으로 돌아가고, 밀린 수련과 숨어를 700ms 동안 막는다',
    (_name, before, after) => {
      for (const scrollLeft of [120, 0]) {
        const { sent, changeAt } = renderFavorites({ favorites: before, guardsHide: true })
        scrollBar(scrollLeft)
        changeAt(5000, { favorites: after })
        expect(bar().scrollLeft).toBe(0)

        for (const ms of [5699, 5699 + 700]) {
          expect(sent).toEqual([])
          tapAt(ms, '숨어', 1, SPOT)
          tapAt(ms, '수련', 1, FAR)
        }
        expect(sent).toEqual(['숨어', '수련'])
        cleanup()
      }
    },
  )

  it('같은 목록의 새 배열이면 스크롤을 두고 아무것도 막지 않는다', () => {
    const { sent, changeAt } = renderFavorites({ guardsHide: true })
    scrollBar(120)
    changeAt(5000, { favorites: [LOOT, SELL] })
    expect(bar().scrollLeft).toBe(120)
    tapAt(5001, LOOT, 1, SPOT)
    tapAt(5002, '수련', 1, FAR)
    expect(sent).toEqual([LOOT, '수련'])
  })
})
