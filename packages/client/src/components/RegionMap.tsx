// 로그의 자리에 겹쳐 여는 지역 지도. 여닫음과 초점은 useRegionMap이 맡는다.
// 로그는 지도에 가려도 접근성 트리에 남아, 지도를 보는 동안 온 글을 스크린 리더가 읽는다.
import { useId, type RefObject } from 'react'

import type { RegionMap as RegionMapState } from '../transport/mapState'
import styles from './RegionMap.module.css'
import { RegionMapPicture } from './RegionMapPicture'

export interface RegionMapProps {
  map: RegionMapState
  /** 열릴 때 초점을 받는 틀. */
  frameRef: RefObject<HTMLElement | null>
  onClose: () => void
}

const UNLOCATED_TEXT = '지금 있는 곳을 알 수 없습니다'

export function RegionMap({ map, frameRef, onClose }: RegionMapProps) {
  const noticeId = useId()
  return (
    <section
      ref={frameRef}
      aria-label="지역 지도"
      aria-describedby={noticeId}
      className={styles.frame}
    >
      <div className={styles.head}>
        <h2 className={styles.title}>{map.region.name}</h2>
        <button type="button" className={styles.close} onClick={onClose}>
          닫기
        </button>
      </div>
      {/* 연 채로 지도가 바뀌어도 읽히게, 알릴 것이 없을 때도 자리를 남긴다. */}
      <p id={noticeId} role="status" className={styles.notice}>
        {map.currentRoomId === undefined ? UNLOCATED_TEXT : ''}
      </p>
      <RegionMapPicture map={map} />
    </section>
  )
}
