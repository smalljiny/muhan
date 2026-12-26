// 연결 상태 문구와 수동 재연결 버튼. 재연결은 준비 상태가 아닐 때만 보인다.
// - 문구는 한국어로 줄여 쓰고 원래 값은 data-status에 둔다.
// - 연결되면 버튼이 사라진다. 버튼에 있던 초점이 문서 처음으로 돌아가지 않게 상태 문구로 옮긴다.
//   React는 커밋 중의 blur를 알리지 않으므로, 사라진 버튼의 초점은 ref에 남아 있다.
// 타입 이름 ConnectionStatus는 컴포넌트 이름과 충돌하므로 별칭으로 임포트한다.
import { useLayoutEffect, useRef } from 'react'

import type { ConnectionStatus as ConnectionStatusValue } from '../transport/wsClient'
import styles from './Header.module.css'
import { isRepeatedClick } from './pressOnce'

const STATUS_TEXT: Readonly<Record<ConnectionStatusValue, string>> = {
  disconnected: '끊김',
  connecting: '연결 중',
  connected: '연결 중',
  negotiating: '연결 중',
  ready: '연결됨',
}

export interface ConnectionStatusProps {
  status: ConnectionStatusValue
  onReconnect: () => void
}

export function ConnectionStatus({ status, onReconnect }: ConnectionStatusProps) {
  const statusRef = useRef<HTMLSpanElement>(null)
  const buttonFocused = useRef(false)
  const ready = status === 'ready'

  useLayoutEffect(() => {
    if (!ready || !buttonFocused.current) return
    buttonFocused.current = false
    statusRef.current?.focus()
  }, [ready])

  return (
    <div className={styles.connection}>
      <span
        ref={statusRef}
        role="status"
        aria-label="연결 상태"
        tabIndex={-1}
        className={styles.status}
        data-status={status}
      >
        {STATUS_TEXT[status]}
      </span>
      {!ready && (
        <button
          type="button"
          // 앞 버튼이 사라지며 이 자리로 올 수 있어, 더블클릭의 둘째 click으로는 끊지 않는다.
          onClick={(event) => {
            if (!isRepeatedClick(event)) onReconnect()
          }}
          onFocus={() => {
            buttonFocused.current = true
          }}
          onBlur={(event) => {
            // 창이 초점을 잃은 것이면 버튼은 여전히 activeElement다.
            buttonFocused.current = document.activeElement === event.currentTarget
          }}
        >
          재연결
        </button>
      )}
    </div>
  )
}
