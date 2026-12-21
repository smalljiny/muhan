/**
 * 건강(health)·정보(info) 판정 순수 함수와 실명 거부 원문(status-health-info-commands 스펙 §3.3).
 *
 * 원본 위치(legacy/muhan/src/command4.c):
 * - 실명 거부: :40-48
 * - 상태 표지(은신·중독·최면·벙어리·질병): :52-79
 * - 경험치 목표·향상치: :80-102(건강), :246-249·:282-285(정보)
 * - 성향 구간: :251-256
 * - 아는 주문 정렬: :336-352(qsort strcmp — EUC-KR 바이트 순)
 * - 현재 주문 효과 14개: :354-375
 *
 * 서버는 값만 정하고 문구는 클라이언트가 그린다(D2). 실명 원문은 병행 토픽이 같이 늘리는 공용 정보 문구 파일이 아니라
 * 여기에 둔다(D13). 최면은 합성 flags가 아니라 전투상태의 만료 시각으로 판정한다(D7).
 */
import { SPELL_CATALOG, isKnown, neededExpForDisplay } from 'shared'
import type { InfoResultEvent } from 'shared/protocol'

import { CARETAKER } from '../combat/constants.js'
import {
  F_ISSET,
  PBLESS,
  PBRWAT,
  PDINVI,
  PDISEA,
  PDMAGI,
  PFLYSP,
  PHIDDN,
  PINVIS,
  PKNOWA,
  PLEVIT,
  PLIGHT,
  PPOISN,
  PPROTE,
  PRCOLD,
  PRFIRE,
  PRMAGI,
  PSILNC,
  PSSHLD,
} from '../world/hexFlags.js'

type HealthResult = Extract<InfoResultEvent, { action: 'health' }>
type InfoSheetResult = Extract<InfoResultEvent, { action: 'info' }>
type ActiveEffect = InfoSheetResult['effects'][number]

/** 상태 표지 — 건강 결과의 `markers`와 같은 모양이다. */
export type StatusMarkers = HealthResult['markers']

/** 건강 경험치 줄 — 초인은 향상치(advance), 그 밖은 목표치(goal). */
export interface HealthExpGauge {
  readonly label: HealthResult['expLabel']
  readonly value: number
}

/** 건강 거부 원문. */
export const HEALTH_MESSAGES = Object.freeze({
  blind: '당신은 눈이 멀어 있습니다!', // command4.c:44
})

/** 초인 향상치의 기준 경험치(command4.c:96). */
const ADVANCE_BASE_EXP = 100_000_000

/** 원본 주문 목록이 훑는 주문번호 상한(command4.c:337 `i < 56`). */
const SPELL_SCAN_LIMIT = 56

/** 현재 주문 효과 비트 — command4.c:355-368 순서 그대로, 키는 `ActiveEffect` 열거와 같다. */
const EFFECT_BITS: readonly (readonly [number, ActiveEffect])[] = [
  [PBLESS, 'bless'],
  [PLIGHT, 'light'],
  [PPROTE, 'protect'],
  [PINVIS, 'invisible'],
  [PDINVI, 'detectInvisible'],
  [PDMAGI, 'detectMagic'],
  [PLEVIT, 'levitate'],
  [PRFIRE, 'resistFire'],
  [PFLYSP, 'fly'],
  [PRMAGI, 'resistMagic'],
  [PKNOWA, 'knowAlignment'],
  [PRCOLD, 'resistCold'],
  [PBRWAT, 'breatheWater'],
  [PSSHLD, 'earthShield'],
]

/**
 * 건강 경험치 줄 값(command4.c:80-102). 초인(`CARETAKER`)은 1억 초과분을 향상치로, 그 밖은 표시용
 * 목표(`neededExpForDisplay`, `<` 비교)까지 남은 값을 목표치로 싣는다. 둘 다 0 아래로 내려가지 않는다.
 */
export function healthExpGauge(cls: number, level: number, experience: number): HealthExpGauge {
  if (cls === CARETAKER) {
    return { label: 'advance', value: Math.max(0, experience - ADVANCE_BASE_EXP) }
  }
  return { label: 'goal', value: Math.max(0, neededExpForDisplay(level) - experience) }
}

/** 성향 구간(command4.c:251-256) — `< -100` 악, `< 101` 평범, 그 밖 선. */
export function alignmentBand(alignment: number): InfoSheetResult['alignmentBand'] {
  if (alignment < -100) return 'evil'
  if (alignment < 101) return 'neutral'
  return 'good'
}

/** 합성 flags에서 현재 주문 효과 14개를 원본 순서로 걸러 낸다. 효과가 아닌 비트는 보지 않는다. */
export function activeEffectsFromFlags(flags: string): ActiveEffect[] {
  return EFFECT_BITS.filter(([bit]) => F_ISSET(flags, bit)).map(([, key]) => key)
}

/**
 * 아는 주문 이름(주문번호 0-55)을 원본 `qsort(strcmp)`와 같은 EUC-KR 바이트 순으로 정렬한다.
 * 카탈로그 이름은 모두 KS X 1001 완성형 2350자 안의 음절이고 그 범위는 유니코드와 같은 가나다 순이라
 * 기본 정렬(UTF-16 코드 단위)이 EUC-KR 바이트 순과 같다(스펙 §3.3, iconv 정렬 리터럴 대조 테스트가 보증한다).
 */
export function knownSpellNames(spells: readonly number[]): string[] {
  return SPELL_CATALOG.filter((s) => s.spellNo < SPELL_SCAN_LIMIT && isKnown(spells, s.spellNo))
    .map((s) => s.koreanName)
    .sort()
}

/**
 * 상태 표지(command4.c:52-79). 최면은 전투상태 `charmedUntil`이 0이 아니고 `now` 이상일 때
 * 켜진다(`charmList.ts` `isPlayerCharmRefused`와 같은 만료 규칙, P4). 전투상태가 없으면 꺼진다.
 */
export function statusMarkers(
  flags: string,
  charmedUntil: number | undefined,
  now: number,
): StatusMarkers {
  return {
    hidden: F_ISSET(flags, PHIDDN),
    poisoned: F_ISSET(flags, PPOISN),
    charmed: charmedUntil !== undefined && charmedUntil !== 0 && charmedUntil >= now,
    silenced: F_ISSET(flags, PSILNC),
    diseased: F_ISSET(flags, PDISEA),
  }
}
