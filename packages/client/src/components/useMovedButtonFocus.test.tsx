import { act, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { describe, expect, it } from 'vitest'

import { IDLE_MAP_BUTTON } from '../test/mapFixtures.testutil'
import { MapButton } from './MapButton'
import { useMovedButtonFocus } from './useMovedButtonFocus'

// 화면에서는 버튼을 못 쓰게 되면 담은 틀이 초점을 받아(useFocusKeeper) 드러나지 않는 것을, 틀 없이 본다.

interface HarnessProps {
  narrow: boolean
  disabled?: boolean
}

/** 방 패널처럼 좁아지면 감추는 `지도`와, 출구 줄처럼 좁을 때만 그리는 `메뉴`. `메뉴`는 미연결이어도 쓸 수 있다. */
function Harness({ narrow, disabled = false }: HarnessProps) {
  const ref = useRef<HTMLButtonElement>(null)
  const focus = useMovedButtonFocus({ ref, narrow, disabled })
  return (
    <>
      <div hidden={narrow}>
        <MapButton
          {...IDLE_MAP_BUTTON}
          {...focus}
          ref={narrow ? undefined : ref}
          disabled={disabled}
          className={undefined}
        />
      </div>
      {narrow && (
        <button ref={ref} type="button" {...focus}>
          메뉴
        </button>
      )}
    </>
  )
}

const mapButton = () => screen.getByRole('button', { name: '지도' })
const menuButton = () => screen.getByRole('button', { name: '메뉴' })

describe('useMovedButtonFocus', () => {
  it('감춘 자리에 남은 초점도, 사라진 버튼의 초점도 새 버튼으로 옮긴다', () => {
    const { rerender } = render(<Harness narrow={false} />)
    act(() => mapButton().focus())

    rerender(<Harness narrow />)
    expect(menuButton()).toHaveFocus()

    rerender(<Harness narrow={false} />)
    expect(mapButton()).toHaveFocus()
  })

  it('못 쓰게 되어 초점을 잃은 `지도`는 잊어, 다시 쓰게 된 뒤 폭이 바뀌어도 초점을 가져오지 않는다', () => {
    const { rerender } = render(<Harness narrow={false} />)
    act(() => mapButton().focus())
    rerender(<Harness narrow={false} disabled />)
    rerender(<Harness narrow={false} />)

    rerender(<Harness narrow />)

    expect(menuButton()).not.toHaveFocus()
  })

  it('연결이 끊겨도 쓸 수 있는 `메뉴`의 초점은 잊지 않는다', () => {
    const { rerender } = render(<Harness narrow />)
    act(() => menuButton().focus())
    rerender(<Harness narrow disabled />)
    rerender(<Harness narrow />)

    rerender(<Harness narrow={false} />)

    expect(mapButton()).toHaveFocus()
  })

  it('옮겨 갈 버튼을 못 쓰면 잊어, 다시 좁아져도 초점을 가져오지 않는다', () => {
    const { rerender } = render(<Harness narrow disabled />)
    act(() => menuButton().focus())
    rerender(<Harness narrow={false} disabled />)
    expect(document.body).toHaveFocus()

    rerender(<Harness narrow disabled />)

    expect(menuButton()).not.toHaveFocus()
  })
})
