import type { ExitEdge, RoomNode, ServerEventPayload } from 'shared'
import { resolveBoard } from '../board/boardGates.js'
import type { ResolveKnownRoom } from '../exploration/knownPlaces.js'
import { revealExit, type ExitViewer } from '../exploration/revealExit.js'
import { trainingRoomClass } from '../progression/classChange.js'
import { RTRAIN } from '../progression/train.js'
import { hasFlag, XINVIS } from './door.js'
import { isExitHidden } from './exitVisibility.js'
import {
  F_ISSET,
  F_SET,
  OHIDDN,
  OSCENE,
  OINVIS,
  MHIDDN,
  MINVIS,
  MUNKIL,
  PDINVI,
  PINVIS,
} from './hexFlags.js'
import { orderOccupants } from './nameOrder.js'
import { memoize } from './memoize.js'
import { detectsInvisible, isHiddenFrom } from './occupantVisibility.js'
import { RBANK, RPAWNS, RPOSTO, RREPAI, RSHOPP } from './roomFlags.js'
import { createRoomSightJudge, type RoomSightSources } from './roomSightJudge.js'

/**
 * 방 표시 변환 — `RoomNode`(라이브 그래프 노드)를 클라이언트 표시용 뷰로 거르는 순수 함수.
 *
 * 오라클 `legacy/muhan/src/room.c` 방 표시 루틴 + `object.c:174 list_obj` 이식: 방을 볼 때
 * 숨김 아이템(OHIDDN·OSCENE)·숨김 몬스터(MHIDDN)·죽은 개체·비밀 출구(XSECRT·XNOSEE)는 목록에 나오지
 * 않는다. 투명 개체(OINVIS 아이템·MINVIS 몬스터·XINVIS 출구)는 관찰자가 투명체 감지(PDINVI)를 갖지 않을
 * 때만 뺀다(room.c:570·672, object.c:190 — 스펙 D12).
 *
 * **표시 필터 ≠ 통행 게이트(의도된 비대칭)**: 여기서 제외한 XSECRT/XINVIS 출구도 `tryMove`의
 * 출구 해석(XNOSEE만 제외)은 계속 통행시킨다 — 비밀 출구는 목록에서 사라지되 방향을 직접
 * 입력하면 지나갈 수 있는 오라클 동작이다. 일관성 목적으로 `tryMove`를 고치지 않는다.
 *
 * **관찰자 의존은 시야(실명·어둠·빛), 점유자 은신(PHIDDN)·투명(PINVIS)과 관찰자 투명체 감지(PDINVI)다**:
 * 먼저 아래 2번 게이트로 관찰자 시야를 판정해 가려지면 내용이 빈 뷰를 낸다. 보이면 두 번째 인자
 * `sources`의 flags 리졸버로 점유자와 관찰자의 P-flag를 읽어, 관찰자 본인이 아닌 점유자 중
 * `isHiddenFrom`(`world/occupantVisibility.ts`)인 점유자를 빼고(아래 1번 게이트, #247·#229), 관찰자 PDINVI로
 * 아이템·몬스터·출구의 투명 개체 포함 여부와, 투명한 게시판을 시설(`services`)에 실을지를 정한다. 본인 제외는
 * 하지 않는다 — 관찰자 본인은 숨거나 투명해도 싣고 본인 필터는 클라이언트가 수행한다(스펙 §4, 숨어 스펙 D8).
 * 출구 너머의 이름(`exitPlaces`)은 관찰자가 아는 방만 싣는다.
 *
 * ## 오라클 방 표시의 두 게이트 — 1번은 PDMINV만 남았다
 * 오라클 `room.c` 방 표시는 내용 필터 말고 게이트를 둘 더 갖는다. 2번(광원·실명)은 구현됐고, 1번은 DM 투명
 * (PDMINV)만 남았으며 그 writer가 아직 없다(스펙 D1). PDMINV를 열 때 이 함수를 함께 고치지 않으면 회귀 테스트가
 * 잡지 못한다(누락된 필터는 실패가 아니라 과다 노출로 나타난다).
 *
 * 1. **점유자 은신·투명 필터 — PDMINV만 남음** — `room.c:637` 표시 루틴은 `PHIDDN`(은신)·
 *    `PINVIS`(투명, PDINVI 보유자는 예외 통과)·`PDMINV`(DM 투명) 플레이어를 제외한다. 이 함수는
 *    `sources.resolveActorFlags`(wiring이 라이브 문서로 합성한다)의 PHIDDN·PINVIS와 관찰자 PDINVI로
 *    `isHiddenFrom`을 판정한다. PINVIS는 은둔법(#229)이 `buffs`(SINVIS)로 켜고, PDINVI는 은둔감지술이
 *    `buffs`(SDINVI)로 켠다. `PDMINV`는 영속 필드(`dmInvisible`)에서 합성되지만 그 필드를 켜는 DM 투명 명령이
 *    아직 없다(D1 — 그 명령을 여는 토픽이 writer와 모든 PDMINV 판정을 함께 넣는다). 연결되면 `isHiddenFrom`을
 *    함께 넓혀야 한다.
 * 2. **광원·실명 게이트 — 구현됨** — `room.c:520-547`처럼 관찰자마다 `createRoomSightJudge`
 *    (`world/roomSightJudge.ts`)로 시야를 판정해, 실명(PBLIND)이거나 빛 없는 어두운 방(RDARKR, 밤의
 *    RDARKN)이면 이름·설명·출구·점유자·물건·몬스터·수련장의 직업·시설을 비운 가려진 뷰(`obscured: 'blind' | 'dark'`)를
 *    돌려준다. 순서는 실명 → 밝은 방 → 관찰자의 빛 → 관찰자의 종족(ELF·DWARF)·직업(CARETAKER 이상) → 다른
 *    점유자의 빛(은신·투명 여부와 무관, D9) → 어두움이다.
 *    원본은 다른 점유자의 빛을 종족·직업보다 먼저 보지만 결과는 같다(까닭은 `judgeSight` 주석). 문구는
 *    클라이언트가 갖는다(D10). 시야가 바뀌어도 방 뷰를 따로 다시 보내지 않는다 — 원본 `display_rom`과 같은 끌어오기
 *    방식이다(D4). 연료 감소는 없다(D3).
 *
 * **같은 전제에 기대는 두 번째 지점**: `ws/presenceBroadcaster.ts`의 `world:presence`는 `announce`가
 * false여도 `subject`(characterId·name)를 싣고, 클라이언트는 announce와 무관하게 그 사람을 점유자
 * 목록에 넣는다. `world/presence.ts` `isPresenceListed`가 이 1번 게이트와 같은 `occupantVisibility` 판정을
 * 수신자별로 적용한다(#247·#229) — 주체가 그 관찰자에게 `isHiddenFrom`이면 등장(`moved-in`·`entered`)과
 * 종료(`exited`)를 보내지 않고, 출발(`moved-out`)은 PHIDDN이면 원본대로 보내되 `isInvisibleTo`면 보내지 않는다.
 * 같은 방에서 은신·투명이 켜지고 풀리면 `concealed`·`revealed`(announce false)로 관찰자 목록에서 빼고 넣는다.
 * PDMINV 몫은 #206에 남는다.
 *
 * **세 번째 지점**: 공격(`combat:observed`)·주문 시전(`magic:observed`)의 관찰자 통지는 행위자의
 * `characterId`·이름을 싣는다(D7). PHIDDN 공격자는 이 이벤트 전에 은신이 풀린다(#247). PINVIS는
 * `ws/observerBroadcast.ts` `broadcastToObservers` 2a가 수신자별로 거른다 — 행위자 또는 `subjectIds`의
 * 플레이어 대상이 그 관찰자에게 `isInvisibleTo`면 보내지 않는다(#229, 스펙 §3.9·D13). 원본처럼 "누군가"로
 * 이름을 가리지는 않는다(OQ2 후속). 처치 뒤 2b `world:room`은 이 필터 없이 관찰자별 투영을 받는다.
 * PDMINV 몫은 #206에 남는다.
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

/** 방 바닥 목록에서 감추는 아이템 비트 — OHIDDN·OSCENE은 늘, OINVIS는 PDINVI 없는 관찰자에게만(object.c:190). */
function isItemHidden(flags: string, seesInvisible: boolean): boolean {
  return (
    F_ISSET(flags, OHIDDN) || F_ISSET(flags, OSCENE) || (!seesInvisible && F_ISSET(flags, OINVIS))
  )
}

/** 방 표시에서 감추는 몬스터 비트 — MHIDDN은 늘, MINVIS는 PDINVI 없는 관찰자에게만(room.c:672). 생존 판정은 별개다. */
function isCreatureHidden(flags: string, seesInvisible: boolean): boolean {
  return F_ISSET(flags, MHIDDN) || (!seesInvisible && F_ISSET(flags, MINVIS))
}

/** 방에 보이는 몬스터 — 감춰지지 않았고 살아 있는 것. 방의 몬스터 차례다. */
function visibleCreaturesIn(room: RoomNode, seesInvisible: boolean): RoomNode['creatures'] {
  return room.creatures.filter(
    (creature) => !isCreatureHidden(creature.flags, seesInvisible) && creature.hpcur > 0,
  )
}

/**
 * 관찰자의 방 뷰가 싣는 몬스터의 id. 시야가 가려졌으면(실명·어둠) 비었다. 뷰와 같은 판정을 쓰므로 뷰에 없는
 * 몬스터의 id가 나오지 않는다(property 테스트가 고정).
 */
export function visibleCreatureIds(
  room: RoomNode,
  sources: RoomSightSources,
  observerId: string,
): ReadonlySet<string> {
  const { flagsOf, judge } = createRoomSightJudge(room, sources)
  if (judge(observerId) !== 'clear') return new Set()
  const visible = visibleCreaturesIn(room, detectsInvisible(flagsOf(observerId)))
  return new Set(visible.map((creature) => creature.instanceId))
}

/**
 * 관찰자의 투명체 감지 여부로 보이는 범위가 달라지는 개체(XINVIS 출구·OINVIS 아이템·MINVIS 몬스터)가 있으면 true.
 * 목록에 나오지 않는 장면물(OSCENE)도 센다. 투명한 게시판의 시설이 이것으로 갈린다.
 */
function hasInvisibleContent(room: RoomNode): boolean {
  return (
    room.exits.some((exit) => hasFlag(exit.flags, XINVIS)) ||
    room.items.some((item) => F_ISSET(item.flags, OINVIS)) ||
    room.creatures.some((creature) => F_ISSET(creature.flags, MINVIS))
  )
}

/**
 * 방 뷰 입력 묶음 — 이름·flags·시야 특성·아는 방 리졸버와 게임 시각(스펙 §3.3, D7).
 * wiring이 `ws/roomViewSources.ts`의 `createRoomViewSources`로 1회 만들어 모든 생산자가 같은 참조를 쓴다.
 */
export interface RoomViewSources extends RoomSightSources {
  readonly resolveCharacterName: (characterId: string) => string | undefined
  /** 관찰자가 아는 방만 돌려준다 — `exitPlaces`에 이름을 싣는 근거다. */
  readonly resolveKnownRoom: ResolveKnownRoom
}

/** 관찰자 기준 방 뷰 투영기 — 같은 방·같은 전송 안에서 관찰자마다 부른다. */
export type RoomViewProjector = (observerId: string) => RoomView

/** 관찰자끼리 나눠 쓰는 방 투영. */
interface RoomBase {
  readonly view: Omit<RoomView, 'occupants' | 'exitPlaces'>
  /** `view.exits`와 순서가 같은 출구. 도착 방 번호가 들어 있어 뷰에 싣지 않는다. */
  readonly visibleExits: readonly ExitEdge[]
}

type RoomService = RoomView['services'][number]

/** 관찰자의 투명체 감지 여부로 그 방에 시설이 있는지 정한다. */
type ServiceJudge = (room: RoomNode, seesInvisible: boolean) => boolean

/** 투명체를 감지하는 관찰자를 대신하는 flags. `resolveBoard`는 관찰자 flags에서 PDINVI만 본다. */
const SEES_INVISIBLE_FLAGS = F_SET('', PDINVI)

/** 방 플래그로 정하는 시설. 관찰자를 보지 않는다. */
function flagged(bit: number): ServiceJudge {
  return (room) => hasFlag(room.flags, bit)
}

/** 게시판은 `게시판` 명령의 판정을 그대로 써서, 명령이 통하는 관찰자에게만 싣는다. */
function hasBoard(room: RoomNode, seesInvisible: boolean): boolean {
  const observerFlags = seesInvisible ? SEES_INVISIBLE_FLAGS : ''
  return resolveBoard(room, observerFlags, { requireSpecial: false }).ok
}

/** 시설 값과 그 판정의 짝. 표의 차례가 곧 `services`의 차례다. 상점의 창고 방이 있는지는 보지 않는다. */
const ROOM_SERVICES: ReadonlyArray<readonly [service: RoomService, judge: ServiceJudge]> = [
  ['shop', flagged(RSHOPP)],
  ['bank', flagged(RBANK)],
  ['post', flagged(RPOSTO)],
  ['board', hasBoard],
  ['pawn', flagged(RPAWNS)],
  ['repair', flagged(RREPAI)],
]

/** 방의 시설. */
function servicesIn(room: RoomNode, seesInvisible: boolean): RoomView['services'] {
  return ROOM_SERVICES.filter(([, judge]) => judge(room, seesInvisible)).map(([service]) => service)
}

/** 관찰자 무관 부분(출구·아이템·몬스터·수련장의 직업·시설). 방 노드와 관찰자의 투명체 감지 여부만으로 정해진다. */
function projectRoomBase(room: RoomNode, seesInvisible: boolean): RoomBase {
  const visibleExits = room.exits.filter((exit) => !isExitHidden(exit.flags, seesInvisible))
  const view: RoomBase['view'] = {
    roomId: room.roomId,
    // 빈 문자열도 그대로 옮긴다 — 표시 fallback('이름 없는 곳'·'설명이 없다.')은 표시 계층 담당이다.
    name: room.name,
    longDesc: room.longDesc,
    exits: visibleExits.map((exit) => exit.name),
    // `contains`(컨테이너 중첩 아이템)로 재귀하지 않는다 — 오라클 방 표시는 바닥 아이템만 나열한다.
    items: room.items
      .filter((item) => !isItemHidden(item.flags, seesInvisible))
      .map((item) => ({ instanceId: item.instanceId, name: item.name })),
    creatures: visibleCreaturesIn(room, seesInvisible).map((creature) => ({
      instanceId: creature.instanceId,
      name: creature.name,
      level: creature.level,
      unkillable: F_ISSET(creature.flags, MUNKIL),
    })),
    // trainingRoomClass는 RTRAIN을 보지 않는다.
    trainingClass: hasFlag(room.flags, RTRAIN) ? trainingRoomClass(room) : null,
    services: servicesIn(room, seesInvisible),
  }
  return { view, visibleExits }
}

/** 출구 너머의 이름 — 아는 방만 이름이고 나머지는 `null`이다. 받은 출구와 길이와 순서가 같다. */
function exitPlacesOf(exits: readonly ExitEdge[], viewer: ExitViewer): RoomView['exitPlaces'] {
  return exits.map((exit) => {
    const reveal = revealExit(exit, viewer)
    return reveal.kind === 'known' ? reveal.room.name : null
  })
}

/** 가려진 뷰의 종류 — 시야 판정이 `clear`가 아닌 두 결과. */
type ObscuredKind = NonNullable<RoomView['obscured']>

/**
 * 가려진 뷰 — 이름·설명·출구·점유자·물건·몬스터·수련장의 직업·시설을 비우고 `obscured`를 단다(스펙 §3.3, D5).
 * `roomId`는 남긴다 — 클라이언트의 presence 방 일치 판정과 같은 방 알림 유지가 쓰고, 이동한 본인은 이미 아는 값이다(D11).
 * 내용이 빈다는 와이어 불변식은 이 함수 하나가 만든다(property 테스트가 고정).
 */
function obscuredView(roomId: number, obscured: ObscuredKind): RoomView {
  return {
    roomId,
    name: '',
    longDesc: '',
    exits: [],
    exitPlaces: [],
    occupants: [],
    items: [],
    creatures: [],
    trainingClass: null,
    services: [],
    obscured,
  }
}

/**
 * 방 단위 수신자별 전송용 투영기를 만든다. 반환 함수는 관찰자마다 `projectRoomView`와 같은 뷰를 같은 판정
 * 순서로 돌려주되, 관찰자 무관 결과 — 캐릭터별 합성 flags·시야 특성, 점유자별 이름, 방 어둠, 점유자 빛 유무,
 * 투명체 감지 유무별 출구·아이템·몬스터·수련장의 직업·시설 투영(최대 두 벌), 종류별 가려진 뷰(최대 두 벌) — 를 이 투영기
 * 안에서 캐시해 관찰자끼리 재사용한다. flags는 점유자와 관찰자를 가리지 않고 캐릭터당 1회만 합성하고, 시야 특성도 그
 * 값을 넘겨받아 구한다.
 *
 * 관찰자마다 순서(스펙 §3.3):
 * 1. 투영기마다 하나인 시야 판정기(`createRoomSightJudge`)로 시야를 정한다. 순서는 실명 → 밝은 방 → 관찰자의
 *    빛 → 관찰자의 종족·직업 → 다른 점유자의 빛 → 어두움이다. 읽는 값과 캐시는 그 판정기를 따른다.
 * 2. `dark`·`blind`면 가려진 뷰를 돌려준다 — 점유자 은신·투명 판정을 하지 않고 이름을 읽지 않는다. 점유자
 *    flags는 `dark`면 1의 빛 판정에만 쓰고 `blind`면 읽지 않는다. 같은 종류의 관찰자끼리 같은 참조다.
 * 3. `clear`면 점유자 은신·투명 필터, 투명 개체, 이름 순서로 기존 뷰를 만들고, 관찰자가 아는 방으로
 *    `exitPlaces`를 만든다. 가 본 방이 저마다 달라 이것은 관찰자끼리 나눠 쓰지 않는다.
 *
 * 생성 시점에는 아무것도 계산하지 않는다. 판정·해석이 던지면 그 값을 실제로 읽은 관찰자 호출만 던지고 결과를
 * 기억하지 않는다(방 송신기의 수신자별 격리 계약). 관찰자 본인 flags는 늘 읽으므로 그 합성이 던지면 본인 뷰도
 * 던진다. 관찰자 본인의 은신 판정은 건너뛴다(숨거나 투명한 본인도 본인 뷰에 남는다). 반환 뷰의 배열과 가려진 뷰
 * 객체는 같은 쪽 관찰자끼리 공유하므로 소비자는 변형하지 않는다.
 *
 * 투영기는 한 전송 안에서만 쓴다 — 전송을 넘겨 보관하면 그 사이의 방·은신·투명·이름·빛·시각 변화가 반영되지
 * 않는다.
 */
export function createRoomViewProjector(
  room: RoomNode,
  sources: RoomViewSources,
): RoomViewProjector {
  const bases = new Map<boolean, RoomBase>()
  const obscuredViews = new Map<ObscuredKind, RoomView>()
  let invisibleContent: boolean | undefined
  const sightJudge = createRoomSightJudge(room, sources)
  const { flagsOf } = sightJudge
  const nameOf = memoize(sources.resolveCharacterName)
  return (observerId) => {
    const sight = sightJudge.judge(observerId)
    if (sight !== 'clear') {
      let view = obscuredViews.get(sight)
      if (view === undefined) {
        view = obscuredView(room.roomId, sight)
        obscuredViews.set(sight, view)
      }
      return view
    }
    const observerFlags = flagsOf(observerId)
    const visibleIds: string[] = []
    for (const characterId of room.occupants) {
      if (characterId !== observerId) {
        const flags = flagsOf(characterId)
        // isHiddenFrom은 점유자가 PINVIS일 때만 관찰자 flags를 본다.
        const observed = F_ISSET(flags, PINVIS) ? observerFlags : ''
        if (isHiddenFrom(flags, observed, characterId, observerId)) continue
      }
      visibleIds.push(characterId)
    }
    // 가시성 필터 뒤에 이름 순서로 읽는다 — 숨은 점유자의 이름은 해석하지 않는다.
    const occupants: RoomView['occupants'] = orderOccupants(visibleIds, nameOf)
    invisibleContent ??= hasInvisibleContent(room)
    const seesInvisible = invisibleContent && detectsInvisible(observerFlags)
    let base = bases.get(seesInvisible)
    if (base === undefined) {
      base = projectRoomBase(room, seesInvisible)
      bases.set(seesInvisible, base)
    }
    const exitPlaces = exitPlacesOf(base.visibleExits, {
      seesInvisible,
      knownRoom: (roomId) => sources.resolveKnownRoom(observerId, roomId),
    })
    return { ...base.view, exitPlaces, occupants }
  }
}

/**
 * 방 노드를 표시용 뷰로 변환한다. 입력 `room`과 그 하위 배열·객체를 변형하지 않고 새 배열·새
 * 객체만 만든다(프로젝트 immutability 규칙).
 *
 * @param room 변환할 라이브 방 노드
 * @param sources 방 뷰 입력 묶음. `resolveCharacterName`이 `undefined`(미접속·미해석)나 빈 문자열을
 *   돌려준 점유자는 목록에서 빠진다(와이어 계약이 `name`에 최소 1자를 요구한다). 관찰자 본인이 아닌
 *   점유자 중 `resolveActorFlags` 기준 `isHiddenFrom`(은신, 또는 관찰자가 감지하지 못하는 투명)인
 *   점유자는 이름을 해석하지 않고 뺀다. 관찰자가 실명이거나 빛 없는 어두운 방이면 내용이 빈 가려진 뷰다.
 * @param observerId 이 뷰를 받는 캐릭터. 숨거나 투명해도 본인 뷰에는 본인이 남는다(D8).
 */
export function projectRoomView(
  room: RoomNode,
  sources: RoomViewSources,
  observerId: string,
): RoomView {
  return createRoomViewProjector(room, sources)(observerId)
}
