// 지역 지도에서 글로 보이는 것. 방 정보(RegionMapRoomInfo)와 목록(RegionMapList)이 함께 쓴다.
import type { MapExit, MapRoom } from 'shared/protocol'

import { NO_EXIT, placeText } from './roomFallbackText'

/** 방과 이름이 같은 지역이 있어 `지역`을 붙인다. `이름 없는 지역 (2)`처럼 이미 `지역`인 이름에는 붙이지 않는다. */
const regionText = (name: string): string => {
  const text = placeText(name)
  return /지역( \(\d+\))?$/.test(text) ? text : `${text} 지역`
}

/** 출구가 가는 곳. 다른 지역이면 지역의 이름에 `지역`을 붙인다. rooms는 같은 답의 모든 방이다. */
export function destinationOf(exit: MapExit, rooms: readonly MapRoom[]): string {
  if (exit.kind === 'unknown') return placeText(null)
  if (exit.kind === 'region') return exit.to === null ? placeText(null) : regionText(exit.to.name)
  return placeText(rooms.find(({ roomId }) => roomId === exit.roomId)?.name ?? null)
}

/** `여긴 꽃의 정원입니다.`처럼 이름이 문장 부호로 끝나는 방이 있다. */
const endsSentence = (text: string): boolean => /[.!?…]$/.test(text)
const sentence = (text: string): string => (endsSentence(text) ? text : `${text}.`)

/**
 * 방 하나를 적은 문장들. 첫 문장은 방의 이름과 지금 있는 방인지이고, 나머지는 출구와 가는 곳이다.
 * 예) `광장, 지금 있는 방.` `북: 분수대.` `동: 안 가 본 곳.`
 */
export function roomSentences(
  { name, exits }: MapRoom,
  rooms: readonly MapRoom[],
  here: boolean,
): readonly [string, ...string[]] {
  const place = placeText(name)
  const hereMark = here ? `${endsSentence(place) ? '' : ','} 지금 있는 방` : ''
  const exitTexts = exits.map((exit) => sentence(`${exit.name}: ${destinationOf(exit, rooms)}`))
  return [sentence(place + hereMark), ...(exitTexts.length === 0 ? [NO_EXIT] : exitTexts)]
}
