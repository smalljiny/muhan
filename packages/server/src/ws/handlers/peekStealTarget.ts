import type { CreatureInstance, RoomNode } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { targetIsMale } from '../../world/peekSteal.js'
import type { PeekStealHandlerDeps } from '../peekStealDeps.js'

/*
 * 엿봐·훔쳐 두 핸들러가 함께 쓰는 대상 해석·대상 속성·이름 헬퍼(peek.ts·steal.ts·stealCommit.ts).
 */

/** 이름 해석 — 방 뷰와 같은 리졸버, 미해석이면 라이브 문서 이름으로 폴백한다(이벤트 이름은 빈 문자열 불가). */
export function displayNameOf(
  deps: Pick<PeekStealHandlerDeps, 'resolveCharacterName'>,
  live: LiveCharacter,
): string {
  const name = deps.resolveCharacterName(live.character._id)
  return name === undefined || name === '' ? live.character.name : name
}

/** 엿봐·훔쳐 대상 — 방 몬스터 또는 방 사람(라이브 엔트리). */
export type RoomTarget =
  | { readonly kind: 'creature'; readonly creature: CreatureInstance }
  | { readonly kind: 'player'; readonly id: string; readonly live: LiveCharacter }

type TargetDeps = Pick<
  PeekStealHandlerDeps,
  'resolveRoomCreature' | 'resolveRoomPlayer' | 'liveRegistry'
>

/**
 * 방 대상 해석 — 몬스터 → 사람. 없거나 `exclude`가 거르면(라이브 조회 전) `'notFound'`, 사람의 라이브 엔트리가
 * 없으면 `'noLive'`. 거부 문구·`error{internal}`은 호출자 몫이다.
 */
export function resolveRoomTarget(
  deps: TargetDeps,
  room: RoomNode,
  query: { name: string; ordinal?: number },
  observer: { characterId: string; flags: string },
  exclude?: (playerId: string) => boolean,
): RoomTarget | 'notFound' | 'noLive' {
  const creature = deps.resolveRoomCreature(room, query.name, observer.flags, query.ordinal)
  if (creature !== undefined) return { kind: 'creature', creature }
  const id = deps.resolveRoomPlayer(room, query.name, observer, query.ordinal)
  if (id === undefined || exclude?.(id) === true) return 'notFound'
  const live = deps.liveRegistry.get(id)
  return live === undefined ? 'noLive' : { kind: 'player', id, live }
}

/** 대상 flags — 몬스터 `creature.flags`, 사람은 합성 flags(PS6). */
export function targetFlagsOf(
  deps: Pick<PeekStealHandlerDeps, 'resolveActorFlags'>,
  t: RoomTarget,
): string {
  return t.kind === 'creature' ? t.creature.flags : deps.resolveActorFlags(t.id)
}

/** 대상의 class·레벨. */
export function targetStatsOf(t: RoomTarget): { class: number; level: number } {
  const source = t.kind === 'creature' ? t.creature : t.live.character
  return { class: source.class, level: source.level }
}

/** 대상 남성 여부 — 사람은 `gender`, 몬스터는 MMALES. */
export function isMaleTarget(t: RoomTarget): boolean {
  return targetIsMale(
    t.kind === 'creature'
      ? { kind: 'creature', flags: t.creature.flags }
      : { kind: 'player', gender: t.live.character.gender ?? 0 },
  )
}
