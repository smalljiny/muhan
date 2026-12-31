import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SETTLE_MS } from './components/useRegionMap'
import { emit } from './test/appHarness.testutil'
import { FOUNTAIN, RATE_LIMITED, streetMapEvent } from './test/mapFixtures.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import { commandTexts, disconnect, gameLog, input } from './test/optionsTable.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import {
  REFUSED_TEXT,
  map,
  openMap,
  mapButton,
  mapOverlays,
  closeButton,
  hereId,
  renderGame,
  STREET,
  MARKET,
  picker,
  useFakeClock,
  pick,
} from './test/regionMapApp.testutil'
import { stubViewport } from './test/viewport.testutil'
import { MAP_ANSWER_TIMEOUT_MS } from './transport/mapState'

// 지역 지도를 열고 닫기(region-map-exploration 스펙 §3.6). 그림의 내용은 RegionMap.test.tsx가,
// 지역을 바꾸는 것은 App.mapRegions.test.tsx가, 가려진 곳은 App.mapCovered.test.tsx가 본다.

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const OPENERS = [
  ['버튼', 'byButton', mapButton],
  ['명령', 'byCommand', input],
] as const

describe('App 지역 지도 열고 닫기', () => {
  it.each(OPENERS)('%s으로 청한 답이 오면 열고 초점을 지도로 옮긴다', async (_name, open) => {
    const world = renderGame()
    await world[open]()
    expect(world.requests()).toBe(1)
    expect(commandTexts()).toEqual(['지도'])
    expect(map()).toBeNull()

    world.answer()

    expect(openMap()).toHaveFocus()
    expect(gameLog()).toBeInTheDocument()
  })

  it.each(OPENERS)('%s으로 연 지도를 `닫기`로 닫으면 연 요소에 초점이 있다', async (...args) => {
    const [, open, opener] = args
    const world = renderGame()
    await world[open]()
    world.answer()

    await world.user.click(closeButton())

    expect(map()).toBeNull()
    expect(opener()).toHaveFocus()
  })

  describe.each(OPENERS)('%s으로 연 뒤 Esc', (_name, open, opener) => {
    it.each<[string, () => HTMLElement]>([
      ['지도', openMap],
      ['로그', gameLog],
      ['머리글', () => screen.getByRole('button', { name: '설정' })],
      ['입력줄', input],
    ])('초점이 %s에 있어도 한 번에 닫고 연 요소로 돌아간다', async (_place, focused) => {
      const world = renderGame()
      await world[open]()
      world.answer()
      act(() => focused().focus())

      await world.user.keyboard('{Escape}')

      expect(map()).toBeNull()
      expect(opener()).toHaveFocus()
    })
  })

  it('Esc로 닫아도 입력줄에 쓰던 글은 남고, 다시 누르면 그 글을 지운다', async () => {
    const { user, byButton, answer } = renderGame()
    await byButton()
    answer()
    await user.type(input(), '사과')

    await user.keyboard('{Escape}')
    expect(map()).toBeNull()
    expect(input()).toHaveValue('사과')

    act(() => input().focus())
    await user.keyboard('{Escape}')
    expect(input()).toHaveValue('')
  })

  it.each([{ isComposing: true }, { keyCode: 229 }])(
    '한글을 조합하는 중의 Esc(%o)로는 닫지 않는다',
    async (composing) => {
      const { byButton, answer } = renderGame()
      await byButton()
      answer()

      fireEvent.keyDown(input(), { key: 'Escape', ...composing })

      expect(map()).not.toBeNull()
    },
  )

  it('연 버튼이 사라졌으면 닫을 때 입력줄로 옮긴다', async () => {
    const { user, byButton, answer } = renderGame()
    await byButton()
    answer()
    mapButton().remove()

    await user.keyboard('{Escape}')

    expect(input()).toHaveFocus()
  })

  it('답을 기다리는 사이 글을 쓰기 시작했으면 초점을 가져가지 않는다', async () => {
    const { user, byCommand, answer } = renderGame()
    await byCommand()
    await user.type(input(), '북')

    answer()

    expect(map()).not.toBeNull()
    expect(input()).toHaveFocus()
    expect(input()).toHaveValue('북')
  })

  it('답을 기다리는 사이 초점을 다른 곳으로 옮겼으면 가져가지 않는다', async () => {
    const { byButton, answer } = renderGame()
    await byButton()
    const options = screen.getByRole('button', { name: '설정' })
    act(() => options.focus())

    answer()

    expect(options).toHaveFocus()
  })

  it.each<[string, () => HTMLElement]>([
    ['로그', gameLog],
    ['보기 탭', () => screen.getByRole('button', { name: '전투' })],
  ])('답을 기다리는 사이 %s로 옮긴 초점은 지도에 가려지므로 지도로 옮긴다', async (...args) => {
    const [, covered] = args
    const { byButton, answer } = renderGame()
    await byButton()
    act(() => covered().focus())

    answer()

    expect(openMap()).toHaveFocus()
  })

  it('좁은 화면에서 연 방 패널은 Esc로 지도를 닫아도 남는다', async () => {
    vi.unstubAllGlobals()
    stubViewport(390)
    const { user, byButton, answer } = renderGame()
    await user.click(screen.getByRole('button', { name: '방' }))
    await byButton()
    answer()

    await user.keyboard('{Escape}')
    expect(map()).toBeNull()
    expect(document.getElementById('room-panel')).toBeVisible()
    expect(mapButton()).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(document.getElementById('room-panel')).not.toBeVisible()
  })
})

describe('App 지역 지도를 닫은 Esc를 누르고 있을 때', () => {
  const held = () => fireEvent.keyDown(input(), { key: 'Escape', repeat: true })

  async function closeByEscape() {
    const world = renderGame()
    await world.byButton()
    world.answer()
    await world.user.type(input(), '사과')
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(map()).toBeNull()
    return world
  }

  it('거듭 난 Esc는 입력줄의 글을 지우지 않고, 뗀 뒤에 다시 누르면 지운다', async () => {
    await closeByEscape()

    held()
    held()
    expect(input()).toHaveValue('사과')

    fireEvent.keyUp(input(), { key: 'Escape' })
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(input()).toHaveValue('')
  })

  it('거듭 난 Esc는 좁은 화면에서 연 방 패널을 닫지 않는다', async () => {
    vi.unstubAllGlobals()
    stubViewport(390)
    const { user, byButton, answer } = renderGame()
    await user.click(screen.getByRole('button', { name: '방' }))
    await byButton()
    answer()
    fireEvent.keyDown(openMap(), { key: 'Escape' })

    fireEvent.keyDown(mapButton(), { key: 'Escape', repeat: true })

    expect(document.getElementById('room-panel')).toBeVisible()
  })

  it.each<[string, () => void]>([
    ['뗀 것', () => fireEvent.keyUp(input(), { key: 'Escape' })],
    ['창이 초점을 잃은 것', () => fireEvent.blur(window)],
    ['새로 누른 것', () => fireEvent.keyDown(mapButton(), { key: 'Escape' })],
  ])('%s을 보면 그만 막는다', async (_name, release) => {
    await closeByEscape()

    act(release)
    held()

    expect(input()).toHaveValue('')
  })

  it('다른 키는 막지 않고, 그 키를 떼도 계속 막는다', async () => {
    const { user } = await closeByEscape()

    await user.type(input(), '물')
    held()

    expect(input()).toHaveValue('사과물')
  })
})

describe('App 지역 지도의 답', () => {
  it('거부가 오면 열지 않고 로그에 까닭을 남기고, 다시 청할 수 있다', async () => {
    const { byButton, answer, requests, refuse } = renderGame()
    await byButton()

    refuse()

    expect(map()).toBeNull()
    expect(noticeTexts()).toEqual([REFUSED_TEXT])

    // 청하지 않았는데 온 답으로는 열지 않는다.
    answer()
    expect(map()).toBeNull()

    await byButton()
    expect(requests()).toBe(2)
    answer()
    expect(map()).not.toBeNull()
    expect(mapOverlays()).toEqual([])
  })

  it('다른 명령이 거부돼도 기다리던 답으로 연다', async () => {
    const { socket, byButton, answer } = renderGame()
    await byButton()
    emit(socket, { type: 'error', code: 'rule_rejected', message: '그런 것은 없습니다.' })

    answer()

    expect(map()).not.toBeNull()
  })

  it('다른 명령이 너무 빨라 버려져도 기다리던 답으로 연다', async () => {
    const { socket, byButton, answer } = renderGame()
    await byButton()
    emit(socket, RATE_LIMITED)
    expect(map()).toBeNull()

    answer()

    expect(openMap()).toHaveFocus()
  })

  it('버려진 것이 지도였으면 다시 눌러 청할 수 있다', async () => {
    const { socket, byButton, answer, requests } = renderGame()
    await byButton()
    emit(socket, RATE_LIMITED)

    await byButton()
    expect(requests()).toBe(2)
    answer()

    expect(map()).not.toBeNull()
  })

  it('버려진 명령이 있은 뒤에 Esc로 그만두면 뒤에 온 답으로 열지 않는다', async () => {
    const { user, socket, byButton, answer } = renderGame()
    await byButton()
    emit(socket, RATE_LIMITED)
    await user.keyboard('{Escape}')

    answer()

    expect(map()).toBeNull()
  })

  it('앞의 청의 늦은 거부는 새로 청한 지도를 막지 않는다', async () => {
    const { socket, byButton, answer, refuse } = renderGame()
    await byButton()
    emit(socket, RATE_LIMITED)
    await byButton()

    refuse(0)
    answer()

    expect(map()).not.toBeNull()
  })

  it('답을 기다리는 동안 거듭 청해도 한 번만 보낸다', async () => {
    const { byButton, byCommand, answer, requests } = renderGame()
    await byButton()
    await byButton()
    await byCommand()
    expect(requests()).toBe(1)

    answer()
    expect(map()).not.toBeNull()
    expect(requests()).toBe(1)
  })

  it('답이 오기 전에 Esc로 그만두면 뒤에 온 답으로 열지 않는다', async () => {
    const { user, byButton, answer } = renderGame()
    await byButton()
    await user.keyboard('{Escape}')

    answer()

    expect(map()).toBeNull()
    expect(mapButton()).toHaveFocus()
  })

  it('열린 채 다시 청하고 닫으면 뒤에 온 답으로 다시 열지 않는다', async () => {
    const { user, byButton, byCommand, answer, requests } = renderGame()
    await byButton()
    answer()
    await byCommand()
    expect(requests()).toBe(2)
    await user.keyboard('{Escape}')

    answer()

    expect(map()).toBeNull()
  })

  it('닫자마자 다시 열면 앞의 답으로 열지 않고, 그 답이 온 뒤에 청한 새 답으로 연다', async () => {
    const { user, byButton, answer, requests } = renderGame()
    await byButton()
    await user.keyboard('{Escape}')
    await byButton()
    expect(requests()).toBe(1)

    answer()
    expect(map()).toBeNull()
    await waitFor(() => expect(requests()).toBe(2))

    answer({}, FOUNTAIN)
    expect(hereId()).toBe(String(FOUNTAIN))
    // 버튼은 두 번 눌렀고, 보낸 것마다 한 줄이다.
    expect(commandTexts()).toEqual(['지도', '지도'])
  })

  it('다시 연 청의 차례를 기다리다 그만두면 새로 청하지 않는다', async () => {
    const { user, byButton, answer, requests } = renderGame()
    await byButton()
    await user.keyboard('{Escape}')
    await byButton()
    await user.keyboard('{Escape}')

    answer()

    expect(requests()).toBe(1)
    expect(map()).toBeNull()
  })

  it('앞의 답이 거부여도 다시 연 청을 보낸다', async () => {
    const { user, byCommand, answer, requests, refuse } = renderGame()
    await byCommand()
    await user.keyboard('{Escape}')
    await byCommand()

    refuse()
    expect(requests()).toBe(2)
    answer()

    expect(map()).not.toBeNull()
    // 명령은 친 때에 이미 남겼다.
    expect(commandTexts()).toEqual(['지도', '지도'])
  })

  it('열린 채 다시 청한 답은 지도를 바꾸고, 거부는 지도를 그대로 둔다', async () => {
    const { byButton, byCommand, answer, refuse } = renderGame()
    await byButton()
    answer()
    await byCommand()
    answer({}, FOUNTAIN)
    expect(hereId()).toBe(String(FOUNTAIN))

    await byCommand()
    refuse()

    expect(hereId()).toBe(String(FOUNTAIN))
    expect(mapOverlays()).toEqual([{ role: null, text: REFUSED_TEXT }])
    expect(noticeTexts()).toEqual([REFUSED_TEXT])
  })
})

describe('App 지역 지도의 앞의 답을 잃었을 때', () => {
  const wait = useFakeClock()
  const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' })

  /** 청하고 그만둔 뒤 3초 지나 다시 청해, 앞의 답을 기다리게 한다. */
  function reopen() {
    const world = renderGame()
    fireEvent.click(mapButton())
    escape()
    wait(3000)
    fireEvent.click(mapButton())
    expect(world.requests()).toBe(1)
    return world
  }

  it('남은 시간이 지나면 저절로 다시 청해 연다', () => {
    const { answer, requests } = reopen()

    wait(MAP_ANSWER_TIMEOUT_MS - 3000 - 1)
    expect(requests()).toBe(1)
    wait(1)
    expect(requests()).toBe(2)

    answer()
    expect(map()).not.toBeNull()
  })

  it.each<[string, (world: ReturnType<typeof renderGame>) => void]>([
    ['그만두면', escape],
    ['끊기면', ({ socket }) => disconnect(socket)],
    ['화면이 사라지면', () => cleanup()],
  ])('기다리다 %s 청하지 않는다', (_name, stop) => {
    const world = reopen()

    stop(world)
    wait(MAP_ANSWER_TIMEOUT_MS)

    expect(world.requests()).toBe(1)
  })
})

describe('App 지역 지도를 닫는 다른 일', () => {
  it('연결이 끊기면 닫고, 지도에 있던 초점을 입력줄로 옮긴다', async () => {
    const { socket, byButton, answer } = renderGame()
    await byButton()
    answer()

    disconnect(socket)

    expect(map()).toBeNull()
    expect(mapButton()).toBeDisabled()
    expect(input()).toHaveFocus()
  })

  it('답을 기다리다 끊기면 이어진 뒤에 온 답으로 열지 않는다', async () => {
    const { user, socket, byButton, answer } = renderGame()
    await byButton()
    disconnect(socket)
    await user.click(screen.getByRole('button', { name: '재연결' }))
    emit(socket, { type: 'session:resumed', characterId: 'c1' })
    expect(mapButton()).toBeEnabled()

    answer()

    expect(map()).toBeNull()
  })

  it('다른 캐릭터로 바뀌면 닫는다', async () => {
    const { socket, byButton, answer } = renderGame()
    await byButton()
    answer()

    emit(socket, { type: 'session:entered', characterId: 'c2' })

    expect(map()).toBeNull()
  })

  it('글쓰기 칸이 열리면 닫고 초점은 칸에 둔다. 그동안 `지도`는 누를 수 없다', async () => {
    const { user, socket, byButton, answer } = renderGame()
    await byButton()
    answer()

    emit(socket, { type: 'mail:composing', recipient: '철수' })

    expect(map()).toBeNull()
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveFocus()
    expect(mapButton().closest('[inert]')).not.toBeNull()

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(map()).toBeNull()
  })

  it('방이 바뀌어도 열려 있다', async () => {
    const { socket, byButton, answer } = renderGame()
    await byButton()
    answer()

    emit(socket, roomEvent(makeRoom({ roomId: 2 })))

    expect(map()).not.toBeNull()
  })
})

describe('App 지역 지도를 연 사이 방이 바뀔 때', () => {
  const wait = useFakeClock()
  const settle = () => wait(SETTLE_MS)

  function renderOpen() {
    const world = renderGame()
    fireEvent.click(mapButton())
    world.answer()
    expect(world.requests()).toBe(1)
    return world
  }

  it('보던 지역을 한 번 다시 청하고, 로그에 `지도`를 더하지 않는다', () => {
    const { enterRoom, answer, regions } = renderOpen()
    enterRoom(2)
    settle()
    expect(regions()).toEqual([undefined, MARKET])

    answer({}, FOUNTAIN)
    wait(MAP_ANSWER_TIMEOUT_MS * 2)

    expect(hereId()).toBe(String(FOUNTAIN))
    expect(regions()).toEqual([undefined, MARKET])
    expect(commandTexts()).toEqual(['지도'])
  })

  it('바꿔 보던 지역이면 그 지역을 청한다', () => {
    const { socket, enterRoom, regions } = renderOpen()
    pick(STREET)
    settle()
    emit(socket, streetMapEvent())
    enterRoom(2)
    settle()
    expect(regions()).toEqual([undefined, STREET, STREET])
  })

  it('같은 방의 갱신과 닫힌 동안에는 청하지 않는다', () => {
    const { enterRoom, requests } = renderOpen()
    enterRoom(1)
    wait(MAP_ANSWER_TIMEOUT_MS * 2)
    expect(requests()).toBe(1)

    fireEvent.keyDown(document.body, { key: 'Escape' })
    enterRoom(2)
    wait(MAP_ANSWER_TIMEOUT_MS * 2)
    expect(requests()).toBe(1)
  })

  it('잇달아 옮기는 동안에는 기다리고, 멈춘 뒤 한 번만 청한다', () => {
    const { enterRoom, requests } = renderOpen()
    for (let roomId = 2; roomId < 12; roomId += 1) {
      enterRoom(roomId)
      wait(SETTLE_MS - 1)
    }
    expect(requests()).toBe(1)
    wait(1)
    expect(requests()).toBe(2)
  })

  it('답을 기다리는 사이 또 옮기면 겹쳐 청하지 않고, 답이 온 뒤 한 번 더 청한다', () => {
    const { enterRoom, answer, requests } = renderOpen()
    enterRoom(2)
    settle()
    enterRoom(3)
    enterRoom(2)
    wait(SETTLE_MS * 4)
    expect(requests()).toBe(2)

    answer()
    settle()
    expect(requests()).toBe(3)

    answer()
    wait(MAP_ANSWER_TIMEOUT_MS * 2)
    expect(requests()).toBe(3)
  })

  it('여는 답을 기다리는 사이 옮겼으면, 열고 나서 다시 청한다', () => {
    const { enterRoom, answer, regions } = renderGame()
    fireEvent.click(mapButton())
    enterRoom(2)
    wait(SETTLE_MS * 4)
    expect(regions()).toEqual([undefined])

    answer()
    settle()

    expect(regions()).toEqual([undefined, MARKET])
  })

  it('다시 청한 것이 버려졌으면 곧바로 되풀이하지 않고, 정한 시간 뒤에 청한다', () => {
    const { socket, enterRoom, requests } = renderOpen()
    enterRoom(2)
    settle()
    emit(socket, RATE_LIMITED)
    wait(MAP_ANSWER_TIMEOUT_MS - 1)
    expect(requests()).toBe(2)
    wait(1)
    expect(requests()).toBe(3)
  })

  it('보던 지역이 거부되면 지도를 그대로 두고 되풀이하지 않는다', () => {
    const { enterRoom, refuse, requests } = renderOpen()
    enterRoom(2)
    settle()
    refuse()
    wait(MAP_ANSWER_TIMEOUT_MS * 2)
    expect(map()).not.toBeNull()
    expect(requests()).toBe(2)
  })

  it('다른 지역을 청한 사이 옮겼는데 거부되면, 보던 지역을 다시 청한다', () => {
    const { enterRoom, refuse, regions } = renderOpen()
    enterRoom(2)
    pick(STREET)
    settle()
    refuse()
    settle()
    expect(regions()).toEqual([undefined, STREET, MARKET])
  })

  it('다시 청한 답을 기다리는 사이 고른 지역도 잃지 않는다', () => {
    const { enterRoom, answer, regions } = renderOpen()
    enterRoom(2)
    settle()
    pick(STREET)
    expect(regions()).toEqual([undefined, MARKET])
    expect(picker().value).toBe(String(STREET))

    answer()
    settle()
    expect(regions()).toEqual([undefined, MARKET, STREET])
  })

  it('고른 지역의 답이 오지 않으면 정한 시간 뒤에 다시 청한다', () => {
    const { regions } = renderOpen()
    pick(STREET)
    settle()
    wait(MAP_ANSWER_TIMEOUT_MS - 1)
    expect(regions()).toEqual([undefined, STREET])
    wait(1)
    expect(regions()).toEqual([undefined, STREET, STREET])
  })

  it('다시 받은 답은 지도 위의 거절 안내를 지우지 않는다', () => {
    const { socket, enterRoom, answer } = renderOpen()
    enterRoom(2)
    emit(socket, { type: 'error', code: 'rule_rejected', message: '문이 잠겨 있습니다.' })
    settle()
    answer()
    expect(mapOverlays()).toEqual([{ role: null, text: '문이 잠겨 있습니다.' }])
  })

  it('저절로 다시 청한 답을 잃어 한 번 더 청해도 지도 위의 거절 안내를 지우지 않는다', () => {
    const { socket, enterRoom, answer, regions } = renderOpen()
    enterRoom(2)
    emit(socket, { type: 'error', code: 'rule_rejected', message: '문이 잠겨 있습니다.' })
    settle()
    wait(MAP_ANSWER_TIMEOUT_MS)
    expect(regions()).toEqual([undefined, MARKET, MARKET])
    answer()
    expect(mapOverlays()).toEqual([{ role: null, text: '문이 잠겨 있습니다.' }])
  })

  it('옮긴 뒤 멈추기 전에 끊기면 청하지 않는다', () => {
    const { socket, enterRoom, requests } = renderOpen()
    enterRoom(2)
    disconnect(socket)
    wait(MAP_ANSWER_TIMEOUT_MS)
    expect(requests()).toBe(1)
  })
})
