import { SPELL_NO, type Character, type RoomNode, type ServerEvent, type UnveilCause } from 'shared'
import { applyVitals } from '../combat/applyVitals.js'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import { isBuffActive } from '../magic/spellDuration.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { PresenceBroadcaster } from './presenceBroadcaster.js'
import { refreshCombatState } from './refreshCombatState.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * ws/invisibilityRelease — 투명(은둔법, `buffs[SINVIS]` → PINVIS) 해제 공통 헬퍼(#229, 스펙 §3.8, PD9).
 *
 * 오라클은 공격 주문(magic1.c:846)·혼동(magic3.c:691)·실명(magic8.c:209)·공포(:321)·봉합구(:459)·근접 공격
 * (command5.c:131)에서 `F_CLR(ply_ptr, PINVIS)`를 하고 본인·방에 지점별 문구를 낸다. 이 헬퍼는 그 블록을
 * "SINVIS 키를 뺀 새 문서로 전투상태를 다시 조립하고, 그 hp·mp를 얹은 문서를 등록·마킹한 뒤, 활성 투명이었으면
 * 방에 `world:unveiled`를, 투명을 못 보던 관찰자에게 `revealed`를 보낸다"로 묶는다(`ws/stealthRelease.ts` 선례).
 * 세션 중 hp·mp의 진실은 전투상태다 — 등록 상태가 있으면 `applyVitals`로 얹는다(`applyBuffEffect.ts`·
 * `statusGrant.ts`와 같은 불변식).
 *
 * - 키가 없으면 아무것도 쓰지 않고 `{live: 기존 엔트리, unveiled: false}` — 연속 호출의 두 번째는 무동작이다.
 * - 만료 엔트리(`isBuffActive` 거짓)도 키를 지워 재조립·등록·마킹한다(활성 시점에 조립된 flags 스냅샷의
 *   PINVIS를 지운다). 오라클은 만료 시 PINVIS가 이미 꺼져 있어 해제
 *   문구가 없다 — `world:unveiled`를 보내지 않고 `unveiled: false`다. 다만 만료 뒤 다음 방 스냅샷 전까지
 *   목록에서 빠져 있던 관찰자에게 `revealed`(audience `'invisibleTo'`)를 보내 바로 돌려놓는다.
 * - 활성이면 `refreshCombatState`(전투상태 flags는 조립 시점 스냅샷이라 PINVIS가 남는다 —
 *   `combatTick.ts:247`) → 등록 → 마킹 → 본인 외 점유자 전원에게 `world:unveiled{actor, cause}` → `revealed`(`'invisibleTo'`).
 *   해제 문구는 `F_CLR` 뒤 방송이라 관찰자 모두가 이름을 본다. 본인 몫은 호출한 핸들러가 응답 첫 이벤트로
 *   싣는다(오라클은 해제 문구를 주문 결과보다 먼저 출력한다).
 * - `revealed` 수신자는 해제 뒤 주체에 PINVIS가 없으므로 관찰자 PDINVI만으로 고른다(스펙 리뷰 2회차 메모).
 * - 방송은 레지스트리 교체 **뒤**다 — 이어지는 방송이 라이브 레지스트리에서 flags를 합성할 때 PINVIS가 꺼져 있어야 한다.
 * - 방이 해석되지 않으면 해제·마킹은 하고 송신만 생략한다. 미등록이면 `{live: undefined, unveiled: false}`.
 *
 * ★ 반환 엔트리를 이후 단계에서 써야 한다 — 이전 `live`로 되쓰면 SINVIS가 되살아난다. `live`가 undefined면
 * 호출자가 가진 엔트리로 폴백한다(`release(id, cause).live ?? live`). 입력 엔트리는 바꾸지 않는다(불변 갱신).
 */

export interface InvisibilityReleaseDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  /** 해제(만료 정리 포함) 때 등록 전투상태를 다시 조립한다(flags 스냅샷의 PINVIS 제거, hp·mp 출처). */
  readonly combatRegistry: Pick<CombatRegistry, 'get' | 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
  /** 묶음 단일 시계 — 활성 판정·재조립 flags 합성에 쓴다. */
  readonly now: () => number
  /** by-character 방 리졸버 — 송신 대상 방. */
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly sendToRoom: SendToRoom
  readonly presence: Pick<PresenceBroadcaster, 'broadcastVisibility'>
}

/** 해제 결과 — 해제 뒤 라이브 엔트리(미등록이면 undefined)와 활성 투명을 풀었는지. */
export interface InvisibilityReleaseResult {
  readonly live: LiveCharacter | undefined
  /** 활성 투명을 풀었으면 true — 핸들러는 이때만 응답 첫 자리에 `world:unveiled`를 싣는다. */
  readonly unveiled: boolean
}

/**
 * 투명 해제 — `cause`는 해제 지점(공격 주문·디버프 4종·근접 공격)이며 `world:unveiled`에 그대로 실린다.
 *
 * ★ 반환 `live`를 이후 단계에서 써야 한다. undefined면 `release(id, cause).live ?? live`로 폴백한다.
 */
export type ReleaseInvisibility = (
  characterId: string,
  cause: UnveilCause,
) => InvisibilityReleaseResult

/** 미연결 조립용 — 라이브 엔트리를 조회하지 않는다(호출자는 `?? live`로 폴백한다). */
export const noReleaseInvisibility: ReleaseInvisibility = () => ({
  live: undefined,
  unveiled: false,
})

/** `world:unveiled` 이벤트 타입. */
export type UnveiledEvent = Extract<ServerEvent, { type: 'world:unveiled' }>

/** `world:unveiled`를 짓는다 — 방 송신과 핸들러 본인 응답이 같은 함수를 쓴다. correlationId는 싣지 않는다. */
export function buildUnveiledEvent(
  actor: { readonly characterId: string; readonly name: string },
  cause: UnveilCause,
): UnveiledEvent {
  return {
    type: 'world:unveiled',
    actor: { characterId: actor.characterId, name: actor.name },
    cause,
  }
}

/**
 * 본인 응답 선두 이벤트 — 활성 투명을 풀었으면 `[world:unveiled]`, 아니면 빈 배열이다. 핸들러(공격 주문·디버프
 * 4종·근접 공격)는 이후 응답(거부 포함) 앞에 `withLead`로 붙인다(오라클은 해제 문구를 결과보다 먼저 출력한다).
 */
export function unveiledLead(
  actor: { readonly characterId: string; readonly name: string },
  cause: UnveilCause,
  unveiled: boolean,
): readonly ServerEvent[] {
  return unveiled ? [buildUnveiledEvent(actor, cause)] : []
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

const SINVIS_KEY = String(SPELL_NO.SINVIS)

/** SINVIS 키를 뺀 새 문서 — 다른 버프는 그대로 둔다. */
function withoutInvisibility(character: Character): Character {
  const { [SINVIS_KEY]: _removed, ...rest } = (character.buffs ?? {}) as Record<
    string,
    { until: number }
  >
  return { ...character, buffs: rest }
}

export function createInvisibilityRelease(deps: InvisibilityReleaseDeps): ReleaseInvisibility {
  return (characterId, cause) => {
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return { live: undefined, unveiled: false }
    if (!Object.hasOwn(live.character.buffs ?? {}, SINVIS_KEY)) return { live, unveiled: false }

    const now = deps.now()
    const active = isBuffActive(live.character, SPELL_NO.SINVIS, now)
    const cleared: LiveCharacter = { ...live, character: withoutInvisibility(live.character) }
    // 만료 정리도 재조립한다 — 활성일 때 조립된 flags 스냅샷에 PINVIS가 남아 있을 수 있다.
    const state = refreshCombatState(deps, cleared, now)
    const released: LiveCharacter =
      state === undefined
        ? cleared
        : { ...cleared, character: applyVitals(cleared.character, state) }
    deps.liveRegistry.register(released)
    deps.markCharacterDirty(characterId, released.character)

    const room = deps.resolveRoom(characterId)
    if (room !== undefined) {
      if (active) {
        const event = buildUnveiledEvent({ characterId, name: released.character.name }, cause)
        deps.sendToRoom(room, event, new Set([characterId]))
      }
      deps.presence.broadcastVisibility(room, { characterId }, 'revealed', 'invisibleTo')
    }
    return { live: released, unveiled: active }
  }
}
