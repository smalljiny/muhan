import { createHideCooldowns, type HideCooldowns } from './hideCooldowns.js'

/**
 * ws/readCooldowns — 두루마리 읽기 대기(LT_READS) 저장소(#205 D8).
 *
 * 원본 readscroll()(`magic1.c:443-452`)은 `LT(ply, LT_READS) > t`면 `please_wait`로 끝내고, 통과하면 은신 해제 뒤
 * `ltime = t`, `interval = 3`으로 대기를 기록한다. 숨어 대기(`hideCooldowns.ts`)와 같은 모양 — "다음 시도 가능 틱"
 * (`nextAt = now + interval`) 하나를 characterId별로 든다 — 이라 같은 인터페이스·구현을 쓰고 인스턴스만 따로 둔다
 * (두 대기는 서로 독립이다).
 *
 * D8: 원본은 lasttime을 영속하지만 3초 대기라 라이브 전용으로 둔다. 세션 완전 종결(`entry.release`)이 `clear`로
 * 지운다. 스키마는 바꾸지 않는다.
 */
export type ReadCooldowns = HideCooldowns

/** 두루마리 읽기 대기(초) — `lasttime[LT_READS].interval = 3`(magic1.c:452). */
export const READ_COOLDOWN_SECONDS = 3

export function createReadCooldowns(): ReadCooldowns {
  return createHideCooldowns()
}
