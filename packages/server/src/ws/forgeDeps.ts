import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { ShopItemDeps } from './shopDeps.js'

/**
 * 대장간 명령(`forge:open`·`forge:make`) 의존 묶음 — 시전 deps 부분집합과 아이템 명령 seam에 템플릿 인덱스
 * (900~904 무명 무기)를 더한다(`merchantDeps.ts` 선례).
 *
 * - 아이템 명령 seam은 상점의 `ShopItemDeps`(구조적 필드, `itemCommandDeps.ts` 타입을 import하지 않는다)를
 *   그대로 쓴다 — 생성·차감이 `applyBuy`를 재사용해 새 문서는 `markObjectDirty`, 금화가 빠지는 캐릭터는 꼬리
 *   이동 `markCharacterDirtyRelocating`으로 마킹한다(스펙 D7). `newObjectId`는 새 무기 소유 문서의 `_id`다.
 * - 원본에 무작위·대기·은신 해제가 없어 `rng`·`releaseStealth`·대기 저장소를 싣지 않는다(D11).
 *
 * 라우터 모듈을 import하지 않는다(순환 방지).
 */
export type ForgeHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'now'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'logger'
> &
  ShopItemDeps & {
    readonly objectTemplates: ObjectTemplateIndex
  }

/** 대장간 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(`assembleMerchantDeps` 선례). */
export function assembleForgeDeps(
  castDeps: CastHandlerDeps,
  itemDeps: ShopItemDeps,
  objectTemplates: ObjectTemplateIndex,
): ForgeHandlerDeps {
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    now: castDeps.now,
    sendToRoom: castDeps.sendToRoom,
    resolveCharacterName: castDeps.resolveCharacterName,
    resolveActorFlags: castDeps.resolveActorFlags,
    logger: castDeps.logger,
    markCharacterDirty: itemDeps.markCharacterDirty,
    markCharacterDirtyRelocating: itemDeps.markCharacterDirtyRelocating,
    markObjectDirty: itemDeps.markObjectDirty,
    markObjectDeleted: itemDeps.markObjectDeleted,
    newObjectId: itemDeps.newObjectId,
    objectTemplates,
  }
}
