import type { RoomNode } from 'shared'
import type { LiveCharacterEntry } from '../world/liveCharacterEntry.js'
import { projectRoomView, type RoomView, type RoomViewSources } from '../world/roomView.js'
import type { CombatStateNotifier } from './combatStateNotifier.js'
import type { SessionLiveWorld } from './fsm/sessionFsm.js'

/**
 * 라이브 월드 진입 seam의 셸측 연결(Story 4) — `SessionContext.liveWorld`를 조립하는 단위.
 *
 * FSM(sessionFsm.ts)은 3층 경계를 지켜 registry·월드 그래프를 직접 만지지 않고 주입된 콜백만 쓴다.
 * 이 모듈이 그 콜백을 실 `LiveCharacterEntry`(hydrate/place/isFresh/captureRelease)와 월드 그래프(roomSummary)로 연결한다.
 * 라이브 월드 의존이 주입될 때만 구성하고, 미주입이면 `buildSession`이 `liveWorld`를 undefined로 둔다(T4.5).
 */

/**
 * buildSession에 주입되는 라이브 월드 의존 — 진입 코어(entry)·방 리졸버(월드 그래프)·점유자 이름 리졸버.
 *
 * `resolveCharacterName`은 방 점유자 characterId를 표시 이름으로 바꾸는 seam이다(라이브 레지스트리 조회).
 * 미접속·미해석 id에는 `undefined`를 돌려주며, 그런 점유자는 방 뷰에서 빠진다. 이동 seam(MoveHandlerDeps)과
 * **같은 클로저 인스턴스**를 공유해야 진입·이동 페이로드가 분기하지 않는다(liveWorldWiring 단일 공유 불변식 #3).
 */
export interface LiveWorldBinding extends RoomViewSources {
  readonly entry: LiveCharacterEntry
  readonly resolveRoom: (roomId: number) => RoomNode | undefined
  /** 현재 절대 틱 — 라이브 월드 묶음 시계(배치 래퍼와 같은 시계). 진입 뷰 `character:stats` 판정 시점이다. */
  readonly now: () => number
  /** 싸움 상태 통지기 — 진입 뷰의 끝에 실을 값을 만들고(`enter`), 명령 뒤에 바뀐 값을 보낸다(`sync`). */
  readonly combatState: Pick<CombatStateNotifier, 'enter' | 'sync'>
}

/**
 * roomId → world:room 방 뷰 파생기를 만든다. 변환 규칙(숨김 아이템·몬스터·비밀 출구 제외, 점유자 이름
 * 해석, 관찰자 기준 숨은 점유자 제외)은 전부 `projectRoomView`가 담당하고 이 함수는 방 해석만 얹는다 —
 * 이동 경로(handlers/move.ts)가 같은 변환을 직접 호출하므로 진입·이동 페이로드가 구조적으로 같다.
 *
 * exits는 반드시 exit **이름**(ExitEdge.name)이다 — `world:room.exits`는 이름 목록이지 인덱스가 아니다
 * (tryMove selector 계약, tryMove.ts:145). 미해석 방은 undefined를 돌려 enterCommand가 world:room을 생략하게 한다.
 */
export function buildRoomSummary(
  resolveRoom: (roomId: number) => RoomNode | undefined,
  sources: RoomViewSources,
): (roomId: number, observerId: string) => RoomView | undefined {
  return (roomId, observerId) => {
    const room = resolveRoom(roomId)
    if (room === undefined) return undefined
    return projectRoomView(room, sources, observerId)
  }
}

/**
 * 주입된 `LiveWorldBinding`에서 SessionContext.liveWorld를 조립한다. hydrate/place/isFresh/captureRelease는
 * 진입 코어에 위임하고, roomSummary는 월드 그래프에서 파생한다. now는 묶음 시계를,
 * combatState는 싸움 상태 통지기를 그대로 위임한다.
 * FSM은 이 객체의 콜백만 호출해 registry·그래프 접근을 셸에 가둔다.
 */
export function buildSessionLiveWorld(binding: LiveWorldBinding): SessionLiveWorld {
  return {
    hydrate: (characterId) => binding.entry.hydrate(characterId),
    place: (live) => binding.entry.place(live),
    isFresh: (live) => binding.entry.isFresh(live),
    captureRelease: (characterId, run) => binding.entry.captureRelease(characterId, run),
    roomSummary: buildRoomSummary(binding.resolveRoom, binding),
    now: () => binding.now(),
    combatState: (characterId) => binding.combatState.enter(characterId),
  }
}
