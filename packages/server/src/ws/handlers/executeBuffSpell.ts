import { SPELL_NO, type Character, type RoomNode, type ServerEvent } from 'shared'
import type { PlayerCombatState } from '../../combat/playerState.js'
import {
  BUFF_CAST_RULES,
  buffNoticeAnnouncesToRoom,
  type BuffCastRule,
  type BuffNotice,
} from '../../magic/buffSpells.js'
import { castBuff, type BuffCastResult } from '../../magic/castBuff.js'
import type { SpellDelivery } from '../../magic/castContext.js'
import { toCaster } from '../../magic/caster.js'
import { itemNoticeCell } from '../../magic/itemNotice.js'
import { isBuffActive } from '../../magic/spellDuration.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { isFightingInRoom } from '../../world/moveGates.js'
import { applyBuffEffect } from '../applyBuffEffect.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorRefFor, broadcastToObservers } from '../observerBroadcast.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError, writeBackCaster } from '../writeBackCaster.js'
import {
  buildBuffCastEvent,
  buildBuffObservedEvent,
  buildBuffReceivedEvent,
  type ResolvedBuffTarget,
} from './castEvents.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'

/**
 * executeBuffSpell — 버프 14종의 "게이트 뒤 실행부"를 전달 경로(delivery)와 함께 실행한다. CAST 경로
 * (`castBuff.ts` 래퍼)와 아이템 사용 명령(마셔·읽어·zap·사용)이 함께 쓴다.
 *
 * 단계(#229 스펙 §3.4 3~8단계): 전투상태 등록 → `castBuff`(spell_fail → 은둔법 전투 검사 → 마나 차감[CAST만] →
 * 효과) → (rejected) `error{rule_rejected}` → (applied) 반영 전 통지 → 대상 반영 → (은둔법) `concealed` → 시전자
 * 되쓰기(`writeBackCaster`) → 응답 `[magic:cast(buffed|failed), character:stats]`.
 *
 * ## 입력 경계
 * 게이트(CAST ⑧ 또는 아이템 사전 게이트 — 버프는 빈 값)·대상 해석은 호출자가 끝낸다. `inCombat`은 실행기가 방
 * 몬스터 적대 목록에서 계산한다(`isFightingInRoom`, 은둔법만 읽는다).
 *
 * ## 은둔법 전투 중 거부(R10)
 * 원본 거부(magic3.c:439-447)는 how 조건이 없고 spell_fail 굴림(:433) 뒤다. 무작위 뒤의 판정이라 아이템 사전
 * 게이트가 아니고 코어가 처리한다. 결과는 `succeeded: false`와 거부 이벤트이며 시전자 되쓰기·마킹을 하지 않는다
 * (마나 불변). 아이템 명령은 소비하지 않는다.
 *
 * ## 경로별 통지(T5.3)
 * `buffNoticeAnnouncesToRoom(notice)`가 거짓(`item` — A군 자기 대상 물약)이면 관찰자 `magic:buffObserved`·대상 `magic:buffReceived`를 보내지 않는다.
 * `cast`·`itemAnnounced`는 보낸다(B군은 방·대상 통지가 how 분기 앞이다). 은둔법 `concealed` 방송은 존재 목록
 * 델타라 경로와 무관하게 유지한다(원본 PINVIS 설정이 how와 무관, magic3.c:480). 와이어에 notice를 싣는 일은 명령
 * Story가 맡는다.
 *
 * ## 대기시간은 실행기 밖이다
 * 실행기는 어떤 경로에서도 `nextCastAt`을 건드리지 않는다. 규칙은 `ws/stampSpellCooldown.ts`에 한 번 적었다.
 *
 * ## 공격·디버프 경로와 다른 점
 * 영역 성장·적대 등록·`world:room`이 없고, 투명(PINVIS)을 풀지 않으며(D9), 대상에게 `character:stats`를 보내지
 * 않는다(D8).
 */

export type { BuffNotice } from '../../magic/buffSpells.js'

/**
 * 행의 통지 규칙(`itemNotice`)으로 통지 키를 고른다(T5.3). CAST는 항상 `cast`다. 자기 대상은 `self`, 타인 대상은
 * `other` 칸을 읽는다.
 */
function noticeOf(
  rule: BuffCastRule,
  delivery: SpellDelivery,
  target: ResolvedBuffTarget['kind'],
): BuffNotice {
  return itemNoticeCell(rule.itemNotice, delivery, target === 'self')
}

/** 주문 × 경로 × 대상 통지 정책(T5.3) — `BUFF_CAST_RULES` 행의 `itemNotice`를 읽는다. */
export function buffNoticeOf(
  spellNo: number,
  delivery: SpellDelivery,
  target: ResolvedBuffTarget['kind'],
): BuffNotice {
  const rule = BUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`버프 주문 아님: ${spellNo}`)
  return noticeOf(rule, delivery, target)
}

/** 실행할 버프 주문 — 표 행과 표시 이름. */
interface BuffSpellRef {
  readonly rule: BuffCastRule
  readonly spellName: string
}

/** 실행기 입력. 버프는 경로별 추가 필드가 없어 delivery 하나로 갈린다. */
export interface BuffExecutionInput {
  readonly casterId: string
  /** 호출자가 명령당 1회 읽은 시전자 라이브 엔트리 — 대상 통지의 시전자 이름에 쓴다. */
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly now: number
  /** 거부·재조회 실패 `error`에 반향할 명령 id. */
  readonly correlationId: string | undefined
  readonly spell: BuffSpellRef
  /** 게이트 판정에 쓴 조립 전투상태 — 실행기가 등록하고 실행이 in-place로 갱신한다. */
  readonly state: PlayerCombatState
  readonly target: ResolvedBuffTarget
  /** 효과 핸들러 입력 — 자기면 시전자 입력 문서, 타인이면 대상 라이브 문서. */
  readonly targetCharacter: Character
  readonly delivery: SpellDelivery
}

export interface BuffExecutionResult {
  /**
   * 효과 성공(applied). spell_fail 실패·은둔법 전투 중 거부·시전자 재조회 실패는 false다 — 호출자는 소비·대기시간
   * 기록을 하지 않는다.
   */
  readonly succeeded: boolean
  readonly events: readonly ServerEvent[]
  /** 경로별 통지 키(T5.3) — 성공일 때 클라이언트 문구 선택에 쓴다. */
  readonly notice: BuffNotice
}

/** 실행기가 실제로 읽는 seam — 실행 코어·통지·대상 반영·presence·되쓰기. */
export type ExecuteBuffSpellDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'rng'
  | 'markCharacterDirty'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'resolveSightTraits'
  | 'resolveKnownRoom'
  | 'currentHour'
  | 'presence'
  | 'logger'
>

export function executeBuffSpell(
  deps: ExecuteBuffSpellDeps,
  input: BuffExecutionInput,
): BuffExecutionResult {
  const { casterId, room, now, state, target, delivery } = input
  const { rule, spellName } = input.spell
  const notice = noticeOf(rule, delivery, target.kind)
  const fail = (event: ServerEvent): BuffExecutionResult => ({
    succeeded: false,
    events: [event],
    notice,
  })

  // 1. 등록 → 실행(마나 write-through, CAST만 차감).
  deps.combatRegistry.register(state)
  const result = castBuff(toCaster(state), rule, input.targetCharacter, {
    now,
    delivery,
    room,
    rng: deps.rng,
    inCombat: isFightingInRoom(room, casterId),
  })

  // 2. 은둔법 전투 중 거부 — 마나 불변이라 되쓸 것이 없다.
  if (result.kind === 'rejected') {
    return fail(makeErrorEvent('rule_rejected', result.message, input.correlationId))
  }

  // 3. 통지(반영 전) → 대상 반영 → (은둔법) concealed.
  if (result.kind === 'applied') applyBuffed(deps, input, { spellName, notice, result })

  // 4. 시전자 되쓰기 → 응답.
  const character = writeBackCaster(deps, casterId, state, now)
  if (character === undefined) {
    return fail(liveMissingError(input.correlationId))
  }
  return {
    succeeded: result.kind === 'applied',
    events: [
      buildBuffCastEvent(spellName, rule, result, target),
      characterStatsEvent(character, now),
    ],
    notice,
  }
}

/** 3단계 입력 — 주문명·통지 키·적용 결과. */
interface BuffApplication {
  readonly spellName: string
  readonly notice: BuffNotice
  readonly result: Extract<BuffCastResult, { readonly kind: 'applied' }>
}

/**
 * 3단계(applied) — (`item`이 아니면) 반영 전 통지 → `applyBuffEffect` → (은둔법이고 반영했으며 반영 전 대상이
 * 활성 투명이 아니었으면) 대상의 `concealed`를 투명을 못 보는 관찰자에게. 어느 송신도 던지지 않는다.
 *
 * 통지를 반영 전에 보내는 이유는 오라클 은둔법이 문구 뒤에 PINVIS를 켜기 때문이다(magic3.c:472→480, :528→531).
 */
function applyBuffed(
  deps: ExecuteBuffSpellDeps,
  input: BuffExecutionInput,
  app: BuffApplication,
): void {
  const { casterId, room, now, target } = input
  const targetId = target.kind === 'self' ? casterId : target.characterId
  if (buffNoticeAnnouncesToRoom(app.notice)) notifyBuff(deps, input, app.spellName, targetId)
  // 반영 전 대상 문서로 판정한다 — 이미 활성 투명이면 감지 없는 관찰자 목록에 없으므로 concealed는 목록 델타가
  // 아니고 이름만 샌다.
  const before = deps.liveRegistry.get(targetId)?.character
  const wasInvisible = before !== undefined && isBuffActive(before, SPELL_NO.SINVIS, now)
  const applied = applyBuffEffect(deps, targetId, app.result.target, now, casterId)
  if (applied && input.spell.rule.effect === 'invisibility' && !wasInvisible) {
    deps.presence.broadcastVisibility(room, { characterId: targetId }, 'concealed', 'invisibleTo')
  }
}

/**
 * 관찰자 `magic:buffObserved`(시전자·player 대상이 투명하게 보이는 관찰자 제외, 대상은 따로 받으므로
 * `alsoExclude`) → 타인 시전이면 대상 `magic:buffReceived` 1건(수신자별 `actorRefFor`, D20). 대상 통지는
 * `isolateCall`로, 관찰자 통지는 하위 단계별로 격리하는 `broadcastToObservers`로 보낸다.
 */
function notifyBuff(
  deps: ExecuteBuffSpellDeps,
  input: BuffExecutionInput,
  spellName: string,
  targetId: string,
): void {
  const { casterId, room, target } = input
  const { rule } = input.spell
  const other = target.kind === 'player' ? [targetId] : []
  broadcastToObservers(deps, room, casterId, {
    observed: (name) =>
      buildBuffObservedEvent({ characterId: casterId, name }, spellName, rule.effect, target),
    killed: false,
    logFields: other.length > 0 ? { casterId, targetId } : { casterId },
    alsoExclude: other,
    subjectIds: other,
  })
  if (target.kind === 'self') return
  const casterRef = { characterId: casterId, name: input.live.character.name }
  isolateCall(
    safeLogError(deps.logger),
    { targetId, casterId },
    '버프 대상 통지 송신 실패 — 송신만 건너뛴다',
    () =>
      deps.sendToCharacter(
        targetId,
        buildBuffReceivedEvent(
          actorRefFor(deps.resolveActorFlags, casterRef, targetId),
          spellName,
          rule.effect,
        ),
      ),
  )
}
