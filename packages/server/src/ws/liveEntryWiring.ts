import { shiftCharacterTimers } from '../character/timerShift.js'
import {
  createLiveCharacterEntry,
  type LiveCharacterEntry,
  type LiveCharacterEntryDeps,
} from '../world/liveCharacterEntry.js'
import { CHARACTERS_COLLECTION } from '../world/markCharacterDirty.js'

/**
 * 진입 코어 조립에 필요한 라이브 월드 묶음의 부분집합 — `LiveWorldWiringBundle`이 구조적으로 만족한다.
 * 원시 `(collection, id)` seam(`peekPending`·`whenUnfenced`)은 여기서 'characters'로 좁힌다.
 */
export type LiveEntryBundle = Pick<
  LiveCharacterEntryDeps,
  | 'characterRepo'
  | 'liveRegistry'
  | 'onRoomEntered'
  | 'onRoomLeft'
  | 'peekPendingObjects'
  | 'now'
  | 'logger'
> & {
  readonly peekPending: (collection: string, id: string) => unknown
  readonly whenUnfenced: (collection: string, id: string) => Promise<void>
}

/** 호출자가 1회 만든 인스턴스를 그대로 넘기는 seam — presence 방송기는 이동 seam과 같은 참조여야 한다(#3). */
export type LiveEntryParts = Pick<
  LiveCharacterEntryDeps,
  'resolveRoom' | 'broadcastJoin' | 'broadcastLeave'
>

/**
 * 진입 코어를 단일 인스턴스로 조립한다. 호출자(liveWorldWiring)는 반환값을 liveWorldBinding·lifecyclePort에
 * 함께 넘긴다(#3).
 *
 * 원시 seam의 'characters' 좁힘은 **이 한 곳**에서만 한다(markCharacterDirty 관례 미러) — 좁힘이 흩어지면
 * 컬렉션 리터럴 오타가 조용한 "pending 없음"·"fence 없음"이 되어 미영속 진행도(#124)나 커밋된 금화가
 * 되돌아간다.
 */
export function assembleLiveEntry(
  bundle: LiveEntryBundle,
  parts: LiveEntryParts,
): LiveCharacterEntry {
  return createLiveCharacterEntry({
    characterRepo: bundle.characterRepo,
    liveRegistry: bundle.liveRegistry,
    resolveRoom: parts.resolveRoom,
    onRoomEntered: bundle.onRoomEntered,
    onRoomLeft: bundle.onRoomLeft,
    broadcastJoin: parts.broadcastJoin,
    broadcastLeave: parts.broadcastLeave,
    peekPendingCharacter: (id) => bundle.peekPending(CHARACTERS_COLLECTION, id),
    peekPendingObjects: bundle.peekPendingObjects,
    // 은행 금화 fence 해제 대기 — hydrate가 저장소 조회 선형화 지점 전에 기다린다.
    whenUnfenced: (id) => bundle.whenUnfenced(CHARACTERS_COLLECTION, id),
    // 오프라인 타이머 보정(#250) — 단일 시계(bundle.now)와 이동 규칙을 연결 계층에서 주입한다(D11 순환 회피).
    now: bundle.now,
    shiftTimers: shiftCharacterTimers,
    logger: bundle.logger,
  })
}
