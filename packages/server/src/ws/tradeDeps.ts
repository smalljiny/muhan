import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { ShopItemDeps } from './shopDeps.js'

/** 교환이 쓰는 아이템 명령 seam — 더하는 쪽 upsert, 지우는 쪽 툼스톤, 임무 완료 캐릭터(둘 다 꼬리 이동), `_id` 생성기. */
export type TradeItemDeps = Pick<
  ShopItemDeps,
  'markObjectDirty' | 'markObjectDeleted' | 'markCharacterDirtyRelocating' | 'newObjectId'
>

/**
 * 교환 명령(`item:trade`) 의존 묶음 — 시전 deps와 아이템 명령 묶음의 부분집합에 아이템 템플릿 인덱스를 더한다
 * (`merchantDeps.ts` 선례, 스펙 §3.4).
 *
 * `combatRegistry`·`markCharacterDirtyRelocating`은 임무 보상의 완료 확정(`questCommit.ts`)만 쓴다. 원본이 은신을
 * 풀지 않고 굴림이 없어 은신 해제·rng는 싣지 않는다.
 * 라우터 모듈을 import하지 않는다(순환 방지).
 */
export type TradeHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'now'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'logger'
  | 'combatRegistry'
> &
  TradeItemDeps & {
    /** 원하는 아이템·보상(`carry`) 해석과 보상 생성의 출처 — 부팅 때 한 번 로드한 인스턴스. */
    readonly objectTemplates: ObjectTemplateIndex
  }

/** 교환 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(재생성 없음). */
export function assembleTradeDeps(
  castDeps: CastHandlerDeps,
  itemDeps: TradeItemDeps,
  objectTemplates: ObjectTemplateIndex,
): TradeHandlerDeps {
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    now: castDeps.now,
    sendToRoom: castDeps.sendToRoom,
    resolveCharacterName: castDeps.resolveCharacterName,
    resolveActorFlags: castDeps.resolveActorFlags,
    logger: castDeps.logger,
    combatRegistry: castDeps.combatRegistry,
    markObjectDirty: itemDeps.markObjectDirty,
    markObjectDeleted: itemDeps.markObjectDeleted,
    markCharacterDirtyRelocating: itemDeps.markCharacterDirtyRelocating,
    newObjectId: itemDeps.newObjectId,
    objectTemplates,
  }
}
