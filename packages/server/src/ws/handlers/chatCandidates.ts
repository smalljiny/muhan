import type { SocialChatDeps } from '../chatChannelDeps.js'
import type { ConnectionContext } from '../connection.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'

/** 이야기·대답·듣기거부의 대상 후보 — 라이브 엔트리와 그 live 연결. */
export interface TellCandidate {
  readonly live: LiveCharacter
  readonly connection: ConnectionContext
}

/** 라이브 엔트리 중 live 연결이 있는 캐릭터만 등록 순서대로 모은다(OQ1·OQ2). */
export function liveCandidates(deps: SocialChatDeps): TellCandidate[] {
  const candidates: TellCandidate[] = []
  for (const live of deps.liveRegistry.list()) {
    const connection = deps.resolveConnection(live.character._id)
    if (connection !== undefined) candidates.push({ live, connection })
  }
  return candidates
}
