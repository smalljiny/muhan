// 좁은 화면의 출구 버튼 줄. 갈 수 있는 출구만 받은 순서로 놓고, 넘치면 옆으로 스크롤한다. `지도` 버튼은 스크롤하는 목록 밖에
// 두어 늘 줄의 끝에 있고, 갈 수 있는 출구가 없거나 방 정보가 아직 없어도 보인다.
import { useRef, type FocusEvent } from 'react'

import type { RoomState } from '../transport/roomState'
import { exitKeys } from './exitLayout'
import styles from './ExitRow.module.css'
import { MapButton, type MapButtonProps } from './MapButton'
import { useFocusKeeper } from './useFocusKeeper'
import { useOverflowFade } from './useOverflowFade'

export interface ExitRowProps {
  room: RoomState | null
  /** 출구 이름을 가공 없이 넘긴다. */
  onMove: (direction: string) => void
  disabled: boolean
  /** `지도` 버튼에 거는 값. */
  mapButton: Omit<MapButtonProps, 'disabled'>
  /** 방 패널이 같은 출구와 `지도` 버튼을 보이는 동안 자리만 남기고 감춘다. */
  covered: boolean
  /** 글쓰기 칸이 열려 누르거나 초점이 갈 수 없는지. */
  inert: boolean
  onFocus?: () => void
  onBlur?: (event: FocusEvent) => void
}

const COVERED = { visibility: 'hidden' } as const

export function ExitRow({
  room,
  onMove,
  disabled,
  mapButton,
  covered,
  inert,
  onFocus,
  onBlur,
}: ExitRowProps) {
  const keeper = useFocusKeeper()
  // 가려진 방에서는 출구를 알리지 않는다.
  const exits = room === null || room.obscured !== undefined ? [] : room.exits
  const keys = exitKeys(exits)
  const rowRef = useRef<HTMLUListElement>(null)
  useOverflowFade(rowRef, JSON.stringify(exits))
  return (
    // 초점이 있던 버튼이 사라지거나 못 쓰게 되면 틀이 초점을 받는다.
    <div
      ref={keeper.ref}
      role="group"
      aria-label="이동"
      className={styles.root}
      style={covered ? COVERED : undefined}
      inert={inert}
      onFocus={(event) => {
        keeper.onFocus(event)
        onFocus?.()
      }}
      onBlur={(event) => {
        keeper.onBlur(event)
        onBlur?.(event)
      }}
    >
      {exits.length > 0 && (
        <ul ref={rowRef} role="list" aria-label="출구" className={styles.row}>
          {exits.map((name, index) => (
            <li key={keys[index]}>
              <button
                type="button"
                className={styles.exit}
                disabled={disabled}
                onClick={() => onMove(name)}
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <MapButton {...mapButton} disabled={disabled} className={styles.map} />
    </div>
  )
}
