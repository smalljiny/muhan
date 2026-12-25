import {
  clampVital,
  downLevel,
  expToLevel,
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
  type Character,
} from 'shared'
import { hasFlag } from '../world/door.js'
import { F_ISSET, PBLIND } from '../world/hexFlags.js'
import { THIEF } from '../combat/constants.js'
import { RTRAIN } from './train.js'

/**
 * progression/classChange — `직업전환` 판정과 적용 순수 규칙.
 *
 * 원본 `change_class`(command7.c:1111-1148)의 진입 판정과 `chg_class_main`(command7.c:1149-1174)의
 * 직업·경험치·레벨 변화를 옮긴다. 입력 문서·방을 바꾸지 않고, 적용 결과는 새 Character로 돌려준다.
 * 마킹·라이브 register는 핸들러가 한다(연마 선례).
 */

/** 직업전환 경험치 비용(command7.c:1142·1163). */
export const CLASS_CHANGE_EXP_COST = 100000

/** 직업전환을 할 수 있는 직업 상한 — 이보다 크면(무적·초인·운영자·관리자) 거부한다(command7.c:1134). */
export const CLASS_CHANGE_MAX_CLASS = THIEF

/** 직업전환 판정 결과. 거부는 원본 판정 단계의 사유, 통과는 이 방이 가리키는 새 직업이다. */
export type ClassChangeJudgement =
  | {
      ok: false
      reason: 'blind' | 'not-training-room' | 'class-locked' | 'same-class' | 'insufficient-exp'
    }
  | { ok: true; newClass: number }

/**
 * 방 비트 RTRAIN+1·+2·+3을 MSB부터 읽어 새 직업(1~8)을 계산한다 — command7.c:1129-1133(진입)·
 * :1158-1162(확정). RTRAIN 여부는 보지 않는다(확정 때 원본이 다시 보지 않는다). `train.ts`의
 * `checkLocation`과 같은 사상이다.
 */
export function trainingRoomClass(room: { flags: number[] }): number {
  let newClass = 0
  for (let i = 0; i < 3; i++) {
    newClass = newClass * 2 + (hasFlag(room.flags, RTRAIN + i + 1) ? 1 : 0)
  }
  return newClass + 1
}

/**
 * 직업전환 진입 판정 — 원본 순서 C1 실명 → C2 수련장 → (C3 새 직업 계산) → C4 직업 상한 → C5 같은 직업 →
 * C6 경험치. 레벨·금화·성향 검사는 원본에 없다.
 *
 * @param flags 호출자가 합성한 플레이어 플래그 hex(`composeCharacterFlags`). PBLIND만 읽는다.
 */
export function judgeClassChange(
  char: Character,
  room: { flags: number[] },
  flags: string,
): ClassChangeJudgement {
  // command7.c:1119-1124 — 실명
  if (F_ISSET(flags, PBLIND)) return { ok: false, reason: 'blind' }
  // command7.c:1125-1128 — 수련장
  if (!hasFlag(room.flags, RTRAIN)) return { ok: false, reason: 'not-training-room' }
  // command7.c:1129-1133 — 새 직업 계산
  const newClass = trainingRoomClass(room)
  // command7.c:1134-1137 — 직업 상한
  if (char.class > CLASS_CHANGE_MAX_CLASS) return { ok: false, reason: 'class-locked' }
  // command7.c:1138-1141 — 같은 직업
  if (newClass === char.class) return { ok: false, reason: 'same-class' }
  // command7.c:1142-1145 — 경험치
  if (char.experience < CLASS_CHANGE_EXP_COST) return { ok: false, reason: 'insufficient-exp' }
  return { ok: true, newClass }
}

/**
 * 직업전환을 적용한다 — command7.c:1163-1167. 경험치 100,000을 빼고 직업을 바꾼 **뒤**
 * `expToLevel(경험치)`보다 높은 동안 `downLevel`을 반복한다. 직업을 먼저 바꾸므로 강등의 능력치 감소는
 * 새 직업 `level_cycle`을 쓴다(player.c:838-846). 강등 루프는 `level > n >= 1`에서만 돌아 `downLevel`의
 * 전제(`level >= 2`)를 늘 만족한다.
 *
 * 마무리로 `hpCurrent`·`mpCurrent`를 새 직업의 유효 최대치로 클램프한다(올리지 않는다). 강등이 없어도
 * 최대치가 새 직업 식으로 바뀌기 때문이다. 활성 잠력격발이 남아 있으면(강등이 없었으면) 유효 최대치(+100)
 * 기준이라 보너스를 지우지 않는다.
 *
 * 전제: 호출자는 같은 입력으로 `judgeClassChange`를 통과시킨 뒤 그 `newClass`로 부른다. 원본은 차감할 때
 * 하한을 검사하지 않지만, 여기서는 음수 경험치가 저장되지 않게 계산 전에 거부한다.
 *
 * @throws {RangeError} 경험치가 `CLASS_CHANGE_EXP_COST` 미만이면 던진다.
 */
export function applyClassChange(char: Character, newClass: number, now: number): Character {
  if (char.experience < CLASS_CHANGE_EXP_COST) {
    throw new RangeError(`직업전환에는 경험치가 ${CLASS_CHANGE_EXP_COST} 이상 필요하다`)
  }
  // command7.c:1163-1164 — 경험치 차감·직업 변경
  let next: Character = {
    ...char,
    experience: char.experience - CLASS_CHANGE_EXP_COST,
    class: newClass,
  }
  // command7.c:1165-1167 — 새 경험치의 레벨까지 강등
  const target = expToLevel(next.experience)
  while (next.level > target) next = downLevel(next, now)
  return {
    ...next,
    hpCurrent: clampVital(next.hpCurrent, resolveEffectiveHpMax(next, now)),
    mpCurrent: clampVital(next.mpCurrent, resolveEffectiveMpMax(next, now)),
  }
}
