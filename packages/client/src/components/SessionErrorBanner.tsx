// 마지막 오류를 겹쳐 보이는 순수 렌더 컴포넌트. WsClient를 참조하지 않는다.
// 오류는 code별 안내와 서버 원본 message를 함께, 게임 규칙에 따른 거절은 받은 message만 붉지 않게 보인다.
import type { ErrorCode } from 'shared/protocol'

import type { LastError } from '../transport/errorLifetime'
import type { ErrorLook } from './errorLook'
import styles from './SessionErrorBanner.module.css'

// ErrorCode → 사용자 안내 문구 매핑. 매핑에 없는 코드는 일반 오류 안내로 폴백한다.
const CODE_GUIDANCE: Partial<Record<ErrorCode, string>> = {
  unauthorized: '해당 캐릭터에 대한 권한이 없습니다.',
  forbidden: '권한이 없습니다.',
  session_state: '세션 상태가 올바르지 않습니다. 다시 입력해 주세요.',
}

const FALLBACK_GUIDANCE = '오류가 발생했습니다.'

export interface SessionErrorBannerProps {
  error: LastError
  look: ErrorLook
  /** 닫기 버튼 클릭 시 호출된다. 코드(transient·sticky)와 무관하게 사용자가 오류를 직접 지운다. */
  onDismiss: () => void
}

export function SessionErrorBanner({ error, look, onDismiss }: SessionErrorBannerProps) {
  const notice = look.tone === 'notice'
  return (
    <div role={look.role} className={`${styles.banner} ${notice ? styles.notice : ''}`}>
      <div className={styles.text}>
        {!notice && (
          <>
            <p className={styles.guidance}>{CODE_GUIDANCE[error.code] ?? FALLBACK_GUIDANCE}</p>{' '}
          </>
        )}
        <p className={styles.message}>{error.message}</p>
      </div>
      <button type="button" onClick={onDismiss}>
        닫기
      </button>
    </div>
  )
}
