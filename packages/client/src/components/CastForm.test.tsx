import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { COMMAND_TARGET_MAX } from 'shared/protocol'
import { describe, expect, it, vi } from 'vitest'

import type { CastTarget } from '../transport/wsClient'
import type { RoomState } from '../transport/roomState'
import { CastForm } from './CastForm'

const FAILURE_TEXT = '보내지 못했습니다.'
const RESELECT_TEXT = '대상을 다시 고르세요'

type Creatures = RoomState['creatures']
type Occupants = RoomState['occupants']

const GOBLINS: Creatures = [
  { instanceId: '64:c0', name: '고블린', level: 3 },
  { instanceId: '64:c1', name: '생쥐', level: 1 },
  { instanceId: '64:c2', name: '고블린', level: 3 },
]

const PEOPLE: Occupants = [
  { characterId: 'c1', name: '용사' },
  { characterId: 'c2', name: '가람' },
]

type OnCast = (spell: string, target: CastTarget) => boolean

interface RenderOptions {
  creatures?: Creatures
  occupants?: Occupants
  onCast?: OnCast
  disabled?: boolean
}

function renderForm({
  creatures = GOBLINS,
  occupants = PEOPLE,
  onCast = vi.fn<OnCast>(() => true),
  disabled,
}: RenderOptions = {}) {
  const user = userEvent.setup()
  const view = render(
    <CastForm
      creatures={creatures}
      occupants={occupants}
      selfCharacterId="c1"
      onCast={onCast}
      disabled={disabled}
    />,
  )
  function rerenderWith(next: { creatures?: Creatures; occupants?: Occupants }): void {
    view.rerender(
      <CastForm
        creatures={next.creatures ?? creatures}
        occupants={next.occupants ?? occupants}
        selfCharacterId="c1"
        onCast={onCast}
        disabled={disabled}
      />,
    )
  }
  return { user, onCast, rerenderWith }
}

function spellInput(): HTMLElement {
  return screen.getByRole('textbox', { name: '주문명' })
}

function targetSelect(): HTMLElement {
  return screen.getByRole('combobox', { name: '대상' })
}

function submitButton(): HTMLElement {
  return screen.getByRole('button', { name: '주문' })
}

function optionLabels(): string[] {
  return within(targetSelect())
    .getAllByRole('option')
    .map((option) => option.textContent ?? '')
}

// 같은 이름 선택지는 텍스트가 겹칠 수 있어 위치로 집는다. 없으면 즉시 실패시킨다.
function optionAt(index: number): HTMLElement {
  const option = within(targetSelect()).getAllByRole('option')[index]
  if (option === undefined) throw new Error(`${index}번째 선택지가 없다`)
  return option
}

describe('CastForm', () => {
  it('caps the spell input length at the shared COMMAND_TARGET_MAX', () => {
    renderForm()

    expect(spellInput()).toHaveAttribute('maxLength', String(COMMAND_TARGET_MAX))
  })

  it('does not call onCast for an empty spell name', async () => {
    const { user, onCast } = renderForm()

    await user.click(submitButton())

    expect(onCast).not.toHaveBeenCalled()
    expect(screen.queryByText(FAILURE_TEXT)).not.toBeInTheDocument()
  })

  it('defaults the target to 자신 and casts on self', async () => {
    const { user, onCast } = renderForm()

    expect(targetSelect()).toHaveDisplayValue('자신')
    await user.type(spellInput(), '화염')
    await user.click(submitButton())

    expect(onCast).toHaveBeenCalledTimes(1)
    expect(onCast).toHaveBeenCalledWith('화염', { kind: 'self' })
  })

  it('submits with the Enter key', async () => {
    const { user, onCast } = renderForm()

    await user.type(spellInput(), '화염{Enter}')

    expect(onCast).toHaveBeenCalledWith('화염', { kind: 'self' })
  })

  it('lists self, creatures with arrival-order numbers for duplicate names, then other people', () => {
    renderForm()

    expect(optionLabels()).toEqual([
      '자신',
      '고블린 (1) Lv.3',
      '생쥐 Lv.1',
      '고블린 (2) Lv.3',
      '가람',
    ])
  })

  it('sends distinct instanceIds for two options sharing the same name', async () => {
    const { user, onCast } = renderForm()
    await user.type(spellInput(), '화염')

    await user.selectOptions(targetSelect(), optionAt(1))
    await user.click(submitButton())
    await user.selectOptions(targetSelect(), optionAt(3))
    await user.click(submitButton())

    expect(onCast).toHaveBeenNthCalledWith(1, '화염', { kind: 'creature', instanceId: '64:c0' })
    expect(onCast).toHaveBeenNthCalledWith(2, '화염', { kind: 'creature', instanceId: '64:c2' })
  })

  it('excludes the self character and casts on another person by characterId', async () => {
    const { user, onCast } = renderForm()
    expect(optionLabels()).not.toContain('용사')

    await user.type(spellInput(), '치료')
    await user.selectOptions(targetSelect(), '가람')
    await user.click(submitButton())

    expect(onCast).toHaveBeenCalledWith('치료', { kind: 'player', characterId: 'c2' })
  })

  it('handles ids that look like the option encoding without confusing kinds', async () => {
    // 몬스터 id와 사람 id가 같은 문자열이어도, 구분자를 품어도 각자의 kind로 보낸다.
    const { user, onCast } = renderForm({
      creatures: [{ instanceId: 'player:x', name: '유령', level: 9 }],
      occupants: [
        { characterId: 'c1', name: '용사' },
        { characterId: 'player:x', name: '나그네' },
      ],
    })
    await user.type(spellInput(), '화염')

    await user.selectOptions(targetSelect(), '유령 Lv.9')
    await user.click(submitButton())
    await user.selectOptions(targetSelect(), '나그네')
    await user.click(submitButton())

    expect(onCast).toHaveBeenNthCalledWith(1, '화염', { kind: 'creature', instanceId: 'player:x' })
    expect(onCast).toHaveBeenNthCalledWith(2, '화염', { kind: 'player', characterId: 'player:x' })
  })

  describe('target reselect', () => {
    it('blocks submission when the selected creature leaves the room until a target is chosen again', async () => {
      const { user, onCast, rerenderWith } = renderForm()
      await user.type(spellInput(), '화염')
      await user.selectOptions(targetSelect(), optionAt(3))
      expect(screen.queryByText(RESELECT_TEXT)).not.toBeInTheDocument()

      rerenderWith({ creatures: GOBLINS.filter((c) => c.instanceId !== '64:c2') })

      expect(screen.getByRole('status')).toHaveTextContent(RESELECT_TEXT)
      expect(submitButton()).toBeDisabled()
      await user.click(submitButton())
      expect(onCast).not.toHaveBeenCalled()

      await user.selectOptions(targetSelect(), '자신')

      expect(screen.queryByText(RESELECT_TEXT)).not.toBeInTheDocument()
      expect(submitButton()).toBeEnabled()
      await user.click(submitButton())
      expect(onCast).toHaveBeenCalledTimes(1)
      expect(onCast).toHaveBeenCalledWith('화염', { kind: 'self' })
    })

    it('blocks submission when the selected person leaves until a target is chosen again', async () => {
      const { user, onCast, rerenderWith } = renderForm()
      await user.type(spellInput(), '치료')
      await user.selectOptions(targetSelect(), '가람')

      rerenderWith({ occupants: [{ characterId: 'c1', name: '용사' }] })

      expect(screen.getByText(RESELECT_TEXT)).toBeInTheDocument()
      await user.type(spellInput(), '{Enter}')
      expect(onCast).not.toHaveBeenCalled()

      await user.selectOptions(targetSelect(), '생쥐 Lv.1')

      expect(screen.queryByText(RESELECT_TEXT)).not.toBeInTheDocument()
      await user.click(submitButton())
      expect(onCast).toHaveBeenCalledWith('치료', { kind: 'creature', instanceId: '64:c1' })
    })

    it('stays blocked when the same id reappears before the user chooses again', async () => {
      const { user, onCast, rerenderWith } = renderForm()
      await user.type(spellInput(), '치료')
      await user.selectOptions(targetSelect(), '가람')

      rerenderWith({ occupants: [{ characterId: 'c1', name: '용사' }] })
      rerenderWith({ occupants: PEOPLE })

      expect(screen.getByText(RESELECT_TEXT)).toBeInTheDocument()
      await user.click(submitButton())
      expect(onCast).not.toHaveBeenCalled()

      await user.selectOptions(targetSelect(), '가람')

      expect(screen.queryByText(RESELECT_TEXT)).not.toBeInTheDocument()
      await user.click(submitButton())
      expect(onCast).toHaveBeenCalledWith('치료', { kind: 'player', characterId: 'c2' })
    })

    it('keeps the selection when the selected target is still present after an update', async () => {
      const { user, onCast, rerenderWith } = renderForm()
      await user.type(spellInput(), '화염')
      await user.selectOptions(targetSelect(), optionAt(3))

      rerenderWith({ creatures: GOBLINS.filter((c) => c.instanceId !== '64:c0') })

      expect(screen.queryByText(RESELECT_TEXT)).not.toBeInTheDocument()
      await user.click(submitButton())
      expect(onCast).toHaveBeenCalledWith('화염', { kind: 'creature', instanceId: '64:c2' })
    })
  })

  it('keeps the spell name and shows the failure text when onCast returns false', async () => {
    const { user, onCast } = renderForm({ onCast: vi.fn<OnCast>(() => false) })

    await user.type(spellInput(), '화염')
    await user.click(submitButton())

    expect(onCast).toHaveBeenCalledWith('화염', { kind: 'self' })
    expect(spellInput()).toHaveValue('화염')
    expect(screen.getByRole('alert')).toHaveTextContent(FAILURE_TEXT)
  })

  it('keeps the spell name and clears the failure text after a successful send', async () => {
    const onCast = vi.fn<OnCast>().mockReturnValueOnce(false).mockReturnValue(true)
    const { user } = renderForm({ onCast })

    await user.type(spellInput(), '화염')
    await user.click(submitButton())
    expect(screen.getByText(FAILURE_TEXT)).toBeInTheDocument()

    await user.click(submitButton())

    expect(onCast).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(FAILURE_TEXT)).not.toBeInTheDocument()
    expect(spellInput()).toHaveValue('화염')
  })

  it('blocks submission when disabled', async () => {
    const { user, onCast } = renderForm({ disabled: true })

    await user.type(spellInput(), '화염{Enter}')
    await user.click(submitButton())

    expect(submitButton()).toBeDisabled()
    expect(onCast).not.toHaveBeenCalled()
    expect(spellInput()).toHaveValue('화염')
  })

  it('renders server-provided names as text, not markup', () => {
    renderForm({
      creatures: [{ instanceId: 'm1', name: '<b>쥐</b>', level: 1 }],
      occupants: [{ characterId: 'c9', name: '<i>악당</i>' }],
    })

    expect(optionLabels()).toEqual(['자신', '<b>쥐</b> Lv.1', '<i>악당</i>'])
    expect(targetSelect().querySelector('b, i')).toBeNull()
  })
})
