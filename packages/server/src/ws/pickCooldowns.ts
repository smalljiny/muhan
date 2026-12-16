import { createHideCooldowns, type HideCooldowns } from './hideCooldowns.js'

/**
 * ws/pickCooldowns — 자물쇠 따기 대기(LT_PICKL) 저장소(#272 G3).
 *
 * 원본 picklock()(`command6.c:681-690`)은 은신 해제 뒤 `t < LT(ply, LT_PICKL)`이면 `please_wait`로 끝내고, 통과하면
 * **굴림 전에** `ltime = t`, `interval = 10`으로 대기를 기록한다(실패한 시도도 대기를 쓴다). 숨어 대기
 * (`hideCooldowns.ts`)와 같은 모양 — "다음 시도 가능 틱"(`nextAt = now + interval`) 하나를 characterId별로 든다 —
 * 이라 같은 인터페이스·구현을 쓰고 인스턴스만 따로 둔다(`readCooldowns.ts` 선례, 대기끼리 서로 독립이다).
 *
 * D5: 원본은 lasttime을 영속하지만 10초 대기라 라이브 전용으로 둔다. 세션 완전 종결(`entry.release`)이 `clear`로
 * 지운다. 스키마는 바꾸지 않는다.
 */
export type PickCooldowns = HideCooldowns

/** 자물쇠 따기 대기(초) — `lasttime[LT_PICKL].interval = 10`(command6.c:690). */
export const PICK_COOLDOWN_SECONDS = 10

export function createPickCooldowns(): PickCooldowns {
  return createHideCooldowns()
}
