import type { ClientCommand, ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { SocialChatDeps } from '../chatChannelDeps.js'
import type { ConnectionContext } from '../connection.js'
import { makeErrorEvent } from '../serverEvent.js'
import { IGNORE_MESSAGES } from '../../chat/chatMessages.js'
import { isIgnored, toggleIgnored } from '../../chat/ignoreList.js'
import { findWhoTarget } from '../../info/whoList.js'
import { F_ISSET, PDMINV } from '../../world/hexFlags.js'
import { liveCandidates } from './chatCandidates.js'

const CONNECTION_MISSING = '세션 연결을 찾을 수 없습니다'

/**
 * `chat:ignore`(듣기거부) 핸들러 팩토리 — 원본 `ignore`(command9.c:566-640, 스펙 §3.5).
 *
 * 목록은 발신자 연결의 채팅 상태(`ignored`)에 있고 접속이 끝나면 사라진다(c9:563-564, D9).
 *   0. 세션 연결이 없으면 `error{internal}`(목록을 둘 곳이 없다).
 *   1. target 생략 → `[chat:ignoreList{names}]`(최근 추가가 앞, c9:577-595). 목록 문자열은 클라이언트가 그린다.
 *   2. 목록에 있으면(대소문자 무시) 빼고 `[chat:ignoreChanged{removed}]`(c9:597-625). 대상의 접속 여부는 보지 않는다.
 *   3. `findWhoTarget`(완전 일치, live 연결 후보)이 찾았고 대상이 DM 투명(PDMINV)이 아니면 캐릭터 이름을 앞에 넣고
 *      `[chat:ignoreChanged{added}]`(c9:627-634).
 *   4. 그 밖은 "그 사용자는 접속중이 아닙니다."(c9:636-637).
 *
 * 목록 크기 상한은 두지 않는다(OQ5 — 추가 대상은 접속 중인 캐릭터뿐이고 입력 속도는 레이트 리밋이 묶는다).
 */
export function createIgnoreHandler(deps: SocialChatDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext) => {
    // defensive narrow — 라우터는 chat:ignore에만 이 핸들러를 연결한다.
    if (command.type !== 'chat:ignore') return undefined
    const connection = deps.resolveConnection(actor.characterId)
    if (connection === undefined) {
      return makeErrorEvent('internal', CONNECTION_MISSING, command.id)
    }
    const { ignored } = deps.chatSessions.get(connection)
    if (command.target === undefined) return [{ type: 'chat:ignoreList', names: [...ignored] }]

    if (!isIgnored(ignored, command.target)) {
      const found = findWhoTarget(
        liveCandidates(deps),
        command.target,
        (c) => c.live.character.name,
      )
      const target = found?.live
      if (target === undefined || F_ISSET(deps.resolveActorFlags(target.character._id), PDMINV)) {
        return makeErrorEvent('rule_rejected', IGNORE_MESSAGES.notConnected, command.id)
      }
      return applyToggle(deps, connection, ignored, target.character.name)
    }
    return applyToggle(deps, connection, ignored, command.target)
  }
}

/** 토글을 연결 상태에 저장하고 결과 이벤트를 만든다. */
function applyToggle(
  deps: SocialChatDeps,
  connection: ConnectionContext,
  ignored: readonly string[],
  name: string,
): readonly ServerEvent[] {
  const toggled = toggleIgnored(ignored, name)
  deps.chatSessions.update(connection, { ignored: toggled.list })
  return [{ type: 'chat:ignoreChanged', name: toggled.name, change: toggled.change }]
}
