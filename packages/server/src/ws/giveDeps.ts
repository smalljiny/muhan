import type { RoomNode } from 'shared'
import type { MarkObjectDirty } from '../save/markObjectDirty.js'
import type { EntryLogger } from '../world/entryLogger.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { RoomViewSources } from '../world/roomView.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { SendToRoom } from './roomBroadcast.js'
import type { ReleaseStealth } from './stealthRelease.js'

/**
 * 줘가 쓰는 아이템 명령 seam — 아이템 명령 묶음(`ItemCommandDeps`)과 같은 인스턴스를 받지만 그 타입을 import하지
 * 않고 필드만 구조적으로 받는다(`bankDeps.ts`·`shopDeps.ts` 선례).
 *
 * - 방 뷰 입력(`RoomViewSources`: 이름·flags·시야 특성·게임 시각)은 관찰자 전송(`broadcastToObservers`)이 쓴다.
 * - `markObjectDirty`는 물건 owner 교체 문서 한 건의 마킹이다(D7).
 * - `markCharacterDirty`·`markCharacterDirtyRelocating`은 금화 주기의 "더하는 쪽 먼저, 빠지는 쪽 꼬리 이동"
 *   두 마킹이다(D8, `giveGold.ts`).
 */
export interface GiveItemDeps extends RoomViewSources {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly now: () => number
  readonly logger: Pick<EntryLogger, 'error'>
  readonly sendToRoom: SendToRoom
  /** 은신 해제 헬퍼(#247) — 다른 해제 지점과 같은 참조다(#3). 물건 주기만 부른다(D6). */
  readonly releaseStealth: ReleaseStealth
  readonly markObjectDirty: MarkObjectDirty
  readonly markCharacterDirty: MarkCharacterDirty
  readonly markCharacterDirtyRelocating: MarkCharacterDirty
}

/**
 * 줘 명령(`item:give`·`item:giveGold`) 의존 묶음 — 아이템 명령 seam에 시전 deps의 방 사람·몬스터 리졸버와 개별
 * 송신기를 더한다. 리졸버는 teach·시전과 같은 인스턴스다(D5).
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `doorDeps.ts`·`shopDeps.ts` 선례).
 */
export type GiveHandlerDeps = GiveItemDeps &
  Pick<CastHandlerDeps, 'resolveRoomPlayer' | 'resolveRoomCreature' | 'sendToCharacter'>

/**
 * 줘 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(재생성 없음, `assembleBankDeps` 선례,
 * liveWorldWiring 불변식 #3).
 */
export function assembleGiveDeps(
  castDeps: CastHandlerDeps,
  itemDeps: GiveItemDeps,
): GiveHandlerDeps {
  return {
    resolveRoomPlayer: castDeps.resolveRoomPlayer,
    resolveRoomCreature: castDeps.resolveRoomCreature,
    sendToCharacter: castDeps.sendToCharacter,
    liveRegistry: itemDeps.liveRegistry,
    resolveRoom: itemDeps.resolveRoom,
    now: itemDeps.now,
    logger: itemDeps.logger,
    resolveCharacterName: itemDeps.resolveCharacterName,
    resolveActorFlags: itemDeps.resolveActorFlags,
    resolveSightTraits: itemDeps.resolveSightTraits,
    resolveKnownRoom: itemDeps.resolveKnownRoom,
    currentHour: itemDeps.currentHour,
    sendToRoom: itemDeps.sendToRoom,
    releaseStealth: itemDeps.releaseStealth,
    markObjectDirty: itemDeps.markObjectDirty,
    markCharacterDirty: itemDeps.markCharacterDirty,
    markCharacterDirtyRelocating: itemDeps.markCharacterDirtyRelocating,
  }
}

/** 이름 해석 — 방 뷰와 같은 리졸버, 미해석이면 라이브 문서 이름으로 폴백한다(이벤트 이름은 빈 문자열 불가). */
export function nameOf(deps: GiveHandlerDeps, live: LiveCharacter): string {
  const name = deps.resolveCharacterName(live.character._id)
  return name === undefined || name === '' ? live.character.name : name
}
