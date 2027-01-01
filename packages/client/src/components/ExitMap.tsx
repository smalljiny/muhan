// 인접 지도. 가운데에 지금 방을 두고 갈 수 있는 방향의 옆방만 잇는다. 위와 밑은 지도 아래에, 방향이 없는 출구는 그 아래에 둔다.
// - 서버가 보낸 가는 곳만 보인다. 모르는 곳은 점선과 `?`로 가르고 짐작하지 않는다.
// - 지금 방과 잇는 선은 접근성 트리에서 빠져, 스크린 리더는 갈 수 있는 출구만 읽는다. 지금 방의 이름은 로그의 방 띠가 읽어 준다.
// - 그 밖의 출구를 한 상자에 모으려고 ul 대신 role을 적는다. ul의 자식은 li뿐이어야 한다.
import type { CSSProperties, MouseEvent } from 'react'

import styles from './ExitMap.module.css'
import { exitKeys, exitLayout, type ExitLayout, type ExitSpot, type ExitTo } from './exitLayout'
import { placeText, UNKNOWN_MARK } from './roomFallbackText'
import { useFocusKeeper } from './useFocusKeeper'

export interface ExitMapProps {
  /** 지금 있는 방의 이름. */
  roomName: string
  exits: readonly string[]
  /** exits와 순서로 짝짓는 가는 곳의 이름. 안 가 본 곳은 null이다. */
  exitPlaces: readonly (string | null)[]
  /** 출구 이름을 가공 없이 넘긴다. */
  onMove: (direction: string) => void
  /** 참을 돌려주면 그 누름을 버린다. */
  isStrayTap?: (event: MouseEvent, direction: string) => boolean
  disabled?: boolean
}

const CENTER_COLUMN = 1

/** 격자는 여섯 열이다. 방 칸이 두 열, 위와 밑이 함께 있으면 세 열씩 쓴다. */
const cellArea = (row: number, column: number): CSSProperties => ({
  gridRow: row + 1,
  gridColumn: `${column * 2 + 1} / span 2`,
})

function spotArea({ name, at }: ExitSpot, { rowCount, spots }: ExitLayout): CSSProperties {
  if (at !== 'floor') return cellArea(at.row, at.column)
  const alone = spots.filter((spot) => spot.at === 'floor').length === 1
  const gridColumn = alone ? '1 / -1' : name === '위' ? '1 / span 3' : '4 / span 3'
  return { gridRow: rowCount + 1, gridColumn }
}

/** 지금 방에서 옆방으로 잇는 선. 그림의 네 변은 가장자리 칸의 가운데를 지난다. */
function Lines({ rowCount, hereRow, spots }: ExitLayout) {
  const x = (column: number) => `${column * 50}%`
  const y = (row: number) => (rowCount === 1 ? '0' : `${(row / (rowCount - 1)) * 100}%`)
  return (
    <svg aria-hidden="true" className={styles.lines} style={{ gridRow: `1 / ${rowCount + 1}` }}>
      {spots.map(
        ({ name, place, at }) =>
          at !== 'floor' && (
            <line
              key={name}
              x1={x(CENTER_COLUMN)}
              y1={y(hereRow)}
              x2={x(at.column)}
              y2={y(at.row)}
              data-unknown={place === null ? '' : undefined}
            />
          ),
      )}
    </svg>
  )
}

function SpotText({ name, place, at }: ExitSpot) {
  return (
    <>
      <span className={styles.direction}>{name}</span>
      {at === 'floor' && ' '}
      <span className={at === 'floor' ? undefined : styles.place}>
        {place === null ? UNKNOWN_MARK : placeText(place)}
      </span>
    </>
  )
}

export function ExitMap({
  roomName,
  exits,
  exitPlaces,
  onMove,
  isStrayTap,
  disabled,
}: ExitMapProps) {
  // 누른 버튼이 이동으로 사라져도 초점이 출구에 남게 한다.
  const keeper = useFocusKeeper()
  const layout = exitLayout(exits, exitPlaces)
  const { hereRow, spots, others } = layout
  const otherKeys = exitKeys(others.map(({ name }) => name))

  const buttonProps = (exit: ExitTo) => ({
    type: 'button' as const,
    'aria-label': `${exit.name}, ${placeText(exit.place)}`,
    'data-unknown': exit.place === null ? '' : undefined,
    disabled,
    onClick: (event: MouseEvent) => {
      if (!isStrayTap?.(event, exit.name)) onMove(exit.name)
    },
  })

  return (
    <div role="list" aria-label="출구" className={styles.map} {...keeper}>
      <Lines {...layout} />
      <div
        aria-hidden="true"
        className={`${styles.cell} ${styles.here}`}
        style={cellArea(hereRow, CENTER_COLUMN)}
      >
        <span className={styles.place}>{placeText(roomName)}</span>
      </div>
      {/* 방향마다 자리가 하나라 키가 방향이다. 옮긴 방에도 같은 방향이 있으면 초점이 남는다. */}
      {spots.map((spot) => (
        <div key={spot.name} role="listitem" className={styles.item} style={spotArea(spot, layout)}>
          <button
            {...buttonProps(spot)}
            className={`${styles.exit} ${spot.at === 'floor' ? styles.floor : styles.cell}`}
          >
            <SpotText {...spot} />
          </button>
        </div>
      ))}
      {others.length > 0 && (
        <div className={styles.others}>
          {others.map((exit, index) => (
            <div key={otherKeys[index]} role="listitem" className={styles.item}>
              <button {...buttonProps(exit)} className={styles.exit}>
                {exit.name}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
