import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { ErrorOverlay } from './ErrorOverlay'

// 배너의 차례와 닫기, 놓이는 칸은 App.logout.test.tsx와 App.errorOverlay.test.tsx가 본다.

it('오류도 로그아웃 실패도 없으면 아무것도 그리지 않는다', () => {
  const { container } = render(
    <ErrorOverlay
      error={null}
      onDismissError={vi.fn()}
      logoutFailed={false}
      onDismissLogoutFailed={vi.fn()}
    />,
  )
  expect(container).toBeEmptyDOMElement()
})
