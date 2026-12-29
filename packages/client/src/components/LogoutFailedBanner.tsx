// 로그아웃하지 못했다는 알림. 닫지 않은 서버 오류에 가려지지 않게 오류 배너와 따로 두고 모양만 함께 쓴다.
import styles from './SessionErrorBanner.module.css'

export interface LogoutFailedBannerProps {
  onDismiss: () => void
  /** 화면 전체를 덮는 것에 가려져 있는지. */
  inert?: boolean
}

export function LogoutFailedBanner({ onDismiss, inert = false }: LogoutFailedBannerProps) {
  return (
    <div role="alert" className={styles.banner} inert={inert}>
      <div className={styles.text}>
        <p className={styles.guidance}>로그아웃하지 못했습니다. 다시 시도해 주세요.</p>
      </div>
      <button type="button" onClick={onDismiss}>
        닫기
      </button>
    </div>
  )
}
