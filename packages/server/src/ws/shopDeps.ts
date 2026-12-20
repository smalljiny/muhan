import type { RoomNode } from 'shared'
import type { MarkObjectDeleted } from '../save/markObjectDeleted.js'
import type { MarkObjectDirty } from '../save/markObjectDirty.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/** 방 번호 → 라이브 방 노드 리졸버 — 창고 방(`roomId + 1`)을 찾는다(스펙 D3). */
export type ResolveRoomById = (roomId: number) => RoomNode | undefined

/**
 * 상점이 쓰는 아이템 명령 seam — 영속 마킹과 새 문서 id. 아이템 명령 묶음(`ItemCommandDeps`)과 같은 인스턴스를
 * 받지만 그 타입을 import하지 않고 필드만 구조적으로 받는다 — `itemCommandDeps.ts`는 줍기 핸들러를 거쳐 라우터에
 * 닿으므로, import하면 라우터 → 상점 핸들러 → 이 모듈 → 라우터 순환이 생긴다(`itemUseDeps.ts` 선례).
 */
export interface ShopItemDeps {
  readonly markCharacterDirty: MarkCharacterDirty
  /** 금화가 빠지는 캐릭터 마킹(사·수리) — 꼬리 이동 seam이다. */
  readonly markCharacterDirtyRelocating: MarkCharacterDirty
  readonly markObjectDirty: MarkObjectDirty
  readonly markObjectDeleted: MarkObjectDeleted
  readonly newObjectId: () => string
}

/**
 * 상점 명령(품목·사·팔아·가치·수리) 의존 묶음 — 시전 deps와 아이템 명령 묶음의 부분집합에 방 번호 리졸버를 더한다.
 *
 * - 은신 해제·시계·rng·방 송신기·이름·flags 리졸버·로거는 시전 deps 인스턴스다(#3).
 * - 영속은 기존 write-behind 마킹 seam만 쓴다(스펙 D8) — 더하는 쪽은 `markObjectDirty`·`markCharacterDirty`,
 *   빠지는 쪽은 `markObjectDeleted`(꼬리 이동 툼스톤)와 금화가 빠지는 캐릭터의 `markCharacterDirtyRelocating`
 *   (꼬리 이동). 은행 직접 쓰기는 싣지 않는다.
 * - `newObjectId`는 사 복제본의 새 `_id` 생성기다(스펙 D5).
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `doorDeps.ts` 선례).
 */
export type ShopHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'now'
  | 'rng'
  | 'releaseStealth'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'logger'
> &
  ShopItemDeps & {
    readonly resolveRoomById: ResolveRoomById
  }

/**
 * 상점 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(재생성 없음, `assembleDoorDeps` 선례).
 */
export function assembleShopDeps(
  castDeps: CastHandlerDeps,
  itemDeps: ShopItemDeps,
  resolveRoomById: ResolveRoomById,
): ShopHandlerDeps {
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    now: castDeps.now,
    rng: castDeps.rng,
    releaseStealth: castDeps.releaseStealth,
    sendToRoom: castDeps.sendToRoom,
    resolveCharacterName: castDeps.resolveCharacterName,
    resolveActorFlags: castDeps.resolveActorFlags,
    logger: castDeps.logger,
    markCharacterDirty: itemDeps.markCharacterDirty,
    markCharacterDirtyRelocating: itemDeps.markCharacterDirtyRelocating,
    markObjectDirty: itemDeps.markObjectDirty,
    markObjectDeleted: itemDeps.markObjectDeleted,
    newObjectId: itemDeps.newObjectId,
    resolveRoomById,
  }
}
