import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { createHideCooldowns, type HideCooldowns } from './hideCooldowns.js'

/**
 * 검색·추적 명령(`world:search`·`world:track`, #344) 의존 묶음 — 시전 deps의 부분집합에 대기 저장소 두 개를
 * 더한다(스펙 §3.1·D6·D12, `doorDeps.ts` 모양).
 *
 * - `rng`: 굴림 seam `mrand(1,100)` — 시전 deps와 같은 인스턴스(프로덕션 `defaultCombatRng`, D7).
 * - `releaseStealth`: 은신 해제 헬퍼(#247 단일 참조). 검색은 대기 검사 뒤, 추적은 대기 검사 앞에서 부른다(D5).
 * - `now`: 묶음 단일 시계(epoch 초). 핸들러가 명령당 1회 읽는다.
 * - `sendToRoom`·`resolveCharacterName`·`resolveActorFlags`·`logger`: 관찰자 통지(투명 행위자 생략, D11)와
 *   검색 후보의 사람 flags·이름 해석.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지 — 라우터가 이 타입을 여기서 직접 import한다).
 */
export type SearchTrackHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'now'
  | 'rng'
  | 'releaseStealth'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'logger'
> & {
  /** 검색 대기(LT_SERCH, command5.c:575-589) — 비영속, 세션 종결로 지우지 않는다(D6). */
  readonly searchCooldowns: HideCooldowns
  /** 추적 대기(LT_TRACK, command4.c:897-906) — 검색과 독립된 저장소다(D6). */
  readonly trackCooldowns: HideCooldowns
}

/**
 * 검색·추적 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣고(재생성 없음, `assembleDoorDeps` 선례), 대기
 * 저장소는 `createHideCooldowns()`로 두 개를 새로 만든다. 명령 레지스트리 조립(plugin 등록당 1회)에서 부른다.
 */
export function assembleSearchTrackDeps(castDeps: CastHandlerDeps): SearchTrackHandlerDeps {
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    now: castDeps.now,
    rng: castDeps.rng,
    releaseStealth: castDeps.releaseStealth,
    sendToRoom: castDeps.sendToRoom,
    resolveCharacterName: castDeps.resolveCharacterName,
    resolveActorFlags: castDeps.resolveActorFlags,
    logger: castDeps.logger,
    searchCooldowns: createHideCooldowns(),
    trackCooldowns: createHideCooldowns(),
  }
}
