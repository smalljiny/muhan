// 지역 지도의 그림. 접근성 이름 하나만 가진 그림이라 안의 글은 따로 읽히지 않는다.
// - 서버가 보낸 방과 출구만 그린다. 모르는 곳은 점선과 `?`이고, 색만으로 가르지 않는다.
// - 방과 출구 표는 글의 줄을 바꾸고 줄여야 해서 HTML로, 선만 SVG로 그린다. 자리의 단위는 em이다(regionMapGeometry).
import { memo, useMemo, type CSSProperties } from 'react'

import type { RegionMap } from '../transport/mapState'
import {
  initialCenter,
  regionMapPicture,
  type MapLine,
  type MapPoint,
  type RegionMarker,
} from './regionMapGeometry'
import styles from './RegionMapPicture.module.css'
import { placeText, UNKNOWN_MARK } from './roomFallbackText'

const spot = ({ x, y }: MapPoint): CSSProperties => ({ left: `${x}em`, top: `${y}em` })

function Lines({ lines }: { lines: readonly MapLine[] }) {
  return (
    // 한 단위가 1em이고, 상자를 넘어 그린다.
    <svg aria-hidden="true" viewBox="0 0 1 1" className={styles.lines}>
      {lines.map(({ key, kind, from, to }) => (
        <line key={key} data-kind={kind} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
      ))}
    </svg>
  )
}

function Marker({ marker: { name, to, at } }: { marker: RegionMarker }) {
  const unknown = to === null
  return (
    <div
      className={`${styles.tile} ${styles.marker}`}
      style={spot(at)}
      data-region-exit=""
      data-unknown={unknown ? '' : undefined}
    >
      <span className={styles.exitName}>{name}</span>{' '}
      <span className={styles.region}>{unknown ? UNKNOWN_MARK : to.name}</span>
    </div>
  )
}

/** 로그에 줄이 붙을 때마다 다시 그리지 않게 메모한다. */
export const RegionMapPicture = memo(function RegionMapPicture({ map }: { map: RegionMap }) {
  const picture = useMemo(() => regionMapPicture(map), [map])
  const center = initialCenter(picture)
  return (
    <div role="img" aria-label={`${map.region.name} 지도`} className={styles.view}>
      <div
        className={styles.layer}
        style={{ transform: `translate(${-center.x}em, ${-center.y}em)` }}
      >
        <Lines lines={picture.lines} />
        {picture.lines.map(
          ({ key, kind, to }) =>
            kind === 'unknown' && (
              <span key={key} className={styles.unknown} style={spot(to)} data-unknown-exit="">
                {UNKNOWN_MARK}
              </span>
            ),
        )}
        {picture.markers.map((marker) => (
          <Marker key={marker.key} marker={marker} />
        ))}
        {picture.rooms.map(({ roomId, name, at, here }) => (
          <div
            key={roomId}
            className={`${styles.tile} ${styles.room}`}
            style={spot(at)}
            data-room-id={roomId}
            data-here={here ? '' : undefined}
          >
            <span className={styles.name}>{placeText(name)}</span>
          </div>
        ))}
      </div>
    </div>
  )
})
