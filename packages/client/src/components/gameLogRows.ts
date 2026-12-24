// 이벤트와 내 명령을 로그에 그릴 항목으로 바꾸는 순수 함수.
// - world:room은 바로 앞의 world:room과 방 번호가 다를 때만 방 띠다. 같은 방의 갱신은 항목을 만들지 않는다.
// - 가려진 방(obscured)은 방 번호가 같아도 늘 원문 문구 줄이다. 가려졌던 방이 보이면 번호가 같아도 띠를
//   그린다. 그 전까지는 방 설명이 화면에 없었다.
// - 앞의 world:room이 버퍼 상한으로 빠졌으면 받을 때 적어 둔 앞의 방(previousRoom)으로 판정한다.
// - 띠는 거르지 않은 이벤트로 정한다. 탭이나 채널 표시가 띠를 바꾸지 않는다.
// - 비어 있지 않은 품목과 글 목록, 그리고 글은 표다. 이벤트마다 다시 도는 함수라 표의 내용은 그리는 쪽이 만든다.
// - 명령 줄은 번호 순서로 끼우고 전체 탭에만 둔다. 채널 표시는 명령 줄을 거르지 않는다.
// - 자동 스크롤은 화면에 그리는 마지막 항목의 번호(lastVisibleSeq)를 따른다.
import type { ServerEvent } from 'shared/protocol'

import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { describeEvent } from './describeEvent'
import { logCategoryOf, type LogTab } from './logCategory'
import { nextArticleNumber, type LogTableEvent } from './logTable'
import { filterEventStream, type ChatStreamChannel } from './streamChannel'

export type RoomEvent = Extract<ServerEvent, { type: 'world:room' }>

/** 로그 항목. 문장이 없는 줄(describeEvent가 null)도 들어 있고 GameLogRow가 그리지 않는다. 띠의 current는 지금 있는 방의 마지막 띠인지다. */
export type GameLogItem =
  | { readonly kind: 'line'; readonly seq: number; readonly event: ServerEvent }
  | { readonly kind: 'command'; readonly seq: number; readonly text: string }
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
  /** 보이는 같은 종류의 표 가운데 가장 최근 것인지. */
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

function roomBandsOf(events: readonly LoggedEvent[]): RoomBands {
  const rooms = events.flatMap(({ seq, event, previousRoom }) =>
    event.type === 'world:room' ? [{ seq, event, previousRoom }] : [],
  )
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

function isTableEvent(event: ServerEvent): event is LogTableEvent {
  switch (event.type) {
    case 'shop:list':
      return event.items.length > 0
    case 'board:listing':
      return event.entries.length > 0
    case 'board:article':
      return true
    default:
      return false
  }
}

/** 거르고 남은 이벤트에서 표의 종류마다 가장 최근 것의 seq. */
function latestTableSeqs(events: readonly LoggedEvent[]): ReadonlySet<number> {
  const seqs = new Map(
    events.flatMap(({ seq, event }) => (isTableEvent(event) ? [[event.type, seq] as const] : [])),
  )
  return new Set(seqs.values())
}

/** 명령을 번호 순서로 끼운다. 이벤트와 명령의 번호는 겹치지 않는다. */
function withCommands(
  items: readonly GameLogItem[],
  commands: readonly LoggedCommand[],
): readonly GameLogItem[] {
  const rows = commands.map(({ seq, text }): GameLogItem => ({ kind: 'command', seq, text }))
  return [...items, ...rows].sort((a, b) => a.seq - b.seq)
}

/** 고른 탭과 채널 표시에 맞는 항목을 기록한 순서대로 돌려준다. */
export function gameLogItems(
  events: readonly LoggedEvent[],
  { tab, hidden, selfCharacterId }: GameLogView,
  commands: readonly LoggedCommand[] = [],
): readonly GameLogItem[] {
  const bands = roomBandsOf(events)
  const visible = filterEventStream(events, hidden, selfCharacterId).filter(
    ({ event }) => tab === 'all' || logCategoryOf(event, selfCharacterId).tab === tab,
  )
  const latestTables = latestTableSeqs(visible)
  const items = visible.flatMap(({ seq, event }): GameLogItem[] => {
    if (isTableEvent(event)) {
      const nextNumber =
        event.type === 'board:article' ? nextArticleNumber(events, seq, event.number) : null
      return [{ kind: 'table', seq, event, nextNumber, latest: latestTables.has(seq) }]
    }
    if (event.type !== 'world:room' || event.obscured !== undefined) {
      return [{ kind: 'line', seq, event }]
    }
    return bands.seqs.has(seq)
      ? [{ kind: 'band', seq, event, current: seq === bands.currentSeq }]
      : []
  })
  return tab === 'all' ? withCommands(items, commands) : items
}

/** 화면에 그리는 마지막 항목의 번호. 없으면 null이다. 문장은 뒤에서부터 처음 보이는 항목까지만 만든다. */
export function lastVisibleSeq(
  items: readonly GameLogItem[],
  selfCharacterId: string | null,
): number | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]
    if (item === undefined) continue
    if (item.kind !== 'line' || describeEvent(item.event, selfCharacterId) !== null) return item.seq
  }
  return null
}
