import type { ClientCommand, ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { QuitHandlerDeps } from '../accountCommandDeps.js'
import { judgeQuit } from '../../world/quitGate.js'
import { isFightingInRoom } from '../../world/moveGates.js'
import { pleaseWaitMessage } from '../castGates.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError } from '../writeBackCaster.js'

const ROOM_MISSING = '현재 방을 찾을 수 없습니다'

/**
 * `session:quit{id?}`(끝) 명령을 오라클 `command5.c` quit으로 연결하는 핸들러 팩토리(스펙 §3.3).
 *
 * ## 단계 (스펙 §3.3 1~3)
 *   1. `now`를 1회 읽고 라이브 엔트리·현재 방을 해석한다. 없으면 `error{internal}`(종결하지 않는다).
 *   2. `judgeQuit`(방 몬스터와 전투 중 && `now < nextAttackAt + 20`) — 거부는 `pleaseWaitMessage(남은 초)`를
 *      `error{rule_rejected}`로 돌려주고 id를 반향한다. 전투상태가 없으면 `nextAttackAt = 0`(D1).
 *   3. 통과 → `[session:farewell]`. 핸들러는 상태를 바꾸지 않는다(등록·마킹 없음).
 *
 * 종결(4단계)은 `gameFrame.ts`가 송신 뒤 `endSessionOnFarewell`로 `resolveDisconnect(binding, 'quit')`를 불러 한다(D2) —
 * 전투상태 hp·mp 되쓰기·마킹·방 점유 해제·관찰자 `exited`는 기존 종결 어댑터 몫이다.
 */
export function createQuitHandler(deps: QuitHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 session:quit에만 이 핸들러를 연결한다.
    if (command.type !== 'session:quit') return undefined
    const { characterId } = actor

    // (1) 시각 1회 → 라이브 엔트리 → 현재 방.
    const now = deps.now()
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return liveMissingError(command.id)
    const room = deps.tryMoveDeps.resolveRoom(live.character.currentRoom)
    if (room === undefined) return makeErrorEvent('internal', ROOM_MISSING, command.id)

    // (2) 전투 직후 게이트.
    const judgement = judgeQuit({
      fighting: isFightingInRoom(room, characterId),
      now,
      nextAttackAt: deps.combatRegistry.get(characterId)?.nextAttackAt ?? 0,
    })
    if (!judgement.ok) {
      return makeErrorEvent('rule_rejected', pleaseWaitMessage(judgement.waitSeconds), command.id)
    }

    // (3) 작별 — 종결 신호.
    return [{ type: 'session:farewell' }]
  }
}
