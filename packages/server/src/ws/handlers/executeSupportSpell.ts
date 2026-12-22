import {
  bonusOf,
  type Character,
  type RoomNode,
  type ServerEvent,
  type SupportEffect,
} from 'shared'
import { applyVitals } from '../../combat/applyVitals.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { CARETAKER } from '../../combat/constants.js'
import { isPoisonActive } from '../../combat/statusEffects.js'
import { toCaster } from '../../magic/caster.js'
import type { ItemDelivery, SpellDelivery } from '../../magic/castContext.js'
import { castSupport } from '../../magic/castSupport.js'
import { consumeDaily, fullHealDailyMax, type DailyCounter } from '../../magic/dailyLimit.js'
import { itemNoticeCell } from '../../magic/itemNotice.js'
import {
  SUPPORT_SPELLS,
  supportNoticeAnnouncesToRoom,
  type SupportNotice,
  type SupportSpell,
} from '../../magic/supportSpells.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { applySupportEffect } from '../applySupportEffect.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorRefFor, broadcastToObservers } from '../observerBroadcast.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { liveMissingError } from '../writeBackCaster.js'
import {
  buildMagicReceivedEvent,
  buildSupportCastEvent,
  buildSupportObservedEvent,
  type ResolvedSupportTarget,
} from './castEvents.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'

/**
 * executeSupportSpell — 지원 주문(회복·치유 8종과 저주해소)의 "게이트 뒤 실행부"를 전달 경로(delivery)와 함께 실행한다.
 * CAST 경로(`castSupport.ts` 래퍼)와 아이템 사용 명령(마셔·읽어·zap·사용)이 함께 쓴다.
 *
 * 단계: 전투상태 등록 → `castSupport`(마나 차감[CAST만] → spell_fail → 효과 굴림) → 시전자 HP·MP(+일일 카운터)
 * 반영 → (restored) 대상마다 `applySupportEffect` → 시전자 재조회·재조립·마킹 1회 → (restored·cast 통지) 대상·관찰자
 * 송신 → 응답 `[magic:cast, character:stats]`.
 *
 * ## 입력 경계
 * 게이트(CAST ⑧ 또는 아이템 사전 게이트)·대상 해석은 호출자가 끝낸다.
 *
 * ## 일일 카운터(완치, magic5.c:283·330)
 * 원본 조건은 `!dec_daily(...) && how == CAST && class < CARETAKER`라 `dec_daily`(misc.c:495-519 — 날짜 리셋 뒤
 * cur > 0이면 1 감소)가 how와 무관하게 먼저 불리고, 거부만 CAST에 걸린다.
 *   - CAST: 거부가 있으므로 래퍼가 대상 해석 뒤에 판정하고, 통과한 차감 카운터를 `dailyNext`로 넘긴다.
 *   - 아이템: 거부가 없으므로 실행기가 시전자 반영 단계에서 `consumeDaily`를 부르고 `allowed`와 무관하게 `next`를
 *     쓴다(`itemDailyNext`, 벽시계는 `wallClockSec`). 명령 핸들러가 카운터를 계산·전달하지 않아도 되므로 빠뜨릴
 *     수 없고, 재조회한 최신 문서 기준으로 차감한다. CARETAKER↑ 미차감은 CAST의 D6 관례를 따른다(원본은 차감한다).
 * `dailyNext`는 delivery와 묶은 판별 유니온의 CAST 갈래에만 있다 — 아이템 경로에 넘기는 조합은 컴파일 오류다.
 *
 * ## 대기시간은 실행기 밖이다
 * 실행기는 어떤 경로에서도 `nextCastAt`을 건드리지 않는다. 규칙은 `ws/stampSpellCooldown.ts`에 한 번 적었다.
 *
 * ## 시전자 되쓰기를 `writeBackCaster`로 하지 않는 이유
 * 지원 주문은 시전자 HP·MP 반영(3단계)이 대상 반영(4단계)보다 먼저여야 하고 — 시전자 = 대상이면 회복이 차감 위에
 * 얹혀야 한다 — 재조립·마킹은 대상 반영 뒤 1회여야 한다(시전자 대상의 마킹은 `applySupportEffect`가 건너뛴다).
 * `writeBackCaster`는 반영·재조립·마킹을 한 번에 하므로 어느 지점에 둬도 이 순서를 지키지 못한다.
 *
 * ## 경로별 통지(T4.4)
 * `supportNoticeAnnouncesToRoom(notice)`(`cast`만)일 때 대상 `magic:received`·관찰자 `magic:observed`를 보낸다. `item`·`itemAfflicted`는 본인
 * 문구만 있고 방 통지가 없으며, `silent`(도력반 두루마리)는 아무 문구도 없다. 와이어에 notice를 싣는 일은 명령
 * Story가 맡는다 — 지금은 결과에만 싣고 이벤트 빌더 시그니처는 그대로 쓴다.
 */

export type { SupportNotice } from '../../magic/supportSpells.js'

/**
 * 행의 통지 규칙(`itemNotice`)으로 통지 키를 고른다(T4.4). CAST는 항상 `cast`다. 자기 대상은 `self`, 타인·방 대상은
 * `other` 칸을 읽고, `byPoison`(해독 물약)은 시전 전 중독 여부로 갈린다(magic2.c:223).
 */
function noticeOf(
  spell: SupportSpell,
  delivery: SpellDelivery,
  target: ResolvedSupportTarget['kind'],
  poisoned: boolean,
): SupportNotice {
  const cell = itemNoticeCell(spell.itemNotice, delivery, target === 'self')
  if (cell === 'byPoison') return poisoned ? 'itemAfflicted' : 'item'
  return cell
}

/**
 * 주문 × 경로 × 대상 통지 정책(T4.4) — `SUPPORT_SPELLS` 행의 `itemNotice`를 읽는다. `poisoned`는 해독 물약 자기
 * 대상에서 시전 전 중독이었는지다(다른 칸은 읽지 않는다).
 */
export function supportNoticeOf(
  spellNo: number,
  delivery: SpellDelivery,
  target: ResolvedSupportTarget['kind'],
  poisoned: boolean,
): SupportNotice {
  const spell = SUPPORT_SPELLS.get(spellNo)
  if (spell === undefined) throw new Error(`지원 주문 아님: ${spellNo}`)
  return noticeOf(spell, delivery, target, poisoned)
}

/** 실행할 지원 주문 — 표 행과 표시 이름. */
export interface SupportSpellRef {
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
  | 'currentHour'
  | 'logger'
  | 'wallClockSec'
  | 'spellWorld'
>

export function executeSupportSpell(
  deps: ExecuteSupportSpellDeps,
  input: SupportExecutionInput,
): SupportExecutionResult {
  const { casterId, now, state, target, delivery } = input
  const { spell, spellName } = input.spell
  const notice = noticeOf(spell, delivery, target.kind, isPoisonActive(input.live.character, now))
  const internalError = (): SupportExecutionResult => ({
    succeeded: false,
    events: [liveMissingError(input.correlationId)],
    notice,
  })

  // 1. 등록·실행 — castSupport가 등록 객체의 mpCurrent를 write-through로 차감한다(CAST만).
  deps.combatRegistry.register(state)
  const result = castSupport(
    toCaster(state),
    bonusOf(state.piety),
    spell,
    { rng: deps.rng, room: input.room, delivery },
    target.kind === 'self',
  )

  // 2. 시전자 HP·MP(+일일 카운터) 반영.
  if (!writeCasterVitals(deps, input)) return internalError()

  // 3. 대상 반영(restored만). 반영된 시전자 외 대상이 5단계 received 수신자다.
  const recipients = result.kind === 'restored' ? applyTargets(deps, input, result.effect) : []

  // 4. 시전자 재조회 → 재조립 → 마킹 1회.
  const finalLive = finishCaster(deps, casterId, now)
  // 5. 대상·관찰자 송신 — 대상 반영은 이미 끝났으므로 시전자 재조회 결과와 무관하게 알린다.
  if (result.kind === 'restored' && supportNoticeAnnouncesToRoom(notice)) {
    notifySupport(deps, input, { spellName, effect: result.effect, recipients })
  }
  if (finalLive === undefined) return internalError()
  return {
    succeeded: result.kind === 'restored',
    events: [
      buildSupportCastEvent(spellName, result, target),
      characterStatsEvent(finalLive.character, now),
    ],
    notice,
  }
}

/**
 * 2단계 — 시전자 HP·MP(+일일 카운터)를 대상 반영보다 먼저 문서에 써서 시전자 = 대상일 때 회복이 차감 위에 얹힌다.
 * 카운터는 마나와 같은 register 1회로 쓴다. 시전자 재조회에 실패하면 아무것도 쓰지 않고 false를 돌려준다.
 */
function writeCasterVitals(deps: ExecuteSupportSpellDeps, input: SupportExecutionInput): boolean {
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

/**
 * 3단계(restored) — 대상마다 `applySupportEffect`로 반영한다. 시전자 본인이 대상이어도 같은 함수를 쓴다(마킹·stats는
 * `finishCaster`가 맡는다). 실제로 반영된 대상 중 시전자를 뺀 id를 돌려준다(라이브 미등록으로 건너뛴 대상은 빠진다).
 */
function applyTargets(
  deps: ExecuteSupportSpellDeps,
  input: SupportExecutionInput,
  effect: SupportEffect,
): readonly string[] {
  const { casterId, now } = input
  const recipients: string[] = []
  for (const targetId of targetIdsOf(input.target, casterId)) {
    const applied = applySupportEffect(deps, targetId, effect, now, casterId)
    if (applied && targetId !== casterId) recipients.push(targetId)
  }
  return recipients
}

/**
 * 4단계 — 시전자 라이브 재조회 → `refreshCombatState`(nextCastAt은 `toCarry`가 이어받는다) →
 * `markCharacterDirty` 1회. 재조회에 실패하면 아무것도 하지 않고 undefined를 돌려준다.
 */
function finishCaster(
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
 *   - `magic:received`: 3단계에서 반영된 시전자 외 대상마다 1건(타인 시전의 대상, 전회복의 시전자 외 전원).
 *     시전자가 그 대상에게 투명하면 actor는 `null`이다(D20, `actorRefFor`).
 *   - `magic:observed`: received를 받은 사람을 `alsoExclude`로 뺀 관찰자에게 — 자기 시전은 self, 타인 시전은
 *     player. 전회복은 보내지 않는다. 시전자나 player 대상(`subjectIds`)이 투명하게 보이는 관찰자는 뺀다(§3.9).
 * 시전자 이름 출처가 둘이다 — received는 입력 문서(`input.live`)의 이름, observed는 공용 관찰자 전송의
 * `resolveCharacterName` 계약(미해석이면 2a 생략)을 따른다.
 */
function notifySupport(
  deps: ExecuteSupportSpellDeps,
  input: SupportExecutionInput,
  notice: SupportNoticeInput,
): void {
  const { casterId, room, target } = input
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
