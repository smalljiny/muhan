import type { Character, RoomNode, ServerEvent } from 'shared'
import { addPlayerCharm } from '../../combat/charmList.js'
import { toCombatant } from '../../combat/combatant.js'
import type { DiceSpec } from '../../combat/dice.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { SpellDelivery } from '../../magic/castContext.js'
import { castDebuff, type DebuffCastResult } from '../../magic/castDebuff.js'
import type { DebuffOutcome } from '../../magic/debuffEffects.js'
import { toCaster } from '../../magic/caster.js'
import { applyDebuffToPlayer, type PlayerDebuffChange } from '../../magic/debuffPlayerEffects.js'
import {
  debuffNoticeAnnouncesToRoom,
  type DebuffCastRule,
  type DebuffNotice,
} from '../../magic/debuffSpells.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { isolateCall, safeLogError, type SafeLogError } from '../isolate.js'
import { actorRefFor, broadcastToObservers, type ActorRef } from '../observerBroadcast.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError, writeBackCaster } from '../writeBackCaster.js'
import { TARGET_STATE_MISSING_MESSAGE } from './attackCommon.js'
import { buildDebuffCastEvent, buildDebuffObservedEvent } from './castEvents.js'
import type { CastUnveilResult } from './castUnveil.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'

/**
 * 디버프 6종의 사람 대상 실행(pvp-spell-debuff-opening 스펙 §3.3, D5·D10·D12) — `executeDebuffSpell`이 시전자
 * 전투상태를 등록한 직후 위임한다. 원본 여섯 함수에는 동의 게이트(안전지대·선악·패거리)가 없어(D5) 게이트 없이
 * 실행한다. 공격 주문 사람 대상(`offensiveAtPlayer.ts`)의 구조를 따른다.
 *
 * 순서:
 *   1. 피해자 전투상태 재조립(`refreshCombatState`) — PRMAGI·레벨을 최신 문서에서 읽는다. 등록 상태가 없으면
 *      `[...해제 선두, error{internal}]`(효과 실행 전).
 *   2. 실행 코어 `castDebuff` — 몬스터와 같은 failRoll 순서. 백치술 상한은 피해자 문서의 경험치다(magic7.c:507).
 *   3. (applied) `applyDebuffToPlayer` 반영 지시를 적용한다.
 *      - 문서 변경(실명·공포·봉합구·백치술): 새 문서를 `liveRegistry.register` → `refreshCombatState`
 *        (PBLIND·PFEARS·PSILNC 합성) → `markCharacterDirty`. 피해자 `character:stats`는 4단계 통지 뒤에 보낸다.
 *      - 전투상태 필드(혼동 대기, 이혼대법 `charmedUntil`): 등록 객체에 대입한다(가변 carve-out).
 *      - 이혼대법·피해자 class < DM: 시전자 `charmedPlayers`에 피해자를 더한다(되쓰기 앞, creature.c:762).
 *   4. 통지 — 행의 통지 키가 `silent`가 아니면 피해자 `magic:debuffReceived`, 관찰자 `magic:debuffObserved`
 *      (시전자·피해자 제외, 원본 `broadcast_rom2`). 적용 전부와 이혼대법 반탄(magic8.c:748-756)만 알린다 —
 *      spell_fail은 원본도 시전자에게만 출력한다. 그 뒤 문서가 바뀌었으면 피해자 `character:stats`(격리)를 보낸다 —
 *      피해자 송신 순서는 `magic:debuffReceived` → `character:stats`(스펙 §3.6, 공격 주문 `pvpReceived → stats`와
 *      같다). 통지 키가 `silent`여도 문서가 바뀌었으면 stats는 보낸다.
 *   5. 시전자 되쓰기 → 응답 `[...해제 선두, magic:cast(debuffed|failed), character:stats]`.
 */

/** 사람 대상 실행이 읽는 seam — 재조립·실행 코어·통지·되쓰기. */
export type DebuffAtPlayerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'resolveSightTraits'
  | 'currentHour'
  | 'rng'
  | 'markCharacterDirty'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'logger'
>

/** 실행 입력 — `DebuffExecutionInput`에서 사람 대상 실행이 읽는 필드. */
export interface PlayerDebuffInput {
  readonly casterId: string
  readonly room: RoomNode
  readonly now: number
  readonly correlationId: string | undefined
  readonly rule: DebuffCastRule
  readonly spellName: string
  readonly delivery: SpellDelivery
  /** 막대 백치술 손실량 주사위(아이템 경로만). */
  readonly itemDice: DiceSpec | undefined
  readonly notice: DebuffNotice
}

/** 실행 결과 — `DebuffExecutionResult`에서 통지 키를 뺀 것(호출자가 붙인다). */
export interface PlayerDebuffResult {
  readonly succeeded: boolean
  readonly events: readonly ServerEvent[]
}

/** 실행 장면 — 단계 함수들이 공유하는 값. */
interface PlayerDebuffScene {
  readonly input: PlayerDebuffInput
  /** 시전자 등록 전투상태(실행이 in-place로 갱신한다). */
  readonly state: PlayerCombatState
  readonly casterRef: ActorRef
  readonly victimRef: ActorRef
  readonly logError: SafeLogError
}

export function executeDebuffAtPlayer(
  deps: DebuffAtPlayerDeps,
  input: PlayerDebuffInput,
  target: { readonly characterId: string },
  unveil: CastUnveilResult,
): PlayerDebuffResult {
  const { casterId, now, correlationId, rule } = input
  // 1. 피해자 재조립 — 해석이 점유자를 확인했으므로 undefined는 불변식 위반이다.
  const prepared = prepareScene(deps, input, target, unveil)
  if (prepared === undefined) {
    const error = makeErrorEvent('internal', TARGET_STATE_MISSING_MESSAGE, correlationId)
    return { succeeded: false, events: [...unveil.lead, error] }
  }
  const { scene, victim, victimState } = prepared
  const { state } = unveil

  // 2. 실행 코어(마나 write-through, CAST만 차감).
  const result = castDebuff(toCaster(state), rule, toCombatant(victimState), {
    rng: deps.rng,
    delivery: input.delivery,
    itemDice: input.itemDice,
    targetExperience: victim.experience,
  })

  // 3. 반영(applied만) — 바뀐 피해자 문서는 통지 뒤 `character:stats`로 보낸다.
  const written =
    result.kind === 'applied' ? applyToVictim(deps, scene, victim, result.outcome) : undefined

  // 4. 통지(던지지 않는다) — 피해자 `magic:debuffReceived` → (문서 변경 시) `character:stats`(스펙 §3.6).
  if (isNoticed(rule, result) && debuffNoticeAnnouncesToRoom(input.notice)) {
    notifyVictimAndObservers(deps, scene, result)
  }
  if (written !== undefined) sendVictimStats(deps, scene, written)

  // 5. 시전자 되쓰기 → 응답.
  const character = writeBackCaster(deps, casterId, state, now)
  if (character === undefined) {
    return { succeeded: false, events: [...unveil.lead, liveMissingError(correlationId)] }
  }
  return {
    succeeded: result.kind === 'applied',
    events: [
      ...unveil.lead,
      buildDebuffCastEvent(input.spellName, victim.name, rule, result),
      characterStatsEvent(character, now),
    ],
  }
}

/**
 * 1. 피해자 조회·재조립과 실행 장면 조립. 피해자 라이브 엔트리나 등록 전투상태가 없으면 undefined.
 */
function prepareScene(
  deps: DebuffAtPlayerDeps,
  input: PlayerDebuffInput,
  target: { readonly characterId: string },
  unveil: CastUnveilResult,
):
  | {
      readonly scene: PlayerDebuffScene
      readonly victim: Character
      readonly victimState: PlayerCombatState
    }
  | undefined {
  const victimId = target.characterId
  const live = deps.liveRegistry.get(victimId)
  const victimState = live === undefined ? undefined : refreshCombatState(deps, live, input.now)
  if (live === undefined || victimState === undefined) return undefined
  const scene: PlayerDebuffScene = {
    input,
    state: unveil.state,
    casterRef: { characterId: input.casterId, name: unveil.live.character.name },
    victimRef: { characterId: victimId, name: live.character.name },
    logError: safeLogError(deps.logger),
  }
  return { scene, victim: live.character, victimState }
}

/**
 * 3. 반영 — 실행은 동기라 1단계에서 조회한 문서가 최신이다. 이혼대법이 시전자 목록 추가를 지시하면 시전자 등록
 * 상태의 `charmedPlayers`에 새 배열을 대입한다(되쓰기 앞, creature.c:762).
 *
 * @returns 등록한 새 피해자 문서(실명·공포·봉합구·백치술). 문서가 바뀌지 않았거나 되쓰기에 실패하면 undefined.
 */
function applyToVictim(
  deps: DebuffAtPlayerDeps,
  scene: PlayerDebuffScene,
  victim: Character,
  outcome: DebuffOutcome,
): Character | undefined {
  const { input, state, victimRef } = scene
  const victimId = victimRef.characterId
  const change = applyDebuffToPlayer(victim, input.rule.effect, outcome, input.now)
  const written = applyVictimChange(deps, scene, change)
  if (change.addCasterCharm) state.charmedPlayers = addPlayerCharm(state.charmedPlayers, victimId)
  return written
}

/** 4. 문서가 바뀐 피해자에게 `character:stats`를 보낸다(격리 — #248 D7, 다음 pulse까지 미루면 화면이 모른다). */
function sendVictimStats(
  deps: DebuffAtPlayerDeps,
  scene: PlayerDebuffScene,
  character: Character,
): void {
  const { input, victimRef, logError } = scene
  const victimId = victimRef.characterId
  isolateCall(
    logError,
    { casterId: input.casterId, victimId, step: 'victim-stats' },
    '디버프 PvP 피해자 stats 송신 실패',
    () => deps.sendToCharacter(victimId, characterStatsEvent(character, input.now)),
  )
}

/** 통지 대상 결과 — 적용 전부와 이혼대법 반탄(magic8.c:748-756). spell_fail은 시전자만 본다. */
function isNoticed(rule: DebuffCastRule, result: DebuffCastResult): boolean {
  if (result.kind === 'applied') return true
  return result.kind === 'resisted' && rule.effect === 'charm'
}

/**
 * 3. 반영 지시 적용 — 문서 변경은 격리하고(실패해도 시전자 응답은 나간다), 전투상태 필드는 등록 객체에 대입한다.
 *
 * @returns 등록한 새 피해자 문서. 문서 변경이 없거나 되쓰기에 실패하면 undefined.
 */
function applyVictimChange(
  deps: DebuffAtPlayerDeps,
  scene: PlayerDebuffScene,
  change: PlayerDebuffChange,
): Character | undefined {
  const { input, victimRef, logError } = scene
  const victimId = victimRef.characterId
  const { character, victimState } = change
  let written: Character | undefined
  if (character !== undefined) {
    isolateCall(
      logError,
      { casterId: input.casterId, victimId, step: 'victim-writeback' },
      '디버프 PvP 피해자 되쓰기 실패',
      () => {
        written = writeBackVictimDoc(deps, victimId, character, input.now, logError)
      },
    )
  }
  if (victimState !== undefined) assignVictimState(deps, victimId, victimState, logError)
  return written
}

/** 등록 전투상태 필드 재대입(가변 carve-out) — 혼동 대기 덮어쓰기(D10), 이혼대법 매혹 만료 시각. */
export function assignVictimState(
  deps: DebuffAtPlayerDeps,
  victimId: string,
  victimState: NonNullable<PlayerDebuffChange['victimState']>,
  logError: SafeLogError,
): void {
  const registered = deps.combatRegistry.get(victimId)
  if (registered === undefined) {
    logError({ victimId }, '디버프 PvP 피해자 전투상태 반영: 등록 상태 없음')
    return
  }
  if (victimState.nextAttackAt !== undefined) registered.nextAttackAt = victimState.nextAttackAt
  if (victimState.nextCastAt !== undefined) registered.nextCastAt = victimState.nextCastAt
  if (victimState.charmedUntil !== undefined) registered.charmedUntil = victimState.charmedUntil
}

/**
 * 피해자 문서 되쓰기 — 새 문서를 등록 → 재조립(PBLIND·PFEARS·PSILNC 합성) → 마킹. `character:stats` 송신은 통지
 * 뒤에 따로 한다(스펙 §3.6 순서).
 *
 * @returns 등록한 문서. 라이브 엔트리가 없으면 undefined.
 */
export function writeBackVictimDoc(
  deps: DebuffAtPlayerDeps,
  victimId: string,
  character: Character,
  now: number,
  logError: SafeLogError,
): Character | undefined {
  const relive = deps.liveRegistry.get(victimId)
  if (relive === undefined) {
    logError({ victimId }, '디버프 PvP 피해자 되쓰기: 라이브 엔트리 없음')
    return undefined
  }
  const nextLive = { ...relive, character }
  deps.liveRegistry.register(nextLive)
  refreshCombatState(deps, nextLive, now)
  deps.markCharacterDirty(victimId, character)
  return character
}

/**
 * 4. 피해자 `magic:debuffReceived`(magic3.c:796, magic8.c:276·408·541·754·760, magic7.c:510) → 관찰자
 * `magic:debuffObserved`(시전자·피해자 제외, 둘 중 하나라도 못 보는 관찰자 제외). 피해자가 시전자를 못 보면 actor는
 * null이다.
 */
function notifyVictimAndObservers(
  deps: DebuffAtPlayerDeps,
  scene: PlayerDebuffScene,
  result: DebuffCastResult,
): void {
  const { casterRef, victimRef, logError, input } = scene
  const { rule, spellName } = input
  const casterId = casterRef.characterId
  const victimId = victimRef.characterId
  const resisted = result.kind === 'resisted'
  const expLoss = result.kind === 'applied' ? result.outcome.expLoss : undefined
  const logFields = { casterId, victimId }
  isolateCall(
    logError,
    { ...logFields, step: 'debuff-received' },
    '디버프 PvP 피해자 통지 실패',
    () =>
      deps.sendToCharacter(victimId, {
        type: 'magic:debuffReceived',
        actor: actorRefFor(deps.resolveActorFlags, casterRef, victimId),
        spellName,
        effect: rule.effect,
        resisted,
        ...(expLoss === undefined ? {} : { expLoss }),
      }),
  )
  broadcastToObservers(deps, input.room, casterId, {
    observed: (name) =>
      buildDebuffObservedEvent(
        { characterId: casterId, name },
        spellName,
        rule,
        victimRef.name,
        resisted,
      ),
    killed: false,
    alsoExclude: [victimId],
    subjectIds: [victimId],
    logFields,
  })
}
