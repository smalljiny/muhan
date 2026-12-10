import type { RoomNode, ServerEvent } from 'shared'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import { createRoomViewProjector } from '../world/roomView.js'
import type { ResolveActorFlags } from '../world/occupantVisibility.js'
import { isolateCall, safeLogError } from './isolate.js'
import type { SendToRoom } from './roomBroadcast.js'

/** 관찰자 전송 의존성 — 핸들러 deps의 부분집합(방 송신기·이름 리졸버·은신 판정·error 로거). */
export interface ObserverBroadcastDeps {
  readonly sendToRoom: SendToRoom
  readonly resolveCharacterName: ResolveCharacterName
  /** 2b 방 뷰의 점유자 은신·투명 판정용 캐릭터 flags 리졸버(PHIDDN·PINVIS·관찰자 PDINVI) — 수신자마다 관찰자 기준으로 투영한다. */
  readonly resolveActorFlags: ResolveActorFlags
  readonly logger: Pick<EntryLogger, 'error'>
}

/** 관찰자 전송 입력 — 행위자별 이벤트 빌더·처치 여부·로그 필드. */
export interface ObserverBroadcast {
  /**
   * 해석된 행위자 이름으로 2a 관찰자 이벤트를 짓는다. `undefined`면 2a를 생략한다(예: 시전 실패).
   * 이름이 해석되지 않으면(`undefined`·빈 문자열) 부르지 않는다(presence 방송기 관례).
   */
  readonly observed: (actorName: string) => ServerEvent | undefined
  /** 대상이 죽었는지 — 참이면 2b `world:room`을 보낸다. */
  readonly killed: boolean
  /** 격리 로그에 실을 호출부 식별 필드. `roomId`·`step`은 이 함수가 덧붙인다. */
  readonly logFields: Readonly<Record<string, unknown>>
  /**
   * 행위자 외에 더 뺄 점유자 id(예: 지원 주문 타인 시전의 대상 — 따로 `magic:received`를 받는다).
   * 2a·2b 모두 `{actorId, ...alsoExclude}`를 제외한다. 미지정이면 행위자만 뺀다.
   */
  readonly alsoExclude?: readonly string[]
}

/**
 * 관찰자 전송 — 행위자(와 `alsoExclude`)를 뺀 방 점유자에게 2a 관찰자 이벤트를, 대상이 죽었으면 이어서 2b `world:room`을
 * 보낸다. 두 하위 단계를 **각각** 격리해 2a 실패와 무관하게 2b를 실행하고, 이 함수는 어떤 경우에도
 * 던지지 않는다 — 뒤따르는 행위자 재조회·응답이 관찰자 전송 실패에 묶이지 않는다.
 * 2b 시점에는 사망 seam이 이미 방 creatures[]에서 죽은 개체를 제거했다.
 * 근접 공격(`combat:observed`)과 주문 시전(`magic:observed`)이 함께 쓴다.
 */
export function broadcastToObservers(
  deps: ObserverBroadcastDeps,
  room: RoomNode,
  actorId: string,
  broadcast: ObserverBroadcast,
): void {
  const logError = safeLogError(deps.logger)
  const exclude = new Set([actorId, ...(broadcast.alsoExclude ?? [])])
  const fields = { ...broadcast.logFields, roomId: room.roomId }

  // 2a — 관찰자 통지. 행위자 이름 미해석이거나 빌더가 생략하면 보내지 않는다(2b·응답에는 영향 없음).
  isolateCall(
    logError,
    { ...fields, step: 'observed' },
    '관찰자 통지 전송 실패 — 2a만 건너뛴다',
    () => {
      const name = deps.resolveCharacterName(actorId)
      if (name === undefined || name === '') return
      const observed = broadcast.observed(name)
      if (observed !== undefined) deps.sendToRoom(room, observed, exclude)
    },
  )

  // 2b — 사망 방 뷰. 수신자마다 그 관찰자 기준으로 숨은 점유자를 뺀다(빌더 예외는 그 수신자만 건너뛴다).
  // 투영기는 전송 1회에 하나 — 점유자 은신 판정·이름을 관찰자끼리 재사용한다.
  if (!broadcast.killed) return
  isolateCall(
    logError,
    { ...fields, step: 'room' },
    '관찰자 방 뷰 전송 실패 — 2b만 건너뛴다',
    () => {
      const project = createRoomViewProjector(
        room,
        deps.resolveCharacterName,
        deps.resolveActorFlags,
      )
      deps.sendToRoom(
        room,
        (observerId) => ({ type: 'world:room', ...project(observerId) }),
        exclude,
      )
    },
  )
}
