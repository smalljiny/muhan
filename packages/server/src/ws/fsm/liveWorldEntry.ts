import type { CombatStateEvent, ServerEvent, ServerEventPayload } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { characterSpellsEvent } from '../characterSpellsEvent.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { toInventoryItemViews } from '../inventoryView.js'

/**
 * `SessionContext.liveWorld`의 구조적 형태 — 라이브 월드 진입 seam의 콜백 계약.
 *
 * 소비자(FSM)가 이 계약을 담당한다(DIP — 인터페이스는 사용처가 정의). 셸측 연결(liveWorldBinding.ts의
 * `buildSessionLiveWorld`)이 이 타입을 `import type`으로 참조해 구현한다. 타입 전용 import는 런타임에
 * 완전히 소거되므로 3층 경계(FSM이 셸 모듈을 런타임 의존하지 않음)를 깨지 않는다. 각 콜백 의미(D-G/D-C)는
 * `SessionContext.liveWorld` 필드 주석 참조.
 */
export interface SessionLiveWorld {
  hydrate(characterId: string): Promise<LiveCharacter>
  /**
   * 배치하고 유효 라이브 엔트리를 반환한다. 라이브에 등록된 엔트리가 있으면 인자가 아니라 그 엔트리가 기준이다 —
   * 겹친 hydrate의 인자는 그 뒤의 변경을 모르는 사본이다. 기준이 이미 점유자면 멱등 no-op이다.
   */
  place(live: LiveCharacter): LiveCharacter
  /** hydrate 결과로 배치해도 되는지 — 라이브에 있거나, 읽은 뒤 그 캐릭터의 종결이 없었으면 참이다(#421). */
  isFresh(live: LiveCharacter): boolean
  /** `run`을 동기로 실행하고, 그 안에서 종결된 그 캐릭터의 마지막 라이브 엔트리를 `released`로 함께 준다. */
  captureRelease<T>(
    characterId: string,
    run: () => T,
  ): { readonly result: T; readonly released: LiveCharacter | undefined }
  /**
   * 방 뷰 파생 — world:room이 싣는 필드 전량(id·이름·설명·출구·점유자·아이템·몬스터)을 돌려준다.
   * 반환 타입을 shared 와이어 계약에서 파생해 FSM이 셸 모듈 타입(`world/roomView.ts`)에 의존하지 않는다
   * (3층 경계 유지). 셸측 구현(`buildRoomSummary`)이 같은 계약에서 파생한 `RoomView`를 돌려 구조적으로 맞물린다.
   * `observerId`는 뷰를 받는 캐릭터다 — 숨은(PHIDDN) 다른 점유자를 그 관찰자 기준으로 뺀다(#247).
   */
  roomSummary(roomId: number, observerId: string): ServerEventPayload<'world:room'> | undefined
  /**
   * 현재 절대 틱 — 셸측 구현은 라이브 월드 묶음 시계(배치 래퍼와 같은 시계)다. 진입 뷰 `character:stats`의
   * 유효 최대치(활성 잠력격발 +100)를 배치 시점으로 판정한다(hydrate 보정값이 아니다).
   */
  now(): number
  /** 본인의 지금 싸움 상태. 방이 해석되지 않거나 계산이 실패하면 `undefined`다. */
  combatState(characterId: string): CombatStateEvent | undefined
}

/**
 * 진입 뷰 발생 — session:* 다음에 `world:room` → `inventory:snapshot{reason:'entry'}` → `character:spells` →
 * `character:stats` → `combat:state` 순으로 보낸다.
 *
 * `placed`는 `place`가 돌려준 유효 엔트리여야 한다(hydrate 결과 아님). 겹친 hydrate에서 place가 no-op이면
 * 레지스트리 엔트리(그사이 줍기 등으로 갱신됐을 수 있음)가 진실이라, 위치·인벤·스탯 모두 그쪽에서 투영한다.
 * world:room은 place 실행 여부와 독립적으로 `placed.character.currentRoom`으로 조회하며 미해석 방이면 생략한다.
 * 인벤 스냅샷(#222 §3.5)은 실명(PBLIND)과 무관하게 보낸다 — 상태 동기화이고 로그 줄을 쓰지 않는다(D12).
 * 배운 주문 목록도 무조건 보낸다 — 배운 주문이 없으면 빈 목록이다(known-spells-event 스펙 G1).
 * 스탯 스냅샷도 같은 이유로 무조건 보낸다 — 클라 패널이 첫 전투·훈련 전에도 체력·금화를 알아야 하며,
 * 그 값의 단일 출처가 `character:stats`다. 최대치 판정 시점은 `liveWorld.now()`
 * 1회다 — hydrate 틱이 아니라 이 프레임을 만드는 시점에 효과가 활성인지 다시 본다.
 * 싸움 상태가 진입 뷰의 마지막 프레임이다. 앞서 보낸 값과 견주지 않고 늘 보내고, 값이 없을 때만 생략한다.
 */
export function emitEntryView(
  liveWorld: SessionLiveWorld,
  placed: LiveCharacter,
  emit: (event: ServerEvent) => void,
): void {
  const summary = liveWorld.roomSummary(placed.character.currentRoom, placed.character._id)
  if (summary !== undefined) {
    // 필드를 재열거하지 않고 스프레드한다 — 계약이 넓어질 때 진입 경로가 조용히 뒤처지지 않는다.
    emit({ type: 'world:room', ...summary })
  }
  emit({
    type: 'inventory:snapshot',
    reason: 'entry',
    items: toInventoryItemViews(placed.inventory),
  })
  emit(characterSpellsEvent(placed.character.spells))
  emit(characterStatsEvent(placed.character, liveWorld.now()))
  const combatState = liveWorld.combatState(placed.character._id)
  if (combatState !== undefined) emit(combatState)
}
