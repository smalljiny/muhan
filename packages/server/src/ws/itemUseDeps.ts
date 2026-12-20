import type { MarkObjectDeleted } from '../save/markObjectDeleted.js'
import type { MarkObjectDirty } from '../save/markObjectDirty.js'
import type { RelocateDeps, TryMoveBaseDeps } from '../world/tryMove.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { ReadCooldowns } from './readCooldowns.js'

/**
 * 아이템 사용 명령(마셔·읽어·zap·사용, #205) 의존 묶음.
 *
 * 주문 실행기 seam(`CastHandlerDeps` — 라이브·전투 레지스트리·방 해석·시계·이름·flags 리졸버·방 송신기·은신/투명
 * 해제·logger)에 소비 마킹 두 개(아이템 명령 묶음과 같은 인스턴스)와 특수 물약 초인의 돌(pdice 5)의 방 이동 seam을
 * 더한다. 두루마리 읽기 대기 저장소(`readCooldowns`)도 싣는다. 아이템 명령 묶음 타입(`ItemCommandDeps`)은 줍기
 * 핸들러 모듈을 거쳐 라우터에 닿으므로 import하지 않고 필요한 필드만 구조적으로 받는다(라우터 → 마셔 핸들러 → 이
 * 모듈 순환 방지).
 */
export type ItemUseDeps = CastHandlerDeps & {
  /** 충전 감소 문서 마킹 — 아이템 명령 묶음의 `markObjectDirty`와 같은 인스턴스(#3). */
  readonly markObjectDirty: MarkObjectDirty
  /** 파괴·바닥 이동 툼스톤 마킹 — 아이템 명령 묶음의 `markObjectDeleted`와 같은 인스턴스(#3, 꼬리 이동 seam). */
  readonly markObjectDeleted: MarkObjectDeleted
  /**
   * 초인의 돌 이동 seam — 목적지 방 해석(`resolveRoom`, 아이템 `value`)과 점유 재배치 방송·훅. 이동 경로의
   * `tryMoveDeps`와 같은 참조다.
   */
  readonly relocate: RelocateDeps & Pick<TryMoveBaseDeps, 'resolveRoom'>
  /**
   * 두루마리 읽기 대기(LT_READS, 라이브 전용 D8) — wiring이 1회 만들고 세션 종결(`entry.release`)이 같은 참조로
   * 지운다(#3).
   */
  readonly readCooldowns: ReadCooldowns
}

/**
 * 아이템 사용 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(재생성 없음). 시전 deps와 겹치는 필드가 없도록
 * 아이템 명령 묶음에서는 마킹 두 개만 고른다.
 */
export function assembleItemUseDeps(
  castDeps: CastHandlerDeps,
  itemParts: Pick<ItemUseDeps, 'markObjectDirty' | 'markObjectDeleted'>,
  tryMoveDeps: TryMoveBaseDeps,
  readCooldowns: ReadCooldowns,
): ItemUseDeps {
  return {
    ...castDeps,
    markObjectDirty: itemParts.markObjectDirty,
    markObjectDeleted: itemParts.markObjectDeleted,
    relocate: tryMoveDeps,
    readCooldowns,
  }
}
