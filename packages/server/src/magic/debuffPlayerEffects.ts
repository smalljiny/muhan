import type { Character, DebuffEffectKind } from 'shared'
import { DM } from '../combat/constants.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { INDEFINITE_UNTIL, grantBlind, grantFear, grantSilence } from '../combat/statusEffects.js'
import { lowerProficiency } from '../progression/proficiencyLoss.js'
import type { DebuffOutcome } from './debuffEffects.js'

/**
 * debuffPlayerEffects — 사람 대상 디버프 결과를 피해자 문서·전투상태 변경으로 바꾸는 순수 함수
 * (pvp-spell-debuff-opening 스펙 §3.3 두 번째 표, D10·D12). 몬스터 반영 `applyDebuffToCreature`의 사람 짝이다.
 *
 * 입력 Character를 바꾸지 않고 변경 지시만 돌려준다. 실제 반영(문서 등록·전투상태 대입·시전자 매혹 목록 추가)은
 * `ws/handlers/debuffAtPlayer.ts`가 맡는다.
 *
 * | 효과 | 반영 |
 * |---|---|
 * | 혼동 | 피해자 `nextAttackAt = nextCastAt = now + min(9, dur)` — 덮어쓰기(magic3.c:784-789, D10). `LT_BEFUD`는 사람에게 읽는 곳이 없어 남기지 않는다 |
 * | 실명 | `grantBlind(INDEFINITE_UNTIL)` — 원본 PBLIND는 타이머가 없다(magic8.c:269-272) |
 * | 공포 | `grantFear(now + dur)` (magic8.c:399-403 LT_FEARS·PFEARS) |
 * | 봉합구 | `grantSilence(now + dur)` (magic8.c:532-536 LT_SILNC·PSILNC) |
 * | 백치술 | `experience -= expLoss`. 레벨은 그대로다(magic7.c:520, 원본도 즉시 강등 없음). 같은 양으로 숙련도 줄인다(`lower_prof`, magic7.c:521) |
 * | 이혼대법 | 피해자 `charmedUntil = now + dur`(magic8.c:763-767 LT_CHRMD·PCHARM). 피해자 class < DM이면 시전자 매혹 목록에 넣으라고 지시한다(`add_charm_crt`, creature.c:762) |
 */

/** 사람 대상 디버프 반영 지시. */
export interface PlayerDebuffChange {
  /** 바뀐 피해자 문서(실명·공포·봉합구·백치술). 혼동·이혼대법은 없다. */
  readonly character?: Character
  /** 피해자 등록 전투상태에 대입할 필드(혼동·이혼대법). */
  readonly victimState?: Partial<
    Pick<PlayerCombatState, 'nextAttackAt' | 'nextCastAt' | 'charmedUntil'>
  >
  /** 시전자 `charmedPlayers`에 피해자를 더할지(이혼대법·피해자 class < DM). */
  readonly addCasterCharm: boolean
}

/** 혼동 대기 상한 — `dur = MIN(9, dur)`(magic3.c:785). */
const BEFUDDLE_WAIT_CAP = 9

function requireDur(effect: DebuffEffectKind, outcome: DebuffOutcome): number {
  if (outcome.dur === undefined) throw new Error(`사람 대상 ${effect} 결과에 dur이 없다`)
  return outcome.dur
}

/**
 * 사람 대상 디버프 결과(applied)를 반영 지시로 바꾼다. 효과 종류는 표 행의 `effect`다.
 * 필요한 값(dur·expLoss)이 없거나 applied가 아니면 호출부 배선 오류라 던진다.
 */
export function applyDebuffToPlayer(
  victim: Character,
  effect: DebuffEffectKind,
  outcome: DebuffOutcome,
  now: number,
): PlayerDebuffChange {
  if (!outcome.applied) throw new Error(`사람 대상 ${effect} 결과가 applied가 아니다`)
  switch (effect) {
    case 'befuddle': {
      const wait = now + Math.min(BEFUDDLE_WAIT_CAP, requireDur(effect, outcome))
      return { victimState: { nextAttackAt: wait, nextCastAt: wait }, addCasterCharm: false }
    }
    case 'blind':
      return { character: grantBlind(victim, INDEFINITE_UNTIL), addCasterCharm: false }
    case 'fear':
      return {
        character: grantFear(victim, now + requireDur(effect, outcome)),
        addCasterCharm: false,
      }
    case 'silence':
      return {
        character: grantSilence(victim, now + requireDur(effect, outcome)),
        addCasterCharm: false,
      }
    case 'drainExp': {
      if (outcome.expLoss === undefined) throw new Error('사람 대상 백치술 결과에 expLoss가 없다')
      const drained = { ...victim, experience: victim.experience - outcome.expLoss }
      return { character: lowerProficiency(drained, outcome.expLoss), addCasterCharm: false }
    }
    case 'charm':
      return {
        victimState: { charmedUntil: now + requireDur(effect, outcome) },
        addCasterCharm: victim.class < DM,
      }
  }
}
