/**
 * 전체 공지의 대기시간 표(world-notice-cooldown 스펙 §3.1).
 *
 * 접속자 모두에게 공지하는 명령을 한 사람당 60초에 한 번으로 제한한다. 원본에는 없는 제한이다. 공지를 내는
 * 명령들이 인스턴스 하나를 나눠 쓴다. 키가 캐릭터 id라 재접속에는 남고, 서버를 다시 켜면 사라진다.
 */

/** 한 사람이 전체 공지를 다시 낼 수 있을 때까지의 초. */
export const WORLD_NOTICE_INTERVAL_SEC = 60

export interface WorldNoticeCooldown {
  /** 남은 초(정수, 올림). 기록이 없거나 60초가 지났으면 0. */
  remaining(characterId: string, now: number): number
  /** 그 사람의 시각을 적고, 60초가 지난 다른 항목을 지운다. */
  record(characterId: string, now: number): void
}

export function createWorldNoticeCooldown(): WorldNoticeCooldown {
  const noticedAtById = new Map<string, number>()
  return {
    remaining: (characterId, now) => {
      const noticedAt = noticedAtById.get(characterId)
      if (noticedAt === undefined) return 0
      return Math.max(0, Math.ceil(noticedAt + WORLD_NOTICE_INTERVAL_SEC - now))
    },
    record: (characterId, now) => {
      for (const [id, noticedAt] of noticedAtById) {
        if (now - noticedAt >= WORLD_NOTICE_INTERVAL_SEC) noticedAtById.delete(id)
      }
      noticedAtById.set(characterId, now)
    },
  }
}
