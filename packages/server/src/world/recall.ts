import { INVINCIBLE } from '../combat/constants.js'

/**
 * world/recall — 귀환(`귀환`·`귀`, 오라클 `command1.c` 귀환 분기)의 순수 판정.
 *
 * 오라클 단계와 포트 대응:
 *   1. 전투 중이면 "당신은 싸우고 있는 중입니다!!" — `fighting`.
 *   2. 이미 광장(1001)이면 "당신은 이미 광장에 와 있습니다!" — `atPlaza`.
 *   3. 그룹 게이트(`command1.c:787-796`) — **두지 않는다**(D3). 포트에 그룹(`따라`·`그룹`) 상태가 없어 원본의
 *      판정 입력 자체가 없다. 항상 거짓인 술어를 두면 그룹 토픽이 이 자리를 놓쳐도 테스트가 통과하므로 자리만
 *      주석으로 남긴다. 그룹을 이식하는 토픽이 이 단계를 더한다.
 *   4. `level > 20 && class < INVINCIBLE`이면 도력(mp)을 0으로 빼앗는다 — `drainMp`.
 *   5~10. 사라짐 통지·재배치·나타남 통지·방 표시 — 핸들러(`ws/handlers/recall.ts`)가 맡는다.
 *
 * 목적지는 항상 1001이다. 원본의 PFRTUN(패거리 귀환) 분기(`load_rom(3300 + 패거리 번호)`)는 이식하지 않는다(D2) —
 * 포트에 PFRTUN 표현과 writer가 없어 도달하지 않는다. `설정·해제 패거리귀환`을 연결하는 토픽이 writer와 함께 넣는다.
 */

/** 귀환 목적지 — 광장. */
export const RECALL_ROOM_ID = 1001

/** 귀환 거부 원문 — 끝의 `\n`은 싣지 않는다(원문 상수 관례). */
export const RECALL_MESSAGES = {
  fighting: '당신은 싸우고 있는 중입니다!!',
  atPlaza: '당신은 이미 광장에 와 있습니다!',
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
}

export type RecallJudgement =
  | {
      readonly ok: false
      readonly reason: keyof typeof RECALL_MESSAGES
      readonly message: string
    }
  | { readonly ok: true; readonly drainMp: boolean }

/** 원본 순서대로 판정한다 — 전투 → 광장 → 박탈 여부. */
export function judgeRecall(input: RecallInput): RecallJudgement {
  if (input.fighting) return { ok: false, reason: 'fighting', message: RECALL_MESSAGES.fighting }
  if (input.roomId === RECALL_ROOM_ID) {
    return { ok: false, reason: 'atPlaza', message: RECALL_MESSAGES.atPlaza }
  }
  return { ok: true, drainMp: input.level > DRAIN_LEVEL_FLOOR && input.classId < INVINCIBLE }
}
