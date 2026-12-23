// 모든 단계가 함께 쓰는 머리글. 로고, 지금 있는 방의 이름, 연결 상태를 보인다. 좁은 화면에서는 방 이름을 뺀다.
import logoUrl from '../assets/logo.svg'
import type { ConnectionStatus as ConnectionStatusValue, RoomState } from '../transport/wsClient'
import { ConnectionStatus } from './ConnectionStatus'
import styles from './Header.module.css'
import { UNNAMED_ROOM } from './roomFallbackText'
import { useNarrowViewport } from './useNarrowViewport'

export interface HeaderProps {
  /** 지금 있는 방. 진입 전이거나 아직 받지 못했으면 null이다. */
  room: RoomState | null
  status: ConnectionStatusValue
  onReconnect: () => void
}

/** 방이 없거나 가려져 있으면 이름을 보이지 않는다. */
function visibleRoomName(room: RoomState | null): string | null {
  if (room === null || room.obscured !== undefined) return null
  return room.name === '' ? UNNAMED_ROOM : room.name
}

export function Header({ room, status, onReconnect }: HeaderProps) {
  const narrow = useNarrowViewport()
  const roomName = narrow ? null : visibleRoomName(room)
  return (
    <header className={styles.header}>
      <h1 className={styles.title}>
        <img src={logoUrl} alt="무한대전" width={73} height={18} />
      </h1>
      {roomName !== null && <span className={styles.roomName}>{roomName}</span>}
      <ConnectionStatus status={status} onReconnect={onReconnect} />
    </header>
  )
}
