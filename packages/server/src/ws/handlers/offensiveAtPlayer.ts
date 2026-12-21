import type { Character, RoomNode, ServerEvent } from 'shared'
import { toCombatant } from '../../combat/combatant.js'
import { createDamageLedger } from '../../combat/enmity.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { toCaster } from '../../magic/caster.js'
import { castContextOf, type SpellDelivery } from '../../magic/castContext.js'
import { castOffensiveAt, type CastOffensiveResult } from '../../magic/castOffensive.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { isolateCall, safeLogError, type SafeLogError } from '../isolate.js'
import { actorRefFor, broadcastToObservers, type ActorRef } from '../observerBroadcast.js'
import { notifyPlayerDeath } from '../playerDeathNotice.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError, writeBackCaster } from '../writeBackCaster.js'
import { TARGET_STATE_MISSING_MESSAGE, writeBackVitals } from './attackCommon.js'
import { buildMagicCastEvent, type CastExecution } from './castEvents.js'
import type { CastUnveilResult } from './castUnveil.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import type { OffensiveExecutionResult, OffensiveSpellRef } from './executeOffensiveSpell.js'

/**
 * 공격 주문의 사람 대상 실행(pvp-spell-debuff-opening 스펙 §3.2·§3.6, D11) — `executeOffensiveSpell`이 시전자
 * 전투상태를 등록한 직후 위임한다. PvP 게이트(`ws/spellPvpGate.ts`)는 호출자가 이미 통과시켰다. 근접 사람 대상
 * 실행(`attackPlayer.ts`)의 구조를 따른다.
 *
 * 순서:
 *   1. 피해자 전투상태 재조립(`refreshCombatState`) — PRMAGI(보마진)·레벨을 최신 문서에서 다시 파생하고 hp·mp·
 *      대기시간은 이어받는다. 등록 상태가 없으면 `[...해제 선두, error{internal}]`.
 *   2. 실행 코어 `castOffensiveAt`(마나 차감 → spell_fail → 피해·PRMAGI, magic1.c:1086-1121). 몬스터 원장 라우터를
 *      건드리지 않게 일회용 원장을 넘기고(원본도 사람 대상은 원장·적대·성장이 없다 :1127-1132), 사망 seam 자리에는
 *      `{dead, room, now}`를 기록만 하는 클로저를 넘긴다(#248 P5·D11).
 *   3. 명중이면 피해자 `magic:pvpReceived` → 관찰자 `magic:pvpObserved`(시전자·피해자 제외, 피해자를 못 보는 관찰자
 *      제외). spell_fail·tier5 차단은 원본도 시전자에게만 출력한다.
 *   4. 생존: 명중이면 피해자 되쓰기(`writeBackVitals` → `character:stats`, 격리) → 시전자 되쓰기 → 응답 반환.
 *      처치: 시전자 되쓰기(격리) → 응답 이벤트와 `afterResponse`(PvP 사망 통지)를 돌려준다. 최외곽 핸들러가 응답을
 *      먼저 push하고 `afterResponse`를 부른다(D11 — 반환 이벤트는 핸들러 종료 뒤 송신되어 시전자가 피해자 퇴장을
 *      처치 결과보다 먼저 보게 된다).
 *
 * 시전자 재조회 실패는 기존 internal 응답이다. 처치 갈래의 피해자 사망 처리는 그 실패와 무관하게 실행된다
 * (#248 D18 — 피해자 HP가 이미 1 미만이라 건너뛰면 사망 처리 없이 방에 남는다).
 */

/** 실행기가 읽는 seam — 재조립·실행 코어·통지·되쓰기·PvP 사망 통지. */
export type OffensiveAtPlayerDeps = Pick<
  CastHandlerDeps,
  | 'combatRegistry'
  | 'liveRegistry'
  | 'markCharacterDirty'
  | 'rng'
  | 'fireCreatureDeath'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'resolveSightTraits'
  | 'currentHour'
  | 'logger'
  | 'pvp'
  | 'firePvpDeath'
>

/** 실행 입력 — `OffensiveExecutionInput`에서 사람 대상 실행이 읽는 필드. */
export interface PlayerOffensiveInput {
  readonly casterId: string
  readonly room: RoomNode
  readonly now: number
  readonly correlationId: string | undefined
  readonly spell: OffensiveSpellRef
  readonly delivery: SpellDelivery
}

/** 기록된 사망 — 실행 코어가 사망 seam 자리에서 넘긴 인자 그대로다. */
interface RecordedDeath {
  readonly dead: PlayerCombatState
  readonly room: RoomNode
  readonly now: number
}

/** 실행 장면 — 단계 함수들이 공유하는 값. */
interface PlayerCastScene {
  readonly input: PlayerOffensiveInput
  /** 시전자 등록 전투상태(실행이 in-place로 갱신한다). */
  readonly state: PlayerCombatState
  readonly unveil: CastUnveilResult
  readonly casterRef: ActorRef
  readonly victimRef: ActorRef
  readonly logError: SafeLogError
}

export function executeOffensiveAtPlayer(
  deps: OffensiveAtPlayerDeps,
  input: PlayerOffensiveInput,
  target: { readonly characterId: string },
  unveil: CastUnveilResult,
): OffensiveExecutionResult {
  const { casterId, now, correlationId } = input
  const victimId = target.characterId
  // 1. 피해자 재조립 — 게이트가 등록 상태를 확인했으므로 undefined는 불변식 위반이다.
  const victim = deps.liveRegistry.get(victimId)
  const victimState = victim === undefined ? undefined : refreshCombatState(deps, victim, now)
  if (victim === undefined || victimState === undefined) {
    const error = makeErrorEvent('internal', TARGET_STATE_MISSING_MESSAGE, correlationId)
    return { succeeded: false, events: [...unveil.lead, error] }
  }

  const scene: PlayerCastScene = {
    input,
    state: unveil.state,
    unveil,
    casterRef: { characterId: casterId, name: unveil.live.character.name },
    victimRef: { characterId: victimId, name: victim.character.name },
    logError: safeLogError(deps.logger),
  }
  // 2. 실행 코어 — 사망 seam은 기록만 한다.
  const { result, death } = castAtVictim(deps, scene, victimState)
  const execution: CastExecution = { kind: 'player', victim: scene.victimRef, result }

  // 3. 피해자·관찰자 통지 — 명중에서만.
  if (result.kind === 'hit') notifyVictimAndObservers(deps, scene, result.outcome)

  if (death === undefined) return finishSurvived(deps, scene, victimState, execution)
  return finishKilled(deps, scene, execution, death)
}

/** 2. 실행 코어 — 일회용 원장과 사망 기록 클로저를 넘긴다(#248 P5·D11). */
function castAtVictim(
  deps: OffensiveAtPlayerDeps,
  scene: PlayerCastScene,
  victimState: PlayerCombatState,
): { readonly result: CastOffensiveResult; readonly death: RecordedDeath | undefined } {
  const { casterId, room, now, spell, delivery } = scene.input
  let death: RecordedDeath | undefined
  const ctx = castContextOf(
    {
      rng: deps.rng,
      room,
      now,
      fireCreatureDeath: deps.fireCreatureDeath,
      firePlayerDeath: (dead: PlayerCombatState, deathRoom: RoomNode, deathNow: number) => {
        death = { dead, room: deathRoom, now: deathNow }
      },
      ledger: createDamageLedger(),
    },
    delivery,
  )
  const caster = toCaster(scene.state)
  const target = toCombatant(victimState)
  const result = castOffensiveAt(caster, casterId, target, spell.spellNo, spell.osp, ctx)
  return { result, death }
}

/**
 * 3. 피해자 `magic:pvpReceived`(magic1.c:1249-1250) → 관찰자 `magic:pvpObserved`(:1138-1139·:1259-1260). 관찰자의
 * 사망 방 `world:room`은 PvP 사망 통지가 보내므로 `killed`는 항상 false다.
 */
function notifyVictimAndObservers(
  deps: OffensiveAtPlayerDeps,
  scene: PlayerCastScene,
  outcome: { readonly dmg: number; readonly died: boolean },
): void {
  const { casterRef, victimRef, logError } = scene
  const { spellName } = scene.input.spell
  const casterId = casterRef.characterId
  const victimId = victimRef.characterId
  const logFields = { casterId, victimId }
  isolateCall(logError, { ...logFields, step: 'pvp-received' }, '주문 PvP 피해자 통지 실패', () =>
    deps.sendToCharacter(victimId, {
      type: 'magic:pvpReceived',
      actor: actorRefFor(deps.resolveActorFlags, casterRef, victimId),
      spellName,
      damage: outcome.dmg,
      died: outcome.died,
    }),
  )
  broadcastToObservers(deps, scene.input.room, casterId, {
    observed: (name) => ({
      type: 'magic:pvpObserved',
      actor: { characterId: casterId, name },
      target: victimRef,
      spellName,
      died: outcome.died,
    }),
    killed: false,
    alsoExclude: [victimId],
    subjectIds: [victimId],
    logFields,
  })
}

/** 4. 생존 갈래 — (명중이면) 피해자 되쓰기(격리) → 시전자 되쓰기 → 응답. */
function finishSurvived(
  deps: OffensiveAtPlayerDeps,
  scene: PlayerCastScene,
  victimState: PlayerCombatState,
  execution: CastExecution,
): OffensiveExecutionResult {
  const { input, unveil, logError, victimRef } = scene
  const victimId = victimRef.characterId
  if (execution.result.kind === 'hit') {
    isolateCall(
      logError,
      { casterId: input.casterId, victimId, step: 'victim-writeback' },
      '주문 PvP 피해자 되쓰기 실패',
      () => writeBackVictim(deps, victimId, victimState, input.now, logError),
    )
  }
  const character = writeBackCaster(deps, input.casterId, scene.state, input.now)
  if (character === undefined) {
    return { succeeded: false, events: [...unveil.lead, liveMissingError(input.correlationId)] }
  }
  return {
    succeeded: execution.result.kind === 'hit',
    events: casterEvents(scene, execution, character),
  }
}

/**
 * 생존 피해자 되쓰기 — 재조회한 최신 문서에 전투상태 hp·mp를 얹어 등록·마킹하고 `character:stats`를 보낸다
 * (#248 D7과 같은 이유 — 다음 pulse까지 미루면 피해자 화면이 맞은 사실을 모른다).
 */
function writeBackVictim(
  deps: OffensiveAtPlayerDeps,
  victimId: string,
  victimState: PlayerCombatState,
  now: number,
  logError: SafeLogError,
): void {
  const character = writeBackVitals(deps, victimId, victimState)
  if (character === undefined) {
    logError({ victimId }, '주문 PvP 피해자 되쓰기: 라이브 엔트리 없음')
    return
  }
  deps.sendToCharacter(victimId, characterStatsEvent(character, now))
}

/**
 * 4. 처치 갈래 — 시전자 되쓰기(격리) 뒤 응답과 지연 사망 통지를 돌려준다. 되쓰기 실패·예외면 로그를 남기고
 * `[...해제 선두, error{internal}]`을 응답으로 쓴다. 어느 경우에도 던지지 않아 사망 통지가 실행된다(#248 D18).
 */
function finishKilled(
  deps: OffensiveAtPlayerDeps,
  scene: PlayerCastScene,
  execution: CastExecution,
  death: RecordedDeath,
): OffensiveExecutionResult {
  const { input, unveil, logError, victimRef } = scene
  const { casterId } = input
  let character: Character | undefined
  try {
    character = writeBackCaster(deps, casterId, scene.state, input.now)
    if (character === undefined)
      logError({ casterId }, '주문 PvP 처치 갈래: 시전자 라이브 엔트리 없음')
  } catch (err) {
    logError({ err, casterId, step: 'caster-writeback' }, '주문 PvP 처치 갈래 시전자 되쓰기 실패')
  }
  const deathAt = { state: death.dead, room: death.room, now: death.now }
  const afterResponse = (): void =>
    notifyPlayerDeath(
      { ...deps.pvp, firePlayerDeath: (d, r, n) => deps.firePvpDeath(d, r, n, casterId) },
      { characterId: victimRef.characterId, ...deathAt, killerId: casterId },
      logError,
      'pvp',
    )
  if (character === undefined) {
    const events = [...unveil.lead, liveMissingError(input.correlationId)]
    return { succeeded: false, events, afterResponse }
  }
  return { succeeded: true, events: casterEvents(scene, execution, character), afterResponse }
}

/** 시전자 응답 — `[...해제 선두, magic:cast, character:stats]`. 사람 처치의 방 뷰는 PvP 사망 통지가 보낸다. */
function casterEvents(
  scene: PlayerCastScene,
  execution: CastExecution,
  character: Character,
): readonly ServerEvent[] {
  return [
    ...scene.unveil.lead,
    buildMagicCastEvent(scene.input.spell.spellName, execution),
    characterStatsEvent(character, scene.input.now),
  ]
}
