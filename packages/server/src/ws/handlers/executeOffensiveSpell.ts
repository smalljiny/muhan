import type { Character, CreatureInstance, OspellEntry, RoomNode, ServerEvent } from 'shared'
import { projectRoomView } from '../../world/roomView.js'
import { toCombatant } from '../../combat/combatant.js'
import { forgetCharmOnKill } from '../../combat/charmList.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { toCaster } from '../../magic/caster.js'
import { castContextOf, type ItemDelivery, type SpellDelivery } from '../../magic/castContext.js'
import { castOffensiveAt, castOffensiveSelf } from '../../magic/castOffensive.js'
import { applyRealmGrowth } from '../../magic/realmGrowth.js'
import type { CastTargetResult } from '../castGates.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { killQuestEventsFor } from '../killQuestEvents.js'
import { notifyContributors } from '../notifyContributors.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import { withOpenerAwards } from '../withOpenerAwards.js'
import { liveMissingError, writeBackCaster } from '../writeBackCaster.js'
import { buildMagicCastEvent, buildMagicObservedEvent, type CastExecution } from './castEvents.js'
import { resolveUnveilStep, type CastUnveilResult, type CastUnveilStep } from './castUnveil.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import { executeOffensiveAtPlayer } from './offensiveAtPlayer.js'

/**
 * executeOffensiveSpell — 공격 주문의 "게이트 뒤 실행부"를 전달 경로(delivery)와 함께 실행한다(magic1.c:894-1200,
 * offensive_spell 실행부). CAST 경로(`castOffensive.ts`)와 아이템 사용 명령(마셔·읽어·zap·사용)이 함께 쓴다.
 *
 * 단계: (아이템 경로) 투명 해제 → 전투상태 등록 → 실행(몬스터·자기) → (처치 시) 처치자 매혹 목록 정리 →
 * 기여자·관찰자 통지 → 되쓰기(`writeBackCaster`, 영역 성장은 변환으로) → 응답.
 * 다른 사람 대상은 등록 직후 `offensiveAtPlayer.ts`로 위임한다(pvp-spell-debuff-opening §3.2). 그 갈래의 처치는
 * 결과의 `afterResponse`(PvP 사망 통지)를 최외곽 핸들러가 응답 push 뒤에 부른다(D11).
 *
 * ## 입력 경계
 * 게이트(①~⑧)·대상 해석은 호출자가 끝낸다. 입력은 이미 해석된 대상과 delivery, 투명 해제 단계다. 두 값은
 * 판별 유니온으로 묶여 어긋난 조합은 컴파일 오류다.
 *   - CAST 경로는 ⑦·⑧ 뒤·대상 해석 전에 이미 투명을 풀었으므로(#229) 결과(`released`)를 넘긴다.
 *   - 아이템 경로는 실행 직전에 `castUnveil('offensive')`를 부르도록(`release-before-execute`) 넘긴다. 원본은
 *     how와 무관하게 PINVIS를 푼다(magic1.c:846-851).
 *
 * ## 경로 분기 (OQ4 공격 행)
 * 마나 차감·bns(지능·숙련)·tier5 도술사 검사는 실행 코어가 delivery로 가른다(castOffensive.ts·offensiveSpell.ts).
 * 영역 성장·적대 등록은 how와 무관하므로(magic1.c:1125-1132) 아이템 경로에도 반영한다. 주문별 연출 문구(:930-990)는
 * 입력 주문명 접두 비교라 아이템 경로에서 사실상 나오지 않으므로 싣지 않는다. 물약(potion)은 관찰자 통지를 보내지
 * 않는다(magic1.c:925-1008 — 물약 자기 대상은 본인 문구뿐). 와이어 이벤트에 delivery를 싣는 일은 명령 핸들러
 * (`itemUseCommon.ts`)가 맡는다 — 실행기는 이벤트 빌더 시그니처를 그대로 쓴다.
 *
 * ## 대기시간은 실행기 밖이다
 * 실행기는 어떤 경로에서도 `nextCastAt`을 건드리지 않는다. 규칙은 `ws/stampSpellCooldown.ts`에 한 번 적었다.
 *
 * ## 응답 형태
 * `events`는 항상 배열이다. 재조회 실패 응답(`[...해제 선두, error{internal}]`)도 형태만 배열로 통일했다 — 예전
 * CAST 경로는 선두가 없으면 단일 이벤트를 돌려줬지만 라우터가 배열로 정규화하므로 전송 결과는 같다.
 */

/** 해석된 공격 대상 — 몬스터·자기 자신·다른 사람(대상 거부와 사람 PvP 게이트는 호출자가 끝냈다). */
export type OffensiveTarget = Exclude<CastTargetResult, { kind: 'rejected' }>

/** 실행할 공격 주문 — 주문번호·격자 행·표시 이름. */
export interface OffensiveSpellRef {
  readonly spellNo: number
  readonly osp: OspellEntry
  readonly spellName: string
}

/** CAST 경로 — 호출자가 이미 투명을 푼 결과를 넘긴다. */
interface CastPathFields {
  readonly delivery: 'cast'
  readonly unveil: Extract<CastUnveilStep, { readonly kind: 'released' }>
}

/** 아이템 경로 — 실행기가 실행 직전에 투명을 푼다(cause는 실행기가 `'offensive'`로 채운다). */
interface ItemPathFields {
  readonly delivery: ItemDelivery
  readonly unveil: Extract<CastUnveilStep, { readonly kind: 'release-before-execute' }>
}

/** 실행기 입력 — delivery와 투명 해제 단계를 판별 유니온으로 묶는다. */
export type OffensiveExecutionInput = {
  readonly casterId: string
  readonly room: RoomNode
  readonly now: number
  /** 재조회 실패 `error{internal}`에 반향할 명령 id. */
  readonly correlationId: string | undefined
  readonly spell: OffensiveSpellRef
  readonly target: OffensiveTarget
} & (CastPathFields | ItemPathFields)

export interface OffensiveExecutionResult {
  /**
   * 효과 성공(원본 반환 `n`: hit·self). 되쓰기(라이브 재조회) 실패도 false다 — 호출자는 소비·대기시간 기록을
   * 하지 않는다. 실행 결과(피해·처치)는 이미 적용된 부분 반영 상태다(attack 선례).
   */
  readonly succeeded: boolean
  readonly events: readonly ServerEvent[]
  /**
   * 사람 대상 처치의 지연 사망 통지(D11). 있으면 최외곽 핸들러가 `events`(아이템 경로는 소비 이벤트까지)를 먼저
   * push한 뒤 부르고 `undefined`를 반환한다. 사망 seam 예외는 근접 PvP(attackPlayer)와 같이 전파된다.
   */
  readonly afterResponse?: () => void
}

/** 실행기가 실제로 읽는 seam — 실행 코어·오프너 수집기·통지·관찰자 전송·되쓰기·투명 해제. */
export type ExecuteOffensiveSpellDeps = Pick<
  CastHandlerDeps,
  | 'combatRegistry'
  | 'liveRegistry'
  | 'markCharacterDirty'
  | 'rng'
  | 'ledgers'
  | 'fireCreatureDeath'
  | 'firePlayerDeath'
  | 'openerAwards'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'resolveSightTraits'
  | 'currentHour'
  | 'logger'
  | 'releaseInvisibility'
  | 'pvp'
  | 'firePvpDeath'
>

export function executeOffensiveSpell(
  deps: ExecuteOffensiveSpellDeps,
  input: OffensiveExecutionInput,
): OffensiveExecutionResult {
  const { casterId, room, now, spell, target, delivery } = input
  // 원본은 how와 무관하게 PINVIS를 푼다(magic1.c:846-851).
  const unveil = resolveUnveilStep(deps, input.unveil, 'offensive')
  const { state } = unveil
  // 게이트·대상을 모두 통과했다 — 이제 등록한다(실행이 이 객체를 in-place로 갱신한다).
  deps.combatRegistry.register(state)
  if (target.kind === 'player') return executeOffensiveAtPlayer(deps, input, target, unveil)

  // 실행 → 관찰자 전송. 관찰자 전송은 몬스터 제거 뒤·시전자 재조회 앞이며 던지지 않는다.
  const { execution, questEvents }: OffensiveScene =
    target.kind === 'creature'
      ? castAtCreature(deps, state, casterId, target.creature, { spell, delivery, room, now })
      : {
          execution: {
            kind: 'self',
            result: castOffensiveSelf(
              toCaster(state),
              spell.spellNo,
              spell.osp,
              state,
              castContextOf({ rng: deps.rng, room }, delivery),
            ),
          },
          questEvents: [],
        }
  const { result } = execution
  // 'hit'은 몬스터 실행에서만 나오므로 결과 종류만으로 처치를 판정한다.
  const killed = result.kind === 'hit' && result.outcome.died
  // 물약(자기 대상)은 본인 문구만 있고 방 통지가 없다(magic1.c:925-1008). 물약 명령은 대상을 받지 않아 처치도 없다.
  if (delivery !== 'potion') {
    broadcastToObservers(deps, room, casterId, {
      observed: (name) =>
        buildMagicObservedEvent({ characterId: casterId, name }, spell.spellName, execution),
      killed,
      logFields:
        execution.kind === 'creature'
          ? { casterId, targetInstanceId: execution.creature.instanceId }
          : { casterId },
    })
  }

  return finishOffensive(deps, input, { unveil, execution, questEvents, killed })
}

interface CreatureCastScene {
  readonly spell: OffensiveSpellRef
  readonly delivery: SpellDelivery
  readonly room: RoomNode
  readonly now: number
}

/** 실행 결과와, 시전자 본인이 받은 처치 임무 이벤트. */
interface OffensiveScene {
  readonly execution: CastExecution
  readonly questEvents: readonly ServerEvent[]
}

/** 몬스터 대상 실행 — 오프너 범위 수집기를 이 호출에만 켜고 수령자 id를 `end()` 전에 복사한다. */
function castAtCreature(
  deps: ExecuteOffensiveSpellDeps,
  state: PlayerCombatState,
  casterId: string,
  creature: CreatureInstance,
  scene: CreatureCastScene,
): OffensiveScene {
  const { spell, delivery, room, now } = scene
  // 원장은 이 몬스터 전용이어야 한다(creatureLedgers.ts 헤더). 수집기는 이 호출에만 켠다.
  // ledger 조회는 기존과 같이 수집기 안(콜백 첫 줄)에서 한다.
  const { value: result, ...awards } = withOpenerAwards(deps, () => {
    const ctx = castContextOf(
      {
        rng: deps.rng,
        room,
        now,
        fireCreatureDeath: deps.fireCreatureDeath,
        firePlayerDeath: deps.firePlayerDeath,
        ledger: deps.ledgers.for(creature.instanceId),
      },
      delivery,
    )
    const caster = toCaster(state)
    return castOffensiveAt(caster, casterId, toCombatant(creature), spell.spellNo, spell.osp, ctx)
  })
  // 처치자 매혹 목록 정리(creature.c die()의 del_charm_crt). 사망 seam이 charmList를 읽지 않아 순서는
  // 관측되지 않는다 — 실행 코어 뒤, 되쓰기 앞에서 등록 객체 필드에 재대입해 재조립이 이어받는다.
  if (result.kind === 'hit' && result.outcome.died) forgetCharmOnKill(state, creature)
  // 기여자 통지 — 처치 시 사망 seam이 등록한 최신 문서로 시전자 외 수령자에게 1회씩(시전자는 응답으로 받는다).
  notifyContributors(deps, awards, casterId, now)
  return {
    execution: { kind: 'creature', creature, result },
    questEvents: killQuestEventsFor(awards.quests, casterId),
  }
}

interface OffensiveOutcome extends OffensiveScene {
  readonly unveil: CastUnveilResult
  readonly killed: boolean
}

/** 되쓰기(영역 성장 변환 포함) → 응답. 재조회 실패면 `[...해제 선두, error{internal}]`, succeeded=false. */
function finishOffensive(
  deps: ExecuteOffensiveSpellDeps,
  input: OffensiveExecutionInput,
  outcome: OffensiveOutcome,
): OffensiveExecutionResult {
  const { casterId, now, correlationId, spell } = input
  const { unveil, execution } = outcome
  const { result } = execution
  // 영역 성장은 몬스터 명중만(D13) — 성장량 0이면 applyRealmGrowth가 같은 문서를 돌려준다.
  const realmGrowth = result.kind === 'hit' ? result.outcome.realmGrowth : 0
  const character = writeBackCaster(deps, casterId, unveil.state, now, (doc) =>
    applyRealmGrowth(doc, spell.osp.realm, realmGrowth),
  )
  if (character === undefined) {
    // 투명 해제는 이미 일어났다 — 해제 문구 선두를 유지한다(castDebuff와 같은 순서).
    return { succeeded: false, events: [...unveil.lead, liveMissingError(correlationId)] }
  }
  return {
    succeeded: result.kind === 'hit' || result.kind === 'self',
    events: offensiveEvents(deps, input, outcome, character),
  }
}

function offensiveEvents(
  deps: ExecuteOffensiveSpellDeps,
  input: OffensiveExecutionInput,
  outcome: OffensiveOutcome,
  character: Character,
): readonly ServerEvent[] {
  const { room, casterId, now, spell } = input
  const { unveil, execution, questEvents, killed } = outcome
  const events: ServerEvent[] = [
    ...unveil.lead,
    buildMagicCastEvent(spell.spellName, execution),
    characterStatsEvent(character, now),
    // 처치 임무 결과는 스탯 바로 뒤, 방 뷰 앞이다(monster-kill-quests 스펙 §3.4).
    ...questEvents,
  ]
  if (killed) {
    // 사망 seam이 이미 방 creatures[]에서 제거했다. 다른 점유자는 관찰자 2b 단계에서 받는다.
    events.push({
      type: 'world:room',
      ...projectRoomView(room, deps, casterId),
    })
  }
  return events
}
