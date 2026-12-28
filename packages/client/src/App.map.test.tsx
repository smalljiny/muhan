import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { FOUNTAIN, mapEvent } from './test/mapFixtures.testutil'
import {
  commandTexts,
  disconnect,
  gameLog,
  input,
  OPTIONS,
  renderWith,
  SHOP,
} from './test/optionsTable.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import { MAP_ANSWER_TIMEOUT_MS } from './transport/mapState'

// 지역 지도를 열고 닫기(region-map-exploration 스펙 §3.6). 그림의 내용은 RegionMap.test.tsx가 본다.

const REFUSED_TEXT = '그런 지역은 알지 못합니다.'
const RATE_LIMITED = { type: 'error', code: 'rate_limited', message: '잠시 후 다시 시도하세요.' }

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const map = () => screen.queryByRole('region', { name: '지역 지도' })
const openMap = () => screen.getByRole('region', { name: '지역 지도' })
const mapButton = () => screen.getByRole('button', { name: '지도' })
const closeButton = () => within(openMap()).getByRole('button', { name: '닫기' })
const hereId = () => openMap().querySelector('[data-here]')?.getAttribute('data-room-id')

function renderGame() {
  const world = renderWith()
  const { user, socket, frames } = world
  const requestIds = () =>
    (frames() as { type: string; id: string }[])
      .filter(({ type }) => type === 'map:view')
      .map(({ id }) => id)
  const requests = () => requestIds().length
  const byCommand = async () => {
    await user.type(input(), '지도{Enter}')
  }
  const byButton = () => user.click(mapButton())
  const answer = (...args: Parameters<typeof mapEvent>) => emit(socket, mapEvent(...args))
  /** 몇 번째 청을 거부한다. 정하지 않으면 마지막 청이다. */
  const refuse = (index = -1) =>
    emit(socket, {
      type: 'error',
      code: 'rule_rejected',
      message: REFUSED_TEXT,
      correlationId: requestIds().at(index),
    })
  return { ...world, requests, byCommand, byButton, answer, refuse }
}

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

describe('App 지역 지도에 가려진 곳', () => {
  const tabGroup = () => screen.getByRole('group', { name: '보기' })
  /** 로그와 탭에서 Tab으로 갈 수 있는 요소. */
  const tabStops = () =>
    [tabGroup(), gameLog()]
      .flatMap((it) => [it, ...it.querySelectorAll<HTMLElement>('button, [tabindex]')])
      .filter((it) => it.tabIndex >= 0 && it.closest('[inert]') === null)

  it('열려 있는 동안 Tab으로 가지 않고, 그 사이 온 표도 그렇고, 닫으면 돌아온다', async () => {
    localStorage.clear()
    const { user, socket, byButton, answer } = renderGame()
    emit(socket, SHOP)
    const before = tabStops()
    // 탭 셋, 로그, 상품 하나, 처음 안내의 `다시 보지 않기`다.
    expect(before).toHaveLength(6)
    await byButton()
    answer()
    expect(tabStops()).toEqual([])

    emit(socket, OPTIONS)
    expect(tabStops()).toEqual([])

    await user.keyboard('{Escape}')
    expect(tabStops()).toEqual(expect.arrayContaining(before))
    expect(tabStops().length).toBeGreaterThan(before.length)
  })

  it('로그는 막지 않아 그 사이 온 줄도 읽힌다', async () => {
    const { socket, byButton, answer } = renderGame()
    await byButton()
    answer()

    emit(socket, SHOP)

    expect(gameLog().closest('[inert]')).toBeNull()
    expect(within(gameLog()).getByText('단검')).toBeInTheDocument()
  })

  it('좁은 화면에서 연 방 패널은 지도가 열린 동안 감추고, 닫으면 다시 보인다', async () => {
    vi.unstubAllGlobals()
    stubViewport(390)
    const { user, byButton, answer } = renderGame()
    const panel = () => document.getElementById('room-panel')
    await user.click(screen.getByRole('button', { name: '방' }))
    await byButton()
    expect(panel()).toBeVisible()
    answer()
    expect(panel()).not.toBeVisible()
    expect(openMap()).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(panel()).toBeVisible()
    expect(mapButton()).toHaveFocus()
  })

  it('좁은 화면에서 감춘 방 패널을 초점 없이 `방`을 눌러 열어도 지도를 닫고 보인다', async () => {
    vi.unstubAllGlobals()
    stubViewport(390)
    const { user, byButton, answer } = renderGame()
    await user.click(screen.getByRole('button', { name: '방' }))
    await byButton()
    answer()

    // 누른 버튼에 초점을 주지 않는 브라우저를 흉내 낸다.
    fireEvent.click(screen.getByRole('button', { name: '방' }))

    expect(map()).toBeNull()
    expect(document.getElementById('room-panel')).toBeVisible()
  })

  it.each([
    ['방', 'room-panel'],
    ['나 · 소지품', 'self-panel'],
  ])('좁은 화면에서 `%s` 패널을 열면 지도를 닫고 초점은 패널에 둔다', async (name, id) => {
    vi.unstubAllGlobals()
    stubViewport(390)
    const { user, byCommand, answer } = renderGame()
    await byCommand()
    answer()
    expect(map()).not.toBeNull()

    await user.click(screen.getByRole('button', { name }))

    expect(map()).toBeNull()
    expect(document.getElementById(id)).toHaveFocus()
  })

  it('답을 기다리는 사이 패널을 열어도 답이 오면 연다', async () => {
    vi.unstubAllGlobals()
    stubViewport(390)
    const { user, byCommand, answer } = renderGame()
    await byCommand()
    await user.click(screen.getByRole('button', { name: '방' }))

    answer()

    expect(openMap()).toHaveFocus()
  })

  it('넓은 화면의 방 패널은 가리지 않으므로 감추지 않는다', async () => {
    const { byButton, answer } = renderGame()
    await byButton()
    answer()

    expect(document.getElementById('room-panel')).toBeVisible()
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
  it('거부가 오면 열지 않고 배너를 보이고, 다시 청할 수 있다', async () => {
    const { byButton, answer, requests, refuse } = renderGame()
    await byButton()

    refuse()

    expect(map()).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSED_TEXT)

    // 청하지 않았는데 온 답으로는 열지 않는다.
    answer()
    expect(map()).toBeNull()

    await byButton()
    expect(requests()).toBe(2)
    answer()
    expect(map()).not.toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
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
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSED_TEXT)
  })
})

describe('App 지역 지도의 앞의 답을 잃었을 때', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms)
    })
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
