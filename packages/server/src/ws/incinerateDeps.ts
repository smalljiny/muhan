import type { RoomNode } from 'shared'
import type { MarkObjectDeleted } from '../save/markObjectDeleted.js'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { createHideCooldowns, type HideCooldowns } from './hideCooldowns.js'
import type { SendToRoom } from './roomBroadcast.js'
import type { ReleaseStealth } from './stealthRelease.js'

/**
 * 태워가 쓰는 아이템 명령 seam — 아이템 명령 묶음(`ItemCommandDeps`)과 같은 인스턴스를 받지만 그 타입을 import하지
 * 않고 필드만 구조적으로 받는다(`giveDeps.ts` 선례 — `itemCommandDeps.ts`는 라우터에 닿는다).
 *
 * - `markCharacterDirty`는 보상 받은 캐릭터(더하는 쪽) 일반 seam, `markObjectDeleted`는 태운 물건 툼스톤(지우는
 *   쪽) 꼬리 이동 seam이다(스펙 D6).
 */
export interface IncinerateItemDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly now: () => number
  readonly logger: Pick<EntryLogger, 'error'>
  readonly resolveCharacterName: ResolveCharacterName
  readonly resolveActorFlags: ResolveActorFlags
  readonly sendToRoom: SendToRoom
  /** 은신 해제 헬퍼(#247) — 다른 해제 지점과 같은 참조다(#3). */
  readonly releaseStealth: ReleaseStealth
  readonly markCharacterDirty: MarkCharacterDirty
  readonly markObjectDeleted: MarkObjectDeleted
}

/**
 * 태워 명령(`item:incinerate`) 의존 묶음 — 아이템 명령 seam에 시전 deps의 굴림·벽시계(행운 판정, D5)와 태워
 * 전용 대기 저장소(D7)를 더한다. 라우터 모듈을 import하지 않는다(순환 방지).
 */
export type IncinerateHandlerDeps = IncinerateItemDeps &
  Pick<CastHandlerDeps, 'rng' | 'wallClockSec'> & {
    /** 태워 대기(원본 `ply_burn_time`) — 캐릭터 id별 비영속, 성공 때만 2초를 기록한다. */
    readonly cooldowns: HideCooldowns
  }

/**
 * 태워 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣고(liveWorldWiring 불변식 #3), 대기 저장소만 조립마다
 * 새로 만든다(`pickCooldowns`와 같은 구현의 별도 인스턴스, D7).
 */
export function assembleIncinerateDeps(
  castDeps: Pick<CastHandlerDeps, 'rng' | 'wallClockSec'>,
  itemDeps: IncinerateItemDeps,
): IncinerateHandlerDeps {
  return {
    rng: castDeps.rng,
    wallClockSec: castDeps.wallClockSec,
    liveRegistry: itemDeps.liveRegistry,
    resolveRoom: itemDeps.resolveRoom,
    now: itemDeps.now,
    logger: itemDeps.logger,
    resolveCharacterName: itemDeps.resolveCharacterName,
    resolveActorFlags: itemDeps.resolveActorFlags,
    sendToRoom: itemDeps.sendToRoom,
    releaseStealth: itemDeps.releaseStealth,
    markCharacterDirty: itemDeps.markCharacterDirty,
    markObjectDeleted: itemDeps.markObjectDeleted,
    cooldowns: createHideCooldowns(),
  }
}
