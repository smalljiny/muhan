import type { ClientCommand, ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { SaveHandlerDeps } from '../accountCommandDeps.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { liveMissingError } from '../writeBackCaster.js'

/**
 * `character:save{id?}`(저장) 명령을 오라클 `command8.c` savegame(c8:715-752)으로 연결하는 핸들러 팩토리(스펙 §3.4).
 *
 * ## 단계 (스펙 §3.4 1~3)
 *   1. 라이브 엔트리를 해석한다. 없으면 `error{internal}`(마킹하지 않는다).
 *   2. 전투상태가 있으면 `applyVitals`로 hp·mp를 얹은 문서(하한 0 클램프)를, 없으면 문서 그대로를
 *      `liveRegistry.register` → `markCharacterDirty` 순서로 확정한다(세션 종결 어댑터 1·2단계와 같은 순서·이유 —
 *      세션 중 hp·mp의 진실은 전투상태다).
 *   3. `[character:saved]`. 원문 "저장하였습니다."(c8:748)는 이벤트에 문구 필드가 없어 클라이언트 표시가 가진다.
 *
 * ## 동기 저장을 쓰지 않는 이유 (D4)
 * 동기 즉시 저장은 수락 대기 엔트리를 막지 못하는 틈이 있다. 그래서 write-behind 마킹만 하고 다른 상태와 같은
 * 저장 주기로 영속된다. 원본 `save_ply` 실패도 같은 문구를 냈으므로(c8:737-740) 관찰 결과가 같다.
 *
 * ## 시간제 효과 정리를 부르지 않는 이유 (D5)
 * 원본 savegame은 `update_ply`를 부르지 않는다 — 저장은 만료 효과 해제·문구를 내지 않는다.
 * 착용품 내림(c8:724-733)은 포트 문서가 착용을 별도 필드로 저장해 필요 없다.
 */
export function createSaveHandler(deps: SaveHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 character:save에만 이 핸들러를 연결한다.
    if (command.type !== 'character:save') return undefined
    const { characterId } = actor

    // (1) 라이브 엔트리.
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return liveMissingError(command.id)

    // (2) 전투상태 hp·mp를 얹어 등록 → 마킹.
    const combat = deps.combatRegistry.get(characterId)
    const character = combat === undefined ? live.character : applyVitals(live.character, combat)
    deps.liveRegistry.register({ ...live, character })
    deps.markCharacterDirty(characterId, character)

    // (3) 저장 완료.
    return [{ type: 'character:saved' }]
  }
}
