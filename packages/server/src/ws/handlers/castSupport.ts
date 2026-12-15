import {
  spellByNo,
  type Character,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { CARETAKER } from '../../combat/constants.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { toCaster } from '../../magic/caster.js'
import { consumeDaily, fullHealDailyMax, type DailyCounter } from '../../magic/dailyLimit.js'
import type { SupportSpell } from '../../magic/supportSpells.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import {
  checkSupportGates,
  resolveSupportTarget,
  supportMessage,
  type CastTargetSelector,
  type SupportTargetDeps,
} from '../castGates.js'
import { createPlayerTargetDeps } from '../playerTargetGates.js'
import { makeErrorEvent } from '../serverEvent.js'
import { stampSpellCooldown } from '../stampSpellCooldown.js'
import type { ResolvedSupportTarget } from './castEvents.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import { executeSupportSpell } from './executeSupportSpell.js'

/** 지원 시전 경로 의존 — cast 핸들러 seam의 부분집합이다(스펙 §3.4 조립). 벽시계는 일일 판정 전용이다(#232 D8). */
export type CastSupportDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'resolveRoomPlayer'
  | 'resolveRoomPlayerById'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'rng'
  | 'markCharacterDirty'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'logger'
  | 'wallClockSec'
>

/**
 * 지원 시전 경로 입력 — `cast.ts`가 게이트 ①~⑥(`kind: 'support'`)을 통과시킨 뒤 넘긴다. 시각·플래그·방·
 * 등록 상태는 cast 핸들러가 명령당 1회 읽은 값을 그대로 쓴다(재조회하지 않는다).
 */
export interface SupportCastInput {
  readonly command: Extract<ClientCommand, { readonly type: 'progress:cast' }>
  readonly casterId: string
  readonly live: LiveCharacter
  /** 시전자 P-flag 합성 스냅샷(게이트 ①~⑥에 쓴 값). */
  readonly flags: string
  readonly room: RoomNode
  readonly now: number
  /** 게이트 ⑤에 쓴 등록 전투상태(미등록이면 undefined). 조립 carry로 이어받는다. */
  readonly registered: PlayerCombatState | undefined
  readonly spellNo: number
  readonly spell: SupportSpell
  /** cast 핸들러가 와이어 대상 필드에서 1회 접은 지목(`castTargetSelectorOf`). */
  readonly selector: CastTargetSelector
}

/**
 * 지원 주문(회복·치유 8종) 시전 경로 팩토리 — 스펙 §3.4 1~6단계.
 *
 * 1. **게이트·대상·일일 판정**: 전투상태 순수 조립 → `checkSupportGates`(⑧, 주문별 순서) →
 *    `resolveSupportTarget`(HP 0 대상 제외 — #234 D9, 실효 HP는 `createPlayerTargetDeps`) → (행에 `dailyLimit`가 있고
 *    class < CARETAKER면) `consumeDaily`(#232).
 *    ⑦ class 0 거부는 공격 경로 전용이라 거치지 않는다(D17). 거부 갈래는 레지스트리·문서를 건드리지 않고
 *    `error{rule_rejected}`(id 반향)를 돌려준다(D10 — 대상 해석을 spell_fail보다 먼저 한다). 일일 판정은
 *    오라클(magic5.c:283 자기·:330 타인)과 같이 대상 해석 뒤·마나 차감 전이다 — 포트는 자기·타인 모두 대상
 *    해석을 게이트 뒤에 하므로 이 한 지점이 두 분기와 같은 관찰 결과를 낸다(#232 D5). CARETAKER↑는 판정도
 *    차감도 하지 않는다(D6). 날짜는 단조 틱 `now`가 아닌 벽시계 `wallClockSec`로 본다(D8).
 * 2~6. **게이트 뒤 실행부**: `executeSupportSpell`(delivery `'cast'`)이 등록·실행(마나 차감 → spell_fail → 효과
 *    굴림) → 시전자 마나·일일 카운터 반영(1단계가 통과시킨 `dailyNext`를 같은 register 1회에) → 대상 반영 →
 *    시전자 재조회·재조립·마킹 1회 → 대상·관찰자 송신 → `[magic:cast, character:stats]`를 맡는다.
 * 7. **대기시간**: 실행기가 `succeeded`(restored)를 돌려주면 이 래퍼가 `stampSpellCooldown`으로 **다시 읽은** 등록
 *    상태에 `nextCastAt = now + spellCooldownSeconds(class)`를 쓴다. failed는 MP만 줄고 대기시간을 걸지 않는다(D11).
 *    시전자 재조회 실패(`error{internal}`)도 succeeded=false라 대기시간을 걸지 않는다.
 *
 * 시전자 = 대상 순서·송신 격리 규칙은 `executeSupportSpell.ts` 헤더가 맡는다.
 */
export function createCastSupport(
  deps: CastSupportDeps,
): (input: SupportCastInput) => ServerEvent | readonly ServerEvent[] {
  const targetDeps: SupportTargetDeps = createPlayerTargetDeps(deps)

  return (input) => {
    const { command, casterId, room, now, spell } = input

    // 1. 게이트 ⑧·대상 해석(부작용 없음).
    const resolved = resolveSupport(targetDeps, deps.wallClockSec, input)
    if (!resolved.ok) return resolved.error
    const { state, spellName, target, dailyNext } = resolved

    // 2~6. 게이트 뒤 실행부 — 등록·실행·시전자 반영·대상 반영·통지·응답(일일 카운터는 3단계 register에 얹는다).
    const { succeeded, events } = executeSupportSpell(deps, {
      casterId,
      live: input.live,
      room,
      now,
      correlationId: command.id,
      spell: { spell, spellName },
      state,
      target,
      delivery: 'cast',
      dailyNext,
    })
    // 대기시간(D6·D11, 비영속) — restored일 때만, 반영을 마친 뒤의 등록 상태에 쓴다(규칙은 stampSpellCooldown JSDoc).
    if (succeeded) stampSpellCooldown(deps, casterId, state, now)
    return events
  }
}

/** 1단계 결과 — 거부(응답 이벤트) 또는 실행에 필요한 조립 상태·주문명·대상. */
type ResolvedSupport =
  | { readonly ok: false; readonly error: ServerEvent }
  | {
      readonly ok: true
      /** 게이트 판정에 쓴 조립 상태 — 실행기가 등록하고 write-through 어댑터(`toCaster`)로 실행한다. */
      readonly state: PlayerCombatState
      readonly spellName: string
      readonly target: ResolvedSupportTarget
      /** 일일 판정을 통과해 실행기가 시전자 반영 단계에서 문서에 쓸 차감 카운터. 판정 대상이 아니면 undefined다. */
      readonly dailyNext: DailyCounter | undefined
    }

/**
 * 1단계 — 전투상태 순수 조립 → `checkSupportGates`(⑧) → 주문명 조회 → `resolveSupportTarget` → 일일 판정
 * (부작용 없음). 진행 중 전투의 hp·mp·대기시간은 등록 상태에서 이어받는다. 거부는 `error{rule_rejected}`
 * (id 반향)다.
 */
function resolveSupport(
  targetDeps: SupportTargetDeps,
  wallClockSec: () => number,
  input: SupportCastInput,
): ResolvedSupport {
  const { command, casterId, room, spell } = input
  const state = assemblePlayerCombatState(
    input.live,
    input.flags,
    input.registered === undefined ? undefined : toCarry(input.registered),
  )
  // toCaster는 상태를 따로 갖지 않는 write-through 어댑터라(mpCurrent getter·setter가 state에 바인딩) 게이트
  // 판정용 인스턴스와 실행기가 만드는 인스턴스가 같은 상태를 읽고 쓴다.
  const gate = checkSupportGates(toCaster(state), spell)
  if (!gate.ok) return rejected('rule_rejected', gate.message, command.id)
  const spellName = spellByNo(input.spellNo)?.koreanName
  if (spellName === undefined) {
    return rejected('internal', '주문 카탈로그 항목을 찾을 수 없습니다', command.id)
  }
  const target = resolveSupportTarget(
    targetDeps,
    room,
    casterId,
    input.flags,
    state.class,
    spell,
    input.selector,
  )
  if (target.kind === 'rejected') return rejected('rule_rejected', target.message, command.id)
  const daily = judgeDaily(spell, state.class, input.live.character, wallClockSec)
  if (!daily.ok) return rejected('rule_rejected', supportMessage(spell, 'daily'), command.id)
  return { ok: true, state, spellName, target, dailyNext: daily.next }
}

/** 일일 판정 결과 — 통과(차감 카운터, 판정 대상 아니면 undefined) 또는 소진. */
type DailyJudgement =
  { readonly ok: true; readonly next: DailyCounter | undefined } | { readonly ok: false }

/**
 * 일일 횟수 판정(#232) — 행에 `dailyLimit`가 없거나 시전자가 CARETAKER↑면 판정하지 않는다(D6). 최대치는
 * 리셋 시점의 레벨로 계산하고(D3), 날짜는 벽시계로 본다(D8). 문서를 바꾸지 않는다 — 통과한 카운터는
 * 3단계가 쓴다. `max ≥ 10`이라 리셋 직후 거부는 없어 거부 갈래가 버리는 리셋 결과도 없다.
 */
function judgeDaily(
  spell: SupportSpell,
  casterClass: number,
  character: Character,
  wallClockSec: () => number,
): DailyJudgement {
  if (spell.dailyLimit === undefined || casterClass >= CARETAKER) {
    return { ok: true, next: undefined }
  }
  const result = consumeDaily(
    character.dailyUses[spell.dailyLimit],
    fullHealDailyMax(character.level),
    wallClockSec(),
  )
  return result.allowed ? { ok: true, next: result.next } : { ok: false }
}

function rejected(
  code: 'rule_rejected' | 'internal',
  message: string,
  correlationId: string | undefined,
): ResolvedSupport {
  return { ok: false, error: makeErrorEvent(code, message, correlationId) }
}
