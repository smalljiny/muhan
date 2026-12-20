import {
  SELF_BUFF_RULES,
  StatIndex,
  bonusOf,
  effectiveStatsAt,
  isSelfBuffActive,
  type Character,
  type SelfBuffSkill,
} from 'shared'
import { INVINCIBLE } from './constants.js'
import { upDmgChance, upDmgWaitMessage } from './upDmg.js'

/**
 * combat/selfBuff — 직업 자기 강화 기술 다섯 개의 순수 판정(오라클 `command9.c:89-429`).
 *
 * - 활보법 `haste()` `:89-138` — 클래스 `:98-101`, 사용 중 `:103`, 대기 `:111`, 성공률 `:117`.
 * - 신원법 `pray()` `:147-195` — 클래스 `:156-160`, 사용 중 `:162`, 대기 `:170`, 성공률 `:176`.
 * - 기공집결 `power()` `:261-310` — 클래스 `:270-273`, 사용 중 `:275`, 대기 `:283`, 성공률 `:289`.
 * - 살기충전 `accurate()` `:319-372` — 클래스 `:328-332`, 사용 중 `:334`, 무기 `:338-341`, 대기 `:345`,
 *   성공률 `:351`.
 * - 참선 `meditate()` `:380-429` — 클래스 `:389-393`, 사용 중 `:395`, 대기 `:402`, 성공률 `:408`.
 *
 * 판정 순서는 클래스 → 사용 중 → (살기충전) 무기 → 대기(스펙 §1.1.1). 거부는 대기를 소모하지 않고 굴리지
 * 않는다. 규칙 값(허용 클래스·능력치·쿨다운)은 shared `SELF_BUFF_RULES`가 단일 출처이고, 표시 문구는 이
 * 파일이 가진다(구현 계획 "스펙과 다르게 정한 점" — 잠력격발 `combat/upDmg.ts` 선례). 대기 문구는
 * `upDmgWaitMessage`(`%d분 %02d초`, D8), 성공률은 `upDmgChance`를 그대로 쓴다(D7) — 능력치는 그 시점의
 * 유효값(`effectiveStatsAt`)이라 활보법 중 기공집결·살기충전 성공률이 오른다(as-shipped).
 */

/** 클래스 거부 문구 — `:98-101`·`:156-160`·`:270-273`·`:328-332`·`:389-393`. */
export const SELF_BUFF_CLASS_REJECT: Readonly<Record<SelfBuffSkill, string>> = {
  haste: '포졸만 사용할 수 있는 기술입니다.',
  pray: '불제자와 무사만이 신께 기원할 수 있습니다.',
  power: '검사만 사용할 수 있는 기술입니다.',
  accurate: '자객 도둑만 사용할 수 있는 기술입니다.',
  meditate: '무사 불제자만 사용할 수 있는 기술입니다.',
}

/** 사용 중 거부 문구 — `:103`·`:162`·`:275`·`:334`·`:395` 다음 줄. */
export const SELF_BUFF_IN_USE_REJECT: Readonly<Record<SelfBuffSkill, string>> = {
  haste: '당신은 지금 활보법을 사용중입니다.',
  pray: '당신은 이미 신에게 빌었습니다.',
  power: '당신은 지금 기공집결을 사용중입니다.',
  accurate: '당신은 지금 살기충전을 사용중입니다.',
  meditate: '당신은 벌써 참선을 했습니다.',
}

/** 살기충전 무기 없음 문구 — `:338-341`. */
export const SELF_BUFF_NO_WEAPON_REJECT = '장비하고 있는 무기가 없습니다!'

/** 판정 입력 — 무기는 WIELD 슬롯 착용 여부만 본다(호출처가 `findWieldedPair`로 정한다). */
export interface SelfBuffJudgeInput {
  readonly skill: SelfBuffSkill
  readonly character: Pick<Character, 'class' | 'level' | 'stats' | 'selfBuffs'>
  readonly hasWeapon: boolean
  readonly now: number
}

/** 판정 결과 — 거부 문구, 또는 굴릴 성공률(%). */
export type SelfBuffJudgement =
  | { readonly kind: 'rejected'; readonly message: string }
  | { readonly kind: 'roll'; readonly chance: number }

/** 거부 사유 — 클래스 → 사용 중 → (살기충전) 무기 → 대기. 통과면 undefined. */
function rejectReason({
  skill,
  character,
  hasWeapon,
  now,
}: SelfBuffJudgeInput): string | undefined {
  if (!SELF_BUFF_RULES[skill].classes.includes(character.class) && character.class < INVINCIBLE)
    return SELF_BUFF_CLASS_REJECT[skill]
  if (isSelfBuffActive(character, skill, now)) return SELF_BUFF_IN_USE_REJECT[skill]
  if (skill === 'accurate' && !hasWeapon) return SELF_BUFF_NO_WEAPON_REJECT
  const entry = character.selfBuffs?.[skill]
  if (entry != null && now < entry.readyAt) return upDmgWaitMessage(entry.readyAt - now)
  return undefined
}

/**
 * 자기 강화 기술 판정 — 거부면 문구, 통과면 성공률. 성공률은
 * `min(85, trunc((level+3)/4)*20 + bonus[유효 능력치[chanceStat]])`이다. 굴림은 호출처가 한다.
 */
export function judgeSelfBuff(input: SelfBuffJudgeInput): SelfBuffJudgement {
  const message = rejectReason(input)
  if (message !== undefined) return { kind: 'rejected', message }
  const { skill, character, now } = input
  const stat = effectiveStatsAt(character, now)[StatIndex[SELF_BUFF_RULES[skill].chanceStat]]
  return { kind: 'roll', chance: upDmgChance({ level: character.level, dexBonus: bonusOf(stat) }) }
}
