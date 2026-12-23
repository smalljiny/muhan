import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { TryMoveBaseDeps } from '../world/tryMove.js'
import type { AttackHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { MoveBaseDeps } from './handlers/move.js'

/**
 * 끝(`session:quit`) 핸들러 의존 묶음(account-environment-commands 스펙 §3.3, D14). 모든 필드가 라이브 월드 묶음의
 * **기존 인스턴스**다.
 *
 * - `liveRegistry`: 라이브 엔트리 조회(현재 방 번호). 핸들러는 등록하지 않는다(`get`만).
 * - `combatRegistry`: 전투상태 `nextAttackAt` 조회(`get`만). 없으면 0으로 본다(D1).
 * - `tryMoveDeps.resolveRoom`: 현재 방 해석(전투 판정 `isFightingInRoom`).
 * - `now`: 명령당 1회 읽는 단조 틱.
 *
 * 마킹·종결 함수는 싣지 않는다 — 핸들러는 상태를 바꾸지 않고, 종결은 `gameFrame.ts`가 `session:farewell`을 보고
 * `resolveDisconnect(binding, 'quit')`로 한다(D2). 라우터 모듈을 런타임 import하지 않는다(`import type`뿐).
 */
export interface QuitHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  readonly tryMoveDeps: Pick<TryMoveBaseDeps, 'resolveRoom'>
  readonly now: () => number
}

/**
 * 끝 묶음을 조립한다 — 레지스트리는 공격 deps, 방 해석·시계는 이동 deps에서 참조 그대로 고른다(새 원재료 없음, D14).
 */
export function assembleQuitDeps(
  moveDeps: MoveBaseDeps,
  attackDeps: AttackHandlerDeps,
): QuitHandlerDeps {
  return {
    liveRegistry: attackDeps.liveRegistry,
    combatRegistry: attackDeps.combatRegistry,
    tryMoveDeps: moveDeps.tryMoveDeps,
    now: moveDeps.now,
  }
}

/**
 * 저장(`character:save`) 핸들러 의존 묶음(account-environment-commands 스펙 §3.4, D4·D14). 모든 필드가 라이브 월드
 * 묶음의 **기존 인스턴스**다.
 *
 * - `liveRegistry`: 라이브 엔트리 조회와 전투상태 hp·mp를 얹은 문서의 재등록(`get`·`register`).
 * - `combatRegistry`: 세션 중 hp·mp의 진실인 전투상태 조회(`get`만).
 * - `markCharacterDirty`: write-behind 저장 마킹 seam.
 *
 * 동기 저장 seam은 싣지 않는다(D4) — 저장은 다른 상태와 같은 write-behind 주기로 영속된다.
 */
export interface SaveHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  readonly markCharacterDirty: MarkCharacterDirty
}

/**
 * 저장 묶음을 조립한다 — 레지스트리는 공격 deps, 마킹 seam은 이동 deps에서 참조 그대로 고른다(새 원재료 없음, D14).
 */
export function assembleSaveDeps(
  moveDeps: MoveBaseDeps,
  attackDeps: AttackHandlerDeps,
): SaveHandlerDeps {
  return {
    liveRegistry: attackDeps.liveRegistry,
    combatRegistry: attackDeps.combatRegistry,
    markCharacterDirty: moveDeps.markCharacterDirty,
  }
}
