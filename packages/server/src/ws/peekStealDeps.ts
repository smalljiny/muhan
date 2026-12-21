import type { MarkObjectDirty } from '../save/markObjectDirty.js'
import type { RoomViewSources } from '../world/roomView.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { createHideCooldowns, type HideCooldowns } from './hideCooldowns.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'

/**
 * 엿봐·훔쳐가 쓰는 아이템 명령 seam — 아이템 명령 묶음과 같은 인스턴스를 받지만 그 타입을 import하지 않고 필드만
 * 구조적으로 받는다(`giveDeps.ts` 선례 — `itemCommandDeps.ts`는 라우터에 닿는다).
 *
 * - `markObjectDirty`: 훔친 물건 문서 한 건의 마킹(스펙 D9).
 * - `newObjectId`: 몬스터 소지품을 새 소유 문서로 바꿀 때의 `_id` 생성기(줍기 선례).
 * - `resolveSightTraits`·`currentHour`: 관찰자 전송(`broadcastToObservers`)이 받는 방 뷰 입력 나머지.
 */
export interface PeekStealItemDeps {
  readonly markObjectDirty: MarkObjectDirty
  readonly newObjectId: () => string
  readonly resolveSightTraits: RoomViewSources['resolveSightTraits']
  readonly currentHour: RoomViewSources['currentHour']
}

/**
 * 엿봐·훔쳐 명령(`world:peek`·`world:steal`, #344) 의존 묶음 — 시전 deps의 부분집합에 아이템 seam과 대기 저장소
 * 두 개를 더한다(스펙 §3.1·D11).
 *
 * - `rng`: 굴림 seam `mrand(1,100)` — 시전 deps와 같은 인스턴스. 엿봐는 2회, 훔쳐는 1회 굴린다(D6).
 * - `resolveRoomCreature`·`resolveRoomPlayer`: 원본 `find_crt` 규칙의 방 대상 리졸버(D5).
 * - `releaseStealth`·`releaseInvisibility`: 훔쳐만 부른다. 엿봐는 은신·투명을 풀지 않는다.
 * - `sendToCharacter`: 사람 대상 통지. `sendToRoom`·이름·flags 리졸버·`logger`: 관찰자 통지.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지 — 라우터가 핸들러를 통해 이 타입을 본다).
 */
export type PeekStealHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'resolveRoomCreature'
  | 'resolveRoomPlayer'
  | 'now'
  | 'rng'
  | 'releaseStealth'
  | 'releaseInvisibility'
  | 'sendToRoom'
  | 'sendToCharacter'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'logger'
> &
  PeekStealItemDeps & {
    /** 엿봐 대기(LT_PEEKS, command4.c:985-994) — 비영속, 세션 종결로 지우지 않는다(D11). */
    readonly peekCooldowns: HideCooldowns
    /** 훔쳐 대기(LT_STEAL, command6.c:754-770) — 엿봐·검색·추적과 독립된 저장소다(D11). */
    readonly stealCooldowns: HideCooldowns
  }

/**
 * 엿봐·훔쳐 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣고(재생성 없음, `assembleGiveDeps` 선례), 대기
 * 저장소는 `createHideCooldowns()`로 두 개를 새로 만든다. 명령 레지스트리 조립(plugin 등록당 1회)에서 부른다.
 */
export function assemblePeekStealDeps(
  castDeps: CastHandlerDeps,
  itemDeps: PeekStealItemDeps,
): PeekStealHandlerDeps {
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    resolveRoomCreature: castDeps.resolveRoomCreature,
    resolveRoomPlayer: castDeps.resolveRoomPlayer,
    now: castDeps.now,
    rng: castDeps.rng,
    releaseStealth: castDeps.releaseStealth,
    releaseInvisibility: castDeps.releaseInvisibility,
    sendToRoom: castDeps.sendToRoom,
    sendToCharacter: castDeps.sendToCharacter,
    resolveCharacterName: castDeps.resolveCharacterName,
    resolveActorFlags: castDeps.resolveActorFlags,
    logger: castDeps.logger,
    markObjectDirty: itemDeps.markObjectDirty,
    newObjectId: itemDeps.newObjectId,
    resolveSightTraits: itemDeps.resolveSightTraits,
    currentHour: itemDeps.currentHour,
    peekCooldowns: createHideCooldowns(),
    stealCooldowns: createHideCooldowns(),
  }
}

/** 이름 해석 — 방 뷰와 같은 리졸버, 미해석이면 라이브 문서 이름으로 폴백한다(이벤트 이름은 빈 문자열 불가). */
export function displayNameOf(
  deps: Pick<PeekStealHandlerDeps, 'resolveCharacterName'>,
  live: LiveCharacter,
): string {
  const name = deps.resolveCharacterName(live.character._id)
  return name === undefined || name === '' ? live.character.name : name
}
