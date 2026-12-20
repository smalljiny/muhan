import type { ConnectionContext } from './connection.js'
import type { SessionRegistry } from './sessionRegistry.js'

/**
 * ws/chatSessionState — 접속 단위 채팅 상태(스펙 D9).
 *
 * 원본은 듣기거부 목록·대답 상대·마지막 전역 발화 시각(`broad_time[fd]`)을 모두 접속 구조체·fd 배열에 두고,
 * 접속이 끝나면 함께 사라진다(command9.c:563-564). 그래서 상태를 `WeakMap<ConnectionContext, …>`에 둔다.
 * - 연결 객체가 GC되면 상태도 함께 사라져 세션 종료 훅 없이 수명이 맞는다.
 * - 라이브 문서에 두지 않으므로 저장 대상이 아니고 재로그인 뒤에 남지 않는다.
 * - link-dead 뒤 재연결은 새 연결 객체라 상태가 빈다. 원본에는 link-dead 유예가 없어 재접속과 같게 본다.
 *
 * 상태 객체는 불변이다 — `update`는 새 객체를 만들어 교체한다.
 */

/** 연결 하나의 채팅 상태. */
export interface ChatSessionState {
  /** 듣기거부 목록(표시 이름). */
  readonly ignored: readonly string[]
  /** 마지막으로 이 연결에 이야기한 사람의 이름(원본 `talksend`) — 대답 대상. */
  readonly replyTo: string | null
  /** 마지막 잡담·환호 시각(틱). 기록이 없으면 null(비용 2). */
  readonly lastGlobalAt: number | null
}

/** 연결별 채팅 상태 저장소. */
export interface ChatSessionStore {
  /** 연결의 상태 — 기록이 없으면 빈 기본값이다. */
  get(ctx: ConnectionContext): ChatSessionState
  /** 패치를 얹은 새 상태를 저장하고 돌려준다. 이전 상태 객체는 바뀌지 않는다. */
  update(ctx: ConnectionContext, patch: Partial<ChatSessionState>): ChatSessionState
}

const EMPTY_STATE: ChatSessionState = Object.freeze({
  ignored: Object.freeze([]),
  replyTo: null,
  lastGlobalAt: null,
})

/** 새 채팅 상태 저장소를 만든다. 인스턴스 간 상태를 공유하지 않는다. */
export function createChatSessionStore(): ChatSessionStore {
  const states = new WeakMap<ConnectionContext, ChatSessionState>()
  return {
    get(ctx) {
      return states.get(ctx) ?? EMPTY_STATE
    },
    update(ctx, patch) {
      const next: ChatSessionState = { ...(states.get(ctx) ?? EMPTY_STATE), ...patch }
      states.set(ctx, next)
      return next
    },
  }
}

/** characterId → 지금 live인 세션 연결. link-dead·미등록이면 undefined. */
export type ResolveConnection = (characterId: string) => ConnectionContext | undefined

/** 세션 레지스트리가 없는 조립의 폴백 — 항상 연결 없음이다(`noReleaseStealth` 선례). */
export const noConnection: ResolveConnection = () => undefined

/** 세션 레지스트리에서 live 바인딩의 연결을 찾는 리졸버를 만든다(D9). */
export function createResolveLiveConnection(
  registry: Pick<SessionRegistry, 'get'>,
): ResolveConnection {
  return (characterId) => {
    const binding = registry.get(characterId)
    return binding?.link === 'live' ? binding.connection : undefined
  }
}
