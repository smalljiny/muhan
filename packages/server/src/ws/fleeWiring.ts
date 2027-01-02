import type { AttackHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { FleeHandlerDeps } from './handlers/flee.js'
import type { MoveBaseDeps } from './handlers/move.js'

/**
 * combat:flee 의존을 조립한다(P11·불변식 #3).
 *
 * 신규 원재료가 없다. 방 해석·게임시각·방송·훅(`tryMoveDeps`)·시계·마킹·이름 리졸버·은신 판정은 `moveDeps`에서,
 * 쓰기 가능한 라이브 레지스트리·전투 레지스트리·굴림(`rng`)·은신 해제 헬퍼(#247)는 `attackDeps`에서 **같은 인스턴스**로 싣는다.
 * 새로 만들면 도망이 공격·이동과 다른 라이브 상태(hp·위치)나 다른 굴림 스트림을 보게 된다.
 * `liveRegistry`를 `attackDeps`에서 가져오는 것은 `moveDeps`의 것이 `get`만 노출하기 때문이다(실체는 같다).
 */
export function createFleeDeps(
  moveDeps: MoveBaseDeps,
  attackDeps: AttackHandlerDeps,
): FleeHandlerDeps {
  return {
    liveRegistry: attackDeps.liveRegistry,
    combatRegistry: attackDeps.combatRegistry,
    tryMoveDeps: moveDeps.tryMoveDeps,
    rng: attackDeps.rng,
    now: moveDeps.now,
    markCharacterDirty: moveDeps.markCharacterDirty,
    resolveCharacterName: moveDeps.resolveCharacterName,
    resolveActorFlags: moveDeps.resolveActorFlags,
    resolveSightTraits: moveDeps.resolveSightTraits,
    resolveKnownRoom: moveDeps.resolveKnownRoom,
    currentHour: moveDeps.currentHour,
    releaseStealth: attackDeps.releaseStealth,
  }
}
