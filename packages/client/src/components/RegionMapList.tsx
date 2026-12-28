// 지역 지도의 목록. 그림과 같은 방과 출구를 글로 적어, 스크린 리더와 키보드로 읽는다.
// - 방의 차례는 서버가 보낸 차례이고, 열 때 지금 있는 방이 보이게 스크롤한다.
// - 읽는 사이 앞쪽에 방이 끼어들면 읽던 자리는 브라우저의 스크롤 보정(overflow-anchor)이 지킨다. 보정이 없는 브라우저에서는 밀린다.
// - 방이 많아 방마다 Tab으로 멈추지 않고, 목록 칸 하나만 초점을 받아 키보드로 스크롤한다. 지역은 선택 창으로 바꾼다.
// - 서버에서 온 글은 모두 React 텍스트 노드로만 그린다.
import { memo, useLayoutEffect, useRef } from 'react'

import type { RegionMap } from '../transport/mapState'
import styles from './RegionMapList.module.css'
import { roomSentences } from './regionMapText'

export interface RegionMapListProps extends Pick<RegionMap, 'region' | 'currentRoomId'> {
  /** 바뀌면 처음 자리로 돌아간다. 같은 동안에는 지금 있는 방이 바뀌어도 읽던 자리를 지킨다. */
  entry: string
}

/**
 * 지금 있는 방을 목록 칸의 가운데 둔다. 칸보다 크면 위를 맞추고, 이 지역에 없거나 모르면 맨 위로 간다.
 * scrollIntoView는 바깥까지 스크롤하므로 쓰지 않는다.
 */
function scrollToHere(list: HTMLElement): void {
  const here = list.querySelector('[data-here]')
  if (here === null) {
    list.scrollTop = 0
    return
  }
  const [pane, item] = [list.getBoundingClientRect(), here.getBoundingClientRect()]
  list.scrollTop += item.top - pane.top - Math.max(0, (pane.height - item.height) / 2)
}

/** 보일 때만 그린다. 그래서 목록으로 바꿀 때마다 지금 있는 방부터 보인다. 로그에 줄이 붙을 때마다 다시 그리지 않게 메모한다. */
export const RegionMapList = memo(function RegionMapList({
  region: { name, rooms },
  currentRoomId,
  entry,
}: RegionMapListProps) {
  const listRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (listRef.current !== null) scrollToHere(listRef.current)
  }, [entry])
  return (
    <section ref={listRef} aria-label={`${name} 방 목록`} tabIndex={0} className={styles.list}>
      <ul role="list" className={styles.rooms}>
        {rooms.map((room) => {
          const here = room.roomId === currentRoomId
          const [place, ...exits] = roomSentences(room, rooms, here)
          return (
            <li key={room.roomId} data-here={here ? '' : undefined}>
              <span className={styles.place}>{place}</span> {exits.join(' ')}
            </li>
          )
        })}
      </ul>
    </section>
  )
})
