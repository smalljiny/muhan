import { act, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import styles from './App.module.css'
import { createHarness, nameInput, openCreate } from './test/characterCreate.testutil'
import { input, renderWith } from './test/optionsTable.testutil'
import { stubViewport } from './test/viewport.testutil'
import { stubVisualViewport, type FakeVisibleViewport } from './test/visualViewport.testutil'

// 레이아웃을 줄이지 않는 브라우저에서 화면 키보드가 열린 동안, 화면 전체를 보이는 높이에 맞춘다.

const PHONE = { width: 390, height: 844 }

let visible: FakeVisibleViewport

beforeEach(() => {
  stubViewport(PHONE.width)
  visible = stubVisualViewport(PHONE.height)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const app = () => screen.getByRole('banner').parentElement!

function enterGame(): HTMLElement {
  renderWith()
  return input()
}

function openCreation(): HTMLElement {
  createHarness()
  openCreate()
  return nameInput()
}

function expectUnfitted(): void {
  // 한 번 맞춘 뒤에는 React가 빈 style 속성을 남긴다.
  expect(app().getAttribute('style') ?? '').toBe('')
  expect(app().className).toBe(styles.app)
}

describe('App 보이는 높이', () => {
  it.each([
    ['게임 화면', enterGame],
    ['만들기 화면', openCreation],
  ])('%s을 키보드가 열린 동안만 보이는 높이와 자리에 맞춘다', (_name, open) => {
    const field = open()
    act(() => field.focus())
    expectUnfitted()
    expect(app()).not.toHaveAttribute('style')

    visible.change({ height: 450, offsetTop: 120 })
    expect(app()).toHaveStyle({ height: '450px', top: '120px' })
    expect(app()).toHaveClass(styles.app!, styles.fitted!)
    expect(field).toHaveFocus()

    visible.change({ height: PHONE.height })
    expectUnfitted()
  })

  it('글자 칸에 초점이 없으면 보이는 높이가 줄어도 그대로 둔다', () => {
    const field = enterGame()
    act(() => field.blur())

    visible.change({ height: 450, offsetTop: 120 })
    expectUnfitted()
  })
})
