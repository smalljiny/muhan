import {
  type Character,
  spellByNo,
  type ClientCommand,
  type CreatureInstance,
  type OspellEntry,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { projectRoomView } from '../../world/roomView.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { toCombatant } from '../../combat/combatant.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { toCaster } from '../../magic/caster.js'
import { castContextOf } from '../../magic/castContext.js'
import { castOffensiveAt, castOffensiveSelf } from '../../magic/castOffensive.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { applyRealmGrowth } from '../../magic/realmGrowth.js'
import {
  type CastGateResult,
  type CastTargetResult,
  type CastTargetSelector,
  checkCasterGates,
  resolveCastTarget,
} from '../castGates.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { notifyContributors } from '../notifyContributors.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import { withOpenerAwards } from '../withOpenerAwards.js'
import { withLead } from '../invisibilityRelease.js'
import { buildMagicCastEvent, buildMagicObservedEvent, type CastExecution } from './castEvents.js'
import { castUnveil, type CastUnveilResult } from './castUnveil.js'
import type { CastHandlerDeps } from './combatHandlerDeps.js'

/** 공격 주문 경로 입력 — cast 핸들러가 게이트 ①~⑥·은신 해제를 마친 뒤의 스냅샷. */
export interface OffensiveCastInput {
  readonly command: Extract<ClientCommand, { readonly type: 'progress:cast' }>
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
  // ledger 조회는 기존과 같이 수집기 안(콜백 첫 줄)에서 한다.
  const { value: result, awardedIds } = withOpenerAwards(deps, () => {
    const ctx = castContextOf(
      {
        rng: deps.rng,
        room: scene.room,
        now: scene.now,
        fireCreatureDeath: deps.fireCreatureDeath,
        firePlayerDeath: deps.firePlayerDeath,
        ledger: deps.ledgers.for(creature.instanceId),
      },
      'cast',
    )
    const caster = toCaster(state)
    return castOffensiveAt(caster, casterId, toCombatant(creature), cast.spellNo, cast.osp, ctx)
  })
  // 기여자 통지 — 처치 시 사망 seam이 등록한 최신 문서로 시전자 외 수령자에게 1회씩(시전자는 응답으로 받는다).
  notifyContributors(deps, awardedIds, casterId, scene.now)
  return { kind: 'creature', creature, result }
}

/**
 * 공격 주문 경로 팩토리 — `castOffensiveAt`(몬스터)·`castOffensiveSelf`(자기)를 명령에 연결한다.
 * 게이트 ①~⑥·은신 해제는 cast 핸들러가 끝냈고, 시각·플래그도 거기서 읽은 값을 입력으로 받는다.
 *
 * 단계: 조립 → 게이트 ⑦·⑧ → 투명 해제 → 대상 해석 → 전투상태 등록 → 실행(몬스터·자기) → 기여자·관찰자 통지 →
 * 반영 → 응답.
 *
 * ## 투명 해제 (#229, 스펙 §3.8)
 * 오라클 `offensive_spell`은 마나·습득 게이트 뒤·대상 탐색 전에 PINVIS를 푼다(magic1.c:846-851). 포트도 ⑦·⑧
 * (`checkCasterGates`) 통과 직후·`resolveCastTarget` 전에 `castUnveil`(cause `'offensive'`)로 푼다 — ①~⑧ 거부는
 * 풀지 않고 대상 거부·성공은 푼다. 활성 투명이었으면 응답 첫 자리에 `world:unveiled`를 싣는다. 해제로 엔트리가
 * 바뀌면 같은 `now`로 flags를 다시 합성하고 같은 carry로 재조립해 전투상태에 PINVIS가 남지 않는다. 디버프
 * 4종은 `castDebuff.ts`가 같은 단계를 쓰고, 지원 경로는 풀지 않는다(D9).
 *
 * ## ①~⑥ 통과 뒤에만 조립하고, 게이트·대상을 통과한 뒤에만 등록한다
 * ①~⑥은 플래그·방·등록 상태의 `nextCastAt`(미등록 0)만으로 판정한다 — 조립(인벤토리 비례 비용)은 그 뒤다.
 * ⑦·⑧용 시전자는 `assemblePlayerCombatState`로 **순수 조립**한 상태에서 만든다(등록 상태가 있으면 hp·mp·
 * 대기시간을 carry로 이어받는다). 거부 갈래는 전투 레지스트리·몬스터를 건드리지 않고 시전 결과(HP·MP·영역·
 * 대기시간)를 문서에 쓰지 않는다(G2). 예외는 cast 핸들러의 은신 해제다 — ⑥ 이후 거부(⑦·⑧·대상 거부 포함)는 그 해제가
 * 이미 라이브 엔트리 교체·마킹·`revealed` 방송을 마친 뒤다.
 *
 * ## ★ 실행 뒤 라이브 엔트리를 다시 읽는다
 * 몬스터를 처치하면 사망 seam이 경험치를 올린 새 엔트리를 등록한다 — 시작 시점 `live`로 되쓰면 그
 * 경험치가 조용히 사라진다(attack.ts 헤더와 같은 불변식). 되쓰기 직전에 재조회한다.
 *
 * ## 반영 순서 (스펙 §3.3)
 * 재조회 → `applyVitals`(HP·MP) → (hit) `applyRealmGrowth` → (hit·self) 등록 상태 `nextCastAt = now +
 * spellCooldownSeconds(class)` → `liveRegistry.register` → `refreshCombatState`(`toCarry`가 `nextCastAt`을
 * 이어받는다) → `markCharacterDirty` 1회. `failed`·`mage-only`는 대기시간을 걸지 않는다(D6).
 *
 * 반환:
 *   - 성공 → `[magic:cast, character:stats]`, 처치면 `world:room`을 세 번째로 덧붙인다. correlationId 없음.
 *     활성 투명을 풀었으면 성공·대상 거부 응답 맨 앞에 `world:unveiled`가 붙는다(#229).
 *   - 관찰자(시전자 제외)는 `hit`·`self`에서만 `magic:observed`(처치면 뒤이어 `world:room`)를 받는다.
 *   - 게이트·대상 거부 → `error{rule_rejected}`(id 반향). 재조회 실패 → `error{internal}`.
 *   - 재조회 실패 갈래는 실행 결과(MP 소비·피해·처치)가 이미 반영된 부분 반영 상태로 internal을 돌려준다(attack 선례).
 */
export function createCastOffensive(
  deps: CastHandlerDeps,
): (input: OffensiveCastInput, spellGate: OffensiveSpell) => ServerEvent | readonly ServerEvent[] {
  return (input, spellGate) => {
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

/** 등록 → 실행 → 관찰자 통지. 되쓰기와 응답은 `finishOffensive`가 잇는다. */
function executeOffensive(
  deps: CastHandlerDeps,
  input: OffensiveCastInput,
  gate: OffensiveSpell,
  unveil: CastUnveilResult,
  spellName: string,
  target: Exclude<CastTargetResult, { kind: 'rejected' }>,
): ServerEvent | readonly ServerEvent[] {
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
          result: castOffensiveSelf(
            toCaster(state),
            gate.spellNo,
            gate.osp,
            state,
            castContextOf({ rng: deps.rng, room }, 'cast'),
          ),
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

/** 시전자 재조회 → 되쓰기·재조립·마킹 → 응답. */
function finishOffensive(
  deps: CastHandlerDeps,
  input: OffensiveCastInput,
  gate: OffensiveSpell,
  outcome: OffensiveOutcome,
): ServerEvent | readonly ServerEvent[] {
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
  input: OffensiveCastInput,
  outcome: OffensiveOutcome,
  character: Character,
): readonly ServerEvent[] {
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
