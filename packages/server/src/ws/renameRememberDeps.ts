import type { RoomNode } from 'shared'
import type { MarkObjectDirty } from '../save/markObjectDirty.js'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * 명명·기억 명령(`item:rename`·`item:remember`) 의존 묶음 — 아이템 명령 묶음(`ItemCommandDeps`)과 같은
 * 인스턴스를 받지만 그 타입을 import하지 않고 필드만 구조적으로 받는다(`forgeDeps.ts`·`incinerateDeps.ts` 선례).
 *
 * - 바뀐 물건 문서 한 건만 일반 seam `markObjectDirty`로 마킹한다(스펙 §3.5). 캐릭터 문서는 바뀌지 않는다.
 * - 원본에 무작위·대기·은신 해제가 없어 그 seam과 대기 저장소를 싣지 않는다(D11).
 *
 * 라우터 모듈을 import하지 않는다(순환 방지).
 */
export interface RenameRememberHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly now: () => number
  readonly logger: Pick<EntryLogger, 'error'>
  readonly resolveCharacterName: ResolveCharacterName
  readonly resolveActorFlags: ResolveActorFlags
  readonly sendToRoom: SendToRoom
  readonly markObjectDirty: MarkObjectDirty
}

/** 명명·기억 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(liveWorldWiring 불변식 #3). */
export function assembleRenameRememberDeps(
  itemDeps: RenameRememberHandlerDeps,
): RenameRememberHandlerDeps {
  return {
    liveRegistry: itemDeps.liveRegistry,
    resolveRoom: itemDeps.resolveRoom,
    now: itemDeps.now,
    logger: itemDeps.logger,
    resolveCharacterName: itemDeps.resolveCharacterName,
    resolveActorFlags: itemDeps.resolveActorFlags,
    sendToRoom: itemDeps.sendToRoom,
    markObjectDirty: itemDeps.markObjectDirty,
  }
}
