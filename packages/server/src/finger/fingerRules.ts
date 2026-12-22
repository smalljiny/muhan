import type { Character } from 'shared'
import { DM, SUB_DM } from '../combat/constants.js'

/**
 * 사용자정보 순수 판정(user-finger-lookup 스펙 §3.4, 원본 `pfinger` command11.c:394-467).
 *
 * 접속 갈래는 DM 투명(PDMINV)만, 비접속 갈래는 직업만 본다. 투명 주문(PINVIS)·은신(PHIDDN)·관찰자
 * 실명은 원본처럼 보지 않는다(D9). PDMINV는 `dmInvisible === true`만으로 정해져 플래그를 합성하지 않는다.
 */

/** 접속 갈래 판정 — 표시(:452-454), 비접속 위장(:439-444), 거부(:445-450). */
export type OnlineVerdict = 'show' | 'disguise' | 'forbidden'

/** 비접속 갈래 판정 — 표시(:430-432), 거부(:419-422). */
export type OfflineVerdict = 'show' | 'forbidden'

/**
 * `lastSeenTick`을 epoch 초로 믿는 하한(2025-12-06, D5). 월드 틱이 epoch 초에서 시작하기 전의 값과
 * 0에서 시작한 틱을 거른다.
 */
export const LAST_SEEN_TICK_EPOCH_FLOOR = 1_765_000_000

/** 접속 중인 대상을 관찰자에게 어떻게 보일지 정한다. 위장이 거부보다 먼저다(원본 순서). */
export function judgeFingerOnline(
  viewerClass: number,
  target: Pick<Character, 'class' | 'dmInvisible'>,
): OnlineVerdict {
  if (target.dmInvisible !== true) return 'show'
  if (viewerClass < SUB_DM) return target.class === SUB_DM ? 'disguise' : 'forbidden'
  return viewerClass === SUB_DM && target.class === DM ? 'forbidden' : 'show'
}

/** 접속하지 않은 대상 — DM만 DM 아래 관찰자에게 숨긴다. 투명 여부는 보지 않는다(원본 비대칭). */
export function judgeFingerOffline(viewerClass: number, targetClass: number): OfflineVerdict {
  return viewerClass < DM && targetClass === DM ? 'forbidden' : 'show'
}

/**
 * 마지막 접속 시각(epoch ms). `lastSeenAtMs`가 없는 옛 문서는 epoch 초인 `lastSeenTick`으로 근사하고,
 * 그것도 쓸 수 없으면 null이다(D5).
 */
export function resolveLastSeenAt(
  source: Pick<Character, 'lastSeenAtMs' | 'lastSeenTick'>,
): number | null {
  const { lastSeenAtMs, lastSeenTick } = source
  if (lastSeenAtMs !== undefined) return lastSeenAtMs
  if (lastSeenTick === undefined || lastSeenTick < LAST_SEEN_TICK_EPOCH_FLOOR) return null
  return lastSeenTick * 1000
}
