import type { ObjectInstance, ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import type { DiceSpec } from '../../combat/dice.js'
import type { ItemDelivery } from '../../magic/castContext.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { isolateCall, safeLogError } from '../isolate.js'
import type { ItemUseDeps } from '../itemUseDeps.js'
import type { CastUnveilStep } from './castUnveil.js'
import type { MagicCastEvent } from './castEvents.js'
import { executeBuffSpell } from './executeBuffSpell.js'
import { executeDebuffSpell } from './executeDebuffSpell.js'
import { executeOffensiveSpell } from './executeOffensiveSpell.js'
import { executeSupportSpell } from './executeSupportSpell.js'
import {
  failedItemCast,
  rollCommandSpellFail,
  type CastablePreparedItemSpell,
  type ItemSpellScene,
  type PreparedItemSpell,
} from './itemUseCommon.js'

/**
 * 아이템 사용 명령의 계열별 실행기 호출(16단계)과 읽어·zap의 15~17단계 뼈대(`castWithCommandSpellFail`) — `prepareItemSpell`이 해석한 계획을 delivery와 함께 4계열 실행기
 * (`executeOffensiveSpell`·`executeSupportSpell`·`executeBuffSpell`·`executeDebuffSpell`)에 넘기고, 본인 결과
 * `magic:cast`에 와이어 경로 필드를 싣는다(#205 OQ1).
 *
 * ## 와이어 경로 필드(Story 7 리뷰 이월 (c))
 * 본인 `magic:cast`에 `delivery`를 싣는다(mage-only는 필드가 없다 — 아이템 경로에서 닿지 않는다). `notice`는 실행기
 * 통지 키가 `cast`면 생략하고, 그 밖에는 그대로 싣는다. notice 필드는 restored(지원)·buffed(버프)·debuffed(디버프)
 * 결과에만 있다. 공격은 원본 문구가 how만으로 갈려 notice가 없다.
 *
 * ## 실행 시점 상태
 * 명령 핸들러가 은신을 푼 뒤(13단계) 부른다. 은신 해제가 라이브 엔트리를 바꿨을 수 있으므로 넘겨받은 엔트리로
 * flags를 다시 합성하고 같은 carry로 전투상태를 다시 조립한다. 투명 해제는 공격·디버프 실행기가 실행 직전에 한다
 * (`release-before-execute`, 원본은 how와 무관하게 푼다).
 */

/**
 * 실행 입력 — 8단계 판정 장면에서 대상 지목·flags를 빼고(실행 시점에 다시 합성한다) 상관 키·아이템 주사위를 더한다.
 * `live`는 은신 해제 뒤 라이브 엔트리다.
 */
export type ItemSpellExecution = Omit<ItemSpellScene, 'selector' | 'flags'> & {
  readonly correlationId: string | undefined
  /** 담긴 아이템의 주사위(ndice·sdice·pdice) — 막대 백치술 손실량(magic7.c:481-482). */
  readonly itemDice: DiceSpec
}

export interface ItemSpellResult {
  /** 효과 성공(원본 반환 n). false면 명령 핸들러는 소비하지 않는다. */
  readonly succeeded: boolean
  readonly events: readonly ServerEvent[]
  /**
   * 지연 사망(공격 주문 사람 대상 처치, pvp-spell-debuff-opening D11) — 있으면 최외곽(`castWithCommandSpellFail`)이
   * 결과·소비 이벤트를 먼저 push한 뒤 부른다.
   */
  readonly afterResponse?: () => void
}

/** 계열 실행기 공용 입력 — 실행 시점에 다시 합성한 flags로 조립한 전투상태와 은신 해제 입력. */
interface ItemSpellContext {
  readonly exec: ItemSpellExecution
  readonly common: Pick<ItemSpellExecution, 'casterId' | 'room' | 'now' | 'correlationId'>
  readonly state: PlayerCombatState
  /** 공격·디버프 실행기가 실행 직전에 투명을 풀 때 쓰는 입력(`release-before-execute`). */
  readonly unveil: ReleaseBeforeExecute
}

type ReleaseBeforeExecute = Extract<CastUnveilStep, { readonly kind: 'release-before-execute' }>

/** 계획(`none` 제외)을 계열 실행기로 실행한다. */
export function executeItemSpell(
  deps: ItemUseDeps,
  prepared: Exclude<PreparedItemSpell, { kind: 'none' }>,
  exec: ItemSpellExecution,
): ItemSpellResult {
  const ctx = itemSpellContext(exec)
  switch (prepared.kind) {
    case 'offensive':
      return executeOffensiveItem(deps, prepared, ctx)
    case 'support':
      return executeSupportItem(deps, prepared, ctx)
    case 'buff':
      return executeBuffItem(deps, prepared, ctx)
    case 'debuff':
      return executeDebuffItem(deps, prepared, ctx)
  }
}

/** 실행 시점 상태 — 넘겨받은 엔트리로 flags를 다시 합성하고 같은 carry로 전투상태를 다시 조립한다. */
function itemSpellContext(exec: ItemSpellExecution): ItemSpellContext {
  const { casterId, live, room, now, correlationId, registered } = exec
  const flags = composeCharacterFlags(live.character, now)
  const carry = registered === undefined ? undefined : toCarry(registered)
  const state = assemblePlayerCombatState(live, flags, carry)
  return {
    exec,
    common: { casterId, room, now, correlationId },
    state,
    unveil: {
      kind: 'release-before-execute',
      input: { casterId, live, flags, state, registered, now },
    },
  }
}

type PreparedOf<K extends CastablePreparedItemSpell['kind']> = Extract<
  CastablePreparedItemSpell,
  { readonly kind: K }
>

function executeOffensiveItem(
  deps: ItemUseDeps,
  prepared: PreparedOf<'offensive'>,
  ctx: ItemSpellContext,
): ItemSpellResult {
  const { spellNo, osp, spellName, target } = prepared
  const { delivery } = ctx.exec
  const result = executeOffensiveSpell(deps, {
    ...ctx.common,
    spell: { spellNo, osp, spellName },
    target,
    delivery,
    unveil: ctx.unveil,
  })
  // stampCast는 이벤트만 바꾼다 — 지연 사망은 실행기 결과 값을 그대로 싣는다.
  const events = stampCast(result.events, delivery)
  const { afterResponse } = result
  return afterResponse === undefined
    ? { succeeded: result.succeeded, events }
    : { succeeded: result.succeeded, events, afterResponse }
}

function executeSupportItem(
  deps: ItemUseDeps,
  prepared: PreparedOf<'support'>,
  ctx: ItemSpellContext,
): ItemSpellResult {
  const { spell, spellName, target } = prepared
  const { live, delivery } = ctx.exec
  const result = executeSupportSpell(deps, {
    ...ctx.common,
    live,
    spell: { spell, spellName },
    state: ctx.state,
    target,
    delivery,
  })
  return withItemNotice(result, delivery, 'restored')
}

function executeBuffItem(
  deps: ItemUseDeps,
  prepared: PreparedOf<'buff'>,
  ctx: ItemSpellContext,
): ItemSpellResult {
  const { rule, spellName, target } = prepared
  const { live, delivery } = ctx.exec
  const result = executeBuffSpell(deps, {
    ...ctx.common,
    live,
    spell: { rule, spellName },
    state: ctx.state,
    target,
    targetCharacter: prepared.targetCharacter ?? live.character,
    delivery,
  })
  return withItemNotice(result, delivery, 'buffed')
}

function executeDebuffItem(
  deps: ItemUseDeps,
  prepared: PreparedOf<'debuff'>,
  ctx: ItemSpellContext,
): ItemSpellResult {
  const { rule, spellName, creature } = prepared
  const { delivery, itemDice } = ctx.exec
  const result = executeDebuffSpell(deps, {
    ...ctx.common,
    spell: { rule, spellName },
    creature,
    delivery,
    unveil: ctx.unveil,
    itemDice,
  })
  return withItemNotice(result, delivery, 'debuffed')
}

/** 15~17단계 입력 — 은신 해제 뒤 실행 입력(아이템 주사위는 쓴 아이템에서 온다)과 그 아이템. */
export type CommandSpellFailCastInput = Omit<ItemSpellExecution, 'itemDice'> & {
  readonly object: ObjectInstance
}

/** 소비 규칙(명령 모듈 소유) — 15단계 실패와 17단계 성공 뒤 아이템을 줄이거나 없앤다. */
export type ItemConsumption = (
  deps: ItemUseDeps,
  characterId: string,
  object: ObjectInstance,
  correlationId: string | undefined,
) => readonly ServerEvent[]

/**
 * 15~17단계(읽어·zap 공용) — 명령 단계 spell_fail → 실행 → 성공이면 소비. 소비 규칙만 명령마다 다르다(읽어 파괴,
 * zap 충전 1).
 * - 15. 명령 단계 spell_fail 실패면 효과 없이 본인 `magic:cast{failed, delivery}`(원본 "당신의 주문이
 *   실패했습니다.") 뒤 소비한다(읽어 :456-460, zap :761-764).
 * - 16·17. 원본은 반환 n이 0이면 소비하지 않는다. 효과가 적용됐는데 되쓰기(라이브 재조회) 실패로 succeeded=false인
 *   갈래도 소비하지 않는다 — 부분 반영 상태와 error{internal}만 남긴다(attack 선례).
 * - 16·17 처치 갈래(공격 주문 사람 대상, pvp-spell-debuff-opening D11). 실행 결과에 `afterResponse`(PvP 사망 통지)가
 *   있으면 `[...결과 이벤트, ...소비 이벤트]`(succeeded=false면 소비 없음)를 `sendToCharacter`로 순서대로 push하고
 *   (각각 격리) `afterResponse`를 부른 뒤 `undefined`를 반환한다. 반환 이벤트는 핸들러 종료 뒤 송신되므로 그대로
 *   돌려주면 사망 통지가 시전자 결과보다 앞선다. 송신 실패와 무관하게 사망 처리를 실행한다(#248 D18).
 */
export function castWithCommandSpellFail(
  deps: ItemUseDeps,
  prepared: CastablePreparedItemSpell,
  input: CommandSpellFailCastInput,
  consume: ItemConsumption,
): readonly ServerEvent[] | undefined {
  const { casterId, object, correlationId } = input
  if (rollCommandSpellFail(prepared.caster, deps.rng)) {
    const failed = failedItemCast(prepared.spellName, input.delivery)
    return [failed, ...consume(deps, casterId, object, correlationId)]
  }
  const result = executeItemSpell(deps, prepared, { ...input, itemDice: object })
  const events = result.succeeded
    ? [...result.events, ...consume(deps, casterId, object, correlationId)]
    : result.events
  if (result.afterResponse === undefined) return events
  pushThenAfterResponse(deps, casterId, events, result.afterResponse)
  return undefined
}

/** 처치 응답 — 시전자에게 이벤트를 순서대로 push(각각 격리)한 뒤 지연 사망을 실행한다(D11, #248 D18). */
function pushThenAfterResponse(
  deps: ItemUseDeps,
  casterId: string,
  events: readonly ServerEvent[],
  afterResponse: () => void,
): void {
  const logError = safeLogError(deps.logger)
  for (const event of events) {
    isolateCall(
      logError,
      { casterId, step: 'caster-send' },
      '아이템 주문 PvP 처치 시전자 송신 실패',
      () => deps.sendToCharacter(casterId, event),
    )
  }
  afterResponse()
}

/** notice를 싣는 계열 결과 형태 — 지원 restored·버프 buffed·디버프 debuffed. */
type NoticedOutcome = 'restored' | 'buffed' | 'debuffed'
type NoticedCast<O extends NoticedOutcome> = Extract<MagicCastEvent, { readonly outcome: O }>
type WireNotice<O extends NoticedOutcome> = NonNullable<NoticedCast<O>['notice']>

/**
 * 계열 실행기 결과를 아이템 결과로 접는다 — 통지 키에서 `cast`를 빼고(`omitCast`), 응답 `magic:cast`마다 delivery를
 * 싣고(`stampCast`), 결과 형태가 `outcome`인 이벤트에만 notice를 더한다.
 */
function withItemNotice<O extends NoticedOutcome>(
  result: {
    readonly succeeded: boolean
    readonly events: readonly ServerEvent[]
    readonly notice: NoInfer<WireNotice<O>> | 'cast'
  },
  delivery: ItemDelivery,
  outcome: O,
): ItemSpellResult {
  const notice = omitCast(result.notice)
  const isNoticed = (event: MagicCastEvent): event is NoticedCast<O> => event.outcome === outcome
  return {
    succeeded: result.succeeded,
    events: stampCast(result.events, delivery, (event) =>
      notice !== undefined && isNoticed(event) ? { ...event, notice } : event,
    ),
  }
}

/** 통지 키에서 `cast`를 뺀다 — cast 문구는 와이어에서 notice 생략으로 나타낸다. */
function omitCast<N extends string>(notice: N): Exclude<N, 'cast'> | undefined {
  // 제네릭 N은 비교로 좁혀지지 않는다 — 'cast'를 걸러낸 값이라 단언이 참이다.
  return notice === 'cast' ? undefined : (notice as Exclude<N, 'cast'>)
}

/**
 * 응답의 `magic:cast`마다 `delivery`를 싣고(mage-only는 필드가 없다) 계열 결과에 notice를 더한다(`addNotice` — 계열
 * 분기가 자기 결과 형태(restored·buffed·debuffed)에만 싣는다). 다른 이벤트는 그대로다.
 */
function stampCast(
  events: readonly ServerEvent[],
  delivery: ItemDelivery,
  addNotice: (event: MagicCastEvent) => MagicCastEvent = (event) => event,
): readonly ServerEvent[] {
  return events.map((event) => {
    if (event.type !== 'magic:cast' || event.outcome === 'mage-only') return event
    return addNotice({ ...event, delivery })
  })
}
