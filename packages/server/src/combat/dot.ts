import {
  StatIndex,
  bonusOf,
  clampVital,
  effectiveStatsAt,
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
  type Character,
  type RoomNode,
} from 'shared'
import { dice, type CombatRng } from './dice.js'
import { hasFlag } from '../world/door.js'
import { F_ISSET, PRFIRE, PBRWAT, PSSHLD, PRCOLD } from '../world/hexFlags.js'
import { BARBARIAN, MAGE } from './constants.js'
import {
  INDEFINITE_UNTIL,
  grantPoison,
  isPoisonActive,
  isDiseaseActive,
  isIll,
} from './statusEffects.js'
import {
  RPHARM,
  RPPOIS,
  RPMPDR,
  RPBEFU,
  REARTH,
  RWINDR,
  RFIRER,
  RWATER,
} from '../world/roomFlags.js'

/**
 * dot.ts — 플레이어 DoT resolver(player.c:578~736 분기 B·C 이식). 독·질병·위험방 피해, RPMPDR mp
 * 드레인, 분기 C 말단 재생, RPPOIS 무기한 독 부여, 공격 쿨다운(`LT_ATTCK` interval) 산출, 사망 판정을
 * 순수 함수로 계산한다.
 *
 * ## 책임 경계
 *   - 분기 디스패치 단일 출처는 resolveHealthPulse(`combat/healthPulse.ts`, 분기 A 재생·다음 `LT_HEALS`
 *     주기 포함)다. resolvePlayerDot은 같은 술어(isIll)로 재평가하며 분기 A 입력은 방어적 무변경 반환한다.
 *   - pulse cadence(`t > ltime + interval` 도래 판정)와 쿨다운의 `nextAttackAt` 반영은
 *     `ws/healthPulseWiring.ts`가 담당한다.
 *   - 저항 플래그는 `ctx.flags`(호출자가 `composeCharacterFlags`로 합성)로 주입받는다. `combat/`은
 *     flags 합성 모듈을 import하지 않는다(계층 규약).
 *
 * ## Branch 구조(player.c dangling-else 체인)
 *   - !RPHARM && !ill → Branch A(재생): `resolveHealthPulse` 담당.
 *   - !RPHARM && ill  → Branch B: 독 → 질병(쿨다운 dice(1,6,3) → 피해).
 *   - RPHARM          → Branch C: RPPOIS 무기한 독 부여 → RPBEFU 쿨다운 → 독 → 질병 → RPMPDR 드레인
 *                       또는 `!ill` mp 재생 → realm 무저항·순수 RPHARM 피해 또는 `!ill` hp 재생.
 * `ill`(poison||disease 활성)은 진입 시 1회만 평가한다. RPPOIS로 이번 틱 부여한 독은 같은 틱 독 피해에는
 * 들어가지만(오라클 `F_SET` 직후 `F_ISSET(PPOISN)`) 말단 재생 판정은 부여 전 `ill`을 쓴다.
 *
 * ## 굴림 순서(오라클 실행 순서 고정)
 *   B: 독 rng(1,trunc(hpmax/5)) → 질병 쿨다운 dice(1,6,3) → 질병 rng(1,6).
 *   C: RPBEFU dice(2,6,0) → 독 → 질병 쿨다운 → 질병 rng(1,6).
 * 공격 쿨다운은 나중에 쓴 값이 이긴다(D14) — RPBEFU 뒤 질병이 발동하면 질병 값이 반환된다.
 *
 * ## 독 공식 단일화(T5.1 — 의도된 divergence, D6)
 * 오라클 harm-room 변형 `mrand(1,4)`를 축약해, 독 피해는 어느 분기든 `MAX(1, rng(1,trunc(hpmax/5)) - con)`
 * 단일 공식을 쓴다(이식 누락 아님). 질병은 `MAX(1, rng(1,6) - con)`.
 * `hpmax`와 말단 재생 클램프는 `ctx.now` 기준 유효 최대치(`resolveEffectiveHpMax/MpMax`)다 — 활성
 * 잠력격발이면 기본 +100(오라클 `player.c:613·732`가 증가된 hpmax를 읽는다, #249).
 *
 * ## RPPOIS 독 부여(D5)
 * `grantPoison(c, INDEFINITE_UNTIL, 0)`은 기존 poison의 interval도 0으로 덮어쓴다. 오라클 `F_SET(PPOISN)`은
 * 지속·주기 정보가 없고 poison interval을 읽는 소비처도 없으므로 의도된 동작이다.
 *
 * ## 사망 판정
 * 오라클은 피해 직후마다 `if(hpcur < 1) die()`를 부른다. 이 resolver는 피해 직후 raw hp<1을 래치해
 * `died`로 반환하고, 사망 뒤에는 같은 pulse의 질병(쿨다운·피해)과 분기 C 말단(RPMPDR·mp 재생·realm·hp 재생)을
 * 평가하지 않는다 — 오라클 `die()`가 PDISEA를 지우고 방을 1008로 옮기기 때문이다(creature.c:468-469·520).
 * 사망 전에 대입된 RPBEFU 쿨다운은 유지한다. 사망 seam 실행은 호출자 담당이다.
 *
 * ## immutability
 * 입력 Character를 변형하지 않고 새 Character를 반환한다. hpCurrent는 스키마 min(0)과 맞추기 위해 max(0)로
 * 클램프한다.
 */

/** DoT resolver 컨텍스트 — 결정적 테스트를 위해 rng·now·flags를 주입한다(Math.random/Date.now 금지). */
export interface PlayerDotContext {
  /** 굴림 seam. 독 rng(1,trunc(hpmax/5)), 질병 rng(1,6), 쿨다운 dice를 이 seam으로 굴린다. */
  readonly rng: CombatRng
  /** 현재 절대 틱 — 독·질병 활성 판정(isPoisonActive/isDiseaseActive)에 쓴다. */
  readonly now: number
  /** 플레이어 전투상태 flags hex(호출자가 `composeCharacterFlags` 결과를 주입). 저항 게이트에 쓴다. */
  readonly flags: string
}

/** DoT resolver 반환 — 새 Character·사망 여부·이번 pulse의 공격 쿨다운. */
export interface PlayerDotResult {
  /** DoT·말단 재생·RPPOIS 독 부여를 반영한 새 Character(입력 불변). hpCurrent는 0으로 클램프된다. */
  readonly character: Character
  /** 피해 직후 raw hp<1이 한 번이라도 됐으면 true(오라클 die 체크포인트). */
  readonly died: boolean
  /** 이번 pulse에 마지막으로 대입된 `LT_ATTCK` interval(초). 대입이 없으면 null. */
  readonly attackCooldownSec: number | null
}

/** 순수 RPHARM 판정에서 하나라도 있으면 무형 흡수를 막는 방 플래그(player.c:711~717). */
const NON_BARE_HARM_BITS: readonly number[] = [
  RWINDR,
  REARTH,
  RFIRER,
  RWATER,
  RPPOIS,
  RPBEFU,
  RPMPDR,
]

/** 무저항 realm 여부 — 오라클 else-if 체인 중 피해 분기에 하나라도 걸리는지(player.c:691~710). */
function hasUnresistedRealm(roomFlags: number[], playerFlags: string): boolean {
  return (
    (hasFlag(roomFlags, RFIRER) && !F_ISSET(playerFlags, PRFIRE)) ||
    (hasFlag(roomFlags, RWATER) && !F_ISSET(playerFlags, PBRWAT)) ||
    (hasFlag(roomFlags, REARTH) && !F_ISSET(playerFlags, PSSHLD)) ||
    (hasFlag(roomFlags, RWINDR) && !F_ISSET(playerFlags, PRCOLD))
  )
}

/** 순수 RPHARM 방 — realm·RPPOIS·RPBEFU·RPMPDR이 전부 없을 때만 무형 흡수가 발동한다. */
function isBareHarm(roomFlags: number[]): boolean {
  return !NON_BARE_HARM_BITS.some((bit) => hasFlag(roomFlags, bit))
}

/** 이미 RPPOIS 부여분과 같은 무기한 독(`until = INDEFINITE_UNTIL`, `interval = 0`)인가. */
function hasIndefinitePoison(character: Character): boolean {
  const poison = character.statusEffects?.poison
  return poison?.until === INDEFINITE_UNTIL && poison.interval === 0
}

/** 플레이어 DoT(분기 B·C)를 계산한다(입력 불변). */
export function resolvePlayerDot(
  character: Character,
  room: RoomNode,
  ctx: PlayerDotContext,
): PlayerDotResult {
  const { rng, now } = ctx
  const roomFlags = room.flags
  const con = bonusOf(character.stats[StatIndex.constitution])
  const poisoned = isPoisonActive(character, now)
  const diseased = isDiseaseActive(character, now)
  const ill = isIll(character, now)
  const harm = hasFlag(roomFlags, RPHARM)

  if (!harm && !ill) return { character, died: false, attackCooldownSec: null }

  // 분기 C RPPOIS: 무기한 poison 부여(D5). 같은 틱 독 피해는 부여된 poison으로 들어간다.
  // 이미 무기한 독이면 다시 부여하지 않아 statusEffects 참조를 보존한다 — 연결 계층이 참조 비교로
  // 상태 변화를 판정하므로, 상주 중 매 pulse 전투상태 재조립이 일어나지 않게 한다(유한 독은 덮어쓴다).
  const grantsPoison = harm && hasFlag(roomFlags, RPPOIS)
  const base =
    grantsPoison && !hasIndefinitePoison(character)
      ? grantPoison(character, INDEFINITE_UNTIL, 0)
      : character
  let hp = base.hpCurrent
  let mp = base.mpCurrent
  let died = false
  let attackCooldownSec: number | null = null

  // RPBEFU 쿨다운 max(dice(2,6,0),6).
  if (harm && hasFlag(roomFlags, RPBEFU)) attackCooldownSec = Math.max(dice(2, 6, 0, rng), 6)

  if (poisoned || grantsPoison) {
    hp -= Math.max(1, rng(1, Math.trunc(resolveEffectiveHpMax(base, now) / 5)) - con)
    died ||= hp < 1
  }
  if (!died && diseased) {
    attackCooldownSec = dice(1, 6, 3, rng) // 질병 쿨다운이 RPBEFU 값을 덮어쓴다(D14).
    hp -= Math.max(1, rng(1, 6) - con)
    died ||= hp < 1
  }

  if (harm && !died) {
    if (hasFlag(roomFlags, RPMPDR)) {
      mp -= Math.min(mp, 3)
    } else if (!ill) {
      // 지식은 유효값(`effectiveStatsAt`, 참선 가산)을 읽는다.
      const int = effectiveStatsAt(base, now)[StatIndex.intelligence]
      const mpGain = Math.max(1, 2 + (int > 17 ? 1 : 0) + (base.class === MAGE ? 2 : 0))
      mp = clampVital(mp + mpGain, resolveEffectiveMpMax(base, now))
    }

    const prot = !hasUnresistedRealm(roomFlags, ctx.flags) && !isBareHarm(roomFlags)
    if (!prot) {
      hp -= 8 - Math.min(con, 2)
      died ||= hp < 1
    } else if (!ill) {
      const hpGain = Math.max(1, 3 + con + (base.class === BARBARIAN ? 2 : 0))
      hp = clampVital(hp + hpGain, resolveEffectiveHpMax(base, now))
    }
  }

  return {
    character: { ...base, hpCurrent: Math.max(0, hp), mpCurrent: mp },
    died,
    attackCooldownSec,
  }
}
