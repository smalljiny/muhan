import type { MagicObservedEvent, RoomNode, ServerEvent } from 'shared'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { ResolveCharacterName } from '../world/roomTargetResolvers.js'
import { createRoomViewProjector, type RoomViewSources } from '../world/roomView.js'
import { F_ISSET, PINVIS } from '../world/hexFlags.js'
import { isInvisibleTo, type ResolveActorFlags } from '../world/occupantVisibility.js'
import { isolateCall, safeLogError } from './isolate.js'
import type { RecipientEventBuilder, SendToRoom } from './roomBroadcast.js'

/** 관찰자 전송 의존성 — 핸들러 deps의 부분집합(방 송신기·이름 리졸버·은신 판정·error 로거). */
export interface ObserverBroadcastDeps {
  readonly sendToRoom: SendToRoom
  readonly resolveCharacterName: ResolveCharacterName
  /**
   * 캐릭터 flags 리졸버(PHIDDN·PINVIS·관찰자 PDINVI). 2a는 행위자·`subjectIds`·관찰자의 투명 판정에, 2b는 방 뷰의
   * 점유자 은신·투명 판정에 쓴다 — 둘 다 수신자마다 관찰자 기준이다.
   */
  readonly resolveActorFlags: ResolveActorFlags
  readonly logger: Pick<EntryLogger, 'error'>
}

/** 2b 방 뷰까지 보내는 전송의 의존성 — 방 뷰 입력 묶음을 더한다(관찰자 전송·아이템 관찰자). */
export type ObserverRoomViewDeps = ObserverBroadcastDeps & RoomViewSources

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
  /**
   * 행위자 외에 2a 투명 필터로 볼 플레이어 대상 id(예: 지원 주문의 player 대상). 이 중 하나라도 관찰자에게
   * `isInvisibleTo`면 그 관찰자는 2a를 받지 않는다(스펙 §3.9, D13). 몬스터 대상은 넣지 않는다. 2b에는 쓰지 않는다.
   */
  readonly subjectIds?: readonly string[]
}

/**
 * 2a 수신자별 빌더 — 행위자 또는 `subjectIds`의 대상이 그 관찰자에게 투명(`isInvisibleTo`)이면 `undefined`로
 * 건너뛴다(D13, 원본은 "누군가"로 가리지만 포트는 노출만 막는다). 은신(PHIDDN)은 보지 않는다(D12).
 *
 * 행위자·대상 flags는 첫 수신자 판정 때 1회 읽어 memo한다 — 송신 시점의 라이브 값이고 관찰자 수와 무관하게
 * 캐릭터당 1회다. 아무도 투명하지 않으면 관찰자 flags를 읽지 않고 같은 이벤트를 돌려준다.
 *
 * 비공개 — 유일한 소비처는 `broadcastToObservers` 2a다(동작은 그 함수의 테스트로 검증한다). 행위자 1인의
 * 관찰 통지(줍기·잠력격발)는 `actorObservedFor`를 쓴다 — `broadcastToObservers`와 합치지 않는다(스펙 §3.3, 2b 사망 방 뷰가 없고 각자 격리 단계를 따로 둔다).
 */
function invisibilityFilteredBuilder(
  resolveActorFlags: ResolveActorFlags,
  observed: ServerEvent,
  partyIds: readonly string[],
): RecipientEventBuilder {
  let parties: ReadonlyArray<{ readonly id: string; readonly flags: string }> | undefined
  return (observerId) => {
    parties ??= partyIds.map((id) => ({ id, flags: resolveActorFlags(id) }))
    // 투명한 당사자가 없으면 관찰자 PDINVI와 무관하게 결과가 같다 — 관찰자 flags 합성을 건너뛴다.
    if (!parties.some(({ flags }) => F_ISSET(flags, PINVIS))) return observed
    const observerFlags = resolveActorFlags(observerId)
    const unseen = parties.some(({ id, flags }) =>
      isInvisibleTo(flags, observerFlags, id, observerId),
    )
    return unseen ? undefined : observed
  }
}

/**
 * 행위자 1인의 관찰 통지를 방 송신 인자로 만든다 — 줍기 `item:observed`·잠력격발 `combat:upDmgObserved`가 쓴다.
 * 행위자 flags를 1회 읽어 투명(PINVIS)이 아니면 고정 이벤트를 그대로 돌려준다(기존 와이어·송신 형태 유지).
 * 투명이면 관찰자마다 `isInvisibleTo`로 판정해 감지 못하는 관찰자는 건너뛰는 빌더를 돌려준다(#259 D1).
 */
export function actorObservedFor(
  resolveActorFlags: ResolveActorFlags,
  observed: ServerEvent,
  actorId: string,
): ServerEvent | RecipientEventBuilder {
  return actorObservedForFlags(resolveActorFlags, observed, actorId, resolveActorFlags(actorId))
}

/**
 * `actorObservedFor`의 스냅샷 변형 — 행위자 flags를 다시 읽지 않고 호출부가 합성한 `actorFlags`로 판정한다.
 * 숨어 `world:hideObserved`·낙상 `world:fellObserved`처럼 행동 시각 스냅샷으로 투명을 판정하는 통지가 쓴다.
 */
export function actorObservedForFlags(
  resolveActorFlags: ResolveActorFlags,
  observed: ServerEvent,
  actorId: string,
  actorFlags: string,
): ServerEvent | RecipientEventBuilder {
  if (!F_ISSET(actorFlags, PINVIS)) return observed
  return (observerId) =>
    isInvisibleTo(actorFlags, resolveActorFlags(observerId), actorId, observerId)
      ? undefined
      : observed
}

/** 행위자 참조 — 관찰자·대상 통지의 `actor`(occupantRef, 스키마에서 파생한다). */
export type ActorRef = MagicObservedEvent['actor']

/**
 * 대상 통지의 행위자 참조 — 행위자가 그 수신자에게 투명(`isInvisibleTo`)이면 `null`을 돌려준다(D20). 원본은
 * 대상에게도 `%M`으로 알리고 PDINVI 없는 수신자에게는 "누군가"로 찍는다(misc.c:138-140, io.c:613-620) — 포트는
 * 송신을 막지 않고 행위자만 비운다. 행위자 flags는 송신 직전의 라이브 값이다. 행위자가 투명하지 않으면 수신자
 * flags를 읽지 않는다. 지원 `magic:received`와 버프 `magic:buffReceived`가 같이 쓴다.
 */
export function actorRefFor(
  resolveActorFlags: ResolveActorFlags,
  actor: ActorRef,
  recipientId: string,
): ActorRef | null {
  const actorFlags = resolveActorFlags(actor.characterId)
  if (!F_ISSET(actorFlags, PINVIS)) return actor
  const recipientFlags = resolveActorFlags(recipientId)
  return isInvisibleTo(actorFlags, recipientFlags, actor.characterId, recipientId) ? null : actor
}

/**
 * 관찰자 전송 — 행위자(와 `alsoExclude`)를 뺀 방 점유자에게 2a 관찰자 이벤트를, 대상이 죽었으면 이어서 2b `world:room`을
 * 보낸다. 두 하위 단계를 **각각** 격리해 2a 실패와 무관하게 2b를 실행하고, 이 함수는 어떤 경우에도
 * 던지지 않는다 — 뒤따르는 행위자 재조회·응답이 관찰자 전송 실패에 묶이지 않는다.
 * 2b 시점에는 사망 seam이 이미 방 creatures[]에서 죽은 개체를 제거했다.
 * 근접 공격(`combat:observed`)과 주문 시전(`magic:observed`)이 함께 쓴다.
 * 2a는 수신자별 빌더로 보내 행위자·`subjectIds` 대상을 못 보는(투명, PDINVI 없음) 관찰자를 건너뛴다(스펙 §3.9).
 */
export function broadcastToObservers(
  deps: ObserverRoomViewDeps,
  room: RoomNode,
  actorId: string,
  broadcast: ObserverBroadcast,
): void {
  const logError = safeLogError(deps.logger)
  const exclude = new Set([actorId, ...(broadcast.alsoExclude ?? [])])
  const fields = { ...broadcast.logFields, roomId: room.roomId }

  // 2a — 관찰자 통지. 행위자 이름 미해석이거나 빌더가 생략하면 보내지 않는다(2b·응답에는 영향 없음).
  // 수신자마다 행위자·subjectIds 대상의 투명 판정으로 관찰자를 거른다(스펙 §3.9 행 5).
  isolateCall(
    logError,
    { ...fields, step: 'observed' },
    '관찰자 통지 전송 실패 — 2a만 건너뛴다',
    () => sendObserved(deps, room, actorId, broadcast, exclude),
  )

  // 2b — 사망 방 뷰. 수신자마다 그 관찰자 기준으로 숨은 점유자를 뺀다(빌더 예외는 그 수신자만 건너뛴다).
  // 2a 투명 필터는 쓰지 않는다 — exclude 외 전원이 받고, 투명 행위자는 각자의 방 뷰 투영에서 빠진다.
  // 투영기는 전송 1회에 하나 — 점유자 은신 판정·이름을 관찰자끼리 재사용한다.
  if (!broadcast.killed) return
  isolateCall(logError, { ...fields, step: 'room' }, '관찰자 방 뷰 전송 실패 — 2b만 건너뛴다', () =>
    sendDeathRoom(deps, room, exclude),
  )
}

function sendObserved(
  deps: ObserverBroadcastDeps,
  room: RoomNode,
  actorId: string,
  broadcast: ObserverBroadcast,
  exclude: ReadonlySet<string>,
): void {
  const name = deps.resolveCharacterName(actorId)
  if (name === undefined || name === '') return
  const observed = broadcast.observed(name)
  if (observed === undefined) return
  const partyIds = [actorId, ...(broadcast.subjectIds ?? [])]
  deps.sendToRoom(
    room,
    invisibilityFilteredBuilder(deps.resolveActorFlags, observed, partyIds),
    exclude,
  )
}

function sendDeathRoom(
  deps: ObserverRoomViewDeps,
  room: RoomNode,
  exclude: ReadonlySet<string>,
): void {
  const project = createRoomViewProjector(room, deps)
  deps.sendToRoom(room, (observerId) => ({ type: 'world:room', ...project(observerId) }), exclude)
}
