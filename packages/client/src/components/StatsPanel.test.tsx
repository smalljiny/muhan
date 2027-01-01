import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { makeStats } from '../test/statsFixtures.testutil'
import { StatsPanel } from './StatsPanel'

// 스탯 픽스처는 test/statsFixtures.testutil의 makeStats를 그대로 쓴다 — 전송 계층 테스트와 같은
// 정의를 공유해야 계약이 갈라지지 않는다.

// 용어(dt) 텍스트로 짝지어진 정의(dd)의 텍스트를 찾는다. 이름이 없거나 짝이 없으면 즉시 실패시킨다.
// term 역할은 접근 이름을 내용에서 계산하지 않아 `{ name }` 필터 대신 텍스트로 고른다.
function valueOf(container: HTMLElement, term: string): string | null {
  const dt = within(container)
    .getAllByRole('term')
    .find((el) => el.textContent === term)
  expect(dt).toBeDefined()
  const dd = dt?.nextElementSibling
  expect(dd?.tagName).toBe('DD')
  return dd?.textContent ?? null
}

describe('StatsPanel', () => {
  it('stats가 null이면 대기 문구를 보인다', () => {
    render(<StatsPanel stats={null} />)

    const panel = screen.getByRole('region', { name: '스탯' })
    expect(within(panel).getByText('스탯 정보를 기다리는 중…')).toBeInTheDocument()
    expect(within(panel).queryByRole('meter')).not.toBeInTheDocument()
  })

  it('체력·도력을 meter(min=0·value·max)와 현재/최대 텍스트로 보인다', () => {
    render(<StatsPanel stats={makeStats({ hpCurrent: 20, hpMax: 30, mpCurrent: 7, mpMax: 12 })} />)

    const hp = screen.getByRole('meter', { name: '체력' })
    expect(hp).toHaveAttribute('min', '0')
    expect(hp).toHaveAttribute('max', '30')
    expect(hp).toHaveAttribute('value', '20')
    expect(screen.getByText('20/30')).toBeInTheDocument()

    const mp = screen.getByRole('meter', { name: '도력' })
    expect(mp).toHaveAttribute('min', '0')
    expect(mp).toHaveAttribute('max', '12')
    expect(mp).toHaveAttribute('value', '7')
    expect(screen.getByText('7/12')).toBeInTheDocument()
  })

  it('제목은 이름이고 그 아래에 레벨과 직업, 칭호가 온다', () => {
    render(<StatsPanel stats={makeStats()} />)

    const panel = within(screen.getByRole('region', { name: '스탯' }))
    expect(panel.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['나래'])
    const ordered = [
      panel.getByRole('heading'),
      panel.getByText('레벨 2'),
      panel.getByText('검사 · 백정'),
      panel.getByLabelText('상태'),
    ]
    for (const [index, element] of ordered.slice(1).entries()) {
      const previous = ordered[index]
      expect(
        previous && previous.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    }
  })

  it.each([
    ['고른 칭호', '떠돌이 무사', '검사 · 떠돌이 무사'],
    ['색 표지를 지운 칭호', '{빨}용사', '검사 · 용사'],
    ['35바이트에서 자른 칭호', `${'가'.repeat(17)}ab`, `검사 · ${'가'.repeat(17)}a`],
  ])('%s를 직업 뒤에 적는다', (_name, title, expected) => {
    render(<StatsPanel stats={makeStats({ title })} />)

    expect(screen.getByText(expected)).toBeInTheDocument()
  })

  it.each([
    ['색 표지만 고른 칭호', { title: '{빨}' }, '검사'],
    ['칭호표에 없는 직업', { class: 0 }, '제작'],
    ['무적', { class: 9 }, '무적'],
    ['초인', { class: 10 }, '초인'],
    ['직업 이름에 공백만 붙인 칭호', { title: ' 검사 ' }, '검사'],
    ['범위보다 작은 직업 번호', { class: -1 }, '?'],
    ['범위보다 큰 직업 번호', { class: 13 }, '?'],
  ])('%s: 직업만 적는다', (_name, overrides, label) => {
    render(<StatsPanel stats={makeStats(overrides)} />)

    expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: '스탯' })).not.toHaveTextContent('·')
  })

  it('경험치·돈(<gold>냥)을 보인다', () => {
    render(<StatsPanel stats={makeStats({ experience: 1234, gold: 537 })} />)

    const panel = screen.getByRole('region', { name: '스탯' })
    expect(valueOf(panel, '경험치')).toBe('1,234')
    expect(valueOf(panel, '돈')).toBe('537냥')
  })

  it('돈도 천 단위마다 쉼표를 찍는다', () => {
    render(<StatsPanel stats={makeStats({ gold: 1234567 })} />)

    expect(valueOf(screen.getByRole('region', { name: '스탯' }), '돈')).toBe('1,234,567냥')
  })

  it('체력 막대는 남은 비율의 단계 색을, 도력 막대는 도력 색을 쓴다', () => {
    const { container } = render(
      <StatsPanel stats={makeStats({ hpCurrent: 6, hpMax: 30, mpCurrent: 12, mpMax: 12 })} />,
    )

    const bars = [...container.querySelectorAll<HTMLElement>('[aria-hidden="true"]')]
    expect(bars.map((bar) => bar.style.getPropertyValue('--meter-color'))).toEqual([
      'var(--health-red)',
      'var(--color-magic)',
    ])
  })

  it('능력치 5개를 원작 이름으로 튜플 순서대로 짝지어 보인다', () => {
    render(<StatsPanel stats={makeStats({ stats: [16, 18, 12, 10, 14] })} />)

    const abilities = screen.getByLabelText('능력치')
    const pairs = within(abilities)
      .getAllByRole('term')
      .map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
    expect(pairs).toEqual([
      ['힘', '16'],
      ['민첩', '18'],
      ['맷집', '12'],
      ['지식', '10'],
      ['신앙심', '14'],
    ])
  })

  it.each([
    ['체력', '도력', { hpCurrent: 0, hpMax: 0 }],
    ['도력', '체력', { mpCurrent: 0, mpMax: 0 }],
  ] as const)('%s 최대치가 0이면 meter 없이 0/0 텍스트만 보인다', (label, other, overrides) => {
    render(<StatsPanel stats={makeStats(overrides)} />)

    expect(screen.queryByRole('meter', { name: label })).not.toBeInTheDocument()
    expect(screen.getByText('0/0')).toBeInTheDocument()
    // 다른 자원은 영향을 받지 않는다.
    expect(screen.getByRole('meter', { name: other })).toBeInTheDocument()
  })

  it('패널은 라이브 영역이 아니다(aria-live 없음)', () => {
    const { container } = render(<StatsPanel stats={makeStats()} />)

    expect(container.querySelector('[aria-live]')).toBeNull()
  })
})
