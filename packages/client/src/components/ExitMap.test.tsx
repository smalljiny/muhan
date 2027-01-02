import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ExitMap, type ExitMapProps } from './ExitMap'

const list = () => screen.getByRole('list', { name: '출구' })
const buttons = () => within(list()).getAllByRole('button')
const labels = () => buttons().map((button) => button.getAttribute('aria-label'))

function renderMap(overrides: Partial<ExitMapProps> = {}) {
  const exits = overrides.exits ?? ['북']
  const props: ExitMapProps = {
    roomName: '광장',
    exits,
    exitPlaces: exits.map(() => null),
    onMove: vi.fn(),
    ...overrides,
  }
  return { ...render(<ExitMap {...props} />), props }
}

describe('ExitMap', () => {
  it.each([
    ['가 본 곳', '분수대', '북, 분수대', '분수대'],
    ['안 가 본 곳', null, '북, 안 가 본 곳', '?'],
    ['이름이 빈 곳', '', '북, 이름 없는 곳', '이름 없는 곳'],
  ])('%s은 방향과 가는 곳으로 읽히고 칸에 보인다', (_name, place, label, shown) => {
    renderMap({ exitPlaces: [place] })

    const button = screen.getByRole('button', { name: label })
    expect(within(button).getByText('북')).toBeInTheDocument()
    expect(within(button).getByText(shown)).toBeInTheDocument()
  })

  it('버튼은 방향, 그 밖의 출구의 정해진 차례로 놓인다', () => {
    renderMap({
      exits: ['문', '밑', '남동', '남', '남서', '동', '서', '위', '북동', '북', '북서', '굴'],
    })

    expect(labels().map((label) => label?.split(',')[0])).toEqual([
      ...['북서', '북', '북동', '위', '서', '동', '남서', '남', '남동', '밑', '문', '굴'],
    ])
  })

  it('못 가는 방향은 그리지 않고, 목록에는 갈 수 있는 출구만 있다', () => {
    renderMap({ exits: ['휴게실', '동', '북'] })

    expect(within(list()).getAllByRole('listitem')).toHaveLength(3)
    for (const name of ['북서', '북동', '서', '남서', '남', '남동', '위', '밑']) {
      expect(screen.queryByText(name)).not.toBeInTheDocument()
    }
  })

  it('가운데에 지금 방의 이름을 보이고, 지금 방과 잇는 선은 읽히지 않는다', () => {
    const { container } = renderMap({ exits: ['북', '동', '위', '문'] })

    expect(screen.getByText('광장').closest('[aria-hidden="true"]')).not.toBeNull()
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    // `위`와 방향이 없는 출구는 선으로 잇지 않는다.
    expect(container.querySelectorAll('line')).toHaveLength(2)
  })

  it('지금 방의 이름이 비면 대체 문구를 보인다', () => {
    renderMap({ roomName: '', exitPlaces: ['분수대'] })

    expect(screen.getByText('이름 없는 곳')).toBeInTheDocument()
  })

  it('위와 밑에는 가는 곳을 함께 적는다', () => {
    renderMap({ exits: ['위', '밑'], exitPlaces: ['지붕', null] })

    const [up, down] = buttons()
    expect(up).toHaveTextContent('위 지붕')
    expect(up).toHaveAccessibleName('위, 지붕')
    expect(down).toHaveTextContent('밑 ?')
    expect(down).toHaveAccessibleName('밑, 안 가 본 곳')
  })

  it('방향이 없는 출구에는 출구 이름만 보이고 가는 곳은 접근성 이름에 넣는다', () => {
    renderMap({ exits: ['휴게실', '나가는길', '문'], exitPlaces: ['쉼터', null, ''] })

    expect(buttons().map((button) => button.textContent)).toEqual(['휴게실', '나가는길', '문'])
    expect(labels()).toEqual(['휴게실, 쉼터', '나가는길, 안 가 본 곳', '문, 이름 없는 곳'])
  })

  it('모르는 곳은 방향, 위와 밑, 그 밖의 출구 모두 점선으로 표시할 수 있게 가른다', () => {
    renderMap({
      exits: ['북', '남', '위', '밑', '굴', '문'],
      exitPlaces: [null, '분수대', null, '지하', null, ''],
    })

    const unknown = buttons().filter((button) => button.hasAttribute('data-unknown'))
    expect(unknown.map((button) => button.getAttribute('aria-label'))).toEqual([
      '북, 안 가 본 곳',
      '위, 안 가 본 곳',
      '굴, 안 가 본 곳',
    ])
  })

  it('누른 출구의 이름을 그대로 넘긴다', async () => {
    const user = userEvent.setup()
    const { props } = renderMap({
      exits: ['북', '나가는길', '위', '북'],
      exitPlaces: ['분수대', null, null, '성문'],
    })

    await user.click(screen.getByRole('button', { name: '나가는길, 안 가 본 곳' }))
    await user.click(screen.getByRole('button', { name: '북, 분수대' }))
    await user.click(screen.getByRole('button', { name: '위, 안 가 본 곳' }))
    await user.click(screen.getByRole('button', { name: '북, 성문' }))

    expect(vi.mocked(props.onMove).mock.calls).toEqual([['나가는길'], ['북'], ['위'], ['북']])
  })

  it('disabled면 출구를 모두 막는다', async () => {
    const user = userEvent.setup()
    const { props } = renderMap({ exits: ['북', '위', '나가는길'], disabled: true })

    for (const button of buttons()) {
      expect(button).toBeDisabled()
      await user.click(button)
    }
    expect(props.onMove).not.toHaveBeenCalled()
  })

  it('방 이름과 출구 이름을 글로만 그린다', () => {
    const payload = '<img src=x>'
    const { container } = renderMap({
      roomName: payload,
      exits: ['북', payload],
      exitPlaces: [payload, payload],
    })

    expect(container.querySelector('img')).toBeNull()
    expect(screen.getAllByText(payload)).toHaveLength(3)
  })

  describe('초점', () => {
    it('누른 버튼이 사라지면 출구 목록이 받는다', () => {
      const { rerender, props } = renderMap({ exits: ['북', '동'] })
      screen.getByRole('button', { name: /^북,/ }).focus()

      rerender(<ExitMap {...props} exits={['남']} exitPlaces={[null]} />)

      expect(list()).toHaveFocus()
    })

    it('버튼을 못 쓰게 되면 출구 목록이 받는다', () => {
      const { rerender, props } = renderMap()
      screen.getByRole('button').focus()

      rerender(<ExitMap {...props} disabled />)

      expect(list()).toHaveFocus()
    })

    it.each(['북', '위', '문'])('옮긴 방에도 `%s`이 있으면 그 버튼에 남는다', (name) => {
      const { rerender, props } = renderMap({ exits: ['북', '위', '문'] })
      screen.getByRole('button', { name: `${name}, 안 가 본 곳` }).focus()

      const exits = ['굴', '문', '남', '밑', '위', '북']
      const exitPlaces = exits.map((exit) => `${exit}의 끝`)
      rerender(<ExitMap {...props} exits={exits} exitPlaces={exitPlaces} />)

      expect(screen.getByRole('button', { name: `${name}, ${name}의 끝` })).toHaveFocus()
    })
  })
})
