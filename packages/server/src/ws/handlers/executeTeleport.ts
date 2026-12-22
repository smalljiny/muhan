import { bonusOf, type RoomNode, type ServerEvent, type SupportEffect } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { toCaster } from '../../magic/caster.js'
import { castSupport, type SupportCastResult } from '../../magic/castSupport.js'
import type { SupportNotice } from '../../magic/supportSpells.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { isTeleportResisted, pickTeleportRoom, teleportCandidates } from '../../world/teleport.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { relocateByTeleport } from '../relocateByTeleport.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError } from '../writeBackCaster.js'
import { buildSupportCastEvent } from './castEvents.js'
import {
  finishCaster,
  notifyRecipients,
  notifySupport,
  writeCasterVitals,
  type ExecuteSupportSpellDeps,
  type SupportExecutionInput,
  type SupportExecutionResult,
} from './supportSpellSteps.js'

/**
 * executeTeleport — 축지법의 "게이트 뒤 실행부"(magic4.c:262-386). `executeSupportSpell`이 효과가 `teleport`인 행을
 * 여기로 넘긴다. 시전·두루마리·물약·막대가 함께 쓴다.
 *
 * 순서:
 * 1. 대상 라이브 엔트리와 시전자 레벨의 후보 방을 확인한다. 없으면 상태를 바꾸기 전에 `error{internal}`이다(D3).
 * 2. 전투상태 등록 → `castSupport`(도력[CAST만] → spell_fail) → 시전자 HP·MP 반영.
 * 3. 실패·저항이면 시전자를 확정하고 끝낸다. 저항은 대상에게만 알린다(D7). 둘 다 `succeeded: false`라 호출자가
 *    대기시간도 소비도 하지 않는다.
 * 4. 성공이면 목적지 추첨 → 시전자 확정 → 대상 통지 → 출발 방 관찰자 통지 → 이동이다.
 *
 * 관찰 통지는 출발 방 점유자를 읽으므로 이동보다 앞이다(D13). 시전자 확정도 이동보다 앞이다 — 전투상태는 방을
 * 싣지 않고, 이동은 라이브 엔트리를 다시 읽어 위치만 바꾸므로 뒤에 오는 이동이 도력과 위치를 함께 남긴다. 이동 뒤에는
 * 라이브 문서도 전투상태도 쓰지 않는다. 적대·추종 관계는 정리하지 않는다(D15).
 */
export function executeTeleport(
  deps: ExecuteSupportSpellDeps,
  input: SupportExecutionInput,
  notice: SupportNotice,
): SupportExecutionResult {
  const { state, target, delivery, room } = input
  const { spell } = input.spell
  const failed = (event: ServerEvent): SupportExecutionResult => ({
    succeeded: false,
    events: [event],
    notice,
  })

  // 1. 상태를 바꾸기 전 확인.
  const other = target.kind === 'player' ? deps.liveRegistry.get(target.characterId) : undefined
  if (target.kind === 'player' && other === undefined) {
    return failed(liveMissingError(input.correlationId))
  }
  const candidates = teleportCandidates(deps.spellWorld.rooms(), state.level)
  if (candidates.length === 0) return failed(destinationMissingError(input.correlationId))

  // 2. 등록·실행·시전자 반영.
  deps.combatRegistry.register(state)
  const cast = castSupport(
    toCaster(state),
    bonusOf(state.piety),
    spell,
    { rng: deps.rng, room, delivery },
    target.kind === 'self',
  )
  if (!writeCasterVitals(deps, input)) return failed(liveMissingError(input.correlationId))

  // 3. 실패·저항 — 시전자만 확정한다.
  if (cast.kind === 'failed') return finishUnmoved(deps, input, notice, cast)
  if (other !== undefined && isResisted(input, other)) {
    const effect: SupportEffect = { kind: 'teleport', resisted: true }
    const recipients = [other.character._id]
    notifyRecipients(deps, input, { spellName: input.spell.spellName, effect, recipients })
    return finishUnmoved(deps, input, notice, { kind: 'restored', effect })
  }

  // 4. 성공.
  const destination = pickTeleportRoom(candidates, deps.rng)
  if (destination === undefined) return failed(destinationMissingError(input.correlationId))
  return finishMoved(deps, input, notice, { cast, destination })
}

/** 저항 판정 — 대상 플래그는 대상의 현재 문서에서 합성한다(magic4.c:341-347). */
function isResisted(input: SupportExecutionInput, other: LiveCharacter): boolean {
  return isTeleportResisted({
    casterLevel: input.state.level,
    targetLevel: other.character.level,
    targetFlags: composeCharacterFlags(other.character, input.now),
  })
}

/** spell_fail·저항 마무리 — 시전자를 확정하고 결과와 능력치를 돌려준다. 아무도 옮기지 않는다. */
function finishUnmoved(
  deps: ExecuteSupportSpellDeps,
  input: SupportExecutionInput,
  notice: SupportNotice,
  cast: SupportCastResult,
): SupportExecutionResult {
  const { casterId, now, target } = input
  const live = finishCaster(deps, casterId, now)
  const events =
    live === undefined
      ? [liveMissingError(input.correlationId)]
      : [
          buildSupportCastEvent(input.spell.spellName, cast, target),
          characterStatsEvent(live.character, now),
        ]
  return { succeeded: false, events, notice }
}

interface TeleportArrival {
  readonly cast: Extract<SupportCastResult, { readonly kind: 'restored' }>
  readonly destination: RoomNode
}

/**
 * 성공 마무리 — 시전자 확정 → 대상·관찰자 통지 → 이동. 자기 시전이면 도착 방 화면을 응답 끝에 싣고, 다른 사람이면
 * 그 사람에게 보낸다. 이동 재조회에 실패하면 `error{internal}`이다(귀환과 같은 한계, `relocateByTeleport`).
 */
function finishMoved(
  deps: ExecuteSupportSpellDeps,
  input: SupportExecutionInput,
  notice: SupportNotice,
  arrival: TeleportArrival,
): SupportExecutionResult {
  const { casterId, now, room, target } = input
  const { spellName } = input.spell
  const { cast, destination } = arrival
  const internalError = (): SupportExecutionResult => ({
    succeeded: false,
    events: [liveMissingError(input.correlationId)],
    notice,
  })

  const live = finishCaster(deps, casterId, now)
  if (live === undefined) return internalError()
  const moverId = target.kind === 'player' ? target.characterId : casterId
  const recipients = moverId === casterId ? [] : [moverId]
  notifySupport(deps, input, { spellName, effect: cast.effect, recipients })

  const roomView = relocateByTeleport(deps, moverId, room, destination)
  if (roomView === undefined) return internalError()
  const events = [
    buildSupportCastEvent(spellName, cast, target),
    characterStatsEvent(live.character, now),
  ]
  if (moverId === casterId) return { succeeded: true, events: [...events, roomView], notice }
  isolateCall(
    safeLogError(deps.logger),
    { targetId: moverId, casterId },
    '공간이동 대상 방 화면 송신 실패 — 송신만 건너뛴다',
    () => deps.sendToCharacter(moverId, roomView),
  )
  return { succeeded: true, events, notice }
}

/** 시전자 레벨로 갈 수 있는 방이 하나도 없다 — 기준 월드에서는 생기지 않는 데이터 오류다. */
function destinationMissingError(correlationId: string | undefined): ServerEvent {
  return makeErrorEvent('internal', '이동할 방을 찾을 수 없습니다', correlationId)
}
