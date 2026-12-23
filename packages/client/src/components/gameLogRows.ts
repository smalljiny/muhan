// 이벤트 배열을 로그에 그릴 항목으로 바꾸는 순수 함수.
// - world:room은 바로 앞의 world:room과 방 번호가 다를 때만 방 띠다. 같은 방의 갱신은 항목을 만들지 않는다.
// - 가려진 방(obscured)은 방 번호가 같아도 늘 원문 문구 줄이다. 가려졌던 방이 보이면 번호가 같아도 띠를
//   그린다. 그 전까지는 방 설명이 화면에 없었다.
// - 앞의 world:room이 버퍼 상한으로 빠졌으면 받을 때 적어 둔 앞의 방(previousRoom)으로 판정한다.
// - 띠는 거르지 않은 이벤트로 정한다. 탭이나 채널 표시가 띠를 바꾸지 않는다.
// - 자동 스크롤은 화면에 그리는 마지막 항목의 번호(lastVisibleSeq)를 따른다.
import type { ServerEvent } from 'shared/protocol'

import type { LoggedEvent } from '../transport/wsClient'
import { describeEvent } from './describeEvent'
import { logCategoryOf, type LogTab } from './logCategory'
import { filterEventStream, type ChatStreamChannel } from './streamChannel'

export type RoomEvent = Extract<ServerEvent, { type: 'world:room' }>

/** 로그 항목. 문장이 없는 줄(describeEvent가 null)도 들어 있고 GameLogRow가 그리지 않는다. 띠의 current는 지금 있는 방의 마지막 띠인지다. */
export type GameLogItem =
  | { readonly kind: 'line'; readonly seq: number; readonly event: ServerEvent }
  | {
      readonly kind: 'band'
      readonly seq: number
      readonly event: RoomEvent
      readonly current: boolean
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

/** 고른 탭과 채널 표시에 맞는 항목을 받은 순서대로 돌려준다. */
export function gameLogItems(
  events: readonly LoggedEvent[],
  { tab, hidden, selfCharacterId }: GameLogView,
): readonly GameLogItem[] {
  const bands = roomBandsOf(events)
  return filterEventStream(events, hidden, selfCharacterId).flatMap(
    ({ seq, event }): GameLogItem[] => {
      if (tab !== 'all' && logCategoryOf(event, selfCharacterId).tab !== tab) return []
      if (event.type !== 'world:room' || event.obscured !== undefined) {
        return [{ kind: 'line', seq, event }]
      }
      return bands.seqs.has(seq)
        ? [{ kind: 'band', seq, event, current: seq === bands.currentSeq }]
        : []
    },
  )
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
