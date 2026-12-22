import { MARRIAGE_TEXT, normalizeChatText, type ClientCommand, type ServerEvent } from 'shared'
import { isMarried, judgeMarriageSay } from '../../marriage/marriageRules.js'
import type { ActorContext } from '../actorContext.js'
import { isolateCall, safeLogError } from '../isolate.js'
import type { MarriageHandlerDeps } from '../marriageDeps.js'
import type { CommandHandler } from '../router.js'
import { makeErrorEvent } from '../serverEvent.js'
import { nameSeenBy, subjectFrom } from './groupSubject.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import { findLiveSpouse } from './marriageSpouse.js'

/**
 * 사랑말(`marriage:say`) 핸들러 — 원본 `m_send`(command11.c:1235-1274). 배우자에게만 가는 통로라 원본처럼 침묵과
 * 듣기 거부를 보지 않는다(D7). 배우자를 찾을 때도 가시성을 보지 않고, 이름만 받는 쪽 시점으로 가린다(`%M`).
 */
export function createMarriageSayHandler(deps: MarriageHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 marriage:say에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'marriage:say') return undefined
    const scope = resolveLiveScope(deps, actor.characterId, command.id)
    if (!scope.ok) return scope.error
    const { character } = scope.live

    const married = isMarried(character)
    const spouse = findLiveSpouse(deps, character)
    const text = normalizeChatText(command.text)
    const verdict = judgeMarriageSay({ married, spouseLive: spouse !== undefined, text })
    if (verdict.kind === 'rejected') {
      return makeErrorEvent('rule_rejected', MARRIAGE_TEXT[verdict.reason], command.id)
    }
    // 전달 판정은 찾은 배우자에게만 나온다 — 타입을 좁히는 방어선이다.
    if (spouse === undefined) {
      return makeErrorEvent('rule_rejected', MARRIAGE_TEXT.spouseAway, command.id)
    }

    // 명령당 시각 1회 — 두 사람의 flags를 같은 시각으로 합성한다.
    const now = deps.now()
    const self = subjectFrom(character, now)
    const partner = subjectFrom(spouse.character, now)
    const said = (direction: 'sent' | 'received', name: string | null): ServerEvent => ({
      type: 'marriage:said',
      direction,
      name,
      text,
    })
    // 연결이 끊긴 유예 중 배우자는 송신만 사라진다. 송신 실패도 거부로 바꾸지 않는다.
    const fields = { actorId: self.id, recipientId: partner.id }
    isolateCall(safeLogError(deps.logger), fields, '사랑말 송신 실패', () => {
      const received = said('received', nameSeenBy(self, partner.id, partner.flags)) // :1271
      deps.sendToCharacter(partner.id, received)
    })
    return said('sent', nameSeenBy(partner, self.id, self.flags)) // :1264
  }
}
