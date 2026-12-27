import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SessionGate } from './session/SessionGate'
import { driveToSelecting, emit, hello, makeFakeSocket } from './test/appHarness.testutil'
import {
  chooseAll,
  CHOSEN,
  createButton,
  createHarness,
  listOf,
  nameInput,
  openCreate,
  radio,
  startButton,
  statValues,
} from './test/characterCreate.testutil'
import { disconnect } from './test/optionsTable.testutil'
import { stubSessionServer } from './test/sessionServer.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 만들기 화면을 열고 나가는 일과, 만들던 내용이 남거나 버려지는 때(character-create-screen 스펙 §3.4).

const LIMIT_TEXT = '캐릭터는 다섯까지 만들 수 있습니다. 새로 만들려면 먼저 캐릭터를 삭제하십시요.'

const selectHeading = () => screen.queryByRole('heading', { name: '누구로 들어가시겠습니까?' })
const createHeading = () => screen.queryByRole('heading', { name: '새 캐릭터' })
const backButton = () =>
  within(screen.getByRole('banner')).queryByRole('button', { name: '돌아가기' })

/** 이름과 라디오를 고르고, 능력치도 처음 값에서 바꾼다. */
const chooseEverything = async (user: UserEvent) => {
  await chooseAll(user)
  await user.click(screen.getByRole('button', { name: '지식 내리기' }))
}
const expectChosen = () => {
  expect(statValues()).toEqual(['12', '10', '12', '9', '10'])
  expect(nameInput()).toHaveValue('한별')
  for (const name of CHOSEN) expect(radio(name)).toBeChecked()
}
const expectEmpty = () => {
  expect(statValues()).toEqual(['12', '10', '12', '10', '10'])
  expect(nameInput()).toHaveValue('')
  expect(screen.getAllByRole('radio').some((it) => (it as HTMLInputElement).checked)).toBe(false)
}

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('만들기 화면을 열고 나가기', () => {
  it('서버에 알리지 않고 열리고, 초점이 제목으로 간다', async () => {
    const user = userEvent.setup()
    const { sentCount } = createHarness()
    expect(backButton()).toBeNull()
    const before = sentCount()

    await user.dblClick(createButton())

    expect(createHeading()).toHaveFocus()
    expect(selectHeading()).toBeNull()
    expect(sentCount()).toBe(before)
  })

  it('돌아가기를 누르면 고른 내용이 남고, 초점이 새 캐릭터 만들기로 간다', async () => {
    const user = userEvent.setup()
    createHarness()
    openCreate()
    await chooseEverything(user)

    await user.click(backButton()!)

    expect(selectHeading()).toBeInTheDocument()
    expect(backButton()).toBeNull()
    expect(createButton()).toHaveFocus()

    openCreate()
    expectChosen()
  })

  it('거부된 까닭도 돌아갔다 오면 남아 있고, 초점은 제목으로 간다', async () => {
    const user = userEvent.setup()
    const { socket } = createHarness()
    openCreate()
    await chooseEverything(user)
    await user.click(startButton())
    emit(socket(), { type: 'session:nameRejected', reason: 'taken' })

    await user.click(backButton()!)
    openCreate()

    expect(nameInput()).toBeInvalid()
    expect(createHeading()).toHaveFocus()
  })

  it('처음 선택 화면이 뜰 때는 초점을 가져가지 않는다', () => {
    createHarness()

    expect(document.body).toHaveFocus()
  })

  it('돌아온 뒤 재연결해서 선택 화면이 다시 떠도 초점을 가져가지 않는다', async () => {
    const user = userEvent.setup()
    const { socket } = createHarness()
    openCreate()
    await user.click(backButton()!)
    expect(createButton()).toHaveFocus()

    const reconnect = screen.getByRole('button', { name: '재연결' })
    await user.click(reconnect)
    driveToSelecting(socket())

    expect(selectHeading()).toBeInTheDocument()
    expect(reconnect).toHaveFocus()
  })

  it('재연결을 협상하는 동안 돌아가면, 선택 화면이 뜰 때 초점이 새 캐릭터 만들기로 간다', async () => {
    const user = userEvent.setup()
    const { socket } = createHarness()
    openCreate()
    fireEvent.click(screen.getByRole('button', { name: '재연결' }))
    hello(socket())

    await user.click(backButton()!)
    expect(document.body).toHaveFocus()
    emit(socket(), listOf(1))

    expect(createButton()).toHaveFocus()
  })
})

describe('재연결과 만들던 내용', () => {
  it('재연결하는 동안에도 만들기 화면이 남고, 쓰던 자리와 고른 내용이 그대로다', async () => {
    const user = userEvent.setup()
    const { socket } = createHarness()
    openCreate()
    await chooseEverything(user)
    await user.click(nameInput())
    const input = nameInput()

    disconnect(socket())
    fireEvent.click(screen.getByRole('button', { name: '재연결' }))
    hello(socket())
    expect(createHeading()).toBeInTheDocument()
    expect(screen.queryByText('연결 중…')).not.toBeInTheDocument()
    emit(socket(), listOf(2))

    expectChosen()
    expect(nameInput()).toBe(input)
    expect(input).toHaveFocus()
    expect(startButton()).not.toHaveAttribute('aria-disabled')
  })

  it.each(['session:entered', 'session:resumed'])(
    '%s로 게임에 들어간 뒤에는 만들던 내용이 남지 않는다',
    async (type) => {
      const user = userEvent.setup()
      const { socket } = createHarness()
      openCreate()
      await chooseEverything(user)
      await user.click(startButton())

      emit(socket(), { type, characterId: 'c9' })
      expect(screen.getByRole('log', { name: '기록' })).toBeInTheDocument()
      expect(backButton()).toBeNull()

      driveToSelecting(socket())
      expect(selectHeading()).toBeInTheDocument()
      openCreate()
      expectEmpty()
    },
  )

  it('다른 캐릭터로 들어가도 만들던 내용을 버린다', async () => {
    const user = userEvent.setup()
    const { socket } = createHarness()
    openCreate()
    await chooseEverything(user)
    await user.click(backButton()!)
    await user.click(screen.getByRole('button', { name: /^가람 Lv/ }))
    emit(socket(), { type: 'session:entered', characterId: 'c1' })

    driveToSelecting(socket())
    openCreate()

    expectEmpty()
  })

  it('로그아웃하고 다시 들어오면 만들던 내용이 남지 않는다', async () => {
    const user = userEvent.setup()
    const server = stubSessionServer()
    const sockets: SocketLike[] = []
    const socketFactory = () => {
      sockets.push(makeFakeSocket())
      return sockets.at(-1)!
    }
    render(<SessionGate socketFactory={socketFactory} />)
    await server.answer(true)
    driveToSelecting(sockets.at(-1)!)
    openCreate()
    await chooseEverything(user)

    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await server.respond(204)
    await user.click(screen.getByRole('button', { name: '개발용으로 들어가기' }))
    await server.respond(200, '{"ok":true}')
    await server.answer(true)
    driveToSelecting(sockets.at(-1)!)
    openCreate()

    expectEmpty()
  })
})

describe('만들어졌는데 들어가지 못했을 때', () => {
  /** 이미 있던 하나에 방금 만든 한별을 더한 목록. */
  const withCreated = () => {
    const { type, characters } = listOf(2)
    return { type, characters: [characters[0], { ...characters[1], name: '한별' }] }
  }
  const submitted = async () => {
    const user = userEvent.setup()
    const harness = createHarness()
    openCreate()
    await chooseEverything(user)
    await user.click(startButton())
    return { ...harness, user }
  }
  const expectCreated = () => {
    expect(selectHeading()).toBeInTheDocument()
    expect(createButton()).toHaveFocus()
    expect(screen.getByRole('button', { name: /^한별 Lv/ })).toBeInTheDocument()
    openCreate()
    expectEmpty()
  }

  it('서버가 새 목록과 오류를 보내면 선택 화면에서 새 캐릭터와 오류를 보인다', async () => {
    const { socket } = await submitted()

    emit(socket(), withCreated())
    emit(socket(), { type: 'error', code: 'internal', message: '서버 오류' })

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expectCreated()
  })

  it('답을 받기 전에 끊겼다가 다시 연결하면 선택 화면에서 새 캐릭터를 보인다', async () => {
    const { socket } = await submitted()

    disconnect(socket())
    fireEvent.click(screen.getByRole('button', { name: '재연결' }))
    hello(socket())
    emit(socket(), withCreated())

    expectCreated()
  })

  it('답을 받기 전에 끊긴 동안 이름을 고쳤어도, 다시 연결하면 새 캐릭터를 보인다', async () => {
    const { socket, user } = await submitted()

    disconnect(socket())
    await user.type(nameInput(), '빛')
    fireEvent.click(screen.getByRole('button', { name: '재연결' }))
    hello(socket())
    emit(socket(), withCreated())

    expectCreated()
  })

  it('실패했다는 답을 받고 이름을 고쳤으면, 앞 이름의 캐릭터가 목록에 생겨도 만들던 내용이 남는다', async () => {
    const { socket, user } = await submitted()
    emit(socket(), { type: 'error', code: 'internal', message: '서버 오류' })

    await user.type(nameInput(), '빛')
    disconnect(socket())
    fireEvent.click(screen.getByRole('button', { name: '재연결' }))
    hello(socket())
    emit(socket(), withCreated())

    expect(createHeading()).toBeInTheDocument()
    expect(nameInput()).toHaveValue('한별빛')
    for (const name of CHOSEN) expect(radio(name)).toBeChecked()
  })

  it.each<[string, (socket: () => SocketLike) => void]>([
    [
      '끊긴 동안 이름을 고치고, 다시 연결해 만들어지지 않은 것을 보았으면',
      (socket) => {
        fireEvent.click(screen.getByRole('button', { name: '재연결' }))
        driveToSelecting(socket(), listOf(1).characters)
      },
    ],
    [
      '답을 기다리는 동안 이름을 고치고 실패했다는 답을 받았으면',
      (socket) => emit(socket(), { type: 'error', code: 'internal', message: '서버 오류' }),
    ],
  ])('%s, 그 뒤 앞 이름의 캐릭터가 생겨도 만들던 내용이 남는다', async (name, settle) => {
    const { socket, user } = await submitted()
    if (name.startsWith('끊긴')) disconnect(socket())
    await user.type(nameInput(), '빛')

    settle(socket)
    emit(socket(), withCreated())

    expect(createHeading()).toBeInTheDocument()
    expect(nameInput()).toHaveValue('한별빛')
  })

  it('원래 있던 내 캐릭터와 이름이 같아 거부됐으면 만들기 화면에 남는다', async () => {
    const user = userEvent.setup()
    const { socket } = createHarness()
    openCreate()
    await chooseAll(user, '가람')
    await user.click(startButton())
    emit(socket(), { type: 'session:nameRejected', reason: 'taken' })

    disconnect(socket())
    fireEvent.click(screen.getByRole('button', { name: '재연결' }))
    driveToSelecting(socket(), listOf(1).characters)

    expect(createHeading()).toBeInTheDocument()
    expect(nameInput()).toHaveValue('가람')
  })
})

describe('자리가 없을 때', () => {
  it('선택 화면으로 돌아가 서버의 문구를 보이고, 하나를 지우면 이어서 만든다', async () => {
    const user = userEvent.setup()
    const { socket } = createHarness(4)
    openCreate()
    await chooseEverything(user)
    await user.click(startButton())

    emit(socket(), { type: 'error', code: 'rule_rejected', message: LIMIT_TEXT })
    emit(socket(), listOf(5))

    expect(selectHeading()).toHaveFocus()
    expect(screen.getByRole('alert')).toHaveTextContent(LIMIT_TEXT)
    expect(createButton()).toBeDisabled()

    // 자리가 나도 저절로 만들기 화면으로 가지 않는다.
    emit(socket(), listOf(4))
    expect(selectHeading()).toBeInTheDocument()
    openCreate()
    expectChosen()
  })
})
