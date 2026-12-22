import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { FollowRegistry } from '../group/followRegistry.js'
import type { ResolveConnection } from './chatSessionState.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/**
 * 추종·그룹 명령(`group:*`) 의존 묶음 — 시전 deps의 부분집합에 추종 저장소·전투상태 조회·연결 리졸버를 더한다
 * (`tradeDeps.ts` 선례, follow-group-commands 스펙 §3.5).
 *
 * 관계는 저장하지 않아(D1) 저장 마킹은 싣지 않는다. 라우터 모듈을 import하지 않는다(순환 방지).
 */
export type GroupHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'resolveRoomPlayer'
  | 'resolveActorFlags'
  | 'resolveCharacterName'
  | 'sendToRoom'
  | 'sendToCharacter'
  | 'releaseStealth'
  | 'now'
  | 'logger'
> & {
  /** 추종 관계의 단일 출처 — 세션 종료 래퍼(`followGroupWiring.ts`)가 1회 만든 인스턴스다(D2). */
  readonly followRegistry: FollowRegistry
  /** 그룹 목록의 현재 체력·도력 출처. */
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  /** 캐릭터의 live 연결 — 따르는 사람을 그 사람의 행위로 움직일 때 쓴다. link-dead면 undefined. */
  readonly resolveConnection: ResolveConnection
}

/**
 * 추종·그룹 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(재생성 없음). 추종 저장소가 없으면
 * undefined라 라우터가 `group:*`를 등록하지 않는다(D2).
 */
export function assembleGroupDeps(
  castDeps: CastHandlerDeps,
  combatRegistry: Pick<CombatRegistry, 'get'>,
  followRegistry: FollowRegistry | undefined,
  resolveConnection: ResolveConnection,
): GroupHandlerDeps | undefined {
  if (followRegistry === undefined) return undefined
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    resolveRoomPlayer: castDeps.resolveRoomPlayer,
    resolveActorFlags: castDeps.resolveActorFlags,
    resolveCharacterName: castDeps.resolveCharacterName,
    sendToRoom: castDeps.sendToRoom,
    sendToCharacter: castDeps.sendToCharacter,
    releaseStealth: castDeps.releaseStealth,
    now: castDeps.now,
    logger: castDeps.logger,
    followRegistry,
    combatRegistry,
    resolveConnection,
  }
}
