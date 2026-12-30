/**
 * progression/eligibility — 직업과 방만 보는 자격 규칙. 화면은 버튼을 보일지 정할 때 쓰고, 서버는 잠력격발의
 * 직업 판정에 쓴다.
 *
 * 서버의 `수련` 판정은 거부 사유와 순서가 있어 `train()`(server `progression/train.ts`)이 따로 한다. 두 규칙이
 * 같은지는 server `progression/trainEligibility.test.ts`가 고정한다.
 */

/** INVINCIBLE(무적) 직업 번호(mtype.h 기준). */
const INVINCIBLE = 9

/** CARETAKER(초인) 직업 번호(mtype.h 기준). */
const CARETAKER = 10

/**
 * 수련할 수 있는 자리면 참이다 — 초인은 수련할 수 없고, 무적 이상은 어느 수련장이든, 나머지는 자기 직업의
 * 수련장이어야 한다. 실명과 경험치, 돈은 보지 않는다.
 *
 * @param trainingClass 방 정보의 수련장 직업(1~8). 수련장이 아니면 `null`이다.
 */
export function canTrainHere(cls: number, trainingClass: number | null): boolean {
  if (trainingClass === null || cls === CARETAKER) return false
  return cls >= INVINCIBLE || cls === trainingClass
}

/** 잠력격발은 무적(9) 이상이면 사용할 수 있다 — `command9.c:211`. */
export function canUseUpDmg(cls: number): boolean {
  return cls >= INVINCIBLE
}
