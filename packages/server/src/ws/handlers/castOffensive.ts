import type { CastHandlerDeps } from './combatHandlerDeps.js'
import {
  type Character,
  spellByNo,
  type ClientCommand,
  type CreatureInstance,
  type OspellEntry,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { projectRoomView } from '../../world/roomView.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { toCombatant } from '../../combat/combatant.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { toCaster } from '../../magic/caster.js'
import { castOffensiveAt, castOffensiveSelf } from '../../magic/castOffensive.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { applyRealmGrowth } from '../../magic/realmGrowth.js'
import { checkCasterGates, resolveCastTarget } from '../castGates.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { notifyContributors } from '../notifyContributors.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import { withOpenerAwards } from '../withOpenerAwards.js'
import { buildMagicCastEvent, buildMagicObservedEvent, type CastExecution } from './castEvents.js'
import { castUnveil } from './castUnveil.js'
import { withLead } from '../invisibilityRelease.js'

import type { CastGateResult, CastTargetResult, CastTargetSelector } from '../castGates.js'
import type { CastUnveilResult } from './castUnveil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'

interface OffensiveInput {
  readonly command: Extract<ClientCommand, { type: 'progress:cast' }>
  readonly casterId: string
  readonly live: LiveCharacter
  readonly flags: string
  readonly room: RoomNode
  readonly now: number
  readonly registered: PlayerCombatState | undefined
  readonly selector: CastTargetSelector
}
type OffensiveSpell = Extract<CastGateResult, { kind: 'offensive' }>
/** 몬스터 대상 실행 — 오프너 범위 수집기를 이 호출에만 켜고 수령자 id를 `end()` 전에 복사한다. */
function castAtCreature(
  deps: CastHandlerDeps,
  state: PlayerCombatState,
  casterId: string,
  creature: CreatureInstance,
  cast: { readonly spellNo: number; readonly osp: OspellEntry },
  scene: { readonly room: RoomNode; readonly now: number },
): CastExecution {
  // 원장은 이 몬스터 전용이어야 한다(creatureLedgers.ts 헤더). 수집기는 이 호출에만 켠다.
  const { value: result, awardedIds } = withOpenerAwards(deps, () =>
    castOffensiveAt(toCaster(state), casterId, toCombatant(creature), cast.spellNo, cast.osp, {
      rng: deps.rng,
      room: scene.room,
      now: scene.now,
      fireCreatureDeath: deps.fireCreatureDeath,
      firePlayerDeath: deps.firePlayerDeath,
      ledger: deps.ledgers.for(creature.instanceId),
      gated: true,
    }),
  )
  // 기여자 통지 — 처치 시 사망 seam이 등록한 최신 문서로 시전자 외 수령자에게 1회씩(시전자는 응답으로 받는다).
  notifyContributors(deps, awardedIds, casterId, scene.now)
  return { kind: 'creature', creature, result }
}

export function createCastOffensive(deps: CastHandlerDeps) {
  return (input: OffensiveInput, spellGate: OffensiveSpell) => {
    const { live, flags, registered, command, casterId, now, room, selector } = input
    // 전투상태 순수 조립 — 진행 중 전투의 hp·mp·대기시간은 등록 상태에서 이어받는다. 등록은 게이트 뒤다.
    const assembled = assemblePlayerCombatState(
      live,
      flags,
      registered === undefined ? undefined : toCarry(registered),
    )

    // 사전 게이트 ⑦·⑧(부작용 없음) — 조립된 시전자의 class·MP·습득을 본다.
    const gate = checkCasterGates(toCaster(assembled), spellGate.spellNo, spellGate.osp)
    if (!gate.ok) return makeErrorEvent('rule_rejected', gate.message, command.id)

    // 투명 해제(#229, magic1.c:846) — ⑦·⑧ 통과 직후·대상 해석 전. 이후 단계는 해제 뒤 flags·재조립 state를 쓰고,
    //    활성 해제였으면 응답(대상 거부 포함) 첫 자리에 `world:unveiled`가 붙는다.
    const unveil = castUnveil(deps, {
      casterId,
      live,
      flags,
      state: assembled,
      registered,
      now,
      cause: 'offensive',
    })
    const spellName = spellByNo(gate.spellNo)?.koreanName
    if (spellName === undefined) {
      const internal = makeErrorEvent(
        'internal',
        '주문 카탈로그 항목을 찾을 수 없습니다',
        command.id,
      )
      return withLead(unveil.lead, internal)
    }

    // 대상 해석(부작용 없음) — 이름은 몬스터 먼저, 다음 플레이어. id는 해당 종류만(자기 자신 제외·사람 거부·MUNKIL).
    const target = resolveCastTarget(deps, room, casterId, unveil.flags, selector)
    if (target.kind === 'rejected') {
      return withLead(unveil.lead, makeErrorEvent('rule_rejected', target.message, command.id))
    }

    return executeOffensive(deps, input, gate, unveil, spellName, target)
  }
}

function executeOffensive(
  deps: CastHandlerDeps,
  input: OffensiveInput,
  gate: OffensiveSpell,
  unveil: CastUnveilResult,
  spellName: string,
  target: Exclude<CastTargetResult, { kind: 'rejected' }>,
) {
  const { casterId, room, now } = input
  const { state } = unveil
  // 게이트·대상을 모두 통과했다 — 이제 등록한다(실행이 이 객체를 in-place로 갱신한다).
  deps.combatRegistry.register(state)

  // 실행 → 관찰자 전송. 관찰자 전송은 몬스터 제거 뒤·시전자 재조회 앞이며 던지지 않는다.
  const execution: CastExecution =
    target.kind === 'creature'
      ? castAtCreature(deps, state, casterId, target.creature, gate, { room, now })
      : {
          kind: 'self',
          result: castOffensiveSelf(toCaster(state), gate.spellNo, gate.osp, state, {
            rng: deps.rng,
            room,
            gated: true,
          }),
        }
  const { result } = execution
  // 'hit'은 몬스터 실행에서만 나오므로 결과 종류만으로 처치를 판정한다.
  const killed = result.kind === 'hit' && result.outcome.died
  broadcastToObservers(deps, room, casterId, {
    observed: (name) =>
      buildMagicObservedEvent({ characterId: casterId, name }, spellName, execution),
    killed,
    logFields:
      execution.kind === 'creature'
        ? { casterId, targetInstanceId: execution.creature.instanceId }
        : { casterId },
  })

  return finishOffensive(deps, input, gate, { unveil, spellName, execution, killed })
}

interface OffensiveOutcome {
  readonly unveil: CastUnveilResult
  readonly spellName: string
  readonly execution: CastExecution
  readonly killed: boolean
}

function finishOffensive(
  deps: CastHandlerDeps,
  input: OffensiveInput,
  gate: OffensiveSpell,
  outcome: OffensiveOutcome,
) {
  const { casterId, now, command } = input
  const { unveil, execution } = outcome
  const { state } = unveil
  const { result } = execution
  // ★ 반영 — 되쓰기 직전 재조회(사망 seam이 엔트리를 교체했을 수 있다).
  const relive = deps.liveRegistry.get(casterId)
  if (relive === undefined) {
    // 투명 해제는 이미 일어났다 — 해제 문구 선두를 유지한다(castDebuff와 같은 순서).
    return withLead(
      unveil.lead,
      makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id),
    )
  }
  // 영역 성장은 몬스터 명중만(D13) — 성장량 0이면 applyRealmGrowth가 같은 문서를 돌려준다.
  const realmGrowth = result.kind === 'hit' ? result.outcome.realmGrowth : 0
  const character = applyRealmGrowth(
    applyVitals(relive.character, state),
    gate.osp.realm,
    realmGrowth,
  )
  if (result.kind === 'hit' || result.kind === 'self') {
    // 재조립 前에 등록 상태에 쓴다 — `toCarry`가 다음 단계의 새 전투상태로 이어 나른다(D6, 비영속).
    // registry에서 다시 꺼내는 것은 실행 중 사망 seam이 엔트리를 교체했을 수 있어서다(스펙 §3.3).
    // 미등록이면 실행에 쓴 state에 써서 대기시간이 우회되지 않게 한다.
    const registeredState = deps.combatRegistry.get(casterId) ?? state
    registeredState.nextCastAt = now + spellCooldownSeconds(state.class)
  }
  const nextLive = { ...relive, character }
  deps.liveRegistry.register(nextLive)
  refreshCombatState(deps, nextLive, now)
  deps.markCharacterDirty(casterId, character)

  return offensiveEvents(deps, input, outcome, character)
}

function offensiveEvents(
  deps: CastHandlerDeps,
  input: OffensiveInput,
  outcome: OffensiveOutcome,
  character: Character,
) {
  const { room, casterId, now } = input
  const { unveil, spellName, execution, killed } = outcome
  const events: ServerEvent[] = [
    ...unveil.lead,
    buildMagicCastEvent(spellName, execution),
    characterStatsEvent(character, now),
  ]
  if (killed) {
    // 사망 seam이 이미 방 creatures[]에서 제거했다. 다른 점유자는 관찰자 2b 단계에서 받는다.
    events.push({
      type: 'world:room',
      ...projectRoomView(room, deps.resolveCharacterName, {
        observerId: casterId,
        resolveActorFlags: deps.resolveActorFlags,
      }),
    })
  }
  return events
}
