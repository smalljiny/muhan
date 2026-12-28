import type { CreatureInstance, RoomNode, ServerEvent } from 'shared'
import { addCharm } from '../../combat/charmList.js'
import { toCombatant } from '../../combat/combatant.js'
import type { DiceSpec } from '../../combat/dice.js'
import { registerEnemy } from '../../combat/enmity.js'
import type { ItemDelivery, SpellDelivery } from '../../magic/castContext.js'
import { applyDebuffToCreature, castDebuff, type DebuffCastResult } from '../../magic/castDebuff.js'
import { toCaster } from '../../magic/caster.js'
import {
  DEBUFF_CAST_RULES,
  debuffNoticeAnnouncesToRoom,
  debuffUnveilCauseOf,
  type DebuffCastRule,
  type DebuffNotice,
} from '../../magic/debuffSpells.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import type { DebuffTargetResult } from '../debuffCastGates.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import { liveMissingError, writeBackCaster } from '../writeBackCaster.js'
import { buildDebuffCastEvent, buildDebuffObservedEvent } from './castEvents.js'
import { resolveUnveilStep, type CastUnveilResult, type CastUnveilStep } from './castUnveil.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import { executeDebuffAtPlayer } from './debuffAtPlayer.js'

/**
 * executeDebuffSpell — 디버프 6종의 "게이트 뒤 실행부"를 전달 경로(delivery)와 함께 실행한다. CAST 경로
 * (`castDebuff.ts` 래퍼)와 아이템 사용 명령(읽어·zap·사용)이 함께 쓴다.
 *
 * 단계(스펙 §3.3 3~7단계): (아이템 경로) 투명 해제 → 전투상태 등록 → `castDebuff`(CAST만 마나 차감, 경로별
 * dur·loss) → (applied) 몬스터 반영·적대 등록 → (이혼대법 applied) 시전자 매혹 목록 추가 → 관찰자 통지 →
 * 시전자 되쓰기(`writeBackCaster`) → 응답 `[...해제 선두, magic:cast(debuffed|failed), character:stats]`.
 *
 * ## 매혹 목록
 * 이혼대법이 몬스터에게 적용되면 등록된 시전자 전투상태의 `charmList`에 몬스터 이름을 넣는다(magic8.c charm()의
 * `add_charm_crt`). CAST·SCROLL·WAND 모두 같다. 되쓰기(`writeBackCaster`) 앞에서 대입하므로 재조립이 `toCarry`로
 * 목록을 이어받는다. 반탄·spell_fail·다른 디버프는 목록을 건드리지 않는다.
 *
 * ## 사람 대상
 * 대상이 사람(`target.kind === 'player'`)이면 시전자 전투상태 등록 직후 `debuffAtPlayer.ts`에 위임한다
 * (pvp-spell-debuff-opening 스펙 §3.3). 투명 해제·통지 키는 이 함수가 정한 값을 그대로 넘긴다.
 *
 * ## 입력 경계
 * 게이트(CAST ⑧ 또는 아이템 사전 게이트 `checkDebuffItemPreGates`)·대상 해석(`resolveDebuffTarget`)은 호출자가
 * 끝낸다. 대상 없는 지목(`none`)은 해석이 미연결 문구로 거부하므로 실행기에 닿지 않는다(D12 — 물약 명령은 대상
 * 필드가 없어 항상 여기서 거부된다). delivery와 투명 해제 단계는 판별 유니온으로 묶인다(`executeOffensiveSpell` 선례).
 *   - CAST 경로는 ⑧ 뒤·대상 해석 전에 이미 투명을 풀었으므로(#229) 결과(`released`)를 넘긴다.
 *   - 아이템 경로는 실행 직전에 푸도록(`release-before-execute`) 넘긴다. 원본 PINVIS 해제는 how와 무관하다
 *     (혼동 magic3.c:691, 실명 magic8.c:209, 공포 :321, 봉합구 :459). 이혼대법·백치술은 풀지 않는다(D9).
 *   - 막대 백치술은 아이템 주사위 `itemDice`로 손실량을 굴린다(`mdice(obj)`, magic7.c:481-482).
 *
 * ## 성공(원본 반환 n)
 * `succeeded = result.kind === 'applied'`다. spell_fail·공포 면역·이혼대법 반탄은 원본이 0을 돌려주므로 아이템을
 * 소비하지 않는다(magic8.c:337·392·748-756). 시전자 재조회 실패도 false다.
 *
 * ## 경로별 통지(T6.6)
 * 타인(몬스터·사람) 대상 통지는 두루마리·막대가 CAST와 같다(`how == CAST || SCROLL || WAND`, magic3.c:793,
 * magic8.c:274·406·539·758). 백치술은 CAST·WAND뿐이다(magic7.c:508). 행의 `itemNotice`가 표이고, `silent`이면 관찰자
 * (사람 대상이면 피해자 통지도) 보내지 않는다. 포트는 자기 대상 디버프가 없으므로(D3) 언제나 타인(`other`) 칸을 읽는다.
 *
 * ## 대기시간은 실행기 밖이다
 * 실행기는 어떤 경로에서도 `nextCastAt`을 건드리지 않는다. 규칙은 `ws/stampSpellCooldown.ts`에 한 번 적었다.
 */

/** 실행할 디버프 주문 — 표 행과 표시 이름. */
interface DebuffSpellRef {
  readonly rule: DebuffCastRule
  readonly spellName: string
}

/** CAST 경로 — 호출자가 이미 투명을 푼 결과(또는 풀지 않는 주문의 조립 상태)를 넘긴다. */
interface CastPathFields {
  readonly delivery: 'cast'
  readonly unveil: Extract<CastUnveilStep, { readonly kind: 'released' }>
}

/** 아이템 경로 — 실행기가 실행 직전에 투명을 푼다(cause는 행의 `debuffUnveilCauseOf`). */
interface ItemPathFields {
  readonly delivery: ItemDelivery
  readonly unveil: Extract<CastUnveilStep, { readonly kind: 'release-before-execute' }>
  /**
   * 담긴 아이템의 주사위(ndice·sdice·pdice) — 막대 백치술 손실량 `mdice(obj)`(magic7.c:481-482)에 쓴다. 명령
   * 핸들러는 언제나 아이템을 쥐고 있으므로 필수다 — 효과층의 "itemDice 없음" 예외가 부수효과 뒤에 터지지 않게
   * 타입으로 막는다.
   */
  readonly itemDice: DiceSpec
}

/** 해석이 끝난 디버프 대상 — 거부 갈래를 뺀 `resolveDebuffTarget` 결과(몬스터 또는 다른 사람). */
export type ResolvedDebuffTarget = Exclude<DebuffTargetResult, { readonly kind: 'rejected' }>

/** 실행기 입력 — delivery와 투명 해제 단계를 판별 유니온으로 묶는다. */
export type DebuffExecutionInput = {
  readonly casterId: string
  readonly room: RoomNode
  readonly now: number
  /** 재조회 실패 `error{internal}`에 반향할 명령 id. */
  readonly correlationId: string | undefined
  readonly spell: DebuffSpellRef
  /** 해석된 대상 — 몬스터(라이브 인스턴스, applied면 in-place로 반영한다) 또는 다른 사람. */
  readonly target: ResolvedDebuffTarget
} & (CastPathFields | ItemPathFields)

export interface DebuffExecutionResult {
  /** 효과 성공(applied). spell_fail·면역·반탄·시전자 재조회 실패는 false다 — 호출자는 소비·대기시간 기록을 하지 않는다. */
  readonly succeeded: boolean
  readonly events: readonly ServerEvent[]
  /** 경로별 통지 키(T6.6) — 클라이언트 문구 선택에 쓴다. */
  readonly notice: DebuffNotice
}

/** 실행기가 실제로 읽는 seam — 실행 코어·관찰자 통지·되쓰기·투명 해제. 원장·사망 seam·벽시계는 쓰지 않는다. */
export type ExecuteDebuffSpellDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'resolveSightTraits'
  | 'resolveKnownRoom'
  | 'currentHour'
  | 'rng'
  | 'markCharacterDirty'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'releaseInvisibility'
  | 'logger'
>

/** 행의 통지 규칙(`itemNotice`, 타인 대상 칸)으로 통지 키를 고른다(T6.6). CAST는 언제나 `cast`다. */
function noticeOf(rule: DebuffCastRule, delivery: SpellDelivery): DebuffNotice {
  return delivery === 'cast' ? 'cast' : rule.itemNotice[delivery]
}

/** 주문 × 경로 통지 정책(T6.6, 타인 대상) — `DEBUFF_CAST_RULES` 행의 `itemNotice`를 읽는다. */
export function debuffNoticeOf(spellNo: number, delivery: SpellDelivery): DebuffNotice {
  const rule = DEBUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`디버프 주문 아님: ${spellNo}`)
  return noticeOf(rule, delivery)
}

export function executeDebuffSpell(
  deps: ExecuteDebuffSpellDeps,
  input: DebuffExecutionInput,
): DebuffExecutionResult {
  const { casterId, now, target, delivery } = input
  const { rule, spellName } = input.spell
  const notice = noticeOf(rule, delivery)
  // 원본 PINVIS 해제는 how와 무관하다(magic3.c:691, magic8.c:209·321·459). 이혼대법·백치술은 풀지 않는다(D9).
  const unveil = resolveUnveilStep(deps, input.unveil, debuffUnveilCauseOf(rule))
  const { state } = unveil

  // 1. 등록 → 실행(마나 write-through, CAST만 차감).
  deps.combatRegistry.register(state)
  if (target.kind === 'player') return delegateToPlayer(deps, input, target, unveil, notice)
  const { creature } = target
  const result = castDebuff(toCaster(state), rule, toCombatant(creature), {
    rng: deps.rng,
    delivery,
    itemDice: input.delivery === 'cast' ? undefined : input.itemDice,
  })

  // 2. 몬스터 반영·적대 등록(applied만). 이혼대법이면 시전자 매혹 목록에도 넣는다(등록 객체 가변 carve-out).
  if (result.kind === 'applied') {
    applyDebuffToCreature(creature, result.outcome, now)
    if (rule.enmity) registerEnemy(creature, casterId)
    if (rule.effect === 'charm') state.charmList = addCharm(state.charmList, creature.name)
  }

  // 3. 관찰자 통지 — 던지지 않는다.
  if (isObserved(rule, result) && debuffNoticeAnnouncesToRoom(notice)) {
    notifyDebuff(deps, input, creature, result)
  }

  // 4. 시전자 되쓰기 → 응답(활성 투명을 풀었으면 맨 앞에 world:unveiled).
  const character = writeBackCaster(deps, casterId, state, now)
  if (character === undefined) {
    return {
      succeeded: false,
      events: [...unveil.lead, liveMissingError(input.correlationId)],
      notice,
    }
  }
  return {
    succeeded: result.kind === 'applied',
    events: [
      ...unveil.lead,
      buildDebuffCastEvent(spellName, creature.name, rule, result),
      characterStatsEvent(character, now),
    ],
    notice,
  }
}

/** 사람 대상 위임 — 시전자 등록 뒤 `debuffAtPlayer.ts`에 넘기고 통지 키를 결과에 붙인다. */
function delegateToPlayer(
  deps: ExecuteDebuffSpellDeps,
  input: DebuffExecutionInput,
  target: Extract<ResolvedDebuffTarget, { readonly kind: 'player' }>,
  unveil: CastUnveilResult,
  notice: DebuffNotice,
): DebuffExecutionResult {
  const itemDice = input.delivery === 'cast' ? undefined : input.itemDice
  const playerInput = { ...input, ...input.spell, itemDice, notice }
  return { ...executeDebuffAtPlayer(deps, playerInput, target, unveil), notice }
}

/** 관찰자 통지 대상 결과 — 적용 전부와 이혼대법 반탄(D11). spell_fail·공포 면역은 시전자만 본다. */
function isObserved(rule: DebuffCastRule, result: DebuffCastResult): boolean {
  if (result.kind === 'applied') return true
  return result.kind === 'resisted' && rule.effect === 'charm'
}

/** 같은 방 관찰자에게 `magic:debuffObserved`를 보낸다(처치가 없어 `killed: false`). */
function notifyDebuff(
  deps: ExecuteDebuffSpellDeps,
  input: DebuffExecutionInput,
  creature: CreatureInstance,
  result: DebuffCastResult,
): void {
  const { casterId, room } = input
  const { rule, spellName } = input.spell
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
