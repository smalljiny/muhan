// 지역 지도에서 글로 보이는 것.
import type { MapExit, MapRoom } from 'shared/protocol'

import { placeText } from './roomFallbackText'

/** 출구가 가는 곳. 다른 지역이면 지역의 이름이다. rooms는 같은 답의 모든 방이다. */
export function destinationOf(exit: MapExit, rooms: readonly MapRoom[]): string {
  if (exit.kind === 'region') return placeText(exit.to?.name ?? null)
  if (exit.kind === 'unknown') return placeText(null)
  return placeText(rooms.find(({ roomId }) => roomId === exit.roomId)?.name ?? null)
}
