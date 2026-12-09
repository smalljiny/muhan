import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ActionBar } from './ActionBar'

describe('ActionBar', () => {
  it('calls onTrain when the 수련 button is clicked', async () => {
    const user = userEvent.setup()
    const onTrain = vi.fn()
    const onListInventory = vi.fn()
    render(
      <ActionBar
        onTrain={onTrain}
        onListInventory={onListInventory}
        onFlee={vi.fn()}
        onHide={vi.fn()}
        onUpDmg={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('button', { name: '수련' }))

    expect(onTrain).toHaveBeenCalledTimes(1)
    expect(onListInventory).not.toHaveBeenCalled()
  })

  it('calls onListInventory when the 소지품 button is clicked', async () => {
    const user = userEvent.setup()
    const onTrain = vi.fn()
    const onListInventory = vi.fn()
    render(
      <ActionBar
        onTrain={onTrain}
        onListInventory={onListInventory}
        onFlee={vi.fn()}
        onHide={vi.fn()}
        onUpDmg={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('button', { name: '소지품' }))

    expect(onListInventory).toHaveBeenCalledTimes(1)
    expect(onTrain).not.toHaveBeenCalled()
  })

  it('uses type="button" so the buttons never submit an enclosing form', () => {
    render(
      <ActionBar
        onTrain={vi.fn()}
        onListInventory={vi.fn()}
        onFlee={vi.fn()}
        onHide={vi.fn()}
        onUpDmg={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: '수련' })).toHaveAttribute('type', 'button')
    expect(screen.getByRole('button', { name: '소지품' })).toHaveAttribute('type', 'button')
  })

  it('does not use the study alias 연마 as a label (D6)', () => {
    render(
      <ActionBar
        onTrain={vi.fn()}
        onListInventory={vi.fn()}
        onFlee={vi.fn()}
        onHide={vi.fn()}
        onUpDmg={vi.fn()}
      />,
    )

    expect(screen.queryByRole('button', { name: '연마' })).not.toBeInTheDocument()
  })

  it('disables both buttons and never calls the callbacks when disabled', async () => {
    const user = userEvent.setup()
    const onTrain = vi.fn()
    const onListInventory = vi.fn()
    render(
      <ActionBar
        onTrain={onTrain}
        onListInventory={onListInventory}
        onFlee={vi.fn()}
        onHide={vi.fn()}
        onUpDmg={vi.fn()}
        disabled
      />,
    )

    const train = screen.getByRole('button', { name: '수련' })
    const inventory = screen.getByRole('button', { name: '소지품' })
    expect(train).toBeDisabled()
    expect(inventory).toBeDisabled()

    await user.click(train)
    await user.click(inventory)

    expect(onTrain).not.toHaveBeenCalled()
    expect(onListInventory).not.toHaveBeenCalled()
  })

  it('calls onFlee with no arguments when the 도망 button is clicked', async () => {
    const user = userEvent.setup()
    const onTrain = vi.fn()
    const onListInventory = vi.fn()
    const onFlee = vi.fn()
    render(
      <ActionBar
        onTrain={onTrain}
        onListInventory={onListInventory}
        onFlee={onFlee}
        onHide={vi.fn()}
        onUpDmg={vi.fn()}
      />,
    )

    const flee = screen.getByRole('button', { name: '도망' })
    expect(flee).toHaveAttribute('type', 'button')
    await user.click(flee)

    expect(onFlee).toHaveBeenCalledTimes(1)
    expect(onFlee).toHaveBeenCalledWith()
    expect(onTrain).not.toHaveBeenCalled()
    expect(onListInventory).not.toHaveBeenCalled()
  })

  it('disables the 도망 button and never calls onFlee when disabled', async () => {
    const user = userEvent.setup()
    const onFlee = vi.fn()
    render(
      <ActionBar
        onTrain={vi.fn()}
        onListInventory={vi.fn()}
        onFlee={onFlee}
        onHide={vi.fn()}
        onUpDmg={vi.fn()}
        disabled
      />,
    )

    const flee = screen.getByRole('button', { name: '도망' })
    expect(flee).toBeDisabled()
    await user.click(flee)

    expect(onFlee).not.toHaveBeenCalled()
  })

  it('places the 숨어 button after 도망 and calls onHide once with no arguments', async () => {
    const user = userEvent.setup()
    const onFlee = vi.fn()
    const onHide = vi.fn()
    render(
      <ActionBar
        onTrain={vi.fn()}
        onListInventory={vi.fn()}
        onFlee={onFlee}
        onHide={onHide}
        onUpDmg={vi.fn()}
      />,
    )

    const labels = screen.getAllByRole('button').map((button) => button.textContent)
    expect(labels).toEqual(['수련', '소지품', '도망', '숨어', '잠력격발'])
    const hide = screen.getByRole('button', { name: '숨어' })
    expect(hide).toHaveAttribute('type', 'button')
    await user.click(hide)

    expect(onHide).toHaveBeenCalledTimes(1)
    expect(onHide).toHaveBeenCalledWith()
    expect(onFlee).not.toHaveBeenCalled()
  })

  it('disables the 숨어 button and never calls onHide when disabled', async () => {
    const user = userEvent.setup()
    const onHide = vi.fn()
    render(
      <ActionBar
        onTrain={vi.fn()}
        onListInventory={vi.fn()}
        onFlee={vi.fn()}
        onHide={onHide}
        onUpDmg={vi.fn()}
        disabled
      />,
    )

    const hide = screen.getByRole('button', { name: '숨어' })
    expect(hide).toBeDisabled()
    await user.click(hide)

    expect(onHide).not.toHaveBeenCalled()
  })

  it('places the 잠력격발 button after 숨어 and calls onUpDmg once with no arguments', async () => {
    const user = userEvent.setup()
    const onHide = vi.fn()
    const onUpDmg = vi.fn()
    render(
      <ActionBar
        onTrain={vi.fn()}
        onListInventory={vi.fn()}
        onFlee={vi.fn()}
        onHide={onHide}
        onUpDmg={onUpDmg}
      />,
    )

    const labels = screen.getAllByRole('button').map((button) => button.textContent)
    expect(labels.at(-2)).toBe('숨어')
    expect(labels.at(-1)).toBe('잠력격발')
    const upDmg = screen.getByRole('button', { name: '잠력격발' })
    expect(upDmg).toHaveAttribute('type', 'button')
    await user.click(upDmg)

    expect(onUpDmg).toHaveBeenCalledTimes(1)
    expect(onUpDmg).toHaveBeenCalledWith()
    expect(onHide).not.toHaveBeenCalled()
  })

  it('disables the 잠력격발 button and never calls onUpDmg when disabled', async () => {
    const user = userEvent.setup()
    const onUpDmg = vi.fn()
    render(
      <ActionBar
        onTrain={vi.fn()}
        onListInventory={vi.fn()}
        onFlee={vi.fn()}
        onHide={vi.fn()}
        onUpDmg={onUpDmg}
        disabled
      />,
    )

    const upDmg = screen.getByRole('button', { name: '잠력격발' })
    expect(upDmg).toBeDisabled()
    await user.click(upDmg)

    expect(onUpDmg).not.toHaveBeenCalled()
  })

  it('renders the 잠력격발 button without any class or eligibility input', () => {
    // ActionBar는 클래스·대기 상태를 받지 않는다 — 자격·대기 거부는 서버가 error{rule_rejected}로 알린다.
    render(
      <ActionBar
        onTrain={vi.fn()}
        onListInventory={vi.fn()}
        onFlee={vi.fn()}
        onHide={vi.fn()}
        onUpDmg={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: '잠력격발' })).toBeEnabled()
  })
})
