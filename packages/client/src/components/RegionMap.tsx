// 로그의 자리에 겹쳐 여는 지역 지도. 여닫음, 초점, 지도를 청하는 일은 useRegionMap이 맡는다.
// - 넓은 화면: 로그는 지도에 가려도 접근성 트리에 남아, 지도를 보는 동안 온 글을 스크린 리더가 읽는다.
// - 좁은 화면(fullScreen): 화면 전체를 덮는 모달이다. 뒤의 화면은 GameScreen과 App이 막아 누르거나 읽을 수 없다.
import { memo, useId, useMemo, useState, type ReactNode, type RefObject } from 'react'
import type { MapRegionRef } from 'shared/protocol'

import styles from './RegionMap.module.css'
import { regionMapPicture } from './regionMapGeometry'
import { RegionMapList } from './RegionMapList'
import { RegionMapPicture } from './RegionMapPicture'
import { RegionMapRoomInfo } from './RegionMapRoomInfo'
import { useFocusKeeper } from './useFocusKeeper'
import { useMapViewport, type MapViewportControls } from './useMapViewport'
import type { ShownRegionMap } from './useRegionMap'

export interface RegionMapProps extends ShownRegionMap {
  /** 화면 전체로 연 모달인지. */
  fullScreen: boolean
  /** 열릴 때 초점을 받는 틀. */
  frameRef: RefObject<HTMLElement | null>
  onClose: () => void
  /** 출구의 표를 누른다. */
  onViewRegion: (regionId: number) => void
  /** 선택 창에서 고른다. */
  onPickRegion: (regionId: number) => void
  /** 그림과 목록을 바꾼다. */
  onToggleList: () => void
  /** 그림이나 목록의 칸 위에 겹칠 것. 제목 줄과 조작 줄은 덮지 않는다. */
  overlay?: ReactNode
}

const UNLOCATED_TEXT = '지금 있는 곳을 알 수 없습니다'

/** 이름으로 찾기 쉽게 이름의 차례로 둔다. */
const RegionOptions = memo(function RegionOptions({
  regions,
}: {
  regions: readonly MapRegionRef[]
}) {
  return [...regions]
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
    .map(({ id, name }) => (
      <option key={id} value={id}>
        {name}
      </option>
    ))
})

type ToolsProps = Pick<
  RegionMapProps,
  'regionId' | 'listShown' | 'onPickRegion' | 'onToggleList'
> & {
  regions: readonly MapRegionRef[]
  controls: MapViewportControls
}

function Tools({ regions, regionId, listShown, controls, onPickRegion, onToggleList }: ToolsProps) {
  // 배율이 끝에 닿아 누른 버튼을 못 쓰게 되면 초점을 이 줄에 남긴다.
  const keeper = useFocusKeeper()
  return (
    <div {...keeper} role="group" aria-label="지도 조작" className={styles.tools}>
      <select
        aria-label="지역 선택"
        className={styles.picker}
        value={regionId}
        onChange={(event) => onPickRegion(Number(event.target.value))}
      >
        <RegionOptions regions={regions} />
      </select>
      <button
        type="button"
        aria-pressed={listShown}
        className={styles.listToggle}
        onClick={onToggleList}
      >
        목록
      </button>
      {/* 배율은 그림에만 있다. */}
      <button type="button" disabled={listShown || !controls.canZoomOut} onClick={controls.zoomOut}>
        축소
      </button>
      <button type="button" disabled={listShown || !controls.canZoomIn} onClick={controls.zoomIn}>
        확대
      </button>
    </div>
  )
}

/** 누른 방과 보는 자리. 다시 받은 지도에 누른 방이 없으면 푼다. */
function useRegionMapView({ map, homeSeq }: Pick<ShownRegionMap, 'map' | 'homeSeq'>) {
  const { region } = map
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null)
  const selected = region.rooms.find(({ roomId }) => roomId === selectedRoomId) ?? null
  if (selected === null && selectedRoomId !== null) setSelectedRoomId(null)
  const picture = useMemo(() => regionMapPicture(map), [map])
  const place = picture.rooms.find(({ roomId }) => roomId === selected?.roomId)?.at
  // 바뀌면 그림도 목록도 처음 자리로 돌아간다.
  const entry = `${region.id}:${homeSeq}`
  const controls = useMapViewport(picture, entry, place)
  return { entry, picture, controls, selected, select: setSelectedRoomId }
}

type BodyProps = Pick<RegionMapProps, 'map' | 'listShown' | 'onViewRegion' | 'overlay'> & {
  view: ReturnType<typeof useRegionMapView>
}

/** 그림과 누른 방의 정보, 또는 목록. */
function Body({ map, listShown, view, onViewRegion, overlay }: BodyProps) {
  const { region, currentRoomId } = map
  const { entry, picture, controls, selected, select } = view
  const focusPicture = () => controls.viewRef.current?.focus()
  const closeInfo = () => {
    select(null)
    focusPicture()
  }
  return (
    <div className={styles.body}>
      {overlay}
      {/* 그림은 목록을 보는 동안에도 크기를 지닌 채 감춰, 보던 자리와 배율, 고른 방을 잃지 않는다. 감춘 것은 초점을 받지도 읽히지도 않는다. */}
      <div className={styles.pane} style={{ visibility: listShown ? 'hidden' : undefined }}>
        <RegionMapPicture
          regionName={region.name}
          picture={picture}
          selectedRoomId={selected?.roomId ?? null}
          controls={controls}
          onSelectRoom={select}
          onViewRegion={onViewRegion}
        />
        {selected !== null && (
          // 다른 방을 고르면 스크롤한 자리를 처음으로 돌린다.
          <RegionMapRoomInfo
            key={selected.roomId}
            room={selected}
            rooms={region.rooms}
            here={selected.roomId === currentRoomId}
            onClose={closeInfo}
            onFocusLost={focusPicture}
          />
        )}
      </div>
      {listShown && (
        <div className={styles.pane}>
          <RegionMapList region={region} currentRoomId={currentRoomId} entry={entry} />
        </div>
      )}
    </div>
  )
}

/** 열 때의 지역이면 null이고, 한 번이라도 바뀌었으면 지금 지역의 이름이다. */
function useChangedRegion({ id, name }: MapRegionRef): string | null {
  const [seen, setSeen] = useState({ id, changed: false })
  if (id !== seen.id) setSeen({ id, changed: true })
  return seen.changed ? name : null
}

export function RegionMap({
  map,
  regionId,
  homeSeq,
  listShown,
  fullScreen,
  frameRef,
  onClose,
  onViewRegion,
  onPickRegion,
  onToggleList,
  overlay,
}: RegionMapProps) {
  const id = useId()
  const [titleId, noticeId] = [`${id}title`, `${id}notice`]
  const view = useRegionMapView({ map, homeSeq })
  const changedRegion = useChangedRegion(map.region)
  const unlocated = map.currentRoomId === undefined
  return (
    <section
      ref={frameRef}
      role={fullScreen ? 'dialog' : undefined}
      aria-modal={fullScreen ? true : undefined}
      aria-label="지역 지도"
      aria-describedby={`${titleId} ${noticeId}`}
      className={styles.frame}
    >
      <div className={styles.head}>
        <h2 id={titleId} className={styles.title}>
          {map.region.name}
        </h2>
        <button type="button" className={styles.close} onClick={onClose}>
          닫기
        </button>
      </div>
      <Tools
        regions={map.knownRegions}
        regionId={regionId}
        listShown={listShown}
        controls={view.controls}
        onPickRegion={onPickRegion}
        onToggleList={onToggleList}
      />
      {/* 연 채로 지도가 바뀌어도 읽히게, 알릴 것이 없을 때도 자리를 남긴다. 바뀐 지역은 제목에 보이므로 읽히기만 한다. */}
      <p id={noticeId} role="status" className={unlocated ? styles.notice : 'visually-hidden'}>
        {changedRegion !== null && (
          <span className={unlocated ? 'visually-hidden' : undefined}>
            {`${changedRegion} 지도${unlocated ? '. ' : ''}`}
          </span>
        )}
        {unlocated && UNLOCATED_TEXT}
      </p>
      <Body
        map={map}
        listShown={listShown}
        view={view}
        onViewRegion={onViewRegion}
        overlay={overlay}
      />
    </section>
  )
}
