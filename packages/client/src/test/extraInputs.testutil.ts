import { fireEvent, screen, within } from '@testing-library/react'

/** 접힌 `추가 입력`을 연다. 주문 폼과 채널 표시를 역할로 찾기 전에 부른다. 이미 열려 있으면 둔다. */
export function openExtraInputs(): void {
  const summary = screen.getByText('추가 입력')
  if (summary.closest('details')?.open !== true) fireEvent.click(summary)
}

/** 주문 폼의 버튼. 추천 줄에도 이름이 같은 서랍 버튼이 있어 `추가 입력` 안에서 찾는다. */
export function castFormButton(): HTMLElement {
  const details = screen.getByText('추가 입력').closest('details')
  if (details === null) throw new Error('추가 입력이 없다')
  return within(details).getByRole('button', { name: '주문' })
}
