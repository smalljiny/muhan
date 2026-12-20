import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import {
  createChatSessionStore,
  type ChatSessionStore,
  type ResolveConnection,
} from './chatSessionState.js'

/**
 * 소셜 채팅(잡담·환호, 뒤 Story의 이야기·대답·듣기거부) 의존 묶음 — 시전 deps의 부분집합과 접속 단위 상태다.
 *
 * - 라이브·전투 레지스트리·flags·이름 리졸버·시계·마킹·송신기·로거는 시전 deps 인스턴스다(#3). 방 뷰·관찰자 통지와
 *   같은 이름 리졸버를 써야 표시 이름이 어긋나지 않는다.
 * - `resolveConnection`은 세션 레지스트리의 live 바인딩 연결을 찾는다. `chatSessions`는 연결별 상태 저장소다(D9).
 * - 잡담·환호는 은신을 풀지 않으므로 은신 해제 헬퍼를 싣지 않는다(스펙 §3.4).
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `teachDeps.ts` 선례).
 */
export type SocialChatDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'resolveActorFlags'
  | 'resolveCharacterName'
  | 'now'
  | 'markCharacterDirty'
  | 'sendToCharacter'
  | 'logger'
> & {
  readonly resolveConnection: ResolveConnection
  readonly chatSessions: ChatSessionStore
}

/** 소셜 채팅 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣고 채팅 상태 저장소를 1회 만든다. */
export function assembleSocialChatDeps(
  castDeps: CastHandlerDeps,
  resolveConnection: ResolveConnection,
): SocialChatDeps {
  return {
    liveRegistry: castDeps.liveRegistry,
    combatRegistry: castDeps.combatRegistry,
    resolveActorFlags: castDeps.resolveActorFlags,
    resolveCharacterName: castDeps.resolveCharacterName,
    now: castDeps.now,
    markCharacterDirty: castDeps.markCharacterDirty,
    sendToCharacter: castDeps.sendToCharacter,
    logger: castDeps.logger,
    resolveConnection,
    chatSessions: createChatSessionStore(),
  }
}
