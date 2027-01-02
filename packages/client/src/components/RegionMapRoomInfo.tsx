// 지역 지도에서 누른 방의 이름, 출구와 가는 곳, 설명. 읽기만 하고 캐릭터를 움직이지 않는다.
// 서버에서 온 글은 모두 React 텍스트 노드로만 그린다.
import { useLayoutEffect, useRef } from 'react'
import type { MapExit, MapRoom } from 'shared/protocol'

import { destinationOf } from './regionMapText'
import styles from './RegionMapRoomInfo.module.css'
import { NO_DESCRIPTION, NO_EXIT, placeText } from './roomFallbackText'

export interface RegionMapRoomInfoProps {
  room: MapRoom
  /** 같은 답의 모든 방. 출구가 가는 방의 이름을 여기서 찾는다. */
  rooms: readonly MapRoom[]
  here: boolean
  onClose: () => void
  /** 지역이 바뀌는 등으로 이 칸이 초점을 가진 채 사라진다. */
  onFocusLost: () => void
}

function Exits({ exits, rooms }: { exits: readonly MapExit[]; rooms: readonly MapRoom[] }) {
  if (exits.length === 0) return <p className={styles.note}>{NO_EXIT}</p>
  return (
    <ul role="list" aria-label="출구" className={styles.exits}>
      {exits.map((exit, index) => (
        <li key={index}>
          <span className={styles.exitName}>{exit.name}</span> {destinationOf(exit, rooms)}
        </li>
      ))}
    </ul>
  )
}

export function RegionMapRoomInfo({
  room,
  rooms,
  here,
  onClose,
  onFocusLost,
}: RegionMapRoomInfoProps) {
  const { name, longDesc, exits } = room
  const infoRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const info = infoRef.current
    // 정리할 때는 아직 문서에 있어 초점이 남아 있다.
    return () => {
      if (info?.contains(document.activeElement) === true) onFocusLost()
    }
  }, [])
  return (
    // 설명이 길면 이 칸만 스크롤한다. 키보드로도 스크롤하게 초점을 받는다.
    <section ref={infoRef} aria-label="방 정보" tabIndex={0} className={styles.info}>
      <div className={styles.head}>
        <h3 className={styles.name}>{placeText(name)}</h3>
        <button type="button" className={styles.close} onClick={onClose}>
          정보 닫기
        </button>
      </div>
      {here && <p className={styles.note}>지금 있는 방</p>}
      <Exits exits={exits} rooms={rooms} />
      <p className={styles.description}>{longDesc.trim() === '' ? NO_DESCRIPTION : longDesc}</p>
    </section>
  )
}
