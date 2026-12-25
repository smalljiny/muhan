import { spellByNo, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { debuffUnveilCauseOf, type DebuffCastRule } from '../../magic/debuffSpells.js'
import { toCaster } from '../../magic/caster.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { SPELL_CATALOG_MISSING_MESSAGE, type CastTargetSelector } from '../castGates.js'
import { checkDebuffGates, resolveDebuffTarget } from '../debuffCastGates.js'
import { withLead } from '../invisibilityRelease.js'
import { makeErrorEvent } from '../serverEvent.js'
import { stampSpellCooldown } from '../stampSpellCooldown.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import { resolveUnveilStep, type CastUnveilResult } from './castUnveil.js'
import {
  executeDebuffSpell,
  type ExecuteDebuffSpellDeps,
  type ResolvedDebuffTarget,
} from './executeDebuffSpell.js'

/** 디버프 시전 경로 의존 — 실행기 seam에 대상 해석용 방 리졸버를 더한다(원장·사망 seam·벽시계는 쓰지 않는다). */
export type CastDebuffDeps = ExecuteDebuffSpellDeps &
  Pick<
    CastHandlerDeps,
    | 'resolveRoomCreature'
    | 'resolveRoomCreatureById'
    | 'resolveRoomPlayer'
    | 'resolveRoomPlayerById'
  >

/**
 * 디버프 시전 경로 입력 — `cast.ts`가 게이트 ①~⑥(`kind: 'debuff'`)을 통과시킨 뒤 넘긴다. 시각·플래그·방·
 * 등록 상태는 cast 핸들러가 명령당 1회 읽은 값을 그대로 쓴다(`SupportCastInput` 선례, `spell` 대신 `rule`).
 */
export interface DebuffCastInput {
  readonly command: Extract<ClientCommand, { readonly type: 'progress:cast' }>
  readonly casterId: string
  readonly live: LiveCharacter
  /** 시전자 P-flag 합성 스냅샷(은신 해제 뒤 값). 몬스터 리졸버 가시성 게이트에 쓴다. */
  readonly flags: string
  readonly room: RoomNode
  /** cast 핸들러가 1회 읽은 절대 틱(`deps.now()`, 월드 틱과 같은 `bundle.now`). */
  readonly now: number
  /** 게이트 ⑤에 쓴 등록 전투상태(미등록이면 undefined). 조립 carry로 이어받는다. */
  readonly registered: PlayerCombatState | undefined
  readonly rule: DebuffCastRule
  /** cast 핸들러가 와이어 대상 필드에서 1회 접은 지목(`castTargetSelectorOf`). */
  readonly selector: CastTargetSelector
}

/**
 * 디버프 주문(혼동·실명·공포·봉합구·이혼대법·백치술) 시전 경로 팩토리(몬스터·사람 대상) — 스펙 §3.3 1~7단계.
 *
 * 1. 전투상태 순수 조립(등록 상태 carry) → `checkDebuffGates`(⑧, 주문별 순서) → 투명 해제(혼동·실명·공포·
 *    봉합구만, `rule.revealsInvisible` — #229 스펙 §3.8. 활성 해제면 응답 맨 앞에 `world:unveiled`) → 주문명 조회.
 * 2. `resolveDebuffTarget`(행의 `lookup` 순서). 다른 사람 대상의 안전지대(RNOKIL) 거부도 여기서 한다.
 *    1·2단계 거부는 레지스트리·MP·몬스터·대기시간을 건드리지 않고
 *    (예외: ⑧ 뒤 대상 거부 전에 이미 일어난 투명 해제)
 *    굴림도 하지 않는다 — `error{rule_rejected}`(id 반향). 대상 해석이 실행보다 앞선다(#228 D10 승계).
 * 3~7. **게이트 뒤 실행부**: `executeDebuffSpell`(delivery `'cast'`, 해제 결과 `released`)이 등록 → `castDebuff`
 *    (마나 write-through) → (applied) 몬스터 반영·적대 등록(D10) → 관찰자 통지(D11) → 시전자 되쓰기 → 응답
 *    `[...해제 선두, magic:cast(debuffed|failed), character:stats]`을 맡는다. 단계별 규칙은 `executeDebuffSpell.ts`
 *    헤더에 있다.
 * 8. **대기시간**: 실행기가 `succeeded`(applied)를 돌려주면 이 래퍼가 `stampSpellCooldown`으로 **다시 읽은** 등록
 *    상태에 `nextCastAt = now + spellCooldownSeconds(class)`를 쓴다.
 *
 * ## 결과별 대기시간 (D9, magic1.c:104-112)
 * 오라클 `cast()`는 주문 함수가 1을 돌려줄 때만 LT_SPELL을 건다. spell_fail·면역·반탄은 0을 돌려주므로
 * 포트도 applied에만 `nextCastAt`을 쓴다. failed·resisted는 마나만 차감된다(백치술은 0). 시전자 재조회 실패도
 * succeeded=false라 걸지 않는다.
 *
 * ## 공격 경로와 다른 점
 * - 영역 성장이 없다 — 디버프는 `offensive_spell`의 `addrealm`을 거치지 않는다.
 * - 처치가 없어 `world:room`을 덧붙이지 않는다. 원장·사망 seam·오프너 수집기를 쓰지 않는다.
 *
 * ## 시계
 * `now`는 cast 핸들러가 1회 읽은 `deps.now()`(연결 지점의 `bundle.now`)다. autonomic이 `befuddledUntil`·
 * `charmedUntil` 만료를 비교하는 월드 틱(`WorldClock` tickSec)과 같은 출처라 타이머가 같은 단위로 만료된다.
 */
export function createCastDebuff(
  deps: CastDebuffDeps,
): (input: DebuffCastInput) => ServerEvent | readonly ServerEvent[] {
  return (input) => {
    const { command, casterId, room, now, rule } = input

    // 1·2. 조립 → 게이트 ⑧ → (혼동·실명·공포·봉합구) 투명 해제 → 주문명 → 대상 해석.
    const resolved = resolveDebuff(deps, input)
    if (!resolved.ok) return withLead(resolved.lead, resolved.error)
    const { unveil, spellName, target } = resolved

    // 3~7. 게이트 뒤 실행부 — 등록·실행·몬스터 반영·적대·관찰자 통지·시전자 되쓰기·응답.
    const { succeeded, events } = executeDebuffSpell(deps, {
      casterId,
      room,
      now,
      correlationId: command.id,
      spell: { rule, spellName },
      target,
      delivery: 'cast',
      unveil: { kind: 'released', result: unveil },
    })

    // 8. 대기시간(D9, magic1.c:104-112) — applied일 때만, 반영을 마친 뒤의 등록 상태에 쓴다(규칙은
    // stampSpellCooldown JSDoc). failed·resisted·재조회 실패는 걸지 않는다.
    if (succeeded) stampSpellCooldown(deps, casterId, unveil.state, now)
    return events
  }
}

/** 1·2단계 결과 — 거부(응답 이벤트) 또는 실행에 필요한 조립 상태·시전자 어댑터·주문명·대상(몬스터 또는 사람). */
type ResolvedDebuff =
  | {
      readonly ok: false
      readonly error: ServerEvent
      /** 거부 응답 선두 이벤트 — 투명 해제 뒤 거부면 `[world:unveiled]`. */
      readonly lead: readonly ServerEvent[]
    }
  | {
      readonly ok: true
      /** 투명 해제 단계 결과 — 실행에 쓸 조립 상태와 응답 선두(활성 투명을 풀었으면 `[world:unveiled]`). */
      readonly unveil: CastUnveilResult
      readonly spellName: string
      readonly target: ResolvedDebuffTarget
    }

/**
 * 1·2단계 — 전투상태 순수 조립(등록 상태 carry) → `checkDebuffGates`(⑧) → (`rule.revealsInvisible`) 투명 해제
 * (`castUnveil`, #229 스펙 §3.8 — ⑧ 통과 직후·대상 해석 전) → 주문명 조회 → `resolveDebuffTarget`(부작용 없음).
 * 거부는 `error{rule_rejected}`(id 반향)다. 해제 뒤 거부도 투명은 풀린 채이고 응답 앞에 `world:unveiled`가 붙는다.
 */
function resolveDebuff(deps: CastDebuffDeps, input: DebuffCastInput): ResolvedDebuff {
  const { command, casterId, room, rule } = input
  const assembled = assemblePlayerCombatState(
    input.live,
    input.flags,
    input.registered === undefined ? undefined : toCarry(input.registered),
  )
  const gate = checkDebuffGates(toCaster(assembled), rule, room)
  if (!gate.ok) return rejected([], 'rule_rejected', gate.message, command.id)
  // ⑧ 통과 직후·대상 해석 전 — 풀지 않는 주문(이혼대법·백치술)은 조립 상태를 그대로 쓴다(D9).
  const unveil = resolveUnveilStep(
    deps,
    { kind: 'release-before-execute', input: { ...input, state: assembled } },
    debuffUnveilCauseOf(rule),
  )
  const { flags, lead } = unveil
  const spellName = spellByNo(rule.spellNo)?.koreanName
  if (spellName === undefined) {
    return rejected(lead, 'internal', SPELL_CATALOG_MISSING_MESSAGE, command.id)
  }
  const target = resolveDebuffTarget(deps, room, casterId, flags, rule, input.selector)
  if (target.kind === 'rejected') return rejected(lead, 'rule_rejected', target.message, command.id)
  return { ok: true, unveil, spellName, target }
}

function rejected(
  lead: readonly ServerEvent[],
  code: 'rule_rejected' | 'internal',
  message: string,
  correlationId: string | undefined,
): ResolvedDebuff {
  return { ok: false, error: makeErrorEvent(code, message, correlationId), lead }
}
