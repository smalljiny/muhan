import type { RoomNode, ServerEvent } from 'shared'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { CombatRng } from '../combat/dice.js'
import { createUpDmgRng } from '../combat/upDmg.js'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import type { UpDmgHandlerDeps } from './handlers/upDmg.js'
import type { SendToRoom } from './roomBroadcast.js'
import type { UpDmgExpiryHandler } from '../world/upDmgExpiryBinding.js'
import { createUpDmgExpiry, type UpDmgExpire } from './upDmgExpiry.js'
import { createUpDmgExpiryHandler } from './upDmgExpiryWiring.js'

/**
 * 잠력격발 조립(#249, 불변식 #3) — `createLiveWorldWiring`에서 잠력격발 조립(만료 정리 루틴·만료 슬롯 처리기·명령
 * 의존)을 분리한다(hideWiring 선례). 진입점은 `assembleUpDmg`다.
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
  /** 관찰 통지 투명 필터용 flags 리졸버 — wiring이 1회 만든 인스턴스(스펙 D6). */
  readonly resolveActorFlags: ResolveActorFlags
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
    resolveActorFlags: parts.resolveActorFlags,
    sendToRoom: parts.sendToRoom,
    logger: parts.logger,
  }
}

/** `assembleUpDmg`가 묶음에서 읽는 부분 — 라이브 월드 묶음(`LiveWorldWiringBundle`)이 그대로 맞는다. */
export interface UpDmgAssemblyBundle {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register' | 'list'>
  /** 묶음 단일 시계 — 만료 슬롯 처리기·명령 핸들러가 같은 값을 읽는다. */
  readonly now: () => number
  readonly logger: EntryLogger
  /** 만료 슬롯 지연 바인딩 — 없으면(부분 조립·테스트) 처리기를 꽂지 않는다. */
  readonly bindUpDmgExpiry?: (handler: UpDmgExpiryHandler) => void
}

/** `assembleUpDmg` 부품 — 전부 `createLiveWorldWiring`이 이미 1회씩 만든 인스턴스다(굴림 원천 `mrand` 포함). */
export interface UpDmgAssemblyParts {
  readonly combatRegistry: Pick<CombatRegistry, 'get' | 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly resolveCharacterName: ResolveCharacterName
  readonly sendToRoom: SendToRoom
  /** 관찰 통지 투명 필터용 flags 리졸버(스펙 D6). */
  readonly resolveActorFlags: ResolveActorFlags
  readonly mrand: CombatRng
}

/** 잠력격발 조립 결과 — 만료 정리 루틴(단일 인스턴스)과 명령 deps. */
export interface UpDmgAssembly {
  readonly upDmgExpiry: UpDmgExpire
  readonly upDmgDeps: UpDmgHandlerDeps
}

/**
 * 잠력격발을 조립한다 — 만료 정리 루틴을 **1회** 만들어 (1) 만료 슬롯 처리기(`bindUpDmgExpiry`, 스펙 §3.5·D19)와
 * (2) 명령 deps(`createUpDmgDeps`)에 같은 참조로 싣는다(#3, D21). 같은 참조여야 같은 만료를 두 경로가 따로
 * 처리하지 않는다. 시계는 전투 tick·health-pulse와 같은 묶음 시계이고, 예외 격리는 처리기 자신이 한다.
 */
export function assembleUpDmg(
  bundle: UpDmgAssemblyBundle,
  parts: UpDmgAssemblyParts,
): UpDmgAssembly {
  const upDmgExpiry = createUpDmgExpiry({
    liveRegistry: bundle.liveRegistry,
    combatRegistry: parts.combatRegistry,
    markCharacterDirty: parts.markCharacterDirty,
    sendToCharacter: parts.sendToCharacter,
    logger: bundle.logger,
  })
  // 처리기는 바인딩 유무와 무관하게 1회 조립한다(이전 tickHandlerWiring 조립과 같다 — `?.` 인자 단락 회피).
  const expiryHandler = createUpDmgExpiryHandler({
    liveRegistry: bundle.liveRegistry,
    now: bundle.now,
    expire: upDmgExpiry,
    logger: bundle.logger,
  })
  bundle.bindUpDmgExpiry?.(expiryHandler)
  const upDmgDeps = createUpDmgDeps({
    liveRegistry: bundle.liveRegistry,
    combatRegistry: parts.combatRegistry,
    markCharacterDirty: parts.markCharacterDirty,
    now: bundle.now,
    resolveRoom: parts.resolveRoom,
    resolveCharacterName: parts.resolveCharacterName,
    sendToRoom: parts.sendToRoom,
    resolveActorFlags: parts.resolveActorFlags,
    upDmgExpiry,
    mrand: parts.mrand,
    logger: bundle.logger,
  })
  return { upDmgExpiry, upDmgDeps }
}
