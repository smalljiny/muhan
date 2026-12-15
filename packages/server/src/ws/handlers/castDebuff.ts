import {
  spellByNo,
  type ClientCommand,
  type CreatureInstance,
  type RoomNode,
  type ServerEvent,
  type UnveilCause,
} from 'shared'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { toCombatant } from '../../combat/combatant.js'
import { registerEnemy } from '../../combat/enmity.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { toCaster, type Caster } from '../../magic/caster.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { applyDebuffToCreature, castDebuff, type DebuffCastResult } from '../../magic/castDebuff.js'
import type { DebuffCastRule } from '../../magic/debuffSpells.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { CastTargetSelector } from '../castGates.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { checkDebuffGates, resolveDebuffTarget } from '../debuffCastGates.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import { buildDebuffCastEvent, buildDebuffObservedEvent } from './castEvents.js'
import { castUnveil } from './castUnveil.js'
import { withLead } from '../invisibilityRelease.js'

/** 디버프 시전 경로 의존 — cast 핸들러 seam의 부분집합이다(계획 T5.5). 원장·사망 seam·벽시계는 쓰지 않는다. */
export type CastDebuffDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'resolveRoomCreature'
  | 'resolveRoomCreatureById'
  | 'resolveRoomPlayer'
  | 'resolveRoomPlayerById'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'rng'
  | 'markCharacterDirty'
  | 'sendToRoom'
  | 'releaseInvisibility'
  | 'logger'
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

const LIVE_MISSING = '캐릭터 라이브 상태를 찾을 수 없습니다'

/** 관찰자 통지 대상 결과 — 적용 전부와 이혼대법 반탄(D11). spell_fail·공포 면역은 시전자만 본다. */
function isObserved(rule: DebuffCastRule, result: DebuffCastResult): boolean {
  if (result.kind === 'applied') return true
  return result.kind === 'resisted' && rule.effect === 'charm'
}

/**
 * 디버프 주문(혼동·실명·공포·봉합구·이혼대법·백치술) 몬스터 대상 시전 경로 팩토리 — 스펙 §3.3 1~7단계.
 *
 * 1. 전투상태 순수 조립(등록 상태 carry) → `checkDebuffGates`(⑧, 주문별 순서) → 투명 해제(혼동·실명·공포·
 *    봉합구만, `rule.revealsInvisible` — #229 스펙 §3.8. 활성 해제면 응답 맨 앞에 `world:unveiled`) → 주문명 조회.
 * 2. `resolveDebuffTarget`(행의 `lookup` 순서). 1·2단계 거부는 레지스트리·MP·몬스터·대기시간을 건드리지 않고
 *    (예외: ⑧ 뒤 대상 거부 전에 이미 일어난 투명 해제)
 *    굴림도 하지 않는다 — `error{rule_rejected}`(id 반향). 대상 해석이 실행보다 앞선다(#228 D10 승계).
 * 3. `combatRegistry.register(state)` → `castDebuff` — 마나를 등록 객체에 write-through로 차감한다.
 * 4. applied면 `applyDebuffToCreature(creature, outcome, now)` → `rule.enmity`(혼동·실명·공포·봉합구)면
 *    `registerEnemy`(D10). 이혼대법·백치술은 적대로 등록하지 않는다.
 * 5. 관찰자 통지 — 적용 전부와 이혼대법 반탄에 `magic:debuffObserved`(D11). 처치가 없어 `killed: false`다.
 * 6. 반영 — 재조회 → `applyVitals`(MP) → (applied) 다시 읽은 등록 상태에 `nextCastAt = now +
 *    spellCooldownSeconds(class)` → `liveRegistry.register` → `refreshCombatState` → `markCharacterDirty` 1회.
 * 7. 반환 `[magic:cast(debuffed|failed), character:stats]`.
 *
 * ## 결과별 대기시간 (D9, magic1.c:104-112)
 * 오라클 `cast()`는 주문 함수가 1을 돌려줄 때만 LT_SPELL을 건다. spell_fail·면역·반탄은 0을 돌려주므로
 * 포트도 applied에만 `nextCastAt`을 쓴다. failed·resisted는 마나만 차감된다(백치술은 0).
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
    const { casterId, rule } = input

    // 1·2. 조립 → 게이트 ⑧ → (혼동·실명·공포·봉합구) 투명 해제 → 주문명 → 대상 해석.
    const resolved = resolveDebuff(deps, input)
    if (!resolved.ok) return withLead(resolved.lead, resolved.error)
    const { state, caster, spellName, creature, lead } = resolved

    // 3. 등록 → 실행(마나 write-through).
    deps.combatRegistry.register(state)
    const result = castDebuff(caster, rule, toCombatant(creature), {
      rng: deps.rng,
      delivery: 'cast',
    })

    // 4. 몬스터 반영·적대 등록(applied만).
    if (result.kind === 'applied') {
      applyDebuffToCreature(creature, result.outcome, input.now)
      if (rule.enmity) registerEnemy(creature, casterId)
    }

    // 5. 관찰자 통지 — 던지지 않는다.
    if (isObserved(rule, result)) notifyDebuff(deps, input, spellName, creature, result)

    // 6·7. 반영 → 응답(활성 투명을 풀었으면 맨 앞에 world:unveiled).
    const names = { spellName, targetName: creature.name }
    return withLead(lead, finishDebuffCaster(deps, input, state, result, names))
  }
}

/** 1·2단계 결과 — 거부(응답 이벤트) 또는 실행에 필요한 조립 상태·시전자 어댑터·주문명·대상 몬스터. */
type ResolvedDebuff =
  | {
      readonly ok: false
      readonly error: ServerEvent
      /** 거부 응답 선두 이벤트 — 투명 해제 뒤 거부면 `[world:unveiled]`. */
      readonly lead: readonly ServerEvent[]
    }
  | {
      readonly ok: true
      readonly state: PlayerCombatState
      /** `state`에 write-through 되는 어댑터 — 게이트와 실행이 같은 인스턴스를 쓴다. */
      readonly caster: Caster
      readonly spellName: string
      readonly creature: CreatureInstance
      /** 응답 선두 이벤트 — 활성 투명을 풀었으면 `[world:unveiled]`. */
      readonly lead: readonly ServerEvent[]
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
  const cause = unveilCauseOf(rule)
  const { state, flags, lead } =
    cause === undefined
      ? { state: assembled, flags: input.flags, lead: [] }
      : castUnveil(deps, { ...input, state: assembled, cause })
  const spellName = spellByNo(rule.spellNo)?.koreanName
  if (spellName === undefined) {
    return rejected(lead, 'internal', '주문 카탈로그 항목을 찾을 수 없습니다', command.id)
  }
  const target = resolveDebuffTarget(deps, room, casterId, flags, rule, input.selector)
  if (target.kind === 'rejected') return rejected(lead, 'rule_rejected', target.message, command.id)
  return { ok: true, state, caster: toCaster(state), spellName, creature: target.creature, lead }
}

/** 투명 해제 원인 — `revealsInvisible` 행(혼동·실명·공포·봉합구)만 effect가 곧 cause다. 그 밖은 풀지 않는다(D9). */
function unveilCauseOf(rule: DebuffCastRule): UnveilCause | undefined {
  if (!rule.revealsInvisible) return undefined
  switch (rule.effect) {
    case 'befuddle':
    case 'blind':
    case 'fear':
    case 'silence':
      return rule.effect
    case 'charm':
    case 'drainExp':
      return undefined
  }
}

function rejected(
  lead: readonly ServerEvent[],
  code: 'rule_rejected' | 'internal',
  message: string,
  correlationId: string | undefined,
): ResolvedDebuff {
  return { ok: false, error: makeErrorEvent(code, message, correlationId), lead }
}

/** 5단계 — 같은 방 관찰자에게 `magic:debuffObserved`를 보낸다(처치가 없어 `killed: false`). */
function notifyDebuff(
  deps: CastDebuffDeps,
  input: DebuffCastInput,
  spellName: string,
  creature: CreatureInstance,
  result: DebuffCastResult,
): void {
  const { casterId, room, rule } = input
  const resisted = result.kind === 'resisted'
  broadcastToObservers(deps, room, casterId, {
    observed: (name) =>
      buildDebuffObservedEvent(
        { characterId: casterId, name },
        spellName,
        rule,
        creature.name,
        resisted,
      ),
    killed: false,
    logFields: { casterId, targetInstanceId: creature.instanceId },
  })
}

/**
 * 6·7단계 — 라이브 재조회 → `applyVitals`(MP) → (applied) 다시 읽은 등록 상태에 `nextCastAt` →
 * `liveRegistry.register` → `refreshCombatState` → `markCharacterDirty` 1회 → `[magic:cast, character:stats]`.
 */
function finishDebuffCaster(
  deps: CastDebuffDeps,
  input: DebuffCastInput,
  state: PlayerCombatState,
  result: DebuffCastResult,
  names: { readonly spellName: string; readonly targetName: string },
): readonly ServerEvent[] | ServerEvent {
  const { command, casterId, now, rule } = input
  const relive = deps.liveRegistry.get(casterId)
  if (relive === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)
  const character = applyVitals(relive.character, state)
  if (result.kind === 'applied') {
    // 재조립 前에 등록 상태에 쓴다 — `toCarry`가 새 전투상태로 이어 나른다.
    const registeredState = deps.combatRegistry.get(casterId) ?? state
    registeredState.nextCastAt = now + spellCooldownSeconds(state.class)
  }
  const nextLive = { ...relive, character }
  deps.liveRegistry.register(nextLive)
  refreshCombatState(deps, nextLive, now)
  deps.markCharacterDirty(casterId, character)
  return [
    buildDebuffCastEvent(names.spellName, names.targetName, rule, result),
    characterStatsEvent(character, now),
  ]
}
