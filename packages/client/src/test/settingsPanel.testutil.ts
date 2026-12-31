import { fireEvent, screen } from '@testing-library/react'

/** 좁은 화면에서 `설정` 패널을 연다. 이미 열려 있으면 둔다. 글쓰기 칸이 열려 막힌 동안에는 열리지 않는다. */
export function openSettings(): void {
  if (document.getElementById('settings-panel')?.hidden === false) return
  fireEvent.click(screen.getByRole('button', { name: '설정' }))
}
