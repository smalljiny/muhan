import type { RoomNode, ServerEventPayload } from 'shared'
import { hasFlag, XSECRT, XINVIS, XNOSEE } from './door.js'
import { F_ISSET, OHIDDN, OSCENE, OINVIS, MHIDDN, MINVIS } from './hexFlags.js'

/**
 * 방 표시 변환 — `RoomNode`(라이브 그래프 노드)를 클라이언트 표시용 뷰로 거르는 순수 함수.
 *
 * 오라클 `legacy/muhan/src/room.c` 방 표시 루틴 + `object.c:174 list_obj` 이식: 방을 볼 때
 * 숨김 아이템(OHIDDN·OSCENE·OINVIS)·숨김 몬스터(MHIDDN·MINVIS)·죽은 개체·비밀 출구
 * (XSECRT·XINVIS·XNOSEE)는 목록에 나오지 않는다.
 *
 * **표시 필터 ≠ 통행 게이트(의도된 비대칭)**: 여기서 제외한 XSECRT/XINVIS 출구도 `tryMove`의
 * 출구 해석(XNOSEE만 제외)은 계속 통행시킨다 — 비밀 출구는 목록에서 사라지되 방향을 직접
 * 입력하면 지나갈 수 있는 오라클 동작이다. 일관성 목적으로 `tryMove`를 고치지 않는다.
 *
 * **관찰자 의존은 점유자 은신(PHIDDN)뿐**: 세 번째 인자 `visibility`의 관찰자 기준으로 숨은 점유자를
 * 뺀다(아래 1번 게이트, #247). 투명체 감지(PDINVI) 보유자가 숨김 개체를 보는 오라클 예외는 여전히 범위
 * 밖이다(후속 항목, #129) — 아이템·몬스터·출구는 PDINVI 미보유 플레이어 기준(오라클 기본 경로)으로
 * 무조건 제외한다. 본인 제외도 하지 않는다 — 관찰자 본인은 숨어 있어도 싣고 본인 필터는 클라이언트가
 * 수행한다(스펙 §4, 숨어 스펙 D8).
 *
 * ## ⚠ 일부만 구현한 두 게이트 — 연결 토픽이 먼저 여기를 열어야 한다
 * 오라클 `room.c` 방 표시는 이 함수가 다 구현하지 않은 게이트를 둘 더 갖는다. 두 게이트의 현재 상태는
 * 다르다 — 1번은 PHIDDN만 연결됐고 나머지는 아직 누출 경로가 없으며, 2번(실명)은 지금 오라클과 다르게
 * 동작한다. 게이트를 열 때 이 함수를 함께 고치지 않으면 회귀 테스트가 잡지 못한다(누락된 필터는
 * 실패가 아니라 과다 노출로 나타난다).
 *
 * 1. **점유자 은신·투명 필터 — PHIDDN만 연결됨(#247)** — `room.c:637` 표시 루틴은 `PHIDDN`(은신)·
 *    `PINVIS`(투명, PDINVI 보유자는 예외 통과)·`PDMINV`(DM 투명) 플레이어를 제외한다. 이 함수는
 *    `visibility.isOccupantHidden`(wiring이 `resolveActorFlags`의 PHIDDN으로 만든다)이 true인
 *    점유자를 관찰자 본인이 아니면 뺀다. `PINVIS`·PDINVI 예외·`PDMINV`·광원은 #129에 남는다 —
 *    `PDMINV`는 영속 필드(`dmInvisible`)에서 합성되지만 그 필드를 켜는 DM 투명 명령이 아직 없고,
 *    `PINVIS`는 `buffs`(SINVIS)에서 파생되나 그 버프를 거는 라이브 writer가 버프 시전(#229) 전까지
 *    없다. 둘 중 하나라도 연결되면 `isOccupantHidden`(또는 이 필터)을 함께 넓혀야 한다.
 * 2. **광원·실명 게이트 없음** — `room.c:540`은 어두운 방에서 광원이 없거나 관찰자가 `PBLIND`면
 *    이름·설명·출구·내용물 **전부**를 숨기고 "너무 어두워서 볼 수가 없습니다."만 출력한다. 이 포트는
 *    `RDARK`·`has_light`를 어디에도 모델링하지 않았다(`packages/`·`data/world/` 전수 grep 0건).
 *    `PBLIND`는 `statusEffects`에서 파생되고 라이브(#189, 개안술 #228)이므로, 실명 플레이어에게도 방
 *    내용이 그대로 표시되는 차이가 지금 재현된다. 게이트 구현(이 함수의 반환 계약 재검토 포함)은
 *    #129 담당이다.
 *
 * **같은 전제에 기대는 두 번째 지점**: `ws/presenceBroadcaster.ts`의 `world:presence`는 `announce`가
 * false여도 `subject`(characterId·name)를 싣고, 클라이언트는 announce와 무관하게 그 사람을 점유자
 * 목록에 넣는다. PHIDDN 몫은 닫혔다(#247) — 숨은 주체의 등장(`moved-in`·`entered`)과 종료(`exited`)는
 * 이벤트 자체를 보내지 않고(`world/presence.ts` `isPresenceListed`), 같은 방에서 은신이 켜지고 풀리면
 * `concealed`·`revealed`(announce false)로 관찰자 목록에서 빼고 넣는다. 출발(`moved-out`)은 원본대로 보낸다. PINVIS·
 * PDMINV 몫은 #129에 남는다 — 1번 게이트를 그쪽으로 넓힐 때 `isPresenceListed`도 함께 넓혀야 한다.
 *
 * **세 번째 지점**: `ws/handlers/attack.ts`의 `buildObservedEvent`가 보내는 `combat:observed`도
 * 공격자의 `characterId`·이름을 가시성 게이트 없이 방 점유자 전원에게 싣는다(D7). PHIDDN 공격자는
 * 이 이벤트 전에 은신이 풀리므로(#247) 남은 것은 PINVIS·PDMINV 몫이다 — 1번 게이트를 그쪽으로 열 때
 * `world:presence`와 함께 이 지점도 같이 열어야 한다(#129).
 *
 * 1번 게이트가 관찰자를 변환 인자로 요구하므로 `world:room`은 방 단위 fan-out 캐시가 아니라 수신자별
 * 페이로드다 — 방 단위 전송 경로는 `SendToRoom`의 수신자별 이벤트 빌더로 투영한다(`ws/roomBroadcast.ts`).
 * 그 빌더는 전송마다 `createRoomViewProjector`를 1회 만들어 관찰자 무관 판정을 관찰자끼리 재사용한다.
 *
 * 두 flags 표현이 섞인다: 출구는 바이트당 한 원소인 `number[]`라 `door.hasFlag`, 아이템·몬스터는
 * 16자 hex string이라 `hexFlags.F_ISSET`을 쓴다.
 */

/**
 * 방 표시 뷰 — shared `world:room` 와이어 계약의 페이로드(`ServerEventPayload`)에서 전송 메타 `refresh`를 뺀 파생 타입이다.
 * `refresh`는 방 내용이 아니라 보낸 경로의 표지라 송신 측(roomChangedNotifier)이 붙인다. 수기 재선언을
 * 두지 않아 스키마-변환 드리프트가 타입 에러로 즉시 드러난다(계약에 필드가 늘면 이 함수가 깨진다).
 * `shortDesc`는 계약에 없다 — 2341방 중 2327방이 빈 문자열이라 싣지 않는다(스펙 §3.1).
 */
export type RoomView = Omit<ServerEventPayload<'world:room'>, 'refresh'>

/** 방 표시에서 감추는 출구 비트(XSECRT 비밀·XINVIS 투명·XNOSEE 불가시)가 하나라도 있으면 true. */
function isExitHidden(flags: number[]): boolean {
  return hasFlag(flags, XSECRT) || hasFlag(flags, XINVIS) || hasFlag(flags, XNOSEE)
}

/** 방 바닥 목록에서 감추는 아이템 비트(OHIDDN·OSCENE·OINVIS — 오라클 object.c:174 list_obj). */
function isItemHidden(flags: string): boolean {
  return F_ISSET(flags, OHIDDN) || F_ISSET(flags, OSCENE) || F_ISSET(flags, OINVIS)
}

/** 방 표시에서 감추는 몬스터 비트(MHIDDN·MINVIS). 생존 판정(hpcur)은 별개라 여기 넣지 않는다. */
function isCreatureHidden(flags: string): boolean {
  return F_ISSET(flags, MHIDDN) || F_ISSET(flags, MINVIS)
}

/** characterId가 지금 은신(PHIDDN) 중이면 true — wiring이 1회 만들어 모든 방 뷰 생산자가 공유한다. */
export type IsOccupantHidden = (characterId: string) => boolean

/**
 * 점유자 가시성 — 누가 보는가(`observerId`)와 어떤 점유자가 숨었는가(`isOccupantHidden`, PHIDDN).
 * 선택 인자로 두지 않는다: 새 호출처가 필터를 빠뜨리면 타입 단계에서 드러나야 한다(누락은 과다 노출).
 */
export interface OccupantVisibility {
  /** 이 뷰를 받는 캐릭터. 숨어 있어도 본인 뷰에는 본인이 남는다(D8). */
  readonly observerId: string
  /** characterId가 지금 은신(PHIDDN) 중이면 true. 만료된 은신은 false여야 한다. */
  readonly isOccupantHidden: IsOccupantHidden
}

/** 관찰자 기준 방 뷰 투영기 — 같은 방·같은 전송 안에서 관찰자마다 부른다. */
export type RoomViewProjector = (observerId: string) => RoomView

/** 관찰자 무관 부분(출구·아이템·몬스터). 방 노드만으로 정해진다. */
function projectRoomBase(room: RoomNode): Omit<RoomView, 'occupants'> {
  return {
    roomId: room.roomId,
    // 빈 문자열도 그대로 옮긴다 — 표시 fallback('이름 없는 곳'·'설명이 없다.')은 표시 계층 담당이다.
    name: room.name,
    longDesc: room.longDesc,
    exits: room.exits.filter((exit) => !isExitHidden(exit.flags)).map((exit) => exit.name),
    // `contains`(컨테이너 중첩 아이템)로 재귀하지 않는다 — 오라클 방 표시는 바닥 아이템만 나열한다.
    items: room.items
      .filter((item) => !isItemHidden(item.flags))
      .map((item) => ({ instanceId: item.instanceId, name: item.name })),
    creatures: room.creatures
      .filter((creature) => !isCreatureHidden(creature.flags) && creature.hpcur > 0)
      .map((creature) => ({
        instanceId: creature.instanceId,
        name: creature.name,
        level: creature.level,
      })),
  }
}

/** 성공한 결과만 기억하는 키별 캐시 — 던지면 기억하지 않아 다음 호출이 다시 계산한다. */
function memoize<V>(compute: (key: string) => V): (key: string) => V {
  // 값이 undefined일 수 있어(미해석 이름) 상자로 감싸 "없음"과 구분한다.
  const cache = new Map<string, { readonly value: V }>()
  return (key) => {
    const hit = cache.get(key)
    if (hit !== undefined) return hit.value
    const value = compute(key)
    cache.set(key, { value })
    return value
  }
}

/**
 * 방 단위 수신자별 전송용 투영기를 만든다. 반환 함수는 관찰자마다 `projectRoomView`와 같은 뷰를 같은 판정
 * 순서로 돌려주되, 관찰자 무관 결과 — 출구·아이템·몬스터 투영, 점유자별 은신 판정, 점유자별 이름 — 를 이
 * 투영기 안에서 캐시해 관찰자끼리 재사용한다. 관찰자마다 점유자 전원의 플래그를 다시 합성하던 O(N²) 판정이
 * 점유자당 1회로 줄고, 관찰자별로 남는 것은 점유자 순회뿐이다.
 *
 * 생성 시점에는 아무것도 계산하지 않는다. 판정·해석이 던지면 그 관찰자 호출만 던지고 결과를 기억하지 않는다 —
 * 관찰자 본인의 은신 판정은 건너뛰므로 실패 범위가 `projectRoomView`를 관찰자마다 부를 때와 같다(방 송신기의
 * 수신자별 격리 계약). 반환 뷰의 출구·아이템·몬스터 배열은 관찰자끼리 공유하므로 소비자는 변형하지 않는다.
 *
 * 투영기는 한 전송 안에서만 쓴다 — 전송을 넘겨 보관하면 그 사이의 방·은신·이름 변화가 반영되지 않는다.
 */
export function createRoomViewProjector(
  room: RoomNode,
  resolveCharacterName: (characterId: string) => string | undefined,
  isOccupantHidden: IsOccupantHidden,
): RoomViewProjector {
  let base: Omit<RoomView, 'occupants'> | undefined
  const hiddenOf = memoize(isOccupantHidden)
  const nameOf = memoize(resolveCharacterName)
  return (observerId) => {
    const occupants: RoomView['occupants'] = []
    for (const characterId of room.occupants) {
      if (characterId !== observerId && hiddenOf(characterId)) continue
      const name = nameOf(characterId)
      if (name) occupants.push({ characterId, name })
    }
    base ??= projectRoomBase(room)
    return { ...base, occupants }
  }
}

/**
 * 방 노드를 표시용 뷰로 변환한다. 입력 `room`과 그 하위 배열·객체를 변형하지 않고 새 배열·새
 * 객체만 만든다(프로젝트 immutability 규칙).
 *
 * @param room 변환할 라이브 방 노드
 * @param resolveCharacterName characterId → 표시 이름 리졸버. `undefined`(미접속·미해석)나 빈
 *   문자열을 돌려준 점유자는 목록에서 빠진다 — 와이어 계약이 `name`에 최소 1자를 요구한다.
 * @param visibility 관찰자 기준 점유자 은신 판정. 관찰자 본인이 아닌 숨은 점유자는 이름을 해석하지 않고 뺀다.
 */
export function projectRoomView(
  room: RoomNode,
  resolveCharacterName: (characterId: string) => string | undefined,
  visibility: OccupantVisibility,
): RoomView {
  return createRoomViewProjector(
    room,
    resolveCharacterName,
    visibility.isOccupantHidden,
  )(visibility.observerId)
}
