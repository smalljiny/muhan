import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { PromptOption } from 'shared/protocol'

import { SessionPrompt } from './SessionPrompt'

const selectOptions: readonly PromptOption[] = [
  { value: 'c-1', label: '앨리스 (Lv.12)' },
  { value: 'create', label: '새 캐릭터 만들기' },
]

describe('SessionPrompt with options', () => {
  it('renders a button per option label', () => {
    render(
      <SessionPrompt
        prompt={{ promptId: 'select', kind: 'selectCharacter', options: selectOptions }}
        onSelectOption={vi.fn()}
        onSubmitText={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: '앨리스 (Lv.12)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '새 캐릭터 만들기' })).toBeInTheDocument()
  })

  it('calls onSelectOption with the raw option.value when a label button is clicked', async () => {
    const user = userEvent.setup()
    const onSelectOption = vi.fn()
    render(
      <SessionPrompt
        prompt={{ promptId: 'select', kind: 'selectCharacter', options: selectOptions }}
        onSelectOption={onSelectOption}
        onSubmitText={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('button', { name: '새 캐릭터 만들기' }))

    expect(onSelectOption).toHaveBeenCalledTimes(1)
    expect(onSelectOption).toHaveBeenCalledWith('create')
  })
})

describe('SessionPrompt with createField options', () => {
  const genderOptions: readonly PromptOption[] = [
    { value: '1', label: '남자' },
    { value: '2', label: '여자' },
  ]

  function renderOptions(promptId: string, options: readonly PromptOption[]) {
    const onSelectOption = vi.fn()
    render(
      <SessionPrompt
        prompt={{ promptId, kind: 'createField', options }}
        onSelectOption={onSelectOption}
        onSubmitText={vi.fn()}
      />,
    )
    return onSelectOption
  }

  it('says what to choose above the buttons and names the group with it', () => {
    renderOptions('create:gender', genderOptions)
    expect(screen.getByRole('group', { name: '성별을 고르세요.' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('does not ask for a number when the alignment is chosen with buttons', () => {
    renderOptions('create:alignment', [
      { value: '1', label: '선함' },
      { value: '2', label: '악함' },
    ])
    expect(screen.getByText(/성향을 고르십시요\.$/)).toBeInTheDocument()
  })

  it('answers once on a double click, so the next step is not answered by accident', async () => {
    const onSelectOption = renderOptions('create:gender', genderOptions)
    await userEvent.setup().dblClick(screen.getByRole('button', { name: '남자' }))
    expect(onSelectOption).toHaveBeenCalledTimes(1)
  })
})

describe('SessionPrompt without options (text entry)', () => {
  it('renders a text input and submits typed text', async () => {
    const user = userEvent.setup()
    const onSubmitText = vi.fn()
    render(
      <SessionPrompt
        prompt={{ promptId: 'create:name', kind: 'createField' }}
        onSelectOption={vi.fn()}
        onSubmitText={onSubmitText}
      />,
    )

    await user.type(screen.getByRole('textbox'), '테스토스')
    await user.click(screen.getByRole('button'))

    expect(onSubmitText).toHaveBeenCalledTimes(1)
    expect(onSubmitText).toHaveBeenCalledWith('테스토스')
  })

  it('does not submit an empty value', async () => {
    const user = userEvent.setup()
    const onSubmitText = vi.fn()
    render(
      <SessionPrompt
        prompt={{ promptId: 'create:name', kind: 'createField' }}
        onSelectOption={vi.fn()}
        onSubmitText={onSubmitText}
      />,
    )

    await user.click(screen.getByRole('button'))

    expect(onSubmitText).not.toHaveBeenCalled()
  })
})

describe('SessionPrompt createField step guidance', () => {
  it('shows name guidance for create:name', () => {
    render(
      <SessionPrompt
        prompt={{ promptId: 'create:name', kind: 'createField' }}
        onSelectOption={vi.fn()}
        onSubmitText={vi.fn()}
      />,
    )
    expect(screen.getByText(/이름/)).toBeInTheDocument()
  })

  it('shows class guidance for create:class', () => {
    render(
      <SessionPrompt
        prompt={{ promptId: 'create:class', kind: 'createField' }}
        onSelectOption={vi.fn()}
        onSubmitText={vi.fn()}
      />,
    )
    expect(screen.getByText(/직업/)).toBeInTheDocument()
  })

  it.each([
    ['create:gender', /성별/],
    ['create:stats', /힘 민첩 맷집 지식 신앙심.*54.*3.*18.*12 10 12 10 10/],
    ['create:weapon', /무기/],
  ])('shows what to enter for %s', (promptId, guidance) => {
    render(
      <SessionPrompt
        prompt={{ promptId, kind: 'createField' }}
        onSelectOption={vi.fn()}
        onSubmitText={vi.fn()}
      />,
    )
    expect(screen.getByText(guidance)).toBeInTheDocument()
  })

  it('shows race guidance for create:race', () => {
    render(
      <SessionPrompt
        prompt={{ promptId: 'create:race', kind: 'createField' }}
        onSelectOption={vi.fn()}
        onSubmitText={vi.fn()}
      />,
    )
    expect(screen.getByText(/종족/)).toBeInTheDocument()
  })

  it('shows confirm guidance including the required value yes for create:confirm', () => {
    render(
      <SessionPrompt
        prompt={{ promptId: 'create:confirm', kind: 'createField' }}
        onSelectOption={vi.fn()}
        onSubmitText={vi.fn()}
      />,
    )
    expect(screen.getByText(/yes/)).toBeInTheDocument()
  })

  it('shows the original PvP consent guidance with the integer answer format for create:alignment', () => {
    // 스펙 §3.2 인용문(command1.c:302-306 원문, 응답 형식만 정수 계약) — 원문 철자 "고르십시요" 유지
    const consent =
      '선한 구성원은 다른사람을 공격하지 못하고 공격 받을수도 없으며 그 구성원에게서 물건을 훔칠수도 없습니다. 그러나 악한 구성원은 공격할수도 있고 물건을 훔칠수도 있으며 다른 악한 구성원들에게 공격을 받을 수도 있습니다. 성향을 고르십시요(1=선함, 2=악함).'
    render(
      <SessionPrompt
        prompt={{ promptId: 'create:alignment', kind: 'createField' }}
        onSelectOption={vi.fn()}
        onSubmitText={vi.fn()}
      />,
    )
    expect(screen.getByRole('textbox')).toBeInTheDocument()
    const guidance = screen.getByText(consent)
    expect(guidance.textContent).toContain('(1=선함, 2=악함)')
  })

  it('falls back to a general guidance for an unknown promptId', () => {
    render(
      <SessionPrompt
        prompt={{ promptId: 'create:unknown', kind: 'createField' }}
        onSelectOption={vi.fn()}
        onSubmitText={vi.fn()}
      />,
    )
    expect(screen.getByRole('textbox')).toBeInTheDocument()
    expect(screen.getByText(/입력/)).toBeInTheDocument()
  })
})
