// 버튼 줄에 막 온 버튼을 보는 테스트가 함께 쓰는 도우미. 시각은 alignClocks로 맞춘다.
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { vi } from 'vitest'

import { SuggestionBar, type SuggestionBarProps } from '../components/SuggestionBar'

export const button = (name: string) => screen.getByRole('button', { name })
export const bar = () => screen.getByRole('group', { name: '이어 쓸 말' })
/** 줄을 옆으로 밀고 스크롤 이벤트까지 보낸다. */
export const scrollBar = (scrollLeft: number) => fireEvent.scroll(bar(), { target: { scrollLeft } })

/** 이 시각에 버튼을 누른다. 휴대폰의 연속 탭은 탭마다 detail이 1이다. spot은 누른 자리다. */
export const tapAt = (ms: number, name: string, detail = 1, spot = { x: 0, y: 0 }) => {
  vi.setSystemTime(ms)
  fireEvent.click(button(name), { detail, clientX: spot.x, clientY: spot.y })
}

export const enterAt = async (ms: number, name: string) => {
  vi.setSystemTime(ms)
  button(name).focus()
  await userEvent.keyboard('{Enter}')
}

/** 빈 입력줄의 버튼 줄을 그린다. first로 처음 속성을 바꾼다. */
export function renderBar(first: Partial<SuggestionBarProps>) {
  let props: SuggestionBarProps = {
    suggestions: { items: [], hint: null },
    text: '',
    idle: true,
    spellToggle: null,
    canTrain: true,
    canUpDmg: true,
    onFill: vi.fn(),
    onRun: vi.fn(),
    onCast: vi.fn(() => true),
    onFlee: vi.fn(),
    onHide: vi.fn(),
    onTrain: vi.fn(),
    onUpDmg: vi.fn(),
    ...first,
  }
  // 개발 모드에서는 effect가 두 번 돈다. 처음 그린 줄이 막 온 것이 되지 않는지도 함께 본다.
  const { rerender } = render(<SuggestionBar {...props} />, { wrapper: StrictMode })
  const update = (next: Partial<SuggestionBarProps>) => {
    props = { ...props, ...next }
    rerender(<SuggestionBar {...props} />)
  }
  return {
    update,
    /** 이 시각에 속성을 바꿔 다시 그린다. */
    updateAt: (ms: number, next: Partial<SuggestionBarProps>) => {
      vi.setSystemTime(ms)
      update(next)
    },
  }
}
