import type { ClientCommand, ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { PrepareHandlerDeps } from '../movementCommandDeps.js'
import { judgePrepare, nextTrapPrepare, PREPARE_MESSAGES } from '../../world/trapPrepare.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { setTrapPrepare } from '../../character/trapPrepare.js'
import { pleaseWaitMessage } from '../castGates.js'
import { makeErrorEvent } from '../serverEvent.js'
import { notifyPrepareObserved } from './movementObservers.js'
import { liveMissingError } from '../writeBackCaster.js'

const ROOM_MISSING = '현재 방을 찾을 수 없습니다'

/**
 * `world:prepare{id?}`(경계) 명령을 오라클 `command9.c:439-472` `prepare()`로 연결하는 핸들러 팩토리(스펙 §3.4).
 *
 * ## 단계 (스펙 §3.4 1~5)
 *   1. `now`를 1회 읽고 라이브 엔트리·현재 방을 해석한다. 없으면 `error{internal}` — 대기를 소모하지 않는다.
 *   2. `judgePrepare` — 이미 경계 중이면 원문, 대기가 남았으면 `pleaseWaitMessage(남은 초)`를
 *      `error{rule_rejected}`로 돌려준다(명령 id 반향).
 *   3. flags를 1회 합성하고 `trapPrepare = nextTrapPrepare(...)`(DM 0초·그 밖 15초, 실명이면 `active: false` — D16)
 *      새 문서를 register·마킹한다. 대기는 비영속 저장소가 아니라 문서 필드로 영속한다(D7).
 *   4. 관찰자 `world:prepareObserved` — PDMINV 억제 없음, 투명 행위자는 비감지 관찰자에게 생략(D5).
 *   5. 반환 `[world:prepared]` — 실명이어도 문구는 나간다(원본은 두 문구 뒤에 플래그만 끈다).
 *
 * 은신·투명을 풀지 않는다(원본 `prepare()`가 건드리지 않는다).
 */
export function createPrepareHandler(deps: PrepareHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 world:prepare에만 이 핸들러를 연결한다.
    if (command.type !== 'world:prepare') return undefined
    const { characterId } = actor

    // (1) 시각 1회 → 라이브 엔트리 → 현재 방.
    const now = deps.now()
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return liveMissingError(command.id)
    const { character } = live
    const room = deps.tryMoveDeps.resolveRoom(character.currentRoom)
    if (room === undefined) return makeErrorEvent('internal', ROOM_MISSING, command.id)

    // (2) 판정 — 이미 경계 → 대기.
    const judgement = judgePrepare(character.trapPrepare, now)
    if (judgement.kind === 'already') {
      return makeErrorEvent('rule_rejected', PREPARE_MESSAGES.already, command.id)
    }
    if (judgement.kind === 'wait') {
      return makeErrorEvent('rule_rejected', pleaseWaitMessage(judgement.seconds), command.id)
    }

    // (3) flags 1회 합성 → 경계 상태·다음 시도 시각 영속.
    const actorFlags = composeCharacterFlags(character, now)
    const next = setTrapPrepare(
      character,
      nextTrapPrepare({ now, classId: character.class, blind: F_ISSET(actorFlags, PBLIND) }),
    )
    deps.liveRegistry.register({ ...live, character: next })
    deps.markCharacterDirty(characterId, next)

    // (4) 관찰자 통지 → (5) 응답.
    notifyPrepareObserved(deps, room, characterId, actorFlags)
    return [{ type: 'world:prepared' }]
  }
}
