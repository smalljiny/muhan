/**
 * ws/hideCooldowns — 숨어 대기(LT_HIDES) 저장소(#247).
 *
 * 오라클 hide()(`command5.c:753-763`)는 `t < ltime + interval`이면 대기 문구를 내고 끝낸다. 통과하면
 * 굴림 **전에** `ltime = t`, `interval = 5|15`로 대기를 소모한다. 이 저장소는 그 두 값을 "다음 시도 가능
 * 틱"(`nextAt = now + interval`) 하나로 접어 characterId별로 들고 있다.
 *
 * D4: 원본은 lasttime을 영속하지만 이 포트는 비영속 라이브 상태로 둔다(최대 15초라 재접속을 넘겨 의미 있게
 * 남지 않는다). 세션 완전 종결(`entry.release`)이 `clear`로 지운다. 스키마는 바꾸지 않는다.
 */
export interface HideCooldowns {
  /** 남은 대기(초) — `max(0, nextAt - now)`. `now === nextAt`이면 0이다. 기록이 없으면 0. */
  remaining(characterId: string, now: number): number
  /** 대기를 소모한다 — 다음 시도 가능 틱을 `now + interval`로 둔다(이전 기록을 덮어쓴다). */
  consume(characterId: string, now: number, interval: number): void
  /** 기록을 지운다(세션 종결). 기록이 없으면 무해하다. */
  clear(characterId: string): void
}

export function createHideCooldowns(): HideCooldowns {
  const nextAtById = new Map<string, number>()
  return {
    remaining: (characterId, now) => {
      const nextAt = nextAtById.get(characterId)
      return nextAt === undefined ? 0 : Math.max(0, nextAt - now)
    },
    consume: (characterId, now, interval) => {
      nextAtById.set(characterId, now + interval)
    },
    clear: (characterId) => {
      nextAtById.delete(characterId)
    },
  }
}
