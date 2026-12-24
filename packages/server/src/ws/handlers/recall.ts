import type { Character, ClientCommand, ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { RecallHandlerDeps } from '../movementCommandDeps.js'
import { judgeRecall, recallDestination } from '../../world/recall.js'
import { isFightingInRoom } from '../../world/moveGates.js'
import { relocateOccupant } from '../../world/tryMove.js'
import { projectRoomView } from '../../world/roomView.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { commitRefreshedCharacter } from '../commitRefreshedCharacter.js'
import { makeErrorEvent } from '../serverEvent.js'
import { notifyRecallObserved } from './movementObservers.js'
import { liveMissingError } from '../writeBackCaster.js'

const ROOM_MISSING = '현재 방을 찾을 수 없습니다'
const DESTINATION_MISSING = '귀환 목적지 방을 찾을 수 없습니다'

/**
 * 도력 박탈(D6) — 라이브 엔트리를 다시 읽어 등록 전투상태 hp·mp를 얹고 `mpCurrent: 0`으로 바꾼 문서를
 * `commitRefreshedCharacter`(재조립 → 전투상태 hp·mp 동기 → register → 마킹)로 확정한다. 세션 중 mp의 진실은
 * 전투상태라 문서만 바꾸면 다음 flush·stats가 옛 mp로 되돌아간다. 엔트리가 없으면 false(조립 오류)다.
 */
function drainMp(deps: RecallHandlerDeps, characterId: string, now: number): boolean {
  const live = deps.liveRegistry.get(characterId)
  if (live === undefined) return false
  const state = deps.combatRegistry.get(characterId)
  const base = state === undefined ? live.character : applyVitals(live.character, state)
  commitRefreshedCharacter(deps, live, { ...base, mpCurrent: 0 }, now)
  return true
}

/**
 * `world:recall{id?}`(귀환·귀) 명령을 오라클 `command1.c` 귀환으로 연결하는 핸들러 팩토리(스펙 §3.3).
 *
 * ## 단계 (스펙 §3.3 1~9)
 *   1. `now`를 1회 읽고 라이브 엔트리·출발 방을 해석한다. 없으면 `error{internal}`.
 *   2. `judgeRecall`(전투 → 광장 → 그룹) — 거부는 `error{rule_rejected, 원문}`이 id를 반향한다.
 *   3. 목적지 `resolveRoom(recallDestination(character))`(패거리 귀환이면 3300 + 패거리 번호, 아니면 1001 — D8) —
 *      없으면 어떤 상태도 바꾸기 전에 `error{internal}`(D15). 이미 목적지 방이면 특례 없이 같은 방에 다시 들어간다(OQ2).
 *   4. 박탈(`level > 20 && class < INVINCIBLE`)이면 `drainMp`로 확정한다(D6, 원본 순서 — 박탈 문구가 이동보다 먼저).
 *   5. 출발 방 관찰자 `world:recallObserved{vanished}`(PDMINV 억제·투명 생략, D5).
 *   6. `relocateOccupant(..., { exitless: true })` — 출발 방 `exited`, 도착 방 `entered`, 활성화·리스폰·문 재닫힘 훅.
 *   7. 도착 방 관찰자 `world:recallObserved{appeared}`(5와 같은 억제).
 *   8. 라이브 엔트리를 **다시 읽어** `currentRoom = 목적지` 새 문서를 register·마킹한다 — 재배치 훅이 엔트리를
 *      교체했을 수 있다(도망 `persistChange` 선례).
 *   9. 반환 `[world:recalled{mpDrained}, (박탈이면) character:stats, world:room(목적지)]`.
 *
 * 관찰 통지의 행위자 flags는 1단계 시각으로 1회 합성한다 — 귀환은 은신·투명을 풀지 않는다(D5). `trapPrepare`도
 * 건드리지 않는다(원본 귀환은 `check_traps`를 부르지 않는다, D8).
 *
 * ## 재조회 실패 (알려진 한계)
 * 8단계 재조회가 undefined인 것은 재배치 훅이 라이브 엔트리를 지운 조립 오류에서만 생긴다. 이때 `error{internal}`로
 * 막는다. 점유 이동·방송은 이미 끝났고 되돌리지 않는다 — 문서 위치는 출발 방으로 남는다(도망과 같은 조립 오류 한정의
 * 한계).
 *
 * ## 영속화 (스펙 §3.7)
 * 위치 변경을 새 문서로 1회 마킹한다(비이동 `currentRoom` 변이의 자기 마킹). 박탈은 `commitRefreshedCharacter`가
 * 그와 별도로 1회 마킹한다.
 */
export function createRecallHandler(deps: RecallHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 world:recall에만 이 핸들러를 연결한다.
    if (command.type !== 'world:recall') return undefined
    const { characterId } = actor

    // (1) 시각 1회 → 라이브 엔트리 → 출발 방.
    const now = deps.now()
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return liveMissingError(command.id)
    const { character } = live
    const source = deps.tryMoveDeps.resolveRoom(character.currentRoom)
    if (source === undefined) return makeErrorEvent('internal', ROOM_MISSING, command.id)

    // (2) 판정 — 전투 → 광장 → 그룹 → 박탈 여부.
    const judgement = judgeRecall({
      fighting: isFightingInRoom(source, characterId),
      roomId: source.roomId,
      level: character.level,
      classId: character.class,
      inGroup: deps.followRegistry?.groupOf(characterId) !== undefined,
    })
    if (!judgement.ok) return makeErrorEvent('rule_rejected', judgement.message, command.id)

    // (3) 목적지 — 상태 변화 전에 해석한다(D15).
    const destination = deps.tryMoveDeps.resolveRoom(recallDestination(character))
    if (destination === undefined) {
      return makeErrorEvent('internal', DESTINATION_MISSING, command.id)
    }

    const actorFlags = composeCharacterFlags(character, now)

    // (4) 도력 박탈 확정.
    if (judgement.drainMp && !drainMp(deps, characterId, now)) {
      return liveMissingError(command.id)
    }

    // (5)~(7) 사라짐 → 재배치 → 나타남.
    notifyRecallObserved(deps, source, characterId, actorFlags, 'vanished')
    relocateOccupant(
      deps.tryMoveDeps,
      source,
      destination,
      { characterId, currentRoomId: source.roomId },
      { exitless: true },
    )
    notifyRecallObserved(deps, destination, characterId, actorFlags, 'appeared')

    // (8) 재조회 → 위치 반영 → 마킹. 실패는 위 "재조회 실패" 한계다.
    const relive = deps.liveRegistry.get(characterId)
    if (relive === undefined) return liveMissingError(command.id)
    const arrived: Character = { ...relive.character, currentRoom: destination.roomId }
    deps.liveRegistry.register({ ...relive, character: arrived })
    deps.markCharacterDirty(characterId, arrived)

    // (9) 응답.
    const events: ServerEvent[] = [{ type: 'world:recalled', mpDrained: judgement.drainMp }]
    if (judgement.drainMp) events.push(characterStatsEvent(arrived, now))
    events.push({ type: 'world:room', ...projectRoomView(destination, deps, characterId) })
    return events
  }
}
