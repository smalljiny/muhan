import type { RoomNode } from 'shared'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { EntryLogger } from '../world/entryLogger.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { RoomViewSources } from '../world/roomView.js'
import { createStealthRng, type StealthRng, type WorldMrand } from '../world/worldRng.js'
import type { HideHandlerDeps } from './handlers/hide.js'
import type { HideItemHandlerDeps } from './handlers/hideItem.js'
import { createHideCooldowns, type HideCooldowns } from './hideCooldowns.js'
import { createInvisibilityRelease, type ReleaseInvisibility } from './invisibilityRelease.js'
import type { PresenceBroadcaster } from './presenceBroadcaster.js'
import type { SendToRoom } from './roomBroadcast.js'
import { createStealthRelease, type ReleaseStealth } from './stealthRelease.js'

/**
 * 숨어·은신 조립(#247, 불변식 #3) — `createLiveWorldWiring`에서 숨어 관련 인스턴스를 분리한다
 * (castWiring·fleeWiring 선례).
 *
 * 새로 **1회씩** 만드는 것은 넷이다.
 * - `hideCooldowns`(LT_HIDES 대기, 비영속 D4) — 자기 은신과 물건 숨기기가 함께 쓴다. 메모리에만 두고 세션 종결을
 *   넘겨 이어진다(서버 재시작이면 사라진다).
 * - `stealthRng` — 부품의 `mrand`(wiring은 공격과 같은 `defaultCombatRng`)로 만들어 숨어·물건 숨기기·이동
 *   은신 유지가 공유한다.
 * - `releaseStealth` — 해제 지점 명령(이동·대화·줍기·학습·공격·시전·도망)이 같은 참조를 쓴다.
 * - `releaseInvisibility`(#229) — 투명 해제 지점(공격 주문·디버프 4종·근접 공격)이 같은 참조를 쓴다. 은신 해제
 *   헬퍼와 같은 부품에 전투 레지스트리만 더한다(활성 해제 뒤 전투상태 재조립).
 *
 * 나머지(레지스트리·전투 레지스트리·마킹·시계·by-character 방 리졸버·방 뷰 입력·방 송신기·presence 방송기·logger)는 wiring이
 * 다른 명령 deps에 준 인스턴스를 부품으로 받아 그대로 싣는다.
 */

/**
 * 숨어 조립 부품 — 전부 `createLiveWorldWiring`이 이미 1회씩 만든 인스턴스다. 방 뷰 입력(`RoomViewSources`)의
 * 이름·flags 리졸버는 숨어·물건 숨기기의 관찰자 통지가, 전부는 물건 숨기기의 방 목록이 쓴다.
 */
export interface HideWiringParts extends RoomViewSources {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register' | 'list'>
  /** 라이브 전투상태 레지스트리 — 투명 해제 뒤 전투상태 재조립(flags 스냅샷의 PINVIS 제거). */
  readonly combatRegistry: Pick<CombatRegistry, 'get' | 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
  /** 묶음 단일 시계(`bundle.now`). */
  readonly now: () => number
  /** by-character 방 리졸버. */
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly sendToRoom: SendToRoom
  readonly presence: Pick<PresenceBroadcaster, 'broadcastVisibility'>
  /** 은신 굴림의 `mrand` — 공격과 같은 굴림 seam. */
  readonly mrand: WorldMrand
  readonly logger: Pick<EntryLogger, 'error'>
}

/** 숨어 조립 산출물. */
export interface HideWiring {
  readonly hideCooldowns: HideCooldowns
  readonly stealthRng: StealthRng
  /** ★ 반환 엔트리를 이후 단계에서 써야 한다. undefined면 `releaseStealth(id) ?? live`로 폴백한다. */
  readonly releaseStealth: ReleaseStealth
  /** ★ 반환 `live`를 이후 단계에서 써야 한다. undefined면 `release(id, cause).live ?? live`로 폴백한다. */
  readonly releaseInvisibility: ReleaseInvisibility
  readonly hideDeps: HideHandlerDeps
  /** 물건 숨기기 의존 — 대기 저장소·굴림이 `hideDeps`와 같은 참조다. */
  readonly hideItemDeps: HideItemHandlerDeps
}

export function createHideWiring(parts: HideWiringParts): HideWiring {
  const hideCooldowns = createHideCooldowns()
  const stealthRng = createStealthRng(parts.mrand)
  const releaseStealth = createStealthRelease({
    liveRegistry: parts.liveRegistry,
    markCharacterDirty: parts.markCharacterDirty,
    resolveRoom: parts.resolveRoom,
    presence: parts.presence,
  })
  const releaseInvisibility = createInvisibilityRelease({
    liveRegistry: parts.liveRegistry,
    combatRegistry: parts.combatRegistry,
    markCharacterDirty: parts.markCharacterDirty,
    now: parts.now,
    resolveRoom: parts.resolveRoom,
    sendToRoom: parts.sendToRoom,
    presence: parts.presence,
  })
  const hideDeps: HideHandlerDeps = {
    liveRegistry: parts.liveRegistry,
    resolveRoom: parts.resolveRoom,
    now: parts.now,
    markCharacterDirty: parts.markCharacterDirty,
    stealthRng,
    cooldowns: hideCooldowns,
    resolveCharacterName: parts.resolveCharacterName,
    sendToRoom: parts.sendToRoom,
    resolveActorFlags: parts.resolveActorFlags,
    presence: parts.presence,
    logger: parts.logger,
  }
  const hideItemDeps: HideItemHandlerDeps = {
    liveRegistry: parts.liveRegistry,
    resolveRoom: parts.resolveRoom,
    now: parts.now,
    stealthRng,
    cooldowns: hideCooldowns,
    resolveCharacterName: parts.resolveCharacterName,
    resolveActorFlags: parts.resolveActorFlags,
    resolveSightTraits: parts.resolveSightTraits,
    resolveKnownRoom: parts.resolveKnownRoom,
    currentHour: parts.currentHour,
    sendToRoom: parts.sendToRoom,
    logger: parts.logger,
  }
  return { hideCooldowns, stealthRng, releaseStealth, releaseInvisibility, hideDeps, hideItemDeps }
}
