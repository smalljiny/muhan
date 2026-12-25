import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { makeStats } from '../test/statsFixtures.testutil'
import { VitalsSummary } from './VitalsSummary'

const summary = () => screen.getByRole('group', { name: '체력과 도력' })
const fills = () =>
  [...summary().querySelectorAll<HTMLElement>('[data-fill]')].map((fill) => fill.style.width)

describe('VitalsSummary', () => {
  it('체력과 도력을 숫자, meter, 이어진 막대로 보인다', () => {
    render(
      <VitalsSummary stats={makeStats({ hpCurrent: 95, hpMax: 380, mpCurrent: 60, mpMax: 120 })} />,
    )

    expect(summary()).toHaveTextContent('체력 95/380')
    expect(summary()).toHaveTextContent('도력 60/120')
    expect(screen.getByRole('meter', { name: '체력' })).toHaveAttribute('value', '95')
    expect(screen.getByRole('meter', { name: '체력' })).toHaveAttribute('max', '380')
    expect(screen.getByRole('meter', { name: '도력' })).toHaveAttribute('value', '60')
    expect(fills()).toEqual(['25%', '50%'])
    expect(screen.getByText('95')).toHaveStyle({ color: 'var(--health-magenta)' })
  })

  it('막대는 0%와 100% 사이에 머문다', () => {
    render(
      <VitalsSummary
        stats={makeStats({ hpCurrent: -5, hpMax: 380, mpCurrent: 200, mpMax: 120 })}
      />,
    )

    expect(fills()).toEqual(['0%', '100%'])
  })

  it('최대치가 0이면 숫자만 보인다', () => {
    render(<VitalsSummary stats={makeStats({ mpCurrent: 0, mpMax: 0 })} />)

    expect(summary()).toHaveTextContent('도력 0/0')
    expect(screen.queryByRole('meter', { name: '도력' })).not.toBeInTheDocument()
  })

  it('스탯이 오기 전에는 그리지 않는다', () => {
    const { container } = render(<VitalsSummary stats={null} />)

    expect(container).toBeEmptyDOMElement()
  })
})
