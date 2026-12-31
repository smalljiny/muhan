// 터치 화면의 입력줄 여닫기를 보는 App 테스트가 함께 쓰는 도우미.
import { fireEvent, screen } from '@testing-library/react'
import { expect } from 'vitest'

import { input, renderWith } from './optionsTable.testutil'
import { makeRoom, roomEvent } from './roomFixtures.testutil'

export const PHONE = 390
export const TELL = '타이에게 이야기'
export const SELF = { characterId: 'c1', name: '용사' }
export const TAI = { characterId: 'c2', name: '타이' }
export const roomOf = (...others: readonly (typeof SELF)[]) =>
  roomEvent(makeRoom({ occupants: [SELF, ...others] }))
export const renderRoom = (...events: readonly unknown[]) => renderWith(roomOf(TAI), ...events)

export const button = (name: string) => screen.getByRole('button', { name })
export const queryButton = (name: string) => screen.queryByRole('button', { name })
export const queryInput = () => screen.queryByRole('textbox', { name: '명령' })
export const queryGroup = (name: string) => screen.queryByRole('group', { name })
export const tap = (name: string) => fireEvent.click(button(name), { detail: 1 })
export const write = (text: string) => fireEvent.change(input(), { target: { value: text } })
/** 입력줄을 열어 글을 쓴다. */
export const openAndWrite = (text: string) => {
  tap('입력')
  write(text)
}

/** 버튼 상태의 두 줄이 있고 `닫기`가 없다. */
function expectButtonRows(): void {
  expect(queryButton('닫기')).toBeNull()
  expect(queryGroup('이동')).toBeInTheDocument()
  expect(queryGroup('이어 쓸 말')).toBeInTheDocument()
}

export function expectButtonState(): void {
  expectButtonRows()
  expect(queryInput()).toBeNull()
  expect(button('입력')).toBeInTheDocument()
}

/** 버튼 상태의 한 줄 대화. 답할 입력줄이 있고 `입력`은 없다. */
export function expectDialogButtonState(): void {
  expectButtonRows()
  expect(input()).toBeInTheDocument()
  expect(queryButton('입력')).toBeNull()
}

export function expectTypingState(): void {
  expect(input()).toBeInTheDocument()
  expect(button('닫기')).toBeInTheDocument()
  expect(queryGroup('이동')).toBeNull()
  expect(queryGroup('이어 쓸 말')).toBeNull()
  expect(queryButton('입력')).toBeNull()
}
