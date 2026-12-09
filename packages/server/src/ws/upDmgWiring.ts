import type { RoomNode } from 'shared'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { CombatRng } from '../combat/dice.js'
import { createUpDmgRng } from '../combat/upDmg.js'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import type { UpDmgHandlerDeps } from './handlers/upDmg.js'
import type { SendToRoom } from './roomBroadcast.js'
import type { UpDmgExpire } from './upDmgExpiry.js'

/**
 * 잠력격발 조립(#249, 불변식 #3) — `createLiveWorldWiring`에서 잠력격발 명령 의존을 분리한다(hideWiring 선례).
 *
 * 새로 **1회** 만드는 것은 굴림 seam(`createUpDmgRng(mrand)`) 하나다. 만료 정리 루틴은 `createLiveWorldWiring`이
 * 1회 만든 인스턴스(`LiveWorldWiring.upDmgExpiry`)를 그대로 받는다 — 만료 슬롯 처리기와 같은 참조여야 같은
 * 만료를 두 경로가 따로 처리하지 않는다(D21). 나머지(라이브·전투 레지스트리·마킹·시계·by-character 방 리졸버·
 * 이름 리졸버·방 송신기·logger)는 다른 명령 deps에 준 인스턴스다.
 */

/** 잠력격발 조립 부품 — 전부 `createLiveWorldWiring`이 이미 1회씩 만든 인스턴스다. */
export interface UpDmgWiringParts {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly combatRegistry: Pick<CombatRegistry, 'get' | 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
  /** 묶음 단일 시계(`bundle.now`). */
  readonly now: () => number
  /** by-character 방 리졸버. */
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly resolveCharacterName: ResolveCharacterName
  readonly sendToRoom: SendToRoom
  /** 만료 슬롯과 공유하는 만료 정리 루틴(D21). */
  readonly upDmgExpiry: UpDmgExpire
  /** 굴림의 `mrand` — 공격과 같은 굴림 seam(`defaultCombatRng`). */
  readonly mrand: CombatRng
  readonly logger: Pick<EntryLogger, 'error'>
}

/** 잠력격발 명령 deps를 조립한다. 생성 시 굴리지 않는다. */
export function createUpDmgDeps(parts: UpDmgWiringParts): UpDmgHandlerDeps {
  return {
    liveRegistry: parts.liveRegistry,
    combatRegistry: parts.combatRegistry,
    resolveRoom: parts.resolveRoom,
    now: parts.now,
    markCharacterDirty: parts.markCharacterDirty,
    upDmgRng: createUpDmgRng(parts.mrand),
    upDmgExpiry: parts.upDmgExpiry,
    resolveCharacterName: parts.resolveCharacterName,
    sendToRoom: parts.sendToRoom,
    logger: parts.logger,
  }
}
