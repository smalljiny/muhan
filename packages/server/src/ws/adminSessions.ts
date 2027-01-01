import type { SessionRegistry } from './sessionRegistry.js'

/** 운영자가 보는 접속 하나(essential-admin-commands 스펙 §3.4). 주소와 친 명령은 담지 않는다. */
export interface AdminSession {
  readonly characterId: string
  /** 마지막 명령 뒤 지난 초(내림). */
  readonly idleSeconds: number
  /** 접속이 끊겨 다시 붙기를 기다린다. */
  readonly disconnected: boolean
}

export interface AdminSessions {
  /** 게임에 들어온 접속 전부. 차례는 들어온 차례다. */
  list(): readonly AdminSession[]
}

export interface AdminSessionsDeps {
  readonly registry: Pick<SessionRegistry, 'listBindings'>
  /** `ConnectionContext.lastCommandAt`을 적는 시계와 같은 단조 시계(ms). */
  readonly now: () => number
}

/** 세션 레지스트리에서 접속 목록을 읽는 묶음을 만든다. */
export function createAdminSessions({ registry, now }: AdminSessionsDeps): AdminSessions {
  return {
    list() {
      const nowMs = now()
      return registry.listBindings().map(({ characterId, connection, link }) => ({
        characterId,
        idleSeconds: Math.floor((nowMs - (connection.lastCommandAt ?? nowMs)) / 1000),
        disconnected: link === 'link-dead',
      }))
    },
  }
}
