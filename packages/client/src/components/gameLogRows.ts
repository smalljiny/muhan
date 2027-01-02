// 이벤트와 내 명령을 로그에 그릴 항목으로 바꾸는 순수 함수.
// - world:room은 바로 앞의 world:room과 방 번호가 다를 때만 방 띠다. 같은 방의 갱신은 항목을 만들지 않는다.
// - 가려진 방(obscured)은 방 번호가 같아도 늘 원문 문구 줄이다. 가려졌던 방이 보이면 번호가 같아도 띠를
//   그린다. 그 전까지는 방 설명이 화면에 없었다.
// - 앞의 world:room이 버퍼 상한으로 빠졌으면 받을 때 적어 둔 앞의 방(previousRoom)으로 판정한다.
// - 띠는 거르지 않은 이벤트로 정한다. 탭이나 채널 표시가 띠를 바꾸지 않는다.
// - 비어 있지 않은 품목과 글 목록, 패거리 목록, 그리고 글과 편지, 대장이 늘 있는 그룹원 목록은 표다. 이벤트마다
//   다시 도는 함수라 표의 내용은 그리는 쪽이 만든다.
// - 설정 목록은 받을 때 적어 둔 방법(optionsDisplay)대로 표나 바뀐 것만 적은 한 줄이 되거나 항목을 만들지 않는다.
//   적어 둔 것이 없으면 표다.
// - 표마다 지금 방에서 받은 것인지 적는다. 다른 방의 표는 듣지 않는다(docs/specs/transport-shell.md 「로그 안의 표」).
//   띠처럼 거르지 않은 이벤트로 정하고, 가려진 방도 번호로 견준다.
//   설정은 방에 붙어 있지 않아 늘 듣고, 가장 최근 표도 방과 상관없이 정한다.
// - 명령 줄, 클라이언트의 알림 줄, 처음 생긴 일의 안내 줄은 번호 순서로 끼우고 전체 탭에 둔다. 안내는 종류마다 정한 탭에도
//   둔다. 채널 표시는 이 줄들을 거르지 않는다.
// - 게임 규칙에 따른 거절은 모든 탭에 둔다. 서버의 error{rule_rejected}와 거절 표시(rejection)가 있는 클라이언트의
//   알림이다. 명령의 답이므로 어느 탭을 보고 있어도 보여야 한다. 다른 오류와 알림은 전체 탭에만 둔다.
//   게임에 들어가기 전에 받은 거절(beforeEntry)은 게임 중의 일이 아니므로 다른 오류처럼 전체 탭에만 둔다.
// - 상한에 밀려난 대화(olderChat)는 `대화` 탭에서만 앞에 잇고, 채널 표시로 똑같이 거른다. 번호가 모두 events보다 작다.
//   방 띠와 표는 events만으로 정한다.
// - 자동 스크롤은 화면에 그리는 마지막 항목의 번호(lastVisibleSeq)를 따른다.
import type { ServerEvent } from 'shared/protocol'

import { isRejection } from '../transport/errorLifetime'
import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { describeEvent } from './describeEvent'
import { TIPS } from './firstTimeTips'
import { logCategoryOf, type LogTab } from './logCategory'
import {
  nextArticleNumber,
  optionsChangeText,
  type FamilyListingEvent,
  type FamilyTableListingEvent,
  type LogTableEvent,
} from './logTable'
import { filterEventStream, type ChatStreamChannel } from './streamChannel'

export type RoomEvent = Extract<ServerEvent, { type: 'world:room' }>

/** 로그 항목. 문장이 없는 줄(describeEvent가 null)도 들어 있고 GameLogRow가 그리지 않는다. 띠의 current는 지금 있는 방의 마지막 띠인지다. */
export type GameLogItem =
  | {
      readonly kind: 'line'
      readonly seq: number
      readonly event: ServerEvent
      /** 받을 때의 상태에 달려 이벤트만으로는 알 수 없는 문장. 없으면 describeEvent의 문장을 쓴다. */
      readonly text?: string
    }
  | { readonly kind: 'command'; readonly seq: number; readonly text: string }
  /** 클라이언트가 더한 알림. */
  | { readonly kind: 'notice'; readonly seq: number; readonly text: string }
  /** 처음 생긴 일의 안내. */
  | { readonly kind: 'tip'; readonly seq: number; readonly text: string }
  | {
      readonly kind: 'band'
      readonly seq: number
      readonly event: RoomEvent
      readonly current: boolean
    }
  | LogTableItem

/** 표로 그리는 항목. */
export interface LogTableItem {
  readonly kind: 'table'
  readonly seq: number
  readonly event: LogTableEvent
  /** 글에서 이어 읽을 다음 글의 번호. 글이 아니거나 다음 글이 없으면 null이다. */
  readonly nextNumber: number | null
  /** 지금 있는 방에서 받은 것인지. 설정 표는 늘 참이다. 방 번호를 넘기면 방을 옮길 때마다 모든 표를 다시 그린다. */
  readonly here: boolean
  /** 지금 있는 방에서 받은 같은 종류의 보이는 표 가운데 가장 최근 것인지. 설정 표는 방을 가리지 않는다. */
  readonly latest: boolean
}

/** 로그를 거르는 기준. */
export interface GameLogView {
  readonly tab: LogTab
  /** 채널 표시에서 끈 채널. */
  readonly hidden: ReadonlySet<ChatStreamChannel>
  readonly selfCharacterId: string | null
}

interface RoomBands {
  /** 띠로 그릴 world:room의 seq. */
  readonly seqs: ReadonlySet<number>
  /** 지금 있는 방의 띠. 가려진 다른 방으로 옮겼으면 없다. */
  readonly currentSeq: number | undefined
}

type LoggedRoom = Pick<LoggedEvent, 'seq' | 'previousRoom'> & { readonly event: RoomEvent }

function loggedRoomsOf(events: readonly LoggedEvent[]): readonly LoggedRoom[] {
  return events.flatMap(({ seq, event, previousRoom }) =>
    event.type === 'world:room' ? [{ seq, event, previousRoom }] : [],
  )
}

function roomBandsOf(rooms: readonly LoggedRoom[]): RoomBands {
  const bands = rooms.filter(({ event, previousRoom }, index) => {
    if (event.obscured !== undefined) return false
    const previous = rooms[index - 1]?.event ?? previousRoom
    return (
      previous === undefined || previous.obscured !== undefined || previous.roomId !== event.roomId
    )
  })
  const last = bands.at(-1)
  return {
    seqs: new Set(bands.map(({ seq }) => seq)),
    currentSeq: last?.event.roomId === rooms.at(-1)?.event.roomId ? last?.seq : undefined,
  }
}

/** 줄이 있어 표로 그릴 패거리 목록인지. */
function isTableListing(event: FamilyListingEvent): event is FamilyTableListingEvent {
  const { view } = event
  switch (view.kind) {
    case 'online':
      return view.people.length > 0
    case 'roster':
      return view.members.length > 0
    case 'all':
      return view.families.length > 0
    case 'whois':
      return false
  }
}

/** 표로 그릴 이벤트. 표가 아니면 null이다. 받은 이벤트를 그대로 돌려줘야 표의 메모가 유지된다. */
function tableEventOf({ event, optionsDisplay }: LoggedEvent): LogTableEvent | null {
  switch (event.type) {
    case 'shop:list':
      return event.items.length > 0 ? event : null
    case 'board:listing':
      return event.entries.length > 0 ? event : null
    case 'board:article':
    case 'mail:letters':
    case 'group:members':
      return event
    case 'family:listing':
      return isTableListing(event) ? event : null
    case 'family:composing':
      return event.step === 'join' && event.families.length > 0 ? event : null
    case 'character:options':
      return optionsDisplay === undefined || optionsDisplay.kind === 'table' ? event : null
    default:
      return null
  }
}

interface EventRooms {
  /** 이벤트의 seq마다 받은 방의 번호. */
  readonly roomIds: ReadonlyMap<number, number | undefined>
  readonly currentRoomId: number | undefined
}

/**
 * 이벤트마다 받은 방을 정한다. 마지막 방 이벤트의 방이 지금 방이다.
 * 앞의 방 이벤트가 상한으로 빠졌으면 그 뒤 첫 방 이벤트가 적어 둔 앞의 방, 그것도 없으면 지금 방이다.
 * 방 이벤트가 하나도 없으면 방이 바뀐 적이 없으므로 모두 undefined로 같다.
 */
function eventRoomsOf(events: readonly LoggedEvent[], rooms: readonly LoggedRoom[]): EventRooms {
  const roomIds = new Map<number, number | undefined>()
  const currentRoomId = rooms.at(-1)?.event.roomId
  let roomId = rooms[0]?.previousRoom?.roomId ?? currentRoomId
  for (const { seq, event } of events) {
    if (event.type === 'world:room') roomId = event.roomId
    roomIds.set(seq, roomId)
  }
  return { roomIds, currentRoomId }
}

/** 표의 종류마다 가장 최근 것의 seq. */
function latestTableSeqs(events: readonly LoggedEvent[]): ReadonlySet<number> {
  const seqs = new Map(
    events.flatMap((logged) => {
      const event = tableEventOf(logged)
      return event === null ? [] : [[event.type, logged.seq] as const]
    }),
  )
  return new Set(seqs.values())
}

function commandItem({ seq, text, notice, tip }: LoggedCommand): GameLogItem {
  if (tip !== undefined) return { kind: 'tip', seq, text }
  return notice ? { kind: 'notice', seq, text } : { kind: 'command', seq, text }
}

/** 모든 탭에 둘 서버의 거절인지. 게임에 들어가기 전에 받은 거절은 아니다. */
function isRuleRejection({ event, beforeEntry }: LoggedEvent): boolean {
  return event.type === 'error' && isRejection(event.code) && beforeEntry !== true
}

/** 그 탭에 보이는 명령, 알림, 안내를 번호 순서로 끼운다. 이벤트와 명령의 번호는 겹치지 않는다. */
function withCommands(
  items: readonly GameLogItem[],
  commands: readonly LoggedCommand[],
  tab: LogTab,
): readonly GameLogItem[] {
  const shown = commands.filter(
    ({ tip, rejection }) =>
      tab === 'all' || rejection === true || (tip !== undefined && TIPS[tip].tab === tab),
  )
  return [...items, ...shown.map(commandItem)].sort((a, b) => a.seq - b.seq)
}

/** 표도 방도 아닌 이벤트의 줄. 숨긴 설정 목록은 없다. */
function lineItems({ seq, event, optionsDisplay }: LoggedEvent): readonly GameLogItem[] {
  if (event.type !== 'character:options') return [{ kind: 'line', seq, event }]
  if (optionsDisplay?.kind !== 'changed') return []
  return [{ kind: 'line', seq, event, text: optionsChangeText(event, optionsDisplay.keys) }]
}

/** 고른 탭과 채널 표시에 맞는 항목을 기록한 순서대로 돌려준다. olderChat은 `대화` 탭에만 쓴다. */
export function gameLogItems(
  events: readonly LoggedEvent[],
  { tab, hidden, selfCharacterId }: GameLogView,
  commands: readonly LoggedCommand[] = [],
  olderChat: readonly LoggedEvent[] = [],
): readonly GameLogItem[] {
  const rooms = loggedRoomsOf(events)
  const bands = roomBandsOf(rooms)
  const visible = filterEventStream(events, hidden, selfCharacterId).filter(
    (logged) =>
      tab === 'all' ||
      isRuleRejection(logged) ||
      logCategoryOf(logged.event, selfCharacterId).tab === tab,
  )
  const { roomIds, currentRoomId } = eventRoomsOf(events, rooms)
  const isHere = ({ seq, event }: LoggedEvent) =>
    event.type === 'character:options' || roomIds.get(seq) === currentRoomId
  const latestTables = latestTableSeqs(visible.filter(isHere))
  const items = visible.flatMap((logged): readonly GameLogItem[] => {
    const { seq, event } = logged
    const table = tableEventOf(logged)
    if (table !== null) {
      const nextNumber =
        table.type === 'board:article'
          ? nextArticleNumber(events, seq, table.number, roomIds)
          : null
      const latest = latestTables.has(seq)
      return [{ kind: 'table', seq, event: table, nextNumber, here: isHere(logged), latest }]
    }
    if (event.type !== 'world:room' || event.obscured !== undefined) return lineItems(logged)
    return bands.seqs.has(seq)
      ? [{ kind: 'band', seq, event, current: seq === bands.currentSeq }]
      : []
  })
  const older = tab === 'chat' ? filterEventStream(olderChat, hidden, selfCharacterId) : []
  return withCommands([...older.flatMap(lineItems), ...items], commands, tab)
}

/** 화면에 그리는 항목인지. 문장이 없는 줄만 그리지 않는다. */
function isDrawn(item: GameLogItem, selfCharacterId: string | null): boolean {
  if (item.kind !== 'line' || item.text !== undefined) return true
  return describeEvent(item.event, selfCharacterId) !== null
}

/** 화면에 그리는 마지막 항목의 번호. 없으면 null이다. 문장은 뒤에서부터 처음 보이는 항목까지만 만든다. */
export function lastVisibleSeq(
  items: readonly GameLogItem[],
  selfCharacterId: string | null,
): number | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]
    if (item !== undefined && isDrawn(item, selfCharacterId)) return item.seq
  }
  return null
}

/** 번호가 afterSeq보다 큰 항목 가운데 화면에 그리는 것의 수. 내 명령 줄은 세지 않는다. */
export function newItemCount(
  items: readonly GameLogItem[],
  afterSeq: number,
  selfCharacterId: string | null,
): number {
  return items.filter(
    (item) => item.seq > afterSeq && item.kind !== 'command' && isDrawn(item, selfCharacterId),
  ).length
}
