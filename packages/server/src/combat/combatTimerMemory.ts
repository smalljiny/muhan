import type { PlayerCombatState } from './playerState.js'

/**
 * 끝난 세션의 남은 대기와 매혹을 캐릭터별로 기억한다(#426). 원본은 `lasttime[]`과 플래그를 캐릭터에 저장해
 * 다시 접속해도 잇는다(`init_ply`, player.c). 포트는 메모리에만 두므로 서버를 재시작하면 사라지고, 만료 시각을
 * 그대로 두므로 나가 있는 동안에도 대기가 줄어든다.
 */

/** 이어 줄 만료 시각 필드. 목록은 여기에만 적는다. */
const COMBAT_TIMER_FIELDS = [
  'nextAttackAt',
  'nextCastAt',
  'nextKickAt',
  'nextTurnAt',
  'charmedUntil',
] as const satisfies readonly (keyof PlayerCombatState)[]

type CombatTimerField = (typeof COMBAT_TIMER_FIELDS)[number]

/** 남은 만료 시각만 담은 값. 지난 필드는 키가 없다. */
export type CombatTimers = Readonly<Partial<Pick<PlayerCombatState, CombatTimerField>>>

export interface CombatTimerMemory {
  /** 남은 만료 시각을 기억한다. 남은 것이 없으면 그 캐릭터의 기록을 지운다. 모두 지난 다른 기록도 버린다. */
  remember(state: PlayerCombatState, now: number): void
  /** 아직 남은 값을 꺼내고 기록을 지운다. 없으면 undefined다. */
  take(characterId: string, now: number): CombatTimers | undefined
  /** 기록이 있는 캐릭터 수. */
  readonly size: number
}

/**
 * 대기는 만료 시각이 지금과 같으면 끝난 것이고, 매혹은 그 시각까지 이어진다(`charmedUntil >= now`, 0은 매혹 아님).
 */
function isRemaining(field: CombatTimerField, until: number, now: number): boolean {
  return field === 'charmedUntil' ? until !== 0 && until >= now : until > now
}

/** 남은 값만 담은 새 객체를 만든다. 하나도 없으면 undefined다. */
function remainingTimers(source: CombatTimers, now: number): CombatTimers | undefined {
  const remaining = COMBAT_TIMER_FIELDS.flatMap((field) => {
    const until = source[field]
    return until !== undefined && isRemaining(field, until, now) ? [[field, until] as const] : []
  })
  return remaining.length === 0 ? undefined : Object.fromEntries(remaining)
}

export function createCombatTimerMemory(): CombatTimerMemory {
  const timersById = new Map<string, CombatTimers>()

  const dropExpired = (now: number): void => {
    for (const [characterId, timers] of timersById) {
      if (remainingTimers(timers, now) === undefined) timersById.delete(characterId)
    }
  }

  return {
    remember(state, now) {
      dropExpired(now)
      const timers = remainingTimers(state, now)
      if (timers === undefined) timersById.delete(state.characterId)
      else timersById.set(state.characterId, timers)
    },
    take(characterId, now) {
      const timers = timersById.get(characterId)
      timersById.delete(characterId)
      return timers === undefined ? undefined : remainingTimers(timers, now)
    },
    get size() {
      return timersById.size
    },
  }
}
