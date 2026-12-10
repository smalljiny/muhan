import type { ServerEvent, UnveilCause } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { buildUnveiledEvent, type ReleaseInvisibility } from '../invisibilityRelease.js'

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
 * `withLead`로 붙인다(오라클은 해제 문구를 주문 결과·대상 없음 문구보다 먼저 출력한다). 방 점유자 몫과
 * `revealed`는 헬퍼가 보낸다.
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

export function castUnveil(
  deps: { readonly releaseInvisibility: ReleaseInvisibility },
  input: CastUnveilInput,
): CastUnveilResult {
  const { casterId, now, cause } = input
  const unveil = deps.releaseInvisibility(casterId, cause)
  const live = unveil.live ?? input.live
  const lead = unveil.unveiled
    ? [buildUnveiledEvent({ characterId: casterId, name: live.character.name }, cause)]
    : []
  if (live === input.live) return { live, flags: input.flags, state: input.state, lead }
  const flags = composeCharacterFlags(live.character, now)
  const carry = input.registered === undefined ? undefined : toCarry(input.registered)
  return { live, flags, state: assemblePlayerCombatState(live, flags, carry), lead }
}

/** 선두 이벤트를 응답 앞에 붙인다. 선두가 없으면 응답 모양(단일·배열)을 그대로 둔다. */
export function withLead(
  lead: readonly ServerEvent[],
  response: ServerEvent | readonly ServerEvent[],
): ServerEvent | readonly ServerEvent[] {
  if (lead.length === 0) return response
  // 배열은 `type`을 갖지 않는다 — `Array.isArray`는 readonly 배열을 좁히지 못해 `in`으로 가른다.
  return 'type' in response ? [...lead, response] : [...lead, ...response]
}
