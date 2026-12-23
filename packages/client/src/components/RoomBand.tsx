// 로그의 방 띠 — 방 이름과 출구를 띠로, 설명을 그 아래에 그린다.
// - 방 이름은 제목(heading)으로 두지 않는다. 방을 옮길 때마다 쌓여 화면의 제목 구조를 흐린다.
// - 방 이름·출구·설명은 서버 문자열이라 React 텍스트 노드로만 그린다.
import { memo } from 'react'

import styles from './GameLog.module.css'
import type { RoomEvent } from './gameLogRows'
import { NO_DESCRIPTION, NO_EXIT, UNNAMED_ROOM } from './roomFallbackText'

export interface RoomBandProps {
  event: RoomEvent
  /** 지금 있는 방의 띠인지. */
  current: boolean
}

export const RoomBand = memo(function RoomBand({ event, current }: RoomBandProps) {
  const { name, exits, longDesc } = event
  return (
    <li
      className={`${styles.room} ${current ? styles.current : styles.past}`}
      data-event-type={event.type}
      aria-current={current ? 'location' : undefined}
    >
      <div className={styles.band}>
        <strong className={styles.roomName}>{name === '' ? UNNAMED_ROOM : name}</strong>{' '}
        <span className={styles.exits}>{exits.length === 0 ? NO_EXIT : exits.join(' · ')}</span>
      </div>
      <p className={styles.description}>{longDesc === '' ? NO_DESCRIPTION : longDesc}</p>
    </li>
  )
})
