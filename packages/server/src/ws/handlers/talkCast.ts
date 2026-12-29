import {
  bonusOf,
  SPELL_NO,
  type Character,
  type CreatureInstance,
  type OspellEntry,
  type RoomNode,
  type ServerEvent,
  type TalkActorAction,
  type TalkSeenAction,
} from 'shared'
import { applyVitals } from '../../combat/applyVitals.js'
import { toCombatant } from '../../combat/combatant.js'
import { createDamageLedger } from '../../combat/enmity.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { BuffCastRule } from '../../magic/buffSpells.js'
import { castBuff } from '../../magic/castBuff.js'
import { castContextOf } from '../../magic/castContext.js'
import { castDebuff } from '../../magic/castDebuff.js'
import { toCaster, type Caster } from '../../magic/caster.js'
import { castOffensiveAt, type CastOffensiveResult } from '../../magic/castOffensive.js'
import { castSupport, type SupportCastResult } from '../../magic/castSupport.js'
import type { DebuffOutcome } from '../../magic/debuffEffects.js'
import { applyDebuffToPlayer } from '../../magic/debuffPlayerEffects.js'
import type { DebuffCastRule } from '../../magic/debuffSpells.js'
import { isBuffActive } from '../../magic/spellDuration.js'
import type { SupportSpell } from '../../magic/supportSpells.js'
import { planTalkCast, shouldApologize, type TalkCastBranch } from '../../talk/monsterCast.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { isTeleportResisted, pickTeleportRoom, teleportCandidates } from '../../world/teleport.js'
import { applyBuffEffect } from '../applyBuffEffect.js'
import { applySupportEffect } from '../applySupportEffect.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { isolateCall, safeLogError, type SafeLogError } from '../isolate.js'
import { notifyPlayerDeath, type PlayerDeathTarget } from '../playerDeathNotice.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { destinationMissingError } from '../relocateByTeleport.js'
import { makeErrorEvent } from '../serverEvent.js'
import { TARGET_STATE_MISSING_MESSAGE, writeBackVitals } from './attackCommon.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'
import { assignVictimState, writeBackVictimDoc } from './debuffAtPlayer.js'
import { deferTeleport } from './talkCastTeleport.js'

/**
 * 대화 주문 행동 실행기 — 키워드 응답 뒤 몬스터가 대화한 플레이어에게 주문을 건다(원본 `talk_action` case 3,
 * command8.c:928-968). 몬스터를 시전자로 세워 플레이어 시전과 같은 실행 코어와 대상 반영기를 부른다.
 *
 * 순서: 몬스터 MP 기억 → `planTalkCast` 판정 → 갈래 실행 → MP가 그대로면 사과(`shouldApologize`).
 *
 * - 몬스터에서 바뀌는 것은 MP뿐이다. 투명 해제(D9)·발광 플래그(D10)·적대 등록(D12)은 하지 않는다.
 * - spell_fail 실패·마법사 전용 차단은 원본이 시전자에게만 알려 아무도 보지 못한다. 출력하지 않는다.
 * - 관찰자 결과에는 수치를 싣지 않는다. 관찰자 통지와 본인 응답 송신은 호출자(대화 핸들러)가 한다.
 * - 플레이어가 죽으면 사망 처리를, 축지법이 성공하면 이동을 `afterResponse`로 미룬다. 호출자가 응답을 먼저 보낸 뒤
 *   부른다.
 */

/** 실행기가 읽는 seam — 실행 코어·대상 반영기·사망 통지. */
export type TalkCastDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'combatRegistry'
  | 'markCharacterDirty'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'resolveSightTraits'
  | 'resolveKnownRoom'
  | 'currentHour'
  | 'rng'
  | 'logger'
  | 'fireCreatureDeath'
  | 'firePlayerDeath'
  | 'presence'
  | 'pvp'
  | 'spellWorld'
>

/** 주문 행동 한 건의 장면. */
export interface TalkCastScene {
  /** 대화한 플레이어 — 항상 주문의 대상이다(D4). */
  readonly actorId: string
  /** 은신을 푼 뒤의 라이브 엔트리. */
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly creature: CreatureInstance
  /** 은신 해제 뒤 합성한 플레이어 flags. */
  readonly flags: string
  readonly now: number
}

/** 주문 행동의 결과. 출력이 없으면 `trailing`만 빈 배열로 둔다. */
export interface TalkCastOutcome {
  /** 본인 `talk:replied`의 행동. */
  readonly actor?: TalkActorAction
  /** 관찰자 `talk:observed`의 행동. */
  readonly seen?: TalkSeenAction
  /** `talk:replied` 뒤에 붙일 본인 이벤트. */
  readonly trailing: readonly ServerEvent[]
  /** 관찰자 통지를 보낸 뒤 부를 은둔법 concealed 방송 — 먼저 나가면 관찰자가 사라진 사람의 대화를 받는다. */
  readonly afterObserved?: () => void
  /** 응답을 보낸 뒤 부를 사망 처리 또는 축지법 이동(D14). */
  readonly afterResponse?: () => void
}

type CastAction = Extract<TalkActorAction, { kind: 'cast' }>
type SeenCastAction = Extract<TalkSeenAction, { kind: 'cast' }>

/** 갈래 함수들이 공유하는 값. */
interface CastRun {
  readonly deps: TalkCastDeps
  readonly scene: TalkCastScene
  readonly caster: Caster
  readonly spellName: string
  readonly logError: SafeLogError
}

/** 기록된 사망 — 실행 코어가 사망 seam 자리에서 넘긴 인자다. */
type RecordedDeath = Pick<PlayerDeathTarget, 'state' | 'room' | 'now'>

const NO_OUTPUT: TalkCastOutcome = { trailing: [] }

/** 시전 성립 결과 — 본인과 관찰자가 볼 행동을 함께 만든다. */
function castOutcome(
  spellName: string,
  result: CastAction['result'],
  seen: SeenCastAction['result'],
  trailing: readonly ServerEvent[] = [],
): TalkCastOutcome {
  return {
    actor: { kind: 'cast', spellName, result },
    seen: { kind: 'cast', spellName, result: seen },
    trailing,
  }
}

/** 지원 주문 실행 코어 — 플레이어가 대상이라 자기 시전이 아니다. */
function castSupportAtPlayer(
  { deps, scene, caster }: CastRun,
  spell: SupportSpell,
): SupportCastResult {
  const { creature, room } = scene
  const ctx = { rng: deps.rng, room, delivery: 'cast' as const }
  return castSupport(caster, bonusOf(creature.piety), spell, ctx, false)
}

/** 축지법을 뺀 지원 6종. 반영기가 마킹과 stats 송신까지 한다. */
function runSupport(run: CastRun, spell: SupportSpell): TalkCastOutcome {
  const { deps, scene, spellName } = run
  const { actorId, creature, now } = scene
  const result = castSupportAtPlayer(run, spell)
  if (result.kind === 'failed') return NO_OUTPUT
  const { effect } = result
  if (!applySupportEffect(deps, actorId, effect, now, creature.instanceId)) return NO_OUTPUT
  return castOutcome(spellName, { kind: 'support', effect }, { kind: 'support' })
}

/**
 * 축지법 — 목적지와 저항은 몬스터 레벨로 본다(D5). 갈 방이 없으면 도력을 쓰기 전에 내부 오류로 끝낸다(D3). 저항은
 * 본인에게만 알리고(D7), 성공하면 이동을 응답 뒤로 미룬다(D14).
 */
function runTeleport(run: CastRun, spell: SupportSpell): TalkCastOutcome {
  const { deps, scene, spellName } = run
  const { actorId, live, creature, room, flags } = scene
  const { level: casterLevel, name: creatureName } = creature
  const candidates = teleportCandidates(deps.spellWorld.rooms(), casterLevel)
  if (candidates.length === 0) return { trailing: [destinationMissingError()] }
  const cast = castSupportAtPlayer(run, spell)
  if (cast.kind === 'failed') return NO_OUTPUT

  const targetLevel = live.character.level
  if (isTeleportResisted({ casterLevel, targetLevel, targetFlags: flags })) {
    const effect = { kind: 'teleport' as const, resisted: true }
    return {
      actor: { kind: 'cast', spellName, result: { kind: 'support', effect } },
      trailing: [],
    }
  }
  const destination = pickTeleportRoom(candidates, deps.rng)
  if (destination === undefined) return { trailing: [destinationMissingError()] }
  return {
    ...castOutcome(spellName, { kind: 'support', effect: cast.effect }, { kind: 'support' }),
    afterResponse: deferTeleport(deps, { actorId, creatureName, source: room, destination }),
  }
}

/**
 * 버프 13종과 발광. 발광은 원본이 시전자 자신에게 걸므로 MP만 쓰고 결과 문서를 버린다(D10). 은둔법 전투 중 거부는
 * 원본이 시전자 이름으로 적을 찾아 몬스터에게 걸리지 않으므로 `inCombat`은 항상 false다.
 */
function runBuff({ deps, scene, caster, spellName }: CastRun, rule: BuffCastRule): TalkCastOutcome {
  const { actorId, live, creature, room, now } = scene
  const ctx = { now, delivery: 'cast' as const, room, rng: deps.rng, inCombat: false }
  const result = castBuff(caster, rule, live.character, ctx)
  if (result.kind !== 'applied') return NO_OUTPUT

  const { effect } = rule
  if (effect === 'light') return castOutcome(spellName, { kind: 'light' }, { kind: 'light' })

  // 이미 투명했으면 못 보는 관찰자 목록에 없으므로 concealed는 이름만 샌다(executeBuffSpell.ts 선례).
  const wasInvisible = isBuffActive(live.character, SPELL_NO.SINVIS, now)
  if (!applyBuffEffect(deps, actorId, result.target, now, creature.instanceId)) return NO_OUTPUT
  const outcome = castOutcome(spellName, { kind: 'buff', effect }, { kind: 'buff', effect })
  if (effect !== 'invisibility' || wasInvisible) return outcome
  const conceal = () =>
    deps.presence.broadcastVisibility(room, { characterId: actorId }, 'concealed', 'invisibleTo')
  return { ...outcome, afterObserved: conceal }
}

/** 되쓰기를 격리해 실행하고, 문서를 썼으면 응답 뒤에 붙일 stats를 돌려준다. */
function statsAfterWrite(
  { scene, logError }: CastRun,
  step: string,
  write: () => Character | undefined,
): readonly ServerEvent[] {
  const { actorId, creature, now } = scene
  const trailing: ServerEvent[] = []
  isolateCall(logError, { actorId, creature: creature.name, step }, '대화 주문 되쓰기 실패', () => {
    const written = write()
    if (written !== undefined) trailing.push(characterStatsEvent(written, now))
  })
  return trailing
}

/** 디버프 결과를 플레이어에게 쓴다. 문서가 바뀌었으면(공포) 응답 뒤에 붙일 stats를 돌려준다. */
function reflectDebuff(
  run: CastRun,
  rule: DebuffCastRule,
  state: PlayerCombatState,
  outcome: DebuffOutcome,
): readonly ServerEvent[] {
  const { deps, scene, logError } = run
  const { actorId, live, now } = scene
  // HP·도력의 정본은 전투상태다. 문서에 먼저 얹어야 낡은 HP를 저장하거나 보내지 않는다.
  const current = applyVitals(live.character, state)
  const { character, victimState } = applyDebuffToPlayer(current, rule.effect, outcome, now)
  const trailing =
    character === undefined
      ? []
      : statsAfterWrite(run, 'debuff-writeback', () =>
          writeBackVictimDoc(deps, actorId, character, now, logError),
        )
  if (victimState !== undefined) assignVictimState(deps, actorId, victimState, logError)
  return trailing
}

/**
 * 혼동·공포. 플레이어 전투상태가 없으면 undefined다.
 *
 * 실명은 게이트가 SUB_DM 미만 몬스터를 막는다. 그 이상 직업의 대화 몬스터는 없고 와이어에도 실명이 없어, 코어를
 * 부르지 않고 게이트에 막힌 것처럼 사과로 끝낸다.
 */
function runDebuff(run: CastRun, rule: DebuffCastRule): TalkCastOutcome | undefined {
  const { deps, scene, caster, spellName } = run
  const { effect } = rule
  if (effect !== 'befuddle' && effect !== 'fear') return NO_OUTPUT

  const victimState = refreshCombatState(deps, scene.live, scene.now)
  if (victimState === undefined) return undefined
  const result = castDebuff(caster, rule, toCombatant(victimState), {
    rng: deps.rng,
    delivery: 'cast',
    targetExperience: scene.live.character.experience,
  })
  if (result.kind !== 'applied') return NO_OUTPUT
  const trailing = reflectDebuff(run, rule, victimState, result.outcome)
  return castOutcome(spellName, { kind: 'debuff', effect }, { kind: 'debuff', effect }, trailing)
}

/** 공격 주문 실행 코어 — 일회용 원장을 넘기고, 사망 seam 자리에는 기록만 하는 클로저를 넘겨 응답 뒤로 미룬다. */
function castAtPlayer(
  { deps, scene, caster }: CastRun,
  victimState: PlayerCombatState,
  spellNo: number,
  osp: OspellEntry,
): { readonly result: CastOffensiveResult; readonly death: RecordedDeath | undefined } {
  const { creature, room, now } = scene
  let death: RecordedDeath | undefined
  const ctx = castContextOf(
    {
      rng: deps.rng,
      room,
      now,
      fireCreatureDeath: deps.fireCreatureDeath,
      firePlayerDeath: (state: PlayerCombatState, deathRoom: RoomNode, deathNow: number) => {
        death = { state, room: deathRoom, now: deathNow }
      },
      ledger: createDamageLedger(),
    },
    'cast',
  )
  const target = toCombatant(victimState)
  const result = castOffensiveAt(caster, creature.instanceId, target, spellNo, osp, ctx)
  return { result, death }
}

/** 생존한 플레이어의 HP를 문서에 쓰고 응답 뒤에 붙일 stats를 돌려준다. */
function reflectDamage(run: CastRun, state: PlayerCombatState): readonly ServerEvent[] {
  const { deps, scene, logError } = run
  const { actorId } = scene
  return statsAfterWrite(run, 'damage-writeback', () => {
    const written = writeBackVitals(deps, actorId, state)
    if (written === undefined) logError({ actorId }, '대화 주문 피해 되쓰기: 라이브 엔트리 없음')
    return written
  })
}

/** 몬스터 처치 사망 통지 — 사망 seam을 이 몬스터의 클로저로 감싸 한 번만 부른다. */
function deathNotifier({ deps, scene, logError }: CastRun, death: RecordedDeath): () => void {
  const { actorId, creature } = scene
  return () =>
    notifyPlayerDeath(
      { ...deps.pvp, firePlayerDeath: (d, r, n) => deps.firePlayerDeath(d, r, n, creature) },
      { characterId: actorId, ...death, creatureKillerName: creature.name },
      logError,
      'talk-cast',
    )
}

/** 공격 7종 — 적대·전투를 시작하지 않는다(D12). 플레이어 전투상태가 없으면 undefined다. */
function runOffensive(
  run: CastRun,
  { spellNo, osp }: Extract<TalkCastBranch, { kind: 'offensive' }>,
): TalkCastOutcome | undefined {
  const { deps, scene, spellName } = run
  const victimState = refreshCombatState(deps, scene.live, scene.now)
  if (victimState === undefined) return undefined
  const { result, death } = castAtPlayer(run, victimState, spellNo, osp)
  if (result.kind !== 'hit') return NO_OUTPUT

  const { dmg: damage, died } = result.outcome
  const trailing = death === undefined ? reflectDamage(run, victimState) : []
  const hit = castOutcome(
    spellName,
    { kind: 'offensive', damage, died },
    { kind: 'offensive', died },
    trailing,
  )
  return death === undefined ? hit : { ...hit, afterResponse: deathNotifier(run, death) }
}

/** 갈래 실행. undefined는 플레이어 전투상태가 없다는 불변식 위반이다(코어를 부르기 전). */
function runBranch(run: CastRun, branch: TalkCastBranch): TalkCastOutcome | undefined {
  switch (branch.kind) {
    case 'support':
      return runSupport(run, branch.spell)
    case 'buff':
    case 'light':
      return runBuff(run, branch.rule)
    case 'debuff':
      return runDebuff(run, branch.rule)
    case 'offensive':
      return runOffensive(run, branch)
  }
}

/** 전투상태 없음 — 로그를 남기고 내부 오류만 돌려준다. 사과하지 않는다. */
function stateMissing({ scene, spellName, logError }: CastRun): TalkCastOutcome {
  const { actorId, creature } = scene
  logError({ actorId, creature: creature.name, spellName }, '대화 주문 대상 전투상태 없음')
  return { trailing: [makeErrorEvent('internal', TARGET_STATE_MISSING_MESSAGE)] }
}

/** 몬스터의 주문 행동을 실행한다(command8.c:928-968). 직접 송신하는 것은 반영기의 stats뿐이다. */
export function executeTalkCast(
  deps: TalkCastDeps,
  scene: TalkCastScene,
  spellName: string,
): TalkCastOutcome {
  const { actorId, live, creature, room, flags } = scene
  const caster = toCaster(creature)
  const mpBefore = creature.mpcur
  const plan = planTalkCast({
    spellName,
    creature,
    caster,
    playerId: actorId,
    playerName: live.character.name,
    playerFlags: flags,
    playerClass: live.character.class,
    room,
  })
  if (plan.kind === 'none' || plan.kind === 'unported') return NO_OUTPUT
  if (plan.kind === 'refused') return { actor: { kind: 'castRefused' }, trailing: [] }

  const run = { deps, scene, caster, spellName, logError: safeLogError(deps.logger) }
  if (plan.kind === 'execute' && plan.branch.kind === 'support') {
    // 후보 방이 없으면 도력이 그대로라 사과 판정까지 가지 않고 끝낸다.
    const { spell } = plan.branch
    if (spell.effect.kind === 'teleport') return runTeleport(run, spell)
  }
  const outcome = plan.kind === 'blocked' ? NO_OUTPUT : runBranch(run, plan.branch)
  if (outcome === undefined) return stateMissing(run)
  return shouldApologize(plan.spellNo, mpBefore, creature.mpcur)
    ? { actor: { kind: 'castApology' }, trailing: [] }
    : outcome
}
