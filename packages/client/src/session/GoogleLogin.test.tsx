import { StrictMode } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { makeFakeSocket } from '../test/appHarness.testutil'
import { disconnect } from '../test/optionsTable.testutil'
import {
  DEV,
  GOOGLE,
  settle,
  stubSessionServer,
  type SessionServer,
} from '../test/sessionServer.testutil'
import type { SocketLike } from '../transport/wsClient'
import type { GoogleSdk } from './googleSdk'
import { SessionGate } from './SessionGate'

// 게이트의 구글 로그인 화면(google-login 스펙 §3.4). SDK를 감싼 함수를 바꿔 끼운다.

const loadGoogleSdk = vi.hoisted(() => vi.fn())
vi.mock('./loadGoogleSdk', () => ({ loadGoogleSdk }))

const ASK = 'GET /auth/session'
const POST = 'POST /auth/session'
const LOGOUT = 'DELETE /auth/session'
const TOKEN = '비밀 토큰'
const BLOCKED = '브라우저가 로그인 창을 막았습니다. 팝업을 허용하고 다시 눌러 주세요.'
const BANNED = '이용이 정지된 계정입니다.'
const TOO_MANY = '잠시 뒤에 다시 시도해 주세요.'
const OTHER = '로그인하지 못했습니다. 다시 시도해 주세요.'

interface Deferred<T> {
  readonly resolve: (value: T) => Promise<void>
  readonly reject: (error: Error) => Promise<void>
}

/** 부를 때마다 테스트가 고른 때에 끝나는 약속을 주는 함수. */
function deferredCalls<T>() {
  const calls: Deferred<T>[] = []
  const call = () =>
    new Promise<T>((resolve, reject) => {
      calls.push({
        resolve: (value) => settle(() => resolve(value)),
        reject: (error) => settle(() => reject(error)),
      })
    })
  const at = (index = -1) => {
    const found = calls.at(index)
    if (found === undefined) throw new Error('부르지 않았다')
    return found
  }
  return { call, at, count: () => calls.length }
}

let server: SessionServer
let sockets: SocketLike[]
let loads: ReturnType<typeof deferredCalls<GoogleSdk>>
let popups: ReturnType<typeof deferredCalls<string>>
/** 일어난 차례. */
let steps: string[]
let sdk: GoogleSdk
const signOut = vi.fn<() => Promise<void>>()

beforeEach(() => {
  server = stubSessionServer()
  sockets = []
  steps = []
  loads = deferredCalls()
  popups = deferredCalls()
  loadGoogleSdk.mockImplementation(loads.call)
  signOut.mockImplementation(() => {
    steps.push(`로그아웃, 요청 ${server.lines().length}개`)
    return Promise.resolve()
  })
  sdk = { signIn: popups.call, signOut }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

const socketFactory = () => {
  const socket = makeFakeSocket()
  sockets.push(socket)
  return socket
}
const loginButton = () => screen.getByRole('button', { name: '구글로 로그인' })
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const alert = () => screen.queryByRole('alert')
const status = () => screen.queryByRole('status', { name: '연결 상태' })
const popupError = (code: string) => Object.assign(new Error(`Firebase: ${TOKEN}`), { code })

async function renderLogin() {
  const view = render(<SessionGate socketFactory={socketFactory} />)
  await server.answer(false, GOOGLE)
  return view
}

/** SDK를 다 불러와 버튼을 누를 수 있는 화면. */
async function renderReady() {
  const view = await renderLogin()
  await loads.at().resolve(sdk)
  return view
}

describe('구글 로그인 화면이 SDK를 불러올 때', () => {
  it('다 불러오기 전에는 버튼이 꺼져 있고, 불러오면 켜진다', async () => {
    await renderLogin()

    expect(loadGoogleSdk.mock.calls).toEqual([[GOOGLE]])
    expect(loginButton()).toBeDisabled()
    fireEvent.click(loginButton())
    expect(popups.count()).toBe(0)

    await loads.at().resolve(sdk)
    expect(loginButton()).toBeEnabled()
    expect(popups.count()).toBe(0)
    expect(alert()).toBeNull()
  })

  it('불러오지 못하면 문구를 알리고, 다시 시도하면 다시 불러온다', async () => {
    await renderLogin()
    await loads.at().reject(new TypeError('Failed to fetch dynamically imported module'))

    expect(alert()).toHaveTextContent(OTHER)
    expect(screen.queryByRole('button', { name: '구글로 로그인' })).toBeNull()

    click('다시 시도')
    expect(loads.count()).toBe(2)
    expect(alert()).toBeNull()
    expect(loginButton()).toBeDisabled()

    await loads.at().resolve(sdk)
    expect(loginButton()).toBeEnabled()
    expect(server.lines()).toEqual([ASK])
  })

  it('개발용 로그인 화면과 이미 로그인한 게임에서는 불러오지 않는다', async () => {
    const { unmount } = render(<SessionGate socketFactory={socketFactory} />)
    await server.answer(false, DEV)
    unmount()
    render(<SessionGate socketFactory={socketFactory} />)
    await server.answer(true, GOOGLE)

    expect(status()).toBeInTheDocument()
    expect(loadGoogleSdk).not.toHaveBeenCalled()
  })

  it('StrictMode의 이중 마운트에서도 버튼이 켜지고, 먼저 불러온 것은 쓰지 않는다', async () => {
    render(
      <StrictMode>
        <SessionGate socketFactory={socketFactory} />
      </StrictMode>,
    )
    await server.answer(false, GOOGLE, 1)
    expect(loads.count()).toBe(2)

    await loads.at(0).reject(new Error('버린 것'))
    expect(alert()).toBeNull()
    expect(loginButton()).toBeDisabled()
    await loads.at(1).resolve(sdk)
    expect(loginButton()).toBeEnabled()
  })
})

describe('구글로 로그인', () => {
  it('누른 자리에서 팝업을 열고, 토큰을 보내고, 204 뒤에 로그아웃하고, 다시 물어 게임을 붙인다', async () => {
    await renderReady()
    fireEvent.click(loginButton())
    expect(popups.count()).toBe(1)
    expect(server.lines()).toEqual([ASK])

    await popups.at().resolve(TOKEN)
    expect(server.lines()).toEqual([ASK, POST])
    expect(server.sent()?.body).toBe(JSON.stringify({ idToken: TOKEN }))
    expect(steps).toEqual([])

    await server.respond(204)
    // 세션을 다시 묻기 전, 요청이 둘일 때 로그아웃했다.
    expect(steps).toEqual(['로그아웃, 요청 2개'])
    expect(server.lines()).toEqual([ASK, POST, ASK])
    expect(sockets).toEqual([])

    await server.answer(true, GOOGLE)
    expect(status()).toBeInTheDocument()
    expect(sockets).toHaveLength(1)
  })

  it('Firebase에서 로그아웃하지 못해도 받은 쿠키로 들어간다', async () => {
    await renderReady()
    signOut.mockRejectedValue(new Error('로그아웃 실패'))
    fireEvent.click(loginButton())
    await popups.at().resolve(TOKEN)
    await server.respond(204)
    await server.answer(true, GOOGLE)

    expect(signOut).toHaveBeenCalledTimes(1)
    expect(status()).toBeInTheDocument()
  })

  it('로그인하는 동안 다시 눌러도 팝업과 요청이 하나다', async () => {
    await renderReady()
    fireEvent.click(loginButton())
    expect(loginButton()).toBeDisabled()
    fireEvent.click(loginButton())
    await popups.at().resolve(TOKEN)
    expect(loginButton()).toBeDisabled()
    fireEvent.click(loginButton())

    expect(popups.count()).toBe(1)
    expect(server.lines()).toEqual([ASK, POST])
  })

  it.each(['auth/popup-closed-by-user', 'auth/cancelled-popup-request'])(
    '팝업을 닫으면(%s) 아무 말도 하지 않고 버튼이 다시 켜진다',
    async (code) => {
      await renderReady()
      fireEvent.click(loginButton())
      await popups.at().reject(popupError(code))

      expect(alert()).toBeNull()
      expect(loginButton()).toBeEnabled()
      expect(server.lines()).toEqual([ASK])
    },
  )

  it.each([
    ['팝업이 막히면', popupError('auth/popup-blocked'), BLOCKED],
    ['네트워크 오류면', popupError('auth/network-request-failed'), OTHER],
    ['권한을 주지 않으면', popupError('auth/user-cancelled'), OTHER],
    ['코드 없는 오류면', new Error(TOKEN), OTHER],
    ['모르는 코드면', popupError('constructor'), OTHER],
  ])('%s 문구를 알리고 요청하지 않는다', async (_name, error, message) => {
    await renderReady()
    fireEvent.click(loginButton())
    await popups.at().reject(error)

    expect(alert()?.textContent).toBe(message)
    expect(loginButton()).toBeEnabled()
    expect(server.lines()).toEqual([ASK])
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['정지된 계정이면', () => server.respond(403, '{"error":"account_banned"}'), BANNED],
    ['너무 잦으면', () => server.respond(429, '{"error":"too_many_requests"}'), TOO_MANY],
    ['토큰이 무효면', () => server.respond(401, '{"error":"invalid_token"}'), OTHER],
    ['오래된 로그인이면', () => server.respond(401, '{"error":"recent_sign_in_required"}'), OTHER],
    ['Origin이 틀리면', () => server.respond(403, '{"error":"forbidden_origin"}'), OTHER],
    ['Object의 속성 이름이면', () => server.respond(400, '{"error":"constructor"}'), OTHER],
    ['까닭이 없으면', () => server.respond(500), OTHER],
    ['네트워크가 끊기면', () => server.fail(), OTHER],
  ])('%s 문구를 알리고 Firebase에서 로그아웃한다', async (_name, reply, message) => {
    await renderReady()
    fireEvent.click(loginButton())
    await popups.at().resolve(TOKEN)
    await reply()

    expect(alert()?.textContent).toBe(message)
    expect(loginButton()).toBeEnabled()
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(server.lines()).toEqual([ASK, POST])
  })

  it('204를 받고도 로그인돼 있지 않으면 문구를 알리고, 다시 로그인할 수 있다', async () => {
    // 쿠키를 받지 않는 브라우저다.
    await renderReady()
    fireEvent.click(loginButton())
    await popups.at().resolve(TOKEN)
    await server.respond(204)
    await server.answer(false, GOOGLE)
    await loads.at().resolve(sdk)

    expect(alert()?.textContent).toBe(OTHER)
    fireEvent.click(loginButton())
    expect(alert()).toBeNull()
    expect(popups.count()).toBe(2)
  })

  it('다시 누르면 앞의 문구를 지우고 새로 로그인한다', async () => {
    await renderReady()
    fireEvent.click(loginButton())
    await popups.at().reject(popupError('auth/popup-blocked'))
    expect(alert()).toBeInTheDocument()

    fireEvent.click(loginButton())
    expect(alert()).toBeNull()
    await popups.at().resolve(TOKEN)
    await server.respond(204)
    await server.answer(true, GOOGLE)
    expect(status()).toBeInTheDocument()
  })

  it('토큰과 웹 설정을 화면, 콘솔, 저장소에 남기지 않는다', async () => {
    const written = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    )
    await renderReady()
    fireEvent.click(loginButton())
    await popups.at().reject(popupError('auth/internal-error'))
    fireEvent.click(loginButton())
    await popups.at().resolve(TOKEN)
    await server.respond(500)

    expect(written.flatMap((spy) => spy.mock.calls)).toEqual([])
    const kept =
      document.body.innerHTML + JSON.stringify([{ ...localStorage }, { ...sessionStorage }])
    expect(kept).not.toContain(TOKEN)
    expect(kept).not.toContain('test-api-key')
  })
})

describe('구글 로그인과 겹친 일', () => {
  it('화면이 떼어진 뒤 받은 토큰은 보내지 않고 Firebase에서 로그아웃한다', async () => {
    const { unmount } = await renderReady()
    fireEvent.click(loginButton())
    unmount()
    await popups.at().resolve(TOKEN)

    expect(server.lines()).toEqual([ASK])
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('화면이 떼어진 뒤 온 204는 세션을 다시 묻지 않는다', async () => {
    const { unmount } = await renderReady()
    fireEvent.click(loginButton())
    await popups.at().resolve(TOKEN)
    unmount()
    await server.respond(204)

    expect(server.lines()).toEqual([ASK, POST])
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('늦게 끝난 앞의 로그아웃은 진행 중인 로그인을 멈추지 않는다', async () => {
    render(<SessionGate socketFactory={socketFactory} />)
    await server.answer(true, GOOGLE)
    disconnect(sockets.at(-1)!)
    click('로그아웃')
    await server.answer(false, GOOGLE, 1)
    await loads.at().resolve(sdk)
    fireEvent.click(loginButton())
    expect(server.lines()).toEqual([ASK, ASK, LOGOUT])

    await server.respond(204, null, 2)
    expect(loginButton()).toBeDisabled()
    await popups.at().resolve(TOKEN)
    await server.respond(204)
    await server.answer(true, GOOGLE)

    expect(loads.count()).toBe(1)
    expect(server.lines()).toEqual([ASK, ASK, LOGOUT, POST, ASK])
    expect(status()).toBeInTheDocument()
  })

  it('로그아웃한 뒤 새로 고치지 않고 다시 로그인할 수 있다', async () => {
    render(<SessionGate socketFactory={socketFactory} />)
    await server.answer(true, GOOGLE)
    click('로그아웃')
    await server.respond(204)
    await loads.at().resolve(sdk)
    fireEvent.click(loginButton())
    await popups.at().resolve(TOKEN)
    await server.respond(204)
    await server.answer(true, GOOGLE)

    expect(status()).toBeInTheDocument()
    expect(sockets).toHaveLength(2)
  })
})
