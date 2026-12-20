import {
  selfBuffEffectOff,
  upDmgEffectOff,
  type Character,
  type SelfBuffSkill,
  type ServerEvent,
} from 'shared'

/**
 * 시간제 기술 만료의 순수 계산(class-self-buff-skills D9, §3.5) — 잠력격발(`upDmg`)과 자기 강화 기술
 * 다섯(`selfBuffs`)의 **정리 전 만료값**(`until != null && now > until`) 수집, 정리한 새 문서 생성, 효과별
 * 만료 이벤트 매핑을 맡는다. 부작용(재조립·등록·마킹·송신)은 `upDmgExpiry.ts`의 루틴이 한다.
 *
 * 순서는 원본 `update_ply`(player.c:360-418)의 만료 분기 순서다 — 활보법(PHASTE) → 기공집결(PPOWER) →
 * 잠력격발(PUPDMG) → 살기충전(PSLAYE) → 참선(PMEDIT) → 신원법(PPRAYD). shared `SELF_BUFF_EXPIRY_ORDER`는
 * 잠력격발을 뺀 다섯 기술 순서이고, 둘을 합친 순서는 만료 루틴(server) 소관이라 여기에 둔다.
 */

/** 만료 정리 대상 효과 키 — 잠력격발 또는 자기 강화 기술. */
export type TimedEffectKey = 'upDmg' | SelfBuffSkill

/** 만료 정리·통지 순서(원본 `update_ply`). 잠력격발을 뺀 순서는 `SELF_BUFF_EXPIRY_ORDER`와 같다(테스트로 고정). */
export const TIMED_EFFECT_EXPIRY_ORDER: readonly TimedEffectKey[] = [
  'haste',
  'power',
  'upDmg',
  'accurate',
  'meditate',
  'pray',
]

/** `until`/`readyAt` 한 쌍 — `upDmg`와 `selfBuffs` 엔트리의 공통 모양. */
type TimedEntry = { readonly until: number | null; readonly readyAt: number }

function entryOf(character: Character, key: TimedEffectKey): TimedEntry | null | undefined {
  return key === 'upDmg' ? character.upDmg : character.selfBuffs?.[key]
}

/** 정리 전 만료값인가 — 활성 판정의 부정이 아니라 "만료됐고 아직 정리되지 않음"이다(부재·`until: null`은 아님). */
function isPendingExpiry(entry: TimedEntry | null | undefined, now: number): entry is TimedEntry {
  return entry != null && entry.until !== null && now > entry.until
}

/** `now` 기준 정리 전 만료값인 효과를 `TIMED_EFFECT_EXPIRY_ORDER` 순서로 돌려준다. */
export function pendingTimedExpiries(character: Character, now: number): TimedEffectKey[] {
  return TIMED_EFFECT_EXPIRY_ORDER.filter((key) => isPendingExpiry(entryOf(character, key), now))
}

/**
 * 대상 효과만 `{ until: null, readyAt: 유지 }`로 끈 새 문서를 돌려준다. 대상이 아닌 필드(`upDmg`·`selfBuffs`
 * 포함)는 참조 그대로 두고, hp·mp는 건드리지 않는다(클램프 없음, 잠력격발 D6). 입력은 변이하지 않는다.
 * `keys`는 `pendingTimedExpiries`의 결과를 받는다 — 엔트리가 없는 키는 무시한다.
 */
export function clearTimedExpiries(
  character: Character,
  keys: readonly TimedEffectKey[],
): Character {
  let result: Character = character
  for (const key of keys) {
    if (key === 'upDmg') {
      const upDmg = result.upDmg
      if (upDmg == null) continue
      result = { ...result, upDmg: upDmgEffectOff(upDmg) }
      continue
    }
    const entry = result.selfBuffs?.[key]
    if (entry == null) continue
    result = { ...result, selfBuffs: { ...result.selfBuffs, [key]: selfBuffEffectOff(entry) } }
  }
  return result === character ? { ...character } : result
}

/** 효과 하나의 본인 만료 통지 — 잠력격발은 `combat:upDmgExpired`, 기술은 `skill:selfBuffExpired{skill}`. */
export function timedExpiryEvent(key: TimedEffectKey): ServerEvent {
  return key === 'upDmg'
    ? { type: 'combat:upDmgExpired' }
    : { type: 'skill:selfBuffExpired', skill: key }
}
