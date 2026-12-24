import type { RoomNode, ServerEvent } from 'shared'
import type { EntryLogger } from '../world/entryLogger.js'
import {
  isPresenceAnnounced,
  isPresenceListed,
  type PresenceAudience,
  type PresenceJoinContext,
  type PresenceLeaveContext,
  type PresenceVisibilityChange,
} from '../world/presence.js'
import type { TryMoveDeps } from '../world/tryMove.js'
import type { MoveActor } from '../world/moveTypes.js'
import { safeLogError } from './isolate.js'
import type { RecipientEventBuilder, SendToRoom } from './roomBroadcast.js'

/**
 * presence 방송기 — 이동자의 이름·플래그와 방송 문맥으로 `world:presence` 이벤트를 만들어
 * 방 송신기(`sendToRoom`)에 이동자를 제외 대상으로 넘겨 보낸다.
 *
 * - 수신자는 송신기가 정한다 — 호출 시점의 `room.occupants` 스냅샷에서 이동자를 뺀 전원이다. 퇴장은
 *   이동자가 아직 출발 방 점유자, 도착은 이미 도착 방 점유자인 상태로 호출된다. 이미 방을 떠난 점유자는
 *   받지 않는다(OQ2).
 * - 바인딩·소켓 유무 판단은 송신기 뒤의 캐릭터 전송 함수가 맡는다. 방송기는 점유자를 걸러 내지 않는다.
 * - 이름이 해석되지 않는(undefined·빈 문자열) 이동자는 이벤트를 만들지 않는다 — `projectRoomView`가
 *   그런 점유자를 목록에서 빼는 기준과 같다.
 * - 전달 여부는 수신자별로 판정한다(`isPresenceListed`, #229 PD7) — 이벤트가 subject 이름을 싣기
 *   때문이다(#247 PD1). 주체 이름·flags는 방송마다 1회 읽어 이벤트 객체를 한 번 만들고, 수신자 flags는
 *   송신기의 수신자별 빌더 안에서 `resolveActorFlags`로 수신자마다 읽는다. 판정이 false인 수신자는 빌더가
 *   undefined를 돌려 로그 없이 건너뛴다(`ws/roomBroadcast.ts`). 숨은(PHIDDN) 주체의 등장·종료는 아무에게도,
 *   투명(PINVIS) 주체의 등장·출발·종료는 투명체 감지(PDINVI)가 없는 수신자에게 가지 않는다. 숨은 주체의
 *   출발(`moved-out`)은 원본대로 보낸다(D13).
 * - `announce`는 이동자 플래그만으로 판정한다(`isPresenceAnnounced`) — 보내는 수신자 모두에게 같은 값이다.
 *   PINVIS 몫은 위 수신자별 전달 판정으로 연결됐고, DM 투명(PDMINV) 목록 필터만 #206에 남는다.
 * - `broadcastVisibility`는 은신 전이(`concealed`·`revealed`, announce false)를 같은 수신 규칙으로 보낸다.
 *   네 번째 인자 audience(기본 `'all'`)로 수신자 범위를 고른다 — 숨어·은신 해제는 `'all'`, 은둔법 적용·투명
 *   해제는 투명을 못 보던 수신자에게만 보내는 `'invisibleTo'`다(`world/presence.ts` `PresenceAudience`).
 *   주체는 호출 시점에 그 방 점유자여야 한다. 방송기는 직전 상태를 모르므로 전이 여부는 호출자가 보장한다 —
 *   `concealed`는 직전에 활성 은신이 아니었다가 숨은 경우(숨어 성공)에만, `revealed`는 남아 있던 `hidden`을
 *   푼 경우(해제 헬퍼)에만 부른다.
 *
 * 예외 계약: 방송기는 **절대 예외를 밖으로 던지지 않는다**. 호출자(`tryMove`, 진입 코어의
 * `place/release`)는 방송 뒤에 점유 상태 갱신을 이어 가므로, 방송 예외가 새면 갱신이 중간에 끊긴다.
 * 주체 이름·플래그 조회 실패는 이번 방송 전체를 건너뛰고 `logger.error`로 흔적을 남긴다(무로그 삼킴 금지).
 * 수신자 플래그 조회·전송 실패의 격리·로깅은 송신기 계약(`ws/roomBroadcast.ts`)이 맡는다 — 그 수신자만
 * 건너뛰고 나머지 수신자에게 계속 보낸다.
 */

/** 방송기 logger seam — 진입 코어의 `EntryLogger` 관례를 그대로 쓴다(라이브 월드 묶음 logger와 호환). */
export type PresenceBroadcasterLogger = Pick<EntryLogger, 'error'>

export interface PresenceBroadcasterDeps {
  /** 이동자 표시 이름 조회. 미해석이면 undefined. */
  readonly resolveCharacterName: (characterId: string) => string | undefined
  /** 캐릭터 플래그(hex string) 조회 — 주체의 PHIDDN·PINVIS·PDMINV와 수신자의 PDINVI 판정 입력. */
  readonly resolveActorFlags: (characterId: string) => string
  /** 방 점유자(제외 대상 뺌)에게 이벤트 전송. 수신자별 격리·로깅은 송신기의 몫이며 던지지 않는다. */
  readonly sendToRoom: SendToRoom
  /** 조회 예외와 최후 방어선 예외를 삼킬 때 흔적을 남긴다. */
  readonly logger: PresenceBroadcasterLogger
}

/**
 * 은신 전이 방송 — 주체가 있는 방의 주체 외 점유자 중 audience(기본 `'all'`)가 고른 수신자에게
 * `concealed`·`revealed`를 보낸다. 던지지 않는다.
 */
export type BroadcastVisibility = (
  room: RoomNode,
  actor: Pick<MoveActor, 'characterId'>,
  change: PresenceVisibilityChange,
  audience?: PresenceAudience,
) => void

export interface PresenceBroadcaster {
  readonly broadcastLeave: TryMoveDeps['broadcastLeave']
  readonly broadcastJoin: TryMoveDeps['broadcastJoin']
  readonly broadcastVisibility: BroadcastVisibility
}

/** 은신 전이 방송 문맥. */
interface PresenceVisibilityContext {
  readonly change: PresenceVisibilityChange
}

/** 방송기가 다루는 모든 문맥. */
type PresenceContext = PresenceLeaveContext | PresenceJoinContext | PresenceVisibilityContext

/** `world:presence` 이벤트 타입. */
export type PresenceEvent = Extract<ServerEvent, { type: 'world:presence' }>

/** 이벤트 주체(이동자) 참조. */
export interface PresenceSubject {
  readonly characterId: string
  readonly name: string
}

/**
 * `world:presence` 이벤트를 만드는 순수 헬퍼. `moved-out`에만 `direction`(사용 출구 이름)과 `fled`(도망 퇴장
 * 여부, `mode === 'flee'`)를 싣고, 나머지 변화에는 두 키를 두지 않는다. `mode` 자체는 이벤트에 싣지 않는다.
 * `exited`·`concealed`·`revealed`는 스키마가 announce false 리터럴만 허용하므로 `announce` 인자를 무시한다.
 */
export function buildPresenceEvent(
  roomId: number,
  subject: PresenceSubject,
  ctx: PresenceContext,
  announce: boolean,
): PresenceEvent {
  return {
    type: 'world:presence',
    roomId,
    subject: { kind: 'player', characterId: subject.characterId, name: subject.name },
    change: toWireChange(ctx, announce),
  }
}

// exited·concealed·revealed는 스키마가 announce false 리터럴만 허용하므로 인자와 무관하게 false다.
function toWireChange(ctx: PresenceContext, announce: boolean): PresenceEvent['change'] {
  switch (ctx.change) {
    case 'moved-out':
      // 도망 퇴장(mode flee)이면 fled true — 클라는 문구만 "도망을 갑니다"로 가른다.
      return { change: 'moved-out', direction: ctx.exit.name, announce, fled: ctx.mode === 'flee' }
    case 'exited':
    case 'concealed':
    case 'revealed':
      return { change: ctx.change, announce: false }
    case 'moved-in':
    case 'entered':
      return { change: ctx.change, announce }
  }
}

export function createPresenceBroadcaster(deps: PresenceBroadcasterDeps): PresenceBroadcaster {
  // 로깅 자체의 실패도 호출자(점유 상태 갱신 경로)로 새지 않게 삼킨다.
  const logError = safeLogError(deps.logger)

  const broadcast = (
    room: RoomNode,
    actor: Pick<MoveActor, 'characterId'>,
    ctx: PresenceContext,
    audience: PresenceAudience = 'all',
  ): void => {
    try {
      const build = preparePresence(deps, logError, room, actor, ctx, audience)
      // 이동자를 제외 대상으로 넘겨 송신기에 위임한다. 점유자 스냅샷·수신자별 격리는 송신기 계약이다.
      if (build !== undefined) deps.sendToRoom(room, build, new Set([actor.characterId]))
    } catch (err) {
      // 최후 방어선 — 준비 단계 catch·송신기 밖에서 난 예외도 호출자로 새지 않게 한다.
      logError({ err, actorId: actor.characterId, roomId: room.roomId }, 'presence 방송 실패')
    }
  }

  return {
    broadcastLeave: broadcast,
    broadcastJoin: broadcast,
    broadcastVisibility: (room, actor, change, audience) =>
      broadcast(room, actor, { change }, audience),
  }
}

// 주체 이름·플래그 조회 → 수신자별 빌더. 조회 실패·이름 미해석이면 undefined(방송 생략).
function preparePresence(
  deps: PresenceBroadcasterDeps,
  logError: ReturnType<typeof safeLogError>,
  room: RoomNode,
  actor: Pick<MoveActor, 'characterId'>,
  ctx: PresenceContext,
  audience: PresenceAudience,
): RecipientEventBuilder | undefined {
  try {
    const name = deps.resolveCharacterName(actor.characterId)
    if (name === undefined || name === '') return undefined
    const flags = deps.resolveActorFlags(actor.characterId)
    const subject = { characterId: actor.characterId, flags }
    const event = buildPresenceEvent(
      room.roomId,
      { characterId: actor.characterId, name },
      ctx,
      isPresenceAnnounced(flags, ctx.change),
    )
    // 수신자 flags 조회 예외는 송신기의 수신자별 격리가 로깅하고 그 수신자만 건너뛴다.
    return (recipientId) => {
      const recipient = { characterId: recipientId, flags: deps.resolveActorFlags(recipientId) }
      return isPresenceListed(ctx.change, subject, recipient, audience) ? event : undefined
    }
  } catch (err) {
    logError(
      { err, actorId: actor.characterId, roomId: room.roomId, change: ctx.change },
      'presence 방송 준비 실패 — 이번 방송을 건너뛴다',
    )
    return undefined
  }
}
