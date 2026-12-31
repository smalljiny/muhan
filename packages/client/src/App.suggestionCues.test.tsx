import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { alignClocks } from './test/alignedClock.testutil'
import { emit } from './test/appHarness.testutil'
import { menuButton, pickMenu } from './test/gameMenu.testutil'
import { disconnect, input, SHOP, suggestionLabels } from './test/optionsTable.testutil'
import {
  button,
  openAndWrite,
  PHONE,
  queryButton,
  queryGroup,
  queryInput,
  renderRoom,
  SELF,
  TAI,
  tap,
  write,
} from './test/phoneKeyboard.testutil'
import { makeCreatures, makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES as S } from './test/serverEventSamples.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'
import { stubVisualViewport } from './test/visualViewport.testutil'

// 추천 줄의 표시, 이름이 더 있다는 안내, `더 보기`가 있는 화면과 `더 보기`로 연 방 패널. 어느 버튼에 표시가 붙는지는
// SuggestionBar.marks.test.tsx가, 이름이 더 있는지의 규칙은 suggestions.more.test.ts가, `더 보기`를 막는 규칙은
// SuggestionBar.more.test.tsx가 본다.

const DESKTOP = 1440
const BLANK = ['도망', '봐', '소지품', '도움말', '들쥐', '타이', '단검', '숨어']
const MARKED_BLANK = ['도망', '봐', '소지품', '도움말', '들쥐›', '타이›', '단검›', '숨어']

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE, { coarse: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App 채우기만 하는 추천 버튼의 표시', () => {
  it('터치 화면의 이름 버튼에 있고, 고른 뒤의 동작에는 없다', () => {
    renderRoom()
    expect(suggestionLabels()).toEqual(MARKED_BLANK)

    tap('들쥐')

    expect(suggestionLabels()).toEqual(['도망', '들쥐✕', '공격', '봐'])
  })

  it('터치 화면의 고쳐 쓴 글에 있고, 도움말에는 없다', () => {
    renderRoom()
    openAndWrite('공격 들쥐')
    tap('보내기')
    tap('닫기')

    expect(suggestionLabels().slice(0, 3)).toEqual(['도망', '들쥐 공격›', '도움말'])
  })

  it.each<[string, () => void]>([
    ['마우스로 쓰는 좁은 창', () => viewport.setCoarse(false)],
    ['넓은 화면', () => viewport.resize(DESKTOP)],
  ])('%s에는 없다', (_name, change) => {
    change()
    renderRoom()
    expect(suggestionLabels()).toEqual(expect.arrayContaining(['들쥐', '타이', '단검']))
    expect(suggestionLabels().join()).not.toContain('›')

    write('공격 들쥐')
    fireEvent.submit(input())

    expect(suggestionLabels()).toContain('들쥐 공격')
    expect(suggestionLabels().join()).not.toContain('›')
  })

  it('주된 입력이 마우스로 바뀌면 사라진다', () => {
    renderRoom()
    expect(suggestionLabels()).toEqual(MARKED_BLANK)

    viewport.setCoarse(false)

    expect(suggestionLabels()).toEqual(BLANK)
  })
})

describe('App 맞는 이름이 더 있다는 안내', () => {
  const MORE_HINT = '더 있습니다. 이름을 더 써 주세요'
  const FIVE = ['가재', '가물치', '가오리', '가자미', '가마귀']
  const SIX = [...FIVE, '가시']
  const renderCreatures = (names: readonly string[], ...events: readonly unknown[]) =>
    renderRoom(roomEvent(makeRoom({ creatures: makeCreatures(names) })), ...events)
  const queryHint = () => screen.queryByText(MORE_HINT)

  it('터치 화면에서 맞는 이름이 여섯이면 이름 버튼 뒤에 있다', () => {
    renderCreatures(SIX)
    openAndWrite('가')
    expect(queryHint()).toBeNull()

    tap('닫기')

    expect(suggestionLabels()).toEqual(expect.arrayContaining(FIVE.map((name) => `${name}›`)))
    expect(queryGroup('이어 쓸 말')).toHaveTextContent(`가마귀›${MORE_HINT}`)
  })

  it('맞는 이름이 다섯이면 없다', () => {
    renderCreatures(FIVE)
    openAndWrite('가')
    tap('닫기')

    expect(suggestionLabels()).toEqual(expect.arrayContaining(FIVE.map((name) => `${name}›`)))
    expect(queryHint()).toBeNull()
  })

  it('입력줄이 비었으면 대상이 많아도 없다', () => {
    renderCreatures(SIX)
    expect(queryHint()).toBeNull()
  })

  it('한 줄 대화의 답에는 없다', () => {
    renderCreatures(SIX, { type: 'family:composing', step: 'leave' })
    write('가')

    expect(queryGroup('이어 쓸 말')).toBeInTheDocument()
    expect(queryHint()).toBeNull()
  })

  it.each<[string, () => void]>([
    ['마우스로 쓰는 좁은 창', () => viewport.setCoarse(false)],
    ['넓은 화면', () => viewport.resize(DESKTOP)],
  ])('%s에는 여섯이어도 없다', (_name, change) => {
    change()
    renderCreatures(SIX)
    write('가')

    expect(suggestionLabels()).toEqual(expect.arrayContaining(FIVE))
    expect(queryHint()).toBeNull()
  })

  it('주된 입력이 마우스로 바뀌면 사라진다', () => {
    renderCreatures(SIX)
    openAndWrite('가')
    tap('닫기')
    expect(queryHint()).toBeInTheDocument()

    viewport.setCoarse(false)

    expect(suggestionLabels()).toEqual(expect.arrayContaining(FIVE))
    expect(queryHint()).toBeNull()
  })
})

const MORE = '더 보기'
const DIALOG = S['family:composing']
const LEAVE = { type: 'family:leave' }
const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)

/** 타이와 단검이 함께 있는 방. 몬스터가 둘이면 대상이 넷이다. */
const roomWith = (...creatures: readonly string[]) =>
  roomEvent(makeRoom({ occupants: [SELF, TAI], creatures: makeCreatures(creatures) }))
const FOUR = roomWith('들쥐', '늑대')
/** 대상이 넷이고 앞의 이벤트에서 700ms가 넘게 지난 화면. */
const renderFour = (...events: readonly unknown[]) => {
  const world = renderRoom(FOUR, ...events)
  wait(1000)
  return world
}

const roomPanel = () => {
  const panel = document.getElementById('room-panel')
  if (panel === null) throw new Error('방 패널이 없다')
  return panel
}
/** 방 패널의 버튼. 같은 이름이 여럿이면 첫째다. */
const panelButton = (name: string | RegExp) => {
  const [first] = within(roomPanel()).getAllByRole('button', { name })
  if (first === undefined) throw new Error('방 패널에 버튼이 없다')
  return first
}
/** 휴대폰의 연속 탭은 탭마다 detail이 1이다. */
const tapPanel = (name: string | RegExp) => fireEvent.click(panelButton(name), { detail: 1 })

const NORTH = /^북, /
const ATTACK_FRAME = { type: 'combat:attack', instanceId: 'm0' }

describe('App 터치 화면의 `더 보기`', () => {
  alignClocks(1_000_000)

  it('방의 대상이 셋이면 없고, 넷이면 이름 뒤이고 숨어 앞에 있다', () => {
    const { socket } = renderRoom()
    expect(queryButton(MORE)).toBeNull()

    emit(socket, FOUR)

    const names = ['들쥐›', '늑대›', '타이›']
    const labels = ['도망', '봐', '소지품', '도움말', ...names, '더 보기›', '숨어']
    expect(suggestionLabels()).toEqual(labels)
    expect(queryInput()).toBeNull()
  })

  it('누르면 명령을 보내지 않고 방 패널을 열어 초점을 옮기며, 닫으면 초점이 메뉴로 간다', () => {
    const { frames } = renderFour()
    expect(roomPanel()).not.toBeVisible()

    tap(MORE)
    expect(roomPanel()).toBeVisible()
    expect(roomPanel()).toHaveFocus()
    expect(frames()).toEqual([])

    wait(700)
    tapPanel('닫기')
    expect(roomPanel()).not.toBeVisible()
    expect(menuButton()).toHaveFocus()
  })

  it('미연결이어도 열린다', () => {
    const { socket } = renderFour()
    disconnect(socket)
    expect(button('숨어')).toBeDisabled()

    tap(MORE)

    expect(roomPanel()).toBeVisible()
  })

  it.each<[string, () => void]>([
    ['상품을 고른 동안', () => tap('단검 30냥')],
    ['이름을 고른 뒤', () => tap('들쥐')],
    ['입력하는 동안', () => tap('입력')],
    [
      '모르는 명령을 보낸 뒤',
      () => {
        openAndWrite('공격 들쥐')
        tap('보내기')
        tap('닫기')
      },
    ],
    ['마우스로 쓰는 좁은 창', () => viewport.setCoarse(false)],
    ['넓은 화면', () => viewport.resize(DESKTOP)],
  ])('%s에는 없다', (_name, change) => {
    renderFour(SHOP)
    expect(button(MORE)).toBeInTheDocument()

    change()

    expect(queryButton(MORE)).toBeNull()
  })

  it.each([
    ['한 줄 대화', DIALOG],
    ['글쓰기', { type: 'mail:composing', recipient: '나래' }],
  ])('%s 중에는 없다', (_name, event) => {
    const { socket } = renderFour()
    expect(button(MORE)).toBeInTheDocument()

    emit(socket, event)

    expect(queryButton(MORE)).toBeNull()
  })
})

describe('App `더 보기`로 연 방 패널의 누름', () => {
  alignClocks(1_000_000)

  it.each<[string, string | RegExp]>([
    ['공격', '공격'],
    ['주워', '주워'],
    ['출구', NORTH],
    ['닫기', '닫기'],
  ])('699ms에 %s에 떨어진 둘째 탭은 버린다', (_name, target) => {
    const { frames } = renderFour()
    tap(MORE)

    wait(699)
    tapPanel(target)

    expect(frames()).toEqual([])
    expect(roomPanel()).toBeVisible()
  })

  it('쉬지 않고 두드리는 동안에는 계속 버리고, 700ms를 쉬면 공격이 나간다', () => {
    const { frames } = renderFour()
    tap(MORE)

    for (let i = 0; i < 15; i += 1) {
      wait(100)
      tapPanel('공격')
    }
    for (const target of ['주워', NORTH, '닫기', '공격']) {
      wait(699)
      tapPanel(target)
    }
    expect(frames()).toEqual([])
    expect(roomPanel()).toBeVisible()

    wait(700)
    tapPanel('공격')
    expect(frames()).toEqual([ATTACK_FRAME])
  })

  it('키보드로 누른 공격은 바로 나간다', async () => {
    const { user, frames } = renderFour()
    tap(MORE)

    wait(100)
    act(() => panelButton('공격').focus())
    await user.keyboard('{Enter}')

    expect(frames()).toEqual([ATTACK_FRAME])
  })

  it('메뉴의 방으로 열면 공격과 닫기가 바로 눌린다', () => {
    const { frames } = renderFour()
    pickMenu('방')

    tapPanel('공격')
    expect(frames()).toEqual([ATTACK_FRAME])

    tapPanel('닫기')
    expect(roomPanel()).not.toBeVisible()
  })

  it('`더 보기`로 연 뒤 바로 닫고 메뉴로 다시 열면 바로 눌린다', async () => {
    const { user, frames } = renderFour()
    tap(MORE)
    await user.keyboard('{Escape}')
    pickMenu('방')

    tapPanel('공격')

    expect(frames()).toEqual([ATTACK_FRAME])
  })
})

describe('App 다른 것을 두드리던 손가락과 `더 보기`', () => {
  alignClocks(1_000_000)

  /** 막힌 누름에서 700ms를 쉬어야 패널이 열린다. */
  const expectOpensAfterRest = () => {
    wait(699)
    tap(MORE)
    expect(roomPanel()).not.toBeVisible()

    wait(700)
    tap(MORE)
    expect(roomPanel()).toBeVisible()
  }

  it('키보드가 내려가 줄이 돌아온 직후에는 열리지 않는다', () => {
    const visible = stubVisualViewport(664)
    renderFour()
    tap('입력')
    visible.change({ height: 450 })
    wait(5000)
    visible.change({ height: 664 })
    expect(queryInput()).toBeNull()

    expectOpensAfterRest()
  })

  it('한 줄 대화가 끝난 직후에는 열리지 않는다', () => {
    const { frames } = renderFour(DIALOG)
    write('예')
    tap('보내기')
    expect(frames()).toEqual([LEAVE])

    expectOpensAfterRest()
  })

  it('처치한 뒤 싸움 버튼을 누르던 자리로 왔으면 두드리는 동안 열리지 않는다', () => {
    const { socket, frames } = renderFour({
      type: 'combat:state',
      fighting: true,
      opponentIds: ['m0'],
    })
    tap('들쥐 공격')
    expect(frames()).toEqual([ATTACK_FRAME])
    emit(socket, { type: 'combat:state', fighting: false, opponentIds: [] })
    emit(socket, roomWith('늑대', '해적'))
    for (let i = 0; i < 15; i += 1) {
      wait(100)
      tap(MORE)
    }
    expect(roomPanel()).not.toBeVisible()

    expectOpensAfterRest()
  })
})
