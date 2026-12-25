import { StatIndex, bonusOf, effectiveStatsAt, type Character, type RoomNode } from 'shared'
import { hasFlag } from '../world/door.js'
import { RHEALR, RPHARM } from '../world/roomFlags.js'
import { regenVitals } from '../progression/regen.js'
import { resolvePlayerDot, type PlayerDotContext, type PlayerDotResult } from './dot.js'
import { isIll } from './statusEffects.js'

/**
 * healthPulse.ts — 플레이어 `LT_HEALS` pulse resolver(player.c:578~736). 오라클 dangling-else 체인의
 * 분기 A/B/C를 고르고 다음 `LT_HEALS.interval`을 함께 반환한다(D1·D2).
 *
 * 분기 디스패치 단일 출처는 resolveHealthPulse다. resolvePlayerDot은 같은 술어(isIll)로 재평가하며, 분기 A
 * 입력은 방어적으로 무변경 반환한다.
 *
 *   - A `!harm && !ill`: `regenVitals`. 오라클 guard의 `!PPOISN`은 `!ill`에 포함된다.
 *   - B `!harm && ill`·C `harm`: `resolvePlayerDot`의 피해·재생·쿨다운·사망 래치를 그대로 쓴다.
 *
 * interval은 클램프하지 않는다. 도래 판정이 `t > ltime + interval`이라 0 이하도 다음 틱에 실행된다
 * (스펙 §3.2). cadence 판정과 쿨다운 반영은 `ws/healthPulseWiring.ts` 담당이다.
 */

/** health-pulse 컨텍스트 — DoT resolver와 같은 rng·now·flags 주입 seam. */
export type HealthPulseContext = PlayerDotContext

/** health-pulse 결과 — DoT 결과에 다음 `LT_HEALS.interval`(초)을 더한다. */
export interface HealthPulseResult extends PlayerDotResult {
  /** 다음 `LT_HEALS.interval`(초). 0 이하일 수 있다(클램프 없음). */
  readonly intervalSec: number
}

/** 한 플레이어의 `LT_HEALS` pulse를 계산한다(입력 불변). */
export function resolveHealthPulse(
  character: Character,
  room: RoomNode,
  ctx: HealthPulseContext,
): HealthPulseResult {
  const harm = hasFlag(room.flags, RPHARM)

  if (!harm && !isIll(character, ctx.now)) {
    // player.c:594·600 — interval = 5, RHEALR이면 `/= 3`(정수 나눗셈).
    const intervalSec = hasFlag(room.flags, RHEALR) ? Math.trunc(5 / 3) : 5
    return {
      character: regenVitals(character, room, ctx.now),
      died: false,
      intervalSec,
      attackCooldownSec: null,
    }
  }

  // player.c:736 C `5 - 3*bonus[piety]`(말미 무조건 대입), 615·632 B `30 - 3*bonus[con]`.
  // 신앙심은 유효값(`effectiveStatsAt`, 신원법 가산), 맷집은 base를 읽는다.
  const { stats } = character
  const intervalSec = harm
    ? 5 - 3 * bonusOf(effectiveStatsAt(character, ctx.now)[StatIndex.piety])
    : 30 - 3 * bonusOf(stats[StatIndex.constitution])
  return { ...resolvePlayerDot(character, room, ctx), intervalSec }
}
