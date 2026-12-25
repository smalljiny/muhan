// 최상위 구성 요소 — 로그인했는지를 먼저 묻고, 로그인한 때에만 게임(App)을 붙인다. 로그아웃하면 App이 떨어지면서
// 소켓이 닫히고 로그, 밀려난 대화, 명령 기록이 함께 사라진다.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { AuthSessionResponse } from 'shared/protocol'

import { App } from '../App'
import logoUrl from '../assets/logo.svg'
import { useTextSize } from '../components/useTextSize'
import type { SocketFactory } from '../transport/wsClient'
import { GoogleLogin } from './GoogleLogin'
import styles from './SessionGate.module.css'
import { askSession, requestDevLogin, requestLogout } from './sessionRequests'

export interface SessionGateProps {
  /** 테스트가 가짜 소켓을 넣는 자리. App에 그대로 넘긴다. */
  socketFactory?: SocketFactory
}

type GateState =
  | { readonly kind: 'asking' }
  /** 묻지 못했다. */
  | { readonly kind: 'failed' }
  | {
      readonly kind: 'answered'
      readonly session: AuthSessionResponse
      /** 방금 구글로 로그인했는데도 로그인돼 있지 않다. 브라우저가 쿠키를 받지 않은 때다. */
      readonly loginLost: boolean
    }

const ASKING: GateState = { kind: 'asking' }
const FAILED: GateState = { kind: 'failed' }

function useSession() {
  const [state, setState] = useState<GateState>(ASKING)
  // 지금 보이는 상태. 늦게 끝난 로그아웃이 본다.
  const shown = useRef<GateState>(ASKING)
  const show = useCallback((next: GateState) => {
    shown.current = next
    setState(next)
  }, [])
  // 마지막으로 시작한 일의 번호. 답이 왔을 때 번호가 바뀌었으면 늦게 온 옛 답이라 버린다.
  const latest = useRef(0)

  const ask = useCallback(
    async (request = askSession, justLoggedIn = false) => {
      const turn = ++latest.current
      show(ASKING)
      const session = await request()
      if (turn !== latest.current) return
      if (session === null) show(FAILED)
      else show({ kind: 'answered', session, loginLost: justLoggedIn && !session.authenticated })
    },
    [show],
  )

  /** 게임을 그대로 둔 채 다시 묻는다. 로그인이 끝났을 때만 화면을 바꾼다. */
  const askAgain = useCallback(async () => {
    const turn = ++latest.current
    const session = await askSession()
    if (turn !== latest.current || session === null || session.authenticated) return
    show({ kind: 'answered', session, loginLost: false })
  }, [show])

  const logOut = useCallback(async () => {
    const done = await requestLogout()
    if (!done) return false
    if (shown.current.kind !== 'answered') {
      // 답을 기다리는 사이 로그인 화면으로 가서 다시 로그인하고 있었다. 방금 지운 쿠키가 새것일 수 있어 다시 묻는다.
      void ask()
      return true
    }
    // 로그아웃하기 전에 물은 답이 늦게 와서 게임을 되살리지 않게 한다.
    latest.current += 1
    show({ ...shown.current, session: { ...shown.current.session, authenticated: false } })
    return true
  }, [ask, show])

  useEffect(() => {
    void ask()
    return () => {
      latest.current += 1
    }
  }, [ask])

  return { state, ask, askAgain, logOut }
}

/** 개발용으로 로그인한 뒤 세션을 묻는다. 로그인하지 못했으면 묻지 못한 것이다. */
async function devLogin() {
  return (await requestDevLogin()) ? askSession() : null
}

export function SessionGate({ socketFactory }: SessionGateProps) {
  const { state, ask, askAgain, logOut } = useSession()

  if (state.kind === 'asking') {
    return (
      <EntranceScreen>
        <p>연결 중…</p>
      </EntranceScreen>
    )
  }
  if (state.kind === 'failed') {
    return (
      <EntranceScreen>
        <p role="alert">서버에 연결하지 못했습니다.</p>
        <button type="button" onClick={() => void ask()}>
          다시 시도
        </button>
      </EntranceScreen>
    )
  }
  if (state.session.authenticated) {
    return (
      <App
        socketFactory={socketFactory}
        onLogout={logOut}
        onSocketUnopened={() => void askAgain()}
      />
    )
  }
  return (
    <EntranceScreen>
      {state.session.login.kind === 'google' ? (
        <GoogleLogin
          config={state.session.login}
          loginLost={state.loginLost}
          onLoggedIn={() => void ask(askSession, true)}
        />
      ) : (
        <button type="button" onClick={() => void ask(devLogin)}>
          개발용으로 들어가기
        </button>
      )}
    </EntranceScreen>
  )
}

/** 게임에 붙기 전의 화면. 로고 아래에 한 단으로 놓는다. */
function EntranceScreen({ children }: { children: ReactNode }) {
  // App이 붙기 전의 화면도 저장된 글자 크기로 보인다.
  useTextSize()
  return (
    <main className={styles.screen}>
      <h1 className={styles.title}>
        <img src={logoUrl} alt="무한대전" width={146} height={36} />
      </h1>
      {children}
    </main>
  )
}
