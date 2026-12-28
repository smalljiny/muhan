import type { RoomNode } from 'shared'
import { memoize } from './memoize.js'
import type { ResolveActorFlags } from './occupantVisibility.js'
import { isRoomDark, judgeSight, type Sight, type SightTraits } from './roomSight.js'

/**
 * roomSightJudge — 한 방의 시야를 관찰자별로 판정한다. 라이브 방 노드와 리졸버를 `judgeSight`(`roomSight.ts`)에
 * 잇는 곳이며, 방을 보는 판정은 모두 여기를 거친다.
 */

/** 시야 판정에 필요한 입력. 방 뷰의 `RoomViewSources`가 이것을 넓힌다. */
export interface RoomSightSources {
  readonly resolveActorFlags: ResolveActorFlags
  /**
   * `flags`는 같은 캐릭터의 `resolveActorFlags` 결과다 — 다시 합성하지 않고 빛(PLIGHT) 판정에 쓴다.
   * 미등록이면 `{ race: 0, charClass: 0, hasLight: false }`.
   */
  readonly resolveSightTraits: (characterId: string, flags: string) => SightTraits
  /** 게임 시각(0~23). */
  readonly currentHour: () => number
}

/** 방 하나의 시야 판정기. 관찰자 무관 결과를 관찰자끼리 재사용한다. */
export interface RoomSightJudge {
  /** 캐릭터의 합성 P-flag. 캐릭터당 1회만 합성하며 판정과 같은 값이다. */
  readonly flagsOf: (characterId: string) => string
  /** 관찰자가 이 방을 볼 수 있는지 정한다. */
  readonly judge: (observerId: string) => Sight
}

/**
 * 방 시야 판정기를 만든다. 캐릭터별 합성 flags·시야 특성, 방 어둠, 점유자 빛 유무를 이 판정기 안에서 캐시한다.
 *
 * `judge`는 관찰자 flags를 읽고, 방 어둠(첫 호출에서 `currentHour`를 1회 읽어 계산)과 함께 `judgeSight`로
 * 시야를 정한다. 관찰자의 시야 특성은 실명이 아니고 방이 어두울 때만 구한다. 다른 점유자의 빛은 그래도
 * 정해지지 않을 때만 판정기당 1회 계산하며, 이때 빛을 찾을 때까지 점유자의 flags와 시야 특성을 읽는다.
 *
 * 생성 시점에는 아무것도 계산하지 않는다. 해석이 던지면 그 값을 실제로 읽은 호출만 던지고 결과를 기억하지 않는다.
 *
 * 판정기는 한 번의 처리(전송 1회, 기록 1회) 안에서만 쓴다 — 보관하면 그 사이의 방·빛·실명·시각 변화가
 * 반영되지 않는다.
 */
export function createRoomSightJudge(room: RoomNode, sources: RoomSightSources): RoomSightJudge {
  const { resolveActorFlags, resolveSightTraits, currentHour } = sources
  let roomDark: boolean | undefined
  let occupantLit: boolean | undefined
  const flagsOf = memoize(resolveActorFlags)
  // 기억해 둔 flags를 넘긴다 — 빛 판정이 같은 캐릭터의 P-flag를 다시 합성하지 않는다.
  const traitsOf = memoize((characterId) => resolveSightTraits(characterId, flagsOf(characterId)))
  // 관찰자와 무관해 판정기당 1회 — 어두운 방에서 누군가 필요로 할 때만 계산한다(D9: 은신·투명 점유자의 빛도 센다).
  const anyOccupantLit = (): boolean =>
    (occupantLit ??= [...room.occupants].some((characterId) => traitsOf(characterId).hasLight))
  const judge = (observerId: string): Sight => {
    const observerFlags = flagsOf(observerId)
    // 게임 시각은 첫 관찰자 호출에서 1회 읽는다(생성 시점에는 아무것도 계산하지 않는다).
    roomDark ??= isRoomDark(room.flags, currentHour())
    return judgeSight({
      observerFlags,
      // 실명이거나 밝은 방이면 judgeSight가 부르지 않는다.
      observerTraits: () => traitsOf(observerId),
      roomDark,
      anyOccupantLit,
    })
  }
  return { flagsOf, judge }
}
