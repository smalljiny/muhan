import { act, fireEvent, screen, within } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { alignClocks } from './test/alignedClock.testutil'
import { emit } from './test/appHarness.testutil'
import { pickMenu } from './test/gameMenu.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import {
  commandTexts,
  disconnect,
  input,
  SHOP,
  suggestionLabels,
} from './test/optionsTable.testutil'
import {
  button,
  expectButtonState,
  openAndWrite,
  PHONE,
  queryButton,
  queryInput,
  renderRoom,
  SELF,
  TAI,
  tap,
  write,
} from './test/phoneKeyboard.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES as S } from './test/serverEventSamples.testutil'
import { FLAME as FLAME_SPELL, spellsEvent } from './test/spellFixtures.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'
import { stubVisualViewport } from './test/visualViewport.testutil'

// 터치 화면의 추천 줄에서 싸우는 동안의 버튼(fight-buttons 스펙 §3.1, §3.2, fight-drink-button 스펙 §3.1, §3.2) —
// 언제 있고 무엇을 보내는지 본다. 버튼을 정하는 규칙은 fightButtons.test.ts가, 연타를 가리는 규칙은
// SuggestionBar.fight.test.tsx가 본다.

const ATTACK = '들쥐 공격'
const KICK = '들쥐 차기'
const FLAME = '들쥐에게 화염'
const DRINK = '푸른 회복수 마셔'

const fighting = (...opponentIds: readonly string[]): ServerEvent => ({
  type: 'combat:state',
  fighting: true,
  opponentIds: [...opponentIds],
})
const FIGHT = fighting('m1')
const PEACE: ServerEvent = { type: 'combat:state', fighting: false, opponentIds: [] }
const RAT = { instanceId: 'm1', name: '들쥐' }
const KICKED: ServerEvent = {
  ...S['skill:meleeResult'],
  skill: 'kick',
  target: { kind: 'creature', ...RAT },
  targetHealth: S['combat:attacked'].targetHealth,
}
const TURNED: ServerEvent = {
  ...S['skill:turnCooldownResult'],
  target: RAT,
  outcome: 'resisted',
  died: false,
}
const LEARNED = spellsEvent(FLAME_SPELL)
const DIALOG = S['family:composing']
/** 이름이 같은 약 두 병이 있고, 하나를 이미 마셨다. */
const POTIONS = inventorySnapshotEvent(
  'entry',
  ['p1', 'p2'].map((id) => makeItemView({ id, name: '푸른 회복수', useVerb: 'drink' })),
)
const DRANK: ServerEvent = { type: 'item:consumed', action: 'drink', itemName: '푸른 회복수' }
const removed = (id: string): ServerEvent => ({ type: 'inventory:removed', ids: [id] })

const ATTACK_FRAME = { type: 'combat:attack', instanceId: 'm1' }
const KICK_FRAME = { type: 'skill:melee', skill: 'kick', target: '들쥐' }
const drinkFrame = (objectId: string) => ({ type: 'item:drink', objectId })
const FLAME_FRAME = { type: 'progress:cast', spell: '화염', instanceId: 'm1' }

const roomWith = (...creatures: readonly { instanceId: string; name: string }[]) =>
  roomEvent(
    makeRoom({
      occupants: [SELF, TAI],
      creatures: creatures.map((creature) => ({ ...creature, level: 2, unkillable: false })),
    }),
  )

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE, { coarse: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

alignClocks(1_000_000)

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)
/** 막 온 버튼을 막는 동안이 지난, 싸우는 중의 화면. */
const renderFight = (...events: readonly unknown[]) => {
  const world = renderRoom(FIGHT, ...events)
  wait(1000)
  return world
}
const fightLabels = () =>
  suggestionLabels().filter((label) => [ATTACK, KICK, FLAME, DRINK].includes(label ?? ''))

describe('App 터치 화면에서 싸우는 동안의 버튼', () => {
  it('도망 바로 뒤에 공격이 있고, 싸움이 끝나면 사라진다', () => {
    const { socket } = renderFight()
    expect(suggestionLabels().slice(0, 3)).toEqual(['도망', ATTACK, '봐'])

    emit(socket, PEACE)
    expect(suggestionLabels().slice(0, 2)).toEqual(['도망', '봐'])
  })

  it('마지막으로 때린 상대를 공격한다', () => {
    const wolf = { instanceId: 'm2', name: '늑대' }
    const { socket, frames } = renderFight(roomWith(RAT, wolf), fighting('m1', 'm2'))
    expect(button(ATTACK)).toBeInTheDocument()

    emit(socket, { ...S['combat:attacked'], targetInstanceId: 'm2', targetName: '늑대' })
    tap('늑대 공격')

    expect(frames()).toEqual([{ type: 'combat:attack', instanceId: 'm2' }])
  })

  it.each<[string, readonly unknown[], string, unknown]>([
    ['공격', [], ATTACK, ATTACK_FRAME],
    ['차기', [KICKED], KICK, KICK_FRAME],
    [
      '방혼술',
      [TURNED],
      '들쥐 방혼술',
      { type: 'skill:turnCooldown', skill: 'turn', target: '들쥐' },
    ],
    ['화염', [LEARNED, S['magic:cast']], FLAME, FLAME_FRAME],
  ])('%s을(를) 두 번 누르면 두 번 나간다', (_name, events, name, frame) => {
    const { frames } = renderFight(...events)

    tap(name)
    wait(100)
    tap(name)

    expect(frames()).toEqual([frame, frame])
  })

  it('도력이 모자란 주문은 없다', () => {
    const { socket } = renderFight(
      LEARNED,
      S['magic:cast'],
      statsEvent(makeStats({ mpCurrent: 5 })),
    )
    expect(fightLabels()).toEqual([ATTACK, FLAME])

    emit(socket, statsEvent(makeStats({ mpCurrent: 4 })))
    expect(fightLabels()).toEqual([ATTACK])
  })

  it('기술은 친 것처럼 로그에 한 번 남고 줄임말을 거친다', () => {
    const { frames } = renderFight(KICKED, {
      type: 'alias:table',
      reason: 'sync',
      entries: [{ name: '차기', body: '$1 교란' }],
    })

    tap(KICK)

    expect(commandTexts()).toEqual([KICK])
    expect(frames()).toEqual([{ ...KICK_FRAME, skill: 'circle' }])
  })

  it.each([ATTACK, KICK])('%s을 눌러도 입력줄, 고른 말, 초점이 그대로다', async (name) => {
    const { user, frames } = renderFight(KICKED)
    const focused = button('메뉴')
    act(() => focused.focus())
    const before = suggestionLabels()

    await user.click(button(name))

    expect(frames()).toHaveLength(1)
    expect(suggestionLabels()).toEqual(before)
    expect(focused).toHaveFocus()
    expectButtonState()
    tap('입력')
    expect(input()).toHaveValue('')
  })

  it('모르는 명령 뒤에는 고쳐 쓴 글보다 앞에 있고, 누르면 그 추천이 물러난다', () => {
    const { frames } = renderFight()
    openAndWrite('공격 들쥐')
    tap('보내기')
    tap('닫기')
    const labels = suggestionLabels()
    // 싸움 버튼과 고쳐 쓴 글의 이름이 같다.
    expect(labels.slice(0, 4)).toEqual(['도망', ATTACK, `${ATTACK}›`, '도움말'])
    const sent = frames().length

    act(() => screen.getAllByRole('button', { name: ATTACK })[0]?.click())

    expect(frames().slice(sent)).toEqual([ATTACK_FRAME])
    expect(suggestionLabels().slice(0, 3)).toEqual(['도망', ATTACK, '봐'])
  })
})

/** 입력줄에 글이 생기는 일. */
const FILLS: readonly (readonly [string, () => void])[] = [
  [
    '글이 있으면',
    () => {
      openAndWrite('들쥐 ')
      tap('닫기')
    },
  ],
  ['이름을 고르면', () => tap('들쥐')],
  ['품목 표에서 상품을 고르면', () => tap('단검 30냥')],
]
const COMPOSING: readonly (readonly [string, unknown])[] = [
  ['한 줄 대화', DIALOG],
  ['글쓰기 칸', { type: 'mail:composing', recipient: '나래' }],
]
/** 터치 배치가 아닌 화면. */
const OTHER_SCREENS: readonly (readonly [string, () => void])[] = [
  ['주된 입력이 마우스인 좁은 창', () => viewport.setCoarse(false)],
  ['넓은 화면', () => viewport.resize(1440)],
  ['마우스로 쓰는 넓은 화면', () => (viewport.setCoarse(false), viewport.resize(1440))],
]

describe('App 터치 화면에서 싸움 버튼이 없는 때', () => {
  it.each(FILLS)('%s 없고, 지우면 돌아온다', (_name, fill) => {
    renderFight(KICKED, SHOP)
    expect(fightLabels()).toEqual([ATTACK, KICK])

    fill()
    expect(fightLabels()).toEqual([])

    wait(1000)
    act(() => screen.getByRole('button', { name: / 지우기$/ }).click())
    expect(fightLabels()).toEqual([ATTACK, KICK])
  })

  it('입력하는 동안에는 없고, 공백뿐인 글로 닫으면 있다', () => {
    renderFight()
    tap('입력')
    expect(queryButton(ATTACK)).toBeNull()
    write('  ')
    tap('닫기')
    expect(fightLabels()).toEqual([ATTACK])
  })

  it.each(COMPOSING)('%s 중에는 없다', (_name, event) => {
    const { socket } = renderFight()
    expect(fightLabels()).toEqual([ATTACK])
    emit(socket, event)
    expect(fightLabels()).toEqual([])
  })

  it('끊기면 없다', () => {
    const { socket } = renderFight()
    expect(fightLabels()).toEqual([ATTACK])
    disconnect(socket)
    expect(fightLabels()).toEqual([])
  })

  it.each(OTHER_SCREENS)('%s에는 싸우는 중에도 없다', (_name, change) => {
    change()
    renderFight(KICKED)
    expect(suggestionLabels()).toContain('봐')
    expect(fightLabels()).toEqual([])
  })
})

describe('App 터치 화면에서 두드리던 손가락과 싸움 버튼', () => {
  it('키보드가 내려가 돌아온 줄의 싸움 버튼은 700ms를 쉰 뒤에 보낸다', () => {
    const visible = stubVisualViewport(664)
    const { frames } = renderFight(KICKED)
    tap('입력')
    visible.change({ height: 450 })
    wait(5000)
    visible.change({ height: 664 })
    expect(queryInput()).toBeNull()

    wait(699)
    tap(ATTACK)
    tap(KICK)
    expect(frames()).toEqual([])

    wait(700)
    tap(ATTACK)
    expect(frames()).toEqual([ATTACK_FRAME])
  })

  it('마지막 답을 보낸 자리로 온 싸움 버튼은 700ms를 쉰 뒤에 보낸다', () => {
    const { frames } = renderFight(KICKED, DIALOG)
    write('예')
    tap('보내기')
    expect(frames()).toEqual([{ type: 'family:leave' }])
    expect(fightLabels()).toEqual([ATTACK, KICK])

    wait(699)
    tap(ATTACK)
    tap(KICK)
    expect(frames()).toHaveLength(1)

    wait(700)
    tap(ATTACK)
    expect(frames().slice(1)).toEqual([ATTACK_FRAME])
  })

  it.each(['봐', '숨어'])(
    '처치한 뒤 같은 자리를 이어 눌러도 그 자리로 온 %s이(가) 나가지 않는다',
    (name) => {
      const { socket, frames } = renderFight()
      tap(ATTACK)
      wait(100)
      tap(ATTACK)
      emit(socket, { ...S['combat:attacked'], died: true })
      emit(socket, roomWith())
      emit(socket, PEACE)

      for (let i = 0; i < 15; i += 1) {
        wait(100)
        tap(name)
      }
      expect(frames()).toEqual([ATTACK_FRAME, ATTACK_FRAME])

      wait(700)
      tap(name)
      expect(frames()).toHaveLength(3)
    },
  )
})

describe('App 터치 화면에서 마지막에 마신 약', () => {
  it('누르면 소지품 패널의 마셔와 같은 프레임과 명령 줄이 나간다', () => {
    const { frames } = renderFight(POTIONS, DRANK)
    expect(suggestionLabels().slice(0, 4)).toEqual(['도망', ATTACK, DRINK, '봐'])

    tap(DRINK)
    expect(frames()).toEqual([drinkFrame('p1')])
    expect(commandTexts()).toEqual(['푸른 마셔'])

    wait(1000)
    pickMenu('소지품')
    const panel = document.getElementById('self-panel')
    if (panel === null) throw new Error('소지품 패널이 없다')
    const [first] = within(panel).getAllByRole('button', { name: '마셔' })
    if (first === undefined) throw new Error('소지품 패널에 마셔가 없다')
    fireEvent.click(first, { detail: 1 })
    expect(frames()).toEqual([drinkFrame('p1'), drinkFrame('p1')])
    expect(commandTexts()).toEqual(['푸른 마셔', '푸른 마셔'])
  })

  it('이어 누르면 한 번만 나가고, 다 마시면 다음 병을 마시며, 마지막 병이 없어지면 사라진다', () => {
    const { socket, frames } = renderFight(POTIONS, DRANK)
    tap(DRINK)
    wait(100)
    tap(DRINK)
    expect(frames()).toEqual([drinkFrame('p1')])

    emit(socket, DRANK)
    emit(socket, removed('p1'))
    wait(700)
    tap(DRINK)
    expect(frames()).toEqual([drinkFrame('p1'), drinkFrame('p2')])

    emit(socket, DRANK)
    emit(socket, removed('p2'))
    expect(fightLabels()).toEqual([ATTACK])
  })

  it('눌러도 입력줄, 고른 말, 초점이 그대로다', async () => {
    const { user, frames } = renderFight(POTIONS, DRANK)
    const focused = button('메뉴')
    act(() => focused.focus())
    const before = suggestionLabels()

    await user.click(button(DRINK))

    expect(frames()).toEqual([drinkFrame('p1')])
    expect(suggestionLabels()).toEqual(before)
    expect(focused).toHaveFocus()
    expectButtonState()
    tap('입력')
    expect(input()).toHaveValue('')
  })

  it('모르는 명령 뒤에 누르면 그 추천이 물러난다', () => {
    renderFight(POTIONS, DRANK)
    openAndWrite('공격 들쥐')
    tap('보내기')
    tap('닫기')
    wait(1000)
    expect(suggestionLabels().slice(0, 5)).toEqual(['도망', ATTACK, DRINK, `${ATTACK}›`, '도움말'])

    tap(DRINK)

    expect(suggestionLabels().slice(0, 4)).toEqual(['도망', ATTACK, DRINK, '봐'])
  })

  it('보이는 상대가 없는 싸움에서는 도망 바로 뒤에 있다', () => {
    const { frames } = renderFight(fighting(), POTIONS, DRANK)
    expect(suggestionLabels().slice(0, 3)).toEqual(['도망', DRINK, '봐'])
    tap(DRINK)
    expect(frames()).toEqual([drinkFrame('p1')])
  })
})

// 없다고 보는 줄은 구현 전에도 통과하는 회귀 시험이다. 같은 이벤트로 버튼이 있는 것을 먼저 본다.
describe('App 터치 화면에서 마지막에 마신 약의 버튼이 없는 때', () => {
  it.each(FILLS)('%s 없고, 지우면 돌아온다', (_name, fill) => {
    renderFight(POTIONS, DRANK, SHOP)
    expect(fightLabels()).toEqual([ATTACK, DRINK])

    fill()
    expect(fightLabels()).toEqual([])

    wait(1000)
    act(() => screen.getByRole('button', { name: / 지우기$/ }).click())
    expect(fightLabels()).toEqual([ATTACK, DRINK])
  })

  it('입력하는 동안에는 없다', () => {
    renderFight(POTIONS, DRANK)
    expect(fightLabels()).toEqual([ATTACK, DRINK])
    tap('입력')
    expect(queryButton(DRINK)).toBeNull()
  })

  it.each(COMPOSING)('%s 중에는 없다', (_name, event) => {
    const { socket } = renderFight(POTIONS, DRANK)
    expect(fightLabels()).toEqual([ATTACK, DRINK])
    emit(socket, event)
    expect(fightLabels()).toEqual([])
  })

  it('끊기면 없다', () => {
    const { socket } = renderFight(POTIONS, DRANK)
    expect(fightLabels()).toEqual([ATTACK, DRINK])
    disconnect(socket)
    expect(fightLabels()).toEqual([])
  })

  it.each(OTHER_SCREENS)('%s에는 없다', (_name, change) => {
    renderFight(POTIONS, DRANK)
    expect(fightLabels()).toEqual([ATTACK, DRINK])
    act(change)
    expect(suggestionLabels()).toContain('봐')
    expect(fightLabels()).toEqual([])
  })
})
