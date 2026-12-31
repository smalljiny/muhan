// 모든 단계가 함께 쓰는 머리글. 로고, 지금 있는 방의 이름, 연결 상태, `설정`과 `로그아웃` 버튼을 보인다. 만들기
// 화면에는 `돌아가기`가 더 있다. 좁은 화면에서는 방 이름과 `설정` 버튼을 빼고 연결 상태를 아이콘 하나로 보이며, 진입한
// 뒤에는 `로그아웃` 버튼도 빼고 로고와 아이콘 사이에 체력과 도력을 보인다.
import logoUrl from '../assets/logo.svg'
import type { ConnectionStatus as ConnectionStatusValue, StatsState } from '../transport/wsClient'
import type { RoomState } from '../transport/roomState'
import { ConnectionPlug } from './ConnectionPlug'
import { ConnectionStatus } from './ConnectionStatus'
import styles from './Header.module.css'
import { UNNAMED_ROOM } from './roomFallbackText'
import { useNarrowViewport } from './useNarrowViewport'
import type { OptionsButtonProps } from './useOptionsButton'
import { VitalsSummary } from './VitalsSummary'

export interface HeaderProps {
  /** 지금 있는 방. 진입 전이거나 아직 받지 못했으면 null이다. */
  room: RoomState | null
  status: ConnectionStatusValue
  /** 좁은 화면에서만 보인다. 진입 전이거나 아직 받지 못했으면 null이다. */
  stats?: StatsState | null
  /** 연결이 끊긴 뒤 새 스탯을 받지 못했는지. */
  statsStale?: boolean
  onReconnect: () => void
  /** 좁은 화면에서만 쓴다. */
  onDisconnect: () => void
  /** 만들기 화면에서만 준다. */
  onBack?: (() => void) | null
  /** 진입한 뒤 넓은 화면에서만 준다. */
  optionsButton?: OptionsButtonProps | null
  /** 진입하기 전과, 진입한 뒤 넓은 화면에서만 준다. */
  logoutButton?: OptionsButtonProps | null
  /** 화면 전체를 덮는 것에 가려져 있는지. */
  inert?: boolean
}

/** 방이 없거나 가려져 있으면 이름을 보이지 않는다. */
function visibleRoomName(room: RoomState | null): string | null {
  if (room === null || room.obscured !== undefined) return null
  return room.name === '' ? UNNAMED_ROOM : room.name
}

export function Header({
  room,
  status,
  stats = null,
  statsStale = false,
  onReconnect,
  onDisconnect,
  onBack = null,
  optionsButton = null,
  logoutButton = null,
  inert = false,
}: HeaderProps) {
  const narrow = useNarrowViewport()
  const roomName = narrow ? null : visibleRoomName(room)
  return (
    <header className={styles.header} inert={inert}>
      <h1 className={styles.title}>
        <img src={logoUrl} alt="무한대전" width={73} height={18} />
      </h1>
      {roomName !== null && <span className={styles.roomName}>{roomName}</span>}
      {narrow && <VitalsSummary stats={stats} stale={statsStale} />}
      {narrow ? (
        <ConnectionPlug status={status} onReconnect={onReconnect} onDisconnect={onDisconnect} />
      ) : (
        <ConnectionStatus status={status} onReconnect={onReconnect} />
      )}
      {onBack !== null && (
        <button type="button" onClick={onBack}>
          돌아가기
        </button>
      )}
      {optionsButton !== null && (
        <button type="button" {...optionsButton}>
          설정
        </button>
      )}
      {logoutButton !== null && (
        <button type="button" {...logoutButton}>
          로그아웃
        </button>
      )}
    </header>
  )
}
