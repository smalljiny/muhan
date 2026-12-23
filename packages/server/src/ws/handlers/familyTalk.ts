import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { isSilenced } from '../../chat/silence.js'
import { judgeFamilySay } from '../../family/familyTalkNewsRules.js'
import type { ActorContext } from '../actorContext.js'
import type { FamilyHandlerDeps } from '../familyDeps.js'
import { mirrorId } from './familyActor.js'
import { internalError, sendIsolated } from './familyCommand.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 패거리말(`family:say`) 핸들러 — 원본 `family_talk`(command11.c:729-771), family-talk-news 스펙 §3.2.
 *
 * - 캐릭터 거울만 보고 전 구간을 동기로 처리한다. 패거리 레인과 DB를 쓰지 않는다(D3).
 * - 거울이 켜져 있어도 접속 뒤 소속을 아직 확인하지 못했으면 옛 거울일 수 있다. 화자는 침묵·빈 말보다 먼저
 *   거부하고 청자는 건너뛴다(family-membership-hardening 스펙 §3.3). 표시는 메모리에서 읽는다.
 * - 이야기 듣기 거부·듣기거부 목록·실명·방 위치를 보지 않고, 투명한 화자의 이름도 가리지 않는다(D2).
 * - 운영자 도청(W5, command11.c:768-769)은 옮기지 않는다. 이야기·그룹말도 옮기지 않았고 포트에 도청
 *   플래그가 없다(D4).
 */
export function createFamilySayHandler(
  deps: FamilyHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  const { tracker } = deps.store
  return (command, { characterId }) => {
    // 라우터는 family:say에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'family:say') return undefined
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return internalError(command)

    const familyId = mirrorId(live)
    if (familyId !== null && tracker.isUnverified(characterId)) {
      return ruleRejected(FAMILY_TEXT.busy, command.id)
    }
    const decision = judgeFamilySay({
      isMember: familyId !== null,
      silenced: isSilenced(deps.resolveActorFlags, characterId),
      text: command.text,
    })
    if (!decision.ok) return ruleRejected(decision.message, command.id)

    const said: ServerEvent = {
      type: 'family:said',
      speakerCharacterId: characterId,
      speakerName: live.character.name,
      text: decision.text,
    }
    for (const listener of deps.liveRegistry.list()) {
      const listenerId = listener.character._id
      if (listenerId === characterId || mirrorId(listener) !== familyId) continue
      if (tracker.isUnverified(listenerId)) continue
      sendIsolated(deps, listenerId, said)
    }
    // 화자는 같은 줄을 명령 응답으로 한 번만 받는다(W4 command11.c:760-767).
    return [said]
  }
}
