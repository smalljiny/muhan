import type { RoomNode } from 'shared'
import { hasFlag } from './door.js'
import { RPTRAK } from './roomFlags.js'

/**
 * 검색·추적 순수 판정 — 원본 `search`(command5.c:549-641)·`track`(command4.c:881-930)의 확률·대기·직업 식과
 * 방 흔적 기록 규칙을 부수효과 없는 함수로 옮긴다. `c(x) = trunc((x+3)/4)`는 C 정수 나눗셈이다.
 *
 * 오라클:
 *   - 검색 확률(command5.c:563-573): `min(15 + 5*bonus[piety] + c(level)*2, 90)` → RANGER 100 →
 *     실명 `min(·, 20)` → `class >= CARETAKER` 100. 실명 검사가 CARETAKER 검사 앞이라 실명 운영진도 100이다.
 *   - 검색 대기(command5.c:585-589): RANGER 3초, 그 밖 7초(CARETAKER 이상 포함).
 *   - 추적 직업(command4.c:890-893): `class == RANGER || class >= INVINCIBLE`.
 *   - 추적 대기(command4.c:905-906): `5 - bonus[dex]`. 0 이하면 다음 시도에 대기가 없다.
 *   - 추적 확률(command4.c:912): `25 + (bonus[dex] + c(level))*5`, 상한 없음.
 *   - 흔적 기록(command2.c:495-496·command6.c:239-240·command7.c:102-103): 출발 방이 RPTRAK가 아니면
 *     `room.track`에 나간 출구 이름을 덮어쓴다.
 *
 * 보너스(`bonus[]`) 변환은 호출부가 한다. 여기서는 변환된 값을 받기만 한다.
 * 계층 규약: `world/`는 `combat/`을 import하지 않는다. 클래스 값은 아래 로컬 사본을 쓰고,
 * 테스트가 `combat/constants.ts` 값과 같음을 단언한다(stealth.ts `STEALTH_CLASS` 선례).
 * `recordTrack` 외의 함수는 입력을 바꾸지 않는다.
 */

/** 검색·추적 판정이 읽는 class 값(mtype.h:100-105). combat/constants.ts의 로컬 사본. */
export const SEARCH_TRACK_CLASS = {
  RANGER: 7,
  INVINCIBLE: 9,
  CARETAKER: 10,
} as const

/** 서버가 내는 추적 거부 원문. 대기 문구는 `pleaseWaitMessage`를 쓴다. */
export const SEARCH_TRACK_TEXT = {
  /** 직업 거부(command4.c:891). */
  notRanger: '포졸만 쓸수 있는 명령입니다.',
  /** 실명 거부(command4.c:909). */
  blindTrack: '당신은 눈이 멀어 있습니다. 도저히 추적을 할 수 없습니다.',
} as const

/** 검색 확률 상한(RANGER·CARETAKER 이상 제외, command5.c:564). */
const SEARCH_CHANCE_CAP = 90
/** 실명 시 검색 확률 상한(command5.c:571). */
const BLIND_SEARCH_CAP = 20
/** 클래스로 확정되는 검색 확률(command5.c:566·573). */
const SURE_SEARCH_CHANCE = 100
/** 검색 대기(초) — RANGER(command5.c:587). */
const RANGER_SEARCH_WAIT_SEC = 3
/** 검색 대기(초) — 그 밖(command5.c:589). */
const OTHER_SEARCH_WAIT_SEC = 7
/** 추적 대기 기준값(초, command4.c:906). */
const TRACK_WAIT_BASE_SEC = 5
/** 추적 확률 기준값(command4.c:912). */
const TRACK_CHANCE_BASE = 25

/** 원본 `(level+3)/4`(C 정수 나눗셈). */
function levelQuarter(level: number): number {
  return Math.trunc((level + 3) / 4)
}

/** 검색 확률 입력. `pietyBonus`는 `bonus[piety]` 변환이 끝난 값이다. */
export interface SearchChanceInput {
  readonly class: number
  readonly level: number
  readonly pietyBonus: number
  readonly blind: boolean
}

/** 검색 확률(command5.c:563-573). `mrand(1,100) <= chance`면 후보 하나를 찾는다. */
export function searchChance(input: SearchChanceInput): number {
  let chance = Math.min(
    15 + 5 * input.pietyBonus + levelQuarter(input.level) * 2,
    SEARCH_CHANCE_CAP,
  )
  if (input.class === SEARCH_TRACK_CLASS.RANGER) chance = SURE_SEARCH_CHANCE
  if (input.blind) chance = Math.min(chance, BLIND_SEARCH_CAP)
  if (input.class >= SEARCH_TRACK_CLASS.CARETAKER) chance = SURE_SEARCH_CHANCE
  return chance
}

/** 검색 대기 간격(초, command5.c:585-589). */
export function searchInterval(cls: number): number {
  return cls === SEARCH_TRACK_CLASS.RANGER ? RANGER_SEARCH_WAIT_SEC : OTHER_SEARCH_WAIT_SEC
}

/** 추적 직업 판정(command4.c:890). 거부 문구는 `SEARCH_TRACK_TEXT.notRanger`. */
export function canTrack(cls: number): boolean {
  return cls === SEARCH_TRACK_CLASS.RANGER || cls >= SEARCH_TRACK_CLASS.INVINCIBLE
}

/** 추적 대기 간격(초, command4.c:906). 음수·0이면 다음 틱에 대기가 없다. */
export function trackInterval(dexBonus: number): number {
  return TRACK_WAIT_BASE_SEC - dexBonus
}

/** 추적 확률 입력. `dexBonus`는 `bonus[dex]` 변환이 끝난 값이다. */
export interface TrackChanceInput {
  readonly level: number
  readonly dexBonus: number
}

/** 추적 확률(command4.c:912). 상한이 없어 100을 넘으면 늘 성공한다. */
export function trackChance(input: TrackChanceInput): number {
  return TRACK_CHANCE_BASE + (input.dexBonus + levelQuarter(input.level)) * 5
}

/**
 * 출발 방에 나간 출구 이름을 흔적으로 남긴다(command2.c:495-496). RPTRAK 방은 쓰지 않는다.
 *
 * carve-out: `RoomNode.track`은 라이브 가변 필드라 in-place로 쓴다(출구 `ltime` 선례).
 */
export function recordTrack(room: RoomNode, exitName: string): void {
  if (hasFlag(room.flags, RPTRAK)) return
  room.track = exitName
}
