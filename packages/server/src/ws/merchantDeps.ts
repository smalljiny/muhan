import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { ShopItemDeps } from './shopDeps.js'

/**
 * 몬스터 상점 명령(선택·구입) 의존 묶음 — 시전 deps와 아이템 명령 묶음의 부분집합에 아이템 템플릿 인덱스를 더한다
 * (`shopDeps.ts` 선례).
 *
 * - 시계·방 송신기·이름·flags 리졸버·로거는 시전 deps 인스턴스다. 원본 두 함수는 은신을 풀지 않고(스펙 §3.2)
 *   rng도 쓰지 않아 `releaseStealth`·`rng`는 싣지 않는다.
 * - 영속은 기존 write-behind 마킹 seam(`markObjectDirty`·`markCharacterDirty`·`markCharacterDirtyRelocating`)만
 *   쓴다(스펙 §3.3). 구입은 지우는 쪽이 없지만 `applyBuy`가 받는 `ShopItemDeps` 형태를 그대로 싣는다.
 * - `newObjectId`는 새 물건 소유 문서의 `_id` 생성기다.
 * - `objectTemplates`는 판매 항목(`carry`) 해석과 새 물건 생성의 출처다 — 부팅 때 한 번 로드한 인스턴스(플랜 P3).
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `doorDeps.ts` 선례).
 */
export type MerchantHandlerDeps = Pick<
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

/**
 * 몬스터 상점 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(재생성 없음, `assembleShopDeps` 선례).
 */
export function assembleMerchantDeps(
  castDeps: CastHandlerDeps,
  itemDeps: ShopItemDeps,
  objectTemplates: ObjectTemplateIndex,
): MerchantHandlerDeps {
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
