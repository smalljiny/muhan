import { StatIndex, type Character, type ClientCommand, type ServerEvent } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { ResolveCharacterName } from '../../world/roomTargetResolvers.js'
import { relocateOccupant, type TryMoveDeps } from '../../world/tryMove.js'
import { checkFleeArrival, selectFleeExit } from '../../world/flee.js'
import { projectRoomView } from '../../world/roomView.js'
import { composeCharacterFlags } from '../../character/flags.js'
import type { CombatRegistry } from '../../combat/combatRegistry.js'
import type { CombatRng } from '../../combat/dice.js'
import { paladinFleePenalty } from '../../combat/flee.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { makeErrorEvent } from '../serverEvent.js'

/**
 * flee 핸들러 의존성 seam(전역 금지 — 인자 주입). 조립은 `ws/fleeWiring.ts` `createFleeDeps`가 맡고,
 * 모든 필드가 이동·공격 의존의 **같은 인스턴스**다(liveWorldWiring 불변식 #3, P11).
 *
 * - `liveRegistry`: 라이브 캐릭터 단일 출처. 반영은 새 문서를 `register`한다(P13).
 * - `combatRegistry`: 라이브 전투상태(hp·mp). 등록돼 있으면 되쓰기 문서에 `applyVitals`로 얹는다(P12).
 * - `tryMoveDeps`: 방 해석·게임시각·leave/join 방송·leave/enter 훅. 게이트 검사(`evaluateMoveGates`)는
 *   타지 않고 재배치(`relocateOccupant`)만 공유한다.
 * - `rng`: 출구별 굴림 `rng(1,100)`. 공격과 같은 `CombatRng` 인스턴스다.
 * - `now`: flags 합성 기준 단조 틱.
 * - `markCharacterDirty`: write-behind 영속화. 성공·손실 경로에서 정확히 1회 부른다.
 * - `resolveCharacterName`: 도착 방 `world:room` 점유자 이름 리졸버(진입 경로와 같은 인스턴스).
 */
export interface FleeHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  readonly tryMoveDeps: TryMoveDeps
  readonly rng: CombatRng
  readonly now: () => number
  readonly markCharacterDirty: MarkCharacterDirty
  readonly resolveCharacterName: ResolveCharacterName
}

type FleeEvent = Extract<ServerEvent, { type: 'combat:flee' }>
type FleeOutcome = FleeEvent['outcome']

const NOT_FIGHTING = '누구에게서 도망가시려구요?'
const LIVE_MISSING = '캐릭터 라이브 상태를 찾을 수 없습니다'
const ROOM_MISSING = '현재 방을 찾을 수 없습니다'

function fleeEvent(outcome: FleeOutcome, expLost: number): FleeEvent {
  return { type: 'combat:flee', outcome, expLost }
}

/** 문서에 반영할 변경 — 잃은 경험치와(도망 성공이면) 도착 방 번호. */
interface FleeChange {
  readonly expLost: number
  readonly currentRoom?: number
}

/**
 * 라이브 엔트리를 **다시 읽어** 변경을 반영한 새 문서를 등록·마킹한다(P12·P13). 재배치 훅(onRoomEntered 등)이
 * 엔트리를 교체했을 수 있으므로 시작 시점 참조를 쓰지 않는다(attack 핸들러 되쓰기 선례). 전투상태가 등록돼
 * 있으면 hp·mp를 얹는다 — 도망은 항상 전투 중이라, 얹지 않으면 flush 스냅샷·stats가 전투 전 HP로 되돌아간다.
 * 재조회 실패면 undefined(조립 오류, 호출자가 internal로 격리)다.
 */
function persistChange(
  deps: FleeHandlerDeps,
  characterId: string,
  change: FleeChange,
): Character | undefined {
  const relive = deps.liveRegistry.get(characterId)
  if (relive === undefined) return undefined
  const state = deps.combatRegistry.get(characterId)
  const base = state === undefined ? relive.character : applyVitals(relive.character, state)
  const character: Character = {
    ...base,
    experience: base.experience - change.expLost,
    currentRoom: change.currentRoom ?? base.currentRoom,
  }
  deps.liveRegistry.register({ ...relive, character })
  deps.markCharacterDirty(characterId, character)
  return character
}

/**
 * `combat:flee{id?}` 명령을 오라클 command7.c `flee()`로 연결하는 핸들러 팩토리.
 *
 * ## 오라클 단계 대응
 *   1. 대기 검사(`t < MAX(LT_ATTCK, LT_SPELL ltime)`) — 이식하지 않는다(D2, 죽은 분기).
 *   2~5. 출구 루프(후보 필터 → 첫 후보에서 `ply_is_attacking` → 출구별 굴림) — `selectFleeExit`.
 *        비전투는 `error{rule_rejected}`(D10), 후보 없음·전 굴림 실패는 outcome `failed`다.
 *   6. PHIDDN 해제·출발 방 "도망을 갑니다" 방송 — 해제는 하지 않고(D15), 방송은 재배치의 leave 방송
 *      (`world:presence` moved-out `fled:true`)이 대신한다. 되돌아오면 방송하지 않는다(D7).
 *   7. 팔라딘 level>20 경험치 손실 — `paladinFleePenalty`. `lower_prof`는 생략한다(D5).
 *   8. 대상 방 레벨(command7.c:117)·정원(:125) — `checkFleeArrival`. dangling도 되돌아옴이다(D16).
 *      손실은 되돌아와도 유지되고, 잃었을 때만 반영·마킹·stats를 낸다.
 *   9. 방 이동 — `relocateOccupant`(이동과 공유하는 재배치). 방 추적(RPTRAK)은 기록하지 않는다(D8).
 *
 * 공용 이동 게이트(`evaluateMoveGates`)는 타지 않는다 — 전투 게이트에 막히면 도망이 성립하지 않는다.
 * 출발 방 몬스터의 `enemies`는 지우지 않는다(오라클 그대로, 같은 방으로 돌아오면 다시 전투 중이다).
 *
 * ## 응답 순서 (스펙 G3)
 *   - fled: `combat:flee` → (잃었으면) `character:stats` → 도착 방 `world:room`
 *   - failed·bounced: `combat:flee` → (잃었으면) `character:stats`
 *   - 라이브 미등록·출발 방 미해석·되쓰기 재조회 실패: `error{internal}`
 *
 * ## 영속화
 * fled는 손실이 없어도 방 위치가 바뀌므로 새 문서를 1회 마킹한다(P13 — 라이브 참조 in-place 갱신 대신 새 문서).
 * failed는 마킹하지 않는다. bounced는 경험치를 잃었을 때만 마킹한다.
 */
export function createFleeHandler(deps: FleeHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // (1) defensive narrow — 라우터는 combat:flee에만 이 핸들러를 연결한다.
    if (command.type !== 'combat:flee') return undefined

    // (2) 시각 1회 → 라이브 조회 → 출발 방 해석 → flags 1회 합성.
    const now = deps.now()
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)
    const { character } = live
    const sourceRoom = deps.tryMoveDeps.resolveRoom(character.currentRoom)
    if (sourceRoom === undefined) return makeErrorEvent('internal', ROOM_MISSING, command.id)
    const flags = composeCharacterFlags(character, now)

    // (3) 출구 선택 — G3a 후보 필터 + 비전투 판정 + 출구별 순차 굴림.
    const selection = selectFleeExit(
      {
        sourceRoom,
        actor: {
          characterId: actor.characterId,
          class: character.class,
          flags,
          dexterity: character.stats[StatIndex.dexterity],
        },
        currentHour: deps.tryMoveDeps.currentHour(),
      },
      deps.rng,
    )
    if (selection.kind === 'not-fighting') {
      return makeErrorEvent('rule_rejected', NOT_FIGHTING, command.id)
    }
    if (selection.kind === 'failed') return [fleeEvent({ kind: 'failed' }, 0)]

    // (4) 출구가 정해졌다 — 손실을 먼저 매기고(오라클 순서) 도착을 판정한다.
    const { exit } = selection
    const expLost = paladinFleePenalty(character.class, character.level, character.experience)
    const arrival = checkFleeArrival(
      deps.tryMoveDeps.resolveRoom(exit.targetRoomId),
      character.level,
    )

    // (5) 되돌아옴 — 재배치·방송 없음. 잃었을 때만 반영·마킹·stats.
    if (!arrival.ok) {
      const head = fleeEvent({ kind: 'bounced', reason: arrival.reason }, expLost)
      if (expLost === 0) return [head]
      const updated = persistChange(deps, actor.characterId, { expLost })
      if (updated === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)
      return [head, characterStatsEvent(updated)]
    }

    // (6) 통과 — 공용 재배치(leave 방송 → 이동 → 훅 → join 방송) 후 재조회해 반영한다.
    const targetRoom = arrival.room
    relocateOccupant(
      deps.tryMoveDeps,
      sourceRoom,
      targetRoom,
      { characterId: actor.characterId, currentRoomId: character.currentRoom },
      { mode: 'flee', exit },
    )
    const updated = persistChange(deps, actor.characterId, {
      expLost,
      currentRoom: targetRoom.roomId,
    })
    if (updated === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)

    const events: ServerEvent[] = [fleeEvent({ kind: 'fled', direction: exit.name }, expLost)]
    if (expLost > 0) events.push(characterStatsEvent(updated))
    events.push({ type: 'world:room', ...projectRoomView(targetRoom, deps.resolveCharacterName) })
    return events
  }
}
