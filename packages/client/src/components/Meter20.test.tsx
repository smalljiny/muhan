import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { filledCells, Meter20 } from './Meter20'

describe('filledCells', () => {
  it.each([
    [0, 380, 0],
    [1, 380, 1],
    [19, 380, 1],
    [20, 380, 2],
    [236, 380, 13],
    [379, 380, 19],
    [380, 380, 20],
    [400, 380, 20],
    [-5, 380, 0],
    [0, 0, 0],
    [5, 0, 0],
  ])('%i/%i이면 %i칸이다', (current, max, expected) => {
    expect(filledCells(current, max)).toBe(expected)
  })
})

describe('Meter20', () => {
  it('meter가 값을 전하고 칸 20개는 접근성 트리에서 빠진다', () => {
    const { container } = render(
      <Meter20 label="체력" current={236} max={380} color="var(--health-green)" />,
    )

    const meter = screen.getByRole('meter', { name: '체력' })
    expect(meter).toHaveAttribute('min', '0')
    expect(meter).toHaveAttribute('max', '380')
    expect(meter).toHaveAttribute('value', '236')

    const bar = container.querySelector('[aria-hidden="true"]')
    expect(bar?.children).toHaveLength(20)
    expect(bar?.querySelectorAll('[data-filled="true"]')).toHaveLength(13)
  })
})
