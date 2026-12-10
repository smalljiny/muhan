/**
 * 방 입·퇴장 통지(presence) 문맥 타입과 `announce` 판정 순수 함수.
 *
 * 원본 근거 (`legacy/muhan/src`):
 * - 이동 퇴장 — `command2.c` `move()`: `"%M이 %s쪽으로 갔습니다."`를 출발 방의 다른 플레이어에게
 *   보내며, 이동자가 DM 투명(`PDMINV`)이면 보내지 않는다.
 * - 도착 — `room.c` `add_ply_rom()`: `"%M%j 도착하였습니다."`를 도착 방의 다른 플레이어에게 보내며,
 *   이동자가 DM 투명(`PDMINV`) 또는 은신(`PHIDDN`)이면 보내지 않는다. 이동 도착과 접속 진입이 같은
 *   함수를 지나므로 `moved-in`과 `entered`는 같은 규칙을 따른다.
 * - 접속 종료 — `player.c` `uninit_ply()`: 방 메시지가 없다. 그래서 `exited`는 항상 억제한다.
 *
 * 이동 퇴장은 은신(`PHIDDN`)을 억제하지 않고 도착만 억제한다. 원본 그대로의 비대칭이다(as-shipped).
 *
 * 판정은 두 단계다.
 * - **전달 여부(`isPresenceListed`)** — 수신자별로 판정한다(#229 PD7, 스펙 §3.9). 이벤트가
 *   `subject`(characterId·name)를 싣고 클라이언트는 `announce`와 무관하게 그 사람을 점유자 목록에 넣으므로,
 *   `announce`만 false로 보내면 목록에 없어야 할 사람의 이름이 샌다(#247 PD1). 그래서 방 뷰의 점유자 목록과
 *   같은 판정(`world/occupantVisibility.ts`)으로 그 수신자에게 이벤트 자체를 보내지 않는다.
 *   - 등장(`moved-in`·`entered`)과 종료(`exited`)는 주체가 그 수신자에게 `isHiddenFrom`(은신, 또는 수신자가
 *     투명체 감지(PDINVI)를 갖지 않을 때의 투명)이면 보내지 않는다(room.c:637). 종료는 원본 `uninit_ply()`가
 *     방에 알리지 않고, 그런 사람은 그 수신자 목록에 이미 없으므로 보낼 이유가 없다.
 *   - 출발(`moved-out`)은 원본 `move()`대로 PHIDDN과 무관하게 보내고, 주체가 그 수신자에게 `isInvisibleTo`일
 *     때만 보내지 않는다(D13 — 원본은 "누군가"로 출발 문장을 내지만 포트는 노출만 막는다).
 *   - 은신 전이(`concealed`·`revealed`)는 audience로 수신자 범위를 고른다. `'all'`(숨어·은신 해제)은
 *     주체가 그 수신자에게 `isInvisibleTo`면 보내지 않는다 — 투명한 사람은 감지 없는 수신자 목록에 없으므로
 *     숨어 성공(`concealed`)으로 이름이 새지 않고, 은신 해제(`revealed`)로 목록에 들어가지 않는다. `'invisibleTo'`(은둔법 적용·투명 해제)는 투명을 못 보던 수신자 —
 *     PDINVI가 없는 수신자 — 에게만 보낸다. 해제 시점의 주체에는 PINVIS가 없으므로 수신자 PDINVI만 본다. 두 전이 모두
 *     주체가 은신(PHIDDN)이면 보내지 않는다 — 은둔법 `concealed`는 은신한 사람의 이름을 내지 않고, 투명 해제
 *     `revealed`는 방어 한 겹이다.
 *   - 본인 수신자는 항상 true다(방 송신기가 본인을 제외하므로 실제로는 오지 않는다).
 * - **문장 여부(`isPresenceAnnounced`)** — 전달하는 이벤트의 원본 메시지 표시 여부. `PDMINV` 억제는
 *   이벤트를 막지 않고 `announce`만 false로 만든다(PDMINV 목록 필터는 #129 몫).
 *
 * 은신 전이(`concealed`·`revealed`)는 같은 방에서 숨어 성공·은신 해제로 관찰자 목록이 바뀌는 델타다.
 * 원본에 목록 변화 문장이 없으므로 `announce`는 항상 false다.
 *
 * 만료(`hidden.until < now`)는 PHIDDN을 끄지만 그 순간 전이 델타를 보내지 않는다. 만료된 `hidden`이 남은
 * 캐릭터가 해제 지점 명령을 실행하면 해제 헬퍼(`ws/stealthRelease.ts`)가 `hidden`을 정리하며 `revealed`를
 * 보내 관찰자 목록에 복귀시킨다. 행동 없는 순수 만료는 관찰자의 다음 `world:room`까지 목록 반영이 늦다.
 * 수신자별 가시성 중 DM 투명(PDMINV) 목록 필터는 #129 몫으로 남는다.
 */
import type { ExitEdge, RoomNode } from 'shared'
import { F_ISSET, PDMINV, PHIDDN } from './hexFlags.js'
import { detectsInvisible, isHiddenFrom, isInvisibleTo } from './occupantVisibility.js'
// type-only import라 tryMove.ts와의 순환은 컴파일 시 지워진다.
import type { MoveActor, MoveMode } from './tryMove.js'

/** 점유 변화 종류 — `world:presence` 이벤트의 `change`와 같은 값. */
export type PresenceChange =
  'moved-out' | 'moved-in' | 'entered' | 'exited' | PresenceVisibilityChange

/** 은신 전이 변화 — 같은 방에서 숨어 성공(`concealed`)·은신 해제(`revealed`). */
export type PresenceVisibilityChange = 'concealed' | 'revealed'

/** 퇴장 방송 문맥 — 이동 퇴장(모드·사용 출구 포함) 또는 세션 종료로 인한 점유 해제. */
export type PresenceLeaveContext =
  | { readonly change: 'moved-out'; readonly mode: MoveMode; readonly exit: ExitEdge }
  | { readonly change: 'exited' }

/** 도착 방송 문맥 — 이동 도착(모드·사용 출구 포함) 또는 접속 진입으로 인한 점유. */
export type PresenceJoinContext =
  | { readonly change: 'moved-in'; readonly mode: MoveMode; readonly exit: ExitEdge }
  | { readonly change: 'entered' }

/**
 * 이동자 플래그(hex string)와 변화 종류로 원본 메시지 표시 여부(`announce`)를 판정한다.
 *
 * | change | false가 되는 조건 |
 * |---|---|
 * | moved-out | PDMINV |
 * | moved-in, entered | PDMINV 또는 PHIDDN |
 * | exited, concealed, revealed | 항상 |
 */
export function isPresenceAnnounced(flags: string, change: PresenceChange): boolean {
  switch (change) {
    case 'moved-out':
      return !F_ISSET(flags, PDMINV)
    case 'moved-in':
    case 'entered':
      return !F_ISSET(flags, PDMINV) && !F_ISSET(flags, PHIDDN)
    case 'exited':
    case 'concealed':
    case 'revealed':
      return false
  }
}

/**
 * 은신 전이(`concealed`·`revealed`)의 수신자 범위.
 * - `'all'` — 숨어 성공·은신 해제. 방의 다른 사람 전원이 대상이다(투명한 주체는 감지 없는 사람에게서 거른다).
 * - `'invisibleTo'` — 은둔법 적용·투명 해제. 투명을 못 보던 사람(PDINVI 없음)에게만 보낸다.
 * 등장·출발·종료는 audience를 보지 않는다.
 */
export type PresenceAudience = 'all' | 'invisibleTo'

/** 판정에 쓰는 캐릭터 — id(본인 예외)와 지금 시각의 합성 P-flag hex. */
export interface PresenceParty {
  readonly characterId: string
  readonly flags: string
}

/**
 * 변화 종류·주체·수신자로 이 이벤트를 그 수신자에게 보낼지 판정한다(PD7). false면 그 수신자를 건너뛴다.
 *
 * | change | 보내지 않는 조건 |
 * |---|---|
 * | moved-in, entered, exited | `isHiddenFrom(subject, recipient)` |
 * | moved-out | `isInvisibleTo(subject, recipient)` — PHIDDN은 보낸다 |
 * | concealed | all: `isInvisibleTo(subject, recipient)` / invisibleTo: 수신자 PDINVI 또는 주체 PHIDDN |
 * | revealed | all: `isInvisibleTo(subject, recipient)` / invisibleTo: 수신자 PDINVI 또는 주체 PHIDDN |
 *
 * 본인 수신자는 항상 true다.
 */
export function isPresenceListed(
  change: PresenceChange,
  subject: PresenceParty,
  recipient: PresenceParty,
  audience: PresenceAudience = 'all',
): boolean {
  if (subject.characterId === recipient.characterId) return true
  const hidden = (): boolean =>
    isHiddenFrom(subject.flags, recipient.flags, subject.characterId, recipient.characterId)
  const invisible = (): boolean =>
    isInvisibleTo(subject.flags, recipient.flags, subject.characterId, recipient.characterId)
  switch (change) {
    case 'moved-in':
    case 'entered':
    case 'exited':
      return !hidden()
    case 'moved-out':
      return !invisible()
    case 'concealed':
      if (audience === 'all') return !invisible()
      // audience invisibleTo — 은둔법 적용. 은신(PHIDDN)한 주체는 감지 없는 수신자 목록에도 없으므로 이름을
      // 내지 않는다(revealed와 대칭).
      return !detectsInvisible(recipient.flags) && !F_ISSET(subject.flags, PHIDDN)
    case 'revealed':
      // audience all — 은신 해제. 투명한 주체는 감지 없는 수신자 목록에 없으므로 이름을 내지 않는다.
      // 은신 해제의 revealed는 hidden을 정리한 뒤 보내므로 주체에 PHIDDN이 없다 — 투명만 거른다.
      if (audience === 'all') return !invisible()
      // audience invisibleTo — 투명 해제. 주체가 아직 은신(PHIDDN)이면 목록에 넣지 않는다(방어 한 겹 — 해제
      // 지점은 은신 해제를 먼저 하므로 실제로는 PHIDDN이 없다).
      return !detectsInvisible(recipient.flags) && !F_ISSET(subject.flags, PHIDDN)
  }
}

/** 전송이 연결되지 않은 호출자의 기본 퇴장 방송 — no-op. */
export const noopBroadcastLeave = (
  _room: RoomNode,
  _actor: MoveActor,
  _ctx: PresenceLeaveContext,
): void => {}

/** 전송이 연결되지 않은 호출자의 기본 도착 방송 — no-op. */
export const noopBroadcastJoin = (
  _room: RoomNode,
  _actor: MoveActor,
  _ctx: PresenceJoinContext,
): void => {}
