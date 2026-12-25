import type { RoomNode } from 'shared'
import type { CombatRng } from '../combat/dice.js'
import { hasFlag } from './door.js'
import { F_ISSET, PRMAGI } from './hexFlags.js'
import { RNOTEL } from './roomFlags.js'

/**
 * world/teleport — 공간이동(축지법, 오라클 `magic4.c:262-386`)의 순수 목적지·저항 판정.
 *
 * 원본은 `mrand(1, RMAX-1)`을 조건에 맞는 방이 나올 때까지 다시 굴린다. 포트는 조건을 통과한 방 목록에서 균등하게
 * 한 번 뽑는다 — 확률은 같고, 후보가 없을 때 멈추지 않는다(D3). 출발 방 플래그·인원·출구 유무는 보지 않고(D4),
 * 다른 사람을 옮길 때도 레벨은 시전자 것이다(D5).
 */

/** 추첨 방 번호 범위 — 원본 `mrand(1, RMAX-1)`(`mtype.h:58` RMAX 9000). */
const MIN_ROOM_ID = 1
const MAX_ROOM_ID = 8999

/** 이 레벨부터 시전자는 저항을 무시한다(`magic4.c:341`). */
const RESIST_IGNORE_LEVEL = 128
/** 저항 문턱 — `단계 차 × 10`이 이 값보다 작으면 저항한다(`magic4.c:341`). */
const RESIST_THRESHOLD = 50

function isCandidate(room: RoomNode, casterLevel: number): boolean {
  const lolevel = room.lolevel ?? 0
  const hilevel = room.hilevel ?? 0
  return (
    room.roomId >= MIN_ROOM_ID &&
    room.roomId <= MAX_ROOM_ID &&
    !hasFlag(room.flags, RNOTEL) &&
    lolevel <= casterLevel &&
    (hilevel === 0 || casterLevel <= hilevel)
  )
}

/** 시전자 레벨로 갈 수 있는 방 목록(입력 순서) — 번호 1~8999, RNOTEL 아님, `lolevel`·`hilevel` 안(`magic4.c:306-317`). */
export function teleportCandidates(
  rooms: Iterable<RoomNode>,
  casterLevel: number,
): readonly RoomNode[] {
  return [...rooms].filter((room) => isCandidate(room, casterLevel))
}

/** 후보에서 `rng(1, n)` 한 번으로 목적지를 고른다. 후보가 없으면 굴리지 않고 undefined다(D3). */
export function pickTeleportRoom(
  candidates: readonly RoomNode[],
  rng: CombatRng,
): RoomNode | undefined {
  if (candidates.length === 0) return undefined
  return candidates[rng(1, candidates.length) - 1]
}

export interface TeleportResistInput {
  readonly casterLevel: number
  readonly targetLevel: number
  /** 대상의 합성 P-flag(16자 hex string). */
  readonly targetFlags: string
}

/** 레벨 단계 `(level+3)/4` — C 정수 나눗셈. */
const levelTier = (level: number): number => Math.trunc((level + 3) / 4)

/** 다른 사람을 옮길 때의 저항 — 대상이 보마진(PRMAGI)이고 시전자가 충분히 높지 않으면 버틴다(`magic4.c:341`). */
export function isTeleportResisted(input: TeleportResistInput): boolean {
  const { casterLevel, targetLevel, targetFlags } = input
  return (
    F_ISSET(targetFlags, PRMAGI) &&
    casterLevel < RESIST_IGNORE_LEVEL &&
    (levelTier(casterLevel) - levelTier(targetLevel)) * 10 < RESIST_THRESHOLD
  )
}
