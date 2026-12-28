import type { AttackHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { MoveBaseDeps, MoveFallDeps, MoveHandlerDeps } from './handlers/move.js'
import { createApplyFall } from './climbFall.js'

/**
 * world:move 의존을 조립한다(계획 P1·P2, 불변식 #3).
 *
 * 라이브 조립의 기본 이동 묶음(`base`)에 등반 낙상 의존을 더한다. 신규 원재료가 없다.
 * - 레지스트리·사망 seam·송신기·전쟁 상태·logger·굴림(`climbRng`)은 `attackDeps`의 **같은 인스턴스**다. 새로 만들면 낙상이
 *   공격·도망과 다른 라이브 상태(hp)나 다른 굴림 스트림을 본다.
 * - 방 해석·이름·flags 리졸버·presence 방송기(`broadcastLeave`·`broadcastJoin`)는 `base`의 참조다. presence는
 *   `AttackHandlerDeps.presence`를 넓히지 않고 `base.tryMoveDeps`의 두 방송 seam으로 만든다(P1).
 * - 낙상 피해 되쓰기 마킹은 `base.markCharacterDirty`다.
 *
 * 도망·아이템 사용·정보 조립은 `base`를 그대로 받는다 — 등반 단계를 타는 경로는 이동 명령뿐이다.
 */
export function createMoveDeps(base: MoveBaseDeps, attackDeps: AttackHandlerDeps): MoveHandlerDeps {
  const fall: MoveFallDeps = {
    liveRegistry: attackDeps.liveRegistry,
    combatRegistry: attackDeps.combatRegistry,
    firePlayerDeath: attackDeps.firePlayerDeath,
    resolveRoomById: base.tryMoveDeps.resolveRoom,
    sendToCharacter: attackDeps.sendToCharacter,
    sendToRoom: attackDeps.sendToRoom,
    familyWar: attackDeps.familyWar,
    revival: {
      resolveCharacterName: base.resolveCharacterName,
      resolveActorFlags: base.resolveActorFlags,
      resolveSightTraits: base.resolveSightTraits,
      resolveKnownRoom: base.resolveKnownRoom,
      currentHour: base.currentHour,
      presence: {
        broadcastLeave: base.tryMoveDeps.broadcastLeave,
        broadcastJoin: base.tryMoveDeps.broadcastJoin,
      },
    },
    logger: attackDeps.logger,
  }
  const applyFall = createApplyFall({
    ...fall,
    markCharacterDirty: base.markCharacterDirty,
    resolveCharacterName: base.resolveCharacterName,
    resolveActorFlags: base.resolveActorFlags,
  })
  return {
    ...base,
    tryMoveDeps: { ...base.tryMoveDeps, climbRng: attackDeps.rng, applyFall },
    fall,
  }
}
