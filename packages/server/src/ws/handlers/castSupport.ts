import {
  bonusOf,
  spellByNo,
  type Character,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
  type SupportEffect,
} from 'shared'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { CARETAKER } from '../../combat/constants.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { toCaster, type Caster } from '../../magic/caster.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { castSupport } from '../../magic/castSupport.js'
import { consumeDaily, fullHealDailyMax, type DailyCounter } from '../../magic/dailyLimit.js'
import type { SupportSpell } from '../../magic/supportSpells.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { applySupportEffect } from '../applySupportEffect.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import {
  checkSupportGates,
  resolveSupportTarget,
  supportMessage,
  type CastTargetSelector,
  type SupportTargetDeps,
} from '../castGates.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { CastHandlerDeps } from './cast.js'
import {
  buildMagicReceivedEvent,
  buildSupportCastEvent,
  buildSupportObservedEvent,
  type ResolvedSupportTarget,
} from './castEvents.js'

/** 지원 시전 경로 의존 — cast 핸들러 seam의 부분집합이다(스펙 §3.4 조립). 벽시계는 일일 판정 전용이다(#232 D8). */
export type CastSupportDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'resolveRoomPlayer'
  | 'resolveRoomPlayerById'
  | 'resolveCharacterName'
  | 'isOccupantHidden'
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

/** 효과를 받을 캐릭터 id — self는 시전자, player는 지목 대상, room은 방 안 라이브 플레이어 전원(시전자 포함). */
function targetIdsOf(target: ResolvedSupportTarget, casterId: string): readonly string[] {
  switch (target.kind) {
    case 'self':
      return [casterId]
    case 'player':
      return [target.characterId]
    case 'room':
      return target.characterIds
  }
}

const LIVE_MISSING = '캐릭터 라이브 상태를 찾을 수 없습니다'

/**
 * 대상 해석용 실효 HP(#234 D10) — 등록 전투상태가 있으면 그 `hpCurrent`, 없으면 라이브 문서 `hpCurrent`
 * (`applySupportEffect` 기준값과 같은 출처). 둘 다 없으면 0으로 본다(라이브 미등록은 `isLive`가 먼저 거른다).
 */
function effectiveHp(deps: CastSupportDeps, characterId: string): number {
  const registered = deps.combatRegistry.get(characterId)
  if (registered !== undefined) return registered.hpCurrent
  return deps.liveRegistry.get(characterId)?.character.hpCurrent ?? 0
}

/**
 * 지원 주문(회복·치유 8종) 시전 경로 팩토리 — 스펙 §3.4 1~6단계.
 *
 * 1. **게이트·대상·일일 판정**: 전투상태 순수 조립 → `checkSupportGates`(⑧, 주문별 순서) →
 *    `resolveSupportTarget`(HP 0 대상 제외 — #234 D9, 실효 HP는 `effectiveHp`) → (행에 `dailyLimit`가 있고
 *    class < CARETAKER면) `consumeDaily`(#232).
 *    ⑦ class 0 거부는 공격 경로 전용이라 거치지 않는다(D17). 거부 갈래는 레지스트리·문서를 건드리지 않고
 *    `error{rule_rejected}`(id 반향)를 돌려준다(D10 — 대상 해석을 spell_fail보다 먼저 한다). 일일 판정은
 *    오라클(magic5.c:283 자기·:330 타인)과 같이 대상 해석 뒤·마나 차감 전이다 — 포트는 자기·타인 모두 대상
 *    해석을 게이트 뒤에 하므로 이 한 지점이 두 분기와 같은 관찰 결과를 낸다(#232 D5). CARETAKER↑는 판정도
 *    차감도 하지 않는다(D6). 날짜는 단조 틱 `now`가 아닌 벽시계 `wallClockSec`로 본다(D8).
 * 2. **등록·실행**: `combatRegistry.register(state)` → `castSupport`(마나 차감 → spell_fail → 효과 굴림).
 *    전회복도 한 번만 굴려 같은 효과를 방 전원에 쓴다(오라클 동일). 실행 컨텍스트는 `{ rng, room }`뿐이다(P6).
 * 3. **시전자 마나·일일 카운터 반영**: `liveRegistry` 재조회 → `applyVitals(character, state)`에 1단계가 통과시킨
 *    차감 카운터(있으면)를 얹어 → `register` 1회. 영속은 5단계 `markCharacterDirty` 1회가 맡는다.
 * 4. **대상 반영**(restored): 대상마다 `applySupportEffect`. 시전자 본인이 대상이어도 같은 함수를 쓴다.
 * 5. **대기시간·응답**: restored면 **다시 읽은** 등록 상태에 `nextCastAt = now + spellCooldownSeconds(class)`
 *    (4단계의 `refreshCombatState`가 등록 객체를 교체했을 수 있다) → 시전자 재조회 → `refreshCombatState` →
 *    `markCharacterDirty` 1회 → `[magic:cast, character:stats]`. failed는 MP만 줄고 대기시간을 걸지 않는다(D11).
 * 6. **송신**(restored, 응답 생성 직전): `notifySupport` — 대상 `magic:received`·관찰자 `magic:observed`.
 *    대상의 `character:stats`(4단계)가 `magic:received`보다 먼저 나간다(§3.4 단계 순서).
 *
 * ## 시전자 = 대상
 * 3단계가 4단계보다 먼저라 서로 덮어쓰지 않는다. 3단계가 마나 차감을 문서에 쓴 뒤, 4단계의
 * `applySupportEffect`가 그 문서(재조회)와 등록 상태(차감된 MP)를 기준으로 회복을 더한다. 등록 상태가 없으면
 * `applySupportEffect`의 기준은 3단계가 쓴 문서다. 시전자 대상의 마킹·stats는 `applySupportEffect`가 건너뛰고
 * 5단계가 1회씩 맡는다. 응답 stats는 5단계에서 다시 읽은 문서로 지어 회복·차감이 함께 실린다.
 *
 * ## 격리
 * 대상 `character:stats` 송신은 `applySupportEffect`가 `isolateCall`로 감싼다(P5). 송신기가 던져도 남은 대상
 * 반영·시전자 마킹·대기시간·응답이 이어진다. 6단계의 `magic:received`는 수신자마다 `isolateCall`로,
 * `magic:observed`는 하위 단계별로 격리하는 `broadcastToObservers`로 보내 어느 송신도 던지지 않는다.
 */
export function createCastSupport(
  deps: CastSupportDeps,
): (input: SupportCastInput) => ServerEvent | readonly ServerEvent[] {
  const targetDeps: SupportTargetDeps = {
    resolveRoomPlayer: deps.resolveRoomPlayer,
    resolveRoomPlayerById: deps.resolveRoomPlayerById,
    resolveCharacterName: deps.resolveCharacterName,
    isLive: (characterId: string): boolean => deps.liveRegistry.get(characterId) !== undefined,
    hasPositiveHp: (characterId: string): boolean => effectiveHp(deps, characterId) > 0,
  }

  return (input) => {
    const { command, casterId, room, now, spell } = input

    // 1. 게이트 ⑧·대상 해석(부작용 없음).
    const resolved = resolveSupport(targetDeps, deps.wallClockSec, input)
    if (!resolved.ok) return resolved.error
    const { state, caster, spellName, target, dailyNext } = resolved

    // 2. 등록·실행 — castSupport가 등록 객체의 mpCurrent를 write-through로 차감한다.
    deps.combatRegistry.register(state)
    const result = castSupport(
      caster,
      bonusOf(state.piety),
      spell,
      { rng: deps.rng, room },
      target.kind === 'self',
    )

    // 3. 시전자 마나·일일 카운터 반영 — 대상 반영(4단계)보다 먼저 문서에 써서 시전자 = 대상일 때 회복이 차감
    //    위에 얹힌다. 카운터는 마나와 같은 register 1회로 쓴다.
    const relive = deps.liveRegistry.get(casterId)
    if (relive === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)
    const vitals = applyVitals(relive.character, state)
    deps.liveRegistry.register({ ...relive, character: withDailyNext(vitals, dailyNext) })

    // 4·5a. 대상 반영과 대기시간(restored만). 반영된 시전자 외 대상이 6단계 received 수신자다.
    const recipients =
      result.kind === 'restored' ? applyRestored(deps, input, state, result.effect, target) : []

    // 5b. 시전자 재조회 → 재조립 → 마킹 1회.
    const finalLive = finishCaster(deps, casterId, now)
    // 6. 대상·관찰자 송신 — 대상 반영은 이미 끝났으므로 시전자 재조회 결과와 무관하게 알린다.
    if (result.kind === 'restored') {
      notifySupport(deps, input, { spellName, effect: result.effect, target, recipients })
    }
    if (finalLive === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)
    return [
      buildSupportCastEvent(spellName, result, target),
      characterStatsEvent(finalLive.character, now),
    ]
  }
}

/** 1단계 결과 — 거부(응답 이벤트) 또는 실행에 필요한 조립 상태·시전자 어댑터·주문명·대상. */
type ResolvedSupport =
  | { readonly ok: false; readonly error: ServerEvent }
  | {
      readonly ok: true
      readonly state: PlayerCombatState
      /** `state`에 write-through 되는 어댑터 — 게이트와 실행이 같은 인스턴스를 쓴다. */
      readonly caster: Caster
      readonly spellName: string
      readonly target: ResolvedSupportTarget
      /** 일일 판정을 통과해 3단계에서 문서에 쓸 차감 카운터. 판정 대상이 아니면 undefined다. */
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
  // 판정과 실행에 같은 인스턴스를 써도 된다.
  const caster = toCaster(state)
  const gate = checkSupportGates(caster, spell)
  if (!gate.ok) return rejected('rule_rejected', gate.message, command.id)
  const spellName = spellByNo(input.spellNo)?.koreanName
  if (spellName === undefined) {
    return rejected('internal', '주문 카탈로그 항목을 찾을 수 없습니다', command.id)
  }
  const target = resolveSupportTarget(
    targetDeps,
    room,
    casterId,
    state.class,
    spell,
    input.selector,
  )
  if (target.kind === 'rejected') return rejected('rule_rejected', target.message, command.id)
  const daily = judgeDaily(spell, state.class, input.live.character, wallClockSec)
  if (!daily.ok) return rejected('rule_rejected', supportMessage(spell, 'daily'), command.id)
  return { ok: true, state, caster, spellName, target, dailyNext: daily.next }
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

/** 3단계 — 차감 카운터가 있으면 문서의 완치 카운터를 새 객체로 교체한다(입력 불변). */
function withDailyNext(character: Character, dailyNext: DailyCounter | undefined): Character {
  if (dailyNext === undefined) return character
  return { ...character, dailyUses: { ...character.dailyUses, fullHeal: dailyNext } }
}

function rejected(
  code: 'rule_rejected' | 'internal',
  message: string,
  correlationId: string | undefined,
): ResolvedSupport {
  return { ok: false, error: makeErrorEvent(code, message, correlationId) }
}

/**
 * 4·5a단계(restored) — 대상마다 `applySupportEffect`로 반영한 뒤, 등록 상태에 `nextCastAt`을 쓴다.
 * 시전자 본인이 대상이어도 같은 함수를 쓴다(마킹·stats는 `finishCaster`가 맡는다).
 * 실제로 반영된 대상 중 시전자를 뺀 id를 돌려준다(라이브 미등록으로 건너뛴 대상은 빠진다).
 */
function applyRestored(
  deps: CastSupportDeps,
  input: SupportCastInput,
  state: PlayerCombatState,
  effect: SupportEffect,
  target: ResolvedSupportTarget,
): readonly string[] {
  const { casterId, now } = input
  const recipients: string[] = []
  for (const targetId of targetIdsOf(target, casterId)) {
    const applied = applySupportEffect(deps, targetId, effect, now, casterId)
    if (applied && targetId !== casterId) recipients.push(targetId)
  }
  // 4단계 refresh가 등록 객체를 교체했을 수 있어 다시 읽는다.
  const current = deps.combatRegistry.get(casterId) ?? state
  current.nextCastAt = now + spellCooldownSeconds(state.class)
  return recipients
}

/**
 * 5b단계 — 시전자 라이브 재조회 → `refreshCombatState`(nextCastAt은 `toCarry`가 이어받는다) →
 * `markCharacterDirty` 1회. 재조회에 실패하면 아무것도 하지 않고 undefined를 돌려준다.
 */
function finishCaster(
  deps: CastSupportDeps,
  casterId: string,
  now: number,
): LiveCharacter | undefined {
  const live = deps.liveRegistry.get(casterId)
  if (live === undefined) return undefined
  refreshCombatState(deps, live, now)
  deps.markCharacterDirty(casterId, live.character)
  return live
}

/** 6단계 입력 — 주문명·효과·해석된 대상과 4단계에서 실제로 반영된 시전자 외 대상 id. */
interface SupportNotice {
  readonly spellName: string
  readonly effect: SupportEffect
  readonly target: ResolvedSupportTarget
  readonly recipients: readonly string[]
}

/**
 * 6단계(restored) — 스펙 §3.1 수신자 표대로 보낸다. 어느 송신도 던지지 않는다.
 *   - `magic:received`: 4단계에서 반영된 시전자 외 대상마다 1건(타인 시전의 대상, 전회복의 시전자 외 전원).
 *   - `magic:observed`: received를 받은 사람을 `alsoExclude`로 뺀 관찰자에게 — 자기 시전은 self, 타인 시전은
 *     player. 전회복은 보내지 않는다.
 * 시전자 이름 출처가 둘이다 — received는 입력 문서(`input.live`)의 이름, observed는 공용 관찰자 전송의
 * `resolveCharacterName` 계약(미해석이면 2a 생략)을 따른다.
 */
function notifySupport(
  deps: CastSupportDeps,
  input: SupportCastInput,
  notice: SupportNotice,
): void {
  const { casterId, room } = input
  const { spellName, target, recipients } = notice
  const logError = safeLogError(deps.logger)
  const received = buildMagicReceivedEvent(
    { characterId: casterId, name: input.live.character.name },
    spellName,
    notice.effect,
  )
  for (const targetId of recipients) {
    isolateCall(
      logError,
      { targetId, casterId },
      '지원 주문 대상 통지 송신 실패 — 이 대상만 건너뛴다',
      () => deps.sendToCharacter(targetId, received),
    )
  }
  if (target.kind === 'room') return
  broadcastToObservers(deps, room, casterId, {
    observed: (name) =>
      buildSupportObservedEvent({ characterId: casterId, name }, spellName, target),
    killed: false,
    logFields: target.kind === 'player' ? { casterId, targetId: target.characterId } : { casterId },
    alsoExclude: recipients,
  })
}
