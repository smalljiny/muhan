import { fireEvent, screen } from '@testing-library/react'

/** 접힌 `추가 입력`을 연다. 주문·말·설정 폼과 채널 표시를 역할로 찾기 전에 부른다. 이미 열려 있으면 둔다. */
export function openExtraInputs(): void {
  const summary = screen.getByText('추가 입력')
  if (summary.closest('details')?.open !== true) fireEvent.click(summary)
}
