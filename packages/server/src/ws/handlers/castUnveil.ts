import type { ServerEvent, UnveilCause } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { unveiledLead, type ReleaseInvisibility } from '../invisibilityRelease.js'

/**
 * 시전 경로 공용 투명 해제 단계(#229, 스펙 §3.8, PD9) — 공격 주문(`cast.ts`)과 디버프 4종(`castDebuff.ts`)이
 * 게이트 ⑧ 통과 직후·대상 해석 전에 같은 코드로 투명을 푼다(오라클 magic1.c:846, magic3.c:691,
 * magic8.c:209·321·459 — 게이트 뒤·대상 탐색 전).
 *
 * 두 경로는 ⑦·⑧ 판정을 위해 전투상태를 이미 **순수 조립**한 뒤라 그 flags에 PINVIS가 남아 있다. 해제로 라이브
 * 엔트리가 바뀌면 같은 `now`로 flags를 다시 합성하고, 같은 carry(게이트 ⑤에 쓴 등록 상태)로 전투상태를 다시
 * 조립한다. 바뀌지 않았으면 입력 flags·state를 그대로 돌려준다(합성·조립 1회 유지). 헬퍼가 undefined(미연결·
 * 미등록)를 돌려주면 입력 엔트리로 폴백한다.
 *
 * 활성 투명을 풀었으면 `lead`에 본인 몫 `world:unveiled`를 싣는다 — 호출자는 이후 응답(대상 거부 포함) 앞에
 * `withLead`(`invisibilityRelease.ts`, 근접 공격과 공용)로 붙인다(오라클은 해제 문구를 주문 결과·대상 없음 문구보다
 * 먼저 출력한다). 방 점유자 몫과 `revealed`는 헬퍼가 보낸다.
 */

export interface CastUnveilInput {
  readonly casterId: string
  /** 게이트를 통과한 시점의 라이브 엔트리(은신 해제 뒤). */
  readonly live: LiveCharacter
  /** `live`에서 1회 합성한 P-flag. */
  readonly flags: string
  /** ⑦·⑧ 판정에 쓴 순수 조립 전투상태. */
  readonly state: PlayerCombatState
  /** 게이트 ⑤에 쓴 등록 전투상태(미등록이면 undefined) — 재조립 carry. */
  readonly registered: PlayerCombatState | undefined
  readonly now: number
  readonly cause: UnveilCause
}

export interface CastUnveilResult {
  readonly live: LiveCharacter
  readonly flags: string
  readonly state: PlayerCombatState
  /** 응답 선두 이벤트 — 활성 해제면 `[world:unveiled]`, 아니면 빈 배열. */
  readonly lead: readonly ServerEvent[]
}

/**
 * 시전 실행기 공용 투명 해제 단계(공격·디버프 실행기). delivery와 짝지어 판별 유니온으로 쓴다.
 *   - `released`: CAST 경로 — 호출자가 ⑦·⑧ 뒤·대상 해석 전에 이미 푼 결과(또는 풀지 않는 주문의 조립 상태).
 *   - `release-before-execute`: 아이템 경로 — 실행기가 실행 직전에 푼다(원본 PINVIS 해제는 how와 무관).
 */
export type CastUnveilStep =
  | { readonly kind: 'released'; readonly result: CastUnveilResult }
  | { readonly kind: 'release-before-execute'; readonly input: Omit<CastUnveilInput, 'cause'> }

/**
 * 투명 해제 단계를 결과로 접는다. `released`면 그 결과를, `release-before-execute`면 `cause`가 있을 때만
 * `castUnveil`을 부른다. `cause`가 undefined(투명을 풀지 않는 주문 — 이혼대법·백치술, D9)면 해제 없이 입력
 * 조립 상태를 그대로 돌려준다(선두 이벤트 없음).
 */
export function resolveUnveilStep(
  deps: { readonly releaseInvisibility: ReleaseInvisibility },
  step: CastUnveilStep,
  cause: UnveilCause | undefined,
): CastUnveilResult {
  if (step.kind === 'released') return step.result
  if (cause === undefined) {
    const { live, flags, state } = step.input
    return { live, flags, state, lead: [] }
  }
  return castUnveil(deps, { ...step.input, cause })
}

export function castUnveil(
  deps: { readonly releaseInvisibility: ReleaseInvisibility },
  input: CastUnveilInput,
): CastUnveilResult {
  const { casterId, now, cause } = input
  const unveil = deps.releaseInvisibility(casterId, cause)
  const live = unveil.live ?? input.live
  const lead = unveiledLead(
    { characterId: casterId, name: live.character.name },
    cause,
    unveil.unveiled,
  )
  if (live === input.live) return { live, flags: input.flags, state: input.state, lead }
  const flags = composeCharacterFlags(live.character, now)
  const carry = input.registered === undefined ? undefined : toCarry(input.registered)
  return { live, flags, state: assemblePlayerCombatState(live, flags, carry), lead }
}
