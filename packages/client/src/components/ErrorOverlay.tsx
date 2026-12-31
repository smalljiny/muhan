// 로그아웃 실패와 오류의 배너를 화면을 밀지 않고 겹쳐 쌓는 틀. 놓인 칸을 덮으므로 칸에는 position: relative와
// isolation: isolate가 있어야 한다. 어느 칸에 놓을지는 EntryScreen과 GameScreen이 정한다.
import type { LastError } from '../transport/errorLifetime'
import styles from './ErrorOverlay.module.css'
import { LogoutFailedBanner } from './LogoutFailedBanner'
import { SessionErrorBanner } from './SessionErrorBanner'

export interface ErrorOverlayProps {
  error: LastError | null
  onDismissError: () => void
  logoutFailed: boolean
  onDismissLogoutFailed: () => void
}

export function ErrorOverlay({
  error,
  onDismissError,
  logoutFailed,
  onDismissLogoutFailed,
}: ErrorOverlayProps) {
  if (error === null && !logoutFailed) return null
  return (
    <div className={styles.overlay}>
      {logoutFailed && <LogoutFailedBanner onDismiss={onDismissLogoutFailed} />}
      <SessionErrorBanner error={error} onDismiss={onDismissError} />
    </div>
  )
}
