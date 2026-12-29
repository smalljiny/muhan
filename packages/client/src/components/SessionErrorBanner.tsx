// 세션 진입 중 발생한 오류를 사용자용 메시지로 표시하는 순수 렌더 컴포넌트. WsClient를 참조하지 않는다.
// error가 null이면 아무것도 렌더하지 않고, code별로 구분된 안내와 서버 원본 message를 함께 표시한다.
import type { ErrorCode } from 'shared/protocol'

import styles from './SessionErrorBanner.module.css'

// ErrorCode → 사용자 안내 문구 매핑. 매핑에 없는 코드는 일반 오류 안내로 폴백한다.
const CODE_GUIDANCE: Partial<Record<ErrorCode, string>> = {
  unauthorized: '해당 캐릭터에 대한 권한이 없습니다.',
  forbidden: '권한이 없습니다.',
  session_state: '세션 상태가 올바르지 않습니다. 다시 입력해 주세요.',
}

const FALLBACK_GUIDANCE = '오류가 발생했습니다.'

export interface SessionErrorBannerProps {
  error: { code: ErrorCode; message: string } | null
  /** 닫기 버튼 클릭 시 호출된다. 코드(transient·sticky)와 무관하게 사용자가 오류를 직접 지운다. */
  onDismiss: () => void
  /** 화면 전체를 덮는 것에 가려져 있는지. */
  inert?: boolean
}

export function SessionErrorBanner({ error, onDismiss, inert = false }: SessionErrorBannerProps) {
  if (error === null) {
    return null
  }
  const guidance = CODE_GUIDANCE[error.code] ?? FALLBACK_GUIDANCE
  return (
    <div role="alert" className={styles.banner} inert={inert}>
      <div className={styles.text}>
        <p className={styles.guidance}>{guidance}</p>{' '}
        <p className={styles.message}>{error.message}</p>
      </div>
      <button type="button" onClick={onDismiss}>
        닫기
      </button>
    </div>
  )
}
