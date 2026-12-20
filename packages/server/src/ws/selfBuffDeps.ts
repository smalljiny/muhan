import type { RoomNode } from 'shared'
import type { UpDmgRng } from '../combat/upDmg.js'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import type { UpDmgHandlerDeps } from './handlers/upDmg.js'
import type { RefreshCombatStateDeps } from './refreshCombatState.js'
import type { SendToRoom } from './roomBroadcast.js'
import type { UpDmgExpire } from './upDmgExpiry.js'

/**
 * skill:selfBuff 핸들러 의존성 seam(전역 금지 — 인자 주입). 조립은 `assembleSelfBuffDeps`가 잠력격발 deps에서
 * 참조를 그대로 골라 한다(class-self-buff-skills D12) — `liveWorldWiring.ts`를 고치지 않는다(계정 명령의
 * `assembleQuitDeps` 선례).
 *
 * - `liveRegistry`·`combatRegistry`: 라이브 문서 단일 출처와 성공 시 재조립 대상.
 * - `resolveRoom`: by-character 방 리졸버 — 관찰자 통지 대상 방.
 * - `now`: 묶음 단일 시계. 핸들러가 명령당 1회만 읽는다.
 * - `markCharacterDirty`: 확정 문서 저장 대기열.
 * - `selfBuffRng`: `mrand(1,100)` 굴림 seam — 잠력격발 `upDmgRng`와 같은 참조. 판정 통과 뒤 1회만 부른다.
 * - `upDmgExpiry`: 만료 슬롯·잠력격발 명령과 **같은 참조**의 만료 정리 루틴(만료 우선).
 * - `resolveCharacterName`·`resolveActorFlags`·`sendToRoom`: 관찰자 `skill:selfBuffObserved` 전송과 투명 필터.
 * - `logger`: 관찰자 전송 격리 로그.
 */
export interface SelfBuffHandlerDeps extends RefreshCombatStateDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly now: () => number
  readonly markCharacterDirty: MarkCharacterDirty
  readonly selfBuffRng: UpDmgRng
  readonly upDmgExpiry: UpDmgExpire
  readonly resolveCharacterName: ResolveCharacterName
  readonly resolveActorFlags: ResolveActorFlags
  readonly sendToRoom: SendToRoom
  readonly logger: Pick<EntryLogger, 'error'>
}

/** 잠력격발 deps에서 자기 강화 기술 deps를 고른다. 모든 필드가 같은 참조이고, 새로 만드는 것은 없다(D12). */
export function assembleSelfBuffDeps(upDmgDeps: UpDmgHandlerDeps): SelfBuffHandlerDeps {
  return {
    liveRegistry: upDmgDeps.liveRegistry,
    combatRegistry: upDmgDeps.combatRegistry,
    resolveRoom: upDmgDeps.resolveRoom,
    now: upDmgDeps.now,
    markCharacterDirty: upDmgDeps.markCharacterDirty,
    selfBuffRng: upDmgDeps.upDmgRng,
    upDmgExpiry: upDmgDeps.upDmgExpiry,
    resolveCharacterName: upDmgDeps.resolveCharacterName,
    resolveActorFlags: upDmgDeps.resolveActorFlags,
    sendToRoom: upDmgDeps.sendToRoom,
    logger: upDmgDeps.logger,
  }
}
