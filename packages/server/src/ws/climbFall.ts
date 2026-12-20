import type { RoomNode, ServerEvent } from 'shared'
import { applyVitals } from '../combat/applyVitals.js'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { FallActor, FallOutcome } from '../world/climb.js'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import { isolateCall, safeLogError, type SafeLogError } from './isolate.js'
import { actorObservedForFlags } from './observerBroadcast.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * 낙상 피해 반영 의존성 — 조립은 이동 의존 조립 경로가 맡고(Story 7), 레지스트리·송신기·리졸버는 다른 명령
 * deps와 **같은 인스턴스**다.
 *
 * - `liveRegistry`: 부상 뒤 hp를 되쓸 라이브 문서(재조회 → `register`).
 * - `combatRegistry`: 세션 중 hp 기준인 전투상태(in-place 갱신, playerState carve-out).
 * - `markCharacterDirty`: 부상 되쓰기 영속 마킹. 사망 경로는 사망 seam이 부활 문서를 마킹한다.
 * - `resolveRoomById`: 출발 방(관찰자 통지 대상).
 * - `resolveCharacterName`·`resolveActorFlags`·`sendToRoom`: 관찰자 `world:fellObserved` 전송.
 * - `logger`: 누락·전송 실패 로그.
 */
export interface ApplyFallDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  readonly markCharacterDirty: MarkCharacterDirty
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  readonly resolveCharacterName: ResolveCharacterName
  readonly resolveActorFlags: ResolveActorFlags
  readonly sendToRoom: SendToRoom
  readonly logger: Pick<EntryLogger, 'error'>
}

/** 낙상 피해 반영 함수 — `tryMove` 등반 단계가 낙상 결과를 넘긴다. 던지지 않는다. */
export type ApplyFall = (actor: FallActor, outcome: FallOutcome) => void

/**
 * 관찰자 통지 — 출발 방에서 본인을 뺀 점유자에게 `world:fellObserved`. 수신자 필터는 `world:hideObserved`
 * (ws/handlers/hide.ts `notifyObservers`)와 같다. 행위자가 투명(PINVIS)이면 수신자별로 `isInvisibleTo`(PDINVI
 * 없음)인 관찰자를 건너뛴다. 투명 판정은 이동 시각 합성 스냅샷 `actor.flags`를 읽는다(계획 P4). 이름이
 * 해석되지 않으면 생략하고, 실패는 격리해 로그만 남긴다.
 */
function notifyObservers(
  deps: ApplyFallDeps,
  logError: SafeLogError,
  actor: FallActor,
  died: boolean,
): void {
  const { characterId: actorId, currentRoomId: roomId, flags: actorFlags } = actor
  const fields = { actorId, roomId, step: 'fellObserved' }
  isolateCall(logError, fields, '낙상 관찰자 통지 전송 실패', () => {
    const room = deps.resolveRoomById(roomId)
    if (room === undefined) {
      logError(fields, '낙상 관찰자 통지: 출발 방을 찾을 수 없다')
      return
    }
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const event: ServerEvent = {
      type: 'world:fellObserved',
      actor: { characterId: actorId, name },
      died,
    }
    deps.sendToRoom(
      room,
      actorObservedForFlags(deps.resolveActorFlags, event, actorId, actorFlags),
      new Set([actorId]),
    )
  })
}

/**
 * 낙상 피해 반영기를 만든다(스펙 §3.1 `applyFall`, D11).
 *
 * - 부상: 전투상태 `hpCurrent -= damage`(in-place carve-out) → 라이브 엔트리 재조회 → `applyVitals`로 되써
 *   등록·마킹 1회(healthPulseWiring `writeBackSurvivor` 선례) → 관찰자 `died:false`.
 * - 사망: 전투상태 `hpCurrent = 0` → 관찰자 `died:true`. 되쓰기·마킹은 하지 않는다 — 뒤이어 부르는 사망 seam이
 *   부활 문서를 등록·마킹한다(경로당 단일 writer).
 * - 전투상태(부상이면 라이브 엔트리도)가 없으면 아무것도 바꾸지 않고 로그만 남긴다.
 */
export function createApplyFall(deps: ApplyFallDeps): ApplyFall {
  const logError = safeLogError(deps.logger)
  return (actor, outcome) => {
    const id = actor.characterId
    const state = deps.combatRegistry.get(id)
    if (state === undefined) {
      logError({ characterId: id }, 'climb-fall: 전투상태 없음 — 낙상 피해를 반영하지 않는다')
      return
    }
    if (outcome.kind === 'died') {
      state.hpCurrent = 0
      notifyObservers(deps, logError, actor, true)
      return
    }
    const live = deps.liveRegistry.get(id)
    if (live === undefined) {
      logError({ characterId: id }, 'climb-fall: 라이브 엔트리 없음 — 낙상 피해를 반영하지 않는다')
      return
    }
    state.hpCurrent -= outcome.damage
    const character = applyVitals(live.character, state)
    deps.liveRegistry.register({ ...live, character })
    deps.markCharacterDirty(id, character)
    notifyObservers(deps, logError, actor, false)
  }
}
