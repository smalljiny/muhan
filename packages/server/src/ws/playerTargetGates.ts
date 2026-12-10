import type { RoomNode } from 'shared'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import type {
  ResolveCharacterName,
  RoomObserver,
  RoomPlayerByIdResolver,
  RoomPlayerResolver,
} from '../world/roomTargetResolvers.js'

/**
 * 플레이어 지목 대상 해석 공유 모듈 — 지원·버프 시전 경로가 같은 순서("리졸버 → 자기 판정 → 라이브 → HP → 이름")를
 * 쓴다(스펙 §3.5, D4). 대상 없음 문구는 호출 경로가 `notFound` thunk로 넘기며, 거부 분기에서만 평가한다
 * (지원 표의 문구 조회가 실패 분기에서만 일어나던 동작을 유지한다). `castGates.ts`를 import하지 않는다(순환 회피).
 */

/** 플레이어 지목 해석 seam — 플레이어만 찾는다. id 리졸버는 `characterId` 지목 전용이다. */
export interface PlayerTargetDeps {
  readonly resolveRoomPlayer: RoomPlayerResolver
  readonly resolveRoomPlayerById: RoomPlayerByIdResolver
  readonly resolveCharacterName: ResolveCharacterName
  /** 라이브 레지스트리에 등록된(접속 중인) 캐릭터면 true. */
  readonly isLive: (characterId: string) => boolean
  /**
   * 실효 HP가 양수면 true(#234 D10) — 등록 전투상태가 있으면 그 `hpCurrent`, 없으면 라이브 문서 `hpCurrent`.
   * `applySupportEffect` 기준값과 같은 출처다. 라이브 판정(`isLive`)과 섞지 않는다.
   */
  readonly hasPositiveHp: (characterId: string) => boolean
}

/** 사람 지목 selector — 이름(`name`) 또는 id(`player`). */
export type PlayerSelector =
  | { readonly kind: 'name'; readonly query: string; readonly ordinal?: number }
  | { readonly kind: 'player'; readonly characterId: string }

/** 플레이어 지목 해석 결과. */
export type PlayerTargetResult =
  | { readonly kind: 'self' }
  | { readonly kind: 'player'; readonly characterId: string; readonly name: string }
  | { readonly kind: 'rejected'; readonly message: string }

/** `createPlayerTargetDeps`가 읽는 시전 핸들러 seam의 부분집합. */
export interface PlayerTargetSources {
  readonly liveRegistry: { get(characterId: string): LiveCharacter | undefined }
  readonly combatRegistry: { get(characterId: string): PlayerCombatState | undefined }
  readonly resolveRoomPlayer: RoomPlayerResolver
  readonly resolveRoomPlayerById: RoomPlayerByIdResolver
  readonly resolveCharacterName: ResolveCharacterName
}

/**
 * 대상 해석용 실효 HP(#234 D10) — 등록 전투상태가 있으면 그 `hpCurrent`, 없으면 라이브 문서 `hpCurrent`
 * (`applySupportEffect` 기준값과 같은 출처). 둘 다 없으면 0으로 본다(라이브 미등록은 `isLive`가 먼저 거른다).
 */
function effectiveHp(sources: PlayerTargetSources, characterId: string): number {
  const registered = sources.combatRegistry.get(characterId)
  if (registered !== undefined) return registered.hpCurrent
  return sources.liveRegistry.get(characterId)?.character.hpCurrent ?? 0
}

/** 시전 핸들러 seam에서 대상 해석 deps를 조립한다. */
export function createPlayerTargetDeps(sources: PlayerTargetSources): PlayerTargetDeps {
  return {
    resolveRoomPlayer: sources.resolveRoomPlayer,
    resolveRoomPlayerById: sources.resolveRoomPlayerById,
    resolveCharacterName: sources.resolveCharacterName,
    isLive: (characterId: string): boolean => sources.liveRegistry.get(characterId) !== undefined,
    hasPositiveHp: (characterId: string): boolean => effectiveHp(sources, characterId) > 0,
  }
}

function notFoundRejection(notFound: () => string): PlayerTargetResult {
  return { kind: 'rejected', message: notFound() }
}

/** 시전자 자신을 대상으로 할 때 — 실효 HP가 양수면 self, 아니면 notFound(#234 D9). */
export function selfIfAlive(
  deps: PlayerTargetDeps,
  casterId: string,
  notFound: () => string,
): PlayerTargetResult {
  return deps.hasPositiveHp(casterId) ? { kind: 'self' } : notFoundRejection(notFound)
}

/**
 * 사람 지목의 첫 단계 — selector에 따라 이름 리졸버 또는 id 리졸버로 후보 characterId를 얻는다. 관찰자(시전자)에게
 * 투명한 사람은 리졸버가 후보에서 뺀다(스펙 §3.9 행 4).
 */
function resolvePlayerCandidate(
  deps: PlayerTargetDeps,
  room: RoomNode,
  observer: RoomObserver,
  selector: PlayerSelector,
): string | undefined {
  return selector.kind === 'name'
    ? deps.resolveRoomPlayer(room, selector.query, observer, selector.ordinal)
    : deps.resolveRoomPlayerById(room, selector.characterId, observer)
}

/**
 * 플레이어 지목을 해석한다 — "리졸버 → 자기 판정 → 라이브 → HP → 이름" 순서. 첫 단계(리졸버)만 selector에 따라
 * 이름/id 리졸버를 고르고 나머지 단계는 두 경로가 같은 코드를 탄다. 자기 자신은 `selfAllowed`면 self,
 * 아니면 notFound다. 리졸버 미해석·이름 미해석·라이브 미등록도 notFound다 — 반영되지 않을 대상에
 * 마나·대기시간을 쓰지 않는다(`room` 해석의 `isLive` 필터와 대칭).
 * 자기 자신(`selfAllowed`)은 시전자 HP, 타인은 `isLive` 바로 뒤에 대상 HP를 본다 — HP 0이면 notFound(#234 D9).
 * `casterFlags`는 시전자 합성 P-flag hex로, 리졸버의 투명 게이트 관찰자 쪽 인자다 — 시전자에게 투명한(PINVIS,
 * 시전자 PDINVI 없음) 사람은 리졸버 단계에서 미해석이 되어 notFound다. 시전자 자신은 투명이어도 지목된다.
 */
export function resolveNamedPlayer(
  deps: PlayerTargetDeps,
  room: RoomNode,
  casterId: string,
  casterFlags: string,
  notFound: () => string,
  selfAllowed: boolean,
  selector: PlayerSelector,
): PlayerTargetResult {
  const observer = { characterId: casterId, flags: casterFlags }
  const characterId = resolvePlayerCandidate(deps, room, observer, selector)
  if (characterId === undefined) return notFoundRejection(notFound)
  if (characterId === casterId) {
    return selfAllowed ? selfIfAlive(deps, casterId, notFound) : notFoundRejection(notFound)
  }
  if (!deps.isLive(characterId)) return notFoundRejection(notFound)
  if (!deps.hasPositiveHp(characterId)) return notFoundRejection(notFound)
  const name = deps.resolveCharacterName(characterId)
  if (name === undefined) return notFoundRejection(notFound)
  return { kind: 'player', characterId, name }
}
