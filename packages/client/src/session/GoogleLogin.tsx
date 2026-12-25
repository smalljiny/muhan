// 구글 로그인 — SDK를 미리 불러와 두고, 버튼을 누르면 팝업을 열어 받은 토큰을 세션 쿠키로 바꾼다.
import { useCallback, useEffect, useRef, useState } from 'react'

import type { GoogleLoginConfig, GoogleSdk } from './googleSdk'
import { loadGoogleSdk } from './loadGoogleSdk'
import { requestGoogleLogin } from './sessionRequests'

const LOGIN_FAILED = '로그인하지 못했습니다. 다시 시도해 주세요.'
const POPUP_BLOCKED = '브라우저가 로그인 창을 막았습니다. 팝업을 허용하고 다시 눌러 주세요.'
/** 서버가 적은 까닭마다의 문구. 없는 까닭은 LOGIN_FAILED다. */
const REFUSALS: ReadonlyMap<string | null, string> = new Map([
  ['account_banned', '이용이 정지된 계정입니다.'],
  ['too_many_requests', '잠시 뒤에 다시 시도해 주세요.'],
])

/** 팝업이 끝내 토큰을 주지 못했을 때의 문구. 사용자가 닫았거나 새 팝업이 대신했으면 알리지 않으므로 null이다. */
function popupFailure(error: unknown): string | null {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return null
    case 'auth/popup-blocked':
      return POPUP_BLOCKED
    default:
      return LOGIN_FAILED
  }
}

type LoginResult =
  | { readonly loggedIn: true }
  /** failure는 알릴 문구다. 알릴 것이 없으면 null이다. */
  | { readonly loggedIn: false; readonly failure: string | null }

/** 부른 자리에서 바로 SDK에 팝업을 맡긴다. 어떻게 끝나든 Firebase 쪽 로그인은 남기지 않는다. */
async function logIn(sdk: GoogleSdk, isCurrent: () => boolean): Promise<LoginResult> {
  try {
    const idToken = await sdk.signIn()
    if (!isCurrent()) return { loggedIn: false, failure: null }
    const answer = await requestGoogleLogin(idToken)
    if (answer.accepted) return { loggedIn: true }
    return { loggedIn: false, failure: REFUSALS.get(answer.reason) ?? LOGIN_FAILED }
  } catch (error) {
    return { loggedIn: false, failure: popupFailure(error) }
  } finally {
    // 상태는 메모리에만 있어, 로그아웃하지 못해도 받은 쿠키로 들어가는 것을 막지 않는다.
    await sdk.signOut().catch(() => {})
  }
}

type LoginState =
  | { readonly kind: 'loading' }
  /** SDK를 불러오지 못했다. */
  | { readonly kind: 'unloaded' }
  | { readonly kind: 'ready'; readonly sdk: GoogleSdk; readonly failure: string | null }
  | { readonly kind: 'loggingIn' }

const LOADING: LoginState = { kind: 'loading' }

function useGoogleLogin({ config, loginLost, onLoggedIn }: GoogleLoginProps) {
  const [state, setState] = useState<LoginState>(LOADING)
  // 마지막으로 시작한 일의 번호. 끝났을 때 번호가 바뀌었으면 화면이 떼어졌거나 새 일이 시작된 것이라 버린다.
  const latest = useRef(0)

  const load = useCallback(async () => {
    const turn = ++latest.current
    setState(LOADING)
    const next = await loadGoogleSdk(config).then(
      (sdk): LoginState => ({ kind: 'ready', sdk, failure: loginLost ? LOGIN_FAILED : null }),
      (): LoginState => ({ kind: 'unloaded' }),
    )
    if (turn === latest.current) setState(next)
  }, [config, loginLost])

  const start = async (sdk: GoogleSdk) => {
    const turn = ++latest.current
    const isCurrent = () => turn === latest.current
    setState({ kind: 'loggingIn' })
    const result = await logIn(sdk, isCurrent)
    if (!isCurrent()) return
    if (result.loggedIn) onLoggedIn()
    else setState({ kind: 'ready', sdk, failure: result.failure })
  }

  useEffect(() => {
    void load()
    return () => {
      latest.current += 1
    }
  }, [load])

  return { state, load, start }
}

export interface GoogleLoginProps {
  config: GoogleLoginConfig
  /** 앞서 로그인했는데도 로그인돼 있지 않아 이 화면으로 돌아왔다. 실패로 알린다. */
  loginLost: boolean
  /** 세션 쿠키를 받았다. */
  onLoggedIn: () => void
}

export function GoogleLogin(props: GoogleLoginProps) {
  const { state, load, start } = useGoogleLogin(props)

  if (state.kind === 'unloaded') {
    return (
      <>
        <p role="alert">{LOGIN_FAILED}</p>
        <button type="button" onClick={() => void load()}>
          다시 시도
        </button>
      </>
    )
  }
  const ready = state.kind === 'ready' ? state : null
  return (
    <>
      {ready?.failure && <p role="alert">{ready.failure}</p>}
      <button
        type="button"
        disabled={ready === null}
        onClick={() => ready && void start(ready.sdk)}
      >
        구글로 로그인
      </button>
    </>
  )
}
