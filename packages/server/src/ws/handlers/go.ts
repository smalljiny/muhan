import type { ClientCommand, ServerEvent } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { isClimbRollRequired } from '../../world/climb.js'
import { findExit } from '../../world/findExit.js'
import { createGoMoveProfile, GO_TEXT } from '../../world/goGates.js'
import { moveThroughExit } from '../../world/tryMove.js'
import { pleaseWaitMessage } from '../castGates.js'
import { safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import { buildMoveActor, moveResponse, notifyFallDeath, type MoveHandlerDeps } from './move.js'

/**
 * `world:go{exit?, exitOrdinal?, id?}` 명령 핸들러 — 원본 `go`(command6.c:76-356, `가`·`들어가`) 이식.
 *
 * 사전 단계(스펙 §3.3 1~6, 거부되면 아무 상태도 바뀌지 않는다):
 *   1. `world:go`가 아니면 undefined(방어 narrow — 라우터는 이 type에만 연결한다).
 *   2. 라이브 엔트리 없음 → `error{internal}`(이동 핸들러와 같다).
 *   3. `exit` 없음 → "어디로 가고 싶으세요?"(command6.c:94-97).
 *   4. 출발 방 = 라이브 문서 `currentRoom`. 이동 시각 `now`로 P-flag를 1회 합성한다.
 *   5. `findExit`(원본 `find_ext`, room.c:736-761 — 접두·서수, XNOSEE 제외, PDINVI 없으면 XINVIS 제외,
 *      XSECRT 허용)로 출구를 정한다. 출발 방이나 출구가 없으면 "그런 출구는 없습니다."(command6.c:99-105).
 *      PDINVI는 합성 flags에서 읽으므로 투명 감지 주문 효과도 들어간다. 침묵(:107) 등 게이트보다 앞이다.
 *   6. 전투상태가 없고 정한 출구가 등반 판정 출구면 `error{internal}`로 격리한다(이동 핸들러 P3와 같다).
 *
 * 출구가 정해진 뒤에는 `moveThroughExit`에 `go` 프로필(go 게이트 순서·문구, named presence, 공격 대기
 * command6.c:204-210)을 넘긴다. 공격 대기 문구는 이 계층이 `pleaseWaitMessage`로 만들고, 전투상태가 없으면
 * 다음 공격 시각 0으로 통과한다. 응답 조립(낙상 → 은신 실패 → 방·거부, 성공 시 currentRoom 갱신 → 도착 경계
 * 해제 → 마킹)과 낙상 사망 통지는 방향 이동과 같은 `move.ts` 함수를 쓴다(D10·D12).
 *
 * 이식하지 않는 단계(D1 — 방향 이동에도 없다): 추적 기록 `RPTRAK`(:239-240), 추종자 재귀·`MDMFOL` 동행(:308-319),
 * 적대 `MFOLLO` 몬스터 추격(:321-352), 함정 발동 `check_traps`(:354), DM 투명 `PDMINV` 방송 생략(:294).
 */
export function createGoHandler(deps: MoveHandlerDeps): CommandHandler {
  const logError = safeLogError(deps.fall.logger)
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // (1) 방어 narrow.
    if (command.type !== 'world:go') return undefined

    // (2) 방 위치 단일 출처 — 라이브 미등록 actor는 격리한다.
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }

    // (3) 인자 없음(command6.c:94-97).
    if (command.exit === undefined) {
      return makeErrorEvent('rule_rejected', GO_TEXT.noArgument, command.id)
    }

    // (4)·(5) 출발 방과 출구 해석 — flags는 이동 시각으로 1회 합성해 해석과 게이트가 함께 쓴다.
    const now = deps.now()
    const flags = composeCharacterFlags(live.character, now)
    const sourceRoom = deps.tryMoveDeps.resolveRoom(live.character.currentRoom)
    const exit =
      sourceRoom === undefined
        ? undefined
        : findExit(sourceRoom, command.exit, command.exitOrdinal ?? 1, flags)
    if (sourceRoom === undefined || exit === undefined) {
      return makeErrorEvent('rule_rejected', GO_TEXT.exitNotFound, command.id)
    }

    // (6) 낙상 판정 hp는 전투상태 기준 — 없으면 등반 판정 출구만 격리한다(상태를 새로 만들지 않는다).
    const state = deps.fall.combatRegistry.get(actor.characterId)
    if (state === undefined && isClimbRollRequired(exit, flags)) {
      logError({ characterId: actor.characterId }, 'go: 전투상태 없음 — 등반 출구 이동을 격리한다')
      return makeErrorEvent('internal', '캐릭터 전투 상태를 찾을 수 없습니다', command.id)
    }

    // 이동 단계 — go 프로필로 통합 이동 경로를 탄다(공격 대기 13b 포함).
    const moveActor = buildMoveActor(actor.characterId, live, flags, state, now)
    const profile = createGoMoveProfile({
      now,
      nextAttackAt: state?.nextAttackAt ?? 0,
      message: pleaseWaitMessage,
    })
    const result = moveThroughExit(deps.tryMoveDeps, moveActor, sourceRoom, exit, profile)

    // 낙상 사망 — world:fell{died} push 후 사망 통지, 반환 없음. 사망은 등반 단계가 발동해야 일어나고
    // 발동은 전투상태가 있을 때만 하므로(위 가드) state는 항상 있다.
    if (result.fall.kind === 'died') {
      if (state !== undefined) {
        notifyFallDeath(deps, logError, { characterId: actor.characterId, live, state, now })
      }
      return undefined
    }
    return moveResponse(deps, {
      commandId: command.id,
      characterId: actor.characterId,
      live,
      result,
      now,
    })
  }
}
