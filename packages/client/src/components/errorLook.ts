// 오류의 코드와 놓일 자리로 배너의 모양과 role을 정한다. 게임 규칙에 따른 거절은 오류가 아니라 게임의 답이라
// 붉지 않은 안내로 보인다.
import type { ErrorCode } from 'shared/protocol'

import { isRejection } from '../transport/errorLifetime'

/** 배너를 겹치는 자리 — 진입 화면의 본문, 로그의 스크롤 칸, 넓은 화면에서 연 지도의 내용. */
export type ErrorPlace = 'entry' | 'log' | 'map'

export interface ErrorLook {
  readonly tone: 'error' | 'notice'
  readonly role: 'alert' | undefined
}

const ERROR_LOOK: ErrorLook = { tone: 'error', role: 'alert' }

/** 거절은 로그에 `알림` 줄로 남아 읽히므로 로그 위에는 보이지 않고, 지도 위에서는 다시 읽히지 않게 한다. */
const REJECTION_LOOK: Readonly<Record<ErrorPlace, ErrorLook | null>> = {
  entry: { tone: 'notice', role: 'alert' },
  log: null,
  map: { tone: 'notice', role: undefined },
}

/** 그 자리에 보일 모양. 보이지 않으면 null이다. */
export function errorLookOf(code: ErrorCode, place: ErrorPlace): ErrorLook | null {
  return isRejection(code) ? REJECTION_LOOK[place] : ERROR_LOOK
}
