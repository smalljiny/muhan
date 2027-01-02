import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { HealthBar } from './HealthBar'

describe('HealthBar', () => {
  it.each([
    [0, '[               ]'],
    [8, '[========       ]'],
    [15, '[===============]'],
  ])('%i칸은 대괄호까지 17글자다', (cells, text) => {
    const { container } = render(<HealthBar bar={{ cells, tier: 'yellow' }} />)

    expect(container.textContent).toBe(text)
    expect(text).toHaveLength(17)
  })

  it.each([
    ['cyan', 'var(--health-cyan)'],
    ['green', 'var(--health-green)'],
    ['yellow', 'var(--health-yellow)'],
    ['magenta', 'var(--health-magenta)'],
    ['red', 'var(--health-red)'],
  ] as const)('%s 단계는 `=`만 그 색으로 칠한다', (tier, color) => {
    const { container } = render(<HealthBar bar={{ cells: 8, tier }} />)

    const colored = [...container.querySelectorAll<HTMLElement>('*')].filter(
      (el) => el.style.color !== '',
    )
    expect(colored.map((el) => [el.textContent, el.style.color])).toEqual([['========', color]])
  })

  it('스크린 리더에는 남은 칸 수를 이름 하나로 알린다', () => {
    render(<HealthBar bar={{ cells: 8, tier: 'yellow' }} />)

    expect(screen.getByRole('img', { name: '남은 체력 15칸 중 8칸' })).toBeInTheDocument()
  })
})
