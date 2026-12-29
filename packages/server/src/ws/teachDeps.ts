import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/**
 * 전수 명령(`progress:teach`) 의존 묶음 — 시전 deps의 부분집합이다.
 *
 * - 라이브 레지스트리·방·방 플레이어 리졸버·이름·flags 리졸버·시계·은신 해제·마킹·송신기·로거는 모두 시전 deps
 *   인스턴스다(#3). 방 뷰·관찰자 통지와 같은 이름 리졸버를 써야 통지 이름이 방 목록과 어긋나지 않는다.
 * - 영속은 대상 캐릭터의 write-behind 마킹(`markCharacterDirty`)만 쓴다(teach-command D6).
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `doorDeps.ts`·`shopDeps.ts` 선례).
 */
export type TeachHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'resolveRoomPlayer'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'resolveSightTraits'
  | 'resolveKnownRoom'
  | 'currentHour'
  | 'now'
  | 'releaseStealth'
  | 'markCharacterDirty'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'logger'
>

/** 전수 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(재생성 없음, `assembleShopDeps` 선례). */
export function assembleTeachDeps(castDeps: CastHandlerDeps): TeachHandlerDeps {
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    resolveRoomPlayer: castDeps.resolveRoomPlayer,
    resolveCharacterName: castDeps.resolveCharacterName,
    resolveActorFlags: castDeps.resolveActorFlags,
    resolveSightTraits: castDeps.resolveSightTraits,
    resolveKnownRoom: castDeps.resolveKnownRoom,
    currentHour: castDeps.currentHour,
    now: castDeps.now,
    releaseStealth: castDeps.releaseStealth,
    markCharacterDirty: castDeps.markCharacterDirty,
    sendToCharacter: castDeps.sendToCharacter,
    sendToRoom: castDeps.sendToRoom,
    logger: castDeps.logger,
  }
}
