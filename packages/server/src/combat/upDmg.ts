import { UP_DMG_CHANCE_CAP } from 'shared'
import { INVINCIBLE } from './constants.js'
import type { CombatRng } from './dice.js'

/**
 * combat/upDmg — 잠력격발(오라클 `up_dmg()`, `command9.c:196-254`)의 순수 판정.
 *
 * - 자격 `:211` — `class < INVINCIBLE`이면 거부(`:212` 문구).
 * - 사용 중 `:216` — `F_ISSET(PUPDMG)`이면 거부(`:217` 문구). 판정 자체는 shared `isUpDmgActive`가 맡는다.
 * - 대기 검사 `:224`, 문구 `:225-226` — `%d분 %02d초 기다리세요.`(D9). 공용 대기 문구 헬퍼(초 단위 형식)와
 *   형식이 달라 쓰지 않는다. 대기 소모(성공 1200·실패 240)와 검사 순서(클래스 → 사용 중 → 대기 → 굴림)는 핸들러가
 *   정한다(D8).
 * - 성공률 `:230` — `MIN(85, ((level+3)/4)*20 + bonus[dexterity])`. C 정수 나눗셈은 `Math.trunc`. 하한 없음.
 *   dex 보너스는 호출처가 유효 민첩(`effectiveStatsAt`)의 `bonusOf`로 넘긴다(class-self-buff-skills D7).
 *   실명 상한은 없다(D10).
 * - 굴림 `:232` — `mrand(1,100) <= chance`면 성공.
 *
 * 골든 fixture `shared/src/oracle/fixtures/up_dmg_chance.json`(독립 옮겨 적기)과 approve로 대조한다.
 */

/** 클래스 거부 문구 — 오라클 `command9.c:212`. */
export const UP_DMG_CLASS_REJECT = '무적만 사용할 수 있는 기술입니다.'

/** 사용 중 거부 문구 — 오라클 `command9.c:217`. */
export const UP_DMG_IN_USE_REJECT = '당신은 지금 잠력격발을 사용중입니다.'

/** 성공률 입력 — 레벨과 민첩 보너스(`bonus[dexterity]`). */
export interface UpDmgChanceInput {
  readonly level: number
  readonly dexBonus: number
}

/** 잠력격발 굴림 seam — 오라클 `mrand(1,100)`. 호출마다 정확히 한 번 굴린다. */
export type UpDmgRng = () => number

/** 무적(9) 이상이면 사용할 수 있다 — `command9.c:211`. */
export function canUseUpDmg(cls: number): boolean {
  return cls >= INVINCIBLE
}

/** 성공률(%) — `command9.c:230`. 상한 `UP_DMG_CHANCE_CAP`(85), 하한 없음. */
export function upDmgChance({ level, dexBonus }: UpDmgChanceInput): number {
  return Math.min(UP_DMG_CHANCE_CAP, Math.trunc((level + 3) / 4) * 20 + dexBonus)
}

/** 굴림값 `n`이 성공률 이하면 성공 — `command9.c:232`. */
export function upDmgSucceeds(input: UpDmgChanceInput, n: number): boolean {
  return n <= upDmgChance(input)
}

/** 대기 거부 문구 — `command9.c:225-226` `%d분 %02d초 기다리세요.`(D9). `remaining`은 남은 초(양수). */
export function upDmgWaitMessage(remaining: number): string {
  const minutes = Math.trunc(remaining / 60)
  const seconds = String(remaining % 60).padStart(2, '0')
  return `${minutes}분 ${seconds}초 기다리세요.`
}

/** `mrand`로 잠력격발 굴림 seam을 만든다. 생성 시에는 `mrand`를 부르지 않는다. */
export function createUpDmgRng(mrand: CombatRng): UpDmgRng {
  return () => mrand(1, 100)
}
