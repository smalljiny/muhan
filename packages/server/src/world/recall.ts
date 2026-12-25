import type { Character } from 'shared'
import { INVINCIBLE } from '../combat/constants.js'

/**
 * world/recall — 귀환(`귀환`·`귀`, 오라클 `command1.c` 귀환 분기)의 순수 판정.
 *
 * 오라클 단계와 포트 대응:
 *   1. 전투 중이면 "당신은 싸우고 있는 중입니다!!" — `fighting`.
 *   2. 이미 광장(1001)이면 "당신은 이미 광장에 와 있습니다!" — `atPlaza`.
 *   3. 그룹(대장이 있거나 따르는 사람이 있음, PDMINV 포함 — `command1.c:787-796`)이면 "먼저 그룹에서 나오세요." —
 *      `inGroup`.
 *   4. `level > 20 && class < INVINCIBLE`이면 도력(mp)을 0으로 빼앗는다 — `drainMp`.
 *   5~10. 사라짐 통지·재배치·나타남 통지·방 표시 — 핸들러(`ws/handlers/recall.ts`)가 맡는다.
 *
 * 목적지는 `recallDestination`이 정한다(원본 `command1.c:811-814`, account-environment-commands D8). 패거리 귀환
 * (PFRTUN, 문서 `familyRecall`)이 켜져 있으면 `3300 + 패거리 번호`(패거리가 없으면 `3300 + 0`), 아니면 광장 1001이다.
 * "이미 광장" 판정(단계 2)은 목적지 계산보다 먼저이고 목적지와 무관하게 1001만 본다. 목적지 방을 해석하지 못하면
 * 핸들러가 상태 변화 전에 `error{internal}`로 막는다(#324 D15).
 */

/** 귀환 목적지 — 광장. */
export const RECALL_ROOM_ID = 1001

/** 패거리 귀환 방 기준 번호 — 목적지는 이 값 + 패거리 번호다(원본 `load_rom(3300 + ...)`). */
export const FAMILY_RECALL_BASE_ROOM = 3300

/** 귀환 목적지 방 번호 — 패거리 귀환이 켜져 있으면 패거리 방, 아니면 광장(D8). */
export function recallDestination(c: Pick<Character, 'familyRecall' | 'family'>): number {
  if (c.familyRecall === true) return FAMILY_RECALL_BASE_ROOM + (c.family?.id ?? 0)
  return RECALL_ROOM_ID
}

/** 귀환 거부 원문 — 끝의 `\n`은 싣지 않는다(원문 상수 관례). */
export const RECALL_MESSAGES = {
  fighting: '당신은 싸우고 있는 중입니다!!',
  atPlaza: '당신은 이미 광장에 와 있습니다!',
  inGroup: '먼저 그룹에서 나오세요.', // command1.c:794
} as const

/** 도력 박탈 하한 — 이 레벨을 **넘으면** 빼앗긴다(원본 `level > 20`). */
const DRAIN_LEVEL_FLOOR = 20

export interface RecallInput {
  /** 출발 방에서 싸우는 중인지(`isFightingInRoom`). */
  readonly fighting: boolean
  /** 출발 방 번호. */
  readonly roomId: number
  readonly level: number
  readonly classId: number
  /** 대장이 있거나 따르는 사람이 있는지(`FollowRegistry.groupOf`). 없으면 false다. */
  readonly inGroup?: boolean
}

export type RecallJudgement =
  | {
      readonly ok: false
      readonly reason: keyof typeof RECALL_MESSAGES
      readonly message: string
    }
  | { readonly ok: true; readonly drainMp: boolean }

/** 원본 순서대로 판정한다 — 전투 → 광장 → 그룹 → 박탈 여부. */
export function judgeRecall(input: RecallInput): RecallJudgement {
  if (input.fighting) return { ok: false, reason: 'fighting', message: RECALL_MESSAGES.fighting }
  if (input.roomId === RECALL_ROOM_ID) {
    return { ok: false, reason: 'atPlaza', message: RECALL_MESSAGES.atPlaza }
  }
  if (input.inGroup === true) {
    return { ok: false, reason: 'inGroup', message: RECALL_MESSAGES.inGroup }
  }
  return { ok: true, drainMp: input.level > DRAIN_LEVEL_FLOOR && input.classId < INVINCIBLE }
}
