// 좁은 화면의 출구 버튼 줄. 갈 수 있는 출구만 받은 순서로 놓고, 넘치면 옆으로 스크롤한다.
import { useRef, type FocusEvent } from 'react'

import type { RoomState } from '../transport/roomState'
import { exitKeys } from './exitLayout'
import styles from './ExitRow.module.css'
import { useFocusKeeper } from './useFocusKeeper'
import { useOverflowFade } from './useOverflowFade'

export interface ExitRowProps {
  room: RoomState | null
  /** 출구 이름을 가공 없이 넘긴다. */
  onMove: (direction: string) => void
  disabled: boolean
  /** 방 패널이 같은 출구 버튼을 보이는 동안 자리만 남기고 감춘다. */
  covered: boolean
  /** 글쓰기 칸이 열려 누르거나 초점이 갈 수 없는지. */
  inert: boolean
  onFocus?: () => void
  onBlur?: (event: FocusEvent) => void
}

const COVERED = { visibility: 'hidden' } as const

export function ExitRow({ room, onMove, disabled, covered, inert, onFocus, onBlur }: ExitRowProps) {
  const keeper = useFocusKeeper()
  // 가려진 방에서는 출구를 알리지 않는다.
  const exits = room === null || room.obscured !== undefined ? [] : room.exits
  const keys = exitKeys(exits)
  const rowRef = useRef<HTMLUListElement>(null)
  useOverflowFade(rowRef, JSON.stringify(exits))
  return (
    // 출구가 없는 방으로 옮겨도 초점을 둘 곳이 있게 틀은 늘 남긴다.
    <div
      ref={keeper.ref}
      role="group"
      aria-label="이동"
      className={styles.root}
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
        <ul
          ref={rowRef}
          role="list"
          aria-label="출구"
          className={styles.row}
          style={covered ? COVERED : undefined}
        >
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
    </div>
  )
}
