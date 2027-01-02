// 로그아웃 실패와 오류의 배너, 거절의 안내를 화면을 밀지 않고 겹쳐 쌓는 틀. 놓인 칸을 덮으므로 칸에는 position: relative와
// isolation: isolate가 있어야 한다. 어느 칸에 놓을지는 EntryScreen과 GameScreen이 정한다.
import type { LastError } from '../transport/errorLifetime'
import { errorLookOf, type ErrorPlace } from './errorLook'
import styles from './ErrorOverlay.module.css'
import { LogoutFailedBanner } from './LogoutFailedBanner'
import { SessionErrorBanner } from './SessionErrorBanner'

export interface OverlaidErrors {
  error: LastError | null
  onDismissError: () => void
  logoutFailed: boolean
  onDismissLogoutFailed: () => void
}

export interface ErrorOverlayProps extends OverlaidErrors {
  place: ErrorPlace
}

export function ErrorOverlay({
  place,
  error,
  onDismissError,
  logoutFailed,
  onDismissLogoutFailed,
}: ErrorOverlayProps) {
  const look = error && errorLookOf(error.code, place)
  if (!look && !logoutFailed) return null
  return (
    <div className={styles.overlay}>
      {logoutFailed && <LogoutFailedBanner onDismiss={onDismissLogoutFailed} />}
      {error && look && (
        <SessionErrorBanner error={error} look={look} onDismiss={onDismissError} />
      )}
    </div>
  )
}
