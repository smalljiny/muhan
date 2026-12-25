import { StrictMode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { driveToEntered, emit, makeFakeSocket } from '../test/appHarness.testutil'
import { disconnect, gameLog, input } from '../test/optionsTable.testutil'
import { DEV, GOOGLE, stubSessionServer, type SessionServer } from '../test/sessionServer.testutil'
import { EVENT_LOG_LIMIT, type SocketLike } from '../transport/wsClient'
import { SessionGate } from './SessionGate'

// 로그인 여부를 먼저 묻는 게이트(google-login 스펙 §3.4). 구글로 로그인하는 동작은 GoogleLogin.test.tsx에 있다.

vi.mock('./loadGoogleSdk', () => ({
  loadGoogleSdk: () => Promise.resolve({ signIn: vi.fn(), signOut: vi.fn() }),
}))

const ASK = 'GET /auth/session'
const LOGOUT = 'DELETE /auth/session'
const LOGOUT_FAILED = '로그아웃하지 못했습니다. 다시 시도해 주세요.'

let server: SessionServer
let sockets: SocketLike[]

beforeEach(() => {
  server = stubSessionServer()
  sockets = []
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const socketFactory = () => {
  const socket = makeFakeSocket()
  sockets.push(socket)
  return socket
}
const lastSocket = () => {
  const socket = sockets.at(-1)
  if (socket === undefined) throw new Error('소켓이 없다')
  return socket
}
const open = (socket: SocketLike) => act(() => socket.onopen?.(new Event('open')))

const button = (name: string) => screen.getByRole('button', { name })
const devButton = () => screen.queryByRole('button', { name: '개발용으로 들어가기' })
const status = () => screen.queryByRole('status', { name: '연결 상태' })
const FAILED = '서버에 연결하지 못했습니다.'

/** 로그인한 것으로 답을 받아 게임이 붙은 화면. */
async function renderLoggedIn() {
  render(<SessionGate socketFactory={socketFactory} />)
  await server.answer(true)
}

describe('SessionGate 상태마다의 화면', () => {
  it('묻는 동안에는 연결 중이고 소켓을 만들지 않는다', () => {
    render(<SessionGate socketFactory={socketFactory} />)

    expect(screen.getByText('연결 중…')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(server.lines()).toEqual([ASK])
    expect(sockets).toEqual([])
  })

  it.each([
    ['네트워크가 끊기면', () => server.fail()],
    ['500이면', () => server.respond(500)],
    ['스키마에 맞지 않으면', () => server.respond(200, '{"authenticated":true}')],
  ])('%s 묻지 못한 것이고, 다시 시도하면 다시 묻는다', async (_name, reply) => {
    render(<SessionGate socketFactory={socketFactory} />)
    await reply()

    expect(screen.getByText(FAILED)).toBeInTheDocument()
    expect(sockets).toEqual([])

    fireEvent.click(button('다시 시도'))
    expect(screen.getByText('연결 중…')).toBeInTheDocument()
    expect(server.lines()).toEqual([ASK, ASK])
    await server.answer(true)
    expect(status()).toBeInTheDocument()
  })

  it('구글 로그인이면 구글로 로그인 버튼이 있고 소켓을 만들지 않는다', async () => {
    render(<SessionGate socketFactory={socketFactory} />)
    await server.answer(false, GOOGLE)

    expect(button('구글로 로그인')).toBeInTheDocument()
    expect(devButton()).toBeNull()
    expect(sockets).toEqual([])
  })

  it('개발용 로그인이면 버튼을 눌러 들어간 뒤에야 소켓을 만든다', async () => {
    render(<SessionGate socketFactory={socketFactory} />)
    await server.answer(false)
    expect(screen.queryByRole('button', { name: '구글로 로그인' })).toBeNull()

    fireEvent.click(button('개발용으로 들어가기'))
    expect(devButton()).toBeNull()
    expect(server.lines()).toEqual([ASK, 'GET /dev/login'])

    await server.respond(200, '{"ok":true}')
    expect(server.lines()).toEqual([ASK, 'GET /dev/login', ASK])
    expect(sockets).toEqual([])

    await server.answer(true)
    expect(status()).toBeInTheDocument()
    expect(sockets).toHaveLength(1)
  })

  it('개발용 로그인이 실패하면 묻지 못한 것이다', async () => {
    render(<SessionGate socketFactory={socketFactory} />)
    await server.answer(false)
    fireEvent.click(button('개발용으로 들어가기'))
    await server.fail()

    expect(screen.getByText(FAILED)).toBeInTheDocument()
    expect(sockets).toEqual([])
  })

  it('로그인했으면 게임을 붙이고 소켓을 하나 만든다', async () => {
    await renderLoggedIn()

    expect(status()).toHaveTextContent('연결 중')
    expect(sockets).toHaveLength(1)
    expect(button('로그아웃')).toBeInTheDocument()
  })

  it('저장된 글자 크기를 로그인하기 전부터 쓴다', () => {
    localStorage.setItem('muhan:textSize:v1', 'larger')
    render(<SessionGate socketFactory={socketFactory} />)

    expect(document.documentElement).toHaveAttribute('data-text-size', 'larger')
  })

  it('StrictMode의 이중 마운트에서도 멈추지 않고, 먼저 한 요청의 답은 쓰지 않는다', async () => {
    render(
      <StrictMode>
        <SessionGate socketFactory={socketFactory} />
      </StrictMode>,
    )
    expect(server.lines()).toEqual([ASK, ASK])

    await server.answer(false, DEV, 0)
    expect(screen.getByText('연결 중…')).toBeInTheDocument()
    await server.answer(true, DEV, 1)
    expect(status()).toBeInTheDocument()

    // 게임의 소켓도 두 번 만든다. 스스로 닫은 앞의 소켓은 세션을 다시 묻게 하지 않는다.
    expect(sockets).toHaveLength(2)
    disconnect(sockets[0]!)
    expect(server.lines()).toEqual([ASK, ASK])
    driveToEntered(lastSocket())
    expect(gameLog()).toBeInTheDocument()
  })
})

describe('SessionGate 로그아웃', () => {
  it.each([
    ['개발용', DEV, '개발용으로 들어가기'],
    ['구글', GOOGLE, '구글로 로그인'],
  ])('%s: 다시 묻지 않고 소켓을 닫으며 로그인 화면으로 간다', async (_name, login, name) => {
    render(<SessionGate socketFactory={socketFactory} />)
    await server.answer(true, login)
    driveToEntered(lastSocket())

    fireEvent.click(button('로그아웃'))
    expect(gameLog()).toBeInTheDocument()
    await server.respond(204)

    expect(server.lines()).toEqual([ASK, LOGOUT])
    expect(lastSocket().close).toHaveBeenCalledTimes(1)
    expect(button(name)).toBeInTheDocument()
    expect(status()).toBeNull()
  })

  it('다시 로그인하면 앞의 로그, 밀려난 대화, 명령 기록이 없다', async () => {
    const user = userEvent.setup()
    const said = (text: string) => ({
      type: 'chat:said',
      channel: 'say',
      speakerCharacterId: 'c2',
      speakerName: '가람',
      text,
    })
    await renderLoggedIn()
    driveToEntered(lastSocket())
    emit(lastSocket(), said('밀려난 말'))
    for (let index = 0; index < EVENT_LOG_LIMIT; index += 1) {
      emit(lastSocket(), { type: 'debug:echo:result', text: `지난 줄 ${index}` })
    }
    emit(lastSocket(), said('남은 말'))
    await user.type(input(), '앞사람의명령{Enter}')
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('앞사람의명령')
    await user.click(button('대화'))
    expect(gameLog()).toHaveTextContent('밀려난 말')
    expect(gameLog()).toHaveTextContent('남은 말')

    await user.click(button('로그아웃'))
    await server.respond(204)
    await user.click(button('개발용으로 들어가기'))
    await server.respond(200)
    await server.answer(true)
    driveToEntered(lastSocket())

    expect(sockets).toHaveLength(2)
    for (const tab of ['전체', '대화']) {
      await user.click(button(tab))
      expect(within(gameLog()).queryByText(/말|지난 줄|앞사람/)).toBeNull()
    }
    await user.click(input())
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('')
  })

  it.each([
    ['거부되면', () => server.respond(403)],
    ['네트워크가 끊기면', () => server.fail()],
  ])('%s 게임은 그대로이고 문구를 알린다', async (_name, reply) => {
    await renderLoggedIn()
    driveToEntered(lastSocket())
    fireEvent.click(button('로그아웃'))
    await reply()

    expect(screen.getByRole('alert')).toHaveTextContent(LOGOUT_FAILED)
    expect(gameLog()).toBeInTheDocument()
    expect(lastSocket().close).not.toHaveBeenCalled()
  })

  it('로그아웃한 뒤에 온, 그전에 물은 답은 게임을 되살리지 않는다', async () => {
    await renderLoggedIn()
    disconnect(lastSocket())
    fireEvent.click(button('로그아웃'))
    expect(server.lines()).toEqual([ASK, ASK, LOGOUT])

    await server.respond(204, null, 2)
    await server.answer(true, DEV, 1)

    expect(devButton()).toBeInTheDocument()
    expect(sockets).toHaveLength(1)
  })
})

describe('SessionGate 늦게 끝난 로그아웃', () => {
  it('그 사이 다시 로그인하고 있었으면 멈추지 않고 다시 묻는다', async () => {
    await renderLoggedIn()
    disconnect(lastSocket())
    fireEvent.click(button('로그아웃'))
    await server.answer(false, DEV, 1)
    fireEvent.click(button('개발용으로 들어가기'))
    expect(server.lines()).toEqual([ASK, ASK, LOGOUT, 'GET /dev/login'])

    // 쿠키가 남았는지는 두 답의 순서에 달려 있어 짐작하지 않고 묻는다.
    await server.respond(204, null, 2)
    expect(server.lines().at(-1)).toBe(ASK)
    await server.respond(200, null, 3)
    await server.answer(false, DEV, 4)

    expect(devButton()).toBeInTheDocument()

    // 버린 로그인이 마저 물은 답은 쓰지 않는다.
    await server.answer(true, DEV, 5)
    expect(devButton()).toBeInTheDocument()
  })
})

describe('SessionGate 소켓이 열린 적 없이 닫힐 때', () => {
  it('게임을 둔 채 다시 묻고, 로그인이 끝났으면 로그인 화면으로 간다', async () => {
    await renderLoggedIn()
    disconnect(lastSocket())

    expect(server.lines()).toEqual([ASK, ASK])
    expect(status()).toHaveTextContent('끊김')

    await server.answer(false)
    expect(devButton()).toBeInTheDocument()
    expect(status()).toBeNull()
  })

  it.each([
    ['로그인돼 있으면', () => server.answer(true)],
    ['묻지 못했으면', () => server.respond(500)],
  ])('%s 끊김과 재연결에 머문다', async (_name, reply) => {
    await renderLoggedIn()
    disconnect(lastSocket())
    await reply()

    expect(status()).toHaveTextContent('끊김')
    expect(button('재연결')).toBeInTheDocument()
    expect(sockets).toHaveLength(1)
    expect(server.lines()).toEqual([ASK, ASK])
  })

  it('열렸다가 끊기면 묻지 않고, 다시 연결하지 못하면 묻는다', async () => {
    await renderLoggedIn()
    open(lastSocket())
    disconnect(lastSocket())
    expect(status()).toHaveTextContent('끊김')
    expect(server.lines()).toEqual([ASK])

    fireEvent.click(button('재연결'))
    disconnect(lastSocket())
    expect(sockets).toHaveLength(2)
    expect(server.lines()).toEqual([ASK, ASK])
  })

  it('늦게 온 앞의 답은 나중 답을 덮지 않는다', async () => {
    await renderLoggedIn()
    disconnect(lastSocket())
    fireEvent.click(button('재연결'))
    disconnect(lastSocket())
    expect(server.lines()).toEqual([ASK, ASK, ASK])

    await server.answer(true, DEV, 2)
    await server.answer(false, DEV, 1)

    expect(status()).toHaveTextContent('끊김')
    expect(devButton()).toBeNull()
  })
})
