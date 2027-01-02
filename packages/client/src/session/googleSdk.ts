// Firebase 웹 SDK를 감싼 모듈 — firebase를 import하는 파일은 이 하나다. 무거워서 구글 로그인 화면에서만 동적으로 불러온다
// (loadGoogleSdk.ts). 실제 구글에 닿아야 확인되는 곳이라 SDK를 부르는 줄만 둔다. 오류의 뜻과 문구는 GoogleLogin이 정한다.
import { initializeApp } from 'firebase/app'
import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  signInWithPopup,
  signOut,
} from 'firebase/auth'
import type { AuthSessionResponse } from 'shared/protocol'

export type GoogleLoginConfig = Extract<AuthSessionResponse['login'], { kind: 'google' }>

/** 여러 번 불러도 된다. 설정이 같으면 SDK가 앞에서 만든 것을 돌려준다. */
export function connectGoogle({ apiKey, authDomain, projectId }: GoogleLoginConfig) {
  // getAuth는 로그인 상태를 IndexedDB에 두므로 쓰지 않는다.
  const auth = initializeAuth(initializeApp({ apiKey, authDomain, projectId }), {
    persistence: inMemoryPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  })
  return {
    /**
     * 구글 로그인 팝업을 열고 ID 토큰을 준다. 누른 자리에서 바로 불러야 브라우저가 팝업을 막지 않는다.
     * 데스크톱의 첫 클릭에서는 SDK가 authDomain의 iframe을 먼저 불러오므로, 망이 느리면 그래도 막힐 수 있다.
     * 그때는 준비가 끝나 있어 다시 누르면 열린다.
     */
    signIn: async (): Promise<string> => {
      const provider = new GoogleAuthProvider()
      // 앞 사람이 쓰던 구글 계정으로 저절로 들어가지 않게 늘 계정을 고르게 한다.
      provider.setCustomParameters({ prompt: 'select_account' })
      const { user } = await signInWithPopup(auth, provider)
      return user.getIdToken()
    },
    signOut: (): Promise<void> => signOut(auth),
  }
}

export type GoogleSdk = ReturnType<typeof connectGoogle>
