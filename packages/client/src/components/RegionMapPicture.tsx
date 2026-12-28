// 지역 지도의 그림. 접근성 이름 하나만 가진 그림이라 안의 글은 따로 읽히지 않는다.
// - 서버가 보낸 방과 출구만 그린다. 모르는 곳은 점선과 `?`이고, 색만으로 가르지 않는다.
// - 방과 출구 표는 글의 줄을 바꾸고 줄여야 해서 HTML로, 선만 SVG로 그린다. 자리의 단위는 em이다(regionMapGeometry).
// - 방과 표는 마우스와 손가락으로만 누른다. 방이 많아 하나씩 Tab으로 멈추지 않게 하고, 지역은 선택 창으로도 바꾼다.
import { memo, type CSSProperties, type MouseEvent } from 'react'

import { isRepeatedClick } from './pressOnce'
import {
  NAMES_MIN_SCALE,
  type MapLine,
  type MapPoint,
  type RegionMapPicture as Picture,
  type RegionMarker,
  type Viewport,
} from './regionMapGeometry'
import styles from './RegionMapPicture.module.css'
import { placeText, UNKNOWN_MARK } from './roomFallbackText'
import type { MapViewportControls } from './useMapViewport'

export interface RegionMapPictureProps {
  regionName: string
  picture: Picture
  selectedRoomId: number | null
  controls: MapViewportControls
  onSelectRoom: (roomId: number) => void
  onViewRegion: (regionId: number) => void
}

const spot = ({ x, y }: MapPoint): CSSProperties => ({ left: `${x}em`, top: `${y}em` })

const layerStyle = ({ center, scale }: Viewport): CSSProperties => ({
  transform: `translate(${-center.x * scale}em, ${-center.y * scale}em) scale(${scale})`,
})

type LinesProps = { lines: readonly MapLine[]; selectedRoomId: number | null }

function Lines({ lines, selectedRoomId }: LinesProps) {
  const isSelected = ({ roomIds }: MapLine) =>
    selectedRoomId !== null && roomIds.includes(selectedRoomId)
  // 고른 방의 선은 다른 선에 덮이지 않게 나중에 그린다.
  const ordered = [...lines.filter((line) => !isSelected(line)), ...lines.filter(isSelected)]
  return (
    // 한 단위가 1em이고, 상자를 넘어 그린다.
    <svg aria-hidden="true" viewBox="0 0 1 1" className={styles.lines}>
      {ordered.map((line) => (
        <line
          key={line.key}
          data-kind={line.kind}
          data-selected={isSelected(line) ? '' : undefined}
          x1={line.from.x}
          y1={line.from.y}
          x2={line.to.x}
          y2={line.to.y}
        />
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
      data-region-id={to?.id}
      data-unknown={unknown ? '' : undefined}
    >
      <span className={styles.exitName}>{name}</span>{' '}
      <span className={styles.region}>{unknown ? UNKNOWN_MARK : to.name}</span>
    </div>
  )
}

type ContentProps = Pick<RegionMapPictureProps, 'picture' | 'selectedRoomId'>

/** 끌거나 키우는 동안, 로그에 줄이 붙을 때마다 다시 그리지 않게 메모한다. */
const Content = memo(function Content({ picture, selectedRoomId }: ContentProps) {
  return (
    <>
      <Lines lines={picture.lines} selectedRoomId={selectedRoomId} />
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
          data-selected={roomId === selectedRoomId ? '' : undefined}
        >
          <span className={styles.name}>{placeText(name)}</span>
        </div>
      ))}
    </>
  )
})

/** 누른 칸의 번호. 칸이 아니거나 그 번호가 없는 칸이면 null이다. */
function pressedId(event: MouseEvent, attribute: 'data-room-id' | 'data-region-id'): number | null {
  if (!(event.target instanceof Element)) return null
  const value = event.target.closest(`[${attribute}]`)?.getAttribute(attribute)
  return value == null ? null : Number(value)
}

export function RegionMapPicture({
  regionName,
  picture,
  selectedRoomId,
  controls,
  onSelectRoom,
  onViewRegion,
}: RegionMapPictureProps) {
  const { viewRef, viewport, handlers, wasDragged } = controls
  const press = (event: MouseEvent) => {
    if (wasDragged()) return
    const roomId = pressedId(event, 'data-room-id')
    if (roomId !== null) return onSelectRoom(roomId)
    const regionId = pressedId(event, 'data-region-id')
    // 이어서 누른 click은 그사이 바뀐 지도의 표를 누른 것일 수 있다.
    if (regionId !== null && !isRepeatedClick(event)) onViewRegion(regionId)
  }
  return (
    <div
      ref={viewRef}
      role="img"
      aria-label={`${regionName} 지도. 화살표 키로 옮겨 봅니다.`}
      tabIndex={0}
      className={styles.view}
      {...handlers}
      onClick={press}
    >
      <div
        className={styles.layer}
        style={layerStyle(viewport)}
        data-far={viewport.scale < NAMES_MIN_SCALE ? '' : undefined}
      >
        <Content picture={picture} selectedRoomId={selectedRoomId} />
      </div>
    </div>
  )
}
