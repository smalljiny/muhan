import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import type { LastError } from '../transport/errorLifetime'
import { ErrorOverlay } from './ErrorOverlay'

// 배너의 차례와 닫기, 놓이는 칸은 App.logout.test.tsx와 App.errorOverlay.test.tsx가 본다.

it.each<[string, LastError | null]>([
  ['오류도 로그아웃 실패도 없으면', null],
  ['로그의 자리에 거절만 있으면', { code: 'rule_rejected', message: '조금 더 기다리세요.' }],
])('%s 빈 틀도 남기지 않는다', (_name, error) => {
  const { container } = render(
    <ErrorOverlay
      place="log"
      error={error}
      onDismissError={vi.fn()}
      logoutFailed={false}
      onDismissLogoutFailed={vi.fn()}
    />,
  )
  expect(container).toBeEmptyDOMElement()
})
