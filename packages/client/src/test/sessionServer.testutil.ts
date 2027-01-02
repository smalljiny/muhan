// 세션 요청(`/auth/session`, `/dev/login`)의 가짜 서버 — fetch를 대신해 요청을 모으고, 테스트가 고른 때에 답한다.
// 답이 늦거나 순서가 뒤바뀌는 경우를 흉내 낼 수 있게 저절로 답하지 않는다. 끝나면 vi.unstubAllGlobals()로 되돌린다.
import { act } from '@testing-library/react'
import type { AuthSessionResponse } from 'shared/protocol'
import { vi } from 'vitest'

import type { GoogleLoginConfig } from '../session/googleSdk'

export const DEV: AuthSessionResponse['login'] = { kind: 'dev' }
export const GOOGLE: GoogleLoginConfig = {
  kind: 'google',
  apiKey: 'test-api-key',
  authDomain: 'login.example.test',
  projectId: 'test-project',
}

interface PendingRequest {
  /** `GET /auth/session`처럼 적은 메서드와 주소. */
  readonly line: string
  readonly init: RequestInit | undefined
  readonly resolve: (response: Response) => void
  readonly reject: (error: Error) => void
}

/** 약속을 끝내고, 이어서 상태를 바꾸는 약속들이 끝나기를 기다린다. */
export const settle = (run: () => void) =>
  act(async () => {
    run()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

export function stubSessionServer() {
  const requests: PendingRequest[] = []
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    return new Promise<Response>((resolve, reject) => {
      requests.push({ line: `${init?.method ?? 'GET'} ${url}`, init, resolve, reject })
    })
  })
  /** index는 받은 순서다. 정하지 않으면 마지막 요청이다. */
  const at = (index: number) => {
    const request = requests.at(index)
    if (request === undefined) throw new Error('요청이 없다')
    return request
  }

  return {
    /** 받은 요청의 메서드와 주소. */
    lines: () => requests.map(({ line }) => line),
    /** 마지막 요청에 실어 보낸 것. */
    sent: () => at(-1).init,
    respond: (status: number, body: string | null = null, index = -1) =>
      settle(() => at(index).resolve(new Response(body, { status }))),
    answer: (
      authenticated: boolean,
      login: AuthSessionResponse['login'] = DEV,
      index = -1,
    ): Promise<void> => settle(() => at(index).resolve(Response.json({ authenticated, login }))),
    fail: (index = -1) => settle(() => at(index).reject(new TypeError('Failed to fetch'))),
  }
}

export type SessionServer = ReturnType<typeof stubSessionServer>
