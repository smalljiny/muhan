import { cleanup, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { FightButton } from '../commandLine/fightButtons'
import type { Suggestion } from '../commandLine/suggestions'
import { alignClocks } from '../test/alignedClock.testutil'
import { bar, button, enterAt, renderBar, scrollBar, tapAt } from '../test/suggestionBar.testutil'
import type { SuggestionBarProps } from './SuggestionBar'

// 싸우는 동안의 버튼을 누르는 규칙. 휴대폰의 연속 탭은 탭마다 detail이 1이다. 언제 보이고 무엇을 보내는지는
// App.fightButtons.test.tsx가, 어떤 버튼이 있는지는 fightButtons.test.ts가 본다.

const attackOf = (name: string): FightButton => ({
  kind: 'attack',
  label: `${name} 공격`,
  instanceId: name,
})
const skillOf = (name: string, verb: '차기' | '교란'): FightButton => ({
  kind: 'skill',
  label: `${name} ${verb}`,
  verb,
  text: `${name} ${verb}`,
})
const spellOf = (name: string): FightButton => ({
  kind: 'spell',
  label: `${name}에게 화염`,
  spell: '화염',
  instanceId: name,
})
const drinkOf = (name: string): FightButton => ({
  kind: 'drink',
  label: `${name} 마셔`,
  name,
  objectId: 'p1',
})
const ATTACK = attackOf('해적')
const KICK = skillOf('해적', '차기')
const CIRCLE = skillOf('해적', '교란')
const FLAME = spellOf('해적')
const DRINK = drinkOf('회복수')

const LOOK: Suggestion = { kind: 'run', label: '봐', text: '봐', chat: false }
const PIRATE: Suggestion = { kind: 'fill', label: '해적', text: '해적 ' }
const WOLF: Suggestion = { kind: 'fill', label: '늑대', text: '늑대 ' }
const line = (...items: readonly Suggestion[]) => ({ suggestions: { items, hint: null } })

/** 누른 자리, 같은 자리로 보는 끝과 그 밖. */
const [SPOT, NEAR, FAR] = [
  { x: 100, y: 0 },
  { x: 100, y: 23 },
  { x: 124, y: 0 },
]
/** 상대만 바뀐 두 버튼. */
const ON_WOLF = [attackOf('늑대'), skillOf('늑대', '차기')]

/** 싸움 버튼을 둔 빈 입력줄. sent는 눌러서 나간 버튼의 이름이다. */
function renderFight(
  buttons: readonly FightButton[] = [ATTACK, KICK],
  first: Partial<SuggestionBarProps> = {},
) {
  const sent: string[] = []
  const send = (name: string) => () => void sent.push(name)
  const onPress = ({ label }: FightButton) => void sent.push(label)
  const { update, updateAt } = renderBar({
    ...line(LOOK, PIRATE),
    onFill: (text) => void sent.push(text),
    onRun: (text) => void sent.push(text),
    onFlee: send('도망'),
    onHide: send('숨어'),
    onTrain: send('수련'),
    onUpDmg: send('잠력격발'),
    fight: { buttons, onPress },
    ...first,
  })
  return {
    sent,
    update,
    /** 이 시각에 싸움 버튼을 바꾼다. more로 다른 속성도 함께 바꾼다. */
    fightAt: (
      ms: number,
      next: readonly FightButton[],
      more: Partial<SuggestionBarProps> = {},
    ): void => updateAt(ms, { fight: { buttons: next, onPress }, ...more }),
  }
}

const labels = () => [...bar().querySelectorAll('button')].map(({ textContent }) => textContent)

alignClocks(0)

describe('SuggestionBar의 싸움 버튼', () => {
  it('도망 바로 뒤에 공격과 둘째 버튼이 있고, 그 뒤에 추천이 온다', () => {
    renderFight()
    expect(labels()).toEqual([
      '도망',
      '해적 공격',
      '해적 차기',
      '봐',
      '해적',
      '숨어',
      '수련',
      '잠력격발',
    ])
  })

  it('주지 않으면 줄이 그대로다', () => {
    renderBar(line(LOOK))
    expect(labels()).toEqual(['도망', '봐', '숨어', '수련', '잠력격발'])
  })

  it('미연결이면 못 쓴다', () => {
    renderFight([ATTACK, KICK], { disabled: true })
    expect(button('해적 공격')).toBeDisabled()
    expect(button('해적 차기')).toBeDisabled()
  })

  it('눌러도 초점을 가져가지 않고, 누르고 있는 Enter만 막는다', () => {
    renderFight([ATTACK, FLAME])
    for (const name of ['해적 공격', '해적에게 화염']) {
      expect(fireEvent.mouseDown(button(name))).toBe(false)
      expect(fireEvent.keyDown(button(name), { key: 'Enter' })).toBe(true)
      expect(fireEvent.keyDown(button(name), { key: 'Enter', repeat: true })).toBe(false)
    }
  })
})

describe('SuggestionBar에서 같은 싸움 버튼을 이어 누른 때', () => {
  it.each<[string, readonly FightButton[], readonly FightButton[], string, string]>([
    ['공격', [ATTACK, KICK], ON_WOLF, '해적 공격', '늑대 공격'],
    ['기술', [ATTACK, KICK], ON_WOLF, '해적 차기', '늑대 차기'],
    [
      '주문',
      [ATTACK, FLAME],
      [attackOf('늑대'), spellOf('늑대')],
      '해적에게 화염',
      '늑대에게 화염',
    ],
  ])('%s은(는) 누를 때마다 보내고, 상대만 바뀐 뒤에도 보낸다', (_kind, before, after, was, now) => {
    const { sent, fightAt } = renderFight(before)
    tapAt(5000, was, 1, SPOT)
    tapAt(5100, was, 1, SPOT)
    tapAt(5200, was, 2, SPOT)
    tapAt(5300, was, 3, NEAR)

    fightAt(5350, after)
    tapAt(5400, now, 1, SPOT)
    tapAt(5500, now, 2, SPOT)

    expect(sent).toEqual([was, was, was, was, now, now])
  })

  it('키보드로 이어 누른 것도 보낸다', async () => {
    const { sent } = renderFight()
    await enterAt(5000, '해적 공격')
    await enterAt(5100, '해적 공격')
    expect(sent).toEqual(['해적 공격', '해적 공격'])
  })

  it('방의 이름이 함께 바뀌고 밀어 둔 줄이 돌아와도 공격을 이어 누른다', () => {
    const { sent, fightAt } = renderFight()
    scrollBar(30)
    tapAt(5000, '해적 공격', 1, SPOT)
    fightAt(5050, [attackOf('늑대'), skillOf('늑대', '차기')], line(LOOK, WOLF))

    tapAt(5100, '늑대 공격', 1, SPOT)

    expect(sent).toEqual(['해적 공격', '늑대 공격'])
  })
})

describe('SuggestionBar에서 싸움 버튼을 누른 자리의 연타', () => {
  it.each([
    ['해적 공격', '봐'],
    ['해적 공격', '숨어'],
    ['해적 공격', '수련'],
    ['해적 공격', '잠력격발'],
    ['해적 공격', '해적 차기'],
    ['해적 차기', '해적 공격'],
    ['해적 차기', '봐'],
  ])(
    '%s을 누른 자리로 온 %s은(는) 700ms를 쉰 뒤에, 다른 자리의 것은 바로 보낸다',
    (pressed, name) => {
      const apart = renderFight()
      tapAt(5000, pressed, 1, SPOT)
      tapAt(5100, name, 1, FAR)
      expect(apart.sent).toEqual([pressed, name])
      cleanup()

      const { sent } = renderFight()
      tapAt(5000, pressed, 1, SPOT)
      tapAt(5699, name, 1, NEAR)
      // 막힌 누름부터 다시 잰다.
      tapAt(5699 + 699, name, 1, NEAR)
      expect(sent).toEqual([pressed])
      tapAt(5699 + 699 + 700, name, 1, NEAR)
      expect(sent).toEqual([pressed, name])
    },
  )

  it.each(['봐', '숨어', '수련', '잠력격발'])(
    '처치로 싸움 버튼이 사라진 자리에 온 %s은(는) 두드리는 동안 나가지 않는다',
    (name) => {
      const { sent, fightAt } = renderFight()
      for (const ms of [5000, 5100, 5200]) tapAt(ms, '해적 공격', 1, SPOT)
      fightAt(5250, [], line(LOOK))

      for (let ms = 5300; ms <= 7300; ms += 100) tapAt(ms, name, 1, SPOT)
      expect(sent).toEqual(['해적 공격', '해적 공격', '해적 공격'])

      tapAt(7300 + 700, name, 1, SPOT)
      expect(sent).toEqual(['해적 공격', '해적 공격', '해적 공격', name])
    },
  )

  it('상대의 이름이 짧아져 그 자리로 당겨진 둘째 버튼을 막고, 공격은 이어 보낸다', () => {
    const { sent, fightAt } = renderFight([attackOf('늙은 해적'), skillOf('늙은 해적', '차기')])
    tapAt(5000, '늙은 해적 공격', 1, SPOT)
    fightAt(5050, [attackOf('쥐'), skillOf('쥐', '차기')])

    tapAt(5100, '쥐 차기', 1, SPOT)
    tapAt(5200, '쥐 공격', 1, SPOT)

    expect(sent).toEqual(['늙은 해적 공격', '쥐 공격'])
  })

  it('이름은 채우기만 하므로 막지 않는다', () => {
    const { sent } = renderFight()
    tapAt(5000, '해적 공격', 1, SPOT)
    tapAt(5100, '해적', 1, SPOT)
    expect(sent).toEqual(['해적 공격', '해적 '])
  })

  it('고른 말을 지운 자리에 온 공격은 700ms를 쉰 뒤에 보낸다', () => {
    const { sent, fightAt } = renderFight([], { picked: { text: '해적', onClear: vi.fn() } })
    tapAt(5000, '해적 지우기', 1, SPOT)
    fightAt(5050, [ATTACK], { picked: null })

    tapAt(5699, '해적 공격', 1, SPOT)
    expect(sent).toEqual([])
    tapAt(5699 + 700, '해적 공격', 1, SPOT)
    expect(sent).toEqual(['해적 공격'])
  })
})

describe('SuggestionBar에서 싸움 버튼과 다른 버튼을 번갈아 누른 때', () => {
  it.each([['해적 차기'], ['봐'], ['숨어'], ['해적']])(
    '공격 다음에 다른 자리의 %s을(를) 눌러도, 처치한 뒤 공격의 자리로 온 봐를 막는다',
    (between) => {
      const { sent, fightAt } = renderFight()
      tapAt(5000, '해적 공격', 1, SPOT)
      tapAt(5150, between, 1, FAR)
      sent.length = 0
      fightAt(5200, [])

      tapAt(5300, '봐', 1, SPOT)
      // 막힌 누름부터 다시 잰다.
      tapAt(5999, '봐', 1, SPOT)
      expect(sent).toEqual([])

      tapAt(5999 + 700, '봐', 1, SPOT)
      expect(sent).toEqual(['봐'])
    },
  )

  it('키보드로 다른 버튼을 눌러도 공격의 자리로 온 봐를 막는다', async () => {
    const { sent, fightAt } = renderFight()
    tapAt(5000, '해적 공격', 1, SPOT)
    await enterAt(5100, '봐')
    fightAt(5200, [])
    tapAt(5300, '봐', 1, SPOT)
    expect(sent).toEqual(['해적 공격', '봐'])
  })

  it('먼저 누른 자리도 그 누름부터 700ms가 지나면 막지 않는다', () => {
    const { sent, fightAt } = renderFight()
    tapAt(5000, '해적 공격', 1, SPOT)
    tapAt(5600, '해적 차기', 1, FAR)
    fightAt(5650, [])
    tapAt(5700, '봐', 1, { x: 90, y: 0 })
    expect(sent).toEqual(['해적 공격', '해적 차기', '봐'])
  })

  it.each<[string, () => void | Promise<void>]>([
    ['다른 자리에서', () => tapAt(5100, '봐', 1, FAR)],
    ['키보드로', () => enterAt(5100, '봐')],
  ])(
    '싸움 버튼이 아닌 누름은 마지막 하나만 세어, %s 봐를 보냈으면 그 앞의 자리는 막지 않는다',
    async (_name, look) => {
      const { sent, update } = renderFight([], { picked: { text: '해적', onClear: vi.fn() } })
      tapAt(5000, '해적 지우기', 1, SPOT)
      update({ picked: null })
      await look()
      tapAt(5200, '숨어', 1, SPOT)
      expect(sent).toEqual(['봐', '숨어'])
    },
  )

  it('두 버튼을 누른 자리가 모두 가까워도 같은 공격은 막지 않는다', () => {
    const { sent } = renderFight()
    tapAt(5000, '해적 공격', 1, { x: 100, y: 0 })
    tapAt(5100, '해적 차기', 1, { x: 140, y: 0 })
    tapAt(5200, '해적 공격', 1, { x: 120, y: 0 })
    expect(sent).toEqual(['해적 공격', '해적 차기', '해적 공격'])
  })

  it('둘째 버튼을 누른 뒤 공격을 넓게 이어 눌러, 앞의 공격보다 둘째 버튼의 자리에 가까워져도 막지 않는다', () => {
    const { sent } = renderFight()
    tapAt(5000, '해적 차기', 1, { x: 140, y: 0 })
    tapAt(5200, '해적 공격', 1, { x: 90, y: 0 })
    for (const ms of [5400, 5600, 5800]) tapAt(ms, '해적 공격', 1, { x: 118, y: 0 })
    expect(sent).toEqual(['해적 차기', ...Array<string>(4).fill('해적 공격')])
  })
})

describe('SuggestionBar에서 싸움 버튼을 누른 자리로 온 도망', () => {
  it('밀지 않은 줄이 끝에서 튕겨 스크롤이 음수여도 도망을 막지 않는다', () => {
    const { sent } = renderFight()
    tapAt(5000, '해적 공격', 1, SPOT)
    Object.defineProperty(bar(), 'scrollLeft', { value: -5, configurable: true })
    tapAt(5100, '도망', 1, NEAR)
    expect(sent).toEqual(['해적 공격', '도망'])
  })

  it('공격 다음에 다른 자리의 둘째 버튼을 눌렀어도, 돌아온 줄의 도망을 막는다', () => {
    const { sent, fightAt } = renderFight()
    scrollBar(60)
    tapAt(5000, '해적 공격', 1, SPOT)
    tapAt(5150, '해적 차기', 1, { x: 180, y: 0 })
    fightAt(5200, ON_WOLF, line(LOOK, WOLF))
    expect(bar().scrollLeft).toBe(0)

    tapAt(5300, '도망', 1, SPOT)
    expect(sent).toEqual(['해적 공격', '해적 차기'])
    tapAt(5700, '도망', 1, SPOT)
    expect(sent).toEqual(['해적 공격', '해적 차기', '도망'])
  })

  it.each([
    ['그대로이면', 60],
    ['더 밀렸으면', 80],
  ])('밀어 둔 줄이 %s 바로 보낸다', (_name, scrollLeft) => {
    const { sent } = renderFight()
    scrollBar(60)
    tapAt(5000, '해적 공격', 1, SPOT)
    scrollBar(scrollLeft)
    tapAt(5100, '도망', 1, NEAR)
    expect(sent).toEqual(['해적 공격', '도망'])
  })

  it('처음까지는 아니어도 줄이 되돌아왔으면 막는다', () => {
    const { sent } = renderFight()
    scrollBar(60)
    tapAt(5000, '해적 공격', 1, SPOT)
    scrollBar(20)
    tapAt(5100, '도망', 1, NEAR)
    expect(sent).toEqual(['해적 공격'])
  })

  it('밀어 둔 줄이 처음으로 돌아왔으면 700ms부터 보내고, 막은 누름부터 다시 재지 않는다', () => {
    const { sent, fightAt } = renderFight()
    scrollBar(120)
    tapAt(4900, '해적 공격', 1, SPOT)
    tapAt(5000, '해적 공격', 1, SPOT)
    fightAt(5050, [])

    tapAt(5400, '도망', 1, NEAR)
    tapAt(5699, '도망', 1, NEAR)
    expect(sent).toEqual(['해적 공격', '해적 공격'])

    tapAt(5700, '도망', 1, NEAR)
    expect(sent).toEqual(['해적 공격', '해적 공격', '도망'])
  })

  it.each([
    ['밀어 두지 않았으면', 0, NEAR],
    ['다른 자리이면', 120, FAR],
  ])('%s 바로 보낸다', (_name, scrollLeft, spot) => {
    const { sent, fightAt } = renderFight()
    scrollBar(scrollLeft)
    tapAt(5000, '해적 공격', 1, SPOT)
    fightAt(5050, [])

    tapAt(5100, '도망', 1, spot)

    expect(sent).toEqual(['해적 공격', '도망'])
  })
})

describe('SuggestionBar의 막 온 둘째 싸움 버튼', () => {
  it.each<
    [string, readonly FightButton[], readonly FightButton[], Partial<SuggestionBarProps>, number]
  >([
    ['싸움이 시작되어 나타난', [], [ATTACK, KICK], {}, 0],
    ['공격 뒤에 나타난', [ATTACK], [ATTACK, KICK], {}, 0],
    ['다른 기술에서 바뀐', [ATTACK, CIRCLE], [ATTACK, KICK], {}, 0],
    ['주문에서 바뀐', [ATTACK, FLAME], [ATTACK, KICK], {}, 0],
    ['밀어 둔 줄이 돌아가 옮겨진', [ATTACK, KICK], [ATTACK, KICK], line(LOOK), 120],
  ])(
    '%s 것은 다른 자리에서 눌러도 700ms를 쉰 뒤에 보내고, 공격은 바로 보낸다',
    (_name, before, after, more, scrollLeft) => {
      const { sent, fightAt } = renderFight(before)
      if (before.length > 0) tapAt(4900, '해적 공격', 1, SPOT)
      scrollBar(scrollLeft)
      sent.length = 0
      fightAt(5000, after, more)

      tapAt(5001, '해적 공격', 1, SPOT)
      expect(sent).toEqual(['해적 공격'])
      tapAt(5699, '해적 차기', 1, FAR)
      tapAt(5699 + 699, '해적 차기', 1, FAR)
      expect(sent).toEqual(['해적 공격'])

      tapAt(5699 + 699 + 700, '해적 차기', 1, FAR)
      expect(sent).toEqual(['해적 공격', '해적 차기'])
    },
  )

  it('키보드로 누른 것도 막는다', async () => {
    const { sent, fightAt } = renderFight([ATTACK])
    fightAt(5000, [ATTACK, KICK])
    await enterAt(5699, '해적 차기')
    expect(sent).toEqual([])
    await enterAt(5699 + 700, '해적 차기')
    expect(sent).toEqual(['해적 차기'])
  })

  it('막은 누름도 그 자리의 누름으로 세어, 이어 두드리는 동안 그 자리로 온 봐를 보내지 않는다', () => {
    const { sent, fightAt } = renderFight()
    tapAt(5000, '해적 차기', 1, SPOT)
    fightAt(5100, [])
    fightAt(5200, [ATTACK, KICK])
    for (const ms of [5300, 5500, 5700]) tapAt(ms, '해적 차기', 1, SPOT)
    fightAt(5750, [])

    for (const ms of [5800, 6400]) tapAt(ms, '봐', 1, SPOT)

    expect(sent).toEqual(['해적 차기'])
  })

  it('처음 그린 줄의 것은 바로 보낸다', () => {
    const { sent } = renderFight()
    tapAt(0, '해적 차기')
    expect(sent).toEqual(['해적 차기'])
  })

  /** 둘째 버튼을 누르고 other를 누른 뒤, 밀어 둔 줄이 돌아가 옮겨진 둘째 버튼을 누른다. */
  const pressMoved = (other: string | null) => {
    const { sent, fightAt } = renderFight()
    tapAt(1000, '해적 차기', 1, SPOT)
    if (other !== null) tapAt(1100, other, 1, FAR)
    scrollBar(120)
    sent.length = 0
    fightAt(5000, [ATTACK, KICK], line(LOOK))
    tapAt(5001, '해적 차기', 1, SPOT)
    return sent
  }

  it('마지막으로 누른 것이 남아 옮겨졌으면 바로 보낸다', () => {
    expect(pressMoved(null)).toEqual(['해적 차기'])
  })

  it.each(['봐', '숨어', '도망', '해적', '해적 공격'])(
    '그 뒤에 %s을(를) 눌렀으면 막는다',
    (other) => {
      expect(pressMoved(other)).toEqual([])
    },
  )

  it('마지막으로 누른 것도 떠났다가 돌아왔으면 막는다', () => {
    const { sent, fightAt } = renderFight()
    tapAt(1000, '해적 차기', 1, SPOT)
    fightAt(3000, [])
    fightAt(5000, [ATTACK, KICK])
    tapAt(5001, '해적 차기', 1, FAR)
    expect(sent).toEqual(['해적 차기'])
  })
})

describe('SuggestionBar가 저절로 바뀐 때의 싸움 버튼', () => {
  const NAMES = ['해적 공격', '해적 차기']

  it.each(NAMES)('저절로 돌아온 줄의 %s은(는) 700ms를 쉰 뒤에 보낸다', (name) => {
    vi.setSystemTime(5000)
    const { sent } = renderFight([ATTACK, KICK], { arriving: true })
    tapAt(5699, name)
    tapAt(5699 + 699, name)
    expect(sent).toEqual([])
    tapAt(5699 + 699 + 700, name)
    expect(sent).toEqual([name])
  })

  it.each(NAMES)('부르는 쪽이 막는 동안 %s을(를) 보내지 않는다', (name) => {
    const { sent, update } = renderFight([ATTACK, KICK], { blocksPress: () => true })
    tapAt(5000, name)
    expect(sent).toEqual([])
    update({ blocksPress: () => false })
    tapAt(5001, name)
    expect(sent).toEqual([name])
  })
})

describe('SuggestionBar에서 싸움 버튼이 바뀐 줄', () => {
  it.each<[string, readonly FightButton[], readonly FightButton[]]>([
    ['생기면', [], [ATTACK]],
    ['사라지면', [ATTACK], []],
    ['둘째가 생기면', [ATTACK], [ATTACK, KICK]],
    ['둘째의 종류가 바뀌면', [ATTACK, KICK], [ATTACK, FLAME]],
  ])('%s 스크롤이 처음으로 돌아가고 뒤로 밀린 수련을 700ms 동안 막는다', (_name, before, after) => {
    const { sent, fightAt } = renderFight(before)
    scrollBar(120)
    fightAt(5000, after)
    expect(bar().scrollLeft).toBe(0)

    tapAt(5699, '수련')
    expect(sent).toEqual([])
    tapAt(5699 + 700, '수련')
    expect(sent).toEqual(['수련'])
  })

  it('밀지 않은 줄에서도 싸움 버튼이 생겨 밀린 수련을 막는다', () => {
    const { sent, fightAt } = renderFight([])
    fightAt(5000, [ATTACK])
    tapAt(5699, '수련')
    expect(sent).toEqual([])
  })

  it('상대만 바뀌면 스크롤은 두고, 이름의 폭이 달라져 옮겨진 뒤의 버튼을 700ms 동안 막는다', () => {
    const { sent, fightAt } = renderFight()
    scrollBar(120)
    fightAt(5000, ON_WOLF)
    expect(bar().scrollLeft).toBe(120)

    const moved = ['늑대 차기', '수련', '잠력격발']
    moved.forEach((name, index) => tapAt(5699, name, 1, { x: index * 50, y: 0 }))
    expect(sent).toEqual([])
    moved.forEach((name, index) => tapAt(5699 + 700, name, 1, { x: index * 50, y: 0 }))
    expect(sent).toEqual(moved)
  })

  it('둘째 버튼이 없어도 공격의 상대가 바뀌면 뒤의 수련을 막고, 공격은 바로 보낸다', () => {
    const { sent, fightAt } = renderFight([ATTACK])
    fightAt(5000, [attackOf('늑대')])
    tapAt(5001, '늑대 공격', 1, SPOT)
    tapAt(5002, '수련', 1, FAR)
    expect(sent).toEqual(['늑대 공격'])
  })

  it.each<[string, string, string]>([
    ['봐', '쥐', '쥐 차기'],
    ['봐', '아주 늙은 해적', '아주 늙은 해적 차기'],
    ['숨어', '쥐', '잠력격발'],
    ['숨어', '아주 늙은 해적', '잠력격발'],
  ])('%s을(를) 두드리다 상대가 %s로 바뀌어 그 자리로 온 %s을(를) 막는다', (first, name, came) => {
    const { sent, fightAt } = renderFight()
    for (const ms of [5000, 5100]) tapAt(ms, first, 1, SPOT)
    fightAt(5150, [attackOf(name), skillOf(name, '차기')])
    for (const ms of [5200, 5300, 5900]) tapAt(ms, came, 1, SPOT)
    expect(sent).toEqual([first, first])
  })

  it('마지막으로 누른 둘째 버튼은 상대만 바뀌면 다른 자리에서도 바로 보낸다', () => {
    const { sent, fightAt } = renderFight()
    tapAt(1000, '해적 차기', 1, SPOT)
    fightAt(5000, ON_WOLF)
    tapAt(5001, '늑대 차기', 1, FAR)
    expect(sent).toEqual(['해적 차기', '늑대 차기'])
  })

  it('이름표가 같으면 다시 그려도 뒤의 버튼을 막지 않는다', () => {
    const { sent, fightAt } = renderFight()
    const again = (button: FightButton): FightButton =>
      button.kind === 'attack' || button.kind === 'spell' ? { ...button, instanceId: 'm9' } : button
    fightAt(5000, [again(ATTACK), again(KICK)])
    tapAt(5001, '해적 차기', 1, SPOT)
    tapAt(5002, '수련', 1, FAR)
    expect(sent).toEqual(['해적 차기', '수련'])
  })

  it('상대만 바뀌어 줄이 넘치면 가려진 쪽을 흐린다', () => {
    const { fightAt } = renderFight()
    expect(bar()).not.toHaveAttribute('data-fade')
    Object.defineProperty(bar(), 'scrollWidth', { value: 400 })
    fightAt(5000, [attackOf('늙은 해적'), skillOf('늙은 해적', '차기')])
    expect(bar()).toHaveAttribute('data-fade', 'end')
  })

  it('싸움 버튼을 눌러도 마지막으로 건 주문 버튼은 옮겨진 뒤에 바로 걸린다', () => {
    const cast: Suggestion = {
      kind: 'cast',
      label: '늑대에게 주문',
      spell: '삭풍',
      target: { kind: 'creature', instanceId: 'm2' },
    }
    const onCast = vi.fn(() => true)
    const { fightAt } = renderFight([ATTACK], { ...line(LOOK, cast), onCast })
    tapAt(1000, '늑대에게 주문', 1, FAR)
    tapAt(2000, '해적 공격', 1, SPOT)
    fightAt(5000, [ATTACK], line(cast))

    tapAt(5001, '늑대에게 주문', 1, FAR)

    expect(onCast).toHaveBeenCalledTimes(2)
  })
})

describe('SuggestionBar에서 마셔를 보낸 뒤 700ms 안에 다시 누른 때', () => {
  it('보내지 않고, 막은 누름부터 다시 재지 않는다', () => {
    const { sent } = renderFight([ATTACK, DRINK])
    for (const ms of [5000, 5100, 5699]) tapAt(ms, '회복수 마셔', 1, SPOT)
    expect(sent).toEqual(['회복수 마셔'])
    tapAt(5700, '회복수 마셔', 1, SPOT)
    expect(sent).toEqual(['회복수 마셔', '회복수 마셔'])
  })

  it('쉬지 않고 두드리면 700ms마다 한 번 보낸다', () => {
    const { sent } = renderFight([ATTACK, DRINK])
    const sentAt: number[] = []
    for (let ms = 5000; ms <= 6400; ms += 100) {
      const before = sent.length
      tapAt(ms, '회복수 마셔', 1, SPOT)
      if (sent.length > before) sentAt.push(ms)
    }
    expect(sentAt).toEqual([5000, 5700, 6400])
  })

  it('키보드로 이어 누른 것도 보내지 않는다', async () => {
    const { sent } = renderFight([ATTACK, DRINK])
    for (const ms of [5000, 5100, 5699]) await enterAt(ms, '회복수 마셔')
    expect(sent).toEqual(['회복수 마셔'])
    await enterAt(5700, '회복수 마셔')
    expect(sent).toEqual(['회복수 마셔', '회복수 마셔'])
  })

  it.each(['회복수', '환단'])(
    '버튼이 사라졌다가 %s 마셔로 돌아와도, 처음 보낸 때부터 잰다',
    (name) => {
      const { sent, fightAt } = renderFight([ATTACK, DRINK])
      tapAt(5000, '회복수 마셔', 1, SPOT)
      // 글이 바뀌면 막 온 것으로 보지 않으므로, 이 규칙만 누름을 막는다.
      fightAt(5100, [], { text: '봐' })
      fightAt(5200, [ATTACK, drinkOf(name)], { text: '' })

      tapAt(5300, `${name} 마셔`, 1, FAR)
      expect(sent).toEqual(['회복수 마셔'])
      tapAt(5700, `${name} 마셔`, 1, FAR)
      expect(sent).toEqual(['회복수 마셔', `${name} 마셔`])
    },
  )

  it('막힌 뒤 상대의 이름이 바뀌어 밀려도 700ms부터 보낸다', () => {
    const { sent, fightAt } = renderFight([ATTACK, DRINK])
    tapAt(5000, '회복수 마셔', 1, SPOT)
    tapAt(5100, '회복수 마셔', 1, SPOT)
    fightAt(5150, [attackOf('늙은 해적'), DRINK])
    expect(sent).toEqual(['회복수 마셔'])
    tapAt(5700, '회복수 마셔', 1, SPOT)
    expect(sent).toEqual(['회복수 마셔', '회복수 마셔'])
  })

  it('사이에 봐를 눌렀으면, 막힌 뒤에 밀린 마셔를 막 온 것으로 본다', () => {
    const { sent, fightAt } = renderFight([ATTACK, DRINK])
    tapAt(5000, '회복수 마셔', 1, SPOT)
    tapAt(5100, '봐', 1, FAR)
    tapAt(5200, '회복수 마셔', 1, SPOT)
    fightAt(5250, [attackOf('늙은 해적'), DRINK])
    tapAt(5710, '회복수 마셔', 1, SPOT)
    expect(sent).toEqual(['회복수 마셔', '봐'])
  })

  it('막은 누름의 자리도 적어, 싸움 버튼이 사라져 그 자리로 온 봐를 막는다', () => {
    const { sent, fightAt } = renderFight([ATTACK, DRINK])
    tapAt(5000, '회복수 마셔', 1, SPOT)
    tapAt(5600, '회복수 마셔', 1, SPOT)
    fightAt(5650, [])
    // 첫 누름에서는 700ms가 지났다.
    tapAt(5750, '봐', 1, SPOT)
    expect(sent).toEqual(['회복수 마셔'])
  })

  it('그동안에도 공격은 누를 때마다 보낸다', () => {
    const { sent } = renderFight([ATTACK, DRINK])
    tapAt(5000, '회복수 마셔', 1, FAR)
    tapAt(5100, '해적 공격', 1, SPOT)
    tapAt(5200, '회복수 마셔', 1, FAR)
    for (const ms of [5300, 5400]) tapAt(ms, '해적 공격', 1, SPOT)
    expect(sent).toEqual(['회복수 마셔', ...Array<string>(3).fill('해적 공격')])
  })
})

// 다른 싸움 버튼의 규칙이 마셔에도 걸리는지 본다. 종류와 키만 더하면, 거듭 누름을 막기 전에도 통과하는 회귀 시험이다.
describe('SuggestionBar의 마셔에도 걸리는 싸움 버튼의 규칙', () => {
  it.each<[string, readonly FightButton[], readonly FightButton[]]>([
    ['막 나타난', [ATTACK], [ATTACK, DRINK]],
    ['둘째 버튼이 생겨 밀린', [ATTACK, DRINK], [ATTACK, KICK, DRINK]],
  ])('%s 것은 700ms를 쉰 뒤에 보낸다', (_name, before, after) => {
    const { sent, fightAt } = renderFight(before)
    fightAt(5000, after)
    tapAt(5699, '회복수 마셔', 1, FAR)
    tapAt(5699 + 699, '회복수 마셔', 1, FAR)
    expect(sent).toEqual([])
    tapAt(5699 + 699 + 700, '회복수 마셔', 1, FAR)
    expect(sent).toEqual(['회복수 마셔'])
  })

  it.each([
    ['해적 공격', '회복수 마셔'],
    ['회복수 마셔', '해적 공격'],
  ])('%s을(를) 누른 자리로 온 %s은(는) 700ms를 쉰 뒤에 보낸다', (pressed, name) => {
    const { sent } = renderFight([ATTACK, DRINK])
    tapAt(5000, pressed, 1, SPOT)
    tapAt(5699, name, 1, NEAR)
    expect(sent).toEqual([pressed])
    tapAt(5699 + 700, name, 1, NEAR)
    expect(sent).toEqual([pressed, name])
  })

  it('상대가 사라져, 공격을 두드리던 자리로 온 것을 막는다', () => {
    const { sent, fightAt } = renderFight([ATTACK, DRINK])
    for (const ms of [5000, 5100]) tapAt(ms, '해적 공격', 1, SPOT)
    fightAt(5150, [DRINK])
    for (let ms = 5200; ms <= 6200; ms += 100) tapAt(ms, '회복수 마셔', 1, SPOT)
    expect(sent).toEqual(['해적 공격', '해적 공격'])
  })

  it('미연결이면 못 쓰고, 눌러도 보내지 않는다', () => {
    const { sent } = renderFight([ATTACK, DRINK], { disabled: true })
    expect(button('회복수 마셔')).toBeDisabled()
    tapAt(5000, '회복수 마셔')
    expect(sent).toEqual([])
  })
})
