import type { Character, RoomNode, ServerEvent, SupportEffect } from 'shared'
import { applyVitals } from '../../combat/applyVitals.js'
import { CARETAKER } from '../../combat/constants.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { ItemDelivery } from '../../magic/castContext.js'
import { consumeDaily, fullHealDailyMax, type DailyCounter } from '../../magic/dailyLimit.js'
import type { SupportNotice, SupportSpell } from '../../magic/supportSpells.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorRefFor, broadcastToObservers } from '../observerBroadcast.js'
import { refreshCombatState } from '../refreshCombatState.js'
import {
  buildMagicReceivedEvent,
  buildSupportObservedEvent,
  type ResolvedSupportTarget,
} from './castEvents.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'

/**
 * supportSpellSteps — 지원 주문 실행기(`executeSupportSpell`)와 공간이동 실행기가 함께 쓰는 단계 함수와 입출력 타입.
 * 두 실행기가 서로 import하지 않게 여기에 둔다. 단계 번호와 순서 규칙은 `executeSupportSpell.ts` 머리말이 맡는다.
 */

/** 실행할 지원 주문 — 표 행과 표시 이름. */
interface SupportSpellRef {
  readonly spell: SupportSpell
  readonly spellName: string
}

/** CAST 경로 — 일일 판정을 통과한 차감 카운터(판정 대상이 아니면 undefined)를 3단계에서 문서에 쓴다. */
interface CastPathFields {
  readonly delivery: 'cast'
  readonly dailyNext: DailyCounter | undefined
}

/** 아이템 경로 — 일일 카운터는 거부 없이 실행기가 차감한다(`itemDailyNext`, magic5.c:283·330). */
interface ItemPathFields {
  readonly delivery: ItemDelivery
}

/** 실행기 입력 — delivery와 일일 카운터를 판별 유니온으로 묶는다. */
export type SupportExecutionInput = {
  readonly casterId: string
  /** 호출자가 명령당 1회 읽은 시전자 라이브 엔트리 — 대상 통지의 시전자 이름·해제 물약 상태 판정에 쓴다. */
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly now: number
  /** 재조회 실패 `error{internal}`에 반향할 명령 id. */
  readonly correlationId: string | undefined
  readonly spell: SupportSpellRef
  /** 게이트 판정에 쓴 조립 전투상태 — 실행기가 등록하고 실행이 in-place로 갱신한다. */
  readonly state: PlayerCombatState
  readonly target: ResolvedSupportTarget
} & (CastPathFields | ItemPathFields)

export interface SupportExecutionResult {
  /** 효과 성공(restored). spell_fail 실패·시전자 재조회 실패는 false다 — 호출자는 소비·대기시간 기록을 하지 않는다. */
  readonly succeeded: boolean
  readonly events: readonly ServerEvent[]
  /** 경로별 통지 키(T4.4) — 성공일 때 클라이언트 문구 선택에 쓴다. */
  readonly notice: SupportNotice
}

/** 실행기가 실제로 읽는 seam — 실행 코어·반영·재조립·마킹·대상·관찰자 송신. */
export type ExecuteSupportSpellDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'markCharacterDirty'
  | 'rng'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'resolveSightTraits'
  | 'resolveKnownRoom'
  | 'currentHour'
  | 'logger'
  | 'wallClockSec'
  | 'spellWorld'
>

/**
 * 2단계 — 시전자 HP·MP(+일일 카운터)를 대상 반영보다 먼저 문서에 써서 시전자 = 대상일 때 회복이 차감 위에 얹힌다.
 * 카운터는 마나와 같은 register 1회로 쓴다. 시전자 재조회에 실패하면 아무것도 쓰지 않고 false를 돌려준다.
 */
export function writeCasterVitals(
  deps: ExecuteSupportSpellDeps,
  input: SupportExecutionInput,
): boolean {
  const { casterId, state } = input
  const relive = deps.liveRegistry.get(casterId)
  if (relive === undefined) return false
  const vitals = applyVitals(relive.character, state)
  const dailyNext =
    input.delivery === 'cast'
      ? input.dailyNext
      : itemDailyNext(input.spell.spell, state.class, relive.character, deps.wallClockSec)
  deps.liveRegistry.register({ ...relive, character: withDailyNext(vitals, dailyNext) })
  return true
}

/**
 * 아이템 경로 일일 카운터 — 원본 `dec_daily`가 how와 무관하게 먼저 불리므로(magic5.c:283·330) 행에 `dailyLimit`가
 * 있고 class < CARETAKER(D6 관례)면 `consumeDaily`의 `next`를 `allowed`와 무관하게 돌려준다(카운터 0이면 그대로,
 * 거부 없음). 최대치는 리셋 시점의 레벨로 계산한다(#232 D3).
 */
function itemDailyNext(
  spell: SupportSpell,
  casterClass: number,
  character: Character,
  wallClockSec: () => number,
): DailyCounter | undefined {
  if (spell.dailyLimit === undefined || casterClass >= CARETAKER) return undefined
  return consumeDaily(
    character.dailyUses[spell.dailyLimit],
    fullHealDailyMax(character.level),
    wallClockSec(),
  ).next
}

/** 2단계 — 차감 카운터가 있으면 문서의 완치 카운터를 새 객체로 교체한다(입력 불변). */
function withDailyNext(character: Character, dailyNext: DailyCounter | undefined): Character {
  if (dailyNext === undefined) return character
  return { ...character, dailyUses: { ...character.dailyUses, fullHeal: dailyNext } }
}

/**
 * 4단계 — 시전자 라이브 재조회 → `refreshCombatState`(nextCastAt은 `toCarry`가 이어받는다) →
 * `markCharacterDirty` 1회. 재조회에 실패하면 아무것도 하지 않고 undefined를 돌려준다.
 */
export function finishCaster(
  deps: ExecuteSupportSpellDeps,
  casterId: string,
  now: number,
): LiveCharacter | undefined {
  const live = deps.liveRegistry.get(casterId)
  if (live === undefined) return undefined
  refreshCombatState(deps, live, now)
  deps.markCharacterDirty(casterId, live.character)
  return live
}

/** 5단계 입력 — 주문명·효과와 3단계에서 실제로 반영된 시전자 외 대상 id. */
interface SupportNoticeInput {
  readonly spellName: string
  readonly effect: SupportEffect
  readonly recipients: readonly string[]
}

/**
 * 5단계(restored·cast 통지) — 스펙 §3.1 수신자 표대로 보낸다. 어느 송신도 던지지 않는다.
 *   - `magic:received`(`notifyRecipients`): 3단계에서 반영된 시전자 외 대상마다 1건(타인 시전의 대상, 전회복의 시전자 외 전원).
 *     시전자가 그 대상에게 투명하면 actor는 `null`이다(D20, `actorRefFor`).
 *   - `magic:observed`: received를 받은 사람을 `alsoExclude`로 뺀 관찰자에게 — 자기 시전은 self, 타인 시전은
 *     player. 전회복은 보내지 않는다. 시전자나 player 대상(`subjectIds`)이 투명하게 보이는 관찰자는 뺀다(§3.9).
 * 시전자 이름 출처가 둘이다 — received는 입력 문서(`input.live`)의 이름, observed는 공용 관찰자 전송의
 * `resolveCharacterName` 계약(미해석이면 2a 생략)을 따른다.
 */
export function notifySupport(
  deps: ExecuteSupportSpellDeps,
  input: SupportExecutionInput,
  notice: SupportNoticeInput,
): void {
  const { casterId, room, target } = input
  const { spellName, recipients } = notice
  notifyRecipients(deps, input, notice)
  if (target.kind === 'room') return
  broadcastToObservers(deps, room, casterId, {
    observed: (name) =>
      buildSupportObservedEvent({ characterId: casterId, name }, spellName, target),
    killed: false,
    logFields: target.kind === 'player' ? { casterId, targetId: target.characterId } : { casterId },
    alsoExclude: recipients,
    // player 대상이 투명하면 그 대상을 못 보는 관찰자에게도 보내지 않는다(스펙 §3.9, D13).
    ...(target.kind === 'player' ? { subjectIds: [target.characterId] } : {}),
  })
}

/** 5단계의 대상 통지만 — 관찰자에게 알리지 않는 공간이동 저항은 이것만 부른다. 던지지 않는다. */
export function notifyRecipients(
  deps: ExecuteSupportSpellDeps,
  input: SupportExecutionInput,
  notice: SupportNoticeInput,
): void {
  const { casterId } = input
  const { spellName, recipients } = notice
  const logError = safeLogError(deps.logger)
  const casterRef = { characterId: casterId, name: input.live.character.name }
  for (const targetId of recipients) {
    // 수신자마다 시전자 참조를 계산한다 — 시전자가 그 대상에게 투명하면 actor: null("누군가", D20).
    isolateCall(
      logError,
      { targetId, casterId },
      '지원 주문 대상 통지 송신 실패 — 이 대상만 건너뛴다',
      () =>
        deps.sendToCharacter(
          targetId,
          buildMagicReceivedEvent(
            actorRefFor(deps.resolveActorFlags, casterRef, targetId),
            spellName,
            notice.effect,
          ),
        ),
    )
  }
}
