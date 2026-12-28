import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { FollowRegistry } from '../group/followRegistry.js'
import type { EntryLogger } from '../world/entryLogger.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { RoomViewSources } from '../world/roomView.js'
import type { TryMoveBaseDeps } from '../world/tryMove.js'
import type { AttackHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { ItemCommandDeps } from './itemCommandDeps.js'
import type { MoveBaseDeps } from './handlers/move.js'
import type { SendToRoom } from './roomBroadcast.js'
import type { ObserverBroadcastDeps } from './observerBroadcast.js'

/**
 * 귀환(`world:recall`) 핸들러 의존 묶음(스펙 §3.3, D12). 모든 필드가 라이브 월드 묶음의 **기존 인스턴스**다(#3).
 *
 * - `liveRegistry`: 라이브 문서 단일 출처. 재배치 뒤 재조회해 `currentRoom = 1001` 새 문서를 등록한다(`get`·`register`).
 * - `combatRegistry`: 도력 박탈 때 전투상태 hp·mp를 문서에 얹고(`get`), `commitRefreshedCharacter`가 재조립·교체한다(`register`).
 * - `tryMoveDeps`: 방 해석(`resolveRoom`)과 재배치(`relocateOccupant`)의 leave/join 방송·훅. 게이트는 타지 않는다.
 * - `markCharacterDirty`: write-behind 영속화 — 위치 변경 1회(박탈은 `commitRefreshedCharacter`가 따로 1회).
 * - `sendToRoom`: 관찰자 `world:recallObserved` 송신기.
 * - `now`: 명령당 1회 읽는 단조 틱(flags 합성·전투상태 재조립·`character:stats` 시점).
 * - `logger`: 관찰자 통지 격리 로그.
 * - `RoomViewSources`: 도착 방 `world:room` 투영 입력과 관찰자 투명 판정 리졸버.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, 문 명령 묶음 선례).
 */
export interface RecallHandlerDeps extends RoomViewSources {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly combatRegistry: Pick<CombatRegistry, 'get' | 'register'>
  readonly tryMoveDeps: TryMoveBaseDeps
  readonly markCharacterDirty: MarkCharacterDirty
  readonly sendToRoom: SendToRoom
  readonly now: () => number
  readonly logger: Pick<EntryLogger, 'error'>
  /** 그룹 게이트 입력. 없으면 추종 명령도 등록되지 않아 그룹이 생길 수 없다. */
  readonly followRegistry?: Pick<FollowRegistry, 'groupOf'>
}

/**
 * 귀환 묶음을 조립한다 — `CommandDepsWiring`의 이동·공격 deps에서 인스턴스를 참조 그대로 고른다(새 원재료 없음, D12).
 * 레지스트리·송신기·logger는 공격 deps, 재배치·마킹·시계·방 뷰 리졸버는 이동 deps에서 온다.
 */
export function assembleRecallDeps(
  moveDeps: MoveBaseDeps,
  attackDeps: AttackHandlerDeps,
  followRegistry?: Pick<FollowRegistry, 'groupOf'>,
): RecallHandlerDeps {
  return {
    liveRegistry: attackDeps.liveRegistry,
    combatRegistry: attackDeps.combatRegistry,
    sendToRoom: attackDeps.sendToRoom,
    logger: attackDeps.logger,
    tryMoveDeps: moveDeps.tryMoveDeps,
    markCharacterDirty: moveDeps.markCharacterDirty,
    now: moveDeps.now,
    resolveCharacterName: moveDeps.resolveCharacterName,
    resolveActorFlags: moveDeps.resolveActorFlags,
    resolveSightTraits: moveDeps.resolveSightTraits,
    resolveKnownRoom: moveDeps.resolveKnownRoom,
    currentHour: moveDeps.currentHour,
    ...(followRegistry === undefined ? {} : { followRegistry }),
  }
}

/**
 * 경계(`world:prepare`) 핸들러 의존 묶음(스펙 §3.4, D12). 모든 필드가 라이브 월드 묶음의 **기존 인스턴스**다.
 *
 * - `liveRegistry`: 라이브 문서 단일 출처. `trapPrepare`를 바꾼 새 문서를 등록한다(`get`·`register`).
 * - `tryMoveDeps.resolveRoom`: 현재 방 해석(관찰자 통지 대상). 재배치·게이트는 쓰지 않는다.
 * - `markCharacterDirty`: write-behind 영속화 — 성공 1회.
 * - `now`: 명령당 1회 읽는 단조 틱(판정·flags 합성·`readyAt` 기준).
 * - `ObserverBroadcastDeps`(`sendToRoom`·`resolveCharacterName`·`resolveActorFlags`·`logger`): 관찰자
 *   `world:prepareObserved` 송신과 투명 행위자 판정, 격리 로그.
 */
export interface PrepareHandlerDeps extends ObserverBroadcastDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly tryMoveDeps: Pick<TryMoveBaseDeps, 'resolveRoom'>
  readonly markCharacterDirty: MarkCharacterDirty
  readonly now: () => number
}

/**
 * 경계 묶음을 조립한다 — 귀환과 같이 이동·공격 deps의 인스턴스를 참조 그대로 고른다(새 원재료 없음, D12).
 */
export function assemblePrepareDeps(
  moveDeps: MoveBaseDeps,
  attackDeps: AttackHandlerDeps,
): PrepareHandlerDeps {
  return {
    liveRegistry: attackDeps.liveRegistry,
    sendToRoom: attackDeps.sendToRoom,
    logger: attackDeps.logger,
    tryMoveDeps: moveDeps.tryMoveDeps,
    markCharacterDirty: moveDeps.markCharacterDirty,
    now: moveDeps.now,
    resolveCharacterName: moveDeps.resolveCharacterName,
    resolveActorFlags: moveDeps.resolveActorFlags,
  }
}

/**
 * 눌러(`world:push`) 핸들러 의존 묶음(스펙 §3.5, D1·D14). 모든 필드가 라이브 월드 묶음의 **기존 인스턴스**다.
 *
 * - `liveRegistry`: 라이브 문서·소지품 조회(`get`). 눌러는 문서를 바꾸지 않아 `register`가 없다.
 * - `tryMoveDeps.resolveRoom`: 현재 방 해석(바닥 물건 지목 대상).
 * - `now`: 명령당 1회 읽는 단조 틱(flags 합성 — PDINVI 판정).
 * - `logger`: SP_COMBO 지목 격리 로그(D1).
 */
export interface PushHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly tryMoveDeps: Pick<TryMoveBaseDeps, 'resolveRoom'>
  readonly now: () => number
  readonly logger: Pick<EntryLogger, 'error'>
}

/**
 * 눌러 묶음을 조립한다 — 이동·아이템 명령 deps의 인스턴스를 참조 그대로 고른다(새 원재료 없음, D12).
 * 레지스트리·logger는 아이템 명령 deps, 방 리졸버·시계는 이동 deps에서 온다.
 */
export function assemblePushDeps(
  moveDeps: MoveBaseDeps,
  itemDeps: Pick<ItemCommandDeps, 'liveRegistry' | 'logger'>,
): PushHandlerDeps {
  return {
    liveRegistry: itemDeps.liveRegistry,
    logger: itemDeps.logger,
    tryMoveDeps: moveDeps.tryMoveDeps,
    now: moveDeps.now,
  }
}
