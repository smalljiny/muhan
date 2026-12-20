import { spellByNo, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { toCaster } from '../../magic/caster.js'
import {
  type CastGateResult,
  type CastTargetSelector,
  checkCasterGates,
  resolveCastTarget,
  SPELL_CATALOG_MISSING_MESSAGE,
} from '../castGates.js'
import { makeErrorEvent } from '../serverEvent.js'
import { withLead } from '../invisibilityRelease.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { checkSpellPlayerTarget } from '../spellPvpGate.js'
import { stampSpellCooldown } from '../stampSpellCooldown.js'
import { castUnveil, type CastUnveilResult } from './castUnveil.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import {
  executeOffensiveSpell,
  type OffensiveExecutionResult,
  type OffensiveTarget,
} from './executeOffensiveSpell.js'

/** 공격 주문 경로 입력 — cast 핸들러가 게이트 ①~⑥·은신 해제를 마친 뒤의 스냅샷. */
export interface OffensiveCastInput {
  readonly command: Extract<ClientCommand, { readonly type: 'progress:cast' }>
  readonly casterId: string
  readonly live: LiveCharacter
  readonly flags: string
  readonly room: RoomNode
  readonly now: number
  readonly registered: PlayerCombatState | undefined
  readonly selector: CastTargetSelector
}

type OffensiveSpell = Extract<CastGateResult, { kind: 'offensive' }>

/**
 * 공격 주문 CAST 경로 팩토리 — 게이트 ⑦·⑧·투명 해제·대상 해석을 맡고, 게이트 뒤 실행부는 공용 실행기
 * `executeOffensiveSpell`(delivery `'cast'`)에 넘긴다. 실행기가 `succeeded`(hit·self)를 돌려주면 이 래퍼가
 * 대기시간을 건다. 게이트 ①~⑥·은신 해제는 cast 핸들러가 끝냈고, 시각·플래그도 거기서 읽은 값을 입력으로 받는다.
 *
 * 단계: 조립 → 게이트 ⑦·⑧ → 투명 해제 → 대상 해석 → (사람 대상) PvP 게이트 → 실행기(등록 → 실행 → 통지 →
 * 반영 → 응답) → 대기시간.
 *
 * ## 사람 대상 (pvp-spell-debuff-opening §3.2, D2·D3·D11)
 * 대상이 다른 사람이면 투명 해제·대상 해석 뒤, 마나 차감·spell_fail 앞에서 `checkSpellPlayerTarget`(안전지대 →
 * 저레벨 보호 → 선악·패거리 → 매혹 거부, magic1.c:1048-1084)을 본다. 거부면 `[(world:unveiled), error]`이고
 * 마나·대기시간·피해자가 그대로다(원본 `return(0)`·`return;`, D3). 처치면 실행기가 `afterResponse`를 돌려준다 —
 * 대기시간을 건 뒤 응답 이벤트를 `sendToCharacter`로 먼저 push하고(각각 격리) `afterResponse`(PvP 사망 통지)를
 * 부른 다음 `undefined`를 반환한다(반환 이벤트는 핸들러 종료 뒤 송신되기 때문이다).
 *
 * ## 투명 해제 (#229, 스펙 §3.8)
 * 오라클 `offensive_spell`은 마나·습득 게이트 뒤·대상 탐색 전에 PINVIS를 푼다(magic1.c:846-851). 포트도 ⑦·⑧
 * (`checkCasterGates`) 통과 직후·`resolveCastTarget` 전에 `castUnveil`(cause `'offensive'`)로 푼다 — ①~⑧ 거부는
 * 풀지 않고 대상 거부·성공은 푼다. 활성 투명이었으면 응답 첫 자리에 `world:unveiled`를 싣는다. 해제로 엔트리가
 * 바뀌면 같은 `now`로 flags를 다시 합성하고 같은 carry로 재조립해 전투상태에 PINVIS가 남지 않는다. 디버프
 * 4종은 `castDebuff.ts`가 같은 단계를 쓰고, 지원 경로는 풀지 않는다(D9).
 *
 * ## ①~⑥ 통과 뒤에만 조립하고, 게이트·대상을 통과한 뒤에만 등록한다
 * ①~⑥은 플래그·방·등록 상태의 `nextCastAt`(미등록 0)만으로 판정한다 — 조립(인벤토리 비례 비용)은 그 뒤다.
 * ⑦·⑧용 시전자는 `assemblePlayerCombatState`로 **순수 조립**한 상태에서 만든다(등록 상태가 있으면 hp·mp·
 * 대기시간을 carry로 이어받는다). 거부 갈래는 전투 레지스트리·몬스터를 건드리지 않고 시전 결과(HP·MP·영역·
 * 대기시간)를 문서에 쓰지 않는다(G2). 예외는 cast 핸들러의 은신 해제다 — ⑥ 이후 거부(⑦·⑧·대상 거부 포함)는 그 해제가
 * 이미 라이브 엔트리 교체·마킹·`revealed` 방송을 마친 뒤다.
 *
 * ## 반영 순서 (스펙 §3.3)
 * 실행기가 재조회 → `applyVitals`(HP·MP) → (hit) `applyRealmGrowth` → `liveRegistry.register` →
 * `refreshCombatState` → `markCharacterDirty` 1회를 끝낸 뒤, (hit·self) 이 래퍼가 등록 상태에 `nextCastAt = now +
 * spellCooldownSeconds(class)`를 쓴다. `failed`·`mage-only`·재조회 실패는 대기시간을 걸지 않는다(D6).
 *
 * 반환:
 *   - 성공 → `[magic:cast, character:stats]`, 처치면 `world:room`을 세 번째로 덧붙인다. correlationId 없음.
 *     활성 투명을 풀었으면 성공·대상 거부 응답 맨 앞에 `world:unveiled`가 붙는다(#229).
 *   - 관찰자(시전자 제외)는 `hit`·`self`에서만 `magic:observed`(처치면 뒤이어 `world:room`)를 받는다.
 *   - 게이트·대상 거부 → `error{rule_rejected}`(id 반향). 재조회 실패 → `error{internal}`.
 *   - 재조회 실패 갈래는 실행 결과(MP 소비·피해·처치)가 이미 반영된 부분 반영 상태로 internal을 돌려준다(attack 선례).
 */
export function createCastOffensive(
  deps: CastHandlerDeps,
): (
  input: OffensiveCastInput,
  spellGate: OffensiveSpell,
) => ServerEvent | readonly ServerEvent[] | undefined {
  return (input, spellGate) => {
    const { live, flags, registered, command, casterId, now, room } = input
    // 전투상태 순수 조립 — 진행 중 전투의 hp·mp·대기시간은 등록 상태에서 이어받는다. 등록은 게이트 뒤다.
    const assembled = assemblePlayerCombatState(
      live,
      flags,
      registered === undefined ? undefined : toCarry(registered),
    )

    // 사전 게이트 ⑦·⑧(부작용 없음) — 조립된 시전자의 class·MP·습득을 본다.
    const gate = checkCasterGates(toCaster(assembled), spellGate.spellNo, spellGate.osp)
    if (!gate.ok) return makeErrorEvent('rule_rejected', gate.message, command.id)

    // 투명 해제(#229, magic1.c:846) — ⑦·⑧ 통과 직후·대상 해석 전. 이후 단계는 해제 뒤 flags·재조립 state를 쓰고,
    //    활성 해제였으면 응답(대상 거부 포함) 첫 자리에 `world:unveiled`가 붙는다.
    const unveil = castUnveil(deps, {
      casterId,
      live,
      flags,
      state: assembled,
      registered,
      now,
      cause: 'offensive',
    })
    const resolved = resolveOffensiveCast(deps, input, gate.spellNo, unveil.flags)
    if (!resolved.ok) return withLead(unveil.lead, resolved.error)
    // 사람 대상 PvP 게이트(D2) — 부작용 없음. 거부면 마나·대기시간을 건드리지 않는다.
    const refused = refusePlayerTarget(deps, input, unveil, resolved.target)
    if (refused !== undefined) return withLead(unveil.lead, refused)

    // 게이트 뒤 실행부(등록 → 실행 → 통지 → 반영 → 응답)는 공용 실행기가 맡는다.
    const result = executeOffensiveSpell(deps, {
      casterId,
      room,
      now,
      correlationId: command.id,
      spell: { spellNo: gate.spellNo, osp: gate.osp, spellName: resolved.spellName },
      delivery: 'cast',
      target: resolved.target,
      unveil: { kind: 'released', result: unveil },
    })
    // 대기시간(D6, 비영속) — 실행기가 반영을 마친 뒤의 등록 상태에 쓴다(규칙은 stampSpellCooldown JSDoc).
    if (result.succeeded) stampSpellCooldown(deps, casterId, unveil.state, now)
    return respond(deps, casterId, result)
  }
}

/**
 * 사람 대상 PvP 게이트 — 대상이 사람이 아니면 undefined. 거부면 응답할 error 이벤트(rule_rejected·internal, id 반향).
 * 시전자 flags·전투상태는 투명 해제 뒤 값이다(매혹 만료 시각은 등록 상태 carry에서 이어받는다).
 */
function refusePlayerTarget(
  deps: CastHandlerDeps,
  input: OffensiveCastInput,
  unveil: CastUnveilResult,
  target: OffensiveTarget,
): ServerEvent | undefined {
  if (target.kind !== 'player') return undefined
  const character = unveil.live.character
  const verdict = checkSpellPlayerTarget(deps, {
    casterFlags: unveil.flags,
    casterLevel: character.level,
    casterFamilyId: character.family?.id ?? 0,
    casterState: unveil.state,
    room: input.room,
    victimId: target.characterId,
    now: input.now,
  })
  if (verdict.ok) return undefined
  return makeErrorEvent(verdict.code, verdict.message, input.command.id)
}

/**
 * 실행 결과 응답 — 지연 사망(`afterResponse`)이 없으면 이벤트를 반환한다. 있으면 이벤트를 시전자에게 순서대로
 * push(각각 격리)한 뒤 `afterResponse`를 부르고 undefined를 반환한다(D11, #248 D18 — 송신 실패와 무관하게 사망
 * 처리를 실행한다).
 */
function respond(
  deps: CastHandlerDeps,
  casterId: string,
  result: OffensiveExecutionResult,
): readonly ServerEvent[] | undefined {
  const { events, afterResponse } = result
  if (afterResponse === undefined) return events
  const logError = safeLogError(deps.logger)
  for (const event of events) {
    isolateCall(logError, { casterId, step: 'caster-send' }, '주문 PvP 처치 시전자 송신 실패', () =>
      deps.sendToCharacter(casterId, event),
    )
  }
  afterResponse()
  return undefined
}

type OffensiveCastResolution =
  | { readonly ok: true; readonly spellName: string; readonly target: OffensiveTarget }
  | { readonly ok: false; readonly error: ServerEvent }

/**
 * 투명 해제 뒤 이름·대상 해석(부작용 없음) — 카탈로그 누락은 `error{internal}`, 대상 거부는 `error{rule_rejected}`.
 * 대상 이름은 몬스터 먼저, 다음 플레이어. id는 해당 종류만(자기 자신 제외·MUNKIL). `flags`는 해제 뒤 값이다.
 */
function resolveOffensiveCast(
  deps: CastHandlerDeps,
  input: OffensiveCastInput,
  spellNo: number,
  flags: string,
): OffensiveCastResolution {
  const { command, room, casterId, selector } = input
  const spellName = spellByNo(spellNo)?.koreanName
  if (spellName === undefined) {
    return {
      ok: false,
      error: makeErrorEvent('internal', SPELL_CATALOG_MISSING_MESSAGE, command.id),
    }
  }
  const target = resolveCastTarget(deps, room, casterId, flags, selector)
  if (target.kind === 'rejected') {
    return { ok: false, error: makeErrorEvent('rule_rejected', target.message, command.id) }
  }
  return { ok: true, spellName, target }
}
